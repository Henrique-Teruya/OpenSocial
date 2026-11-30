Unicode true
Name "OpenSocial"
!ifndef SUFFIX
  !define SUFFIX "-unsigned"
!endif
OutFile "..\dist\OpenSocial-${VERSION}-windows-x64${SUFFIX}.exe"
InstallDir "$LOCALAPPDATA\Programs\OpenSocial"
RequestExecutionLevel user
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles
!include "LogicLib.nsh"
!include "x64.nsh"
!include "WordFunc.nsh"

!ifdef SIGNTOOL
  !uninstfinalize '"${SIGNTOOL}" sign /sha1 ${THUMBPRINT} /fd SHA256 /tr "${TIMESTAMP_URL}" /td SHA256 "%1"' = 0
!endif

!define APP_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\OpenSocial"
!define WEBVIEW_KEY "Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
; The x86 NSIS stub uses Sysnative to inspect and wait for the x64 app process.
!define POWERSHELL "$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
Var Stage
Var SetupMutex

!macro InitSetup Prefix
Function ${Prefix}.onInit
  SetShellVarContext current
  SetRegView 32
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\OpenSocial"
  System::Call 'kernel32::CreateMutexW(p 0, i 0, w "Local\OpenSocial.Windows.Setup") p.r0 ?e'
  Pop $1
  StrCpy $SetupMutex $0
  ${If} $SetupMutex == 0
  ${OrIf} $1 == 183
    MessageBox MB_OK|MB_ICONSTOP "Já há outra instalação ou remoção do OpenSocial em andamento." /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
FunctionEnd
!macroend
!insertmacro InitSetup ""
!insertmacro InitSetup "un"

Function WebViewPresent
  ; 32-bit registry view also addresses the WOW6432Node per-machine key.
  ReadRegStr $0 HKLM "${WEBVIEW_KEY}" "pv"
  ${VersionCompare} "$0" "0.0.0.0" $1
  ${If} $0 != ""
  ${AndIf} $1 == 1
    Push 1
    Return
  ${EndIf}
  ReadRegStr $0 HKCU "${WEBVIEW_KEY}" "pv"
  ${VersionCompare} "$0" "0.0.0.0" $1
  ${If} $0 != ""
  ${AndIf} $1 == 1
    Push 1
  ${Else}
    Push 0
  ${EndIf}
FunctionEnd

Section "Install"
  ${IfNot} ${IsNativeAMD64}
    MessageBox MB_OK|MB_ICONSTOP "Este instalador requer um PC Windows x64 com processador Intel ou AMD." /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
  InitPluginsDir
  Call WebViewPresent
  Pop $0
  ${If} $0 == 0
    SetOutPath "$PLUGINSDIR"
    File "..\dist\WebView2Bootstrapper.exe"
    ExecWait '"$PLUGINSDIR\WebView2Bootstrapper.exe" /silent /install' $0
    Call WebViewPresent
    Pop $0
    ${If} $0 == 0
      MessageBox MB_OK|MB_ICONSTOP "O Microsoft Edge WebView2 é necessário. Conecte-se à internet e tente instalar novamente." /SD IDOK
      SetErrorLevel 1
      Abort
    ${EndIf}
  ${EndIf}

  SetOutPath "$PLUGINSDIR"
  File "windows-setup.ps1"
  ClearErrors
  CreateDirectory "$LOCALAPPDATA\Programs"
  IfErrors installFailed
  GetTempFileName $Stage "$LOCALAPPDATA\Programs"
  IfErrors installFailed
  Delete "$Stage"
  SetOutPath "$Stage"
  File "windows-setup.ps1"
  File "..\target\release\opensocial.exe"
  File "..\target\release\opensocial-desktop.exe"
  WriteUninstaller "$Stage\Uninstall.exe"
  SetOutPath "$Stage\runtime"
  File /r "..\dist\runtime\*"
  IfErrors installFailed
  SetOutPath "$PLUGINSDIR"
  ExecWait '"${POWERSHELL}" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\windows-setup.ps1" -Action Install -Directory "$INSTDIR" -Stage "$Stage"' $0
  IfErrors installFailed
  StrCmp $0 0 installed installFailed

  installed:
    SetOutPath "$INSTDIR"
    CreateShortCut "$SMPROGRAMS\OpenSocial.lnk" "$INSTDIR\opensocial-desktop.exe"
    WriteRegStr HKCU "${APP_KEY}" "DisplayName" "OpenSocial"
    WriteRegStr HKCU "${APP_KEY}" "DisplayVersion" "${VERSION}"
    WriteRegStr HKCU "${APP_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
    WriteRegStr HKCU "${APP_KEY}" "InstallLocation" "$INSTDIR"
    WriteRegDWORD HKCU "${APP_KEY}" "NoModify" 1
    WriteRegDWORD HKCU "${APP_KEY}" "NoRepair" 1
    SendMessage 0xffff 0x001A 0 "STR:Environment" /TIMEOUT=5000
    Goto done

  installFailed:
    SetOutPath "$PLUGINSDIR"
    StrCmp $Stage "" +2
      RMDir /r "$Stage"
    MessageBox MB_OK|MB_ICONSTOP "Não foi possível instalar o OpenSocial. Feche o aplicativo, terminais e agentes que usam o OpenSocial e tente novamente." /SD IDOK
    SetErrorLevel 1
    Abort
  done:
SectionEnd

Section "Uninstall"
  ClearErrors
  SetOutPath "$TEMP"
  ExecWait '"${POWERSHELL}" -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\windows-setup.ps1" -Action Uninstall -Directory "$INSTDIR"' $0
  IfErrors uninstallFailed
  StrCmp $0 0 0 uninstallFailed
  RMDir /r "$INSTDIR\runtime"
  Delete "$INSTDIR\opensocial.exe"
  Delete "$INSTDIR\opensocial-desktop.exe"
  IfErrors uninstallFailed
  Delete "$INSTDIR\windows-setup.ps1"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  SetRegView 64
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "OpenSocial"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "OpenSocial"
  SetRegView 32
  Delete "$SMPROGRAMS\OpenSocial.lnk"
  DeleteRegKey HKCU "${APP_KEY}"
  SendMessage 0xffff 0x001A 0 "STR:Environment" /TIMEOUT=5000
  Goto done

  uninstallFailed:
    MessageBox MB_OK|MB_ICONSTOP "Não foi possível remover o OpenSocial. Feche o aplicativo, terminais e agentes que o usam e tente novamente." /SD IDOK
    SetErrorLevel 1
    Abort
  done:
SectionEnd
