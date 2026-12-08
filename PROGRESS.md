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
