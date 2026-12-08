# V10: one emulator check of the debug APK (android\build.ps1 -DebugBuild first). Boots nothing itself: start the AVD
# with its own port, e.g.  emulator -avd Pixel_7_API35 -port 5584 -no-window -read-only -no-snapshot-save
# then:  powershell -File android\emu_check.ps1 -Serial emulator-5584 -Name phone
# Installs the debug app (its own id, never over the released one), starts it, prints the device profile the app
# computed (logcat tag TNDevice, debug builds only) and saves a screenshot in android\build\out\<Name>.png.
param([string]$Serial = 'emulator-5584', [string]$Name = 'device', [int]$Wait = 25)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$adb = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
$apk = Join-Path $here 'build\out\BN-Stream-debug.apk'
$out = Join-Path $here 'build\out'
& $adb -s $Serial wait-for-device
for ($i = 0; $i -lt 120; $i++) { if ((& $adb -s $Serial shell getprop sys.boot_completed 2>$null) -match '1') { break }; Start-Sleep 2 }
& $adb -s $Serial install -r $apk | Out-Host
& $adb -s $Serial logcat -c
& $adb -s $Serial shell am start -n io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity | Out-Host
Start-Sleep $Wait
& $adb -s $Serial logcat -d -s TNDevice:I | Select-Object -Last 3
& $adb -s $Serial logcat -d -b crash | Select-Object -Last 20
& $adb -s $Serial shell screencap -p /sdcard/tn_check.png
& $adb -s $Serial pull /sdcard/tn_check.png (Join-Path $out "$Name.png") | Out-Null
Write-Host "screenshot: $out\$Name.png"
