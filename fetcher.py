"""
RSS / Trend / Research Paper fetcher for Daily Trend Pulse (Japan & World).
Supports general trends, news categories, Power Electronics, and DWPT.
Uses only Python standard library so no external packages are required.
"""

from __future__ import annotations

import concurrent.futures
import email.utils
import hashlib
import html
import json
import re
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/124.0.0.0 Safari/537.36 DailyTrendPulse/2.0"
)


def _gnews_search_url(query: str, hl: str, gl: str, ceid: str) -> str:
    q = urllib.parse.quote(query)
    return f"https://news.google.com/rss/search?q={q}&hl={hl}&gl={gl}&ceid={ceid}"


def _arxiv_query_url(query: str, max_results: int = 12) -> str:
    q = urllib.parse.quote(query)
    return (
        f"https://export.arxiv.org/api/query?search_query={q}"
        f"&sortBy=submittedDate&sortOrder=descending&max_results={max_results}"
    )


REGION_META: dict[str, dict[str, str]] = {
    "jp": {"label": "日本", "flag": "🇯🇵", "title_suffix": "JP"},
    "world": {"label": "世界", "flag": "🌍", "title_suffix": "Global"},
}

CATEGORY_META: dict[str, dict[str, str]] = {
    "all": {"label": "すべて", "icon": "✨"},
    "trends": {"label": "急上昇", "icon": "🔥"},
    "power_electronics": {"label": "パワエレ", "icon": "⚡"},
    "dwpt": {"label": "DWPT", "icon": "🔋"},
    "x_twitter": {"label": "Twitter(X)", "icon": "𝕏"},
    "instagram": {"label": "Instagram", "icon": "📸"},
    "tiktok": {"label": "TikTok", "icon": "🎵"},
    "top": {"label": "総合", "icon": "📰"},
    "tech": {"label": "テクノロジー", "icon": "💻"},
    "business": {"label": "ビジネス", "icon": "💼"},
    "entertainment": {"label": "エンタメ", "icon": "🎬"},
    "sports": {"label": "スポーツ", "icon": "⚽"},
}

FEEDS_BY_REGION: dict[str, list[dict[str, str]]] = {
    "jp": [
        {
            "id": "jp_google_trends",
            "name": "Google トレンド (JP)",
            "category": "trends",
            "url": "https://trends.google.co.jp/trending/rss?geo=JP",
            "kind": "google_trends",
        },
        {
            "id": "jp_hatena_all",
            "name": "はてなブックマーク",
            "category": "trends",
            "url": "https://b.hatena.ne.jp/hotentry/all.rss",
            "kind": "hatena",
        },
        {
            "id": "jp_powerelec_gnews",
            "name": "パワエレ ニュース (JP)",
            "category": "power_electronics",
            "url": _gnews_search_url(
                "パワーエレクトロニクス OR パワー半導体 OR SiC OR GaN OR インバータ",
                "ja",
                "JP",
                "JP:ja",
            ),
            "kind": "google_news",
        },
        {
            "id": "jp_powerelec_ev",
            "name": "EV・電力変換ニュース (JP)",
            "category": "power_electronics",
            "url": _gnews_search_url(
                "パワーデバイス OR DC-DCコンバータ OR 電力変換 OR SiCウエハ",
                "ja",
                "JP",
                "JP:ja",
            ),
            "kind": "google_news",
        },
        {
            "id": "jp_dwpt_gnews",
            "name": "DWPT・走行中給電 (JP)",
            "category": "dwpt",
            "url": _gnews_search_url(
                "走行中給電 OR ワイヤレス給電 OR 非接触給電 OR 磁界共鳴給電 OR DWPT",
                "ja",
                "JP",
                "JP:ja",
            ),
            "kind": "google_news",
        },
        {
            "id": "jp_dwpt_arxiv",
            "name": "arXiv DWPT/WPT論文",
            "category": "dwpt",
            "url": _arxiv_query_url(
                'all:"dynamic wireless power transfer" OR all:"wireless power transfer" OR all:"inductive power transfer"',
                max_results=10,
            ),
            "kind": "arxiv",
        },
        {
            "id": "jp_x_twitter",
            "name": "Twitter(X) トレンド (JP)",
            "category": "x_twitter",
            "url": _gnews_search_url(
                '("Xトレンド" OR "Twitter トレンド" OR "Xで話題" OR "X バズ" OR "旧Twitter") when:3d',
                "ja",
                "JP",
                "JP:ja",
            ),
            "kind": "google_news",
        },
        {
            "id": "jp_instagram",
            "name": "Instagram トレンド (JP)",
            "category": "instagram",
            "url": _gnews_search_url(
                '(インスタグラム OR インスタ OR Instagram) (話題 OR 流行 OR トレンド OR バズ OR リール) when:7d',
                "ja",
                "JP",
                "JP:ja",
            ),
            "kind": "google_news",
        },
        {
            "id": "jp_tiktok",
            "name": "TikTok トレンド (JP)",
            "category": "tiktok",
            "url": _gnews_search_url(
                'TikTok (流行 OR バズ OR トレンド OR 話題 OR 音源 OR ダンス) when:7d',
                "ja",
                "JP",
                "JP:ja",
            ),
            "kind": "google_news",
        },
        {
            "id": "jp_nhk_top",
            "name": "NHK ニュース",
            "category": "top",
            "url": "https://www.nhk.or.jp/rss/news/cat0.xml",
            "kind": "rss",
        },
        {
            "id": "jp_google_news_top",
            "name": "Google ニュース (JP)",
            "category": "top",
            "url": "https://news.google.com/rss?hl=ja&gl=JP&ceid=JP:ja",
            "kind": "google_news",
        },
        {
            "id": "jp_hatena_it",
            "name": "はてブ IT",
            "category": "tech",
            "url": "https://b.hatena.ne.jp/hotentry/it.rss",
            "kind": "hatena",
        },
        {
            "id": "jp_zenn_trend",
            "name": "Zenn トレンド",
            "category": "tech",
            "url": "https://zenn.dev/feed",
            "kind": "rss",
        },
        {
            "id": "jp_nhk_business",
            "name": "NHK 経済",
            "category": "business",
            "url": "https://www.nhk.or.jp/rss/news/cat5.xml",
            "kind": "rss",
        },
        {
            "id": "jp_hatena_ent",
            "name": "はてブ エンタメ",
            "category": "entertainment",
            "url": "https://b.hatena.ne.jp/hotentry/entertainment.rss",
            "kind": "hatena",
        },
        {
            "id": "jp_nhk_sports",
            "name": "NHK スポーツ",
            "category": "sports",
            "url": "https://www.nhk.or.jp/rss/news/cat7.xml",
            "kind": "rss",
        },
    ],
    "world": [
        {
            "id": "world_google_trends",
            "name": "Google Trends (US/Global)",
            "category": "trends",
            "url": "https://trends.google.com/trending/rss?geo=US",
            "kind": "google_trends",
        },
        {
            "id": "world_hn_front",
            "name": "Hacker News",
            "category": "trends",
            "url": "https://hnrss.org/frontpage?count=18",
            "kind": "rss",
        },
        {
            "id": "world_powerelec_news",
            "name": "Power Electronics News",
            "category": "power_electronics",
            "url": "https://www.powerelectronicsnews.com/feed/",
            "kind": "rss",
        },
        {
            "id": "world_powerelec_gnews",
            "name": "Google News Power Electronics",
            "category": "power_electronics",
            "url": _gnews_search_url(
                '"power electronics" OR "SiC MOSFET" OR "GaN power" OR "power semiconductor" OR "EV inverter"',
                "en-US",
                "US",
                "US:en",
            ),
            "kind": "google_news",
        },
        {
            "id": "world_powerelec_arxiv",
            "name": "arXiv Power Electronics",
            "category": "power_electronics",
            "url": _arxiv_query_url(
                'all:"power electronics" OR all:"SiC MOSFET" OR all:"GaN converter" OR all:"DC-DC converter"',
                max_results=10,
            ),
            "kind": "arxiv",
        },
        {
            "id": "world_dwpt_gnews",
            "name": "Google News DWPT & Wireless EV",
            "category": "dwpt",
            "url": _gnews_search_url(
                '"dynamic wireless power transfer" OR "wireless EV charging" OR "inductive charging road" OR "DWPT"',
                "en-US",
                "US",
                "US:en",
            ),
            "kind": "google_news",
        },
        {
            "id": "world_dwpt_arxiv",
            "name": "arXiv DWPT / WPT Papers",
            "category": "dwpt",
            "url": _arxiv_query_url(
                'all:"dynamic wireless power transfer" OR all:"wireless power transfer" OR all:"inductive power transfer"',
                max_results=12,
            ),
            "kind": "arxiv",
        },
        {
            "id": "world_x_twitter",
            "name": "Twitter(X) Trends (Global)",
            "category": "x_twitter",
            "url": _gnews_search_url(
                '("trending on X" OR "viral on Twitter" OR "X trending" OR "Twitter viral") when:3d',
                "en-US",
                "US",
                "US:en",
            ),
            "kind": "google_news",
        },
        {
            "id": "world_instagram",
            "name": "Instagram Trends (Global)",
            "category": "instagram",
            "url": _gnews_search_url(
                '("Instagram trend" OR "viral on Instagram" OR "Instagram Reels") when:7d',
                "en-US",
                "US",
                "US:en",
            ),
            "kind": "google_news",
        },
        {
            "id": "world_tiktok",
            "name": "TikTok Trends (Global)",
            "category": "tiktok",
            "url": _gnews_search_url(
                '("TikTok trend" OR "viral on TikTok" OR "TikTok viral") when:7d',
                "en-US",
                "US",
                "US:en",
            ),
            "kind": "google_news",
        },
        {
            "id": "world_bbc_top",
            "name": "BBC World News",
            "category": "top",
            "url": "https://feeds.bbci.co.uk/news/world/rss.xml",
            "kind": "rss",
        },
        {
            "id": "world_gnews_top",
            "name": "Google News World",
            "category": "top",
            "url": "https://news.google.com/rss/headlines/section/topic/WORLD?hl=en-US&gl=US&ceid=US:en",
            "kind": "google_news",
        },
        {
            "id": "world_gnews_tech",
            "name": "Google News Tech",
            "category": "tech",
            "url": "https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=en-US&gl=US&ceid=US:en",
            "kind": "google_news",
        },
        {
            "id": "world_bbc_biz",
            "name": "BBC Business",
            "category": "business",
            "url": "https://feeds.bbci.co.uk/news/business/rss.xml",
            "kind": "rss",
        },
        {
            "id": "world_gnews_ent",
            "name": "Google News Entertainment",
            "category": "entertainment",
            "url": "https://news.google.com/rss/headlines/section/topic/ENTERTAINMENT?hl=en-US&gl=US&ceid=US:en",
            "kind": "google_news",
        },
        {
            "id": "world_bbc_sport",
            "name": "BBC Sport",
            "category": "sports",
            "url": "https://feeds.bbci.co.uk/sport/rss.xml",
            "kind": "rss",
        },
    ],
}

# Backwards-compatible alias
FEEDS = FEEDS_BY_REGION["jp"]

JOB_HUNTING_FEEDS: list[dict[str, str]] = [
    {
        "id": "job_intern_jp",
        "name": "インターン・早期選考ニュース",
        "category": "job_intern",
        "url": _gnews_search_url(
            "インターンシップ OR 早期選考 OR 新卒採用 OR 就活 27卒 OR 28卒",
            "ja",
            "JP",
            "JP:ja",
        ),
        "kind": "google_news",
    },
    {
        "id": "job_eng_jp",
        "name": "理系・メーカー・初任給ニュース",
        "category": "job_salary",
        "url": _gnews_search_url(
            "初任給 引き上げ OR 技術職 新卒採用 OR メーカー インターン OR エンジニア 新卒",
            "ja",
            "JP",
            "JP:ja",
        ),
        "kind": "google_news",
    },
]


def fetch_job_hunting_news(timeout: float = 8.0) -> list[dict[str, Any]]:
    """Fetch daily job-hunting / internship / starting salary news in Japan."""
    items: list[dict[str, Any]] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        for res in pool.map(lambda cfg: fetch_single_feed(cfg, timeout), JOB_HUNTING_FEEDS):
            items.extend(res.get("articles", []))
    seen: set[str] = set()
    deduped: list[dict[str, Any]] = []
    for it in items:
        key = re.sub(r"\W+", "", (it.get("title") or "").lower())[:44]
        if key and key not in seen:
            seen.add(key)
            deduped.append(it)
    return deduped[:20]


def _extract_structured_company_fields(
    company_name: str,
    wiki_summary: str,
    grouped: dict[str, list[dict[str, Any]]],
) -> dict[str, str]:
    """
    Derive editable field suggestions from fetched Wikipedia summary & news items
    so auto-research can pre-populate the user's own company comparison fields.
    """
    suggested: dict[str, str] = {}
    w = wiki_summary or ""

    # 1. Industry / Business Growth from Wikipedia & news
    if w:
        first_sent = w.split("。")[0] + ("。" if "。" in w else "")
        if any(k in w for k in ("重電", "電機", "電気機器", "半導体", "パワー")):
            suggested["industry"] = "電機・パワーエレクトロニクス"
        elif any(k in w for k in ("自動車", "輸送用機器", "モビリティ", "自動車部品")):
            suggested["industry"] = "自動車・EVモビリティ"
        elif any(k in w for k in ("IT", "ソフトウェア", "通信", "情報")):
            suggested["industry"] = "IT・通信・テック"
        elif any(k in w for k in ("機械", "プラント", "鉄鋼", "素材", "化学")):
            suggested["industry"] = "重工・プラント・素材"

        # Location hint from Wikipedia
        loc_m = re.search(r"((?:東京都|神奈川県|愛知県|大阪府|兵庫県|京都府|茨城県|千葉県|埼玉県|静岡県|福岡県)[^、。]{0,16})", w)
        if loc_m:
            suggested["locationTransfer"] = f"[自動取得] 本社・拠点目安: {loc_m.group(1)}（配属地・転勤有無は要確認）"

        # Business growth summary
        biz_news = [a["title"] for a in grouped.get("news", [])[:2] if a.get("title")]
        biz_parts = [f"[自動取得] {first_sent}"]
        if biz_news:
            biz_parts.append("最近の動向: " + " / ".join(biz_news))
        suggested["businessGrowth"] = " ".join(biz_parts)[:280]

    # 2. Intern / Selection details from auto-fetched news
    intern_titles = [a["title"] for a in grouped.get("intern", [])[:2] if a.get("title")]
    if intern_titles:
        suggested["internDetail"] = "[自動取得] " + " / ".join(intern_titles)[:220]

    sel_titles = [a["title"] for a in grouped.get("selection", [])[:2] if a.get("title")]
    if sel_titles:
        suggested["mainDetail"] = "[自動取得] " + " / ".join(sel_titles)[:220]

    # 3. Salary / PhD treatment hints from news
    sal_hits = [
        a["title"]
        for a in (grouped.get("news", []) + grouped.get("selection", []))
        if any(k in a.get("title", "") for k in ("初任給", "賃上げ", "年収", "給与", "博士", "手当"))
    ]
    if sal_hits:
        suggested["phdSalaryLevel"] = "[自動取得] " + " / ".join(sal_hits[:2])[:220]

    # 4. R&D / Global hints from news
    rd_hits = [
        a["title"]
        for a in grouped.get("news", [])
        if any(k in a.get("title", "") for k in ("研究", "開発", "R&D", "技術", "SiC", "GaN", "AI", "EV", "脱炭素", "UPS"))
    ]
    if rd_hits:
        suggested["rdActualContent"] = "[自動取得] 関連技術トピック: " + " / ".join(rd_hits[:2])[:220]

    return suggested


def fetch_company_research(company_name: str, timeout: float = 8.0) -> dict[str, Any]:
    """
    Automatically search and structure internship, early/main selection, and salary/trend
    information for a specific registered company, plus editable suggested_fields.
    """
    clean_name = (company_name or "").strip()
    now_iso = datetime.now().astimezone().isoformat()
    if not clean_name:
        return {
            "company": "",
            "fetched_at": now_iso,
            "wiki_summary": "",
            "intern": [],
            "selection": [],
            "news": [],
            "links": {},
            "suggested_fields": {},
        }

    feeds = [
        {
            "id": "co_intern",
            "name": "インターン情報",
            "category": "intern",
            "url": _gnews_search_url(
                f'"{clean_name}" (インターン OR インターンシップ OR 1day OR 仕事体験)',
                "ja",
                "JP",
                "JP:ja",
            ),
            "kind": "google_news",
        },
        {
            "id": "co_selection",
            "name": "選考・募集要項",
            "category": "selection",
            "url": _gnews_search_url(
                f'"{clean_name}" (新卒採用 OR 博士採用 OR ジョブマッチ OR 早期選考 OR 募集要項)',
                "ja",
                "JP",
                "JP:ja",
            ),
            "kind": "google_news",
        },
        {
            "id": "co_news",
            "name": "待遇・研究開発・事業",
            "category": "news",
            "url": _gnews_search_url(
                f'"{clean_name}" (初任給 OR 賃上げ OR 研究開発 OR パワー半導体 OR 脱炭素 OR UPS)',
                "ja",
                "JP",
                "JP:ja",
            ),
            "kind": "google_news",
        },
    ]

    grouped: dict[str, list[dict[str, Any]]] = {"intern": [], "selection": [], "news": []}
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        for res in pool.map(lambda cfg: fetch_single_feed(cfg, timeout), feeds):
            cat = res.get("category", "news")
            items = []
            for a in res.get("articles", [])[:6]:
                items.append(
                    {
                        "title": a.get("title", ""),
                        "url": a.get("url", ""),
                        "source": a.get("source", ""),
                        "published_at": a.get("published_at", ""),
                    }
                )
            grouped[cat] = items

    wiki_summary = ""
    try:
        w_url = f"https://ja.wikipedia.org/api/rest_v1/page/summary/{urllib.parse.quote(clean_name)}"
        req = urllib.request.Request(w_url, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=4.0) as resp:
            w_data = json.loads(resp.read().decode("utf-8"))
            wiki_summary = (w_data.get("extract") or "")[:320]
    except Exception:
        wiki_summary = ""

    suggested_fields = _extract_structured_company_fields(clean_name, wiki_summary, grouped)

    q_enc = urllib.parse.quote(clean_name)
    links = {
        "official_recruit": f"https://www.google.com/search?q={q_enc}+%E6%96%B0%E5%8D%92%E6%8E%A1%E7%94%A8+%E5%8D%9A%E5%A3%AB+%E5%8B%9F%E9%9B%86%E8%A6%81%E9%A0%85",
        "intern_search": f"https://www.google.com/search?q={q_enc}+%E3%82%A4%E3%83%B3%E3%82%BF%E3%83%BC%E3%83%B3%E3%82%B7%E3%83%83%E3%83%97+%E6%8A%80%E8%A1%93%E7%B3%BB",
        "early_search": f"https://www.google.com/search?q={q_enc}+%E3%82%B8%E3%83%A7%E3%83%96%E3%83%9E%E3%83%83%E3%83%81+%E6%97%A9%E6%9C%9F%E9%81%B8%E8%80%83",
        "salary_search": f"https://www.google.com/search?q={q_enc}+%E5%8D%9A%E5%A3%AB+%E5%88%9D%E4%BB%BB%E7%B5%A6+%E5%B9%B4%E9%96%93%E4%BC%91%E6%97%A5+%E7%A0%94%E7%A9%B6%E9%96%8B%E7%99%BA%E8%B2%BB",
    }

    return {
        "company": clean_name,
        "fetched_at": now_iso,
        "wiki_summary": wiki_summary,
        "intern": grouped["intern"],
        "selection": grouped["selection"],
        "news": grouped["news"],
        "links": links,
        "suggested_fields": suggested_fields,
    }

HTML_TAG_RE = re.compile(r"<[^>]+>")
WHITESPACE_RE = re.compile(r"\s+")


def clean_text(raw: str | None, max_len: int = 240) -> str:
    if not raw:
        return ""
    text = html.unescape(raw)
    text = HTML_TAG_RE.sub(" ", text)
    text = WHITESPACE_RE.sub(" ", text).strip()
    if max_len > 0 and len(text) > max_len:
        return text[: max_len - 1].rstrip() + "…"
    return text


def parse_pub_date(raw: str | None) -> str:
    if not raw:
        return datetime.now().astimezone().isoformat()
    raw = raw.strip()
    try:
        dt = email.utils.parsedate_to_datetime(raw)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone().isoformat()
    except Exception:
        pass
    try:
        iso_str = raw.replace("Z", "+00:00")
        dt = datetime.fromisoformat(iso_str)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone().isoformat()
    except Exception:
        return datetime.now().astimezone().isoformat()


def parse_traffic_score(traffic: str | None) -> int:
    if not traffic:
        return 0
    s = traffic.upper().replace(",", "").replace("+", "").strip()
    try:
        if s.endswith("M"):
            return int(float(s[:-1]) * 1_000_000)
        if s.endswith("K"):
            return int(float(s[:-1]) * 1_000)
        return int(float(s))
    except ValueError:
        return 0


def _local_name(tag: str) -> str:
    if "}" in tag:
        return tag.rsplit("}", 1)[1]
    return tag


def _find_child_text(elem: ET.Element, local_names: tuple[str, ...]) -> str:
    for child in elem:
        if _local_name(child.tag) in local_names and child.text:
            return child.text.strip()
    return ""


def make_item_id(title: str, url: str) -> str:
    digest = hashlib.sha1(f"{title}|{url}".encode("utf-8")).hexdigest()
    return digest[:12]


def parse_feed_xml(xml_bytes: bytes, feed_cfg: dict[str, str]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """
    Parse an RSS/Atom/RDF/arXiv feed into (articles, trend_keywords).
    """
    articles: list[dict[str, Any]] = []
    trend_keywords: list[dict[str, Any]] = []

    root = ET.fromstring(xml_bytes)
    kind = feed_cfg["kind"]
    category = feed_cfg["category"]
    source_name = feed_cfg["name"]

    items = [el for el in root.iter() if _local_name(el.tag) in ("item", "entry")]

    for idx, item in enumerate(items[:20]):
        title = clean_text(_find_child_text(item, ("title",)), max_len=160)
        if not title:
            continue

        link = _find_child_text(item, ("link",))
        if not link:
            for child in item:
                if _local_name(child.tag) == "link" and child.attrib.get("href"):
                    rel = child.attrib.get("rel", "alternate")
                    if rel == "alternate" or not link:
                        link = child.attrib["href"].strip()
                        if rel == "alternate":
                            break

        pub_raw = _find_child_text(item, ("pubDate", "published", "updated", "date"))
        published_at = parse_pub_date(pub_raw)
        raw_desc = _find_child_text(item, ("description", "summary", "content"))
        summary = clean_text(raw_desc, max_len=240)
        full_abstract = clean_text(raw_desc, max_len=1400) if kind == "arxiv" else ""

        image_url = ""
        for child in item:
            lname = _local_name(child.tag)
            if lname in ("enclosure", "content", "thumbnail") and child.attrib.get("url"):
                mime = child.attrib.get("type", "")
                if not mime or mime.startswith("image/"):
                    image_url = child.attrib["url"]
                    break
            if lname == "picture" and child.text:
                image_url = child.text.strip()
                break

        if kind == "google_trends":
            approx_traffic = _find_child_text(item, ("approx_traffic",))
            score = max(parse_traffic_score(approx_traffic), 1000 - idx * 30)

            related_news: list[dict[str, str]] = []
            for child in item:
                if _local_name(child.tag) == "news_item":
                    r_title = clean_text(_find_child_text(child, ("news_item_title",)), max_len=150)
                    r_url = _find_child_text(child, ("news_item_url",))
                    r_src = clean_text(_find_child_text(child, ("news_item_source",)), max_len=40)
                    r_snip = clean_text(_find_child_text(child, ("news_item_snippet",)), max_len=220)
                    if r_title:
                        related_news.append(
                            {
                                "title": r_title,
                                "url": r_url,
                                "source": r_src or source_name,
                                "snippet": r_snip,
                            }
                        )

            first_news = related_news[0] if related_news else {}
            related_title = first_news.get("title", "")
            related_url = first_news.get("url", "")
            related_source = first_news.get("source", "") or source_name
            related_snippet = first_news.get("snippet", "")
            fallback_url = link or f"https://www.google.com/search?q={urllib.parse.quote(title)}"
            best_url = related_url or fallback_url

            auto_summary = (
                related_snippet
                or summary
                or f"急上昇ワード「{title}」（推定検索ボリューム: {approx_traffic or '急上昇'}）。"
                + (f"主な関連報道: {related_title}" if related_title else "")
            )

            art_id = make_item_id(related_title or title, best_url)

            trend_keywords.append(
                {
                    "id": art_id,
                    "keyword": title,
                    "traffic": approx_traffic or "急上昇",
                    "score": score,
                    "url": best_url,
                    "headline": related_title or title,
                    "summary": auto_summary,
                    "source": related_source,
                    "image": image_url,
                    "related_news": related_news,
                    "category": category,
                }
            )

            articles.append(
                {
                    "id": art_id,
                    "title": related_title or f"【急上昇】{title}",
                    "trend_keyword": title,
                    "summary": auto_summary,
                    "url": best_url,
                    "source": related_source,
                    "category": category,
                    "published_at": published_at,
                    "metric_label": f"🔥 {approx_traffic}" if approx_traffic else "🔥 急上昇",
                    "score": score + 5000,
                    "image": image_url,
                    "related_news": related_news,
                }
            )
            continue

        if kind == "hatena":
            bm_text = _find_child_text(item, ("bookmarkcount",))
            bm_count = int(bm_text) if bm_text.isdigit() else 0
            metric_label = f"🔖 {bm_count} users" if bm_count else "🔖 注目"
            art_id = make_item_id(title, link)
            articles.append(
                {
                    "id": art_id,
                    "title": title,
                    "summary": summary,
                    "url": link,
                    "source": source_name,
                    "category": category,
                    "published_at": published_at,
                    "metric_label": metric_label,
                    "score": bm_count * 10 + max(0, 300 - idx * 10),
                    "image": image_url,
                }
            )
            if category == "trends" and bm_count >= 50:
                short_kw = title.split(" - ")[0].split("｜")[0].strip()
                if len(short_kw) > 26:
                    short_kw = short_kw[:25] + "…"
                trend_keywords.append(
                    {
                        "id": art_id,
                        "keyword": short_kw,
                        "traffic": f"{bm_count} users",
                        "score": bm_count * 5,
                        "url": link,
                        "headline": title,
                        "summary": summary,
                        "source": source_name,
                        "image": image_url,
                        "related_news": [],
                        "category": category,
                    }
                )
            continue

        if kind == "arxiv":
            authors = []
            for child in item:
                if _local_name(child.tag) == "author":
                    name = _find_child_text(child, ("name",))
                    if name:
                        authors.append(name)
            author_str = ", ".join(authors[:3]) + (" et al." if len(authors) > 3 else "")
            art_id = make_item_id(title, link)
            articles.append(
                {
                    "id": art_id,
                    "title": title,
                    "summary": summary,
                    "full_abstract": full_abstract,
                    "authors": author_str,
                    "url": link,
                    "source": f"{source_name}" + (f" ({author_str})" if author_str else ""),
                    "category": category,
                    "published_at": published_at,
                    "metric_label": "📄 最新論文",
                    "score": max(180, 420 - idx * 12),
                    "image": "",
                }
            )
            continue

        if kind == "google_news":
            item_source = source_name
            if " - " in title:
                parts = title.rsplit(" - ", 1)
                if len(parts[1]) <= 38:
                    title, item_source = parts[0].strip(), parts[1].strip()
            # Clean Google News HTML description snippet if informative
            desc_clean = clean_text(raw_desc, max_len=200)
            if desc_clean.lower().startswith(title[:20].lower()):
                desc_clean = ""
            art_id = make_item_id(title, link)
            badge_map = {
                "power_electronics": "⚡ パワエレ",
                "dwpt": "🔋 DWPT",
                "x_twitter": "𝕏 Xで話題",
                "instagram": "📸 インスタ",
                "tiktok": "🎵 TikTok",
            }
            badge = badge_map.get(category, "📰 注目")
            articles.append(
                {
                    "id": art_id,
                    "title": title,
                    "summary": desc_clean,
                    "url": link,
                    "source": item_source,
                    "category": category,
                    "published_at": published_at,
                    "metric_label": badge,
                    "score": max(120, 360 - idx * 10),
                    "image": image_url,
                }
            )
            continue

        # Standard RSS / Atom
        art_id = make_item_id(title, link)
        badge = (
            "⚡ パワエレ"
            if category == "power_electronics"
            else ("🔋 DWPT" if category == "dwpt" else "📌 新着")
        )
        articles.append(
            {
                "id": art_id,
                "title": title,
                "summary": summary,
                "url": link,
                "source": source_name,
                "category": category,
                "published_at": published_at,
                "metric_label": badge,
                "score": max(90, 300 - idx * 8),
                "image": image_url,
            }
        )

    return articles, trend_keywords


def fetch_single_feed(feed_cfg: dict[str, str], timeout: float = 9.0) -> dict[str, Any]:
    req = urllib.request.Request(
        feed_cfg["url"],
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml, */*",
            "Accept-Language": "ja,en-US;q=0.9,en;q=0.8",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read()
        articles, keywords = parse_feed_xml(raw, feed_cfg)
        return {
            "id": feed_cfg["id"],
            "name": feed_cfg["name"],
            "category": feed_cfg["category"],
            "ok": True,
            "count": len(articles),
            "articles": articles,
            "keywords": keywords,
            "error": None,
        }
    except (urllib.error.URLError, TimeoutError, ET.ParseError, OSError) as exc:
        return {
            "id": feed_cfg["id"],
            "name": feed_cfg["name"],
            "category": feed_cfg["category"],
            "ok": False,
            "count": 0,
            "articles": [],
            "keywords": [],
            "error": str(exc),
        }


def build_offline_region(region: str, edition_date: str, now_iso: str) -> dict[str, Any]:
    region_label = REGION_META.get(region, {}).get("label", region)
    sample_articles = [
        {
            "id": f"offline-{region}-1",
            "title": f"[{region_label}] ネットワーク未接続のためオフライン表示中です（「更新」で再取得できます）",
            "summary": "毎日0:00に自動で日本・世界のトレンド、パワエレ、DWPTニュースと最新論文を取得します。",
            "url": "https://trends.google.co.jp/trending?geo=JP",
            "source": "TrendPulse システム",
            "category": "trends",
            "published_at": now_iso,
            "metric_label": "📡 オフライン",
            "score": 9999,
            "image": "",
        },
        {
            "id": f"offline-{region}-2",
            "title": f"[{region_label}] パワーエレクトロニクス（SiC/GaN・インバータ）トレンド待機中",
            "summary": "オンライン接続時にパワエレ関連の最新ニュース・arXiv論文を自動取得します。",
            "url": "https://www.powerelectronicsnews.com/",
            "source": "TrendPulse ガイド",
            "category": "power_electronics",
            "published_at": now_iso,
            "metric_label": "⚡ パワエレ",
            "score": 500,
            "image": "",
        },
        {
            "id": f"offline-{region}-3",
            "title": f"[{region_label}] DWPT（走行中ワイヤレス給電）トレンド待機中",
            "summary": "オンライン接続時に走行中給電・ワイヤレス給電の最新ニュース・arXiv論文を自動取得します。",
            "url": "https://arxiv.org/",
            "source": "TrendPulse ガイド",
            "category": "dwpt",
            "published_at": now_iso,
            "metric_label": "🔋 DWPT",
            "score": 500,
            "image": "",
        },
    ]
    sample_keywords = [
        {
            "id": f"offline-{region}-1",
            "keyword": f"{region_label}トレンド待機中",
            "traffic": "自動取得",
            "score": 100,
            "url": "https://trends.google.co.jp/trending?geo=JP",
            "headline": "オンライン接続時に最新急上昇ワードを表示します",
            "summary": "右上の「更新」ボタンを押すと最新フィードから取得します。",
            "source": "TrendPulse",
            "image": "",
            "related_news": [],
            "category": "trends",
        }
    ]
    return {
        "region": region,
        "is_offline": True,
        "summary": {
            "total_articles": len(sample_articles),
            "total_trends": len(sample_keywords),
            "feeds_ok": 0,
            "feeds_total": len(FEEDS_BY_REGION.get(region, [])),
        },
        "trends": sample_keywords,
        "articles": sample_articles,
        "feed_status": [],
    }


def fetch_region_data(
    region: str,
    feeds: list[dict[str, str]] | None = None,
    timeout: float = 9.0,
) -> dict[str, Any]:
    target_feeds = feeds if feeds is not None else FEEDS_BY_REGION.get(region, FEEDS_BY_REGION["jp"])
    now_local = datetime.now().astimezone()
    edition_date = now_local.strftime("%Y-%m-%d")
    now_iso = now_local.isoformat()

    all_articles: list[dict[str, Any]] = []
    all_keywords: list[dict[str, Any]] = []
    feed_status: list[dict[str, Any]] = []

    with concurrent.futures.ThreadPoolExecutor(max_workers=min(10, max(1, len(target_feeds)))) as pool:
        futures = [pool.submit(fetch_single_feed, cfg, timeout) for cfg in target_feeds]
        for fut in concurrent.futures.as_completed(futures):
            res = fut.result()
            feed_status.append(
                {
                    "id": res["id"],
                    "name": res["name"],
                    "category": res["category"],
                    "ok": res["ok"],
                    "count": res["count"],
                    "error": res["error"],
                }
            )
            all_articles.extend(res["articles"])
            all_keywords.extend(res["keywords"])

    feeds_ok = sum(1 for s in feed_status if s["ok"])

    if not all_articles:
        fallback = build_offline_region(region, edition_date, now_iso)
        fallback["feed_status"] = sorted(feed_status, key=lambda x: x["name"])
        return fallback

    # Deduplicate articles while preserving balanced representation across categories
    seen_keys: set[str] = set()
    deduped_articles: list[dict[str, Any]] = []
    all_articles.sort(key=lambda a: (a["score"], a["published_at"]), reverse=True)
    for art in all_articles:
        norm_title = re.sub(r"\W+", "", art["title"].lower())[:52]
        norm_url = art["url"].split("?")[0].rstrip("/")
        if norm_title in seen_keys or (norm_url and norm_url in seen_keys):
            continue
        seen_keys.add(norm_title)
        if norm_url:
            seen_keys.add(norm_url)
        art["region"] = region
        deduped_articles.append(art)

    # Deduplicate trend keywords
    seen_kw: set[str] = set()
    deduped_keywords: list[dict[str, Any]] = []
    all_keywords.sort(key=lambda k: k["score"], reverse=True)
    for kw in all_keywords:
        norm = kw["keyword"].strip().lower()
        if not norm or norm in seen_kw:
            continue
        seen_kw.add(norm)
        kw["region"] = region
        deduped_keywords.append(kw)

    # Cap per category to keep JSON fast & balanced (up to 40 per category)
    cat_counts: dict[str, int] = {}
    balanced_articles: list[dict[str, Any]] = []
    for art in deduped_articles:
        cat = art.get("category", "top")
        if cat_counts.get(cat, 0) >= 40:
            continue
        cat_counts[cat] = cat_counts.get(cat, 0) + 1
        balanced_articles.append(art)

    final_keywords = deduped_keywords[:24]

    return {
        "region": region,
        "is_offline": False,
        "summary": {
            "total_articles": len(balanced_articles),
            "total_trends": len(final_keywords),
            "feeds_ok": feeds_ok,
            "feeds_total": len(target_feeds),
        },
        "trends": final_keywords,
        "articles": balanced_articles,
        "feed_status": sorted(feed_status, key=lambda x: x["name"]),
    }


def fetch_daily_snapshot(
    feeds: list[dict[str, str]] | None = None,
    timeout: float = 9.0,
) -> dict[str, Any]:
    """
    Fetch both Japan ('jp') and World ('world') editions in parallel and
    produce a unified daily snapshot.
    """
    now_local = datetime.now().astimezone()
    edition_date = now_local.strftime("%Y-%m-%d")
    now_iso = now_local.isoformat()

    if feeds is not None:
        jp_data = fetch_region_data("jp", feeds=feeds, timeout=timeout)
        world_data = build_offline_region("world", edition_date, now_iso)
        job_news: list[dict[str, Any]] = []
    else:
        with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
            f_jp = pool.submit(fetch_region_data, "jp", None, timeout)
            f_world = pool.submit(fetch_region_data, "world", None, timeout)
            f_job = pool.submit(fetch_job_hunting_news, timeout)
            jp_data = f_jp.result()
            world_data = f_world.result()
            job_news = f_job.result()

    all_offline = jp_data["is_offline"] and world_data["is_offline"]
    total_articles = jp_data["summary"]["total_articles"] + world_data["summary"]["total_articles"]
    total_trends = jp_data["summary"]["total_trends"] + world_data["summary"]["total_trends"]
    feeds_ok = jp_data["summary"]["feeds_ok"] + world_data["summary"]["feeds_ok"]
    feeds_total = jp_data["summary"]["feeds_total"] + world_data["summary"]["feeds_total"]

    return {
        "schema_version": 2,
        "edition_date": edition_date,
        "updated_at": now_iso,
        "is_offline": all_offline,
        "summary": {
            "total_articles": total_articles,
            "total_trends": total_trends,
            "feeds_ok": feeds_ok,
            "feeds_total": feeds_total,
        },
        "regions": {
            "jp": jp_data,
            "world": world_data,
        },
        "job_news": job_news,
        # Legacy top-level mirror of 'jp' for backward compatibility
        "trends": jp_data["trends"],
        "articles": jp_data["articles"],
        "feed_status": jp_data["feed_status"],
    }


def extract_region_view(snapshot: dict[str, Any], region: str = "jp") -> dict[str, Any]:
    """Extract normalized region view from either v2 or legacy v1 snapshot."""
    reg = region if region in ("jp", "world") else "jp"
    if "regions" in snapshot and reg in snapshot["regions"]:
        return snapshot["regions"][reg]
    return {
        "region": "jp",
        "is_offline": snapshot.get("is_offline", False),
        "summary": snapshot.get("summary", {}),
        "trends": snapshot.get("trends", []),
        "articles": snapshot.get("articles", []),
        "feed_status": snapshot.get("feed_status", []),
    }


def save_snapshot(data_dir: Path, snapshot: dict[str, Any]) -> Path:
    data_dir.mkdir(parents=True, exist_ok=True)
    edition_date = snapshot["edition_date"]
    path = data_dir / f"{edition_date}.json"
    tmp_path = data_dir / f"{edition_date}.json.tmp"
    tmp_path.write_text(
        json.dumps(snapshot, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    tmp_path.replace(path)
    return path


def load_snapshot(data_dir: Path, edition_date: str) -> dict[str, Any] | None:
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", edition_date):
        return None
    path = data_dir / f"{edition_date}.json"
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None


def list_available_dates(data_dir: Path) -> list[str]:
    if not data_dir.exists():
        return []
    dates: list[str] = []
    for p in data_dir.glob("????-??-??.json"):
        dates.append(p.stem)
    return sorted(dates, reverse=True)
