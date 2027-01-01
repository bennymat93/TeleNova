# TeleNova Web modules: the interface (WP-0)

Every package writes plain browser scripts (no build step, no ES `import`), one file per module, named exactly as
below, in `web/`. Each file is an IIFE with `'use strict'` that uses only the global `TN` object:

```js
'use strict';
(function (TN) {
  TN.i18n.add({he: {hub_x: '...'}, en: {hub_x: '...'}, ru: {hub_x: '...'}});
  TN.registerPage('hub', async (arg, ctx) => { TN.page('', TN.t('m_hub')); /* draw into TN.view() */ });
  TN.registerProvider('dailymotion', {kinds: ['search'], async search(q, opts) { return [/* results */]; }});
})(self.TN);
```

Rules
- Only WP-0 edits `app.js`, `index.html`, `style.css`, `i18n.js`, `version.js`. Only WP-3 edits `sw.js`. Need something here? Ask WP-0.
- A module is loaded on demand: the first time one of its pages is opened, when `TN.providers(kind)` asks for a kind it
  declares, or by `TN.load(name)`. Its dependencies are loaded by the module itself: `await TN.load('matcher')`.
- The table of module names, their pages and provider kinds is `MODULES` in `app.js` (copied below). A new page key or
  provider kind not listed there needs WP-0. A module file that does not exist yet leaves a "coming soon" page (or the
  page app.js already draws). Until a file exists, opening its page shows one 404 in the console; that is expected.
- `sw.js` already precaches every file name below (skipped while missing). Extra files (data JSON, images) are
  cached by the SW the first time they are fetched; nothing else is needed.
- Styles: modules use the existing classes (`panel`, `grid`, `card`, `btn`, `btn ghost`, `chips`, `hint`, `msg`, `hlist`,
  `hrow`, `links`, `settings`, `tag`) or set inline styles / inject one `<style>` with a class prefix of their name.
- Texts: every UI string in he / en / ru through `TN.i18n.add` + `TN.t`; keys prefixed with the module name. Hebrew is RTL:
  use `inset-inline-*`, `margin-inline-*`, `text-align:start`, `dir="auto"` on user text.
- TV / keyboard: use real `<button>`/`<a href>` elements; the arrows move focus automatically between them. Back / Escape
  closes the sheet, else `history.back()`.
- Never put a key, token, Telegram session or api hash in a URL query, a log, the console or a commit.
- External scripts: only `TN.loadScript(url, 'sha384-...')` with a pinned version on cdn.jsdelivr.net, or a vendored file.

## Shared API (`self.TN`, frozen)

| Member | What it does |
|---|---|
| `version` | the web version (from `version.js`) |
| `registerPage(key, render(arg, ctx), opts?)` | draws page `#/key/<arg>`. `arg` is the decoded rest of the hash; `ctx = {key, arg, rest[], view, keep, current()}` (`current()` is false once the viewer went elsewhere: check it after every await). May return a promise; a rejection shows "could not load / try again". Replaces a built-in or stub page. |
| `registerProvider(name, impl)` | `impl.kinds` (array) is one or more of `search`, `source`, `subs`, `service`. Shapes below. |
| `providers(kind)` → Promise<impl[]> | loads every module declaring that kind, returns the registered, enabled ones |
| `provider(name)` → Promise<impl\|null> | one provider/service by name (loads the module of that name if needed) |
| `providerOn(name)` / `setProviderOn(name, bool)` | the Library on/off switches (browser setting `providers_off`) |
| `load(moduleName)` → Promise | loads a module file once |
| `addTitleAction(fn(actsEl, {type:'movie'\|'tv', id, title, detail, poster}))` | called each time a title sheet opens; append buttons to `actsEl` |
| `addHistoryHandler(fn(entry, target) → bool)` | called first when a history row is chosen; return true when handled |
| `on(event, fn)` → off(), `emit(event, data)` | events: `route` (ctx), `provider` (impl), `providers`, `settings` (key), `clearcache` |
| `i18n.add(table)`, `t(key, ...args)` | texts; `%s` replaced in order. `t` also finds the older app.js texts |
| `lang()`, `rtl()` | `'he'\|'en'\|'ru'`, true for Hebrew |
| `get(k, d)`, `put(k, v)`, `drop(k)` | this browser's storage (`localStorage` `bn_<k>`, JSON, never throws). Not synced. |
| `store` | the active user's lists in the build's shapes (store.js): `history()`, `addHistory(e)`, `favs()`, `isFav/addFav/removeFav`, `searches()`, `addSearch`, `removeSearch`, `clearSearches`, `art/setArt`, users... |
| `SyncDoc`, `WebSync` | syncdoc.js / websync.js objects |
| `settings.get(k, d)`, `settings.set(k, v)` | this browser's settings (`cfg`): `lang`, `theme`, `live`, `radio`, `tmdb`, `device` (`auto`\|`tv`\|`phone`\|`desktop`, applied as a class on `<html>`), `helper` (Worker URL), `providers_off`, and any `<module>_<name>` key a module adds |
| `settings.synced()` | copy of the account's synced settings (TMDb key, gemini key, content_lang... as the build writes them) |
| `settings.helper()` | the optional Worker base URL (https only, no trailing slash) or `''` |
| `esc(s)`, `$(sel)`, `button(cls, text, onClick)`, `card(img, title, sub, onClick, shapeCls, badge)`, `section(title, count)` → grid el, `page(key, title)` (clears the view, back button + h1), `chips([[k, name]], on, go)`, `skeleton(n)`, `empty(gridEl, text?)` | UI building blocks, the same as the built-in pages |
| `modal(html)`, `closeModal()`, `favButton({kind, id, label, extra, img})`, `kodiOnly(title, text, fav?)` | the sheet |
| `cssUrl(u)`, `paint(el, u)`, `httpsOnly(u)` | safe pictures |
| `view()` | the `<main>` element |
| `loadScript(src, integrity?)` → Promise | adds a `<script>` |
| `go(hash)`, `route()`, `here()` → `{key, arg, rest}`, `params(arg)` → object, `link(key, params)` → `'#/key/...'` | router |
| `tmdb(path, params)` → Promise<json>, `tmdbLang()`, `tmdbImg(path, size)`, `hasTmdbKey()` | TMDb (viewer's key, else the account's synced key) |
| `openTitle(type, id)`, `openArchive(doc)`, `openChannel(c)`, `playRadio(s)`, `stopRadio()`, `archive(opts)`, `channels(list)`, `stations(cc, q, tag)`, `doSearch(q)`, `noteHistory(entry)` | the built-in screens and sources |
| `tg()` → Promise<window.TG> | loads tg.js (WP-1 adds `TG.client()`) |
| `clearCaches()` | deletes the SW caches and emits `clearcache` (listen to clear your IndexedDB) |

Provider shapes (all methods async, all optional except where the kind needs them):
- `search`: `{kinds:['search'], label, search(q, {signal, limit}) → [{title, sub, img, kind, score, open()}]}`
- `source`: `{kinds:['source'], label, sources({type, id, imdb, title, year, season, episode}, {signal}) → [{label, quality, lang, size, url?, tg?, open()}]}`
- `subs`: `{kinds:['subs'], label, find({imdb, tmdb, season, episode, lang}) → [{label, lang, fetchVtt() → string}]}`
- `service`: a singleton other modules use by name, e.g. `player` (`open({url|tg, title, subs, resumeKey})`), `sources`, `tgplay`, `epg`, `gdrive`.

## MODULES (name → pages / provider kinds)

| Package | Module file | Page keys | Kinds |
|---|---|---|---|
| WP-0 | (app.js) | `hub` (box until hub.js), `search`, `searchhist`, `movies`, `tv`, `live`, `radio`, `favs`, `history`, `users`, `settings`, `bn`, `about` | |
| WP-1 | `tglogin.js` | `tglogin` | |
| WP-2 | `matcher.js`, `epmatch.js`, `tgsearch.js`, `telegram.js` | `telegram` | tgsearch: `search`, `source` |
| WP-3 | `tgplay.js` (+ `sw.js`) | | `service` (`tgplay`) |
| WP-4 | `catalog.js` | `movies`, `tv`, `catalog` (replace the built-ins) | |
| WP-5 | `sources.js`, `player.js`, `rd.js` | | sources/player: `service`; rd: `source` |
| WP-6 | `srt.js`, `subs.js` | | subs: `subs` |
| 11.19.0 | `subfit.js` (loaded by player.js) | | `self.TNSubFit`: does a found subtitle belong to the video (`window`, `judge`, `verdict`), corrections while it plays (`proof`, `okFix`) |
| 6.7 | `ai.js` (loaded by index.html, not a module) | | `self.TNAI` / `TN.AI`: Gemini + Claude text AI (`keys`, `order`, `text`, `translateLines`), each the other's fallback; audio stays Gemini (`aisubs.js`). `subs.js` `S.live` = real-time subtitle translation |
| WP-7 | `iptv.js`, `epg.js`, `radio.js` | iptv: `live`; radio: `radio` | iptv, radio: `search`; epg: `service` |
| WP-8 | `yt.js`, `topics.js`, `hub.js` | yt: `youtube`; topics: `topics`; hub: `hub`, `search` | yt: `search`, `source`; hub: `search` (e.g. dailymotion) |
| WP-9 | `services.js`, `library.js`, `backup.js`, `gdrive.js`, `help.js`, `status.js` | services: `services`, `device`; `library`; `backup`; `gdrive`; `help`; `status` | gdrive: `service` |
| WP-10 | `worker/` | | reads `TN.settings.helper()` |
| 6.7.5 | `perf.js` (loaded by index.html, not a module) | | `self.TNPerf`: start timing, see below |
| 6.7.5 | `embedplay.js` | | `window.TNEmbed`: the official YouTube / Dailymotion embedded players behind the player's own controls (no stream extraction) |
| 6.7.5 | `nativeplay.js` | | `service` (`nativeplay`), `self.TNNPlay`: the app shells' player bridge; inert until an app ships `TeleNovaNative.player` (v >= 1) |

Main menu (Kodi root order): hub, searchhist, movies, tv, live, radio, telegram, history, favs, library, users, services,
backup, gdrive, status, help, device, settings, bn (Download Kodi), about. Page keys with no module are "coming soon".

Sync schema: new synced fields (resume points, provider toggles, pins) need `syncdoc.js` + `syncdoc.py` together - ask WP-0.
Until then `providers_off` and `device` are this browser's settings only.

## 6.7.5: start timing, embeds, "everything plays inside the app"

**`self.TNPerf` (perf.js).** One record per press on Play, each stage with the milliseconds since the click. Every caller
guards it: `const P = self.TNPerf; P && P.mark('src_set');`

| Call | What it does |
|---|---|
| `begin(kind, meta)` -> id | `kind`: `link`, `tg`, `hls`, `live`, `rd`, `embed`. `meta`: `{title, host, from}`. Records `click`. An open record is closed as `switched`. |
| `mark(stage, extra?)` | The first time of a stage wins; unknown stages are kept. `extra`: a short word, or `{x, n, host, id}`. With `id` (what `begin` returned) a mark of an older start is dropped. A stage up to 30 s after `end('playing')` joins that record. |
| `end(outcome)` | `playing`, `error`, `closed`, `switched`. Writes the record. |
| `current()`, `last(n)`, `summary(rec)`, `text(rec)`, `clear()` | `summary` -> `{total, linkReady, engineReady, firstFrame, steps, slowest}`; `last()` = the newest record, `last(n)` = a list, newest first. |
| `make({now, wall, load, save})` | A separate instance with an injected clock and storage (Node tests). |

- Stages: `click`, `pre`, `rd`, `module`, `open`, `tg_source`, `tg_part0`, `sniff`, `link_ready`, `engine_pick`, `engine_ready`,
  `src_set`, `manifest`, `metadata`, `first_frame`, `playing`, `resume_seek`, `subs_start`, `switch`, `error`.
- Kept: the last 20 records in this browser (`pl_perf`). Never kept: addresses, tokens, Telegram ids. An address given as
  `host` or as a note is cut down to its host name; long opaque strings and long numbers are dropped.
- Views: the player's own panel (setting `player_debug` or `#pldebug=1`), and "Start timing" with Copy on the System
  status page.
- Live channels open in the player: `openChannel` / `openArchive` (app.js), `iptv.js` and `tglive.js` call
  `player.open({live, chan, fav, ...})`. `o.chan` = the channel side: `list()` -> `{items, pick(i)}`, `step(n)`,
  `epg()`, `day()`, `fav`, `logo`, `sub`;
  `o.fav` = the heart of any title. No module draws a player of its own.

**`window.TNEmbed` (embedplay.js)** - contract: `can(urlOrItem)` -> `{kind: 'youtube' | 'dailymotion', id}` or `null`;
`create(kind, id, hostEl, {start, muted, lang})` -> Promise of an engine with `el, play, pause, seek, time, duration,
paused, setRate, rates, setVolume, mute, qualities, setQuality, captions, on(evt, fn), destroy`. The player hosts it in
place of the `<video>`: `player.open({embed: {kind, id}, title})`. The trailer of a title opens this way (app.js
`openTrailer`), with the plain frame in a sheet as the fallback.

**Everything plays inside the app (rule).** No module opens something to play in a new window, another site or another
app: no `window.open`, no `target="_blank"`, no `location` change, no `vlc://` / `intent://` link. A result that
nothing on this device can play says why (an information line, "copy the address"); a paid service is an information
line on the web and the in-app official player inside the app shells. `src/qa/web/t_noexternal.js` scans `web/*.js`
and fails on a new use; what is not playback (sign-in windows, setup pages of a key, TMDb / IMDb pages, the Kodi
download) is listed there, one entry per use with its reason.

**`nativeplay.js`.** `supported()` is true only with `TeleNovaNative.player.v >= 1`. `caps()`, `takes(caps, container)`,
`attach(v, url, opts)` -> the handle shape of `compat.attach` with `engine: 'nshell'` (the same patched `<video>`
properties and events). `tgInfo(key)` / `tgRead(key, start, end, {b64: true} | {push: url})` hand Telegram bytes to the
shell (`push` only to 127.0.0.1 / localhost). The bridge's times are in seconds; the events are listed at the top of the file.

**7.1 `startctl.js`** (`TNStart`, start within 5 s): pure controller fed by `player.js` (`stBegin` / `stSig` / `stTick`,
every 250 ms); answers `promote` / `scout` / `status` / `miss` / `tg_health` / `giveup`. A promotion is
`switchLink(why, at, {fast: true})`: no card, the AI pre-roll stays with its cap, the AI engine restarts on the new link
(any move restarts a running engine). Never for live channels or embeds. Candidate rows need `sources.js`
`links.left()` / `links.scout()` (not built yet: placeholders).

**7.1 `transfer.js`** (`TNTransfer`: `openReceive`, `openSend`, `openManual`, `takeHash`, `undo`): loaded on demand by
the Transfer & Sync box (`app.js transferBox`) and by `#xfer=` (`app.js takeXfer`). Users data (`bn_users`, `bn_acl`,
`bn_data_*`) goes through `TNUsersAcl.filterIncoming` (loaded first): merged and returned final; `bn_user` never comes
in; a device with an owner PIN never takes another device's lock; Replace never wipes profiles or the lock.

**7.1 `users_ui.js`** (`TNUsersAcl`, `TNUsersUI`): the owner lock UI; the store gates are in `store.js` (`can`,
incl. `'transfer'`). The acl travels in the sync document (`websync.js localDoc` / `host.acl` / `host.setAcl`).

## 7.0.2: shared infrastructure (design_harmony 1A-1D, 2)

Every API below exists on any page (a plain pass-through when its file is missing). Consume with feature checks.

| API | File | Contract |
|---|---|---|
| `TN.net.fetch(url, {prio, host, key, signal, group, init})` | `netsched.js` | `prio` play / first / user / bg. Per-host cap 6, `helper` 2. While playing: bg waits, user 1 per host. While stalled: only play. Hidden: bg waits. Before first paint: bg waits (8 s at most). Same `key` in flight = one fetch (each caller gets a clone). |
| `TN.net.run(fn(signal), opts)` | `netsched.js` | the same queue for any async job (pools of iptv / sources / audiofetch). |
| `TN.net.group(name)` / `abort(name)` | `netsched.js` | `route` is aborted on every route; `play` when `setPlaying('closed')`. |
| `TN.net.setPlaying(state)` | `netsched.js` | called by `player.js` (lane P) on playing / waiting / stalled / pause / closed. |
| `TN.net.firstPaint()` | `netsched.js` | called by `app.js` after the first route drew (`TN.emit('firstpaint')` too; `TN.painted()`). |
| `TN.every(fn, ms, {bg, whilePlaying, now})` → `stop()` | `clock.js` | one `visibilitychange` listener; bg timers skip hidden time and run once on return; TV low power (`cfg.low_power`) x3. |
| `TN.kv.def(key, {owner, cap, evictPrio, sync})`, `get / set / setRaw / drop / evict / isQuota` | `store.js` `makeKv` | `set` catches a quota error, drops caches by `evictPrio` (aicache 1, perf 2, aiusage 3), retries once, then throws code `QUOTA`. |
| `TN.settings.importAll(obj, mode)` | `app.js` | the only writer of a whole `bn_cfg` (`merge` / `replace`); the page's cfg follows, `settings` is emitted with `'*'`. Throws `QUOTA`. Used by `transfer.js` and `backup.js`. |
| `TG.flood()` / `TG.noteFlood(sec)` | `tg.js` | one flood value (ms timestamp, 0 = none), set by a wrapper around `client.invoke` and by `tgplay` part reads. |
| `TG.line(fn, {cls})` | `tg.js` | `play` at once; `probe` / `search` / `sync` at most 2 (1 while play runs) and fail fast with code `FLOOD` during a flood. |
| BroadcastChannel `bn-tg` | `tg.js` | a visible tab without the lock sends `want`; a hidden holder that streams nothing frees it (`freed`). |
| `TN.load(name)` / `TN.loadScript('<module>.js')` | `app.js` | one promise per module file: `startctl`, `transfer`, `users_ui`, `aicache`, `tmlib`, `audiofetch`, `subengine` are in `MODULES`; `TN.loadScript` of a module file shares that load. `ensureHls` keeps its own (SRI). |

## 7.0.2: integration (Real-Debrid verdicts wired)
- `rdv.js` (`window.TNRdv`, MODULES `rdv`, loaded on demand by sources.js through `TN.load('rdv')`, in sw.js MODULES).
- sources.js: the sheet asks `TNRdv.verify(shown)` (account list only: `verify` never adds a magnet and never fetches an
  add-on `/resolve`; `allowAdd: true` exists for tests only); a removed / gone / not-cached / stand-in verdict marks the
  row `probe.why = 'rd_<verdict>'` (texts `src_why_rd_*` he/en/ru). `rdPending(row)`: an RD row with no ok verdict (RD
  token set) is left out of the failover chain and of "known to play"; a click plays `TNRdv.resolve(row).play` (6 s cap),
  a chained RD row is resolved by `TNRdv.resolve` instead of preflight on the add-on url.
- `TN.subsOut(track)` = `TNSubs.out(track)` (harmony E). `ShellCore.cleanKey` (shell_core.js) is the one key cleaner;
  services.js uses it (own copy as fallback).
- transfer.js `NEVER_RX` + `rd_verdicts`, `rdv_added`, `rd_stats`, `src_linkmem`, `src_linktest`, `src_health` (`rd_dead` was there).

## 7.0.3: AI search, resilience, My sources (wired)
| Module | File | Pages | Kinds | Notes |
|---|---|---|---|---|
| `aisearch` | `aisearch.js` (+ `searchui.js`, `imgnorm.js`, loaded by it) | `find` | `service` | `self.TNFind` / `TNFindUI` / `TNImg`; `mount(form, {box})` wraps a search box's `onsubmit` (top bar in app.js, yt / radio / topics / srcedit / telegram / hub / catalog boxes). `#smode` in index.html is the static picker button. |
| `mysources` | `mysources.js` | `mysources` | `search`, `service` | providers `mysrc` (search + service, `content`) and `mysources` (`settingsPanel`, `openAdd`); Settings tab `sources`. The single place to add / check / remove a source; srcedit links to `#/settings/sources`. |
| `metaindex` | `metaindex.js` | `browse` | `search` | 9.4 open catalogue client (TeleNova/catalog/v1, SCHEMA.md); exact counts, facets, he/en/ru search shared with Python (norm_vectors.json); search provider for hub. |
| `stats` | `stats.js` | - | 9.4 System stats: manifest counts + live device counts, category windows, credits (TMDB notice). Settings tab `stats`. |
| `archscan` | `archscan.js` | `archscan` | - | 9.5.1 Archive scan: a read-only sample of every Telegram source (11.15.1: archived or not), the forms in which videos / links appear, what is supported, an anonymous report (counts + masked skeletons). Switch: browser setting `archscan`. |
| `devcheck` | `devcheck.js` | `devcheck` | - | 9.4.9 Device check: quick self-tests of this device (storage, service worker / version, network, video abilities, Bluetooth, clipboard, wake lock, fullscreen / PiP, WebAssembly, clock, Telegram yes / no, AI key count, start-up timing), each pass / warn / fail / info with a reason and a fix hint; `self.TNDevCheck` (`runAll`, `report` - the copy report holds numbers and flags only). On demand only; links from Settings > App and the help centre. Reuses `TNStatus` (trimmed / mbps / versionOf) and `TNSafe.openIdb`; the full speed test stays in status.js. |
| `faultlog` | `faultlog.js` | `faults` | - | 9.4.9 local fault log: `self.TNFaults` (`note`, `list`, `count`, `clear`, `text`, `redact`), a ring of 200 entries / 64 KB under `telenova_faultlog` (outside `bn_*` / `tn_*`: never synced, transferred or backed up; declared in `TN.kv` as the first key to evict). Fed by `TNSafe.log()` + `TNSafe.onCapture` (no second listener), perf.js error records (player) and the wrapped self-repair functions of safe.js; repeats are one counted entry; addresses keep origin + path only. app.js loads it 9 s after start. The file itself sends nothing; `logsync` copies its text when the owner's Log sync is on. |
| `logsync` | `logsync.js` | - | - | 23/12 the two logs (fault log, remote log) as a file and the owner's copy: `self.TNLogSync` (`save(kind)`, `saveText(name, text)`, `fileName(kind)`, `note(kind)`, `opened(kind)`, `settingsRow`). Save as a file: the Android app's `TNShell.save` (Downloads, the app says where), else `a[download]` on a Blob (iPhone app: Files › BN Stream + share; Mac app: save panel; browsers: Downloads), else share sheet / copy; name `telenova_<faults|remote>_<device>_<yyyy-mm-dd_HHMM>.txt`. Copy: Google Drive `BN Stream/logs/<faults|remote>_<device>.txt` written over in place (gdrive.js `putLog`, the id kept under `telenova_logsync`; `DRIVE_DEFAULT` on) and Telegram Saved Messages once a day per log when it changed (`TG_DEFAULT` off), 2 min after a new fault / warning, when a log page opens, at most every 10 min; never in the first 30 s of a video start, with Data Saver or in safe mode. Every text goes through `scrub()` (no query / fragment / user info, no key=value secrets or long opaque runs). Settings > The app > Log sync (this device only). app.js loads it 12 s after start. |
| `fitcal` | `fitcal.js` | `fit` | - | 11.15 Fit to screen (#/fit): the manual calibration of this screen - corner marks on the safe-area edges ("narrower" until all four show: TV overscan; kept in `bn_fit_cal` {x, y} % of the screen, this device only, twins.LOCAL), the size of the whole interface (cfg.zoom, the same value as Settings > Display size) with a live sample, kept inside `TNFit.limits` and stepped back when the page would overflow; reset and done (Back). Remote (arrows + OK + Back), touch and mouse. Offered once on a TV / car screen's first start; Settings > General. The model itself is `fit.js` (always loaded, before app.js): `self.TNFit` (`PRESETS` - one row per device type, `detect`, `decide`, `limits`, `safeOf`, `facts`, `apply`); app.js `applyCfg` is its only caller (shell, zoom / TV rem `--fit-rem`, `<html data-screen data-preset>`, `--fit-t/-r/-b/-l`). |
| `names` | `names.js` | - | - | 11.15.4 the other names of a title: `self.TNNames.of(text)` -> `{names, id, type, year}`; used by `hub.js` and `tgsearch.js`; kept a week in `title_names`. |
| `torlist` | `torlist.js` | - | `search` | 11.16.0 search provider `torrents`: the torrents of the typed title from the viewer's own Stremio add-ons, TorBox search and Real-Debrid. The app has no torrent index of its own. Drawn by `hub.js` as the "Torrent" category (class `torrent`), together with magnets from Telegram and My sources. |
| `telemedia` | `telemedia.js` | `telemedia` | `search` | The channels the viewer marked as Telemedia's (setting `telemedia_chats` [{id, title, username}]), read through the app's own Telegram sign-in; no code or server of Telemedia. In the link results `sources.js` tmSplit gives their rows the group `telemedia`; `tgsearch.js` asks them in every search. |
| `addons` | `addons.js` | `addons` | `service` | 12.0 the viewer's own Stremio add-ons: `self.TNAddons` (`streams`, `manifest`, `add`, `remove`, `setOn`, `list` = the active ones, `all`, `name`, `panel(box)`, `item(o)`, `nfetch` = the apps' reader). One request per address, answers kept as long as the add-on allows, one retry on 429 / 502 / 503 / 504, a rest after three failures in a row. Stores: `sources_addons`, `sources_addons_off`, `sources_addon_man`, `sources_addon_health` (the last two never travel). |
| `nuvio` | `nuvio.js` (+ `nuviobox.html`, `nuviorun.js`, `vendor/nuviolibs-1.js`) | (its list on `addons`) | `service`, and `source` only while a plugin is on | 12.0 Nuvio plugins: `self.TNNuvio`. A plugin is a stranger's code: it runs in a throw-away worker inside a sandboxed frame (`allow-scripts` only, CSP without network) and never in the page. Its requests are made by `webFetch` (public hosts only, no cookies, limits); `TMDB_API_KEY` there is a placeholder that is swapped only in requests to api.themoviedb.org. Never add `allow-same-origin`, never pass it a store or a key. Stores: `nuvio_repos`, `nuvio_on`, `nuvio_set` (plugin settings, may hold the viewer's keys), `nuvio_health`; files in IndexedDB `bn_nuvio`. No list is bundled or suggested. The libraries are built by `src/tools/build_nuviolibs.mjs`. |
| `mylib` | `mylib.js` | - | `search` | 11.15.4 search providers `tblib` (TorBox library), `gdfiles` (Google Drive), `shelf` (Telegram shelf). `connected()`, `idle()` and `link` drive the hub's chip. |
| - | `meant.js` | - | - | 11.15.1 "did you mean": `self.TNMeant.show(q, {current, holder, go})`, `.names(answer)`, `.join / .split` ('A | B'); loaded by `hub.js` (search page) and `telegram.js` (find). |
| - | `smart.js` | - | - | 11.15.1 the search box that understands: `self.TNSmart.run(q)` -> people / find / like / plot answer or null, `.draw(holder, answer)`, `.read(q)` (the one AI call, shared with meant.js), `.byId(id, name)`, `.examples(into)`; loaded by `hub.js`, `searchui.js` (a person's page). |
| - | `suggest.js` | - | - | 11.15.1 suggestions for every form's `<input type="search">` (`data-sug` = `movie` / `tv` / `radio` / `off`): `self.TNSuggest.titles(text, {kind})`, `.attach(input)`; loaded by `app.js` at the first focus. |
| - | `resgroup.js` | - | - | 11.15.1 found files as folders (series / film; nameless files and short clips are dropped): `self.TNResGroup.mount(box, {row, match})`, pure part `TNResGroup.core`; loaded by `telegram.js` (find) and `hub.js` (search page) with `TN.loadScript`. |
| `tgshelf` | `tgshelf.js` | `shelf` (views: root, `folders`, `folder`, `tags`, `series`, `edit`, `live`) | - | 11.15 Telegram shelf: `self.TNShelf` (`menuFor(row, meta)`, `chatButtons`, `mix`, `tagged`, `readTags`) and the pure `TNShelfCore`. Ties (video to title), a channel as a series, folders, Home rows, small pictures. Store `bn_tg_shelf` {v, items, gone} (keys t: s: c: f: l:), merged item by item by `WebSync.shelf`; channel scans in IndexedDB `bn_tgshelf`, this device only. `/tag` replies are written only in the viewer's own chats, on a press. |
| `tglive` | `tglive.js` | (drawn inside `shelf/v=live`) | - | 11.15 EXPERIMENTAL live streams of Telegram channels: `self.TNTgLive`, stream parts -> own fMP4 remux -> MediaSource / ManagedMediaSource (H.264 + AAC only; joins on the press, leaves on closing). |
| (shell) | `safe.js` | - | - | `self.TNSafe`, loaded right after version.js (sw.js SHELL). app.js: `SAFE` safe mode (no sw / preloads / TG.resume), `TNSafe.boundary` around every page render, `booted()` 8 s after start, idle `repairStorage()`. |

- 7.0.3 integration: src/qa/web/t_cross703.js (AI x text search, My sources x verifier, sync KEYED web/Kodi parity for mysrc + radio, guards x playback, TN.net priorities); My sources checks run at TN.net 'user' (button) / 'bg' (idle re-check on TN.every).
- 9.4.0 integration: src/qa/web/t_cross940.js (browse x link sheet, AI/hub search x catalogue provider, My sources count in stats).
- 12.0 apps: `TeleNovaNative.xfetch({url, method, headers, body (base64), ms, max, redirect})` -> `{status, url, headers, body (base64), cut}` or `{error}` (AddonFetch.java; AddonFetch in HelperRelay.swift): a request for an add-on or a plugin, public hosts only (name, DNS answer and every redirect are checked). Only `addons.js` calls it.
