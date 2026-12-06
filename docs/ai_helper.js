(() => {
  "use strict";

  const STORAGE_GEMINI_KEY = "daily_hub_gemini_key_v1";
  const STORAGE_GEMINI_MODEL = "daily_hub_gemini_model_v1";
  const DEFAULT_MODEL = "gemini-2.5-flash-lite";

  const EXCLUDE_MODEL_RE =
    /image|audio|tts|live|embedding|aqa|bisociat|omni|robotics|computer-use|learnlm|veo|imagen|gemini-1\.|gemini-2\.0/i;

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
      if (!saved || EXCLUDE_MODEL_RE.test(saved)) return DEFAULT_MODEL;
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

  function formatFriendlyAiError(rawMsg) {
    const s = String(rawMsg || "");
    if (/api key|permission|invalid_argument.*key/i.test(s)) {
      return "APIキーが無効です。「⚙️ AI設定」でキーを確認してください。";
    }
    if (/quota|rate-limit|limit:\s*0|429/i.test(s)) {
      return "このAPIキーの無料枠上限に達しているか、無料枠対象外モデルでした。「⚙️ AI設定」で「テストして保存」を押すと無料枠で使えるモデルを自動検出します。";
    }
    return s.length > 140 ? s.slice(0, 140) + "…" : s;
  }

  async function discoverFreeTierFriendlyModels(apiKey) {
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
            m.supportedGenerationMethods.includes("generateContent")
        )
        .map((m) => (m.name || "").replace(/^models\//, ""))
        .filter((n) => n && !EXCLUDE_MODEL_RE.test(n));

      const score = (n) => {
        const l = n.toLowerCase();
        if (l === "gemini-2.5-flash-lite") return 1;
        if (l === "gemini-flash-lite-latest") return 2;
        if (/flash-lite/.test(l)) return 3;
        if (l === "gemini-2.5-flash") return 4;
        if (l === "gemini-flash-latest") return 5;
        if (/gemini-3.*flash/.test(l)) return 6;
        if (/flash/.test(l)) return 7;
        if (/gemma-3-27b|gemma-3-12b/.test(l)) return 8;
        if (/gemma/.test(l)) return 9;
        return 20;
      };
      return models.sort((a, b) => score(a) - score(b));
    } catch {
      return [];
    }
  }

  async function invokeGeminiSingle(
    apiKey,
    model,
    prompt,
    { expectJson = false, maxOutputTokens = 750, timeoutMs = 20000 } = {}
  ) {
    const isGemma = /^gemma/i.test(model);
    const runFetch = async (disableThinking) => {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const generationConfig = {
        temperature: 0.7,
        maxOutputTokens,
        ...(expectJson && !isGemma ? { responseMimeType: "application/json" } : {}),
        ...(disableThinking && !isGemma ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
      };

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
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

    let res = await runFetch(true);
    if (!res.ok && res.status === 400 && /thinking|response_mime|json/i.test(res.data?.error?.message || "")) {
      res = await runFetch(false);
    }
    if (!res.ok) {
      const msg = res.data?.error?.message || `HTTP ${res.status}`;
      const err = new Error(`[${model}] ${msg}`);
      err.status = res.status;
      err.isKeyError = (res.status === 400 || res.status === 401 || res.status === 403) && /api key|permission/i.test(msg);
      throw err;
    }
    const text =
      res.data?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || "")
        .join("")
        .trim() || "";
    if (!text) throw new Error(`[${model}] 空の応答でした`);
    return { model, text };
  }

  async function findFastWorkingModel(apiKey) {
    const discovered = await discoverFreeTierFriendlyModels(apiKey);
    const pool = Array.from(
      new Set([
        ...discovered.slice(0, 6),
        "gemini-2.5-flash-lite",
        "gemini-flash-lite-latest",
        "gemini-2.5-flash",
        "gemini-3.8-flash",
        "gemma-3-27b-it",
      ])
    ).slice(0, 8);

    // Race all candidates in parallel -> picks the fastest Free-Tier-working model in ~1-2s!
    try {
      const winner = await Promise.any(
        pool.map((m) => invokeGeminiSingle(apiKey, m, "Reply with OK only.", { maxOutputTokens: 16 }))
      );
      setModel(winner.model);
      return { model: winner.model, available: discovered };
    } catch (aggErr) {
      const first = aggErr?.errors?.[0] || aggErr;
      throw new Error(formatFriendlyAiError(first?.message || "利用可能な無料モデルが見つかりませんでした"));
    }
  }

  async function callGemini(prompt, { expectJson = false, maxOutputTokens = 750, timeoutMs = 22000 } = {}) {
    const apiKey = getApiKey();
    if (!apiKey) {
      throw new Error("NO_API_KEY");
    }

    const currentModel = getModel();
    try {
      const res = await invokeGeminiSingle(apiKey, currentModel, prompt, {
        expectJson,
        maxOutputTokens,
        timeoutMs,
      });
      return res.text;
    } catch (primaryErr) {
      if (primaryErr.isKeyError) {
        throw new Error(formatFriendlyAiError(primaryErr.message));
      }
      try {
        const found = await findFastWorkingModel(apiKey);
        const retry = await invokeGeminiSingle(apiKey, found.model, prompt, {
          expectJson,
          maxOutputTokens,
          timeoutMs,
        });
        return retry.text;
      } catch (fallbackErr) {
        throw new Error(formatFriendlyAiError(fallbackErr.message || primaryErr.message));
      }
    }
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

  function parseJsonLoose(raw) {
    const cleaned = String(raw || "")
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    try {
      return JSON.parse(cleaned);
    } catch {
      const start = cleaned.indexOf("{");
      const end = cleaned.lastIndexOf("}");
      if (start >= 0 && end > start) {
        return JSON.parse(cleaned.slice(start, end + 1));
      }
      throw new Error("AI応答のJSON解析に失敗しました");
    }
  }

  async function polishStory({ title, body, audience, style = "standard" }) {
    const prompt = buildStoryPromptText({ title, body, audience, style });
    const raw = await callGemini(prompt, { expectJson: true });
    const parsed = parseJsonLoose(raw);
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

  async function generateCompanyInterviewQuestionsWithAI({
    company,
    industry = "",
    role = "",
    stage = "balanced",
    companyInfo = "",
    focusMemo = "",
    existingQuestions = [],
    count = 5,
  }) {
    const stageLabels = {
      balanced: "一次〜最終まで網羅（企業独自事業・技術専門・博士キャリア・志望度・カルチャーのバランス構成）",
      intern: "インターンシップ選考（参加目的・テーマ適性・協働姿勢・短期間でのアウトプット重視）",
      technical: "一次・技術面接（博士研究の深掘り・事業との接点・実務課題への応用力・技術トレンド重視）",
      final: "最終・役員面接（他社比較・中長期キャリア・配属や転勤への柔軟性・入社覚悟・博士としての価値重視）",
    };
    const stageDesc = stageLabels[stage] || stageLabels.balanced;
    const avoidList = (existingQuestions || []).slice(0, 15).map((q) => `- ${q}`).join("\n");

    const prompt = `あなたは日本の大手メーカー・重電・半導体・自動車・IT等の理系・博士課程（技術職／研究開発職）採用に精通した超一流の面接官兼キャリアコーチです。
対象企業「${company}」の事業内容・競合環境・技術戦略・社風・登録済み情報を踏まえ、ありきたりな一般質問ではなく**「${company}の面接だからこそ実際に飛んでくる独自の鋭い想定質問」**を${count}問作成し、それぞれに対する**実践的な対策案・NGポイント・想定深掘り質問・模範回答例・ユーザー入力用ガイド**をすべてJSONで出力してください。

【対象企業】
- 企業名: ${company}
- 業界: ${industry || "（未指定）"}
- 志望職種: ${role || "研究開発・設計開発・技術職"}
- 想定選考フェーズ: ${stageDesc}
- ユーザーが登録・リサーチ済みの企業情報:
${companyInfo || "（特記事項なし。企業の公開事業・強み・競合関係から的確に推測してください）"}
- ユーザーの専門・重視ポイントメモ:
${focusMemo || "博士課程・技術職志望（専門性と事業実装の両面をアピールしたい）"}

【重複を避ける既存の質問】
${avoidList || "（なし）"}

【出力ルール】
必ず以下のJSON形式のみで出力してください（Markdownコードブロックや前置き不要）：
{
  "companyTips": "${company}の面接全体を突破するための最重要ポイント（2〜3文。社風・重視される価値観・盛り込むと刺さるキーワードなど）",
  "questions": [
    {
      "category": "AI独自・事業" または "AI独自・技術" または "AI独自・博士" または "AI独自・志望度" または "AI独自・カルチャー",
      "question": "${company}ならではの具体的・独自性の高い面接質問（1〜2文）",
      "aim": "面接官がこの質問で本当に見抜きたい意図（1〜2文）",
      "strategy": "具体的な対策案：どういう論理構成で、${company}のどんな事業・強み・価値観と結びつけて話すと高評価になるか（3〜4文で具体的に）",
      "ngPoints": "この質問で落ちやすいNG回答・避けるべき落とし穴（1〜2文）",
      "followUps": [
        "回答後に高確率で飛んでくる鋭い深掘り質問1",
        "回答後に高確率で飛んでくる鋭い深掘り質問2"
      ],
      "example": "そのまま口頭で話せる高評価の参考回答案（220〜340文字・自然な話し言葉）",
      "prompts": [
        { "key": "p1", "label": "① 結論・自分の考え（質問の核心）", "placeholder": "この質問に一言で答えるなら？" },
        { "key": "p2", "label": "② ${company}の事業・特徴との接点", "placeholder": "どの事業・製品・技術・社風に紐づけるか" },
        { "key": "p3", "label": "③ 自分の研究・経験からの根拠", "placeholder": "説得力を裏付ける自分の具体的な経験や強み" }
      ]
    }
  ]
}
※ questions は必ず ${count} 件生成し、すべて具体的かつ実践的な日本語にしてください。`;

    const raw = await callGemini(prompt, {
      expectJson: true,
      maxOutputTokens: 4200,
      timeoutMs: 38000,
    });
    const parsed = parseJsonLoose(raw);
    const items = Array.isArray(parsed.questions) ? parsed.questions : [];
    if (!items.length) {
      throw new Error("想定質問の生成結果が空でした。もう一度お試しください。");
    }
    return {
      companyTips: String(parsed.companyTips || "").trim(),
      questions: items.map((q, idx) => ({
        category: String(q.category || "AI独自").trim(),
        question: String(q.question || "").trim(),
        aim: String(q.aim || "").trim(),
        strategy: String(q.strategy || "").trim(),
        ngPoints: String(q.ngPoints || "").trim(),
        followUps: Array.isArray(q.followUps)
          ? q.followUps.map((f) => String(f || "").trim()).filter(Boolean).slice(0, 3)
          : [],
        example: String(q.example || "").trim(),
        prompts:
          Array.isArray(q.prompts) && q.prompts.length >= 2
            ? q.prompts.slice(0, 4).map((p, pi) => ({
                key: String(p.key || `p${pi + 1}`),
                label: String(p.label || `項目${pi + 1}`).trim(),
                placeholder: String(p.placeholder || "メモを入力…").trim(),
              }))
            : [
                { key: "p1", label: "① 結論（一番伝えたいこと）", placeholder: "まず一言で答えるなら？" },
                { key: "p2", label: `② ${company}との接点・根拠`, placeholder: "事業や技術との繋がり" },
                { key: "p3", label: "③ 自分の経験・今後の活かし方", placeholder: "具体的な研究・経験の裏付け" },
              ],
        order: idx,
      })).filter((q) => q.question),
    };
  }

  async function generateInterviewStrategyWithAI({
    company,
    industry = "",
    role = "",
    question,
    companyInfo = "",
    focusMemo = "",
  }) {
    const prompt = `あなたは理系・博士課程の技術職就活に精通した面接対策コーチです。
対象企業「${company}」（業界: ${industry || "未指定"} / 職種: ${role || "技術職"}）の面接で以下の質問をされた場合の、企業特化の対策案・NGポイント・想定深掘り質問・参考回答案をJSONで作成してください。

【面接質問】
${question}

【登録済みの企業情報】
${companyInfo || "（特記事項なし）"}

【ユーザーの専門・重視メモ】
${focusMemo || "博士課程・技術職志望"}

【出力ルール】
必ず以下のJSON形式のみで出力してください（Markdownコードブロック不要）：
{
  "aim": "${company}の面接官がこの質問で見ている本質的な評価ポイント（1〜2文）",
  "strategy": "高評価を取るための具体的な対策案・回答構成のコツ・盛り込むべき企業観点（3〜4文）",
  "ngPoints": "やりがちなNG回答・減点ポイント（1〜2文）",
  "followUps": [
    "次に飛んでくる可能性が高い深掘り質問1",
    "次に飛んでくる可能性が高い深掘り質問2"
  ],
  "example": "${company}向けに最適化した口頭用の参考回答案（220〜340文字）"
}`;

    const raw = await callGemini(prompt, {
      expectJson: true,
      maxOutputTokens: 1600,
      timeoutMs: 25000,
    });
    const parsed = parseJsonLoose(raw);
    return {
      aim: String(parsed.aim || "").trim(),
      strategy: String(parsed.strategy || "").trim(),
      ngPoints: String(parsed.ngPoints || "").trim(),
      followUps: Array.isArray(parsed.followUps)
        ? parsed.followUps.map((f) => String(f || "").trim()).filter(Boolean).slice(0, 3)
        : [],
      example: String(parsed.example || "").trim(),
    };
  }

  const DURATION_SPECS = {
    "30s": {
      label: "30秒",
      chars: "180〜260文字程度（30秒で読める超要点）",
      depth: "結論と最重要ポイント3つだけを極力短く鋭くまとめる",
      tokens: 650,
      timeoutMs: 18000,
    },
    "1m": {
      label: "1分",
      chars: "400〜550文字程度（1分で要点＋背景がわかる）",
      depth: "全体像・主要ポイント3〜4点・背景のひとこと解説をバランス良くまとめる",
      tokens: 1100,
      timeoutMs: 22000,
    },
    "3m": {
      label: "3分",
      chars: "1,000〜1,400文字程度（3分でしっかり理解できる詳細解説）",
      depth: "なぜ今話題なのかの背景、複数トピックの具体的な中身、メリット・課題、今後の見通しまで丁寧に解説する",
      tokens: 2200,
      timeoutMs: 28000,
    },
    "5m": {
      label: "5分",
      chars: "1,800〜2,400文字程度（5分で読める深掘りレポート）",
      depth: "構造的な背景分析、複数記事の横断比較、技術・市場・社会への波及効果、反対意見やリスク、実務・研究・就活に活かせる視点まで深掘りする",
      tokens: 3400,
      timeoutMs: 35000,
    },
    "15m": {
      label: "15分",
      chars: "3,500〜5,000文字程度（15分でじっくり読む完全特集・徹底深掘り）",
      depth: "専門誌の特集記事レベルで徹底解説する。エグゼクティブサマリー、主要トピックごとの個別詳細分析、歴史的・技術的文脈、重要キーワード解説、今後1〜3年のシナリオ予測、面接や議論で使える深い論点集まで網羅する",
      tokens: 6400,
      timeoutMs: 55000,
    },
  };

  // --- News & Trends AI ---
  async function summarizeArticleWithAI({
    title,
    summary,
    source,
    url = "",
    category,
    region,
    bullets = [],
    relatedArticles = [],
    duration = "30s",
  }) {
    const spec = DURATION_SPECS[duration] || DURATION_SPECS["30s"];
    const sourceList = [];
    if (url) {
      sourceList.push({ index: 1, title: title || source || "元記事", source: source || "元サイト", url });
    }
    for (const r of (relatedArticles || []).slice(0, 4)) {
      if (r.url && !sourceList.some((x) => x.url === r.url)) {
        sourceList.push({
          index: sourceList.length + 1,
          title: r.title || r.source || "関連報道",
          source: r.source || "関連サイト",
          url: r.url,
        });
      }
    }
    const sourcesText = sourceList
      .map((s) => `[${s.index}] ${s.source}: ${s.title} (${s.url})`)
      .join("\n");

    const prompt = `あなたはテクノロジー・SNSトレンド・経済に詳しいプロ解説者です。
以下の記事・トレンド情報について、読む時間の目安【${spec.label}】（${spec.chars}）に合わせた日本語の解説を作成してください。
深掘り方針: ${spec.depth}
本文やポイントの中で参照した情報には必ず [1], [2] のように引用番号を付けてください。

【対象記事】
- タイトル: ${title || ""}
- 出典: ${source || ""} / カテゴリ: ${category || ""} / 地域: ${region || ""}
- 概要・抜粋: ${summary || ""}
- 既存ポイント: ${(bullets || []).join(" / ")}

【参照可能な引用元ソース】
${sourcesText || "（なし）"}

【出力ルール（JSONのみ・コードブロック不要）】
{
  "overview": "ひとことで言うと何か（英語記事の場合は自然な日本語で）",
  "bullets": [
    "核心ポイント1 [1]",
    "核心ポイント2",
    "核心ポイント3"
  ],
  "deepDive": "${duration === "30s" ? "簡潔な補足（1〜2文）" : `【${spec.label}版の詳細解説本文】段落分け（\\n\\n）や見出し（■）を使って読みやすく${spec.chars}のボリュームで詳述し、適宜 [1] 等の引用番号を記載`}",
  "angle": "エンジニア・研究・就活・雑談の視点で押さえておきたい注目ポイント",
  "citedIndices": [1]
}`;
    const raw = await callGemini(prompt, {
      expectJson: true,
      maxOutputTokens: spec.tokens,
      timeoutMs: spec.timeoutMs,
    });
    const parsed = parseJsonLoose(raw);
    const citedSet = new Set(Array.isArray(parsed.citedIndices) ? parsed.citedIndices.map(Number) : []);
    const citations = sourceList.filter((s) => citedSet.has(s.index));
    return {
      duration,
      durationLabel: spec.label,
      overview: parsed.overview || "",
      bullets: Array.isArray(parsed.bullets) ? parsed.bullets : [],
      deepDive: parsed.deepDive || "",
      angle: parsed.angle || "",
      citations: citations.length ? citations : sourceList,
    };
  }

  async function briefTodayTrendsWithAI({
    regionLabel,
    categoryLabel,
    editionDate,
    trends = [],
    articles = [],
    duration = "30s",
  }) {
    const spec = DURATION_SPECS[duration] || DURATION_SPECS["30s"];
    const maxArts = duration === "15m" || duration === "5m" ? 24 : 14;
    const sourceList = [];
    const seenUrls = new Set();

    for (const a of (articles || []).slice(0, maxArts)) {
      if (!a.title) continue;
      const u = a.url || "";
      if (u && seenUrls.has(u)) continue;
      if (u) seenUrls.add(u);
      sourceList.push({
        index: sourceList.length + 1,
        title: a.title,
        source: a.source || "ニュース",
        url: u,
        summary: (a.summary || "").slice(0, 90),
      });
    }
    for (const t of (trends || []).slice(0, 8)) {
      const u = t.url || "";
      if (u && seenUrls.has(u)) continue;
      if (u) seenUrls.add(u);
      sourceList.push({
        index: sourceList.length + 1,
        title: `${t.keyword}: ${t.headline || ""}`.trim(),
        source: t.source || "急上昇トレンド",
        url: u,
        summary: t.traffic ? `検索ボリューム ${t.traffic}` : "",
      });
    }

    const artLines = sourceList
      .map((s) => `[${s.index}] [${s.source}] ${s.title}${s.summary ? " : " + s.summary : ""}`)
      .join("\n");

    const prompt = `あなたはプロのニュース・SNSトレンドアナリストです。
${editionDate} の「${regionLabel} / ${categoryLabel}」について、読む時間【${spec.label}】（${spec.chars}）に合わせた日本語まとめを作成してください。
深掘り方針: ${spec.depth}
各トピックや解説の中で参照した記事には、必ず下のリストの番号 [1], [2] などを明記し、実際に引用した番号を citedIndices に列挙してください。存在しないURLや記事は作らないでください。

【参照ソース一覧（番号付き）】
${artLines || "（なし）"}

【出力ルール（JSONのみ・コードブロック不要）】
{
  "headline": "今日の『${categoryLabel}』を一言で表すキャッチコピー（35文字以内）",
  "topTopics": [
    "主要トピック1（要点をわかりやすく）[1]",
    "主要トピック2（要点をわかりやすく）[2]",
    "主要トピック3（要点をわかりやすく）[3]"
  ],
  "deepReport": "${duration === "30s" ? "" : `【${spec.label}版の深掘り解説本文】見出し（■）と改行（\\n\\n）を使って、${spec.chars}の充実した解説を書き、根拠記事に [1] 等の引用番号を付ける`}",
  "talkTip": "今日、研究室や友人・面接の雑談で使えそうなひとこと話題（1〜2文）",
  "citedIndices": [1, 2, 3]
}`;
    const raw = await callGemini(prompt, {
      expectJson: true,
      maxOutputTokens: spec.tokens,
      timeoutMs: spec.timeoutMs,
    });
    const parsed = parseJsonLoose(raw);
    const citedSet = new Set(Array.isArray(parsed.citedIndices) ? parsed.citedIndices.map(Number) : []);
    // Also detect inline [12] references in text in case model forgot citedIndices
    const fullText = `${parsed.headline || ""} ${(parsed.topTopics || []).join(" ")} ${parsed.deepReport || ""}`;
    for (const m of fullText.matchAll(/\[(\d{1,2})\]/g)) {
      citedSet.add(Number(m[1]));
    }
    const citedSources = sourceList
      .filter((s) => s.url && citedSet.has(s.index))
      .map(({ index, title, source, url }) => ({ index, title, source, url }));
    const fallbackSources = sourceList
      .filter((s) => s.url)
      .slice(0, 6)
      .map(({ index, title, source, url }) => ({ index, title, source, url }));

    return {
      ...parsed,
      duration,
      durationLabel: spec.label,
      citations: citedSources.length ? citedSources : fallbackSources,
    };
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
    return parseJsonLoose(raw);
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
    return parseJsonLoose(raw);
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
    const tpl = parseJsonLoose(raw);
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
        saveBtn.textContent = "最適モデルを検出中…";
      }
      if (statusMsg) statusMsg.textContent = "無料枠で使える最速モデルを並列スキャンしています…";

      try {
        const found = await findFastWorkingModel(key);
        if (modelSelect) {
          if (!Array.from(modelSelect.options).some((o) => o.value === found.model)) {
            const opt = document.createElement("option");
            opt.value = found.model;
            opt.textContent = `${found.model}（自動検出・無料枠OK）`;
            modelSelect.prepend(opt);
          }
          modelSelect.value = found.model;
        }
        updateAiStatusBadges();
        if (statusMsg) statusMsg.textContent = `✅ 接続成功！使用モデル: ${found.model}（この端末に保存済）`;
        window.TrendPulseToast?.(`✨ 接続成功（${found.model}）！`);
        setTimeout(closeSettingsModal, 1100);
      } catch (err) {
        if (statusMsg) statusMsg.textContent = `❌ ${err.message}`;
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
    generateCompanyInterviewQuestionsWithAI,
    generateInterviewStrategyWithAI,
    summarizeArticleWithAI,
    briefTodayTrendsWithAI,
    explainEnglishReadingWithAI,
    coachEnglishSpeakingWithAI,
    generateCustomEnglishLessonWithAI,
    buildStoryPromptText,
  };
})();
