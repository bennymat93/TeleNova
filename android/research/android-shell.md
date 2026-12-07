ANDROID APP MAP (android/, package io.github.bennymat93.telenova, versionName 8.0.2 / versionCode 80002)

Everything below was read in code unless marked [INFER] or [UNVERIFIED]. No files were changed and no build was run. Paths are relative to `C:\My Projects\novaTV Addon\`; Java lives in `android\app\src\main\java\io\github\bennymat93\telenova\`. FilesActivity.java was only partly read (lines 54-93 plus a signature grep).

**File inventory**
- `android\README.md` (98 lines), `android\WEB_CHANGES_NEEDED.md` (75), `android\VERSION` (contains `6.7`), `android\build.ps1` (88), `android\sync_web.gradle` (26).
- `android\build.gradle` (AGP `com.android.application` 9.3.1), `settings.gradle`, `gradle.properties`, wrapper gradle-9.6.1, `android\app\build.gradle` (62).
- `android\app\src\main\AndroidManifest.xml` (96), `assets\shell.js` (348).
- `res\`: `values\styles.xml`, `values-v31\styles.xml`, `values{,-iw,-ru}\strings.xml`, `xml\file_paths.xml`, `xml\shortcuts.xml`, `drawable-xhdpi\banner.png`, `mipmap-*`. There are no layout XMLs (all views are built in code), no `values-television`, no `values-sw*`, no `dimens`.
- Java: MainActivity (929), NativePlayer (251), OfficialPlayer (249), HelperRelay (213), Updater (185), FilesActivity (344), Storage (88), MediaRelay (65), AdBlock (48), Scanner (30).
- Only `app\src\main` exists: no `src\test`, no `src\androidTest`.

---

## 1. WebView configuration (MainActivity.java)

**Class and origin**
- `public class MainActivity extends Activity` (L76) is a plain Activity, no AppCompat.
- Constants L77-80: `HOST="bennymat93.github.io"`, `ROOT="/TeleNova/web/"`, `ORIGIN="https://"+HOST`, `BASE=ORIGIN+ROOT`.
- View tree (onCreate L145-168): `rootView` FrameLayout (bg 0xff0b0d12) holds `web` (`TnWebView`, MATCH_PARENT) and `official.box` (the OfficialPlayer overlay, GONE by default).
- NativePlayer inserts its SurfaceView at index 0 (under the web view) on open. A full-screen customView is added on top.

**Settings, `setupWeb()` L312-351**
- On: `setJavaScriptEnabled(true)`, `setDomStorageEnabled(true)`, `setDatabaseEnabled(true)`, `setSupportMultipleWindows(true)`, `setJavaScriptCanOpenWindowsAutomatically(true)`.
- `setMediaPlaybackRequiresUserGesture(false)`, `setMixedContentMode(MIXED_CONTENT_ALWAYS_ALLOW)`, `setAllowFileAccess(false)`.
- Zoom: `setTextZoom(100)`, `setSupportZoom(false)`, `setBuiltInZoomControls(false)`, `setDisplayZoomControls(false)`.
- Not set: `setUseWideViewPort`, `setLoadWithOverviewMode`, `setInitialScale`, `setForceDark`, any cache mode, `setOffscreenPreRaster`. The app never overrides density.
- `CookieManager.setAcceptThirdPartyCookies(web, true)`; `web.setOverScrollMode(OVER_SCROLL_NEVER)`; focusable and focusableInTouchMode.
- Service-worker requests are intercepted too: `ServiceWorkerController.getInstance().setServiceWorkerClient(...)` calls `serve(r)` (L335).
- Download listener L350: non-`blob:` URLs go to `openExternal` (ACTION_VIEW).
- `Chrome.onPermissionRequest` L522 is `request.deny()` for everything, so the main page gets no camera, mic or EME.

**User agent and TV detection**
- UA, L329: `s.setUserAgentString(s.getUserAgentString() + (tv ? " Android TV" : "") + " TeleNovaApp/" + BuildConfig.VERSION_NAME + " BNStream/" + BuildConfig.VERSION_NAME);`
- TV detection is the only device classification in the app, L139-141, computed once in onCreate:
  `tv = getPackageManager().hasSystemFeature(PackageManager.FEATURE_LEANBACK) || (um != null && um.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION);`
- There is no check for `UI_MODE_TYPE_CAR`, `FEATURE_AUTOMOTIVE`, `FEATURE_TOUCHSCREEN`, `FEATURE_PC`, screen size, smallestWidth, fold state, Build fields or input devices.
- Web side consumes the UA: `web\shell_core.js` L7 `TV_RE` (contains `Android TV`), `isTvUA(ua)`, and
  `pickShell(device, isTv, width)` L11-16: a forced `tv|phone|desktop` setting wins, else `tv`, else width <600 phone, <1024 tablet, else desktop.
- `web\app.js` L212 `const IS_TV = SC.isTvUA(navigator.userAgent);` and `applyCfg()` L3253-3265 write `<html data-shell=...>`, classes `tv`, `phone`, `desktop`, `lite`.
- `web\watch.js` L71 has a second, different TV regex: `/\bTV\b|AFT|BRAVIA|GoogleTV/i`.
- Shells today are tv / phone / tablet / desktop only. The user setting `cfg.device` accepts `tv|phone|desktop`.

**Viewport, insets, cutout, IME**
- `web\index.html` L10: `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`.
- Insets, L169-178, only when `Build.VERSION.SDK_INT >= 35`:
  - `rootView.setOnApplyWindowInsetsListener` takes `systemBars() | displayCutout() | ime()` and applies them as margins on `web` and `official.box`, then returns `WindowInsets.CONSUMED`.
  - Below API 35 there is no inset code; the window is not edge to edge and manifest `adjustResize` handles the keyboard.
  - [INFER] Because insets are consumed natively, CSS `env(safe-area-inset-*)` is 0 inside the page on API 35+. The page's many safe-area rules (`web\style.css` L33, 138, 162, 502-504, 700; `player.css` L9, 13) do nothing in the app.
- Cutout: `LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES` only while a customView is shown (L491-495), back to DEFAULT on hide (L510-514). No theme-level cutout mode.
- IME: `TnWebView` (L125-132) has `boolean noIme`. When true, `onCreateInputConnection` returns null and `onCheckIsTextEditor` returns false.
  - It is driven by bridge op `osk` (L747-758): hides the soft input and calls `imm.restartInput(web)`.
  - shell.js L197-225 watches `<html class="osk_on">` (from `web\osk.js`), posts `{t:'osk',on}`, and sets `inputmode="none"` on focused INPUT/TEXTAREA. When `<html>` has class `tv` it does this on every focusin.

**Manifest, MainActivity entry (L30-79)**
- `supportsPictureInPicture="true"`, `launchMode="singleTask"`, `windowSoftInputMode="adjustResize"`, no `screenOrientation`.
- `configChanges="orientation|screenSize|smallestScreenSize|screenLayout|keyboard|keyboardHidden|navigation|uiMode|density|fontScale|layoutDirection|locale"`. The Activity is never recreated for these, and `onConfigurationChanged` is not overridden.
- Launcher categories: LAUNCHER and LEANBACK_LAUNCHER.
- Application: `banner=@drawable/banner`, `resizeableActivity=true`, `usesCleartextTraffic=true`, `allowBackup=false`, `supportsRtl`, `hardwareAccelerated`.
- `uses-feature` touchscreen `required=false`, leanback `required=false`; `supports-screens` all true.
- No `android.max_aspect`, no automotive `uses-feature` or meta-data, no `android.hardware.type.pc`.

**Orientation and full screen**
- Orientation changes only in full screen: `onShowCustomView` L497,
  `if (!tv) setRequestedOrientation(vidW > 0 && vidH > vidW ? SCREEN_ORIENTATION_FULL_USER : SCREEN_ORIENTATION_SENSOR_LANDSCAPE);`
  and `onHideCustomView` L515 `if (!tv) setRequestedOrientation(SCREEN_ORIENTATION_UNSPECIFIED)`.
- Full screen is HTML fullscreen through `Chrome.onShowCustomView` L484-498: adds the view to rootView, `immersive(true)`, `FLAG_KEEP_SCREEN_ON`.
- `immersive(boolean)` L551-563: API 30+ uses `WindowInsetsController.hide(systemBars())` with `BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE`; older uses the `SYSTEM_UI_FLAG_*` sticky immersive set.
- The app is never immersive outside customView.

**PiP**
- `onUserLeaveHint()` L243-256: `if (tv || !(playing || off) || Build.VERSION.SDK_INT < 26) return;` then `enterPictureInPictureMode`.
  - Aspect is 16:9 for the official player, else vidW/vidH clamped to [1/2.39, 2.39].
  - No `setAutoEnterEnabled`, no `setSourceRectHint`, no `FEATURE_PICTURE_IN_PICTURE` check (the exception is swallowed).
- `onPictureInPictureModeChanged` L258-262 calls `official.setPip(pip)` and toggles `<html class="pip">`.
- A grep for `html.pip` / `.pip` rules in `web\style.css` and `web\player.css` found none.
- `onStop` L214-222: in PiP nothing is paused; otherwise `nplay.pause()` and JS pauses every `<video>` with `videoWidth>0` (audio/radio keeps playing).

**Keys, `dispatchKeyEvent(KeyEvent e)` L574-588**
- `KEYCODE_BACK`: fully consumed. Long press calls `showMenu()`; UP (not long, not cancelled) calls `goBack()`.
- `KEYCODE_MENU`: UP calls `showMenu()`; consumed.
- Everything else goes to `super`, i.e. the WebView: D-pad, DPAD_CENTER/ENTER, all MEDIA_* keys, channel up/down, number keys, colour keys. There is no native mapping and no `onKeyDown` override.
- No `onGenericMotionEvent`, so rotary and joystick input is not handled.
- `goBack()` L590-603, in order: official full screen, then `official.close()`, then customView (JS `document.exitFullscreen()`, else `onHideCustomView`), then `web.goBack()` if `canGoBack`, then double-press within 2500 ms calls `finish()` with toast `back_again`.
- `showMenu()` L606-622 is an AlertDialog with Files / Refresh / content source toggle (prefs `mode` = `auto|bundled`) / About / Exit.
- First-run toast `hint_menu` (prefs `hint`).

**Navigation policy**
- `Client.shouldOverrideUrlLoading` L422-429: app URLs (`isApp`) stay; sub-frame http/https/about/blob/data stay; everything else in the main frame goes to `openExternal`.
- `onCreateWindow` L532-548: a temporary WebView captures the URL; an app URL loads in `web`, others go external.
- File chooser L524-529 goes to `chooseFile()` L685-707 (dialog "app folder / device", `ACTION_OPEN_DOCUMENT`, or `FilesActivity` `ACTION_PICK`).

---

## 2. JS bridges

**Native channel (the only one)**
- L338-343: `WebViewCompat.addWebMessageListener(web, "TNAndroid", Collections.singleton(ORIGIN), ...)`, gated on `WebViewFeature.WEB_MESSAGE_LISTENER`.
- The handler requires `isMainFrame && ORIGIN.equals(String.valueOf(sourceOrigin))`, then calls `onMessage(message.getData(), reply)`.
- The origin rule is the whole host `https://bennymat93.github.io`, not the `/TeleNova/web/` path. Any main-frame page on that host gets the bridge.
- There is no `addJavascriptInterface` anywhere.
- If the feature is missing (old System WebView), `window.TNAndroid` does not exist and every bridge function fails softly: `ask` gives 'err', `askV` gives null.

**Injected script**
- `assets/shell.js` is injected with `WebViewCompat.addDocumentStartJavaScript(web, shellJs, Collections.singleton(ORIGIN))` (L344-347).
- Fallback is `evaluateJavascript(shellJs)` in onPageStarted and onPageFinished (L438, 446) when `DOCUMENT_START_SCRIPT` is unsupported.
- `shellJs` gets the prefix `window.__tnQr=1;` when `Scanner.available(this)` (L143).
- No device information is injected at all.

**Wire format, `onMessage(String data, JavaScriptReplyProxy reply)` L715-843**
- Page to app: a JSON string with op in `t` (or `op` as fallback), correlation key `k`, save id `id`.
- App to page, as strings: `ok:<k>`, `err:<k>`, `V:<k>:<json>` (from `value()` L886), `B:<k>:<base64 piece>` and `R:<k>:<json {status,headers}>` (relay).

**Ops (switch L722-835)**

| Op | Payload | Effect / answer |
| --- | --- | --- |
| `official` | `{url,title,service}` | `official.open(...)`, then KEEP_SCREEN_ON |
| `officialClose`, `officialShow` | none | close / show the overlay |
| `scanqr` | none | `Scanner.scan`; `V` = quoted text or `null` |
| `mrange` | `{o:{url,start,end,headers}}` | `MediaRelay.range` on the `relays` pool (4 threads); `V` = `{status,headers,b64}` or `{error}` |
| `np-caps` | none | `V` = `NativePlayer.caps()` |
| `np-open` | `{o:{url,at,live,mime,headers,title}}` | `V` = `{id}` or `{error:'unsupported'}` |
| `np-cmd` | `{pid,name,value}` | no answer |
| `osk` | `{on}` | toggles `noIme` (see section 1) |
| `play` | `{on,w,h}` | sets `playing`, `vidW`, `vidH`; toggles `FLAG_KEEP_SCREEN_ON` |
| `files`, `menu`, `refresh` | none | `openFiles()`, `showMenu()`, `refresh()` |
| `relay` | `{k,method,headers,body(b64)}` | `relay()` L846-878 via `HelperRelay.handle`; answer in `B:` pieces of 384 KiB, then `R:` |
| `relay-abort` | `{k}` | cancels the call |
| `clipread` | none | `V` = quoted clipboard text |
| `clipwrite` | `{text}` | `V` = true/false |
| `update` | none | `Updater.check`; `V` = `{newer,version}` |
| `tgqr` | `{url}` | only `^tg://login\?token=[A-Za-z0-9_-]+$`, then `openExternal` |
| `save0` | `{id,name,mime,size}` | opens a temp `.part` in `Storage.root/<dirFor(name)>`; max 5 concurrent; free-space check |
| `save1` | `{id,b}` | appends base64 |
| `save2` | `{id}` | renames to the final name (`BN_Stream_backup.tncfg` overwrites), `saved()` dialog; answer `ok:`/`err:` |
| `saveX` | `{id}` | aborts |

**JS objects defined by shell.js**
- `window.__tnShell = 1`, `window.TeleNovaAndroid = true` (L9-10). `showSaveFilePicker` is removed (L14-15).
- `window.TNShell` (L340-347): `{android:true, files(), menu(), refresh(), save(blob,name), helper}`.
- `window.TeleNovaNative` (L311-325): `{helper:'https://helper.telenova.invalid', platform:'android', save(blob,name), files(), scanQr() | undefined, player:{v:1, caps(), open(o), cmd(id,name,value)}}`.
- `window.BNNative` (L290-297): `{platform:'android', fullUpdate(), clipRead(), clipWrite(text)}`. `navigator.clipboard.readText/writeText` are redirected to it (L299-309).
- `window.TNMediaRelay` (L328-338): `{range({url,start,end,headers}) -> {status,headers,body:ArrayBuffer}}`.
- Globals `dropPending`, `setFlood` (L128-135).
- `window.fetch` is wrapped (L265-269): URLs starting `https://helper.telenova.invalid/` go to `relayFetch`. `/ping` is answered locally with `{ok:true,app:'telenova-helper',v:1,native:'android'}`.
- The `helper` setting is auto-filled via `TN.settings.set('helper', HELPER)` (L271-277).
- `URL.createObjectURL/revokeObjectURL` are wrapped to remember blobs. A capture-phase click on `a[download]` with a `blob:` href, and `HTMLAnchorElement.prototype.click`, go to `save()` (L66-104).
- Media watcher L107-122: `playing/pause/ended/emptied/error` on `<video>` elements only, plus a 3 s interval; posts `{t:'play',on,w,h}`.
- Timers: tgqr button every 700 ms (L140-162); `fab()` "Files & refresh" floating button on `#/backup|settings` every 1500 ms (L165-193, reads `data-shell === 'phone'` to sit above the tab bar).

**App to page calls (evaluateJavascript)**
- `TN.officialClosed()`, `TN.officialList()` (L159, 162).
- `SW_UPDATE` and `TG.wake(true)` in onResume (L207-209).
- `TN.busy()` poll in `backOnline` (L281).
- `deliverLink()` L665-682 uses `TN.go` and `TN.link('telegram'|'youtube', ...)`.
- NativePlayer sends `window.dispatchEvent(new CustomEvent('tn-nplayer',{detail}))`.

**Web consumers** (grep): `web\player.js` L1466/1508 and `web\nativeplay.js` L31 (`TeleNovaNative.player`), `web\watch.js` L77-83 (raw `TNAndroid.postMessage({op:'official',...})`), `web\app.js` L3011 (`BNNative.fullUpdate`), `web\osk.js` L216, `web\helper.js` L76 and `web\audiofetch.js` L842 (`TNMediaRelay`), `web\sources.js` L1633, `web\backup.js` L428, `web\transfer.js` L388 (shell kind).

**HelperRelay.java**
- `static URL allowed(String target)` L79: https, port 443, and an allow-list of api.real-debrid.com, stremthru.13377001.xyz, stremthru.elfhosted.com, www.ktuvit.me, epgshare01.online, www.youtube.com and youtubei.googleapis.com (the last two only under `/youtubei/v1/`).
- `static Answer handle(JSONObject msg, Call call)` L117: target in header `x-tn-target`; `PASS_REQ`/`PASS_RES` header lists; `SECRET_HOSTS`; `x-tn-cookie` only for ktuvit; redirects are reported as `{redirect}` with `x-tn-status`.
- Limits: 5 MB body, 41 MB answer, 120 s.

**MediaRelay.java**: `static JSONObject range(JSONObject o)` L24. Any http(s) host, at most 1 MiB, strips cookie/range/host/sec-*/origin headers, follows redirects.

**AdBlock.java**: `static boolean blocked(Uri u)` suffix-matches a host list and returns an empty 204. It is applied in `serve()` L355 to every request, live or bundled, including the service worker.

---

## 3. NativePlayer (NativePlayer.java, Media3 1.8.0: exoplayer, -hls, -dash)

**Construction and surface**
- `NativePlayer(MainActivity a, FrameLayout root, WebView web, int webBg)` L57; built in MainActivity L165.
- A root layout-change listener calls `nplay.relayout()` (L166).
- `open()` creates the ExoPlayer and a `SurfaceView` added at index 0 with MATCH_PARENT, CENTER (L88-90).
- It then sets `root.setBackgroundColor(BLACK)`, `web.setBackgroundColor(TRANSPARENT)`, `p.setVideoSurfaceView(sv)`.
- The page makes itself transparent with `html.nplay` (`web\player.css` L104; class added in `web\nativeplay.js` L193) and draws the controls and subtitles over the native picture.
- `fit()` L179-189 letterboxes the SurfaceView to the video aspect, using root width and height (not the inset web area).

**API**
- `static JSONObject caps()` L63: `{v:1, engine:'media3', containers:[mp4,m4v,mov,mkv,webm,ts,m2ts,mpegts,flv,avi,ogg,mp3,aac,flac,wav,hls], video:[h264,hevc,vp8,vp9,av1,mpeg4,mpeg2], audio:[aac,mp3,opus,vorbis,flac,pcm], tg:false, pip:true}`. The list is static, not probed from MediaCodecList.
- `JSONObject open(JSONObject o)` L72:
  - http/https only; closes any previous player.
  - `DefaultHttpDataSource.Factory` with cross-protocol redirects, 15 s connect / 20 s read, custom headers, user-agent taken from the headers.
  - HLS and DASH are chosen by mime or URL; `seekTo(at*1000)` unless live; `setPlayWhenReady(true)`; `prepare()`; returns `{id}`.
- `void cmd(int which, String name, Object value)` L145: `play`, `pause`, `seek` (s), `rate` (0.25-4), `volume`, `mute`, `audio` / `sub` (track group index, -1 disables), `close`.
- `void pause()`, `void close()`, `void relayout()`, `boolean active()`.
- Events on `tn-nplayer`, `detail={id,ev,...}`:
  - `state` (`buffering|playing|paused|seeked`), `ready` (`{dur,w,h,tracks:[{id,type:'audio'|'sub',lang,title,on}]}`), `firstframe` (`{ms}`), `time` (`{pos,buffered,playing}` every 500 ms), `cues` (`{lines}`), `ended`, `error` (`{code,detail}`).

**Lifecycle**
- `onStop` (not in PiP) calls `nplay.pause()`; `onDestroy` calls `nplay.close()`.
- The player object exists only while open; one at a time.

**What it does not have**
- No `setAudioAttributes(..., handleAudioFocus=true)`, no `setHandleAudioBecomingNoisy`, no `setWakeMode`, no MediaSession, no DRM, no FFmpeg extension (so no ac3/eac3/dts software decode), no tunnelling, no subtitle rendering of its own (cues go to the page), no retry or error recovery.

**OfficialPlayer.java** (not Media3)
- A second WebView overlay for a service's own https page: 44dp native bar (close / title / channel list), UA with `; wv` and `Version/x.y` stripped, navigation limited by `siteOf()` / `sameSite()` to the registrable domain.
- Widevine `RESOURCE_PROTECTED_MEDIA_ID` is granted only to the same site; `setUseWideViewPort(true)`, `setLoadWithOverviewMode(true)`, mixed content never.
- Lifecycle hooks: `onStop(inPip)`, `onStart()`, `setPip(on)`, `close()`. Host callbacks: `officialFullscreen / officialFullscreenExit / officialClosed / officialList`.

---

## 4. Updater (Updater.java)

**Flow**
- Trigger: only when the page calls `BNNative.fullUpdate()` (op `update`). There is no automatic or background check.
- `static void check(final Activity a, final Done cb)` L44:
  - GET `https://bennymat93.github.io/TeleNova/apk/version.json` (max 64 KiB, no-cache).
  - `newer = j.optLong("versionCode") > BuildConfig.VERSION_CODE`.
  - Validates `file` against `[A-Za-z0-9._-]{1,80}\.apk` and `sha256` against `[0-9a-f]{64}`.
  - Calls `cb.done(newer, versionName)`, then `offer()` (AlertDialog `upd_title` / `upd_text`).
- `download()` L74: progress dialog with Cancel; writes `getCacheDir()/update/BN-Stream-update.apk`; cap 200 MB.
- `install()` L143: on API 26+ without `canRequestPackageInstalls()` it shows a dialog, opens `Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES`, and keeps `static File pending`, which `Updater.resume(a)` (called from `MainActivity.onResume` L211) picks up.
- Otherwise it uses `FileProvider.getUriForFile(a, pkg + ".files", apk)` (`res\xml\file_paths.xml` `<cache-path name="update" path="update/">`) and `ACTION_VIEW` with `application/vnd.android.package-archive`.

**Checks**
- Streaming SHA-256 of the download is compared to version.json (`"sha256 differs"` aborts, L117).
- There is no in-app signature or certificate check. The hash comes from the same origin as the APK, so it guards integrity, not authenticity. Authenticity rests on Android's same-signing-key rule for updates and on HTTPS (the README says the same).
- Permission: `REQUEST_INSTALL_PACKAGES`.
- Published now, `apk\version.json`: `{"versionName":"8.0.2","versionCode":80002,"webVersion":"8.0.2","file":"TeleNova.apk","sha256":"e4cb811b…"}`.

---

## 5. Scanner (Scanner.java, 30 lines)

- `static boolean available(Context c)`: `GoogleApiAvailability.isGooglePlayServicesAvailable == SUCCESS`.
- `static void scan(Activity a, Done done)`: `GmsBarcodeScanning.getClient(a, opt).startScan()`, QR format only; gives the raw value, or null on cancel or failure.
- Dependency `com.google.android.gms:play-services-code-scanner:16.1.0`. No CAMERA permission.
- It is exposed as `TeleNovaNative.scanQr` only when available (`window.__tnQr`). The check does not look for a camera.

---

## 6. Media session, audio focus, background playback, notifications, wake lock

None of these exist natively.
- No `MediaSession` / `MediaSessionCompat` / media3-session, no `AudioManager.requestAudioFocus`, no audio attributes on ExoPlayer.
- No Service of any kind (the manifest has only 2 activities and a FileProvider), no notification or channel, no `POST_NOTIFICATIONS`, `FOREGROUND_SERVICE` or `WAKE_LOCK` permission, no `PowerManager.WakeLock` or `WifiLock`.
- No `MEDIA_BUTTON` receiver, no `MediaBrowserService` (so nothing for Android Auto / AAOS media).
- Manifest permissions are only INTERNET, REQUEST_INSTALL_PACKAGES and ACCESS_NETWORK_STATE.

What does exist:
- `FLAG_KEEP_SCREEN_ON` while `playing`, a customView, or the official overlay is open (L158, 435, 490, 509, 725, 762-763).
- Web-side `navigator.mediaSession` (`web\player.js` L2293-2310, `web\app.js` L1435-1440, `web\radio.js` L178) and `navigator.wakeLock` (`player.js` L2317).
- [INFER] Chromium WebView does not publish a platform MediaSession for these, so there is no lock-screen, steering-wheel or headset control.
- [INFER] Radio audio continues after onStop only while the process survives. MainActivity never calls `web.onPause()` or `pauseTimers()`, so nothing protects the process from being killed.

---

## 7. Renderer crash, offline fallback, state restore

**Renderer crash**
- `onRenderProcessGone` is not overridden in `Client` (L419-467) or anywhere else.
- [INFER] On API 26+ a renderer kill or crash therefore kills the whole app process.
- No `setRendererPriorityPolicy`.

**Offline fallback (implemented)**
- `live` flag: `wantLive()` L289-293 is `!liveFailed && mode != "bundled"`.
- `serve(WebResourceRequest)` L354-375: when `!live`, GET requests for `https://bennymat93.github.io/TeleNova/web/**` are answered from `assets/web/**` on the same origin.
  - `data/*` is tried on the network first (4 s connect / 8 s read), then from assets.
  - `Cache-Control: no-cache`; `mime()` table L388-412.
- `fallBack()` L473-481 sets `liveFailed=true; live=false`, reloads `BASE + startHash`, and shows toast `offline_copy` or `offline_clock`. Its triggers:
  - main-frame `onReceivedError` L453;
  - `onReceivedSslError` L458 (always `handler.cancel()`, sets `sslFailed`);
  - main-frame HTTP >= 400, L464;
  - the 15 s `liveTimeout` armed in onPageStarted and cleared in onPageCommitVisible / onPageFinished.
- Return to live: `watchNetwork()` L265-274 (`registerDefaultNetworkCallback`, calls `backOnline()` after 1.5 s). `backOnline()` L278-285 skips when playing, in customView or page not ready; asks `TN.busy()`, retries in 30 s, else `refresh()`.
- `refresh()` L625-631; `checkSiteVersion()` L296-309 stores prefs `siteVersion` for About only.
- `BuildConfig.WEB_VERSION` is shown in About. Despite the class comment at L72-75, no version comparison decides live versus bundled.

**State restore**
- No `onSaveInstanceState`, no `web.saveState/restoreState`.
- The `state` Bundle is used only to suppress replaying the launch intent (L183).
- Rotation and resize survive through `configChanges`. Process death means a cold load of BASE; the page restores itself from localStorage / IndexedDB.
- SharedPreferences `shell` keys: `mode`, `hint`, `siteVersion`.
- `onDestroy` L229-240 destroys the WebView, cancels relays and aborts saves. `cleanParts()` L897 removes `*.part` files on start.
- Deep links, `readIntent()` L637-662: `bnstream://setup/<payload>` becomes `#setup=`; `telenova://…#frag` and app https links (including `gdrive_cb.html`) open in the app; t.me links and ACTION_SEND text become `pendingLink` for `deliverLink()`. `onNewIntent` L195.
- Launcher shortcuts call ACTION_FILES / REFRESH / MENU.

---

## 8. Everything device-type dependent today

- `tv` boolean (L140-141) has exactly three uses: the UA `" Android TV"` suffix (L329); no PiP on TV (L246); no orientation requests on TV (L497, 515).
- `Build.VERSION.SDK_INT` gates: >=35 insets listener; >=30 vs older immersive; >=28 cutout mode; >=26 PiP and `canRequestPackageInstalls`; >=24 network callback and PiP check in onStop.
- WebView feature gates: `WEB_MESSAGE_LISTENER`, `DOCUMENT_START_SCRIPT`.
- `Scanner.available` (Play services) decides whether `TeleNovaNative.scanQr` exists.
- Resource qualifiers: `values-v31` (splash), `values-iw`, `values-ru`, `mipmap-anydpi-v26`, `drawable-xhdpi/banner.png`. No screen-size, UI-mode or car qualifiers.
- Display density is used only for native dp sizes (OfficialPlayer bar 44dp, Updater padding, FilesActivity `dp()`).
- shell.js: `data-shell === 'phone'` for the FAB bottom offset (L185); `<html class="tv">` for `inputmode=none` on every focused field (L223-225).
- Web: UA regexes plus `window.innerWidth` thresholds 600 / 1024 (shell_core.js L11-16); `wantLite` (TV shell or `deviceMemory <= 2`); `posterSize`; `matchMedia('(pointer:coarse)')` (app.js L881).
- Nothing detects car, foldable, desktop or ChromeOS, input capabilities (touch versus D-pad versus rotary), driving state, display shape, or secondary displays.

---

## 9. Build

**Version**
- `android\app\build.gradle` L19-20 hard-codes `versionCode 80002`, `versionName '8.0.2'`.
- `build.ps1` L42-46 rewrites those two lines in place.
- Number rule, build.ps1 L16-34: series from `android\VERSION`; patch = highest GitHub release tag `apk-<series>.N` + 1 via `gh release list` (it throws if `gh` is unavailable); or `-Version X.Y.Z` for an exact number. `versionCode = major*10000 + minor*100 + patch`.
- Guard L37-41: it refuses a versionCode that is not above `apk\version.json`.
- `android\VERSION` says `6.7` while 8.0.2 is published, so a plain run would compute 6.7.N and hit the guard. The next release needs `-Version 8.x.y` or an edited VERSION file.
- `-DryRun` only prints the number. The header comment says to use `-Committed` for releases.

**Signing**
- build.gradle L7-9 loads `%USERPROFILE%\.telenova-keys\keystore.properties` (storeFile, storePassword, keyAlias, keyPassword). The directory has two files on this PC; I did not read them.
- `signingConfigs.release` and `buildTypes.release.signingConfig` are set only if the file exists, otherwise release is unsigned.
- `minifyEnabled false`, `lint { checkReleaseBuilds false }`.
- build.ps1 L52-54 throws when the key is missing.

**Debug build without the release key**
- Yes. `gradlew.bat assembleDebug` in `android\` needs no key and no `gh`; it uses the default debug keystore. It needs `JAVA_HOME` (Android Studio jbr) and `local.properties` with `sdk.dir` (already present, untracked).
- There is no `debug` buildType block and no `applicationIdSuffix`, so the debug APK has the same applicationId and a different signature and cannot install over the released app (uninstall first, which loses app data, or add a suffix).
- A previous debug output exists: `%USERPROFILE%\.telenova-build\app\outputs\apk\debug\app-debug.apk`.

**Output**
- build.gradle L48: `layout.buildDirectory = new File(System.getProperty('user.home'), '.telenova-build/app')`.
- The release APK is at `%USERPROFILE%\.telenova-build\app\outputs\apk\release\app-release.apk`.
- build.ps1 copies it to `apk\TeleNova.apk`, writes `apk\version.json` (versionName, versionCode, webVersion, file, sha256), and prints the `gh release create apk-X.Y.Z …` line.

**Web bundling (sync_web.gradle)**
- Task `syncWeb` (type Sync) copies `../web` (or env `TN_WEB_DIR`) into `<buildDir>/generated/tn/assets/web`, excluding `tests/**` and `**/*.md`.
- It is added to `android.sourceSets.main.assets.srcDirs`, and `preBuild` depends on it, so it runs for every variant, unit tests included.
- `ext.bundledWebVersion` parses `web/version.js`; build.gradle L52 turns it into `BuildConfig.WEB_VERSION`.
- `build.ps1 -Committed` runs `git archive HEAD web` into `%USERPROFILE%\.telenova-build\web-committed` and sets `TN_WEB_DIR`.
- shell.js is a static asset at `app/src/main/assets/shell.js`, not part of web/. A shell.js change needs a new APK; web changes go live from the site.

**Toolchain**
- compileSdk 36, targetSdk 35, minSdk 24, Java 17, AGP 9.3.1, Gradle 9.6.1.
- Dependencies: `androidx.webkit:webkit:1.14.0`, media3 exoplayer / -hls / -dash 1.8.0, play-services-code-scanner 16.1.0.
- `androidx.core` (FileProvider) arrives transitively.

**Tests**
- None for Android: no test source set, no `testImplementation`, no `testOptions`.
- Cheapest way to add JVM unit tests:
  1. In app/build.gradle add `testImplementation 'junit:junit:4.13.2'`. Add `testImplementation 'org.json:json:20240303'` if the tested code touches `org.json` (android.jar stubs throw). Optionally set `android.testOptions.unitTests.returnDefaultValues = true`.
  2. Put tests in `android\app\src\test\java\io\github\bennymat93\telenova\`.
  3. Run `gradlew.bat testDebugUnitTest`. No key or device is needed; it does run syncWeb.
- Put new device-classification logic in a pure-Java class with no `android.*` imports: plain inputs (feature flags, uiMode type, widthDp/heightDp/smallestWidthDp, densityDpi, Build strings, input-device flags, touchscreen yes/no) and an enum or string out. That needs no Robolectric.
- Existing code that is already pure and testable this way: `Storage.clean/dirFor/unique/size`, `OfficialPlayer.siteOf`, the `MainActivity.mime` table.
- `HelperRelay.allowed`, `AdBlock.blocked` and `MediaRelay` use `android.net.Uri`, so they need Robolectric or a refactor.
- Web-side shell logic already has node tests: `src\qa\web\t_*.js` (`web\shell_core.js` L2-3 names `src/qa/web/t_shell.js`). A new device-to-layout mapping in shell_core.js can be tested there.

---

## 10. Weaknesses and bugs for TV, car and odd screens

**A. Detection**
1. TV is leanback or UI_MODE_TELEVISION only. Generic AOSP "TV boxes" and projectors without leanback are classed as non-TV: no `Android TV` UA, the page picks a shell by width, and PiP and forced-orientation logic are active.
2. No car detection at all. `UI_MODE_TYPE_CAR`, `FEATURE_AUTOMOTIVE` and head-unit / CarPlay-box heuristics are absent. Such devices get phone / tablet / desktop by CSS width alone.
3. `tv` and the UA are fixed in onCreate. `uiMode` is in `configChanges` and there is no `onConfigurationChanged`, so a dock / desk / car-mode change, an external display or a fold never updates anything. The page only sees a resize.
4. The page receives no native device facts (density, physical size, touch presence, input devices, insets, cutout, fold posture, refresh rate). The only signal is the UA string, and `watch.js` uses a different TV regex from `shell_core.js`.
5. The web shell breakpoints use `innerWidth` only. [INFER] A 1024x600 mdpi head unit becomes `desktop` at 600 CSS px high. [INFER] A 1280x720 box at 240 dpi is 853x480 and becomes `tablet`. [INFER] Ultra-wide 1920x720 car screens become `desktop` with very little height. [INFER] A 4K TV box at density 640 is 960 CSS px wide.
6. `setTextZoom(100)` with no native scale control. Viewing-distance scaling for TV and car depends entirely on the page's `applyZoom` setting.

**B. Insets and clipping**
7. Insets are handled only on API >= 35. On API < 35 the window is not edge to edge (fine for bars), but nothing handles TV overscan, rounded corners or car-OEM overlay bars.
8. On API 35+ the insets are consumed as margins, so the page loses `env(safe-area-inset-*)`. The margin colour is the root background. During native playback the root turns black, so the bars and cutout areas flip to black.
9. [INFER] On API 35+, in customView full screen with the IME, bars or cutout showing, the web view keeps its margins while the customView covers the whole screen.
10. [INFER] The NativePlayer SurfaceView is sized against the full root while the page controls are inset by the margins. On devices with a tall nav bar or a cutout, the picture and the control overlay do not line up, and the picture sits under the system bars (no immersive mode unless the page enters HTML fullscreen).
11. [UNVERIFIED, test on device] `onShowCustomView` gives the customView an opaque black background (L487). If `web\player.js` L872 `requestFullscreen` is used while `html.nplay` is active, that view sits above the SurfaceView and would hide the native picture.
12. FilesActivity has no inset handling, but targetSdk 35 forces edge to edge on Android 15+. The 12dp-padded LinearLayout and ListView can sit under the status, navigation or cutout areas. Theme `FilesTheme` (DeviceDefault with action bar) may cover the top only.
13. The native AlertDialogs, Toasts and the 44dp OfficialPlayer bar are not sized for 10-foot or in-car use. The OfficialPlayer bar buttons are focusable TextViews with `list_selector_background`, which gives weak D-pad focus visibility.
14. No theme-level `windowLayoutInDisplayCutoutMode`. Cutout mode changes only in full screen.

**C. Orientation and windows**
15. Full screen forces `SCREEN_ORIENTATION_SENSOR_LANDSCAPE` on every non-`tv` device. That is wrong for portrait-fixed car screens (Tesla-style), for head units or boxes that ignore or mishandle orientation requests (the picture rotates or letterboxes), and for desktop / freeform / foldable windows (Android 16 ignores the request on large screens). It should be phone-only.
16. PiP is attempted on every non-`tv` device, including car units and boxes. There is no `FEATURE_PICTURE_IN_PICTURE` check (the exception is swallowed), no auto-enter (API 31+), and no `html.pip` CSS on the page.
17. `caps()` reports `pip:true` unconditionally.
18. `playing` comes from DOM `<video>` events only. [INFER] With NativePlayer the page's `<video>` is hidden (`html.nplay .pl-video{visibility:hidden}`). If it never fires real `playing` events, `playing` stays false: no KEEP_SCREEN_ON outside full screen, no PiP on Home, and `backOnline()` could reload the page mid-playback. Verify how `web\nativeplay.js` fires its events.
19. Multi-window, freeform and fold resizes are handled only by the WebView resize. No WindowManager Jetpack, no hinge or posture information.

**D. Input**
20. Key handling is only Back and Menu. There is no native fallback when focus leaves the WebView.
21. There is no MediaSession, so media keys reach the page only as raw key events while the Activity has focus. Steering-wheel, Bluetooth and headset controls do not work.
22. No `onGenericMotionEvent`, so rotary knobs (cars) and gamepads are not handled.
23. The Back double-press-to-exit toast and long-press-Back for the menu are hard to discover on car units without a hardware Back or Menu. The page FAB appears only on `#/backup|settings`.
24. IME on TV depends on the page's `osk_on`. For `<html class="tv">`, shell.js sets `inputmode=none` on every focused field. On a car head unit wrongly classed as TV, or a touch TV, the system keyboard never appears.
25. The first-run `hint_menu` toast assumes a Back or Menu key.

**E. Media, background, robustness**
26. No audio focus. ExoPlayer and the WebView keep playing over navigation prompts, calls and other media apps, with no ducking. This is critical in a car.
27. No becoming-noisy handling.
28. No foreground service or notification. Background radio dies when the process is reclaimed. `onStop` pauses native and DOM video but not audio.
29. No `onRenderProcessGone` (see section 7): [INFER] the whole app dies when the renderer is lost, which is common on low-RAM TV boxes and head units. There is also no `onTrimMemory` handling.
30. No state save across process death (WebView history and scroll are lost).
31. The NativePlayer codec list is static. No FFmpeg extension, so AC3 / E-AC3 / DTS depend on device decoders (often missing on phones and car units), and HEVC / AV1 are claimed even where the hardware lacks them. No decoder-fallback flag, no error retry, and HTTP read timeout is 20 s.
32. `np-open` runs `nplay.open` synchronously on the UI thread inside `onMessage`.
33. The 15 s `liveTimeout` falls back to the bundled copy on slow car hotspots. Coming back to live needs a network callback and a non-busy page; a stale bundled web version may then run against newer stored data.
34. The bridge origin rule is the whole `bennymat93.github.io` host (clipboard, save, relay, update). When `WEB_MESSAGE_LISTENER` is unsupported (old WebView on old TV boxes / head units) the bridge is silently absent: no saves, helper relay, native player or update.
35. The Updater is page-triggered only and needs a system package installer and the "unknown sources" settings screen. Some TV or car firmwares lack them; the catch shows a generic `upd_failed` toast.
36. `Scanner.available` ignores camera presence, so `scanQr` is offered on TV boxes and head units with Play services but no camera.
37. `usesCleartextTraffic=true` with `MIXED_CONTENT_ALWAYS_ALLOW` is by design.
38. No Android Automotive / Android Auto declarations, no driving-state (UX restriction) handling, and no `distractionOptimized` meta. An AAOS build would not be allowed to show video while driving.
39. The banner exists only as `drawable-xhdpi`. No `android:logo`, no `isGame`, no TV-specific theme.
40. The build cannot produce a side-by-side test install (no debug `applicationIdSuffix`), and there are no unit tests at all for the Android code.