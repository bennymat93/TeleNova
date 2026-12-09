# BN Stream V10.0 - MASTER PLAN (for owner approval)

Branch `v10` (cut from `gh-pages` at released 9.4.9). Nothing in this plan is built yet except the measurement tools.
This file links to the detailed reports and does not repeat them. **Final after review** (20 review issues: section 10).
Short findings table: [FINDINGS.md](FINDINGS.md). State and how to resume: `PROGRESS.md` at the repository root.

| Detail | File |
|---|---|
| Project map, sizes, start-up | [phase0/01-project-map.md](phase0/01-project-map.md) |
| Web screens, 19 defects, screenshot index | [phase0/02-web-screens.md](phase0/02-web-screens.md), [02-shots-index.md](phase0/02-shots-index.md) |
| Kodi screens, Web vs Kodi gap, 17 Kodi bugs | [phase0/03-kodi-screens-and-gap.md](phase0/03-kodi-screens-and-gap.md) |
| Link pipeline traces | [phase0/04-pipeline-web.md](phase0/04-pipeline-web.md), [05-pipeline-kodi.md](phase0/05-pipeline-kodi.md) |
| Instrumentation + benchmark | [phase0/06-instrumentation-and-benchmark.md](phase0/06-instrumentation-and-benchmark.md), `src/qa/v10/bench/baseline.md` |
| Research | [phase1/11-ui-and-kodi-engine.md](phase1/11-ui-and-kodi-engine.md), [phase1/13-debrid-torrent-playback.md](phase1/13-debrid-torrent-playback.md) |
| Design direction + mock + token prototype | [phase2/21-design-direction.md](phase2/21-design-direction.md), [phase2/mock-owner.html](phase2/mock-owner.html) (Rubik inlined; source [mock.html](phase2/mock.html)), `phase2/tokens-example/` |
| Pipeline plan | [phase2/22-pipeline-plan.md](phase2/22-pipeline-plan.md) |

Marks: **(m)** measured by a command in phase 0-2; **(sim)** measured against a local mock with fixed latencies;
**[E]** estimate, not measured; **[K]** Kodi behaviour from research, not seen on a device.

**Caveat about the brief.** The owner's brief ("BN Stream V10.0 - master plan", phases 0-9) is a chat message and is
not stored in the repository. Phase names below come from `src/HANDOFF.md:5,17` (3 web interface, 4 pipeline,
5 screenshots stop, 6 Kodi, 7 extras, 8 Android, 8b iOS, 9 tests, then release). The exact item list of the brief's
Phase 7 was not available to this agent; section 6b evaluates the items named to it (sync, backup, wizard, updater,
device check, PWA) plus the neighbouring features found in the repo. The orchestrator must diff 6a / 6b against the
original message before the owner signs.

---

## 1. Where we are (measured baseline)

### 1.1 Web start-up (m) - Edge 158 headless, local server without gzip, first-run home, median of 3 cold runs
| CPU throttle | DOMContentLoaded | First contentful paint | Home usable | Home complete | Long tasks |
|---|---|---|---|---|---|
| x1 | 419 ms | 164 ms | 474 ms | 1796 ms | 1 (79 ms) |
| x4 | 947 ms | 324 ms | 964 ms | 2463 ms | 6 (774 ms) |
| x6 (weak-TV stand-in) | 2002 ms | 580 ms | 1922 ms | 3548 ms | 10 (1948 ms) |

Warm load (disk cache, no service worker) 399 ms. Outlier runs reach 5-6 s. First-run home pulls about 0.8 MB of
third-party data. Source: phase0/01.

### 1.2 Sizes and memory (m)
| Item | Value |
|---|---|
| Web eager JS (22 scripts) | 719,860 B raw / 240,414 B gzip |
| Web CSS (style + player) | 150,626 B raw / 35,387 B gzip |
| Web lazy JS (59 scripts) | 2.70 MB raw / 884 KB gzip |
| Service-worker precache (108 files) | 4.4 MB raw / 1.7 MB gzip |
| First visit on the wire | 3.19 MB, 34 scripts, 3 stylesheets |
| Web JS heap after idle + GC | 3.8 MB, about 2000 DOM nodes |
| `plugin.video.nova` zip | 69.3 MB (48 MB = `.nvp` blobs) |
| telescope / wizard / repository / uisounds zips | 1.14 / 0.74 / 0.73 / 0.13 MB |
| Kodi build parts (`build.json`) | 105.4 MB |
| Code volume | nova 105 py files / 35.7k lines; telescope 46 / 16.8k; 157 QA scripts + 115 web tests |

### 1.3 Link benchmark (sim) - 60 scenarios x 5 runs, ms median / worst
Mock latencies: RD 60 ms per call, add-on 150 ms, TorrServer 700 ms metadata + 900 ms first piece, Telegram 110 ms per
part. "First frame" is a bare `<video>` element, not `player.js`; Kodi rows have no player. Full table: phase2/22 section 1.

| Case | Web resolve | Web first frame | Kodi resolve | RD calls |
|---|---|---|---|---|
| Telegram file (reference) | 118 / 122 | **not measured** (first 128 KB at 249 / 250) | **no Kodi Telegram row** | 0 |
| RD cached, kept link (repeat press) | 0 / 1 | 120 / 137 | 2 / 4 | 0 at press |
| RD cached, already in account | 231 / 236 | 348 / 369 | - | 3 |
| RD cached, cold press | 659-756 | 776-861 | 603 / 606 | 6-7 |
| RD uncached | old path: no answer in 12 s; new path 2195 | - | 2272 / 2274 | 11-14 |
| RD dead magnet | 5545 / 5548 | - | 4197 / 4211 | 6-12 |
| RD 429 | fails in 74 (old path); plays via add-on address, frame 303 (new path) | | fails in 83 | 1 |
| Torrent (TorrServer), no pre-check | 0 / 1 | 1916 / 1933 | - | 0 |
| Torrent, with pre-check | 774 / 778 | 2683 / 2698 | 764 / 766 | 0 |
| Torrent, 0 seeders, no pre-check | hangs to the 12 s timeout | - | - | 0 |
| Direct MP4 / MKV | 0 | 121 / 133, 128 / 134 | 1 / 1 | 0 |
| Host with 3 s first byte | - | 6068-6804 (paid twice) | check 2013-2642 | - |
| Pack, wanted E03, no file hint | **plays S01E05 and reports success, 0/5 correct** | | **same, 0/5** | 6 |

**The headline goal has no reference number yet.** No Telegram first frame exists, on web or Kodi, not even
simulated. The only metric measured for both is "first 128 KB of data": Telegram 249 / 250, RD kept link 39 / 54,
RD cold press 696-792, torrent 951-1722. Step P0 adds the Telegram first-frame rows (section 7).
Not in the bench at all: live TV / HLS, My sources, Internet Archive, embeds (added in P0 as no-regression rows).

**P0 result (2026-12-08, baseline v2, simulated, median / worst ms).** First frame from the same page (real app page +
`player.js`): Telegram `tg_file_page` **298 / 298**, RD kept link `rd_kept_page` **107 / 121**, RD cold press
`rd_cold_page` 773 / 803. Kodi Telegram `k_tg_file` first 128 KB 267 / 292. New rows: `hls_live` 50 / 138 (first
piece, **no frame**: hls.js is not in the repository), `mysrc_direct` frame 225, `ia_meta` frame 319. Still not
demonstrated: HLS first frame, MKV engine cost, embeds, any Kodi first frame. Orphans per press: web `rd.js` 1, Kodi 1
on a played press, `rdv.js` 0 (it already keeps a ledger and sweeps after 24 h). Detail: `PROGRESS.md`, step P0.

### 1.4 Web vs Kodi gap (phase0/03 section 4)
- **Structural cause:** Kodi lists are drawn by the third-party `skin.fentastic`, changed by 880 lines of regex patches
  (`skinpatch.py`). BN owns only the player OSD include, 3 small dialogs and badges. The add-on has no window of its own.
- **Menu:** web has 16 entries in 3 groups; Kodi has up to 19 flat rows in another order (`default.py:238-273`; 15 fixed + 4 conditional, counted in review). Web has
  a title page; Kodi has none.
- **Web only:** Device check, local fault log, cast, PiP, quality switch / next link / copy link in the player, compat
  mode, 2 AI search modes (10 vs 8), 4 sleep detection methods, in-player failover mid-film, "known good link" memory.
- **Kodi only:** A-B loop, jump to time, audio delay, subtitle library on disk, ticker, UI sounds, reduce motion, build
  update / rollback, provider add-on install, bots menus.
- **Same:** My sources (15 types, 5 kinds), 58 synced settings, 8 theme ids.
- **Present on both but not synced:** 4 skip-intro settings, `resume_same`, 17 result-filter settings, 3 AI settings.

### 1.5 Top bugs found
| # | Where | Bug | Evidence |
|---|---|---|---|
| 1 | Web + Kodi | Pack without a file hint plays the largest file (wrong episode) and counts as success | bench (sim) 0/5; `web/rd.js:34-42`, `realdebrid.py:560-569` |
| 2 | Web (+ Kodi in part) | Orphaned Real-Debrid transfers. Web hash path: left on every exit except "closed" (timeout, error, no link, failover). Kodi: deletes on any error (`realdebrid.py:812-817`), so it leaves only successful hash-mode torrents (kept, untracked) and service threads that outlive a plugin timeout (`rpc.py:59-62`) | `web/rd.js:286`; `realdebrid.py:802-817` |
| 3 | Web | Old RD hash path gives no answer for an uncached torrent (modal can wait 10 min) | bench (sim); `sources.js:2065` (`maxWait: 600000`) |
| 4 | Kodi | Main entry (nova tile) loses warm-up and failover; a Telegram start slower than 4 s is a plain Kodi error | phase0/05 B3 |
| 5 | Web | Unplayable file shows only a spinner (D13); dead link found only at 20 s | phase0/02, phase0/04 |
| 6 | Web TV | On-screen keyboard opens by itself on 8 pages and covers about 40 % of the screen (D2) | `osk.js:221-232` |
| 7 | Web | Search icon drawn over the mode button at 768-1920 (D1); raw key `cat_search` shown (D3); 4K desktop page is 35 % wide with tiny text (D5) | phase0/02 |
| 8 | Kodi | Settings labels are English literals; player menus are Hebrew literals with no en / ru (K2, K3) | `settings.xml:3-119`; `player_menus.py:65-142` |
| 9 | Kodi | Screenshot key opens a folder browser over the video and saves nothing (K5) | `bn_player.xml:20` |
| 10 | Both | Four product names in UI text: BN Stream / TeleNova / BN / NovaTV (K7) | phase0/03 |
| 11 | Web | WebTorrent rows can show "verified" but can never play | `p2p.js:88` |
| 12 | Repo | Version is set in 6+ places and `bump.py` skips `web/version.js`; 11 byte-identical libs are duplicated in nova and telescope; apps are at 8.0.2 while web is 9.4.9 | phase0/01 section 9 |

### 1.6 What could NOT be measured or captured, and why
| Missing | Reason | Who can close it |
|---|---|---|
| **Telegram first frame (web and Kodi), the reference for the main goal** | the bare bench page has no service-worker bridge; the Kodi bench has no Telegram row | step P0 (`tg_file_page`, `k_tg_file`); real numbers: owner |
| **Brief research items not done:** leading streaming UIs, 10-foot UI sources (beyond the 35 sourced rules already in `docs/DESIGN_PRINCIPLES.md`), respected resolver add-ons (Umbrella, Fen-light, POV, Seren, a4kScrapers, ResolveURL: licences and ranking code not read). Report 11 holds no URL of a competitor study; there is no report 12 | fetch budget; kodi.wiki 403 | optional step RS (section 7); until then "unlike the others" and the ranking weights are opinion / starting values |
| Old-engine behaviour of the new CSS; engine version of the owner's TVs | only current Chromium was run | U2 / U3 gate (old Chromium build) + owner reads it from Device check |
| "Before" picture of the link list (sources sheet) | needs an account; no mock source was wired | P0 / U1: capture it against the bench mock add-on |
| Two devices on one RD account | mock has one client | P0 scenarios `two_clients_*` |
| Any real latency (RD, CDN, swarm, Telegram) | no account available to agents; `live.js` was never run | owner (section 8, D6) |
| `player.js` first frame, MKV engine cost | bench uses a bare `<video>`; Playwright Chromium has no H.264 / AAC | step P0 (full-page run in Edge) |
| Kodi first frame, Kodi memory, Kodi start-up | no player in the bench; local Kodi runs build **6.6.1**, not 9.4.9 | step K0 after owner agrees to update the local build |
| **All Kodi screenshots (0 captured)** | build 6.6.1 on the PC; Kodi 21 saves no screenshot while its screenshot folder is unset (a settings change) | step K0; `src/qa/v10/kodi_shots.py` exists but **its capture path has never run**; player / OSD states need manual key presses. Failure branch: section 7, K0 |
| Real TMDB screens, logged-in Telegram / RD / Drive screens, favourites / history with data | no keys or logins | owner, optional |
| Service-worker repeat visit | needs https | preview URL (step U6) |
| Light theme, other theme packs, Russian screens | not in the capture run | step U5 captures |
| Stalls per hour, seek time, cheap-box numbers | only come from debug records on a real device | owner, after release candidate |
| Kodi skinning facts marked [K] | kodi.wiki returned 403 during research | step K0 spike on Kodi 21.3 |

467 web baseline PNGs (7 viewports) are in `design/v10/baseline/` (not committed, 216 MB). So that another account
can continue from the repository alone: the 14 probe logs of that run are copied to `docs/v10/baseline-logs/`
(committable, 350 KB), and the PNGs are regenerated from the 9.4.9 commit by the command in root `PROGRESS.md`
(about 2 minutes per viewport). The baseline has the title page (mock data) but **not** the link list, light theme,
Russian or any logged-in screen.

---

## 2. The design direction: "Kav" (קו)

Mock: [phase2/mock-owner.html](phase2/mock-owner.html) (home, title page, link list; RTL; no scripts; Rubik Regular
+ Bold inlined; re-checked (m) after the review fixes at 9 sizes from 320 to 3840x2160: 0 px overflow, 0 external
requests, 51 / 51 focusable controls show a ring - in current Chromium only). Full specification: [phase2/21-design-direction.md](phase2/21-design-direction.md).

**Idea:** flat opaque ink-navy planes, warm paper text, and one amber line. The line is the only ornament and always
carries state: where you are, progress, and whether a press will play at once. No blur, glass, shadow, gradient or glow.
Focus is one style everywhere: a near-white "paper" ring and inverted plate. Amber is never focus.

| | A. Glass Marquee (today's look, evolved) | B. Poster Wall (Netflix / Plex family) | **C. Kav** |
|---|---|---|---|
| Works natively in Kodi | no: blur, shadow and gradients need pre-rendered substitutes (23 4K textures today) | partly: fanart layers, overdraw on slow boxes | **yes: solid tints, 9-slice ring, about 7 small textures** |
| 720p washed-out TV | glass edges and glows vanish, gradients band | text depends on each backdrop | focus ring 12.58:1 in the washed simulation (m) vs 7.72:1 for today's gold ring |
| Weak devices | needs a second "lite" look | one backdrop download per focus | one look, nothing to switch off |
| Distinct from other apps | medium | low | high |
| Build cost [E] | low web, high Kodi | medium web, high Kodi | lowest on both |

**Why Kav:** it is the only one of the three defined entirely by things both engines draw natively, so "identical on
Web and Kodi" does not become a permanent chase of substitutes; and its one original idea serves priority 2 (a press
starts the right content) instead of decorating.

Key values: dark `bg #0B0F19`, text `#F3F0E7`, accent `#EDB345`, focus `#F8F0DA`; 0 WCAG 2.2 failures in the generated
contrast table (m). Type: Rubik Regular / Medium / Bold, bundled on both targets (the only checked family with Hebrew +
Latin + Cyrillic); TV sizes 24 / 28 / 34 / 44 / 64 px on a 1080 canvas. Motion: 150 / 250 / 400 ms, cubic ease-out,
no bounce. Known weak spot: `bg` and `s1` planes are close and may merge on crushed-black panels (R5).
**Not yet seen on a real TV, in an old browser engine, or in Kodi.**

**Minimum browser engine (decision).** V10 may not raise the floor of 9.4.9 (custom properties, flexbox, grid,
ES2017). On that floor every screen must stay operable with a remote: focus is written as plain `:focus` plus a
`:focus:not(:focus-visible)` reset (the pattern 9.4.9 already uses, `web/style.css:73-76`), `aspect-ratio` only behind
`@supports`, no `:has()`, flex `gap` only where its absence is harmless. Rules: phase2/21 section 7a. Which engines the
owner's TVs really run is not measured; the gate is in U2 / U3.

**Readiness marks on Home (decision after review).** Home does no source search and no Real-Debrid call per card. A
card carries a mark only when a verdict is already kept on the device (resume, history, a file already in the
account, a held Telegram probe). The title page runs the one search when opened; episodes mark only "resume" and
"next". The mock was redrawn this way (2 marked cards of 9). Budget: phase2/22 section 4.8.

**"Unlike Netflix / Apple TV / Plex / Stremio"** is an opinion from general knowledge, not a study (see 1.6).

## 3. New interface ideas (problem -> idea)

Full table with evidence: phase2/21 section 9.

| # | Problem observed | Idea |
|---|---|---|
| I1 | Kodi root is up to 19 flat rows; resume needs a walk | **Resume deck** first on Home, Play focused on entry, one press resumes with the remembered link |
| I2 | RD work is invisible and happens after the press; "cached" no longer means playable | **Readiness mark** (shape + word) - only where a verdict already exists: resume / history cards, the title page after its search, resume and next episode, every row of the link list. Never a search per Home card |
| I3 | Picker waits for all stages; Kodi has no title page | **Play = best link**; "all links" is optional |
| I4 | Web has one merged list, Kodi fixed groups; wrong pack file plays silently | **The ladder**: one ranked list, fixed columns, filter chips with counts, the matched pack file shown |
| I5 | Spinner on failure; dead link found at 20 s | **Failure stays in place**: the row shows the reason, the next row starts by itself |
| I6 | Next link / quality switch are web-only; Kodi has no mid-film failover | **Switch source inside the player** (top of the same ladder as a strip) |
| I7 | Presses wait 6-15 s with no feedback | **Press feedback rule**: pressed control becomes a stage label within 150 ms |
| I8 | D1, D2, D4, D9 search defects | **Search**: mode chips after the field; first TV focus is never a text field; local hits first |
| I9 | Finding something needs 16-18 menu entries | **"How much time do you have?"** chips on Home, filtering data already loaded |
| I10 | Menus differ; four product names | **One 6-entry menu on both**: Home, Movies, Series, Live, Search, More; header says "BN Stream" only |
| I11 | Hero costs data and long tasks | **Peek line**: one text line describes the focused card |

## 4. Design system / token pipeline - decision

**Chosen:** one source file `src/design/bn.tokens.json` (DTCG 2025.10 shape, colours authored in OKLCH) compiled by an
in-repo, stdlib-only `src/tools/tokens_build.py` to committed outputs: `web/tokens.css`, Kodi colour files (hex ARGB),
`Font_bn.xml`, `Includes_Tokens.xml`, `textures.json`. `--check` is the contrast gate and joins the release recipe.
A working prototype exists in `docs/v10/phase2/tokens-example/` (150-line generator, real outputs).

Rejected: Style Dictionary (adds Node + npm to a repo with no bundler; Kodi formats still hand-written), hand-kept twin
files (drift is the current disease), CSS as the source (cannot carry Kodi-only facts). Comparison: phase2/21 section 10.

Fallback that does not depend on unverified Kodi behaviour: the generator substitutes token values into window XML
templates at build time. Migration of `web/style.css` uses an alias block (`--s1: var(--bn-s1)`) first, then removes
old names screen by screen.

## 5. Shared resolver - decision, and pipeline targets

**Chosen (option A):** one specification, twin implementations `web/linkcore.js` and
`src/plugin.video.telescope/resources/lib/linkcore.py`, kept identical by shared JSON test vectors - the pattern this
repo already uses for `sleepcore` and `syncdoc`. Hardened two ways: (a) one data file `linkspec.json` holds every
weight, timeout, regex and error class; (b) the core does no network (`step(state, event) -> actions`), so the whole
Real-Debrid state machine is compared between JS and Python, not only helpers.

Rejected: resolver in the Cloudflare Worker (it would see every token and hash, and becomes a single point of
failure), a JS engine inside Kodi (native binaries), Python in the browser (size, weak TVs). Detail: phase2/22 section 4.

Torrent engines: Web and Android = debrid first, optional user-supplied TorrServer address. Kodi = TorrServer, then
Torrest, then Elementum (a default order, not a removal). **Both changes wait for D2:** approved = WebTorrent rows
hidden (they can never play) and the new Kodi order; not answered = rows stay but are never marked "verified", and
today's order (Torrest, TorrServer, Elementum) stays.

Several devices on one RD account: a device deletes only what it added; a torrent it did not add is "borrowed"
(never deleted, trusted 10 minutes, re-resolved if its link dies); the rate budget is 100 calls / minute per device
against the 250 / minute account limit. Detail and the two-client bench scenarios: phase2/22 section 4.4.

All targets below use the same marks: resolve = press to a playable address; frame = press to first decoded frame.
Arithmetic for every bench target: phase2/22 section 3 (calls x 60 ms + waits).

| Case | Baseline (sim) | Bench target, median / worst | Real goal (owner devices only) |
|---|---|---|---|
| Telegram (reference) | frame **not measured**; first 128 KB 249 / 250 | P0 produces `tg_file_page` frame; then no regression | frame <= 1.5 s median desktop, 2.5 s weak box [E] |
| RD cached, pre-resolved (top / focused row, next episode) | first frame 120 / 137 on repeat press only (bare `<video>`) | resolve <= 5 / 20 ms, frame <= 140 / 200 ms; full-page frame <= Telegram full-page frame + 100 ms | Telegram median + 0.5 s |
| RD cached, cold press | resolve 659-756, 6-7 calls | <= 560 / 650 ms, <= 6 calls, web and Kodi (6 x 60 + one 150 ms wait + overhead; the earlier 400 ms could not be derived) | <= 3 s desktop, <= 6 s weak TV |
| RD uncached verdict | none in 12 s (old web path) | <= 2300 / 2500 ms on every path, then next candidate | <= 4 s |
| RD dead | 5545 web | <= 4600 ms | - |
| RD 429 | old paths fail | always falls back, frame <= 330 / 400 ms | - |
| Torrent with pre-check | frame 2683 | <= 1950 / 2100 ms | <= 8 s median on a healthy swarm |
| Torrent 0 seeders | 12 s hang | fails <= 1000 ms with a code - **mock only** (the mock reports seeders at once) | real rule: fail at the 8 s metadata deadline, or at 15 s without first bytes |
| Live HLS, My sources, Internet Archive | not in the bench | P0 adds rows; then no slower than +10 % | channel start <= 3 s desktop [E] |
| Slow first byte (3 s host) | frame 6068-6804 | <= 3300 / 3500 ms | - |
| Wrong file from a pack | 0/5 correct | **0 wrong-file plays** | - |
| Orphaned RD transfers | not counted | **0** in every scenario including abort | owner checks his RD list after a week |
| Hangs without an error code | present | **0** | <= 2 % failed presses on ready rows, <= 1 stall / hour |

**"As fast as Telegram" is not demonstrated.** What the bench shows today: a kept RD link delivers data sooner than
Telegram (39 vs 249 ms to the first 128 KB) and a cold RD press is about 3x slower (696-792). No first-frame
comparison exists until P0. A cold RD press still costs 3-6 calls after V10. Every "real goal" needs the owner's
account and devices.

---

## 6. Work lists with cost and benefit

Cost: **S** <= 2 h, **M** 2-6 h, **L** 6-15 h of agent run time. All hours are estimates [E]; the only calibration is
the 9.4.9 round (82 minutes for 9 agents, `src/HANDOFF.md:18`).

### 6a. What the owner asked for (brief Phases 3-9, per `src/HANDOFF.md:17`)
| Phase | Item | Cost [E] | Benefit |
|---|---|---|---|
| 3 | Token source + generator + bundled Rubik in the repo | S (1-2 h; prototype exists) | one place for every colour / size; stops drift |
| 3 | Web re-skin to Kav: shell, Home with resume deck, title page, ladder, search, player chrome, settings, dialogs | L (8-12 h) | the new look; fixes D1-D12 in passing |
| 3 | One 6-entry menu, one product name, press-feedback rule | S-M (2-3 h) | Web = Kodi structure; no silent presses |
| 4 | P0 finish measurement (orphans column, full-page `player.js` run, new scenarios) | S-M (2-3 h) | makes every later gain provable |
| 4 | `linkcore` + `matchFile` (wrong-episode fix) | M (3-4 h) | priority 1: right content |
| 4 | Journal + cancel + cleanup (no orphans) | M (3-4 h) | account safety |
| 4 | RD state machine, token bucket, 429 fallback, proactive refresh on Kodi | L (6-8 h) | cold press 659-756 -> <= 560 ms (sim); uncached and 429 answer on every path |
| 4 | Player-first press, keep + pre-resolve, best-2 race, first-byte deadline | L (6-8 h) | "as fast as Telegram" for top rows; slow host 6.8 s -> 3.3 s (sim) |
| 4 | Torrent: keep swarm after check, deadlines, engine order | M (3-4 h) | 2683 -> <= 1950 ms; no 12 s hangs (sim) |
| 4 | Search cache, next-episode pre-resolve, merged ranking, subtitles at press | M-L (5-7 h) | next episode becomes a ready press |
| 3 | Keep the 8 existing theme packs working beside Kav while D1 is unanswered (old packs keep the old CSS; new components need a fallback colour mapping per pack + 8 extra walker runs) | M (2-4 h); 0 if D1 is approved | no feature removed without the owner |
| 3 | Old-engine pass: focus / spacing rules of section 2, walk in an old Chromium build | S-M (2-3 h) | old TVs stay usable |
| 5 | Graphics G1: vector app icon in the Kav language, exports 16-1024 px (web manifest, favicon, Kodi `icon.png` / fanart, Android adaptive, iOS set) | M (2-3 h) | one identity on every platform |
| 5 | Graphics G2: one icon set (single SVG sprite for web, the same shapes rendered to PNG for Kodi at 1x / 2x); raster scales for 720p / 1080p / 4K | M (3-4 h) | Web and Kodi show the same symbols |
| 5 | Graphics G3: weak-screen checks at 1280x720 TV with the washed simulation, reduced-motion and light captures | S (1-2 h) | proves the 720p claim |
| 5 | "After" screenshot set + before / after page (section 9); STOP for the owner | S (1-2 h) | owner sees the result before Kodi work starts |
| 6 | Kodi: 6 BN-owned windows (home, title, ladder, search, player strip, prompt) + RTL includes + fonts | L (12-18 h; the largest item). **Not a firm figure before the K0 spike**: it rests on behaviour nobody has seen on a device | identical look; removes dependence on skin regex patches for main screens |
| 6 | Kodi nova-tile path: warm-up, failover, one interpreter less | M (3-4 h) | fixes bug 4 |
| 6 | Kodi settings and player menus in he / en / ru (K2-K4), category fix (K6), screenshot key (K5) | M (3-4 h) | Hebrew-first product stops showing English settings |
| 7 | Extras | see 6b | |
| 8 | Universal Android app on the new interface (phone / tablet / TV / car) | L (8-12 h) + owner signing key | apps leave 8.0.2 |
| 8b | iOS (iPhone + iPad) through the `ios-app` workflow only | M (3-5 h) + owner device check | same |
| 9 | Full test pass: unit lists, web tests, bench vs targets, screenshots diff, `qa_live.ps1` on Kodi | M (3-5 h) | "nothing broken" |
| 10 | Release V10.0 everywhere + site verification | S (1-2 h) | - |

Total [E]: about 80-125 agent-hours of work (review added graphics, theme-pack upkeep, old-engine pass, gates),
roughly 22-34 hours of wall time with up to 4 agents in parallel
(the earlier figure given to the owner was 18-25 h, `src/HANDOFF.md:18`; the Kodi windows are the main uncertainty).

### 6b. Not asked for, but evaluated: already in the repo, or worth doing
Evidence = file exists in the listing unless a line is given. "Exists" means code is present, not that it was run live.

| Item | State | Evidence | Recommendation | Cost [E] |
|---|---|---|---|---|
| Sync between devices | **exists** | `web/websync.js`, `web/syncdoc.js`, `web/twins.js`; nova `cloudsync.py`, `autosync.py`, `syncdoc.py`; 58 synced rows (phase0/03) | keep; add the unsynced twins (skip intro, `resume_same`, filters) | S |
| Backup / restore | **exists** | `web/backup.js`; nova `backup.py:285,323,414`; `gdrive.js` / `gdrive.py` | keep; restyle only | - |
| Device-to-device transfer | **exists** | `web/transfer.js`, nova `transfer.py`, Worker `/xfer` (`docs/PROGRESS.md:11`) | keep | - |
| First-run wizard | **partial** | `src/plugin.program.novawizard/default.py` (one select + progress flow); web has a first-run home and a consent wizard only for Sleep | one short first-run flow in the Kav style on web; restyle the Kodi wizard. Do not build a new wizard engine | M |
| Updater + rollback | **exists on Kodi**, partial elsewhere | nova `sysupdate.py:373-378` (rollback row), `:90` auto-update check; web updates through `sw.js`; Android / iOS / Mac artifacts at 8.0.2 | keep; apps catch up in Phases 8 / 8b | - |
| Device check | **exists on web, missing on Kodi** | `web/devcheck.js`; gap table phase0/03 | add a small Kodi version (grey ramp, codec list, speed) - also needed for design risk R5 | S-M |
| Local fault log | **exists on web, missing on Kodi** | `web/faultlog.js` | Kodi twin writing to the profile; reuse `tnperfrec` pattern | S |
| PWA (install, offline shell) | **exists** | `web/manifest.webmanifest:8` (`standalone`), `web/app.js:324` (install prompt), `web/sw.js` (108 precached files) | keep; add fonts + `tokens.css` to precache; measure the repeat visit on the preview URL | S |
| Profiles + owner PIN | **exists** | `web/users_ui.js`, `web/store.js`; nova `users.py`, `acl.py`, `profiles.py` | keep | - |
| Help centre | **exists** | `web/help.js`; nova `helpcenter.py`, `bnhelp.py` | update texts for V10 screens | S |
| Self-heal / supervisor | **exists** | `web/safe.js`; nova `supervisor.py` | keep | - |
| Start-timing log | **exists** (extended in phase 0) | `web/perf.js`; `tnperf.py`, `tnperfrec.py` | keep; show median / worst on the Status page | S |
| Speed test | **Kodi exists; web partial** | nova `speedtest.py`; web has `startctl.js` net timing only | fold into Device check | S |
| Skip intro | **exists on both**, settings not synced | `web/skipintro.js`; nova `skipintro.py` | sync the 4 settings | S |
| Cast / PiP | **web only** | gap table phase0/03 | leave out of V10.0 on Kodi (Kodi is the receiver) | - |
| Reduce motion | **Kodi only** as a setting | gap table | generated from tokens on both (free with step U1) | - |
| Languages | **web he / en / ru; Kodi partial** | `web/i18n.js`; K2-K4 | covered in 6a Phase 6 | - |
| Visual regression | **partial** | `src/qa/v10/shots.mjs` captures; no image diff | add a pixel-diff step to the walker | S |
| Tests in CI | **missing** | `.github/workflows/` holds only catalog, epg, ios-app, mac-app | a workflow that runs `run_web_tests.py` + the Python unit list on push to `v10` | S |

Own findings worth doing (cheap, reduce breakage):

| Finding | Recommendation | Cost [E] |
|---|---|---|
| Version in 6+ places; `bump.py` skips `web/version.js` | make `bump.py` the single writer, with a test | S |
| `MODULES` in `app.js` and the list in `sw.js` are synced by hand | generate one from the other + test | S |
| 11 byte-identical libs duplicated in nova and telescope | a parity test now (S); real de-duplication deferred | S |
| `web/_samples` (44 MB, git-excluded) and `web/tests` sit inside the deployed `web/` | exclude `web/tests` from the precache and the release copy | S |
| `ai.js`, `help.js`, `aictx.js`, `aiusage.js`, `aikeys.js` load eagerly | lazy-load: cuts the 240 KB gzip eager payload (size per file not measured) | S |
| Dead files: zero-byte root `Includes_BNV8.xml`, `test.mjs`, `src/App.test.tsx`, `web/sleepcore.js` has no loader | delete after owner OK (section 8, D9) | S |
| `hls.js` requested on Home (D16-D18) | load on first HLS play | S |

---

## 7. Ordered execution plan

Cost-saving choices already made: one design direction and one mock; twins + vectors instead of a new runtime; an
in-repo generator instead of a Node toolchain; BN windows only for the 6 screens that carry the identity, with stock
Kodi dialogs and the existing OSD patches kept elsewhere; every step is behind a flag so rollback needs no release;
the walker, bench and test runners from phase 0 are reused as the gates.

Two tracks are independent after approval: **U** (interface) and **P** (pipeline). They touch `web/sources.js` and
`web/player.js` in different regions; the only shared contract is the readiness verdict (U4 needs P5).

| Step | What | Depends on | Parallel with | Verification gate | Rollback |
|---|---|---|---|---|---|
| **K0** | Kodi spike (S-M), **a hard gate: no Kodi estimate is given to the owner and K1 does not start before its note exists.** (1) update the local Kodi to the current build with `deploy_local.py` (owner OK, D5); (2) test R1 / R2: add-on window fonts, colours, includes, 9-slice masks, RTL labels with U+2068 / U+200F; (3) **playback from a window**: start a playable `plugin://` route from a WindowXML with `PlayMedia`, confirm `setResolvedUrl`, the failover hook, resume point and `onAVStarted` all fire, and define what the window does when video starts and ends (close at `onAVStarted`, reopen with the same focus on stop); (4) run `kodi_shots.py` for the Kodi baseline. **If capture fails:** the script falls back to `--set-path` (sets the screenshot folder for the run and restores it); if that fails too, the owner takes the 41 screens with the manual list in phase0/03 section 3 before K1 starts, and K1's gate is then "side by side with the owner's set"; if no set exists, K1's gate drops to `qa_live.ps1` + web-vs-Kodi comparison only and the plan says so at the Phase 5 stop | owner D5 | U1, P0 | spike note with pass / fail per [K] item and per playback hook; baseline PNGs exist or the failure branch is recorded | none needed (test window only) |
| **RS** | Optional bounded research (S, about 10 fetches): leading streaming UIs, 10-foot sources, ranking code and licences of the named resolver add-ons; each finding mapped to a decision or to "no change" in FINDINGS.md | - | U1, P0 | FINDINGS rows with URLs | none |
| **U1** | Tokens + generator + Rubik (Regular, Medium, Bold) into the repo; `web/tokens.css` loaded with an alias block; no visual change yet. First action: regenerate the web baseline from the 9.4.9 commit if `design/v10/baseline/` is absent, and capture the link list and title page against mock data (bench mock add-on) so "before" exists for the ladder | - | P0, K0 | `tokens_build.py --check` 0 failures; web tests OK; screenshots equal to baseline; link-list "before" PNG exists | remove one `<link>` |
| **U2** | Web shell + 6-entry menu + Home (resume deck, peek line, time chips) behind `ui_v10`. **D1 variant:** not answered = the 8 theme ids keep working (old packs render the old CSS; new components take a mapped palette per pack) and Kav dark is only the default; approved = dark + light only. **D8:** the menu mapping of section 7b is the checklist | U1, D1 (variant), D8 | P1-P3 | gates G-a..G-f of section 7a; D5 / D6 gone; every old route of 7b reachable (test) | flag off |
| **U3** | Title page, ladder, search (D1-D4, D9), press-feedback rule, dialogs (D11-D13) | U2 | P3-P5 | gates G-a..G-g of section 7a (incl. the old-engine focus walk and remote-only walk of every screen) | flag off |
| **U4** | Player chrome + in-player source strip + readiness marks wired to real verdicts | U3, P5 | P6 | no mark without a verdict (test); player tests | flag off |
| **P0** | Finish measurement: orphans column; scenarios `abort_mid_resolve`, `pre_resolved_press`, `race_two`, `next_episode`, `two_clients_sweep`, `two_clients_rate`, `hls_live`, `mysrc_direct`, `ia_meta`; full-page `player.js` run **including Telegram through the service-worker bridge (`tg_file_page`) = the missing Telegram first frame**; Kodi `k_tg_file` row; missing marks. If a row cannot be built in the harness, the plan and PROGRESS say so and the matching target stays "not demonstrated" | - | U1 | baseline v2 equals v1 on shared rows; Telegram and RD have a frame number from the same page | test-only files |
| **P1** | `linkspec.json` + `linkcore` twins: `matchFile`, error list, `rank` | P0 | U2 | vectors identical in JS and Python; wrong-episode scenarios 5/5 right file or `pack_no_match` | flag `match` |
| **P2** | Journal, cancel, cleanup, sweep; Kodi `rd_cancel`; shared-account rules (own ids only, `borrowed`, re-read before delete, 100 / min per device, journal in the sync doc when sync is on) | P1 | U2 | orphans = 0 in every scenario; `two_clients_*` pass | flag `journal` |
| **P3** | RD state machine replaces three resolvers; token bucket; 429 fallback | P2 | U3 | section 5 cold / uncached / dead / 429 targets | flag `rdcore` (old code kept one release) |
| **P4+P5** (merged) | Player-first press; keep-don't-delete; pre-resolve top / focused row | P3, D3 | U3 | pre-resolved press <= 5 / 20 ms, frame <= 140 / 200 ms; orphans still 0 | flags `playerfirst`, `preresolve` |
| **P6** | Best-2 race, 4 s first-byte deadline, probe bytes reused | P5 | U4 | slow-host frame <= 3300 / 3500 ms | flag `race` |
| **P8+P9** (merged) | Torrent fixes; search cache; next-episode pre-resolve; subtitles at press. **D2 variant:** approved = hide WebTorrent rows + new Kodi engine order; not answered = rows stay, never "verified", old order. Before costing: check that every P2P start reaches the start controller (only the `meta` deadline is unwired) | P6, D2 (variant) | U4 | torrent targets; next episode = pre-resolved numbers | per-feature flags |
| **P10** | Merged ranking + device profile on both | P8 | U5 | rank vectors identical; mixed-list scenario picks the playable row | flag `rank_v10` |
| **G1-G3** | Phase 5 graphics: app icon + exports, one icon set for web and Kodi, 720p washed / reduced-motion / light captures (section 6a) | U1 (tokens) | U2-U4 | every export exists at its size (script check); icon set used by both targets (no second set in the tree); captures listed in section 9 exist | per commit |
| **U5 = Phase 5 STOP** | "After" screenshots + comparison page (section 9). **No answer within 10 minutes = approved** | U4, G1-G3 | - | owner view | - |
| **U6** | Web preview at `/TeleNova/web-v10/`. **It is the same origin as the live app**, so: (1) the preview build takes a storage namespace from its path - `localStorage` prefix, IndexedDB names, Cache Storage names, BroadcastChannel names (today fixed: `web/store.js:391`, `web/mysources.js:970`); it starts empty and never writes a `bn_` / `tn_` key; (2) an optional one-way "copy my settings into the preview" that excludes the Telegram session (two copies of one session can end both logins) - the preview needs its own Telegram login, typed by the owner, or runs without Telegram; (3) test: 9.4.9 loaded after a preview session sees unchanged storage; (4) the push follows the repository rule - it is a release with a raised version (`bump.py` 9.4.x, news "V10 preview folder", full build, addons.xml check), at most one preview push per phase; removal of the folder is one more bumped push | U5, D4 | K1 | preview serves; SW repeat visit measured; storage-isolation test green; live site byte-identical except version files | bumped push that removes the folder |
| **K1** | Kodi BN windows: home, title, ladder (shared includes: row, card, button, RTL variants). Includes the **route table**: which `plugin://` URLs open a BN window and which stay directory listings, so Fentastic widgets, Kodi favourites, the keymap and Back keep working (old URLs keep resolving; a window is opened by its route, never only from Home) | K0 (passed), U5, P10 | K2, extras | `kodi_shots.py` vs web shots side by side (or the K0 failure branch); `qa_live.ps1`; every route of the table opened from a favourite and from a widget; 0 add-on errors in `kodi.log`; idle check before any restart | setting `ui_v10` off -> existing Fentastic screens |
| **K2** | Kodi search, player strip, prompt; nova-tile path (P7); mid-film failover; settings language files; K5 / K6 | K1 | extras | `perf_records.jsonl` picked -> av_started; unit list | settings flag |
| **X** | Extras from 6b marked S / M (CI workflow, Kodi device check + fault log, sync twins, lazy AI modules, wizard restyle; the version writer is mandatory, see above) | U1 | any step - small, independent | each has its own test | per commit |
| **A** | Universal Android app on the new interface (continues `android/` + `android/research/`) - **last build step** | U5, P10 | K2 | emulator runs on phone / tablet / TV AVDs; no Automotive image on this PC | old APK stays published |
| **I** | iOS via the `ios-app` workflow (if the workflow is disabled: ask, do not enable) | A | - | workflow artifact; owner device | old build stays |
| **X** (cont.) | Extras from 6b - see next row; the **version writer fix** (`bump.py` also writes `web/version.js`, with a test) is not optional: R depends on it | - | - | - | - |
| **T** | Full regression: unit lists, `run_web_tests.py`, bench vs section 5, screenshot diff, Kodi live, the test matrix of 7a, 9.4.9 code against V10-written storage (rollback safety) | all | - | every gate of 7a green; list of what was not verified live | - |
| **M** | Bring `v10` onto the current `gh-pages` (which keeps receiving automatic catalogue / EPG commits, `.github/workflows/catalog.yml:88`): rebase or merge, resolve, **re-run T** | T | - | T green on the merged tree | drop the merge |
| **R** | Release V10.0. Depends on the version-writer fix. Checklist from `src/HANDOFF.md:17`: `bump.py 10.0.0` (all four add-ons + web), full build (stage, `Clean-Build.ps1`, `build_config.py`, `package.py`), `addons.xml`, About page, guides, `apk/version.json`, HANDOFF + PROGRESS, push `gh-pages`, verify the site | M, X (version writer) | - | site serves 10.0.0 in `repo/addons.xml` **and** in `web/version.js`; About shows 10.0.0 | previous zips stay in `repo/`; Kodi rollback row exists (`sysupdate.py:373`) |

### 7a. Gates that every step must pass (added in review)

| Gate | Measure | Limit | Tool |
|---|---|---|---|
| G-a No overflow, no errors | horizontal overflow; uncaught page errors; **console errors** | 0 / 0 / 0 at 7 viewports | `shots.mjs` probe logs |
| G-b Start-up | section 1.1 rows at CPU x1 / x4 / x6 | not worse by > 10 % | `web_startup.mjs` |
| G-c No layout shift | cumulative layout shift on Home and title page (PerformanceObserver `layout-shift`), mock data, CPU x6 | <= 0.05; placeholders (flat `s2` plates = the skeleton) have the final size | added to `web_startup.mjs` |
| G-d Frame budget | long tasks and dropped frames during a 10-press focus walk on Home and the ladder at CPU x6 | no long task > 100 ms during focus moves; a "60 fps" claim is made only if measured on a real box (owner) | added to `web_startup.mjs` |
| G-e Lists | rails and lists above 40 items render a window, not all rows; DOM nodes on Home | <= baseline about 2000 nodes; images `loading=lazy` / decoded off-screen only on demand | probe in the walker |
| G-f Remote only | every screen of the walker reached, operated and left with arrows / OK / Back only; first TV focus never a text field | 0 traps, 0 unreachable controls | focus-walk step in `shots.mjs` |
| G-g Old engine | focus walk + one capture set in an old Chromium build (version recorded); owner's oldest TV once | ring on every focusable; no overlap | Playwright with an old build; owner |
| G-h Kodi log | `kodi.log` during `qa_live.ps1` | 0 add-on errors / tracebacks | grep in the live script |
| G-i Bench | section 5 rows | pass / fail per target; orphans 0; wrong file 0 | `bench.js`, `run_kodi.py` |

Test matrix (T). "Agent" = can be run here; "owner" = needs his device.

| Target | Who | What |
|---|---|---|
| Edge / Chromium current, 7 viewports, he + en + ru, dark + light | agent | walker, web tests, bench |
| Old Chromium build (G-g) | agent | focus walk, one capture set |
| Firefox current | agent, if Playwright Firefox installs; else stated as not run | walker at 1366 + 360 |
| Safari / iPhone / iPad | owner | Home, title, play one link |
| Android phone / tablet / TV (emulator AVDs) | agent | start, Home, play |
| Cheap streamer box + oldest TV browser | owner | Device check, focus walk, one play per source type, debug records for a week |
| Kodi 21 on this PC (after D5) | agent | `qa_live.ps1`, `kodi_shots.py`, perf records |
| Kodi on the owner's box | owner | Home, play, resume, failover |

### 7b. Menu mapping (D8): every current entry -> its V10 place

"Nothing is deleted" is checked by a test that opens every old route. Web: the 16 entries are the walker routes
(`src/qa/v10/routes.json`); Kodi: `default.py:238-273`.

| Current entry (Kodi root row / web menu) | V10 place |
|---|---|
| Search (`hub_search`) | **Search** |
| Movies | **Movies** |
| Series | **Series** |
| TV / Live | **Live** |
| Radio | Live -> Radio tab |
| History | **Home** resume deck + More -> History |
| "Fell asleep" (conditional) | Home resume deck (marked) + More -> History |
| Favourites | More -> My list (favourites + watchlist as two tabs) |
| Watchlist (Kodi only today) | More -> My list |
| Open catalogue (conditional) | Movies / Series -> Browse; also More -> Catalogue |
| YouTube, Topics (web top level) | More |
| Telegram menu (channels, bots, login; conditional) | More -> Telegram |
| My sources | More -> My sources |
| All in one (conditional, first run) | first-run flow; More -> Accounts |
| Users / profiles | header profile control + More -> Users |
| Accounts | More -> Accounts |
| Backup (incl. Google Drive) | More -> Backup |
| Settings and system (settings, device, status, report) | More -> Settings |
| Transfer and sync | More -> Transfer |
| Update the whole build (Kodi) | More -> Settings -> Update (shown on Home only when an update waits) |
| Web-only pages: Device check, fault log, stats, help, about | More (Kodi gains Device check + fault log in X) |

Risks (detail in phase2/21 section 11 and phase2/22 section 7):

| Risk | Effect | Handling |
|---|---|---|
| R1 / R2: add-on windows may not see our fonts / colours [K] | Kodi look differs | K0 tests it first. Colours / includes: build-time substitution (prototype exists). Fonts: the fallback is **new work** (a `Font.xml` patch step + TTF copy into the skin, re-applied after skin updates; `skinpatch.py` has no such step today), and under another skin the BN windows use that skin's font |
| Playback from a BN window is unproven | no failover / resume from the new screens | K0 item 3; if it fails, BN windows open the existing plugin route listing for the final press |
| Two devices share one RD account | a sweep on one device breaks playback on another; rate limit exceeded | rules in section 5 / phase2/22 4.4; `two_clients_*` scenarios |
| Preview shares the live origin | V10 storage read by 9.4.9 | storage namespace + isolation test (U6) |
| Old TV engines | no focus ring = unusable with a remote | section 2 rule + gate G-g |
| Kodi windows cost more than estimated | schedule | build home + title + ladder first (K1); the rest keeps today's screens until done |
| All speed targets are against a 60 ms mock | real gain unknown | owner live run (D6); only `linkspec.json` values are tuned afterwards |
| Keeping pre-resolved torrents in the RD account | visible entries, limits undocumented | cap 6, 30 min; owner decision D3 |
| Wrong "ready" mark | worse than none | mark only from a verdict; test enforces it |
| Flat design reads as plain | taste | judged on the mock now and at the Phase 5 stop |
| Quota stops a run mid-step | half-done step | each step is one flagged commit set; reports and PROGRESS updated per step |

Deliberately left out of V10.0 to save cost: a full custom Kodi skin (BN windows inside the add-on instead); a bundled
torrent engine on any platform; `libtorrent4j` in the Android shell; WebTorrent playback; Apple TV; cast / PiP on
Kodi; real de-duplication of the 11 twin libs (parity test only); shrinking the 4.2 GB `.git`; extra theme packs
beyond dark + light (pending D1); a Style Dictionary toolchain. Competitor UX studies and the resolver add-on
code review were in the brief and are **not done** (1.6); step RS does them if the owner wants them before U2.

---

## 8. Decisions needed from the owner now

Per the owner's rule (`src/HANDOFF.md:13`): each is shown, 10 minutes without an answer = the recommended default is
taken and logged in `PROGRESS.md`. **Exception: D1, D2 and D9 remove or change an existing feature; the default for
those is "do not remove" until the owner answers.**

| # | Decision | Recommended default |
|---|---|---|
| D1 | Kav replaces the 8 synced theme packs with dark + light. **This removes an existing feature.** | Until answered: keep the 8 theme ids working (old packs map to old CSS); Kav dark is the new default. If approved: dark + light, accent variants possible later |
| D2 | WebTorrent rows (web) are hidden because they can never play (`p2p.js:88`); Kodi engine order becomes TorrServer -> Torrest -> Elementum. **Changes a source type's visibility / order.** | Until answered: keep rows but never mark them "verified"; keep today's order. If approved: hide + new order |
| D3 | Keep up to 6 pre-resolved torrents in the Real-Debrid account for 30 minutes (fastest) or keep the account strictly clean (cold press costs 3-5 calls) | Keep up to 6 for 30 min, with a settings switch "clean account" |
| D4 | Web preview at `/TeleNova/web-v10/` while the live site stays 9.4.9 until the final release. The preview has its own storage (starts logged out) and each preview push is a normal bumped release (9.4.x) per the repository rule. Alternative the owner may choose: allow preview pushes without a version bump | Yes, with bumped pushes (already proposed, `src/HANDOFF.md:12`) |
| D5 | Update the Kodi on this PC from 6.6.1 to the current build with `deploy_local.py` so Kodi can be captured and tested (never `qa_all` / `qa_fast`) | Yes, when Kodi is idle |
| D6 | Real-account benchmark: the owner copies `src/qa/v10/bench/links.example.json` to `links.local.json` (git-ignored), types his RD token into `$env:TN_RD_TOKEN` himself, runs `node src/qa/v10/bench/live.js --runs 5`. Agents never see the token or the links | Owner runs it once before P3 and once before release; without it all speed numbers stay simulated |
| D7 | Paused universal Android app (`android/`, research in `android/research/`, `docs/ANDROID_APP.md` not written): V10 continues that work as its last build step, on the new interface, instead of a separate effort | Yes (matches owner decision 3, `src/HANDOFF.md:9`); iOS after it |
| D8 | Menu: 16 web entries / up to 19 Kodi rows become 6 (Home, Movies, Series, Live, Search, More). Nothing is deleted: the full mapping of every current entry is section 7b, enforced by a route test | Yes |
| D13 | Run the bounded research step RS (competitor interfaces, resolver add-ons) before the interface work, or accept the design as an opinion-based direction | Run it in parallel with U1 (S); it does not block |
| D14 | The oldest TV / box V10 must support: the owner opens Device check on it once and sends the copied line (it contains the browser engine version) | Until then the floor is "whatever 9.4.9 runs on" |
| D9 | Delete dead files: zero-byte root `Includes_BNV8.xml`, root `test.mjs`, `src/App.test.tsx`; decide on `web/sleepcore.js` (no loader) | Delete the first three; keep `sleepcore.js` (it is the test twin) |
| D10 | One product name in the interface: "BN Stream" (add-on ids and the repository name stay "TeleNova") | Yes |
| D11 | Kodi keeps `skin.fentastic` for secondary screens and the OSD in V10.0; BN windows cover 6 screens | Yes |
| D12 | Still open from 9.4.9: sleep marks sync as a separate opt-in or covered by the sleep consent | Separate opt-in, off |

Only the owner can also provide: the APK signing key, checks on a real TV / car / iPhone, and (optional) a TMDB key
and logins for richer screenshots.

## 9. What will be shown at the Phase 5 stop

1. **Before / after page** (one HTML file, sent to the owner): the same routes from `design/v10/baseline/` and the new
   run of `src/qa/v10/shots.mjs`, side by side, at 360x800, 1920x1080 desktop, **1280x720 TV (plain and with the
   washed-panel simulation)**, 1920x1080 TV and 3840x2160 TV; Hebrew, plus English and Russian home; dark and light;
   one reduced-motion run.
2. **Screens and states** (every route of `routes.json`, `routes_mock.json`, `routes_comp.json` = 81 entries, plus the
   new ones): Home (first run / with resume deck / offline), Movies, Series, Live, Search (empty / typing / results /
   no results), title page (movie / series / checking / ready / no links), link ladder (loading / ready rows / failed
   row / pack row / all failed), player chrome (playing / paused / source strip / error / buffering), More, settings
   (each tab), dialogs s / m / l, confirm, menu, toast, empty / error / offline / need-key / need-login / loading
   states, focus state of each control type. A screen that could not be captured is listed with the reason.
2b. **Graphics:** app icon at 16, 32, 48, 192, 512, 1024 px on dark and light; the icon set sheet.
3. **Numbers table, before vs after:** web start-up (section 1.1 rows), eager JS / CSS bytes, bench rows of section 5
   with pass / fail per target, orphan count, wrong-file count.
4. **Defect list:** D1-D19 with status fixed / open.
5. **Honest limits:** everything still simulated or not seen on a real device, and the Kodi side shown only as the K0
   spike result (Kodi windows are built after this stop).
6. **Questions**, if any, each with a default. No answer within 10 minutes = approved; work continues with K1, U6 and
   the remaining P steps.

---

## 10. Review log (issue -> resolution)

| # | Issue | Verdict | Resolution |
|---|---|---|---|
| 1 | "As fast as Telegram" has no Telegram first-frame baseline | real | 1.3, section 5 and phase2/22 s1 / s3 now say "not measured / not demonstrated"; targets restated in one metric; P0 gains `tg_file_page` and `k_tg_file`. Not built in this pass |
| 2 | Focus only via `:focus-visible`; no minimum engine | real (9.4.9 already uses the safe pattern, `style.css:73-76`) | mock rewritten to `:focus` + reset, no `aspect-ratio` / `inset-inline`; engine floor in section 2 and phase2/21 7a; gate G-g; D14. Mock toggles still need `:has()` (mock only); flex `gap` rule written, not detectable by `@supports` |
| 3 | Readiness mark on every Home card has no pipeline step | real | restricted to kept verdicts; mock redrawn (2 of 9 cards, best-link sentence, resume / next episode); budget row in phase2/22 4.8 |
| 4 | Cleanup and rate limit per device, account shared | real | rules in phase2/22 4.4 (own ids only, `borrowed`, re-read before delete, journal in sync doc), bucket 100 / min per device, `two_clients_*` scenarios in P0 / P2. Whether a link survives deletion stays unknown (owner live run) |
| 5 | Preview shares origin and storage; no version bump | real (`store.js:391`, `mysources.js:970` verified) | U6 rewritten: storage namespace, isolation test, Telegram session not copied, bumped pushes; D4 updated |
| 6 | No step says how playback starts from a Kodi window | real | K0 item 3 (playback hooks from a WindowXML, window life cycle), K1 route table, risk row; phase2/22 4.8 notes the `setResolvedUrl` inference |
| 7 | Font fallback called "already in the toolbox" | real (no `Font.xml` code in `skinpatch.py`) | R1 reworded as new work with cost; K0 is a hard gate; the Kodi estimate is marked not firm |
| 8 | Three brief research topics not researched | real | stated in 1.6 and phase2/21 s8; optional step RS + decision D13. Research was **not** run in this pass |
| 9 | Phase 5 graphics reduced to screenshots | real | rows G1-G3 in 6a and section 7; section 9 gains 720p, washed, reduced motion, Russian, per-screen states, icon sheet |
| 10 | No gates for layout shift, frame budget, virtual lists, remote-only, test matrix, logs; skeleton | real | section 7a gates G-a..G-i + test matrix; phase2/21 s5 states the flat plate is the skeleton |
| 11 | Gates depend on uncommitted artefacts; missing "before" screens | real | probe logs copied to `docs/v10/baseline-logs/`; regeneration command in root PROGRESS.md; U1 captures the link list against mock data; commit list handed to the orchestrator (this agent may not commit). Link-list "before" not captured in this pass |
| 12 | D1 / D2 steps carry no dependency | real | D1 variant on U2, D2 variant on P8 and in section 5; cost row for the 8 packs in 6a |
| 13 | Kodi half of the orphan claim overstated | real (`realdebrid.py:812-817` read) | bug 2 and root cause 2 reworded |
| 14 | Three inexact citations | real, all three (`startctl.js:191`, `sources.js:2065`, 19 root entries) | fixed in PLAN and phase2/22 |
| 15 | Bench targets not derivable | real | arithmetic per row in phase2/22 s3; cold press corrected to <= 560 / 650 with 6 calls (mock `convPolls` 1); zero-seeder target marked mock-only with the real rule |
| 16 | No target for live / My sources / Archive | real | no-regression rows + P0 scenarios `hls_live`, `mysrc_direct`, `ia_meta`. Not built in this pass |
| 17 | Release step incomplete | real | version writer is a dependency of R; new step M (merge onto `gh-pages`, re-run T); handoff checklist in R |
| 18 | Menu reduction lists 7 of 17+ entries | real | section 7b mapping + route test; D8 updated |
| 19 | Mock defects at phone width; Rubik not embedded | real | inline readiness sentence; 6-cell phone bar (no scroll, measured); `mock-owner.html` with Rubik Regular + Bold inlined (no Medium on this PC) |
| 20 | No Kodi baseline; capture path unproven | real | K0 failure branch written (`--set-path`, then owner's manual set, then reduced gate) |
