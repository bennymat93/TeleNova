# V7.1 part A (AI search) - hooks for the integrator

The worktree branch adds `web/aisearch.js`, `web/searchui.js`, `web/imgnorm.js`, the Kodi
`resources/lib/aisearch.py` + `imgconv.py`, and mount lines in `web/hub.js` and `web/catalog.js`.
Those mount lines do nothing until hook 2 registers the module: `TN.provider('aisearch')` returns null for a
name that `MODULES` does not list, so the plain text search keeps working. Apply the hooks after the 7.0.2 merge,
in this order. Each one is small; rebase, do not overwrite.

## 1. `web/ai.js`: Claude takes content blocks (images)

In `AI.claudeBody`, replace the `messages` line:

```js
      messages: [{role: 'user', content: String(o.user || '')}],
```

with:

```js
      messages: [{role: 'user', content: o.content || String(o.user || '')}],   // V7.1 AI search: image blocks
```

Until this is applied, `aisearch.js` detects it (`claudeBody({content:[..]})` returns a string) and sends pictures
and clip frames to Gemini only. `t_aisearch.js` covers both states. Optional: add a line to the header comment that
`o.content` (Claude content blocks) and `o.parts` (Gemini parts) carry media.

## 2. `web/app.js`

a) Add the `MODULES` entry (next to `hub: {...}`, ~line 2550):

```js
  aisearch: {pages: ['find'], kinds: ['service']},                                // V7.1: AI search (#/find, the type picker)
```

`aisearch.js` registers the `find` page and the `aisearch` provider (`{find, mount}`). It loads `searchui.js` and
`imgnorm.js` itself when it needs them.

b) The top-bar search box. Mount it once, after the line `$('#search').onsubmit = ...` (~line 2532), because the
mount wraps that handler: the text type still calls `doSearch`.

```js
// V7.1 (4ז): the AI search-type picker on the top bar, loaded on the first focus / tap of the box, or at idle
let aisMounted = false;
const mountAis = () => {
  if (aisMounted) return;
  aisMounted = true;
  provider('aisearch').then((p) => { if (p && p.mount) return p.mount($('#search'), {box: 'top'}); const b = $('#smode'); if (b) b.disabled = true; })
    .catch(() => { const b = $('#smode'); if (b) b.disabled = true; });
};
$('#search').addEventListener('focusin', mountAis, {once: true});
$('#search').addEventListener('pointerdown', mountAis, {once: true});
(window.requestIdleCallback || ((f) => setTimeout(f, 3000)))(mountAis);
```

If the module fails to load, `#smode` stays disabled and `doSearch` keeps working.

## 3. `web/index.html`: a static button, so the row does not jump

Inside `<form id="search">`, right before `<input id="q" ...>` (~line 128):

```html
    <button class="ais-mbtn" id="smode" type="button" aria-haspopup="listbox" aria-expanded="false" disabled></button>
```

`searchui.js` reuses this button (it looks for `.ais-mbtn` in the form) instead of adding one. The CSP needs no
change: previews are `data:` (img-src has `data:`), clip decoding uses `blob:` (media-src has `blob:`), and
connect-src already allows `https:`.

## 4. `web/sw.js`

Add the three files to `MODULES`, not `SHELL` (`addAll(SHELL)` fails the whole install when one file is missing),
after the 7.1 line:

```js
                 // 7.1 part A: AI search (engine, the type picker UI, the picture / clip / sound normaliser)
                 'aisearch.js', 'searchui.js', 'imgnorm.js',
```

The cache name follows `WEB_VERSION`, so `bump.py` renews it.

## 5. Other search boxes: one mount line each

Put each line after the form's `onsubmit` is set; the mount wraps the existing handler.

- `web/yt.js` (~line 459, the `#/youtube` form `f`), after its `f.onsubmit = ...`:
  ```js
  try { TN.provider('aisearch').then((p) => p && p.mount && p.mount(f, {box: 'youtube'})).catch(() => {}); } catch (e) { /* plain box */ }
  ```
- `web/radio.js` (~line 329, the form is named `form`), after `form.onsubmit = ...`:
  ```js
  try { TN.provider('aisearch').then((p) => p && p.mount && p.mount(form, {box: 'radio'})).catch(() => {}); } catch (e) { /* plain box */ }
  ```
- `web/topics.js` `searchBox()` (~line 220), after `f.onsubmit = ...`: `{box: 'topics'}`
- `web/srcedit.js` `searchBox()` (~line 106), after `f.onsubmit = ...`: `{box: 'srcedit'}`
- `web/telegram.js` `searchBox()` (~line 199), after `f.onsubmit = ...`. Here an AI title is fed back into the
  Telegram search:
  ```js
  try { TN.provider('aisearch').then((p) => p && p.mount && p.mount(f, {box: 'telegram', onText: (q) => { if (String(q || '').trim()) go(String(q).trim()); }})).catch(() => {}); } catch (e) { /* plain box */ }
  ```

`hub.js` (`box()`) and `catalog.js` (`searchForm()`) already have their lines in this branch.

## 6. `src/qa/web/run_web_tests.py`

Add the three tests to the Node list, after the 7.1 line (~line 133):

```python
                     # 7.1 part A: AI search (engine + fault injection, picture / clip / sound normaliser, the type picker UI)
                     't_aisearch', 't_imgnorm', 't_searchui',
```

All three run standalone (`node src/qa/web/t_aisearch.js`) with mocks only. `src/qa/web/aisearch/live_aisearch.js`
is a manual accuracy run with real keys (`TN_GEMINI_KEY`, `TN_CLAUDE_KEY`, `TN_TMDB_KEY`). Never add it to the list.

## 7. `src/plugin.video.nova/default.py` (Kodi)

a) Add to the dispatch dict in `router()` (~line 891, next to `'hub_search'`):

```python
        'ais': lambda: _ais().route(HANDLE, p, media_item),
```

with a small helper near the other lazy imports:

```python
def _ais():
    from resources.lib import aisearch
    return aisearch
```

b) Add the type picker when the search starts empty. In `hub_search` (~line 513), before
`q = searchhist.ask(...)`:

```python
    if not q:
        m = _ais().pick_mode(providers.s('hub_search'))
        if not m:
            return end()
        if m != 'text':
            return _ais().run(HANDLE, m, '', media_item)
```

Apply the same pattern in `search(m, ...)` (~line 536) before `q = q or searchhist.ask(T('search'))`, using
`if not q:` and the same three lines. Text mode runs the existing code unchanged.

Whether Kodi shows the picker by default is an owner decision (design §13). A setting `ai_search_picker` would
touch `settings.xml`. If the owner wants it, guard (b) with `ADDON.getSetting('ai_search_picker') != 'false'`.

## 8. `worker/index.js`: oEmbed allowlist (owner deploys with wrangler)

The web clip mode fetches public oEmbed through `TNHelper.fetch(url, {via: 'try', orDirect: true})`. Extend `ALLOW`:

```js
  'www.youtube.com': ['/youtubei/v1/', '/oembed'],
  'www.tiktok.com': ['/oembed'],
  'publish.twitter.com': ['/oembed'],
  'vimeo.com': ['/api/oembed.json'],
```

Optional, behind an owner secret: add `GET /oembed/meta?url=` for Instagram and Facebook only. It forwards to
Graph `instagram_oembed` / `oembed_video` with `env.META_OEMBED_TOKEN` on the server side and returns only
`{title, author_name, thumbnail_url}`. It returns 404 `not_set` when the secret is absent, with the existing
per-IP limiter. Without this route, Instagram and Facebook links show "upload the clip itself or a screenshot".
That is by design, because no private API is used.

## 9. Docs

- `src/HANDOFF.md` unit-test list: add `python src/qa/t_aisearch.py` (runs node for the JS parity checks when
  node is installed).
- `web/MODULES.md` table row: `aisearch | aisearch.js (+ searchui.js, imgnorm.js) | pages: find | kinds: service | V7.1 AI search`.
- `docs/PROGRESS.md` / HANDOFF 4ז: built in the worktree. Open items are listed below.

## Open items (not done here)

- Vendored HEIC/JXL decoders: none are committed, because nothing was downloaded. HEIC/HEIF decode natively in
  Safari; elsewhere they go raw to Gemini, which reads HEIC. JXL outside Safari gives the "take a screenshot"
  message. TIFF uses the in-house baseline decoder (none, PackBits, LZW; 8-bit). A later `web/vendor/heic.js` that
  exposes `self.TNHeic.decode(u8) -> {w, h, data}` is picked up automatically, as is `vendor/jxl.js` with `self.TNJxl`.
- The "now" type is a text match over the EPG now/next of `TN.channels()`, and only if the `epg` provider has
  `nowNext(channel)`. This is not verified against epg.js.
- App shells (B7): the microphone and the in-app camera stay hidden when the UA contains `TeleNovaApp/`. Enabling
  them needs a separate app release (Android RECORD_AUDIO grant, iOS `NSMicrophoneUsageDescription`).
- `hub.js` `words()` has a literal character range U+0300..U+0591 that also removes Cyrillic and Greek letters,
  so Russian queries are not ranked. `aisearch.js` uses escaped ranges. Fixing hub.js was left out here because
  existing hub tests may encode the current behaviour; it is a one-line fix to
  `/[̀-֑ͯ-ׇ'׳״’]/g`.
