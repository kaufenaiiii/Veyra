;; Veyra – eigenes Aussehen für Setup und Deinstallation (electron-builder "include").
;; Wird vor installer.nsi eingebunden; Seiten und Texte hängen sich an die Haken
;; customWelcomePage, customPageAfterChangeDir, customFinishPage, customUnWelcomePage,
;; customUninstallPage, customInstall und customUnInstall. Texte: Englisch, Deutsch, Spanisch.
;; Achtung: makensis läuft mit -WX (Warnung = Fehler) – darum alles getrennt nach
;; Setup (ohne BUILD_UNINSTALLER) und Deinstallation (mit BUILD_UNINSTALLER).

!include nsDialogs.nsh
!include LogicLib.nsh

!ifndef BUILD_UNINSTALLER

Var veyraDesktopBox
Var veyraDesktop

!macro customHeader
  LangString veyraWelcomeTitle 1033 "Welcome to Veyra"
  LangString veyraWelcomeTitle 1031 "Willkommen bei Veyra"
  LangString veyraWelcomeTitle 3082 "Te damos la bienvenida a Veyra"
  LangString veyraWelcomeText 1033 "This installs Veyra, the simple video editor, on your PC.$\r$\n$\r$\nIt only takes a moment and needs no administrator rights.$\r$\n$\r$\nClick Next to continue."
  LangString veyraWelcomeText 1031 "Veyra, das einfache Videoschnittprogramm, wird jetzt auf deinem PC installiert.$\r$\n$\r$\nDas dauert nur einen Moment und braucht keine Administratorrechte.$\r$\n$\r$\nKlicke auf Weiter, um fortzufahren."
  LangString veyraWelcomeText 3082 "Ahora se instalará Veyra, el editor de vídeo sencillo, en tu PC.$\r$\n$\r$\nSolo tarda un momento y no necesita permisos de administrador.$\r$\n$\r$\nHaz clic en Siguiente para continuar."
  LangString veyraOptTitle 1033 "Options"
  LangString veyraOptTitle 1031 "Optionen"
  LangString veyraOptTitle 3082 "Opciones"
  LangString veyraOptSub 1033 "Choose where Veyra should appear."
  LangString veyraOptSub 1031 "Wähle, wo Veyra erscheinen soll."
  LangString veyraOptSub 3082 "Elige dónde debe aparecer Veyra."
  LangString veyraOptDesktop 1033 "Create a desktop shortcut"
  LangString veyraOptDesktop 1031 "Verknüpfung auf dem Desktop erstellen"
  LangString veyraOptDesktop 3082 "Crear un acceso directo en el escritorio"
  LangString veyraOptInfo 1033 "Veyra is always added to the Start menu. Veyra lets you know about new versions itself."
  LangString veyraOptInfo 1031 "Veyra kommt immer ins Startmenü. Über neue Versionen informiert dich Veyra selbst."
  LangString veyraOptInfo 3082 "Veyra siempre se añade al menú Inicio. Veyra te avisa de las nuevas versiones."
  LangString veyraFinishTitle 1033 "Veyra is ready"
  LangString veyraFinishTitle 1031 "Veyra ist bereit"
  LangString veyraFinishTitle 3082 "Veyra está listo"
  LangString veyraFinishText 1033 "Veyra has been installed. You'll find it in the Start menu.$\r$\n$\r$\nHave fun editing!"
  LangString veyraFinishText 1031 "Veyra wurde installiert. Du findest es im Startmenü.$\r$\n$\r$\nViel Spaß beim Schneiden!"
  LangString veyraFinishText 3082 "Veyra se ha instalado. Lo encontrarás en el menú Inicio.$\r$\n$\r$\n¡Diviértete editando!"
  LangString veyraFinishRun 1033 "Start Veyra now"
  LangString veyraFinishRun 1031 "Veyra jetzt starten"
  LangString veyraFinishRun 3082 "Iniciar Veyra ahora"
  LangString veyraDirTitle 1033 "Where should Veyra go?"
  LangString veyraDirTitle 1031 "Wohin soll Veyra?"
  LangString veyraDirTitle 3082 "¿Dónde se instala Veyra?"
  LangString veyraDirSub 1033 "Choose the folder for Veyra."
  LangString veyraDirSub 1031 "Wähle den Ordner für Veyra."
  LangString veyraDirSub 3082 "Elige la carpeta para Veyra."
  LangString veyraDirText 1033 "Veyra will be installed in this folder. The suggested folder is almost always right – click Browse to choose a different one."
  LangString veyraDirText 1031 "Veyra wird in diesen Ordner installiert. Der vorgeschlagene Ordner passt fast immer – mit „Durchsuchen“ kannst du einen anderen wählen."
  LangString veyraDirText 3082 "Veyra se instalará en esta carpeta. La carpeta sugerida casi siempre es la correcta; con «Examinar» puedes elegir otra."
  LangString veyraDirDest 1033 "Folder"
  LangString veyraDirDest 1031 "Ordner"
  LangString veyraDirDest 3082 "Carpeta"
  LangString veyraInstTitle 1033 "Installing Veyra"
  LangString veyraInstTitle 1031 "Veyra wird installiert"
  LangString veyraInstTitle 3082 "Instalando Veyra"
  LangString veyraWait 1033 "Just a moment …"
  LangString veyraWait 1031 "Einen Moment bitte …"
  LangString veyraWait 3082 "Un momento, por favor…"
!macroend

; Immer nur für das eigene Benutzerkonto installieren (wie der Update-Knopf mit /currentuser):
; die Seite „Für wen installieren?“ entfällt.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "$(veyraWelcomeTitle)"
  !define MUI_WELCOMEPAGE_TEXT "$(veyraWelcomeText)"
  !insertmacro MUI_PAGE_WELCOME
  ; für die folgende Ordner-Seite der Vorlage
  !define MUI_PAGE_HEADER_TEXT "$(veyraDirTitle)"
  !define MUI_PAGE_HEADER_SUBTEXT "$(veyraDirSub)"
  !define MUI_DIRECTORYPAGE_TEXT_TOP "$(veyraDirText)"
  !define MUI_DIRECTORYPAGE_TEXT_DESTINATION "$(veyraDirDest)"
!macroend

!macro customPageAfterChangeDir
  Page custom veyraOptionsShow veyraOptionsLeave

  Function veyraOptionsShow
    ${if} ${isUpdated}
      Abort
    ${endif}
    !insertmacro MUI_HEADER_TEXT "$(veyraOptTitle)" "$(veyraOptSub)"
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}
    ${NSD_CreateCheckbox} 0 8u 100% 14u "$(veyraOptDesktop)"
    Pop $veyraDesktopBox
    ${If} $veyraDesktop == ${BST_UNCHECKED}
      ${NSD_Uncheck} $veyraDesktopBox
    ${Else}
      ${NSD_Check} $veyraDesktopBox
    ${EndIf}
    ${NSD_CreateLabel} 0 34u 100% 30u "$(veyraOptInfo)"
    Pop $0
    nsDialogs::Show
  FunctionEnd

  Function veyraOptionsLeave
    ${NSD_GetState} $veyraDesktopBox $veyraDesktop
  FunctionEnd

  ; für die folgende Fortschritts-Seite der Vorlage
  !define MUI_PAGE_HEADER_TEXT "$(veyraInstTitle)"
  !define MUI_PAGE_HEADER_SUBTEXT "$(veyraWait)"
!macroend

; electron-builder legt die Desktop-Verknüpfung an – ohne Haken wieder weg.
; Leise Installation und Update: Variable leer → bleibt wie gehabt.
!macro customInstall
  ; In „Apps“ von Windows das normale Veyra-Symbol zeigen (nicht das Deinstallations-Symbol)
  WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayIcon" "$appExe,0"
  ${ifNot} ${isUpdated}
    ${if} $veyraDesktop == ${BST_UNCHECKED}
      WinShell::UninstShortcut "$newDesktopLink"
      Delete "$newDesktopLink"
      System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
    ${endif}
  ${endif}
!macroend

!macro customFinishPage
  Function StartApp
    ${if} ${isUpdated}
      StrCpy $1 "--updated"
    ${else}
      StrCpy $1 ""
    ${endif}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  !define MUI_FINISHPAGE_TITLE "$(veyraFinishTitle)"
  !define MUI_FINISHPAGE_TEXT "$(veyraFinishText)"
  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_TEXT "$(veyraFinishRun)"
  !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !insertmacro MUI_PAGE_FINISH
!macroend

!else

Var veyraDeleteBox
Var veyraDelete

!macro customHeader
  LangString veyraUnTitle 1033 "Uninstall Veyra"
  LangString veyraUnTitle 1031 "Veyra deinstallieren"
  LangString veyraUnTitle 3082 "Desinstalar Veyra"
  LangString veyraUnText 1033 "Veyra will be removed from your PC.$\r$\n$\r$\nYour projects and videos stay where they are. Please close Veyra first."
  LangString veyraUnText 1031 "Veyra wird von deinem PC entfernt.$\r$\n$\r$\nDeine Projekte und Videos bleiben, wo sie sind. Schließe Veyra bitte vorher."
  LangString veyraUnText 3082 "Veyra se eliminará de tu PC.$\r$\n$\r$\nTus proyectos y vídeos se quedan donde están. Cierra Veyra antes de continuar."
  LangString veyraUnDelete 1033 "Also delete my settings, cache and downloaded AI models"
  LangString veyraUnDelete 1031 "Auch meine Einstellungen, Zwischenspeicher und geladenen KI-Modelle löschen"
  LangString veyraUnDelete 3082 "Borrar también mis ajustes, la caché y los modelos de IA descargados"
  LangString veyraUnButton 1033 "&Uninstall"
  LangString veyraUnButton 1031 "&Deinstallieren"
  LangString veyraUnButton 3082 "&Desinstalar"
  LangString veyraUnDoneTitle 1033 "Veyra has been removed"
  LangString veyraUnDoneTitle 1031 "Veyra wurde entfernt"
  LangString veyraUnDoneTitle 3082 "Veyra se ha eliminado"
  LangString veyraUnDoneText 1033 "Thanks for trying Veyra!"
  LangString veyraUnDoneText 1031 "Danke, dass du Veyra ausprobiert hast!"
  LangString veyraUnDoneText 3082 "¡Gracias por probar Veyra!"
  LangString veyraUnInstTitle 1033 "Removing Veyra"
  LangString veyraUnInstTitle 1031 "Veyra wird entfernt"
  LangString veyraUnInstTitle 3082 "Eliminando Veyra"
  LangString veyraUnWait 1033 "Just a moment …"
  LangString veyraUnWait 1031 "Einen Moment bitte …"
  LangString veyraUnWait 3082 "Un momento, por favor…"
!macroend

!macro customUnWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "$(veyraUnTitle)"
  !define MUI_WELCOMEPAGE_TEXT "$(veyraUnText)"
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW un.veyraUnWelcomeShow
  !define MUI_PAGE_CUSTOMFUNCTION_LEAVE un.veyraUnWelcomeLeave
  !insertmacro MUI_UNPAGE_WELCOME

  Function un.veyraUnWelcomeShow
    ; Der Standardtext ist 130u hoch und würde das Kästchen übermalen → ausblenden,
    ; eigenen Text in passender Höhe anlegen.
    ShowWindow $mui.WelcomePage.Text ${SW_HIDE}
    ${NSD_CreateLabel} 120u 38u 195u 56u "$(veyraUnText)"
    Pop $0
    SetCtlColors $0 "${MUI_TEXTCOLOR}" "${MUI_BGCOLOR}"
    ${NSD_CreateCheckbox} 120u 98u 195u 24u "$(veyraUnDelete)"
    Pop $veyraDeleteBox
    SetCtlColors $veyraDeleteBox "${MUI_TEXTCOLOR}" "${MUI_BGCOLOR}"
    ${If} $veyraDelete == ${BST_CHECKED}
      ${NSD_Check} $veyraDeleteBox
    ${EndIf}
    GetDlgItem $0 $HWNDPARENT 1
    SendMessage $0 ${WM_SETTEXT} 0 "STR:$(veyraUnButton)"
  FunctionEnd

  Function un.veyraUnWelcomeLeave
    ${NSD_GetState} $veyraDeleteBox $veyraDelete
  FunctionEnd

  ; für die folgende Fortschritts-Seite der Vorlage
  !define MUI_PAGE_HEADER_TEXT "$(veyraUnInstTitle)"
  !define MUI_PAGE_HEADER_SUBTEXT "$(veyraUnWait)"
!macroend

; Texte der Fertig-Seite (MUI_UNPAGE_FINISH folgt direkt nach diesem Haken)
!macro customUninstallPage
  !define MUI_FINISHPAGE_TITLE "$(veyraUnDoneTitle)"
  !define MUI_FINISHPAGE_TEXT "$(veyraUnDoneText)"
!macroend

; Nur mit Haken und nie beim Update: Einstellungen (%APPDATA%\Veyra, darin auch
; Logs, Sicherungen und KI-Modelle) und Zwischenspeicher (%LOCALAPPDATA%\Veyra\cache).
; Projekte in „Dokumente“ und Videos werden nie angefasst.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    ${if} $veyraDelete == ${BST_CHECKED}
      ${if} $installMode == "all"
        SetShellVarContext current
      ${endif}
      RMDir /r "$APPDATA\${PRODUCT_NAME}"
      RMDir /r "$LOCALAPPDATA\${PRODUCT_NAME}\cache"
      RMDir "$LOCALAPPDATA\${PRODUCT_NAME}"
      ${if} $installMode == "all"
        SetShellVarContext all
      ${endif}
    ${endif}
  ${endif}
!macroend

!endif
