!macro customInstall
  ; Preserve exactly the installer which produced this version. The update
  ; guard takes a verified copy outside INSTDIR before starting an upgrade.
  ${StdUtils.HashFile} $R4 "SHA2-256" "$EXEPATH"
  ClearErrors
  Rename "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}" "$INSTDIR\resources\recovery.bin"
  ${If} ${Errors}
    ClearErrors
    CopyFiles /SILENT "$EXEPATH" "$INSTDIR\resources\recovery.bin"
  ${EndIf}
  FileOpen $R5 "$INSTDIR\resources\installed.sha256" w
  FileWrite $R5 "$R4"
  FileClose $R5
!macroend
