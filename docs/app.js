(() => {
  "use strict";

  const STORAGE_THEME = "trendpulse_theme";
  const STORAGE_REGION = "trendpulse_region";
  const STORAGE_BOOKMARKS = "trendpulse_bookmarks_v1";

  const state = {
    activeView: "portal", // portal | news | english
    staticMode: false,
    region: localStorage.getItem(STORAGE_REGION) === "world" ? "world" : "jp",
    editionDate: null,
    selectedDate: "", // "" means today (latest)
    category: "all",
    searchQuery: "",
    sort: "hot",
    data: null,
    staticFullSnapshot: null,
    staticArchiveDates: [],
    bookmarks: loadBookmarks(),
    selectedJobCompanyFilter: "all", // for "my_companies" tab
    activeModalItem: null,
    activeModalSummary: null,
    modalTranslated: false,
    translatedCards: {}, // { itemId: { title_ja, summary_ja, shown } }
    rolloverPending: false,
    lastClockDate: "",
    lastRolloverCheckAt: Date.now(),
    isRefreshing: false,
  };

  const els = {
    // Views
    portalView: document.getElementById("portalView"),
    newsView: document.getElementById("newsView"),
    englishView: document.getElementById("englishView"),
    scheduleView: document.getElementById("scheduleView"),
    jobView: document.getElementById("jobView"),
    memoView: document.getElementById("memoView"),
    // Portal
    portalDateBadge: document.getElementById("portalDateBadge"),
    portalCountdown: document.getElementById("portalCountdown"),
    portalMobileBtn: document.getElementById("portalMobileBtn"),
    portalThemeToggle: document.getElementById("portalThemeToggle"),
    portalNewsMeta: document.getElementById("portalNewsMeta"),
    portalNewsBadge: document.getElementById("portalNewsBadge"),
    // News Header & Controls
    brandTitle: document.getElementById("brandTitle"),
    editionDateBadge: document.getElementById("editionDateBadge"),
    regionBtnJp: document.getElementById("regionBtnJp"),
    regionBtnWorld: document.getElementById("regionBtnWorld"),
    liveDot: document.getElementById("liveDot"),
    midnightCountdown: document.getElementById("midnightCountdown"),
    archiveSelect: document.getElementById("archiveSelect"),
    refreshBtn: document.getElementById("refreshBtn"),
    refreshIcon: document.getElementById("refreshIcon"),
    mobileBtn: document.getElementById("mobileBtn"),
    themeToggle: document.getElementById("themeToggle"),
    statusBanner: document.getElementById("statusBanner"),
    statusBannerText: document.getElementById("statusBannerText"),
    bannerRetryBtn: document.getElementById("bannerRetryBtn"),
    trendsHeading: document.getElementById("trendsHeading"),
    trendHintChip: document.getElementById("trendHintChip"),
    catAiLabel: document.getElementById("catAiLabel"),
    catAiDurationBtns: document.getElementById("catAiDurationBtns"),
    aiBriefBox: document.getElementById("aiBriefBox"),
    trendsStrip: document.getElementById("trendsStrip"),
    trendCountChip: document.getElementById("trendCountChip"),
    lastUpdatedMeta: document.getElementById("lastUpdatedMeta"),
    categoryTabs: document.getElementById("categoryTabs"),
    domainSpotlight: document.getElementById("domainSpotlight"),
    searchInput: document.getElementById("searchInput"),
    clearSearchBtn: document.getElementById("clearSearchBtn"),
    sortSelect: document.getElementById("sortSelect"),
    newsHeading: document.getElementById("newsHeading"),
    articleCountChip: document.getElementById("articleCountChip"),
    activeFilterNote: document.getElementById("activeFilterNote"),
    articlesGrid: document.getElementById("articlesGrid"),
    emptyState: document.getElementById("emptyState"),
    resetFilterBtn: document.getElementById("resetFilterBtn"),
    feedHealthSummary: document.getElementById("feedHealthSummary"),
    feedSourcesHeading: document.getElementById("feedSourcesHeading"),
    feedStatusList: document.getElementById("feedStatusList"),
    updateLogList: document.getElementById("updateLogList"),
    footerClock: document.getElementById("footerClock"),
    toastContainer: document.getElementById("toastContainer"),
    // Summary Modal
    summaryModal: document.getElementById("summaryModal"),
    modalCloseBtn: document.getElementById("modalCloseBtn"),
    modalAiDurationSelect: document.getElementById("modalAiDurationSelect"),
    modalAiDeepBtn: document.getElementById("modalAiDeepBtn"),
    modalTranslateBtn: document.getElementById("modalTranslateBtn"),
    modalBadges: document.getElementById("modalBadges"),
    modalTitle: document.getElementById("modalTitle"),
    modalMeta: document.getElementById("modalMeta"),
    summaryStatusBadge: document.getElementById("summaryStatusBadge"),
    modalOverview: document.getElementById("modalOverview"),
    modalBullets: document.getElementById("modalBullets"),
    modalAiDeepDiveBox: document.getElementById("modalAiDeepDiveBox"),
    modalAiAngleBox: document.getElementById("modalAiAngleBox"),
    modalTagsSection: document.getElementById("modalTagsSection"),
    modalTags: document.getElementById("modalTags"),
    modalRelatedSection: document.getElementById("modalRelatedSection"),
    modalRelatedList: document.getElementById("modalRelatedList"),
    modalBookmarkBtn: document.getElementById("modalBookmarkBtn"),
    modalExternalLink: document.getElementById("modalExternalLink"),
    // Mobile QR Modal
    mobileModal: document.getElementById("mobileModal"),
    mobileModalCloseBtn: document.getElementById("mobileModalCloseBtn"),
    mobileQrContainer: document.getElementById("mobileQrContainer"),
    mobileLanUrl: document.getElementById("mobileLanUrl"),
    copyLanUrlBtn: document.getElementById("copyLanUrlBtn"),
  };

  // --- Utilities ---
  function loadBookmarks() {
    try {
      const raw = localStorage.getItem(STORAGE_BOOKMARKS);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveBookmarks() {
    try {
      localStorage.setItem(STORAGE_BOOKMARKS, JSON.stringify(state.bookmarks));
    } catch {
      // ignore
    }
  }

  function localDateStr(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function formatJapaneseDate(isoDateStr) {
    if (!isoDateStr) return "";
    const [y, m, d] = isoDateStr.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    const weekdays = ["日", "月", "火", "水", "木", "金", "土"];
    return `${y}年${m}月${d}日 (${weekdays[dt.getDay()]})`;
  }

  function formatRelativeTime(isoStr) {
    if (!isoStr) return "";
    const dt = new Date(isoStr);
    if (Number.isNaN(dt.getTime())) return "";
    const diffSec = Math.floor((Date.now() - dt.getTime()) / 1000);
    if (diffSec < 60) return "たった今";
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}分前`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}時間前`;
    return `${dt.getMonth() + 1}/${dt.getDate()} ${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
  }

  function formatTimeHM(isoStr) {
    if (!isoStr) return "--:--";
    const dt = new Date(isoStr);
    if (Number.isNaN(dt.getTime())) return "--:--";
    return `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showToast(message) {
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.textContent = message;
    els.toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transition = "opacity 0.25s ease";
      setTimeout(() => toast.remove(), 260);
    }, 4200);
  }
  window.TrendPulseToast = showToast;

  // --- View Switching (Portal <-> News <-> English <-> Schedule <-> Job <-> Memo) ---
  const ALL_VIEWS = ["portal", "news", "english", "schedule", "job", "memo"];

  function openView(viewName, updateHash = true) {
    const valid = ALL_VIEWS.includes(viewName) ? viewName : "portal";
    state.activeView = valid;
    els.portalView.classList.toggle("hidden", valid !== "portal");
    els.newsView.classList.toggle("hidden", valid !== "news");
    els.englishView.classList.toggle("hidden", valid !== "english");
    els.scheduleView.classList.toggle("hidden", valid !== "schedule");
    els.jobView.classList.toggle("hidden", valid !== "job");
    els.memoView.classList.toggle("hidden", valid !== "memo");
    window.scrollTo({ top: 0, behavior: "instant" });

    if (updateHash) {
      const targetHash = valid === "portal" ? "" : `#${valid}`;
      if (window.location.hash !== targetHash) {
        history.pushState({ view: valid }, "", targetHash || window.location.pathname);
      }
    }
    if (valid === "english") {
      window.DailyEnglishApp?.updatePortalSummary();
    }
    if (valid === "news" && state.data) {
      renderCategoryTabs();
      if (state.category === "my_companies") {
        renderDomainSpotlight();
        renderArticles();
      }
    }
  }

  function syncViewFromHash() {
    const h = window.location.hash.replace("#", "").toLowerCase();
    if (ALL_VIEWS.includes(h) && h !== "portal") {
      openView(h, false);
    } else {
      openView("portal", false);
    }
  }

  // --- Theme & Region ---
  function initTheme() {
    const saved = localStorage.getItem(STORAGE_THEME);
    const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    applyTheme(saved || (prefersDark ? "dark" : "light"));
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    document.querySelectorAll(".theme-icon-sync").forEach((el) => {
      el.textContent = theme === "dark" ? "☀️" : "🌙";
    });
    localStorage.setItem(STORAGE_THEME, theme);
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute("data-theme") || "light";
    applyTheme(current === "dark" ? "light" : "dark");
  }

  function updateRegionUI() {
    const isWorld = state.region === "world";
    els.regionBtnJp.classList.toggle("active", !isWorld);
    els.regionBtnWorld.classList.toggle("active", isWorld);
    els.brandTitle.textContent = isWorld ? "TrendPulse Global" : "TrendPulse JP";
    els.trendsHeading.textContent = isWorld ? "🔥 世界の急上昇トレンド" : "🔥 日本の急上昇トレンド";
    if (els.trendHintChip) {
      els.trendHintChip.textContent = isWorld ? "クリックで要約＆日本語訳" : "クリックで要約を表示";
    }
    els.feedSourcesHeading.textContent = isWorld
      ? "🌍 接続中の世界ソース（パワエレ・DWPT・arXiv含む）"
      : "🇯🇵 接続中の日本ソース（パワエレ・DWPT・arXiv含む）";
  }

  async function switchRegion(newRegion) {
    if (newRegion !== "jp" && newRegion !== "world") return;
    if (state.region === newRegion) return;
    state.region = newRegion;
    localStorage.setItem(STORAGE_REGION, newRegion);
    updateRegionUI();
    await loadEdition(state.selectedDate);
    showToast(newRegion === "world" ? "🌍 世界トレンドへ切り替えました" : "🇯🇵 日本トレンドへ切り替えました");
  }

  // --- Dual-Mode Data Fetching (Local Python Server OR Static GitHub Pages) ---
  function normalizeStaticSnapshot(rawSnap, regionParam, availableDates) {
    const reg = regionParam === "world" ? "world" : "jp";
    const view = (rawSnap.regions && rawSnap.regions[reg]) || {
      region: "jp",
      is_offline: rawSnap.is_offline || false,
      summary: rawSnap.summary || {},
      trends: rawSnap.trends || [],
      articles: rawSnap.articles || [],
      feed_status: rawSnap.feed_status || [],
    };
    const articles = view.articles || [];
    const category_counts = { all: articles.length };
    for (const a of articles) {
      const c = a.category || "top";
      category_counts[c] = (category_counts[c] || 0) + 1;
    }
    return {
      edition_date: rawSnap.edition_date,
      updated_at: rawSnap.updated_at,
      region: reg,
      is_offline: view.is_offline || false,
      summary: view.summary || {},
      categories: rawSnap.categories || {
        all: { label: "すべて", icon: "✨" },
        trends: { label: "急上昇", icon: "🔥" },
        power_electronics: { label: "パワエレ", icon: "⚡" },
        dwpt: { label: "DWPT", icon: "🔋" },
        x_twitter: { label: "Twitter(X)", icon: "𝕏" },
        instagram: { label: "Instagram", icon: "📸" },
        tiktok: { label: "TikTok", icon: "🎵" },
        top: { label: "総合", icon: "📰" },
        tech: { label: "テクノロジー", icon: "💻" },
        business: { label: "ビジネス", icon: "💼" },
        entertainment: { label: "エンタメ", icon: "🎬" },
        sports: { label: "スポーツ", icon: "⚽" },
      },
      category_counts,
      trends: view.trends || [],
      articles,
      feed_status: view.feed_status || [],
      status: {
        available_dates: availableDates.length ? availableDates : [rawSnap.edition_date],
        recent_logs: [{ at: rawSnap.updated_at, reason: "github_pages", message: "GitHub Actions 毎日自動更新版" }],
      },
    };
  }

  function applyStaticModeUI() {
    if (!state.staticMode) return;
    // Hide local-only refresh & LAN QR buttons on static GitHub Pages
    els.refreshBtn.classList.add("hidden");
    els.mobileBtn.classList.add("hidden");
    els.portalMobileBtn.classList.add("hidden");
  }

  async function fetchTrends(dateParam = "", regionParam = state.region) {
    if (!state.staticMode) {
      try {
        const qp = new URLSearchParams();
        qp.set("region", regionParam);
        if (dateParam) qp.set("date", dateParam);
        const resp = await fetch(`/api/trends?${qp.toString()}`, { cache: "no-store" });
        if (resp.ok) {
          return resp.json();
        }
        if (resp.status === 404) {
          state.staticMode = true;
          applyStaticModeUI();
        }
      } catch {
        state.staticMode = true;
        applyStaticModeUI();
      }
    }

    // Static mode (GitHub Pages): load ./data/latest.json or ./data/YYYY-MM-DD.json
    const url = dateParam ? `./data/${encodeURIComponent(dateParam)}.json` : "./data/latest.json";
    const resp = await fetch(url, { cache: "no-store" });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const rawSnap = await resp.json();
    state.staticFullSnapshot = rawSnap;
    if (rawSnap.available_dates && rawSnap.available_dates.length) {
      state.staticArchiveDates = rawSnap.available_dates;
    } else if (!state.staticArchiveDates.length) {
      try {
        const archResp = await fetch("./data/archive.json", { cache: "no-store" });
        if (archResp.ok) {
          const arch = await archResp.json();
          state.staticArchiveDates = (arch.dates || []).map((x) => x.date);
        }
      } catch {
        // ignore
      }
    }
    return normalizeStaticSnapshot(rawSnap, regionParam, state.staticArchiveDates);
  }

  async function triggerManualRefresh() {
    if (state.staticMode || state.isRefreshing) return;
    state.isRefreshing = true;
    els.refreshBtn.disabled = true;
    els.refreshIcon.classList.add("spinning");

    try {
      const resp = await fetch("/api/refresh", { method: "POST" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      state.selectedDate = "";
      await loadEdition("");
      window.DailyEnglishApp?.reload();
      showToast("日本＆世界の最新トレンド・パワエレ・DWPTニュースを更新しました");
    } catch (err) {
      showToast(`更新に失敗しました: ${err.message}`);
    } finally {
      state.isRefreshing = false;
      els.refreshBtn.disabled = false;
      els.refreshIcon.classList.remove("spinning");
    }
  }

  async function loadEdition(dateParam = "", isAutoRollover = false) {
    try {
      const payload = await fetchTrends(dateParam, state.region);
      const unchanged =
        isAutoRollover &&
        state.data &&
        payload.edition_date === state.editionDate &&
        payload.updated_at === state.data.updated_at;
      if (unchanged) return false;
      state.data = payload;
      state.editionDate = payload.edition_date;
      renderAll();
      return true;
    } catch (err) {
      if (!isAutoRollover) {
        showToast(`データ読み込みエラー: ${err.message}`);
      }
      return false;
    }
  }

  // --- Rendering ---
  function renderAll() {
    if (!state.data) return;
    const { edition_date, updated_at, is_offline, status, category_counts } = state.data;

    updateRegionUI();

    const today = localDateStr();
    const isToday = edition_date === today;
    const jpDate = formatJapaneseDate(edition_date);
    els.editionDateBadge.textContent = `${jpDate}${isToday ? "・最新号" : "・アーカイブ"}`;
    els.portalDateBadge.textContent = jpDate;
    els.lastUpdatedMeta.textContent = `最終更新: ${formatTimeHM(updated_at)}`;
    els.liveDot.classList.toggle("offline", Boolean(is_offline));

    // Update Portal News launcher card summary
    const peCount = category_counts?.power_electronics ?? 0;
    const dwptCount = category_counts?.dwpt ?? 0;
    const allCount = category_counts?.all ?? 0;
    els.portalNewsMeta.textContent = `${jpDate}号・全${allCount}件（⚡パワエレ ${peCount}件 / 🔋DWPT ${dwptCount}件）`;

    if (is_offline) {
      els.statusBanner.classList.remove("hidden");
      els.statusBannerText.textContent =
        "現在オフラインまたはフィード未接続のため待機表示中です。インターネット接続後に「再取得する」を押すと最新ニュースを取得します。";
    } else {
      els.statusBanner.classList.add("hidden");
    }

    renderArchiveOptions(status?.available_dates || [edition_date], today);
    renderTrends(state.data.trends || []);
    renderCategoryTabs();
    renderDomainSpotlight();
    renderArticles();
    renderSystemPanel();
  }

  function renderArchiveOptions(dates, today) {
    const uniqueDates = Array.from(new Set([today, ...dates])).sort().reverse();
    const currentSelection = state.selectedDate || "";
    els.archiveSelect.innerHTML = uniqueDates
      .map((d) => {
        const val = d === today ? "" : d;
        const label = d === today ? `${d} (今日)` : d;
        const selected = val === currentSelection ? "selected" : "";
        return `<option value="${escapeHtml(val)}" ${selected}>${escapeHtml(label)}</option>`;
      })
      .join("");
  }

  function renderTrends(trends) {
    els.trendCountChip.textContent = `${trends.length}件`;
    if (!trends.length) {
      els.trendsStrip.innerHTML = `<div class="empty-state">急上昇トレンドデータがありません</div>`;
      return;
    }

    els.trendsStrip.innerHTML = trends
      .slice(0, 12)
      .map(
        (t, idx) => `
      <button type="button" class="trend-card" data-trend-idx="${idx}">
        <div class="trend-top">
          <span class="trend-rank">#${idx + 1}</span>
          <span class="trend-traffic">${escapeHtml(t.traffic || "急上昇")}</span>
        </div>
        <div class="trend-keyword">${escapeHtml(t.keyword)}</div>
        <div class="trend-headline">${escapeHtml(t.headline || t.source || "")}</div>
        <div class="trend-cta">📝 要約を見る →</div>
      </button>
    `
      )
      .join("");
  }

  // --- Registered Job-Hunting Companies News Aggregator ---
  function getRegisteredCompanies() {
    try {
      const raw = localStorage.getItem("daily_hub_workspace_v1");
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed?.companies) ? parsed.companies : [];
    } catch {
      return [];
    }
  }

  function buildRegisteredCompaniesArticles() {
    const companies = getRegisteredCompanies();
    if (!companies.length) return [];

    const out = [];
    const seen = new Set();
    const pushArt = (art) => {
      const key = (art.url || art.title || "").trim().toLowerCase();
      if (!key || seen.has(key)) return;
      seen.add(key);
      out.push(art);
    };

    const allCurrentArticles = state.data?.articles || [];
    for (const c of companies) {
      const cname = (c.name || "").trim();
      if (!cname) continue;
      if (state.selectedJobCompanyFilter !== "all" && state.selectedJobCompanyFilter !== cname) {
        continue;
      }

      const ar = c.autoResearch || {};
      const buckets = [
        { list: ar.intern || [], badge: `🎓 ${cname} インターン`, score: 920 },
        { list: ar.selection || [], badge: `⚡ ${cname} 選考`, score: 900 },
        { list: ar.news || [], badge: `💼 ${cname} 動向`, score: 850 },
      ];
      for (const b of buckets) {
        for (const it of b.list) {
          if (!it.title) continue;
          pushArt({
            id: `co-${cname}-${(it.url || it.title).slice(-14)}`,
            title: it.title,
            summary: ar.wiki_summary ? `${cname}に関する自動収集記事` : "",
            url: it.url || "",
            source: it.source || cname,
            category: "my_companies",
            company_name: cname,
            published_at: it.published_at || ar.fetched_at || state.data?.updated_at || "",
            metric_label: b.badge,
            score: b.score,
            image: "",
          });
        }
      }

      // Also match today's general/tech/power-electronics articles mentioning this company
      const lowName = cname.toLowerCase();
      for (const art of allCurrentArticles) {
        const hay = `${art.title || ""} ${art.summary || ""}`.toLowerCase();
        if (hay.includes(lowName)) {
          pushArt({
            ...art,
            category: "my_companies",
            company_name: cname,
            metric_label: `💼 ${cname}`,
          });
        }
      }
    }

    return out;
  }

  function renderCategoryTabs() {
    const cats = state.data.categories || {};
    const counts = state.data.category_counts || {};
    const bookmarkCount = Object.keys(state.bookmarks).length;
    const prevFilter = state.selectedJobCompanyFilter;
    state.selectedJobCompanyFilter = "all";
    const myCompCount = buildRegisteredCompaniesArticles().length;
    state.selectedJobCompanyFilter = prevFilter;

    const order = [
      "all",
      "trends",
      "power_electronics",
      "dwpt",
      "x_twitter",
      "instagram",
      "tiktok",
      "top",
      "tech",
      "business",
      "entertainment",
      "sports",
    ];

    const specialClassMap = {
      power_electronics: "special-pe",
      dwpt: "special-dwpt",
      x_twitter: "special-x",
      instagram: "special-ig",
      tiktok: "special-tt",
    };

    const tabsHtml = order
      .filter((key) => cats[key])
      .map((key) => {
        const meta = cats[key];
        const count = counts[key] ?? 0;
        const active = state.category === key ? "active" : "";
        const specialClass = specialClassMap[key] || "";
        return `
          <button class="cat-tab ${specialClass} ${active}" role="tab" type="button" data-category="${key}">
            <span>${meta.icon} ${escapeHtml(meta.label)}</span>
            <span class="cat-count">${count}</span>
          </button>
        `;
      })
      .join("");

    const myCompActive = state.category === "my_companies" ? "active" : "";
    const myCompTab = `
      <button class="cat-tab special-job ${myCompActive}" role="tab" type="button" data-category="my_companies">
        <span>💼 就活登録企業</span>
        <span class="cat-count">${myCompCount}</span>
      </button>
    `;

    const bookmarkActive = state.category === "bookmarks" ? "active" : "";
    const bookmarkTab = `
      <button class="cat-tab ${bookmarkActive}" role="tab" type="button" data-category="bookmarks">
        <span>🔖 あとで読む</span>
        <span class="cat-count">${bookmarkCount}</span>
      </button>
    `;

    els.categoryTabs.innerHTML = tabsHtml + myCompTab + bookmarkTab;
    updateCatAiBarLabel();
  }

  function getActiveCategoryDisplayLabel() {
    if (state.category === "bookmarks") return "🔖 あとで読む";
    if (state.category === "my_companies") {
      return state.selectedJobCompanyFilter !== "all"
        ? `💼 ${state.selectedJobCompanyFilter}`
        : "💼 就活登録企業";
    }
    const meta = state.data?.categories?.[state.category];
    return meta ? `${meta.icon} ${meta.label}` : "✨ すべて";
  }

  function updateCatAiBarLabel() {
    if (els.catAiLabel) {
      els.catAiLabel.textContent = `✨「${getActiveCategoryDisplayLabel()}」をAIでまとめる：`;
    }
  }

  function renderDomainSpotlight() {
    const regionLabel = state.region === "world" ? "🌍 世界" : "🇯🇵 日本";
    if (state.category === "power_electronics") {
      els.domainSpotlight.className = "domain-spotlight pe";
      els.domainSpotlight.innerHTML = `
        <span><strong>⚡ パワーエレクトロニクス トレンド（${regionLabel}）</strong> — SiC / GaN パワー半導体・インバータ・DC-DCコンバータ・EV電力変換の最新ニュース＆arXiv論文</span>
        <span class="meta-chip">上のAIボタンで30秒〜15分まとめ可</span>
      `;
      els.newsHeading.textContent = `⚡ パワエレのトレンド（${regionLabel}）`;
    } else if (state.category === "dwpt") {
      els.domainSpotlight.className = "domain-spotlight dwpt";
      els.domainSpotlight.innerHTML = `
        <span><strong>🔋 DWPT トレンド（${regionLabel}）</strong> — 走行中ワイヤレス給電（Dynamic Wireless Power Transfer）・非接触給電道路・磁界共鳴給電の最新ニュース＆arXiv論文</span>
        <span class="meta-chip">上のAIボタンで30秒〜15分まとめ可</span>
      `;
      els.newsHeading.textContent = `🔋 DWPTのトレンド（${regionLabel}）`;
    } else if (state.category === "x_twitter") {
      els.domainSpotlight.className = "domain-spotlight sns-x";
      els.domainSpotlight.innerHTML = `
        <span><strong>𝕏 Twitter(X) トレンド（${regionLabel}）</strong> — Xで話題・バズっている最新トピックを自動収集</span>
        <a class="mini-btn" href="https://x.com/explore/tabs/trending" target="_blank" rel="noopener noreferrer">X公式トレンドを開く ↗</a>
      `;
      els.newsHeading.textContent = `𝕏 Twitter(X) の話題（${regionLabel}）`;
    } else if (state.category === "instagram") {
      els.domainSpotlight.className = "domain-spotlight sns-ig";
      els.domainSpotlight.innerHTML = `
        <span><strong>📸 Instagram トレンド（${regionLabel}）</strong> — インスタ・リールで流行中の話題やトレンドを自動収集</span>
        <a class="mini-btn" href="https://www.instagram.com/explore/" target="_blank" rel="noopener noreferrer">Instagram発見を開く ↗</a>
      `;
      els.newsHeading.textContent = `📸 Instagram の話題（${regionLabel}）`;
    } else if (state.category === "tiktok") {
      els.domainSpotlight.className = "domain-spotlight sns-tt";
      els.domainSpotlight.innerHTML = `
        <span><strong>🎵 TikTok トレンド（${regionLabel}）</strong> — TikTokでバズっている流行・音源・話題を自動収集</span>
        <a class="mini-btn" href="https://ads.tiktok.com/business/creativecenter/inspiration/popular/hashtag/pc/ja" target="_blank" rel="noopener noreferrer">TikTok公式トレンドを開く ↗</a>
      `;
      els.newsHeading.textContent = `🎵 TikTok の話題（${regionLabel}）`;
    } else if (state.category === "my_companies") {
      const companies = getRegisteredCompanies();
      els.domainSpotlight.className = "domain-spotlight sns-job";
      if (!companies.length) {
        els.domainSpotlight.innerHTML = `
          <span><strong>💼 就活登録企業ニュース</strong> — まだ就活画面に企業が登録されていません。企業を登録すると自動で最新ニュース・インターン情報がここに集まります。</span>
          <button type="button" class="btn btn-primary btn-small" data-open-view="job">💼 就活画面で企業を登録する →</button>
        `;
      } else {
        const pills = [
          `<button type="button" class="mini-btn ${state.selectedJobCompanyFilter === "all" ? "saved" : ""}" data-job-co-filter="all">すべて (${companies.length}社)</button>`,
          ...companies.map(
            (c) =>
              `<button type="button" class="mini-btn ${state.selectedJobCompanyFilter === c.name ? "saved" : ""}" data-job-co-filter="${escapeHtml(c.name)}">🏢 ${escapeHtml(c.name)}</button>`
          ),
        ].join("");
        els.domainSpotlight.innerHTML = `
          <div style="display:flex; flex-direction:column; gap:8px; width:100%;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
              <strong>💼 就活登録企業のニュース・インターン・選考まとめ</strong>
              <button type="button" class="mini-btn" data-open-view="job">💼 就活管理を開く →</button>
            </div>
            <div style="display:flex; flex-wrap:wrap; gap:6px;">${pills}</div>
          </div>
        `;
      }
      els.newsHeading.textContent = "💼 就活登録企業のニュース";
    } else {
      els.domainSpotlight.className = "domain-spotlight hidden";
      els.newsHeading.textContent =
        state.region === "world" ? "📰 世界のトレンドニュース" : "📰 日本のトレンドニュース";
    }
  }

  function getFilteredArticles() {
    const rawArticles =
      state.category === "bookmarks"
        ? Object.values(state.bookmarks)
        : state.category === "my_companies"
        ? buildRegisteredCompaniesArticles()
        : state.data?.articles || [];

    const q = state.searchQuery.trim().toLowerCase();
    let list = rawArticles.filter((a) => {
      if (state.category !== "all" && state.category !== "bookmarks" && state.category !== "my_companies") {
        if (a.category !== state.category) return false;
      }
      if (!q) return true;
      return (
        (a.title || "").toLowerCase().includes(q) ||
        (a.summary || "").toLowerCase().includes(q) ||
        (a.source || "").toLowerCase().includes(q) ||
        (a.trend_keyword || "").toLowerCase().includes(q)
      );
    });

    if (state.sort === "latest") {
      list = [...list].sort((a, b) => (b.published_at || "").localeCompare(a.published_at || ""));
    } else {
      list = [...list].sort((a, b) => (b.score || 0) - (a.score || 0));
    }
    return list;
  }

  function renderArticles() {
    const articles = getFilteredArticles();
    const cats = state.data?.categories || {};
    els.articleCountChip.textContent = `${articles.length}件`;

    const filterParts = [];
    if (state.category === "bookmarks") {
      filterParts.push("🔖 あとで読む");
    } else if (state.category !== "all" && cats[state.category]) {
      filterParts.push(`${cats[state.category].icon} ${cats[state.category].label}`);
    }
    if (state.searchQuery.trim()) {
      filterParts.push(`検索: 「${state.searchQuery.trim()}」`);
    }
    els.activeFilterNote.textContent = filterParts.length ? `絞り込み中: ${filterParts.join(" / ")}` : "";

    if (!articles.length) {
      els.articlesGrid.innerHTML = "";
      els.emptyState.classList.remove("hidden");
      return;
    }

    els.emptyState.classList.add("hidden");
    const isWorld = state.region === "world";
    els.articlesGrid.innerHTML = articles
      .map((art, index) => {
        const catMeta = cats[art.category] || { icon: "📰", label: "ニュース" };
        const isFeatured = index === 0 && !state.searchQuery && state.category !== "bookmarks";
        const isSaved = Boolean(state.bookmarks[art.id]);
        const catClass =
          art.category === "power_electronics" ? "pe" : art.category === "dwpt" ? "dwpt" : "";
        const thumbHtml = art.image
          ? `<div class="article-thumb-wrap" data-article-id="${escapeHtml(art.id)}"><img class="article-thumb" src="${escapeHtml(art.image)}" alt="" loading="lazy" onerror="this.parentElement.remove()" /></div>`
          : "";
        const trState = state.translatedCards[art.id];
        const showJa = Boolean(trState?.shown);
        const displayTitle = showJa && trState?.title_ja ? trState.title_ja : art.title;
        const displaySummary = showJa && trState?.summary_ja ? trState.summary_ja : art.summary;
        const translateBtnHtml = isWorld
          ? `<button class="mini-btn ${showJa ? "saved" : ""}" type="button" data-translate-card="${escapeHtml(art.id)}" title="英語を日本語訳に切替">${showJa ? "🇺🇸 原文" : "🇯🇵 訳"}</button>`
          : "";

        return `
          <article class="article-card ${isFeatured ? "featured" : ""}">
            <div>
              ${thumbHtml}
              <div class="article-body" data-article-id="${escapeHtml(art.id)}">
                <div class="article-meta-top">
                  <span class="cat-badge ${catClass}">${catMeta.icon} ${escapeHtml(catMeta.label)}</span>
                  <span class="metric-badge">${escapeHtml(art.metric_label || "")}</span>
                </div>
                <button type="button" class="article-title-btn" data-article-id="${escapeHtml(art.id)}">
                  ${escapeHtml(displayTitle)}
                </button>
                ${showJa ? `<div class="card-orig-en">${escapeHtml(art.title)}</div>` : ""}
                ${displaySummary ? `<p class="article-summary">${escapeHtml(displaySummary)}</p>` : ""}
              </div>
            </div>
            <div class="article-footer">
              <span class="article-source" title="${escapeHtml(art.source)}">${escapeHtml(art.source)}</span>
              <div class="article-actions">
                <span>${escapeHtml(formatRelativeTime(art.published_at))}</span>
                ${translateBtnHtml}
                <button class="mini-btn summary-trigger" type="button" data-article-id="${escapeHtml(art.id)}">📝 要約</button>
                <button class="mini-btn ${isSaved ? "saved" : ""}" type="button" data-bookmark-id="${escapeHtml(art.id)}">
                  ${isSaved ? "★" : "☆"}
                </button>
                <a class="mini-btn" href="${escapeHtml(art.url)}" target="_blank" rel="noopener noreferrer" title="元記事を直接開く">↗</a>
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function renderSystemPanel() {
    const feeds = state.data?.feed_status || [];
    const summary = state.data?.summary || {};
    const logs = state.data?.status?.recent_logs || [];

    els.feedHealthSummary.textContent = `正常取得: ${summary.feeds_ok ?? 0} / ${summary.feeds_total ?? feeds.length} ソース`;

    els.feedStatusList.innerHTML = feeds
      .map(
        (f) => `
        <div class="feed-pill" title="${escapeHtml(f.error || "OK")}">
          <span>${escapeHtml(f.name)}</span>
          <span class="${f.ok ? "ok" : "fail"}">${f.ok ? `OK (${f.count})` : "未接続"}</span>
        </div>
      `
      )
      .join("");

    els.updateLogList.innerHTML = logs.length
      ? logs
          .slice()
          .reverse()
          .map((l) => `<li><code>${escapeHtml(formatTimeHM(l.at))}</code> [${escapeHtml(l.reason)}] ${escapeHtml(l.message)}</li>`)
          .join("")
      : "<li>まだ更新ログはありません</li>";
  }

  // --- World EN -> JA Translation Helpers ---
  async function translateTexts(texts) {
    if (!texts.length) return [];
    if (!state.staticMode) {
      try {
        const resp = await fetch("/api/translate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ texts }),
        });
        if (resp.ok) {
          const data = await resp.json();
          if (Array.isArray(data.translations)) return data.translations;
        }
      } catch {
        // fallback below
      }
    }
    return texts;
  }

  async function toggleCardTranslation(artId) {
    const art = (state.data?.articles || []).find((a) => a.id === artId);
    if (!art) return;
    const existing = state.translatedCards[artId];
    if (existing && existing.title_ja) {
      existing.shown = !existing.shown;
      renderArticles();
      return;
    }
    // Use pre-translated fields immediately if present (GitHub Pages / cached)
    if (art.title_ja) {
      state.translatedCards[artId] = {
        title_ja: art.title_ja,
        summary_ja: art.summary_ja || art.summary || "",
        shown: true,
      };
      renderArticles();
      return;
    }
    // Otherwise call live /api/translate
    showToast("🇯🇵 日本語に翻訳中…");
    const inputs = [art.title || "", art.summary || ""];
    const [titleJa, sumJa] = await translateTexts(inputs);
    state.translatedCards[artId] = {
      title_ja: titleJa || art.title,
      summary_ja: sumJa || art.summary,
      shown: true,
    };
    renderArticles();
  }

  async function toggleModalTranslation() {
    const item = state.activeModalItem;
    const summary = state.activeModalSummary;
    if (!item || !summary) return;

    state.modalTranslated = !state.modalTranslated;
    if (!state.modalTranslated) {
      els.modalTranslateBtn.textContent = "🇯🇵 日本語訳を表示";
      els.modalTitle.textContent = item.title || item.headline || item.keyword || "";
      renderSummaryContent(summary, item, false);
      return;
    }

    els.modalTranslateBtn.textContent = "翻訳中…";
    els.modalTranslateBtn.disabled = true;

    const origTitle = item.title || item.headline || item.keyword || "";
    const origOverview = summary.overview || item.summary || "";
    const origBullets = summary.bullets || [];

    // Prefer pre-translated Japanese if available (works offline/GitHub Pages instantly!)
    let titleJa = item.title_ja || item.headline_ja || item.keyword_ja || summary.title_ja || "";
    let overviewJa = summary.overview_ja || item.pre_summary?.overview_ja || item.summary_ja || "";
    let bulletsJa =
      (summary.bullets_ja && summary.bullets_ja.length ? summary.bullets_ja : null) ||
      (item.pre_summary?.bullets_ja && item.pre_summary.bullets_ja.length ? item.pre_summary.bullets_ja : null);

    if (!titleJa || !overviewJa || !bulletsJa) {
      const toTranslate = [origTitle, origOverview, ...origBullets];
      const translated = await translateTexts(toTranslate);
      titleJa = titleJa || translated[0] || origTitle;
      overviewJa = overviewJa || translated[1] || origOverview;
      bulletsJa = bulletsJa || translated.slice(2);
    }

    summary.title_ja = titleJa;
    summary.overview_ja = overviewJa;
    summary.bullets_ja = bulletsJa;

    els.modalTranslateBtn.disabled = false;
    els.modalTranslateBtn.textContent = "🇺🇸 英語原文に戻す";
    els.modalTitle.textContent = titleJa;
    renderSummaryContent(summary, item, true);
  }

  // --- AI Daily Trends 30-sec Briefing & AI Deep Article Summary (persisted in localStorage) ---
  const STORAGE_AI_BRIEF = "trendpulse_ai_brief_cache_v1";
  let aiBriefCache = {};
  try {
    aiBriefCache = JSON.parse(localStorage.getItem(STORAGE_AI_BRIEF) || "{}") || {};
  } catch {
    aiBriefCache = {};
  }
  function saveAiBriefCache() {
    try {
      const keys = Object.keys(aiBriefCache).slice(-12);
      const trimmed = {};
      for (const k of keys) trimmed[k] = aiBriefCache[k];
      localStorage.setItem(STORAGE_AI_BRIEF, JSON.stringify(trimmed));
    } catch {
      // ignore
    }
  }

  async function runAiDailyBriefing(duration = "30s") {
    if (!state.data) return;
    if (!window.DailyHubAI?.hasKey()) {
      showToast("⚙️ AI設定で Gemini API キーを設定すると、各カテゴリのAIまとめが使えます！");
      window.DailyHubAI?.openSettingsModal();
      return;
    }
    const regionLabel = state.region === "world" ? "世界" : "日本";
    const catLabel = getActiveCategoryDisplayLabel();
    const durNames = { "30s": "30秒", "1m": "1分", "3m": "3分", "5m": "5分", "15m": "15分" };
    const durLabel = durNames[duration] || "30秒";
    const cacheKey = `${state.editionDate}|${state.region}|${state.category}|${duration}`;

    document.querySelectorAll("[data-cat-ai-dur]").forEach((b) => {
      b.classList.toggle("active", b.dataset.catAiDur === duration);
    });

    if (aiBriefCache[cacheKey]) {
      renderAiBriefBox(aiBriefCache[cacheKey], regionLabel, catLabel, durLabel);
      return;
    }

    document.querySelectorAll("[data-cat-ai-dur]").forEach((b) => (b.disabled = true));
    els.aiBriefBox.classList.remove("hidden");
    els.aiBriefBox.innerHTML = `<div class="eng-subtext" style="margin:0;">✨ Gemini AI が「${escapeHtml(regionLabel)} / ${escapeHtml(catLabel)}」の <strong>${escapeHtml(durLabel)}版まとめ</strong> を作成しています…</div>`;

    try {
      const brief = await window.DailyHubAI.briefTodayTrendsWithAI({
        regionLabel,
        categoryLabel: catLabel,
        editionDate: state.editionDate,
        trends: state.category === "all" || state.category === "trends" ? state.data.trends || [] : [],
        articles: getFilteredArticles(),
        duration,
      });
      aiBriefCache[cacheKey] = brief;
      saveAiBriefCache();
      renderAiBriefBox(brief, regionLabel, catLabel, durLabel);
    } catch (err) {
      els.aiBriefBox.innerHTML = `<div class="eng-subtext" style="margin:0;">❌ AIまとめに失敗しました: ${escapeHtml(err.message)}</div>`;
    } finally {
      document.querySelectorAll("[data-cat-ai-dur]").forEach((b) => (b.disabled = false));
    }
  }

  function renderCitationsHtml(citations) {
    if (!citations || !citations.length) return "";
    const rows = citations
      .map(
        (c) => `
      <li class="citation-item">
        <span class="citation-idx">[${escapeHtml(c.index)}]</span>
        <div class="citation-body">
          <a class="citation-title" href="${escapeHtml(c.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(c.title)} <span class="eng-hint-tag">(${escapeHtml(c.source || "出典")}) ↗</span></a>
          <a class="citation-url" href="${escapeHtml(c.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(c.url)}</a>
        </div>
      </li>
    `
      )
      .join("");
    return `
      <div class="ai-citations-box">
        <div class="ai-citations-head">🔗 引用元サイト・参照URL（${citations.length}件）</div>
        <ul class="ai-citations-list">${rows}</ul>
      </div>
    `;
  }

  function renderAiBriefBox(brief, regionLabel, catLabel, durLabel = "30秒") {
    els.aiBriefBox.classList.remove("hidden");
    const deepHtml = brief.deepReport
      ? `<div class="ai-deep-report">${escapeHtml(brief.deepReport).replace(/\n/g, "<br/>")}</div>`
      : "";
    const citeHtml = renderCitationsHtml(brief.citations || []);
    els.aiBriefBox.innerHTML = `
      <div class="ai-brief-head">
        <div>
          <span class="cat-badge">✨ Gemini AI まとめ【${escapeHtml(brief.durationLabel || durLabel)}版】（${escapeHtml(regionLabel)}・${escapeHtml(catLabel)}）</span>
          <h3 class="ai-brief-title">${escapeHtml(brief.headline || "今日の注目まとめ")}</h3>
        </div>
        <button type="button" class="mini-btn" id="closeAiBriefBtn">✕</button>
      </div>
      <ul class="ai-brief-list">
        ${(brief.topTopics || []).map((t) => `<li>${escapeHtml(t)}</li>`).join("")}
      </ul>
      ${deepHtml}
      ${brief.talkTip ? `<div class="ai-brief-tip">💬 <strong>雑談・就活の話題ヒント:</strong> ${escapeHtml(brief.talkTip)}</div>` : ""}
      ${citeHtml}
    `;
    document.getElementById("closeAiBriefBtn")?.addEventListener("click", () => {
      els.aiBriefBox.classList.add("hidden");
    });
  }

  async function runModalAiDeepSummary() {
    const item = state.activeModalItem;
    const summary = state.activeModalSummary;
    if (!item) return;
    if (!window.DailyHubAI?.hasKey()) {
      showToast("⚙️ AI設定で Gemini API キーを設定すると深掘り解説が使えます！");
      window.DailyHubAI?.openSettingsModal();
      return;
    }
    const duration = els.modalAiDurationSelect?.value || "30s";
    const durNames = { "30s": "30秒", "1m": "1分", "3m": "3分", "5m": "5分", "15m": "15分" };
    const durLabel = durNames[duration] || "30秒";

    const btn = els.modalAiDeepBtn;
    btn.disabled = true;
    btn.textContent = `✨ ${durLabel}作成中…`;
    els.summaryStatusBadge.textContent = `✨ Gemini AI が ${durLabel}版解説を作成中…`;
    try {
      const res = await window.DailyHubAI.summarizeArticleWithAI({
        title: item.title || item.headline || item.keyword || "",
        summary: summary?.overview || item.summary || item.full_abstract || "",
        source: item.source || "",
        url: item.url || "",
        category: item.category || "",
        region: state.region === "world" ? "世界" : "日本",
        bullets: summary?.bullets || [],
        relatedArticles: summary?.related_articles || item.related_news || [],
        duration,
      });
      if (state.activeModalItem !== item) return;
      els.summaryStatusBadge.textContent = `✨ Gemini AI 解説【${durLabel}版】`;
      els.modalOverview.textContent = res.overview || "";
      els.modalBullets.innerHTML = (res.bullets || []).map((b) => `<li>${escapeHtml(b)}</li>`).join("");
      if (els.modalAiDeepDiveBox) {
        const citeHtml = renderCitationsHtml(res.citations || []);
        els.modalAiDeepDiveBox.classList.remove("hidden");
        els.modalAiDeepDiveBox.innerHTML = `
          ${
            res.deepDive
              ? `<h4 class="summary-subheading" style="margin-bottom:6px;">📖 ${escapeHtml(durLabel)}版 深掘り解説</h4>
                 <div class="ai-deep-report" style="margin:0;">${escapeHtml(res.deepDive).replace(/\n/g, "<br/>")}</div>`
              : ""
          }
          ${citeHtml}
        `;
      }
      if (res.angle && els.modalAiAngleBox) {
        els.modalAiAngleBox.classList.remove("hidden");
        els.modalAiAngleBox.innerHTML = `<strong>⚡ 技術・就活・雑談目線の注目点:</strong> ${escapeHtml(res.angle)}`;
      }
    } catch (err) {
      showToast(`AI解説エラー: ${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = "✨ AI解説";
    }
  }

  // --- Summary Modal ---
  function renderSummaryContent(summary, fallbackItem, useJa = false) {
    state.activeModalSummary = summary;
    els.summaryStatusBadge.textContent = useJa
      ? "🇯🇵 日本語訳を表示中"
      : summary.fetched_live
      ? "✓ 記事本文・要旨から要約"
      : "✓ フィード・関連報道から要約";
    els.modalOverview.textContent = useJa
      ? summary.overview_ja || summary.overview || fallbackItem.summary || ""
      : summary.overview || fallbackItem.summary || "";
    const bullets = useJa
      ? summary.bullets_ja || summary.bullets || []
      : summary.bullets || [];
    els.modalBullets.innerHTML = bullets
      .map((b) => `<li>${escapeHtml(b)}</li>`)
      .join("");

    if (summary.tags && summary.tags.length) {
      els.modalTagsSection.classList.remove("hidden");
      els.modalTags.innerHTML = summary.tags
        .map(
          (tag) =>
            `<button type="button" class="modal-tag-btn" data-tag="${escapeHtml(tag)}"># ${escapeHtml(tag)}</button>`
        )
        .join("");
    } else {
      els.modalTagsSection.classList.add("hidden");
    }

    if (summary.related_articles && summary.related_articles.length) {
      els.modalRelatedSection.classList.remove("hidden");
      els.modalRelatedList.innerHTML = summary.related_articles
        .map(
          (r) => `
        <li class="modal-related-item">
          <a href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.title)}</a>
          <span class="modal-related-src">${escapeHtml(r.source || "")}</span>
        </li>
      `
        )
        .join("");
    } else {
      els.modalRelatedSection.classList.add("hidden");
    }
  }

  async function openSummaryModal(item) {
    if (!item) return;
    state.activeModalItem = item;
    state.activeModalSummary = null;
    state.modalTranslated = false;
    const cats = state.data?.categories || {};
    const catMeta = cats[item.category] || { icon: "🔥", label: "トレンド" };
    const isWorld = state.region === "world" || item.region === "world";
    const regionLabel = isWorld ? "🌍 世界" : "🇯🇵 日本";

    if (els.modalAiDeepDiveBox) {
      els.modalAiDeepDiveBox.classList.add("hidden");
      els.modalAiDeepDiveBox.innerHTML = "";
    }
    if (els.modalAiAngleBox) {
      els.modalAiAngleBox.classList.add("hidden");
      els.modalAiAngleBox.innerHTML = "";
    }
    if (els.modalTranslateBtn) {
      els.modalTranslateBtn.classList.toggle("hidden", !isWorld);
      els.modalTranslateBtn.textContent = "🇯🇵 日本語訳を表示";
      els.modalTranslateBtn.disabled = false;
    }

    els.modalBadges.innerHTML = `
      <span class="cat-badge">${catMeta.icon} ${escapeHtml(catMeta.label)}</span>
      <span class="cat-badge">${regionLabel}</span>
      ${item.metric_label || item.traffic ? `<span class="metric-badge">${escapeHtml(item.metric_label || item.traffic)}</span>` : ""}
    `;
    els.modalTitle.textContent = item.title || item.headline || item.keyword || "トピック要約";
    els.modalMeta.textContent = [
      item.source ? `出典: ${item.source}` : "",
      item.published_at ? `公開: ${formatRelativeTime(item.published_at)}` : "",
      item.keyword ? `トレンドワード: #${item.keyword}` : "",
    ]
      .filter(Boolean)
      .join("  •  ");

    els.modalExternalLink.href = item.url || "#";
    syncModalBookmarkButton();

    els.summaryModal.classList.remove("hidden");
    document.body.style.overflow = "hidden";

    if (state.staticMode) {
      if (item.pre_summary) {
        renderSummaryContent({ ...item.pre_summary }, item, false);
      } else {
        renderSummaryContent(
          {
            overview: item.summary || item.title,
            overview_ja: item.summary_ja || item.title_ja || "",
            bullets: [item.summary || item.title],
            bullets_ja: item.summary_ja ? [item.summary_ja] : null,
            tags: item.keyword ? [item.keyword] : [],
            related_articles: item.related_news || [],
            fetched_live: false,
          },
          item,
          false
        );
      }
      return;
    }

    els.summaryStatusBadge.textContent = "本文から要約を生成中…";
    els.modalOverview.textContent = item.summary || "記事本文と関連報道を読み込んで要約を作成しています…";
    els.modalBullets.innerHTML = `<li>要約を抽出しています…</li>`;
    els.modalTagsSection.classList.add("hidden");
    els.modalRelatedSection.classList.add("hidden");

    try {
      const qp = new URLSearchParams();
      qp.set("region", state.region);
      if (state.selectedDate) qp.set("date", state.selectedDate);
      if (item.id) qp.set("id", item.id);
      if (item.url) qp.set("url", item.url);
      if (item.title || item.headline) qp.set("title", item.title || item.headline);
      if (item.keyword || item.trend_keyword) qp.set("keyword", item.keyword || item.trend_keyword);
      if (item.source) qp.set("source", item.source);

      const resp = await fetch(`/api/summarize?${qp.toString()}`, { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const summary = await resp.json();
      if (state.activeModalItem !== item) return;
      renderSummaryContent(summary, item, false);
    } catch {
      if (state.activeModalItem !== item) return;
      els.summaryStatusBadge.textContent = "RSS要約を表示中";
      els.modalBullets.innerHTML = `<li>${escapeHtml(item.summary || item.title || "")}</li>`;
    }
  }

  function closeSummaryModal() {
    els.summaryModal.classList.add("hidden");
    document.body.style.overflow = "";
    state.activeModalItem = null;
  }

  async function openMobileModal() {
    els.mobileModal.classList.remove("hidden");
    document.body.style.overflow = "hidden";
    els.mobileQrContainer.textContent = "QRコードを生成中…";
    els.mobileLanUrl.textContent = "取得中…";
    try {
      const resp = await fetch("/api/network", { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const net = await resp.json();
      if (net.lan_url && net.qr_svg) {
        els.mobileQrContainer.innerHTML = net.qr_svg;
        els.mobileLanUrl.textContent = net.lan_url;
      } else {
        els.mobileQrContainer.textContent = "LAN IP を取得できませんでした";
        els.mobileLanUrl.textContent = net.local_url || window.location.origin;
      }
    } catch {
      els.mobileQrContainer.textContent = "ネットワーク情報の取得に失敗しました";
      els.mobileLanUrl.textContent = window.location.origin;
    }
  }

  function closeMobileModal() {
    els.mobileModal.classList.add("hidden");
    document.body.style.overflow = "";
  }

  function syncModalBookmarkButton() {
    const item = state.activeModalItem;
    if (!item || !item.id) return;
    const saved = Boolean(state.bookmarks[item.id]);
    els.modalBookmarkBtn.textContent = saved ? "★ あとで読むに保存済" : "☆ あとで読む";
  }

  function toggleBookmarkById(id, fallbackItem = null) {
    if (!id) return;
    if (state.bookmarks[id]) {
      delete state.bookmarks[id];
      showToast("「あとで読む」から削除しました");
    } else {
      const found = (state.data?.articles || []).find((a) => a.id === id) || fallbackItem;
      if (found) {
        state.bookmarks[id] = {
          ...found,
          title: found.title || found.headline || found.keyword,
        };
        showToast("「あとで読む」に保存しました");
      }
    }
    saveBookmarks();
    renderCategoryTabs();
    renderArticles();
    syncModalBookmarkButton();
  }

  // --- Live Midnight Countdown & Automatic Daily Rollover ---
  function tickClock() {
    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
    const diffMs = Math.max(0, nextMidnight.getTime() - now.getTime());
    const totalSec = Math.floor(diffMs / 1000);
    const h = String(Math.floor(totalSec / 3600)).padStart(2, "0");
    const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, "0");
    const s = String(totalSec % 60).padStart(2, "0");
    const clockStr = `${h}:${m}:${s}`;

    if (els.midnightCountdown) els.midnightCountdown.textContent = clockStr;
    if (els.portalCountdown) els.portalCountdown.textContent = clockStr;
    if (els.footerClock) els.footerClock.textContent = `現在時刻: ${now.toLocaleString("ja-JP")}`;

    const todayNow = localDateStr(now);
    const crossedMidnight = Boolean(state.lastClockDate && todayNow !== state.lastClockDate);
    state.lastClockDate = todayNow;

    const cooldownPassed = Date.now() - state.lastRolloverCheckAt > 15 * 60 * 1000;
    if (
      state.editionDate &&
      !state.selectedDate &&
      todayNow !== state.editionDate &&
      !state.rolloverPending &&
      (crossedMidnight || cooldownPassed)
    ) {
      handleMidnightRollover(todayNow, crossedMidnight);
    }
  }

  async function handleMidnightRollover(expectedDate, crossedMidnight = false) {
    state.rolloverPending = true;
    state.lastRolloverCheckAt = Date.now();
    try {
      if (!state.staticMode) {
        for (let attempt = 0; attempt < 4; attempt++) {
          try {
            const statusResp = await fetch("/api/status", { cache: "no-store" });
            if (statusResp.ok) {
              const st = await statusResp.json();
              if (st.edition_date === expectedDate && !st.is_updating) {
                const updated = await loadEdition("", true);
                if (updated) {
                  window.DailyEnglishApp?.reload();
                  window.DailyHubApps?.onDayRollover();
                }
                return;
              }
            }
          } catch {
            // retry silently
          }
          await new Promise((r) => setTimeout(r, 2500));
        }
      }
      const updated = await loadEdition("", true);
      if (updated || crossedMidnight) {
        window.DailyEnglishApp?.reload();
        window.DailyHubApps?.onDayRollover();
      }
    } finally {
      state.rolloverPending = false;
    }
  }

  async function backgroundSyncCheck() {
    if (state.staticMode || state.selectedDate || state.rolloverPending) return;
    try {
      const resp = await fetch("/api/status", { cache: "no-store" });
      if (!resp.ok) return;
      const st = await resp.json();
      if (st.edition_date && state.editionDate && st.edition_date !== state.editionDate) {
        await loadEdition("", true);
        window.DailyEnglishApp?.reload();
        window.DailyHubApps?.onDayRollover();
      }
    } catch {
      // ignore
    }
  }

  // --- Event Listeners ---
  function bindEvents() {
    // Unified Portal & View Switching (all [data-open-view] buttons)
    document.addEventListener("click", (e) => {
      const navBtn = e.target.closest("[data-open-view]");
      if (navBtn) {
        openView(navBtn.dataset.openView);
      }
    });
    window.addEventListener("hashchange", syncViewFromHash);

    // Themes
    els.themeToggle.addEventListener("click", toggleTheme);
    els.portalThemeToggle.addEventListener("click", toggleTheme);
    document.querySelectorAll(".theme-toggle-any").forEach((b) => b.addEventListener("click", toggleTheme));
    els.modalTranslateBtn?.addEventListener("click", toggleModalTranslation);
    els.modalAiDeepBtn?.addEventListener("click", runModalAiDeepSummary);
    els.catAiDurationBtns?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-cat-ai-dur]");
      if (btn) runAiDailyBriefing(btn.dataset.catAiDur || "30s");
    });

    // Region & News Controls
    els.regionBtnJp.addEventListener("click", () => switchRegion("jp"));
    els.regionBtnWorld.addEventListener("click", () => switchRegion("world"));
    els.refreshBtn.addEventListener("click", triggerManualRefresh);
    els.bannerRetryBtn.addEventListener("click", triggerManualRefresh);

    // Mobile QR Modal
    els.mobileBtn.addEventListener("click", openMobileModal);
    els.portalMobileBtn.addEventListener("click", openMobileModal);
    els.mobileModalCloseBtn.addEventListener("click", closeMobileModal);
    els.mobileModal.addEventListener("click", (e) => {
      if (e.target === els.mobileModal) closeMobileModal();
    });
    els.copyLanUrlBtn.addEventListener("click", async () => {
      const urlText = els.mobileLanUrl.textContent || "";
      if (!urlText.startsWith("http")) return;
      try {
        await navigator.clipboard.writeText(urlText);
        showToast(`URLをコピーしました: ${urlText}`);
      } catch {
        showToast(urlText);
      }
    });

    els.archiveSelect.addEventListener("change", (e) => {
      state.selectedDate = e.target.value;
      loadEdition(state.selectedDate);
    });

    els.domainSpotlight?.addEventListener("click", (e) => {
      const coBtn = e.target.closest("[data-job-co-filter]");
      if (!coBtn) return;
      state.selectedJobCompanyFilter = coBtn.dataset.jobCoFilter || "all";
      els.aiBriefBox?.classList.add("hidden");
      updateCatAiBarLabel();
      renderDomainSpotlight();
      renderArticles();
    });

    els.categoryTabs.addEventListener("click", (e) => {
      const btn = e.target.closest(".cat-tab");
      if (!btn) return;
      state.category = btn.dataset.category || "all";
      els.aiBriefBox?.classList.add("hidden");
      document.querySelectorAll("[data-cat-ai-dur]").forEach((b) => b.classList.remove("active"));
      renderCategoryTabs();
      renderDomainSpotlight();
      renderArticles();
    });

    els.searchInput.addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      els.clearSearchBtn.classList.toggle("hidden", !state.searchQuery);
      renderArticles();
    });

    els.clearSearchBtn.addEventListener("click", () => {
      state.searchQuery = "";
      els.searchInput.value = "";
      els.clearSearchBtn.classList.add("hidden");
      renderArticles();
    });

    els.sortSelect.addEventListener("change", (e) => {
      state.sort = e.target.value;
      renderArticles();
    });

    els.resetFilterBtn.addEventListener("click", () => {
      state.category = "all";
      state.searchQuery = "";
      els.searchInput.value = "";
      els.clearSearchBtn.classList.add("hidden");
      renderCategoryTabs();
      renderDomainSpotlight();
      renderArticles();
    });

    els.trendsStrip.addEventListener("click", (e) => {
      const card = e.target.closest(".trend-card");
      if (!card) return;
      const idx = Number(card.dataset.trendIdx);
      const trend = (state.data?.trends || [])[idx];
      if (trend) {
        openSummaryModal({
          ...trend,
          title: trend.headline || trend.keyword,
          metric_label: trend.traffic ? `🔥 ${trend.traffic}` : "🔥 急上昇",
        });
      }
    });

    els.articlesGrid.addEventListener("click", (e) => {
      const trBtn = e.target.closest("[data-translate-card]");
      if (trBtn) {
        e.stopPropagation();
        toggleCardTranslation(trBtn.dataset.translateCard);
        return;
      }
      const bmBtn = e.target.closest("[data-bookmark-id]");
      if (bmBtn) {
        e.stopPropagation();
        toggleBookmarkById(bmBtn.dataset.bookmarkId);
        return;
      }
      if (e.target.closest("a")) return;
      const trigger = e.target.closest("[data-article-id]");
      if (!trigger) return;
      const id = trigger.dataset.articleId;
      const pool =
        state.category === "bookmarks"
          ? Object.values(state.bookmarks)
          : state.category === "my_companies"
          ? buildRegisteredCompaniesArticles()
          : state.data?.articles || [];
      const found = pool.find((a) => a.id === id);
      if (found) openSummaryModal(found);
    });

    els.modalCloseBtn.addEventListener("click", closeSummaryModal);
    els.summaryModal.addEventListener("click", (e) => {
      if (e.target === els.summaryModal) closeSummaryModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!els.summaryModal.classList.contains("hidden")) closeSummaryModal();
        if (!els.mobileModal.classList.contains("hidden")) closeMobileModal();
      }
    });

    els.modalBookmarkBtn.addEventListener("click", () => {
      if (state.activeModalItem) {
        toggleBookmarkById(state.activeModalItem.id, state.activeModalItem);
      }
    });

    els.modalTags.addEventListener("click", (e) => {
      const btn = e.target.closest(".modal-tag-btn");
      if (!btn) return;
      const tag = btn.dataset.tag || "";
      closeSummaryModal();
      state.category = "all";
      state.searchQuery = tag;
      els.searchInput.value = tag;
      els.clearSearchBtn.classList.remove("hidden");
      renderCategoryTabs();
      renderDomainSpotlight();
      renderArticles();
      showToast(`「${tag}」でニュースを絞り込みました`);
    });

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        tickClock();
        backgroundSyncCheck();
      }
    });
  }

  // --- Boot ---
  initTheme();
  updateRegionUI();
  bindEvents();
  syncViewFromHash();
  tickClock();
  loadEdition("");
  window.DailyEnglishApp?.init();
  window.DailyHubApps?.init();
  setInterval(tickClock, 1000);
  setInterval(backgroundSyncCheck, 60000);
})();
