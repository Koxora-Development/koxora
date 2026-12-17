; Register Open With for the current user without changing the extension default.
!include LogicLib.nsh
!define KOXORA_PROJECT_PROGID "Koxora project"

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr HKCU "Software\Classes\${KOXORA_PROJECT_PROGID}" "" "Koxora project"
  WriteRegStr HKCU "Software\Classes\${KOXORA_PROJECT_PROGID}\DefaultIcon" "" '$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0'
  WriteRegStr HKCU "Software\Classes\${KOXORA_PROJECT_PROGID}\shell" "" "open"
  WriteRegStr HKCU "Software\Classes\${KOXORA_PROJECT_PROGID}\shell\open" "" "Open with Koxora"
  WriteRegStr HKCU "Software\Classes\${KOXORA_PROJECT_PROGID}\shell\open\command" "" '$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\"'
  WriteRegStr HKCU "Software\Classes\.koxora\OpenWithProgids" "${KOXORA_PROJECT_PROGID}" ""
  !insertmacro UPDATEFILEASSOC
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  Push $R0
  ReadRegStr $R0 HKCU "Software\Classes\${KOXORA_PROJECT_PROGID}\shell\open\command" ""
  ${If} $R0 == '$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\"'
    DeleteRegValue HKCU "Software\Classes\.koxora\OpenWithProgids" "${KOXORA_PROJECT_PROGID}"
    DeleteRegKey /ifempty HKCU "Software\Classes\.koxora\OpenWithProgids"
    ReadRegStr $R0 HKCU "Software\Classes\.koxora" ""
    ${If} $R0 == "${KOXORA_PROJECT_PROGID}"
      DeleteRegValue HKCU "Software\Classes\.koxora" ""
    ${EndIf}
    DeleteRegKey /ifempty HKCU "Software\Classes\.koxora"
    DeleteRegKey HKCU "Software\Classes\${KOXORA_PROJECT_PROGID}"
  ${EndIf}
  Pop $R0
  !insertmacro UPDATEFILEASSOC
!macroend
