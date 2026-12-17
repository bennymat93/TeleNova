; BN Stream for Windows (Kodi 21.3 inside). Built by kodi-bn/windows.ps1; ISCC gets APPVER, STAGE, ICON, OUTDIR
; and, when the Kodi installer carried it, VCREDIST.
#define AppName "BN Stream"

[Setup]
AppId={{6F2B8C1E-4B7A-4E0B-9C61-5B2E7A1D0C43}
AppName={#AppName}
AppVersion={#APPVER}
AppPublisher=BN Stream
VersionInfoDescription={#AppName} Setup
DefaultDirName={localappdata}\Programs\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#OUTDIR}
OutputBaseFilename=BN-Stream-Kodi-Windows-{#APPVER}
SetupIconFile={#ICON}
UninstallDisplayIcon={app}\bnstream.ico
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ShowLanguageDialog=no

[Languages]
Name: "he"; MessagesFile: "compiler:Languages\Hebrew.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "{#STAGE}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
#ifdef VCREDIST
Source: "{#VCREDIST}"; DestDir: "{tmp}"; Flags: deleteafterinstall; Check: NeedsVCRedist
#endif

[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\kodi.exe"; Parameters: "-p"; WorkingDir: "{app}"; IconFilename: "{app}\bnstream.ico"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\kodi.exe"; Parameters: "-p"; WorkingDir: "{app}"; IconFilename: "{app}\bnstream.ico"; Tasks: desktopicon

[Run]
#ifdef VCREDIST
; Microsoft's C++ runtime that Kodi needs; most PCs have it already. Its own installer asks for administrator rights.
Filename: "{tmp}\vcredist_x64.exe"; Parameters: "/install /passive /norestart"; Flags: shellexec waituntilterminated; Check: NeedsVCRedist; StatusMsg: "Microsoft Visual C++ Runtime"
#endif
Filename: "{app}\kodi.exe"; Parameters: "-p"; WorkingDir: "{app}"; Description: "{cm:LaunchProgram,{#AppName}}"; Flags: nowait postinstall skipifsilent

[Code]
function NeedsVCRedist: Boolean;
var
  Installed: Cardinal;
begin
  Result := True;
  if RegQueryDWordValue(HKLM64, 'SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64', 'Installed', Installed) then
    Result := Installed <> 1;
end;
