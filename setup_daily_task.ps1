# Windows タスクスケジューラーに毎日 00:01 の自動更新タスクを登録するスクリプト
# 使い方: PowerShell で .\setup_daily_task.ps1 を実行（解除する場合は .\setup_daily_task.ps1 -Remove）

param(
    [switch]$Remove
)

$TaskName = "TrendPulseJP_DailyMidnightUpdate"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$AppPy = Join-Path $ScriptDir "app.py"
$PythonExe = (Get-Command python).Source

if ($Remove) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
    Write-Host "タスク '$TaskName' を削除しました。" -ForegroundColor Yellow
    exit 0
}

$Action = New-ScheduledTaskAction -Execute $PythonExe -Argument "`"$AppPy`" --fetch-only" -WorkingDirectory $ScriptDir
$Trigger = New-ScheduledTaskTrigger -Daily -At 00:01
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $Action `
    -Trigger $Trigger `
    -Settings $Settings `
    -Description "TrendPulse JP のトレンド・ニュースを毎日 0:01 に自動取得して保存します。" `
    -Force | Out-Null

Write-Host "毎日 00:01 自動更新タスク '$TaskName' を登録しました。" -ForegroundColor Green
Write-Host "PCがスリープしていた場合も復帰後に自動実行されます (StartWhenAvailable)。"
