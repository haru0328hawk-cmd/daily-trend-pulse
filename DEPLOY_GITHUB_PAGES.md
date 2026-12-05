# 外出先スマホから見るための GitHub Pages＋GitHub Actions 公開ガイド（無料・毎日0:00自動更新）

このプロジェクトは **GitHub Pages** にそのまま公開でき、**PC の電源が切れていても、外出先（4G/5G）からスマホでいつでも閲覧**できます。
同梱の `.github/workflows/daily-update.yml` により、**毎日 日本時間 00:05 に自動でニュース・パワエレ・DWPT・英語レッスンを更新して公開**します。

## 公開手順（初回のみ・約3分）

### 1. GitHub で新しいリポジトリを作成
1. [GitHub](https://github.com/new) を開き、新しいリポジトリを作成します（例: `daily-trend-pulse`）。
   - ※ 無料プランで GitHub Pages を使う場合は **Public** を選択してください。

### 2. フォルダの中身をアップロード
**方法 A：GitHub Desktop / Git を使う場合**
```powershell
git init -b main
git add .
git commit -m "Initial commit: TrendPulse & Daily English"
git remote add origin https://github.com/<あなたのユーザー名>/daily-trend-pulse.git
git push -u origin main
```

**方法 B：Git を入れずにブラウザだけでアップロードする場合**
- 作成した GitHub リポジトリ画面で「uploading an existing file」から、このフォルダ内のファイル一式（`.github` フォルダを含む）をアップロードして Commit します。

### 3. GitHub Pages を有効化
1. リポジトリの **Settings → Pages** を開きます。
2. **Build and deployment → Source** を **「GitHub Actions」** に変更します。
3. **Actions** タブを開き、`Daily Auto Update & Deploy to GitHub Pages` の **Run workflow** を押します（初回 push 時にも自動実行されます）。

### 4. スマホで開いてホーム画面に追加！
完了すると `https://<あなたのユーザー名>.github.io/daily-trend-pulse/` が発行されます！
- スマホのブラウザで開き、**「ホーム画面に追加」** をすると、外出先でも毎日自動更新される専用アプリとして使えます。
- 英語勉強アプリの **学習履歴・7日後テスト予定・連続学習日数** はスマホ内に自動保存され、設定からバックアップ書き出し／読み込みも可能です。
