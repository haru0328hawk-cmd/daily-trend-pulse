(() => {
  "use strict";

  const STORAGE_GEMINI_KEY = "daily_hub_gemini_key_v1";
  const STORAGE_GEMINI_MODEL = "daily_hub_gemini_model_v1";
  const DEFAULT_MODEL = "gemini-3.8-flash";

  function getApiKey() {
    try {
      return (localStorage.getItem(STORAGE_GEMINI_KEY) || "").trim();
    } catch {
      return "";
    }
  }

  function setApiKey(key) {
    try {
      const clean = (key || "").trim();
      if (clean) localStorage.setItem(STORAGE_GEMINI_KEY, clean);
      else localStorage.removeItem(STORAGE_GEMINI_KEY);
    } catch {
      // ignore
    }
  }

  function getModel() {
    try {
      const saved = (localStorage.getItem(STORAGE_GEMINI_MODEL) || "").trim();
      if (!saved || /gemini-2\.0|gemini-1\./i.test(saved)) return DEFAULT_MODEL;
      return saved;
    } catch {
      return DEFAULT_MODEL;
    }
  }

  function setModel(model) {
    try {
      localStorage.setItem(STORAGE_GEMINI_MODEL, (model || DEFAULT_MODEL).trim());
    } catch {
      // ignore
    }
  }

  async function discoverAvailableFlashModels(apiKey) {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`
      );
      if (!resp.ok) return [];
      const data = await resp.json();
      const models = (data.models || [])
        .filter(
          (m) =>
            Array.isArray(m.supportedGenerationMethods) &&
            m.supportedGenerationMethods.includes("generateContent") &&
            /gemini/i.test(m.name || "")
        )
        .map((m) => (m.name || "").replace(/^models\//, ""));
      // Prefer newest flash models first, excluding retired 1.x/2.0 models
      const flash = models
        .filter(
          (n) =>
            /flash/i.test(n) &&
            !/image|audio|tts|live|embedding|gemini-1\.|gemini-2\.0/i.test(n)
        )
        .sort()
        .reverse();
      return flash.length ? flash : models.filter((n) => !/gemini-1\.|gemini-2\.0/i.test(n)).slice(0, 5);
    } catch {
      return [];
    }
  }

  async function callGemini(prompt, { expectJson = false, maxOutputTokens = 750 } = {}) {
    const apiKey = getApiKey();
    if (!apiKey) {
      throw new Error("NO_API_KEY");
    }

    const primaryModel = getModel();
    const initialCandidates = Array.from(
      new Set(
        [primaryModel, "gemini-3.8-flash", "gemini-2.5-flash"].filter(
          (m) => m && !/gemini-2\.0|gemini-1\./i.test(m)
        )
      )
    );
    let lastError = null;

    const invokeOnce = async (model, disableThinking) => {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const generationConfig = {
        temperature: 0.7,
        maxOutputTokens,
        ...(expectJson ? { responseMimeType: "application/json" } : {}),
        ...(disableThinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
      };

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      try {
        const resp = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig,
          }),
          signal: controller.signal,
        });
        const data = await resp.json();
        return { ok: resp.ok, status: resp.status, data };
      } finally {
        clearTimeout(timer);
      }
    };

    const tryModels = async (modelList) => {
      for (const model of modelList) {
        try {
          // Try fast low-latency mode (thinkingBudget: 0) first
          let res = await invokeOnce(model, true);
          // If this specific model doesn't allow thinkingBudget: 0, retry same model with default config
          if (
            !res.ok &&
            res.status === 400 &&
            /thinking/i.test(res.data?.error?.message || "")
          ) {
            res = await invokeOnce(model, false);
          }

          if (!res.ok) {
            const msg = res.data?.error?.message || `HTTP ${res.status}`;
            if (
              (res.status === 400 || res.status === 401 || res.status === 403) &&
              /api key|permission/i.test(msg)
            ) {
              throw new Error(`APIキーエラー: ${msg}`);
            }
            lastError = new Error(`[${model}] ${msg}`);
            continue;
          }

          const text =
            res.data?.candidates?.[0]?.content?.parts
              ?.map((p) => p.text || "")
              .join("")
              .trim() || "";
          if (!text) {
            lastError = new Error(`[${model}] AIからの応答が空でした`);
            continue;
          }
          if (model !== getModel()) {
            setModel(model);
          }
          return text;
        } catch (err) {
          if (String(err.message || "").startsWith("APIキーエラー")) throw err;
          lastError = err.name === "AbortError" ? new Error(`[${model}] タイムアウトしました`) : err;
        }
      }
      return null;
    };

    const firstRes = await tryModels(initialCandidates);
    if (firstRes !== null) return firstRes;

    const discovered = (await discoverAvailableFlashModels(apiKey)).filter(
      (m) => !initialCandidates.includes(m)
    );
    if (discovered.length) {
      const secondRes = await tryModels(discovered.slice(0, 3));
      if (secondRes !== null) return secondRes;
    }

    throw lastError || new Error("Gemini API 呼び出しに失敗しました");
  }

  function buildStoryPromptText({ title, body, audience, style = "standard" }) {
    const styleDesc =
      style === "punchy"
        ? "テンポ重視でオチを強く効かせ、聞き手が思わず笑ってしまう構成"
        : style === "short"
        ? "15秒ほどでサクッと話せる超コンパクトな構成"
        : "情景が浮かんで自然に盛り上がる、聞きやすく親しみやすい構成";

    return `あなたは話し方・トーク構成のプロ（放送作家兼コミュニケーションコーチ）です。
ユーザーがメモした「面白かった出来事・人に話したいネタ」をもとに、実際に口頭で話してウケやすく・伝わりやすい構成とトーク台本を日本語で作ってください。

【元のメモ】
- タイトル: ${title || "（なし）"}
- 内容メモ: ${body || "（なし）"}
- 話す相手・場面: ${audience || "友達・知人との雑談"}
- 希望テイスト: ${styleDesc}

【出力ルール】
必ず以下のJSON形式のみで出力してください（Markdownのコードブロックや前置き不要）：
{
  "hook": "① つかみ（聞き手が『え、なに？』と興味を持つ最初の一言）",
  "middle": "② 展開（情景や意外性が伝わる簡潔な流れ）",
  "punchline": "③ オチ・ひとことまとめ（笑いや共感が生まれる決め台詞）",
  "casual": "友達や飲み会でそのまま声に出して自然なカジュアル話し言葉の台本（120〜220文字程度、最後に相手へ軽く振る一言も歓迎）",
  "polite": "先輩・初対面・面接の雑談でも好印象に話せる丁寧語バージョンの台本（120〜220文字程度）",
  "deliveryTip": "話すときのコツ（間の取り方・表情・強調する単語など1〜2文）"
}`;
  }

  async function polishStory({ title, body, audience, style = "standard" }) {
    const prompt = buildStoryPromptText({ title, body, audience, style });
    const raw = await callGemini(prompt, { expectJson: true });
    const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
    const parsed = JSON.parse(cleaned);
    return {
      outline: {
        hook: parsed.hook || "",
        middle: parsed.middle || "",
        punchline: parsed.punchline || "",
      },
      casual: parsed.casual || "",
      polite: parsed.polite || "",
      deliveryTip: parsed.deliveryTip || "",
      generatedByAI: true,
      style,
    };
  }

  async function polishInterviewAnswer({ company, industry, role, question, inputs, currentDraft }) {
    const inputSummary = Object.entries(inputs || {})
      .filter(([, v]) => v && v.trim())
      .map(([k, v]) => `- ${k}: ${v}`)
      .join("\n");

    const prompt = `あなたは理系・博士課程の技術職就活に精通したキャリアアドバイザーです。
以下の面接質問に対するユーザーのメモ・下書きをもとに、実際に面接官へ口頭で話して説得力があり自然な日本語の回答案（300〜420文字、話す目安約1分〜1分20秒）に整えてください。

【対象企業】${company}（業界: ${industry} / 職種: ${role}）
【面接質問】${question}
【ユーザーの入力メモ】
${inputSummary || "（なし）"}
【現在の下書き】
${currentDraft || "（なし）"}

【条件】
- 結論ファースト（PREP法／STAR法）で論理的かつ人間味のある話し言葉にする
- 博士技術職としての専門性・課題解決力・再現性が自然に伝わる表現にする
- 事実を勝手に捏造せず、ユーザーのメモ内容を最大限に活かす
- 回答案の本文のみをそのまま出力する（前置き・解説は不要）`;

    return callGemini(prompt, { expectJson: false });
  }

  // --- News & Trends AI ---
  async function summarizeArticleWithAI({ title, summary, source, category, region, bullets = [] }) {
    const prompt = `あなたはテクノロジー・経済・最新トレンドに詳しいニュース解説アナリストです。
以下の記事・トレンド情報をもとに、忙しい読者が30秒で本質を理解できる日本語の深掘り解説をJSONのみで出力してください。

【対象記事】
- タイトル: ${title || ""}
- 出典: ${source || ""} / カテゴリ: ${category || ""} / 地域: ${region || ""}
- 概要・抜粋: ${summary || ""}
- 既存ポイント: ${(bullets || []).join(" / ")}

【出力ルール（JSONのみ・コードブロック不要）】
{
  "overview": "ひとことで言うと何か（英語記事の場合は自然な日本語で1〜2文）",
  "bullets": [
    "ポイント1（何が起きたか・核心）",
    "ポイント2（背景や技術・ビジネス的な意味）",
    "ポイント3（今後の展開や影響）"
  ],
  "angle": "エンジニア・研究・就活・雑談の視点で押さえておきたい注目ポイント（1〜2文）"
}`;
    const raw = await callGemini(prompt, { expectJson: true });
    const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
    const parsed = JSON.parse(cleaned);
    return {
      overview: parsed.overview || "",
      bullets: Array.isArray(parsed.bullets) ? parsed.bullets : [],
      angle: parsed.angle || "",
    };
  }

  async function briefTodayTrendsWithAI({ regionLabel, categoryLabel, editionDate, trends = [], articles = [] }) {
    const trendLines = trends
      .slice(0, 10)
      .map((t, i) => `${i + 1}. ${t.keyword} (${t.traffic || ""}) - ${t.headline || ""}`)
      .join("\n");
    const artLines = articles
      .slice(0, 14)
      .map((a, i) => `${i + 1}. [${a.source}] ${a.title}`)
      .join("\n");

    const prompt = `あなたはニュースキュレーターです。${editionDate} の「${regionLabel} / ${categoryLabel}」の最新トレンドと記事見出しから、30秒で全体像がわかる日本語ブリーフィングをJSONのみで作成してください。

【急上昇トレンド】
${trendLines || "（なし）"}

【主要記事見出し】
${artLines || "（なし）"}

【出力ルール（JSONのみ・コードブロック不要）】
{
  "headline": "今日を一言で表すキャッチコピー（30文字以内）",
  "topTopics": [
    "主要トピック1（2行以内でわかりやすく）",
    "主要トピック2（2行以内でわかりやすく）",
    "主要トピック3（2行以内でわかりやすく）"
  ],
  "talkTip": "今日、研究室や友人・面接の雑談で使えそうなひとこと話題（1〜2文）"
}`;
    const raw = await callGemini(prompt, { expectJson: true });
    const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
    return JSON.parse(cleaned);
  }

  // --- English Study AI ---
  async function explainEnglishReadingWithAI({ title, passage }) {
    const prompt = `あなたはわかりやすい英語講師です。以下の英文記事について、中級者（B1〜B2）が「なるほど！」と納得できる文法構造・重要イディオム・ネイティブ特有のニュアンス解説を日本語で作成してください。

【タイトル】${title}
【英文】
${passage}

【出力ルール（JSONのみ・コードブロック不要）】
{
  "summary": "文章のトーン・構成のひとこと解説",
  "points": [
    "文法・表現ポイント1（英文中の該当フレーズを引用して日本語で解説）",
    "文法・表現ポイント2",
    "文法・表現ポイント3"
  ],
  "studyTip": "音読・シャドーイングで意識すると一気に上手くなるコツ（1〜2文）"
}`;
    const raw = await callGemini(prompt, { expectJson: true });
    const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
    return JSON.parse(cleaned);
  }

  async function coachEnglishSpeakingWithAI({ theme, userSentence }) {
    const prompt = `あなたは親しみやすく的確なネイティブ英会話コーチです。
ユーザーが「${theme}」の練習として話した（または書いた）英語を添削し、自然な表現と会話の返しをJSONのみで返してください。

【ユーザーの英語】
${userSentence}

【出力ルール（JSONのみ・コードブロック不要）】
{
  "score": 85,
  "praise": "良かった点（日本語で1文）",
  "naturalEn": "ネイティブならこう言う自然な英語表現（1〜2文）",
  "explanationJa": "文法・語彙・ニュアンスの改善ポイント（日本語でわかりやすく2〜3文）",
  "replyEn": "英会話の相手としての自然なリアクション＋続けて話したくなる英語の質問（1〜2文）",
  "replyJa": "replyEn の日本語訳"
}`;
    const raw = await callGemini(prompt, { expectJson: true });
    const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
    return JSON.parse(cleaned);
  }

  async function generateCustomEnglishLessonWithAI({ topic, editionDate }) {
    const prompt = `あなたは実用英語・技術英語の教材作成者です。
テーマ「${topic}」で、今日1日で楽しく「読む・聞く・話す」を練習できる英語レッスンをJSONのみで作成してください。

【出力ルール（JSONのみ・コードブロック不要）】
{
  "theme_ja": "${topic}（AIカスタムレッスン）",
  "theme_en": "Custom English Lesson",
  "level": "B1-B2 / AIカスタム",
  "reading": {
    "title": "英語タイトル",
    "passage": "4文程度の自然で実用的な英語パッセージ",
    "translation_ja": "自然な日本語訳",
    "vocab": [
      {"word": "単語1", "phonetic": "/.../", "ja": "日本語意味", "example": "英語例文"},
      {"word": "単語2", "phonetic": "/.../", "ja": "日本語意味", "example": "英語例文"},
      {"word": "単語3", "phonetic": "/.../", "ja": "日本語意味", "example": "英語例文"},
      {"word": "単語4", "phonetic": "/.../", "ja": "日本語意味", "example": "英語例文"}
    ],
    "quiz": {
      "question": "本文に関する日本語の4択問題",
      "choices": ["選択肢1", "選択肢2", "選択肢3", "選択肢4"],
      "answer_index": 0,
      "explanation": "日本語の解説"
    }
  },
  "listening": [
    {"en": "自然な英語の1文", "ja": "日本語訳", "hint": "重要表現のヒント", "choices": ["日本語選択肢1", "日本語選択肢2", "日本語選択肢3", "日本語選択肢4"], "answer_index": 0},
    {"en": "自然な英語の1文（2問目）", "ja": "日本語訳", "hint": "重要表現のヒント", "choices": ["日本語選択肢1", "日本語選択肢2", "日本語選択肢3", "日本語選択肢4"], "answer_index": 1}
  ],
  "speaking": [
    {"en": "声に出して練習したい実践フレーズ1", "ja": "日本語訳", "situation": "使う場面", "tip": "発音・リズムのコツ"},
    {"en": "声に出して練習したい実践フレーズ2", "ja": "日本語訳", "situation": "使う場面", "tip": "発音・リズムのコツ"}
  ]
}`;
    const raw = await callGemini(prompt, { expectJson: true, maxOutputTokens: 1600 });
    const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
    const tpl = JSON.parse(cleaned);
    const idPrefix = `${editionDate}-ai-${Date.now().toString(36).slice(-4)}`;
    const vocab = tpl.reading?.vocab || [];
    const testItems = [
      {
        id: `${idPrefix}-read-1`,
        date: editionDate,
        skill: "reading",
        skill_label: "📖 読む",
        prompt: tpl.reading.quiz.question,
        context_en: tpl.reading.title,
        choices: tpl.reading.quiz.choices,
        answer_index: tpl.reading.quiz.answer_index,
        answer_text: tpl.reading.quiz.choices[tpl.reading.quiz.answer_index] || "",
        explanation: tpl.reading.quiz.explanation,
      },
      ...(vocab.length >= 4
        ? [
            {
              id: `${idPrefix}-read-2`,
              date: editionDate,
              skill: "reading",
              skill_label: "📖 語彙",
              prompt: `英単語「${vocab[0].word}」の意味として正しいものは？`,
              context_en: vocab[0].example,
              choices: vocab.slice(0, 4).map((v) => v.ja),
              answer_index: 0,
              answer_text: vocab[0].ja,
              explanation: `${vocab[0].word} = ${vocab[0].ja}`,
            },
          ]
        : []),
      ...(tpl.listening || []).slice(0, 2).map((l, i) => ({
        id: `${idPrefix}-listen-${i + 1}`,
        date: editionDate,
        skill: "listening",
        skill_label: "🎧 聞く",
        audio_en: l.en,
        prompt: "音声を聞いて、内容に最も合う日本語を選んでください。",
        choices: l.choices,
        answer_index: l.answer_index,
        answer_text: l.ja,
        explanation: `英文: ${l.en}（${l.ja}）`,
      })),
      ...(tpl.speaking || []).slice(0, 2).map((s, i) => ({
        id: `${idPrefix}-speak-${i + 1}`,
        date: editionDate,
        skill: "speaking",
        skill_label: "🗣️ 話す",
        prompt: `次の日本語を英語で声に出して言ってみましょう：「${s.ja}」`,
        target_en: s.en,
        answer_text: s.en,
        tip: s.tip,
        explanation: `お手本: ${s.en}`,
      })),
    ];

    return {
      edition_date: editionDate,
      theme_ja: tpl.theme_ja || `${topic}（AIカスタム）`,
      theme_en: tpl.theme_en || topic,
      level: tpl.level || "AIカスタム",
      reading: tpl.reading,
      listening: (tpl.listening || []).map((l, i) => ({ ...l, id: `${idPrefix}-listen-${i + 1}` })),
      speaking: (tpl.speaking || []).map((s, i) => ({ ...s, id: `${idPrefix}-speak-${i + 1}` })),
      news_reading_bonus: [],
      test_items: testItems,
      isCustomAI: true,
    };
  }

  // --- AI Settings Modal ---
  function updateAiStatusBadges() {
    const hasKey = Boolean(getApiKey());
    document.querySelectorAll(".ai-status-pill").forEach((el) => {
      el.textContent = hasKey ? "✨ Gemini AI 接続済" : "⚙️ AI設定 (未設定)";
      el.classList.toggle("ai-ready", hasKey);
    });
  }

  function openSettingsModal() {
    const modal = document.getElementById("aiSettingsModal");
    const keyInput = document.getElementById("aiKeyInput");
    const modelSelect = document.getElementById("aiModelSelect");
    const statusMsg = document.getElementById("aiTestStatus");
    if (!modal) return;
    if (keyInput) keyInput.value = getApiKey();
    if (modelSelect) modelSelect.value = getModel();
    if (statusMsg) statusMsg.textContent = getApiKey() ? "現在 API キーが保存されています（この端末のみ）" : "";
    modal.classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }

  function closeSettingsModal() {
    const modal = document.getElementById("aiSettingsModal");
    if (modal) modal.classList.add("hidden");
    document.body.style.overflow = "";
  }

  function bindAiSettingsEvents() {
    document.addEventListener("click", (e) => {
      if (e.target.closest("[data-open-ai-settings]")) {
        openSettingsModal();
      }
    });

    document.getElementById("aiModalCloseBtn")?.addEventListener("click", closeSettingsModal);
    document.getElementById("aiSettingsModal")?.addEventListener("click", (e) => {
      if (e.target.id === "aiSettingsModal") closeSettingsModal();
    });

    document.getElementById("aiSaveKeyBtn")?.addEventListener("click", async () => {
      const keyInput = document.getElementById("aiKeyInput");
      const modelSelect = document.getElementById("aiModelSelect");
      const statusMsg = document.getElementById("aiTestStatus");
      const saveBtn = document.getElementById("aiSaveKeyBtn");
      const key = (keyInput?.value || "").trim();
      const model = modelSelect?.value || DEFAULT_MODEL;

      if (!key) {
        if (statusMsg) statusMsg.textContent = "APIキーを入力してください";
        return;
      }

      setApiKey(key);
      setModel(model);
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = "接続テスト中…";
      }
      if (statusMsg) statusMsg.textContent = "Gemini API への接続を確認しています…";

      try {
        await callGemini("OKとだけ返答してください。", { expectJson: false });
        updateAiStatusBadges();
        if (statusMsg) statusMsg.textContent = "✅ 接続成功！この端末に保存しました（外出先スマホでも動作します）";
        window.TrendPulseToast?.("✨ Gemini AI の設定が完了しました！");
        setTimeout(closeSettingsModal, 900);
      } catch (err) {
        if (statusMsg) statusMsg.textContent = `❌ 接続に失敗しました: ${err.message}`;
      } finally {
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.textContent = "テストして保存";
        }
      }
    });

    document.getElementById("aiClearKeyBtn")?.addEventListener("click", () => {
      setApiKey("");
      const keyInput = document.getElementById("aiKeyInput");
      const statusMsg = document.getElementById("aiTestStatus");
      if (keyInput) keyInput.value = "";
      if (statusMsg) statusMsg.textContent = "APIキーを削除しました";
      updateAiStatusBadges();
      window.TrendPulseToast?.("APIキーを削除しました");
    });

    updateAiStatusBadges();
  }

  window.DailyHubAI = {
    init: bindAiSettingsEvents,
    hasKey: () => Boolean(getApiKey()),
    openSettingsModal,
    polishStory,
    polishInterviewAnswer,
    summarizeArticleWithAI,
    briefTodayTrendsWithAI,
    explainEnglishReadingWithAI,
    coachEnglishSpeakingWithAI,
    generateCustomEnglishLessonWithAI,
    buildStoryPromptText,
  };
})();
