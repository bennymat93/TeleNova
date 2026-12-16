# שלט טלפון מתקדם - TeleNova Phone Remote

## סיכום (עברית)

**מה זה:** טלפון/טאבלט שולט באפליקציית TeleNova שרצה על מכשיר אחר (סטרימר / טלוויזיה Android TV, מחשב, Mac/iOS).
השלט כולל: מקלדת מלאה עם העתק/הדבק, משטח מגע בסגנון מחשב נייד (סמן על המסך, הקשה, גלילה בשתי אצבעות, קליק ימני, גרירה),
תצוגה חיה של מסך האפליקציה בטלפון, הקלדה קולית, בקרי נגן עם פס זמן ותמונות מקדימות, עוצמת שמע, כתוביות/AI, שליחת קישור או
magnet מהטלפון, D-pad ומחוות, רטט, כמה שלטים במקביל וחיבור מחדש אוטומטי.

**הארכיטקטורה שנבחרה (היברידית):**
1. **חיבור:** המכשיר הנשלט (Host) מריץ שרת WebSocket+HTTP קטן ברשת הביתית (Android: מחלקה חדשה `RemoteServer`, לצד `TgServer`
   שנשאר על 127.0.0.1). הצימוד ב-QR שמוצג על הטלוויזיה (כתובת IP:פורט + אסימון חד-פעמי) או בקוד בן 6 ספרות. רק רשת מקומית כברירת מחדל.
2. **התצוגה החיה - שלוש שכבות:**
   - **שיקוף מצב (C)** - ברירת המחדל לתפריטים: הטלפון מקבל את ה"מצב" (מסך, פריט ממוקד, טקסט בשדה, נגן) ומצייר ממשק משלו. איכות מושלמת, השהיה ~20-40ms, כמעט בלי רוחב פס.
   - **צילום חלון (B)** - תמונה חיה של חלון האפליקציה (JPEG/WebP, 10-20 פריימים לשנייה) בלי אישור מיוחד; לא תופס וידאו שמתנגן ב-SurfaceView, לכן על הווידאו מוצגת תמונה מקדימה/פריים מהנגן.
   - **הקלטת מסך מלאה (A)** - Android MediaProjection + קידוד H.264 בחומרה, ב-WebRTC; דורש אישור חד-פעמי של המשתמש בטלוויזיה; מראה הכל כולל וידאו, 30-60fps, השהיה 80-150ms. מופעל לפי בחירה ("מראה מלאה").
3. **שליטה:** משטח המגע מזיז סמן שמצויר על הטלוויזיה; הקשה מוזרקת כאירוע מגע/עכבר אמיתי לתוך ה-WebView. המקלדת מכניסה טקסט ישירות לשדה הממוקד (לא תו-תו דרך מקשים), כולל הדבקה מהלוח של הטלפון והעתקה מהשדה בטלוויזיה ללוח של הטלפון.
4. **שלט ללא התקנה:** סריקת ה-QR בכל טלפון פותחת דף שלט שמוגש מהטלוויזיה עצמה (`http://IP:פורט/r/`) - עובד גם בלי האפליקציה.
5. **מחוץ לבית (אופציונלי, שלב מאוחר):** WebRTC כשהאיתות עובר דרך ה-WebSocket ברשת המקומית; חיבור מרחוק אמיתי לא נבנה בשלב הזה, כי הוא דורש קוד Worker חדש (פריסה רק ע"י הבעלים).

**סדר בנייה:** 3 משימות בלתי תלויות (קבצים נפרדים): (1) Android Host native, (2) ממשק השלט + סוכן Host בדף (web),
(3) גשר iOS/Mac + בדיקות + תיעוד. יעדי ביצועים: הקשה→תגובה < 50ms ב-LAN, שיקוף מצב < 60ms, צילום חלון < 150ms, מראה מלאה < 150ms.

---

## 1. Technical spec

### 1.1 Roles and terms
- **Host** - the device running TeleNova that is being controlled (Android TV app first; Windows/Mac/iOS app and plain PWA as secondary).
- **Controller** - phone/tablet: (a) the TeleNova app (Android/iOS) "Remote" screen, or (b) any browser opening the QR URL.
- **Agent** - `web/remote_agent.js`, runs inside the Host's web UI (github.io origin page) and does the in-page work
  (focus, text insertion, cursor overlay, state snapshot). Native code talks to it via the existing bridges
  (`TNShell` / `TeleNovaNative` / `TNAndroidJ` on Android, `bridge.js` messageHandlers on iOS/Mac).

### 1.2 Options considered (research summary)

| Need | Option | Verdict |
|---|---|---|
| Discovery | QR on TV (ip:port + token) | **Primary.** Zero typing, works with any phone camera. |
| | 6-digit code + LAN scan / mDNS (`_telenova._tcp`, NsdManager) | **Secondary** (app controller only; browsers cannot mDNS). Code = short-lived pairing PIN shown on TV. |
| | UDP broadcast | Rejected: blocked on many routers/guest Wi-Fi; NSD covers it. |
| | Cloud relay via Worker | Rejected for now (needs new Worker deploy, owner-only). |
| Transport | WebSocket on Host LAN server | **Primary** for control + state + JPEG frames. Simple, reliable, works from plain browsers. |
| | WebRTC DataChannel | Used only together with option A video (same PeerConnection); signaling over the WS. |
| | Raw TCP / Bluetooth HID | Rejected: no browser support; BT HID pairing is clumsy and OS-level. |
| Live view | A: MediaProjection + MediaCodec H.264 → WebRTC video | **Opt-in "full mirror"**: sees video surfaces, best motion; needs one consent dialog per session (Android 14: per session), costs CPU on weak boxes. |
| | B: own-window capture (PixelCopy of the Activity window / `WebView.draw` to bitmap) → JPEG/WebP over WS | **Default "screen preview"** when the user opens the live view; no consent; SurfaceView video appears black → overlay the player poster / last native frame (`NativePlayer` can supply a `TextureView`/`MediaMetadataRetriever` thumbnail). |
| | C: state mirroring | **Always on**: drives the controller UI (focused item, field text, player state). Perfect quality, tiny bandwidth. |
| | Chromecast-style / Miracast | Rejected: OS dependent, no input path. |
| Pointer | Native MotionEvent injection into the WebView (`dispatchTouchEvent` / `dispatchGenericMotionEvent` with SOURCE_MOUSE) | **Primary on Android**: real events, hover works, no accessibility permission. |
| | JS `elementFromPoint` + synthetic click | **Fallback** (iOS/Mac/PWA hosts): good for buttons/links, not for native video controls. |
| | AccessibilityService global gestures | Rejected: scary permission, store-policy risk; only own app needs control. |
| Text | JS insert into focused element (`setRangeText` + `input` event, composition events) | **Primary**: instant, supports Hebrew/Russian/emoji, paste of long text. |
| | Key-by-key `dispatchKeyEvent` | Only for Enter/Backspace/arrows/Tab/Escape and for non-DOM targets. |

### 1.3 Mixed-content rule (important)
The app UI lives on `https://bennymat93.github.io`. A page on https **cannot** open `ws://192.168.x.y` (mixed content).
Therefore:
- **Host side**: the LAN server is native (Java/Swift); the web Agent never opens LAN sockets - native forwards messages to it via the bridge (`evaluateJavascript("TNRemoteAgent.onMsg(...)")`) and the Agent answers via `TNShell.remoteOut(json)`.
- **Controller in plain browser**: the controller page is served **by the Host itself** at `http://IP:PORT/r/` (same origin as the ws) - no mixed content. Its files are copied from `web/remote/` into the APK assets at build time (or fetched once from github.io and cached by the Host server).
- **Controller in the TeleNova app**: the Remote screen opens the Host URL `http://IP:PORT/r/#t=TOKEN` in a WebView / in-app tab (Android: a second WebView or `FilesActivity`-style activity allowed cleartext for RFC1918 addresses via network_security_config; iOS: `NSAllowsLocalNetworking` + Local Network usage string). Native extras (haptics, voice, clipboard) are exposed to that page via a small bridge if present, else Web APIs.

### 1.4 Pairing and security
1. Host: Settings → "שלט מהטלפון" (also a remote-key shortcut, long-press Menu). Host starts `RemoteServer` on `0.0.0.0:47900` (fallback 47901-47909), only when enabled; auto-stops after 15 min without controllers (setting: "always on").
2. Host shows QR: `http://<lan-ip>:<port>/r/#p=<pairToken>&n=<deviceName>` + a 6-digit PIN + the ip:port in text.
   `pairToken` = 128-bit random, single use, expires 5 min. PIN = 6 digits, expires 5 min, max 5 wrong attempts per IP then 60 s lockout.
3. Controller → `hello` with `pair` (token or PIN) → Host replies `welcome` with a **session key** (256-bit, persisted on both sides as "trusted controller", revocable in Host settings) → later reconnects use `hello{key}` without QR.
4. First pairing requires on-TV confirmation ("לאשר את הטלפון X?" OK/Cancel) unless paired by QR token (proof of physical presence).
5. Only RFC1918/link-local/CGNAT 100.64/10 (Tailscale) source addresses accepted; everything else dropped. No internet exposure, no UPnP.
6. Rate limits: 200 input msgs/s per controller, 10 `text` msgs/s, max frame 256 KB per message, max 4 controllers.
7. Clipboard copy from Host to phone only on explicit `clip.get` from the controller; nothing streamed passively. Password fields (`type=password`) are never mirrored (`value` sent as `•••`).
8. Keys/tokens never written to logs or `faultlog`.

### 1.5 Message protocol (JSON over WebSocket, text frames; binary frames for images)
Envelope: `{"t": "<type>", "id": <int optional, for request/response>, ...fields}`. Unknown `t` ignored. Protocol version `v: 1` in hello.

**Controller → Host**
```
hello      {v:1, pair?:"token"|"123456", key?:"...", name:"Pixel 8", caps:["view","voice","haptic"]}
ping       {ts}
key        {k:"Up|Down|Left|Right|Enter|Back|Home|Menu|PlayPause|Play|Pause|Stop|FastForward|Rewind|Next|Prev|ChannelUp|ChannelDown|Red|Green|Yellow|Blue|Tab|Escape|Backspace|Delete|VolumeUp|VolumeDown|Mute", act?:"down|up|press"(default press), rep?:bool}
ptr        {dx, dy}                        // relative move, device px of phone * sensitivity, coalesced per frame (<=120 Hz)
ptrAbs     {x, y}                          // 0..1 normalized, tap on the live view image
click      {b:"left|right|middle", n:1|2}  // at current cursor
btn        {b:"left", act:"down|up"}       // drag
scroll     {dx, dy, mode:"px|line"}        // two-finger scroll, inertial on controller side
zoom       {f}                             // pinch (optional, player/zoomable only)
text       {s:"...", mode:"insert|replace"} // insert at caret / replace whole field
compose    {s:"..."}                       // IME composition preview (optional), committed by text
edit       {op:"selectAll|copy|cut|paste|undo|clear|submit"}
clip.get   {id}                            // copy selection/field text from Host to phone
focusNext  {dir:"next|prev"}
player     {op:"play|pause|toggle|seek|seekRel|stop|next|prev|speed|audio|sub|subAi|aspect", v?}
volume     {op:"up|down|set|mute", v?}     // Host media volume (AudioManager on Android)
open       {url:"https://...|magnet:...|tg://..."}  // routed via LinkRouter / app.js handler
nav        {to:"home|search|live|vod|settings|<hash>"}
search     {q:"..."}                       // opens search screen with query
view       {mode:"off|preview|full", q?:"low|mid|high", fps?:1..30}
rtc        {sdp?|ice?}                     // only for view mode "full"
bye        {}
```
**Host → Controller**
```
welcome    {v:1, key, host:{name, platform:"androidtv|android|windows|mac|ios|web", ver:"11.4.x", screen:{w,h}}, caps:["ptrNative","viewB","viewA","volume","voice"]}
deny       {reason:"badPair|locked|full|rejected"}
pong       {ts, hts}
state      {screen:"home|search|live|vod|player|settings|dialog|other", title, hash,
            focus:{label, role:"button|item|input|textarea|select", rect:[x,y,w,h]} | null,
            field:{value, selStart, selEnd, kind:"text|search|url|number|password", placeholder, multiline} | null,
            list?:{items:[{id,label,img?}], index} ,          // optional mirrored rail for "touch list" mode
            player:{state:"idle|playing|paused|buffering", pos, dur, title, subs:[...], audio:[...], speed} | null,
            volume?:{v, max, muted}}
statePatch {..partial state..}           // diff, sent at most every 33 ms
cursor     {x, y, visible}               // normalized, echoed so the live view can draw it
clip       {id, s:"..."}
thumb      {pos, url|binary}             // seek-bar thumbnail (from MediaMetadataRetriever / storyboard)
toast      {s}
frame      binary: 1 byte type (1=jpeg,2=webp) + 4 byte seq + image   // view mode "preview"
rtc        {sdp?|ice?}
```
State is the source of truth for the controller UI; `state` is sent on connect and on screen change, `statePatch` otherwise.

### 1.6 Latency targets (LAN, 5 GHz Wi-Fi)
| Path | Target p50 | p95 |
|---|---|---|
| key/click → effect on Host | 30 ms | 60 ms |
| ptr move → cursor drawn on TV | 20 ms | 45 ms |
| text → appears in field | 40 ms | 80 ms |
| statePatch → controller UI | 40 ms | 80 ms |
| preview frame (B, 960 px, q≈0.7 WebP/JPEG) | 120 ms, 12-20 fps | 200 ms |
| full mirror (A, 720p/1080p H.264 2-6 Mbps) | 100 ms, 30-60 fps | 180 ms |
Measured by `ping/pong` RTT + per-message `ts`; shown in the controller debug strip.

### 1.7 Reliability
- Heartbeat ping 2 s; 3 misses → controller shows "מתחבר מחדש" and reconnects with exponential backoff (0.25 s → 4 s) using the saved `key`; state is re-sent in full on reconnect.
- Pointer/scroll messages are coalesced on the controller (one per animation frame) and dropped if `bufferedAmount` > 64 KB; key/text never dropped.
- Frames: Host sends the next frame only after the controller acks (`{t:"ack",seq}`) or after 300 ms → no queue build-up.
- Host keeps `WifiManager.WifiLock(HIGH_PERF)` + partial wake lock while a controller is connected; released at disconnect.
- Wake: if Host app is in background, `RemoteServer` lives in the existing `PlaybackService` foreground scope; `open`/`key Home` brings `MainActivity` to front. Wake-on-LAN of a sleeping TV is out of scope (device dependent); documented.
- Multiple controllers: all receive state; inputs are interleaved; a `text` from controller B while A is typing is applied in arrival order.

### 1.8 Controller UI (web/remote/)
Tabs/regions, he/en/ru, RTL aware, works in portrait and landscape, dark theme:
1. **Top bar**: Host name, connection dot + RTT, live-view toggle (off/preview/full), settings.
2. **Live view panel** (collapsible): image/video of Host screen; tap = `ptrAbs`+click; the cursor drawn as overlay.
3. **Touchpad** (default center): 1-finger move, tap = click, double-tap = double click, 2-finger tap = right click/Menu, 2-finger drag = scroll with inertia, long-press then move = drag, 3-finger swipe left = Back, edge-swipe = D-pad mode switch. Sensitivity + acceleration curve setting.
4. **D-pad mode**: big arrows/OK + swipe gestures (swipe = arrow, hold = repeat), Back/Home/Menu/PlayPause.
5. **Keyboard bar**: a real `<textarea>` bound to the Host field: when `state.field` exists it is pre-filled with the Host value and live-synced (each change sends `text{mode:"replace"}` debounced 40 ms, or `insert` for typed chars) - phone IME, autocorrect, Hebrew, emoji, voice-keyboard all just work. Buttons: Paste (navigator.clipboard.readText / native), Copy from TV (`clip.get` → clipboard write), Select all, Clear, Enter/Search, Tab, Backspace, Esc. Auto-opens when the Host focuses a field (`state.field` appears).
6. **Voice**: mic button → Web Speech API (`webkitSpeechRecognition`, he-IL/en-US/ru-RU) or native bridge `TNRemoteNative.listen()` → result sent as `text` or `search`.
7. **Player panel** (when `state.player`): big play/pause, seek bar with drag preview (`thumb`), ±10/±30 s, speed, audio track, subtitles on/off, AI subtitles, aspect, volume slider.
8. **Quick actions**: Home, Search (opens keyboard), Live TV, Channels up/down, favorites, "send link" (paste URL/magnet → `open`).
9. **Share target**: Android app manifest `ACTION_SEND text/plain` + PWA `share_target` → "Send to TV" → `open`.
10. Haptics: `navigator.vibrate(8)` / native on every press; Screen wake lock (`navigator.wakeLock`) while the remote is open.

### 1.9 Host agent (web/remote_agent.js, in-page, ES2019)
- `TNRemoteAgent.onMsg(json)` entry; `out(msg)` → `TNShell.remoteOut` / `webkit.messageHandlers.tnRemote.postMessage`.
- **Keys**: map to the existing pipeline - dispatch through `SC.remoteKey` names / the same handler `remoteNav` in `app.js` uses (no new nav logic).
- **Text**: on `text`, target = `document.activeElement` if editable, else the screen's search input (focus it). Use `el.setRangeText(s, start, end, 'end')` (or `value` replace), then dispatch `compositionend` + `input` + `change` so app search-as-you-type fires. `contenteditable`: `document.execCommand('insertText')`. `edit.submit` = dispatch Enter keydown + form submit.
- **Cursor overlay** (non-Android or fallback): fixed 24px `div` with `pointer-events:none`, z-index max; native Android draws its own overlay View instead (smoother) and Agent only reports hover targets.
- **Fallback click**: `elementFromPoint` → focus + `click()`; scroll → nearest scrollable ancestor `scrollBy`.
- **State**: MutationObserver + `focusin/focusout/input` + `hashchange` + player events → build `state` (labels via `aria-label`/text, `rect` normalized), diff and send `statePatch` ≤ 30 Hz. Password fields masked.
- **Visual focus**: when a controller is active, show a small toast "📱 מחובר: Pixel 8" once (no emoji in code text: use icon SVG).

### 1.10 Android host (native)
- `RemoteServer.java`: minimal HTTP/1.1 + RFC6455 WebSocket server on a single thread pool (no new dependency; reuse patterns from `TgServer`), static files from `assets/remote/`, endpoints `/r/` (controller), `/ws` (socket), `/health`.
- `RemoteSession.java`: auth, rate limiting, dispatch: `key` → `KeyEvent` into `MainActivity.dispatchKeyEvent` path (so page-first rules from 11.4.2 still apply); `ptr/click/scroll/btn` → `RemotePointer`; `text/edit/state` → Agent via `evaluateJavascript`; `volume` → `AudioManager`; `player` → Agent (web player) or `NativePlayer` if active; `open` → `LinkRouter`.
- `RemotePointer.java`: keeps cursor pos, draws an overlay `View` (cursor bitmap) above the WebView, injects `MotionEvent` with `SOURCE_MOUSE`/`TOOL_TYPE_MOUSE` (`ACTION_HOVER_MOVE`, `ACTION_DOWN/UP`, `ACTION_SCROLL` with `AXIS_VSCROLL/HSCROLL`, `BUTTON_SECONDARY` for right click) via `webView.dispatchGenericMotionEvent` / `dispatchTouchEvent`; over `NativePlayer` it targets the player view.
- `RemoteCapture.java`: mode B - `PixelCopy.request(window, bitmap, ...)` (API 26+, else `view.draw`) at 960 px wide, compress WebP lossy (API 30 `WEBP_LOSSY`) / JPEG q70 on a background thread, ack-paced; mode A - `MediaProjectionManager.createScreenCaptureIntent()` (consent) → `VirtualDisplay` → `MediaCodec` H.264 surface input → WebRTC video track (dependency: `io.getstream:stream-webrtc-android` or Google WebRTC AAR; behind a build flag so it can ship later). Android 14+: foreground service type `mediaProjection`.
- `RemoteNsd.java`: registers `_telenova._tcp` with NsdManager while enabled.
- `RemotePairUi`: QR rendered in the web settings page (Agent gets `{ip,port,token,pin}` via `TNShell.remoteInfo()`), QR generated in JS (small QR lib in `web/remote/qr.js`).
- Manifest: `INTERNET` (exists), `ACCESS_WIFI_STATE`, `WAKE_LOCK`, `FOREGROUND_SERVICE_MEDIA_PROJECTION`, `CHANGE_WIFI_MULTICAST_STATE`; network_security_config: cleartext allowed for private ranges (controller WebView).
- Controller side in the Android app: "שלט לטלוויזיה" screen = `RemoteControllerActivity` (WebView on `http://ip:port/r/`), NSD discovery list + QR scan (CameraX/ML Kit barcode or `zxing-embedded`; or the system camera app intent fallback), bridge `TNRemoteNative` {vibrate, listen (SpeechRecognizer), clipboard get/set, keepScreenOn}.

### 1.11 iOS / Mac / Windows / PWA hosts
- **iOS/Mac app** (WKWebView): `RemoteHost.swift` using `Network.framework` `NWListener` with `NWProtocolWebSocket` (iOS 13+/macOS 10.15+) + Bonjour `_telenova._tcp`; serves `/r/` from bundle `Resources/remote/`. Inputs go to the Agent via `evaluateJavaScript` (JS pointer fallback; Mac may additionally move a real cursor overlay `NSView`). Live view B: `WKWebView.takeSnapshot` → JPEG at ≤10 fps. Mode A not on iOS (ReplayKit broadcast extension is heavy; out of scope). iOS needs `NSLocalNetworkUsageDescription` + `NSBonjourServices`. iOS host only while app is in foreground (OS limit) - documented.
- **Windows app / plain PWA**: browsers cannot listen on sockets → no host mode without native help. Windows: Kodi-side or a later native helper; documented as "not supported yet"; PC can still be a **controller** (browser on the QR URL).

### 1.12 Files per build task (disjoint)

**Task 1 - Android host + controller native** (only `android/`):
`android/app/src/main/java/io/github/bennymat93/telenova/RemoteServer.java`, `RemoteSession.java`, `RemotePointer.java`, `RemoteCapture.java`, `RemoteNsd.java`, `RemoteControllerActivity.java`; small hooks in `MainActivity.java` (bridge methods `remoteOut`, `remoteInfo`, `remoteEnable`) and `AndroidManifest.xml`, `res/xml/network_security_config.xml`; build step copying `web/remote/*` into `assets/remote/` (gradle `copy` task reading from repo, no file duplication in git); unit tests `android/app/src/test/.../RemoteSessionTest.java` (auth, rate limit, WS frame parse, message routing with fake Agent).

**Task 2 - web controller UI + host Agent** (only `web/`):
`web/remote/index.html`, `web/remote/remote.css`, `web/remote/remote.js` (controller: protocol client, touchpad, keyboard sync, D-pad, player, voice, haptics, reconnect), `web/remote/qr.js`, `web/remote/i18n.js` (he/en/ru); `web/remote_agent.js` (in-page host agent) + one `<script>` include and a Settings entry "שלט מהטלפון" (QR + PIN + trusted controllers list) in the settings module; PWA `manifest` `share_target`. ES2019, no `??`/`?.`.

**Task 3 - iOS/Mac host bridge + tests/fixtures + docs** (only `ios-app/`, `mac-app/`, `tests/remote/`, `docs/`):
`ios-app/Sources/RemoteHost.swift`, `mac-app/Sources/RemoteHost.swift`, `Resources/remote/` copy step in `build.sh`, Info.plist keys in `project.yml`, `bridge.js` handler `tnRemote`; `tests/remote/protocol_fixtures.json` (one example per message type, used by Android unit test and a node test), `tests/remote/agent.test.mjs` (jsdom-free node test of Agent text insertion/diff with a fake DOM), `tests/remote/fake_host.mjs` (node WS host for developing the controller without a TV); this doc + PROGRESS/HANDOFF entries.

Shared contract between tasks = section 1.5 + `tests/remote/protocol_fixtures.json`. Bridge names fixed: Android `TNShell.remoteOut(json)`, `TNShell.remoteInfo()`; iOS/Mac `webkit.messageHandlers.tnRemote`; Agent global `window.TNRemoteAgent.onMsg(jsonString)`.

### 1.13 Phases
1. MVP: pairing (QR/PIN), keys/D-pad, touchpad with native cursor, keyboard sync + paste/copy, state mirroring, player panel, open URL. (Android host, browser + app controller.)
2. Live view B (preview), voice, share-target, NSD discovery, multiple controllers, trusted list.
3. Live view A (MediaProjection + WebRTC), seek thumbnails, iOS/Mac host.
4. (Needs owner) Remote over the internet through a Worker signaling/TURN - only if requested.

### 1.14 Test plan
- Unit: WS framing, auth/lockout, rate limits, fixture round-trip, Agent text insert (Hebrew, emoji, selection replace), state diff.
- Live (owner PC, `qa_live.ps1` / `deploy_local.py` only): Android TV emulator/box + phone browser on same Wi-Fi; measure RTT p50/p95 and frame rate from the debug strip; check Kodi/Player idle rule before restarts.

### 1.15 iOS / Mac host as built (task 3, 2026-12-16)
- Files: `ios-app/Sources/RemoteProto.swift` (pure: frames, accept key, `isLocal`, `RemotePairing`, `RemoteRate`; unit-tested by `ios-app/Tests/RemoteProtoTests.swift`) and `ios-app/Sources/RemoteHost.swift` (sockets, HTTP, agent bridge, live view). The Mac app compiles the same two files (`mac-app/project.yml`, like `LocalServer.swift`) instead of a copy in `mac-app/Sources/`.
- The controller page is served from the bundle folder `web/remote/` (build.sh already copies all of `web/` into `build/web`; it only warns when `web/remote/index.html` is missing), so no separate `Resources/remote/` copy.
- Page API (bridge.js, both apps): `TeleNovaNative.remote = {v: 1, start({always}), stop(), info(), renew(), revoke(id), out(msg)}`, every call -> `Promise<info>`; `info = {on, ip, port, url, token, pin, valid, name, platform, always, controllers: [name], trusted: [{id, name}]}` where `url` is the QR text. Window event `tn-remote` {on, port, controllers} on every change. There is no `TNShell` on iOS/Mac: the settings screen must use this async API there.
- Agent link: the app calls `window.TNRemoteAgent.onMsg(jsonString)` (batched per main-thread turn); the agent posts `webkit.messageHandlers.tnRemote.postMessage(jsonString)`. The host also tells the agent `{t:"hello", name, n}` and `{t:"bye", name, n}` when controllers come and go. `clip.get` ids are rewritten by the host so the answer goes only to the asking controller.
- Not on iOS/Mac: mode A (full mirror), native pointer (the agent's JS cursor is used), system volume (forwarded to the agent). Caps sent: `["viewB"]`.
- Dev without a TV: `node tests/remote/fake_host.mjs` (prints the QR URL and PIN). Tests: `python ios-app/Tests/check.py` (runs `tests/remote/fake_host.test.mjs`, `tests/remote/agent.test.mjs`, `t_bridge_remote.js`).
