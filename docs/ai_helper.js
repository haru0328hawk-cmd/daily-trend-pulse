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

  async function callGemini(prompt, { expectJson = false } = {}) {
    const apiKey = getApiKey();
    if (!apiKey) {
      throw new Error("NO_API_KEY");
    }

    const primaryModel = getModel();
    const initialCandidates = Array.from(
      new Set(
        [primaryModel, "gemini-3.8-flash", "gemini-2.5-flash"].filter(
          (m) => m && m !== "gemini-2.0-flash"
        )
      )
    );
    let lastError = null;

    const tryModels = async (modelList) => {
      for (const model of modelList) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          model
        )}:generateContent?key=${encodeURIComponent(apiKey)}`;

        const body = {
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.75,
            ...(expectJson ? { responseMimeType: "application/json" } : {}),
          },
        };

        try {
          const resp = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
          const data = await resp.json();
          if (!resp.ok) {
            const msg = data?.error?.message || `HTTP ${resp.status}`;
            if ((resp.status === 400 || resp.status === 401 || resp.status === 403) && /api key|permission/i.test(msg)) {
              throw new Error(`APIキーエラー: ${msg}`);
            }
            lastError = new Error(msg);
            continue;
          }
          const text =
            data?.candidates?.[0]?.content?.parts
              ?.map((p) => p.text || "")
              .join("")
              .trim() || "";
          if (!text) {
            lastError = new Error("AIからの応答が空でした");
            continue;
          }
          // Remember the working model automatically
          if (model !== getModel()) {
            setModel(model);
          }
          return text;
        } catch (err) {
          if (String(err.message || "").startsWith("APIキーエラー")) throw err;
          lastError = err;
        }
      }
      return null;
    };

    const firstRes = await tryModels(initialCandidates);
    if (firstRes !== null) return firstRes;

    // Auto-discover currently available Gemini models for this key if fixed candidates failed
    const discovered = (await discoverAvailableFlashModels(apiKey)).filter(
      (m) => !initialCandidates.includes(m)
    );
    if (discovered.length) {
      const secondRes = await tryModels(discovered.slice(0, 4));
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
    buildStoryPromptText,
  };
})();
