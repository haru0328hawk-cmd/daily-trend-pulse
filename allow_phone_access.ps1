# 同一Wi-Fi上のスマホから TrendPulse (ポート 8899) へアクセスできるよう
# Windows ファイアウォール（プライベートネットワークのみ）に受信許可ルールを追加します。
# 削除する場合: .\allow_phone_access.ps1 -Remove

param(
    [switch]$Remove,
    [int]$Port = 8899
)

$RuleName = "TrendPulse_Smartphone_LAN_$Port"

if ($Remove) {
    Remove-NetFirewallRule -DisplayName $RuleName -ErrorAction SilentlyContinue
    Write-Host "ファイアウォールルール '$RuleName' を削除しました。" -ForegroundColor Yellow
    exit 0
}

$existing = Get-NetFirewallRule -DisplayName $RuleName -ErrorAction SilentlyContinue
if ($existing) {
    Enable-NetFirewallRule -DisplayName $RuleName | Out-Null
    Write-Host "既存のルール '$RuleName' を有効化しました。" -ForegroundColor Green
} else {
    New-NetFirewallRule `
        -DisplayName $RuleName `
        -Direction Inbound `
        -Protocol TCP `
        -LocalPort $Port `
        -Profile Private `
        -Action Allow `
        -Description "同一Wi-Fiのスマホから TrendPulse Webアプリへ接続を許可します。" | Out-Null
    Write-Host "プライベートWi-Fi向けポート $Port の受信ルール '$RuleName' を追加しました。" -ForegroundColor Green
}
