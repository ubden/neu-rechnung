; electron-builder legt für automatische Aktualisierungen eine Kopie des Setups ab (rund 115 MB).
; Neu-Rechnung aktualisiert sich nicht selbst, die Kopie wird deshalb gleich wieder entfernt.
!macro customInstall
  Delete "$LOCALAPPDATA\neu-rechnung-updater\installer.exe"
  RMDir "$LOCALAPPDATA\neu-rechnung-updater"
!macroend
