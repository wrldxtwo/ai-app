; Per-user installer. Needs no administrator rights. Run: npm run dist
Unicode true
!define NAME "Homebase"
!define APPID "app.homebase.desktop"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Homebase"
Name "${NAME}"
!ifdef SMALL ; leaves out the videos and fetches Electron from its official release while installing
  OutFile "..\dist\Homebase-Installer.exe"
!else
  OutFile "..\dist\Homebase-Setup-${VERSION}.exe"
!endif
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\Homebase"
!ifdef SMALL
  SetCompressor /SOLID lzma
!else
  SetCompressor zlib ; the videos don't shrink, so a slower method gains little
!endif
Icon "icon.ico"
UninstallIcon "icon.ico"
BrandingText " "
!addplugindir /x86-unicode "plugins"
!include LogicLib.nsh
!include x64.nsh
VIProductVersion "${VERSION}.0"
VIAddVersionKey ProductName "${NAME}"
VIAddVersionKey FileDescription "${NAME} Setup"
VIAddVersionKey FileVersion "${VERSION}"
VIAddVersionKey LegalCopyright "Anthony"

Page instfiles
ShowInstDetails show
UninstPage uninstConfirm
UninstPage instfiles
AutoCloseWindow true

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "Homebase needs 64-bit Windows."
    Abort
  ${EndIf}
FunctionEnd

!ifdef SMALL
!define ZIP "electron-v${ELECTRON}-win32-x64.zip"
Function GetElectron
  InitPluginsDir
  again:
  DetailPrint "Downloading the app's engine (about 150 MB). This can take a few minutes."
  ; Sysnative is how a 32-bit installer reaches the real System32.
  nsExec::ExecToLog '"$WINDIR\Sysnative\curl.exe" -sS -L --fail --retry 3 -o "$PLUGINSDIR\engine.zip" "https://github.com/electron/electron/releases/download/v${ELECTRON}/${ZIP}"'
  Pop $0
  ${If} $0 == 0
    DetailPrint "Checking the download."
    nsExec::ExecToStack '"$WINDIR\Sysnative\cmd.exe" /c certutil -hashfile "$PLUGINSDIR\engine.zip" SHA256 | findstr /i ${SUM}'
    Pop $0
    Pop $1
  ${EndIf}
  ${If} $0 != 0
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "The download didn't finish. Check your internet connection and try again." IDRETRY again
    Abort "Nothing was installed."
  ${EndIf}
FunctionEnd
!endif

Section
!ifdef SMALL
  Call GetElectron ; before touching an older copy
!endif
  ; An older copy that is still running would lock its files. Its data is already saved.
  nsExec::Exec 'taskkill /F /IM Homebase.exe'
  Pop $0
  Sleep 800
  RMDir /r "$INSTDIR\resources"
  SetOutPath "$INSTDIR"
!ifdef SMALL
  DetailPrint "Installing."
  Delete "$INSTDIR\Homebase.exe"
  nsExec::ExecToLog '"$WINDIR\Sysnative\tar.exe" -xf "$PLUGINSDIR\engine.zip" -C "$INSTDIR"'
  Pop $0
  ${IfNot} ${FileExists} "$INSTDIR\electron.exe"
    MessageBox MB_OK|MB_ICONSTOP "Homebase could not be unpacked. Check that your drive has 1 GB free, then run this again."
    Abort "Homebase was not installed."
  ${EndIf}
  Rename "$INSTDIR\electron.exe" "$INSTDIR\Homebase.exe"
  Delete "$INSTDIR\resources\default_app.asar"
  SetOutPath "$INSTDIR\resources"
  File "..\dist\win-unpacked\resources\app.asar"
  File /r "..\dist\win-unpacked\resources\app.asar.unpacked"
  SetOutPath "$INSTDIR"
  File "icon.ico"
!else
  File /r "..\dist\win-unpacked\*.*"
  File "icon.ico"
!endif
  WriteUninstaller "$INSTDIR\Uninstall Homebase.exe"
  CreateShortcut "$SMPROGRAMS\Homebase.lnk" "$INSTDIR\Homebase.exe" "" "$INSTDIR\icon.ico"
  WinShell::SetLnkAUMI "$SMPROGRAMS\Homebase.lnk" "${APPID}"
  CreateShortcut "$DESKTOP\Homebase.lnk" "$INSTDIR\Homebase.exe" "" "$INSTDIR\icon.ico"
  WinShell::SetLnkAUMI "$DESKTOP\Homebase.lnk" "${APPID}"
  WriteRegStr HKCU "${KEY}" "DisplayName" "${NAME}"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall Homebase.exe"'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
SectionEnd

Function .onInstSuccess
  Exec '"$INSTDIR\Homebase.exe"'
FunctionEnd

; Tasks, reports and settings in AppData stay, in case Homebase is installed again.
Section "Uninstall"
  nsExec::Exec 'taskkill /F /IM Homebase.exe'
  Pop $0
  Sleep 800
  RMDir /r "$LOCALAPPDATA\Programs\Homebase"
  Delete "$SMPROGRAMS\Homebase.lnk"
  Delete "$DESKTOP\Homebase.lnk"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APPID}"
  DeleteRegKey HKCU "${KEY}"
SectionEnd
