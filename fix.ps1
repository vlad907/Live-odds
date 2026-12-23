& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  $user = Get-Process explorer -IncludeUserName -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty UserName
  if (-not $user) { 'Nobody is signed in to the desktop. Nothing was changed.'; return }
  "Desktop account: $user"
  [Net.ServicePointManager]::SecurityProtocol = 'Tls12'
  $setup = "$env:TEMP\LiveOdds-Setup-1.2.0.exe"
  Invoke-WebRequest 'https://github.com/vlad907/Live-odds/releases/download/v1.2.0/LiveOdds-Setup-1.2.0.exe' -OutFile $setup -UseBasicParsing
  if ((Get-Item $setup).Length -ne 124784532) { 'The download is incomplete. Nothing was changed.'; return }
  Get-Process 'Live Odds' -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Sleep 3
  Start-Process $setup -ArgumentList '/S' -Wait
  $action = New-ScheduledTaskAction -Execute "$env:ProgramFiles\Live Odds\Live Odds.exe"
  $who = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive
  $how = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -Priority 4 -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  Register-ScheduledTask 'Start Live Odds on the desktop' -Action $action -Principal $who -Settings $how -Force | Out-Null
  Start-ScheduledTask 'Start Live Odds on the desktop'
  Start-Sleep 20
  $s = Invoke-RestMethod 'http://127.0.0.1:4777/api/state'
  "Version $($s.version)"
  $s.outputs.landscape, $s.outputs.portrait | Format-Table name, running, connections, fpsActual, error
  Get-Process 'Live Odds' -IncludeUserName | Select-Object -First 1 UserName, SessionId, PriorityClass | Format-List
}
