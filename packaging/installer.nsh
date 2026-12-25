; electron-builder legt von jedem Setup eine Kopie ab (rund 115 MB), damit sich Updates in Teilen laden ließen.
; Neu-Rechnung lädt immer das ganze Setup. Die Kopie wird deshalb gleich wieder entfernt.
!macro updateDir
  !ifndef UPDATE_DIR
    !searchparse "${APP_INSTALLER_STORE_FILE}" "" UPDATE_DIR "\installer.exe"
  !endif
!macroend
!macro customInstall
  !insertmacro updateDir
  Delete "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
  RMDir "$LOCALAPPDATA\${UPDATE_DIR}"
!macroend
; Beim Deinstallieren bleibt auch kein schon geladenes Update liegen. Während eines Updates liegt dort das laufende Setup.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    !insertmacro updateDir
    RMDir /r "$LOCALAPPDATA\${UPDATE_DIR}"
  ${endIf}
!macroend
