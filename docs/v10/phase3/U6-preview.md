# U6 - preview infrastructure: storage namespace + isolation test

Step U6 of `docs/v10/PLAN.md` (row U6, decision D4), the infrastructure part only (no visible "preview" mark, no
publish, no version bump - those belong to the interface agents and to the push of U6).

## The problem
The preview is served at `/TeleNova/web-v10/`, the same origin as the live app (`/TeleNova/web/`). One origin shares
`localStorage`, `sessionStorage` (per tab), IndexedDB, Cache Storage, BroadcastChannel and Web Locks. An unchanged copy
of `web/` would read the live Telegram session and overwrite live `bn_` / `tn_` keys. The control run of the isolation
test (below, shim switched off) shows exactly that: the copy read `bn_tg_session`, overwrote `bn_iso_marker`, and its
service worker deleted a live cache on `activate` (`sw.js:68` deletes every cache that is not its own).

## The solution: a build step, live files untouched
`python src/tools/preview_build.py --out <folder>/web-v10` copies `web/` and changes only the copy:

| output file | change |
|---|---|
| `preview_ns.js` (new) | the namespace shim (below) |
| `index.html`, `gdrive_cb.html`, `tests/*.html` | `<script src="[../]preview_ns.js"></script>` inserted before the first `<script` (plain, not `defer`, so it runs before `theme.js`, the first script that reads storage) |
| `sw.js` | `importScripts('preview_ns.js');` before `importScripts('version.js')`, and `'preview_ns.js'` added to the precached `SHELL` (an offline start can never run the app without the shim) |
| `manifest.webmanifest` | checked: `id`, `start_url`, `scope` must be `"./"` (folder-relative, so they resolve to `/TeleNova/web-v10/`); anything else is rewritten to `"./"`. Today they already are, so the file is copied unchanged |

The live `web/` is hashed before and after; the build fails if anything there changed. It refuses an output folder
inside `web/` and refuses to replace a folder that is not an earlier preview build.

### The shim (`preview_ns.js`)
Namespace = `pv:` + the folder the shim file is served from + `:` - `pv:web-v10:` for `/TeleNova/web-v10/` (it never
starts with `bn_` / `tn_`). It works on the storage APIs, not on the name literals, so names built at run time
(`'bn_' + k`, `'bn-web-' + WEB_VERSION`, `TNSafe.openIdb(idb, name)`, GramJS `GramJs:apiCache`, store2 areas) are
covered too. That is why no literal in the app files is rewritten, and why no web file needs a change for the names.

| API | in the preview |
|---|---|
| `localStorage`, `sessionStorage` | a Proxy facade: every key gets the prefix; `key(i)`, `length`, `Object.keys`, `in`, property get / set / delete, `clear()` see and touch own keys only; `instanceof Storage` stays true |
| IndexedDB | `open`, `deleteDatabase` prefix the name; `databases()` lists own databases unprefixed; `IDBDatabase.name` reads unprefixed |
| Cache Storage (page and service worker) | `open`, `has`, `delete` prefix; `keys()` lists own caches unprefixed (so `sw.js:68` in the preview deletes only preview caches); `match()` without `cacheName` searches own caches only |
| BroadcastChannel | the constructor prefixes the channel name (`bn-tg`, `tn-xfer...`, `tn-theme-change`); `.name` reads unprefixed |
| Web Locks | `navigator.locks.request` prefixes (`bn-tg`); `query()` shows own locks unprefixed |
| service worker | registered by the app as `sw.js` relative to the page: script `/TeleNova/web-v10/sw.js`, scope `/TeleNova/web-v10/`, which does not overlap `/TeleNova/web/`. Its caches are `pv:web-v10:bn-web-<ver>` and `pv:web-v10:bn-vendor-1` |

Result: the preview starts empty (logged out, no Telegram session, default settings) and never writes a key of the
live app. Nothing copies the live Telegram session into the preview: the preview cannot even see it. (The optional
one-way "copy my settings" of the plan, part 2, is not built here; if it is built later it must skip `bn_tg_session`,
`bn_tg_pending`, `tn_tg_pending`, `bn_tg_api`, `bn_tg_link`, `bn_tg_flood`.)

Not covered by the shim, by design: `navigator.storage.estimate()` (read-only, origin-wide total shown in Status),
`navigator.storage.persist()` (origin-wide flag, harmless), window names (`window.open(.., 'tn_gdrive')` - not
storage). Not used anywhere in `web/` (checked by grep): cookies, OPFS (`getDirectory`), `SharedWorker`,
`getRegistrations()`. Workers that the vendored player starts from blob URLs use no storage (their `caches` matches are
`this.caches` arrays, see the inventory).

## Tests
- `python src/qa/t_preview_build.py` - 9 unit tests: live `web/` byte-identical; only `index.html`, `gdrive_cb.html`,
  `sw.js` (+ nested test pages) differ and only `preview_ns.js` is added; shim is the first, non-deferred script of every
  page and the first import + precached in `sw.js` (the rest of `sw.js` identical); manifest folder-relative; bad output
  folders refused; inventory finds the known points; inventory complete against an independent plain scan; the shim run
  in Node against fake Storage / IDBFactory / CacheStorage / BroadcastChannel / LockManager objects.
- `node src/qa/web/t_preview_isolation.js` - one headless Chrome / Edge (fresh profile in `.preview_out/iso/`), one
  local origin `http://127.0.0.1:83xx` (first free port of 8350-8399; DevTools on the next free one) serving
  `/TeleNova/web/` = the live `web/` (read-only) and `/TeleNova/web-v10/` = the build. 28 checks:
  1. live data is seeded (incl. a FAKE `bn_tg_session` value, a sessionStorage key, an IndexedDB record, a cache),
     the live app boots, raw snapshot S1 (taken from a third page with no app and no shim);
  2. the preview boots and is used - localStorage (methods and property access, delete, clear), sessionStorage, an
     IndexedDB of the SAME name as the live one, delete of a database, a cache of the same name, its own service worker
     (registered, active, scope = preview folder, precache under `pv:web-v10:bn-web-<ver>`), a BroadcastChannel message
     and the `bn-tg` lock checked from a second tab, four routes; it sees none of the live data, its view never shows a
     `pv:` name; raw snapshot S2: the live part (all non-`pv:web-v10:` keys, values, databases, the live record, cache
     names and their URLs) identical to S1;
  3. reverse: the live app boots and is used again; S3: the preview part identical to S2; the preview reads its own
     values back; no page error in the preview that the live app does not have too.
  `TN_PV_CONTROL=1` empties the shim (a plain copy): 13 of 28 checks fail - proof that the test sees a leak.

## How the inventory below was made and checked for completeness
`python src/tools/preview_build.py --inventory` scans every `.js` / `.html` of `web/` for the storage APIs
(`localStorage`, `sessionStorage`, `indexedDB` / `openIdb(`, `caches.*`, `BroadcastChannel`, `navigator.locks`,
`serviceWorker.register`, the `CACHE` constants, `document.cookie`) and lists every `bn_` / `tn_` / `telenova` /
`GramJs:` name literal. Completeness: (a) the unit test re-scans with an independent plain regex and requires every
file it hits to be in the inventory; (b) a manual grep for `indexedDB|caches.|BroadcastChannel|sessionStorage|
navigator.storage|serviceWorker|document.cookie|openDatabase|createObjectStore|getDirectory|SharedWorker|locks` over
`web/` found nothing outside the list; (c) the shim does not depend on the list: it namespaces the API itself, so a
name the list missed is still isolated - the isolation test proves that end to end (the preview app's own keys appear
only under `pv:web-v10:`). The same scan of branch `v10`'s `web/` (read-only `git archive`, built and checked as well)
adds `bn_ui_v10` (`app.js`, `theme.js`), `bn_v10_look` (`theme.js`), `telenova-perf.json` (a download name) - all
handled by the shim with no change.

### Names built at run time (a literal rewrite could not catch these; the shim does)
| file:line | builder | storage |
|---|---|---|
| `store.js:391` | `full(k)`: `'bn_' + k` for any `TN.kv` key | localStorage (via the storage object app.js passes in) |
| `store.js:26-28` | `'bn_' + ...` user / ACL / data keys | localStorage |
| `app.js:241-256` | `'bn_' + name` | localStorage |
| `websync.js:88` | `'bn_' + ...` synced keys | localStorage |
| `users_ui.js:243` | `'bn_data_' + uid` | localStorage (via the sync doc) |
| `safe.js:12,229` | `RELOAD_PREFIX + version` (`tn_reload:<ver>`) | sessionStorage |
| `sleep.js:23,882,883,1619` | `LS + name` (`tnsleep_...`) | localStorage |
| `aicache.js:61`, `aisubs.js:249`, `subs.js:575` | `'tn_aisubs:' + id`, `'tn_subsai:' + id` | localStorage / IndexedDB keys |
| `tmlib.js:199`, `tgsearch.js:238` | `const DB = 'tn_tmlib'` / `'tn_tgsearch'` passed to `indexedDB.open(DB)` | IndexedDB |
| `transfer.js:346` | `indexedDB.open(name)` with a name from a list | IndexedDB |
| `devcheck.js:112` | `TNSafe.openIdb(E.idb, name, ...)` | IndexedDB |
| `sw.js:7` / `version.js:3` | `'bn-web-' + WEB_VERSION` | Cache Storage |
| vendor `gramjs-2.26.21.min.js` | `GramJs:apiCache`, store2 areas (`localStorage.key(i)` loops) | localStorage |
Not storage (listed by the scan, no action): `tg.js:459-461` `bn-link-*:` are hash inputs; `backup.js:272`
`bn_backup_web_*.zip`, `telenova-*.json/csv` are download file names; `gdrive.js:143` `'tn_gdrive'` is a window name.

## Requests to the owners of other files (shared_requests)
1. `web/sw.js:68` (live) - `activate` deletes every cache that is not its own, so a live service-worker update wipes the
   preview's offline caches (not a live-data risk; the preview re-downloads, but its offline start breaks until its own
   SW reinstalls). Smallest change: `ks.filter((k) => k !== CACHE && k !== VENDOR_CACHE && k.indexOf('pv:') !== 0)`.
2. `web/app.js:2998` `clearCaches()` (live) - "clear cache" deletes the preview's caches too. Smallest change:
   `for (const k of await caches.keys()) if (k.indexOf('pv:') !== 0) await caches.delete(k);`. (In the preview the shim
   already limits it to the preview's own caches.)
3. V10 flag (`theme.js` on branch v10, `bn_ui_v10`): the preview starts with its own empty storage, so the flag is OFF
   in the preview unless the address carries `?ui=v10`. If the preview should show the new shell by default, the
   smallest change is in `theme.js` flag read: treat `window.__TN_NS__` (set only by the preview shim) as "flag on".
   Decision for the interface agents / the U6 push.
4. `.preview_out/` (build output and test profiles) should be listed in a `.gitignore`; this track does not own one.

## Storage inventory of web/ (worktree, 9.4.9 base) - file:line
| file:line | API | names on the line | code |
|---|---|---|---|
| `aicache.js:6` | localStorage | `tn_aisubs:` | // The legacy entries localStorage "tn_aisubs:<lang>:<key>" (aisubs.js) are read ONCE into the new store at q 1 (then |
| `aicache.js:25` | indexedDB | - | const idb = G.indexedDB; |
| `aicache.js:56` | localStorage | - | const ls = () => { try { return G.localStorage \|\| null; } catch (e) { return null; } }; |
| `aictx.js:4` | localStorage | - | // series (localStorage "ai_gloss:<key>", so a series keeps its spelling between episodes); block() is the |
| `aictx.js:27` | localStorage | - | get(k) { try { return JSON.parse(G.localStorage.getItem(k) \|\| 'null'); } catch (e) { return null; } }, |
| `aictx.js:28` | localStorage | - | set(k, v) { try { G.localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode / full */ } }, |
| `aikeys.js:23` | localStorage | `tn_ai_park` | // stays on this device (raw localStorage 'tn_ai_park', not a TN setting, so it never enters sync). |
| `aikeys.js:115` | localStorage | `tn_ai_park` | get() { try { return JSON.parse(localStorage.getItem('tn_ai_park') \|\| '{}'); } catch (e) { return {}; } }, |
| `aikeys.js:116` | localStorage | `tn_ai_park` | set(o) { try { localStorage.setItem('tn_ai_park', JSON.stringify(o)); } catch (e) {} }, |
| `aio.js:86` | sessionStorage | `bn_tg_auto` | if (got.autoTg) { try { sessionStorage.setItem('bn_tg_auto', '1'); } catch (e) { /* asked by hand */ } } |
| `aio.js:115` | sessionStorage | `bn_tg_auto` | if (sessionStorage.getItem('bn_tg_auto')) { msg.textContent += ' ' + t('aio_tg'); setTimeout(() => TN.go('#/tglogin'), 2500); } |
| `aisubs.js:251` | localStorage | - | const save = () => { clearTimeout(t); t = setTimeout(() => { try { localStorage.setItem(id, JSON.stringify({cues: data.cues.slice(-4000), ranges: data.ranges.sl |
| `aisubs.js:252` | localStorage | - | try { const got = JSON.parse(localStorage.getItem(id) \|\| 'null'); if (got && Array.isArray(got.cues)) data = got; } catch (e) { /* none */ } |
| `aiusage.js:3` | localStorage | - | // browser (localStorage "ai_usage:YYYY-MM"). ai.js calls add() after every answer; services.js shows summary(). |
| `aiusage.js:18` | localStorage | - | try { const v = G.localStorage && G.localStorage.getItem(k); if (v) return JSON.parse(v); } catch (e) { /* blocked storage */ } |
| `aiusage.js:21` | localStorage | - | const write = (k, v) => { mem[k] = v; try { if (G.localStorage) G.localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* blocked */ } }; |
| `app.js:240` | localStorage | - | const safeStore = SC.makeSafeStore(() => localStorage, storeFull); |
| `app.js:250` | localStorage | `bn_` | try { localStorage.setItem('bn_' + k, s); } catch (e) { |
| `app.js:272` | localStorage | `bn_lang` | try { const old = localStorage.getItem('bn_lang'); if (old && !get('cfg', null)) cfg.lang = old; } catch (e) {} |
| `app.js:330` | sessionStorage | - | const SD = window.SyncDoc, WS = window.WebSync.make(SD), store = window.Store.make(safeStore, SD, {session: (() => { try { return window.sessionStorage; } catch |
| `app.js:1536` | localStorage | `bn_lite` | function litePref() { try { return localStorage.getItem('bn_lite') \|\| 'auto'; } catch (e) { return 'auto'; } } |
| `app.js:1537` | localStorage | `bn_lite` | function setLite(v) { try { if (v === 'auto') localStorage.removeItem('bn_lite'); else localStorage.setItem('bn_lite', v); } catch (e) {} applyCfg(); } |
| `app.js:1594` | localStorage | `tnsleep_marks` | try { return (window.TNSleep && TNSleep.marks ? TNSleep.marks() : (JSON.parse(localStorage.getItem('tnsleep_marks') \|\| 'null') \|\| {}).m) \|\| {}; } catch (e) { re |
| `app.js:2379` | sessionStorage | `bn_setup` | try { sessionStorage.setItem('bn_setup', m[1]); } catch (e) { return false; } |
| `app.js:2998` | Cache Storage | - | try { for (const k of await caches.keys()) await caches.delete(k); } catch (e) {} |
| `app.js:3151` | localStorage | - | const kv = St && typeof St.makeKv === 'function' ? St.makeKv(localStorage) : null; |
| `app.js:3171` | localStorage | `bn_cfg` | else { try { localStorage.setItem('bn_cfg', text); } catch (e) { const q = new Error('QUOTA'); q.code = 'QUOTA'; throw q; } } |
| `app.js:3729` | service worker | - | navigator.serviceWorker.register('sw.js').then((reg) => { |
| `app.js:3789` | localStorage | `tn_tg_pending` | const p = JSON.parse(localStorage.getItem('tn_tg_pending') \|\| 'null'); |
| `backup.js:396` | sessionStorage | `bn_setup` | const pendingSetup = () => { try { return sessionStorage.getItem('bn_setup') \|\| ''; } catch (e) { return ''; } }; |
| `backup.js:397` | sessionStorage | `bn_setup` | const dropSetup = () => { try { sessionStorage.removeItem('bn_setup'); } catch (e) { /* no storage */ } }; |
| `backup.js:419` | sessionStorage | `bn_tg_auto` | if (got.autoTg) { try { sessionStorage.setItem('bn_tg_auto', '1'); } catch (e) { /* asked by hand below */ } } |
| `backup.js:527` | sessionStorage | `bn_tg_auto` | if (got.autoTg) { try { sessionStorage.setItem('bn_tg_auto', '1'); } catch (e) { /* asked by hand below */ } } |
| `devcheck.js:7` | localStorage | - | //   storage   localStorage write test + size, IndexedDB write test, the browser's quota |
| `devcheck.js:65` | localStorage | - | if ('ls' in o) E.ls = o.ls; else { try { E.ls = win.localStorage; } catch (e) { E.ls = null; } } |
| `devcheck.js:66` | indexedDB | - | if ('idb' in o) E.idb = o.idb; else { try { E.idb = win.indexedDB; } catch (e) { E.idb = null; } } |
| `devcheck.js:67` | Cache Storage | - | if ('caches' in o) E.caches = o.caches; else { try { E.caches = win.caches; } catch (e) { E.caches = null; } } |
| `devcheck.js:112` | indexedDB | - | return E.TNSafe.openIdb(E.idb, name, 1, {timeout: 4000, upgrade: (db) => { if (!db.objectStoreNames.contains('t')) db.createObjectStore('t'); }}); |
| `devcheck.js:170` | Cache Storage | - | try { const ks = E.caches && E.caches.keys ? await E.caches.keys() : []; const hit = ks.map((k) => /^bn-web-(.+)$/.exec(k)).filter(Boolean); cv = hit.length ? h |
| `faultlog.js:4` | localStorage | - | // What it keeps: a capped ring (200 entries / 64 KB of UTF-8, localStorage key FL_KEY) of |
| `faultlog.js:254` | localStorage | - | try { ls = root.localStorage; } catch (e) { ls = null; } |
| `gdrive.js:4` | sessionStorage | - | //   are blocked (TV browsers, some phones) - in this tab (gdrive_cb.html keeps the answer in sessionStorage and returns). |
| `gdrive.js:7` | localStorage, sessionStorage | - | //   The token lives in this tab's memory and sessionStorage only (never localStorage, never an address, never the |
| `gdrive.js:126` | sessionStorage | `tn_gd` | try { const s = JSON.parse(sessionStorage.getItem('tn_gd') \|\| 'null'); tok = s && s.token && s.until > Date.now() ? {token: String(s.token), until: Number(s.unt |
| `gdrive.js:133` | sessionStorage | `tn_gd` | try { sessionStorage.setItem('tn_gd', JSON.stringify(tok)); } catch (x) {} |
| `gdrive.js:142` | sessionStorage | `tn_gd_state` | try { sessionStorage.setItem('tn_gd_state', state); } catch (e) {} |
| `gdrive.js:165` | sessionStorage | `tn_gd_state` | try { sessionStorage.setItem('tn_gd_state', state); } catch (e) { throw fail('storage', 'sessionStorage'); } |
| `gdrive.js:170` | sessionStorage | `tn_gd` | try { sessionStorage.removeItem('tn_gd'); } catch (e) {} |
| `gdrive.js:177` | sessionStorage | `tn_gd` | if (r.status === 401) { tok = null; try { sessionStorage.removeItem('tn_gd'); } catch (e) {} throw fail('expired', t('gd_expired')); } |
| `gdrive_cb.js:6` | sessionStorage | - | //                  sessionStorage, the token is kept there too (this tab only) and the tab returns to the app's Drive page |
| `gdrive_cb.js:33` | sessionStorage | `tn_gd_state` | try { want = sessionStorage.getItem('tn_gd_state') \|\| ''; sessionStorage.removeItem('tn_gd_state'); } catch (e) {} |
| `gdrive_cb.js:36` | sessionStorage | `tn_gd` | try { sessionStorage.setItem('tn_gd', JSON.stringify({token: msg.token, until: Date.now() + (msg.expires \|\| 3600) * 1000})); } catch (e) { ok = false; } |
| `introfp.js:100` | localStorage | - | // localStorage) and match the episode now playing against them -> skipintro.addSegments(). Works for every |
| `introstore.js:5` | localStorage | - | //   device's own localStorage; with self.TN_INTRO_STORE_URL (the worker route) it also reads / writes there. |
| `introstore.js:10` | localStorage | - | function readAll() { try { return JSON.parse(root.localStorage.getItem(LS) \|\| '{}') \|\| {}; } catch (e) { return {}; } } |
| `introstore.js:14` | localStorage | - | try { root.localStorage.setItem(LS, JSON.stringify(all)); } catch (e) { /* full / blocked */ } |
| `metaindex.js:401` | localStorage | - | function trGet(k) { try { return (JSON.parse(localStorage.getItem(TRK) \|\| '{}') \|\| {})[k] \|\| ''; } catch (e) { return ''; } } |
| `metaindex.js:402` | localStorage | - | function trPut(k, v) { try { const o = JSON.parse(localStorage.getItem(TRK) \|\| '{}') \|\| {}; o[k] = v; const ks = Object.keys(o); if (ks.length > 300) delete o[k |
| `mysources.js:966` | localStorage | - | // ---- the search index of self sources: IndexedDB (never localStorage), memory fallback |
| `mysources.js:970` | indexedDB | `tn_mysrc` | try { const r = indexedDB.open('tn_mysrc', 1); r.onupgradeneeded = () => r.result.createObjectStore('idx'); r.onsuccess = () => res(r.result); r.onerror = () => |
| `osk.js:35` | localStorage | - | get(k, d) { try { const v = root.localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, |
| `osk.js:36` | localStorage | - | set(k, v) { try { root.localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private window */ } }, |
| `perf.js:104` | localStorage | `bn_pl_perf` | try { if (root.TN && root.TN.get) return root.TN.get('pl_perf', []); return JSON.parse(root.localStorage.getItem('bn_pl_perf') \|\| '[]'); } catch (e) { return [] |
| `perf.js:107` | localStorage | `bn_pl_perf` | try { if (root.TN && root.TN.put) root.TN.put('pl_perf', list); else root.localStorage.setItem('bn_pl_perf', JSON.stringify(list)); } catch (e) { /* not kept */ |
| `player.js:2277` | localStorage | `tn_sleep_on` | try { if (G.TNSleep \|\| (TN.loadScript && G.localStorage && G.localStorage.getItem('tn_sleep_on') === '1')) (G.TNSleep ? Promise.resolve(G.TNSleep) : TN.loadScri |
| `rd.js:89` | localStorage | `tn_dev_rd` | // dev-only: a local mock RD (livecheck) via localStorage 'tn_dev_rd'; inert on any non-local origin |
| `rd.js:90` | localStorage | `tn_dev_rd` | const DEV_RD = (() => { try { const h = G.location && G.location.hostname; const v = (h === '127.0.0.1' \|\| h === 'localhost') && G.localStorage.getItem('tn_dev_ |
| `safe.js:9` | indexedDB | - | //   openIdb(), stallStep(), staleDecision(): pure helpers the integrator wires in (src/qa/web/safe/HOOKS.md) |
| `safe.js:117` | sessionStorage | - | // ss = sessionStorage. -> 'none' (same version / unknown) \| 'wait' (something is playing) \| 'reload' (once per version) |
| `safe.js:128` | indexedDB | - | function openIdb(idb, name, version, opt) { |
| `safe.js:222` | sessionStorage | - | if (!lsSet(ss, TRY_KEY, '1')) return false;            // no sessionStorage: a reload could loop forever |
| `safe.js:231` | sessionStorage | - | if (!lsSet(ss, k, '1')) return false;                  // no sessionStorage: never reload automatically |
| `safe.js:314` | localStorage | - | try { ls = root.localStorage; } catch (e) { /* blocked */ } |
| `safe.js:315` | sessionStorage | - | try { ss = root.sessionStorage; } catch (e) { /* blocked */ } |
| `searchui.js:135` | localStorage | - | try { const j = JSON.parse((G.localStorage && G.localStorage.getItem(MKEY)) \|\| '{}'); return typeof j[box] === 'string' ? j[box] : ''; } catch (e) { return '';  |
| `searchui.js:138` | localStorage | - | try { const j = JSON.parse((G.localStorage && G.localStorage.getItem(MKEY)) \|\| '{}'); j[box] = m; G.localStorage.setItem(MKEY, JSON.stringify(j)); } catch (e) { |
| `shell_core.js:39` | localStorage | - | // still asked the storage and returned the old value. getLs is a function: touching localStorage itself can throw. |
| `sleep.js:16` | localStorage | - | // Health data stays on this device (localStorage keys tnsleep_*, never TN.put, so never synced); opt-in with consent. |
| `sleep.js:804` | localStorage | - | // ---- marks ("fell asleep here"): localStorage tnsleep_marks. The stored format, for the marks sync (merge_sleep): |
| `sleep.js:882` | localStorage | - | function lsGet(k, d) { try { const v = root.localStorage.getItem(LS + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } } |
| `sleep.js:883` | localStorage | - | function lsPut(k, v) { try { root.localStorage.setItem(LS + k, JSON.stringify(v)); return true; } catch (e) { return false; } } |
| `sleep.js:935` | localStorage | `tn_sleep_on` | try { if (c.on && c.consent) root.localStorage.setItem('tn_sleep_on', '1'); else root.localStorage.removeItem('tn_sleep_on'); } catch (e) { /* private mode */ } |
| `sleep.js:1014` | localStorage | - | for (let i = 0; i < root.localStorage.length; i++) { const k = root.localStorage.key(i); if (k && k.indexOf(LS) === 0) ks.push(k); } |
| `sleep.js:1015` | localStorage | - | ks.forEach((k) => root.localStorage.removeItem(k)); |
| `sleep.js:1016` | localStorage | `tn_sleep_on` | root.localStorage.removeItem('tn_sleep_on'); |
| `sleep.js:1619` | localStorage | - | if (E.src && E.src.kind !== 'hub') r3.appendChild(btn(t('forget'), () => { const id = E.src.id; E.src.stop(); E.src = null; E.det = null; try { root.localStorag |
| `sleep.js:1895` | localStorage | - | try { for (let i = 0; i < root.localStorage.length; i++) { const k = root.localStorage.key(i); if (k && k.indexOf(LS) === 0) dump[k.slice(LS.length)] = lsGet(k. |
| `store.js:10` | sessionStorage | - | // SyncDoc.merge_acl), the unlock state of this device (memory + opt.session, a sessionStorage-like object; never synced) |
| `store.js:15` | localStorage | - | // Pure logic over a localStorage-like object: runs in the browser (window.Store) and in Node (tests: src/qa/web/t_store.js). |
| `store.js:378` | localStorage | - | // 7.0.2 (design_harmony 1D): TN.kv - one storage layer over a localStorage-like object. |
| `subs.js:349` | localStorage | - | // language (localStorage) and are never sent again. |
| `subs.js:577` | localStorage | - | try { cached = (opts.key && JSON.parse(localStorage.getItem(id) \|\| 'null')) \|\| {}; } catch (e) { cached = {}; } |
| `subs.js:579` | localStorage | - | const save = () => { if (!opts.key \|\| !core) return; clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(id, JSON.stringify(core.done));  |
| `sw.js:7` | service worker | `bn-web-` | const CACHE = 'bn-web-' + self.WEB_VERSION; |
| `sw.js:43` | service worker | `bn-vendor-1` | const VENDOR_CACHE = 'bn-vendor-1'; |
| `sw.js:50` | Cache Storage | - | return caches.open(VENDOR_CACHE).then((vc) => vc.match(req).then((hit) => { |
| `sw.js:53` | Cache Storage | - | return caches.match(req).then((old) => (old ? keep(old) : fetch(req).then(keep))); |
| `sw.js:58` | Cache Storage | - | e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, {cache: 'reload'}))).then(() => Promise.all(MODULES.map((m) => c.add(new Req |
| `sw.js:68` | Cache Storage | - | e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== VENDOR_CACHE).map((k) => caches.delete(k)))).then(() => self.clients.cl |
| `sw.js:200` | Cache Storage | - | const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {}); |
| `sw.js:204` | Cache Storage | - | const cached = () => caches.match(e.request, {ignoreSearch: true}).then((r) => r \|\| (nav ? caches.match('index.html') : undefined)); |
| `tg.js:14` | localStorage | - | // A pending sign-in the viewer asked to keep is also in localStorage under tn_tg_pending (outside the bn_* keys). |
| `tg.js:15` | localStorage | - | // What is kept in this browser (localStorage, keys bn_*): |
| `tg.js:20` | sessionStorage | - | // In sessionStorage (this tab only, gone when the tab closes): |
| `tg.js:53` | sessionStorage | - | // sessionStorage only. Called when a sign-in succeeds and when the login is wiped; storage that refuses must |
| `tg.js:58` | localStorage | - | // 6.5.1: when the viewer asked to stay connected, the pending sign-in (phone or QR) is also kept in localStorage |
| `tg.js:62` | localStorage, sessionStorage | - | const stores = () => [[() => root.sessionStorage, PEND_S], [() => root.localStorage, PEND_L]]; |
| `tg.js:66` | sessionStorage | - | try { root.sessionStorage.setItem(PEND_S, rec); } catch (e) { /* no storage */ } |
| `tg.js:67` | localStorage | - | if (p && p.keep) { try { root.localStorage.setItem(PEND_L, rec); } catch (e) { /* no storage */ } } |
| `tg.js:81` | sessionStorage | `bn_tg_flood` | try { if (until) sessionStorage.setItem('bn_tg_flood', String(Number(until) \|\| 0)); else sessionStorage.removeItem('bn_tg_flood'); } catch (e) { /* no storage * |
| `tg.js:177` | Web Locks | - | if (!root.navigator.locks) { releaseLock = () => {}; return Promise.resolve(true); } |
| `tg.js:179` | Web Locks | `bn-tg` | root.navigator.locks.request('bn-tg', {ifAvailable: true}, (l) => { |
| `tg.js:256` | BroadcastChannel | `bn-tg` | // A visible tab that finds the lock taken asks for it ('want' on BroadcastChannel 'bn-tg'); a hidden holder that |
| `tg.js:264` | BroadcastChannel | - | if (chan \|\| typeof root.BroadcastChannel !== 'function') return chan; |
| `tg.js:265` | BroadcastChannel | `bn-tg` | try { chan = new root.BroadcastChannel('bn-tg'); } catch (e) { chan = null; return null; } |
| `tglogin.js:300` | sessionStorage | `bn_tg_auto` | try { auto = sessionStorage.getItem('bn_tg_auto') \|\| ''; sessionStorage.removeItem('bn_tg_auto'); } catch (e) { auto = ''; } |
| `tgsearch.js:244` | indexedDB | - | const r = indexedDB.open(DB, 1); |
| `theme.js:9` | localStorage | `bn_theme_pack`, `bn_theme_v8` | Storage: localStorage 'bn_theme_pack' (JSON string, synced across devices - see twins), 'bn_theme_v8' (migration |
| `theme.js:265` | localStorage | - | function store() { try { return root.localStorage \|\| null; } catch (e) { return null; } } |
| `tmlib.js:208` | indexedDB | - | const r = indexedDB.open(DB, 1); |
| `tmlib.js:234` | indexedDB | - | db = typeof indexedDB !== 'undefined' ? await openDb() : null; |
| `transfer.js:344` | indexedDB | - | if (!root.indexedDB) return ok(null); |
| `transfer.js:346` | indexedDB | - | try { r = root.indexedDB.open(name); } catch (e) { return ok(null); } |
| `transfer.js:411` | localStorage | - | const ls = (env && env.ls) \|\| root.localStorage, me = (env && env.info) \|\| deviceInfo(); |
| `transfer.js:466` | localStorage | - | const ls = (env && env.ls) \|\| root.localStorage, me = (env && env.info) \|\| deviceInfo(), signedIn = env && 'tgOn' in env ? env.tgOn : tgOn(); |
| `transfer.js:577` | indexedDB | - | if (!root.indexedDB) return no(xerr('no_idb')); |
| `transfer.js:580` | indexedDB | `tn_xfer_undo` | return TNSafe.openIdb(root.indexedDB, 'tn_xfer_undo', 1, {timeout: 4000, upgrade: (d) => { if (!d.objectStoreNames.contains('snap')) d.createObjectStore('snap') |
| `transfer.js:584` | indexedDB | `tn_xfer_undo` | try { r = root.indexedDB.open('tn_xfer_undo', 1); } catch (e) { return no(xerr('no_idb')); } |
| `transfer.js:607` | localStorage | - | const ls = (env && env.ls) \|\| root.localStorage; |
| `transfer.js:923` | localStorage | `bn_xfer_manual` | try { st = JSON.parse(root.localStorage.getItem('bn_xfer_manual') \|\| '{}') \|\| st; } catch (e) { /* none */ } |
| `users_ui.js:92` | localStorage | - | // 7.1 (fix): the counter lives in localStorage (bn_pin_tries, a device key) so a reload does not reset it. This only |
| `users_ui.js:98` | localStorage | - | const x = JSON.parse(root.localStorage.getItem(TRIES_KEY) \|\| 'null'); |
| `users_ui.js:102` | localStorage | - | function triesSave() { try { root.localStorage.setItem(TRIES_KEY, JSON.stringify(tries)); } catch (e) { /* memory only */ } } |
| `websync.js:354` | localStorage | - | try { ls = root.localStorage; } catch (e) { /* no storage */ } |
| `vendor/gramjs-2.26.21.min.js:2158` | localStorage | - | (minified vendor code) |
| `vendor/gramjs-2.26.21.min.js:2164` | sessionStorage | - | (minified vendor code) |

| name literal | where |
|---|---|
| `bn-aio-v1` | `aio.js:14`, `aio.js:50` |
| `bn-link-channel:` | `tg.js:459` |
| `bn-link-key:` | `tg.js:460` |
| `bn-link-mac:` | `tg.js:461` |
| `bn-tg` | `tg.js:179`, `tg.js:256`, `tg.js:265` |
| `bn-vendor-1` | `sw.js:43` |
| `bn-web-` | `sw.js:7`, `version.js:3` |
| `bn_` | `app.js:241`, `app.js:250`, `app.js:253`, `app.js:256`, `store.js:26`, `store.js:27` (+9) |
| `bn_acl` | `transfer.js:524`, `users_ui.js:218`, `users_ui.js:220`, `users_ui.js:222` |
| `bn_backup.txt` | `backup.js:22` |
| `bn_backup_web_` | `backup.js:272` |
| `bn_cfg` | `app.js:3170`, `app.js:3171`, `transfer.js:414`, `transfer.js:418`, `transfer.js:508`, `transfer.js:531` (+1) |
| `bn_clip_hist` | `osk.js:47` |
| `bn_data_` | `users_ui.js:243` |
| `bn_favs` | `store.js:346`, `store.js:366`, `store.js:366` |
| `bn_favs_3x` | `store.js:366` |
| `bn_guide` | `app.js:2079` |
| `bn_kodi` | `app.js:2077` |
| `bn_kodi_how` | `app.js:2080` |
| `bn_lang` | `app.js:272` |
| `bn_lite` | `app.js:1536`, `app.js:1537`, `app.js:1537` |
| `bn_mi_tr` | `metaindex.js:400` |
| `bn_osk_lang` | `osk.js:38`, `osk.js:144` |
| `bn_osk_show` | `osk.js:217` |
| `bn_pin_tries` | `users_ui.js:94` |
| `bn_pl_perf` | `app.js:3155`, `perf.js:104`, `perf.js:107` |
| `bn_setup` | `app.js:2379`, `backup.js:396`, `backup.js:397` |
| `bn_sync_meta` | `store.js:20` |
| `bn_synced` | `app.js:2415` |
| `bn_tg_api` | `transfer.js:520` |
| `bn_tg_auto` | `aio.js:86`, `aio.js:115`, `backup.js:419`, `backup.js:527`, `tglogin.js:300`, `tglogin.js:300` |
| `bn_tg_flood` | `tg.js:81`, `tg.js:81` |
| `bn_tg_link` | `websync.js:181` |
| `bn_tg_pending` | `tg.js:61` |
| `bn_tg_session` | `devcheck.js:285` |
| `bn_theme_pack` | `theme.js:9`, `theme.js:13` |
| `bn_theme_pack_seeded` | `theme.js:13` |
| `bn_theme_v8` | `theme.js:9`, `theme.js:13` |
| `bn_txt` | `app.js:2075` |
| `bn_unlock` | `store.js:65`, `store.js:70`, `store.js:70` |
| `bn_user` | `transfer.js:521`, `users_ui.js:218`, `users_ui.js:220` |
| `bn_users` | `users_ui.js:218`, `users_ui.js:220`, `users_ui.js:221`, `users_ui.js:221` |
| `bn_win` | `app.js:2078` |
| `bn_xfer_manual` | `transfer.js:568`, `transfer.js:923` |
| `telenova-helper` | `helper.js:137` |
| `telenova-setup-v1:` | `sealed.js:145` |
| `telenova-sleep-v1` | `sleep.js:727`, `sleep.js:743` |
| `telenova-sleep.csv` | `sleep.js:1898` |
| `telenova-sleep.json` | `sleep.js:1896` |
| `telenova-web` | `backup.js:330` |
| `telenova_faultlog` | `faultlog.js:18` |
| `telenova_faults_` | `faultlog.js:319` |
| `telenova_web_` | `backup.js:693` |
| `tn-nplayer` | `nativeplay.js:14`, `nativeplay.js:147`, `nativeplay.js:156` |
| `tn-theme-change` | `theme.js:338` |
| `tn-theme-css` | `theme.js:309`, `theme.js:312` |
| `tn-theme-tokens` | `theme.js:5`, `theme.js:295`, `theme.js:296` |
| `tn-xfer` | `transfer.js:20`, `transfer.js:67`, `transfer.js:74`, `transfer.js:425`, `transfer.js:465` |
| `tn_ai` | `aicache.js:3`, `aicache.js:20`, `transfer.js:322` |
| `tn_ai_park` | `aikeys.js:23`, `aikeys.js:115`, `aikeys.js:116` |
| `tn_ais_mode` | `searchui.js:133` |
| `tn_aisubs:` | `aicache.js:6`, `aicache.js:61`, `aisubs.js:249`, `app.js:3155`, `safe.js:14` |
| `tn_boot` | `safe.js:12` |
| `tn_dev_rd` | `rd.js:89`, `rd.js:90` |
| `tn_devcheck_probe` | `devcheck.js:136` |
| `tn_errlog` | `safe.js:12` |
| `tn_gd` | `gdrive.js:126`, `gdrive.js:133`, `gdrive.js:170`, `gdrive.js:177`, `gdrive_cb.js:36`, `twins.js:100` |
| `tn_gd_state` | `gdrive.js:142`, `gdrive.js:165`, `gdrive_cb.js:33`, `gdrive_cb.js:33`, `twins.js:100` |
| `tn_gdrive` | `gdrive.js:143`, `gdrive.js:147`, `gdrive_cb.js:13`, `twins.js:100` |
| `tn_introstore` | `introstore.js:9` |
| `tn_mysrc` | `mysources.js:970` |
| `tn_reload:` | `safe.js:12` |
| `tn_safe_try` | `safe.js:12` |
| `tn_sleep_on` | `player.js:2277`, `sleep.js:935`, `sleep.js:935`, `sleep.js:1016` |
| `tn_stale_reload` | `safe.js:121`, `safe.js:122` |
| `tn_subsai:` | `aicache.js:7`, `safe.js:14`, `subs.js:575` |
| `tn_tg_pending` | `app.js:3789`, `tg.js:61` |
| `tn_tgsearch` | `tgsearch.js:238` |
| `tn_tmlib` | `tmlib.js:199`, `transfer.js:322` |
| `tn_xfer_undo` | `transfer.js:580`, `transfer.js:584` |
| `tnsleep_` | `sleep.js:23`, `websync.js:356` |
| `tnsleep_marks` | `app.js:1594`, `websync.js:370` |
| `tnsleep_sync` | `websync.js:369` |
