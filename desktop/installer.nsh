; Closes every running Swellmark before its files are replaced, including the helper Claude starts, which has no window.
; electron-builder's own check misses a single running copy: Windows PowerShell gives one process no Count, so the
; installer went on and then failed on files in use. Wrapping the list in @() counts it properly.
!macro swellmarkRunning _RETURN
  nsExec::Exec `"$PowerShellPath" -NoProfile -NonInteractive -Command "if (@(Get-CimInstance Win32_Process | ? {$$_.Path -and $$_.Path.StartsWith('$INSTDIR\', 'CurrentCultureIgnoreCase')}).Count -gt 0) { exit 0 } else { exit 1 }"`
  Pop ${_RETURN}
!macroend

!macro customCheckAppRunning
  ${if} ${isUpdated}
    Sleep 1000 ; the app is closing by itself
  ${endIf}
  !insertmacro swellmarkRunning $R0
  ${if} $R0 == 0
    ${ifNot} ${isUpdated}
      MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDOK +2
      Quit
    ${endIf}
    DetailPrint "$(appClosing)"
    StrCpy $R1 0
    ${do}
      IntOp $R1 $R1 + 1
      nsExec::Exec `"$PowerShellPath" -NoProfile -NonInteractive -Command "Get-CimInstance Win32_Process | ? {$$_.Path -and $$_.Path.StartsWith('$INSTDIR\', 'CurrentCultureIgnoreCase')} | % { Stop-Process -Id $$_.ProcessId -Force }"`
      Pop $R0
      Sleep 700
      !insertmacro swellmarkRunning $R0
      ${if} $R0 == 0
      ${andIf} $R1 >= 5
        MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDCANCEL IDRETRY +2
        Quit
        StrCpy $R1 0
      ${endIf}
    ${loopUntil} $R0 != 0
  ${endIf}
!macroend
