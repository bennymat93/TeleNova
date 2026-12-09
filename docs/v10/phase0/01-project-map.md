# V10 phase 0 - project map and measurements (branch v10, released 9.4.9)

Method: every fact is a file I read (path:line), a command I ran, or a measurement. `(inf)` = inference. Nothing was
committed or pushed. Measurement scripts: `src/qa/v10/sizes.py` (static sizes), `src/qa/v10/web_startup.mjs` (web start-up);
`src/qa/v10/shots.mjs` also exists there (not mine / not used here). Other agents had uncommitted edits to `web/perf.js`,
`web/player.js`, `web/sources.js`, `src/plugin.video.*/resources/lib/tnperf.py`, `router.py`, `settings.xml` while I measured
(`git diff --stat`: 8 files, +215/-8), so measured web numbers include those edits.

## 1. Repository at a glance

| Part | Path | Size / count (measured) |
|---|---|---|
| Web app | `web/` | 82 top-level `.js` = 3,437,943 B raw / 1,130,452 B gzip, 47,765 lines; 2 CSS = 150,626 B / 35,387 B gzip; vendor 34 files 2,181,980 B JS |
| Kodi add-ons | `src/plugin.video.nova` (105 py files, 35,727 lines), `plugin.video.telescope` (46 files, 16,763 lines), `plugin.program.novawizard` (2 files, 389 lines), `repository.telenova`, `resource.uisounds.nova` | `sizes.py` "code" |
| Build tools | `src/tools/*.py` 16 files 1,992 lines (incl. `src/tools/catalog/`) | |
| QA | `src/qa` 157 py/ps1 files 23,434 lines; `src/qa/web` 115 js files 19,719 lines (113 `t_*`) | |
| Worker | `worker/index.js` 635 lines, 39,184 B | + `test.mjs` |
| Android | `android/` 10 Java files (2,402 lines) + `assets/shell.js` 348 lines | gradle versionName `8.0.2` |
| Other shells | `ios-app/`, `mac-app/` (xcodegen, built by CI), `windows/TeleNova-Setup.cmd`, `ios/`, `mac/` | `ios/` 215 MB, `catalog/` 101 MB, `apk/` 14 MB |
| Git | `.git` 4.2 GB (pack 3.71 GiB, `git count-objects -vH`), 38,920 tracked files | build zips in history (inf) |
| Python modules | nova lib 102, telescope lib 43, wizard 2 | no module lacks a textual reference (script run, section 9) |

## 2. Web app

### 2.1 Entry and load order (`web/index.html`, 14,853 B)
- `<html lang="he" dir="rtl" data-shell="desktop" data-input="pointer">` (index.html:2). Containers: `nav#rail` (:130), `#top`/`#ptitle`/`#q` search (:134-138), `main#view` (:146). Old-browser fallback text he/en/ru (:125-127).
- Eager scripts, 22 tags (index.html:27-50 and following): `icons/icons3d.js`(defer) -> `theme.js`(blocking, no defer, :30) -> `version.js safe.js i18n.js syncdoc.js store.js twins.js websync.js shell_core.js progress.js perf.js netsched.js clock.js torrent.js app.js help.js aictx.js aiusage.js ai.js aikeys.js osk.js` (all defer). Eager JS = 719,860 B raw / 240,414 B gzip. Eager CSS: `style.css` + `player.css` (`<link>`, :28-29) 150,626 B / 35,387 B gzip. Theme packs `themes/*.css` (7 files, 7,120 B) loaded by `theme.js`.
- Everything else is on demand: `MODULES` table `web/app.js:2860-2896` (module -> pages + provider kinds); `MODULE_OF` page->module (:2897); `loadScript` `app.js:2325`; one shared load promise per module (`loadModule`, `TN.load`, :2918-2927); `tg.js` loaded on first Telegram use (:2352); hls.js from CDN (:2346). 59 lazy top-level scripts = 2,701,341 B raw / 883,832 B gzip.
- No bundler, no ES modules: IIFEs on global `TN` (contract in `web/MODULES.md:1-40`).

### 2.2 Routing, state, settings
- Hash router: `route()` `app.js:3421`, `hashchange` listener `:3484`, pages registered by `registerPage` `:2902`; page `{render: pageHome}` for the empty hash (:3436 region). A module page not yet loaded draws a skeleton, loads the module, then re-routes (`rerouteSoon` :2899-2901, `SKEL_OF` :2899).
- Storage: `store.js` (427 lines; pure logic over a localStorage-like object, also run in Node tests, store.js:15); `TN.kv` typed key registry with owner / cap / evict priority / QUOTA handling (`store.js:378-386`); keys prefixed `bn_`. `syncdoc.js` + `twins.js` + `websync.js` = cross-device sync documents shared with the Kodi side (`syncdoc.py` in nova lib); `sealed.js` seals/opens sync files (also compatible with Python, `src/qa/web/check_repack.py`).
- Settings/config: `applyCfg()` `app.js:3253`, `shell()` `:3290`; TMDb key stored in the browser only (`app.js:431 tmdbKey()`, hint text :94); AI keys in `aikeys.js`.
- i18n: `i18n.js` 248 lines; he default, en, ru; `TN.i18n.add({he,en,ru})` per module (36 files call it); lookup order table -> English -> older `L/X3/X4` tables in app.js -> key (i18n.js:1-7). Test `run_web_tests.py` step 6 checks "every text exists in he / en / ru".
- Theming: `theme.js` (439 lines) - theme packs as CSS custom properties on `<html data-theme-pack>` plus optional `themes/<id>.css`; packs aurora, frost, neon, nova, ocean, tiles, velvet (+ "classic"); light/dark via `data-theme` per-device cfg; storage keys `bn_theme_pack`, `bn_theme_v8` (theme.js:1-12).
- Service worker `web/sw.js` (211 lines): cache `bn-web-<WEB_VERSION>` (sw.js:7), precaches SHELL + ~105 module/data files (list at :8-47; `sizes.py`: 108 files, 4,415,185 B raw / 1,704,132 B gzip, 0 missing), vendor cache `bn-vendor-1` cache-first (:51), no `skipWaiting` until the page asks (update toast, `app.js:3720-3741`); registration only on https and 3 s after `load` (app.js:3720,3736) - so on `http://127.0.0.1` the SW never registers (measured `sw:false`). Also a Range proxy for `/tgstream/` (sw.js header :4).
- Version: `web/version.js:4` `WEB_VERSION='9.4.9'`; `bump.py` also rewrites the zip links in `index.html` and `web/app.js`.
- Android/iOS/mac shells reuse the same web files (section 6).

### 2.3 Module inventory (web/MODULES in app.js:2860-2896, by area)
Telegram: tglogin, tgsearch, telegram, tgplay, tg (+ vendor gramjs 2.26.21). Catalogue/search: catalog, matcher, epmatch, hub (search page), aisearch, searchui, imgnorm, metaindex (open catalogue `catalog/v1`), mysources, sources (223 KB, source rows + resolvers), rd, rdv, torrent, p2p. Playback: player (264 KB), compat (avplayer vendor for MKV/HEVC/AC3/DTS), nativeplay, embedplay, startctl, skipintro, introfp/introstore/introdb/introwire, perf, netsched. Subtitles/AI: srt, subs (108 KB), subengine, aisubs, aicache, tmlib, audiofetch, airesolve, ai, aictx, aikeys, aiusage. Live: iptv, epg, radio, yt, topics, watch, library, services. Account/sync: backup, gdrive, transfer, users_ui, status, stats, devcheck, faultlog, sleep, sleepcore, help, srcedit, aio, result, helper.
Largest: `app.js` 270,704 B (3,793 lines), `player.js` 264,212 B (3,593), `sources.js` 223,068 B (2,973), `sleep.js` 147,512 B (1,922), `mysources.js` 117 KB, `subs.js` 108 KB, `style.css` 123,443 B.

## 3. Kodi build

| Add-on | Role | Entry points |
|---|---|---|
| `plugin.video.nova` 9.4.9 (the hub, "TeleNova") | catalogue, sources, IPTV, radio, subtitles, sync, skin patching; requires `script.module.requests`, optional telescope (`addon.xml`) | `default.py` (1,324 lines; `router(p)` at default.py:959, `a=` dispatch; `ListItem`+`addDirectoryItem` at :130-139, `endOfDirectory` :162); `service.py` (2,224 lines, `xbmc.service`) |
| `plugin.video.telescope` 9.4.9 (TeleScope AI) | Telegram engine: login (`tgauth`, `tgclient`, `tgbots`), search/parse/match, source verification, RD / StremThru, torrent engine, AI backends (`gemini`, `claude`) | `default.py`, `service.py` (`start="login"`), `resources/lib/router.py`; ships Windows `.dll` helpers (`resources/bin/win-x64/x86`, source `src/native/tnige.c`) |
| `plugin.program.novawizard` | first-run wizard / build installer UI (`tnprogress.py`) | `default.py` (389 lines total) |
| `repository.telenova` | Kodi repo pointing at the GitHub Pages `repo/` | `addon.xml` only |
| `resource.uisounds.nova` 1.0.0 | UI sound pack | |

- Service loop: `service.py` `main()` at :1593; shared `monitor()` created on the main thread (:1594); worker loops all use `waitForAbort` (e.g. :1683-1708, :1815 `autosync.loop`); `Player(xbmc.Player)` class :1100 handles play events (AI-subtitle `Flow` class :101, align job :861, sleep-watch receiver :1225); `Monitor(xbmc.Monitor)` :1563. Boot patches the skin each start (`skinpatch.keyboard_complete` :1607).
- Where lists/windows are built: ordinary Kodi directory listings (`default.py:130-162`) rendered by the **skin** (`skin.fentastic`, third-party, shipped inside the build zip; skin XML is NOT in the repo - only our patches/includes are). Custom windows are rare: `xbmcgui.WindowDialog` in `transfer.py:1151`, `weblink.py:80`, `webpair.py:105`. Skin custom windows `resources/skin/Custom_1190_BNLiveBar.xml`, `Custom_1191_BNAiPre.xml`, `Custom_1192_BNSkip.xml`, `Includes_VideoOsdBN.xml`, `Includes_BNV8.xml` (11,672 B).
- Skin patching: `resources/lib/skinpatch.py` (880 lines) is pure Python string/regex surgery on fentastic XML, idempotent, run by `service.py` at start and by `Clean-Build.ps1` step 5. `apply()` (skinpatch.py:15) runs steps `expr_fixes, focus_label, wellformed, depth, includes_fix, top_sub` then `bn_player` (:188), `v8_info` (:253, copies `Includes_BNV8.xml` and registers it in `Includes.xml`, BN_InfoV8 rating ring), `keyboard_buttons/complete` (:349,:407), `default_views` (:382), `home_layout` (:841), `notification` (:790). Related: `subspatch.py` (All_Subs guards v11-v18), `idanpatch.py` (Idan+ timeouts), `depov.py` (POV removal), `bnthemes.py`/`branding.py`. Textures: `src/tools/bn_textures.py` (225 lines, Pillow, deterministic) writes 23 `v8_*.png` 4K masters + `_hd` twins into `resources/skin/icons/`; `skinpatch.bn_player` copies them to `<skin>/media/bn/` (bn_textures.py:1-4,167).
- Settings: `resources/settings.xml` (Kodi settings UI) + user-state JSON/`.nvp` in profile; defaults and home rows applied by `src/tools/build_config.py` (230 lines, edits skin XML / userdata / sqlite in the staged home); `resources/preset.nvp`, `build.nvp` (the 48 MB of `.nvp` in the nova zip, 48,035,292 B = 68% of its size) - contents not opened (may hold profile data).
- Kodi-side twins of web modules (same logic ported): `syncdoc.py`/`syncdoc.js`, `sleepcore.py`/`sleepcore.js`, `epmatch`, `matcher`, `srcgroups`, `iptv`, `radio`, `ai*`, `introstore/skipintro`.

## 4. Worker (`worker/index.js`, Cloudflare, optional)
Routes (index.js): `/ping` :106, `/tgapp` :112, `/ai` :121, `/arelay/*` :132, `/drop[/id]` :135, `/aio/<64hex>` :159, `/link/<32hex>` :186, `/sleep/*` :210, `/intro/*` :214, `/xfer/*` :216, plus an allowlisted relay (`ALLOW` :13; secret headers only to their own hosts :32; `README.md`: api.real-debrid.com, StremThru hosts, ktuvit.me, epgshare01.online, youtube innertube). Origin allowlist `ALLOW_ORIGINS` (wrangler.toml). Deployed name `telenova-helper.hmi-analyzer.workers.dev` (referenced in 11 web files). Stateless relay + small KV-style mailboxes (inf from route set).

## 5. External APIs / engines (grep of hostnames in web/*.js and src py; file lists are by module name)

| Service | Used for | Where |
|---|---|---|
| TMDb (api.themoviedb.org, image.tmdb.org) | catalogue, posters, detail; user key | web `app.js`, `watch`, `aisearch`; Kodi `default.py`, telescope `meta.py`(inf) |
| Cinemeta (v3-cinemeta.strem.io), metahub images | metadata fallback | web `metaindex, catalog, sources, status`; nova lib |
| TVmaze, Wikidata, AniList, Wikipedia, archive.org | open catalogue / metadata, public-domain video | `metaindex`, `stats`, `hub`, `catalog`, `sources` |
| Telegram MTProto (GramJS vendored web; Telethon-like `tgclient.py` Kodi) + `t.me` links | main source | web `tg, tglogin, telegram, tgsearch, tgplay`; telescope `tgauth/tgclient/tgbots` |
| Real-Debrid (api.real-debrid.com), Torrentio (torrentio.strem.fun), StremThru (13377001, elfhosted) | torrent/debrid sources | web `rd, rdv, sources, services`; telescope `realdebrid.py`, `stremthru.py`, `torrent.py`, `torengine.py` |
| Cloudflare Worker `telenova-helper` | CORS relay, mailboxes (sleep/intro/xfer/aio/link) | 11 web files; nova `weblink/webpair/sleepsync/...` |
| OpenSubtitles API, Ktuvit, Wizdom, yifysubtitles, All_Subs add-on | subtitles | web `subs`; nova `subsnet/subspatch/ktuvitauth` |
| Google Gemini (generativelanguage.googleapis.com), Anthropic (api.anthropic.com), translate.googleapis.com | AI subtitles / search / translation | web `ai, aisubs, services, catalog`; nova `aieng, aigem, claude`; telescope `gemini, claude` |
| YouTube (innertube + `youtube-nocookie` embeds), Dailymotion, Vimeo | video sources / embeds | web `yt, embedplay, player, aisearch`; nova `yt/ytport/ytlive/dm` |
| IPTV: iptv-org.github.io, mako, cybercdn, redge, reshet, ynet, walla RSS; EPG epgshare01 -> `web/data/epg_il.json` (workflow `epg.yml`, every 6 h) | live TV | web `iptv, epg`; nova `iptv.py, epg.py, livefail.py` |
| radio-browser.info (de1/de2/nl1/fi1) | radio | web `radio`; nova `radio.py` |
| Google Drive API + OAuth (googleapis.com, oauth2) | backup / sync | web `gdrive`; nova `gdrive*` |
| theintrodb.org | intro/skip data | web `introdb` |
| speed.cloudflare.com | speed tests | web `status, sources`; nova `speedtest.py` |
| jsdelivr CDN (hls.js, others) | web player libs | web `app.js:2346`, `compat, transfer, tg, p2p` (SRI-pinned per MODULES.md rule) |
| GitHub Pages (`bennymat93.github.io/TeleNova/`) | web app, `repo/`, `catalog/v1`, EPG data, updates | everywhere |
Vendored: `web/vendor` (gramjs-2.26.21.min.js, fflate-0.8.2, avplayer-1.3.1 + lazy chunks). Playback engines: HTML5 `<video>` + hls.js, avplayer (WASM) for MKV/HEVC/AC3/DTS, native player bridge in app shells, Kodi's own player in Kodi.

## 6. Android and other shells
- `android/app/.../MainActivity.java` 929 lines: WebView loads `https://bennymat93.github.io/TeleNova/web/` + hash (MainActivity.java:77-78,185,199,478), web files packed in the APK and served as that origin; `sync_web.gradle` (applied build.gradle:50) copies `web/` into assets. Helpers: `NativePlayer`, `OfficialPlayer`, `HelperRelay`, `MediaRelay`, `Updater`, `AdBlock`, `FilesActivity`, `Storage`, `Scanner`; JS bridge `assets/shell.js`.
- Versions are stale: `android/app/build.gradle:19-20` versionName `8.0.2`; `apk/version.json` 8.0.2 (apk last committed Dec 3 2026); `android/VERSION` 6.7; `ios/` and `mac/` carry 8.0.2 artifacts; web is 9.4.9.
- iOS/macOS apps built by `.github/workflows/ios-app.yml`, `mac-app.yml` (macos-latest; xcodegen `project.yml`); Windows: `windows/TeleNova-Setup.cmd`. Per memory note, macOS runners are the owner's (noctua) - do not re-enable if disabled.

## 7. Build, packaging, release
1. `python src/tools/bump.py X.Y.Z "news"`: rewrites 4 `addon.xml`, build marker in `src/qa/Clean-Build.ps1`, README table, zip links in `index.html`/`web/app.js`, deletes old root `repository.telenova-*.zip` except 3.1.0 (bump.py:1-41). It does NOT touch `web/version.js`, `sw.js`, `android` or `apk/version.json` (inf from the code read; `version.js:4` is 9.4.9 so another step sets it).
2. Stage a Kodi home, then `src/qa/Clean-Build.ps1 -Root <stage> -Src src` (clean-up of unused add-ons, copies the 4 add-ons, writes build_addons list, runs `depov/subspatch/skinpatch/idanpatch` on the staged skin, step list at Clean-Build.ps1:1-55).
3. `src/tools/build_config.py <stage>` (defaults, home rows, labels).
4. `python src/tools/package.py <stage>`: zips add-ons to `repo/<id>/<id>-<ver>.zip` (fixed timestamps, deterministic), rewrites `repo/addons.xml` + `.md5`, splits the staged home into `build/TeleNova-<ver>.zip.partN` (<95 MB parts) + `build.json` (package.py:1-8,18).
5. Commit + push to `gh-pages`, then check `https://bennymat93.github.io/TeleNova/repo/addons.xml` (CLAUDE.md "Releases"). This branch v10 was cut from gh-pages.
- Workflows (`.github/workflows`): `catalog.yml` (daily 09:30 UTC light, weekly full; builds `catalog/v1`, size-guarded to keep the site < 900 MB), `epg.yml` (every 6 h), `ios-app.yml`, `mac-app.yml`. Both data jobs share concurrency group `pages-data`.
- Tests: web `python src/qa/web/run_web_tests.py` (fixtures from the build's own py, node `t_*.js` x113, repack, mixed-loop, static checks); Python `src/qa/t_*.py` (about 150 files; many need live Kodi on 9090 via `kodi_rpc.py`); worker `worker/test.mjs`; live helpers `qa_live.ps1`, `deploy_local.py`. FORBIDDEN here: `qa_all.ps1`, `qa_fast.ps1`, `t_quiet_live.py`.

### Sizes (sizes.py, measured)
| Artifact | Bytes | Files |
|---|---|---|
| `plugin.video.nova-9.4.9.zip` | 69,315,673 (uncompressed 70.8 MB) | 787; `.nvp` 48,035,292, `.png` 12.2 MB, `.jpg` 8.1 MB, `.py` 567,830 |
| `plugin.video.telescope-9.4.9.zip` | 1,137,953 | 60 |
| `plugin.program.novawizard-9.4.9.zip` | 735,703 | 5 (jpg/png 728 KB) |
| `repository.telenova-9.4.9.zip` | 728,932 | 3 |
| `resource.uisounds.nova-1.0.0.zip` | 131,622 | 10 |
| `build/TeleNova-9.4.9.zip.part0 / part1` | 99,614,720 / 5,834,087 (build.json size 105,448,807) | 2 parts, sha in `build.json` |
| `repo/` dir 70 MB, `build/` 101 MB, `web/_samples` 44 MB (git-excluded via `.git/info/exclude:9`) | | |

## 8. Web start-up measurements (this PC)
How: `npm i playwright-core` into `%TEMP%\pw` (outside repo); `node src/qa/v10/web_startup.mjs --pw "%TEMP%\pw" --runs 3 --cpu 1,4,6 --json out.json`. The script serves `web/` with `python -m http.server` on a free 127.0.0.1 port (HTTP/1.0, NO compression), launches installed Edge 158.0.4370.61 headless via CDP, fresh profile per cold run, idle 16 s, then forced GC for heap. cpu N = CDP CPU throttle (1 = none). Raw JSON of this run: `%TEMP%\startup.json` (not kept in repo).
Caveats: (a) fresh profile = first-run home (no TMDb key, no Telegram, no cached art), so "home" is the first-run home, not a populated one; (b) wire bytes are uncompressed (GitHub Pages gzips, real transfer smaller; gzip sizes from `sizes.py`); (c) the SW is not active on http://127.0.0.1 (`sw:false`), so "warm" = HTTP disk cache only (59 requests from disk cache) and a real PWA repeat visit (SW cache) was not measured; (d) localhost has ~0 latency, so a real network adds RTTs for 34+ scripts (inf).

| Metric (median of 3 cold runs) | cpu x1 | cpu x4 | cpu x6 | warm (cpu x1, 1 run) |
|---|---|---|---|---|
| DOMContentLoaded ms | 419 | 947 | 2002 | 289 |
| load ms | 488 | 1310 | 2575 | 399 |
| first paint = FCP ms | 164 | 324 (FCP; FP 260) | 580 (FP 564) | 180 |
| "home" (first real element in #view + rail links) ms | 474 | 964 | 1922 | 388 |
| "homeFull" (home settled) ms | 1796 | 2463 | 3548 | 1525 |
| long tasks (count / total ms / longest ms) | 1 / 79 / 79 | 6 / 774 / 344 | 10 / 1948 / 761 | 2 / 134 / 82 |
| wire bytes total | 3,194,417 | 3,194,409 | 3,194,404 | 406,494 |
| JS heap used after idle + GC | 3.81 MB | 3.81 MB | 3.81 MB | 3.80 MB |
Run-to-run spread is large (cpu x4 run 3: load 5890 ms, homeFull 5188 ms; cpu x6 run 2 load 4615 ms) - there are outliers, probably the network-blocked external calls (inf), so use medians.

Detail of one cold run (cpu x1 detail): requests = 1 document 15,042 B; 34 scripts 1,632,223 B; 3 stylesheets 152,129 B; 16 images 310,600 B; 6 fetch 817,565 B; before `load` 33 requests / 1,311,999 B; until home 54 requests / 2,164,126 B. Scripts fetched at home: the 22 eager + 12 more (the log shows `aio.js` among them; the rest are not named in my output). DOM nodes ~1,994, listeners 142-164, inline `localStorage` 4 keys / 93 B. Hosts besides local: archive.org 10 requests 266-357 KB, radio-browser de1 (139,793 B on one run, failed on another), cdn.jsdelivr.net 1 (103,563 B), plus Israeli-channel logos/streams (kan.org.il, glz.co.il blocked by ORB/NotSameOrigin: console errors at first-run home).
Finding (decision-relevant): even on a first-run home the page loads ~0.8 MB of fetch data (archive.org + radio-browser + jsdelivr) before the user did anything; `homeFull` is ~3.7x `home` at cpu x1 (1.8 s vs 0.47 s).

## 9. Dead-looking code and structural inconsistencies (file:line)
Check scripts were ad-hoc Python/grep (textual references only; dynamic names may be missed -> candidates, not proofs).
1. `Includes_BNV8.xml` at repo root: 0 bytes, untracked; the real file is `src/plugin.video.nova/resources/skin/Includes_BNV8.xml` (11,672 B). Stray (also untracked `test.mjs`, `src/App.test.tsx` at root, `design/`).
2. `web/sleepcore.js`: referenced only by `web/sw.js` precache (grep of `web/*.js`: no loader in `sleep.js`/`app.js`; MODULES list app.js:2860-2896 has no `sleepcore` key) - looks unloaded on web. The Python twin `sleepcore.py` is used. (Candidate dead file, 1 of the 82.)
3. 11 byte-identical modules duplicated in both add-ons' `resources/lib`: `aictx aierr airules claude listfocus netfix qr srcgroups tnperf tnperfrec tnprogress` (compare run; `common.py` differs). Drift risk; every edit must be made twice (the working tree already shows `tnperf.py` modified in both).
4. Stale release artifacts: `apk/` 8.0.2 and `ios/`, `mac/` 8.0.2 zips/ipa vs 9.4.9; `index.html:56` links `mac/BN-Stream-macOS-8.0.2.zip`; `android/VERSION` 6.7; root `repository.telenova-3.1.0.zip` kept deliberately (bump.py:36-41). `android/WEB_CHANGES_NEEDED.md`, `android/research`.
5. `web/MODULES.md:11-12` says only "WP-0" edits `app.js` / "WP-3" edits `sw.js` and that `sw.js` "already precaches every file name below": historical work-package rules, stale for a single-owner repo; and MODULES.md names a smaller module set than `app.js:2860-2896` (e.g. no `sleep`, `stats`, `devcheck`).
6. `web/app.js:2896-2897` MODULES comment lines glued: `p2p: ... // 7.2 ... // 7.0.2: Real-Debrid link verdicts (window.TNRdv)` - a misplaced comment (cosmetic).
7. Two overlapping module lists must agree by hand: `MODULES` in `app.js:2860` and `MODULES`/`SHELL` in `sw.js:8-47` (sw skips missing files silently: sw.js comment) - e.g. `sealed.js`, `gdrive_cb.js`, `epg` entries exist in only one (`gdrive_cb.js`, `sw.js` not precached by design). No test noted that compares them (inf).
8. `bump.py` does not update `web/version.js`, `apk/version.json`, android/iOS/mac versions -> the version is set in several places (version.js:4, 4 addon.xml, Clean-Build.ps1 marker, README, index.html, app.js).
9. `src/qa/` holds 4 agent scratch folders (`agentA/B/C`, with `agentC__*` temp dirs) and `__pycache__` dirs in `src/` (0 tracked in git; present on disk) - clutter; many one-off `t_*bug*`/`t_kodi70x` tests (inf stale).
10. `web/_samples` 44 MB of test media and `web/tests` 2.4 MB sit inside the deployed web folder (samples git-excluded, tests tracked: `web/tests/matcher.test.html`, `tg_cases.json`) -> deployed to Pages (inf for tests).
11. Repo/Pages weight: `.git` 4.2 GB and `build/` 101 MB + `repo/` 70 MB + `catalog/` 101 MB + `ios/` 215 MB under one Pages site (catalog.yml guards a 900 MB site budget).
12. `plugin.video.nova.zip` is 68% `.nvp` data blobs (`resources/build.nvp`, `preset.nvp`) and carries `cacert.pem` (131,827 B) and `gdrive_client.json` (not opened): packaging of data inside a code add-on (inf: intended as the in-build preset).
13. Eager load includes AI / help modules not needed for first paint: `ai.js` (81 KB), `help.js` (50 KB), `aictx.js`, `aiusage.js`, `aikeys.js` are in the 22 eager tags (index.html:45-49) while `MODULES` loads other AI modules lazily (inf: candidate to lazy-load).
14. `theme.js` is a blocking script (index.html:30, no `defer`) - intended to avoid theme flash.
15. Kodi side cannot restyle lists beyond skin patching: no custom list windows (only 3 `WindowDialog`s) - this is the structural reason Web and Kodi differ in look; see skinpatch string surgery (`skinpatch.py` 880 lines of regex edits on a third-party skin).

## 10. Re-run commands
- Static sizes: `python src/qa/v10/sizes.py [--json out.json]`
- Web start-up: `mkdir %TEMP%\pw && cd %TEMP%\pw && npm init -y && npm i playwright-core`, then `node src/qa/v10/web_startup.mjs --pw %TEMP%\pw --runs 3 --cpu 1,4,6 --json out.json` (~6 minutes; uses 16 s idle per run).
- Dead-code candidates: the Python check is inline (section 9); web check = file stem not in `MODULES` keys, not in `index.html`, no quoted reference in other `web/*.js`.
