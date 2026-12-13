@echo off
rem One step for the owner (Windows CMD): puts the Android signing key of THIS PC into the repository's GitHub
rem secrets and starts the signed build. The key and passwords go from the files straight to GitHub (encrypted
rem there); nothing is printed or written anywhere else. Run on the PC that has %USERPROFILE%\.telenova-keys.
setlocal
set "K=%USERPROFILE%\.telenova-keys"
set "R=bennymat93/TeleNova"
if not exist "%K%\telenova-release.jks" (echo [X] No signing key on this PC: %K% - run this on the PC that built the app. & pause & exit /b 1)
if not exist "%K%\keystore.properties" (echo [X] Missing %K%\keystore.properties & pause & exit /b 1)
where gh >nul 2>nul || (
  echo Installing GitHub CLI...
  winget install --id GitHub.cli -e --silent --accept-source-agreements --accept-package-agreements
  set "PATH=%PATH%;%ProgramFiles%\GitHub CLI"
)
gh auth status -h github.com >nul 2>nul || (echo A browser opens: sign in to GitHub and approve. & gh auth login -h github.com -p https -w)
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference='Stop'; $k=$env:K; $r=$env:R; $p=@{};" ^
  "Get-Content -LiteralPath (Join-Path $k 'keystore.properties') | ForEach-Object { if ($_ -match '^\s*([A-Za-z]+)\s*[=:]\s*(.*?)\s*$') { $p[$matches[1]]=$matches[2] } };" ^
  "foreach ($n in 'storePassword','keyAlias','keyPassword') { if (-not $p[$n]) { throw ('keystore.properties has no ' + $n) } };" ^
  "$b=[Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $k 'telenova-release.jks')));" ^
  "gh secret set TN_KEYSTORE_B64 -R $r -b $b; if ($LASTEXITCODE) { exit 1 };" ^
  "gh secret set TN_KEYSTORE_PASSWORD -R $r -b $p['storePassword']; if ($LASTEXITCODE) { exit 1 };" ^
  "gh secret set TN_KEY_ALIAS -R $r -b $p['keyAlias']; if ($LASTEXITCODE) { exit 1 };" ^
  "gh secret set TN_KEY_PASSWORD -R $r -b $p['keyPassword']; if ($LASTEXITCODE) { exit 1 }"
if errorlevel 1 (echo [X] The secrets were not saved - see the message above. & pause & exit /b 1)
echo [OK] 4 secrets saved. Starting the signed build on GitHub...
gh workflow run android.yml -R %R% --ref android-release
if errorlevel 1 (echo [X] Could not start the build - tell Claude. & pause & exit /b 1)
echo [OK] Build started. Claude publishes the signed APK when the checks pass (about 20 minutes). You can close this window.
pause
