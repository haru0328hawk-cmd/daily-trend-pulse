@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ====================================================
echo   TrendPulse - 日本＆世界のトレンド・パワエレ・DWPT
echo   PC URL:  http://127.0.0.1:8899
echo   スマホ:  起動ログの Smartphone URL またはヘッダーの「📱 スマホ」QRコード
echo   毎日 0:00 に自動更新されます
echo ====================================================
python -u app.py --host 0.0.0.0 --port 8899 --open-browser
pause
