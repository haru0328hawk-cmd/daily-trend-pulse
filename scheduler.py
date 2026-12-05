"""
Daily midnight rollover scheduler for Daily Trend Pulse JP.
Detects date changes (both live 00:00 rollover and system sleep/wake past midnight)
and automatically refreshes & persists the daily snapshot.
"""

from __future__ import annotations

import threading
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Callable

from english_generator import generate_daily_english_lesson, load_english_lesson, save_english_lesson
from fetcher import extract_region_view, fetch_daily_snapshot, list_available_dates, load_snapshot, save_snapshot


def get_next_midnight(now: datetime | None = None) -> datetime:
    current = now if now is not None else datetime.now().astimezone()
    tomorrow = (current + timedelta(days=1)).date()
    return datetime(
        tomorrow.year,
        tomorrow.month,
        tomorrow.day,
        0,
        0,
        0,
        tzinfo=current.tzinfo,
    )


class DailyUpdateScheduler:
    def __init__(
        self,
        data_dir: Path,
        fetch_fn: Callable[[], dict[str, Any]] = fetch_daily_snapshot,
        now_fn: Callable[[], datetime] = lambda: datetime.now().astimezone(),
        poll_interval_seconds: float = 10.0,
    ) -> None:
        self.data_dir = data_dir
        self._fetch_fn = fetch_fn
        self._now_fn = now_fn
        self._poll_interval = poll_interval_seconds

        self._lock = threading.RLock()
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None

        self._current_snapshot: dict[str, Any] | None = None
        self._is_updating = False
        self._last_trigger_reason = "init"
        self._update_log: list[dict[str, Any]] = []

    def initialize(self) -> dict[str, Any]:
        """Load today's cached snapshot if present, up-to-date schema, and online; otherwise fetch now."""
        today = self._now_fn().strftime("%Y-%m-%d")
        existing = load_snapshot(self.data_dir, today)
        if (
            existing
            and not existing.get("is_offline", False)
            and existing.get("schema_version", 1) >= 2
        ):
            with self._lock:
                self._current_snapshot = existing
                self._last_trigger_reason = "cache_loaded"
            return existing
        return self.refresh_now(reason="startup")

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = threading.Thread(
            target=self._run_loop,
            name="daily-midnight-scheduler",
            daemon=True,
        )
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2.0)

    def _run_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                self.check_date_rollover()
            except Exception as exc:
                self._record_log("midnight_error", str(exc))
            self._stop_event.wait(self._poll_interval)

    def check_date_rollover(self) -> bool:
        """
        Check if local calendar date has rolled over past the active edition date.
        Returns True if a rollover refresh was triggered.
        """
        today = self._now_fn().strftime("%Y-%m-%d")
        with self._lock:
            current_date = (
                self._current_snapshot.get("edition_date")
                if self._current_snapshot
                else None
            )
            if current_date == today or self._is_updating:
                return False

        self.refresh_now(reason="midnight_rollover")
        return True

    def refresh_now(self, reason: str = "manual") -> dict[str, Any]:
        with self._lock:
            if self._is_updating and self._current_snapshot is not None:
                return self._current_snapshot
            self._is_updating = True

        try:
            snapshot = self._fetch_fn()
            # Ensure edition_date aligns with scheduler's clock
            now = self._now_fn()
            snapshot["edition_date"] = now.strftime("%Y-%m-%d")
            snapshot["updated_at"] = now.isoformat()
            snapshot["update_reason"] = reason

            # Keep previous online data if a manual/midnight fetch temporarily failed offline
            existing_today = load_snapshot(self.data_dir, snapshot["edition_date"])
            if (
                snapshot.get("is_offline")
                and existing_today
                and not existing_today.get("is_offline")
            ):
                snapshot = existing_today
                self._record_log(reason, "offline_kept_existing_snapshot")
            else:
                save_snapshot(self.data_dir, snapshot)
                self._record_log(
                    reason,
                    f"updated {snapshot['edition_date']} ({snapshot['summary']['total_articles']} articles)",
                )

            with self._lock:
                self._current_snapshot = snapshot
                self._last_trigger_reason = reason

            # Also ensure today's Daily English lesson is generated & persisted
            try:
                world_articles = extract_region_view(snapshot, "world").get("articles", [])
                lesson = generate_daily_english_lesson(
                    edition_date=snapshot["edition_date"],
                    world_articles=world_articles,
                )
                save_english_lesson(self.data_dir, lesson)
            except Exception as exc:
                self._record_log("english_error", str(exc))

            return snapshot
        finally:
            with self._lock:
                self._is_updating = False

    def get_snapshot(self, edition_date: str | None = None) -> dict[str, Any] | None:
        today = self._now_fn().strftime("%Y-%m-%d")
        if edition_date and edition_date != today:
            return load_snapshot(self.data_dir, edition_date)

        # Ensure rollover is caught even on-demand if a request arrives right at 00:00:00
        self.check_date_rollover()
        with self._lock:
            if self._current_snapshot is not None:
                return self._current_snapshot
        return load_snapshot(self.data_dir, today)

    def get_status(self) -> dict[str, Any]:
        now = self._now_fn()
        next_mid = get_next_midnight(now)
        seconds_until_midnight = max(0, int((next_mid - now).total_seconds()))

        with self._lock:
            snap = self._current_snapshot
            return {
                "server_time": now.isoformat(),
                "today_date": now.strftime("%Y-%m-%d"),
                "edition_date": snap.get("edition_date") if snap else None,
                "updated_at": snap.get("updated_at") if snap else None,
                "is_offline": snap.get("is_offline", False) if snap else False,
                "is_updating": self._is_updating,
                "last_trigger_reason": self._last_trigger_reason,
                "next_auto_update_at": next_mid.isoformat(),
                "seconds_until_next_update": seconds_until_midnight,
                "available_dates": list_available_dates(self.data_dir),
                "recent_logs": list(self._update_log[-10:]),
            }

    def _record_log(self, reason: str, message: str) -> None:
        with self._lock:
            self._update_log.append(
                {
                    "at": self._now_fn().isoformat(),
                    "reason": reason,
                    "message": message,
                }
            )
            if len(self._update_log) > 30:
                self._update_log = self._update_log[-30:]
