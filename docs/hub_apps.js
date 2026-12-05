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
      events: [],        // { id, date, time, title, note }
      deadlineTasks: [], // { id, dueDate, priority, title, done }
      freeTasks: [],     // { id, priority, title, done }
      companies: [],     // { id, name, industry, rating, internStatus, internDeadline, internDetail, earlyStatus, earlyDeadline, earlyDetail, mainStatus, mainDeadline, mainDetail, role, location, salary, holidays, mypageUrl, memo }
      memos: [],         // { id, category, title, body, price, url, pinned, done, createdAt }
      dailyLogs: {},     // { "YYYY-MM-DD": "..." }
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

  const hubState = {
    data: loadWorkspace(),
    selectedScheduleDate: localDateStr(),
    jobFilter: "all", // all | intern | early | main
    jobViewMode: "cards", // cards | compare
    editingCompanyId: null,
    jobNews: [],
    memoCategory: "all", // all | wishlist | idea | study | other
    memoSearch: "",
    editingMemoId: null,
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
    // Optional background sync to local Python server (ignored in GitHub Pages static mode)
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

  async function loadJobNews() {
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
    renderJobNewsSection();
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
      pSchedMeta.textContent = `今日の予定 ${todayEvents}件 ／ 締切タスク ${activeDeadlines.length}件 ／ いつでもToDo ${activeFree}件`;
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
        ? `登録企業 ${compCount}社${upcomingJobDeadlines ? `（7日以内の締切 ${upcomingJobDeadlines}社）` : ""}`
        : "志望企業のインターン・早期・本選考・給料・休みを一元管理";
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
    const wishCount = hubState.data.memos.filter((m) => m.category === "wishlist" && !m.done).length;
    const pMemoMeta = document.getElementById("portalMemoMeta");
    const pMemoBadge = document.getElementById("portalMemoBadge");
    if (pMemoMeta) {
      pMemoMeta.textContent = memoCount
        ? `全メモ ${memoCount}件（🛒 ほしいもの未購入 ${wishCount}件）`
        : "ほしいもの・アイデア・勉強メモ・今日のひとことログを自由に保存";
    }
    if (pMemoBadge) {
      pMemoBadge.textContent = `${memoCount}件`;
    }
  }

  // ==================== 1. SCHEDULE & TASKS ====================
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
    const dateInput = document.getElementById("schedDatePicker");
    const dateBadge = document.getElementById("schedDateBadge");
    const today = localDateStr();
    if (dateInput) dateInput.value = hubState.selectedScheduleDate;
    if (dateBadge) {
      const suffix = hubState.selectedScheduleDate === today ? "（今日）" : "";
      dateBadge.textContent = `${hubState.selectedScheduleDate}${suffix}`;
    }

    // 1) Events on selected date
    const eventsEl = document.getElementById("schedEventsList");
    if (eventsEl) {
      const dayEvents = hubState.data.events
        .filter((e) => e.date === hubState.selectedScheduleDate)
        .sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99"));
      eventsEl.innerHTML = dayEvents.length
        ? dayEvents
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
            .join("")
        : `<div class="hub-empty">この日の予定はまだありません</div>`;
    }

    // 2) Deadline tasks ("その日までにやらないといけないこと")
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

    // 3) Free tasks ("予定とは関係なくやらないといけないこと")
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

    // Default due date input to today + 3 days if empty
    const dueInput = document.getElementById("deadlineDueInput");
    if (dueInput && !dueInput.value) {
      dueInput.value = addDays(today, 3);
    }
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

  function renderJobApp() {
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
          <p>「＋ 企業を登録」から志望企業のインターン・早期選考・本選考・募集要項・給料・休みを追加できます。</p>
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
                  <td><button type="button" class="mini-btn" data-edit-company="${escapeHtml(c.id)}">編集</button></td>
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
          .map((c) => {
            const searchNewsUrl = `https://news.google.com/search?q=${encodeURIComponent(c.name + " 新卒 OR インターン OR 採用")}&hl=ja&gl=JP&ceid=JP:ja`;
            return `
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
                ${c.memo ? `<div class="job-spec-row"><span class="job-spec-k">📝 メモ</span><span class="job-spec-v">${escapeHtml(c.memo)}</span></div>` : ""}
              </div>

              <div class="job-card-footer">
                ${
                  c.mypageUrl
                    ? `<a class="mini-btn summary-trigger" href="${escapeHtml(c.mypageUrl)}" target="_blank" rel="noopener noreferrer">採用・マイページ ↗</a>`
                    : `<span></span>`
                }
                <a class="mini-btn" href="${escapeHtml(searchNewsUrl)}" target="_blank" rel="noopener noreferrer">🔍 最新選考ニュース</a>
              </div>
            </article>
          `;
          })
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
      if (titleEl) titleEl.textContent = "企業を登録（インターン・選考・給料・休み）";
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
    hubState.data.companies.push(
      {
        id: uid("comp"),
        name: "サンプル電機メーカー（例）",
        industry: "重電・パワーエレクトロニクス",
        rating: "3",
        internStatus: "ES提出済",
        internDeadline: addDays(today, 5),
        internDetail: "5days 技術系インターン（SiCインバータ開発テーマ）",
        earlyStatus: "案内待ち",
        earlyDeadline: addDays(today, 30),
        earlyDetail: "インターン参加者向けリクルーター面談あり",
        mainStatus: "未応募",
        mainDeadline: "",
        mainDetail: "Webテスト(SPI) + 面接2回",
        role: "研究開発・パワーエレクトロニクス設計（院卒/学部卒）",
        location: "東京・神奈川・兵庫",
        salary: "院卒月給 29.5万円 / 想定初年度年収 約520万円 / 賞与年2回 / 独身寮あり",
        holidays: "年間休日 126日 / 完全週休2日制 / 有給取得率 82% / フレックス・在宅可",
        mypageUrl: "",
        memo: "DWPTやSiC関連の研究内容を軸にガクチカを整理する（自由に編集・削除してください）",
      },
      {
        id: uid("comp"),
        name: "サンプル自動車モビリティ（例）",
        industry: "自動車・EV電動化",
        rating: "3",
        internStatus: "参加確定",
        internDeadline: addDays(today, 14),
        internDetail: "EV駆動・ワイヤレス給電システム体験ワーク",
        earlyStatus: "書類通過",
        earlyDeadline: addDays(today, 10),
        earlyDetail: "一次技術面接（研究概要スライド5分）",
        mainStatus: "未応募",
        mainDeadline: "",
        mainDetail: "",
        role: "電動パワートレイン・車載インバータ開発",
        location: "愛知・東京",
        salary: "院卒月給 30万円 / 賞与5.5ヶ月分 / 住宅補助・食堂完備",
        holidays: "年間休日 121日（GW・夏季・年末年始大型連休あり）/ リモート併用",
        mypageUrl: "",
        memo: "研究スライドを英語/日本語の両方で説明できるように準備",
      }
    );
    saveWorkspace();
    renderJobApp();
    window.TrendPulseToast?.("サンプル企業2社を追加しました（自由に編集・削除できます）");
  }

  // ==================== 3. QUICK MEMO & WISHLIST ====================
  const MEMO_CATS = {
    all: "✨ すべて",
    wishlist: "🛒 ほしいもの",
    idea: "💡 アイデア",
    study: "📚 勉強・研究",
    other: "📌 なんでも",
  };

  function renderMemoApp() {
    const today = localDateStr();
    const dailyInput = document.getElementById("memoDailyLogInput");
    const dailyDateLabel = document.getElementById("memoDailyDateLabel");
    if (dailyDateLabel) dailyDateLabel.textContent = `${today} のひとことメモ（毎日自動切替）`;
    if (dailyInput && document.activeElement !== dailyInput) {
      dailyInput.value = hubState.data.dailyLogs?.[today] || "";
    }

    // Wishlist total calculation
    const wishItems = hubState.data.memos.filter((m) => m.category === "wishlist" && !m.done);
    const wishSum = wishItems.reduce((acc, m) => acc + (Number(m.price) || 0), 0);
    const wishSummaryEl = document.getElementById("memoWishlistSummary");
    if (wishSummaryEl) {
      wishSummaryEl.textContent = `🛒 ほしいもの未購入: ${wishItems.length}件（合計 ¥${wishSum.toLocaleString("ja-JP")}）`;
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
        (m.body || "").toLowerCase().includes(q)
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
      grid.innerHTML = `<div class="empty-state"><div class="empty-emoji">📝</div><h3>メモがまだありません</h3><p>上のフォームから「ほしいもの」「アイデア」「研究メモ」など何でも自由に記録できます。</p></div>`;
      return;
    }

    grid.innerHTML = list
      .map(
        (m) => `
      <article class="memo-card ${m.pinned ? "pinned" : ""} ${m.done ? "is-done" : ""}">
        <div class="memo-card-top">
          <span class="cat-badge">${MEMO_CATS[m.category] || "📌 メモ"}</span>
          <div class="article-actions">
            ${m.price ? `<span class="metric-badge">¥${Number(m.price).toLocaleString("ja-JP")}</span>` : ""}
            <button type="button" class="mini-btn ${m.pinned ? "saved" : ""}" data-pin-memo="${escapeHtml(m.id)}" title="ピン留め">${m.pinned ? "📌" : "📍"}</button>
            <button type="button" class="mini-btn" data-toggle-memo="${escapeHtml(m.id)}" title="完了/購入済み">${m.done ? "✓" : "○"}</button>
            <button type="button" class="mini-btn" data-del-memo="${escapeHtml(m.id)}" title="削除">🗑️</button>
          </div>
        </div>
        <h3 class="memo-title">${escapeHtml(m.title)}</h3>
        ${m.body ? `<p class="memo-body">${escapeHtml(m.body).replace(/\n/g, "<br/>")}</p>` : ""}
        <div class="memo-footer">
          <span class="eng-hint-tag">${escapeHtml((m.createdAt || "").slice(0, 10))}</span>
          ${
            m.url
              ? `<a class="mini-btn summary-trigger" href="${escapeHtml(m.url)}" target="_blank" rel="noopener noreferrer">リンクを開く ↗</a>`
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
  }

  // ==================== EVENT BINDING ====================
  function bindHubEvents() {
    // Schedule date controls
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

    // Add Event form
    document.getElementById("addEventForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = document.getElementById("eventTitleInput")?.value.trim();
      const time = document.getElementById("eventTimeInput")?.value || "";
      const note = document.getElementById("eventNoteInput")?.value.trim() || "";
      if (!title) return;
      hubState.data.events.push({
        id: uid("ev"),
        date: hubState.selectedScheduleDate,
        time,
        title,
        note,
      });
      e.target.reset();
      saveWorkspace();
      renderScheduleApp();
      window.TrendPulseToast?.("予定を追加しました");
    });

    // Add Deadline Task form
    document.getElementById("addDeadlineForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = document.getElementById("deadlineTitleInput")?.value.trim();
      const dueDate = document.getElementById("deadlineDueInput")?.value || localDateStr();
      const priority = document.getElementById("deadlinePrioInput")?.value || "mid";
      if (!title) return;
      hubState.data.deadlineTasks.push({
        id: uid("dl"),
        dueDate,
        priority,
        title,
        done: false,
      });
      document.getElementById("deadlineTitleInput").value = "";
      saveWorkspace();
      renderScheduleApp();
      window.TrendPulseToast?.(`締切タスクを追加しました（${dueDate}まで）`);
    });

    // Add Free Task form
    document.getElementById("addFreeTaskForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = document.getElementById("freeTaskTitleInput")?.value.trim();
      const priority = document.getElementById("freeTaskPrioInput")?.value || "mid";
      if (!title) return;
      hubState.data.freeTasks.push({
        id: uid("ft"),
        priority,
        title,
        done: false,
      });
      document.getElementById("freeTaskTitleInput").value = "";
      saveWorkspace();
      renderScheduleApp();
      window.TrendPulseToast?.("やることリストに追加しました");
    });

    // Schedule list delegation
    document.getElementById("scheduleView")?.addEventListener("click", (e) => {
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

      if (hubState.editingCompanyId) {
        const idx = hubState.data.companies.findIndex((c) => c.id === hubState.editingCompanyId);
        if (idx >= 0) {
          hubState.data.companies[idx] = { ...hubState.data.companies[idx], ...record };
        }
      } else {
        hubState.data.companies.push({ id: uid("comp"), ...record });
      }
      saveWorkspace();
      closeCompanyModal();
      renderJobApp();
      window.TrendPulseToast?.(`「${record.name}」を保存しました`);
    });

    document.getElementById("jobView")?.addEventListener("click", (e) => {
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
    document.getElementById("addMemoForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = document.getElementById("memoTitleInput")?.value.trim();
      const body = document.getElementById("memoBodyInput")?.value.trim() || "";
      const category = document.getElementById("memoCatInput")?.value || "wishlist";
      const priceRaw = document.getElementById("memoPriceInput")?.value.trim() || "";
      const url = document.getElementById("memoUrlInput")?.value.trim() || "";
      if (!title) return;
      hubState.data.memos.unshift({
        id: uid("memo"),
        category,
        title,
        body,
        price: priceRaw ? Number(priceRaw) : null,
        url,
        pinned: false,
        done: false,
        createdAt: new Date().toISOString(),
      });
      e.target.reset();
      document.getElementById("memoCatInput").value = category;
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

    document.getElementById("memoView")?.addEventListener("click", (e) => {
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
        return;
      }
    });

    // Global Workspace Backup Export / Import (Schedule + Jobs + Memos)
    document.getElementById("exportHubBackupBtn")?.addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(hubState.data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `daily-hub-backup-${localDateStr()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      window.TrendPulseToast?.("スケジュール・就活・メモの全データをバックアップしました");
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
      renderAllHubApps();
      tryLoadServerWorkspace();
      loadJobNews();
    },
    onDayRollover: () => {
      hubState.selectedScheduleDate = localDateStr();
      renderAllHubApps();
      loadJobNews();
    },
    refreshJobNews: loadJobNews,
  };
})();
