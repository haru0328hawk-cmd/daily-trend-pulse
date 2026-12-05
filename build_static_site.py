"""
Static site builder for GitHub Pages (docs/).
Fetches today's Japan & World trends (including Power Electronics & DWPT),
generates today's Daily English Lesson, pre-builds summaries so clicking works
completely offline/serverless on GitHub Pages, and outputs a self-contained
relative-path site into docs/.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from app import synthesize_native_english_mp3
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
    fetch_job_hunting_news,
    list_available_dates,
    load_snapshot,
    save_snapshot,
)
from summarizer import TrendSummarizer
from translator import EnToJaTranslator

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
DATA_DIR = BASE_DIR / "data"
DOCS_DIR = BASE_DIR / "docs"


def _attach_static_summaries(snapshot: dict[str, Any]) -> None:
    """Attach pre-computed summaries (fast, no extra HTTP fetch) for static GitHub Pages mode."""
    summarizer = TrendSummarizer()
    for reg in ("jp", "world"):
        view = extract_region_view(snapshot, reg)
        articles = view.get("articles", [])
        for art in articles:
            if "pre_summary" not in art:
                s = summarizer.summarize_item(art, region_articles=articles, fetch_live=False)
                art["pre_summary"] = {
                    "overview": s["overview"],
                    "bullets": s["bullets"],
                    "tags": s["tags"],
                    "related_articles": s["related_articles"],
                    "fetched_live": s["fetched_live"],
                }
        for tr in view.get("trends", []):
            if "pre_summary" not in tr:
                s = summarizer.summarize_item(tr, region_articles=articles, fetch_live=False)
                tr["pre_summary"] = {
                    "overview": s["overview"],
                    "bullets": s["bullets"],
                    "tags": s["tags"],
                    "related_articles": s["related_articles"],
                    "fetched_live": s["fetched_live"],
                }


def _attach_world_translations(snapshot: dict[str, Any], data_dir: Path) -> None:
    """Pre-translate World trend/article titles & summaries to Japanese for instant click-to-translate on GitHub Pages."""
    world_view = extract_region_view(snapshot, "world")
    if world_view.get("is_offline"):
        return

    translator = EnToJaTranslator(cache_path=data_dir / "trans_cache.json")
    texts: list[str] = []

    for tr in world_view.get("trends", []):
        if tr.get("keyword") and not tr.get("keyword_ja"):
            texts.append(tr["keyword"])
        if tr.get("headline") and not tr.get("headline_ja"):
            texts.append(tr["headline"])
        if tr.get("summary") and not tr.get("summary_ja"):
            texts.append(tr["summary"])

    for art in world_view.get("articles", []):
        if art.get("title") and not art.get("title_ja"):
            texts.append(art["title"])
        if art.get("summary") and not art.get("summary_ja"):
            texts.append(art["summary"])
        ps = art.get("pre_summary") or {}
        if ps.get("overview") and not ps.get("overview_ja"):
            texts.append(ps["overview"])
        for b in ps.get("bullets", [])[:3]:
            if b:
                texts.append(b)

    if not texts:
        return

    print(f"[BuildStatic] Translating {len(set(texts))} World English items to Japanese...", flush=True)
    ja_map = translator.translate_batch(texts)

    def _tr(val: str | None) -> str:
        clean = " ".join((val or "").split()).strip()
        return ja_map.get(clean, clean)

    for tr in world_view.get("trends", []):
        if tr.get("keyword"):
            tr["keyword_ja"] = _tr(tr["keyword"])
        if tr.get("headline"):
            tr["headline_ja"] = _tr(tr["headline"])
        if tr.get("summary"):
            tr["summary_ja"] = _tr(tr["summary"])
        ps = tr.get("pre_summary")
        if ps:
            ps["overview_ja"] = _tr(ps.get("overview", ""))
            ps["bullets_ja"] = [_tr(b) for b in ps.get("bullets", [])]

    for art in world_view.get("articles", []):
        if art.get("title"):
            art["title_ja"] = _tr(art["title"])
        if art.get("summary"):
            art["summary_ja"] = _tr(art["summary"])
        ps = art.get("pre_summary")
        if ps:
            ps["overview_ja"] = _tr(ps.get("overview", ""))
            ps["bullets_ja"] = [_tr(b) for b in ps.get("bullets", [])]


def _prebuild_english_audio(lesson: dict[str, Any], data_dir: Path, docs_eng_audio: Path) -> None:
    """Pre-generate native US English MP3 files for static GitHub Pages playback."""
    docs_eng_audio.mkdir(parents=True, exist_ok=True)
    cache_dir = data_dir / "tts_cache"
    texts: set[str] = set()
    reading = lesson.get("reading", {})
    if reading.get("passage"):
        texts.add(reading["passage"])
    for v in reading.get("vocab", []):
        texts.add(f"{v.get('word', '')}. {v.get('example', '')}")
    for l_item in lesson.get("listening", []):
        if l_item.get("en"):
            texts.add(l_item["en"])
    for s_item in lesson.get("speaking", []):
        if s_item.get("en"):
            texts.add(s_item["en"])
    for t_item in lesson.get("test_items", []):
        if t_item.get("audio_en"):
            texts.add(t_item["audio_en"])
        if t_item.get("target_en"):
            texts.add(t_item["target_en"])

    audio_map: dict[str, str] = {}
    for text in texts:
        clean = " ".join(text.split()).strip()
        if not clean:
            continue
        key = hashlib.sha1(f"en-US|{clean}".encode("utf-8")).hexdigest()[:16]
        try:
            mp3_bytes = synthesize_native_english_mp3(clean, cache_dir=cache_dir, lang="en-US")
            if mp3_bytes:
                fname = f"{key}.mp3"
                (docs_eng_audio / fname).write_bytes(mp3_bytes)
                audio_map[clean] = f"./data/english/audio/{fname}"
        except Exception:
            continue
    lesson["static_audio_map"] = audio_map


def build_static_site(
    data_dir: Path = DATA_DIR,
    static_dir: Path = STATIC_DIR,
    docs_dir: Path = DOCS_DIR,
    skip_fetch: bool = False,
) -> Path:
    now_local = datetime.now().astimezone()
    today = now_local.strftime("%Y-%m-%d")

    snapshot = load_snapshot(data_dir, today) if skip_fetch else None
    if snapshot is None or snapshot.get("schema_version", 1) < 2:
        print("[BuildStatic] Fetching today's Japan & World trends snapshot...", flush=True)
        snapshot = fetch_daily_snapshot()
        snapshot["update_reason"] = "github_actions_daily"
        save_snapshot(data_dir, snapshot)

    _attach_static_summaries(snapshot)
    if not snapshot.get("job_news"):
        try:
            snapshot["job_news"] = fetch_job_hunting_news()
        except Exception:
            snapshot["job_news"] = []
    if not skip_fetch or not any(a.get("title_ja") for a in extract_region_view(snapshot, "world").get("articles", [])[:5]):
        _attach_world_translations(snapshot, data_dir)
    save_snapshot(data_dir, snapshot)

    # Generate & save today's English lesson enriched with today's World articles
    world_articles = extract_region_view(snapshot, "world").get("articles", [])
    eng_lesson = generate_daily_english_lesson(edition_date=today, world_articles=world_articles)
    save_english_lesson(data_dir, eng_lesson)

    # Also ensure a 7-day-ago sample lesson exists for immediate "7-day review demo"
    seven_days_ago = (now_local.date() - timedelta(days=7)).isoformat()
    if load_english_lesson(data_dir, seven_days_ago) is None:
        sample_old = generate_daily_english_lesson(edition_date=seven_days_ago, world_articles=[])
        save_english_lesson(data_dir, sample_old)

    # Prepare docs/ directory
    docs_dir.mkdir(parents=True, exist_ok=True)
    (docs_dir / ".nojekyll").write_text("", encoding="utf-8")

    # Copy static files and rewrite /static/ paths -> ./ relative paths for GitHub Pages subpath hosting
    for src in static_dir.iterdir():
        if not src.is_file():
            continue
        dst = docs_dir / src.name
        if src.name in ("index.html", "manifest.json"):
            text = src.read_text(encoding="utf-8")
            text = text.replace('"/static/', '"./').replace("'/static/", "'./")
            if src.name == "manifest.json":
                text = text.replace('"start_url": "/"', '"start_url": "./"')
            dst.write_text(text, encoding="utf-8")
        else:
            shutil.copy2(src, dst)

    # Copy daily snapshots (keep last 30 days in docs/data)
    docs_data = docs_dir / "data"
    docs_eng = docs_data / "english"
    docs_data.mkdir(parents=True, exist_ok=True)
    docs_eng.mkdir(parents=True, exist_ok=True)

    all_dates = list_available_dates(data_dir)[:30]
    archive_meta: list[dict[str, Any]] = []
    for d in all_dates:
        snap = load_snapshot(data_dir, d)
        if not snap:
            continue
        _attach_static_summaries(snap)
        snap["categories"] = CATEGORY_META
        snap["regions_meta"] = REGION_META
        (docs_data / f"{d}.json").write_text(
            json.dumps(snap, ensure_ascii=False),
            encoding="utf-8",
        )
        archive_meta.append(
            {
                "date": d,
                "updated_at": snap.get("updated_at"),
                "total_articles": snap.get("summary", {}).get("total_articles", 0),
                "total_trends": snap.get("summary", {}).get("total_trends", 0),
                "is_offline": snap.get("is_offline", False),
            }
        )

    # Write latest.json & archive.json
    latest_payload = dict(snapshot)
    latest_payload["categories"] = CATEGORY_META
    latest_payload["regions_meta"] = REGION_META
    latest_payload["available_dates"] = all_dates
    (docs_data / "latest.json").write_text(
        json.dumps(latest_payload, ensure_ascii=False),
        encoding="utf-8",
    )
    (docs_data / "archive.json").write_text(
        json.dumps({"dates": archive_meta}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    (docs_data / "job_news.json").write_text(
        json.dumps(
            {
                "edition_date": today,
                "updated_at": snapshot.get("updated_at"),
                "items": snapshot.get("job_news", []),
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    # Refresh daily auto-research for tracked companies (saved in data/tracked_companies.json)
    tracked_path = data_dir / "tracked_companies.json"
    tracked_names: list[str] = []
    if tracked_path.is_file():
        try:
            loaded = json.loads(tracked_path.read_text(encoding="utf-8"))
            if isinstance(loaded, list):
                tracked_names = [str(x).strip() for x in loaded if str(x).strip()]
        except Exception:
            tracked_names = []
    if not tracked_names:
        tracked_names = [
            "東芝",
            "三菱電機",
            "TMEIC",
            "富士電機",
            "日立製作所",
            "明電舎",
            "トヨタ自動車",
            "デンソー",
            "ソニーグループ",
            "パナソニック",
        ]
        tracked_path.parent.mkdir(parents=True, exist_ok=True)
        tracked_path.write_text(json.dumps(tracked_names, ensure_ascii=False, indent=2), encoding="utf-8")

    cr_path = data_dir / "company_research.json"
    cr_map: dict[str, Any] = {}
    if cr_path.is_file():
        try:
            cr_map = json.loads(cr_path.read_text(encoding="utf-8"))
        except Exception:
            cr_map = {}

    needs_refresh = (not skip_fetch) or (not cr_map) or any(
        "suggested_fields" not in v for v in cr_map.values() if isinstance(v, dict)
    )
    if needs_refresh:
        for cname in tracked_names[:15]:
            try:
                cr_map[cname] = fetch_company_research(cname, timeout=7.0)
            except Exception:
                continue
        if cr_map:
            cr_path.write_text(json.dumps(cr_map, ensure_ascii=False, indent=2), encoding="utf-8")

    (docs_data / "company_research.json").write_text(
        json.dumps(cr_map, ensure_ascii=False),
        encoding="utf-8",
    )

    # Copy English lessons + pre-generated native US English MP3s
    docs_eng_audio = docs_eng / "audio"
    eng_dates = list_english_dates(data_dir)[:45]
    for d in eng_dates:
        lesson = load_english_lesson(data_dir, d)
        if lesson:
            if d == today or d == seven_days_ago:
                _prebuild_english_audio(lesson, data_dir, docs_eng_audio)
            (docs_eng / f"{d}.json").write_text(
                json.dumps(lesson, ensure_ascii=False),
                encoding="utf-8",
            )
    _prebuild_english_audio(eng_lesson, data_dir, docs_eng_audio)
    (docs_eng / "latest.json").write_text(
        json.dumps(eng_lesson, ensure_ascii=False),
        encoding="utf-8",
    )
    (docs_eng / "index.json").write_text(
        json.dumps({"latest_date": today, "dates": eng_dates}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    print(
        f"[BuildStatic] Built static GitHub Pages site in {docs_dir} "
        f"(edition={today}, archived_days={len(all_dates)}, english_lessons={len(eng_dates)})",
        flush=True,
    )
    return docs_dir


def main() -> int:
    parser = argparse.ArgumentParser(description="Build static GitHub Pages site in docs/")
    parser.add_argument(
        "--skip-fetch",
        action="store_true",
        help="Reuse today's existing snapshot in data/ if present instead of fetching feeds again.",
    )
    args = parser.parse_args()
    build_static_site(skip_fetch=args.skip_fetch)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
