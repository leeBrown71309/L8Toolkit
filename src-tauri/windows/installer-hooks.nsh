; Tauri's uninstaller only knows about the registry's Run entry: the scheduled
; task behind "Launch at startup" is removed here. Its name is built in
; src/platform/win32/sign_in_task.rs. An update keeps it.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    ReadEnvStr $0 USERNAME
    nsExec::Exec '"$SYSDIR\schtasks.exe" /Delete /F /TN "${PRODUCTNAME} - $0"'
    Pop $0
  ${EndIf}
!macroend
