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
