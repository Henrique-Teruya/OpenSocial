Unicode true
Name "OpenSocial"
OutFile "..\dist\OpenSocial-${VERSION}-windows-x64.exe"
InstallDir "$LOCALAPPDATA\Programs\OpenSocial"
RequestExecutionLevel user
Page directory
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles
!include "LogicLib.nsh"
!include "x64.nsh"
Section "Install"
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File "..\dist\WebView2Bootstrapper.exe"
  ClearErrors
  ExecWait '"$PLUGINSDIR\WebView2Bootstrapper.exe" /silent /install' $0
  ${If} ${Errors}
  ${OrIf} $0 != 0
    MessageBox MB_OK|MB_ICONSTOP "Não foi possível preparar o Microsoft Edge WebView2. Verifique sua conexão e repita a instalação." /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
  SetOutPath "$INSTDIR"
  IfFileExists "$INSTDIR\opensocial.exe" 0 +2
    ExecWait '"$INSTDIR\opensocial.exe" service stop'
  IfFileExists "$INSTDIR\opensocial-desktop.exe" 0 +2
    ExecWait '"$INSTDIR\opensocial-desktop.exe" --quit'
  File "..\target\release\opensocial.exe"
  File "..\target\release\opensocial-desktop.exe"
  File "path.ps1"
  SetOutPath "$INSTDIR\runtime"
  File /r "..\dist\runtime\*"
  SetOutPath "$INSTDIR"
  ExecWait '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\path.ps1" add "$INSTDIR"'
  SendMessage 0xffff 0x001A 0 "STR:Environment" /TIMEOUT=5000
  CreateShortCut "$SMPROGRAMS\OpenSocial.lnk" "$INSTDIR\opensocial-desktop.exe"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OpenSocial" "DisplayName" "OpenSocial"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OpenSocial" "UninstallString" '"$INSTDIR\Uninstall.exe"'
SectionEnd
Section "Uninstall"
  ExecWait '"$INSTDIR\opensocial.exe" service stop'
  ExecWait '"$INSTDIR\opensocial-desktop.exe" --quit'
  ExecWait '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\path.ps1" remove "$INSTDIR"'
  SendMessage 0xffff 0x001A 0 "STR:Environment" /TIMEOUT=5000
  SetRegView 64
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "OpenSocial"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "OpenSocial"
  SetRegView 32
  Delete "$SMPROGRAMS\OpenSocial.lnk"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OpenSocial"
  RMDir /r "$INSTDIR\runtime"
  Delete "$INSTDIR\opensocial.exe"
  Delete "$INSTDIR\opensocial-desktop.exe"
  Delete "$INSTDIR\path.ps1"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
