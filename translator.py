"""
Lightweight English-to-Japanese translator with disk caching & batching.
Uses only Python standard library so no external packages are required.
"""

from __future__ import annotations

import concurrent.futures
import hashlib
import json
import re
import threading
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
JAPANESE_CHAR_RE = re.compile(r"[\u3040-\u30ff\u4e00-\u9fff]")


def is_mostly_japanese(text: str) -> bool:
    if not text:
        return True
    jp_count = len(JAPANESE_CHAR_RE.findall(text))
    return jp_count >= max(3, int(len(text) * 0.15))


class EnToJaTranslator:
    def __init__(self, cache_path: Path | None = None) -> None:
        self._cache_path = cache_path
        self._lock = threading.RLock()
        self._cache: dict[str, str] = {}
        self._dirty = False
        if cache_path and cache_path.is_file():
            try:
                loaded = json.loads(cache_path.read_text(encoding="utf-8"))
                if isinstance(loaded, dict):
                    self._cache = loaded
            except Exception:
                self._cache = {}

    def _key(self, text: str) -> str:
        return hashlib.sha1(text.strip().encode("utf-8")).hexdigest()[:16]

    def translate_one(self, text: str, timeout: float = 6.5) -> str:
        clean = re.sub(r"\s+", " ", (text or "")).strip()
        if not clean or is_mostly_japanese(clean):
            return clean
        clean = clean[:1200]
        k = self._key(clean)
        with self._lock:
            cached = self._cache.get(k)
            if cached:
                return cached

        q = urllib.parse.quote(clean)
        url = f"https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=ja&dt=t&q={q}"
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            translated = "".join(part[0] for part in (data[0] or []) if part and part[0]).strip()
            if translated:
                with self._lock:
                    self._cache[k] = translated
                    self._dirty = True
                return translated
        except (urllib.error.URLError, TimeoutError, OSError, ValueError, KeyError, IndexError):
            pass
        return clean

    def translate_batch(self, texts: list[str], max_workers: int = 8) -> dict[str, str]:
        """Translate many unique English strings in parallel using cached results when available."""
        unique = []
        seen = set()
        for t in texts:
            clean = re.sub(r"\s+", " ", (t or "")).strip()
            if not clean or clean in seen or is_mostly_japanese(clean):
                continue
            seen.add(clean)
            unique.append(clean)

        results: dict[str, str] = {}
        to_fetch: list[str] = []
        with self._lock:
            for u in unique:
                k = self._key(u[:1200])
                if k in self._cache:
                    results[u] = self._cache[k]
                else:
                    to_fetch.append(u)

        if to_fetch:
            # Group short strings into joined blocks separated by newline marker to reduce HTTP calls
            blocks: list[list[str]] = []
            cur_block: list[str] = []
            cur_len = 0
            for item in to_fetch:
                if cur_block and (cur_len + len(item) > 700 or len(cur_block) >= 6):
                    blocks.append(cur_block)
                    cur_block = [item]
                    cur_len = len(item)
                else:
                    cur_block.append(item)
                    cur_len += len(item) + 5
            if cur_block:
                blocks.append(cur_block)

            def _translate_block(block: list[str]) -> list[tuple[str, str]]:
                if len(block) == 1:
                    return [(block[0], self.translate_one(block[0]))]
                joined = "\n".join(block)
                ja_joined = self.translate_one(joined)
                ja_lines = [ln.strip() for ln in ja_joined.split("\n") if ln.strip()]
                if len(ja_lines) == len(block):
                    pairs = list(zip(block, ja_lines))
                    with self._lock:
                        for src, dst in pairs:
                            self._cache[self._key(src[:1200])] = dst
                        self._dirty = True
                    return pairs
                # Fallback individually if line count mismatched
                return [(s, self.translate_one(s)) for s in block]

            with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as pool:
                for pairs in pool.map(_translate_block, blocks):
                    for src, dst in pairs:
                        results[src] = dst

        self.save_cache()
        return results

    def save_cache(self) -> None:
        if not self._cache_path:
            return
        with self._lock:
            if not self._dirty:
                return
            # Bound cache size
            if len(self._cache) > 4000:
                keys = list(self._cache.keys())[-3000:]
                self._cache = {k: self._cache[k] for k in keys}
            self._cache_path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self._cache_path.with_suffix(".tmp")
            tmp.write_text(json.dumps(self._cache, ensure_ascii=False), encoding="utf-8")
            tmp.replace(self._cache_path)
            self._dirty = False
