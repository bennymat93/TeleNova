# windows.ps1 -Installer kodi-21.3-Omega-x64.exe -Payload <dir> -Out <dir> -Version X.Y.Z
# Kodi 21.3 for Windows unpacked from its official installer, the BN Stream payload applied, then one per-user
# installer (Inno Setup): %LOCALAPPDATA%\Programs\BN Stream, Start-menu and desktop shortcuts named BN Stream with the
# BN icon. Kodi runs in portable mode (-p), so its data stays in the install folder, beside (not inside) a stock Kodi.
param(
  [Parameter(Mandatory)] [string]$Installer,
  [Parameter(Mandatory)] [string]$Payload,
  [Parameter(Mandatory)] [string]$Out,
  [Parameter(Mandatory)] [string]$Version
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$work = Join-Path $env:RUNNER_TEMP 'kodiwin'
if (Test-Path $work) { Remove-Item -Recurse -Force $work }
New-Item -ItemType Directory -Force $work | Out-Null

# the official installer is NSIS: 7-Zip unpacks it; the app is the folder that holds kodi.exe
& 7z x -y "-o$work\x" $Installer | Out-Null
if ($LASTEXITCODE -ne 0) { throw "7z failed on $Installer" }
$exe = Get-ChildItem -Path "$work\x" -Recurse -Filter kodi.exe | Select-Object -First 1
if (-not $exe) { throw 'kodi.exe not found in the installer' }
$app = $exe.DirectoryName
Write-Host "Kodi app folder: $app"
$vc = Get-ChildItem -Path "$work\x" -Recurse -Filter 'vcredist_x64.exe' | Select-Object -First 1
$stage = "$work\BN Stream"
New-Item -ItemType Directory -Force $stage | Out-Null
Get-ChildItem -Force $app | Where-Object { $_.Name -notlike '$*' -and $_.Name -ne 'uninstall.exe' } |
  ForEach-Object { Copy-Item -Recurse -Force $_.FullName $stage }

python "$root\src\tools\kodi_bn_pack.py" apply $stage $Payload
if ($LASTEXITCODE -ne 0) { throw 'payload apply failed' }
python "$root\src\tools\kodi_bn_pack.py" icons "$work\icons"
Copy-Item "$work\icons\bnstream.ico" "$stage\bnstream.ico"

# kodi.exe keeps its name (Kodi finds itself by it); its window and taskbar icon become the BN one
$rcedit = "$work\rcedit-x64.exe"
Invoke-WebRequest -UseBasicParsing -OutFile $rcedit 'https://github.com/electron/rcedit/releases/download/v2.0.0/rcedit-x64.exe'
& $rcedit "$stage\kodi.exe" --set-icon "$stage\bnstream.ico" --set-version-string FileDescription 'BN Stream' --set-version-string ProductName 'BN Stream'
if ($LASTEXITCODE -ne 0) { Write-Warning 'rcedit could not set the icon; the shortcuts still carry it' }

$vcArg = ''
if ($vc) { Copy-Item $vc.FullName "$work\vcredist_x64.exe"; $vcArg = "/DVCREDIST=$work\vcredist_x64.exe" }
# ISCC reads a relative OutputDir from the .iss folder: give it the full path
$Out = (New-Item -ItemType Directory -Force $Out).FullName
$iscc = "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe"
if (-not (Test-Path $iscc)) { choco install innosetup -y --no-progress | Out-Null }
& $iscc /Qp "/DAPPVER=$Version" "/DSTAGE=$stage" "/DICON=$stage\bnstream.ico" "/DOUTDIR=$Out" $vcArg "$PSScriptRoot\bnstream.iss"
if ($LASTEXITCODE -ne 0) { throw 'Inno Setup failed' }
Get-ChildItem $Out
# the staged app, for the smoke test
"$stage" | Out-File -Encoding ascii "$Out\stage.txt"
