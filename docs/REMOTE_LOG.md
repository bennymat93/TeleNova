# Remote log (יומן שלט) - 11.4.4

A recording of everything about remote control inside the apps (physical IR / Bluetooth remotes, phone remote apps,
game pads, keyboards), so that when "the remote does not work" is not fixed on the spot there is a record of the
exact cause. Nothing typed is recorded: key codes only, never the characters typed into a text box.

## What is recorded

### Android app (native journal) - `RemoteJournal.java`, fed by `RemoteKeys.key / motion`
File `files/remotelog/journal.jsonl` in the app's private storage (+ `journal.1.jsonl` after rotation every 500
lines); the newest 500 entries survive a restart. One JSON object per line:

| type | fields |
|---|---|
| `key` | `t` (ms epoch), `code` + `name` (KEYCODE_*), `action` down/up/multi, `repeat`, `scan`, `source` (hex), `flags` (hex), `dev` id, `devName`, `vendor`, `product`, `virtual`, `softKb` (FLAG_SOFT_KEYBOARD), `stage`, `route`, `answer`, `player` |
| `motion` | hat / D-pad axis events (not pointer): `action`, `source`, `hat` x,y, `dev`, `devName`, `route` (player) |
| `session` | on every return to the app, on opening Diagnostics and on opening the page's Remote log: `ctx` = device profile (DeviceProfile JSON: TV / tablet / car + signals), Android version / SDK, model, app version, `imeShown`, `okFirst`, `noIme`, focused view, `webFocus`, `player`, and every input device (id, name, vendor, product, virtual, external, sources, keyboardType) |
| `ime-consumed` | a key the page-first rule passed to the system keyboard (route `toIme`) that never reached the activity: the IME took it |
| `warn` | automatic warning: `code`, `msg`, `cause` |

`stage` / `route`:
- `preIme` + `pageFirst`: sent to the page before the system keyboard (`answer` = what the WebView returned).
- `preIme` + `toIme`: passed on to the IME stage (a later `activity` entry with the same key = it went on; none = `ime-consumed`).
- `preIme` + `preImeConsumed`: the WebView's own pre-IME handling took it. `nofocus`: the WebView had no focus.
- `activity` + `sysnav->page` / `back` / `menu` / `nativePlayer` / `activity`: the branch of `MainActivity.dispatchKeyEvent`; `answer` = handled.
- `player`: `page`, `native` (Media3 / VLC), `official` (a service's own web player), `fullscreen` (custom view), `ime` (preIme: system keyboard on screen).

### Page (web journal) - `web/remotelog.js`, every shell (web, Android, iOS, Mac, TV browsers)
`localStorage['bn_remotelog']`, ring of 300. Each keydown (capture phase, before the app's handlers): `key`, `code`,
`keyCode` (a printable key in a text box is stored as `char` with no code), `via` (`dom`, `synthetic` = injected by
script e.g. the phone-remote agent, or a native bridge tag), `target` (tag#id.class), `remoteNav`, `shell`, `route`
(hash); after the app handled it: `moved` (focus changed), `action` (default prevented / route changed), and
`active` (the element that kept the focus) when nothing moved. Also `note` entries (sends) and `warn` entries.

## Automatic warnings

| code | meaning | likely cause |
|---|---|---|
| `focus_stuck` (page) | 5 arrow presses in a row, focus did not move and nothing happened | remoteNav=true: the focused element keeps arrows (text box, iframe, player) or nothing focusable that way. remoteNav=false: page thinks it is a computer browser (TV not detected, a pointer was used) |
| `soft_only` (app) | the last 12+ presses all had the soft-keyboard flag or a virtual device | only injected keys reach the app (phone remote app, accessibility, adb); the physical remote's keys never arrive (paired to another device, IR not received, HDMI-CEC handled by the TV, remote in mouse mode) |
| `silent_dev_<id>` (app) | a physical key device in the session snapshot sent nothing while 8+ injected keys worked | the remote is connected but its presses are swallowed before the app (system / launcher / CEC), bad pairing, batteries |
| `ime_ate` (app) | 3+ arrow / OK presses went to the IME stage and never came back | a text box kept an IME connection or the system keyboard was on screen; check `RemoteKeys.pageFirst` and `imeShown` in the session |
| `page_missed` (analysis) | 5+ keys the app sent to the page have no page keydown within 1.5 s | WebView lost focus, page still loading, an embedded frame / official player took the keys |

Each warning is written at most once per 5 minutes per code.

## Where to find it / how to get it from the owner

- Page: Settings > (Device check row) > **Remote log / יומן שלט** (`#/remotelog`): warnings at the top, both journals
  merged by time (newest first), buttons Send, To the PC server, Share, Copy, Refresh, Clear.
- Android app menu (long Back / Menu key) > **Remote diagnostics**: warnings + last 10 events; **Send** runs the page's
  Send (falls back to the Android share sheet with the native journal), Refresh, Clear (clears both).
- **Send** order: (a) POST to the PC subtitle server if `subs_server_url` is set (on the website also 127.0.0.1:8765)
  -> file `C:\Users\<user>\kodi-build\server\remotelogs\remote_<date>_<time>_<device>.txt` (newest 60 kept);
  (b) Android share sheet (`TNShell.remoteLogShare`) or `navigator.share` with a .txt file; (c) 23/12: a saved file
  (web/logsync.js); (d) copy to the clipboard.
- 23/12 **Save as a file** (this page and the fault log page): `telenova_remote_<device>_<yyyy-mm-dd_HHMM>.txt` /
  `telenova_faults_...` - Android app: its folder > Downloads (the app says where, "Files" opens it); iPhone / iPad:
  Files > BN Stream (with a share button); Mac app: the save panel; browsers: Downloads.
- 23/12 **Log sync** (Settings > The app, per device): Google Drive `BN Stream/logs/remote_<device>.txt` and
  `faults_<device>.txt`, written over in place (on by default while the device is signed in to Drive), and Telegram
  Saved Messages once a day when changed (off by default, `TG_DEFAULT` in web/logsync.js). The automatic copy calls
  `TNRemoteLog.full({noSnap: true})`: no session snapshot is added to the app's journal for it.
- Ask the owner: "Settings > Remote log > Send" right after reproducing the problem (press the failing keys 5-10
  times first). Over the PC server the file lands in `remotelogs/` with no further step.
- Developer bridge: `TNShell.remoteLog()` (JSON array of the native journal), `remoteLogClear()`, `remoteLogSnap(why)`,
  `remoteLogShare(name, text)`; page API `TNRemoteLog` (list, clear, merge, analyze, text, native, send).

## How to read it

1. Read the `== WARNINGS ==` block: the cause column is usually the answer.
2. Find the `session` entry: `profile` (is it a TV?), `devices` (is the physical remote listed, with which id and
   sources?), `imeShown`, `focus` / `webFocus`, `player`.
3. Follow one press: `[app] key down ... stage preIme route pageFirst` then `[page] key ArrowDown moved true`.
   - No `[app]` entry at all for a physical press: Android never delivered it to the app (system / CEC / pairing).
   - `[app]` only with `softKb:true` / `dev:-1`: it was an injected key, not the remote.
   - `[app] route toIme` followed by `ime-consumed`: the system keyboard ate it.
   - `[app] pageFirst` but no `[page]` keydown: WebView focus / frame problem.
   - `[page]` keydown with `moved:false` and `active` = an input / iframe / video: the page's navigation.

## Common causes

| symptom in the log | cause | fix direction |
|---|---|---|
| no app entries for the remote, `soft_only` / `silent_dev_*` | key never reaches the app | re-pair; disable CEC on the TV; check the launcher; try the remote's other mode |
| `scan` != 0 but `code` 0 / KEYCODE_UNKNOWN | the device's key layout has no mapping | map the scan code (RemoteKeys.normalize) or a .kl file |
| codes 280-283 (SYSTEM_NAVIGATION_*) | remote sends system-navigation keys | already mapped to D-pad (`sysnav->page`); if not moving, check `webFocus` |
| `motion` with hat x,y and no key | D-pad as joystick hat | handled by hatKey; check `route` |
| `ime_ate`, `imeShown:true` | system keyboard open / text box focused | page's own keyboard (osk.js), `noIme` |
| `focus_stuck`, `remoteNav:false` | page in computer mode | TV detection (device profile), html.dpad |
| `page_missed` | WebView without focus | requestFocus on resume (MainActivity.onResume) |

## Code

- Android: `android/app/src/main/java/.../RemoteJournal.java` (journal, rotation, warnings, tiny JSON writer),
  `RemoteKeys.java` (`key`, `motion` read the KeyEvent / InputDevice), `MainActivity.java` (`TnWebView.dispatchKeyEventPreIme`,
  `dispatchKeyEvent` -> `activityKey`, `journalSnapshot`, bridge `remotelog-*`, `showRemoteLog`, `shareText`), `assets/shell.js`.
- Web: `web/remotelog.js` (loaded by app.js 1.2 s after start - the start-up script budget of t_devcheck - cached in sw.js, MODULES entry `remotelog`, link in Settings).
- PC server: `src/tools/pc_server/remotelog.py` (+ 3-line hook in `nova_subs.py` do_POST; copy next to nova_subs.py).
- Tests: `RemoteJournalTest` (gradle unit), `src/qa/web/t_remotelog.js` (in run_web_tests.py), `src/tools/pc_server/test_remotelog.py`.
