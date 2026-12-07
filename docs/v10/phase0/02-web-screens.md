# V10 phase 0 / 02 - Web screens: inventory, baseline captures, defect log

Scope: `web/` of branch `v10` (released 9.4.9). All facts are from files read (path:line), commands run, or the capture logs
(`design/v10/baseline/_log.he.*.json`, not committed). Inferences are marked (inf). Capture tooling: `src/qa/v10/shots.mjs`
(+ `routes*.json`, `mock_tmdb.mjs`, `mock_media.mjs`); images: `design/v10/baseline/<viewport>/<name>.png`; index:
`docs/v10/phase0/02-shots-index.md`.

## 1. How the web app is built (what a screen is)

| Item | Fact |
|---|---|
| Shell DOM | `index.html:130-152`: `#rail` (nav), `header#top` (+`form#search`, `#sug`), `#netbar`, `main#view`, `#tabs`, `#radiobar`, `#toasts`, `#modal` (> `.sheet`), `#pop`; `a.skip`; one SVG icon sprite (`index.html:56+`, `i-*` symbols) |
| Scripts | plain `<script defer>` list `index.html:27-50`; everything else is loaded on demand by `MODULES` (`app.js:2860-2890`), 46 entries, each registers pages with `TN.registerPage(key, render)` (`app.js:2902`) |
| Router | hash router: `route()` `app.js:3421`, `go()` `app.js:3078`, `onHash` `app.js:3470-3484`; page = `PAGES[key]` (`app.js:2895`), `#/<key>/<arg>`; built-in pages `app.js:2959-2961`; a not-yet-loaded module page shows a stub placeholder (`stubPage` `app.js:2950`) then re-routes (`rerouteSoon` `app.js:2898`); unknown key -> `core_notfound` (`app.js:3438`); load failure -> `failPage` (`app.js:2946`) |
| Layout shell | `data-shell` on `<html>` = `tv` / `phone` / `tablet` / `desktop` (`pickShell` `shell_core.js:10-16`; `applyCfg` `app.js:3253-3266`). `tv` = TV user agent (`isTvUA`) or Settings > device = tv; auto otherwise by width: <600 phone, <1024 tablet, else desktop. `html.lite` = flat/no-blur (`wantLite` `shell_core.js:54-59`: TV shell or deviceMemory <= 2) |
| Navigation tables | `SC.MENU` (16 items, `shell_core.js:69-74`), `RAIL` (`:77`), `TABS` phone bar of 5 (`:79`), `PARENT` back chain (`:82-86`) |
| Styling | `style.css` 1351 lines (one stylesheet, ~60 `@media`/section blocks), `player.css` 197, theme packs generated in `theme.js` (8 ids: nova, classic, aurora, neon, velvet, frost, tiles, ocean `theme.js:22+`; `themes/*.css` 45 lines total), tokens `--s1..s4, --accent, --focus, --e0..e5, --fs-*` (`theme.js` list). Inline CSS strings live inside JS in at least `searchui.js:142-160` |
| Input modes | `data-input="pointer|key|touch"` via `setInput` `app.js:314/317`; focus ring one rule `style.css:72`; D-pad spatial nav `SC.pickDir` used `app.js:3574,3604`; own on-screen keyboard `osk.js` |
| i18n | he (default, RTL) / en / ru; `I18N.setLang`, `HTML.dir` `app.js:3259-3260` |

## 2. Route inventory (every page)

Key = `#/<key>[/arg]`. "Draw fn" = function that draws it. Reached-by: R = rail (desktop/tablet/TV), T = phone tab bar, M = `#/menu` tile,
H = home chip/row, S = Settings tab, L = link from another page. State column: which of loading (skeleton) / empty / error / offline / need-key / need-login
the page can show (from `state(` / `skeleton(` / `empty(` calls; (inf) where only the module code was grepped).

| Route | Draw fn (file:line) | Reached by | States seen in code / captured |
|---|---|---|---|
| `#/` home | `pageHome` app.js:1783 | R, T | skeleton, need-key banner, continue strip (`continueStrip` :1627), rows `SC.HOME_ROWS` (shell_core.js:178: mainmenu, continue, favs, live, trend_movie, trend_tv, popular, il_movies, il_series, family, radio, searches, telegram, mysources, classics, sections) |
| `#/menu` | `pageMenu` app.js:1562 (+`menuGroups` :1467, `zoomControl` :1541) | R "more", T | static; display-size control |
| `#/mine` | `pageMine` app.js:1999 | T (phone only) | tabs favs / history (`tabChips` :1991) |
| `#/favs` | `pageFavs` app.js:1929 (`drawFavs` :1911) | R, M, mine | empty |
| `#/history` | `pageHistory` app.js:1980 (`drawHistory` :1949) | R, M, mine | empty, confirm "clear" app.js:1975 |
| `#/users` | `pageUsers` app.js:2023 -> `users_ui.js` | R(me), M | profile list, PIN pad, recovery code confirm (users_ui.js:312), card menu (:439) |
| `#/bn` | `pageBn` app.js:2073 | L (info) | - |
| `#/title/<movie|tv>/<id>` | `pageTitle` app.js:2090 (+`drawCineTitle` :2257, `drawCineEpisodes` :2278, `ratingGem` :2192) | cards | skeleton detail, need-key/error, trailer sheet `openTrailer` :1083, Kodi-only sheet `kodiOnly` :1109 |
| `#/settings[/tab]` | `pageSettings` app.js:2576; tabs `SET_TABS` app.js:2571 = general, playback, accounts, data, sources, stats, sleep, app | R/M | tab `sleep`/`stats` load modules (app.js:2590-2599) |
| `#/searchhist` | `pageSearchHist` app.js:2966 | search | empty, confirm app.js:2969 |
| `#/about` | `pageAbout` app.js:3044 | info | update / clear-cache buttons app.js:3062-3069 |
| `#/hub` | hub.js:315 | R "search", T | provider category picker |
| `#/search/<q>` (`cat=x&q=`) | hub.js:376 | search bar, `#sug` | rows per provider, per-provider error/empty |
| `#/movies`, `#/tv` | catalog.js:887-888 (`pageRoot`) | R, M | need-key (no TMDB key), error/offline |
| `#/catalog/<m=..&v=..&path=..>` | catalog.js:889 (`VIEWS`, `parse`) | rows "all" | need-key redirects to root (catalog.js:891) |
| `#/browse` | `pageBrowse` metaindex.js:505 (reg :636) | movies parent | open metadata index; sheet metaindex.js:417 |
| `#/live` | iptv.js:841 (reg :945) | R, M | channels, EPG lines, player sheet iptv.js:408, EPG sheets epg.js:123/195 |
| `#/radio` | radio.js:324 (reg :405) | R, M | stations, mini player bar `#radiobar`, sheet radio.js:209 |
| `#/youtube` | yt.js:446 | M | needs YT key |
| `#/topics` | topics.js:242 | M | learning topics |
| `#/telegram` | telegram.js:262 (reg :813) | R, M | need-login, sheet telegram.js:512 |
| `#/tglogin` | tglogin.js:312 | Settings accounts | phone / code / 2FA steps (cannot capture beyond step 1) |
| `#/library` | library.js:139 (reg :224) | srcedit | provider switches |
| `#/srcedit[/video|live|radio]` | srcedit.js:118/135 (CATS :61, reg :175) | R, M | source lists |
| `#/info` | srcedit.js:178 | M | hub to status/help/about |
| `#/mysources` | mysources.js:1390 (renderList; sheet :1319 size l) | Settings sources | list/edit/test |
| `#/aio` | aio.js:149 | services | quick setup |
| `#/find` | aisearch.js:878 | search mode | AI search picker |
| `#/watch` | watch.js:348 | title | where to watch (official links) |
| `#/services` | `pageServices` services.js:581 | M | key rows, testers |
| `#/device` | `pageDevice` services.js:849 | Settings | device profile |
| `#/devcheck` | devcheck.js:527 (reg :593) | Settings app | device probe |
| `#/faults` | faultlog.js:324 (reg :367) | Settings app | local fault log (empty) |
| `#/backup` | backup.js:606 (reg :713) | M | backup/restore |
| `#/gdrive` | gdrive.js:377 (reg :516) | backup | needs Google login |
| `#/sleep` | sleep.js:1542 (reg :1914) | Settings sleep | sleep watch |
| `#/stats` | stats.js:613 (sheet :391) | Settings stats | counts + credits |
| `#/help` | help.js:725 (reg :734) | info | articles from `web/data/help` |
| `#/status` | status.js:194 (reg :410) | info | service checks |
| (player) | `player.js` `open()` :577 -> `modal(..., {size:'player'})` app.js:925-930 | any play button | pre-roll `.pl-pre` player.js:670, AI chip :689, panel :603, fail state |

Pages that exist only after a login / real link (cannot be fully drawn without one): `tglogin` (beyond step 1), `telegram` (results), `gdrive`,
title/sources sheets (`sources.js:1638-2170`, `rd.js:301`), player with a real stream.

## 3. Components and overlays (all in `app.js` unless noted)

| Component | Function:line | CSS | States / notes |
|---|---|---|---|
| Card (poster/wide/square/land/mono) | `card` :576, `monoOf` :569 (initials plate), `lazyPoster` :818 | `style.css:212-235` | loading `.img.ld` (style.css:1342), focus scale (TV), hover lift (`style.css:783`), badge LIVE |
| Grid / Row carousel / chips / hero / banner | `row` :707, `chips` :628, `tabChips` :1991, `hero` :746, `banner` :1581 | `style.css:235-300, 420-455` | rows fade at the far edge (`:851`) |
| State box | `state` :667 kinds empty/error/offline/need-key/need-login/loading; `empty` :694 | `style.css:394-418` | one button max, auto-focus under key/TV |
| Skeleton | `skeleton` :645 shapes poster/wide/square/land/row/detail | `style.css:401-418` | |
| Sheet (modal) | `modal` :860 sizes s 420 / m 640 / l 980 / player; `closeModal` :890; history entry per sheet | `style.css:457-495` | phone: bottom sheet with drag-grab (app.js:919) |
| Popover menu / confirm | `menu` :983, `attachMenu` :1012, `confirmBox` :1023, `openPop` :956 | `style.css:533-547` | anchored on desktop/tablet only (:1000) |
| Toast | `toast` :1044 (kind ok/error, action) | `style.css:548-558` | |
| Net bar | `netState` :3692, `#netbar` | `style.css:188-193` | TV: small pill |
| Rail / tab bar / header / search + suggestions | `shell` :3290 (rail :3300), `drawSug` :2742, `searchui.js` (mode button) | `style.css:94-186` | phone: search = full-screen layer (`html.searching`, style.css:171) |
| Radio mini bar | `radioStart/playRadio` :1408-1415 | `style.css:559-591` | |
| Settings rows / seg / select | `setRow` :2422, `seg` :2429, `selectBox` :2442, `passRow` :2479 | `style.css:342-381, 897-925` | `.settings-2col` (>=1024) |
| Other dialogs | 19 `TN.modal(` call sites in 14 modules besides app.js's own (`modal` app.js:928/1094/1100/1110/1295) (list: catalog.js:516, embedplay.js:674, epg.js:123/195, iptv.js:408, metaindex.js:417, mysources.js:1319, radio.js:209, rd.js:301, result.js:154, sources.js:1638/2053/2130/2170, stats.js:391, telegram.js:512, tgsearch.js:1009/1068, transfer.js:702) | many use inline `style="grid-template-columns:1fr"` (epg.js:123, radio.js:209, telegram.js:512, tgsearch.js:1009) | |
| Player UI | `player.js` (3587 lines) + `player.css` | `player.css:1-197` | pre-roll ring `.pl-pre`, AI chip `.pl-aichip`, panel `.pl-panel`, skip intro `.pl-skip`, live, error |
| On-screen keyboard | `osk.js` | `style.css:699-730` | off on desktop mouse+kbd (app.js:2623) |
| PIN pad | `users_ui.js` / `style.css:1095` | | shake animation |

## 4. Baseline capture (what exists)

Tooling: Playwright + Chromium installed in `%TEMP%\bn-v10-pw` (outside the repo); `web/` served by a threaded `python http.server` on 127.0.0.1;
walker `src/qa/v10/shots.mjs` (args `--base --out --routes --viewports WxH[:tv] --lang --only --mock --skip --settle --idle --full`; the `:tv` tag sends a
smart-TV user agent so the app's own `pickShell` chooses the TV shell - nothing is forced via settings). Route files: `routes.json` (52 screens/states, no TMDB key),
`routes_mock.json` (9, synthetic TMDB via `mock_tmdb.mjs`), `routes_comp.json` (20: states, skeletons, modal s/m/l, confirm, popover, toast, 4 player states via `mock_media.mjs`).
Result: **467 PNG, 216 MB, 7 viewport dirs** (`360x800` phone shell, `768x1024` tablet, `1366x768` + `1920x1080` + `3840x2160` desktop shell, `1920x1080-tv` + `3840x2160-tv` TV shell),
0 fatal navigation failures, 0 uncaught page errors, **0 horizontal overflow and 0 elements outside the viewport in all shots** (probe `outside`/`overflowX`), 0 broken `<img>`.
English home: `home-en.en.png` at 360 and 1920. Index with a row per screen: `02-shots-index.md`. Raw probe logs: `design/v10/baseline/_log.*.json`.
Measured: one 51-route run at one viewport takes about 110-120 s on this PC (when not competing for CPU).

Not captured / only partly (honest list)
| Item | Why |
|---|---|
| Titles/rows with real TMDB data | no key in the repo; `-mock` shots use invented titles and SVG posters (the "poster N" hero text is a mock artifact, not an app defect) |
| Telegram (results, login steps 2+), Real-Debrid, Google Drive, sources sheet, torrent rows | need an account / login (rules: no logins); only the logged-out screens are drawn |
| Player with a real picture, subtitles, AI pre-roll, skip-intro, next-episode card | Playwright Chromium has no H.264/AAC; shots show the player chrome on a generated WAV (`player-vod*`, `player-live`) and the failure path (`player-error`) |
| Favourites / History with entries, Users with profiles, PIN pad | storage shape is per-user (`store.js`); only empty states captured |
| Service worker / PWA install, update toast | SW is blocked in the walker (`serviceWorkers: 'block'`) and not registered on http://127.0.0.1 (`app.js:3720`) |
| Light theme, other theme packs (aurora, neon, velvet, frost, tiles, ocean, classic), ru, en beyond home | not in this pass; routes accept `scheme` and `local.bn_cfg` so the "after" run can add them |
| Mini radio bar playing, live-channel EPG sheet, title sheet | need a stream / data; component gallery covers modal sizes only |
| Landscape phone, hover states, drag-to-close | walker is viewport-only, mouse never moves |
| Scrolled content below the fold | PNGs are viewport-only (`--full` exists); `docH` per shot is in the logs |

## 5. Defect log (screen + viewport + file:line)

Severity: H = looks/works broken, M = visibly inconsistent, L = polish. (v) = verified in a screenshot or log; (inf) = inferred from code.

| # | Sev | Screen / viewport | Defect | Evidence / location |
|---|---|---|---|---|
| D1 | H | every page with the search form at 768-1920 (e.g. `home`, `movies`, `live` at 1366x768) | The magnifier icon is drawn on top of the search-mode button ("טקסט") and the input's start padding is empty: the absolutely positioned `.search>.ico` assumes it sits in front of the input, but `searchui.js` inserts `.ais-mbtn` before the input. (v) | `style.css:150-152`; `searchui.js:186-187` |
| D2 | H | TV shell 1920/3840: `services`, `browse`, `topics`, `aio`, `backup`, `srcedit-video`, `menu`, `movies-error` | First focus lands on a text field, so the full OSK opens by itself and covers ~40% of the screen; probe focus = `button.osk_k` on 8 pages at 1920x1080-tv. A remote user must close the keyboard to see the page. (v) | `osk.js:221-232` (TV `focusin` on a text input calls `openKbd()`); entry focus `focusEl` `app.js:839` |
| D3 | M | `browse` (all viewports) | Search button shows the raw key `cat_search`: metaindex calls `TN.t('cat_search')` (a catalog.js string); when catalog.js is not loaded `TN.t` returns the key, so the `|| 'Search'` fallback never fires. (v) | `metaindex.js:524`; string in `catalog.js:17/34/51` |
| D4 | M | `search-results` 360x800 | Header title cut at the wrong end: shows "...atrix'" (start of the query lost). (v) | title built `hub.js:386`; header title ellipsis rule in `style.css` header block `:135-175` (inf for exact rule) |
| D5 | M | desktop shell at 3840x2160 (all pages) | A 4K PC (non-TV UA) gets a page ~35% of the width with ~9-10 px text on a 2160 canvas: `#view` max 2400 px and 125% root only from 2560 px; the TV shell scales properly (`1rem` = 16 px of 1920). Big empty bands. (v) | `style.css:1263-1264`, `style.css:39` |
| D6 | M | `menu` all shells | Zoom control draws "100%" twice (text field + reset button with the same label) plus a lone "-". (v) | `app.js:1546-1558` |
| D7 | M | `settings-data` 1366x768 / 1920 | The rows list is narrower than its heading and off-axis from the tab column; note paragraph below not aligned to it. (v, visual) | `style.css:897-925` (`.settings-2col`, `.setgroup`) |
| D8 | M | `live` all shells | "now / next" EPG lines mix RTL words, times and Latin/punctuation without isolation: "?מי זה" ends up reversed (`אחר כך 00:25 ?מי זה`). (v) | EPG line built in `iptv.js` / `epg.js` (no `<bdi>`; inf for exact line) |
| D9 | M | phone `hub` 360x800 | Our OSK strip (History / Paste / Copy / Keyboard) is drawn above the tab bar over content as soon as the search field takes focus on entry; same auto-focus pattern as D2. (v) | `osk.js:209-230` (phone returns wanted) |
| D10 | L | TV `movies` 1920/3840 | Tile label "משפחה וילדים" ellipsised ("משפחה ויל...") while there is room; tiles fixed width. (v) | menu tile rules `style.css:324-342, 668-680` (inf) |
| D11 | L | search-mode menu (all) | `searchui.js:142-160` injects ~20 lines of CSS from JS with its own fallbacks and token names the theme does not define (`--hover` is in no `.css`/`theme.js`; `--panel`/`--line` fallbacks `#444/#222/#4af`), so it will not follow theme packs. (v for the names) | `searchui.js:142-160` |
| D12 | L | dialogs from `epg.js`, `radio.js`, `telegram.js`, `tgsearch.js` | Inline `style="grid-template-columns:1fr"` on `.detail` where a `.detail.one` class exists (`app.js:1110`). | `epg.js:123,195`, `radio.js:209`, `telegram.js:512`, `tgsearch.js:1009,1068` |
| D13 | M | `player-error` (all viewports) | Unplayable file: after 6 s the shot shows only a spinner, no message / "another link" (mock supplies no `back`/`alt`; with a real caller the failed panel may exist - unverified). | `player.js:670` (`pre`), `player.js:720` (`s.failed`) |
| D14 | L | `player-vod-menu` 1366 | A "עוצמת קול 95%" HUD caption stays on the picture 2.5 s after the key presses (may be intended). (v) | player.js volume HUD (inf) |
| D15 | L | probe | `div#live.sr` (screen-reader live region) is reported as clipped text ~110 times: probe noise; exclude `.sr` in `shots.mjs probe()` | `src/qa/v10/shots.mjs` |
| D16 | L | all viewports, console | External pictures fail: `ERR_BLOCKED_BY_ORB` / `NotSameOrigin` for logos (glz.co.il, kan.org.il, 90fm.co.il, gly.co.il), 403 `i.imgur.com`, 404 `live.metahub.space/poster`, 404 `radio.net`. Cards fall back to the mono plate (0 broken imgs) but each costs a request. (v, `_log.he.a-*.json`) | `app.js:416` `paint` |
| D17 | L | all viewports (environment) | `telenova-helper...workers.dev` `/ping` `/p` `/tgapp` and radio-browser fail with CORS from `http://127.0.0.1`; expected for a local origin, not an app bug | helper origin allow-list (inf) |
| D18 | L | home, mock runs | `hls.js` from jsDelivr is requested on Home (12 failed requests across mock runs) with nothing playing - eager load by the live row (inf; measure in the perf pass) | `app.js:2344` `ensureHls` callers |
| D19 | L | `title-movie` no key, 360 | Title opens (cinemeta fallback) without a need-key hint, unlike `movies`. (v) | `app.js:2231` `cineTitle` |

Clean (measured): no horizontal overflow in 467 shots; the right shell per viewport (probe `shell`: phone 360, tablet 768, desktop 1366/1920/3840, tv for the TV UA);
`dir=rtl`/`lang=he` on every he shot; no uncaught JS errors on any route; 0 broken images; focus ring visible on TV pages (`menu-focus`, `confirm`).

## 6. Reproduce / extend
```
python -m http.server 8793 --bind 127.0.0.1 --directory web   # stdlib server drops connections under 5 parallel browsers: use a threaded one with a big backlog
node src/qa/v10/shots.mjs --base http://127.0.0.1:8793/ --viewports 360x800,768x1024,1366x768,1920x1080,1920x1080:tv,3840x2160,3840x2160:tv --out design/v10/after
... --routes src/qa/v10/routes_mock.json --mock src/qa/v10/mock_tmdb.mjs
... --routes src/qa/v10/routes_comp.json --mock src/qa/v10/mock_media.mjs
... --lang en --only home-en
```
