WEB DEVICE-ADAPTATION MAP (repo `C:\My Projects\novaTV Addon`, branch gh-pages, web 9.4.9). Read-only; nothing edited, no tests run. Everything is verified in code unless marked INFERRED.

## 0. Key facts first
- The only layout switch is `<html data-shell="phone|tablet|desktop|tv">`, set in `web/app.js` `applyCfg()` (L3253-3277) from `ShellCore.pickShell(cfg.device, IS_TV, innerWidth)`. Height, dp, inches and aspect ratio are never used.
- `app.js` is `defer`, so the first paint uses the static `data-shell="desktop" data-input="pointer"` from `web/index.html` L2. The only pre-paint script is `web/theme.js` (index.html L30, no `defer`).
- The Android app already injects `android/app/src/main/assets/shell.js` at document start (`MainActivity.java` L344-345, `WebViewCompat.addDocumentStartJavaScript`, guarded by `WebViewFeature.DOCUMENT_START_SCRIPT`). It marks TV only by appending `" Android TV"` to the user agent (L329). That is the natural carrier for a profile object.
- CSP is `script-src 'self' ...` with no inline scripts (index.html L9). A profile must be a JS global from the injected shell script, read by a same-origin file.

## 1. Device / input / app-shell detection

### web/shell_core.js (pure, `self.ShellCore`, node-testable)
- L7 `TV_RE`, L8 `isTvUA(ua)`.
- L10-15 `pickShell(device, isTv, width)`: an explicit `'tv'|'phone'|'desktop'` wins, else TV, else `<600` phone, `<1024` tablet, else desktop. Width only.
- L18-21 `posterSize(shell, dpr, width)`; L51 `backdropSize(shell)`.
- L54-60 `wantLite(pref, shell, mem, search)`: `'on'`/`'off'`, else `?lite=1`, else `shell==='tv' || deviceMemory<=2`.

### web/app.js
- L12-19 IIFE: removes `viewport-fit=cover` from the viewport meta unless `navigator.standalone`, `(display-mode: standalone)`, or UA `/TeleNovaApp\//`. The Android app keeps cover because its UA carries `TeleNovaApp/`.
- L212 `const IS_TV = SC.isTvUA(navigator.userAgent)`, computed once.
- L220 iOS test (`iP(hone|ad|od)` or MacIntel with `maxTouchPoints>1`) adds `maximum-scale=1`. L1572 `IOS` again; L1573 `standalone()`.
- L306 `let shellName = HTML.getAttribute('data-shell') || 'desktop'`; L307 `isTvShell()`.
- L313-320 input mode: `setInput(m)` writes `data-input` = `key|pointer|touch`. Keydown (arrows, Tab, back keys) gives `key`; `pointerdown` gives `touch` or `pointer`; a mouse move of more than 3 px leaves `key`. `sawPointer` flag. Back keys (L316): `BrowserBack`, `GoBack`, keyCode 10009, 461.
- L881 `matchMedia('(pointer:coarse)')` leads to `lockScroll()` when a sheet opens.
- L1536-1537 `litePref()` / `setLite()`: localStorage `bn_lite` (`auto|on|off`).
- L1538-1540 `applyZoom()`: `HTML.style.zoom = cfg.zoom/100` (50-200 %, step 10). This is the only existing global scale knob.
- L2619-2622 Settings rows: zoom, lite, device (`auto|tv|phone|desktop`, `setCfg('device', v)`). `cfg.device` is device-local.
- L3232 `TN.shell()` returns `shellName`; `TN.input()` returns `inputMode`.
- L3253-3277 `applyCfg()` sets:
  - `data-theme` (or removes it), `lang`, `dir`, the zoom;
  - `data-shell=<shellName>`;
  - class `phone` / `desktop` only when the user forced that device (L3264);
  - class `tv` when `shellName==='tv'` (L3265);
  - class `lite` (L3266);
  - theme-color metas.
- L3549 class `rail-open` (TV, focus inside `#rail`).
- L3678-3683 the first D-pad key with no pointer seen and `innerWidth>=900` shows a one-time "TV mode" toast (`tv_offer`); never forced.
- L3687-3690 `resize` (150 ms debounce) runs `applyCfg()` and `emit('shell', shellName)` on change.
- L3700-3711 phone only: class `hdr-hide` on scroll; class `kbd` when `visualViewport.height < innerHeight-140`.
- Other `<html>` classes: `locked`, `immersive` (L867/880/897), `searching` (L2840), `has-radio` (L1419), `osk_on` (osk.js L158), `nplay` (nativeplay.js L193), `tp-switching` (theme.js L305).

### Other modules with their own tests
- `web/osk.js` L209-218 `wanted()`: shell tv/phone/tablet, or `maxTouchPoints>0`, or `(any-pointer: coarse)`, or `root.BNNative`, or `bn_osk_show`. L160/L232: on the TV shell the keyboard opens by itself.
- `web/player.js` L446 `isTv()` (class `tv` or `data-shell=tv`); L447-448 `isPhone()` (`data-shell=phone`, class `phone`, or `min(innerWidth,innerHeight)<520` with coarse pointer); L1372, L2004 iOS UA.
- `web/embedplay.js` L223 `isAndroidView()`: `G.TeleNovaAndroid`, UA `/TeleNovaAndroid/`, or Android with `; wv)`. Start muted.
- `web/watch.js` L66-72 `envNow()`: `{intents: TNShell.intents===true, os, tv: /\bTV\b|AFT|BRAVIA|GoogleTV/}`.
- `web/tglogin.js` L84 `(pointer: coarse) and (max-width: 900px)` picks phone login over QR.
- `web/help.js` L254, `web/status.js` L380, `web/devcheck.js` L570, `web/transfer.js` L387 read `TN.shell()` / `data-shell`.
- `web/sleep.js` L1503 `platform()`: `wv` is true for UA `; wv)|TeleNova|BNStream` or `data-shell==='app'`. No code ever sets `data-shell="app"` (dead branch).
- CSS inside JS keyed on `html.tv`: `epg.js` L321, `progress.js` L70, `rd.js` L317. `hub.js` L456 uses `data-input="touch"` / `data-shell`.
- `web/theme.js` generates per-shell typography tokens (L198: `--fs-display` etc.) and `html[data-theme-pack].lite, [data-shell="tv"]{--glass…}` (L205). It never detects a device.
- `web/perf.js`: no device detection.

## 2. CSS architecture (web/style.css 1351 lines, web/player.css 197 lines)

### Tokens
`:root`, style.css L9-24:
- Type: `--fs-1..6` = 12/14/16/20/26/36 px.
- Spacing: `--sp-1..8` = 4…64 px; `--gap:16px`.
- Radii: `--r-xs/s/r/l`.
- Controls and chrome: `--ctl:38px`, `--ctl-s:32px`, `--gutter:32px`, `--rail-w:72px`, `--top-h:64px`, `--tabs-h:0px`, `--radio-h:0px`, `--safe-b:0px`.
- Cards: `--card-w:168px`, `--wide-w:240px`, `--sq-w:150px`, `--land-w:300px`.
- Focus: `--focus-w:3px`, `--focus-off:2px`.

### Root font / rem
- Non-TV: browser default 16 px; sizes are px tokens.
- L1264 `@media (min-width:2560px){html:not([data-shell="tv"]){font-size:125%}:root{--card-w:clamp(200px,10vw,300px)}}`.
- TV, L40-44: `html[data-shell="tv"]{font-size:calc(100vw / 120)}` (1rem = 16 px on a 1920-wide canvas) and every token redefined in rem: `--gap:2.5rem`, `--ctl:3.5rem`, `--gutter:6rem`, `--rail-w:8rem`, `--top-h:0px`, `--card-w:15.25rem`, `--focus-w:.25rem`. Scaling is by width only.

### Per-shell tokens
- Phone, L34-35: gutter 16, rail 0, top 48, tabs 56, gap 12, ctl 40, card-w 104.
- Tablet, L36: gutter 24, top 56, card-w 136.
- Desktop: L37 `min-width:1280px` gives `--rail-w:232px`; L38 `min-width:1700px` gives larger cards.

### Breakpoints
- Width: 339, 360, 480, 520, 560, 700, 768, 1024, 1280, 1440, 1600, 1700, 2560.
- Height-aware rules are few:
  - L606-610 `(orientation:landscape) and (max-height:520px)`: phone `.top` static, `.detail{grid-template-columns:140px 1fr}`.
  - L1265 `(max-width:360px),(max-height:480px) and (orientation:landscape)`: `--gutter:12px; --card-w:96px`. This is on `:root` regardless of shell, so it hits a 1280x480 desktop-shell screen.
  - L1266 landscape, `max-height:500px`, coarse pointer: phone `--tabs-h:48px`, `.hero{min-height:0}`.
- Pointer: L1158-1163 `@media (pointer:coarse)` sets `--ctl:44px; --ctl-s:44px` and 44 px minimums on chips, `.rail a`, `.iconbtn`. L1262 tablet coarse two-column settings.
- L1267 `horizontal-viewport-segments:2` (foldable) sets only `#view{column-gap}`.

### Safe area
- Only `--safe-b` exists as a variable (L33, `env(safe-area-inset-bottom)`). It is used by `main` padding (L87), `.tabs` (L129), phone `.sheet` (L468), `.toasts` (L549), `.radiobar` (L560).
- Top inset is inline `env()`: `.top` (L138, L162), phone search layer (L173, L175), player close (L476).
- Left/right insets appear only in the player (`.pl-top`/`.pl-bottom` L503-504; player.css L9, L13, L50-51, L81-82, L89, L95). `.osk` uses bottom (L700).
- There are no `--safe-t/l/r` variables. The rail, `main` gutter, toasts and radiobar ignore left/right insets.
- TV overscan is hard-coded: rail padding `3.375rem … 3rem` (L120-121), `main` padding `3.375rem var(--gutter) … 2rem` (L88, L273), `.pl-top/.pl-bottom` `5vw` / `5vh` (player.css L72).

### Focus ring
- L73 one rule for `a,button,input,select,textarea,summary,[tabindex]:focus`: `outline:var(--focus-w) solid var(--focus); outline-offset:var(--focus-off)`. L74 removes it when `:not(:focus-visible)`.
- L76 TV always shows the ring on `a`/`button`. L77 TV `.card:focus{transform:scale(1.05)}`; L78 `.btn/.chip/.hrow/.tile/.rail-i` scale 1.02.
- Lite + TV use a box-shadow ring (L795, L896, L990). Theme picker: theme.js L230.
- A touch device with a D-pad gets rings only through `:focus-visible`.

### Grid / cards
- L236-238 `.grid{repeat(auto-fill,minmax(var(--card-w),1fr))}`; `data-shape` wide/land/square use `--wide-w` / `--sq-w`.
- Phone: fixed 3 columns (L239), 2 below 340 px (L241), auto-fill 112 px at 480 px and up (L242).
- TV: fixed column counts 6 / 4 / 7 (L244-246), `.menu` 5 (L339).
- Rows: L260 `.row>*{flex:0 0 var(--card-w)}`; phone rows use vw math (L267-270).
- Menus: `.menu` minmax 170 px (L669), `.menu.mainmenu` 104 px (L685), tablet 6 columns (L828).

### Clip risks on 1920x720, 1280x480, 1024x600 (INFERRED from the rules, not measured)
- TV shell on a strip. rem follows width only, so vertical space is short:
  - 6-column posters are about 250x375 px at 1920 wide, with the hero at `45vh` (L423). Less than one poster row is visible at 720 high.
  - Rail: 14 items at `min-height:3.5rem` plus `3.375rem` padding top and bottom is about 890 px at 1920 wide. It scrolls (`overflow-y:auto`, L96).
  - Fixed px in the TV shell: `.tile{min-height:132px}` (L679 overrides the 11rem of L340), `.gem{--gem-size:96px}` (L1268), `.osk_k{min-height:56px;font-size:22px}` (L721).
  - `html.osk_on #view{padding-bottom:280px}` (L719); the keyboard covers most of a 480-high screen.
  - Player on TV (player.css L68-72, L150): `.pl-root{font-size:24px}`, buttons 64/72/84 px, `.pl-pre{width:min(760px,70vw);padding:32px 40px}`, ring 160 px, `.pl-prow{min-height:64px}`. All fixed px.
  - Subtitle offsets `max(24%,170px)` (player.css L99, L160) are 35 % of a 480-high screen.
- Desktop shell (what a non-TV 1280x480 or 1024x600 gets today):
  - `.hero{height:56vh;max-height:620px;min-height:340px}` (L422). 340 px is 71 % of 480.
  - `.hero.hero-home{height:42vh;min-height:300px}` (L936).
  - `.skelbox.skelhero` same minimums (L410).
  - `.sheet{max-height:92vh}` (L459) is fine; `.detail{grid-template-columns:200px 1fr}` (L490) shows a 300-px-tall poster.
  - `.iptv-player{max-height:calc(100dvh - 15rem);min-height:40dvh}` (L481-482, L1174) is 240 px at 480 high, so the minimum wins.
  - `.sug{max-height:70vh}` (L181), `.popmenu{max-height:80vh}` (L536), `.osk_hist{max-height:40vh}` (L714).
  - Sticky `.top` at 64 px plus the 64 px radiobar leaves about 350 px at 480 high.
  - `.rail` icon-only at 72 px; the labelled 232 px rail starts at exactly 1280 wide (L37, L112).
- Full-height layers are consistent: `100vh` then `100dvh` on `.sheet.sz-player`, `.pl-host`, `.pl-root.pl-fill` (L473-474, L496-497, L1171-1175; player.css L101); `body{min-height:100vh;100dvh}` (L53); `html{min-height:100dvh}` (L1279).
- Player height rules: `@media (max-height:480px)` hides `.pl-vol` and shrinks buttons (player.css L67, L89, L117, L149). It does not fire at 600 or 720. `html.tv` rules come later at equal or higher specificity (INFERRED: TV sizes win on a 480-high TV shell).
- `HTML.style.zoom` (app.js L1540) changes `vw`/`vh` maths and `innerWidth`, so it can change the shell that `pickShell` picks.

## 3. Spatial / D-pad navigation
All in `web/app.js`; geometry helpers in `shell_core.js` L203-254 (`gridStep`, `pickDir`, `pickOverlap`).
- L834 `FOCUSABLE`; L838 `shown(el)`; L839-847 `focusEl(el, quiet)`: focus with `preventScroll`, then `scrollIntoView` only when `inputMode==='key'` or TV (TV rows use `inline:'start'`).
- L3533 `GROUP_SEL` (`.row,.grid,.chips,.hlist,.menu,.tglist,.actions,.links,.seg,.rail,.tabs,.top,.pagehead,.sug,.popmenu,.dialog,.toasts,.radiobar,.setlist,.ulist,.banner,.pl-controls,.pl-row,.pl-panel,.pl_bar,.pl_menu,form`).
- L3534-3550 `grpLast` WeakMap (last item per group) and `lastContent` (last focus inside `#view`), kept by a `focusin` listener.
- L3551 `scopeEl()`: pop, then sheet, then body. L3552-3625 `move(dir)`:
  1. Inside the group: a `.row` uses the neighbour and never wraps; `.grid/.menu/.tglist` count columns by equal `top` and call `SC.gridStep`; other groups use `SC.pickDir` over ±80 items.
  2. Rail to content returns to `lastContent`.
  3. Other groups: one rectangle per group, `SC.pickDir`, landing on `grpLast`, else `aria-current`, else `SC.pickOverlap`. Special case `data-nav-up="overlap"` (Transfer box).
- L3626-3634 `trapTab`; L3635-3639 `focusRail`.
- L3640-3674 main keydown:
  - arrows leave native behaviour to SELECT, TEXTAREA, IFRAME, range/number/date inputs, and a text field with a value (left/right);
  - on VIDEO/AUDIO left/right seek 10 s;
  - Enter toggles a checkbox or radio;
  - Back is `isBackKey`, or on TV also Escape and Backspace, in the order pop, sheet, search layer, (TV) rail, `goBack()`;
  - `/` opens search.
- Initial focus:
  - `afterRender()` L3379-3414: when `inputMode==='key'` or TV, `tryUntil(…, 4000)` waits for skeletons, then `firstTarget()` (L3370-3378: `[data-autofocus]`, else the first shown focusable outside `.pagehead`/`.skel`/`.more`), else `h1` with `tabindex=-1`.
  - Otherwise `view.focus()` on a navigation.
- Restore: `saveEntry()` L3348-3352 stores `{hash, y, key: data-key, idx}` per history index in `hSaved`. `onHash()` L3465-3482 picks the entry. `afterRender` restores scroll and `findKey(key)` (L3343), refocusing only in key/TV mode. `decorate()` L3512-3527 gives hand-made cards a `data-key`.
- Sheets: `focusSheet()` L848-858 (`[data-autofocus]` or first focusable after 60 ms); the opener gets focus back in `closeModal`; L913 pulls focus out of an iframe on TV.
- Other key handlers: `osk.js` (own keys), `theme.js` L400-403 (radiogroup arrows, skipped on TV), search suggestions L2814, the player.

Known gaps (INFERRED from the code):
- (a) Auto-focus and `scrollIntoView` need `inputMode==='key'` or the TV shell. A head unit or car box with a rotary/D-pad on a phone/tablet/desktop shell gets no initial focus until the first arrow, and a touch flips `data-input` back.
- (b) No handling of Android `KEYCODE_DPAD_CENTER`, media keys or steering-wheel keys in the page.
- (c) `e.key==='Escape'` off TV never leaves a page; hardware Back relies on the app.
- (d) Column detection needs `items.length === g.children.length`; mixed children fall back to `pickDir`.
- (e) `pickDir` drops candidates with `along < -4`; overlapping fixed bars can be unreachable.
- (f) An IFRAME (YouTube / Dailymotion embed) swallows arrows.
- (g) Focus on the TV rail expands it over the content (`rail-open`, 22rem).
- (h) No focus memory across a `resize` shell switch.
- (i) `tv_offer` is skipped when `innerWidth<900`.

## 4. How the page reads native globals today
Web side:
- `window.TeleNovaNative`
  - `.player`: nativeplay.js L31-32; player.js L1466, L1508 (`v>=1`).
  - `.official(o)`: watch.js L77-78 (iOS / Mac).
  - Truthiness as "in app": backup.js L428, sources.js L1633; transfer.js L388 reads it as `'ios'` only after the Android test.
- `window.TeleNovaAndroid` (boolean): backup.js L428, sources.js L1633, embedplay.js L223, transfer.js L388 (`shell:'android'`).
- `window.TNShell`:
  - watch.js L69 `TNShell.intents === true`;
  - watch.js L77-82 `TNShell.official(o)`, or `TNShell.android===true` with `TNAndroid.postMessage(JSON.stringify({op:'official', url, title, service}))`;
  - sources.js L1633 truthiness.
- `window.TNAndroid`: watch.js L77 only (`postMessage`).
- `window.BNNative`: app.js L3011 `BNNative.fullUpdate()`; osk.js L216 truthiness.
- `window.TNNative.mediaRange(o)` / `window.TNMediaRelay.range({url,start,end,headers})`: audiofetch.js L842-845.
- `window.TNNativeHR`: sleep.js L1081-1089, L1506.
- UA tokens:
  - `TeleNovaApp/`: app.js L14, aisearch.js L80, searchui.js L91.
  - `BNStream|TeleNovaApp`: backup.js L428, sources.js L1633.
  - `TeleNovaAndroid` (UA): embedplay.js L223, transfer.js L388.
  - `BNStreamMac/`, `TeleNovaNative` (UA): transfer.js L388.
  - `; wv)`: embedplay.js L223, sleep.js L1503.
- No web file reads any device, screen or profile object from a native global.

What Android provides today (`android/app/src/main/assets/shell.js`):
- `TeleNovaAndroid=true` (L10).
- `BNNative{platform:'android', fullUpdate, clipRead, clipWrite}` (L290-296).
- `TeleNovaNative{helper, platform:'android', save, files, scanQr?, player{v:1, caps, open, cmd}}` (L311-324).
- `TNMediaRelay.range` (L328).
- `TNShell{android:true, files, menu, refresh, save, helper}` (L340-346).
- A floating "Files" button positioned by `data-shell==='phone' ? 84 : 16` px (L185).
- UA suffix in `MainActivity.java` L329: `(tv ? " Android TV" : "") + " TeleNovaApp/<ver> BNStream/<ver>"`.

## 5. web/nativeplay.js contract and what t_nativeplay.js checks
`bridge()` L29-34 needs `TeleNovaNative.player` with `Number(v)>=1` and functions `open` and `cmd`. `caps` is optional.
- `caps() -> Promise<{v>=1, engine:'media3'|'vlc', containers:[], video:[], audio:[], tg:bool, pip:bool}>`. Normalised to `v:1`, lower-case lists, booleans. Asked once; a null answer is retried next call.
- `open(req) -> Promise<{id} | {error:'unsupported'|'busy'|'source'}>`.
  - `req = {url:String ('' when tg), at:seconds>=0, live:bool, mime:String, headers:object|null, title:String, langs:[String] (default ['he']), tg:{key,size,mime,name}|null}`.
  - `paused:true` is added only when asked. The header comment says a caps `v:2` bridge opens paused; the code always sends `cmd('pause')` after the open as well.
  - A throw becomes error `source`. A missing `id` becomes the named error or `source`.
- `cmd(id, name, value) -> Promise` (rejections swallowed). Names: `play`, `pause`, `seek` (seconds), `rate` (number), `volume` (0..1), `mute` (bool), `audio` (track id), `sub` (track id; `id<0` clears the native lines), `close`.
- Events: `window` CustomEvent `'tn-nplayer'`, `detail = {id, ev, …}`. Other ids are ignored. Times are in seconds.
  - `ready {dur, w, h, tracks:[{id, type:'audio'|'sub', lang, title, on}]}` fires `durationchange`, `loadedmetadata`, readyState 1. A live stream gets duration Infinity.
  - `firstframe {ms}` gives readyState 4, `loadeddata`, `canplay`, and `play`/`playing` if not paused.
  - `time {pos, buffered, playing}`: clock (ignored while seeking), buffer, play/pause flips, `timeupdate`, `progress`.
  - `state {state:'buffering'|'playing'|'paused'|'seeked'}`.
  - `cues {lines:[text]}`: at most 4, drawn escaped (`<i>/<b>/<u>` kept). The page's own showing `textTracks` win.
  - `ended`.
  - `error {code, detail}` becomes `v.error={code:4,…}` with any URL stripped, then `error`.
- After a successful open: `v.pause()`, src removed, `v.load()`, `visibility:hidden`, `html.nplay` (player.css L104 makes html, body and `.pl-root` transparent). These `<video>` properties are patched: `currentTime` (setter sends `seek`, 4 s `seeked` fallback), `duration`, `paused`, `ended`, `seeking`, `readyState`, `videoWidth`, `videoHeight`, `error`, `buffered`, `volume`, `muted`, `playbackRate`, `play`, `pause`.
- Handle: `{detach, engine:'nshell', info(), subtitles(), selectSubtitle(id), audios(), selectAudio(id), resumeAudio(), suspended()}`.
- `tgInfo(key) -> {size, mime, name}`. `tgRead(key, start, end, {b64:true})` returns base64 capped at 1 MiB. `{push:url}` POSTs octet-stream; the URL must match `^http://(127\.0\.0\.1|localhost)(:\d{1,5})?/`.
- Exports `self.TNNPlay = {supported, caps, attach, takes, tgInfo, tgRead}`, registered as provider `nativeplay`.
- Android wiring: shell.js L319-323 (`np-caps` 5 s, `np-open` 20 s, `np-cmd` fire-and-forget); `NativePlayer.java` L249 dispatches the event.

`src/qa/web/t_nativeplay.js` checks:
- inert with no bridge, `v:0`, missing `open`/`cmd`, or an empty shell;
- caps lower-casing and single call; `takes()`;
- the exact `open` request object (L66);
- `html.nplay`, hidden element, `pause` and `rm:src`;
- event mapping for ready, firstframe, time, state, cues (escaping; external subtitle wins), ended, error (code 4, no URL);
- play, pause, seek, volume, mute, rate and track commands;
- `detach` restores properties and sends `close`; no events after detach; double detach;
- a refused, thrown or unknown open leaves the element untouched;
- a Telegram stream opens with `url:''` and the tg object;
- `tgInfo`; `tgRead` base64, the 1 MiB cap, push to loopback only (4 bad hosts rejected).

It has no coverage of `paused`, `live` duration, or the 4 s seek fallback.

## 6. Sleep module and the native BLE bridge
`web/sleep.js` L1075-1091 `NativeBridgeSource`, L1506 `platform().native`. Contract in `src/qa/web/sleep/ANDROID.md`:
- `window.TNNativeHR.available() -> boolean`. Synchronous; `!!` is taken.
- `TNNativeHR.start(onSample, onStatus) -> Promise<{name, id}>`.
  - `onSample(json string | object)`: `{"hr":61, "contact":true|false|null, "rr":[ms,…], "battery":0-100|null}`. The web side ignores samples without a truthy `hr`, timestamps them itself, and coerces `rr` with `Number`.
  - `onStatus(json | object)`: `{"connected":bool}`.
  - A missing name defaults to `'HR sensor'`; a missing id defaults to the name.
- `TNNativeHR.stop()`.
- Suggested shape: a `@JavascriptInterface` object `TNNativeHRBridge` plus a JS shim; samples delivered by `evaluateJavascript("window.__tnhr && __tnhr(json)")`.
- Native side:
  - scan filter on service `0000180d-0000-1000-8000-00805f9b34fb`, picker with name and RSSI;
  - notifications on `00002a37` (CCC `00002902`);
  - parse natively (flags: bit0 uint16 HR, bits 1-2 contact, bit3 energy, bit4 RR in 1/1024 s), or send `raw` hex and map it to bytes before `onSample`;
  - battery `0x180F/0x2A19` every 10 minutes;
  - permissions `BLUETOOTH_SCAN` (`neverForLocation`) and `BLUETOOTH_CONNECT` on API 31+, `ACCESS_FINE_LOCATION` on API 30 and below, asked only on "Connect";
  - auto-reconnect `2 s x tries`, at most 6;
  - HR values are never logged or sent anywhere.
- Existing behaviour: `MainActivity` `onStop` pauses every `<video>`.
- Phase 3: a foreground service (`connectedDevice`) runs a Java port of `core.Detector` (same JSON trace vectors as `t_sleep.js`) and PUTs to the Worker mailbox.
- Mailbox: `PUT /sleep/<32 hex>` with body `{"v":1,"seq":n,"state":"NO_DATA|AWAKE|DROWSY|PROBABLY|DETECTED","conf":0-1,"tier":"B|C","onset_age_s":n|null,"detect_age_s":n|null}`. At most 512 bytes, 10-minute TTL. `GET` adds `age_s`; `DELETE` clears. Heartbeat every 30 s; older than 150 s reads as NO_DATA. The Origin must be an allowed web origin.
- No `TNNativeHR` exists in `android/.../shell.js` today (grep: none).

## 7. web/transfer.js and a native QR scanner
- L730 `scanOk()` is `typeof BarcodeDetector === 'function' && navigator.mediaDevices.getUserMedia`.
- L741-757 `scanAny(host, ctl, ok)`: `new BarcodeDetector({formats:['qr_code']})`, `getUserMedia({video:{facingMode:'environment'}})`, poll every 250 ms, `ctl.stopped` cancels with `xerr('cancel')`. Returns the raw text.
- L740 `scan()` filters with `parseQr`.
- L866-871 the "Scan" button in `openSend` appears only when `scanOk()`.
- L1019 `api.scanQr = (host, ctl) => scanAny(...)` for other screens. `mysources.js` L1217 uses it, again only when `'BarcodeDetector' in root`.
- transfer.js expects nothing native. The Android shell exposes `TeleNovaNative.scanQr() -> Promise<string|null>` (shell.js L317; only when `window.__tnQr`, Play-services scanner, 120 s timeout) and no web file calls it.
- To consume it: in `scanOk()` also accept `typeof TeleNovaNative.scanQr === 'function'`; in `scanAny` call it first, apply `ok(text)`, and map null to `xerr('cancel')`. Drop the `'BarcodeDetector' in root` condition at mysources.js L1217.
- The other path already works: a system camera opens `#xfer=<sid>.<k>`, handled by `takeXfer()` (app.js L3416) and `TNTransfer.takeHash`.

## 8. Proposal: smallest web change set for a pre-paint device profile

**Delivery (Android side, for context).** In the document-start `shell.js`, set `window.TeleNovaNative.device = {v:1, type, confidence, input, screen:{wDp,hDp,inches,ratio,safe:{t,r,b,l}}, caps}`. Add a `window` event `'tn-device'` with the same detail for rotation, fold, display and insets changes. Keep the `" Android TV"` UA suffix for older cached web versions.

**A. New `web/device.js`** (plain ES5-safe, no `defer`, in index.html before `theme.js` L30; add to `sw.js` `SHELL` L8).
- Pure `TNDevice.normalize(raw)` (clamp and validate; unknown type becomes `'unknown'`) and `TNDevice.vars(profile)`.
- DOM `TNDevice.apply(profile)` sets on `<html>`:
  - attributes `data-device="<type>"`, `data-form="strip|wide|normal|tall"` (from ratio and hDp), `data-dinput="touch|dpad|rotary|pointer|mixed"`;
  - `data-shell` early, to stop the desktop-to-TV flash;
  - classes `app`, `dpad` (when the input includes D-pad or rotary), `short` (hDp < 560);
  - variables `--ui-scale`, `--touch-min`, `--safe-t`, `--safe-r`, `--safe-b`, `--safe-l`, `--vh-avail`.
- Listens for `'tn-device'`, re-applies, and calls `TN.applyCfg` when present.
- With no native object it does nothing, so the web stays as it is.

**B. `web/shell_core.js`.**
- Extend to `pickShell(device, isTv, width, profile)`. An explicit user setting still wins. With a profile of confidence 0.6 or more:
  - `tv` gives tv; `phone` gives phone; `tablet` gives tablet; `desktop` gives desktop;
  - `foldable` goes by wDp (under 600 phone, else tablet);
  - `car_box`, `car_headunit`, `automotive_os` give `tablet` when the input has touch, else `tv`;
  - otherwise the current width rule.
- Add pure `formOf(wDp, hDp)` and `uiScale(profile, shell)`. For example, for a TV-type shell: `min(1, hDp / (wDp * 9/16))`.
- `wantLite`: add an optional caps hint (`caps.lowRam`).

**C. `web/app.js`.**
- L212: `const DEV = self.TNDevice && TNDevice.profile()`; `IS_TV = DEV ? DEV.type==='tv' : SC.isTvUA(...)`.
- `applyCfg()` L3262: pass `DEV`; leave `html.tv` as today.
- L12-19: also keep `viewport-fit=cover` when `TeleNovaNative` exists.
- New `navKeys()` is true for `inputMode==='key'`, the TV shell, or `HTML.classList.contains('dpad')`. Use it in place of the `(inputMode === 'key' || isTvShell())` tests at L689, L842, L1336, L1995, L3391, L3394. This closes gap (a).
- Expose `TN.device = () => DEV` beside L3232.
- Skip the L3678 `tv_offer` toast when a profile exists.

**D. `web/style.css`.**
- L23: add `--safe-t:0px; --safe-l:0px; --safe-r:0px; --ui-scale:1; --touch-min:0px` to `:root`.
- L33: add env() fallbacks for all four insets. `device.js` overrides them with native dp values; WebView `env()` is often 0 on head units.
- L40: `html[data-shell="tv"]{font-size:calc(100vw / 120 * var(--ui-scale))}`.
- Use the `--safe-*` variables in `.top` (L138, L162), `.rail` (L95, L120), `main` (L87-88), `.tabs`, `.toasts`, `.radiobar`.
- `html.dpad` gets the L76-78 TV focus-ring rules.
- `--touch-min` feeds `--ctl` and the L1158-1163 minimums.
- One block for `html[data-form="strip"]`, `html.short`:
  - hero heights (L421-423, L936-947) as `min(…, 40vh)` with min-height 0;
  - `.detail` poster column;
  - `.iptv-player` min-height;
  - `.tile` min-height in rem;
  - `html.osk_on #view` padding;
  - TV grid column counts (L244-246) raised (8/5/9) so a full row plus its title fits.
- Move the L1265 `:root` override under `html[data-shell="phone"]`.

**E. `web/player.css`.** L68-72 and L150: express the fixed 24/64/72/84/160 px in em or multiply by `var(--ui-scale)`. L72: replace `5vw`/`5vh` with `max(5vw, var(--safe-l))` and so on. Strip rule: hide `.pl-vol` and `.pl-lbl` (same as the `max-height:480px` rules).

**F. Small items.**
- `web/osk.js` `wanted()` L209: true when a profile has touch or dpad; auto-open (L160, L232) also for `html.dpad`.
- `web/player.js` L446-448: `isTv()` / `isPhone()` should consult `TN.device()`.
- `web/transfer.js` `scanOk` / `scanAny` and mysources.js L1217: see section 7.
- `web/sleep.js` L1503: `wv` from `TN.device()` instead of the dead `data-shell==='app'`.
- `web/devcheck.js` L570 and `web/status.js` L380 reports: add the profile.
- Document it in `web/MODULES.md`; `android/WEB_CHANGES_NEEDED.md` is the app-side list.

**Tests to extend** (runner `src/qa/web/run_web_tests.py` L124-148).
- `t_shell.js`: `pickShell` with a profile for every type; explicit setting wins; low confidence falls back to width; `formOf` and `uiScale` for 1920x1080, 1920x720, 1280x480, 1024x600; `wantLite` hint.
- New `t_device.js` (add to the runner list): `normalize` and `vars` on garbage input; attributes, classes and variables against a fake `documentElement` (the fake-DOM pattern of `t_nativeplay.js` L14-20).
- `t_sw.js` L126-128: `device.js` listed in `SHELL`.
- `t_theme.js` L53-54, L127, L132 pin CSS strings keyed on `[data-shell=…]`; keep those selectors intact.
- `t_noexternal.js` and `undef_web.js` will scan the new file.
- `t_player_dom_page.js` L895 builds pages per shell: add a `data-form="strip"` case at 1280x480.
- `t_viewfix_dom_page.js`: clipping checks at the three strip sizes.
- `t_transfer.js`: the native `scanQr` path.
- `t_nativeplay.js`: unchanged.

## Routes for the layout audit ("every main screen")
Router: app.js `route()` L3421; hash `#/<key>/<arg…>`.
- Home and navigation: `#/` (home: hero, main-menu tiles, rows), `#/menu` (More), `#/mine` (phone tab), `#/hub`, `#/search/<q>`, `#/searchhist`, `#/find` (AI search).
- Catalogue: `#/movies`, `#/tv`, `#/catalog/<…>`, `#/browse`, `#/title/<movie|tv>/<id>` (seasons / episodes `.eplist`), the sources sheet on a title.
- Live and media: `#/live` (with the EPG grid), `#/radio` (with the radiobar), `#/telegram`, `#/youtube`, `#/topics`, `#/watch`, `#/mysources`.
- Mine: `#/favs`, `#/history`, `#/users` (PIN pad), `#/srcedit`, `#/library`.
- System: `#/settings` (tabs, `.settings-2col`, zoom, theme picker), `#/stats`, `#/services`, `#/device`, `#/aio`, `#/backup`, `#/gdrive`, `#/tglogin`, `#/info`, `#/help`, `#/status`, `#/about`, `#/bn`, `#/sleep/<tab>`, `#/devcheck`, `#/faults`.
- Overlays to audit on each form factor:
  - the player sheet (`.sheet.sz-player`, `.pl-root`: toolbar, panels, pre-roll card `.pl-pre`, skip-intro `.pl-skip`, cues, native `html.nplay`);
  - IPTV player with EPG; trailer and embed sheets; modal sizes s/m/l;
  - `.pop` menus and dialogs; toasts;
  - the search layer (`html.searching`) and suggestions;
  - the on-screen keyboard (`.osk`);
  - the Transfer send/receive sheets (QR canvas);
  - the safe-mode bar; the offline `.netbar`; the Android shell's floating "Files" button.