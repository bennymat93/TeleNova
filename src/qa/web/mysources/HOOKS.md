# My sources (V7.1, HANDOFF 4ט2) - hooks for the integrator

The worktree adds new files only: `web/mysources.js`, `src/plugin.video.nova/resources/lib/mysources.py`, and the
tests `src/qa/web/t_mysources.js`, `src/qa/web/t_mysrc_detect.js` and `src/qa/t_mysources.py`, plus the fixtures in
this folder. Nothing existing was edited.

Each item below is a change to an existing file. Apply them after 7.0.2 lands. Line numbers are as of 7.0.1, so
re-grep before editing. Items are ordered so that each step works on its own.

## Data contract (both platforms)

| Store | Where | Synced how |
|---|---|---|
| `mysrc` (web `TN.get/put('mysrc')`) | Kodi nova profile `mysources.json` | Same row JSON on both sides. `t_mysources.py` checks byte parity against `web/mysources.js`. |
| `mysrc_tokens` (web) | Kodi `mysources_tokens.json` | Shape `{id: {token} \| {user, pass}}`. Sealed only (step 7), never plaintext. Kodi does not sync it. |
| `mysrc_tombs` (web) | Kodi `mysources_tombs.json` | Shape `{id: ms}`. These are delete tombstones, to be fed into the syncdoc KEYED tombstones (step 6). |

**Row fields:** `{id, type, name, url, kinds[], content, on, prio, added, check, ai, target, rows?, local?}`.
- `target` is logical: `{store: 'stremio'|'iptv'|'epg'|'tg'|'radio', key}` or `'self'`. Each platform maps it to its
  own store. On web, `FACADE` maps to `sources_addons`/`iptv_own`/`epg_own`/`tg_pins`/`radio_own`. On Kodi it maps to
  `stremio_servers`/`iptv.json`/`pinned_chats`/`radio.json`.
- `url` never contains user:pass, `password=`, `token=` or similar (`stripSecrets` / `strip_secrets`). Rows are
  validated on read (`sanitize`): corrupt rows are dropped.
- `check._index` (the search index) is never stored in the row. It lives in IndexedDB `tn_mysrc/idx`.

**Migration:** `ensureMigrated()` runs on the first open of the page or panel. It builds rows from `sources_addons`,
`iptv_own`, `epg_own`, `radio_own` and `tg_pins`, with `check: null`.
- It is idempotent, and ids are deterministic (`'mig' + FNV(type|normUrl)`). Web and Kodi give the same id for the
  same source.
- Existing Xtream entries are listed as type `xtream`, and the password is not copied. **TODO for the integrator
  (not built):** a one-time "move credentials" button. It should read the old `iptv_own` url, `putToken(id,
  {user, pass})`, and rewrite the `iptv_own` row without credentials. That rewrite depends on step 5c.

## 1. `web/app.js` (required for anything to show)
1. **`MODULES`** (around line 2553): add
   `mysources: {pages: ['mysources'], kinds: ['search', 'service']},`
   The file registers two providers, `mysrc` (search + service) and `mysources` (service). With kind `search` in
   MODULES, `TN.providers('search')` loads the file, so the global search includes it.
2. **`SET_TABS`** (line 2315): `['general', 'playback', 'accounts', 'data', 'sources', 'app']`.
   - In `pageSettings`, the branch for tab `sources` is:
     `const M = await TN.provider('mysources'); if (M) await M.settingsPanel(group);`
   - Add `N('set_sources')` to `i18n.js`: he `מקורות שלי`, en `My sources`, ru `Мои источники`.
   - Add a menu key `m_mysources` / `ms_mysources` if the page should also be a menu tile.
3. **`rd` kinds:** `rd: {pages: [], kinds: ['source', 'search']}`. This is gap 2 and depends on step 4.
4. **`sw.js` precache list (line 14):** add `'mysources.js'`.

## 2. Stremio cap 12 -> 40, with a message (`web/sources.js` lines 931-932)
```js
const ADDON_CAP = 40;   // V7.1: was a silent 12 (owner: a source stays "forever")
const addons = () => (TN.get('sources_addons', []) || []).map(addonBase).filter(Boolean).slice(0, ADDON_CAP);
function setAddons(list) {
  const all = [...new Set((list || []).map(addonBase).filter(Boolean))];
  if (all.length > ADDON_CAP && TN.toast) TN.toast(TN.t('ms_full', ADDON_CAP), {kind: 'error'});
  TN.put('sources_addons', all.slice(0, ADDON_CAP));
}
```
- `mysources.js` already enforces 40 in the add window (`ms_full`).
- Also export `placeholderWhy` from the `sources` provider object, if it is not exported there already. `mysources`
  reads `S.placeholderWhy` (feature-checked) to mark placeholder answers as broken. It is in `pure` (line 821), so
  check that `pure` is spread into the provider.
- Kodi: in TeleScope, keep at least 40 `stremio_servers`. `mysources.py _engine_stremio` writes up to 40.

## 3. Inclusion gaps (design section 6)
- **a. `web/hub.js` / `srcedit.providersOf`:** derive the category from a `content` field on each provider.
  `mysrc` already declares `content: ['movie','series','live','radio','mixed']`. The minimal change in
  `srcedit.js` `CATS` is:
  - `video.providers` += `'mysrc', 'rd'`
  - `live.providers` += `'mysrc'`
  - `radio.providers` += `'mysrc'`

  `hub.js` must pass `{content}` to `p.search(q, {signal, content})`, mapping `video` to `'video'`, `live` to
  `'live'` and `radio` to `'radio'`. `mysrc.search` filters with `contentMatches`.
- **b. Result rendering:** `mysrc.search` returns rows of these shapes:
  - `{title, url, kind, source}` for direct links;
  - `{title, id, type, poster, source, addon}` for Stremio catalog hits;
  - `{title, plexKey, source}` for Plex.

  `hub.js` needs an adapter:
  - a row with `url` opens `TN.player.open({url, title})`;
  - a row with an `id` starting `tt` goes through TMDb `/find` and then `TN.openTitle`;
  - any other `id` opens the add-on's own `/meta` + `/stream` sheet (not built).
- **c. `web/iptv.js` `search` (line 962):** also search `he`, `ru` and `en` minus `iptv_off`, loaded on the first
  search and cached per session (gap 4). Xtream entries from `mysrc` need
  `iptv.fetchText(TNMySrc.xtreamM3u(base, tokens[id]))`. Never write that URL into a store.
- **d. `web/rd.js`:** `search(q)` over the owner's own `/torrents?limit=100` and `/downloads`, matched by file
  name, cached 10 minutes. No indexers.
- **e. `web/catalog.js` movie/series search pages:** add groups from the search providers whose content covers
  the page (design section 6, gap 3).
- **f. `web/radio.js` search:** add `(await TN.provider('mysrc')).search(q, {content: 'radio'})` (podcast RSS).
- **g. Kodi:**
  - `providers.BUILTIN`: add `mysrc`, matched with `mysources.match_index` over each enabled `self` row's `rows`.
  - `default.search()` and `hub_results`: include it by content.
  - Series search: add `idanplus` when it is on (gap 6).

## 4. Kodi routes (`default.py` route table, around line 886)
```python
'mysrc': lambda: _mysrc().route('mysrc', p),
'mysrc_add': lambda: _mysrc().route('mysrc_add', p),
'mysrc_del': lambda: _mysrc().route('mysrc_del', p),
'mysrc_check': lambda: _mysrc().route('mysrc_check', p),
'mysrc_move': lambda: _mysrc().route('mysrc_move', p),
'mysrc_toggle': lambda: _mysrc().route('mysrc_toggle', p),
```
`_mysrc = lambda: __import__('resources.lib.mysources', fromlist=['x'])`. You can also use the existing `_Lazy`
helper.

**Settings (`settings.xml`):** after line 57, add
`<setting label="My sources" type="action" action="ActivateWindow(Videos,plugin://plugin.video.nova/?a=mysrc,return)"/>`

## 5. The owner's single-tool rule: retire or redirect (grep results, 7.0.1)
- **`web/srcedit.js`.** Other code depends on it:
  - `hub.js:360` uses `providersOf`;
  - `services.js:776/796` link to `#/srcedit/subs` and `#/srcedit/live`;
  - `shell_core.js:73/78/83` has the nav tile and back map;
  - `sw.js:14` lists it;
  - it also hosts the `info` page and the subtitle settings category.

  So keep only the dependent parts: `providersOf`/`CATS` for `hub.js`, the `info` page, and the `subs` category.
  - `home()` gets a first tile "מקורות שלי" -> `#/mysources`, or redirect `#/srcedit` -> `#/mysources`.
  - In `category('video'|'live'|'radio'|'tg')`, replace the add/edit/remove editors with one row "manage in My
    sources" -> `#/mysources`, and keep only the category search box.
  - `services.js:796` (`#/srcedit/live`) -> `#/mysources`.
  - In `shell_core.js`, the nav tile `srcedit` stays, because the info and subtitle pages are still there. Change
    the label to "Sources" and the target to `mysources`, and keep `info` reachable from the menu.
- **The Stremio editor in `sources.js` `settingsPanel`** (rendered by `srcedit` video): it can be removed once
  `srcedit` no longer calls it. grep `settingsPanel` callers first: `srcedit.js:136-137` is the only one found.
  `addons()` and `setAddons()` stay, because the stream search uses them.
- **The IPTV own-list editor (`iptv.js` around lines 760-810) and the EPG `addSource` UI:** keep the functions
  (`epg.addSource` and the `iptv_own` reading are used by Live). Only the add forms can be redirected to
  `TN.provider('mysources').openAdd()`. Grep their callers before removing anything.
- **Kodi `services.py:462-465`** (the unchecked `d.input('manifest.json')`): replace it with
  `xbmc.executebuiltin('RunPlugin(plugin://plugin.video.nova/?a=mysrc_add&type=stremio)')`.
- **Kodi `a=sources` (`providers.sources_screen`):** this screen switches the built-in Kodi add-ons on and off. It is
  not a source manager, so keep it, and add a first row "My sources" -> `?a=mysrc`.

## 6. Sync: KEYED (deletions reach every device)
- **`syncdoc.py` `KEYED`** (line 367) and the twin list in `syncdoc.js`:
  ```python
  ('mysrc', 'files', 'mysources.json', 'rows', 'items'),
  ('radio', 'files', 'radio.json', 'rows', 'own'),
  ```
  - Keyed by `id` for `mysrc` and by `url` for radio.
  - `mysources.json` on Kodi is a bare list today. Either wrap it as `{"items": [...]}` in `mysources.py`
    `load_list` / `save_list` (two lines), or make KEYED accept a list.
  - Feed the web `mysrc_tombs` and Kodi `mysources_tombs.json` into the KEYED tombstones (`MAX_TOMBS=300` is
    shared).
- **Schema bump:** follow the 7.0.1 VERSION=3 rules. Not verified: whether old devices keep an unknown `files`
  entry.
- **`autosync.py FILES`** (line 36): add `'mysources.json', 'radio.json'`.
- **`twins.js`:**
  - Add a row for `bn:mysrc` mapped to Kodi file `mysources.json`, in the same form as the `iptv.json` row.
  - Remove `radio_own` from `WEB_STORES` (line 73) once `radio.json` is KEYED (gap 5).
- **Never synced:**
  - `check._index`;
  - rows with `local: true`;
  - `mysources_tokens.json` on Kodi;
  - IndexedDB.

  The `check` metadata itself may sync, since it is small and holds no secrets.

## 7. Sealed tokens
- `websync.js` `SEAL_RX` (line 35) already matches the key name `mysrc_tokens` (`token`).
  - Add a twin flag `x` meaning "sealed only".
  - In `takeSecrets` (line 319) / `websync` include `mysrc_tokens` only when `pw && SD.capable(merged)`.
    Otherwise it stays on the device.
  - The UI already shows `ms_tok_local` when `TN.WebSync.sealCapable()` returns false. **Expose
    `sealCapable()`** on `TN.WebSync`; it is feature-checked, so a missing one just hides the note.
- `transfer.js`: add `mysrc` to the parts it sends, and `mysrc_tokens` only inside its E2E channel. Not verified how
  the parts list is chosen.
- `t_mysources.js` already checks that no row and no AI payload carries a password or token.

## 8. Smaller hooks
- **`transfer.js`:** export the private scanner (line 630) as `root.TNTransfer.scanQr = () => scan(...)`, returning
  the text. `mysources.js` shows "Scan QR" only when `TNTransfer.scanQr` and `BarcodeDetector` exist.
- **`web/data/ai_prompts.json`:** add a key `mysrc` if prompts are to be centralised. Today the system prompt is
  inline in `mysources.js` `aiReview` / `aiFix`, and `AI.text({task: 'mysrc', fast: true})` is feature-checked. Bump
  `ver` there.
- **`i18n` coverage check (`t_texts.js`):** add `mysources.js` to the files whose `ms_*` keys must exist in
  he/en/ru. All 62 keys are present in all three.
- **`run_web_tests.py`:** add these steps:
  - `node t_mysources.js`
  - `node t_mysrc_detect.js`

  Add `src/qa/t_mysources.py` to the HANDOFF list of Python tests.
- **`TN.net` (harmony scheduler):** `runCheck` uses `TN.net.run(job, {prio: 'background', lane: 'probe'})` when it
  exists, otherwise it runs directly. The pool of 6 is inside `checkItems` either way.

## Not built / not verified here
- The add-on title sheet for ids that are not IMDb, and the hub result adapter (step 3b).
- The full background "full check" in chunks of 100 (only the sampled check is built). The background re-check is
  built: it runs while idle, at most one source per 10 minutes, for sources older than 7 days.
- Telegram counting through the Telegram line. `deepCheck` returns `err: 'tg_line'` unless `ctx.tgCount` is given.
- Speed probes (`ctx.speedOf`): the hook exists, but nothing is wired to it. Without it the score uses a neutral
  speed of 0.5.
- Plex deep check on Kodi (returns `plex_kodi`). Plex search on web is built.
- Kodi screens (`route`, `add_flow`): written, but not run in Kodi. There is no QR on Kodi.
- TV focus order of the add modal. The UI as a whole was not run in a browser; only the pure engine and the provider
  registration and search were run, against a fake TN.
