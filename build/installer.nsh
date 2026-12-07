; Extra NSIS steps for the Windows installer (included by electron-builder).
; NDI receivers on the LAN must be able to reach the sender, so allow the app
; through Windows Firewall on every network profile.

!macro customInstall
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Live Odds NDI"'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="Live Odds NDI" dir=in action=allow program="$INSTDIR\${APP_EXECUTABLE_FILENAME}" enable=yes profile=any'
!macroend

!macro customUnInstall
  ; An in-app update runs the old uninstaller first: skip this cleanup then (the installer re-adds the rule).
  ${ifNot} ${isUpdated}
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Live Odds NDI"'
  ; remove the per-user login entry the app creates on first run
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.Live Odds"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "com.liveodds.app"
  ${endIf}
!macroend
