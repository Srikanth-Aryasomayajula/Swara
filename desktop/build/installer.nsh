; Back up the current version's library before an installer update.
!macro customInit
  Push $R0
  ReadEnvStr $R0 APPDATA
  IfFileExists "$R0\Swara 1\data\library.json" 0 swara_no_library
    CreateDirectory "$R0\Swara 1\backups"
    CopyFiles /SILENT "$R0\Swara 1\data\library.json" "$R0\Swara 1\backups\library-before-install-${VERSION}.json"
  swara_no_library:
  Pop $R0
!macroend

!macro customInstall
  WriteRegStr HKCU "Software\Classes\swara" "" "URL:Swara playlist"
  WriteRegStr HKCU "Software\Classes\swara" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\swara\DefaultIcon" "" "$\"$INSTDIR\Swara.exe$\",0"
  WriteRegStr HKCU "Software\Classes\swara\shell\open\command" "" "$\"$INSTDIR\Swara.exe$\" $\"%1$\""
!macroend

!macro customUnInstall
  ReadRegStr $0 HKCU "Software\Classes\swara\shell\open\command" ""
  StrCmp $0 "$\"$INSTDIR\Swara.exe$\" $\"%1$\"" 0 swara_leave_protocol
    DeleteRegKey HKCU "Software\Classes\swara"
  swara_leave_protocol:
!macroend
