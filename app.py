"""
Daily Trend Pulse - Web Server & CLI Entrypoint.
Serves the trend/news dashboard UI (Japan & World, Power Electronics, DWPT),
exposes JSON APIs including live trend/article summarization, and runs the
automatic daily midnight updater in the background.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import mimetypes
import re
import socket
import sys
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from english_generator import (
    generate_daily_english_lesson,
    list_english_dates,
    load_english_lesson,
    save_english_lesson,
)
from fetcher import (
    CATEGORY_META,
    REGION_META,
    extract_region_view,
    fetch_company_research,
    fetch_daily_snapshot,
    list_available_dates,
    load_snapshot,
    save_snapshot,
)
from qr_svg import generate_qr_svg
from scheduler import DailyUpdateScheduler
from summarizer import TrendSummarizer
from translator import EnToJaTranslator

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
DATA_DIR = BASE_DIR / "data"


def _split_tts_chunks(text: str, max_len: int = 175) -> list[str]:
    clean = re.sub(r"\s+", " ", text).strip()
    if not clean:
        return []
    sentences = re.split(r"(?<=[.!?])\s+", clean)
    chunks: list[str] = []
    cur = ""
    for sent in sentences:
        if len(sent) > max_len:
            words = sent.split(" ")
            for w in words:
                if len(cur) + len(w) + 1 > max_len and cur:
                    chunks.append(cur.strip())
                    cur = w
                else:
                    cur = f"{cur} {w}".strip()
        elif len(cur) + len(sent) + 1 > max_len and cur:
            chunks.append(cur.strip())
            cur = sent
        else:
            cur = f"{cur} {sent}".strip()
    if cur:
        chunks.append(cur.strip())
    return chunks[:12]


def synthesize_native_english_mp3(text: str, cache_dir: Path, lang: str = "en-US") -> bytes:
    """Fetch & cache native English MP3 audio so English never falls back to Japanese OS TTS."""
    clean = re.sub(r"\s+", " ", text).strip()[:1200]
    if not clean:
        return b""
    safe_lang = lang if lang in ("en-US", "en-GB", "en-AU") else "en-US"
    key = hashlib.sha1(f"{safe_lang}|{clean}".encode("utf-8")).hexdigest()
    cache_dir.mkdir(parents=True, exist_ok=True)
    cache_file = cache_dir / f"{key}.mp3"
    if cache_file.is_file() and cache_file.stat().st_size > 200:
        return cache_file.read_bytes()

    chunks = _split_tts_chunks(clean)
    audio_parts: list[bytes] = []
    for chunk in chunks:
        q = urllib.parse.quote(chunk)
        tts_url = f"https://translate.google.com/translate_tts?ie=UTF-8&tl={safe_lang}&client=tw-ob&q={q}"
        req = urllib.request.Request(
            tts_url,
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                "Referer": "https://translate.google.com/",
            },
        )
        with urllib.request.urlopen(req, timeout=8.0) as resp:
            audio_parts.append(resp.read())

    combined = b"".join(audio_parts)
    if combined:
        cache_file.write_bytes(combined)
    return combined


def detect_lan_ip() -> str | None:
    """Detect the primary LAN IPv4 address for smartphone access on the same Wi-Fi."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            ip = s.getsockname()[0]
            if ip and not ip.startswith("127."):
                return ip
    except OSError:
        pass
    try:
        host_ip = socket.gethostbyname(socket.gethostname())
        if host_ip and not host_ip.startswith("127."):
            return host_ip
    except OSError:
        pass
    return None


class TrendPulseServer(ThreadingHTTPServer):
    # On Windows, SO_REUSEADDR can allow silent binding over an already-listening app.
    allow_reuse_address = sys.platform != "win32"

    def __init__(
        self,
        server_address: tuple[str, int],
        scheduler: DailyUpdateScheduler,
        static_dir: Path = STATIC_DIR,
        summarizer: TrendSummarizer | None = None,
    ) -> None:
        self.scheduler = scheduler
        self.static_dir = static_dir
        self.summarizer = summarizer or TrendSummarizer()
        self.translator = EnToJaTranslator(cache_path=scheduler.data_dir / "trans_cache.json")
        super().__init__(server_address, TrendPulseHandler)


class TrendPulseHandler(BaseHTTPRequestHandler):
    server: TrendPulseServer

    def log_message(self, format: str, *args: Any) -> None:
        sys.stdout.write(f"[HTTP] {self.address_string()} - {format % args}\n")
        sys.stdout.flush()

    def _send_json(self, payload: dict[str, Any], status: int = HTTPStatus.OK) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _send_file(self, file_path: Path) -> None:
        try:
            resolved = file_path.resolve()
            static_root = self.server.static_dir.resolve()
            if not str(resolved).startswith(str(static_root)) or not resolved.is_file():
                self.send_error(HTTPStatus.NOT_FOUND, "File not found")
                return
            content = resolved.read_bytes()
            mime, _ = mimetypes.guess_type(str(resolved))
            if not mime:
                mime = "application/octet-stream"
            if mime.startswith("text/") or mime in ("application/javascript", "application/json"):
                mime = f"{mime}; charset=utf-8"
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(content)))
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            self.wfile.write(content)
        except OSError:
            self.send_error(HTTPStatus.INTERNAL_SERVER_ERROR, "Failed to read file")

    def _find_item_in_region(
        self,
        region_view: dict[str, Any],
        item_id: str | None,
        url: str | None,
        keyword: str | None,
    ) -> dict[str, Any] | None:
        if item_id:
            for art in region_view.get("articles", []):
                if art.get("id") == item_id:
                    return art
            for tr in region_view.get("trends", []):
                if tr.get("id") == item_id:
                    return tr
        if keyword:
            kw_low = keyword.strip().lower()
            for tr in region_view.get("trends", []):
                if (tr.get("keyword") or "").strip().lower() == kw_low:
                    return tr
        if url:
            for art in region_view.get("articles", []):
                if art.get("url") == url:
                    return art
            for tr in region_view.get("trends", []):
                if tr.get("url") == url:
                    return tr
        return None

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        params = urllib.parse.parse_qs(parsed.query)

        if path == "/" or path == "/index.html":
            self._send_file(self.server.static_dir / "index.html")
            return

        if path.startswith("/static/"):
            rel = path[len("/static/") :]
            self._send_file(self.server.static_dir / rel)
            return

        if path == "/api/company-research":
            name_param = (params.get("name", [""])[0] or "").strip()
            if not name_param:
                self._send_json({"error": "Missing company name"}, status=HTTPStatus.BAD_REQUEST)
                return
            research = fetch_company_research(name_param)
            # Persist into local company_research.json cache so it's saved & refreshed daily
            cr_path = self.server.scheduler.data_dir / "company_research.json"
            existing: dict[str, Any] = {}
            if cr_path.is_file():
                try:
                    existing = json.loads(cr_path.read_text(encoding="utf-8"))
                except Exception:
                    existing = {}
            existing[name_param] = research
            try:
                cr_path.parent.mkdir(parents=True, exist_ok=True)
                cr_path.write_text(json.dumps(existing, ensure_ascii=False, indent=2), encoding="utf-8")
            except OSError:
                pass
            self._send_json(research)
            return

        if path == "/api/job-news":
            snap = self.server.scheduler.get_snapshot(None)
            items = snap.get("job_news", []) if snap else []
            self._send_json(
                {
                    "edition_date": snap.get("edition_date") if snap else None,
                    "updated_at": snap.get("updated_at") if snap else None,
                    "items": items,
                }
            )
            return

        if path == "/api/userdata":
            ud_path = self.server.scheduler.data_dir / "user_workspace.json"
            if ud_path.is_file():
                try:
                    self._send_json(json.loads(ud_path.read_text(encoding="utf-8")))
                    return
                except Exception:
                    pass
            self._send_json({})
            return

        if path == "/api/tts":
            text_param = (params.get("text", [""])[0] or "").strip()
            lang_param = (params.get("lang", ["en-US"])[0] or "en-US").strip()
            if not text_param:
                self.send_error(HTTPStatus.BAD_REQUEST, "Missing text")
                return
            try:
                mp3_bytes = synthesize_native_english_mp3(
                    text_param,
                    cache_dir=self.server.scheduler.data_dir / "tts_cache",
                    lang=lang_param,
                )
                if not mp3_bytes:
                    self.send_error(HTTPStatus.BAD_GATEWAY, "Empty audio")
                    return
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", "audio/mpeg")
                self.send_header("Content-Length", str(len(mp3_bytes)))
                self.send_header("Cache-Control", "public, max-age=86400")
                self.end_headers()
                self.wfile.write(mp3_bytes)
            except (urllib.error.URLError, TimeoutError, OSError) as exc:
                self._send_json({"error": f"TTS unavailable: {exc}"}, status=HTTPStatus.BAD_GATEWAY)
            return

        if path == "/api/status":
            self._send_json(self.server.scheduler.get_status())
            return

        if path == "/api/network":
            port = self.server.server_address[1]
            bind_host = self.server.server_address[0]
            lan_ip = detect_lan_ip()
            lan_enabled = bind_host in ("0.0.0.0", "::", "")
            lan_url = f"http://{lan_ip}:{port}" if (lan_ip and lan_enabled) else None
            qr_svg = generate_qr_svg(lan_url) if lan_url else ""
            self._send_json(
                {
                    "bind_host": bind_host,
                    "port": port,
                    "lan_enabled": lan_enabled,
                    "lan_ip": lan_ip,
                    "local_url": f"http://127.0.0.1:{port}",
                    "lan_url": lan_url,
                    "qr_svg": qr_svg,
                }
            )
            return

        if path == "/api/archive":
            dates = list_available_dates(self.server.scheduler.data_dir)
            items = []
            for d in dates:
                snap = load_snapshot(self.server.scheduler.data_dir, d)
                if snap:
                    items.append(
                        {
                            "date": d,
                            "updated_at": snap.get("updated_at"),
                            "total_articles": snap.get("summary", {}).get("total_articles", 0),
                            "total_trends": snap.get("summary", {}).get("total_trends", 0),
                            "is_offline": snap.get("is_offline", False),
                        }
                    )
            self._send_json({"dates": items})
            return

        if path == "/api/english":
            date_param = params.get("date", [None])[0]
            today = self.server.scheduler.get_status()["today_date"]
            target_date = date_param or today
            lesson = load_english_lesson(self.server.scheduler.data_dir, target_date)
            if lesson is None:
                snap = self.server.scheduler.get_snapshot(target_date)
                world_articles = extract_region_view(snap, "world").get("articles", []) if snap else []
                lesson = generate_daily_english_lesson(
                    edition_date=target_date,
                    world_articles=world_articles,
                )
                save_english_lesson(self.server.scheduler.data_dir, lesson)
            self._send_json(
                {
                    "lesson": lesson,
                    "available_dates": list_english_dates(self.server.scheduler.data_dir),
                    "status": self.server.scheduler.get_status(),
                }
            )
            return

        if path == "/api/summarize":
            date_param = params.get("date", [None])[0]
            region_param = (params.get("region", ["jp"])[0] or "jp").strip().lower()
            if region_param not in ("jp", "world"):
                region_param = "jp"
            item_id = params.get("id", [None])[0]
            url_param = params.get("url", [None])[0]
            title_param = params.get("title", [""])[0]
            keyword_param = params.get("keyword", [""])[0]
            source_param = params.get("source", [""])[0]

            snapshot = self.server.scheduler.get_snapshot(date_param)
            if snapshot is None:
                self._send_json({"error": "Snapshot not found"}, status=HTTPStatus.NOT_FOUND)
                return

            region_view = extract_region_view(snapshot, region_param)
            found = self._find_item_in_region(region_view, item_id, url_param, keyword_param)
            if found is None:
                found = {
                    "id": item_id or "",
                    "title": title_param or keyword_param or "トピック詳細",
                    "keyword": keyword_param or "",
                    "url": url_param or "",
                    "source": source_param or "",
                    "summary": "",
                    "category": "trends",
                }

            result = self.server.summarizer.summarize_item(
                found,
                region_articles=region_view.get("articles", []),
                fetch_live=True,
            )
            self._send_json(result)
            return

        if path == "/api/trends":
            date_param = params.get("date", [None])[0]
            region_param = (params.get("region", ["jp"])[0] or "jp").strip().lower()
            if region_param not in ("jp", "world"):
                region_param = "jp"
            category_param = (params.get("category", ["all"])[0] or "all").strip().lower()
            query_param = (params.get("q", [""])[0] or "").strip().lower()

            snapshot = self.server.scheduler.get_snapshot(date_param)
            if snapshot is None:
                self._send_json(
                    {"error": f"No snapshot found for date {date_param}"},
                    status=HTTPStatus.NOT_FOUND,
                )
                return

            region_view = extract_region_view(snapshot, region_param)
            all_region_articles = list(region_view.get("articles", []))
            articles = list(all_region_articles)

            if category_param and category_param != "all":
                articles = [a for a in articles if a.get("category") == category_param]

            if query_param:
                articles = [
                    a
                    for a in articles
                    if query_param in a.get("title", "").lower()
                    or query_param in a.get("summary", "").lower()
                    or query_param in a.get("source", "").lower()
                    or query_param in a.get("trend_keyword", "").lower()
                ]

            category_counts: dict[str, int] = {"all": len(all_region_articles)}
            for a in all_region_articles:
                cat = a.get("category", "top")
                category_counts[cat] = category_counts.get(cat, 0) + 1

            self._send_json(
                {
                    "edition_date": snapshot.get("edition_date"),
                    "updated_at": snapshot.get("updated_at"),
                    "region": region_param,
                    "regions": REGION_META,
                    "is_offline": region_view.get("is_offline", False),
                    "update_reason": snapshot.get("update_reason", "startup"),
                    "summary": region_view.get("summary", {}),
                    "categories": CATEGORY_META,
                    "category_counts": category_counts,
                    "trends": region_view.get("trends", []),
                    "articles": articles,
                    "feed_status": region_view.get("feed_status", []),
                    "status": self.server.scheduler.get_status(),
                }
            )
            return

        self.send_error(HTTPStatus.NOT_FOUND, "Not found")

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/refresh":
            snapshot = self.server.scheduler.refresh_now(reason="manual")
            self._send_json(
                {
                    "ok": True,
                    "edition_date": snapshot.get("edition_date"),
                    "updated_at": snapshot.get("updated_at"),
                    "is_offline": snapshot.get("is_offline", False),
                    "summary": snapshot.get("summary", {}),
                    "status": self.server.scheduler.get_status(),
                }
            )
            return

        if parsed.path == "/api/translate":
            length = int(self.headers.get("Content-Length", "0") or "0")
            raw = self.rfile.read(min(length, 65536)) if length > 0 else b"{}"
            try:
                body = json.loads(raw.decode("utf-8"))
            except Exception:
                self._send_json({"error": "invalid json"}, status=HTTPStatus.BAD_REQUEST)
                return
            texts = body.get("texts")
            if isinstance(texts, list):
                cleaned = [str(t)[:1200] for t in texts[:20]]
                translated = [self.server.translator.translate_one(t) for t in cleaned]
                self.server.translator.save_cache()
                self._send_json({"translations": translated})
                return
            single = str(body.get("text", ""))[:1200]
            out = self.server.translator.translate_one(single)
            self.server.translator.save_cache()
            self._send_json({"translation": out})
            return

        if parsed.path == "/api/userdata":
            length = int(self.headers.get("Content-Length", "0") or "0")
            raw = self.rfile.read(min(length, 524288)) if length > 0 else b"{}"
            try:
                body = json.loads(raw.decode("utf-8"))
                if not isinstance(body, dict):
                    raise ValueError("not dict")
                ud_path = self.server.scheduler.data_dir / "user_workspace.json"
                ud_path.parent.mkdir(parents=True, exist_ok=True)
                tmp = ud_path.with_suffix(".tmp")
                tmp.write_text(json.dumps(body, ensure_ascii=False, indent=2), encoding="utf-8")
                tmp.replace(ud_path)
                self._send_json({"ok": True})
            except Exception as exc:
                self._send_json({"error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        self.send_error(HTTPStatus.NOT_FOUND, "Not found")


def run_fetch_only(data_dir: Path) -> int:
    print("[TrendPulse] Fetching today's Japan & World trends, Power Electronics & DWPT snapshot...", flush=True)
    snap = fetch_daily_snapshot()
    snap["update_reason"] = "scheduled_cli"
    out_path = save_snapshot(data_dir, snap)
    jp_sum = snap["regions"]["jp"]["summary"]
    world_sum = snap["regions"]["world"]["summary"]
    print(
        f"[TrendPulse] Saved {out_path} | "
        f"JP(articles={jp_sum['total_articles']}, feeds={jp_sum['feeds_ok']}/{jp_sum['feeds_total']}) | "
        f"World(articles={world_sum['total_articles']}, feeds={world_sum['feeds_ok']}/{world_sum['feeds_total']})",
        flush=True,
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Daily Trend Pulse Web App (JP & World)")
    parser.add_argument("--host", default="0.0.0.0", help="Bind host (default: 0.0.0.0 for PC + Smartphone LAN access)")
    parser.add_argument("--port", type=int, default=8899, help="Bind port (default: 8899)")
    parser.add_argument(
        "--fetch-only",
        action="store_true",
        help="Fetch and save today's daily snapshot and exit (ideal for Windows Task Scheduler).",
    )
    parser.add_argument(
        "--open-browser",
        action="store_true",
        help="Automatically open the app in the default browser on startup.",
    )
    args = parser.parse_args()

    if args.fetch_only:
        return run_fetch_only(DATA_DIR)

    scheduler = DailyUpdateScheduler(data_dir=DATA_DIR)
    print("[TrendPulse] Initializing daily snapshot...", flush=True)
    scheduler.initialize()
    scheduler.start()

    server = None
    bound_port = args.port
    for candidate_port in range(args.port, args.port + 20):
        try:
            server = TrendPulseServer(
                (args.host, candidate_port),
                scheduler=scheduler,
                static_dir=STATIC_DIR,
            )
            bound_port = candidate_port
            break
        except OSError:
            continue

    if server is None:
        print(f"[TrendPulse] Error: could not bind to ports {args.port}-{args.port + 19}", flush=True)
        scheduler.stop()
        return 1

    local_url = f"http://127.0.0.1:{bound_port}"
    lan_ip = detect_lan_ip()
    print(f"[TrendPulse] PC URL:         {local_url}", flush=True)
    if args.host in ("0.0.0.0", "::", "") and lan_ip:
        print(f"[TrendPulse] Smartphone URL: http://{lan_ip}:{bound_port}", flush=True)
    print("[TrendPulse] Auto-update active: refreshes automatically every day at 00:00 local time.", flush=True)

    if args.open_browser:
        webbrowser.open(local_url)

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[TrendPulse] Shutting down...", flush=True)
    finally:
        scheduler.stop()
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
