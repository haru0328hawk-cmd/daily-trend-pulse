"""
Daily English Lesson Generator for TrendPulse + Daily English Suite.
Generates a fresh daily lesson (Reading, Listening, Speaking + 7-day testable items)
every day, optionally enriched with today's global/tech headlines.
Uses only Python standard library.
"""

from __future__ import annotations

import hashlib
import json
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

LESSON_BANK: list[dict[str, Any]] = [
    {
        "slug": "morning-routine",
        "theme_ja": "朝の習慣と1日の計画を英語で語る",
        "theme_en": "Morning Routines & Daily Planning",
        "level": "B1 / 日常・ビジネス基礎",
        "reading": {
            "title": "Starting the Day with Intention",
            "passage": (
                "Many productive people spend the first ten minutes of the morning reviewing their top three priorities. "
                "Instead of checking messages right away, they decide what truly matters before the day gets busy. "
                "This simple habit reduces stress and keeps their focus sharp until evening. "
                "Even a short daily reflection can make a noticeable difference over time."
            ),
            "translation_ja": (
                "生産性の高い人の多くは、朝の最初の10分間を使って最重要の優先事項3つを確認します。"
                "すぐにメッセージをチェックする代わりに、1日が忙しくなる前に本当に大切なことを決めるのです。"
                "このシンプルな習慣はストレスを減らし、夕方まで集中力を鋭く保ってくれます。"
                "毎日の短い振り返りであっても、時間が経つにつれてはっきりとした違いを生み出します。"
            ),
            "vocab": [
                {"word": "priority", "phonetic": "/praɪˈɔːrəti/", "ja": "優先事項", "example": "My top priority today is finishing the report."},
                {"word": "right away", "phonetic": "/raɪt əˈweɪ/", "ja": "すぐに、直ちに", "example": "I will look into the issue right away."},
                {"word": "noticeable", "phonetic": "/ˈnoʊtɪsəbl/", "ja": "はっきり分かる、顕著な", "example": "There was a noticeable improvement in efficiency."},
                {"word": "reflection", "phonetic": "/rɪˈflekʃn/", "ja": "振り返り、内省", "example": "A brief evening reflection helps me plan tomorrow."},
            ],
            "quiz": {
                "question": "本文によると、生産性の高い人は朝にまず何をしますか？",
                "choices": [
                    "すべてのメールにすぐ返信する",
                    "最重要の優先事項3つを確認する",
                    "1時間以上ニュースを読む",
                    "会議の予定をすべてキャンセルする",
                ],
                "answer_index": 1,
                "explanation": "1文目に 'spend the first ten minutes of the morning reviewing their top three priorities' とあります。",
            },
        },
        "listening": [
            {
                "en": "Before checking my phone, I always write down three goals for the day.",
                "ja": "スマホを見る前に、いつもその日の目標を3つ書き出します。",
                "hint": "write down = 書き出す",
                "choices": [
                    "スマホを見た後で目標を3つ決める",
                    "スマホを見る前にその日の目標を3つ書き出す",
                    "夜寝る前に3通のメールを送る",
                    "毎朝30分間スマホでニュースを読む",
                ],
                "answer_index": 1,
            },
            {
                "en": "Could we move the meeting to ten thirty so I have time to prepare?",
                "ja": "準備する時間を確保したいので、会議を10時半にずらせますか？",
                "hint": "move A to B = AをBに変更する",
                "choices": [
                    "会議を10時半にずらせるか尋ねている",
                    "会議を明日に延期したいと言っている",
                    "準備が終わったので10時に始めたいと言っている",
                    "会議をキャンセルしてほしいと頼んでいる",
                ],
                "answer_index": 0,
            },
        ],
        "speaking": [
            {
                "en": "My main focus today is to finish the presentation slides.",
                "ja": "今日の主な目標は、プレゼン資料を仕上げることです。",
                "situation": "朝会・1日の予定を共有するとき",
                "tip": "'main focus' と 'finish' をはっきり強めに発音しましょう。",
            },
            {
                "en": "That sounds like a great plan. Let's get started.",
                "ja": "いい計画ですね。さっそく始めましょう。",
                "situation": "提案に賛成して作業を始めるとき",
                "tip": "'sounds like a' をつなげて滑らかに読むと自然です。",
            },
        ],
    },
    {
        "slug": "dwpt-future",
        "theme_ja": "走行中ワイヤレス給電（DWPT）の未来を英語で説明",
        "theme_en": "Explaining Dynamic Wireless Power Transfer",
        "level": "B2 / 技術・エンジニアリング英語",
        "reading": {
            "title": "Charging Electric Vehicles While Driving",
            "passage": (
                "Dynamic wireless power transfer allows electric vehicles to receive energy directly from coils embedded beneath the road. "
                "Because the battery charges continuously on highways, vehicles can use smaller and lighter battery packs. "
                "Engineers are working hard to maintain high transfer efficiency even when a car shifts slightly off the center lane. "
                "If deployment costs decrease, this technology could remove range anxiety for long-distance drivers."
            ),
            "translation_ja": (
                "走行中ワイヤレス給電（DWPT）により、電気自動車は道路下に埋め込まれたコイルから直接エネルギーを受け取ることができます。"
                "高速道路でバッテリーが連続的に充電されるため、車両はより小型で軽量なバッテリーパックを使用できます。"
                "技術者たちは、車が車線の中央からわずかにずれても高い伝送効率を維持できるよう取り組んでいます。"
                "導入コストが下がれば、この技術は長距離ドライバーの航続距離不安を解消できる可能性があります。"
            ),
            "vocab": [
                {"word": "embedded", "phonetic": "/ɪmˈbedɪd/", "ja": "埋め込まれた", "example": "Sensors are embedded inside the pavement."},
                {"word": "continuously", "phonetic": "/kənˈtɪnjuəsli/", "ja": "連続的に、絶えず", "example": "Power is supplied continuously during travel."},
                {"word": "efficiency", "phonetic": "/ɪˈfɪʃnsi/", "ja": "効率", "example": "Our prototype achieved 93 percent efficiency."},
                {"word": "range anxiety", "phonetic": "/reɪndʒ æŋˈzaɪəti/", "ja": "（EVの）航続距離不安、電欠の不安", "example": "Faster charging helps reduce range anxiety."},
            ],
            "quiz": {
                "question": "本文で挙げられている DWPT の利点として正しいものはどれですか？",
                "choices": [
                    "車両により大きく重いバッテリーを搭載できる",
                    "小型で軽量なバッテリーパックを使えるようになる",
                    "ガソリンエンジンとの併用が必須になる",
                    "高速道路の制限速度を2倍にできる",
                ],
                "answer_index": 1,
                "explanation": "2文目に 'vehicles can use smaller and lighter battery packs' とあります。",
            },
        },
        "listening": [
            {
                "en": "The coils underneath the road transfer power wirelessly as the car moves.",
                "ja": "道路の下にあるコイルが、車の走行中にワイヤレスで電力を送ります。",
                "hint": "underneath = 〜の下に / transfer power = 電力を送る",
                "choices": [
                    "駐車中のみ道路下コイルから充電する",
                    "車の走行中に道路下のコイルが無線で電力を送る",
                    "車の屋根のソーラーパネルが電力を送る",
                    "ケーブルを接続して急速充電する",
                ],
                "answer_index": 1,
            },
            {
                "en": "Maintaining high efficiency under misalignment remains a key engineering challenge.",
                "ja": "位置ずれがある状態で高い効率を保つことは、依然として重要な技術課題です。",
                "hint": "misalignment = 位置ずれ / remains = 〜のままである",
                "choices": [
                    "位置ずれ時の高効率維持は依然として重要な技術課題だ",
                    "位置ずれの問題はすでに完全に解決されている",
                    "効率よりも見た目のデザインが最優先だ",
                    "位置ずれすると自動的に停車する仕組みだ",
                ],
                "answer_index": 0,
            },
        ],
        "speaking": [
            {
                "en": "This system charges electric vehicles wirelessly while they are driving.",
                "ja": "このシステムは電気自動車を走行中にワイヤレスで充電します。",
                "situation": "国際学会や海外の同僚に研究テーマを紹介するとき",
                "tip": "'wirelessly' の発音（ワイアレスリー）をクリアに区切って言いましょう。",
            },
            {
                "en": "Our goal is to keep the power transfer efficiency above ninety percent.",
                "ja": "私たちの目標は、電力伝送効率を90%以上に保つことです。",
                "situation": "技術プレゼンで目標スペックを述べるとき",
                "tip": "'above ninety percent' を少し強調して伝えると説得力が増します。",
            },
        ],
    },
    {
        "slug": "power-electronics-sic",
        "theme_ja": "パワー半導体（SiC・GaN）の進化を英語で語る",
        "theme_en": "Wide-Bandgap Power Semiconductors",
        "level": "B2 / 技術・エンジニアリング英語",
        "reading": {
            "title": "Why SiC and GaN Are Transforming Power Conversion",
            "passage": (
                "Silicon carbide and gallium nitride are rapidly replacing traditional silicon in modern power electronics. "
                "These wide-bandgap materials can operate at higher voltages, temperatures, and switching frequencies. "
                "As a result, inverters and power supplies become significantly smaller while wasting far less heat. "
                "From electric vehicles to data centers, demand for these compact converters continues to surge worldwide."
            ),
            "translation_ja": (
                "炭化ケイ素（SiC）や窒化ガリウム（GaN）は、現代のパワーエレクトロニクスにおいて従来のシリコンを急速に置き換えています。"
                "これらのワイドバンドギャップ材料は、より高い電圧・温度・スイッチング周波数で動作できます。"
                "その結果、インバータや電源装置は発熱損失を大幅に減らしつつ、はるかに小型化できます。"
                "電気自動車からデータセンターまで、これらの小型変換器への需要は世界中で急増し続けています。"
            ),
            "vocab": [
                {"word": "replace", "phonetic": "/rɪˈpleɪs/", "ja": "〜に取って代わる、置き換える", "example": "SiC devices are replacing older silicon switches."},
                {"word": "significantly", "phonetic": "/sɪɡˈnɪfɪkəntli/", "ja": "大幅に、著しく", "example": "Switching losses dropped significantly."},
                {"word": "compact", "phonetic": "/kəmˈpækt/", "ja": "小型の、コンパクトな", "example": "High frequency allows a more compact inductor."},
                {"word": "surge", "phonetic": "/sɜːrdʒ/", "ja": "急増する、急上昇する", "example": "Global demand for EV inverters has surged."},
            ],
            "quiz": {
                "question": "SiCやGaNを使うことで電源装置やインバータはどう変わりますか？",
                "choices": [
                    "大きくなり、発熱が増える",
                    "発熱損失が減り、大幅に小型化できる",
                    "低い周波数でしか動作できなくなる",
                    "データセンターでは使えなくなる",
                ],
                "answer_index": 1,
                "explanation": "3文目に 'become significantly smaller while wasting far less heat' とあります。",
            },
        },
        "listening": [
            {
                "en": "Higher switching frequencies allow us to shrink the size of passive components.",
                "ja": "スイッチング周波数を高めることで、受動部品のサイズを小さくできます。",
                "hint": "shrink = 小さくする / passive components = 受動部品（コイル・コンデンサなど）",
                "choices": [
                    "周波数を上げると受動部品を小型化できる",
                    "周波数を下げると部品が小さくなる",
                    "受動部品は周波数と無関係である",
                    "スイッチング周波数は低く保つべきだ",
                ],
                "answer_index": 0,
            },
            {
                "en": "Reducing thermal loss is essential for reliable inverter design.",
                "ja": "熱損失を減らすことは、信頼性の高いインバータ設計に不可欠です。",
                "hint": "thermal loss = 熱損失 / essential = 不可欠な",
                "choices": [
                    "信頼性の高いインバータ設計には熱損失の低減が不可欠だ",
                    "熱損失を増やすと信頼性が上がる",
                    "インバータ設計ではコストだけを考えればよい",
                    "熱損失は冷却ファンだけで常にゼロにできる",
                ],
                "answer_index": 0,
            },
        ],
        "speaking": [
            {
                "en": "Silicon carbide reduces switching loss and improves overall efficiency.",
                "ja": "SiCはスイッチング損失を減らし、全体効率を向上させます。",
                "situation": "技術ミーティングでデバイス選定の理由を説明するとき",
                "tip": "'reduces' と 'improves' の動詞にリズムを置くと聞き取りやすくなります。",
            },
            {
                "en": "We tested the converter under full load to verify thermal stability.",
                "ja": "熱安定性を検証するため、全負荷条件でコンバータをテストしました。",
                "situation": "実験結果を報告するとき",
                "tip": "'under full load'（全負荷で）を一息でつなげて発音しましょう。",
            },
        ],
    },
    {
        "slug": "meeting-opinions",
        "theme_ja": "会議で丁寧に意見を伝え・質問する英語",
        "theme_en": "Sharing Opinions & Asking Questions in Meetings",
        "level": "B1 / ビジネスコミュニケーション",
        "reading": {
            "title": "Speaking Up Clearly in International Meetings",
            "passage": (
                "Joining an English meeting can feel intimidating when everyone speaks quickly. "
                "However, using short transition phrases makes it much easier to enter the conversation naturally. "
                "Starting with 'May I add a quick point?' signals respect while claiming your turn to speak. "
                "Clear structure matters far more than using complicated vocabulary."
            ),
            "translation_ja": (
                "みんなが早口で話す英語の会議に参加するのは気後れすることがあります。"
                "しかし、短い切り出しフレーズを使えば、会話に自然に入るのがずっと簡単になります。"
                "「少し付け加えてもいいですか？」と切り出すことで、敬意を示しつつ発言の順番を得られます。"
                "難しい語彙を使うことよりも、分かりやすい構成のほうがはるかに重要です。"
            ),
            "vocab": [
                {"word": "intimidating", "phonetic": "/ɪnˈtɪmɪdeɪtɪŋ/", "ja": "気後れさせる、威圧的な", "example": "Speaking in front of a large crowd can be intimidating."},
                {"word": "transition", "phonetic": "/trænˈzɪʃn/", "ja": "移行、つなぎ", "example": "Good transition phrases keep listeners engaged."},
                {"word": "signal", "phonetic": "/ˈsɪɡnəl/", "ja": "合図する、示す", "example": "A brief pause signals that you finished your point."},
                {"word": "complicated", "phonetic": "/ˈkɑːmplɪkeɪtɪd/", "ja": "複雑な", "example": "Avoid complicated sentences during Q&A."},
            ],
            "quiz": {
                "question": "筆者が国際会議で最も重要だと述べていることは何ですか？",
                "choices": [
                    "できるだけ難しい単語をたくさん使うこと",
                    "分かりやすい構成で話すこと",
                    "他の人より速く話すこと",
                    "質問が終わるまで一切発言しないこと",
                ],
                "answer_index": 1,
                "explanation": "最後の文に 'Clear structure matters far more than using complicated vocabulary' とあります。",
            },
        },
        "listening": [
            {
                "en": "May I jump in for a second? I have a quick question about the schedule.",
                "ja": "少しよろしいですか？スケジュールについて簡単な質問があります。",
                "hint": "jump in = 話に入る・口を挟む",
                "choices": [
                    "スケジュールについて簡単な質問があるため発言を求めている",
                    "会議を今すぐ終了したいと伝えている",
                    "新しいメンバーを紹介しようとしている",
                    "資料の誤字を指摘している",
                ],
                "answer_index": 0,
            },
            {
                "en": "Just to make sure I understood correctly, we are launching next Friday, right?",
                "ja": "念のため確認ですが、公開は来週の金曜日で合っていますよね？",
                "hint": "Just to make sure = 念のため確認ですが",
                "choices": [
                    "来週の金曜日に公開で合っているか確認している",
                    "今週の金曜日に締め切りを変更した",
                    "公開を中止することを提案している",
                    "金曜日は休みなので別の日を希望している",
                ],
                "answer_index": 0,
            },
        ],
        "speaking": [
            {
                "en": "From my perspective, this approach is both practical and cost-effective.",
                "ja": "私の見解では、この手法は実用的かつコスト効率が高いです。",
                "situation": "会議で自分の意見を述べるとき",
                "tip": "'From my perspective' の後に軽く一拍置くと落ち着いた印象になります。",
            },
            {
                "en": "Could you elaborate a little more on that last point?",
                "ja": "最後の点についてもう少し詳しく説明していただけますか？",
                "situation": "相手の話を深掘りしたいとき",
                "tip": "'elaborate' は「イラバレィト」のように第2音節に強勢を置きます。",
            },
        ],
    },
    {
        "slug": "ai-daily-life",
        "theme_ja": "生成AIと働き方の変化を英語で読む",
        "theme_en": "How AI Assistants Reshape Everyday Work",
        "level": "B1-B2 / テクノロジー・トレンド",
        "reading": {
            "title": "Collaborating Effectively with AI Tools",
            "passage": (
                "AI assistants are becoming everyday partners for summarizing articles, drafting emails, and exploring new ideas. "
                "The biggest time savings happen when people give clear context and double-check important facts. "
                "Rather than replacing human judgment, these tools free up hours for creative problem solving. "
                "Learning how to ask better questions is quickly becoming a core skill in every industry."
            ),
            "translation_ja": (
                "AIアシスタントは、記事の要約、メールの下書き、新しいアイデアの探索において日常的なパートナーになりつつあります。"
                "最大の時短効果は、明確な背景情報を与え、重要な事実を二重チェックするときに生まれます。"
                "人間の判断を置き換えるのではなく、創造的な問題解決のための時間を生み出してくれます。"
                "より良い質問の仕方を学ぶことは、あらゆる業界で急速に中核スキルになりつつあります。"
            ),
            "vocab": [
                {"word": "summarize", "phonetic": "/ˈsʌməraɪz/", "ja": "要約する", "example": "Please summarize the key findings in three bullets."},
                {"word": "context", "phonetic": "/ˈkɑːntekst/", "ja": "文脈、背景情報", "example": "Giving clear context leads to better answers."},
                {"word": "judgment", "phonetic": "/ˈdʒʌdʒmənt/", "ja": "判断力", "example": "Final decisions still rely on human judgment."},
                {"word": "free up", "phonetic": "/friː ʌp/", "ja": "（時間・枠を）空ける、確保する", "example": "Automation frees up time for deep research."},
            ],
            "quiz": {
                "question": "AIツールで最大の時短効果を得るために大切なことは何ですか？",
                "choices": [
                    "結果を確認せずそのまま使うこと",
                    "明確な背景情報を与え、重要な事実を確認すること",
                    "できるだけ短い1単語だけで指示すること",
                    "毎日新しいツールに乗り換えること",
                ],
                "answer_index": 1,
                "explanation": "2文目に 'give clear context and double-check important facts' とあります。",
            },
        },
        "listening": [
            {
                "en": "Automating routine tasks gives our team more time for innovation.",
                "ja": "定型業務を自動化することで、チームはイノベーションにより多くの時間を使えます。",
                "hint": "routine tasks = 定型業務",
                "choices": [
                    "定型業務の自動化によりイノベーションに使える時間が増える",
                    "自動化によってチームの人数が半分になった",
                    "定型業務はすべて手作業で行うべきだ",
                    "イノベーションには自動化の知識が不要だ",
                ],
                "answer_index": 0,
            },
            {
                "en": "Always verify technical numbers against the original source.",
                "ja": "技術的な数値は必ず元の出典と照らし合わせて確認してください。",
                "hint": "verify A against B = AをBと照合して確認する",
                "choices": [
                    "技術的な数値は必ず元の出典と照合して確認する",
                    "数値はおおよその推測で問題ない",
                    "出典は最後にまとめて削除する",
                    "技術データは共有してはいけない",
                ],
                "answer_index": 0,
            },
        ],
        "speaking": [
            {
                "en": "I use AI tools to summarize long articles and save time.",
                "ja": "長い記事を要約して時間を節約するためにAIツールを使っています。",
                "situation": "普段の仕事の工夫を話すとき",
                "tip": "'summarize long articles' のリズムを意識して滑らかに言いましょう。",
            },
            {
                "en": "Let's double-check the data before we share the final report.",
                "ja": "最終レポートを共有する前にデータを二重チェックしましょう。",
                "situation": "提出前の確認を呼びかけるとき",
                "tip": "'double-check' をはっきり言うと丁寧かつ頼もしく聞こえます。",
            },
        ],
    },
    {
        "slug": "travel-cafe",
        "theme_ja": "海外旅行・カフェやレストランで自然に注文する",
        "theme_en": "Natural Conversations While Traveling",
        "level": "A2-B1 / 日常・旅行英会話",
        "reading": {
            "title": "Ordering Like a Local Abroad",
            "passage": (
                "Traveling abroad becomes much more enjoyable when you feel comfortable chatting with locals. "
                "At a coffee shop, saying 'Could I get an iced latte to go?' sounds polite and natural. "
                "If you are unsure what to pick, asking for the staff's recommendation is a great icebreaker. "
                "Most people appreciate a friendly smile far more than perfect grammar."
            ),
            "translation_ja": (
                "地元の人と気軽に話せるようになると、海外旅行はぐっと楽しくなります。"
                "カフェでは 'Could I get an iced latte to go?' と言うと、丁寧で自然に聞こえます。"
                "何を選ぶか迷ったら、店員さんのおすすめを聞くのが会話のきっかけとして最適です。"
                "ほとんどの人は完璧な文法よりも、親しみやすい笑顔をずっと喜んでくれます。"
            ),
            "vocab": [
                {"word": "to go", "phonetic": "/tuː ɡoʊ/", "ja": "持ち帰りで（テイクアウト）", "example": "I'll have a sandwich to go, please."},
                {"word": "recommendation", "phonetic": "/ˌrekəmenˈdeɪʃn/", "ja": "おすすめ、推薦", "example": "Do you have any recommendations?"},
                {"word": "icebreaker", "phonetic": "/ˈaɪsbreɪkər/", "ja": "場を和ませる一言・きっかけ", "example": "Asking about local food is a great icebreaker."},
                {"word": "appreciate", "phonetic": "/əˈpriːʃieɪt/", "ja": "感謝する、ありがたく思う", "example": "I really appreciate your help."},
            ],
            "quiz": {
                "question": "注文に迷ったとき、本文では何をすすめていますか？",
                "choices": [
                    "メニューの一番高い料理を頼む",
                    "店員さんにおすすめを聞く",
                    "別の店に移動する",
                    "何も注文せず席に座る",
                ],
                "answer_index": 1,
                "explanation": "3文目に 'asking for the staff's recommendation is a great icebreaker' とあります。",
            },
        },
        "listening": [
            {
                "en": "Could I get a medium iced coffee with oat milk to go, please?",
                "ja": "オーツミルク入りのアイスコーヒーのMサイズを持ち帰りでお願いします。",
                "hint": "with oat milk = オーツミルク入りで",
                "choices": [
                    "店内でホットコーヒーを飲みたい",
                    "オーツミルク入りアイスコーヒーMを持ち帰りで注文している",
                    "コーヒーを2杯注文している",
                    "砂糖を多めにしてほしいと頼んでいる",
                ],
                "answer_index": 1,
            },
            {
                "en": "Excuse me, could you tell me how to get to the nearest subway station?",
                "ja": "すみません、最寄りの地下鉄の駅への行き方を教えていただけますか？",
                "hint": "how to get to 〜 = 〜への行き方",
                "choices": [
                    "最寄りの地下鉄駅への行き方を尋ねている",
                    "地下鉄の終電の時間を聞いている",
                    "切符の買い方を尋ねている",
                    "タクシーを呼んでほしいと頼んでいる",
                ],
                "answer_index": 0,
            },
        ],
        "speaking": [
            {
                "en": "What would you recommend on the menu today?",
                "ja": "今日のメニューでおすすめは何ですか？",
                "situation": "カフェやレストランで注文に迷ったとき",
                "tip": "'would you' は「ウッジュ」のように軽くつなげると自然です。",
            },
            {
                "en": "Thank you so much. I really appreciate your help.",
                "ja": "本当にありがとうございます。助かりました。",
                "situation": "親切にしてもらったときのお礼",
                "tip": "'really appreciate' に気持ちを込めて少しゆっくり発音しましょう。",
            },
        ],
    },
    {
        "slug": "research-presentation",
        "theme_ja": "研究・プロジェクト成果を英語で簡潔に発表する",
        "theme_en": "Presenting Research & Project Results",
        "level": "B2 / 学会・プレゼン英語",
        "reading": {
            "title": "Structuring a Memorable Technical Talk",
            "passage": (
                "A strong technical presentation starts by explaining why the problem matters in plain language. "
                "Listeners quickly lose track when slides are crowded with equations and tiny labels. "
                "Highlight one main takeaway per slide and connect each graph directly to your conclusion. "
                "Ending with clear future work invites constructive questions from the audience."
            ),
            "translation_ja": (
                "優れた技術プレゼンは、なぜその問題が重要なのかを平易な言葉で説明することから始まります。"
                "スライドが数式や小さな文字でぎっしり詰まっていると、聴衆はすぐに話を見失ってしまいます。"
                "1枚のスライドにつき主要なメッセージを1つに絞り、各グラフを結論に直接結びつけましょう。"
                "明確な今後の課題で締めくくると、聴衆から建設的な質問を引き出せます。"
            ),
            "vocab": [
                {"word": "lose track", "phonetic": "/luːz træk/", "ja": "見失う、ついていけなくなる", "example": "Avoid jargon so the audience won't lose track."},
                {"word": "takeaway", "phonetic": "/ˈteɪkəweɪ/", "ja": "要点、持ち帰るべきメッセージ", "example": "The key takeaway is a 20 percent reduction in size."},
                {"word": "conclusion", "phonetic": "/kənˈkluːʒn/", "ja": "結論", "example": "All experiments support our main conclusion."},
                {"word": "constructive", "phonetic": "/kənˈstrʌktɪv/", "ja": "建設的な", "example": "We received constructive feedback from reviewers."},
            ],
            "quiz": {
                "question": "聴衆が話を見失わないために、本文で推奨されているスライドの作り方は？",
                "choices": [
                    "すべての数式を1枚にまとめる",
                    "1枚のスライドにつき主要なメッセージを1つに絞る",
                    "グラフは使わず文章だけで説明する",
                    "結論は最後まで一切言わない",
                ],
                "answer_index": 1,
                "explanation": "3文目に 'Highlight one main takeaway per slide' とあります。",
            },
        },
        "listening": [
            {
                "en": "As you can see in this graph, the proposed method outperforms the conventional design.",
                "ja": "このグラフから分かるように、提案手法は従来設計を上回る性能を示しています。",
                "hint": "outperform = 〜の性能を上回る / conventional = 従来の",
                "choices": [
                    "提案手法が従来設計を上回る性能を示している",
                    "従来設計のほうが提案手法より優れている",
                    "両者の性能に差はほとんどない",
                    "グラフのデータが不足している",
                ],
                "answer_index": 0,
            },
            {
                "en": "Thank you for your attention. I would be happy to answer any questions.",
                "ja": "ご清聴ありがとうございました。ご質問があれば喜んでお答えします。",
                "hint": "be happy to 〜 = 喜んで〜する",
                "choices": [
                    "発表を締めくくり質疑応答を受け付けている",
                    "発表をこれから始めようとしている",
                    "時間が足りないので質問を断っている",
                    "次の発表者を紹介している",
                ],
                "answer_index": 0,
            },
        ],
        "speaking": [
            {
                "en": "Today I would like to share our latest experimental results.",
                "ja": "本日は私たちの最新の実験結果をご紹介したいと思います。",
                "situation": "英語プレゼンの導入",
                "tip": "'would like to' を滑らかに言い、'latest experimental results' を明瞭に発音しましょう。",
            },
            {
                "en": "That is a very interesting question. Let me explain our approach.",
                "ja": "とても興味深いご質問ですね。私たちのアプローチをご説明します。",
                "situation": "質疑応答（Q&A）で落ち着いて答えるとき",
                "tip": "冒頭でワンクッション置くことで、考える時間を自然に作れます。",
            },
        ],
    },
    {
        "slug": "health-sleep",
        "theme_ja": "睡眠と集中力の関係を英語で読む・話す",
        "theme_en": "Sleep Quality & Memory Consolidation",
        "level": "B1 / ライフスタイル・科学",
        "reading": {
            "title": "Why Good Sleep Boosts Learning",
            "passage": (
                "Getting enough sleep is one of the most effective ways to strengthen long-term memory. "
                "While you rest, your brain replays new information and moves it into stable storage. "
                "Reviewing vocabulary for just ten minutes before bed often works better than cramming for hours. "
                "Consistent sleep schedules keep both your energy and motivation steady throughout the week."
            ),
            "translation_ja": (
                "十分な睡眠をとることは、長期記憶を強化する最も効果的な方法のひとつです。"
                "休んでいる間に、脳は新しい情報を再生し、安定した記憶領域へと移します。"
                "寝る前にたった10分間単語を復習するほうが、何時間も詰め込むより効果が高いことがよくあります。"
                "規則正しい睡眠リズムは、1週間を通してエネルギーとモチベーションの両方を安定させます。"
            ),
            "vocab": [
                {"word": "strengthen", "phonetic": "/ˈstreŋθn/", "ja": "強化する", "example": "Spaced review strengthens memory retention."},
                {"word": "storage", "phonetic": "/ˈstɔːrɪdʒ/", "ja": "保存、記憶領域", "example": "Sleep transfers memories into long-term storage."},
                {"word": "cram", "phonetic": "/kræm/", "ja": "詰め込み勉強をする", "example": "Cramming the night before an exam rarely works well."},
                {"word": "consistent", "phonetic": "/kənˈsɪstənt/", "ja": "一貫した、規則正しい", "example": "Consistent daily practice brings big results."},
            ],
            "quiz": {
                "question": "本文によると、記憶の定着に効果的な学習方法はどれですか？",
                "choices": [
                    "テスト前夜に徹夜で詰め込む",
                    "寝る前に10分ほど復習し、しっかり睡眠をとる",
                    "1週間に1回だけ5時間勉強する",
                    "睡眠時間を削って朝早く起きる",
                ],
                "answer_index": 1,
                "explanation": "3文目に 'Reviewing vocabulary for just ten minutes before bed often works better than cramming' とあります。",
            },
        },
        "listening": [
            {
                "en": "Practicing for fifteen minutes every day is better than studying once a week.",
                "ja": "週に1回勉強するよりも、毎日15分練習するほうが効果的です。",
                "hint": "once a week = 週に1回",
                "choices": [
                    "週1回まとめて勉強するほうが効果的だ",
                    "毎日15分続けるほうが週1回の勉強より効果的だ",
                    "1日15分では短すぎて意味がない",
                    "週末だけ勉強すれば十分だ",
                ],
                "answer_index": 1,
            },
            {
                "en": "Reviewing what you learned a week ago helps lock it into memory.",
                "ja": "1週間前に学んだことを復習すると、記憶にしっかり定着します。",
                "hint": "lock into memory = 記憶に定着させる",
                "choices": [
                    "1週間前の内容を復習すると記憶に定着しやすい",
                    "1週間前の内容は忘れてもよい",
                    "復習は当日だけで十分である",
                    "新しい内容だけを毎日増やすべきだ",
                ],
                "answer_index": 0,
            },
        ],
        "speaking": [
            {
                "en": "Consistency is the key to improving my English speaking skills.",
                "ja": "継続こそが英語のスピーキング力を伸ばす鍵です。",
                "situation": "語学学習のコツを語るとき",
                "tip": "'Consistency'（コンシステンシー）の 'sis' を強めに発音しましょう。",
            },
            {
                "en": "I try to get at least seven hours of sleep every night.",
                "ja": "毎晩少なくとも7時間は寝るように心がけています。",
                "situation": "日常の健康習慣について話すとき",
                "tip": "'at least seven hours' をひとつの塊としてスムーズにつなげましょう。",
            },
        ],
    },
    {
        "slug": "renewable-grid",
        "theme_ja": "再生可能エネルギーとスマートグリッドの動向",
        "theme_en": "Renewable Energy & Smart Grid Storage",
        "level": "B2 / エネルギー・テクノロジー",
        "reading": {
            "title": "Balancing Solar Power with Smart Batteries",
            "passage": (
                "As solar and wind generation expand, power grids must handle sudden changes in weather. "
                "Bidirectional inverters let electric vehicles act as mobile batteries that support homes during peak hours. "
                "Smart control algorithms coordinate thousands of distributed units to keep grid frequency stable. "
                "This shift turns passive electricity consumers into active participants in clean energy."
            ),
            "translation_ja": (
                "太陽光や風力発電が拡大するにつれ、電力網は天候の急変に対応しなければなりません。"
                "双方向インバータにより、電気自動車はピーク時間帯に家庭を支える移動式バッテリーとして機能します。"
                "スマート制御アルゴリズムが数千台の分散電源を協調制御し、系統周波数を安定に保ちます。"
                "この変化は、受け身の電力消費者をクリーンエネルギーの能動的な参加者へと変えています。"
            ),
            "vocab": [
                {"word": "bidirectional", "phonetic": "/ˌbaɪdəˈrekʃənl/", "ja": "双方向の", "example": "Bidirectional chargers enable Vehicle-to-Home power flow."},
                {"word": "peak hours", "phonetic": "/piːk ˈaʊərz/", "ja": "ピーク時間帯", "example": "Electricity prices rise during evening peak hours."},
                {"word": "coordinate", "phonetic": "/koʊˈɔːrdɪneɪt/", "ja": "協調させる、調整する", "example": "Software coordinates battery charging across the city."},
                {"word": "participant", "phonetic": "/pɑːrˈtɪsɪpənt/", "ja": "参加者", "example": "Households become active participants in the grid."},
            ],
            "quiz": {
                "question": "双方向インバータによって電気自動車（EV）はどのような役割を果たせますか？",
                "choices": [
                    "ピーク時間帯に家庭を支える移動式バッテリーになる",
                    "天候を人工的に変えられる",
                    "送電線を不要にする",
                    "夜間だけ走行できるようになる",
                ],
                "answer_index": 0,
                "explanation": "2文目に 'act as mobile batteries that support homes during peak hours' とあります。",
            },
        },
        "listening": [
            {
                "en": "Bidirectional charging lets electric cars send stored energy back to the grid.",
                "ja": "双方向充電により、EVは蓄えた電力を電力網へ戻すことができます。",
                "hint": "send A back to B = AをBへ戻す",
                "choices": [
                    "EVは充電専用で放電はできない",
                    "双方向充電でEVから電力網へ電力を戻せる",
                    "電力網がEVを自動で運転する",
                    "双方向充電は太陽光発電では使えない",
                ],
                "answer_index": 1,
            },
            {
                "en": "Keeping grid frequency stable requires fast response from power converters.",
                "ja": "系統周波数を安定に保つには、電力変換器からの高速な応答が必要です。",
                "hint": "grid frequency = 系統周波数 / fast response = 高速応答",
                "choices": [
                    "系統周波数の安定には電力変換器の高速応答が必要だ",
                    "系統周波数は常に手動で調整する",
                    "電力変換器は遅いほうが安定する",
                    "周波数の安定は発電量と関係ない",
                ],
                "answer_index": 0,
            },
        ],
        "speaking": [
            {
                "en": "Electric vehicles can also serve as flexible energy storage for homes.",
                "ja": "電気自動車は家庭向けの柔軟な蓄電池としても機能します。",
                "situation": "V2Hやエネルギー分野のトレンドを語るとき",
                "tip": "'serve as'（〜として機能する）は技術英語で非常に便利な表現です。",
            },
            {
                "en": "Clean energy requires both smarter hardware and better control software.",
                "ja": "クリーンエネルギーには、より賢いハードウェアと優れた制御ソフトの両方が必要です。",
                "situation": "技術動向をまとめるとき",
                "tip": "'both A and B' の対比をリズムよく強調しましょう。",
            },
        ],
    },
    {
        "slug": "weekend-hobbies",
        "theme_ja": "週末の過ごし方や趣味を自然に話す英会話",
        "theme_en": "Talking About Weekends & Hobbies",
        "level": "A2-B1 / 日常英会話",
        "reading": {
            "title": "Making Small Talk Effortlessly",
            "passage": (
                "Small talk before a meeting helps build trust with coworkers around the world. "
                "Asking 'Did you do anything fun over the weekend?' opens the door to a relaxed conversation. "
                "Even if you just stayed home and watched a movie, adding one small detail keeps the chat going. "
                "Showing genuine curiosity about the other person always leaves a warm impression."
            ),
            "translation_ja": (
                "会議前のちょっとした雑談は、世界中の同僚との信頼関係を築くのに役立ちます。"
                "「週末は何か楽しいことをしましたか？」と尋ねると、リラックスした会話のきっかけになります。"
                "家で映画を見ただけだとしても、小さなエピソードを1つ添えるだけで会話が続きます。"
                "相手に純粋な関心を示すことは、いつでも温かい印象を残します。"
            ),
            "vocab": [
                {"word": "small talk", "phonetic": "/smɔːl tɔːk/", "ja": "雑談、世間話", "example": "Two minutes of small talk warms up the room."},
                {"word": "relaxed", "phonetic": "/rɪˈlækst/", "ja": "リラックスした、くつろいだ", "example": "We had a relaxed chat over lunch."},
                {"word": "genuine", "phonetic": "/ˈdʒenjuɪn/", "ja": "本物の、心からの", "example": "She showed genuine interest in our project."},
                {"word": "impression", "phonetic": "/ɪmˈpreʃn/", "ja": "印象", "example": "A warm greeting makes a great first impression."},
            ],
            "quiz": {
                "question": "家でゆっくり過ごした週末でも会話を続けるコツとして挙げられているのは？",
                "choices": [
                    "嘘の旅行話を作る",
                    "小さな詳細・エピソードを1つ添える",
                    "すぐ仕事の話に切り替える",
                    "何も答えず笑うだけにする",
                ],
                "answer_index": 1,
                "explanation": "3文目に 'adding one small detail keeps the chat going' とあります。",
            },
        },
        "listening": [
            {
                "en": "I mostly relaxed at home and tried cooking a new pasta recipe.",
                "ja": "ほとんど家でゆっくりして、新しいパスタのレシピに挑戦しました。",
                "hint": "mostly = ほとんど / try cooking = 料理に挑戦する",
                "choices": [
                    "海外旅行に行ってきた",
                    "家でゆっくりして新しいパスタ料理に挑戦した",
                    "週末はずっと残業していた",
                    "レストランでパスタを食べた",
                ],
                "answer_index": 1,
            },
            {
                "en": "Have you seen any good movies or series lately?",
                "ja": "最近なにか面白い映画やドラマを見ましたか？",
                "hint": "lately = 最近",
                "choices": [
                    "最近おすすめの映画やドラマがあるか聞いている",
                    "映画館の場所を尋ねている",
                    "今夜一緒に映画を見に行こうと誘っている",
                    "映画のチケットを買ってほしいと頼んでいる",
                ],
                "answer_index": 0,
            },
        ],
        "speaking": [
            {
                "en": "I spent a quiet weekend catching up on some reading and coffee.",
                "ja": "コーヒーを飲みながら溜まっていた読書をして静かな週末を過ごしました。",
                "situation": "月曜日に週末の過ごし方を聞かれたとき",
                "tip": "'catching up on'（溜まっていた〜を片付ける）はネイティブ定番表現です。",
            },
            {
                "en": "That sounds awesome! How did you like it?",
                "ja": "それは最高ですね！どうでしたか？",
                "situation": "相手の話に明るくリアクションするとき",
                "tip": "'How did you like it?' は感想を聞く自然なフレーズです。",
            },
        ],
    },
]


def _pick_lesson_index(edition_date: str) -> int:
    """Deterministic daily rotation based on calendar date so every day gets a new lesson."""
    try:
        dt = date.fromisoformat(edition_date)
        return dt.toordinal() % len(LESSON_BANK)
    except ValueError:
        h = int(hashlib.sha1(edition_date.encode("utf-8")).hexdigest(), 16)
        return h % len(LESSON_BANK)


def _extract_news_bonus(world_articles: list[dict[str, Any]] | None) -> list[dict[str, str]]:
    """Pull up to 3 real English headlines from today's world/DWPT/power-electronics feed as live reading practice."""
    if not world_articles:
        return []
    preferred = [
        a for a in world_articles
        if a.get("category") in ("dwpt", "power_electronics", "tech", "top")
        and a.get("title")
        and not a.get("title", "").startswith("[")
    ]
    out: list[dict[str, str]] = []
    seen_cats: set[str] = set()
    for art in preferred:
        cat = art.get("category", "tech")
        if len(out) < 3 and (cat not in seen_cats or len(preferred) < 4):
            seen_cats.add(cat)
            out.append(
                {
                    "title": art.get("title", ""),
                    "summary": art.get("summary", ""),
                    "source": art.get("source", ""),
                    "category": cat,
                    "url": art.get("url", ""),
                }
            )
        if len(out) >= 3:
            break
    return out


def generate_daily_english_lesson(
    edition_date: str | None = None,
    world_articles: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Build today's complete English lesson with Reading, Listening, Speaking, and 7-day testable items."""
    now_local = datetime.now().astimezone()
    target_date = edition_date or now_local.strftime("%Y-%m-%d")
    idx = _pick_lesson_index(target_date)
    tpl = LESSON_BANK[idx]

    # Build 6 structured testable items (2 Reading/Vocab, 2 Listening, 2 Speaking)
    # Every item gets a unique date-scoped ID so the 7-day spaced repetition scheduler tracks each day's study accurately.
    vocab_items = tpl["reading"]["vocab"]
    test_items: list[dict[str, Any]] = []

    # 1. Reading comprehension question
    test_items.append(
        {
            "id": f"{target_date}-read-1",
            "date": target_date,
            "skill": "reading",
            "skill_label": "📖 読む",
            "prompt": tpl["reading"]["quiz"]["question"],
            "context_en": tpl["reading"]["title"],
            "choices": tpl["reading"]["quiz"]["choices"],
            "answer_index": tpl["reading"]["quiz"]["answer_index"],
            "answer_text": tpl["reading"]["quiz"]["choices"][tpl["reading"]["quiz"]["answer_index"]],
            "explanation": tpl["reading"]["quiz"]["explanation"],
        }
    )

    # 2. Vocabulary meaning check (using the first 4 vocab words of the day as choices)
    if len(vocab_items) >= 4:
        target_v = vocab_items[0]
        test_items.append(
            {
                "id": f"{target_date}-read-2",
                "date": target_date,
                "skill": "reading",
                "skill_label": "📖 語彙",
                "prompt": f"英単語「{target_v['word']}」の意味として正しいものは？",
                "context_en": target_v["example"],
                "choices": [v["ja"] for v in vocab_items[:4]],
                "answer_index": 0,
                "answer_text": target_v["ja"],
                "explanation": f"{target_v['word']} ({target_v['phonetic']}) = {target_v['ja']} / 例文: {target_v['example']}",
            }
        )

    # 3 & 4. Listening questions
    for l_idx, item in enumerate(tpl["listening"][:2], start=1):
        test_items.append(
            {
                "id": f"{target_date}-listen-{l_idx}",
                "date": target_date,
                "skill": "listening",
                "skill_label": "🎧 聞く",
                "audio_en": item["en"],
                "prompt": "音声を聞いて、内容に最も合う日本語を選んでください。",
                "choices": item["choices"],
                "answer_index": item["answer_index"],
                "answer_text": item["ja"],
                "explanation": f"英文: {item['en']}（{item['ja']}）",
            }
        )

    # 5 & 6. Speaking questions
    for s_idx, item in enumerate(tpl["speaking"][:2], start=1):
        test_items.append(
            {
                "id": f"{target_date}-speak-{s_idx}",
                "date": target_date,
                "skill": "speaking",
                "skill_label": "🗣️ 話す",
                "prompt": f"次の日本語を英語で声に出して言ってみましょう：「{item['ja']}」",
                "target_en": item["en"],
                "answer_text": item["en"],
                "tip": item["tip"],
                "explanation": f"お手本: {item['en']}（場面: {item['situation']}）",
            }
        )

    due_date_str = (date.fromisoformat(target_date) + timedelta(days=7)).isoformat()

    return {
        "edition_date": target_date,
        "updated_at": now_local.isoformat(),
        "lesson_slug": tpl["slug"],
        "theme_ja": tpl["theme_ja"],
        "theme_en": tpl["theme_en"],
        "level": tpl["level"],
        "planned_review_date": due_date_str,
        "reading": tpl["reading"],
        "listening": [
            {**l, "id": f"{target_date}-listen-{i}"}
            for i, l in enumerate(tpl["listening"], start=1)
        ],
        "speaking": [
            {**s, "id": f"{target_date}-speak-{i}"}
            for i, s in enumerate(tpl["speaking"], start=1)
        ],
        "news_reading_bonus": _extract_news_bonus(world_articles),
        "test_items": test_items,
    }


def save_english_lesson(data_dir: Path, lesson: dict[str, Any]) -> Path:
    eng_dir = data_dir / "english"
    eng_dir.mkdir(parents=True, exist_ok=True)
    edition_date = lesson["edition_date"]
    path = eng_dir / f"{edition_date}.json"
    tmp_path = eng_dir / f"{edition_date}.json.tmp"
    tmp_path.write_text(json.dumps(lesson, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp_path.replace(path)
    return path


def load_english_lesson(data_dir: Path, edition_date: str) -> dict[str, Any] | None:
    path = data_dir / "english" / f"{edition_date}.json"
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None


def list_english_dates(data_dir: Path) -> list[str]:
    eng_dir = data_dir / "english"
    if not eng_dir.exists():
        return []
    return sorted([p.stem for p in eng_dir.glob("????-??-??.json")], reverse=True)
