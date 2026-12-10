# One command: copies web/ into the app (Gradle task syncWeb), builds the signed release APK and puts it in ..\apk\.
#   powershell -ExecutionPolicy Bypass -File android\build.ps1            (the next number of the series)
#   powershell -ExecutionPolicy Bypass -File android\build.ps1 -DryRun    (only says which number it would be)
#   powershell -ExecutionPolicy Bypass -File android\build.ps1 -Version 6.0.0   (one exact version, to align with Kodi / web)
#   ... -Committed   (bundle web/ from the last commit, not the working tree - use it for releases)
#   ... -DebugBuild  (V10: JVM unit tests + lint + a debug APK, id io.github.bennymat93.telenova.debug; no key, no gh, no version
#                     change; the APK goes to android\build\out\BN-Stream-debug.apk)
# Signing key (release only), given from OUTSIDE - this script never reads it, only checks that something is given:
#   -KeyProps <path to a keystore.properties>, or environment TN_KEYSTORE_FILE (+ TN_KEYSTORE_PASSWORD, TN_KEY_ALIAS,
#   TN_KEY_PASSWORD), or TN_KEY_PROPS, or %USERPROFILE%\.telenova-keys\keystore.properties (see app/build.gradle).
# Output folder: TN_BUILD_DIR when set (one per git worktree), else %USERPROFILE%\.telenova-build.
# Version: every release goes up by one inside the series of android\VERSION (e.g. "2.6" -> 2.6.1, 2.6.2, ...). The
# number is the count of published GitHub releases apk-<series>.N plus one - the same rule as the iOS app
# (ios-app/VERSION). versionCode = major*10000 + minor*100 + N, so every release installs over the one before.
# Needs: Android Studio (its JDK is used) and the Android SDK; the release key in %USERPROFILE%\.telenova-keys\
# (keystore.properties + telenova-release.jks - never in the repository).
param([switch]$DryRun, [string]$Version = '', [switch]$Committed, [switch]$DebugBuild, [string]$KeyProps = '')
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$buildRoot = if ($env:TN_BUILD_DIR) { $env:TN_BUILD_DIR } else { Join-Path $env:USERPROFILE '.telenova-build' }
if (-not $env:JAVA_HOME) { $env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr' }
if ($DebugBuild) {
    $sdkD = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
    if (-not (Test-Path (Join-Path $sdkD 'platforms'))) { throw "Android SDK not found ($sdkD)" }
    if (-not (Test-Path (Join-Path $here 'local.properties'))) {
        'sdk.dir=' + (($sdkD -replace '\\', '/') -replace ':', '\:') | Set-Content -Encoding ASCII (Join-Path $here 'local.properties')
    }
    Push-Location $here
    try {
        & .\gradlew.bat --console=plain testDebugUnitTest lintDebug assembleDebug
        if ($LASTEXITCODE -ne 0) { throw "Gradle failed ($LASTEXITCODE)" }
    } finally { Pop-Location }
    $dbg = Join-Path $buildRoot 'app\outputs\apk\debug\app-debug.apk'
    $outD = Join-Path $here 'build\out'
    New-Item -ItemType Directory -Force $outD | Out-Null
    Copy-Item $dbg (Join-Path $outD 'BN-Stream-debug.apk') -Force
    Write-Host "OK: debug APK $outD\BN-Stream-debug.apk (installs next to the released app)"
    return
}

# ---- version: <series>.<published releases of the series + 1>
$series = (Get-Content (Join-Path $here 'VERSION') -Raw).Trim()
if ($series -notmatch '^(\d+)\.(\d+)$') { throw "android\VERSION must be MAJOR.MINOR (now: '$series')" }
$major = [int]$Matches[1]; $minor = [int]$Matches[2]
$done = $null
try {
    $tags = & gh release list --limit 300 --json tagName -q '.[].tagName' 2>$null
    if ($LASTEXITCODE -eq 0) {
        $done = 0
        foreach ($t in $tags) { if ($t -match ('^apk-' + [regex]::Escape($series) + '\.(\d+)$')) { $done = [Math]::Max($done, [int]$Matches[1]) } }
    }
} catch { $done = $null }
if ($null -eq $done) { throw 'Cannot read the GitHub releases (gh missing or not signed in): the next version number is not known.' }
$patch = $done + 1
if ($Version) {                                   # one exact version asked for (X.Y.Z), e.g. to align with Kodi / web
    if ($Version -notmatch '^(\d+)\.(\d+)\.(\d+)$') { throw "-Version must be X.Y.Z (now: '$Version')" }
    $major = [int]$Matches[1]; $minor = [int]$Matches[2]; $patch = [int]$Matches[3]
}
$vName = "$major.$minor.$patch"
$vCode = $major * 10000 + $minor * 100 + $patch
Write-Host "Version $vName (code $vCode) - releases of $series so far: $done"
if ($DryRun) { return }
$pubFile = Join-Path $here '..\apk\version.json'    # never build a number that cannot install over the published APK
if (Test-Path $pubFile) {
    $pubCode = [int](Get-Content $pubFile -Raw | ConvertFrom-Json).versionCode
    if ($vCode -le $pubCode) { throw "versionCode $vCode is not greater than the published $pubCode (apk/version.json): raise android/VERSION or pass -Version" }
}
$gradleFile = Join-Path $here 'app\build.gradle'
$g = Get-Content $gradleFile -Raw
$g = [regex]::Replace($g, "versionCode \d+", "versionCode $vCode")
$g = [regex]::Replace($g, "versionName '[^']*'", "versionName '$vName'")
[IO.File]::WriteAllText($gradleFile, $g)
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
if (-not (Test-Path (Join-Path $here 'local.properties'))) {
    'sdk.dir=' + (($sdk -replace '\\', '/') -replace ':', '\:') | Set-Content -Encoding ASCII (Join-Path $here 'local.properties')
}
if ($KeyProps) { if (-not (Test-Path $KeyProps)) { throw "-KeyProps: no file at $KeyProps" }; $env:TN_KEY_PROPS = (Resolve-Path $KeyProps).Path }
$keyGiven = $env:TN_KEYSTORE_FILE -or ($env:TN_KEY_PROPS -and (Test-Path $env:TN_KEY_PROPS)) -or (Test-Path (Join-Path $env:USERPROFILE '.telenova-keys\keystore.properties'))
if (-not $keyGiven) {
    throw 'The release key is missing: give -KeyProps <file>, TN_KEYSTORE_FILE (+ passwords) or %USERPROFILE%\.telenova-keys\keystore.properties (an APK signed with another key cannot update the installed app).'
}
# -Committed: bundle web/ as it is in the last commit (a clean copy outside the repository), not the working tree -
# another session may be in the middle of editing web/ on this checkout.
$webDir = Join-Path $here '..\web'
if ($Committed) {
    $tmp = Join-Path $buildRoot 'web-committed'
    if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
    New-Item -ItemType Directory -Force $tmp | Out-Null
    $zip = Join-Path $tmp 'web.zip'
    & git -C (Join-Path $here '..') archive --format=zip -o $zip HEAD web
    if ($LASTEXITCODE -ne 0) { throw 'git archive failed' }
    Expand-Archive -Path $zip -DestinationPath $tmp -Force
    Remove-Item $zip
    $webDir = Join-Path $tmp 'web'
    $env:TN_WEB_DIR = $webDir
}
Push-Location $here
try {
    & .\gradlew.bat --console=plain assembleRelease
    if ($LASTEXITCODE -ne 0) { throw "Gradle failed ($LASTEXITCODE)" }
} finally { Pop-Location; Remove-Item Env:TN_WEB_DIR -ErrorAction SilentlyContinue }
# the build folder is outside the repository (see app/build.gradle)
$apk = Join-Path $buildRoot 'app\outputs\apk\release\app-release.apk'
$out = Join-Path $here '..\apk'
New-Item -ItemType Directory -Force $out | Out-Null
Copy-Item $apk (Join-Path $out 'TeleNova.apk') -Force
$gradle = Get-Content (Join-Path $here 'app\build.gradle') -Raw
$name = [regex]::Match($gradle, "versionName '([^']+)'").Groups[1].Value
$code = [regex]::Match($gradle, 'versionCode (\d+)').Groups[1].Value
$web = [regex]::Match((Get-Content (Join-Path $webDir 'version.js') -Raw), "WEB_VERSION\s*=\s*'([^']+)'").Groups[1].Value
$sha = (Get-FileHash (Join-Path $out 'TeleNova.apk') -Algorithm SHA256).Hash.ToLower()
$json = '{"versionName": "' + $name + '", "versionCode": ' + $code + ', "webVersion": "' + $web + '", "file": "TeleNova.apk", "sha256": "' + $sha + '"}'
[IO.File]::WriteAllText((Join-Path $out 'version.json'), $json + "`n")
Write-Host "OK: apk\TeleNova.apk  (app $name, web $web)"
Write-Host "Release it after commit + push:  gh release create apk-$name BN-Stream-Android-$name.apk --target gh-pages --latest --title `"BN Stream Android $name`""
