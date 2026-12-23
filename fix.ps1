& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  $user = Get-Process explorer -IncludeUserName -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty UserName
  if (-not $user) { 'Nobody is signed in to the desktop. Nothing was changed.'; return }
  "Desktop account: $user"
  [Net.ServicePointManager]::SecurityProtocol = 'Tls12'
  $api = 'https://api.github.com/repos/vlad907/Live-odds/releases/tags'
  $setup = @{}
  foreach ($v in '1.3.0', '1.2.0') {
    try { $file = (Invoke-RestMethod "$api/v$v").assets | Where-Object name -eq "LiveOdds-Setup-$v.exe" } catch { $file = $null }
    if (-not $file) { "Version $v isn't ready to download yet. Nothing was changed. Try again in a few minutes."; return }
    $setup[$v] = "$env:TEMP\LiveOdds-Setup-$v.exe"
    "Downloading $v"
    Invoke-WebRequest $file.browser_download_url -OutFile $setup[$v] -UseBasicParsing
    if ("sha256:$((Get-FileHash $setup[$v]).Hash)" -ne $file.digest) { 'The download is damaged. Nothing was changed.'; return }
  }
  function Install-LiveOdds($v) {
    "Installing $v"
    try {
      Get-Process 'Live Odds' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
      Start-Sleep 3
      Start-Process $setup[$v] -ArgumentList '/S' -Wait
      $action = New-ScheduledTaskAction -Execute "$env:ProgramFiles\Live Odds\Live Odds.exe"
      $who = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive
      $how = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -Priority 4 -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
      Register-ScheduledTask 'Start Live Odds on the desktop' -Action $action -Principal $who -Settings $how -Force | Out-Null
      Start-ScheduledTask 'Start Live Odds on the desktop'
    } catch { "Problem: $_" }
    $script:on = $false
    for ($i = 0; $i -lt 30 -and -not $script:on; $i++) {
      Start-Sleep 2
      try {
        $s = Invoke-RestMethod 'http://127.0.0.1:4777/api/state' -TimeoutSec 5
        $wanted = $s.settings.outputs.PSObject.Properties | Where-Object { $_.Value.enabled } | ForEach-Object Name
        $off = $wanted | Where-Object { -not $s.outputs.$_.running }
        $script:on = $s.version -eq $v -and -not $off
      } catch { }
    }
    if ($script:on) {
      Start-Sleep 5
      $s = Invoke-RestMethod 'http://127.0.0.1:4777/api/state'
      "Version $($s.version) is on air"
      $wanted | ForEach-Object { $s.outputs.$_ } | Format-Table name, running, connections, fpsActual, error | Out-String
    } else { "Version $v did not come on air" }
  }
  Install-LiveOdds '1.3.0'
  if (-not $script:on) { 'Going back to 1.2.0'; Install-LiveOdds '1.2.0' }
}
