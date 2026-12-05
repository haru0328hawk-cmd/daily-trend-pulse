(() => {
  "use strict";

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fillTpl(str, ctx) {
    return String(str || "")
      .replace(/\{company\}/g, ctx.company)
      .replace(/\{industry\}/g, ctx.industry)
      .replace(/\{role\}/g, ctx.role);
  }

  // 10 core interview questions with tips, customized example answers, guided prompts, and auto-composer
  const QUESTION_TEMPLATES = [
    {
      id: "self_pr",
      category: "基本・人物",
      question: "あなたの自己PR（強み）を教えてください。",
      aim: "再現性のある強みを持っているか、入社後（{company}）の仕事でどう活きるかを見ています。",
      example:
        "私の強みは『課題を数値で分解し、仮説検証を粘り強く回す力』です。大学の研究で電力変換回路の効率が目標に届かなかった際、損失をスイッチング損・導通損などに分解して測定し、シミュレーションと実測を20回以上反復しました。その結果、効率を88%から93%へ改善できました。この強みを活かし、{company}の{role}でも粘り強く技術課題を解決したいです。",
      prompts: [
        { key: "p1", label: "① あなたの強みは一言で何ですか？", placeholder: "例: 課題をデータで分析し、粘り強く改善し抜く力" },
        { key: "p2", label: "② その強みを発揮した場面・課題は？", placeholder: "例: ゼミ研究で実験の効率が目標に届かず行き詰まったとき" },
        { key: "p3", label: "③ どんな工夫・行動をしましたか？", placeholder: "例: 原因を3要素に切り分け、条件表を作って毎週検証を重ねた" },
        { key: "p4", label: "④ 得られた成果（数値など）と入社後の活かし方は？", placeholder: "例: 効率を5%改善。入社後も現場課題の定量改善に活かしたい" },
      ],
      compose: (a, ctx) => {
        const s = a.p1 || "課題に対して粘り強く取り組む力";
        const bg = a.p2 || "大学での研究・活動で難しい課題に直面した際";
        const act = a.p3 || "原因を丁寧に分析し、改善策を一つずつ実行しました";
        const res = a.p4 || "目標を達成することができました";
        return `私の強みは「${s}」です。\n\n${bg}、私は${act}。\nその結果、${res}。\n\nこの「${s}」を活かし、${ctx.company}の${ctx.role}においても、チームと協力しながら高い成果に貢献していきたいと考えております。`;
      },
    },
    {
      id: "gakuchika",
      category: "基本・人物",
      question: "学生時代に最も力を入れたこと（ガクチカ）を教えてください。",
      aim: "目標設定のレベル・主体的な行動・周囲との関わり方・学びの深さを確認しています。",
      example:
        "学生時代に最も力を入れたのは、研究室での試作開発プロジェクトです。納期2ヶ月前に部品調達の遅延が発生し進行が止まりましたが、代替素子の選定と評価手順の見直しを主導し、メンバー3名と毎朝15分の進捗共有を導入しました。結果として予定通り試作を完了し、学会発表まで繋げることができました。",
      prompts: [
        { key: "p1", label: "① 取り組んだテーマ・活動は何ですか？", placeholder: "例: 研究室でのシステム試作 / サークル運営 / アルバイト改善" },
        { key: "p2", label: "② そこで直面した一番の壁・課題は？", placeholder: "例: メンバー間で進捗にばらつきがあり納期に間に合いそうになかった" },
        { key: "p3", label: "③ 自分から起こした行動・工夫は？", placeholder: "例: 作業を細分化して週次レビューを導入し、技術課題を一緒に潰した" },
        { key: "p4", label: "④ 結果と、そこから得た学びは？", placeholder: "例: 期限内に完成し高い評価を得た。早期共有と役割設計の大切さを学んだ" },
      ],
      compose: (a) => {
        const theme = a.p1 || "研究・チームプロジェクト";
        const wall = a.p2 || "計画通りに進まない大きな課題に直面しました";
        const act = a.p3 || "原因を整理し、周囲を巻き込みながら改善策を実行しました";
        const res = a.p4 || "目標を達成し、主体的に動く大切さを学びました";
        return `学生時代に最も力を入れたのは「${theme}」です。\n\n取り組む中で、${wall}。\nそこで私は、${act}。\n\nその結果、${res}。この経験から得た学びを、社会人になってからも活かしていきたいです。`;
      },
    },
    {
      id: "motivation",
      category: "企業特化",
      question: "なぜ{industry}業界を志望し、その中でも{company}を選んだのですか？",
      aim: "業界理解と「他社ではなくなぜ{company}か」の納得感・本気度を見ています。",
      example:
        "社会の脱炭素と電動化をハードウェアの根幹から支えたいと考え、{industry}業界を志望しています。その中でも{company}は、高い技術力と社会実装スピードを両立しており、特に{role}の領域で世界市場をリードしている点に強く惹かれました。自身の専門性を活かし、次世代製品の価値向上に貢献したいです。",
      prompts: [
        { key: "p1", label: "① この業界を志望する理由（実現したいこと）は？", placeholder: "例: 電動化・省エネ技術で社会のインフラを進化させたい" },
        { key: "p2", label: "② 他社ではなく「{company}」に惹かれた具体的な理由は？", placeholder: "例: 独自のパワー半導体技術と一貫開発体制、社員の方の挑戦的な姿勢" },
        { key: "p3", label: "③ 自分の経験・専門とどう繋がっていますか？", placeholder: "例: 大学で学んだ電力変換・制御の知識を製品開発に直結できる" },
      ],
      compose: (a, ctx) => {
        const ind = a.p1 || "技術を通じて社会課題の解決に貢献したい";
        const why = a.p2 || "高い技術力と挑戦を後押しする社風に強く魅力を感じた";
        const fit = a.p3 || "これまで培ってきた専門知識と粘り強さを存分に活かせる";
        return `私は「${ind}」という思いから${ctx.industry}業界を志望しています。\n\n数ある企業の中でも${ctx.company}を強く志望する理由は、${why}ためです。\nまた、${ctx.company}の${ctx.role}であれば、${fit}と確信しております。\n\n入社後は現場でいち早く信頼を獲得し、次世代の価値創出に貢献したいです。`;
      },
    },
    {
      id: "research",
      category: "技術・研究",
      question: "あなたの研究内容（または専門分野）を、専門外の人にも分かりやすく説明してください。",
      aim: "研究の意義を自分の言葉で噛み砕いて説明できる「論理力・伝える力」を見ています。",
      example:
        "私は電気自動車を走りながら充電できる『走行中ワイヤレス給電』の効率化を研究しています。従来のEVは大きなバッテリーが必要で重くなる課題がありますが、道路から非接触で給電できれば小型化できます。私は車両の位置ずれが起きても効率が落ちにくい制御手法を提案し、実機実験で有用性を確認しています。",
      prompts: [
        { key: "p1", label: "① 研究テーマをひとことで言うと？（身近な例え歓迎）", placeholder: "例: 電気自動車を走りながら充電するワイヤレス給電の高効率化" },
        { key: "p2", label: "② それが解決する社会課題・従来の問題点は？", placeholder: "例: バッテリーの大型化・充電待ち時間・位置ずれによる電力ロス" },
        { key: "p3", label: "③ あなたが取り組んでいる独自のアプローチ・工夫は？", placeholder: "例: 回路トポロジの見直しとSiCデバイスを用いた高周波制御" },
        { key: "p4", label: "④ 現在の進捗・成果は？", placeholder: "例: シミュレーションと実験で従来比○%の損失低減を確認" },
      ],
      compose: (a) => {
        const theme = a.p1 || "専門分野における効率化・最適化の研究";
        const prob = a.p2 || "従来手法では効率やコスト面に大きな課題がありました";
        const app = a.p3 || "新しい設計・制御手法を提案し、シミュレーションと実験で検証しています";
        const res = a.p4 || "従来比で明確な改善傾向を確認できています";
        return `私は「${theme}」について研究しています。\n\n背景として、${prob}。\nこの課題を解決するため、私は${app}。\n\n現在までに${res}。専門外の方にも価値が伝わるよう、常に実用化を見据えて研究を進めています。`;
      },
    },
    {
      id: "self_intro",
      category: "基本・人物",
      question: "1分程度で自己紹介をお願いします。",
      aim: "第一印象・話しやすさ・結論ファーストで簡潔にまとめる力を見ています。",
      example:
        "〇〇大学大学院の△△と申します。大学ではパワーエレクトロニクスを専攻し、次世代の給電技術の研究に取り組んでいます。研究以外ではチーム開発や英語学習を毎日継続しており、コツコツ積み上げることを大切にしています。本日は{company}の皆さまに自分の強みをお伝えできるのを楽しみにしています。よろしくお願いいたします。",
      prompts: [
        { key: "p1", label: "① 所属・専攻・氏名（省略可）", placeholder: "例: 〇〇大学大学院 電気電子工学専攻の△△" },
        { key: "p2", label: "② 今一番力を入れていること（研究・活動）", placeholder: "例: 電力変換・ワイヤレス給電の研究と毎日継続している英語学習" },
        { key: "p3", label: "③ 自分の人柄や大切にしているモットー", placeholder: "例: 周囲と対話しながら粘り強く形にすること" },
      ],
      compose: (a, ctx) => {
        const who = a.p1 || "〇〇大学の△△";
        const main = a.p2 || "専門分野の研究と日々のスキルアップ";
        const motto = a.p3 || "小さな改善を毎日積み上げること";
        return `はじめまして、${who}と申します。\n現在は「${main}」に力を入れて取り組んでいます。\n普段から「${motto}」を大切にしており、周囲と協力しながら目標を達成することにやりがいを感じます。\n本日は${ctx.company}の選考の機会をいただき感謝しております。よろしくお願いいたします。`;
      },
    },
    {
      id: "challenge_after",
      category: "企業特化",
      question: "{company}のインターン・入社後に挑戦してみたいことは何ですか？",
      aim: "働くイメージが具体的か、主体的にキャリアを描けているかを見ています。",
      example:
        "{company}の{role}として、まずは現場の設計・評価プロセスを徹底的に吸収したいです。その上で3〜5年後には、高効率かつ小型な次世代システムの開発プロジェクトを主導し、海外拠点とも連携しながらグローバルに価値を届けられるエンジニアを目指したいです。",
      prompts: [
        { key: "p1", label: "① まず最初の1年（またはインターン）で学びたいこと", placeholder: "例: 製品化における安全性・コスト・信頼性設計のリアルな基準" },
        { key: "p2", label: "② 中長期（3〜5年後）に挑戦したい仕事・テーマ", placeholder: "例: 次世代EV向け電力変換システムの開発リード" },
        { key: "p3", label: "③ そのために今準備していること", placeholder: "例: 専門研究の深掘り＋英語での技術コミュニケーション力強化" },
      ],
      compose: (a, ctx) => {
        const first = a.p1 || "現場の基礎技術と開発プロセスを徹底的に学ぶこと";
        const mid = a.p2 || "次世代製品の中核を担う開発プロジェクトを推進すること";
        const prep = a.p3 || "日々の研究と技術トレンド・英語力の習得";
        return `${ctx.company}では、まず「${first}」に全力で取り組みたいです。\nその上で中長期的には、${ctx.role}として「${mid}」に挑戦したいと考えています。\nその実現に向けて、現在も「${prep}」を継続しています。`;
      },
    },
    {
      id: "failure_overcome",
      category: "深掘り",
      question: "これまでの挫折・失敗経験と、それをどう乗り越えましたか？",
      aim: "失敗を他責にせず振り返れる素直さと、立ち直り・成長のプロセスを見ています。",
      example:
        "実験装置の評価で前提条件の確認を怠り、1週間分のデータを取り直す失敗をしました。原因を『思い込みとチェック体制の不足』と捉え、以降は実験前チェックリストを作成してペア確認を徹底しました。結果としてミスがゼロになり、後輩の実験精度向上にも繋がりました。",
      prompts: [
        { key: "p1", label: "① どんな失敗・挫折がありましたか？", placeholder: "例: 確認不足で実験データをやり直すことになった / 計画が遅れた" },
        { key: "p2", label: "② 原因をどう分析しましたか？", placeholder: "例: 自分だけで抱え込み、事前の検証チェックを省いたこと" },
        { key: "p3", label: "③ 再発防止の工夫と現在の変化は？", placeholder: "例: チェックリスト化と早期相談を習慣化し、ミスを激減させた" },
      ],
      compose: (a) => {
        const fail = a.p1 || "準備不足により期待通りの結果が出せなかった経験があります";
        const cause = a.p2 || "事前の確認と周囲への相談が不十分だった点にあると分析しました";
        const fix = a.p3 || "チェックリストの導入と早めの報連相を徹底するようにしました";
        return `私の失敗経験は、${fail}ことです。\n振り返ると、原因は${cause}。\nそこで、${fix}。\n\nこの経験から、失敗を仕組みで防ぐ重要性を学び、現在は計画的かつ周囲と連携して進めることを徹底しています。`;
      },
    },
    {
      id: "team_conflict",
      category: "深掘り",
      question: "チームで意見が対立したとき、あなたはどのように対処しますか？",
      aim: "協調性・傾聴力・感情論ではなく目的ベースで合意形成できるかを見ています。",
      example:
        "まずは双方の意見の背景にある『目的』を丁寧に聞き出すことを心がけています。過去のグループ開発で性能重視派と納期重視派に分かれた際、必須条件と追加要件を一覧化して優先度を合意したことで、全員が納得して前に進めました。",
      prompts: [
        { key: "p1", label: "① 対立した場面の例は？", placeholder: "例: ゼミや開発で「品質重視」と「スピード重視」で意見が割れた" },
        { key: "p2", label: "② あなたが取った調整アプローチは？", placeholder: "例: 双方の懸念を書き出し、共通のゴールから妥協点・優先順位を整理した" },
        { key: "p3", label: "③ どうまとまりましたか？", placeholder: "例: 段階リリース案で合意し、チームの一体感が高まった" },
      ],
      compose: (a) => {
        const scene = a.p1 || "チーム内で進め方について意見が分かれた場面";
        const act = a.p2 || "まず双方の主張の背景を傾聴し、共通の目的に立ち返って論点を整理しました";
        const res = a.p3 || "全員が納得できる折衷案で合意し、成果に繋げることができました";
        return `意見が対立した際は、感情ではなく「共通の目的」に立ち返ることを大切にしています。\n例えば${scene}では、${act}。\nその結果、${res}。多様な意見を掛け合わせてより良い解を作る姿勢を今後も大切にしたいです。`;
      },
    },
    {
      id: "weakness",
      category: "基本・人物",
      question: "自分の弱み（短所）と、それに対して意識している改善策を教えてください。",
      aim: "自己客観視ができているか、弱みを仕事で致命傷にしない工夫があるかを見ています。",
      example:
        "私の弱みは、細部にこだわりすぎて時間をかけすぎてしまう点です。改善のため、作業前に『80%の完成度で一度共有する締切』を自分で設定し、タスクに時間上限を設けるようにしています。これによりスピードと品質のバランスが取れるようになってきました。",
      prompts: [
        { key: "p1", label: "① あなたの弱みは何ですか？", placeholder: "例: 完璧主義で細部に時間をかけすぎる / 慎重すぎて動き出しが遅い" },
        { key: "p2", label: "② 日頃実践している具体的な改善策は？", placeholder: "例: 作業時間を区切り、まず60〜80%の段階で一度相談・共有する" },
      ],
      compose: (a) => {
        const w = a.p1 || "細部にこだわりすぎて時間をかけすぎてしまう点";
        const fix = a.p2 || "あらかじめ時間上限を決め、早めに中間共有するルールを実践しています";
        return `私の弱みは「${w}」です。\nこの弱みを補うため、普段から「${fix}」。\nその結果、周囲からのフィードバックを早期に取り入れられるようになり、スピードと質の両立を意識して動けるようになってきました。`;
      },
    },
    {
      id: "reverse_q",
      category: "企業特化",
      question: "最後に何か質問はありますか？（逆質問）",
      aim: "企業への関心度・働く解像度の高さ・コミュニケーション力を確認しています。",
      example:
        "① {company}の{role}の現場で、若手のうちから活躍されている方に共通する姿勢やスキルはありますか？\n② 今後3〜5年で特に注力されている技術領域やチャレンジングな課題について差し支えない範囲で教えていただけますか？\n③ 入社（参加）までに学んでおくと特に役立つ知識やツールがあればぜひ伺いたいです。",
      prompts: [
        { key: "p1", label: "① 仕事のリアル・活躍する人の特徴について聞きたいこと", placeholder: "例: 若手のうちから活躍しているエンジニアの共通点は？" },
        { key: "p2", label: "② 技術・事業・チームの今後について聞きたいこと", placeholder: "例: 今後注力される次世代テーマや開発体制での課題は？" },
        { key: "p3", label: "③ 入社前・インターン前に準備しておくと良いこと", placeholder: "例: 学生のうちに深めておくと役立つ知識や視点は？" },
      ],
      compose: (a, ctx) => {
        const q1 = a.p1 || `${ctx.company}の${ctx.role}で活躍されている方に共通する姿勢や特徴を教えていただけますか？`;
        const q2 = a.p2 || `今後3〜5年で、チームとして特に注力される技術テーマや課題があれば伺いたいです。`;
        const q3 = a.p3 || `もしご縁をいただけた場合、参加・入社までに準備しておくと良いことがあればぜひ教えてください。`;
        return `【逆質問候補】\n1. ${q1}\n2. ${q2}\n3. ${q3}`;
      },
    },
  ];

  const ivState = {
    selectedCompanyId: "__common__",
    selectedQuestionId: "self_pr",
    practiceHideAnswers: false,
    getWorkspace: null,
    saveWorkspace: null,
  };

  function getInterviewStore() {
    const ws = ivState.getWorkspace?.();
    if (!ws) return {};
    if (!ws.interviews) ws.interviews = {};
    return ws.interviews;
  }

  function getCustomQuestions(companyId) {
    const ws = ivState.getWorkspace?.();
    if (!ws) return [];
    if (!ws.customInterviewQuestions) ws.customInterviewQuestions = {};
    return ws.customInterviewQuestions[companyId] || [];
  }

  function getCompanyContext(companyId) {
    const ws = ivState.getWorkspace?.();
    const companies = ws?.companies || [];
    const comp = companies.find((c) => c.id === companyId);
    if (!comp) {
      return {
        company: "貴社",
        industry: "希望",
        role: "希望職種",
        isCommon: true,
        raw: null,
      };
    }
    return {
      company: comp.name || "貴社",
      industry: comp.industry || "希望",
      role: comp.role || "技術・総合職",
      isCommon: false,
      raw: comp,
    };
  }

  function getQuestionsForCompany(companyId) {
    const ctx = getCompanyContext(companyId);
    const base = QUESTION_TEMPLATES.map((q) => ({
      ...q,
      questionText: fillTpl(q.question, ctx),
      aimText: fillTpl(q.aim, ctx),
      exampleText: fillTpl(q.example, ctx),
      prompts: q.prompts.map((p) => ({ ...p, label: fillTpl(p.label, ctx) })),
    }));
    const custom = getCustomQuestions(companyId).map((cq) => ({
      id: cq.id,
      category: "オリジナル",
      questionText: cq.question,
      aimText: "自分で追加した想定質問です。結論→理由→具体例の順で整理しましょう。",
      exampleText: "（結論）私は〇〇と考えています。（理由・具体例）なぜなら△△の経験があるからです。",
      prompts: [
        { key: "p1", label: "① 結論（一番伝えたいこと）", placeholder: "まず一言で答えるなら？" },
        { key: "p2", label: "② 理由・具体エピソード", placeholder: "根拠となる経験や理由は？" },
        { key: "p3", label: "③ まとめ・今後への活かし方", placeholder: "どう締めくくるか" },
      ],
      compose: (a) =>
        `${a.p1 || "（結論）"}\n\n具体的には、${a.p2 || "（エピソード・理由）"}。\n\n${a.p3 || "この経験を今後も活かしていきたいです。"}`,
      isCustom: true,
    }));
    return [...base, ...custom];
  }

  function getSavedEntry(companyId, questionId) {
    const store = getInterviewStore();
    return store[companyId]?.[questionId] || { inputs: {}, draft: "", updatedAt: null };
  }

  function saveEntry(companyId, questionId, entry) {
    const store = getInterviewStore();
    if (!store[companyId]) store[companyId] = {};
    store[companyId][questionId] = {
      ...entry,
      updatedAt: new Date().toISOString(),
    };
    ivState.saveWorkspace?.();
  }

  function estimateSpeechDuration(text) {
    const chars = (text || "").replace(/\s+/g, "").length;
    const secs = Math.round((chars / 300) * 60);
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${chars}文字（目安 約${m ? `${m}分` : ""}${s}秒）`;
  }

  function renderInterviewTab() {
    const root = document.getElementById("jobInterviewContainer");
    if (!root || !ivState.getWorkspace) return;

    const ws = ivState.getWorkspace();
    const companies = ws.companies || [];
    // Validate selectedCompanyId
    if (
      ivState.selectedCompanyId !== "__common__" &&
      !companies.some((c) => c.id === ivState.selectedCompanyId)
    ) {
      ivState.selectedCompanyId = companies.length ? companies[0].id : "__common__";
    }

    const questions = getQuestionsForCompany(ivState.selectedCompanyId);
    if (!questions.some((q) => q.id === ivState.selectedQuestionId)) {
      ivState.selectedQuestionId = questions[0].id;
    }

    const activeQ = questions.find((q) => q.id === ivState.selectedQuestionId) || questions[0];
    const saved = getSavedEntry(ivState.selectedCompanyId, activeQ.id);
    const storeForComp = getInterviewStore()[ivState.selectedCompanyId] || {};
    const savedCount = questions.filter((q) => (storeForComp[q.id]?.draft || "").trim().length > 0).length;

    const companyOptions = [
      `<option value="__common__" ${ivState.selectedCompanyId === "__common__" ? "selected" : ""}>🌐 全社共通ベース（自己PR・ガクチカ等）</option>`,
      ...companies.map(
        (c) =>
          `<option value="${escapeHtml(c.id)}" ${ivState.selectedCompanyId === c.id ? "selected" : ""}>🏢 ${escapeHtml(c.name)}</option>`
      ),
    ].join("");

    const qListHtml = questions
      .map((q) => {
        const hasDraft = Boolean((storeForComp[q.id]?.draft || "").trim());
        const isActive = q.id === activeQ.id;
        return `
          <button type="button" class="iv-q-btn ${isActive ? "active" : ""} ${hasDraft ? "has-draft" : ""}" data-iv-qid="${escapeHtml(q.id)}">
            <span class="iv-q-status">${hasDraft ? "✅" : "○"}</span>
            <span class="iv-q-text">
              <small class="iv-q-cat">${escapeHtml(q.category)}</small>
              <span>${escapeHtml(q.questionText)}</span>
            </span>
          </button>
        `;
      })
      .join("");

    const promptsHtml = activeQ.prompts
      .map(
        (p) => `
      <label class="form-field">
        <span>${escapeHtml(p.label)}</span>
        <textarea class="hub-textarea iv-prompt-input" rows="2" data-iv-prompt-key="${escapeHtml(p.key)}" placeholder="${escapeHtml(p.placeholder)}">${escapeHtml(saved.inputs?.[p.key] || "")}</textarea>
      </label>
    `
      )
      .join("");

    const savedSummaryHtml = questions
      .filter((q) => (storeForComp[q.id]?.draft || "").trim())
      .map((q) => {
        const d = storeForComp[q.id].draft;
        return `
          <div class="iv-saved-card">
            <div class="iv-saved-head">
              <strong>Q. ${escapeHtml(q.questionText)}</strong>
              <button type="button" class="mini-btn" data-iv-qid="${escapeHtml(q.id)}">✏️ 編集</button>
            </div>
            ${
              ivState.practiceHideAnswers
                ? `<details class="translation-details"><summary>👀 自分の回答案を確認する（${escapeHtml(estimateSpeechDuration(d))}）</summary><p class="iv-saved-answer">${escapeHtml(d).replace(/\n/g, "<br/>")}</p></details>`
                : `<p class="iv-saved-answer">${escapeHtml(d).replace(/\n/g, "<br/>")}</p><div class="eng-hint-tag">${escapeHtml(estimateSpeechDuration(d))}</div>`
            }
          </div>
        `;
      })
      .join("");

    root.innerHTML = `
      <div class="hub-panel" style="margin-bottom: 16px;">
        <div class="job-toolbar-row">
          <div class="hub-form-row" style="flex:1;">
            <label for="ivCompanySelect" style="font-weight:800; font-size:0.9rem;">対象企業:</label>
            <select id="ivCompanySelect" class="archive-select" style="min-width: 240px;">${companyOptions}</select>
            <span class="meta-chip">回答案 作成済み: ${savedCount} / ${questions.length}問</span>
          </div>
          <form id="ivAddCustomQForm" class="hub-form-row">
            <input id="ivCustomQInput" type="text" class="hub-input" placeholder="＋ 独自の想定質問を追加…" />
            <button type="submit" class="btn btn-small">質問追加</button>
          </form>
        </div>
      </div>

      <div class="iv-layout">
        <!-- Left: Question List -->
        <aside class="hub-panel iv-sidebar">
          <h3 class="hub-panel-title">📋 想定質問リスト（自動生成）</h3>
          <div class="iv-q-list">${qListHtml}</div>
        </aside>

        <!-- Right: Guided Answer Builder -->
        <section class="hub-panel iv-builder">
          <div class="eng-card-header">
            <div>
              <span class="cat-badge">🎤 ${escapeHtml(activeQ.category)}</span>
              <h3 class="iv-active-q">Q. ${escapeHtml(activeQ.questionText)}</h3>
            </div>
            ${
              activeQ.isCustom
                ? `<button type="button" class="mini-btn" id="ivDeleteCustomQBtn">🗑️ 質問削除</button>`
                : ""
            }
          </div>

          <div class="iv-aim-box">
            <strong>🎯 面接官の狙い:</strong> ${escapeHtml(activeQ.aimText)}
          </div>

          <details class="translation-details" open>
            <summary>📖 参考例文を見る（構成の参考に）</summary>
            <p class="iv-example-text">${escapeHtml(activeQ.exampleText).replace(/\n/g, "<br/>")}</p>
          </details>

          <div class="iv-step-block">
            <h4 class="iv-step-title">✍️ ステップ1：あなたの材料を入力（箇条書き・メモでOK）</h4>
            <div class="iv-prompts-grid">${promptsHtml}</div>
            <div class="speak-actions">
              <button type="button" class="btn btn-primary" id="ivComposeBtn">✨ 入力内容から自分用の回答案を作成</button>
              <button type="button" class="btn" id="ivAiPolishBtn">🤖 Gemini AIでさらに磨く</button>
              ${
                ivState.selectedCompanyId !== "__common__"
                  ? `<button type="button" class="btn btn-small" id="ivCopyFromCommonBtn">📋 共通ベースから読み込む</button>`
                  : ""
              }
            </div>
          </div>

          <div class="iv-step-block">
            <div class="eng-card-header" style="margin-bottom:6px;">
              <h4 class="iv-step-title" style="margin:0;">📝 ステップ2：自分用の回答案（自由に編集＆保存）</h4>
              <span class="meta-chip" id="ivCharCount">${escapeHtml(estimateSpeechDuration(saved.draft || ""))}</span>
            </div>
            <textarea id="ivDraftTextarea" class="hub-textarea iv-draft-box" rows="7" placeholder="上の「✨ 自分用の回答案を作成」を押すとここに下書きが生成されます。直接書き込んで保存することもできます。">${escapeHtml(saved.draft || "")}</textarea>
            <div class="speak-actions" style="justify-content:flex-end;">
              <button type="button" class="btn btn-primary" id="ivSaveDraftBtn">💾 この回答案を保存する</button>
            </div>
          </div>
        </section>
      </div>

      <!-- Saved Answers Review & Practice Mode -->
      <section class="hub-panel" style="margin-top: 18px;">
        <div class="job-toolbar-row" style="margin-bottom: 12px;">
          <h3 class="hub-panel-title" style="margin:0;">📚 保存済みの回答案まとめ（いつでも見返し可能）</h3>
          <button type="button" class="btn btn-small ${ivState.practiceHideAnswers ? "btn-primary" : ""}" id="ivTogglePracticeBtn">
            ${ivState.practiceHideAnswers ? "👀 回答をすべて表示する" : "🙈 回答を隠して面接練習する"}
          </button>
        </div>
        ${
          savedSummaryHtml
            ? `<div class="iv-saved-list">${savedSummaryHtml}</div>`
            : `<div class="hub-empty">まだ保存された回答案がありません。上のビルダーで作成して「💾 保存する」を押すとここに一覧表示されます。</div>`
        }
      </section>
    `;
  }

  function readPromptInputsFromDOM() {
    const inputs = {};
    document.querySelectorAll(".iv-prompt-input").forEach((el) => {
      inputs[el.dataset.ivPromptKey] = el.value.trim();
    });
    return inputs;
  }

  function bindInterviewEvents() {
    const container = document.getElementById("jobInterviewContainer");
    if (!container) return;

    container.addEventListener("change", (e) => {
      if (e.target.id === "ivCompanySelect") {
        ivState.selectedCompanyId = e.target.value;
        renderInterviewTab();
      }
    });

    container.addEventListener("input", (e) => {
      if (e.target.id === "ivDraftTextarea") {
        const counter = document.getElementById("ivCharCount");
        if (counter) counter.textContent = estimateSpeechDuration(e.target.value);
      }
    });

    container.addEventListener("submit", (e) => {
      if (e.target.id === "ivAddCustomQForm") {
        e.preventDefault();
        const inp = document.getElementById("ivCustomQInput");
        const qText = inp?.value.trim();
        if (!qText) return;
        const ws = ivState.getWorkspace();
        if (!ws.customInterviewQuestions) ws.customInterviewQuestions = {};
        if (!ws.customInterviewQuestions[ivState.selectedCompanyId]) {
          ws.customInterviewQuestions[ivState.selectedCompanyId] = [];
        }
        const newId = `custom-${Date.now().toString(36)}`;
        ws.customInterviewQuestions[ivState.selectedCompanyId].push({
          id: newId,
          question: qText,
        });
        ivState.selectedQuestionId = newId;
        ivState.saveWorkspace();
        renderInterviewTab();
        window.TrendPulseToast?.("想定質問を追加しました");
      }
    });

    container.addEventListener("click", (e) => {
      const qBtn = e.target.closest("[data-iv-qid]");
      if (qBtn) {
        ivState.selectedQuestionId = qBtn.dataset.ivQid;
        renderInterviewTab();
        return;
      }

      if (e.target.closest("#ivAiPolishBtn")) {
        if (!window.DailyHubAI?.hasKey()) {
          window.TrendPulseToast?.("無料の Gemini API キーを設定すると AI で面接回答案をブラッシュアップできます！");
          window.DailyHubAI?.openSettingsModal();
          return;
        }
        const btn = document.getElementById("ivAiPolishBtn");
        const questions = getQuestionsForCompany(ivState.selectedCompanyId);
        const activeQ = questions.find((q) => q.id === ivState.selectedQuestionId);
        if (!activeQ) return;
        const inputs = readPromptInputsFromDOM();
        const ctx = getCompanyContext(ivState.selectedCompanyId);
        const ta = document.getElementById("ivDraftTextarea");
        const currentDraft = ta ? ta.value.trim() : "";

        btn.disabled = true;
        btn.textContent = "🤖 AIでブラッシュアップ中…";
        window.DailyHubAI.polishInterviewAnswer({
          company: ctx.company,
          industry: ctx.industry,
          role: ctx.role,
          question: activeQ.questionText,
          inputs,
          currentDraft,
        })
          .then((polished) => {
            if (ta) {
              ta.value = polished;
              const counter = document.getElementById("ivCharCount");
              if (counter) counter.textContent = estimateSpeechDuration(polished);
            }
            saveEntry(ivState.selectedCompanyId, activeQ.id, { inputs, draft: polished });
            renderInterviewTab();
            window.TrendPulseToast?.("✨ Gemini AI で面接回答案をブラッシュアップして保存しました！");
          })
          .catch((err) => {
            window.TrendPulseToast?.(`AIエラー: ${err.message}`);
          })
          .finally(() => {
            btn.disabled = false;
            btn.textContent = "🤖 Gemini AIでさらに磨く";
          });
        return;
      }

      if (e.target.closest("#ivComposeBtn")) {
        const questions = getQuestionsForCompany(ivState.selectedCompanyId);
        const activeQ = questions.find((q) => q.id === ivState.selectedQuestionId);
        if (!activeQ) return;
        const inputs = readPromptInputsFromDOM();
        const ctx = getCompanyContext(ivState.selectedCompanyId);
        const draft = activeQ.compose(inputs, ctx);
        const ta = document.getElementById("ivDraftTextarea");
        if (ta) {
          ta.value = draft;
          const counter = document.getElementById("ivCharCount");
          if (counter) counter.textContent = estimateSpeechDuration(draft);
        }
        saveEntry(ivState.selectedCompanyId, activeQ.id, { inputs, draft });
        renderInterviewTab();
        window.TrendPulseToast?.("✨ 自分用の回答案を作成して保存しました！");
        return;
      }

      if (e.target.closest("#ivSaveDraftBtn")) {
        const ta = document.getElementById("ivDraftTextarea");
        const inputs = readPromptInputsFromDOM();
        const draft = ta ? ta.value.trim() : "";
        saveEntry(ivState.selectedCompanyId, ivState.selectedQuestionId, { inputs, draft });
        renderInterviewTab();
        window.TrendPulseToast?.("💾 回答案を保存しました（下のまとめからいつでも見返せます）");
        return;
      }

      if (e.target.closest("#ivCopyFromCommonBtn")) {
        const commonEntry = getSavedEntry("__common__", ivState.selectedQuestionId);
        if (!commonEntry.draft && !Object.keys(commonEntry.inputs || {}).length) {
          window.TrendPulseToast?.("全社共通ベースにまだ保存がありません");
          return;
        }
        saveEntry(ivState.selectedCompanyId, ivState.selectedQuestionId, {
          inputs: { ...(commonEntry.inputs || {}) },
          draft: commonEntry.draft || "",
        });
        renderInterviewTab();
        window.TrendPulseToast?.("全社共通ベースから読み込みました");
        return;
      }

      if (e.target.closest("#ivDeleteCustomQBtn")) {
        const ws = ivState.getWorkspace();
        const list = ws.customInterviewQuestions?.[ivState.selectedCompanyId] || [];
        ws.customInterviewQuestions[ivState.selectedCompanyId] = list.filter(
          (x) => x.id !== ivState.selectedQuestionId
        );
        ivState.selectedQuestionId = "self_pr";
        ivState.saveWorkspace();
        renderInterviewTab();
        return;
      }

      if (e.target.closest("#ivTogglePracticeBtn")) {
        ivState.practiceHideAnswers = !ivState.practiceHideAnswers;
        renderInterviewTab();
      }
    });
  }

  window.InterviewPrepApp = {
    init: ({ getWorkspace, saveWorkspace }) => {
      ivState.getWorkspace = getWorkspace;
      ivState.saveWorkspace = saveWorkspace;
      bindInterviewEvents();
      renderInterviewTab();
    },
    render: renderInterviewTab,
    openForCompany: (companyId) => {
      ivState.selectedCompanyId = companyId || "__common__";
      renderInterviewTab();
    },
  };
})();
