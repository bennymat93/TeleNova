# V10 checks - how to run them (step T and the merge points)

Three new scripts under `src/qa/v10/`, wrapping the existing scripts (none of those is changed):

| tool | what |
|---|---|
| `check.py fast <paths>` | touched files only: ast 3.8 + `undef.py`, `node --check`, JSON parse, and only the unit tests that cover the touched modules |
| `check.py full` | the HANDOFF release-recipe list + `run_web_tests.py` + link benchmark + screenshot set, one summary table |
| `shotcache.mjs` | runs `shots.mjs` only for routes whose inputs changed; reuses the stored PNG otherwise |
| `shotdiff.mjs` | pixel diff of two capture folders: HTML side by side (A, B, diff) + `diff.json` |

Tests of the tools themselves: `python src/qa/t_check_v10.py` (no browser, no network, about 3 s).

Output goes under `design/v10/` by default (`check/<tier>-<time>/`, `shotcache/`, `shotdiff/`) or to `--out`.
**Never commit `design/v10/`.** The repository has no `.gitignore` entry for it yet (see "open" below).

## Fast tier - after every piece, before a commit

```
python src/qa/v10/check.py fast web/sleepcore.js src/plugin.video.nova/resources/lib/acl.py
python src/qa/v10/check.py fast --changed                 # what git sees as changed / untracked
python src/qa/v10/check.py fast --changed --since v10     # + everything this branch changed since v10
python src/qa/v10/check.py map web/app.js                 # which tests a path selects, without running them
```

What runs, per touched file:

- `.py`: `ast.parse(feature_version=(3, 8))` for add-on code (`src/plugin.*`, `src/script.*`, `src/service.*`), the
  current grammar for the rest; `src/qa/undef.py` on copies of the touched non-qa files (it scans a folder).
- `.js` / `.mjs` / `.cjs`: `node --check`. `.json`: parsed.
- Unit tests = `MAP` in `check.py` (module -> tests; generated with `check.py map --emit`, 173 modules) united with a
  live scan of the test sources for the module's name (so a new test is found without editing the table), plus
  `PATTERNS` (skins XML, settings.xml, strings, CSS / themes, `sw.js`), plus every touched test file itself.
  Python tests run from `src/` as the recipe does; web tests as `node src/qa/web/<t>.js` (only those
  `run_web_tests.py` lists; `t_web` / `t_store` need its fixtures and run only in the full tier).
  Files under `src/qa/`, `docs/`, `design/` are not modules: touching them selects nothing but themselves.
- `--jobs 3` by default (tests in parallel), exit code 1 on any FAIL. A test the table names but the tree lacks is
  a SKIP row (`--strict` turns SKIP into failure).

Measured on this PC (4 cores, other agents running), 2026-12-08:

| sample | tests selected | time |
|---|---|---|
| `acl.py`, `web/sleepcore.js`, `web/sw.js`, the three harness files | 8 | **14 s**, green |
| telescope `router.py`, `web/app.js` (the widest modules) | 40 | **76 s** (`web/t_player` alone 60 s); only `t_menus651` red, see below |

`router.py` and `app.js` are named by many tests.

## Full tier - before a release, at each merge point (M), at step T

```
python src/qa/v10/check.py full                                  # all parts
python src/qa/v10/check.py full --skip bench,shots               # units + web only
python src/qa/v10/check.py full --only shots --shots-ref design/v10/baseline   # + pixel diff against a reference
python src/qa/v10/check.py full --runs 5                         # bench with the baseline's N (compare.js is a gate then)
```

Parts (`--only` / `--skip` take `units,web,bench,shots`):

| part | what runs | measured here |
|---|---|---|
| units | ast 3.8 of all add-on `.py` (153 files), `undef.py src`, the 70 unit tests of the recipe, agentC `test_all` + `test_rd`, `t_profiles` (jobs 2) | **about 78 s** |
| web | `src/qa/web/run_web_tests.py` (unchanged; it runs its own list) | **404 s** |
| bench | `bench.js --runs 1 --out <out>/bench/run` (+ `--pw` when Playwright is found), then `compare.js baseline.json run.json --tol 50` | **153 s** (v10 tree) |
| shots | `shotcache.mjs --deps all` over `--shots` (default `src/qa/v10/routes.json`) at `--viewports 360x800,1366x768,1920x1080:tv` into `--shot-cache` (default `design/v10/shotcache`) | see below |
| - | `qa_live.ps1` (Kodi live) is **not** run: listed as SKIP, run it by hand when Kodi is idle | - |

**Store Python on this PC**: the only Python is the Microsoft Store one, and its child processes do not see Playwright's
Chromium under `%LOCALAPPDATA%\ms-playwright`. When something must be captured the shots row is then **FAIL, NOT RUN** and
prints the `node src/qa/v10/shotcache.mjs ...` command: run it from a shell, then repeat `check.py full --only shots` (all
reused, no browser needed). The bench uses Edge and is not affected.

`G-a` row: FAIL on horizontal overflow or page errors. Console errors are shown, not gated (without a mock they include
outside hosts), so the console part of G-a still needs a look.

Whole run on this worktree (gh-pages 9.4.9 tree + the harness; no `shots.mjs` / `bench/` there): **482 s**.
Whole run on an exported copy of v10 `612a4a92` (LF files, screenshots already cached): **811 s** - web 480 s, bench 238 s.
Result: 76 OK, 2 FAIL (`t_menus651`; `t_player_dom` inside the web suite), bench compare INFO (N=1).

`--shots` takes several sets separated by `;`, each `routes.json|mock.mjs|key=value`, e.g.
`--shots "src/qa/v10/routes.json;src/qa/v10/routes_v10.json|src/qa/v10/mock_tmdb.mjs|bn_ui_v10=1"`.

Bench note: `bench.js` ends 0 even when `run_kodi.py` fails; `check.py` turns that, and any row gone from the baseline,
into FAIL. At N=1 nothing checks the timings. `compare.js` counts `ok n/N`, so a run with another N than the baseline (5) shows every row as
"different". With `--runs` other than the baseline's N the compare row is **INFO** (not a gate); use `--runs 5` (about
5x the time) when the bench is the gate. The bench and its mock open their own ports (port 0 = any free port); they
cannot be put into 8300-8349 without changing `bench.js`.

## Screenshot cache

```
node src/qa/v10/shotcache.mjs --routes src/qa/v10/routes.json --viewports 360x800,1366x768 [--out design/v10/shotcache]
node src/qa/v10/shotcache.mjs ... --plan       # what would be captured / reused
node src/qa/v10/shotcache.mjs ... --adopt      # seed: record keys for PNGs already in --out
node src/qa/v10/shotcache.mjs ... --force      # capture all
```

- Serves `web/` itself (a small Node server, first free port 8300-8349; Python's `http.server` refused parallel script loads and produced false page errors) unless `--base` is given; Playwright from
  `%TEMP%\bn-v10-pw` (`--pw` / `BN_PW`), as `shots.mjs`. One browser at a time (one `shots.mjs` per viewport).
- Key of a shot: route entry JSON + viewport + language + `--set` + `--full` + mock file + its dependency files.
  `--deps page` (default): `shots.mjs`, `web/index.html` and every local script / stylesheet it loads, all `web/*.css`,
  the module whose `MODULES.pages` (in `web/app.js`) holds the route's first hash segment, and modules the route entry
  names. A lazy module that `app.js` pulls in by itself (e.g. `epg` for Home) is not seen: use `--deps all` (every
  `web/*.js|css|html`, themes, icons) when that matters - the full tier does.
- `_cache.json` keeps key + the `shots.mjs` probe of each shot; `_cachelog.<lang>.json` = the newest log entry of every
  shot in the set (captured now or earlier), so the G-a numbers (overflow, page errors, console) cover the whole set.
  A failed capture, or one where a local file was refused, is not stored and is retried next time.
- Line endings do not change a key. Data files (`web/data`, images, fonts) are in no key: use `--force` after changing them.
- One cache folder per variant: the same route name with another `--set` / mock overwrites the PNG.

Measured (v10 tree, routes `home,menu,movies,settings-general,live,devcheck` at 360x800 + 1366x768 = 12 shots):

| run | captured | reused | time |
|---|---|---|---|
| 1st (empty cache) | 12 | 0 | 63 s |
| 2nd, nothing changed | 0 | 12 | **0.16 s** |
| 3rd, after a one-line change in `web/catalog.js` | 2 (`movies` at both sizes) | 10 | 13 s |

Full route set (`routes.json`, 51 routes, 3 viewports): first run **376 s** (153 captured, 0 failed), second run
**0.7 s** (153 reused).

## Pixel diff

```
node src/qa/v10/shotdiff.mjs --a design/v10/baseline --b design/v10/shotcache --out design/v10/shotdiff [--only 360x800] [--threshold 24] [--fail 0.5]
```

A pixel differs when a channel moves more than `--threshold` (0-255). Pairs are sorted by changed %, identical
pairs collapsed; `diff/<vp>/<name>.png` shows changed pixels red over a dimmed B. Pure Node (PNG via `node:zlib`).
`--fail <pct>`: exit 1 when a pair is above it. Measured: 12 pairs (baseline vs cache) in 0.9 s; the 5 that differed were
Home / Live (live EPG, clock) and Device check - content that moves with time, not layout.

## Known reds on a fresh worktree (not caused by the harness)

- `t_menus651` "fanart exists": `src/plugin.video.nova/resources/media/fanart.jpg` is not in git; the main checkout
  has the file on disk, a new worktree does not.
- `run_web_tests.py` -> `t_v712.js` (`rdAuto is not defined`): only with CRLF files. `core.autocrlf=true` checks a worktree
  out as CRLF and the test cuts functions at `\n  }\n`. With LF files it passes (25 checks).

- `t_player_dom` failed once inside that full run and passed 2 of 2 when run alone (323 checks): looks load-sensitive, cause
  not found.

## Open

- `.gitignore` entry for `design/v10/` (owner of the file: not this track).
- Firefox / old Chromium / Kodi rows of the T matrix are outside `check.py`.
