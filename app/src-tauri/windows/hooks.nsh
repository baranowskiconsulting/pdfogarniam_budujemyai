; pdfogarniam — wpisy instalatora Windows (instalacja dla bieżącego użytkownika, HKCU).
; Dodaje program do „Otwórz za pomocą” dla PDF i do menu prawego przycisku.
; NIE zmienia domyślnego programu do PDF (domyślne skojarzenie Tauri jest wyłączone w tauri.windows.conf.json).
; Te same wpisy robi dla wersji z repo narzedzia/windows-otworz-za-pomoca.ps1.

!macro PDFOGARNIAM_ODSWIEZ_POWLOKE
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr HKCU "Software\Classes\Applications\pdfogarniam.exe" "FriendlyAppName" "pdfogarniam"
  WriteRegStr HKCU "Software\Classes\Applications\pdfogarniam.exe\DefaultIcon" "" "$\"$INSTDIR\pdfogarniam.exe$\",0"
  WriteRegStr HKCU "Software\Classes\Applications\pdfogarniam.exe\shell\open\command" "" "$\"$INSTDIR\pdfogarniam.exe$\" $\"%1$\""
  WriteRegStr HKCU "Software\Classes\Applications\pdfogarniam.exe\SupportedTypes" ".pdf" ""

  WriteRegStr HKCU "Software\Classes\pdfogarniam.pdf" "" "Dokument PDF"
  WriteRegStr HKCU "Software\Classes\pdfogarniam.pdf\DefaultIcon" "" "$\"$INSTDIR\pdfogarniam.exe$\",0"
  WriteRegStr HKCU "Software\Classes\pdfogarniam.pdf\shell\open" "FriendlyAppName" "pdfogarniam"
  WriteRegStr HKCU "Software\Classes\pdfogarniam.pdf\shell\open\command" "" "$\"$INSTDIR\pdfogarniam.exe$\" $\"%1$\""
  WriteRegStr HKCU "Software\Classes\.pdf\OpenWithProgids" "pdfogarniam.pdf" ""

  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.pdf\shell\pdfogarniam" "" "Otwórz w pdfogarniam"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.pdf\shell\pdfogarniam" "Icon" "$\"$INSTDIR\pdfogarniam.exe$\",0"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.pdf\shell\pdfogarniam\command" "" "$\"$INSTDIR\pdfogarniam.exe$\" $\"%1$\""
  !insertmacro PDFOGARNIAM_ODSWIEZ_POWLOKE
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegKey HKCU "Software\Classes\Applications\pdfogarniam.exe"
  DeleteRegKey HKCU "Software\Classes\pdfogarniam.pdf"
  DeleteRegValue HKCU "Software\Classes\.pdf\OpenWithProgids" "pdfogarniam.pdf"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.pdf\shell\pdfogarniam"
  !insertmacro PDFOGARNIAM_ODSWIEZ_POWLOKE
!macroend
