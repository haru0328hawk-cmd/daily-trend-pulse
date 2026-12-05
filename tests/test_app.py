import json
import sys
import tempfile
import threading
import unittest
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app import STATIC_DIR, TrendPulseServer
from build_static_site import build_static_site
from english_generator import generate_daily_english_lesson
from fetcher import list_available_dates, load_snapshot, parse_feed_xml
from qr_svg import build_qr_matrix, generate_qr_svg
from scheduler import DailyUpdateScheduler, get_next_midnight
from summarizer import TrendSummarizer

JST = timezone(timedelta(hours=9))

GOOGLE_TRENDS_SAMPLE = b"""<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:ht="https://trends.google.co.jp/trending/rss">
  <channel>
    <item>
      <title>AI\xe6\x96\xb0\xe3\x83\xa2\xe3\x83\x87\xe3\x83\xab</title>
      <ht:approx_traffic>50K+</ht:approx_traffic>
      <pubDate>Sat, 05 Dec 2026 11:00:00 +0900</pubDate>
      <ht:picture>https://example.com/pic.jpg</ht:picture>
      <ht:news_item>
        <ht:news_item_title>\xe6\xac\xa1\xe4\xb8\x96\xe4\xbb\xa3AI\xe3\x83\xa2\xe3\x83\x87\xe3\x83\xab\xe3\x81\x8c\xe7\x99\xba\xe8\xa1\xa8</ht:news_item_title>
        <ht:news_item_url>https://example.com/ai-news</ht:news_item_url>
        <ht:news_item_source>TechDaily</ht:news_item_source>
        <ht:news_item_snippet>\xe6\x96\xb0\xe3\x81\x9f\xe3\x81\xaa\xe6\x8e\xa8\xe8\xab\x96\xe6\x80\xa7\xe8\x83\xbd\xe3\x81\xa8\xe7\x9c\x81\xe9\x9b\xbb\xe5\x8a\x9b\xe5\x8c\x96\xe3\x82\x92\xe5\xae\x9f\xe7\x8f\xbe\xe3\x81\x97\xe3\x81\x9f\xe6\xac\xa1\xe4\xb8\x96\xe4\xbb\xa3\xe3\x83\xa2\xe3\x83\x87\xe3\x83\xab\xe3\x81\x8c\xe5\x85\xac\xe9\x96\x8b\xe3\x81\x95\xe3\x82\x8c\xe3\x81\x9f\xe3\x80\x82</ht:news_item_snippet>
      </ht:news_item>
    </item>
  </channel>
</rss>
"""

HATENA_SAMPLE = b"""<?xml version="1.0" encoding="UTF-8"?>
<rdf:RDF
  xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
  xmlns="http://purl.org/rss/1.0/"
  xmlns:dc="http://purl.org/dc/elements/1.1/"
  xmlns:hatena="http://www.hatena.ne.jp/info/xmlns#">
  <item>
    <title>Python 3.12 \xe6\xb4\xbb\xe7\x94\xa8\xe8\xa1\x93</title>
    <link>https://example.com/python-tips</link>
    <description>\xe6\xa8\x99\xe6\xba\x96\xe3\x83\xa9\xe3\x82\xa4\xe3\x83\x96\xe3\x83\xa9\xe3\x83\xaa\xe3\x81\xa0\xe3\x81\x91\xe3\x81\xa7Web\xe3\x82\xa2\xe3\x83\x97\xe3\x83\xaa\xe3\x82\x92\xe4\xbd\x9c\xe3\x82\x8b</description>
    <dc:date>2026-12-05T10:00:00+09:00</dc:date>
    <hatena:bookmarkcount>320</hatena:bookmarkcount>
  </item>
</rdf:RDF>
"""

ARXIV_DWPT_SAMPLE = b"""<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <title>High-Efficiency Dynamic Wireless Power Transfer Using SiC Inverter</title>
    <link rel="alternate" href="https://arxiv.org/abs/2612.00123" />
    <published>2026-12-05T08:00:00Z</published>
    <summary>Dynamic wireless power transfer (DWPT) enables continuous EV charging while driving. This paper proposes a SiC-based dual-side control method that maintains 94% efficiency under lateral misalignment. Experimental results verify stable power transfer at 85 kHz.</summary>
    <author><name>Taro Yamada</name></author>
    <author><name>Hanako Sato</name></author>
  </entry>
</feed>
"""


class TestFetcherParsing(unittest.TestCase):
    def test_parse_google_trends_with_related_news(self):
        cfg = {
            "id": "gt",
            "name": "Google トレンド",
            "category": "trends",
            "url": "https://trends.google.co.jp/trending/rss?geo=JP",
            "kind": "google_trends",
        }
        articles, keywords = parse_feed_xml(GOOGLE_TRENDS_SAMPLE, cfg)
        self.assertEqual(len(articles), 1)
        self.assertEqual(len(keywords), 1)
        self.assertEqual(keywords[0]["keyword"], "AI新モデル")
        self.assertEqual(len(keywords[0]["related_news"]), 1)
        self.assertIn("推論性能", keywords[0]["summary"])

    def test_parse_hatena(self):
        cfg = {
            "id": "hb",
            "name": "はてなブックマーク",
            "category": "trends",
            "url": "https://b.hatena.ne.jp/hotentry/all.rss",
            "kind": "hatena",
        }
        articles, keywords = parse_feed_xml(HATENA_SAMPLE, cfg)
        self.assertEqual(len(articles), 1)
        self.assertIn("320 users", articles[0]["metric_label"])
        self.assertEqual(len(keywords), 1)

    def test_parse_arxiv_dwpt(self):
        cfg = {
            "id": "arxiv_dwpt",
            "name": "arXiv DWPT/WPT論文",
            "category": "dwpt",
            "url": "https://export.arxiv.org/api/query",
            "kind": "arxiv",
        }
        articles, _ = parse_feed_xml(ARXIV_DWPT_SAMPLE, cfg)
        self.assertEqual(len(articles), 1)
        self.assertEqual(articles[0]["category"], "dwpt")
        self.assertIn("Taro Yamada", articles[0]["authors"])
        self.assertIn("94% efficiency", articles[0]["full_abstract"])


class TestSummarizer(unittest.TestCase):
    def test_summarize_arxiv_abstract(self):
        summarizer = TrendSummarizer()
        item = {
            "id": "dwpt-1",
            "title": "High-Efficiency Dynamic Wireless Power Transfer Using SiC Inverter",
            "url": "https://arxiv.org/abs/2612.00123",
            "source": "arXiv DWPT",
            "category": "dwpt",
            "full_abstract": (
                "Dynamic wireless power transfer (DWPT) enables continuous EV charging while driving. "
                "This paper proposes a SiC-based dual-side control method that maintains 94% efficiency under lateral misalignment. "
                "Experimental results verify stable power transfer at 85 kHz."
            ),
        }
        res = summarizer.summarize_item(item, region_articles=[], fetch_live=False)
        self.assertTrue(res["fetched_live"])
        self.assertGreaterEqual(len(res["bullets"]), 2)
        self.assertTrue(res["overview"])
        self.assertTrue(len(res["tags"]) >= 2)


class TestMidnightScheduler(unittest.TestCase):
    def test_get_next_midnight(self):
        now = datetime(2026, 12, 5, 23, 50, 0, tzinfo=JST)
        nxt = get_next_midnight(now)
        self.assertEqual(nxt, datetime(2026, 12, 6, 0, 0, 0, tzinfo=JST))

    def test_auto_rollover_on_date_change(self):
        with tempfile.TemporaryDirectory() as tmp:
            data_dir = Path(tmp)
            fake_clock = [datetime(2026, 12, 5, 23, 59, 55, tzinfo=JST)]
            fetch_calls = []

            def fake_fetch():
                now = fake_clock[0]
                d = now.strftime("%Y-%m-%d")
                fetch_calls.append(d)
                region_payload = {
                    "region": "jp",
                    "is_offline": False,
                    "summary": {"total_articles": 1, "total_trends": 1, "feeds_ok": 1, "feeds_total": 1},
                    "trends": [{"id": f"art-{d}", "keyword": f"Trend-{d}", "traffic": "10K+", "score": 100, "url": "https://example.com"}],
                    "articles": [
                        {
                            "id": f"art-{d}",
                            "title": f"News for {d}",
                            "summary": "Summary text",
                            "url": "https://example.com",
                            "source": "TestSource",
                            "category": "top",
                            "published_at": now.isoformat(),
                            "metric_label": "📌 新着",
                            "score": 100,
                            "image": "",
                        }
                    ],
                    "feed_status": [],
                }
                return {
                    "schema_version": 2,
                    "edition_date": d,
                    "updated_at": now.isoformat(),
                    "is_offline": False,
                    "summary": {"total_articles": 2, "total_trends": 2, "feeds_ok": 2, "feeds_total": 2},
                    "regions": {"jp": region_payload, "world": {**region_payload, "region": "world"}},
                    "trends": region_payload["trends"],
                    "articles": region_payload["articles"],
                    "feed_status": [],
                }

            scheduler = DailyUpdateScheduler(
                data_dir=data_dir,
                fetch_fn=fake_fetch,
                now_fn=lambda: fake_clock[0],
                poll_interval_seconds=60.0,
            )
            snap1 = scheduler.initialize()
            self.assertEqual(snap1["edition_date"], "2026-12-05")
            self.assertFalse(scheduler.check_date_rollover())

            fake_clock[0] = datetime(2026, 12, 6, 0, 0, 2, tzinfo=JST)
            self.assertTrue(scheduler.check_date_rollover())
            snap2 = scheduler.get_snapshot()
            self.assertEqual(snap2["edition_date"], "2026-12-06")
            self.assertEqual(fetch_calls, ["2026-12-05", "2026-12-06"])
            self.assertEqual(list_available_dates(data_dir), ["2026-12-06", "2026-12-05"])
            self.assertIsNotNone(load_snapshot(data_dir, "2026-12-05"))


class TestHTTPServerAPI(unittest.TestCase):
    def test_regions_categories_and_summarize_endpoint(self):
        with tempfile.TemporaryDirectory() as tmp:
            data_dir = Path(tmp)
            now = datetime(2026, 12, 5, 20, 30, 0, tzinfo=JST)

            def fake_fetch():
                jp_articles = [
                    {
                        "id": "jp-pe-1",
                        "title": "次世代SiCパワー半導体の量産開始",
                        "summary": "EV向けインバータの電力損失を30%低減する新SiCデバイスが発表された。",
                        "url": "",
                        "source": "JP Tech",
                        "category": "power_electronics",
                        "published_at": now.isoformat(),
                        "metric_label": "⚡ パワエレ",
                        "score": 900,
                        "image": "",
                    },
                    {
                        "id": "jp-dwpt-1",
                        "title": "高速道路での走行中ワイヤレス給電（DWPT）実証実験",
                        "summary": "道路埋設コイルからEVへ非接触で連続給電するDWPT技術の実証が開始された。",
                        "url": "",
                        "source": "JP Mobility",
                        "category": "dwpt",
                        "published_at": now.isoformat(),
                        "metric_label": "🔋 DWPT",
                        "score": 850,
                        "image": "",
                    },
                ]
                world_articles = [
                    {
                        "id": "w-dwpt-1",
                        "title": "Global Highway Dynamic Wireless Power Transfer Pilot",
                        "summary": "A new inductive road charging corridor demonstrates 200 kW DWPT for electric trucks.",
                        "url": "",
                        "source": "Global EV News",
                        "category": "dwpt",
                        "published_at": now.isoformat(),
                        "metric_label": "🔋 DWPT",
                        "score": 950,
                        "image": "",
                    }
                ]
                return {
                    "schema_version": 2,
                    "edition_date": "2026-12-05",
                    "updated_at": now.isoformat(),
                    "is_offline": False,
                    "summary": {"total_articles": 3, "total_trends": 2, "feeds_ok": 2, "feeds_total": 2},
                    "regions": {
                        "jp": {
                            "region": "jp",
                            "is_offline": False,
                            "summary": {"total_articles": 2, "total_trends": 1, "feeds_ok": 1, "feeds_total": 1},
                            "trends": [{"id": "jp-dwpt-1", "keyword": "DWPT", "traffic": "20K+", "score": 500, "url": ""}],
                            "articles": jp_articles,
                            "feed_status": [],
                        },
                        "world": {
                            "region": "world",
                            "is_offline": False,
                            "summary": {"total_articles": 1, "total_trends": 1, "feeds_ok": 1, "feeds_total": 1},
                            "trends": [{"id": "w-dwpt-1", "keyword": "Wireless EV", "traffic": "50K+", "score": 600, "url": ""}],
                            "articles": world_articles,
                            "feed_status": [],
                        },
                    },
                    "trends": [],
                    "articles": jp_articles,
                    "feed_status": [],
                }

            scheduler = DailyUpdateScheduler(data_dir=data_dir, fetch_fn=fake_fetch, now_fn=lambda: now)
            scheduler.initialize()

            server = TrendPulseServer(("127.0.0.1", 0), scheduler=scheduler, static_dir=STATIC_DIR)
            port = server.server_address[1]
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()

            try:
                base = f"http://127.0.0.1:{port}"

                # JP Power Electronics filter
                with urllib.request.urlopen(f"{base}/api/trends?region=jp&category=power_electronics") as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                    self.assertEqual(data["region"], "jp")
                    self.assertEqual(len(data["articles"]), 1)
                    self.assertEqual(data["articles"][0]["id"], "jp-pe-1")

                # World DWPT filter
                with urllib.request.urlopen(f"{base}/api/trends?region=world&category=dwpt") as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                    self.assertEqual(data["region"], "world")
                    self.assertEqual(len(data["articles"]), 1)
                    self.assertEqual(data["articles"][0]["id"], "w-dwpt-1")

                # Summarize endpoint
                with urllib.request.urlopen(f"{base}/api/summarize?region=jp&id=jp-dwpt-1") as resp:
                    s = json.loads(resp.read().decode("utf-8"))
                    self.assertIn("DWPT", s["overview"])
                    self.assertGreaterEqual(len(s["bullets"]), 1)

                # Network info + QR SVG endpoint
                with urllib.request.urlopen(f"{base}/api/network") as resp:
                    net = json.loads(resp.read().decode("utf-8"))
                    self.assertEqual(net["port"], port)
                    self.assertIn("local_url", net)

                # Daily English endpoint
                with urllib.request.urlopen(f"{base}/api/english") as resp:
                    eng = json.loads(resp.read().decode("utf-8"))
                    self.assertEqual(eng["lesson"]["edition_date"], "2026-12-05")
                    self.assertEqual(eng["lesson"]["planned_review_date"], "2026-12-12")
                    self.assertEqual(len(eng["lesson"]["test_items"]), 6)
            finally:
                server.shutdown()
                server.server_close()

    def test_english_daily_rotation_and_static_build(self):
        l1 = generate_daily_english_lesson("2026-12-05")
        l2 = generate_daily_english_lesson("2026-12-06")
        self.assertNotEqual(l1["lesson_slug"], l2["lesson_slug"])
        self.assertEqual(l1["planned_review_date"], "2026-12-12")
        skills = {item["skill"] for item in l1["test_items"]}
        self.assertEqual(skills, {"reading", "listening", "speaking"})

        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            data_dir = tmp_path / "data"
            docs_dir = tmp_path / "docs"
            # Seed a v2 snapshot so skip_fetch doesn't hit network
            now_iso = "2026-12-05T20:00:00+09:00"
            data_dir.mkdir(parents=True, exist_ok=True)
            (data_dir / "2026-12-05.json").write_text(
                json.dumps(
                    {
                        "schema_version": 2,
                        "edition_date": "2026-12-05",
                        "updated_at": now_iso,
                        "is_offline": False,
                        "summary": {"total_articles": 1, "total_trends": 1, "feeds_ok": 1, "feeds_total": 1},
                        "regions": {
                            "jp": {"region": "jp", "is_offline": False, "summary": {"total_articles": 1, "total_trends": 1, "feeds_ok": 1, "feeds_total": 1}, "trends": [], "articles": [{"id": "a1", "title": "DWPT Test", "summary": "Summary", "url": "", "source": "Test", "category": "dwpt", "published_at": now_iso, "metric_label": "🔋", "score": 100, "image": ""}], "feed_status": []},
                            "world": {"region": "world", "is_offline": False, "summary": {"total_articles": 0, "total_trends": 0, "feeds_ok": 0, "feeds_total": 0}, "trends": [], "articles": [], "feed_status": []},
                        },
                        "trends": [],
                        "articles": [],
                        "feed_status": [],
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            build_static_site(data_dir=data_dir, static_dir=STATIC_DIR, docs_dir=docs_dir, skip_fetch=True)
            self.assertTrue((docs_dir / "index.html").exists())
            self.assertTrue((docs_dir / "data" / "latest.json").exists())
            self.assertTrue((docs_dir / "data" / "english" / "latest.json").exists())
            # Verify relative paths for GitHub Pages subpath compatibility
            idx_html = (docs_dir / "index.html").read_text(encoding="utf-8")
            self.assertIn("./styles.css", idx_html)
            self.assertIn("./english.js", idx_html)
            self.assertNotIn("/static/", idx_html)

    def test_qr_svg_generation(self):
        matrix = build_qr_matrix("http://192.168.11.5:8899")
        self.assertEqual(len(matrix), 25)  # Version 2 = 25x25
        # Verify top-left finder pattern outer border
        self.assertTrue(all(matrix[0][c] for c in range(7)))
        svg = generate_qr_svg("http://192.168.11.5:8899")
        self.assertIn("<svg", svg)
        self.assertIn("<rect", svg)


if __name__ == "__main__":
    unittest.main(verbosity=2)
