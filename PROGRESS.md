# BN Stream V10.0 - progress (branch `v10`)

This file is the V10 state. `docs/PROGRESS.md` is the older programme log (9.x) and stays as it is.
Released and live: 9.4.9. Nothing of V10 is released or pushed.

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
