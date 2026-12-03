# V7.1 part R: wiring the resilience layer into existing files (for the integrator)

The resilience work added only new files: `web/safe.js` (`self.TNSafe`), `src/qa/web/t_safe.js`, `src/qa/web/t_faults.js`,
`src/qa/web/safe/fakes.js`, `src/plugin.video.nova/resources/lib/supervisor.py` and `src/qa/t_supervisor.py`.
Everything below edits existing files, and 7.0.2 is changing those files. Apply these edits on top of 7.0.2.

Line numbers refer to 7.0.1 (commit db251d1). Find each place by the quoted code, not by the number.
Where 7.0.2 added a shared mechanism, use it instead of writing a second one:

| Area | Use this 7.0.2 mechanism |
|---|---|
| Network | `TN.net` |
| Timers | `TN.every` |
| Storage | `TN.kv` |
| Telegram | `TG.line` / `TG.flood` |

Priority = likelihood x impact. P1 first.

## TNSafe API (what the hooks call)

### Page instance

`safe.js` creates the instance itself when it loads, with the real `localStorage`, `sessionStorage`, `WEB_VERSION` and `location.origin`.

On load it also:
- installs the global `error` and `unhandledrejection` capture;
- registers a `DOMContentLoaded` rescue.

### Instance methods

- `TNSafe.guard(fn, {timeout, fallback, name, signal})`
  - Returns an async wrapper that never throws and never hangs past `timeout`.
  - `fallback` can be a value or a function `(err) -> value`.
  - With `signal: true`, `fn` gets an `AbortSignal` as its first argument, and the timeout aborts that signal.
- `TNSafe.boundary(pageFn, {timeout = 25000, empty(view), onFail(view, err, retry), name})`
  - Calls `onFail` when the render throws, rejects or hangs.
  - A hang counts only while `empty(view)` is true.
- `TNSafe.report(err, where)`
  - Writes to the local log only: `localStorage.tn_errlog`, ring of 50, at most 20 writes a minute, sanitised.
- `TNSafe.repairStorage({need, want, prefixes})`
  - Evicts `tn_aisubs:*` / `tn_subsai:*`, largest first, when a write of `need` characters does not fit.
  - Removes corrupt JSON in `tn_*` keys.
  - Only reports a corrupt `bn_*` key.
  - Returns `{ok, evicted, removed, corrupt}`.
- Boot and safe mode:
  - `TNSafe.safe()`
  - `TNSafe.booted()`
  - `TNSafe.leaveSafe()`
  - `TNSafe.state()`
- Reloads:
  - `TNSafe.reloadOnce(tag)`: the only way to reload automatically. It reloads once per tag per tab session, and never when `sessionStorage` is missing.
- Log and hooks:
  - `TNSafe.onCapture(fn(entry, err))`
  - `TNSafe.log()`
  - `TNSafe.clearLog()`

### Pure helpers

- `TNSafe.stallStep(st, obs, opts)`: the media stall ladder (nudge, reload, dead).
- `TNSafe.staleDecision(local, server, playing, ss)`
- `TNSafe.openIdb(indexedDB, name, ver, {timeout, upgrade, onClose})`
- `TNSafe.evictCaches(ls, prefixes, want)`
- `TNSafe.text(key, lang)`

### Not built here

`fetchT` / `TN.net` timeouts. Those belong to 7.0.2's `TN.net`; see item N1.

---

## P1: load safe.js and turn on the global capture

**Why:** today nothing catches an uncaught error or an unhandled rejection (audit item 1, confirmed).

### S0 `web/index.html`
Add one line right after `<script src="version.js" defer></script>` (line 27):
```html
<script src="safe.js" defer></script>
```

### S0b `web/sw.js`
Add `'safe.js'` to `SHELL` (line 8), after `'version.js'`.

`run_web_tests.py` `static_checks` requires every file the page loads to be cached.

### S0c `src/qa/web/run_web_tests.py`
Add `'t_safe', 't_faults'` to the module-test tuple (line 124), under a `# 7.1 part R` comment.

## P1: fix the boot chain (an unhandled rejection on every start with a broken session)

### B1 `web/app.js:3340`
```js
// before
setTimeout(() => loadTg().then((TG) => TG.resume(), () => {}), 1500);
// after
setTimeout(() => loadTg().then((TG) => TG.resume()).catch((e) => { if (self.TNSafe) TNSafe.report(e, 'tg.resume'); }), 1500);
```
If 7.0.2 moved this onto `TG.line`, keep its call and only add the `.catch`.

## P1: crash-loop guard and safe mode (`app.js` boot block, about lines 3308-3340)

### B2
At the top of `app.js`, near the other consts:
```js
const SAFE = !!(self.TNSafe && TNSafe.safe());
```

**When `SAFE` is true:**
- Build `cfg` from the defaults only. Do not read or delete stored values.
- Skip all of these:
  - the background preloads (3313-3327);
  - `TG.resume`;
  - the pending sign-in jump;
  - `swSetup()`;
  - every `TN.every` job registered with `{bg: true}`.
- Show a banner through the existing `state()` helper:
  - text: `T('res_safe_on')`;
  - one button, `T('res_safe_off')`, which runs `TNSafe.leaveSafe(); location.reload();`.

**Mark a good boot.** After the first `route()` has drawn without a `failPage`:
```js
setTimeout(() => { if (self.TNSafe) TNSafe.booted(); }, 8000);
```
If 7.0.2 emits `TN.net.firstPaint()`, call `booted` 8 s after it.

**Why:** a broken stored value or a background job that throws at boot made the app unusable until the cache was cleared. Now:
1. the second bad boot in a row opens the next start in safe mode;
2. a new version always resets the count;
3. if `app.js` itself dies before it exports `TN`, `safe.js` reloads once into safe mode (`tn_safe_try` guard);
4. after that, the `#oldbrowser` panel from `version.js` shows.

### S1 `web/i18n.js`
Append one `add({...})` block before `})(self);`. Copy the keys from `TNSafe.TEXT` in `web/safe.js`:

| Key | Use |
|---|---|
| `res_safe_on` | safe-mode banner text |
| `res_safe_off` | button that leaves safe mode |
| `res_updated` | new version, reloading |
| `res_reconnect` | stream reconnecting |
| `res_page_fail` | page did not load |
| `res_retry` | Retry button |

All six keys exist in he, en and ru, and `t_texts.js` checks that.

If the integrator prefers the existing keys, `res_page_fail` and `res_retry` can be dropped in favour of `core_load_fail` and `core_retry`.

### X1 privacy: keep the log out of transfers and backups

`web/transfer.js:356` `lsKeys` exports every `tn_*` key, so `tn_errlog` and `tn_boot` would travel to another device.

```js
// before
if (/^(bn_|tn_)/.test(k)) out.push(k);
// after
if (/^(bn_|tn_)/.test(k) && !/^tn_(errlog|boot)$/.test(k)) out.push(k);
```

Check `web/backup.js` for the same `tn_` pattern. As of 7.0.1 it has none, and it must stay that way.

## P1: page boundary and module self-heal (`app.js` `route` module branch, `loadModule` 2583, `failPage` 2609)

### B3

**1. The module never registered.** After `loadModule(name)` resolves, `PAGES[p].stub` may still be true: the module loaded but threw, or a newer deploy failed to register.
- Do not render `stubPage()`, which shows the misleading "Coming soon".
- Instead:
  ```js
  delete modState[name];   // so Retry fetches the script again
  failPage(p, Object.assign(new Error('module'), {code: 'module'}));
  staleCheck();
  ```

**2. Wrap every page render in `TNSafe.boundary`:**
```js
const render = self.TNSafe ? TNSafe.boundary(PAGES[p].render, {
  name: p, timeout: 25000,
  empty: (v) => !v.querySelector('.state') && !v.querySelector(':scope > :not(.pagehead):not(.skelgrid)'),
  onFail: (v, e) => { if (seq === routeSeq) failPage(p, e); }
}) : PAGES[p].render;
```
- This also implements the route watchdog: after 25 s, if only the skeleton is showing, the page shows the error card.
- A slow page that already shows content is never replaced.
- Check the hub, Telegram and search streaming pages in the browser.

**3. `staleCheck()`.** Move the `version.js?u=` fetch at about line 2665 into a function:
- fetch through `TN.net` (prio `bg`, timeout 5 s), or `fetchT`;
- then:
  ```js
  const d = TNSafe.staleDecision(WEB_VERSION, latest, mediaPlaying(), sessionStorage);
  if (d === 'reload') { toast(T('res_updated')); TNSafe.reloadOnce('stale:' + latest); }
  if (d === 'wait') { pendingStale = latest; }   // re-checked on the next route()
  ```
- `mediaPlaying()` is true when any `video` or `audio` element has `!paused`.

**4. Wire `staleCheck` to the capture.** A captured error from a module loaded in the last 3 s should also run `staleCheck`:
```js
TNSafe.onCapture((e) => { if (e.k !== 'guard' && e.k !== 'report' && recentModule(e.f)) staleCheck(); });
```

## P2: mixed versions after a deploy (`swSetup`, `app.js:3305`)

### B4 `controllerchange` with `!swAsked`
- Today the tab keeps running stale code and lazy-loads new modules into it.
- **Fix:** set `tabStale = true`. Then in `loadModule`, for a module that is not loaded yet:
  ```js
  if (tabStale) { const d = TNSafe.staleDecision(WEB_VERSION, 'sw', mediaPlaying(), sessionStorage); if (d === 'reload') return TNSafe.reloadOnce('sw'); }
  ```
- It never reloads during playback.
- `t_faults.js` F9 covers the decision.

## P2: storage quota (`shell_core.js` `makeSafeStore` line 40, `app.js` 219-229)

### B5
Before falling back to memory plus the `core_store_full` notice:
1. call `TNSafe.repairStorage({need: key.length + value.length, want: 512 * 1024})`;
2. retry the write once.

A successful eviction is silent. If 7.0.2's `TN.kv.set` already evicts in `evictPrio` order, add `tn_aisubs:` and `tn_subsai:` to that order instead, and skip this.

At boot, outside safe mode, run `TNSafe.repairStorage()` once from `requestIdleCallback`. It removes half-written cache JSON (`t_faults.js` F4).

## P2: media mid-play watchdog (live sheet `app.js:1310`, radio `1321-1353`, `iptv.js:589`)

### B6 `TN.mediaWatch(el, o) -> stop()`
Export it from `app.js` on `TN`, using `TNSafe.stallStep`.

```js
TN.mediaWatch = function (el, o) {
  const st = {}; let online = false;
  const on = () => { online = true; };
  addEventListener('online', on);
  const tick = () => {
    if (!el.isConnected) return stop();
    const r = TNSafe.stallStep(st, {t: Date.now(), time: el.currentTime, paused: el.paused, seeking: el.seeking, hidden: document.hidden, online}, o);
    online = false;
    const h = o.hls && o.hls();
    if (r.a === 'nudge') { if (h) h.startLoad(-1); else if (o.live && el.seekable.length) el.currentTime = el.seekable.end(el.seekable.length - 1) - 3; else el.currentTime += 0.1; }
    if (r.a === 'reload') { if (st.reloads === 2) toast(T('res_reconnect')); if (o.reload) o.reload(); else if (h) h.recoverMediaError(); else { const at = el.currentTime; el.load(); el.currentTime = at; el.play().catch(() => {}); } }
    if (r.a === 'dead') { stop(); o.onDead && o.onDead('stall'); }
  };
  const id = TN.every ? TN.every(tick, o.period || 2000, {whilePlaying: true}) : setInterval(tick, o.period || 2000);
  function stop() { removeEventListener('online', on); if (TN.every && id && id.stop) id.stop(); else clearInterval(id); }
  return stop;
};
```

**Users:**

| Player | Location | Options | When to stop |
|---|---|---|---|
| Live sheet | `app.js` | `onDead: next` (1277) | on close and in `start()` |
| Radio | `app.js` | `live: true`, `reload: () => { audio.src = url; audio.play().catch(() => {}); }`, `onDead: radioState` | — |
| IPTV | `iptv.js`, after `ok()` | `const stopW = TN.mediaWatch && TN.mediaWatch(mine, {hls: () => hls, live: true, onDead: failed});` | call `stopW` in the source switch and in the sheet cleanup |

For radio, `radioState` shows the existing `core_radio_fail`.

**`player.js` `watch()`, post-first-frame branch only:**
- at 8 s without the clock moving, nudge first: `s.hls ? s.hls.startLoad(at) : v.currentTime = at + 0.1`;
- keep the existing 25 s reload and fail/autoAlt.

`t_safe.js` and `t_faults.js` F10 test the ladder.

## P2: bare fetches that can hang for ever

### N1
Route each of these through `TN.net.fetch` (7.0.2) with a timeout. Where `TN.net` is not yet used, wrap the call in `TNSafe.guard(fn, {timeout, signal: true, fallback})`.

| Place | Timeout | Fallback |
|---|---|---|
| `tg.js:429/442/445` link mailbox | 10 s | **plus `linkBusy = false` in a `finally`**. Today one hang stops link sign-in for the whole session. |
| `sources.js:1178` `iaFile` | 15 s | `null` |
| `services.js:274-288` key checks | 15 s | the existing `safe()` maps it to `sv_net` |
| `ai.js:486` translate | 12 s per line | linked with the caller's signal |
| `ai.js` `loadModels` / `loadPrompts` | 8 s | the built-in lists |
| `helper.js:104` `direct()` | 15 s | — |
| `helper.js:135` `ping` | 6 s | existing `withTimeout` |
| `status.js:126/140/165` | 10 s latency, 10 s per upload, 15 s per download | that phase ends; the test goes on |
| `subs.js:110` | `opts.timeout \|\| 20000` | — |

Never use `AbortSignal.timeout`: old TV engines do not have it.

## P3: IndexedDB that can hang or leak a connection

### I1
Use `TNSafe.openIdb` instead of a hand-written `indexedDB.open`:

| Place | What it fixes |
|---|---|
| `aicache.js:33` `db()` | a late `onsuccess` after `onblocked` leaks a connection that blocks upgrades; there is no `onversionchange` |
| `tmlib.js:212` `openDb()` | the same |
| `transfer.js:508` `undoDb()` | no `onblocked`, so the promise can hang for ever |

```js
const db = await TNSafe.openIdb(self.indexedDB, NAME, VER, {timeout: 4000, upgrade: (d) => {/* existing onupgradeneeded body */}, onClose: () => { dbP = null; }});
if (!db) /* existing memory fallback / "no undo" path */;
```

Rules:
- Never delete user or transfer databases.
- Only `aicache` may `deleteDatabase`, and only on `VersionError`.
- `t_faults.js` F8 covers blocked, never answers, late success and versionchange.

## P2: Kodi service (Python 3.8; `supervisor.py` is new and imports no `xbmc`)

### K1 `service.py` `main()` tail loop (2021-2032)
**Highest Kodi risk.** One exception there ends `main()`, and with it the Player callbacks (history, AI) for the whole session.

```python
from resources.lib import supervisor as _sup
_once = _sup.OnceLog(lambda m, lvl=None: log(m, xbmc.LOGWARNING))
_hours = lambda: _sup.setting_num(ADDON.getSetting, 'iptv_refresh_h', 12, 1, 168)
st = {'last': time.time() - _hours() * 3600 + first_in}

def _iptv_tick():
    hours = _hours()
    from resources.lib import iptv as _iptv
    if time.time() - st['last'] > hours * 3600 and _iptv.all_m3u(_iptv.sources()):
        st['last'] = time.time()
        threading.Thread(target=iptv_job, daemon=True).start()
    due_in = hours * 3600 - (time.time() - st['last'])
    return due_in + 0.5 if 0 < due_in < 30 else 30

_sup.loop(mon, _iptv_tick, name='iptv', on_error_wait=60, log=_once)
```

Also replace `hours0 = int(ADDON.getSetting('iptv_refresh_h') or 12)` at line 2018 with `_hours()`. That line raises on a value like `'x'` or `'12.0'`.

### K2 `service.py:1613` `later(delay, job)`
Wrap `job()` in try/except and log it, or replace the body with `_sup.later(monitor(), delay, job, name=getattr(job, '__name__', 'job'), log=_once)`.

### K3 `service.py:941` `c.sock.settimeout(30)` in `_post_wait`
Change it to `10`.

### K4 optional
Long-running service threads (clipboard watch, autosync, livebar, slowwatch) can be started with:
```python
sup = _sup.Supervisor(monitor(), log=_once)
sup.add('autosync', lambda beat: autosync_loop(beat))
```
- A failure restarts the thread after 5 s, 15 s, 45 s, 120 s and 300 s, at most 5 times an hour.
- `sup.stale(600)` lists workers that stopped beating, for the Diagnostics page.
- Only do this for loops that already end on `abortRequested()`.

### K5
Add `python src/qa/t_supervisor.py` to the HANDOFF unit-test list.

## P3: outside this layer, listed for completeness (audit, still open)

- **Worker** (`worker/index.js`):
  - proxy timeout with `AbortController` cleared once the headers arrive, so streamed Range bodies are not cut; returns 504 `upstream_timeout`;
  - `xferBackend` try/catch returns 503 `xfer_busy`;
  - top-level `handle(...).catch` returns 500 with CORS.
  - Deploy with wrangler (owner).
- **Android** `MainActivity.java`: add `onRenderProcessGone`, which recreates the WebView and reloads the URL. Ships with the next APK.

## Fault matrix (`t_faults.js`) and the expected silent outcome

| # | Fault | Outcome | Hook needed in the app |
|---|---|---|---|
| F1 | Offline fetch | fallback, no safe-mode count | N1 |
| F2 | Hung fetch | fallback in time, request aborted | N1 |
| F3 | Quota full | largest AI cache evicted, write succeeds, `bn_*` kept | B5 |
| F4 | Corrupt storage | cache JSON removed, corrupt `bn_*` only reported | B5 |
| F5 | Throwing module | error card with Retry | B3 |
| F6 | Unhandled rejection / timer throw | logged, page untouched | S0 |
| F7 | `app.js` crash at boot | one reload into safe mode, never a loop; a new version starts normally | S0, B2 |
| F8 | IndexedDB blocked / no answer / late / versionchange | null in time, no leak | I1 |
| F9 | SW mixed versions | waits during playback, one reload per version | B3, B4 |
| F10 | Live/radio stall | nudge 8 s, reload 16 s and 24 s, next source 30 s; online reloads at once | B6 |
| F11 | Error storm | at most 20 log writes a minute | none |
| F12 | Secrets in errors | sanitised | none |
| F13 | Storage full for the log | in-memory log | none |

## Browser checks still to do after wiring (not run here)

1. Run `Promise.reject(new Error('x'))` and `setTimeout(() => { throw new Error('y') })` in the console. Expect two entries in `tn_errlog` and the page untouched.
2. Set `localStorage.tn_boot = '{"v":"<ver>","bad":2,"safe":true}'` and reload. Expect the banner; "Normal start" clears it.
3. Block `hub.js` in DevTools and open Search. Expect the error card, not "Coming soon"; Retry works after unblocking.
4. Set the network offline for 20 s during live, radio and IPTV playback. Playback resumes without a click.
5. Run the checks at 1920x1080 with `?lite=1`, and at 375x812.

For Kodi, use only `qa_live.ps1` / `deploy_local.py`.
