# BN Stream - the universal Android app (V10, step A native parts)

One APK for phones, tablets, foldables, Android TV / Google TV / Fire TV, TV boxes, car head units, AI CarPlay boxes,
Android Automotive and desktop modes (ChromeOS, DeX). It is the web version (`web/`) in a native shell
(`android/`). It installs as an UPDATE over 8.0.2: same application id `io.github.bennymat93.telenova`, same signing
key (owner's, given from outside, see "Build"). Research behind every rule: `android/research/*.md` (not repeated here).

## Build

| What | Command | Needs |
| --- | --- | --- |
| Unit tests + debug APK | `powershell -ExecutionPolicy Bypass -File android\build.ps1 -DebugBuild` | JDK of Android Studio, SDK 36 |
| Release (signed) | `android\build.ps1 [-Version X.Y.Z] -Committed [-KeyProps <file>]` | key, `gh` signed in |
| Emulator check | start an AVD on its own port, then `android\emu_check.ps1 -Serial emulator-55xx -Name phone` | an AVD |

- The debug APK has the id `io.github.bennymat93.telenova.debug`: it installs NEXT TO the released app (own data) and
  never over it. Output: `android\build\out\BN-Stream-debug.apk`.
- Signing key, first match wins; nothing in the repository and no script reads it (Gradle's signing step only):
  1. environment `TN_KEYSTORE_FILE`, `TN_KEYSTORE_PASSWORD`, `TN_KEY_ALIAS`, `TN_KEY_PASSWORD`;
  2. a properties file (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`) named by `-KeyProps <file>`
     (build.ps1), `-Ptn.keyProps=<file>` (Gradle) or `TN_KEY_PROPS`;
  3. `%USERPROFILE%\.telenova-keys\keystore.properties` (the owner's PC, as before).
  Without one the release build stops (an APK signed with another key cannot update the installed 8.0.2).
- `TN_BUILD_DIR` moves the Gradle output (one folder per git worktree); default `%USERPROFILE%\.telenova-build`.
- Version: `build.ps1` rules are unchanged (series in `android/VERSION`, `apk/version.json` guard). `android/VERSION` is now `9.7`
  and `app/build.gradle` says `9.7.8` / versionCode 90708 (= the Kodi / web series, above the published 8.0.2 = 80002);
  the V10.0 release passes `-Version 10.0.0` (versionCode 100000).

## Device profiler

`DeviceSignals.java` reads real signals; `DeviceProfile.java` (pure Java, no `android.*`) classifies them, so every
rule is unit-tested on the JVM (`app/src/test/.../DeviceProfileTest.java`, 63 fixtures: the 56 of
`car-research.md` section 7 plus traps).

Signals: `UiModeManager` mode type; features (leanback, leanback_only, automotive, pc, ARC, `amazon.hardware.fire_tv`,
hinge sensor, touchscreen); input devices really attached (touch screen, D-pad / remote, rotary encoder, mouse /
touchpad, keyboard, game pad); display (natural pixels, densityDpi, xdpi / ydpi, current dp configuration); battery
present / always on AC at 100%; camera; vibrator; low-RAM; Build strings; Samsung DeX (reflection); a fixed list of
head-unit vendor packages and the Google TV launcher (`<queries>` in the manifest - nothing else installed is visible).

| Class (`cls`) | Web `type` | Decided by (in this order) |
| --- | --- | --- |
| automotive | automotive_os | feature `android.hardware.type.automotive` |
| firetv | tv | `amazon.hardware.fire_tv`, or Amazon `AFT*` with leanback / TV mode |
| googletv / androidtv | tv | leanback, leanback_only or TV mode; Google TV launcher present = googletv |
| desktop | desktop | ARC / `type.pc`; DeX; desk mode without touch |
| car_headunit / car_box | same | score >= 60 (vendor packages +60, exact brand pairs +60, head-unit SoC names +40, box names / bare SoC models +40, car mode +30, ultra-wide touch screen without battery +45) with corroboration (no battery, landscape panel, low density, xdpi = dpi, no camera, no vibrator) |
| foldable | foldable | hinge sensor / feature, known fold models; `folded` = smallest width < 600 |
| tvbox | tv | no touch input, no battery, landscape >= 1280 px, and a remote or a TV SoC |
| tablet / phone | same | smallest width >= 600 / < 600 |
| unknown | unknown | no touch, no battery, nothing else |

### To the page (additive, the frozen `shell.js` is untouched)
`assets/device.js` is injected at document start right after `shell.js`, on the site's own origin only. It adds:
- `TeleNovaNative.device` = `{v:1, type, cls, tv:'fire'|'google'|'android'|'generic'|'', confidence, input:
  'touch'|'dpad'|'rotary'|'pointer'|'mixed', inputs:[...], form:'strip'|'wide'|'normal'|'tall', folded, scale,
  touchMin, screen:{wDp,hDp,swDp,density,dpi,pxW,pxH,inches,ratio}, safe:{t,r,b,l}, insets:{t,r,b,l},
  policy:{orientation,pip,immersive,dpad}, reasons:[...], build:{manufacturer,brand,model,device,hardware,sdk}}`
  (the shape `android/research/web-device.md` section 8 proposes for `web/device.js`);
- a `window` event `tn-device` (detail = the new profile) after rotation, fold, display, DeX / car-mode and inset
  changes (`onConfigurationChanged`, inset listener); new documents get the current one at document start;
- bridge op `{t:'device'}` answers the profile (`V:<k>:<json>`).
- `safe` = what the PAGE should keep content out of (TV overscan: 5% = 48 / 27 dp at 960x540); `insets` = what the app
  already keeps the page out of (system bars, cut-out, keyboard; Android 15+). `scale` = 1 except TV (16:9 of the
  width) and car strips (height / 560, at least 0.7). `touchMin` = 48 dp on car touch screens, 44 touch, 0 none.
- The user agent still says `Android TV` for TV-type devices (now also TV boxes without leanback), never for cars.

## Per-class window behaviour

| | Phone | Tablet / unfolded | TV (all) | Car head unit / AAOS | Car box | Desktop |
| --- | --- | --- | --- | --- | --- | --- |
| Full-screen orientation | landscape (portrait video upright) | kept | kept | kept | kept | kept |
| Picture in picture on Home | yes* | yes* | no | no | no | yes* |
| System bars hidden in playback | yes | yes | yes | no (OEM bars are the way out) | yes | no |
| D-pad focus kept in the page | if no touch | if no touch | yes | rotary -> D-pad | if no touch | - |

\* only with the PiP feature, not on low-RAM devices. Insets: Android 15+ edge to edge, the page is kept inside bars /
cut-out / keyboard (margins); the native picture is fitted to the same area so picture and controls line up.
Keys: Back / Menu as before; game pad B = Back, A = OK; a D-pad key that finds no focus puts it back into the page; a
rotary knob step = one D-pad move. Density: the app never overrides it (CSS px = dp); `scale` / `form` tell the page.

## Native player (Media3, contract `web/nativeplay.js`, read only)
`TeleNovaNative.player` v1 as before (shell.js). Added in `NativePlayer.java`: audio focus and "becoming noisy"
(a call, navigation prompt or other player pauses / ducks it; unplugged headphones pause), `langs` -> preferred audio
and subtitle languages, `paused:true` opens without playing, a live stream that falls behind its window returns to
the live edge (3 times) instead of an error, `caps()` lists the video codecs this device decodes (MediaCodecList) plus
ac3 / eac3 / dts / truehd where a decoder exists, `pip` = the device policy, `dash` container. Native playback now
counts as "playing" for screen-on, PiP and the back-online reload guard; a page full screen over the native picture
is transparent (the picture was hidden by a black view).

## Kept and re-checked
- QR (`Scanner.java`, Play services, no camera permission): now offered only where a camera exists.
- Self-update (`Updater.java`): unchanged; `apk/version.json` format unchanged
  (`{versionName, versionCode, webVersion, file, sha256}`).
- Heart-rate band (BLE, `HeartRate.java` + `HrParse.java`): `window.TNNativeHR` per `src/qa/web/sleep/ANDROID.md` -
  filter 0x180D, picker, notifications 0x2A37, battery 0x2A19 every 10 min, reconnect 2 s x tries (6). Permissions
  asked only on "Connect" (`BLUETOOTH_SCAN` neverForLocation + `BLUETOOTH_CONNECT`; location only on Android <= 11).
- 11.18.0: `TeleNovaNative.vpn()` (shell.js -> MainActivity `vpn`): whether the active network goes through a VPN (`ConnectivityManager`, no permission
  asked). Used only by the "torrents only through a VPN" rule of `web/p2p.js`.
  Values go to the page only. Phase 3 (foreground service + mailbox) not built.
- The bridge (`TNAndroid`) answers only the app's own page (`https://bennymat93.github.io/TeleNova/web/...`), main
  frame. No analytics and no data-collecting SDK (dependencies: androidx webkit, Media3, Play services code scanner).

## Verified / not verified
Verified on this PC: JVM unit tests (8 tests, 63 fixtures + HR parsing), debug build; emulator AVDs phone (Pixel 7,
API 35), Google TV (1080p, API 36) and tablet (API 35, with a rotation) - class, insets and the profile in the page.
Not verified: a real TV / Fire TV / car unit / AAOS (no Automotive image on this PC), foldable posture changes,
DeX, BLE with a real band, native playback of real streams, PiP, the release build (owner's key).

## 09/12 step: V10 UI, version and Kav icons
- V10 UI: the app bundles `web/` (V10 is the web default since M+R; `bn_ui_v10=0` = old UI), so the bundled copy is V10.
  The live site shows V10 after the next web release; until then the app shows the bundled copy (newer than the site).
- Version aligned to the series: `9.7.8` / 90708 (installs over 8.0.2).
- Icons: launcher (all densities, round, adaptive foreground / background, monochrome) and TV banner are made from the Kav
  set `src/design/assets/out/app` (`icon-512`, `adaptive-fg-432`, `adaptive-bg-432`). The TV banner is `tv-banner-320.png`
  (drawable-xhdpi) and `tv-banner-640.png` (drawable-xxxhdpi) of the same set: the Kav mark and the name "BN Stream"
  (a TV launcher shows a banner without a caption).
- Run: `build.ps1 -DebugBuild` = JVM tests green (DeviceProfileTest 8 tests) + debug APK `9.7.8-debug`; smoke launch on
  Pixel_7_API35 (one emulator): starts, no crash, V10 home shown, profile phone/touch. PowerShell hung on `emu_check.ps1`
  on this PC; the same steps with plain `adb` worked.
- Not verified: tablet / TV emulators (not launched), real devices, signed release (key is owner-only).

## 10/12 step: universal-device audit (10.0.1)
Done (see docs/PROGRESS.md for the full line): renderer-gone rebuild + route restore, old-WebView bridge (`TNAndroidJ` +
`window.__tnTok`, shell.js picks the transport), WebView-too-old dialog (`LinkRouter.MIN_WEBVIEW_MAJOR`), FFmpeg audio
(`NextRenderersFactory`), picture subtitles, VOD retry, background audio (`PlaybackService`), PiP params, game pad / media
keys, `TeleNovaNative.cast / voice / pip`, links (`LinkRouter`: magnet, stremio, content files, intent://, Drive state),
Copy to Downloads, manifest hardware features, lint green. APK: 4 ABIs, ELF 16 KB aligned.
Still open (in this order): 1) Telegram files in the native player (127.0.0.1 range server fed by `tgRead`, `tg:true`);
2) `TNShell.saveStream` for big Telegram downloads + save I/O off the UI thread; 3) PackageInstaller-based updater with
per-class messages (hide on Automotive); 4) HelperRelay streaming of the 41 MB body; 5) androidx.window hinge / posture
in the profile; 6) web side: `web/device.js` + pickShell rule, `html.pip` CSS, a handler for `tn-open-link`
(magnet / stremio / subtitle / playlist / config) and `tn-voice-key`, show the cast / PiP / voice buttons when
`TeleNovaNative.cast/pip/voice` exist, QR via `TeleNovaNative.scanQr`; 7) install `system-images;android-34;android-automotive;x86_64`
and test, read CarUxRestrictions; 8) OnBackInvokedCallback + dependency bumps (webkit 1.18, Media3 1.11) before target 36;
9) `assetlinks.json` for App Links (owner step, separate repository `bennymat93.github.io`); 10) signed release (owner key).

## 10/12 QA pass (emulators: phone, tablet size, Google TV)
Fixed: page drawn over the native picture (shell.js CSS `html.nplay`), black full screen with the native player
(`MainActivity.syncUnder`: transparent full-screen view + the WebView behind it at alpha 0, `NativePlayer.setFull`), page
chrome in the small window (`html.pip`), notification prompt over a film (now only for radio / music, `askNotifications`),
background service for the PAGE's radio (`shell.js` `{t:'audio'}` + `window.__tnAudio`, `backgroundCmd`), Kav notification
icon `ic_stat_bn`, `pickEngine` for untested MKV / AVI links (web, next web release). Debug builds: WebView inspection on.
QA method: `adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>` and DevTools `Runtime.evaluate`;
`TN.provider('player').then(P => P.open({url, probe: {ok: true, sniff: {container: 'mkv'}, verdict: {play: 'no'}}}))` opens a
file in the native player; samples in `web/_samples` served over `adb reverse`.
Not verified: Android Automotive (no image), real devices, renderer-crash path, Drive sign-in end to end, foldable posture.

## Device matrix (10.0.1 final, debug APK)

| Class | Tested on | Result |
|---|---|---|
| Phone, Android 15 (API 35) | Pixel_7_API35 emulator | start, home, search, live, radio, settings, MP4 in WebView, HEVC10/AC3/E-AC3/DTS MKV in native player with embedded subs, PiP, full screen, Back, offline start, magnet/stremio/t.me/telenova://gdrive/share intents OK |
| Tablet | phone AVD resized to 1600x2560 (Medium_Tablet AVD would not install: disk space) | rail layout, native playback, PiP, rotation OK |
| Google TV (API 36) | Television_1080p_Edited | D-pad focus, native playback, media keys, Back OK; no PiP by design |
| Android Automotive | manifest + lint only (no image; sdkmanager hangs) | unverified at runtime |
| Fire TV, Chromebook, foldable posture, Android 7-14, x86, low-RAM | not run | unverified (manifest features, minSdk and ABI splits checked statically) |
| Real devices, renderer-crash path, Drive sign-in end to end, details page, external subtitles, AI translation, TV launcher banner | not run | unverified |

Final debug APK: `apk/BN-Stream-universal-debug.apk` (not committed). Signed release (owner only, key stays in
`%USERPROFILE%\.telenova-keys`): `powershell -ExecutionPolicy Bypass -File android\build.ps1 -Version 10.0.1 -Committed`

## 10/12 round 2 (v10, after 10.0.1): the open list built, web side included
All items of "Still open" 1-6 and 8 (partly) are done; items 7 (Automotive image), 9 and 10 stay owner / environment steps.
- **Telegram files in the native player** (`TgServer.java`, `NativePlayer.open` with `tg:{key,size,mime,name}`, caps `tg:true`):
  a loopback HTTP server on 127.0.0.1 (Host check, 128-bit stream tokens and push ids). Media3 opens
  `http://127.0.0.1:<port>/tg/<token>.<ext>`; for every Range chunk (1 MiB, the next already asked for) the app calls
  `TNNPlay.tgRead(key, a, b, {push})` in the page, which POSTs the bytes back to `/push/<id>` (`?e=1` = could not read).
  Web: `player.js directNative()` (Telegram file the browser cannot play, container in the app's caps, `caps.tg`) and
  `engineNow()` (late verdict, also for plain links) go to the app player first; compat engine stays the fallback.
  JVM tests: `TgServerTest` (whole file, ranges, suffix, 416, 404, HEAD, page failure, rebinding host, CORS preflight).
- **Big Telegram downloads**: `TNShell.saveStream(name, size, mime)` -> `{write, close, abort}` (shell.js) over the existing
  save0/save1/save2 messages; the file I/O now runs on its own thread (`saveIo`, order kept), the app shows its "saved" note
  at `close()`. `tgplay.js save()` uses it when `window.TNShell.saveStream` exists (`canSaveBig()` true on Android): any
  size, nothing in memory.
- **magnet / stremio links**: the app fires the cancelable event `tn-open-link` ({url, kind}); `app.js` hands magnet /
  stremio / media to `services.openAppLink`: magnet -> Real-Debrid (or the sign-in note), `stremio://` -> a confirm box with the
  server address, then added to the sources (`sources.setAddons`), media -> plays. Old web copies still land on Services.
- **Web UI for the app's features**: cast / PiP buttons when `TeleNovaNative.cast / pip` exist (also while the app's own
  player is the picture; PiP hidden when the device policy says no, e.g. TV / car), a microphone button in the search box and
  the remote's voice key (`tn-voice-key`) -> `TeleNovaNative.voice()` (`web/device.js`), `html.pip` CSS was already in
  `player.css`.
- **`web/device.js`**: `TeleNovaNative.device` / `tn-device` -> `<html data-dev, data-dev-cls, data-dev-form, data-dev-input,
  data-folded, data-posture>`, `--safe-*`, `--touch-min`, `--ui-scale`, `--hinge-*`, `html.dpad`; `ShellCore.pickShell(...,
  nat)` takes the profile before the width rule (a 1280 px tablet = tablet shell, landscape phone = phone, TV box without
  the TV user agent = tv, car touch screen = tablet). Tests: `t_device`, `t_shell`, `t_applink`.
- **Foldables**: `androidx.window` 1.4.0 (`WindowInfoTrackerCallbackAdapter`) -> profile `posture:{state:'flat'|'half'|'', hinge:{l,t,r,b,vertical}|null}`
  (dp), pushed to the page as `tn-device`.
- **HelperRelay streaming**: the response body goes to the page in 384 KB pieces as it is read (`HelperRelay.Sink`, one piece
  in memory instead of up to 41 MB; the page waits for each piece). An error after streamed pieces ends with
  `{reset:true, b:<error body>}` and shell.js drops the pieces.
- **Updater**: `Updater.parse` (pure, `UpdaterTest`), PackageInstaller session + `InstallReceiver` (confirm screen / failure
  toast), fallback to the VIEW intent; nothing offered on Android Automotive; TV / box images without the "install unknown
  apps" screen get the general security settings and a line saying where to tap (`upd_allow_tv`).
- Decisions: PackageInstaller `USER_ACTION_NOT_REQUIRED` on Android 12+ (the system decides; sideloaded apps still get the
  confirm screen); push chunk 1 MiB; fold posture only reported (the page decides what to do with `--hinge-*`).
- Still owner / environment: Automotive image test (`sdkmanager` hangs here), `OnBackInvokedCallback` + dependency bumps before
  targeting 36, `assetlinks.json` (other repository), the signed release (owner key), real TV / car / fold devices.
- Verified on Pixel_7_API35 (one emulator, shut after; bundled web via `mode=bundled` pref + service worker cleared): JVM tests
  29 green (DeviceProfile 9, LinkRouter 7, TgServer 9, Updater 4), lint green, debug APK builds; the page shows `data-dev=phone`,
  phone shell, mic button, `posture` in the profile; a Telegram-style stream (page stub of `TNNPlay.tgRead`, HEVC 10-bit MKV from
  a local server) opened with `tg:{...}` plays in Media3 through the loopback server (ready, first frame, time advances, seek =
  new range reads); `stremio://` intent -> confirm box -> server added; magnet intent -> sign-in note; `TNShell.saveStream` wrote a
  3 MiB file byte-exact into Files/Downloads; the helper relay returned a 591,622-byte gzip intact (pieces) and a 206 MB file as
  `too_large`; PiP / cast buttons show with the app player and the PiP button enters PiP.
- Not verified: the real Telegram path (needs the owner's login), PackageInstaller update end to end (needs a newer
  `apk/version.json`), a real fold (no foldable AVD: `posture` stays empty), tablet / TV emulators this round, the `tn-voice-key` and
  microphone result (the emulator has no recogniser).

## 10/12 round 2 QA (v10, phone + Google TV emulators, one at a time)
Driven through the page over the debug WebView socket (bundled web, `mode=bundled`), a local Range server on the PC reached
through `adb reverse` as the "Telegram" bytes: a fake part source (`readPart`) goes through the REAL path - `player.js openTg ->
directNative -> nativeplay attach(tg) -> NativePlayer -> TgServer -> TNNPlay.tgRead -> tgplay.bridgeRead -> POST /push`.
- **Passed, phone (Pixel_7_API35):** device profile in the page (`data-dev=phone`, vars, mic button); Telegram file in the app
  player (HEVC 10-bit + E-AC3 / AC3 MKV, 28 MB: first frame, seek forward / back, pause, end card); PiP button -> pinned window
  with the picture; cast button on an http link -> the system chooser (hidden for a Telegram file: another screen cannot read
  the loopback address); voice button -> the recogniser window; `stremio://` (confirm box, added, "already in the list", bad
  address refused, hostile text shown as text, cold start with the link); magnet without Real-Debrid -> note + Services page;
  `tgplay.save` through `TNShell.saveStream`: 28 MB byte-exact (SHA-256), a failing source leaves no file, hostile names are
  cleaned; a title's details sheet; an external subtitle file over the app's picture (`np-cues`).
- **Passed, Google TV (Television_1080p):** `data-dev=tv`, `googletv`, TV shell, `html.dpad`, `--safe-*` 48 / 27 px, no PiP
  button; D-pad focus, OK = pause, Right = seek, Back = controls then close; SEARCH key -> `tn-voice-key` -> recogniser; the
  stremio box works with the D-pad; magnet -> Services; no crash, no ANR in logcat on both.
- **Fixed (real bugs):**
  1. Back in the app with a PAUSED video (Home and back, the voice / share window) the picture stayed black until Play:
     `NativePlayer` asks for the place again when the surface returns (one millisecond beside it - the same millisecond is no
     seek for Media3).
  2. A seek while paused left the page's spinner on for ever (`web/nativeplay.js`: `paused` now also fires `canplay`).
  3. A sheet left open under the player (`#modal`, z 50 under the player's 60) showed through the transparent page over the
     app's picture: hidden while `html.nplay` (`shell.js` for today's site, `web/player.css`).
  4. Updater: the copy into the PackageInstaller session ran on the UI thread (30-45 MB: an ANR on a slow box) - now its
     own thread; a session the system refuses (FAILURE / BLOCKED / INVALID, or no confirm screen) falls back to the installer
     screen of before 10.0.2 instead of ending in "failed"; a note says the app closes while it is replaced (`upd_installing`).
- **Updater dialog, verified with a one-off local build (versionCode 80001, not committed):** offer -> download with progress ->
  SHA-256 -> "allow installing apps" -> back in the app -> session. The debug id cannot take the released package, so the
  session was refused and the fallback opened the system's "update this app?" screen; cancelled there - nothing was installed.
  The session's success path (same id, same key) is still only reviewed, not run.
- **Not app bugs, seen on the way:** yifysubtitles.ch answers with a Cloudflare bot check today (its subtitles end in "helper
  refused: host" on every platform); the Google TV image shows HEVC 10-bit green (its decoder; 8-bit H.264 / HEVC are right)
  and has a wrong clock (TLS fails there, the app stays on its bundled copy); the Assistant key belongs to the system on
  Google TV (the SEARCH key reaches the app).
- **Still not verified:** a real Telegram login end to end, the PackageInstaller success path, a real fold, tablet this round.
  The web fixes (nativeplay.js, player.css) reach users with the next web release; shell.js covers #3 for today's site.

## 10.0.2 release (10/12)
- Web + Kodi released as 10.0.2 (gh-pages = v10 merged); the app is `versionName 10.0.2` / `versionCode 100002` and bundles web 10.0.2.
- Debug APK `apk/BN-Stream-universal-debug.apk`: 40,621,463 bytes (38.7 MiB), id `...telenova.debug`; unit tests, lint and `assembleDebug` green. Not committed.
- Unverified: signed release APK (owner key), real Telegram login, PackageInstaller success path, real fold, tablet re-run, update check on the TV image.

## 13/12 Android CI (GitHub Actions) + web 10.0.7 for old WebViews
- `.github/workflows/android.yml` (branches `android-*`): unit tests, debug APK, signed next release when the
  `TN_KEYSTORE_*` secrets exist (certificate must equal the published APK), 5 emulators, reports committed to
  `android/ci/reports/`, signed APK committed only when every required emulator passed.
- `android/ci/smoke.py` (+ `run_smoke.sh`): over the WebView DevTools socket of the debug app, live site and built-in copy
  (`--bundled` = prefs `mode=bundled` written with run-as): page + markers, Telegram `diagnose()`, a real MTProto
  round trip (GramJS connect -> auth key -> help.getNearestDc answered; no account), `#/tglogin`, service worker,
  HelperRelay (Real-Debrid `/time`), HLS playback, 33 pages without new errors / fault-log entries, logcat crash buffer,
  release APK install + start.
- Matrix: phone API 35 (WebView 124), tablet API 30 (83), Android TV API 30 (90), Android 7 API 24 and Android 9 API 28
  (WebView 69 in the page's UA; these two never block a release).
- Found: web 10.0.6 on WebView 69-79 refused `syncdoc.js` / `matcher.js` (`??`) and the GramJS bundle (`?.` / `??`):
  no sync, no matching, Telegram dead. Fixed in web 10.0.7 (see PROGRESS 13/12); all 5 emulators pass on it.
- Not verified: real Telegram sign-in, real devices, Automotive. The app's "WebView too old" dialog still says below
  Chrome 80 (native, ships with the next signed APK if changed).

## 11.14.x - the APK is private (PIN download)

- The signed APK left the public site: CI (`.github/workflows/android.yml`, job `publish`) uploads it to the **draft**
  release `apk-private` as `TeleNova-<versionCode>.apk` (5 newest kept) and commits only `apk/version.json` (+ reports,
  `build.gradle`). The certificate check takes the published APK from that draft. `apk-asset.yml` is a no-op and
  `ios-app.yml` no longer adds the APK to the public `ios-*` releases.
- Download: the helper Worker (`worker/index.js`): `/dl` is a TV page (digit pad for the remote, for the Downloader
  app) that asks the owner's PIN (`DL_PIN` secret) and then streams the APK; `/dl/apk` with the header `X-TN-Pin` is for
  the app. The Worker reads the draft with the `GH_DL_TOKEN` secret and serves the version the site's
  `apk/version.json` names (or `?v=`).
- Self-update (`Updater.java`): version check from the site as before; the APK from
  `https://telenova-helper.hmi-analyzer.workers.dev/dl/apk?v=<versionCode>` with the PIN (`DlPin.java`, tested in
  `DlPinTest`). The PIN is asked once in a numeric dialog, kept in the private `upd` preferences, asked again after
  401 / 403; 429 shows "too many wrong PINs". SHA-256 check unchanged.
- Apps from before this change still look for the old public file: they need one manual install of the new version.

## 24/12 - web parity (everything of web 11.14.4-11.14.14 in the app)
- **Old WebView (Chrome 69-86, no document-start scripts)**: the shell used to arrive by `evaluateJavascript` at
  onPageStarted (often lost) and onPageFinished (after app.js had chosen its layout) - the CI's Android 9 built-in run saw
  `"android": false`. Now `TNAndroidJ.boot()` (once per page load) gives the page's first plain script (`web/theme.js`) a key,
  and `document.write` loads `__tnapp/shell.js?k=<key>`, answered by the app (`MainActivity.bootScript`, live or built-in,
  never cached, only for the site's own referrer): shell.js + device.js run before every deferred script; the key is the
  bridge token. `smoke.py` checks `early` on the built-in copy of the old emulators. Browsers / older apps: no change.
- **Subtitle order** (`web/player.js` subsBuiltin waits 12 s for the app player's list): Media3 sends `ready` as soon as
  the file's tracks are known (still buffering), and again on every real change (late HLS / CEA-608 track, size first
  known; never twice the same, a live window's moving duration is ignored - `TrackPolicy`). The player selects **no text
  track by itself** (text type disabled per item; only the page's `sub <id>` / `sub -1`); libVLC's own pick of a
  "default" subtitle is undone until the page chooses. Unshowable text tracks are not listed; forced ones say "Forced".
- **Keys**: Menu / game pad Start -> the page's `ContextMenu` (the focused card's menu); the app's menu when the page did not
  use it (and under the official player / full screen). Info -> the page's `Info`.
- **Device profile**: `ramMb` / `lowRam` (web/fit.js: full-depth TV presets go lite only at 2 GB or less).
- **WebView**: renderer priority IMPORTANT while shown; off-screen pre-raster from 3 GB of RAM (`DeviceProfile.fullDepth`);
  normal HTTP cache (the service worker caches); no layer type on the WebView.
- **Page API**: `TeleNovaNative.version / build / webBuilt`; shell.js preconnects the AI Worker; libVLC ticks carry `net`.
