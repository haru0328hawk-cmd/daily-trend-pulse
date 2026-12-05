(() => {
  "use strict";

  const STORAGE_HUB_DATA = "daily_hub_workspace_v1";

  function localDateStr(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function addDays(isoDate, days) {
    const [y, m, d] = isoDate.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() + days);
    return localDateStr(dt);
  }

  function diffDaysFromToday(isoDate) {
    if (!isoDate) return null;
    const today = localDateStr();
    const [y1, m1, d1] = today.split("-").map(Number);
    const [y2, m2, d2] = isoDate.split("-").map(Number);
    const t1 = new Date(y1, m1 - 1, d1).getTime();
    const t2 = new Date(y2, m2 - 1, d2).getTime();
    return Math.round((t2 - t1) / 86400000);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function uid(prefix = "id") {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }

  function defaultWorkspace() {
    return {
      events: [],
      deadlineTasks: [],
      freeTasks: [],
      companies: [],
      interviews: {},
      customInterviewQuestions: {},
      memos: [],
      dailyLogs: {},
      updatedAt: new Date().toISOString(),
    };
  }

  function loadWorkspace() {
    try {
      const raw = localStorage.getItem(STORAGE_HUB_DATA);
      if (raw) {
        const parsed = JSON.parse(raw);
        return { ...defaultWorkspace(), ...parsed };
      }
    } catch {
      // ignore
    }
    return defaultWorkspace();
  }

  const nowDt = new Date();
  const hubState = {
    data: loadWorkspace(),
    selectedScheduleDate: localDateStr(nowDt),
    scheduleViewMode: "day", // day | month | year
    calYear: nowDt.getFullYear(),
    calMonth: nowDt.getMonth() + 1, // 1..12
    jobSubTab: "companies", // companies | interview
    jobFilter: "all", // all | intern | early | main
    jobViewMode: "cards", // cards | compare
    editingCompanyId: null,
    jobNews: [],
    staticCompanyResearchMap: {},
    researchLoadingIds: {},
    memoCategory: "all", // all | story | wishlist | idea | study | other
    memoSearch: "",
    spotlightStoryId: null,
    staticMode: false,
  };

  let syncTimer = null;
  function saveWorkspace() {
    hubState.data.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(STORAGE_HUB_DATA, JSON.stringify(hubState.data));
    } catch {
      // ignore
    }
    updatePortalHubCards();
    if (!hubState.staticMode) {
      clearTimeout(syncTimer);
      syncTimer = setTimeout(() => {
        fetch("/api/userdata", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(hubState.data),
        }).catch(() => {
          hubState.staticMode = true;
        });
      }, 450);
    }
  }

  async function tryLoadServerWorkspace() {
    try {
      const resp = await fetch("/api/userdata", { cache: "no-store" });
      if (!resp.ok) {
        if (resp.status === 404) hubState.staticMode = true;
        return;
      }
      const remote = await resp.json();
      if (remote && remote.updatedAt) {
        const localTime = new Date(hubState.data.updatedAt || 0).getTime();
        const remoteTime = new Date(remote.updatedAt || 0).getTime();
        if (remoteTime > localTime) {
          hubState.data = { ...defaultWorkspace(), ...remote };
          localStorage.setItem(STORAGE_HUB_DATA, JSON.stringify(hubState.data));
          renderAllHubApps();
        }
      }
    } catch {
      hubState.staticMode = true;
    }
  }

  async function loadJobNewsAndStaticResearch() {
    let payload = null;
    if (!hubState.staticMode) {
      try {
        const r = await fetch("/api/job-news", { cache: "no-store" });
        if (r.ok) payload = await r.json();
        else if (r.status === 404) hubState.staticMode = true;
      } catch {
        hubState.staticMode = true;
      }
    }
    if (!payload) {
      try {
        const r = await fetch("./data/job_news.json", { cache: "no-store" });
        if (r.ok) payload = await r.json();
      } catch {
        // ignore
      }
    }
    hubState.jobNews = payload?.items || [];

    // Load pre-fetched company_research.json (works on GitHub Pages daily build!)
    try {
      const crResp = await fetch("./data/company_research.json", { cache: "no-store" });
      if (crResp.ok) {
        hubState.staticCompanyResearchMap = await crResp.json();
      }
    } catch {
      // ignore
    }

    renderJobNewsSection();
    // Auto-enrich any registered company that doesn't have autoResearch yet or is stale (older than today)
    const today = localDateStr();
    for (const c of hubState.data.companies) {
      const fetchedDate = (c.autoResearch?.fetched_at || "").slice(0, 10);
      if (!c.autoResearch || fetchedDate < today) {
        fetchAndSaveCompanyResearch(c, true);
      }
    }
  }

  function buildCompanyDirectLinks(companyName) {
    const q = encodeURIComponent(companyName);
    return {
      official_recruit: `https://www.google.com/search?q=${q}+%E6%96%B0%E5%8D%92%E6%8E%A1%E7%94%A8+%E5%8B%9F%E9%9B%86%E8%A6%81%E9%A0%85`,
      intern_search: `https://www.google.com/search?q=${q}+%E3%82%A4%E3%83%B3%E3%82%BF%E3%83%BC%E3%83%B3%E3%82%B7%E3%83%83%E3%83%97`,
      early_search: `https://www.google.com/search?q=${q}+%E6%97%A9%E6%9C%9F%E9%81%B8%E8%80%83+ES+%E9%9D%A2%E6%8E%A5`,
      salary_search: `https://www.google.com/search?q=${q}+%E5%88%9D%E4%BB%BB%E7%B5%A6+%E5%B9%B4%E9%96%93%E4%BC%91%E6%97%A5`,
    };
  }

  async function fetchAndSaveCompanyResearch(company, silent = false) {
    if (!company || !company.name) return;
    const cname = company.name.trim();
    hubState.researchLoadingIds[company.id] = true;
    renderJobApp();

    let result = null;

    // 1. Try local Python backend (direct Google News RSS + Wikipedia)
    if (!hubState.staticMode) {
      try {
        const resp = await fetch(`/api/company-research?name=${encodeURIComponent(cname)}`, {
          cache: "no-store",
        });
        if (resp.ok) {
          result = await resp.json();
        } else if (resp.status === 404) {
          hubState.staticMode = true;
        }
      } catch {
        hubState.staticMode = true;
      }
    }

    // 2. Fallback for GitHub Pages static mode: match pre-fetched daily company_research.json + live Wikipedia CORS API
    if (!result) {
      const staticMap = hubState.staticCompanyResearchMap || {};
      const matchKey = Object.keys(staticMap).find(
        (k) => k === cname || cname.includes(k) || k.includes(cname)
      );
      if (matchKey) {
        result = { ...staticMap[matchKey], company: cname };
      } else {
        let wikiSummary = "";
        try {
          const wResp = await fetch(
            `https://ja.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(cname)}`
          );
          if (wResp.ok) {
            const wData = await wResp.json();
            wikiSummary = (wData.extract || "").slice(0, 240);
          }
        } catch {
          // ignore
        }
        // Also match any relevant articles from today's daily jobNews
        const matchedNews = (hubState.jobNews || [])
          .filter((n) => (n.title || "").includes(cname))
          .slice(0, 5);
        result = {
          company: cname,
          fetched_at: new Date().toISOString(),
          wiki_summary: wikiSummary,
          intern: [],
          selection: matchedNews,
          news: [],
          links: buildCompanyDirectLinks(cname),
        };
      }
    }

    company.autoResearch = result;
    delete hubState.researchLoadingIds[company.id];
    saveWorkspace();
    renderJobApp();
    if (!silent) {
      window.TrendPulseToast?.(`🔎 「${cname}」のインターン・選考情報を自動取得して保存しました`);
    }
  }

  // ==================== PORTAL CARD SUMMARIES ====================
  function updatePortalHubCards() {
    const today = localDateStr();
    const todayEvents = hubState.data.events.filter((e) => e.date === today).length;
    const activeDeadlines = hubState.data.deadlineTasks.filter((t) => !t.done);
    const urgentDeadlines = activeDeadlines.filter((t) => t.dueDate && t.dueDate <= today).length;
    const activeFree = hubState.data.freeTasks.filter((t) => !t.done).length;

    const pSchedMeta = document.getElementById("portalScheduleMeta");
    const pSchedBadge = document.getElementById("portalScheduleBadge");
    if (pSchedMeta) {
      pSchedMeta.textContent = `今日 ${todayEvents}件 ／ 締切 ${activeDeadlines.length}件 ／ いつでも ${activeFree}件（日・月・年対応）`;
    }
    if (pSchedBadge) {
      if (urgentDeadlines > 0) {
        pSchedBadge.textContent = `⏰ 本日・超過 ${urgentDeadlines}件`;
        pSchedBadge.classList.add("due");
      } else {
        pSchedBadge.textContent = `今日 ${todayEvents}件`;
        pSchedBadge.classList.remove("due");
      }
    }

    const compCount = hubState.data.companies.length;
    const upcomingJobDeadlines = hubState.data.companies.reduce((acc, c) => {
      const ds = [c.internDeadline, c.earlyDeadline, c.mainDeadline].filter(Boolean);
      const soon = ds.some((d) => {
        const diff = diffDaysFromToday(d);
        return diff !== null && diff >= 0 && diff <= 7;
      });
      return acc + (soon ? 1 : 0);
    }, 0);
    const pJobMeta = document.getElementById("portalJobMeta");
    const pJobBadge = document.getElementById("portalJobBadge");
    if (pJobMeta) {
      pJobMeta.textContent = compCount
        ? `登録 ${compCount}社・自動リサーチ＆面接対策ビルダー対応`
        : "企業自動検索・インターン/選考・給料/休み・面接回答案作成";
    }
    if (pJobBadge) {
      if (upcomingJobDeadlines > 0) {
        pJobBadge.textContent = `🔥 締切間近 ${upcomingJobDeadlines}社`;
        pJobBadge.classList.add("due");
      } else {
        pJobBadge.textContent = `登録 ${compCount}社`;
        pJobBadge.classList.remove("due");
      }
    }

    const memoCount = hubState.data.memos.length;
    const storyCount = hubState.data.memos.filter((m) => m.category === "story").length;
    const wishCount = hubState.data.memos.filter((m) => m.category === "wishlist" && !m.done).length;
    const pMemoMeta = document.getElementById("portalMemoMeta");
    const pMemoBadge = document.getElementById("portalMemoBadge");
    if (pMemoMeta) {
      pMemoMeta.textContent = memoCount
        ? `全${memoCount}件（😄 話せるネタ ${storyCount}件 ／ 🛒 ほしいもの ${wishCount}件）`
        : "面白かった話・ほしいもの・アイデア・今日のひとことログを保存";
    }
    if (pMemoBadge) {
      pMemoBadge.textContent = `${memoCount}件`;
    }
  }

  // ==================== 1. SCHEDULE & TASKS (DAY / MONTH / YEAR) ====================
  function getJobDeadlinesByDate() {
    const map = {};
    for (const c of hubState.data.companies) {
      const tracks = [
        { label: "インターン", date: c.internDeadline },
        { label: "早期選考", date: c.earlyDeadline },
        { label: "本選考", date: c.mainDeadline },
      ];
      for (const t of tracks) {
        if (!t.date) continue;
        map[t.date] = map[t.date] || [];
        map[t.date].push({ company: c.name, label: t.label, date: t.date });
      }
    }
    return map;
  }

  function formatDueBadge(dueDate, done) {
    if (done) return `<span class="meta-chip">✓ 完了</span>`;
    const diff = diffDaysFromToday(dueDate);
    if (diff === null) return "";
    if (diff < 0) return `<span class="due-pill overdue">🚨 ${Math.abs(diff)}日超過 (${dueDate})</span>`;
    if (diff === 0) return `<span class="due-pill today">🔥 本日締切 (${dueDate})</span>`;
    if (diff <= 3) return `<span class="due-pill soon">⏰ あと${diff}日 (${dueDate})</span>`;
    return `<span class="meta-chip">📅 あと${diff}日 (${dueDate})</span>`;
  }

  function priorityBadge(p) {
    if (p === "high") return `<span class="prio-badge high">高</span>`;
    if (p === "low") return `<span class="prio-badge low">低</span>`;
    return `<span class="prio-badge mid">中</span>`;
  }

  function renderScheduleApp() {
    const mode = hubState.scheduleViewMode;
    document.querySelectorAll("[data-sched-mode]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.schedMode === mode);
    });

    const daySec = document.getElementById("schedDaySection");
    const monthSec = document.getElementById("schedMonthSection");
    const yearSec = document.getElementById("schedYearSection");
    daySec?.classList.toggle("hidden", mode !== "day");
    monthSec?.classList.toggle("hidden", mode !== "month");
    yearSec?.classList.toggle("hidden", mode !== "year");

    const dateBadge = document.getElementById("schedDateBadge");
    const today = localDateStr();
    if (dateBadge) {
      if (mode === "day") {
        dateBadge.textContent = `${hubState.selectedScheduleDate}${hubState.selectedScheduleDate === today ? "（今日）" : ""}`;
      } else if (mode === "month") {
        dateBadge.textContent = `${hubState.calYear}年${hubState.calMonth}月`;
      } else {
        dateBadge.textContent = `${hubState.calYear}年（年間一覧）`;
      }
    }

    if (mode === "day") renderScheduleDay();
    else if (mode === "month") renderScheduleMonth();
    else renderScheduleYear();
  }

  function renderScheduleDay() {
    const dateInput = document.getElementById("schedDatePicker");
    const today = localDateStr();
    if (dateInput) dateInput.value = hubState.selectedScheduleDate;

    const jobDeadlines = getJobDeadlinesByDate()[hubState.selectedScheduleDate] || [];
    const eventsEl = document.getElementById("schedEventsList");
    if (eventsEl) {
      const dayEvents = hubState.data.events
        .filter((e) => e.date === hubState.selectedScheduleDate)
        .sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99"));

      const jobBannerHtml = jobDeadlines
        .map(
          (j) => `
        <div class="hub-list-item job-deadline-item">
          <div class="hub-item-main">
            <div class="hub-item-top">
              <span class="due-pill today">💼 就活締切</span>
              <strong class="hub-item-title">${escapeHtml(j.company)}（${escapeHtml(j.label)}）</strong>
            </div>
          </div>
        </div>
      `
        )
        .join("");

      const eventsHtml = dayEvents
        .map(
          (ev) => `
        <div class="hub-list-item">
          <div class="hub-item-main">
            <div class="hub-item-top">
              <span class="time-pill">${escapeHtml(ev.time || "終日")}</span>
              <strong class="hub-item-title">${escapeHtml(ev.title)}</strong>
            </div>
            ${ev.note ? `<div class="hub-item-sub">${escapeHtml(ev.note)}</div>` : ""}
          </div>
          <button type="button" class="mini-btn" data-del-event="${escapeHtml(ev.id)}" title="削除">🗑️</button>
        </div>
      `
        )
        .join("");

      eventsEl.innerHTML =
        jobBannerHtml + eventsHtml || `<div class="hub-empty">この日の予定はまだありません</div>`;
    }

    const deadlineEl = document.getElementById("schedDeadlineList");
    if (deadlineEl) {
      const sorted = [...hubState.data.deadlineTasks].sort((a, b) => {
        if (Boolean(a.done) !== Boolean(b.done)) return a.done ? 1 : -1;
        return (a.dueDate || "9999-99-99").localeCompare(b.dueDate || "9999-99-99");
      });
      deadlineEl.innerHTML = sorted.length
        ? sorted
            .map(
              (t) => `
          <div class="hub-list-item ${t.done ? "is-done" : ""}">
            <label class="hub-check-row">
              <input type="checkbox" ${t.done ? "checked" : ""} data-toggle-deadline="${escapeHtml(t.id)}" />
              <div class="hub-item-main">
                <div class="hub-item-top">
                  ${priorityBadge(t.priority)}
                  <span class="hub-item-title">${escapeHtml(t.title)}</span>
                </div>
                <div class="hub-item-meta">${formatDueBadge(t.dueDate, t.done)}</div>
              </div>
            </label>
            <button type="button" class="mini-btn" data-del-deadline="${escapeHtml(t.id)}" title="削除">🗑️</button>
          </div>
        `
            )
            .join("")
        : `<div class="hub-empty">締切つきタスクはまだありません</div>`;
    }

    const freeEl = document.getElementById("schedFreeList");
    if (freeEl) {
      const prioOrder = { high: 0, mid: 1, low: 2 };
      const sorted = [...hubState.data.freeTasks].sort((a, b) => {
        if (Boolean(a.done) !== Boolean(b.done)) return a.done ? 1 : -1;
        return (prioOrder[a.priority] ?? 1) - (prioOrder[b.priority] ?? 1);
      });
      freeEl.innerHTML = sorted.length
        ? sorted
            .map(
              (t) => `
          <div class="hub-list-item ${t.done ? "is-done" : ""}">
            <label class="hub-check-row">
              <input type="checkbox" ${t.done ? "checked" : ""} data-toggle-free="${escapeHtml(t.id)}" />
              <div class="hub-item-main">
                <div class="hub-item-top">
                  ${priorityBadge(t.priority)}
                  <span class="hub-item-title">${escapeHtml(t.title)}</span>
                </div>
              </div>
            </label>
            <button type="button" class="mini-btn" data-del-free="${escapeHtml(t.id)}" title="削除">🗑️</button>
          </div>
        `
            )
            .join("")
        : `<div class="hub-empty">いつでもやることリストはまだありません</div>`;
    }

    const dueInput = document.getElementById("deadlineDueInput");
    if (dueInput && !dueInput.value) {
      dueInput.value = addDays(today, 3);
    }
  }

  function renderScheduleMonth() {
    const container = document.getElementById("schedMonthContainer");
    const titleEl = document.getElementById("schedMonthLabel");
    if (!container) return;

    const y = hubState.calYear;
    const m = hubState.calMonth;
    if (titleEl) titleEl.textContent = `${y}年 ${m}月`;

    const firstDay = new Date(y, m - 1, 1);
    const startWeekday = firstDay.getDay(); // 0=Sun
    const daysInMonth = new Date(y, m, 0).getDate();
    const today = localDateStr();
    const jobMap = getJobDeadlinesByDate();

    const weekdays = ["日", "月", "火", "水", "木", "金", "土"];
    let cellsHtml = weekdays
      .map((w, idx) => `<div class="cal-head ${idx === 0 ? "sun" : idx === 6 ? "sat" : ""}">${w}</div>`)
      .join("");

    for (let i = 0; i < startWeekday; i++) {
      cellsHtml += `<div class="cal-cell empty"></div>`;
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const evs = hubState.data.events.filter((e) => e.date === iso);
      const dls = hubState.data.deadlineTasks.filter((t) => t.dueDate === iso && !t.done);
      const jobs = jobMap[iso] || [];
      const isToday = iso === today;
      const isSelected = iso === hubState.selectedScheduleDate;

      const pills = [
        ...evs.slice(0, 2).map((e) => `<span class="cal-tag ev">${escapeHtml((e.time ? e.time + " " : "") + e.title)}</span>`),
        ...dls.slice(0, 2).map((t) => `<span class="cal-tag dl">⏰ ${escapeHtml(t.title)}</span>`),
        ...jobs.slice(0, 1).map((j) => `<span class="cal-tag job">💼 ${escapeHtml(j.company)}</span>`),
      ];
      const total = evs.length + dls.length + jobs.length;
      if (total > pills.length) {
        pills.push(`<span class="cal-tag more">+${total - pills.length}件</span>`);
      }

      cellsHtml += `
        <button type="button" class="cal-cell ${isToday ? "is-today" : ""} ${isSelected ? "is-selected" : ""}" data-cal-pick-date="${iso}">
          <span class="cal-day-num">${day}</span>
          <div class="cal-tags">${pills.join("")}</div>
        </button>
      `;
    }

    // Selected day detail panel below calendar
    const sel = hubState.selectedScheduleDate;
    const selEvents = hubState.data.events.filter((e) => e.date === sel);
    const selDls = hubState.data.deadlineTasks.filter((t) => t.dueDate === sel);
    const selJobs = jobMap[sel] || [];

    const detailItems = [
      ...selEvents.map((e) => `<li>📅 <strong>${escapeHtml(e.time || "終日")}</strong> ${escapeHtml(e.title)}</li>`),
      ...selDls.map((t) => `<li>⏰ [${t.done ? "完了" : "未完了"}] ${escapeHtml(t.title)}</li>`),
      ...selJobs.map((j) => `<li>💼 <strong>就活締切:</strong> ${escapeHtml(j.company)}（${escapeHtml(j.label)}）</li>`),
    ];

    container.innerHTML = `
      <div class="cal-grid">${cellsHtml}</div>
      <div class="cal-selected-box">
        <div class="job-toolbar-row">
          <strong>📌 ${escapeHtml(sel)} の予定・締切（${detailItems.length}件）</strong>
          <button type="button" class="btn btn-primary btn-small" data-jump-day="${escapeHtml(sel)}">この日の入力画面を開く →</button>
        </div>
        ${
          detailItems.length
            ? `<ul class="cal-detail-list">${detailItems.join("")}</ul>`
            : `<p class="eng-subtext" style="margin:6px 0 0;">この日の予定・締切はありません。</p>`
        }
      </div>
    `;
  }

  function renderScheduleYear() {
    const container = document.getElementById("schedYearContainer");
    const titleEl = document.getElementById("schedYearLabel");
    if (!container) return;

    const y = hubState.calYear;
    if (titleEl) titleEl.textContent = `${y}年`;
    const todayPrefix = localDateStr().slice(0, 7);
    const jobMap = getJobDeadlinesByDate();

    const cards = [];
    for (let m = 1; m <= 12; m++) {
      const prefix = `${y}-${String(m).padStart(2, "0")}`;
      const evs = hubState.data.events.filter((e) => (e.date || "").startsWith(prefix));
      const dls = hubState.data.deadlineTasks.filter((t) => (t.dueDate || "").startsWith(prefix));
      const jobs = Object.entries(jobMap)
        .filter(([d]) => d.startsWith(prefix))
        .flatMap(([, list]) => list);

      const highlights = [
        ...jobs.slice(0, 2).map((j) => `💼 ${j.date.slice(8)}日 ${j.company}(${j.label})`),
        ...dls.slice(0, 2).map((t) => `⏰ ${t.dueDate.slice(8)}日 ${t.title}`),
        ...evs.slice(0, 2).map((e) => `📅 ${e.date.slice(8)}日 ${e.title}`),
      ].slice(0, 3);

      cards.push(`
        <button type="button" class="year-month-card ${prefix === todayPrefix ? "is-current" : ""}" data-open-month="${m}">
          <div class="year-month-head">
            <strong>${m}月</strong>
            <span class="meta-chip">計 ${evs.length + dls.length + jobs.length}件</span>
          </div>
          <div class="year-month-counts">
            <span>📅 予定 ${evs.length}</span>
            <span>⏰ 締切 ${dls.length}</span>
            <span>💼 就活 ${jobs.length}</span>
          </div>
          <div class="year-month-highlights">
            ${
              highlights.length
                ? highlights.map((h) => `<div>${escapeHtml(h)}</div>`).join("")
                : `<span class="eng-hint-tag">予定なし</span>`
            }
          </div>
        </button>
      `);
    }

    container.innerHTML = `<div class="year-grid">${cards.join("")}</div>`;
  }

  // ==================== 2. JOB HUNTING TRACKER ====================
  function nearestDeadlineChip(company) {
    const tracks = [
      { label: "インターン", date: company.internDeadline },
      { label: "早期選考", date: company.earlyDeadline },
      { label: "本選考", date: company.mainDeadline },
    ].filter((t) => t.date);

    let best = null;
    for (const t of tracks) {
      const diff = diffDaysFromToday(t.date);
      if (diff !== null && diff >= -3) {
        if (!best || diff < best.diff) best = { ...t, diff };
      }
    }
    if (!best) return "";
    if (best.diff < 0) return `<span class="due-pill overdue">${best.label} 締切超過 (${best.date})</span>`;
    if (best.diff === 0) return `<span class="due-pill today">🔥 ${best.label} 本日締切!</span>`;
    if (best.diff <= 7) return `<span class="due-pill soon">⏰ ${best.label} あと${best.diff}日 (${best.date})</span>`;
    return `<span class="meta-chip">📅 ${best.label}: ${best.date}</span>`;
  }

  function renderAutoResearchBlock(c) {
    const loading = Boolean(hubState.researchLoadingIds[c.id]);
    const ar = c.autoResearch;
    if (loading) {
      return `
        <div class="auto-research-box">
          <div class="auto-research-head"><strong>🤖 自動リサーチ（インターン・選考情報）</strong><span>検索中…</span></div>
          <p class="eng-subtext" style="margin:4px 0 0;">「${escapeHtml(c.name)}」のインターン・早期/本選考情報を自動検索しています…</p>
        </div>
      `;
    }
    if (!ar) {
      return `
        <div class="auto-research-box">
          <div class="auto-research-head">
            <strong>🤖 自動リサーチ（手入力とは別枠で自動保存）</strong>
            <button type="button" class="mini-btn summary-trigger" data-research-company="${escapeHtml(c.id)}">🔎 今すぐ自動検索</button>
          </div>
        </div>
      `;
    }

    const fetchedDate = (ar.fetched_at || "").slice(0, 16).replace("T", " ");
    const internLinks = (ar.intern || [])
      .slice(0, 3)
      .map((it) => `<li><a href="${escapeHtml(it.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(it.title)}</a> <span class="eng-hint-tag">(${escapeHtml(it.source || "")})</span></li>`)
      .join("");
    const selLinks = (ar.selection || [])
      .slice(0, 3)
      .map((it) => `<li><a href="${escapeHtml(it.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(it.title)}</a> <span class="eng-hint-tag">(${escapeHtml(it.source || "")})</span></li>`)
      .join("");
    const newsLinks = (ar.news || [])
      .slice(0, 2)
      .map((it) => `<li><a href="${escapeHtml(it.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(it.title)}</a></li>`)
      .join("");
    const links = ar.links || buildCompanyDirectLinks(c.name);

    return `
      <details class="auto-research-box" open>
        <summary class="auto-research-head">
          <span>🤖 自動取得・保存済み（インターン・選考情報） <small class="eng-hint-tag">更新: ${escapeHtml(fetchedDate)}</small></span>
          <button type="button" class="mini-btn" data-research-company="${escapeHtml(c.id)}" title="最新情報を再検索">↻ 再検索</button>
        </summary>
        ${ar.wiki_summary ? `<p class="auto-wiki">${escapeHtml(ar.wiki_summary)}</p>` : ""}
        ${internLinks ? `<div class="auto-sub-group"><strong>🎓 自動取得：インターン情報</strong><ul>${internLinks}</ul></div>` : ""}
        ${selLinks ? `<div class="auto-sub-group"><strong>⚡ 自動取得：早期選考・本選考・採用</strong><ul>${selLinks}</ul></div>` : ""}
        ${newsLinks ? `<div class="auto-sub-group"><strong>💰 自動取得：待遇・企業動向</strong><ul>${newsLinks}</ul></div>` : ""}
        <div class="auto-quick-links">
          <a class="mini-btn" href="${escapeHtml(links.official_recruit)}" target="_blank" rel="noopener noreferrer">採用公式 ↗</a>
          <a class="mini-btn" href="${escapeHtml(links.intern_search)}" target="_blank" rel="noopener noreferrer">インターン検索 ↗</a>
          <a class="mini-btn" href="${escapeHtml(links.early_search)}" target="_blank" rel="noopener noreferrer">早期選考・ES ↗</a>
          <a class="mini-btn" href="${escapeHtml(links.salary_search)}" target="_blank" rel="noopener noreferrer">初任給・休日 ↗</a>
        </div>
      </details>
    `;
  }

  function renderJobApp() {
    document.querySelectorAll("[data-job-subtab]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.jobSubtab === hubState.jobSubTab);
    });
    document.getElementById("jobCompaniesPanel")?.classList.toggle("hidden", hubState.jobSubTab !== "companies");
    document.getElementById("jobInterviewPanel")?.classList.toggle("hidden", hubState.jobSubTab !== "interview");

    if (hubState.jobSubTab === "interview") {
      window.InterviewPrepApp?.render();
      return;
    }

    const container = document.getElementById("jobCompaniesContainer");
    const countBadge = document.getElementById("jobCountBadge");
    if (!container) return;

    let list = [...hubState.data.companies];
    if (hubState.jobFilter === "intern") {
      list = list.filter((c) => c.internStatus && c.internStatus !== "未設定");
    } else if (hubState.jobFilter === "early") {
      list = list.filter((c) => c.earlyStatus && c.earlyStatus !== "未設定");
    } else if (hubState.jobFilter === "main") {
      list = list.filter((c) => c.mainStatus && c.mainStatus !== "未設定");
    }
    list.sort((a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0));

    if (countBadge) countBadge.textContent = `${list.length}社`;

    document.querySelectorAll("[data-job-filter]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.jobFilter === hubState.jobFilter);
    });
    document.querySelectorAll("[data-job-view]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.jobView === hubState.jobViewMode);
    });

    if (!list.length) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-emoji">💼</div>
          <h3>登録されている企業がありません</h3>
          <p>「＋ 企業を登録」すると、手入力の選考・給料・休みに加えて<strong>インターンや選考情報を自動で検索＆保存</strong>します。</p>
          <div class="speak-actions" style="justify-content:center;">
            <button type="button" class="btn btn-primary" id="openNewCompanyEmptyBtn">＋ 企業を登録する</button>
            <button type="button" class="btn" id="seedSampleCompanyBtn">🧪 サンプル企業を入れて試す</button>
          </div>
        </div>
      `;
      return;
    }

    if (hubState.jobViewMode === "compare") {
      container.innerHTML = `
        <div class="compare-table-wrap">
          <table class="compare-table">
            <thead>
              <tr>
                <th>企業名</th>
                <th>志望度</th>
                <th>インターン</th>
                <th>早期選考</th>
                <th>本選考</th>
                <th>給料・待遇</th>
                <th>休み・働き方</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              ${list
                .map(
                  (c) => `
                <tr>
                  <td><strong>${escapeHtml(c.name)}</strong><br/><span class="eng-hint-tag">${escapeHtml(c.industry || "")}</span></td>
                  <td>${"★".repeat(Number(c.rating) || 1)}</td>
                  <td>${escapeHtml(c.internStatus || "-")}<br/><span class="eng-hint-tag">${escapeHtml(c.internDeadline || "")}</span></td>
                  <td>${escapeHtml(c.earlyStatus || "-")}<br/><span class="eng-hint-tag">${escapeHtml(c.earlyDeadline || "")}</span></td>
                  <td>${escapeHtml(c.mainStatus || "-")}<br/><span class="eng-hint-tag">${escapeHtml(c.mainDeadline || "")}</span></td>
                  <td>${escapeHtml(c.salary || "-")}</td>
                  <td>${escapeHtml(c.holidays || "-")}</td>
                  <td>
                    <button type="button" class="mini-btn" data-edit-company="${escapeHtml(c.id)}">編集</button>
                    <button type="button" class="mini-btn summary-trigger" data-open-interview="${escapeHtml(c.id)}">🎤 面接</button>
                  </td>
                </tr>
              `
                )
                .join("")}
            </tbody>
          </table>
        </div>
      `;
      return;
    }

    container.innerHTML = `
      <div class="job-grid">
        ${list
          .map((c) => `
            <article class="job-card">
              <div class="job-card-head">
                <div>
                  <div class="job-title-row">
                    <h3 class="job-name">${escapeHtml(c.name)}</h3>
                    <span class="job-stars">${"★".repeat(Number(c.rating) || 1)}</span>
                  </div>
                  <div class="eng-hint-tag">${escapeHtml(c.industry || "業界未設定")} ${c.location ? `• 📍 ${escapeHtml(c.location)}` : ""}</div>
                </div>
                <div class="article-actions">
                  <button type="button" class="mini-btn summary-trigger" data-open-interview="${escapeHtml(c.id)}">🎤 面接対策</button>
                  <button type="button" class="mini-btn" data-edit-company="${escapeHtml(c.id)}">✏️ 編集</button>
                  <button type="button" class="mini-btn" data-del-company="${escapeHtml(c.id)}">🗑️</button>
                </div>
              </div>

              ${nearestDeadlineChip(c) ? `<div style="margin-bottom:10px;">${nearestDeadlineChip(c)}</div>` : ""}

              <div class="job-tracks">
                <div class="job-track-box">
                  <div class="job-track-label">🎓 インターン</div>
                  <div class="job-track-status">${escapeHtml(c.internStatus || "未設定")}</div>
                  ${c.internDeadline ? `<div class="job-track-sub">締切: ${escapeHtml(c.internDeadline)}</div>` : ""}
                  ${c.internDetail ? `<div class="job-track-sub">${escapeHtml(c.internDetail)}</div>` : ""}
                </div>
                <div class="job-track-box">
                  <div class="job-track-label">⚡ 早期選考</div>
                  <div class="job-track-status">${escapeHtml(c.earlyStatus || "未設定")}</div>
                  ${c.earlyDeadline ? `<div class="job-track-sub">締切: ${escapeHtml(c.earlyDeadline)}</div>` : ""}
                  ${c.earlyDetail ? `<div class="job-track-sub">${escapeHtml(c.earlyDetail)}</div>` : ""}
                </div>
                <div class="job-track-box">
                  <div class="job-track-label">🏁 本選考</div>
                  <div class="job-track-status">${escapeHtml(c.mainStatus || "未設定")}</div>
                  ${c.mainDeadline ? `<div class="job-track-sub">締切: ${escapeHtml(c.mainDeadline)}</div>` : ""}
                  ${c.mainDetail ? `<div class="job-track-sub">${escapeHtml(c.mainDetail)}</div>` : ""}
                </div>
              </div>

              <div class="job-specs">
                <div class="job-spec-row"><span class="job-spec-k">📋 募集要項</span><span class="job-spec-v">${escapeHtml(c.role || "未記入")}</span></div>
                <div class="job-spec-row"><span class="job-spec-k">💰 給料・待遇</span><span class="job-spec-v">${escapeHtml(c.salary || "未記入")}</span></div>
                <div class="job-spec-row"><span class="job-spec-k">🏖️ 休み・働き方</span><span class="job-spec-v">${escapeHtml(c.holidays || "未記入")}</span></div>
                ${c.memo ? `<div class="job-spec-row"><span class="job-spec-k">📝 自分メモ</span><span class="job-spec-v">${escapeHtml(c.memo)}</span></div>` : ""}
              </div>

              ${renderAutoResearchBlock(c)}

              ${
                c.mypageUrl
                  ? `<div class="job-card-footer"><a class="mini-btn summary-trigger" href="${escapeHtml(c.mypageUrl)}" target="_blank" rel="noopener noreferrer">採用・マイページを開く ↗</a></div>`
                  : ""
              }
            </article>
          `)
          .join("")}
      </div>
    `;
  }

  function renderJobNewsSection() {
    const el = document.getElementById("jobDailyNewsList");
    if (!el) return;
    if (!hubState.jobNews.length) {
      el.innerHTML = `<div class="hub-empty">就活・インターンニュースを取得中または未取得です</div>`;
      return;
    }
    el.innerHTML = hubState.jobNews
      .slice(0, 8)
      .map(
        (n) => `
      <a class="job-news-item" href="${escapeHtml(n.url)}" target="_blank" rel="noopener noreferrer">
        <span class="job-news-title">${escapeHtml(n.title)}</span>
        <span class="eng-hint-tag">${escapeHtml(n.source || "")} ↗</span>
      </a>
    `
      )
      .join("");
  }

  function openCompanyModal(companyId = null) {
    const modal = document.getElementById("companyModal");
    const form = document.getElementById("companyForm");
    const titleEl = document.getElementById("companyModalTitle");
    if (!modal || !form) return;

    hubState.editingCompanyId = companyId;
    form.reset();
    if (companyId) {
      const c = hubState.data.companies.find((x) => x.id === companyId);
      if (c) {
        if (titleEl) titleEl.textContent = `${c.name} を編集`;
        for (const [k, v] of Object.entries(c)) {
          if (form.elements[k]) form.elements[k].value = v ?? "";
        }
      }
    } else {
      if (titleEl) titleEl.textContent = "企業を登録（保存後にインターン・選考情報を自動検索します）";
      if (form.elements.rating) form.elements.rating.value = "3";
    }
    modal.classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }

  function closeCompanyModal() {
    const modal = document.getElementById("companyModal");
    if (modal) modal.classList.add("hidden");
    document.body.style.overflow = "";
    hubState.editingCompanyId = null;
  }

  function seedSampleCompanies() {
    const today = localDateStr();
    const c1 = {
      id: uid("comp"),
      name: "三菱電機",
      industry: "重電・パワーエレクトロニクス",
      rating: "3",
      internStatus: "ES提出済",
      internDeadline: addDays(today, 5),
      internDetail: "5days 技術系インターン（SiCパワーデバイス・電力変換）",
      earlyStatus: "案内待ち",
      earlyDeadline: addDays(today, 30),
      earlyDetail: "インターン参加者向けリクルーター面談",
      mainStatus: "未応募",
      mainDeadline: "",
      mainDetail: "Webテスト + 面接2回",
      role: "研究開発・パワーエレクトロニクス設計",
      location: "東京・神奈川・兵庫",
      salary: "院卒月給 29万円〜 / 賞与年2回 / 独身寮・社宅制度あり",
      holidays: "年間休日 126日 / 完全週休2日制 / フレックス・在宅勤務あり",
      mypageUrl: "",
      memo: "研究内容（パワエレ・DWPT）と親和性が高い",
    };
    const c2 = {
      id: uid("comp"),
      name: "トヨタ自動車",
      industry: "自動車・EV電動化",
      rating: "3",
      internStatus: "参加確定",
      internDeadline: addDays(today, 14),
      internDetail: "EV駆動・電動化システム開発インターン",
      earlyStatus: "書類通過",
      earlyDeadline: addDays(today, 10),
      earlyDetail: "一次技術面接（研究概要5分）",
      mainStatus: "未応募",
      mainDeadline: "",
      mainDetail: "",
      role: "電動パワートレイン・車載インバータ・給電システム開発",
      location: "愛知・東京",
      salary: "院卒月給 30万円〜 / 賞与高水準 / 福利厚生充実",
      holidays: "年間休日 121日（GW・夏季・年末年始大型連休）/ 在宅併用",
      mypageUrl: "",
      memo: "面接対策タブで志望動機と研究説明をブラッシュアップする",
    };
    hubState.data.companies.push(c1, c2);
    saveWorkspace();
    renderJobApp();
    fetchAndSaveCompanyResearch(c1, true);
    fetchAndSaveCompanyResearch(c2, true);
    window.TrendPulseToast?.("サンプル企業2社を追加し、インターン・選考情報を自動検索しています！");
  }

  // ==================== 3. QUICK MEMO & FUN STORIES / WISHLIST ====================
  const MEMO_CATS = {
    all: "✨ すべて",
    story: "😄 面白かった・話せるネタ",
    wishlist: "🛒 ほしいもの",
    idea: "💡 アイデア",
    study: "📚 勉強・研究",
    other: "📌 なんでも",
  };

  function syncMemoFormPlaceholders() {
    const cat = document.getElementById("memoCatInput")?.value || "story";
    const titleEl = document.getElementById("memoTitleInput");
    const bodyEl = document.getElementById("memoBodyInput");
    const extraEl = document.getElementById("memoExtraInput");
    if (!titleEl || !bodyEl || !extraEl) return;
    if (cat === "story") {
      titleEl.placeholder = "話のタイトル（例: 電車で起きた面白い出来事、教授の名言）";
      bodyEl.placeholder = "エピソードの流れ・オチ・ひとことポイント";
      extraEl.placeholder = "誰に話したい？（例: 友達、飲み会、面接雑談）";
    } else if (cat === "wishlist") {
      titleEl.placeholder = "ほしいもの（例: ノイキャンイヤホン、技術書）";
      bodyEl.placeholder = "欲しい理由・スペックメモ（任意）";
      extraEl.placeholder = "用途・メモタグ（任意）";
    } else {
      titleEl.placeholder = "タイトル";
      bodyEl.placeholder = "詳細メモ（任意）";
      extraEl.placeholder = "タグ・補足（任意）";
    }
  }

  function renderMemoApp() {
    const today = localDateStr();
    const dailyInput = document.getElementById("memoDailyLogInput");
    const dailyDateLabel = document.getElementById("memoDailyDateLabel");
    if (dailyDateLabel) dailyDateLabel.textContent = `${today} のひとことメモ（毎日自動切替）`;
    if (dailyInput && document.activeElement !== dailyInput) {
      dailyInput.value = hubState.data.dailyLogs?.[today] || "";
    }

    const wishItems = hubState.data.memos.filter((m) => m.category === "wishlist" && !m.done);
    const wishSum = wishItems.reduce((acc, m) => acc + (Number(m.price) || 0), 0);
    const storyItems = hubState.data.memos.filter((m) => m.category === "story");
    const wishSummaryEl = document.getElementById("memoWishlistSummary");
    if (wishSummaryEl) {
      wishSummaryEl.textContent = `😄 話せるネタ ${storyItems.length}件 ／ 🛒 ほしいもの ¥${wishSum.toLocaleString("ja-JP")}`;
    }

    // Random story spotlight box
    const spotEl = document.getElementById("memoStorySpotlight");
    if (spotEl) {
      const picked = hubState.spotlightStoryId
        ? storyItems.find((x) => x.id === hubState.spotlightStoryId)
        : null;
      if (picked) {
        spotEl.classList.remove("hidden");
        spotEl.innerHTML = `
          <div>
            <strong>🎲 今日のトークネタ：${escapeHtml(picked.title)}</strong>
            ${picked.extraTag ? `<span class="meta-chip" style="margin-left:6px;">👤 ${escapeHtml(picked.extraTag)}</span>` : ""}
            ${picked.body ? `<p style="margin:6px 0 0; font-size:0.86rem;">${escapeHtml(picked.body).replace(/\n/g, "<br/>")}</p>` : ""}
          </div>
          <button type="button" class="mini-btn" id="closeStorySpotlightBtn">✕</button>
        `;
      } else {
        spotEl.classList.add("hidden");
      }
    }

    document.querySelectorAll("[data-memo-cat]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.memoCat === hubState.memoCategory);
    });

    const q = hubState.memoSearch.trim().toLowerCase();
    let list = hubState.data.memos.filter((m) => {
      if (hubState.memoCategory !== "all" && m.category !== hubState.memoCategory) return false;
      if (!q) return true;
      return (
        (m.title || "").toLowerCase().includes(q) ||
        (m.body || "").toLowerCase().includes(q) ||
        (m.extraTag || "").toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      if (Boolean(a.done) !== Boolean(b.done)) return a.done ? 1 : -1;
      return (b.createdAt || "").localeCompare(a.createdAt || "");
    });

    const grid = document.getElementById("memoGrid");
    if (!grid) return;
    if (!list.length) {
      grid.innerHTML = `<div class="empty-state"><div class="empty-emoji">📝</div><h3>メモがまだありません</h3><p>「😄 面白かった・話せるネタ」「🛒 ほしいもの」「💡 アイデア」など何でも自由に保存できます。</p></div>`;
      return;
    }

    grid.innerHTML = list
      .map(
        (m) => `
      <article class="memo-card ${m.category === "story" ? "story-card" : ""} ${m.pinned ? "pinned" : ""} ${m.done ? "is-done" : ""}">
        <div class="memo-card-top">
          <span class="cat-badge">${MEMO_CATS[m.category] || "📌 メモ"}</span>
          <div class="article-actions">
            ${m.price ? `<span class="metric-badge">¥${Number(m.price).toLocaleString("ja-JP")}</span>` : ""}
            <button type="button" class="mini-btn ${m.pinned ? "saved" : ""}" data-pin-memo="${escapeHtml(m.id)}" title="ピン留め">${m.pinned ? "📌" : "📍"}</button>
            <button type="button" class="mini-btn" data-toggle-memo="${escapeHtml(m.id)}" title="話した/購入済">${m.done ? "✓" : "○"}</button>
            <button type="button" class="mini-btn" data-del-memo="${escapeHtml(m.id)}" title="削除">🗑️</button>
          </div>
        </div>
        <h3 class="memo-title">${escapeHtml(m.title)}</h3>
        ${m.extraTag ? `<div class="eng-hint-tag">🏷 ${escapeHtml(m.extraTag)}</div>` : ""}
        ${m.body ? `<p class="memo-body">${escapeHtml(m.body).replace(/\n/g, "<br/>")}</p>` : ""}
        <div class="memo-footer">
          <span class="eng-hint-tag">${escapeHtml((m.createdAt || "").slice(0, 10))}</span>
          ${
            m.url
              ? `<a class="mini-btn summary-trigger" href="${escapeHtml(m.url)}" target="_blank" rel="noopener noreferrer">リンク ↗</a>`
              : ""
          }
        </div>
      </article>
    `
      )
      .join("");
  }

  function renderAllHubApps() {
    renderScheduleApp();
    renderJobApp();
    renderJobNewsSection();
    renderMemoApp();
    updatePortalHubCards();
    window.InterviewPrepApp?.render();
  }

  // ==================== EVENT BINDING ====================
  function bindHubEvents() {
    // Schedule view mode (Day / Month / Year)
    document.getElementById("scheduleView")?.addEventListener("click", (e) => {
      const modeBtn = e.target.closest("[data-sched-mode]");
      if (modeBtn) {
        hubState.scheduleViewMode = modeBtn.dataset.schedMode;
        const [y, m] = hubState.selectedScheduleDate.split("-").map(Number);
        if (y && m) {
          hubState.calYear = y;
          hubState.calMonth = m;
        }
        renderScheduleApp();
        return;
      }

      const pickDate = e.target.closest("[data-cal-pick-date]");
      if (pickDate) {
        hubState.selectedScheduleDate = pickDate.dataset.calPickDate;
        renderScheduleMonth();
        return;
      }

      const jumpDay = e.target.closest("[data-jump-day]");
      if (jumpDay) {
        hubState.selectedScheduleDate = jumpDay.dataset.jumpDay;
        hubState.scheduleViewMode = "day";
        renderScheduleApp();
        return;
      }

      const openMonth = e.target.closest("[data-open-month]");
      if (openMonth) {
        hubState.calMonth = Number(openMonth.dataset.openMonth);
        hubState.scheduleViewMode = "month";
        renderScheduleApp();
        return;
      }

      if (e.target.closest("#schedPrevMonthBtn")) {
        hubState.calMonth -= 1;
        if (hubState.calMonth < 1) {
          hubState.calMonth = 12;
          hubState.calYear -= 1;
        }
        renderScheduleApp();
        return;
      }
      if (e.target.closest("#schedThisMonthBtn")) {
        const d = new Date();
        hubState.calYear = d.getFullYear();
        hubState.calMonth = d.getMonth() + 1;
        hubState.selectedScheduleDate = localDateStr(d);
        renderScheduleApp();
        return;
      }
      if (e.target.closest("#schedNextMonthBtn")) {
        hubState.calMonth += 1;
        if (hubState.calMonth > 12) {
          hubState.calMonth = 1;
          hubState.calYear += 1;
        }
        renderScheduleApp();
        return;
      }
      if (e.target.closest("#schedPrevYearBtn")) {
        hubState.calYear -= 1;
        renderScheduleApp();
        return;
      }
      if (e.target.closest("#schedThisYearBtn")) {
        hubState.calYear = new Date().getFullYear();
        renderScheduleApp();
        return;
      }
      if (e.target.closest("#schedNextYearBtn")) {
        hubState.calYear += 1;
        renderScheduleApp();
        return;
      }

      const delEv = e.target.closest("[data-del-event]");
      if (delEv) {
        hubState.data.events = hubState.data.events.filter((x) => x.id !== delEv.dataset.delEvent);
        saveWorkspace();
        renderScheduleApp();
        return;
      }
      const delDl = e.target.closest("[data-del-deadline]");
      if (delDl) {
        hubState.data.deadlineTasks = hubState.data.deadlineTasks.filter((x) => x.id !== delDl.dataset.delDeadline);
        saveWorkspace();
        renderScheduleApp();
        return;
      }
      const delFt = e.target.closest("[data-del-free]");
      if (delFt) {
        hubState.data.freeTasks = hubState.data.freeTasks.filter((x) => x.id !== delFt.dataset.delFree);
        saveWorkspace();
        renderScheduleApp();
      }
    });

    // Day nav
    document.getElementById("schedPrevDayBtn")?.addEventListener("click", () => {
      hubState.selectedScheduleDate = addDays(hubState.selectedScheduleDate, -1);
      renderScheduleApp();
    });
    document.getElementById("schedTodayBtn")?.addEventListener("click", () => {
      hubState.selectedScheduleDate = localDateStr();
      renderScheduleApp();
    });
    document.getElementById("schedNextDayBtn")?.addEventListener("click", () => {
      hubState.selectedScheduleDate = addDays(hubState.selectedScheduleDate, 1);
      renderScheduleApp();
    });
    document.getElementById("schedDatePicker")?.addEventListener("change", (e) => {
      if (e.target.value) {
        hubState.selectedScheduleDate = e.target.value;
        renderScheduleApp();
      }
    });

    document.getElementById("addEventForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = document.getElementById("eventTitleInput")?.value.trim();
      const time = document.getElementById("eventTimeInput")?.value || "";
      const note = document.getElementById("eventNoteInput")?.value.trim() || "";
      if (!title) return;
      hubState.data.events.push({ id: uid("ev"), date: hubState.selectedScheduleDate, time, title, note });
      e.target.reset();
      saveWorkspace();
      renderScheduleApp();
      window.TrendPulseToast?.("予定を追加しました");
    });

    document.getElementById("addDeadlineForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = document.getElementById("deadlineTitleInput")?.value.trim();
      const dueDate = document.getElementById("deadlineDueInput")?.value || localDateStr();
      const priority = document.getElementById("deadlinePrioInput")?.value || "mid";
      if (!title) return;
      hubState.data.deadlineTasks.push({ id: uid("dl"), dueDate, priority, title, done: false });
      document.getElementById("deadlineTitleInput").value = "";
      saveWorkspace();
      renderScheduleApp();
      window.TrendPulseToast?.(`締切タスクを追加しました（${dueDate}まで）`);
    });

    document.getElementById("addFreeTaskForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = document.getElementById("freeTaskTitleInput")?.value.trim();
      const priority = document.getElementById("freeTaskPrioInput")?.value || "mid";
      if (!title) return;
      hubState.data.freeTasks.push({ id: uid("ft"), priority, title, done: false });
      document.getElementById("freeTaskTitleInput").value = "";
      saveWorkspace();
      renderScheduleApp();
      window.TrendPulseToast?.("やることリストに追加しました");
    });

    document.getElementById("scheduleView")?.addEventListener("change", (e) => {
      const dlId = e.target.dataset?.toggleDeadline;
      if (dlId) {
        const t = hubState.data.deadlineTasks.find((x) => x.id === dlId);
        if (t) t.done = e.target.checked;
        saveWorkspace();
        renderScheduleApp();
        return;
      }
      const ftId = e.target.dataset?.toggleFree;
      if (ftId) {
        const t = hubState.data.freeTasks.find((x) => x.id === ftId);
        if (t) t.done = e.target.checked;
        saveWorkspace();
        renderScheduleApp();
      }
    });

    // Job Hunting Controls
    document.getElementById("addCompanyBtn")?.addEventListener("click", () => openCompanyModal(null));
    document.getElementById("companyModalCloseBtn")?.addEventListener("click", closeCompanyModal);
    document.getElementById("companyCancelBtn")?.addEventListener("click", closeCompanyModal);
    document.getElementById("companyModal")?.addEventListener("click", (e) => {
      if (e.target.id === "companyModal") closeCompanyModal();
    });

    document.getElementById("companyForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const record = Object.fromEntries(fd.entries());
      if (!record.name || !record.name.trim()) return;
      record.name = record.name.trim();

      let savedCompany = null;
      let shouldResearch = false;
      if (hubState.editingCompanyId) {
        const idx = hubState.data.companies.findIndex((c) => c.id === hubState.editingCompanyId);
        if (idx >= 0) {
          const oldName = hubState.data.companies[idx].name;
          hubState.data.companies[idx] = { ...hubState.data.companies[idx], ...record };
          savedCompany = hubState.data.companies[idx];
          shouldResearch = oldName !== record.name || !savedCompany.autoResearch;
        }
      } else {
        savedCompany = { id: uid("comp"), ...record };
        hubState.data.companies.push(savedCompany);
        shouldResearch = true;
      }
      saveWorkspace();
      closeCompanyModal();
      renderJobApp();
      window.InterviewPrepApp?.render();
      if (savedCompany && shouldResearch) {
        fetchAndSaveCompanyResearch(savedCompany, false);
      } else {
        window.TrendPulseToast?.(`「${record.name}」を保存しました`);
      }
    });

    document.getElementById("jobView")?.addEventListener("click", (e) => {
      const subBtn = e.target.closest("[data-job-subtab]");
      if (subBtn) {
        hubState.jobSubTab = subBtn.dataset.jobSubtab;
        renderJobApp();
        return;
      }
      const openIv = e.target.closest("[data-open-interview]");
      if (openIv) {
        hubState.jobSubTab = "interview";
        renderJobApp();
        window.InterviewPrepApp?.openForCompany(openIv.dataset.openInterview);
        return;
      }
      const resBtn = e.target.closest("[data-research-company]");
      if (resBtn) {
        e.preventDefault();
        e.stopPropagation();
        const c = hubState.data.companies.find((x) => x.id === resBtn.dataset.researchCompany);
        if (c) fetchAndSaveCompanyResearch(c, false);
        return;
      }
      const fBtn = e.target.closest("[data-job-filter]");
      if (fBtn) {
        hubState.jobFilter = fBtn.dataset.jobFilter;
        renderJobApp();
        return;
      }
      const vBtn = e.target.closest("[data-job-view]");
      if (vBtn) {
        hubState.jobViewMode = vBtn.dataset.jobView;
        renderJobApp();
        return;
      }
      const editBtn = e.target.closest("[data-edit-company]");
      if (editBtn) {
        openCompanyModal(editBtn.dataset.editCompany);
        return;
      }
      const delBtn = e.target.closest("[data-del-company]");
      if (delBtn) {
        hubState.data.companies = hubState.data.companies.filter((c) => c.id !== delBtn.dataset.delCompany);
        saveWorkspace();
        renderJobApp();
        window.InterviewPrepApp?.render();
        window.TrendPulseToast?.("企業を削除しました");
        return;
      }
      if (e.target.closest("#openNewCompanyEmptyBtn")) {
        openCompanyModal(null);
        return;
      }
      if (e.target.closest("#seedSampleCompanyBtn")) {
        seedSampleCompanies();
      }
    });

    // Memo Controls
    document.getElementById("memoCatInput")?.addEventListener("change", syncMemoFormPlaceholders);
    syncMemoFormPlaceholders();

    document.getElementById("addMemoForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = document.getElementById("memoTitleInput")?.value.trim();
      const body = document.getElementById("memoBodyInput")?.value.trim() || "";
      const category = document.getElementById("memoCatInput")?.value || "story";
      const priceRaw = document.getElementById("memoPriceInput")?.value.trim() || "";
      const extraTag = document.getElementById("memoExtraInput")?.value.trim() || "";
      const url = document.getElementById("memoUrlInput")?.value.trim() || "";
      if (!title) return;
      hubState.data.memos.unshift({
        id: uid("memo"),
        category,
        title,
        body,
        price: priceRaw ? Number(priceRaw) : null,
        extraTag,
        url,
        pinned: false,
        done: false,
        createdAt: new Date().toISOString(),
      });
      e.target.reset();
      document.getElementById("memoCatInput").value = category;
      syncMemoFormPlaceholders();
      saveWorkspace();
      renderMemoApp();
      window.TrendPulseToast?.("メモを保存しました");
    });

    document.getElementById("memoDailyLogInput")?.addEventListener("input", (e) => {
      const today = localDateStr();
      hubState.data.dailyLogs = hubState.data.dailyLogs || {};
      hubState.data.dailyLogs[today] = e.target.value;
      saveWorkspace();
    });

    document.getElementById("memoSearchInput")?.addEventListener("input", (e) => {
      hubState.memoSearch = e.target.value;
      renderMemoApp();
    });

    document.getElementById("randomStoryBtn")?.addEventListener("click", () => {
      const stories = hubState.data.memos.filter((m) => m.category === "story");
      if (!stories.length) {
        window.TrendPulseToast?.("まだ「😄 面白かった・話せるネタ」が登録されていません！");
        return;
      }
      const chosen = stories[Math.floor(Math.random() * stories.length)];
      hubState.spotlightStoryId = chosen.id;
      renderMemoApp();
    });

    document.getElementById("memoView")?.addEventListener("click", (e) => {
      if (e.target.closest("#closeStorySpotlightBtn")) {
        hubState.spotlightStoryId = null;
        renderMemoApp();
        return;
      }
      const catBtn = e.target.closest("[data-memo-cat]");
      if (catBtn) {
        hubState.memoCategory = catBtn.dataset.memoCat;
        renderMemoApp();
        return;
      }
      const pinBtn = e.target.closest("[data-pin-memo]");
      if (pinBtn) {
        const m = hubState.data.memos.find((x) => x.id === pinBtn.dataset.pinMemo);
        if (m) m.pinned = !m.pinned;
        saveWorkspace();
        renderMemoApp();
        return;
      }
      const togBtn = e.target.closest("[data-toggle-memo]");
      if (togBtn) {
        const m = hubState.data.memos.find((x) => x.id === togBtn.dataset.toggleMemo);
        if (m) m.done = !m.done;
        saveWorkspace();
        renderMemoApp();
        return;
      }
      const delBtn = e.target.closest("[data-del-memo]");
      if (delBtn) {
        hubState.data.memos = hubState.data.memos.filter((x) => x.id !== delBtn.dataset.delMemo);
        saveWorkspace();
        renderMemoApp();
      }
    });

    // Global Workspace Backup Export / Import
    document.getElementById("exportHubBackupBtn")?.addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(hubState.data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `daily-hub-backup-${localDateStr()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      window.TrendPulseToast?.("スケジュール・就活・面接回答案・メモをすべてバックアップしました");
    });

    document.getElementById("importHubBackupInput")?.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || "{}"));
          hubState.data = { ...defaultWorkspace(), ...parsed };
          saveWorkspace();
          renderAllHubApps();
          window.TrendPulseToast?.("バックアップデータを復元しました！");
        } catch {
          window.TrendPulseToast?.("JSONファイルの読み込みに失敗しました");
        }
      };
      reader.readAsText(file);
    });
  }

  window.DailyHubApps = {
    init: () => {
      bindHubEvents();
      window.InterviewPrepApp?.init({
        getWorkspace: () => hubState.data,
        saveWorkspace,
      });
      renderAllHubApps();
      tryLoadServerWorkspace();
      loadJobNewsAndStaticResearch();
    },
    onDayRollover: () => {
      const d = new Date();
      hubState.selectedScheduleDate = localDateStr(d);
      hubState.calYear = d.getFullYear();
      hubState.calMonth = d.getMonth() + 1;
      renderAllHubApps();
      loadJobNewsAndStaticResearch();
    },
    refreshJobNews: loadJobNewsAndStaticResearch,
  };
})();
