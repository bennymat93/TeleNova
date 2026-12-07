REPORT: Android app / native bridges history (repo `C:\My Projects\novaTV Addon`, branch gh-pages, HEAD ac80bdb5)

Everything below was read from files, git, `gh release list` and the SDK folders unless marked INFERRED. Nothing was edited or built. Two scratch extracts of HANDOFF were written outside the repo, in the session scratchpad.

## 0. Current state

- Published Android app is 8.0.2: `apk/version.json` = `{"versionName": "8.0.2", "versionCode": 80002, "webVersion": "8.0.2", "file": "TeleNova.apk", "sha256": "e4cb811b…378a4d"}`. `android/app/build.gradle` has `versionCode 80002`, `versionName '8.0.2'`.
- `android/VERSION` contains `6.7` (stale series; 7.0.1 and 8.0.2 were built with `-Version`).
- Web/Kodi are at 9.4.9. HANDOFF line 4: "אפליקציות: Android/iOS/Mac **8.0.2** עם אייקון B (טוענות את האתר החי, לכן מקבלות את גרסת ה-web העדכנית)".
- `android/` and `apk/` are clean in git. Untracked at repo root, unrelated: `Includes_BNV8.xml`, `design/`, `src/App.test.tsx`, `test.mjs`.
- Sources: `android/app/src/main/java/io/github/bennymat93/telenova/` holds MainActivity.java (929 lines), FilesActivity (344), NativePlayer (251), OfficialPlayer (249), HelperRelay (213), Updater (185), Storage (88), MediaRelay (65), AdBlock (48), Scanner (30); `assets/shell.js` (348).
- Build config: compileSdk 36, targetSdk 35, minSdk 24, Java 17, `minifyEnabled false`.
- Dependencies: `androidx.webkit:webkit:1.14.0`, `media3-exoplayer` / `-hls` / `-dash` 1.8.0, `com.google.android.gms:play-services-code-scanner:16.1.0`.

## 1. Timeline of Android releases

Source: `git log -- android apk`, the `apk-*` tags, and `apk/README.md` (which stops at 6.1.2).

| Version | Date | Commit | What it added |
|---|---|---|---|
| 1.0.0 | 18/11 | b008d617 | One APK for phones, tablets, Android TV and car units; web 5.1.0 in a native shell; Files screen. No GitHub release tag. |
| 1.0.1 | 18/11 | 8aaf6156 | Live site is the content, built-in copy is the offline fallback; review fixes. No tag. |
| 1.1.0 | 18/11 | e8a6540e | Helper Worker built in (`HelperRelay.java`: Real-Debrid, StremThru, Ktuvit, epgshare01, YouTube); Telegram sign-in fix (`dropPending` / `setFlood` shims); Russian; on-screen name "BN Stream". |
| 2.0.0 | 19/11 | 44de9a31 | Web 5.2.2; `bnstream://setup/…` and `#setup=` links; refused certificate falls back to the built-in copy. |
| 2.0.1 | 19/11 | 74c75c61 | One full backup file `BN_Stream_backup.tncfg` (replaced, not duplicated); `showSaveFilePicker` hidden; web 5.4.0. |
| 2.5 | 19/11 | 6f31a8d4 | Number aligned with iOS; web 5.4.1; code same as 2.0.1. |
| (numbering) | 19/11 | 264ad490 | `android/VERSION` plus `build.ps1` counting `apk-<series>.N` releases. |
| 3.0.1 | 19/11 | 08d2bfee | All in one (web 5.5.0, `aio.js`). |
| 3.0.2 | 19/11 | 3dc9ecc9 | Web 5.6.0 (Edit sources). |
| 6.0.0 | 19/11 | 9f406d35 | One version everywhere; small round floating menu button only on backup/settings pages; `build.ps1 -Version`. |
| 6.0.1 | 19/11 | 43f325b3 | Number alignment only. |
| 6.1.1 | 24/11 | cc9e7795 | `BNNative.fullUpdate` (`Updater.java`, new permission REQUEST_INSTALL_PACKAGES), `clipRead` / `clipWrite`; no system keyboard over the page keyboard (`osk_on`); `-Committed`. |
| 6.1.2 | 24/11 | a7335083 | Web 6.1.2 only. |
| 6.1.3, 6.1.4 | 24–25/11 | 2f2f671d, b4945752 | Web bundles only. |
| 6.1.5 | 25/11 | 9e160995 (+2b0530d8) | Plain-http add-ons and links (cleartext, mixed content always allowed). |
| 6.1.6 | 25/11 | 71beb4f5 | Web bundle. |
| 6.1.7 | 25/11 | 2fb40f7b (+1bee1d66) | Web 6.1.7 (`http:` in CSP); `build.ps1` refuses a versionCode not above the published one. |
| 6.2.0 | 25/11 | 718eb053 | Web 6.2.0 (full sync, `twins.js`). |
| 6.5.0 | 25/11 | bb3ef4ae (+a2f0113c) | PiP, portrait/cut-out full screen, edge to edge (targetSdk 35), Android 12 splash, auto-return to the live site, App-menu shortcut, video size in play messages. |
| 6.6.0 | 27/11 | e9cc3c58 (+0e4d527d) | `TG.wake` on resume; back-online reload waits for `TN.busy`; update download progress (percent, MB, time left, cancel). |
| 6.7.3 | 02/12 | abf7b0ef (+54872da7) | `OfficialPlayer.java`: a service's own web player in a second WebView (Widevine only for that site, other sites blocked, Back closes). |
| 6.7.5 | 02/12 | af4697c6 | Web bundle. |
| 6.7.7 | 02/12 | fc76a5d5 (+48d9560a, b89a3004) | Media3 native playback bridge phase 1 (`NativePlayer.java`, `TeleNovaNative.player` v1); ad/tracker host blocking (`AdBlock.java`). |
| 7.0.1 | 03/12 | 68099442 (+cbaff196) | Native QR scanner (`Scanner.java`, Play services) and media-range relay (`MediaRelay.java`, `TNMediaRelay.range`). |
| 8.0.2 | 03/12 | c6b1f875 (+255dd5d7) | Web 8.0.2; new icon "B Orbit Lens" (own `res/mipmap-*`, adaptive + monochrome, roundIcon). Marked latest on GitHub. |

GitHub release tags that exist: `apk-1.1.0, 2.0.0, 2.0.1, 2.5, 3.0.1, 3.0.2, 6.0.0, 6.0.1, 6.1.1` through `6.1.7`, `6.2.0, 6.5.0, 6.6.0, 6.7.3, 6.7.5, 6.7.7, 7.0.1, 8.0.2`.

Nothing was built for 9.x: no BLE bridge, no torrent bridge, no Media3 FFmpeg audio (phase 2), no Telegram localhost stream (phase 3).

## 2. How a release is built and published today

There is no Android CI. `.github/workflows/` holds only `catalog.yml`, `epg.yml`, `ios-app.yml`, `mac-app.yml`. Android is built locally on this PC.

**Build command** (`android/build.ps1`, params `[switch]$DryRun, [string]$Version = '', [switch]$Committed`):
```
powershell -ExecutionPolicy Bypass -File android\build.ps1 -Committed -Version X.Y.Z
```
- **Version number:** the series comes from `android/VERSION` (must be MAJOR.MINOR). Patch = highest N among `gh release list` tags `apk-<series>.N`, plus 1. `-Version X.Y.Z` overrides. versionCode = major*10000 + minor*100 + patch. `gh` must be signed in or the script throws.
- **Guard:** it throws if the new versionCode is not above `apk/version.json` versionCode.
- **Gradle edit:** it rewrites `versionCode` / `versionName` in `android/app/build.gradle` by regex; do not edit them by hand.
- **Toolchain:** JAVA_HOME defaults to `C:\Program Files\Android\Android Studio\jbr`; SDK is `$env:ANDROID_HOME` or `%LOCALAPPDATA%\Android\Sdk`; `local.properties` is written if missing.
- **Key:** it throws if `%USERPROFILE%\.telenova-keys\keystore.properties` is missing. The path is referenced in `build.ps1` and in `app/build.gradle` (`new File(System.getProperty('user.home'), '.telenova-keys/keystore.properties')` with storeFile, storePassword, keyAlias, keyPassword; `telenova-release.jks` beside it). I did not open it. README: "The key is NOT in the repository and must be backed up: an APK signed with another key cannot be installed over the existing app."
- **`-Committed`:** runs `git archive HEAD web` into `%USERPROFILE%\.telenova-build\web-committed\web` and sets `TN_WEB_DIR`. Use it for releases.
- **Gradle run:** `gradlew.bat --console=plain assembleRelease`. Task `syncWeb` (`android/sync_web.gradle`) copies `web/**` to `assets/web/**`, excluding `tests/**` and `**/*.md`. `BuildConfig.WEB_VERSION` comes from `web/version.js`.
- **Output:** build dir is `%USERPROFILE%\.telenova-build\app` (outside the repo). The APK `…\outputs\apk\release\app-release.apk` is copied to `apk/TeleNova.apk`, and `apk/version.json` is written.

**`apk/version.json` format** (one line plus newline): `{"versionName": "X.Y.Z", "versionCode": N, "webVersion": "<WEB_VERSION>", "file": "TeleNova.apk", "sha256": "<lowercase hex>"}`.

**Publish steps** (the script prints the last line; also in `DOWNLOADS.md`):
1. Commit `android/` and `apk/`, push to gh-pages.
2. `cp apk/TeleNova.apk BN-Stream-Android-X.Y.Z.apk`
3. `gh release create apk-X.Y.Z BN-Stream-Android-X.Y.Z.apk --target gh-pages --latest --title "BN Stream Android X.Y.Z"`

`apk/README.md` (Hebrew) carries a "חדש ב-X" section per release but was last updated at 6.1.2.

**In-app updater** (`Updater.java`):
- `static final String BASE = "https://bennymat93.github.io/TeleNova/apk/";`
- `static void check(final Activity a, final Done cb)` fetches `BASE + "version.json"` (64 KB cap) and sets `newer = j.optLong("versionCode", 0) > BuildConfig.VERSION_CODE`.
- It then runs `offer` → `download` (progress, SHA-256 compare, throws "sha256 differs") → `install` (system installer, needs REQUEST_INSTALL_PACKAGES); `resume(Activity)` continues after the permission screen.
- Trigger chain: `web/app.js:3005 async function fullUpdate(say)` → line 3011 `window.BNNative.fullUpdate()` → shell.js `askV({t:'update'}, 20000)` → `MainActivity.onMessage` `case "update"` (line 784).

**Site use:**
- `index.html:54` Android card links `apk/TeleNova.apk`; the direct link is `https://bennymat93.github.io/TeleNova/apk/TeleNova.apk`.
- No file in `web/` reads `apk/version.json`: grep over `web/` finds only `web/app.js` and `web/osk.js` referencing `BNNative`. The updater is the only consumer I found.
- The app separately reads the site's `web/version.js` (`MainActivity.checkSiteVersion()`, line 296, regex on `WEB_VERSION`) to choose live site vs built-in copy.

**iOS / Mac, for contrast:**
- `ios-app.yml`: triggers on push to gh-pages touching `ios-app/**` (not `*.md`) or on `workflow_dispatch`; runs on `macos-latest`. Version comes from `ios-app/VERSION` (a full x.y.z is used as is, otherwise series + count of `ios-<series>.N` releases + 1). It runs xcodegen, `bash ios-app/build.sh prepare|ipa|sim`, a simulator self-test with tour and playtest, and commits the unsigned `ios/TeleNova-Web-<v>.ipa` plus a release `ios-<v>`.
- `mac-app.yml`: same triggers for `mac-app/**`; universal, ad-hoc signed; commits `mac/BN-Stream-macOS-<v>.zip` and creates the release `mac-<v>`.
- HANDOFF 389 and MEMORY: if a macOS workflow is found disabled, ask the owner; do not re-enable it.

## 3. Open / unverified items (Android app, TV, car units, tablets)

HANDOFF line numbers refer to `src/HANDOFF.md`.

1. **Apps for the latest version plus Bluetooth** (L8): "**פתוח אחרי 9.4.9:** שאריות V9.0 – רק Bluetooth מקורי באפליקציות (השאר בוצע ב-9.4.9); … אפליקציות Android/iOS/Mac לגרסה האחרונה (עם Bluetooth)". PROGRESS 129: "Open: native BLE in the apps, live check of 9.4.9, … Android / iOS / Mac builds."
2. **Native BLE bridge** (L97, L183): "אפליקציות – BLE native (בריפים `src/qa/web/sleep/ANDROID.md`, `IOS.md`; סשני אפליקציה נפרדים)".
   - Contract (`src/qa/web/sleep/ANDROID.md`): `window.TNNativeHR = {available() -> boolean, start(onSample, onStatus) -> Promise<{name,id}>, stop()}`.
   - Scan service `0000180d-…`, notify `00002a37`, battery `0x180F/0x2A19`.
   - Permissions: BLUETOOTH_SCAN (`neverForLocation`) and BLUETOOTH_CONNECT on API 31+, ACCESS_FINE_LOCATION on API ≤ 30, asked only on "Connect".
   - Reconnect 2 s × tries, max 6. Never log HR.
   - Phase 3: a `connectedDevice` foreground service running a Java port of `core.Detector`, PUT to the Worker `/sleep/<32 hex>`.
   - The brief says the shell uses `evaluateJavascript` only. That is partly outdated: the code uses a `TNAndroid` WebMessage channel (`JavaScriptReplyProxy`, `MainActivity.onMessage` line 715).
   - Web consumer: `web/sleep.js:1075–1089` (`NativeBridgeSource`), capability probe at line 1506.
   - Brief note: "`MainActivity.java` onStop pauses every `<video>`" (code line 221).
3. **Native QR scanner** (L154): "נשאר: סורקי QR מקוריים באפליקציות, בדיקה חיה בין שני מכשירים אמיתיים". L203 says about the web side: "(שינוי קטן ב-web בצד שלנו – עוד לא נכתב)".
   - Android side is done since 7.0.1: `shell.js:317` exposes `scanQr` only when `window.__tnQr` (Play services present); `MainActivity` `case "scanqr"` (line 729) calls `Scanner.scan`.
   - `web/transfer.js:1019` has `api.scanQr`, and `web/mysources.js:1217` uses `X.scanQr` only when `'BarcodeDetector' in root`.
   - Not verified: whether `transfer.js` `scanAny` actually calls `TeleNovaNative.scanQr` (I did not read it); on devices without Play services (most car units and TV boxes) there is no scanner.
4. **Native playback bridge** (L389): "**גשר ניגון מקורי באפליקציות (design675 סעיף C) [לא התחיל – שחרורי אפליקציות נפרדים]**". L189 gives the later status: "נגן מובנה: Android שלב 1 (Media3) נבנה; iOS/Mac VLCKit לא התחיל."
   - Remaining for Android (L389): "שלב 2 – הרחבת FFmpeg audio של Media3 (ac3, eac3, dca, mp2, flac, vorbis, opus; בלי חלקי GPL; arm64-v8a + armeabi-v7a; הודעת LGPL); שלב 3 – טלגרם: `ServerSocket` על 127.0.0.1, פורט אקראי, token לכל זרם, מושך דרך `TNNPlay.tgRead`".
   - Contract (L389): `TeleNovaNative.player = {v:1, caps() → {engine:'media3'|'vlc', containers, video, audio, tg, pip}, open({url, at, live, mime, headers, title, langs, tg}) → {id}|{error}, cmd(id, 'play'|'pause'|'seek'|'rate'|'volume'|'mute'|'audio'|'sub'|'close', value)}`; events `CustomEvent('tn-nplayer', {detail:{id, ev,…}})`; times in seconds; the native surface sits under a transparent WebView.
   - Web side: `web/nativeplay.js` (`self.TNNPlay`), `web/player.js:1466, 1508`.
   - `design675.md` is not in the repo (L137: "סקרצ'פד של הסשן, לא בריפו").
5. **Official player overlay** (L211): "`TeleNovaNative.official` / הודעת `{op:'official'}` ל-`TNAndroid` – **לא נבדק על מכשיר**". L395: "ניגון DRM בתוכו לא נבדק על מכשיר". L389: "לוודא על מכשיר את הקריאה לחלון "הנגן הרשמי" מ-`web/watch.js` (`officialBridge`)".
6. **Media-range relay** (L204–205): built in 7.0.1 (`window.TNMediaRelay.range`, `case "mrange"` line 730). The design note (L205) said Android should use "`ServerSocket` 127.0.0.1 עם token". What shipped is b64 over the message channel (shell.js 328–338). No device verification is recorded.
7. **Torrent bridge** (L119, L180): "פתוח: … Android (`src/qa/web/torrent/ANDROID.md`)". Not built.
   - Planned `TorrentBridge.java` on `TeleNovaNative`: `torrServerAlive()`, `vpnOn()`, `torrentCall(path, jsonBody)`, `openTorrent(hash, index, title)`; port 8090 "**not verified**".
   - `magnet:` should go to `TN.link('magnet',{url})` in `MainActivity.deliverLink` (line 665).
   - Do not bundle libtorrent or TorrServer (GPL).
8. **`prompt()` in a WebView** (L191): "\"משתמש חדש\" משתמש ב-`prompt()` (לא עובד ב-WebView), תצוגת TV, מסכי המקבל אחרי התיקון" – left / not checked.
9. **YouTube muted start** (L81): "YouTube מושתק בהפעלה ב-WebView של אנדרואיד (embedplay.js)" – shipped in 9.0.2. PROGRESS 11: "Not verified: real iPhone/iPad/Android devices, live Kodi receiver, camera scan."
10. **Real devices never used** (L298): "**לא הותקנו על מכשיר אמיתי על ידינו.**" L303: "**מחכה לבעלים – מכשירים:** התקנת ה-APK וה-IPA (חתימה עצמית) ובדיקה; אייפד מגע (4.2.3); CarPlay (4.2.4); העברת הגדרות בין שני מכשירים + 2FA (4.2.0)." L433: "בדיקה על מכשירים אמיתיים: Android (סטרימר 32/64, טלפון, רכב), iOS, Mac – הזיהוי נבדק רק בסימולציה וב-Windows."
11. **Car box (Kodi side)** (L405–406): "במכשיר ה-CarPlay ברכב שרשימות הסרטים נטענות (4.2.4)". PROGRESS 101: "BUG-025 | High | Car box: TMDb unreachable on its network, every list empty | `netfix.py` | fixed 4.2.4 (not yet seen on the box)". PROGRESS 155: "Needs the owner's devices: iPad touch repair (4.2.3), car box TMDb route (4.2.4)…". INFERRED: the owner's car device is an Android "CarPlay / AI box", i.e. the `car_box` class of the wider goal.
12. **TV look never seen** (PROGRESS 134): "the TV look never seen". PROGRESS 16: "Not verified on real iPhone/TV/Kodi." L395: "**נשאר:** סבב QA נוסף על 6.7.3 + בדיקות הבעלים על מכשירים אמיתיים (כתוביות AI עם מפתח אמיתי, Real-Debrid, גלילה ברשימת הקישורים, מראה TV)". L264: "**לא נבדק:** … המקלדת במכשיר טלוויזיה אמיתי".
13. **Device-specific layout requirement** (L179, owner addition 03/12): "**פריסה לפי מכשיר** – פריסה ייעודית לכל סוג: טלפון לאורך/לרוחב (ניווט תחתון, יד אחת, אזור אגודל), טאבלט/אייפד (שני טורים, מגע + מקלדת), מחשב (סרגל צד, …), TV (10 רגל, פוקוס ברור, אזור בטוח, שלט), מכונית/מסך קטן, מתקפל; נקודות שבירה לפי רוחב וגם לפי סוג קלט (pointer: coarse/fine, hover) ולא רק לפי מכשיר". The web has no car / foldable / tablet device value today (see Code facts).
14. **`apk/README.md` "מה לא נבדק"** (still listed):
    - any real device (phone, TV/streamer, car system), Android 7–14;
    - Telegram login and playback in the app;
    - system file picker import/export, share/move/rename/delete;
    - real `#pair=` link, t.me links and Share;
    - full-screen button and orientation lock on a phone, long background radio;
    - installing an update end to end ("את ההרשאה עצמה לא הפעלתי");
    - StremThru / Ktuvit / epgshare01 / YouTube through the built-in helper, finishing an RD login;
    - 2.0.0 on a tablet or phone.
15. **`apk/README.md` known limits:**
    - TV: a text field opens the IME and arrows go to it.
    - Google Drive OAuth is blocked in a WebView (`android/WEB_CHANGES_NEEDED.md` §2; needs `telenova://gdrive#…` or `assetlinks.json`, "Not tested").
    - The screen does not stay on for the YouTube embed.
    - Large Telegram files save only via the small-file path (§3).
    - TV devices without a system picker have no "from device" import.
    - "Android Auto / Android Automotive (ממשק הרכב של גוגל) לא נתמך; מערכות רכב שמריצות Android רגיל - כן".
    - The built-in helper is not a general IPTV helper (§5); its address travels in backups (§6).
16. **`android/WEB_CHANGES_NEEDED.md` items 1–7** (web-side changes that were optional). Their status in `web/` was not rechecked, except that `shell.js` `fab()` still exists (line 165), so §1 looks undone.
17. **Kodi-side Android** (L557): "מכשירי Android (ייתכן ש-`RenderCapture` מחזיר מסך שחור עם פענוח חומרה…)" – not verified. L770: "**לא נבדק על מכשיר אמיתי** (Android/iOS/Mac). ב-Android הזיהוי מריץ `/system/bin/pm list features` ו-`getprop`".
18. **Repo size** (`docs/WEAKNESSES.md` W-09): "open, larger | every release now also commits the APK (8.4 MB)… no decision on Git LFS / releases-only hosting". W-02 open: apps checked on emulators / simulators / CI only.

## 4. Owner decisions that constrain the app

- **Build cadence** (L189): "**החלטת הבעלים 03/12: כל האפליקציות – Android, iOS ו-Mac – נבנות ומתפרסמות רק לגרסה האחרונה של הסבב (אחרי 7.0.5), לא לכל גרסת ביניים.**" The apps load the live site. L178 has the same pattern: "האפליקציות ייבנו על 7.1.1".
- **Name / ids:** on-screen name "BN Stream" (L260: "שם האפליקציות \"BN Stream\""). Package id `io.github.bennymat93.telenova` and download name `apk/TeleNova.apk` stay unchanged so installs update and links keep working (`android/README.md` "Name"). The release asset is `BN-Stream-Android-X.Y.Z.apk`, tag `apk-X.Y.Z`. The same release key is mandatory.
- **One version everywhere** since 6.0.0 (L270); app versions align with web/Kodi through `-Version`.
- **No DRM / paid content inside TeleNova** (L217): "**מגבלות קשיחות:** אין ניגון תוכן DRM של שירות בתשלום בתוך TeleNova; אין סיסמאות". Paid services open only in their official app or site; `OfficialPlayer` allows Widevine only for that service's own site.
- **Everything plays inside the app** (R3, L211): no `window.open` / `_blank` / `vlc://` / `intent://` for playback in `web/`; guarded by `src/qa/web/t_noexternal.js`.
- **Media relay never through the Worker** (L204): "**לא דרך ה-Worker** (מדיניות)". For Real-Debrid the apps use a native reader from the device (L161).
- **AI subtitles for every source** (L161): the shell's native reader is a mandatory link in the chain (Android MediaRelay).
- **No dependency on the ASUS PC server** (L145).
- **Telegram session** is never copied between devices (CLAUDE.md, L194, L280); the transfer tool uses a login token.
- **Sleep watch:** health data stays on the device, opt-in; "**בלי חשבון מפתח בתשלום**" (L183); plain BLE GATT, no Play services needed for it. The owner watches mainly on Android streamers, so the phone-as-sensor-hub path matters.
- **Torrents:** only the owner's own sources; no bundled GPL engine.
- **Ad-host blocking** in all three apps (6.7.7).
- **Device setting is per device,** never synced or restored (`DEVICE_KEYS = ['device','zoom']`, L280; app.js comment "never synced (Kodi 4.2.3 rule)").
- **Economy rule** (L252, 18/11, binding): work economically, targeted tests; "האפליקציות מציגות את האתר החי – עדכון רשת מגיע אליהן ברענון".
- **Not supported:** Android Auto / Automotive OS as Google's car UI (`apk/README.md`). The manifest declares no automotive feature or metadata.
- **Session split in history:** Android work was done by a separate session, `android-apk`; `web/` "belongs to the web session" (`WEB_CHANGES_NEEDED.md`).

## 5. Emulator / device testing done before, and the local SDK

**How the BN Stream APK was tested** (`apk/README.md`): emulators only, on this PC.
- Android TV emulator (Android 16) for 1.0.0, 2.0.0, 2.0.1, 3.0.x, 6.0.x, 6.1.x. Checks included clean install, D-pad navigation, TV layout, Kan 11 live, a wrong-clock fallback, a `bnstream://setup/<test payload>` link, MKV HEVC 10-bit + E-AC3 and H.264 + DTS samples, the page keyboard, and the update offer up to the "unknown apps" screen.
- Tablet emulator (Android 15) for 1.0.0–1.1.0: rotation, deep link `telenova://open#/backup`, backup export/restore, airplane-mode first start.
- 6.0.0: phone layout tested on the TV emulator resized to 1080x2340 (INFERRED: via `adb shell wm size`; the command is not recorded).
- 6.7.3 (L395): "ב-Android נבדק באמולטור: עולה, הנגן נפתח, כאן 11 מנגן חי".
- Install method in the README: `adb install -r TeleNova.apk`.
- No script for testing the BN Stream APK exists under `src/qa` or `android/`; APK tests were manual adb sessions. There is no Android self-test or tour mode like the iOS `-selftest -tour -playtest` in `ios-app.yml`.

**Scripts that exist (they test Kodi on Android, not the app):**
- `src/qa/android_qa.ps1 -Avd Medium_Tablet -Apk <kodi arm64 apk> [-Minutes 6]`:
  - `adb emu kill`, then `emulator.exe -avd <Avd> -no-window -no-audio -no-snapshot-load -no-snapshot-save -no-boot-anim -gpu swiftshader_indirect`;
  - waits for `getprop sys.boot_completed`; `adb install -r`; `appops set org.xbmc.kodi MANAGE_EXTERNAL_STORAGE allow`;
  - pushes the build to `/sdcard/Download/tn/.kodi`; writes `xbmc.data=` to `/sdcard/xbmc_env.properties`;
  - starts with `monkey -p org.xbmc.kodi -c android.intent.category.LAUNCHER 1`; pulls kodi.log; `dumpsys meminfo`; `adb exec-out screencap -p`.
- `src/qa/android_native_test.py`: runs `src/native/tntest` per ABI via adb, using NDK `%LOCALAPPDATA%\Android\Sdk\ndk\28.2.13676358`. Recorded result (L663): "אמולטור TV x86 Android 16: x86 + armeabi-v7a; אמולטור טאבלט: x86_64 + arm64-v8a".
- `src/qa/t_pair_live.py` (PC ← emulator pairing) and `src/qa/stress_repro.ps1` also reference adb or the emulator.

**Lessons recorded:**
- L446: an emulator at 92% storage made Android delete Kodi's Python libs → `pm clear org.xbmc.kodi`; a port clash was solved with an adb forward to another port.
- L666: the emulator clock was in August → TLS "not yet valid"; cold boot fixes the clock.
- L642: Kodi crashed in Zeroconf on the tablet emulator when the network was down.
- `apk/README.md`: one "not responding" after a refresh under full PC load.
- L662: `/storage/emulated` is `noexec`.

**AVDs under `%USERPROFILE%\.android\avd`:**

| AVD | Image | Screen | Notes |
|---|---|---|---|
| `Medium_Tablet` | `system-images\android-35\google_apis_playstore_tablet\x86_64` | 2560x1600 @320, landscape | Play Store on, RAM 1907 |
| `Pixel_7_API35` | same tablet image | 1080x2400 @420, portrait | device pixel_7, Play Store "no", RAM 8192; a phone-shaped AVD on the tablet image |
| `Television_1080p_Edited` | `system-images\android-36\android-tv\x86` | 1920x1080 @320 | tag `android-tv`, dPad yes, no Play Store, RAM 2048 |

**System images under `%LOCALAPPDATA%\Android\Sdk\system-images`:** only `android-35/google_apis_playstore_tablet/x86_64` and `android-36/android-tv/x86`.
- Android TV image: yes.
- Automotive image: no (no `android-automotive*` folder).
- No plain phone image and no foldable AVD.
- INFERRED: the android-tv image has no Play services code scanner, so `scanQr` is undefined there.

**SDK tools:**
- sdkmanager: `%LOCALAPPDATA%\Android\Sdk\cmdline-tools\latest\bin\sdkmanager.bat` (`avdmanager.bat` beside it).
- `emulator\emulator.exe` and `platform-tools\adb.exe` are present.
- platforms: android-34, 35, 36, 36.1, 37.0. build-tools: 34.0.0, 35.0.0, 36.0.0, 36.1.0, 37.0.0. ndk and cmake are present.
- `ANDROID_HOME` / `ANDROID_SDK_ROOT` are not set in the shell.

## 6. CLAUDE.md rules that apply to app work

**Project `CLAUDE.md`:**
- Read `src/HANDOFF.md` "התחל כאן" and then `docs/PROGRESS.md`; answer the owner in Hebrew.
- Iron rule: work until every open task is done, tested and released; no "should I continue?". Stop only for owner-only things (password / 2FA, login, physical device, money), an owner decision listed in PROGRESS, or the safety rules.
- After each finished piece, update `docs/PROGRESS.md` and the HANDOFF "open tasks" list in the same commit.
- Releases: every pushed update raises the version. `python src/tools/bump.py X.Y.Z "news"` covers the four Kodi add-ons, followed by the full build, commit and push to gh-pages, and a check of `https://bennymat93.github.io/TeleNova/repo/addons.xml`. Python 3.8 syntax for add-on code; run the unit tests listed in HANDOFF before every release.
- For the APK the analogue is `build.ps1`, then commit/push, then `gh release create apk-X.Y.Z`. INFERRED: verify that `https://bennymat93.github.io/TeleNova/apk/version.json` serves the new version.
- Safety:
  - Never type, read out or store the owner's passwords, 2FA codes, Telegram session, API keys or tokens (this covers the keystore passwords in `.telenova-keys`).
  - Never copy a Telegram session between devices.
  - Never run `src/qa/qa_all.ps1`, `qa_fast.ps1` or `t_quiet_live.py`; use `qa_live.ps1` and `deploy_local.py`.
  - No secrets in commits (`.nvp`, `gdrive_client.json`, keys); never bypass push protection.
  - Check that Kodi is idle (`Player.GetActivePlayers` empty) before restarting it.

**Memory index:** bump the version on every update; keep the task list and `docs/PROGRESS.md` current with time estimates; work economically (merged agents, one review pass, targeted tests); macOS runners "noctua first" – a disabled workflow is the owner's, ask before re-enabling.

**Global `CLAUDE.md`:** only the "תמשיך" resume shortcut.

## Code facts relevant to the wider goal (device detection and layout)

**Android side**
- The only classification is the boolean `tv`, `MainActivity.onCreate` lines 139–141:
  `tv = getPackageManager().hasSystemFeature(PackageManager.FEATURE_LEANBACK) || (um != null && um.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION);`
- It is passed to the page only through the user agent, line 329:
  `s.setUserAgentString(s.getUserAgentString() + (tv ? " Android TV" : "") + " TeleNovaApp/" + BuildConfig.VERSION_NAME + " BNStream/" + BuildConfig.VERSION_NAME);`
- There is no car, tablet, foldable or desktop detection and no device object on the bridge.
- Markers set by `shell.js`: `window.TeleNovaAndroid = true` (line 10), `window.BNNative` (290), `window.TeleNovaNative = {helper, platform:'android', save, files, scanQr?, player}` (311), `window.TNMediaRelay` (328), `window.TNShell` (340).
- Message channel: `TNAndroid.postMessage(JSON)` → `MainActivity.onMessage(String data, JavaScriptReplyProxy reply)` (line 715), with ops `official`, `officialClose`, `officialShow`, `scanqr`, `mrange`, `osk`, `play`, `files`, `menu`, `refresh`, `relay`, `clipread`, `clipwrite`, `update`, `tgqr`, `save*`, `np-*`.
- `shell.js` is injected at document start (falling back to `onPageStarted` / `onPageFinished`, lines 438 and 446).
- Manifest: LAUNCHER and LEANBACK_LAUNCHER on one activity; `touchscreen` and `leanback` features `required="false"`; `resizeableActivity="true"`; `supportsPictureInPicture`; `configChanges` includes `screenLayout|smallestScreenSize|uiMode|density`, so the activity is not recreated on fold or resize; `android:banner="@drawable/banner"`.

**Web side**
- `web/shell_core.js:7` `TV_RE`; `:8` `function isTvUA(ua)`; `:10` `function pickShell(device, isTv, width)` returns the device setting if it is `tv|phone|desktop`, else `tv` if `isTv`, else `w < 600 ? 'phone' : w < 1024 ? 'tablet' : 'desktop'`; `:54` `wantLite(pref, shell, mem, search)`.
- `web/app.js:212` `const IS_TV = SC.isTvUA(navigator.userAgent);`. `applyCfg()` (line 3253) sets `<html data-shell>` and the classes `tv|phone|desktop|lite`.
- `cfg.device` accepts only `auto|tv|phone|desktop`. Shell values are `tv|phone|tablet|desktop`; there is no car or foldable value.
- `web/style.css` (1351 lines) is keyed on `[data-shell="…"]`, with 13 `min-width`, 6 `max-width`, 5 `hover`, 1 `pointer`, 2 `orientation` and 1 `horizontal-viewport-segments` media queries.
- Other shell detections: `web/transfer.js:388`, `web/sources.js:1633`, `web/backup.js:428`, `web/embedplay.js:223` (`isAndroidView`), `web/app.js:14`.
- New in 9.4.9, not read: `web/devcheck.js` (595 lines, `#/devcheck`), test `src/qa/web/t_devcheck.js`.

**Existing car heuristics (Kodi side, reusable as a reference)**
- `src/plugin.video.nova/resources/lib/profiles.py` profiles: `pc, tv64, tv32, phone, tablet, car, ios, mac`.
- `CAR_WORDS` (lines 127–130): car, auto, automotive, headunit, head unit, head_unit, fyt, uis7862, uis8581, ums512, sc9853, px5, px6, px30, ts10, ts18, teyes, joying, atoto, dasaita, mekede, junsun, xtrons, pumpkin, eonon, hizpo, isudar, kaier, topway, allwinner-t3, t8, ac8227, ac8257, mtk8227, carplay, dudu, ownice, navifly, zlink, incar, vehicle.
- `NOT_CAR` (line 132): carrier, card, carbon, autofocus, autoupdate, cartoon.
- `classify(f)` (line 148): `android.hardware.type.automotive` → car; ≥ 2 different `ro.product.*` / build properties naming a car system and no leanback → car; leanback or `tv` in characteristics → tv; exactly 1 car hit → car, not sure; then tablet / phone by touch and telephony.
- Facts come from `/system/bin/pm list features` and `getprop` (`facts()` line 313).
- It makes no car_box vs head-unit distinction, and was tested only in simulation (`src/qa/t_profiles.py`, 30 simulated devices).

**Paths**
- `C:\My Projects\novaTV Addon\android\` (build.ps1, VERSION, sync_web.gradle, app\build.gradle, app\src\main\AndroidManifest.xml, README.md, WEB_CHANGES_NEEDED.md)
- `C:\My Projects\novaTV Addon\apk\` (TeleNova.apk, version.json, README.md)
- `C:\My Projects\novaTV Addon\DOWNLOADS.md`
- `C:\My Projects\novaTV Addon\src\qa\android_qa.ps1`, `src\qa\android_native_test.py`
- `C:\My Projects\novaTV Addon\src\qa\web\sleep\ANDROID.md`, `src\qa\web\torrent\ANDROID.md`
- `C:\My Projects\novaTV Addon\web\shell_core.js`, `web\app.js`, `web\nativeplay.js`, `web\devcheck.js`
- Scratch extracts of HANDOFF matches, outside the repo: `C:\Users\benny\AppData\Local\Temp\claude\s\075241441324\scratchpad\h2.txt` (complete) and `h.txt` in the same folder (possibly partial; the grep that writes it timed out and may still be running in the background)