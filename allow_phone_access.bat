@echo off
chcp 65001 >nul
echo TrendPulse スマホ接続用ファイアウォール設定（ポート 8899 / プライベートWi-Fiのみ）を実行します...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File \"%~dp0allow_phone_access.ps1\"'"
echo 完了しました。スマホからブラウザでアクセスしてみてください。
pause
