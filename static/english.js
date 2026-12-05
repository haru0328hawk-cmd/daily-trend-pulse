(() => {
  "use strict";

  const STORAGE_ENG_STATE = "daily_english_srs_v1";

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

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function loadSrsState() {
    try {
      const raw = localStorage.getItem(STORAGE_ENG_STATE);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          return {
            items: parsed.items || {},
            completedDays: parsed.completedDays || [],
            lastStudyDate: parsed.lastStudyDate || null,
            streak: parsed.streak || 0,
          };
        }
      }
    } catch {
      // ignore storage errors
    }
    return { items: {}, completedDays: [], lastStudyDate: null, streak: 0 };
  }

  function saveSrsState(srs) {
    try {
      localStorage.setItem(STORAGE_ENG_STATE, JSON.stringify(srs));
    } catch {
      // ignore
    }
  }

  // --- Native English Audio (Server MP3 TTS + Verified Native Browser Voices Only) ---
  let speechRate = 1.0;
  let selectedVoicePref = localStorage.getItem("daily_english_voice") || "api:en-US";
  let activeAudio = null;
  let cachedNativeVoices = [];

  const JAPANESE_VOICE_RE = /ja[-_]?jp|haruka|ayumi|ichiro|sayaka|nanami|keita|kyoko|otoya|japanese|日本/i;

  function loadNativeBrowserEnglishVoices() {
    if (!("speechSynthesis" in window)) return [];
    const all = window.speechSynthesis.getVoices() || [];
    const filtered = all.filter((v) => {
      const lang = (v.lang || "").toLowerCase();
      const name = v.name || "";
      return lang.startsWith("en") && !JAPANESE_VOICE_RE.test(lang) && !JAPANESE_VOICE_RE.test(name);
    });
    // Rank neural/natural voices first
    const rank = (v) => {
      const n = (v.name || "").toLowerCase();
      if (/natural|online|aria|jenny|guy|google us english|google uk english/.test(n)) return 0;
      if (/samantha|daniel|karen|alex|moira|tessa/.test(n)) return 1;
      if (/zira|david|mark|hazel|george/.test(n)) return 2;
      return 3;
    };
    filtered.sort((a, b) => rank(a) - rank(b));
    cachedNativeVoices = filtered;
    populateVoiceSelect();
    return filtered;
  }

  function populateVoiceSelect() {
    const sel = document.getElementById("engVoiceSelect");
    if (!sel) return;
    const options = [];
    if (!engState.staticMode) {
      options.push({ value: "api:en-US", label: "🇺🇸 ネイティブ英語 (米・推奨)" });
      options.push({ value: "api:en-GB", label: "🇬🇧 ネイティブ英語 (英)" });
    }
    for (const v of cachedNativeVoices.slice(0, 8)) {
      const flag = (v.lang || "").toLowerCase().includes("gb") ? "🇬🇧" : "🇺🇸";
      options.push({ value: `browser:${v.name}`, label: `${flag} ${v.name}` });
    }
    if (!options.length) {
      options.push({ value: "browser:auto", label: "🇺🇸 ブラウザ英語音声" });
    }
    if (!options.some((o) => o.value === selectedVoicePref)) {
      selectedVoicePref = options[0].value;
    }
    sel.innerHTML = options
      .map(
        (o) =>
          `<option value="${escapeHtml(o.value)}" ${o.value === selectedVoicePref ? "selected" : ""}>${escapeHtml(o.label)}</option>`
      )
      .join("");
  }

  function stopAllAudio() {
    if (activeAudio) {
      try {
        activeAudio.pause();
        activeAudio.currentTime = 0;
      } catch {
        // ignore
      }
      activeAudio = null;
    }
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }

  function speakWithBrowserEnglish(text, rate, preferredName = "") {
    if (!("speechSynthesis" in window)) {
      window.TrendPulseToast?.("このブラウザは音声読み上げに対応していません");
      return false;
    }
    const voices = cachedNativeVoices.length ? cachedNativeVoices : loadNativeBrowserEnglishVoices();
    const chosen =
      (preferredName && voices.find((v) => v.name === preferredName)) ||
      voices[0] ||
      null;

    if (!chosen) {
      window.TrendPulseToast?.(
        "このブラウザに英語音声が未導入のため日本語読みを防ぐため再生を停止しました。上の音声メニューから「🇺🇸 ネイティブ英語」を選択してください。"
      );
      return false;
    }

    const utter = new SpeechSynthesisUtterance(text);
    utter.voice = chosen;
    utter.lang = chosen.lang || "en-US";
    utter.rate = rate;
    window.speechSynthesis.speak(utter);
    return true;
  }

  function speakEnglish(text, rateOverride = null) {
    const rate = rateOverride ?? speechRate;
    stopAllAudio();

    // 1. Static GitHub Pages pre-bundled native US English MP3 (when available)
    const cleanKey = String(text || "").replace(/\s+/g, " ").trim();
    const staticAudioUrl = engState.lesson?.static_audio_map?.[cleanKey];
    if (engState.staticMode && staticAudioUrl) {
      const audio = new Audio(staticAudioUrl);
      audio.playbackRate = rate;
      activeAudio = audio;
      audio.play().catch(() => speakWithBrowserEnglish(text, rate));
      return;
    }

    // 2. Local server native English MP3 TTS
    if (selectedVoicePref.startsWith("api:") && !engState.staticMode) {
      const lang = selectedVoicePref.slice(4) || "en-US";
      const url = `/api/tts?lang=${encodeURIComponent(lang)}&text=${encodeURIComponent(text)}`;
      const audio = new Audio(url);
      audio.playbackRate = rate;
      activeAudio = audio;
      audio.play().catch(() => {
        speakWithBrowserEnglish(text, rate);
      });
      return;
    }

    const preferredName = selectedVoicePref.startsWith("browser:") ? selectedVoicePref.slice(8) : "";
    speakWithBrowserEnglish(text, rate, preferredName);
  }

  // --- Speech Recognition (Speaking Pronunciation Check) ---
  function normalizeWords(str) {
    return String(str || "")
      .toLowerCase()
      .replace(/[^a-z0-9'\s]/g, " ")
      .split(/\s+/)
      .filter(Boolean);
  }

  function evaluateSpeaking(targetEn, spokenText) {
    const targetWords = normalizeWords(targetEn);
    const spokenWords = normalizeWords(spokenText);
    const spokenSet = new Set(spokenWords);
    let matched = 0;
    const wordResults = targetWords.map((w) => {
      const ok = spokenSet.has(w);
      if (ok) matched += 1;
      return { word: w, ok };
    });
    const score = targetWords.length ? Math.round((matched / targetWords.length) * 100) : 0;
    return { score, passed: score >= 70, wordResults };
  }

  const SpeechRecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  let activeRecognition = null;

  function startSpeakingCheck(targetEn, onResult, onError, onEnd) {
    if (!SpeechRecognitionCtor) {
      onError("このブラウザでは音声認識が利用できません。下の「言えた / もう一度」ボタンで自己採点できます。");
      return;
    }
    if (activeRecognition) {
      try {
        activeRecognition.stop();
      } catch {
        // ignore
      }
    }
    const rec = new SpeechRecognitionCtor();
    activeRecognition = rec;
    rec.lang = "en-US";
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      const evalRes = evaluateSpeaking(targetEn, transcript);
      onResult(transcript, evalRes);
    };
    rec.onerror = (event) => {
      const msg =
        event.error === "not-allowed"
          ? "マイクへのアクセスが許可されていません。ブラウザ設定でマイクを許可するか、自己採点ボタンを使ってください。"
          : `音声認識エラー (${event.error})`;
      onError(msg);
    };
    rec.onend = () => {
      activeRecognition = null;
      onEnd();
    };
    try {
      rec.start();
    } catch (err) {
      activeRecognition = null;
      onError(`マイク起動に失敗しました: ${err.message}`);
    }
  }

  // --- Main English App Controller ---
  const engState = {
    lesson: null,
    activeTab: "reading", // reading | listening | speaking | review
    srs: loadSrsState(),
    readingQuizAnswered: null,
    listeningAnswers: {},
    speakingResults: {},
    testSessionFeedback: {},
    aiReadingExplain: null,
    aiReadingLoading: false,
    aiCoachInput: "",
    aiCoachResult: null,
    aiCoachLoading: false,
    aiCustomLoading: false,
    staticMode: false,
  };

  function getEls() {
    return {
      themeBadge: document.getElementById("engThemeBadge"),
      dateBadge: document.getElementById("engDateBadge"),
      statStreak: document.getElementById("engStatStreak"),
      statDue: document.getElementById("engStatDue"),
      statScheduled: document.getElementById("engStatScheduled"),
      statMastered: document.getElementById("engStatMastered"),
      reviewTabBadge: document.getElementById("engReviewTabBadge"),
      tabs: document.getElementById("engModeTabs"),
      panel: document.getElementById("engContentPanel"),
      completeBar: document.getElementById("engCompleteBar"),
      completeBtn: document.getElementById("engCompleteLessonBtn"),
      completeStatus: document.getElementById("engCompleteStatus"),
      speedSelect: document.getElementById("engSpeedSelect"),
      portalEnglishMeta: document.getElementById("portalEnglishMeta"),
      portalReviewBadge: document.getElementById("portalReviewBadge"),
    };
  }

  function getDueItems(todayStr = localDateStr()) {
    return Object.values(engState.srs.items)
      .filter((it) => it.status !== "mastered" && it.nextTestDate && it.nextTestDate <= todayStr)
      .sort((a, b) => (a.nextTestDate || "").localeCompare(b.nextTestDate || ""));
  }

  function getScheduledFutureItems(todayStr = localDateStr()) {
    return Object.values(engState.srs.items)
      .filter((it) => it.status !== "mastered" && it.nextTestDate && it.nextTestDate > todayStr)
      .sort((a, b) => (a.nextTestDate || "").localeCompare(b.nextTestDate || ""));
  }

  function getMasteredItems() {
    return Object.values(engState.srs.items).filter((it) => it.status === "mastered");
  }

  async function fetchEnglishLesson(dateParam = "") {
    // Try backend API first, fall back to static JSON (GitHub Pages)
    if (!engState.staticMode) {
      try {
        const q = dateParam ? `?date=${encodeURIComponent(dateParam)}` : "";
        const resp = await fetch(`/api/english${q}`, { cache: "no-store" });
        if (resp.ok) {
          const data = await resp.json();
          return data.lesson;
        }
        if (resp.status === 404) {
          engState.staticMode = true;
          populateVoiceSelect();
        }
      } catch {
        engState.staticMode = true;
        populateVoiceSelect();
      }
    }

    const staticUrl = dateParam
      ? `./data/english/${encodeURIComponent(dateParam)}.json`
      : "./data/english/latest.json";
    const resp = await fetch(staticUrl, { cache: "no-store" });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return resp.json();
  }

  async function loadTodayEnglish() {
    try {
      const lesson = await fetchEnglishLesson("");
      engState.lesson = lesson;
      renderAllEnglish();
      updatePortalEnglishSummary();
    } catch (err) {
      const els = getEls();
      if (els.panel) {
        els.panel.innerHTML = `<div class="empty-state"><h3>英語レッスンの読み込みに失敗しました</h3><p>${escapeHtml(err.message)}</p></div>`;
      }
    }
  }

  function updatePortalEnglishSummary() {
    const els = getEls();
    const due = getDueItems();
    if (els.portalEnglishMeta && engState.lesson) {
      els.portalEnglishMeta.textContent = `今日のテーマ: ${engState.lesson.theme_ja}`;
    }
    if (els.portalReviewBadge) {
      if (due.length > 0) {
        els.portalReviewBadge.textContent = `🔔 7日後テスト ${due.length}問あり`;
        els.portalReviewBadge.classList.remove("hidden");
      } else {
        els.portalReviewBadge.classList.add("hidden");
      }
    }
  }

  function updateStats() {
    const els = getEls();
    const today = localDateStr();
    const due = getDueItems(today);
    const future = getScheduledFutureItems(today);
    const mastered = getMasteredItems();

    if (els.statStreak) els.statStreak.textContent = `${engState.srs.streak}日`;
    if (els.statDue) els.statDue.textContent = `${due.length}問`;
    if (els.statScheduled) els.statScheduled.textContent = `${future.length}問`;
    if (els.statMastered) els.statMastered.textContent = `${mastered.length}問`;

    if (els.reviewTabBadge) {
      els.reviewTabBadge.textContent = String(due.length);
      els.reviewTabBadge.classList.toggle("has-due", due.length > 0);
    }

    if (engState.lesson && els.completeBtn && els.completeStatus) {
      const doneToday = engState.srs.completedDays.includes(engState.lesson.edition_date);
      const reviewDate = addDays(engState.lesson.edition_date, 7);
      if (doneToday) {
        els.completeBtn.textContent = "✓ 今日の学習を登録済み";
        els.completeBtn.disabled = true;
        els.completeStatus.textContent = `今日の6問は 7日後（${reviewDate}）のテストに自動予約されています`;
      } else {
        els.completeBtn.textContent = "✅ 今日の学習を完了して7日後のテストを予約する";
        els.completeBtn.disabled = false;
        els.completeStatus.textContent = `完了すると今日の6問が 7日後（${reviewDate}）に自動出題されます`;
      }
    }
    updatePortalEnglishSummary();
  }

  function completeTodayLesson() {
    if (!engState.lesson) return;
    const lessonDate = engState.lesson.edition_date;
    const reviewDate = addDays(lessonDate, 7);
    const today = localDateStr();

    for (const item of engState.lesson.test_items || []) {
      if (!engState.srs.items[item.id]) {
        engState.srs.items[item.id] = {
          ...item,
          learnedDate: lessonDate,
          nextTestDate: reviewDate,
          status: "scheduled",
          failCount: 0,
          passCount: 0,
        };
      }
    }

    if (!engState.srs.completedDays.includes(lessonDate)) {
      engState.srs.completedDays.push(lessonDate);
      const yesterday = addDays(today, -1);
      if (engState.srs.lastStudyDate === yesterday) {
        engState.srs.streak = (engState.srs.streak || 0) + 1;
      } else if (engState.srs.lastStudyDate !== today) {
        engState.srs.streak = 1;
      }
      engState.srs.lastStudyDate = today;
    }

    saveSrsState(engState.srs);
    updateStats();
    window.TrendPulseToast?.(`🎉 お疲れさまです！今日の6問を7日後（${reviewDate}）の復習テストに予約しました`);
  }

  async function seedSevenDayDemoReview() {
    const today = localDateStr();
    const sevenDaysAgo = addDays(today, -7);
    let oldLesson = null;
    try {
      oldLesson = await fetchEnglishLesson(sevenDaysAgo);
    } catch {
      oldLesson = engState.lesson;
    }
    if (!oldLesson || !oldLesson.test_items) return;

    let added = 0;
    for (const rawItem of oldLesson.test_items) {
      const demoId = `demo-${sevenDaysAgo}-${rawItem.id}`;
      engState.srs.items[demoId] = {
        ...rawItem,
        id: demoId,
        date: sevenDaysAgo,
        learnedDate: sevenDaysAgo,
        nextTestDate: today, // Due TODAY (7 days after sevenDaysAgo!)
        status: "scheduled",
        failCount: 0,
        passCount: 0,
      };
      added += 1;
    }
    saveSrsState(engState.srs);
    engState.activeTab = "review";
    renderAllEnglish();
    window.TrendPulseToast?.(`🧪 7日前（${sevenDaysAgo}）の復習テスト ${added}問を作成しました！`);
  }

  function recordTestOutcome(itemId, passed) {
    const item = engState.srs.items[itemId];
    if (!item) return;
    const today = localDateStr();

    if (passed) {
      item.status = "mastered";
      item.passCount = (item.passCount || 0) + 1;
      item.lastTestedAt = today;
      engState.testSessionFeedback[itemId] = {
        passed: true,
        message: "⭕ 正解・クリア！習得済みに登録しました 🏆",
      };
    } else {
      const retryDate = addDays(today, 7);
      item.status = "retry";
      item.failCount = (item.failCount || 0) + 1;
      item.lastTestedAt = today;
      item.nextTestDate = retryDate;
      engState.testSessionFeedback[itemId] = {
        passed: false,
        message: `🔁 できなかった問題として記録しました。7日後（${retryDate}）にもう一度テストします！`,
      };
    }
    saveSrsState(engState.srs);
    updateStats();
    renderPanel();
  }

  function renderAllEnglish() {
    const els = getEls();
    if (!engState.lesson) return;

    if (els.dateBadge) els.dateBadge.textContent = `${engState.lesson.edition_date}・毎日自動更新`;
    if (els.themeBadge) {
      els.themeBadge.textContent = `${engState.lesson.theme_ja}（${engState.lesson.level}）`;
    }

    if (els.tabs) {
      els.tabs.querySelectorAll(".eng-tab").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.engTab === engState.activeTab);
      });
    }
    if (els.completeBar) {
      els.completeBar.classList.toggle("hidden", engState.activeTab === "review");
    }

    updateStats();
    renderPanel();
  }

  function renderPanel() {
    const els = getEls();
    if (!els.panel || !engState.lesson) return;

    if (engState.activeTab === "reading") {
      renderReadingTab(els.panel);
    } else if (engState.activeTab === "listening") {
      renderListeningTab(els.panel);
    } else if (engState.activeTab === "speaking") {
      renderSpeakingTab(els.panel);
    } else {
      renderReviewTab(els.panel);
    }
  }

  function renderReadingTab(container) {
    const r = engState.lesson.reading;
    const bonus = engState.lesson.news_reading_bonus || [];
    const answered = engState.readingQuizAnswered;

    const vocabHtml = (r.vocab || [])
      .map(
        (v) => `
      <div class="vocab-card">
        <div class="vocab-top">
          <div>
            <strong class="vocab-word">${escapeHtml(v.word)}</strong>
            <span class="vocab-phonetic">${escapeHtml(v.phonetic)}</span>
          </div>
          <button type="button" class="mini-btn" data-speak-text="${escapeHtml(v.word + ". " + v.example)}">🔊 聞く</button>
        </div>
        <div class="vocab-ja">${escapeHtml(v.ja)}</div>
        <div class="vocab-ex">${escapeHtml(v.example)}</div>
      </div>
    `
      )
      .join("");

    const quizChoicesHtml = (r.quiz?.choices || [])
      .map((ch, idx) => {
        let cls = "quiz-choice";
        if (answered !== null) {
          if (idx === r.quiz.answer_index) cls += " correct";
          else if (idx === answered) cls += " wrong";
        }
        return `<button type="button" class="${cls}" data-read-quiz-idx="${idx}">${escapeHtml(ch)}</button>`;
      })
      .join("");

    const bonusHtml = bonus.length
      ? `
      <div class="eng-card">
        <h3 class="eng-card-title">🌍 今日の海外ニュース・ミニリーディング（自動連動）</h3>
        <p class="eng-subtext">本日の世界ニュース・DWPT・パワエレから抽出した生の英語見出しです。🔊で読み上げもできます。</p>
        <div class="bonus-news-list">
          ${bonus
            .map(
              (b) => `
            <div class="bonus-news-item">
              <div class="bonus-news-head">
                <span class="cat-badge">${escapeHtml(b.category.toUpperCase())}</span>
                <button type="button" class="mini-btn" data-speak-text="${escapeHtml(b.title)}">🔊 読み上げ</button>
              </div>
              <a class="bonus-news-title" href="${escapeHtml(b.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(b.title)} ↗</a>
              ${b.summary ? `<p class="bonus-news-sum">${escapeHtml(b.summary)}</p>` : ""}
            </div>
          `
            )
            .join("")}
        </div>
      </div>
    `
      : "";

    container.innerHTML = `
      <div class="eng-card">
        <div class="eng-card-header">
          <div>
            <span class="cat-badge">📖 読む・リーディング</span>
            <h3 class="eng-card-title">${escapeHtml(r.title)}</h3>
          </div>
          <div class="eng-audio-controls">
            <button type="button" class="btn btn-primary btn-small" data-speak-text="${escapeHtml(r.passage)}">🔊 英文を聞く</button>
            <button type="button" class="btn btn-small" data-speak-slow="${escapeHtml(r.passage)}">🐢 ゆっくり</button>
            <button type="button" class="btn btn-small" id="engAiExplainBtn" ${engState.aiReadingLoading ? "disabled" : ""}>${engState.aiReadingLoading ? "✨ AI解説中…" : "✨ AI文法・表現解説"}</button>
          </div>
        </div>
        <p class="eng-passage">${escapeHtml(r.passage)}</p>
        ${
          engState.aiReadingExplain
            ? `<div class="ai-brief-box" style="margin:12px 0;">
                <div class="ai-brief-head">
                  <strong>✨ Gemini AI 文法・ニュアンス解説</strong>
                </div>
                <p style="margin:6px 0; font-size:0.86rem;">${escapeHtml(engState.aiReadingExplain.summary || "")}</p>
                <ul class="ai-brief-list">
                  ${(engState.aiReadingExplain.points || []).map((p) => `<li>${escapeHtml(p)}</li>`).join("")}
                </ul>
                ${engState.aiReadingExplain.studyTip ? `<div class="ai-brief-tip">🎧 <strong>上達のコツ:</strong> ${escapeHtml(engState.aiReadingExplain.studyTip)}</div>` : ""}
              </div>`
            : ""
        }
        <details class="translation-details">
          <summary>🇯🇵 日本語訳を見る</summary>
          <p class="eng-translation">${escapeHtml(r.translation_ja)}</p>
        </details>
      </div>

      <div class="eng-card">
        <h3 class="eng-card-title">📚 今日の重要単語・フレーズ</h3>
        <div class="vocab-grid">${vocabHtml}</div>
      </div>

      <div class="eng-card">
        <h3 class="eng-card-title">✅ 理解度チェック（読解クイズ）</h3>
        <p class="eng-quiz-q">${escapeHtml(r.quiz.question)}</p>
        <div class="quiz-choices">${quizChoicesHtml}</div>
        ${
          answered !== null
            ? `<div class="quiz-feedback ${answered === r.quiz.answer_index ? "ok" : "ng"}">
                ${answered === r.quiz.answer_index ? "⭕ 正解！" : "❌ 惜しい！"} ${escapeHtml(r.quiz.explanation)}
               </div>`
            : ""
        }
      </div>

      ${bonusHtml}

      <div class="eng-card">
        <h3 class="eng-card-title">🤖 好きなテーマで AI オリジナルレッスンを作る</h3>
        <p class="eng-subtext">自分の興味や目的に合わせて「読む・聞く・話す＋7日後テスト問題」を Gemini AI がその場で作成します。</p>
        <div class="speak-actions" style="margin-bottom:8px;">
          <button type="button" class="mini-btn" data-ai-topic-preset="DWPT（走行中ワイヤレス給電）の国際学会Q&A">DWPT学会Q&A</button>
          <button type="button" class="mini-btn" data-ai-topic-preset="パワーエレクトロニクス（SiC/インバータ）の技術面接">パワエレ技術面接</button>
          <button type="button" class="mini-btn" data-ai-topic-preset="海外出張でのホテル・空港・レストラン会話">海外出張会話</button>
          <button type="button" class="mini-btn" data-ai-topic-preset="海外エンジニアとの雑談・スモールトーク">雑談トーク</button>
        </div>
        <form id="engAiCustomForm" class="hub-form-row">
          <input id="engAiCustomTopicInput" type="text" class="hub-input" placeholder="テーマを入力（例: 国際学会でのポスター発表、TOEICビジネス会話）" required />
          <button type="submit" class="btn btn-primary btn-small" ${engState.aiCustomLoading ? "disabled" : ""}>${engState.aiCustomLoading ? "✨ 生成中…" : "✨ AIレッスン生成"}</button>
        </form>
      </div>
    `;
  }

  function renderListeningTab(container) {
    const items = engState.lesson.listening || [];
    container.innerHTML = items
      .map((item, idx) => {
        const picked = engState.listeningAnswers[item.id];
        const choicesHtml = item.choices
          .map((ch, cIdx) => {
            let cls = "quiz-choice";
            if (picked !== undefined) {
              if (cIdx === item.answer_index) cls += " correct";
              else if (cIdx === picked) cls += " wrong";
            }
            return `<button type="button" class="${cls}" data-listen-id="${escapeHtml(item.id)}" data-listen-idx="${cIdx}">${escapeHtml(ch)}</button>`;
          })
          .join("");

        return `
          <div class="eng-card">
            <div class="eng-card-header">
              <span class="cat-badge">🎧 リスニング問題 #${idx + 1}</span>
              <span class="eng-hint-tag">ヒント: ${escapeHtml(item.hint)}</span>
            </div>
            <div class="listen-player-row">
              <button type="button" class="btn btn-primary" data-speak-text="${escapeHtml(item.en)}">🔊 音声を再生</button>
              <button type="button" class="btn" data-speak-slow="${escapeHtml(item.en)}">🐢 ゆっくり (0.75x)</button>
            </div>
            <p class="eng-quiz-q">聞こえた英文の意味として正しいものを選んでください：</p>
            <div class="quiz-choices">${choicesHtml}</div>
            ${
              picked !== undefined
                ? `<div class="quiz-feedback ${picked === item.answer_index ? "ok" : "ng"}">
                    ${picked === item.answer_index ? "⭕ 正解！" : "❌ もう一度聞いてみましょう"}<br/>
                    <strong>英文:</strong> ${escapeHtml(item.en)}<br/>
                    <strong>和訳:</strong> ${escapeHtml(item.ja)}
                   </div>`
                : `<details class="translation-details"><summary>📄 スクリプト（英文）を確認する</summary><p class="eng-translation">${escapeHtml(item.en)}<br/>${escapeHtml(item.ja)}</p></details>`
            }
          </div>
        `;
      })
      .join("");
  }

  function renderSpeakingTab(container) {
    const items = engState.lesson.speaking || [];
    const micSupported = Boolean(SpeechRecognitionCtor);

    container.innerHTML = `
      <div class="eng-info-banner">
        ${
          micSupported
            ? "🎙️ お手本を聞いてから「話して発音チェック」を押すと、あなたの英語をリアルタイム認識して一致率を採点します。"
            : "ℹ️ このブラウザでは自動音声認識が非対応のため、お手本音声を聞いてシャドーイング＋自己採点ボタンで練習できます。"
        }
      </div>
      ${items
        .map((item, idx) => {
          const res = engState.speakingResults[item.id];
          let resultHtml = "";
          if (res) {
            if (res.error) {
              resultHtml = `<div class="quiz-feedback ng">${escapeHtml(res.error)}</div>`;
            } else if (res.selfCheck) {
              resultHtml = `<div class="quiz-feedback ${res.passed ? "ok" : "ng"}">${
                res.passed ? "⭕ 自己採点クリア！この調子で口に馴染ませましょう" : "🔁 もう一度お手本を聞いてリトライしてみましょう"
              }</div>`;
            } else {
              const wordsHtml = res.wordResults
                .map((w) => `<span class="word-pill ${w.ok ? "ok" : "miss"}">${escapeHtml(w.word)}</span>`)
                .join(" ");
              resultHtml = `
                <div class="quiz-feedback ${res.passed ? "ok" : "ng"}">
                  <div><strong>一致スコア: ${res.score}%</strong> ${res.passed ? "🎉 ナイス発音！" : "🔁 オレンジの単語を意識してもう一度！"}</div>
                  <div class="spoken-transcript">認識結果: "${escapeHtml(res.transcript)}"</div>
                  <div class="word-results">${wordsHtml}</div>
                </div>
              `;
            }
          }

          return `
            <div class="eng-card">
              <div class="eng-card-header">
                <span class="cat-badge">🗣️ スピーキング #${idx + 1}</span>
                <span class="eng-hint-tag">${escapeHtml(item.situation)}</span>
              </div>
              <div class="speak-target-en">${escapeHtml(item.en)}</div>
              <div class="speak-target-ja">${escapeHtml(item.ja)}</div>
              <p class="speak-tip">💡 コツ: ${escapeHtml(item.tip)}</p>
              <div class="speak-actions">
                <button type="button" class="btn" data-speak-text="${escapeHtml(item.en)}">🔊 お手本</button>
                <button type="button" class="btn" data-speak-slow="${escapeHtml(item.en)}">🐢 ゆっくり</button>
                <button type="button" class="btn btn-primary" data-record-id="${escapeHtml(item.id)}" data-record-target="${escapeHtml(item.en)}">🎙️ 話して発音チェック</button>
                <button type="button" class="btn btn-small" data-self-speak-id="${escapeHtml(item.id)}" data-self-pass="1">⭕ 言えた</button>
              </div>
              ${resultHtml}
            </div>
          `;
        })
        .join("")}

      <div class="eng-card">
        <div class="eng-card-header">
          <div>
            <span class="cat-badge">✨ Gemini AI 英会話コーチ</span>
            <h3 class="eng-card-title">💬 自分の英語をAIに添削＆会話してもらう</h3>
          </div>
        </div>
        <p class="eng-subtext">今日のテーマ（${escapeHtml(engState.lesson.theme_ja)}）や言いたいことを英語で話すか入力すると、ネイティブ表現への添削＋英語での自然な返しをくれます。</p>
        <textarea id="engAiCoachInput" class="hub-textarea" rows="3" placeholder="例: Today I studied power electronics and I want to improve inverter efficiency.">${escapeHtml(engState.aiCoachInput)}</textarea>
        <div class="speak-actions">
          <button type="button" class="btn" id="engAiCoachMicBtn">🎙️ マイクで英語入力</button>
          <button type="button" class="btn btn-primary" id="engAiCoachSubmitBtn" ${engState.aiCoachLoading ? "disabled" : ""}>${engState.aiCoachLoading ? "✨ AIコーチ添削中…" : "✨ AIに添削＆返信してもらう"}</button>
        </div>
        ${
          engState.aiCoachResult
            ? `<div class="ai-brief-box" style="margin-top:10px;">
                <div class="ai-brief-head">
                  <strong>✨ AIコーチのフィードバック（スコア目安: ${escapeHtml(engState.aiCoachResult.score ?? "-")}点）</strong>
                </div>
                <p style="margin:6px 0; font-size:0.86rem;">👍 ${escapeHtml(engState.aiCoachResult.praise || "")}</p>
                <div class="story-outline-mini" style="margin:8px 0;">
                  <div class="eng-card-header" style="margin-bottom:4px;">
                    <strong>✅ より自然なネイティブ表現</strong>
                    <button type="button" class="mini-btn" data-speak-text="${escapeHtml(engState.aiCoachResult.naturalEn || "")}">🔊 聞く</button>
                  </div>
                  <div style="font-family:Inter,sans-serif; font-weight:700; font-size:0.95rem;">${escapeHtml(engState.aiCoachResult.naturalEn || "")}</div>
                  <div style="margin-top:4px; color:var(--text-secondary);">${escapeHtml(engState.aiCoachResult.explanationJa || "")}</div>
                </div>
                <div class="story-script-box">
                  <div class="eng-card-header" style="margin-bottom:4px;">
                    <strong>💬 AI講師からの返し（続けて答えてみよう！）</strong>
                    <button type="button" class="mini-btn" data-speak-text="${escapeHtml(engState.aiCoachResult.replyEn || "")}">🔊 聞く</button>
                  </div>
                  <div style="font-family:Inter,sans-serif; font-weight:700;">${escapeHtml(engState.aiCoachResult.replyEn || "")}</div>
                  <div style="margin-top:4px; font-size:0.82rem; color:var(--text-secondary);">${escapeHtml(engState.aiCoachResult.replyJa || "")}</div>
                </div>
              </div>`
            : ""
        }
      </div>
    `;
  }

  function renderReviewTab(container) {
    const today = localDateStr();
    const due = getDueItems(today);
    const future = getScheduledFutureItems(today);
    const mastered = getMasteredItems();

    // Group future items by nextTestDate
    const byDate = {};
    for (const it of future) {
      byDate[it.nextTestDate] = byDate[it.nextTestDate] || [];
      byDate[it.nextTestDate].push(it);
    }
    const scheduleListHtml = Object.keys(byDate).length
      ? Object.entries(byDate)
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([d, list]) => {
            const retries = list.filter((x) => (x.failCount || 0) > 0).length;
            return `
              <li class="schedule-item">
                <span>📅 <strong>${escapeHtml(d)}</strong></span>
                <span>${list.length}問予定${retries ? `（うち再テスト ${retries}問）` : ""}</span>
              </li>
            `;
          })
          .join("")
      : `<li class="schedule-item"><span>まだ予約されたテストはありません（今日の学習を完了すると7日後に自動予約されます）</span></li>`;

    const dueHtml = due.length
      ? due
          .map((item, idx) => {
            const fb = engState.testSessionFeedback[item.id];
            const retryTag =
              (item.failCount || 0) > 0
                ? `<span class="metric-badge">🔁 再テスト (${item.failCount}回ミス)</span>`
                : `<span class="meta-chip">学習日: ${escapeHtml(item.learnedDate || item.date)}</span>`;

            let interactionHtml = "";
            if (item.skill === "speaking") {
              const sRes = engState.speakingResults[`test-${item.id}`];
              interactionHtml = `
                <div class="speak-actions">
                  <button type="button" class="btn btn-primary" data-test-record-id="${escapeHtml(item.id)}" data-record-target="${escapeHtml(item.target_en)}">🎙️ 話して回答</button>
                  <button type="button" class="btn" data-speak-text="${escapeHtml(item.target_en)}">🔊 お手本を確認</button>
                  <button type="button" class="btn btn-small" data-test-grade-id="${escapeHtml(item.id)}" data-grade="pass">⭕ できた（習得）</button>
                  <button type="button" class="btn btn-small" data-test-grade-id="${escapeHtml(item.id)}" data-grade="fail">❌ できなかった（7日後再テスト）</button>
                </div>
                ${
                  sRes && !sRes.error
                    ? `<div class="quiz-feedback ${sRes.passed ? "ok" : "ng"}">
                        認識: "${escapeHtml(sRes.transcript)}"（一致率 ${sRes.score}%）
                       </div>`
                    : ""
                }
                <details class="translation-details"><summary>💡 正解の英語を見る</summary><p class="eng-translation">${escapeHtml(item.target_en)}</p></details>
              `;
            } else {
              const audioBtn = item.audio_en
                ? `<div class="listen-player-row">
                    <button type="button" class="btn btn-primary btn-small" data-speak-text="${escapeHtml(item.audio_en)}">🔊 問題音声を聞く</button>
                    <button type="button" class="btn btn-small" data-speak-slow="${escapeHtml(item.audio_en)}">🐢 ゆっくり</button>
                   </div>`
                : "";
              const choicesHtml = (item.choices || [])
                .map(
                  (ch, cIdx) =>
                    `<button type="button" class="quiz-choice" data-test-choice-id="${escapeHtml(item.id)}" data-choice-idx="${cIdx}">${escapeHtml(ch)}</button>`
                )
                .join("");
              interactionHtml = `${audioBtn}<div class="quiz-choices">${choicesHtml}</div>`;
            }

            return `
              <div class="eng-card review-card">
                <div class="eng-card-header">
                  <span class="cat-badge">${escapeHtml(item.skill_label || "復習")} #${idx + 1}</span>
                  ${retryTag}
                </div>
                ${item.context_en ? `<div class="review-context">${escapeHtml(item.context_en)}</div>` : ""}
                <p class="eng-quiz-q">${escapeHtml(item.prompt)}</p>
                ${interactionHtml}
                ${
                  fb
                    ? `<div class="quiz-feedback ${fb.passed ? "ok" : "ng"}">${escapeHtml(fb.message)}</div>`
                    : ""
                }
              </div>
            `;
          })
          .join("")
      : `
        <div class="eng-card empty-review-card">
          <div class="empty-emoji">✨</div>
          <h3>本日の7日後テストはありません！</h3>
          <p>
            今日の学習（読む・聞く・話す）を完了すると、7日後に自動でテストが出題されます。<br/>
            テストで<strong>できなかった問題はさらに7日後にもう一度テスト</strong>され、できるまでしっかり定着させます。
          </p>
          <button type="button" class="btn btn-primary" id="seedDemoReviewBtn">
            🧪 7日後テストを今すぐ体験する（7日前のサンプル問題を生成）
          </button>
        </div>
      `;

    container.innerHTML = `
      ${dueHtml}
      <div class="eng-card">
        <div class="eng-card-header">
          <h3 class="eng-card-title">📅 今後の7日後テスト・再テスト予定</h3>
          <div class="eng-audio-controls">
            <button type="button" class="btn btn-small" id="exportSrsBtn">💾 履歴バックアップ</button>
            <button type="button" class="btn btn-small" id="seedDemoReviewBtnSecondary">🧪 7日前テストを追加</button>
          </div>
        </div>
        <ul class="schedule-list">${scheduleListHtml}</ul>
        <p class="eng-subtext" style="margin-top:10px;">
          🏆 習得済み: <strong>${mastered.length}問</strong> ／ 学習完了日数: <strong>${engState.srs.completedDays.length}日</strong>
        </p>
      </div>
    `;
  }

  function bindEnglishEvents() {
    const els = getEls();
    if (!els.tabs || !els.panel) return;

    els.tabs.addEventListener("click", (e) => {
      const btn = e.target.closest(".eng-tab");
      if (!btn) return;
      engState.activeTab = btn.dataset.engTab || "reading";
      renderAllEnglish();
    });

    if (els.speedSelect) {
      els.speedSelect.addEventListener("change", (e) => {
        speechRate = parseFloat(e.target.value) || 1.0;
      });
    }

    const voiceSelect = document.getElementById("engVoiceSelect");
    if (voiceSelect) {
      populateVoiceSelect();
      voiceSelect.addEventListener("change", (e) => {
        selectedVoicePref = e.target.value;
        localStorage.setItem("daily_english_voice", selectedVoicePref);
        speakEnglish("Hello! This is your English voice.", 1.0);
      });
    }

    if (els.completeBtn) {
      els.completeBtn.addEventListener("click", completeTodayLesson);
    }

    els.panel.addEventListener("input", (e) => {
      if (e.target.id === "engAiCoachInput") {
        engState.aiCoachInput = e.target.value;
      }
    });

    els.panel.addEventListener("submit", async (e) => {
      if (e.target.id === "engAiCustomForm") {
        e.preventDefault();
        if (!window.DailyHubAI?.hasKey()) {
          window.TrendPulseToast?.("⚙️ AI設定で Gemini API キーを設定するとカスタムレッスンを作れます！");
          window.DailyHubAI?.openSettingsModal();
          return;
        }
        const topic = document.getElementById("engAiCustomTopicInput")?.value.trim();
        if (!topic) return;
        engState.aiCustomLoading = true;
        renderPanel();
        try {
          const customLesson = await window.DailyHubAI.generateCustomEnglishLessonWithAI({
            topic,
            editionDate: localDateStr(),
          });
          engState.lesson = customLesson;
          engState.readingQuizAnswered = null;
          engState.aiReadingExplain = null;
          engState.listeningAnswers = {};
          engState.speakingResults = {};
          renderAllEnglish();
          window.TrendPulseToast?.(`✨ 「${topic}」のAIオリジナルレッスンを作成しました！`);
        } catch (err) {
          window.TrendPulseToast?.(`AIレッスン生成エラー: ${err.message}`);
        } finally {
          engState.aiCustomLoading = false;
          renderPanel();
        }
      }
    });

    els.panel.addEventListener("click", (e) => {
      const topicPreset = e.target.closest("[data-ai-topic-preset]");
      if (topicPreset) {
        const inp = document.getElementById("engAiCustomTopicInput");
        if (inp) inp.value = topicPreset.dataset.aiTopicPreset;
        return;
      }

      if (e.target.closest("#engAiExplainBtn")) {
        if (!window.DailyHubAI?.hasKey()) {
          window.TrendPulseToast?.("⚙️ AI設定で Gemini API キーを設定すると文法解説が使えます！");
          window.DailyHubAI?.openSettingsModal();
          return;
        }
        engState.aiReadingLoading = true;
        renderPanel();
        window.DailyHubAI.explainEnglishReadingWithAI({
          title: engState.lesson.reading.title,
          passage: engState.lesson.reading.passage,
        })
          .then((res) => {
            engState.aiReadingExplain = res;
          })
          .catch((err) => {
            window.TrendPulseToast?.(`AI解説エラー: ${err.message}`);
          })
          .finally(() => {
            engState.aiReadingLoading = false;
            renderPanel();
          });
        return;
      }

      if (e.target.closest("#engAiCoachMicBtn")) {
        if (!SpeechRecognitionCtor) {
          window.TrendPulseToast?.("このブラウザは音声認識非対応です。テキスト欄に直接入力してください。");
          return;
        }
        const btn = document.getElementById("engAiCoachMicBtn");
        btn.disabled = true;
        btn.textContent = "🎙️ 聞き取り中…";
        startSpeakingCheck(
          "free speech",
          (transcript) => {
            engState.aiCoachInput = transcript;
            const ta = document.getElementById("engAiCoachInput");
            if (ta) ta.value = transcript;
          },
          (errMsg) => window.TrendPulseToast?.(errMsg),
          () => {
            btn.disabled = false;
            btn.textContent = "🎙️ マイクで英語入力";
          }
        );
        return;
      }

      if (e.target.closest("#engAiCoachSubmitBtn")) {
        if (!window.DailyHubAI?.hasKey()) {
          window.TrendPulseToast?.("⚙️ AI設定で Gemini API キーを設定するとAI英会話コーチが使えます！");
          window.DailyHubAI?.openSettingsModal();
          return;
        }
        const text = (engState.aiCoachInput || document.getElementById("engAiCoachInput")?.value || "").trim();
        if (!text) {
          window.TrendPulseToast?.("英語を話すか入力してから押してください");
          return;
        }
        engState.aiCoachInput = text;
        engState.aiCoachLoading = true;
        renderPanel();
        window.DailyHubAI.coachEnglishSpeakingWithAI({
          theme: engState.lesson?.theme_ja || "日常英会話",
          userSentence: text,
        })
          .then((res) => {
            engState.aiCoachResult = res;
          })
          .catch((err) => {
            window.TrendPulseToast?.(`AIコーチエラー: ${err.message}`);
          })
          .finally(() => {
            engState.aiCoachLoading = false;
            renderPanel();
          });
        return;
      }

      const speakBtn = e.target.closest("[data-speak-text]");
      if (speakBtn) {
        speakEnglish(speakBtn.dataset.speakText);
        return;
      }

      const slowBtn = e.target.closest("[data-speak-slow]");
      if (slowBtn) {
        speakEnglish(slowBtn.dataset.speakSlow, 0.75);
        return;
      }

      const readQuizBtn = e.target.closest("[data-read-quiz-idx]");
      if (readQuizBtn) {
        engState.readingQuizAnswered = Number(readQuizBtn.dataset.readQuizIdx);
        renderPanel();
        return;
      }

      const listenBtn = e.target.closest("[data-listen-id]");
      if (listenBtn) {
        engState.listeningAnswers[listenBtn.dataset.listenId] = Number(listenBtn.dataset.listenIdx);
        renderPanel();
        return;
      }

      const selfSpeakBtn = e.target.closest("[data-self-speak-id]");
      if (selfSpeakBtn) {
        engState.speakingResults[selfSpeakBtn.dataset.selfSpeakId] = {
          selfCheck: true,
          passed: selfSpeakBtn.dataset.selfPass === "1",
        };
        renderPanel();
        return;
      }

      const recBtn = e.target.closest("[data-record-id]");
      if (recBtn) {
        const id = recBtn.dataset.recordId;
        const target = recBtn.dataset.recordTarget;
        recBtn.disabled = true;
        recBtn.textContent = "🎙️ 聞き取り中… 英語で話してください";
        startSpeakingCheck(
          target,
          (transcript, evalRes) => {
            engState.speakingResults[id] = { transcript, ...evalRes };
            renderPanel();
          },
          (errMsg) => {
            engState.speakingResults[id] = { error: errMsg };
            renderPanel();
          },
          () => {
            recBtn.disabled = false;
            recBtn.textContent = "🎙️ 話して発音チェック";
          }
        );
        return;
      }

      // 7-day Review Test: multiple choice
      const testChoiceBtn = e.target.closest("[data-test-choice-id]");
      if (testChoiceBtn) {
        const id = testChoiceBtn.dataset.testChoiceId;
        const idx = Number(testChoiceBtn.dataset.choiceIdx);
        const item = engState.srs.items[id];
        if (!item) return;
        const passed = idx === item.answer_index;
        recordTestOutcome(id, passed);
        if (passed) {
          window.TrendPulseToast?.("⭕ 正解！習得済みに登録しました");
        } else {
          window.TrendPulseToast?.(`🔁 不正解：7日後（${item.nextTestDate}）にもう一度テストします！`);
        }
        return;
      }

      // 7-day Review Test: speaking mic
      const testRecBtn = e.target.closest("[data-test-record-id]");
      if (testRecBtn) {
        const id = testRecBtn.dataset.testRecordId;
        const target = testRecBtn.dataset.recordTarget;
        testRecBtn.disabled = true;
        testRecBtn.textContent = "🎙️ 聞き取り中…";
        startSpeakingCheck(
          target,
          (transcript, evalRes) => {
            engState.speakingResults[`test-${id}`] = { transcript, ...evalRes };
            recordTestOutcome(id, evalRes.passed);
            window.TrendPulseToast?.(
              evalRes.passed
                ? `⭕ 一致率 ${evalRes.score}% クリア！習得済みに登録しました`
                : `🔁 一致率 ${evalRes.score}%：7日後にもう一度テストします！`
            );
          },
          (errMsg) => {
            window.TrendPulseToast?.(errMsg);
          },
          () => {
            testRecBtn.disabled = false;
            testRecBtn.textContent = "🎙️ 話して回答";
          }
        );
        return;
      }

      // 7-day Review Test: manual pass/fail buttons
      const gradeBtn = e.target.closest("[data-test-grade-id]");
      if (gradeBtn) {
        const id = gradeBtn.dataset.testGradeId;
        const passed = gradeBtn.dataset.grade === "pass";
        recordTestOutcome(id, passed);
        const item = engState.srs.items[id];
        window.TrendPulseToast?.(
          passed
            ? "⭕ 習得済みに登録しました！"
            : `🔁 7日後（${item?.nextTestDate}）にもう一度テストします！`
        );
        return;
      }

      if (e.target.closest("#seedDemoReviewBtn") || e.target.closest("#seedDemoReviewBtnSecondary")) {
        seedSevenDayDemoReview();
        return;
      }

      if (e.target.closest("#exportSrsBtn")) {
        const blob = new Blob([JSON.stringify(engState.srs, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `daily-english-backup-${localDateStr()}.json`;
        a.click();
        URL.revokeObjectURL(url);
        window.TrendPulseToast?.("学習履歴と7日後テスト予定をJSONで保存しました");
      }
    });
  }

  window.DailyEnglishApp = {
    init: () => {
      if ("speechSynthesis" in window) {
        loadNativeBrowserEnglishVoices();
        window.speechSynthesis.onvoiceschanged = loadNativeBrowserEnglishVoices;
      }
      bindEnglishEvents();
      loadTodayEnglish();
    },
    reload: loadTodayEnglish,
    updatePortalSummary: updatePortalEnglishSummary,
  };
})();
