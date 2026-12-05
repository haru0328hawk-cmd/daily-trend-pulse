"""
Live article & trend summarizer for Daily Trend Pulse.
Fetches target article HTML (when accessible), extracts clean main text using
Python's standard library HTMLParser, and builds a structured summary
(overview, 3 key bullet points, keywords, and related snapshot articles).
"""

from __future__ import annotations

import html
import re
import threading
import urllib.error
import urllib.parse
import urllib.request
from html.parser import HTMLParser
from typing import Any

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/124.0.0.0 Safari/537.36 DailyTrendPulse/2.0"
)

SKIP_TAGS = {"script", "style", "noscript", "svg", "nav", "header", "footer", "aside", "form", "iframe", "button"}
SENTENCE_SPLIT_RE = re.compile(r"(?<=[。！？!?])\s*|(?<=\.)\s+(?=[A-Z0-9「『\"])")
WHITESPACE_RE = re.compile(r"\s+")
TOKEN_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9\-+/.]{1,24}|[ァ-ヴー]{2,14}|[一-龥]{2,10}")

STOPWORDS = {
    "the", "and", "for", "that", "with", "this", "from", "are", "was", "were", "have", "has",
    "had", "not", "but", "can", "will", "about", "into", "their", "they", "more", "new",
    "news", "com", "http", "https", "www", "html", "rss", "amp", "article", "read", "more",
    "こと", "ため", "これ", "それ", "もの", "よう", "など", "について", "として", "による",
    "記事", "ニュース", "速報", "最新", "発表", "公開", "紹介", "まとめ",
}


class _ArticleHTMLParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._skip_depth = 0
        self._in_p = False
        self._in_title = False
        self._buf: list[str] = []
        self.title = ""
        self.meta_desc = ""
        self.og_desc = ""
        self.paragraphs: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag_l = tag.lower()
        if tag_l in SKIP_TAGS:
            self._skip_depth += 1
            return
        if self._skip_depth > 0:
            return
        attr_map = {k.lower(): (v or "") for k, v in attrs}
        if tag_l == "meta":
            name = attr_map.get("name", "").lower()
            prop = attr_map.get("property", "").lower()
            content = attr_map.get("content", "").strip()
            if content:
                if name == "description" and not self.meta_desc:
                    self.meta_desc = content
                elif prop == "og:description" and not self.og_desc:
                    self.og_desc = content
        elif tag_l == "title":
            self._in_title = True
            self._buf = []
        elif tag_l in ("p", "li", "blockquote"):
            self._in_p = True
            self._buf = []

    def handle_endtag(self, tag: str) -> None:
        tag_l = tag.lower()
        if tag_l in SKIP_TAGS and self._skip_depth > 0:
            self._skip_depth -= 1
            return
        if self._skip_depth > 0:
            return
        if tag_l == "title" and self._in_title:
            self._in_title = False
            self.title = WHITESPACE_RE.sub(" ", "".join(self._buf)).strip()
            self._buf = []
        elif tag_l in ("p", "li", "blockquote") and self._in_p:
            self._in_p = False
            text = WHITESPACE_RE.sub(" ", "".join(self._buf)).strip()
            self._buf = []
            # Keep meaningful prose paragraphs
            if len(text) >= 28 and not _is_boilerplate(text):
                self.paragraphs.append(text)

    def handle_data(self, data: str) -> None:
        if self._skip_depth > 0:
            return
        if self._in_p or self._in_title:
            self._buf.append(data)


def _is_boilerplate(text: str) -> bool:
    lower = text.lower()
    noise_phrases = (
        "cookie", "privacy policy", "all rights reserved", "sign in", "subscribe now",
        "javascript is disabled", "enable javascript", "プライバシーポリシー",
        "利用規約", "会員登録", "ログインして", "無断転載", "広告を非表示",
    )
    return any(p in lower for p in noise_phrases)


def _extract_tokens(text: str) -> list[str]:
    tokens = []
    for m in TOKEN_RE.findall(text):
        low = m.lower()
        if low not in STOPWORDS and len(low) >= 2:
            tokens.append(m)
    return tokens


def _split_sentences(text: str) -> list[str]:
    cleaned = WHITESPACE_RE.sub(" ", html.unescape(text)).strip()
    if not cleaned:
        return []
    parts = [p.strip() for p in SENTENCE_SPLIT_RE.split(cleaned) if p.strip()]
    return [p for p in parts if len(p) >= 18]


def _pick_top_sentences(
    candidates: list[str],
    title: str,
    keyword: str,
    limit: int = 3,
) -> list[str]:
    if not candidates:
        return []
    query_tokens = {t.lower() for t in _extract_tokens(f"{title} {keyword}")}
    seen_norm: set[str] = set()
    scored: list[tuple[float, int, str]] = []

    for idx, sent in enumerate(candidates[:35]):
        norm = re.sub(r"\W+", "", sent.lower())[:45]
        if not norm or norm in seen_norm:
            continue
        seen_norm.add(norm)
        if _is_boilerplate(sent):
            continue

        sent_tokens = {t.lower() for t in _extract_tokens(sent)}
        overlap = len(query_tokens & sent_tokens)
        # Prefer early sentences with strong keyword relevance and concise readable length
        pos_bonus = max(0.0, 2.2 - idx * 0.12)
        len_score = 1.0 if 30 <= len(sent) <= 220 else 0.4
        score = overlap * 1.8 + pos_bonus + len_score
        scored.append((score, idx, sent))

    scored.sort(key=lambda x: x[0], reverse=True)
    top = sorted(scored[:limit], key=lambda x: x[1])
    out = []
    for _, _, s in top:
        if len(s) > 220:
            s = s[:219].rstrip() + "…"
        out.append(s)
    return out


def fetch_page_text(url: str, timeout: float = 5.5) -> dict[str, Any]:
    """Fetch and parse a web page's title, description, and body paragraphs."""
    if not url or not url.startswith(("http://", "https://")):
        return {"ok": False, "meta_desc": "", "paragraphs": [], "error": "invalid_url"}

    parsed = urllib.parse.urlparse(url)
    # Google News RSS wrapper links rarely serve readable HTML without JS redirect
    if "news.google.com" in parsed.netloc and "/rss/articles/" in parsed.path:
        return {"ok": False, "meta_desc": "", "paragraphs": [], "error": "google_news_redirect"}

    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "ja,en-US;q=0.9,en;q=0.8",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            ctype = (resp.headers.get("Content-Type") or "").lower()
            if "html" not in ctype and "xml" not in ctype and ctype:
                return {"ok": False, "meta_desc": "", "paragraphs": [], "error": "non_html"}
            raw = resp.read(280_000)
            charset = resp.headers.get_content_charset() or "utf-8"
            try:
                html_text = raw.decode(charset, errors="replace")
            except LookupError:
                html_text = raw.decode("utf-8", errors="replace")

        parser = _ArticleHTMLParser()
        parser.feed(html_text)
        desc = parser.og_desc or parser.meta_desc
        return {
            "ok": bool(desc or parser.paragraphs),
            "meta_desc": WHITESPACE_RE.sub(" ", desc).strip(),
            "paragraphs": parser.paragraphs[:18],
            "page_title": parser.title,
            "error": None,
        }
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
        return {"ok": False, "meta_desc": "", "paragraphs": [], "error": str(exc)}


class TrendSummarizer:
    def __init__(self) -> None:
        self._cache: dict[str, dict[str, Any]] = {}
        self._lock = threading.RLock()

    def summarize_item(
        self,
        item: dict[str, Any],
        region_articles: list[dict[str, Any]] | None = None,
        fetch_live: bool = True,
    ) -> dict[str, Any]:
        url = item.get("url", "")
        title = item.get("title") or item.get("headline") or item.get("keyword") or ""
        keyword = item.get("keyword") or item.get("trend_keyword") or ""
        cache_key = f"{item.get('id', '')}|{url}|{title[:60]}"

        with self._lock:
            cached = self._cache.get(cache_key)
            if cached is not None:
                return cached

        # Gather base texts already available in the snapshot (RSS summary, arXiv full abstract, Google Trends news items)
        seed_texts: list[str] = []
        if item.get("full_abstract"):
            seed_texts.append(item["full_abstract"])
        elif item.get("summary"):
            seed_texts.append(item["summary"])

        related_from_feed = item.get("related_news") or []
        for rn in related_from_feed:
            if rn.get("snippet"):
                seed_texts.append(rn["snippet"])
            elif rn.get("title"):
                seed_texts.append(f"{rn['title']}（{rn.get('source', '')}）")

        # Try fetching live page text if we don't already have a full abstract (like arXiv)
        fetched_live = False
        meta_desc = ""
        page_paragraphs: list[str] = []
        if fetch_live and not item.get("full_abstract") and url:
            page = fetch_page_text(url)
            if page["ok"]:
                fetched_live = True
                meta_desc = page.get("meta_desc", "")
                page_paragraphs = page.get("paragraphs", [])

        # Build sentence pool
        sentences: list[str] = []
        if meta_desc:
            sentences.extend(_split_sentences(meta_desc))
        for p in page_paragraphs:
            sentences.extend(_split_sentences(p))
        for st in seed_texts:
            sentences.extend(_split_sentences(st))

        bullets = _pick_top_sentences(sentences, title=title, keyword=keyword, limit=3)

        # Find related articles from the active region snapshot
        related_articles = _find_related_articles(item, region_articles or [], related_from_feed)

        # Construct headline overview ("ひとこと要約")
        if meta_desc and len(meta_desc) >= 24:
            overview = meta_desc[:240] + ("…" if len(meta_desc) > 240 else "")
        elif bullets:
            overview = bullets[0]
        elif item.get("summary"):
            overview = item["summary"]
        else:
            cat = item.get("category", "")
            if cat == "dwpt":
                overview = f"「{title}」に関する DWPT（走行中ワイヤレス給電）の最新動向・報道です。詳細は元記事から確認できます。"
            elif cat == "power_electronics":
                overview = f"「{title}」に関するパワーエレクトロニクス分野の最新動向・報道です。詳細は元記事から確認できます。"
            else:
                overview = f"「{title}」がいま注目を集めています（出典: {item.get('source', 'ニュースソース')}）。"

        # Ensure bullets are informative even when live page is paywalled / JS-redirected
        if not bullets:
            if related_articles:
                bullets = [
                    f"注目トピック: {title}（出典: {item.get('source', '複数メディア')}）",
                    *[f"関連報道: {r['title']}（{r.get('source', '')}）" for r in related_articles[:2]],
                ]
            else:
                bullets = [
                    f"注目トピック: {title}",
                    f"出典・カテゴリ: {item.get('source', '-')} / {item.get('metric_label', '注目')}",
                ]

        # Extract top keywords for tag chips
        kw_pool = " ".join([keyword, title, overview, *bullets])
        freq: dict[str, int] = {}
        display_map: dict[str, str] = {}
        for tok in _extract_tokens(kw_pool):
            low = tok.lower()
            freq[low] = freq.get(low, 0) + 1
            display_map.setdefault(low, tok)
        top_tags = [
            display_map[k]
            for k, _ in sorted(freq.items(), key=lambda kv: kv[1], reverse=True)[:6]
        ]
        if keyword and keyword not in top_tags:
            top_tags.insert(0, keyword)
            top_tags = top_tags[:6]

        result = {
            "id": item.get("id", ""),
            "title": title,
            "keyword": keyword,
            "source": item.get("source", ""),
            "category": item.get("category", "top"),
            "url": url,
            "published_at": item.get("published_at", ""),
            "metric_label": item.get("metric_label") or item.get("traffic") or "",
            "authors": item.get("authors", ""),
            "overview": overview,
            "bullets": bullets,
            "tags": top_tags,
            "related_articles": related_articles,
            "fetched_live": fetched_live or bool(item.get("full_abstract")),
        }

        with self._lock:
            if len(self._cache) > 300:
                self._cache.clear()
            self._cache[cache_key] = result
        return result


def _find_related_articles(
    item: dict[str, Any],
    region_articles: list[dict[str, Any]],
    related_from_feed: list[dict[str, str]],
) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    seen_urls: set[str] = {item.get("url", "")}
    seen_titles: set[str] = {(item.get("title") or "").lower()}

    for rn in related_from_feed:
        t = rn.get("title", "")
        u = rn.get("url", "")
        if t and t.lower() not in seen_titles and u not in seen_urls:
            seen_titles.add(t.lower())
            seen_urls.add(u)
            out.append({"title": t, "url": u, "source": rn.get("source", "")})

    query_tokens = {
        t.lower()
        for t in _extract_tokens(f"{item.get('keyword', '')} {item.get('title', '')}")
        if len(t) >= 2
    }
    if not query_tokens:
        return out[:4]

    scored: list[tuple[int, dict[str, Any]]] = []
    for art in region_articles:
        if art.get("id") == item.get("id") or art.get("url") in seen_urls:
            continue
        art_tokens = {
            t.lower()
            for t in _extract_tokens(f"{art.get('title', '')} {art.get('summary', '')}")
        }
        overlap = len(query_tokens & art_tokens)
        if overlap >= 1:
            scored.append((overlap, art))

    scored.sort(key=lambda x: (x[0], x[1].get("score", 0)), reverse=True)
    for _, art in scored[:4]:
        if len(out) >= 4:
            break
        out.append(
            {
                "id": art.get("id", ""),
                "title": art.get("title", ""),
                "url": art.get("url", ""),
                "source": art.get("source", ""),
            }
        )
    return out[:4]
