<#
.SYNOPSIS
  Registers (or removes) Windows scheduled tasks that run the Musaned RPA collector automatically.

.DESCRIPTION
  - Daily incremental run (new/changed records only) at the chosen time.
  - Weekly full rescan (catches status changes on older records) on the chosen day.
  Both tasks run only while the current user is logged on, because the collector opens a
  visible browser window (Musaned logins are never automated). If the Musaned session has
  expired, the window waits for a manual login up to 10 minutes, then exits safely.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/rpa/register_musaned_tasks.ps1
  powershell -ExecutionPolicy Bypass -File scripts/rpa/register_musaned_tasks.ps1 -Company SAF -DailyTime 08:00 -FullDay Thursday
  powershell -ExecutionPolicy Bypass -File scripts/rpa/register_musaned_tasks.ps1 -Remove
#>
param(
  [string]$Company = 'SAF',
  [string]$DailyTime = '08:00',
  [ValidateSet('Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday')]
  [string]$FullDay = 'Thursday',
  [string]$FullTime = '20:00',
  [switch]$Remove
)

$ErrorActionPreference = 'Stop'
$dailyName = "KAS Musaned RPA Daily ($Company)"
$fullName = "KAS Musaned RPA Weekly Full ($Company)"

if ($Remove) {
  foreach ($n in @($dailyName, $fullName)) {
    if (Get-ScheduledTask -TaskName $n -ErrorAction SilentlyContinue) {
      Unregister-ScheduledTask -TaskName $n -Confirm:$false
      Write-Host "[REMOVED] $n"
    }
  }
  return
}

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$node = (Get-Command node -ErrorAction Stop).Source
$script = Join-Path $projectRoot 'scripts\rpa\musaned_rpa_collector.mjs'
$logDir = Join-Path $projectRoot 'scripts\rpa\output'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

function New-CollectorAction([string]$extraArgs, [string]$logName) {
  $log = Join-Path $logDir $logName
  $cmd = "/c `"`"$node`" `"$script`" --portal pros --company $Company $extraArgs >> `"$log`" 2>&1`""
  return New-ScheduledTaskAction -Execute 'cmd.exe' -Argument $cmd -WorkingDirectory $projectRoot
}

$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Hours 6) -MultipleInstances IgnoreNew

$dailyTrigger = New-ScheduledTaskTrigger -Daily -At $DailyTime
Register-ScheduledTask -TaskName $dailyName -Action (New-CollectorAction '' 'scheduled-daily.log') `
  -Trigger $dailyTrigger -Principal $principal -Settings $settings -Force | Out-Null
Write-Host "[OK] $dailyName -> every day at $DailyTime (incremental)"

$fullTrigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek $FullDay -At $FullTime
Register-ScheduledTask -TaskName $fullName -Action (New-CollectorAction '--full' 'scheduled-weekly-full.log') `
  -Trigger $fullTrigger -Principal $principal -Settings $settings -Force | Out-Null
Write-Host "[OK] $fullName -> every $FullDay at $FullTime (full rescan)"

Write-Host "`nRun now to test:  Start-ScheduledTask -TaskName '$dailyName'"
Write-Host "Remove tasks:     powershell -ExecutionPolicy Bypass -File scripts/rpa/register_musaned_tasks.ps1 -Remove"
