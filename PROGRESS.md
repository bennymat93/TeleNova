# BN Stream V10.0 - progress (branch `v10`)

This file is the V10 state. `docs/PROGRESS.md` is the older programme log (9.x) and stays as it is.
Released and live: web + Kodi 9.7.8 (V10 interface still behind `ui_v10`; preview at /TeleNova/web-v10/).

## Current phase

**Phase 2 complete - waiting for the owner's approval of the plan** (`docs/v10/PLAN.md`, section 8 holds the decisions).
Phases 0 (inventory + measurement), 1 (research) and 2 (design direction, pipeline plan, master plan, review) are done
with the gaps listed below. No product code of V10 exists yet; the only code changes are the measurement tools.

## Decisions made so far (one-line reasons)

| Decision | Reason |
|---|---|
| Design direction "Kav": flat planes, one amber line that carries state, paper focus ring | only direction of the three drawn natively by both the browser and Kodi; best focus contrast on a washed 720p panel in the generated table |
| One token source (`bn.tokens.json`, DTCG shape) + in-repo Python generator | repo tooling is Python, no Node toolchain exists; drift between hand-kept files is the current problem |
| Shared resolver = one specification, twin `linkcore.js` / `linkcore.py`, shared JSON vectors, no network inside the core | tokens stay on the device; works on cheap boxes; the repo already keeps twins this way (`sleepcore`, `syncdoc`) |
| Correctness before speed: pack file matching and orphan cleanup first | owner priority 1 "nothing broken"; the bench shows the wrong episode playing 0/5 correct |
| Pre-resolve only the top / focused row; never `instantAvailability` | 250 requests / minute per account; the endpoint is not in the RD docs |
| Readiness marks only from a kept verdict; Home never searches per card | a wrong "ready" is worse than none; a search + RD probe per card is not affordable |
| Rate budget 100 calls / minute per device; a device deletes only torrents it added | the RD account is shared by the owner's devices |
| Kodi: BN-owned windows for 6 screens inside the add-on, Fentastic stays for the rest | identical look without writing a whole skin |
| V10 CSS may not raise the browser-engine floor of 9.4.9; focus is plain `:focus` | old TVs are a stated goal |
| Web preview gets its own storage namespace and bumped pushes | it shares the origin with the live app; repo rule "every push raises the version" |
| Removals (8 theme packs, WebTorrent rows, dead files) default to "do not remove" until the owner answers | owner rule: 10-minute default never deletes a feature |

## Open items

1. **Owner approval of the plan** and decisions D1-D14 (`docs/v10/PLAN.md` section 8).
2. Commit the Phase 0-2 output (the orchestrator commits; list in "Where everything lives").
3. Not done / not verified in Phases 0-2 (full table: PLAN section 1.6):
   - no real latency of any kind (no account; `bench/live.js` never ran);
   - no Telegram first frame, web or Kodi, so "as fast as Telegram" is not demonstrated;
   - no `player.js` first frame (bench uses a bare `<video>`); no Kodi first frame;
   - 0 Kodi screenshots (local Kodi runs build 6.6.1; screenshot folder unset); `kodi_shots.py` capture path never ran;
   - no "before" capture of the link list, light theme, Russian, logged-in screens;
   - research not done: leading streaming UIs, 10-foot sources, resolver add-ons' code and licences;
   - Kodi skinning facts marked [K] (kodi.wiki 403); playback from an add-on window untested;
   - nothing was checked in an old browser engine or on a real TV / box;
   - bench has no live / HLS, My sources, Archive rows and one RD client only.
4. First steps after approval, in parallel: K0 (Kodi spike, needs D5), U1 (tokens), P0 (finish measurement).

## Where everything lives

| What | Path | In git? |
|---|---|---|
| Master plan (final, with review log) | `docs/v10/PLAN.md` | to commit |
| Short findings table | `docs/v10/FINDINGS.md` | to commit |
| Phase 0 reports | `docs/v10/phase0/01..06-*.md`, `02-shots-index.md` | 06 to commit, rest committed |
| Phase 1 research | `docs/v10/phase1/11-*.md`, `13-*.md` (there is no 12) | committed |
| Phase 2: design, pipeline plan | `docs/v10/phase2/21-design-direction.md`, `22-pipeline-plan.md` | to commit |
| Design mock (source / with Rubik inlined) | `docs/v10/phase2/mock.html`, `mock-owner.html` | to commit |
| Token prototype | `docs/v10/phase2/tokens-example/` | to commit |
| Web baseline probe logs (14 files) | `docs/v10/baseline-logs/` | to commit |
| Web baseline screenshots, 467 PNG, 216 MB | `design/v10/baseline/` | **not committed** - regenerate (below) |
| Screenshot walker + routes + mocks | `src/qa/v10/shots.mjs`, `routes*.json`, `mock_tmdb.mjs`, `mock_media.mjs` | committed |
| Kodi screenshot script (capture untested) | `src/qa/v10/kodi_shots.py` | committed |
| Sizes, start-up measurement | `src/qa/v10/sizes.py`, `web_startup.mjs` | committed |
| Link benchmark + baseline | `src/qa/v10/bench/` (`bench.js`, `mock.js`, `run_kodi.py`, `live.js`, `baseline.json`, `baseline.md`) | baseline files modified - to commit |
| Mock font inliner | `src/qa/v10/mock_embed.py` | to commit |
| Timing instrumentation (off by default) | `web/perf.js`, `web/sources.js`, `web/player.js`; `tnperf.py`, `tnperfrec.py` (nova + telescope twins), `slowwatch.py`, `router.py`, nova `settings.xml`; tests `src/qa/t_tnperfrec.py`, `src/qa/web/t_perf_debug.js`, `src/qa/web/run_web_tests.py` | to commit |
| Not ours / leave alone | root `Includes_BNV8.xml` (0 bytes), `test.mjs`, `src/App.test.tsx`, `build/TeleNova-9.4.9.zip` | untracked; D9 decides |

## Commands

One-time tools outside the repository (Playwright, about 300 MB):
```
mkdir %TEMP%\bn-v10-pw && cd %TEMP%\bn-v10-pw && npm init -y && npm i playwright && npx playwright install chromium
```

Screenshots of the working tree (the same command makes the "after" set with another `--out`):
```
python -m http.server 8792 --bind 127.0.0.1 --directory web
node src/qa/v10/shots.mjs --base http://127.0.0.1:8792/ --out design/v10/after --routes src/qa/v10/routes.json --viewports 360x800,768x1024,1366x768,1920x1080,3840x2160,1920x1080:tv,3840x2160:tv --lang he
node src/qa/v10/shots.mjs --base http://127.0.0.1:8792/ --out design/v10/after --routes src/qa/v10/routes_mock.json --mock src/qa/v10/mock_tmdb.mjs --viewports 360x800,1920x1080,1920x1080:tv --lang he
node src/qa/v10/shots.mjs --base http://127.0.0.1:8792/ --out design/v10/after --routes src/qa/v10/routes_comp.json --viewports 360x800,1920x1080,1920x1080:tv --lang he
```

Regenerate the 9.4.9 baseline when `design/v10/baseline/` is missing (serve the released tree, same three commands
with `--out design/v10/baseline`):
```
git worktree add %TEMP%\bn-949 ac80bdb5
python -m http.server 8792 --bind 127.0.0.1 --directory %TEMP%\bn-949\web
```
Compare the new `_log.*.json` files with `docs/v10/baseline-logs/`.

Start-up and sizes:
```
python src/qa/v10/sizes.py
node src/qa/v10/web_startup.mjs --pw %TEMP%\pw --runs 3 --cpu 1,4,6
```

Link benchmark (simulated; about 11 minutes; `--baseline` rewrites `baseline.json` / `baseline.md`):
```
node src/qa/v10/bench/bench.js --runs 5 --pw %TEMP%\pw
node src/qa/v10/bench/bench.js --only rd --no-kodi
```
Real-account run - **owner only**; the token is typed by the owner and never shown to an agent:
```
copy src\qa\v10\bench\links.example.json src\qa\v10\bench\links.local.json
$env:TN_RD_TOKEN = "<owner types it>"
node src/qa/v10/bench/live.js --runs 5 --pw $env:TEMP\pw
```

Mock for the owner (after editing `mock.html`):
```
python src/qa/v10/mock_embed.py
```

Tests that must stay green: `python src/qa/web/run_web_tests.py`, `python src/qa/t_tnperfrec.py`,
`python src/qa/t_tnperf.py`, plus the unit list in `src/HANDOFF.md` before a release.

Kodi screenshots (only after the owner agreed to update the local Kodi, D5; Kodi must be idle):
```
python src/qa/v10/kodi_shots.py design/v10/kodi-baseline --start --set-path
```
Never run `src/qa/qa_all.ps1`, `qa_fast.ps1` or `t_quiet_live.py`.

## How to resume after a context reset

1. Read the project rules (`CLAUDE.md`), then this file, then `docs/v10/PLAN.md` sections 7 (steps), 7a (gates),
   8 (decisions) and 10 (review log). `src/HANDOFF.md` has very long lines: search it, do not read it whole.
2. `git status` and `git log --oneline -10` on branch `v10`. Do not push; `gh-pages` is the live site.
3. If the owner has not approved the plan: ask for approval and the open decisions once, plainly. Removals (D1, D2,
   D9) stay "do not remove" without an answer; the other decisions take their default after 10 minutes and are
   logged in the table above.
4. If approved: start K0 (if D5 is yes), U1 and P0 in parallel. Each step is one flagged commit set and must pass
   its gate in PLAN 7a. After each step update this file (phase, decisions, open items) in the same commit.
5. Anything that cannot be done or verified is written here and in the plan as "not done", with the reason.

## Owner instructions after the plan was written (2026-12-08)
- Do not stop or ask at phase boundaries: go straight on to Phases 3 and 4 and onward; report only. Any question:
  wait 10 minutes, then decide in the way that improves the app, and record it here.
- Decisions D1-D14 of `docs/v10/PLAN.md` section 8: the stated DEFAULT of each is applied (decided by the agent under
  the rule above, 2026-12-08). Nothing that removes a feature or a source type is done without the owner: D1 keeps
  the 8 theme packs, D2 keeps WebTorrent rows and the Kodi engine order, D9 keeps the three files.
- Also in scope, after the Android app: an iOS version (step I). Web preview at `/TeleNova/web-v10/` (D4).
- Token economy without lowering quality: at most ~3-4 agents at once, cheap model only for mechanical work, never
  stop a running workflow for a change of instructions.

## Now running (2026-12-08): steps K0, U1-U4, P0-P10 (workflow `bn-v10-phase3-4`)

### K0 - Kodi spike: DONE, gate passed (2026-12-08). Note: `docs/v10/phase3/K0-kodi-spike.md`
- State: every [K] item and playback hook has a pass / fail with evidence (Kodi 21.3, Fentastic 1.0.25, this PC);
  Kodi baseline 41 / 41 screens in `design/v10/baseline/kodi/`. K1 may start. Kodi is left not running.
- Plan was wrong: the local Kodi already ran 9.4.9, not 6.6.1 (D5 = a 7-file refresh by `deploy_local.py`).
- Fail -> fallback: add-on fonts (R1) -> skin `Font.xml` patch + TTF copy (proven in run2); add-on colour names (text
  vanishes) -> hex at build time, runtime colours by window property; add-on includes / `$VAR` / constants -> build-time
  expansion; small diffuse mask (ellipses) -> one mask per card shape; "close the window at onAVStarted" (drops out
  of fullscreen) -> the window stays open under the video (focus kept: id 500, position 10).
- Works: 9-slice planes / rings, pulse, progress, fixedlist rail, peek line, U+200F / isolates, window opened from a
  plugin call (322 ms), PlayMedia + setResolvedUrl with a handle, resume by `setResumePoint` (7.91 s for 7),
  `Player().play(url, li)`.
- Numbers (this PC only): first open 363 - 373 ms, reopen 196 - 200 ms, 200 items 3 - 12 ms, press -> onAVStarted
  1208 - 1459 ms (local clip), FPS 52.6 - 60.5 at the 60 Hz cap; dead local address heard after 533 ms, dead http
  address after 51.5 s, `setResolvedUrl False` never heard; player callbacks do not arrive in a bare `Event.wait`.
- Decisions: capture by the `TakeScreenshot(<file>)` builtin through the test add-on (`kodi_shots.py --via-addon`),
  because it needs no Kodi setting; build-time expansion instead of skin-installed includes, because BN windows then
  do not depend on a patched skin.
- Firm cost: **K1 20 h (18 - 22), K2 16 h (14 - 18)** - tables in the note, section 3.
- Not verified: any TV box (frame rate, memory), right-to-left rail order, the real TeleNova play routes from a
  window (would play the owner's content), Kodi's own bookmark resume, other skins, Rubik glyphs in Kodi, 16:9
  captures (the Kodi window here is 1879x1992).

## Step P0 - measurement finished, baseline v2 (2026-12-08) - DONE
- State: `src/qa/v10/bench/baseline.json` / `baseline.md` are now **v2**: 81 rows (59 of v1 + 22 new), N=5, every
  number SIMULATED (local mock, Edge 158 headless on this PC). Run: `node src/qa/v10/bench/bench.js --runs 5 --pw
  %TEMP%\bn-v10-pw --baseline` (14 m 46 s). Compare two runs: `node src/qa/v10/bench/compare.js before.json after.json`.
- Gate: (1) v2 equals v1 on all 59 shared rows (`compare.js`, band 15 % or 30 ms: same 59, slower 0, different 0);
  (2) Telegram and RD have a first frame from the same page (the real app page + `player.js`, median / worst ms):
  **Telegram `tg_file_page` 298 / 298** (message 141, part 0 at 266), **RD kept link `rd_kept_page` 107 / 121**,
  RD cold press `rd_cold_page` 773 / 803, plain MP4 111 / 124, MKV 113 / 170. Kodi `k_tg_file`: first 128 KB 267 / 292.
- New no-regression rows: `hls_live` list 50, first piece 138; `mysrc_direct` 95 / 131, frame 225; `mysrc_direct_key`
  frame 139; `ia_meta` 189 / 224, frame 319; `pre_resolved_press` resolve 530 / 558 (6 RD calls at the press);
  `next_episode` 685 / 697; `race_two` 1427 / 1442 (one after the other today).
- Orphans column (torrents left in the mock account that are in no ledger of the app): web `rd.js` info-hash rows
  leave **1 per press** (played, expired, dead, 12 s no-answer, `abort_mid_resolve`), `race_two` 2, `next_episode` 2
  (a second torrent for the same pack); Kodi leaves 1 on a played or expired press, 0 on uncached / dead; the `rdv.js`
  path leaves 0 (+1 kept in its ledger). `two_clients_rate` (2 x 30 presses): 240 calls, 0 x 429, but 22 of 60
  presses got no RD address (the app's own limiter fell back to the add-on address).
- Where the plan was wrong about the code: `web/rdv.js` already has a ledger (`rdv_added`), `sweep()` (24 h),
  `cleanup()`, `warm()`, `keepFresh()` and the sheet calls them (`sources.js` rdvKick) - "no ledger" is true only for
  `web/rd.js` and Kodi `realdebrid.py`; `TN` is frozen, so the Telegram stand-in replaces `web/tg.js` (served by the
  mock), not `TN.tg`; `app.js` registers no service worker on http, the bench page registers it as `tgplay.js` does;
  a media-server key goes into the address (`api_key=`), not a header; `iaBest` is not exported (the row uses a copy).
- Decisions: the page rows open `player.js` with `probe: null, pre: null` and one unmeasured start first (steady
  state, modules loaded) - simplest setup that is the same for Telegram and RD; RD page rows = Node-side resolve time
  + the page's press-to-frame (the RD provider is not driven inside the page); `two_clients_rate` raised from 20 to
  30 presses a device, because 20 stay under 250 calls and prove nothing.
- Product code touched (marks only, no behaviour): `web/sources.js` marks stage `rd` after `TNRdv.resolve` for an
  [RD+] row; nova `service.py` `onAVStarted` marks `av_started` (tnperf: once per press, silent without a press).
- Tests: new `src/qa/web/t_v10_bench.js` (26 checks, wired into `run_web_tests.py`): WEB TESTS OK; `t_tnperf.py`,
  `t_tnperfrec.py` OK; `undef.py src` clean; Python 3.8 syntax OK.
- NOT built / NOT verified: HLS first frame (hls.js is a pinned CDN file, not in the repository; the bench is
  offline) - `hls_live` stops at the first piece; MKV engine cost (Edge plays the H.264 + AAC MKV by itself, the
  compat engine never started); an embed row; a Kodi first frame (no player in the harness) and the nova
  `av_started` mark inside a running Kodi; `two_clients_sweep*` cannot show a broken link today (the sweep deletes
  only after 24 h: "A swept 0") - it is the frame for P2; every real number (owner, `live.js`).
- Next step must know: an orphan gate exists per scenario (`gate: 'orphans'` in `bench.js`; `abort_mid_resolve` fails
  on it today by design); `kept` = ids in `store.rdv_added` of the harness - a new journal key must be added to
  `ledger()` in `bench.js`; `pre_resolved_press` needs no edit when pre-resolve lands (it only opens the sheet the
  way `sources.js` does - new sheet work must be mirrored in `sheetOpen()`).

## Step U1 - tokens, generator, Rubik, `web/tokens.css` (2026-12-08) - DONE

State: gate passed (`tokens_build.py --check` 0 failures; `run_web_tests.py` OK; screenshots: see numbers; link-list
"before" exists). Nothing visible changes: `tokens.css` declares only `--bn-*` custom properties and three font
faces; no flag is needed for it and rollback = remove the one `<link>` in `web/index.html`.

Built
- `src/design/bn.tokens.json` (the single source) -> `python src/tools/tokens_build.py` -> `web/tokens.css` and
  `src/design/out/` (Kodi `colors_bn_dark.xml`, `colors_bn_light.xml`, `Font_bn.xml`, `Includes_Tokens.xml`,
  `textures.json`, `contrast.md`). `--check` writes nothing and fails on: a contrast gate, a stale output, a missing
  font file, an alias that names nothing. **Add `python src/tools/tokens_build.py --check` to the release recipe**
  (HANDOFF was not edited by this step).
- Rubik 2.300 static Regular / Medium / Bold: TTF + `OFL.txt` in `src/design/fonts/`, WOFF2 in `web/fonts/`
  (69.7 / 70.4 / 70.4 KB from 207.6 / 208.2 / 208.3 KB), packed by `src/tools/woff2_pack.mjs` (Node's Brotli, no
  install). Source of the files: the `@expo-google-fonts/rubik` 0.4.2 package already on this PC - nothing was
  downloaded. The licence names no Reserved Font Name.
- `web/index.html`: `<link rel="stylesheet" href="tokens.css">` before `style.css`; `web/sw.js`: `tokens.css` in the
  tolerant `MODULES` list.
- Tests: `src/qa/web/t_tokens.js` (31 checks) and `src/qa/t_tokens.py` (24 checks), both wired into
  `run_web_tests.py`.
- Link-list "before": `src/qa/v10/mock_links.mjs` + `routes_links.json` put the bench mock's Stremio add-on behind
  the invented host `https://bench-addon.test`, so the sources sheet draws 3 rows with no account.
  `design/v10/baseline/{360x800,1366x768,1920x1080,1920x1080-tv}/links-movie-mock.png` (not committed, like the rest
  of `design/`); probe log `docs/v10/baseline-logs/_log.he.links.json`. Regenerate:
  `node src/qa/v10/shots.mjs --base http://127.0.0.1:8792/ --out design/v10/baseline --routes src/qa/v10/routes_links.json --mock src/qa/v10/mock_links.mjs --viewports 360x800,1366x768,1920x1080,1920x1080:tv --lang he --logtag links`
  The title-page "before" already existed (`title-movie-mock.png`, `title-tv-mock.png`); `design/v10/baseline/` was
  present, so it was not regenerated.

Decisions (one-line reasons)
- The `@font-face` family is **"BN Rubik"**, not "Rubik": `style.css:1136` already names "Rubik" for the nova pack
  and resolves it to a device font today; a face called "Rubik" would change those screens. Use `var(--bn-font)`.
- No `color-scheme` and no `data-scheme` in `tokens.css` (the prototype had both): light / dark follow the app's
  existing `html[data-theme]`, and the file must style nothing.
- Alias block (`--bg:var(--bn-bg)` ... 32 old names) sits under `html:root[data-ui="v10"]`; nothing sets `data-ui`
  yet, so it is inert. **U2 sets that attribute from the `ui_v10` flag.** Measured in the page: with the attribute
  on and the default theme pack active, the pack's own rule (`theme.js`, same specificity, later in the document)
  still wins - this is D1's default ("old packs render the old CSS"); the alias takes effect only where no old pack
  rule applies. U2 decides how the Kav default is selected (a pack id of its own, or no pack attribute).
- Kodi outputs stay in `src/design/out/` and are not copied into the add-on: K0 / K1 decide where add-on windows
  read fonts and colours from, and the TTFs would add 624 KB to the add-on zip.
- Fonts are not in the service-worker precache: nothing uses them yet (0 font requests at start, measured); add them
  in the step that first uses `--bn-font`.
- 6 old font sizes map to 5 new ones (`--fs-1` and `--fs-2` both -> `label`).

Numbers (m = measured here; the PC was under load from the other two tracks)
- `tokens_build.py --check`: 19 colours x 2 themes, 42 contrast checks, 7 outputs, 0 failures. Hex values equal the
  table in phase2/21 section 3.
- Screenshots, the same tree served twice, with and without the `<link>`, 222 shots each (52 routes at 360x800,
  1366x768, 1920x1080-tv; 9 mock routes x 3; 20 component routes x 2; link list x 2; 3 English): **198 pixel-identical;
  24 differ**. All 24 were re-captured twice per tree: every one of them also differs between two runs of the same
  tree (search results, status, topics, radio, player error, offline home, mock home / hub - timing and network
  dependent screens), and 11 of them have an identical with / without pair. No difference is attributable to the
  change. Probe logs with / without: page errors 0 / 0, horizontal overflow 0 / 0, console errors 102 / 105.
- Start-up (`web_startup.mjs`, Edge 158, median of 3 cold runs; with -> without the link), three pairs:
  pair 1: DCL x1 117 -> 126 ms, x4 621 -> 664, x6 1459 -> 1543; home usable x1 157 -> 167, x4 629 -> 673, x6 1472 -> 1657.
  pair 2 (PC heavily loaded, runs 4-5x slower): DCL x1 265 -> 123, x4 1681 -> 619, x6 6838 -> 8356.
  pair 3 (loaded): DCL x1 406 -> 378, x6 6163 -> 7188; home usable x1 412 -> 415, x6 6438 -> 7218.
  The noise between runs is far larger than any effect; gate G-b (not worse by more than 10 %) holds in pair 1 and
  cannot be decided from pairs 2-3. Fixed cost, exact: +1 request, +3.6 KB (`tokens.css`), +1 DOM node; 0 font bytes.
- Fonts in Chromium (Playwright build): the three faces load (`document.fonts.load` -> `loaded`), Hebrew + Latin +
  Cyrillic + the shekel sign render in all three weights.

Not verified
- The WOFF2 files on Safari, Firefox and old TV engines (they use the untransformed glyf / loca form the format
  allows; only current Chromium was tried). Gate G-g (old Chromium build) was not run - it belongs to U2 / U3.
- Start-up on a quiet machine (see above); nothing on a real TV.
- The Kodi outputs are generated but not loaded by any window (K1).
- The "before" link list was captured from the working tree of branch `v10` at the time (9.4.9 plus the debug-flag
  timing code of phases 0-2), not from a checkout of the 9.4.9 tag; one row still shows "checking" in some shots.

## V10 P1 - link core twins + file match (2026-12-08)
State: done, flag `match` (in `src/shared/linkspec.json`; per-device override `link_v10_match`, Kodi setting of
the same name; off = the 9.4.9 pickers). Default ON, as 22-pipeline-plan section 7 says ("default on once its bench
gate passes").
- New: `src/shared/linkspec.json` (flags, regexes, limits, error list, RD code / status tables, rank weights) and its
  generated copies `web/linkspec.js` + `telescope/resources/lib/linkspec.json` (`src/tools/linkspec_build.py`,
  `--check` in the tests); twins `web/linkcore.js` / `telescope/resources/lib/linkcore.py`: `matchFile`, `parseName`,
  `isEpisode`, `hintCheck`, `sizeOk`, error classes, `rank`. Shared vectors `src/qa/v10/linkcore/` (golden + match /
  rank / misc).
- Wired: web `rd.js` (`matchPick`; a pack without the episode is deleted at once, 0 orphans), `rdv.js` (`linkMatch`,
  `nameOf`; a row that names another episode fails with no RD call; "another episode" is not stored as a bad link),
  `torrent.js` / `p2p.js` (P2P verdict), `sources.js` passes the request as `want` (3 one-line edits); Kodi
  `realdebrid.py` (`_match`, both pickers) and `torrent.py` `pick_file`. New texts `rd_pack_no_match`,
  `rd_file_mismatch` in he / en / ru.
- Decision: linkcore is loaded without delaying the RD engine; only a press that names an episode waits for it
  (an awaited load in `engine()` cost 1 pre-check call and +75 ms in `abort_sheet_precheck` - measured, removed).
- Numbers (bench, simulated, N=5; flag off -> on): `rd_hash_pack_wrong_episode` 0/5 wrong_file, 1 orphan -> 5/5
  `pack_no_match`, 0 orphans, 599 ms instead of 725; `k_rd_hash_pack_wrong_episode` same (451 ms instead of 586);
  new rows `rd_hash_pack_want` / `rdv_pack_want` 0/5 -> 5/5 S01E03; `*_hint_wrong` / `*_absent` / `k_*_idx_wrong` /
  `k_*_absent` wrong_file -> `file_mismatch` / `pack_no_match` with 0 orphans; `rdv_pack_name_wrong` 619 -> 1 ms (no RD
  call). Unchanged against baseline v2: every other rd_ / rdv_ / torrent_ / abort_ / race_ / next_ / pre_ / k_rd_ /
  k_torrent row (`two_clients_sweep` 185 -> 217-233 ms is machine noise: HEAD measures 218 the same hour).
- Tests: t_linkcore.js (512), t_linkmatch.js (55), t_linkcore.py (326), t_linkmatch.py (20), WEB TESTS OK,
  t_rd_resolve / t_rd_precheck / t_torrent / t_tnperf OK, undef clean, Python 3.8 grammar OK.
Not verified: `rank` is built and vector-tested but not wired (P10); real RD / real packs (needs the owner's account);
the full-page rows were not re-run (P1 touches no page path but the press `want`); the Kodi settings.xml entry for
`link_v10_match` was not added (the override is read if present, default = the linkspec flag).

## Speed-up checkpoint - 08/12 10:35 (tag `pre-speedup-checkpoint`, commit 4ee5a5d1)

Owner's rule for this part: nothing done or running may be lost, cancelled, reverted or redone; safety beats speed.

Status of every step
- done (never redo): phases 0-2, K0, P0, U1, P1 (7a270363).
- in progress: U2 (new shell behind flag `ui_v10`) and P2 (link journal) - owned by the two agents of workflow
  `bn-v10-phase3-4`, run `wf_5bcd87e9-800`, working in the main checkout of branch `v10`. Their half-done files are
  saved in the commit "WIP: in-flight work saved at the speed-up checkpoint"; their own step commits follow it.
- not started: P3, P4+P5, P6, P8+P9, P10, U3, U4, review + fix (all queued inside the same workflow), G1-G3 + U5,
  U6, K1, K2, X, A, I, T, M, R.

Decisions and approvals that stand (do not ask again): one design direction "Kav"; defaults of D1-D14; no stop at
phase boundaries; every owner question waits 10 minutes, then decided here and recorded; Android and iOS apps are
part of V10; web-only publish of the new shell as soon as U2 passes its gate (flag off by default, `?ui=v10`).

Open items for the owner: real links for the live benchmark, the APK signing key, checks on a real TV / car / iPhone.

Where the time went (measured from the runs so far)
- The usage quota, not the machine: about 1.5 h of work per window, then a wait; a cut discards in-flight context.
- Three restarts of the phase 0-2 workflow for instruction changes (work repeated).
- Every step re-read the plan and the same code, re-ran the full screenshot set (222 shots, twice) and the full test
  suite; start-up measurements were repeated on a loaded PC and could not be decided anyway.
- Steps that waited without need: Kodi windows, the Android / iOS shells, graphics and the release-tool fix were
  queued behind the web chain although they share no files with it.
- All agents shared one checkout, so only two could work at a time.

Restructure (what changed and why)
- The running workflow is left exactly as it is (stopping it would kill the two agents). Its steps already carry the
  "lean" rule: only the affected bench scenarios and screenshot routes per step, the full suite once.
- New parallel tracks, each in its own git worktree and branch, each with an owned file list:
  Kodi (K1+K2 in one pass), Android (A, native parts), small track (G1-G3 assets + X release-tool fix), then iOS (I)
  after Android. Shared files (tokens, linkspec / linkcore, web/, version files, PROGRESS.md, HANDOFF.md) are owned
  by the main session; a track asks for a change in its report.
- Frozen interfaces for the tracks: token names in `src/design/bn.tokens.json` at 4ee5a5d1, the generated Kodi
  outputs in `src/design/out/`, `linkspec.json` v1, the JS bridge of `android/assets/shell.js`.
- Merged: K1 with K2 (same windows, one visit); Android device profiler with its layout fixtures.
- Shrunk: per-step start-up timing (kept at P10 and at the end, on a quiet machine - the repeated runs on a loaded PC
  decided nothing); per-step full screenshot sets (only changed routes; the full set at merge points and at the end).
- Deferred, not cut: the Android / iOS layout audit against the V10 screens runs in step T, when the screens exist.
- Not cut: quality bars, the final test matrix, before / after benchmark numbers, the screenshots shown to the owner.
- Checks in two tiers: fast (syntax, unit tests of the touched module, the changed screen) after each change; full
  (all resolutions, visual comparison, link benchmark, Kodi, release tests) at each merge and at the end.
- Merges into `v10`: one track at a time, fast tier after each, conflicts resolved by reading both sides.

### 08/12 11:25 - two more worktree tracks (after freeing RAM on the PC: 2.2 -> 6 GB free)
- Workflow `bn-v10-extra-tracks`, run `wf_dbf9afa4-334`: T-harness (two-tier check script, screenshot cache + pixel
  diff, new files under src/qa/v10/) and U6-preview (preview build with its own storage namespace + isolation test,
  new files only; live web/ untouched, nothing published).
- Seven agents now: U2, P2 (main checkout), K1, Android, extras + graphics, T-harness, U6-preview (worktrees).
  iOS stays queued behind Android inside `bn-v10-parallel-tracks` (starting it twice would redo it).

### 08/12 12:10 - owner request: sources kept in the Telegram archive (commit 339fe0fc)
- Checked every place that lists the account's chats. Kodi engine (`tgclient.py:716`) already asks for the main list
  and the archive together (`archived=None`, since 4.1.2) and reads every chat for sources; Telegram-wide search on
  both platforms names no folder, so it covers the archive too. Worker, Android and iOS shells do not list chats.
- Gap found and fixed: the web read the list five times with caps of 100 / 200 / 400 chats, and the Kodi chats
  screen with 300 - an archived source with no recent message fell below the cap. Now one whole read, reused.
- Verified: `t_tgsearch` 173 checks (request shape, single read), `t_tglink`, `t_tglogin`, `t_tg_first`; syntax.
- Not verified: against the real account (needs the owner's login); that Telegram returns archived chats when no
  folder is named was taken from the library's behaviour and the 4.1.2 Kodi fix, not re-measured here.
- Not on the live site yet: goes out with the next web publish.

## V10 U2 - web shell, 6-entry menu and Home behind `ui_v10` (08/12)

State: built and gated, flag OFF by default. Files: `web/v10.js` (`NAV`, `MORE`, `reach`, `owner`, `backHash`,
`deckSplit`, `timePick`, `peekParts`, `home`, `more`, `boot`), `web/v10.css`, hooks in `web/app.js` (all marked
"V10 U2") and `web/theme.js` (`uiInit`, `uiWanted`, `kav`), precache in `web/sw.js` (v10 files + 3 Rubik WOFF2), the
"new interface" switch in Settings -> App (he / en / ru), tests `src/qa/web/t_v10.js` (310 checks), walker routes
`src/qa/v10/routes_v10.json`, gate script `src/qa/v10/u2_gates.mjs` (G-c, G-d, G-e, G-f; flag off / on alternate).
Most files went in with the checkpoint commit 4ee5a5d1; the U2 commit adds the gate script, one test and this entry.

Decisions
- Flag: `localStorage bn_ui_v10 = "1"` (this device only) or `?ui=v10` / `?ui=old` for one visit; off = v10.js and
  v10.css are never fetched (theme.js writes them only when on).
- D1 not answered: the 8 packs keep working; Kav dark is the default = no `data-theme-pack` on `<html>` while no pack
  was chosen; picking a pack in the picker (Kav is its first card) shows the pack; alias block in tokens.css is
  `html:root[data-ui="v10"]:not([data-theme-pack])`, so an old pack keeps every old value.
- D8: menu Home, Movies, Series, Live, Search, More; everything else on More in three groups; 7b checked by test
  (every walker route and old menu entry has a place; Radio = a tab of Live).
- D5 fixed in V10: desktop wider than 1920 is scaled (3840 -> zoom 2). D6 fixed: the zoom reset is "Reset" and hidden
  at 100 %.
- Peek line: moved after the rail and placed by CSS in room every rail reserves - no layout read on a focus move.

Gates (m = measured here, Playwright Chromium 159 / Edge 158, mock TMDb, PC loaded by 6 other agents)
- G-a: 77 shots (11 V10 routes x 7 viewports): overflow 0, page errors 0; 49 console errors, all
  `net::ERR_FAILED` of external hosts the walker blocks (hls.js CDN, radio-browser, iptv-org, archive.org).
  Flag off vs the committed tree: 39 shots, differences only in Settings -> App (the new switch) and in screens with
  live EPG / radio data (they also differ between runs).
- G-b (web_startup, median of 3 cold, off -> on): DCL x1 280 -> 186, x4 1076 -> 753, x6 1508 -> 1547 ms (+2.6 %);
  home x6 1546 -> 1614 (+4.4 %); home full x6 3979 -> 3216. On: +5 requests, +253 KB (3 Rubik faces ~210 KB).
- G-c CLS on Home (CPU x6, second load, deck seeded): TV 0 / 0, 1366 0.0005 / 0.0006 (limit 0.05).
- G-e DOM nodes on Home: 2190 -> 1997 (TV), 2194 -> 2000 (1366); 0 eager images below the first screen; no rail > 40.
- G-f (TV, keys only): first focus = the Resume button (9.4.9: a menu tile), never a text field; 6/6 entries reached,
  opened, operated, left with Back; More tiles 20/20 reached by arrows (breadth-first search over key presses);
  0 traps. 9.4.9 for comparison: the Users entry of the rail is not reachable with arrows.
- G-d NOT met in absolute terms by either side: long tasks > 100 ms appear when a focus move brings a lazily loaded
  TMDb rail on screen (9.4.9 row code, mock SVG posters). Same path (10 x Down, interleaved, 5 runs): long tasks
  > 100 ms per run 9.4.9 6-28 / V10 8-10, total long-task time 19.2 s / 15.4 s. On the default walk V10 reaches rails
  sooner (no hero, no tile block) and shows more of them (median 9 vs 3, PC under load); a quiet run earlier gave
  V10 0-2 vs 0. Cheaper rail rendering belongs to U3 (G-d is gated again there).

Not verified: G-g (old Chromium) and a real TV; Firefox / Safari; start-up on a quiet machine; light theme and
en / ru only through the walker routes that ask for them; the service worker install live (the walker blocks SWs).

## V10 P2 - Real-Debrid journal, cleanup, sweep, rd_cancel (2026-12-08) - DONE, gate passed
State: flag `journal` in linkspec, default ON (22-pipeline-plan s6: "default on once its bench gate passes"); the device
key `link_v10_journal` (web) / setting `link_v10_journal` (Kodi) = false brings back 9.4.9.
- Web `rd.js`: `makeJournal` (key `rd_journal`, never synced: rdv NEVER_KEYS + transfer.js NEVER_RX). Written right after
  addMagnet; every exit that does not play deletes in `finally` (dead, uncached at the cut, pack_no_match, abort, viewer
  left); the played one is `in_use` (240 min), the one before becomes `ready` (30 min, cap 6); `release(handle)`,
  `sweep()` (8 s after load, every 10 min, `pagehide`; reads `/torrents/info` again first; a changed or gone id is only
  forgotten; `borrowed` / `kept_by_user` never deleted). resolve takes `o.signal` and checks "viewer left" before it
  returns (9.4.9 returned the address to a closed sheet and left the torrent).
- Web `rdv.js`: sweep under the flag = 240 min after last use (was 24 h) + read again first; `o.failed` = rule 4 hook
  (a dead address of a borrowed torrent is not served again; the account is read anew).
- Kodi `realdebrid.py`: twin journal (`rd_journal.json` in the profile), `sweep`, `cancel` (RPC `rd_cancel`), `forget`
  deletes the torrent of a dead address. `service.py`: rd_cancel, sweep thread every 10 min. `router.py`: a timed-out
  rd_resolve calls rd_cancel; a range_check-dead RD address calls rd_forget.
Decisions: journal in TN storage / a JSON file, not IndexedDB / sqlite (synchronous write = "journal before any further
await" for free; same pattern as rd_dead); rdv_added kept as rdv.js's ledger (P3 merges the resolvers).
Numbers (simulated, local mock, N=5, flag off -> on, same hour): orphans web rd_hash_cached / pack_named / pack_want /
uncached / zero_seeders / dead / expired_link / slow_first_byte 1 -> 0, abort_mid_resolve 1 (0/5) -> 0 (5/5),
race_two 2 -> 0, next_episode 2 -> 0; Kodi k_rd_hash_cached / repeat / pack_episode / expired_link / slow_first_byte
1 -> 0. two_clients_sweep 5/5, two_clients_sweep_link_dies 5/5 (A's sweep now really deletes; B re-presses with
o.failed and recovers), two_clients_rate 5/5 0 x 429. Resolve ms unchanged within noise (rd_hash_cached 754 -> 731,
race_two 1607 -> 1449, k_rd_hash_cached 593 -> 608).
Not done / not verified: journal in the sync doc (rule 3) - not built, the journal stays per device; the 100 / min
bucket stays P3's; mid-film re-press with o.failed is not wired into the player (P6 failover); web sources.js does not
call rd.release() when the player rejects an RD address (the next press demotes it to ready, cap 6, 30 min); no
activeCount guard; DELETE without keepalive on pagehide; real RD (owner live run).

### 08/12 13:40 - web-only publish 9.4.10 and first merges
- LIVE: web 9.4.10 on gh-pages (commit b834bb36), web folder only; add-ons / repository / apps stay 9.4.9 (owner
  asked for a web-only update to try things; the one-version rule is kept for the V10.0 release itself). Contents:
  U2 shell behind its switch (off; `?ui=v10` for one visit), the archive fix (339fe0fc), P0 / P1 code behind flags
  that are off. P2 code was NOT included (rd.js / rdv.js taken at the P1 gate). Verified: web suite green on the
  published tree (one failure was a CRLF artefact of a fresh checkout, green with LF); the site serves 9.4.10 and
  v10.js; page opened with `?ui=v10`: data-ui=v10, 6-entry menu, 0 console errors; addons.xml still 9.4.9.
- Merged into v10, one at a time, fast checks after each: extras + assets (t_bump, assets_export --check 140 files),
  Android (19 files; gradle tests and debug build were run by the track, not re-run here), iOS (13 files; nothing
  compiled - needs the owner's macOS workflow), Kodi K1 (4 bnwin tests). All behind settings that are off.
- Found: worktrees of the workflow tool are cut from the default branch (gh-pages), not from v10. K1 re-branched
  itself from v10; the others built on 9.4.9 files and merged cleanly (new files / untouched folders). Next briefs
  must start with "git merge v10". Still running on such worktrees: T-harness, U6-preview, scout.
- Open requests of the tracks (mine to apply, in U3-U5 or X): web/device.js + shell pick by device profile +
  safe-area variables (Android / iOS); sprite, manifest icons, favicon (assets); skin font step in skinpatch.py and
  1x nine-slice textures (Kodi); `t_bump` and `assets_export --check` into the release test list.
- Not verified anywhere yet: K1 windows inside Kodi (Kodi was not running), Android on real TV / car hardware and a
  release build (owner's key), every Swift file (no Mac), Media3 playback of real streams.
- Owner request 08/12: source scout - workflow `bn-v10-scout`, run `wf_06262e95-13f` (build in a worktree, research
  on other self-improving sources, 3-lens review, fix). Off by default when it lands.

### 08/12 11:45 - web 9.4.11 (web only), correction about flags, Fable limit
- LIVE: web 9.4.11 (632c0c16) = 9.4.10 + `web/telegram.js` only: counters of channels / groups / bots on the Telegram
  screen and `v=sources` (full list, Open in Telegram per source). t_tgsearch 180 checks. Seen live logged out (block
  hidden, no console errors); NOT seen with a real account. Kodi has no such screen yet.
- CORRECTION: the 9.4.10 entry above and its commit message say the P1 code is behind a flag that is off. Wrong: the
  linkspec flag `match` is ON by default, so episode-file matching is active on the live web since 9.4.10. `journal` is
  also true in the live linkspec.js but its code (P2 rd.js / rdv.js) is not published, so it does nothing there.
  P2 deletes torrents this device added to Real-Debrid: publish it only with the owner told. New flags: commit false.
- The Fable limit (resets 09/12 14:00) cut P3 and the scout builder. Continued on Opus: workflow
  `bn-v10-continue-opus`, run `wf_bde2fdc6-c45` (P3, P4+P5, P6, P8+P9, P10 in the main checkout; scout on branch
  `v10-scout`). The old workflow `wf_5bcd87e9-800` goes on with U3 / U4 only; its P chain has stopped.
- Research on other self-improving sources: done, `docs/v10/phase3/AUTO-SOURCES.md` on `worktree-wf_06262e95-13f-2`.

### 08/12 12:00 - web 9.4.12 (web only): sound language on every link
- LIVE: web 9.4.12 (df48c739) = 9.4.11 + `web/sources.js` + `web/matcher.js` (v10 commit 6ff06614). Each link shows the
  sound language: read from the MKV tracks when the link was probed, else from the name, else "~" + the title's original
  language, else "unknown". After "works" checks, English / Hebrew / Russian (or multi) links come first, links known to
  be only in another language last. Subtitles have their own badge.
- Kodi: same (`parser.audio_names / audio_of / audio_bonus`), without the original-language guess; in v10, not released
  and not seen inside Kodi. Tests: `src/qa/t_audio_lang.py`, `src/qa/web/t_audio_lang.js` (shared cases `audio_lang.json`).
- Known: `node t_player_dom.js sources` has 6 stale failures also without this change (check in step T).

### 08/12 17:00 - web 9.4.13 (web only), agents resumed after the quota stop of ~12:05
- LIVE: web 9.4.13 (bc5b23b6) = 9.4.12 + `web/v10.js` + `web/v10.css`: one 62 px resume row on phones, the other started
  items in the rail, file-name labels shown as titles (niceLabel).
- Decision: P3 accepted with ~580 ms for the cold cached press (target 560, simulated); flag rdcore stays false.
- T-harness and U6-preview files taken into v10 (56092a05). Scout findings: `docs/v10/phase3/SCOUT-REVIEW.json`.
- RUNNING: wf_41574aff-350 (script bn-v10-continue-3) = P3-P10, U3, U4, scout fix in worktree wf_bde2fdc6-c45-6, review,
  fix. The older runs (wf_5bcd87e9-800, wf_bde2fdc6-c45, wf_dbf9afa4-334) are finished or dead: do not resume them.

### 08/12 17:20 - web 9.4.14 (web only); IPTV audit
- LIVE: web 9.4.14 (12d7df48): `web/fitrow.js` keeps button groups on one line (shrink in 3 steps, else sideways scroll;
  over 8 buttons in a dialog / the streaming-service list keep their lines).
- RUNNING: wf_533273dd-b1a (bn-iptv-check): audit done (16 web + 25 Kodi style findings in its journal), fix on branch
  `v10-iptv`, then verify. Merge commit message must start with "V10 IPTV". Worst: Kodi iptv._merge() `xbmc` unbound.
- Scout review fixes done on `v10-scout-fix` (1a0567eb): to merge + wire (settings, strings, service hook, sync), OFF.

### 08/12 - OWNER REQUIREMENT, "most critical", release gate for V10: input per device
Remote-only on streamers / TV, touch on touch devices, mouse + keyboard on a computer: each fully adapted, on web, the
Android / iOS apps and Kodi. Step "V10 INPUT": workflow bn-input-audit (audit + gates `src/qa/v10/gate_remote.mjs`,
`gate_touch.mjs`, `gate_desktop.mjs`, `gate_native_nav.py`); the fixes start AFTER U3 is committed (same files). V10.0 is
not released while a gate fails.

### 08/12 - OWNER REQUIREMENT, "most critical, must work perfectly": archived = in the search pool ("V10 POOL")
Every channel / group the owner joins and archives, and every bot used once and archived, enters the search by itself.
State today: channels / groups are covered (global search + allDialogs, archive included); a bot is asked only when
switched on by hand or with `tgsearch_bots_auto` (default off, first 30 bots, list kept a day) - this is the gap.
Build ON TOP of branch `v10-tgcover` when its agent (wf_ce597bde-7d9) is done - same files; web tgsearch.js + Kodi twins:
- membership is read from the account itself (folder 1), so web and Kodi agree with no sync; fresh at each search (folder
  update event, or a re-read when older than ~1 min); un-archived / left = out; switched off by hand = stays out.
- a bot counts when its chat is archived and holds an outgoing message (/start). No cap of 30; all asked in stages within
  Telegram's limits, best first. A bot that never answers with files rests, is shown as resting, and can be woken.
- safety: system / login / payment / wallet bots are never written to; buttons are pressed only when they match the title
  or a file / quality choice, never pay, share-contact or confirm buttons.
- the sources screen shows per source: in the pool, last asked, last result; a new one appears as "added by itself".
- gate: fake account on both sides - join + archive, bot + archive, un-archive, switch off, 1000 sources, flood wait,
  offline, two devices; then a live check by the owner with one channel and one bot.

### 08/12 17:50 - web 9.4.15 (archive my Telegram sources); two new owner requests started
- LIVE: web 9.4.15 (a7457da7): `#/telegram/v=archive`, gate `src/qa/v10/gate_tgarchive.mjs`.
- "V10 SYNC" = wf_d8967fc5-ea1 (bn-live-sync): instant per-user sync, owner-published feed for everybody, self-repair,
  devices screen with a sync button, last sync time, manual / automatic. Branches v10-sync, v10-sync-fix; flag livesync.
- "V10 KODI" = wf_516e3dc2-814 (bn-kodi-compat): Kodi 17 to newest audit + fixes, branch v10-kodicompat. 17 / 18 run
  Python 2: no full port, a clear harmless message.

### 08/12 18:20 - web 9.4.16 live; coverage + Asian sources merged; V10 POOL started
- LIVE: web 9.4.16 (fcb05941): changes of every version on the update page. Each web release adds its entry on top of
  `web/data/changelog.json` (he / en / ru; `t_changelog.js` checks).
- Merged into v10, NOT published: v10-asia, v10-tgcover (fake clients only; watch flood waits in the first live check).
- V10 POOL = workflow bn-archive-pool: branches v10-pool, v10-pool-fix. Its shared_requests hold the web/sources.js
  onLate hook (late files shown while the list is open).

### 08/12 18:35 - web 9.4.17 (Asian content); IPTV verified; new owner requests
- IPTV: verifier found 7 items; an agent fixes them on v10-iptv-fix and prepares rel-9.5.0 (web + add-ons: IPTV, Asian
  content, Kodi sound language; no unfinished V10 parts). Then: check, push, merge v10-iptv-fix into v10 ("V10 IPTV").
- wf_ea9ebf00-c01 (bn-source-check): source checker (`web/srccheck.js`, branches v10-srccheck, -fix, -kodi; merge commit
  "V10 SRCCHECK merged") and Dailymotion without a Player ID if officially possible (v10-dm, "Dailymotion merged").
- Movie Box Pro account link: declined (no public API; it needs the app's private keys, and the catalogue is unlicensed).

### 08/12 18:50 - owner request: better analysis and a readable card in My sources ("V10 SRCSTAT")
Workflow bn-source-analysis, branches v10-srcstat, v10-srcstat-fix (on v10-iptv + v10). `web/srcstat.js` = one counting
model; web/srccheck.js must use it at merge. Web part is published as soon as it is checked.

### 08/12 19:05 - owner request: play from cloud drive links, also inside Telegram messages ("V10 DRIVES")
Workflow wf_269d99ff-8a4 (bn-cloud-drives), branches v10-drives, v10-drives-fix. Official ways or the user's own account only;
no way round captcha, quota, password or paid tiers.

### 08/12 19:30 - owner request: every link form in the archive, TorBox, faster debrid / torrent start
Workflow bn-forms-debrid: `web-archscan` (from gh-pages, publish at once; the owner runs #/archscan on their device and
sends the anonymous report, because this PC has no Telegram login), v10-forms(-fix), v10-torbox(-fix). Forms found in the
report that v10-forms lacks are added after it. Kodi compat: verifier items fixed on v10-kodicompat-fix, then merge.

### 09/12 - FULL SPEED again (owner: "maximum pace"); the slowdown entry below is over
Running: wf_b514f82a-a33 (script bn-full-speed) DRIVES, FORMS, TORBOX, SYNC in their old worktrees, U5 (v10-u5: held-arrow
speed, screenshots), K2 (v10-k2); plus one agent on v10-srccheck-fix. Browser runs share a lock (Temp/bn-browser.lock).
FORMS left the workflow: the owner's archive report arrived (scratchpad archive-report.txt, never commit it raw), a separate agent
continues in wf_85b85ed4-add-2 with it; afterwards it needs an independent check like the others.
SRCCHECK merged (66b388d8); web 9.7.0 pushed (branch web-970: source checker + INPUT + Dailymotion texts). Not tried with real Telegram.
Web 9.7.1 LIVE (YouTube frame on iPhone). Merged and tested together: K2, TORBOX, FORMS (tg_forms ON by default). Telescope string
ids: TorBox 32190-32192, forms 32193. After a nova settings.xml merge run src/tools/settings_lang.py.
Next web release = FORMS + TORBOX + DRIVES (drives is in its check), port from v10 with hunks since 053ac49b.
Open: helper Worker must be redeployed from worker/index.js (owner) for TorBox on the web; drives provider needs fromLink(url, {title});
Kodi list does not show Telegram leads yet; t_noexternal: window.open at web/app.js:1104 (allow or remove); t_linkrun.py + t_menutext.py
belong in the HANDOFF unit list; live Kodi gate for ui_v10 / novatile / midfail (K1-kodi-windows.md section 5).
09/12 morning: web 9.7.2 LIVE (Real-Debrid start fix, branch web-rdfix ac241673; bench src/qa/v10/rdstart_page.js there).
Its port into v10 and the Kodi side run on branch kodi-rdfix; MKV on iPhone and a dead host are still open there.
Merged in v10: SYNC (livesync off), U5 (compare page docs/v10/phase5/compare.html), DRIVES. Running: link list redesign (v10-links).
OWNER DECISIONS asked 09/12 08:20 (10 min, then decided here): link order (merged rank_v10 or grouped, Telegram first); new app icon.
DECIDED (no answer after 10 min): (1) link order stays the owner's own rule, grouped by source with Telegram first; rank_v10 stays
off. Reason: it is the owner's stated rule, and the new list's "best for this device" card already gives the one top pick across all
sources. (2) The new app icon is approved and goes in with the V10 release. Web 9.7.3 LIVE: the clearer link list.
Then: merge one at a time, publish web, add-on release, U6, T, M, R.
U5 (v10-u5, ce4e768d): compare.html at docs/v10/phase5 (before / after, light, en / ru, TV 720, link list grouped vs rank_v10 for the owner). Held arrow, cpu x6, gate_remote hold, p95 key->paint before -> after: V10 1920 Home Down 920 -> 150, sideways 796 -> 79; 1280 Home Down 361 -> 169-234 (3 runs, 2 of 3 over 200: still OPEN, borderline); old look Home 212-374 -> 146; catalogue 231-326 -> 52-180.

### 08/12 22:00 - SLOWED DOWN by the owner: another session (IO test interface) is more urgent until it is fully finished
Only wf_41574aff-350 (V10 main track, shared folder) goes on. Start nothing else, also on the hourly automatic message,
while that session is busy or its work is not finished (ListAgents; when unsure, stay slow). Then continue one or two at a
time: rel-9.5.0 (agent a4b616c9f84255485) and v10-kodicompat-fix (agent a07773c4f4e8828d4) first, then archive scan, POOL, the rest.
23:30: the main track is finished (P8-P10, U4, review fixes, 0ac150e8). Still slow, ONE agent only.
23:50: 9.5.0 RELEASED and verified on the site (c1ac8114); v10-iptv-fix merged into v10. v10-kodicompat-fix merged (not released: goes out with the next add-on release). Web 9.5.1 LIVE: archive scan (#/archscan), the owner sends its report. V10 POOL checked, fixed and merged (38390125). Web 9.6.0 LIVE (coverage + pool, branch web-pool; owner check with one channel + one bot open). V10 SRCSTAT merged, web 9.6.1 LIVE. V10 INPUT merged (756efff7; open: held arrow key on slow hardware, real devices, Android / iOS not compiled). Dailymotion merged: an ordinary account cannot play without a business Player ID. Now: one agent on v10-srccheck-fix; then DRIVES, FORMS, TORBOX, SYNC; Kodi side goes out with the next add-on release.
Before flags go on: rank_v10 replaces "grouped by source, Telegram first" (owner decision); rdcore cold press about 610-690 ms.
Paused workflows (resumeFromRunId; scripts in the session's workflows/scripts): wf_27faf00e-1d6 POOL, wf_d8967fc5-ea1 SYNC,
wf_ea9ebf00-c01 SRCCHECK (Dailymotion part done on v10-dm), wf_c53c4780-2c6 SRCSTAT, wf_269d99ff-8a4 DRIVES (map done),
wf_85b85ed4-add FORMS / TORBOX / archive scan. A resumed agent gets a new worktree: first look at the old ones for
unfinished files, continue from them, delete nothing:
  - agent-a07773c4f4e8828d4: v10-kodicompat-fix, 25 uncommitted files
  - agent-a4b616c9f84255485: rel-9.5.0, 15 uncommitted files
  - wf_06262e95-13f-1: worktree-wf_06262e95-13f-1, 1 uncommitted files
  - wf_269d99ff-8a4-2: v10-drives, 16 uncommitted files
  - wf_27faf00e-1d6-1: v10-pool, 16 uncommitted files
  - wf_85b85ed4-add-1: web-archscan, 11 uncommitted files
  - wf_85b85ed4-add-2: v10-forms, 1 uncommitted files
  - wf_85b85ed4-add-3: v10-torbox, 20 uncommitted files
  - wf_c53c4780-2c6-1: v10-srcstat, 19 uncommitted files
  - wf_d8967fc5-ea1-2: v10-sync, 9 uncommitted files
  - wf_dbf9afa4-334-1: worktree-wf_dbf9afa4-334-1, 1 uncommitted files
  - wf_dbf9afa4-334-2: worktree-wf_dbf9afa4-334-2, 1 uncommitted files
  - wf_ea9ebf00-c01-3: worktree-wf_ea9ebf00-c01-3, 8016 uncommitted files
V10 INPUT audit done: `docs/v10/phase3/INPUT-AUDIT.json`, gates `src/qa/v10/gate_*`; the fixes wait (release gate).

## V10 P3 - Real-Debrid state machine, request budget, 429 pause (2026-12-08) - DONE, flag off; one gate number missed and accepted
State: flag `rdcore` in linkspec = FALSE (device key / Kodi setting `link_v10_rdcore` true turns it on; needs `match`).
- linkcore twins: rdStart / rdStep / rdDrive / bucketTake, vectors `rdcore.json`. The file is chosen over ALL files of a
  torrent, then looked up among the chosen ones (the first draft could replay E03 for a row pointing at E04).
- Web rd.js resolveCore, rdv.js chainCore, sources.js passes `cut` when another link exists. Kodi realdebrid.py
  _resolve_core (hash rows), journal / account-list shortcut, token renewed 5 min ahead (only when its end is known from
  a login / refresh of this run). Budget 100 / min per device, pre-checks stop at 50 %, 429 = no request for 30 s
  (60, 120 when repeated); deletes always go out.
Numbers (simulated, local mock, rdcore off -> on, median): rd_hash_uncached no answer in 12 s -> 2013; zero_seeders same
-> 2004; rd_hash_dead 5553 -> 4148; race_two 1483 -> 1256; rd_next_uncached none in 30 s -> frame 2102; rd_next_429 frame
205 -> 181; rdv_429 frame 342 -> 350 (noise). Orphans 0 in every web rd row.
MISSED: cold cached press, target 560 / 650. Web off 731-780, on 575-605 (worst 659-739); Kodi off 562-585, on 572-586
(worst <= 605), i.e. no gain on Kodi. 6 requests as planned, but one 60 ms mock request takes ~72 ms on this PC, so
6 x 72 + 150 = ~582. Not tuned further: the mock counts looks, so shorter waits would only fit the mock.
next_episode costs 13 requests (was 12): one look at the kept torrent that lacks the episode.
DECISION (main session, under the owner's decide-yourself rule): ~580 ms for the cold cached press is accepted; `rdcore`
stays false. Bench not repeated for the commit. Tests at the commit: linkcore, rdcore, rd_journal, linkmatch (JS + Python)
pass; the web run's one other failure, undef_web `matcher.js: vo`, is a false alarm on a regex of 6ff06614 (step T).
Not verified: real Real-Debrid, two real tabs sharing the budget, inside Kodi.

## V10 P4+P5 - player-first press, Real-Debrid link resolved ahead (2026-12-08) - code done, flags off; frame number missed on a busy PC
Flags `playerfirst` and `preresolve` = FALSE (device keys / Kodi setting `link_v10_*`). `preresolve` needs rdcore + match + journal.
READINESS CONTRACT (U4 reads this and nothing else): `const S = await TN.provider('sources')`
- `S.ready(row, request)` -> `{state, why, until}`, at once, no network. `state`: `'ready'` starts now (why `kept` = RD
  address in hand, until = ms time it ends; `tested` = the link test answered) | `'cached'` RD confirmed it, the address is
  fetched at the press (`rd_ok`) | `'preparing'` being resolved now | `'dead'` (why = reason) | `''` unknown = NO mark.
- `S.readyTitle(keyOf(request) | request)` -> the same for a title (Home / resume / next episode): the row last prepared or
  played in THIS session; after a reload `''`. `TN.on('ready', ({key}) => ...)` fires when a title's row is prepared / played.
- `S.prepare(row, request, signal)` resolves a row ahead (title page, next episode) -> the verdict. Flag off: just the verdict.
- `row.rdv` (read by v10.js ladderFacts) does not exist: replace it with `S.ready`. Do not cache past `until`.
What runs: link list = the best row when all sources answered + a row focused 400 ms, one at a time, at most 3 a sheet.
Only rows the add-on calls cached are added (one file chosen, deleted when not cached after all); info-hash rows only from
the account or a press before (owner rule 03/12: no download is started ahead). Kept: 6, 30 min; switch `rd_ready` in the
RD settings (D3; shown only with the flag on). First 128 KB are read before "ready". A press during it takes the run over.
Kodi: the first row of a finished list, when it is an RD one; memory 10 min. No focus hook. The background progress dialog
at the press existed already; `range_check` stays until P6 (no race to replace it yet).
Flag on replaces the add-and-delete check of the top 3 rows on the web, so rows 2-3 get no early "removed" verdict.
Not built: title page search + prepare (needs the P8+P9 search cache), verdicts that survive a reload.
Numbers (simulated, local mock, rdcore on, preresolve off -> on, median / worst): pre_resolved_press resolve 744 / 796 -> 1 / 2,
0 requests at the press; press during it 685 -> 468; Kodi first row 603 -> 0 median; orphans 0 in every web row.
Frame target 140 / 200 MISSED: 210 / 419 (N=5), 183 / 311 (N=15); the control row rdv_cached_repeat (kept link, 0 requests)
gave 271 / 480 and 212 / 873 in the same runs, 129 / 197 earlier: other work ran on this PC. Repeat on an idle PC.
Real app (`src/qa/v10/p45_page.js`, N=5): player visible 805 -> 84 after the press, first frame 1180 -> 1057 cold, 384 prepared.
Not verified: real Real-Debrid, inside Kodi, a TV, two tabs.

## V10 U3 - title page, link ladder, search, press feedback, dialogs (2026-12-08) - DONE, flag `ui_v10`; G-g and G-b open
The code is in commit f95dfca1 (another session's commit took the staged files; its message names only the plan change).
- Title page without backdrop; link rows in fixed columns (all parts of the old row kept, sound badge too), filter chips with
  counts; a pressed row says "finding the link"; D1-D4, D9, D11-D13. Last fixes: a long state badge wraps in its column,
  the file name no longer touches the percent pill in Hebrew.
- Search field, 1366x768: the "text" button covered the icon in he / en / ru; fixed with V10 on (button after the
  field). The old interface (flag off) still has it.
Gates (mock data, CPU x6 simulated, median of 3, `u3_gates.mjs`): CLS old -> V10 0 -> 0 TV, 0.0005 -> 0.0017 desktop; ladder
walk 0 tasks > 100 ms; title walk 1 -> 1 (longest 145 -> 115 ms; an earlier run 1 -> 0); press label painted 28 and
123 ms (target 150; single runs up to 303 on the busy PC); remote walk 1 trap -> 0, ladder 13 of 13 controls reached.
Hub / title / ladder at 7 sizes x 3 languages: no overflow. Console errors seen there were blocked outside hosts / mock 404.
Tests on the committed code: t_v10, t_sources, t_player, t_engine_pick, t_ai_matrix, t_audio_lang pass; undef_web `vo` is the
known false alarm. In the shared folder t_engine_pick and t_ai_matrix fail with the unfinished P4 / P5 edits (t_ai_matrix
looks for the literal `pl.open({url, tg: ...` call): the pipeline step must settle them.
Not run: G-g (no old Chromium on this PC; a download needs the owner's yes), G-b (PC too busy: DCL 3 s instead of 0.3),
link bench, real TV.

## V10 P6 - the next link opened beside the pressed one (2026-12-08) - code done, flag `race` off
Flag `race` = FALSE (device key / Kodi setting `link_v10_race`). RD second links need rdcore + match + journal, not preresolve.
- Web (sources.js raceRow / raceEnd, linkChain `ahead`, rdv.js `second`): at a press that is not already ready, the next
  link of the chain gets its address and its first 128 KB are read. The pressed link keeps its place while it answers; it
  is replaced when it fails, or gives no byte for 2 s and the second one's bytes were read (now also later than 3.5 s).
  Picture / close = requests stop, the torrent added for the loser is deleted. A link dropped as slow is not remembered as
  bad. Not opened ahead: info-hash, P2P, Telegram rows, [RD+] rows not called cached, another file of the same torrent.
- Kodi (router.py _Race): the 2 s wait before Kodi gets a link is 0.8 s (a 404 is still caught first); a link that did not
  answer by then has the next one opened (`rd_second`); no byte at 4 s + the next one ready = it takes over.
DIFFERENT FROM THE PLAN: (1) web deadline 2 s, not 4 s: the plan took today's net for 20 s, but startctl.js already moves at
2 s to a proven link, and a 4 s build gave the frame about 2 s later (slow9: 3576 off, 5565 with 4 s). (2) "first one wins"
is not used: the viewer chose quality and sound language. (3) Kodi opens the second link only for a slow first one, not
at the press; no mid-film failover on Kodi. (4) The web hands over the RESULT of the read, not its bytes: a <video> and the
engine ask for the file themselves. The double wait of the baseline is the bench (read, then play), not the app.
Numbers (simulated, real app + mock, `p45_page.js --only p6_`, N=5, busy PC; race off -> on, first frame after the press,
median / worst): GATE direct link, first byte 3 s: 3341 / 3658 -> 3212 / 4395 (target 3300 / 3500: median met, worst MISSED).
Info-hash row, 3 s, no other link: 4935 / 5160 -> 5818 / 5886 and 1 of 5 had no frame in 8 s (MISSED; nothing of the race
runs in this case; the 3 s read itself took up to 5.4 s). Same with another link 4348 / 6123 -> 3954 / 5367. First byte 9 s:
next direct 4898 / 10590 -> 3905 / 4486, next RD 6172 / 12490 -> 4039 / 4517. Address answers 404, next RD 2034 / 2380 ->
1405 / 1566. Good link 1159 / 1403 -> 1069 / 1123. WORSE: both links slow (9 s and 3.5 s) 6819 / 7211 -> 8850 / 9694.
RD requests of a good press with an RD row next: 7 -> 14 (the plan's limit is 10: MISSED). Left in the account by a loser: 0.
Before the flag is turned on: repeat on an idle PC, and decide on the request cost.
Not verified: real Real-Debrid, inside Kodi (does play() replace a link Kodi is still opening), a TV.

## V10 U4 - player chrome, source strip in the player, readiness marks (2026-12-08) - DONE, flag `ui_v10`
Code in a9b18316; touch, 960x540 and test fixes in the commit of this entry.
- Flat player chrome. The links button (TV: Up with the controls hidden) opens the strip: what plays now, up to 3 other links
  (known to start first), "all links". The film plays on while a choice is checked; a dead choice stays in its row as
  "not available"; a good one goes on from the same position, and the link that worked is next in line.
- Marks (shape + word, he / en / ru) only from `S.ready` / `S.readyTitle`: strip, ladder, Home resume, title page. No verdict
  or a verdict past `until` = no mark. Flag off: no strip, no mark, the links button leaves for the list as before.
- From the input audit, V10 only: a tap on the bare picture now shows the controls and presses nothing; touch sizes 44 px;
  TV shell up to 1100 px wide (TV apps: 960x540): play group in its own row, the gear no longer covers "back 10 s".
  The other player findings of the audit (AI menu by remote, key fields, Space after mute) are still open.
Gate `src/qa/v10/u4_gates.mjs` (real app, headless Edge / Chrome, local clip, no network): 157 checks OK, 1920 / 960 / 1366 /
360 x he / en / ru + flag off; with the touch fix switched off the tap check fails, as it should.
Tests in the shared folder (with the unfinished P8+P9 edits): full web run 2 problems = undef_web `vo` (known false alarm) and
t_cross701 (looked for the old text of the switchLink guard; updated, passes alone). t_v10 500 checks again after the last CSS.
Known: at 960x540 the strip covers most of the picture. Not run: G-b, G-c, G-d, G-g, link bench, real TV / phone, real Real-Debrid,
a switch to a Telegram row. The old interface keeps the tap and gear faults.

## V10 P8+P9: torrent fixes, search cache, next episode ahead, early subtitles (08/12, branch v10, not pushed)
New flags, all false: `p2p`, `findcache`, `nextready`, `subsearly` (per device: link_v10_<name>).
D2 not answered: WebTorrent rows stay, are never checked and never "verified" (no flag); the Kodi engine order is unchanged.
p2p: swarm of a verified row kept (web until the list closes, at most 5 min; Kodi TorrServer 2 min, not Torrest); metadata
8 s; an unchecked row is checked at the press; no piece in 15 s = the next link; Kodi checks 3 swarms side by side and the
list waits 2 s for them. Without a flag: engine limits are sent only when they differ (a web 'set' wiped TorrServer's others).
findcache: a finished search kept 30 min in the page (5 min if a source failed), with "search again". nextready: web - the next
episode searched and its link prepared, the press plays it; Kodi - searched 5 min before the end. subsearly: subtitle search
at the press.
Numbers (simulated, N=5, busy PC, median / worst, off -> on). Checked row, press -> frame 2778 / 3046 -> 1963 / 1986 (target
1950 / 2100: median missed by 13 ms, worst met). 0 seeds pressed unchecked: 12 s timeout -> 805. Dead 10018 -> 8015 (Kodi
10049 -> 8042). SLOWER: unchecked healthy press 2034 / 3014 -> 3467 / 3988 (the check comes first; the mock's "off" row does
not count joining the swarm). Next episode press -> frame (`p9_page.js`, N=3) 1292 / 2014 -> 342 / 380, 0 searches at the
press; the pre-resolved target 140 / 200 is MISSED.
Not verified: real swarms, TorrServer / Torrest, real Real-Debrid, inside Kodi, a TV or phone.

## V10 P10: one merged, ranked link list (08/12, branch v10, not pushed)
Flag `rank_v10` = FALSE (device key / Kodi setting `link_v10_rank_v10`). Off = the old order and groups.
On: every source in one list ordered by linkcore.rank (web sources.js rankRows, Kodi rankv10.py), the best 8 and "show more";
each row says why it stands there (he / en / ru, linkspec rank.text) in place of the % number. The same release is folded
after the ranking on the web. Web: a better link that arrives later moves up until the viewer touches the list, then frozen.
OWNER: this replaces the 6.7.6 rule "grouped by source, Telegram first". Decide before the flag is turned on.
ADDED TO THE PLAN'S WEIGHTS: Telegram file not tested 380, index says cached 300, live torrent 200, outside page / Dailymotion
-400; doubtful match -2000, too slow -300, failing source -200; sound en / he / ru +150, only another language -150 (owner
request 08/12). A slow, unplayable or doubtful row is never "playable now". Other weights as planned (unmeasured).
Device profile: web canPlayType + 4K smoothness from mediaCapabilities; Kodi a static table (AV1 in software on Android /
Linux). NOT built: learning from failed plays per device, link memory and source health on Kodi, the nova hub's own list.
Gate: rank vectors identical in JS and Python (met). Mixed list in the real app (`p10_page.js`, simulated, N=5; an index says
cached but Real-Debrid must download, a good direct link comes 600 ms later, first row pressed): off = the RD row is first,
0/5 frames in 12 s; on = the direct link is first, 5/5, 178 / 361 ms. One earlier run of the page test ended with a browser
tab crash (PC busy, other scenario), not seen again and not explained.
Not verified: inside Kodi, real accounts, real long lists, a TV or phone.

## V10 review fixes (08/12, branch v10, not pushed)
All findings were real and are fixed, except the speed one (below). Flags unchanged.
- Files of a pack (`match`, ON): season from the name or any folder, Specials / OVA = season 0, E892 as absolute number,
  S01E01-S01E02 / 1x01-1x02 / & / +, a film by its year (no film of that year = no match). Files that say no season and are not
  copies of one episode = no match instead of the biggest. Kodi sends type and year; it still knows no absolute number.
- Real-Debrid: an add carries no abort signal; an add without an answer is remembered by hash (`p:<hash>`) and the sweep deletes
  only entries of that hash nobody chose a file of; one ledger for all tabs; deletes pass the 429 pause (so cleanup may go above
  120 calls a minute); a press for another episode waits for the running one; a download the viewer waits for survives 4 lost
  answers in a row.
- Interface: filter chips count and filter the whole list, chips wrap on a phone, dialogs fit a 4K window, a tested web link is
  "ready" for 10 min, no label after a failed press, More starts on a tile and has My sources. `#/library` has no link (nor in 9.4.9).
- rank_v10: Kodi uses the badge's sound language; en, he, ru only settle a draw.
OPEN, not fixed: cold cached press, simulated, N=5, rdcore on, median to 128 KB: hash row 606, [RD+] 685, Kodi 610 (target 560).
The account list is still asked before the add of an [RD+] row: without it a torrent the owner has would be added twice.
Gate `src/qa/v10/review_gates.mjs` 25 checks, u4_gates 157 (one earlier run: browser page crash, not explained).
Not verified: real Real-Debrid, inside Kodi, a real TV, phone or 4K monitor.

### 09/12 (STEP 4) - Kav icon swap, U6 preview published, RD bench re-run
- Icon: the approved Kav icon (`src/design/assets/out/app`, `out/kodi`) is now in `web/` (icon.png, icon-180/192/512, maskable, `icons/*`, favicon.ico / .svg, apple-touch) and in the Kodi add-ons plugin.video.nova, plugin.program.novawizard, repository.telenova (`icon.png`). Not swapped: plugin.video.telescope, resource.uisounds.nova, fanart.jpg, Android / iOS / Mac app icons (later steps). Goes live with the next web / Kodi release (not released now).
- U6 preview LIVE: https://bennymat93.github.io/TeleNova/web-v10/ (gh-pages 35a32e42). Built by `src/tools/preview_build.py` from v10 `web/`; preview copy says 9.7.7 (live web stays 9.7.6, Kodi unchanged: no add-on bump because no add-on or live-web file changed). The shim now switches the V10 interface on once in the preview's namespace (`bn_pv_seed`). Checked in one browser: data-ui=v10, own service worker scope /TeleNova/web-v10/, storage namespaced, new favicon links. `t_preview_build.py` 9 OK, `t_preview_isolation.js` 28 OK, run_web_tests WEB TESTS OK. Live `sw.js` activate and `clearCaches()` now skip `pv:` caches (shared_requests 1-2 of U6-preview.md; live web gets it at the next release). The preview copy is a snapshot: refresh it with preview_build + a gh-pages commit; the EPG file in it is not auto-refreshed.
- Bench (headless, no browser frame, simulated, N=3, `--match on --rdcore on`): `rd_hash_cached` 3/3 resolve 574 ms; `rd_hash_uncached` cut at 4001 ms with `rd_notcached` (flag rdcore, 3.5 s cut); `rd_hash_pack_wrong_episode` refuses the wrong file (`pack_no_match` 3/3) instead of playing it. Output in %TEMP%\bnbench_out.*, baseline not rewritten.

### 09/12 (QA) - 9.7.8 released: complete Kodi add-on zip again, string file repair, crisper icons
- REAL BUG, live in 9.7.6: `repo/plugin.video.nova/plugin.video.nova-9.7.6.zip` was packaged from a clean worktree: 343 files instead of 856 (no `resources/media`, `build.nvp`, `preset.nvp`, `gdrive_client.json`). The full build zip was complete; the repository update was not. 9.7.8 is packaged from the main checkout (856 files, same as the build) and repairs installs that took 9.7.6. `package.py` now refuses an add-on that misses those files or shrank below 80% of the published zip.
- telescope `strings.po`: #32176 had no `msgstr` in en_gb and no blank line before #32193 in he / ru (merge damage); fixed, 325 well-formed entries in each file.
- Graphics: `assets_export.py` VERSION 3 - 4 to 16 samples a side (2 before at 512 / 1024: 20 colours on the 512 icon, 220 now), `app-icon-small.svg` edges on the 16 px grid, fanart JPEG 4:4:4 q95. All of `src/design/assets/out` re-exported and copied to `web/` and the add-ons; telescope, uisounds and oldkodi carry the Kav icon too. Not swapped: add-on `fanart.jpg` (a visible Kodi change, goes with V10; `t_v8kodi` wants 3840x2160), Android / iOS / Mac icons.
- Preview: `preview_build.py` skips top-level local folders (`web/_samples`, 45 MB of test videos, had been published under `web-v10/_samples`; removed from the tree, still in history). Preview rebuilt at 9.7.8.
- Checked and clean: secrets scan of this run's diffs, service-worker precache list and every loaded file exist, link-core flags all off except `match` / `journal` (as in 9.7.4), he / en / ru key parity in the web modules, live site and preview load in one headless browser without page errors.
- Tests: run_web_tests WEB TESTS OK; HANDOFF unit list, agentC, t_profiles, ast 3.8, undef, assets --check, t_preview_build green. Not run on a real Kodi or device. PowerShell still hangs here: Clean-Build ran as a Python twin of the same steps.

### 09/12 (STEP 5) - shift state
- Live 9.7.8 (gh-pages 92162ec0); v10 contains it (e714fec9). Next: M+R (V10 UI release), Android, iOS, V10.0 release, Python twin of Clean-Build, remaining app icons.
- Owner only: TorBox Worker redeploy and key, recycle bin, live tests (Kodi, drives, sync, iPhone MKV), APK signing key.
- Unverified: everything on real Kodi / devices; forms, TorBox, drives in a real browser; RD bench has no browser first frame; new icon in installed PWA / Kodi.

### 09/12 (STEP M+R, branch v10) - V10 interface default, Kav fanart, decisions
- Web: the V10 interface is now the DEFAULT. `web/theme.js uiWanted()`: on unless `localStorage bn_ui_v10 = "0"` or `?ui=old` (no storage = off, as in test mocks). Settings > App switch writes "1" / "0" (old interface = fallback, per device); label no longer says "in testing". `t_theme.js` boots with `bn_ui_v10 = 0`; `t_v10.js` +1 check. NOT released (release step does gh-pages).
- Kodi fanart: `assets_export.py` VERSION 4 renders the Kav fanart at 3840x2160 (was 1920x1080); copied to fanart.jpg of nova, telescope, novawizard, repository, uisounds (t_v8kodi 3840x2160 holds). Untracked `plugin.video.nova/resources/media/fanart.jpg` swapped too (1920x1080 Kav, local only, packaged from the main checkout).
- DECIDED (owner questions): Kodi `ui_v10` (K1 BN windows) stays OFF by default. Reason: K1-kodi-windows.md section 5 - nothing was ever seen in a real Kodi (XML acceptance, focus, Hebrew), so "ready" is not established; turning it on blind would risk the main Kodi screens. Flip after the owner's live gate (`deploy_local.py` + `ui_v10` on + `kodi_shots.py --bn --via-addon`).
- U6 preview already switches V10 on in its namespace (shim unchanged); the shared_requests of U6-preview.md 1-2 were done in 9.7.7.
- Tests: run_web_tests WEB TESTS OK; Kodi unit list (HANDOFF) + t_linkrun, t_menutext, t_v8kodi, t_bnwin_routes, t_bnwin_windows, agentC, t_profiles, ast 3.8, undef all green. Not verified: real browser with the default switched (only mocks/static), Kodi.
- iOS (v10, 09/12): ios-app VERSION 9.7.9 (bundled web with V10 UI default), Kav icon in ios-app/icon; built via workflow ios-app on v10 (artifact only, not released).
- 09/12 Android: V10 UI (bundled web), version 9.7.8 / 90708, Kav icons + TV banner, debug APK + unit tests green, phone emulator smoke OK; signed release is owner-only. See docs/ANDROID_APP.md.

### 09/12 (STEP QA, branch v10) - adversarial QA of M+R, Android, iOS; graphics completed
- Verified: `bn_ui_v10` default in a real headless browser (no key = V10, "0" = old, `?ui=old` = old, `?ui=v10` beats "0"); 135 screenshots (all 52 routes at 360x800 and 1920x1080 TV, the 11 V10 routes also at 1366x768) with no page error, no sideways scroll, no clipped text; he / en / ru phone tab bars fit. Not a bug: iOS self-test `bn-web-9.7.8` = the web was 9.7.8 when that IPA was built (web is 9.7.9 since a85ee8b0).
- REAL BUG (live since V3.0): Kodi's add-on browser showed the OLD art for every add-on that is not installed yet - `repo/<id>/icon.png` / `fanart.jpg` were never refreshed (gold "BN" square, TeleScope art), and TeleScope's declared `resources/icon.png` did not exist in the repository at all. `package.py` now copies what each `addon.xml` names (`sync_assets`, also `--assets-only`); repo/ on v10 refreshed. Goes live with the next release.
- Graphics that still carried the old art, now Kav (all made by `assets_export.py` VERSION 5, 151 files): Kodi start screen (`bn_splash.jpg` 1920x1080, was the gold "BN" 1280x720; `clean_build.py` / `Clean-Build.ps1` put it in the build as `media/splash.jpg`, `branding.splash()` replaces our old splash on updating devices by its known size and leaves a foreign one alone), Windows shortcut icon `bn.ico` (16-256), macOS icon set (`mac-app/icon`, was "B Orbit Lens"), Android TV banner (now carries the name "BN Stream" - a TV launcher shows the banner without a caption; 320x180 + 640x360).
- Web fixes: the hub's "Open catalogue" and "System stats" tiles had the pictures of Series and News & knowledge (own pictures now); voice-typing button is a drawn microphone, not an emoji; on a TV the hub search field was 17 px next to 28 px fields, the sleep page had fixed 12 / 14 / 18 px text (em now).
- QA tools: gates that took "no key" for the old interface now write `bn_ui_v10 = 0` (gate_desktop, gate_remote, gate_srccheck, u2 / u3 / u4). New `t_branding.py` (splash rules + repo art = add-on art), in the HANDOFF list.
- Tests: run_web_tests WEB TESTS OK; the 72 HANDOFF unit tests + t_linkrun, t_menutext, t_bnwin_*, t_check_v10, t_branding, agentC, t_profiles, ast 3.8, undef, assets --check green.
- OPEN / not verified: `gate_remote` and `gate_touch` could not finish here (browser pages crash, PC short of memory with another session running); `u4_gates` 154 / 157 - at 960x540 TV two player-strip buttons are 33 / 36 px (rem scale 8 px; passes at 1920); theme-pack names in Settings are 16-18 px on a TV; nothing ran in Kodi, on a TV, phone or Mac; the new banner / splash / .ico were looked at as files only. Android app version stays 9.7.8 while the bundled web is 9.7.9 (the V10.0 release passes its own version). `manifest.webmanifest` background #0a0b18 differs a hair from the Kav #0b0f19 (left).
- The media files outside git (`resources/media/bn_splash.jpg`, `bn.ico`, `fanart.jpg`) are swapped in the MAIN checkout only - one more reason to package there.

## 10.0.0 - BN Stream V10.0 released (10/12)
v10 merged into gh-pages; one version 10.0.0 for all four add-ons and web. Tests before push: run_web_tests OK, 72 Kodi unit tests, agentC, t_profiles, ast 3.8, undef, t_bump. nova zip 856 files. Not verified: Kodi/TV/phone; Android APK not rebuilt (signing key is owner-only).

## 10/12 - leftovers closed on v10 (not released; goes live with the next version)
- `src/tools/clean_build.py` = the Python twin of `Clean-Build.ps1` (the old copy in `src/qa/` is a shim). Matches the .ps1 step by step: CRLF and BOM handling of favourites.xml, case-insensitive add-on list, well-formed check, fails if a stage add-on to replace is missing; reads the version from addon.xml. `src/qa/t_clean_build.py` runs it on a scratch stage (26 checks) and compares with the .ps1 when PowerShell finishes - here PowerShell hung for 45 s (known on this PC), so the byte-for-byte comparison is NOT verified, only the expected end state. HANDOFF release recipe uses the Python twin.
- `gate_remote` finished, one browser at a time: V10 he-1920 125 checks, V10 en-1280 + he-960 + old he-1280 289 checks. All pass except the cpu x6 held-arrow timing: V10 1920 home p95 241 ms in the first run (machine at 75 % memory), 125 ms on the rerun, all 6 V10 holds pass; the OLD interface (opt-out `bn_ui_v10=0`) home Down p95 264-312 ms - the known pre-V10 behaviour, not fixed.
- `gate_touch` 5 parts all green (scan 15, act 93, player 60, safe 28, webkit 8). The one scan failure was the gate: the invisible native select laid over a link-list filter chip (`.lk_c`) is the chip's real tap target; the gate now treats an opacity-0 select over its own label like a checkbox in a label.
- `u4_gates` 157 / 157 (was 154): at 960x540 the player-strip close button (38x33) and "all links" row (36 px) now have `min-height:44px` (`web/v10.css`); the gate names the small buttons.
- `t_content.js`: the `location` stub lacked `reload` (a 4 s timer of "Update now" threw into the test); run_web_tests WEB TESTS OK.
- Not verified: nothing ran on a real TV / phone / Kodi; web version not bumped (v10 branch only).
- iOS / Mac workflows (both enabled, run by hand on v10 at 3a240321, nothing committed back - the commit step only exists on gh-pages): `ios-app` run 48448067653 SUCCESS (26 min, simulator self-test ok:true, bundled web `bn-web-10.0.0`, `TeleNova-Web-9.7.9.ipa` 8.8 MB as artifact only; ios-app/VERSION is still 9.7.9), `mac-app` run 48448072240 SUCCESS (6 min, self-test ok:true, `BN-Stream-macOS-8.0.2.zip` 8.9 MB artifact only; mac-app/VERSION 8.0.2). App series versions NOT bumped to 10.0.0 (owner / release decision; the web inside is 10.0.0). Nothing installed on a real iPhone / Mac. `ios/` and `mac/` on the site still hold 8.0.2 files.
- CI `tests` workflow (v10) has failed on every push since it was added: (a) the runner had no `requests` (TorBox / link-core Python tests) - `pip install requests` step added, not yet re-run; (b) `t_tgsearch.js` 3 drive-link checks fail on the runner (Node 20, Windows) but pass here on Node 24 - cause unknown, open.
- CI re-run after the `requests` step: the TorBox / link-core Python failures are gone. Still red on the runner: `t_tgsearch.js` (3 drive-link checks, cause unknown), and `t_menus651`, `t_skinxml`, `t_v8kodi` ("fanart exists" - `fanart.jpg` / skin files are outside git on purpose). The CI is therefore not a release gate yet; the local list in HANDOFF stays the gate.
- QA pass after the leftovers (10/12, v10, released as 10.0.1):
  - Live 10.0.0 re-checked, one headless browser, phone 360 / desktop 1366 / TV 1920, 14 pages each: version 10.0.0, V10 interface on, no page errors, no own-site 4xx, no sideways overflow, no broken pictures.
  - Icons: the page draws 64 line symbols, 22 redrawn by the Kav export, the rest the same 24 px line family. Found off-set: the "?" help button used the glossy 3D sprite (`#i3d-help`) and the text-tools bar (Keyboard / Paste / Copy / History) used text and colour emoji glyphs. Fixed: `web/help.js` (V10 interface -> the Kav `help` symbol; old interface unchanged), `web/osk.js` (the page's keyboard / paste / copy / history symbols), `web/v10.css` (icon 64 % of the help disc: on a TV it was 36 px in a 35 px disc). Checked in a local browser at 1366 and 1920, old interface too.
  - Left as they are (text glyphs, not pictures): the star / arrow / gear in front of chip texts (radio "Favourites", "Recently played", IPTV "Sources", Telegram settings), the search-mode marks (`searchui.js` ICON), rating stars, country flags. Decision: not part of this pass; a full swap to symbols is a design step of its own.
  - `clean_build.py`: removal no longer swallows errors (`ignore_errors`) - a read-only file is made writable and removed like `Remove-Item -Force`, any other failure stops the build; size line with thousands separators like the .ps1. Test has a read-only file in a removed and in a replaced add-on. Still different from the .ps1 on purpose: a stage without `userdata/favourites.xml` is skipped (the .ps1 stops). PowerShell still hangs here (40 s, checked again), the byte-for-byte comparison stays NOT verified.
  - CI `tests`: `agentC/test_all` failed on the runner too (not in the earlier note) - it had this PC's absolute path; now relative. Still red there: `t_tgsearch.js` drive rows (Node 20; no cause found by reading - no newer-engine syntax in drives.js / tgsearch.js), `t_skinxml` (needs an installed Kodi skin), `t_menus651` / `t_v8kodi` (files outside git; `t_v8kodi` also needs Pillow).
  - Tests: run_web_tests WEB TESTS OK, t_clean_build ALL OK, agentC OK, t_branding OK. Not released: needs the next version (bump + full build from the main checkout).
- 10.0.1 released (10/12): web + 4 Kodi add-ons carry the Kav help-button and text-tools-bar icons, the clean_build.py fixes; build made with the Python Clean-Build from the main checkout (nova zip 856 files). Owner decision taken: leftover text glyphs in chips stay for a later design step.
