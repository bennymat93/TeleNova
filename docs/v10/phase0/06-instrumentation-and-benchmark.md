# V10 phase 0 - 06: timing instrumentation + link benchmark + BASELINE

Date 2026-12-08, branch v10 (from 9.4.9). Everything below was run on this PC (i7-10510U, Windows 11, Node v24.16.0,
Python 3.13.14, Edge 158 headless). Numbers are measurements of this run unless marked "inference".

## 1. What exists now

| Piece | File | State |
|---|---|---|
| Web record layer (debug) | `web/perf.js` (335 lines; header 11-26) | extended, not duplicated; off by default |
| Web hooks | `web/sources.js:1648-1653, 1660, 2034, 2049, 2071`; `web/player.js:2113-2118` | additive, guarded |
| Kodi record module | `src/plugin.video.nova/resources/lib/tnperfrec.py` (386 lines) + byte-identical twin in `src/plugin.video.telescope/resources/lib/` (`cmp` = identical) | new, Python 3.8 |
| Kodi hooks | `tnperf.py:73-79` (both add-ons) -> `feed()`; telescope `router.py:1554-1560, 1761, 1840, 1855` -> `note()`; nova `slowwatch.py:95-99` -> `tick()` | one guarded line each |
| Kodi switch | `src/plugin.video.nova/resources/settings.xml:6` `perf_record` (bool, hidden, false) or an empty file `perf_record.on` in the add-on profile | off |
| Unit tests | `src/qa/web/t_perf_debug.js` (35 checks, wired in `run_web_tests.py:128`), `src/qa/t_tnperfrec.py` (32 checks) | pass |
| Benchmark | `src/qa/v10/bench/` : `mock.js` (282), `bench.js` (333), `run_kodi.py` (188), `live.js` (166), `links.example.json`, `.gitignore` (`out/`, `links.local.json`, `*.local.json`) | runs |
| Baseline | `src/qa/v10/bench/baseline.json` + `baseline.md` (60 scenarios x 5 runs) | saved |

## 2. Instrumentation

### 2.1 Web (`web/perf.js`)
- Switch: the app's existing debug switch - setting `player_debug` or `#pldebug=1` (the same one that draws the player's
  timing overlay, `web/player.js:2119`). `TNPerf.debug(true|false|null)` forces it from the console.
- Off: `begin()` reads the switch once; `live()`, `fail()` return at their first test; `sources.js` adds no field to the
  record (`sources.js:1652`), `player.js` registers no listener (`player.js:2114`). Ring stays 20 records. `t_perf.js`
  (50 checks, the pre-V10 contract) and `t_sources.js` (195 checks, incl. "the timer gets the host name only") pass.
- On, one record per press holds: `kind`, `src` (tg / rd / torrent / stremio / direct / hls / live / embed), `at`,
  `st` = stages with ms since the press (click, pre, rd, module, open, tg_source, tg_part0, sniff, link_ready, engine_pick,
  engine_ready, src_set, manifest, metadata, first_frame, playing, resume_seek, subs_start, switch, error), `dur` = per-stage
  duration, `out` (playing / error / closed / switched), `why` (reason code), `stall {n, ms}`, `seek [ms]`, `play` (ms
  played), `origin` (host only), `ph` (8-hex FNV-1a of the address PATH). Ring 200.
- First frame = the existing `requestVideoFrameCallback` / first `playing` mark of player.js (`web/player.js:2110`).
- Aggregate: `TNPerf.aggregate()` -> per source type n, ok, failed, failRate, reasons, median / worst of resolve, firstFrame,
  seek, stalls, stallMs, stallsPerHour. Export: `TNPerf.exportJson()` / `TNPerf.download()`.
- Redaction (tested): no title, no address, no token; origin + path hash only. Since this run the address no longer
  reaches perf.js at all - `sources.js` hashes it itself and passes `ph` (fix below).
- Sample export record (generated in this run): `{"kind":"link","src":"stremio","out":"closed","origin":"cdn.example.com",
  "ph":"f9c51283","st":[{"s":"click","t":0},{"s":"link_ready","t":300},{"s":"open","t":500},{"s":"first_frame","t":1000}],
  "stall":{"n":1,"ms":1500},"seek":[800],"play":90000}` -> aggregate `stallsPerHour: 40`.

Owner use: open the app with `#pldebug=1`, play things, then in the console `TNPerf.download()` (or
`copy(TNPerf.exportJson())`).

### 2.2 Kodi (`tnperfrec.py`)
- Same record shape, one JSON line per press in `<profile of plugin.video.nova>/perf_records.jsonl` (rotates at 1 MB
  to one `.1`), plus an `{"ev":"end", play, stall, seek}` line after a playback. `load()`, `aggregate()`, `export()` in the
  module.
- Fed by: every existing `[TN-PERF]` stage (click, list_*, picked, resolved, first_byte, av_started) through
  `tnperf.mark()`; router: the picked row's backend -> `src`, `onPlayBackError` -> `pb_error`, chain exhausted ->
  `gave_up` (`all_links_failed`); slowwatch's 1 s loop -> stalls (`Player.Caching`) and seeks (`Player.Seeking`).
- Limits (by design of Kodi, stated in the module header): stalls / seeks are sampled once a second, so they are whole
  seconds; "first frame" on Kodi is the `av_started` stage (onAVStarted), not a decoded-frame callback.
- Off: `enabled()` is one cached test (setting re-read at most every 15 s); nothing is written.

Owner use: create an empty file `perf_record.on` in `userdata/addon_data/plugin.video.nova/` (or set the hidden setting
`perf_record` = true), play, then collect `perf_records.jsonl` from the same folder.

### 2.3 Fix made in this run
The earlier pass had `sources.js` hand the full address to `TNPerf.begin` (`url: r.url`), which broke the existing
privacy check `t_sources.js:292` ("the timer gets the host name only - never the address") -> `run_web_tests.py` reported
`FAIL t_sources.js`. Now `sources.js:1650-1653` adds `src` + `ph` (hash computed in sources.js) only when the layer is on;
`perf.js:222` accepts a ready `ph`; `t_perf_debug.js:121` asserts that no `url:` is passed. Suite is green again.

## 3. Real-Debrid API as documented now (https://api.real-debrid.com/, fetched 2026-12-08)

| Fact read on the page | Mock |
|---|---|
| Base `https://api.real-debrid.com/rest/1.0/`; limit **250 requests / minute**, refused calls answer 429 and still count | counted for real per minute |
| `/torrents`: GET list, GET `info/{id}`, GET `activeCount`, GET `availableHosts`, PUT `addTorrent` (201), POST `addMagnet` (201), POST `selectFiles/{id}` (204 / 202), DELETE `delete/{id}` (204) | list, addMagnet, info, selectFiles, delete |
| `/unrestrict`: POST `check`, `link`, `folder`, `containerLink`, PUT `containerFile` | `link` |
| **`/torrents/instantAvailability` is not listed** (only an unlabeled leftover response schema with hash keys) | answers 403 + error_code 37 so any caller still using it is visible |
| Torrent status: magnet_error, magnet_conversion, waiting_files_selection, queued, downloading, downloaded, error, virus, compressing, uploading, dead | all states used by scenarios |
| Error codes -1..37, e.g. 8 bad token, 9 permission denied, 21 too many active downloads, 23 traffic exhausted, 24 file unavailable, 33 torrent already active, **34 too many requests**, **35 infringing file**, 36 fair usage limit, **37 disabled endpoint** | 8, 9, 24, 34, 35, 37 |
| HTTP: 200, 201, 202, 204, 400, 401, 403, 404, 429, 503 | same |

Consequence visible in the baseline: with no instant-availability call, "is it cached?" costs add -> info -> select ->
info -> unrestrict (6-7 REST calls per press) and "not cached" is only known after ~2.2 s of polling.

## 4. Benchmark design

- `mock.js` - one Node-stdlib server on 127.0.0.1; every latency / failure is a setting (`POST /_ctl`). Sides: RD REST
  (`/rest/1.0/*`), a Stremio add-on (`manifest.json`, `stream/{type}/{id}.json`, `/resolve/...` 302 to the file or to a
  stand-in video), a TorrServer (`/ts/*`, the MatriX API that `web/torrent.js` and `torengine.py` call), a Telegram-like
  part source (512 KB parts as `web/tgplay.js` reads), plain Range media.
- Clips: ffmpeg generates `clip.mp4` (faststart), `clip_moov_end.mp4`, `clip.mkv`, `placeholder.mp4` into
  `%TEMP%\telenova-bench-media` (never committed).
- Mock defaults of the baseline: RD 60 ms per call, add-on 150 ms (+120 ms resolve), TorrServer metadata 700 ms + first
  piece 900 ms, Telegram 110 ms per part, media first byte 25 ms.
- Real code driven - web: `web/rd.js` (whole provider in a `vm`, via its own dev switch `tn_dev_rd`), `web/rdv.js`
  (`TNRdv.resolve` as sources.js calls it), `web/torrent.js` (torrServer + checkTop + verdict), `web/tgplay.js` (open +
  the service-worker read bridge; GramJS client mocked as in `t_tg_first.js`), pure parts of `web/sources.js`,
  `web/perf.js`. Kodi: `realdebrid.RealDebrid.resolve`, `torengine.TorrServer`, `router.range_check`, `tnperf` +
  `tnperfrec`, outside Kodi with `src/qa/tn_fakekodi`.

### Metric labels (exact)
| Column | Meaning |
|---|---|
| resolve | press -> a playable address is in hand, or the failure is known |
| first 128 KB | press -> first 128 KB of media read (web: a copy of `probeUrl`'s request; tg: part 0 delivered to the SW bridge; Kodi: `router.range_check` answered) |
| first frame | press -> `requestVideoFrameCallback` of a **bare `<video>` in headless Edge** (Playwright installed outside the repo in `%TEMP%\pw`). **Not player.js**, so engine choice / UI / subtitles cost is not in it. Web only. |

### Simulated vs real
| Part | Status |
|---|---|
| RD / Stremio / TorrServer / Telegram latencies | SIMULATED settings - the numbers compare builds, they are not real-line numbers |
| Torrent | the app's torrent path is TorrServer HTTP (web and Kodi), and that is what is mocked. **No BitTorrent wire protocol, no real metadata / piece exchange, no DHT** - a real swarm cannot be pointed at this mock |
| Telegram | GramJS client mocked; no MTProto, no DC choice, no real FLOOD_WAIT; no first frame (the SW bridge does not exist in the bare page) |
| Kodi | no Kodi player: no first frame, no buffering; `first 128 KB` = range_check |
| player.js start (engine pick, MSE, HLS), stalls per hour, seek time | NOT in the benchmark - only the debug records on a real device measure them |
| Only a real account / device can measure | real RD latency and rate limiting, real cache hit rate, CDN first byte, real swarm health, Telegram throughput, decode start on a cheap box / old TV, stalls per hour |

## 5. BASELINE (N=5, ms, median / worst) - `src/qa/v10/bench/baseline.json`, run finished 2026-12-07T23:07Z

### Web
| scenario | ok | resolve | first 128 KB | first frame | RD calls | reason / note |
|---|---|---|---|---|---|---|
| rd_hash_cached | 5/5 | 756 / 774 | 792 / 809 | 861 / 958 | 6 | |
| rd_hash_pack_named (row names E03) | 5/5 | 741 / 760 | 792 / 796 | 865 / 881 | 6 | |
| rd_hash_pack_wrong_episode (no file hint, E03 wanted) | 0/5 | 741 / 757 | 776 / 808 | - | 6 | **wrong_file: plays S01E05 (the largest)** |
| rd_hash_uncached | 0/5 | - | - | - | 11 | no_answer_in_12s |
| rd_hash_zero_seeders | 0/5 | - | - | - | 11 | no_answer_in_12s |
| rd_hash_dead (magnet_error after 4 s) | 0/5 | 5545 / 5548 | - | - | 6 | magnet_error |
| rd_hash_429 | 0/5 | 74 / 76 | - | - | 1 | too_many_requests |
| rd_hash_expired_link | 0/5 | 747 / 762 | - | - | 6 | http_404 |
| rd_hash_slow_first_byte (3 s) | 5/5 | 736 / 753 | 3758 / 3760 | 6804 / 6810 | 6 | |
| rdv_cached_new | 5/5 | 659 / 668 | 696 / 708 | 776 / 788 | 7 | |
| rdv_cached_owned (already in account) | 5/5 | 231 / 236 | 266 / 294 | 348 / 369 | 3 | |
| rdv_cached_repeat (second press) | 5/5 | 0 / 1 | 39 / 54 | 120 / 137 | 7 | verdict + link kept |
| rdv_pack | 5/5 | 626 / 661 | 660 / 703 | 733 / 794 | 7 | |
| rdv_uncached | 0/5 | 2195 / 2215 | - | - | 14 (1 delete) | rd_notcached |
| rdv_removed (403 / code 35) | 0/5 | 149 / 152 | - | - | 2 | rd_removed |
| rdv_429 -> add-on address used | 5/5 | 75 / 75 | 232 / 251 | 303 / 326 | 1 | rate + fallback |
| rdv_429_placeholder | 0/5 | 74 / 76 | - | - | 1 | placeholder caught |
| stremio_list (150 ms add-on) | 5/5 | 157 / 178 | - | - | 0 | 3 rows |
| stremio_list_slow (2.5 s) | 5/5 | 2508 / 2518 | - | - | 0 | 3 rows |
| stremio_direct_url | 5/5 | 158 / 169 | 195 / 220 | 271 / 299 | 0 | |
| stremio_resolve_url (302) | 5/5 | 162 / 166 | 325 / 339 | 401 / 410 | 0 | |
| stremio_placeholder | 0/5 | 158 / 169 | - | - | 0 | placeholder caught |
| stremio_expired | 0/5 | 156 / 158 | - | - | 0 | http_404 |
| torrent_press (no check) | 5/5 | 0 / 1 | 951 / 953 | 1916 / 1933 | 0 | |
| torrent_check_press | 5/5 | 774 / 778 | 1722 / 1729 | 2683 / 2698 | 0 | |
| torrent_zero_seeders (checked) | 0/5 | 774 / 778 | - | - | 0 | p2p_no_peers |
| torrent_zero_seeders_press (no check) | 0/5 | 0 / 0 | - | - | 0 | **timeout_12s** |
| torrent_dead | 0/5 | 10005 / 10015 | - | - | 0 | p2p_no_metadata |
| torrent_pack (no hint, S01E09 wanted) | 0/5 | 770 / 779 | - | - | 0 | p2p_pack |
| torrent_wrong_episode (row E05, wanted E03) | 0/5 | 774 / 779 | - | - | 0 | p2p_file_mismatch |
| tg_file (110 ms a part) | 5/5 | 118 / 122 | 249 / 250 | n/a | 0 | |
| tg_slow_first_part (2.5 s) | 5/5 | 122 / 124 | 2654 / 2664 | n/a | 0 | |
| tg_flood (FLOOD_WAIT_3 every part) | 0/5 | 6149 / 6161 | - | - | 0 | tg_flood |
| direct_mp4 | 5/5 | 0 / 0 | 43 / 55 | 121 / 133 | 0 | |
| direct_mp4_moov_end | 5/5 | 0 / 0 | 40 / 45 | 167 / 168 | 0 | |
| direct_mkv | 5/5 | 0 / 0 | 36 / 46 | 128 / 134 | 0 | |
| direct_slow_first_byte (3 s every request) | 5/5 | 0 / 0 | 3020 / 3027 | 6068 / 6069 | 0 | |
| direct_expired | 0/5 | 0 / 0 | - | - | 0 | http_404 |
| direct_429 | 0/5 | 0 / 0 | - | - | 0 | http_429 |

### Kodi (no player: "first 128 KB" = `router.range_check` answered; no first frame)
| scenario | ok | resolve | range_check done | RD calls | reason / note |
|---|---|---|---|---|---|
| k_rd_hash_cached | 5/5 | 603 / 606 | 635 / 669 | 6 | ok |
| k_rd_hash_repeat (5 min memory) | 5/5 | 2 / 4 | 47 / 64 | 6 | ok |
| k_rd_hash_pack_episode (S01E03 known) | 5/5 | 620 / 634 | 666 / 684 | 6 | ok |
| k_rd_hash_pack_wrong_episode (no episode known) | 0/5 | 600 / 621 | 662 / 668 | 6 | **wrong_file: picks S01E05** |
| k_rd_hash_uncached | 0/5 | 2272 / 2274 | - | 11 (1 delete) | rd_notcached |
| k_rd_hash_zero_seeders | 0/5 | 2240 / 2281 | - | 11 (1 delete) | rd_notcached |
| k_rd_hash_dead | 0/5 | 4197 / 4211 | - | 12 (1 delete) | no_video |
| k_rd_hash_429 | 0/5 | 83 / 90 | - | 1 | rd_too_many_requests |
| k_rd_hash_expired_link | 0/5 | 591 / 608 | - | 6 | range_dead HTTP 404 |
| k_rd_hash_slow_first_byte | 5/5 | 619 / 621 | 2642 / 2646 | 6 | range_check: slow |
| k_rd_addon_url (302) | 5/5 | 167 / 171 | 213 / 217 | 0 | ok |
| k_rd_addon_placeholder | 0/5 | 141 / 143 | - | 0 | placeholder caught |
| k_rd_addon_expired | 0/5 | 142 / 147 | - | 0 | link_refused_404 |
| k_torrent_check_open | 5/5 | 764 / 766 | 1700 / 1711 | 0 | ok |
| k_torrent_zero_seeders | 0/5 | 766 / 786 | - | 0 | p2p_no_peers |
| k_torrent_dead | 0/5 | 10039 / 10055 | - | 0 | p2p_no_metadata |
| k_torrent_pack | 0/5 | 775 / 779 | - | 0 | p2p_pack |
| k_direct_ok | 5/5 | 1 / 1 | 41 / 59 | 0 | ok |
| k_direct_slow_first_byte | 5/5 | 1 / 2 | 2013 / 2024 | 0 | range_check: slow |
| k_direct_expired | 0/5 | 0 / 1 | - | 0 | range_dead HTTP 404 |

### Aggregate from the web records (`TNPerf.aggregate()`, all scenarios incl. the bad ones)
| source | n | ok | failRate | resolve median / worst | first frame median / worst |
|---|---|---|---|---|---|
| rd | 85 | 40 | 0.529 | 665 / 775 | 779 / 6811 |
| stremio | 30 | 20 | 0.333 | 159 / 170 | 343 / 410 |
| torrent | 35 | 10 | 0.714 | 1 / 778 | 2300 / 2698 |
| tg | 15 | 10 | 0.333 | - (no link_ready stage is marked on this path in the harness) | - |
| direct | 30 | 20 | 0.333 | 0 / 0 | 141 / 6069 |

Fail rates here are the share of deliberately bad scenarios, not a quality figure. The Kodi aggregate in
`baseline.json` (`kodiAggregate`) shows `ok 0` for every source because no record reaches `av_started` outside Kodi -
ignore it; the per-scenario Kodi rows above are the valid numbers.

## 6. What the baseline says (measured facts; fixes are for later phases)

| # | Finding | Evidence |
|---|---|---|
| 1 | A cached RD torrent costs 6-7 sequential REST calls before an address exists: ~0.66-0.76 s at 60 ms a call (web), ~0.60 s (Kodi). At a real 150-300 ms a call this is 1-2 s (inference: linear in call latency). | rd_hash_cached, rdv_cached_new, k_rd_hash_cached |
| 2 | Already-in-account is 3 calls / 231 ms; a repeat press is 0-2 ms. Remembering / reusing the account's torrents is the cheapest win. | rdv_cached_owned, rdv_cached_repeat, k_rd_hash_repeat |
| 3 | **Wrong episode**: a pack with no file hint plays the largest file (S01E05 when E03 was wanted) on both Web and Kodi, and it counts as "success" to the app. | rd_hash_pack_wrong_episode, k_rd_hash_pack_wrong_episode |
| 4 | Uncached on RD: rdv / Kodi know after ~2.2 s (11-14 calls, torrent deleted); the plain web `rd.js` hash path gives no answer within 12 s. | rd_hash_uncached vs rdv_uncached |
| 5 | Dead torrent: RD 4.2-5.5 s, TorrServer 10 s before the failure is known. | rd_hash_dead, torrent_dead |
| 6 | Torrent pressed without the sheet check and with 0 seeders hangs to the 12 s timeout; with the check it fails in 0.77 s with a clear reason. | torrent_zero_seeders(_press) |
| 7 | Slow first byte doubles: 3 s host -> 128 KB at 3.0-3.8 s but first frame at 6.1-6.8 s, because the probe and the `<video>` each pay the first byte (bare-video measurement; whether player.js reuses the probe bytes is not measured here). | direct_slow_first_byte, rd_hash_slow_first_byte |
| 8 | 429 on RD is handled in ~75 ms and falls back to the add-on address (web rdv); the stand-in video behind it is caught. Kodi hash path and web rd.js just fail with the code. | rdv_429, rdv_429_placeholder, k_rd_hash_429 |
| 9 | Placeholder and expired links are caught before the player on both sides (Stremio / add-on path). | stremio_placeholder, stremio_expired, k_rd_addon_* |
| 10 | Telegram: 118 ms to open, 249 ms to part 0 at 110 ms a part - the reference "instant" path; cached RD is ~3x slower to first data (696-792 ms), torrent ~4-7x (951-1722 ms). | tg_file vs rdv_cached_new vs torrent_* |

## 7. Commands

```
# tests
python src/qa/web/run_web_tests.py
python src/qa/t_tnperfrec.py
python src/qa/t_tnperf.py

# simulated benchmark (first-frame column needs playwright-core OUTSIDE the repo, e.g. npm i playwright-core --prefix %TEMP%\pw)
node src/qa/v10/bench/bench.js --runs 5 --pw %TEMP%\pw                 # -> src/qa/v10/bench/out/run.json + run.md (git-ignored)
node src/qa/v10/bench/bench.js --runs 5 --pw %TEMP%\pw --baseline      # rewrites baseline.json / baseline.md
node src/qa/v10/bench/bench.js --only rd --no-kodi                      # a subset
```
A full run takes about 11 minutes on this PC (the timeouts of the bad cases dominate).

### Owner-run LIVE benchmark (own line, own links)
```
copy src\qa\v10\bench\links.example.json src\qa\v10\bench\links.local.json     # git-ignored; put your links in it
$env:TN_RD_TOKEN = Read-Host -AsSecureString | ConvertFrom-SecureString -AsPlainText   # only for "rd" entries; typed by the owner, never stored
node src/qa/v10/bench/live.js --runs 5 --pw $env:TEMP\pw                      # -> src/qa/v10/bench/out/live.json + .md
```
Entry types: `direct` (media / HLS address), `rd` (a 40-hex hash or an add-on's [RD] address - runs `web/rdv.js` on the
owner's account), `stremio` (manifest + kind + id). Output redaction: an entry is `#<n> <type>`, host name + 8-hex path
hash; errors are reduced to code words; no address, name, hash or token is printed or written. Side effect to know: an
`rd` entry adds the torrent to the account as a click in the app does; the ones the run added are deleted at the end
unless `--rd-keep`. **live.js was NOT executed in this task** (no account, by rule) - only its code path shared with
bench.js is exercised.

## 8. Test results of this run

| Command | Result |
|---|---|
| `python src/qa/web/run_web_tests.py` | first run: `FAIL t_sources.js` (address passed to the timer, see 2.3); after the fix: **WEB TESTS OK** |
| `node src/qa/web/t_perf_debug.js` | 35 checks ok |
| `node src/qa/web/t_perf.js` | 50 checks ok |
| `node src/qa/web/t_sources.js` | 195 checks ok |
| `python src/qa/t_tnperfrec.py` | 32 ok, ALL OK (0 failed) |
| `python src/qa/t_tnperf.py` | ALL OK (0 failed) |
| `ast.parse(feature_version=(3, 8))` of tnperfrec.py x2, tnperf.py x2, slowwatch.py, router.py, run_kodi.py, t_tnperfrec.py | all parse (checked with Python 3.13's 3.8 grammar mode; no Python 3.8 interpreter on this PC) |
| `bench.js --runs 5 --pw ... --baseline` | 60 scenarios x 5, baseline written |

## 9. Open points

- The benchmark's first frame is a bare `<video>`; a player.js-in-browser run (full app page against the mock) would add
  engine pick / MSE / HLS start. Not built.
- tg records in the harness carry no `link_ready` stage, so the tg aggregate has no resolve number (the per-scenario row
  has it).
- `kodiAggregate` in baseline.json is misleading outside Kodi (see 5).
- Kodi stalls / seeks have 1 s resolution; Kodi "first frame" = `av_started`.
- Not measured anywhere yet: real devices. Turn the two switches on (2.1, 2.2) on the cheap box / old TV and collect the
  JSON - that is the only source for stalls per hour and real press-to-picture.
- Uncommitted by rule; files to commit: the 9 modified files in section 1, the 4 new ones
  (`tnperfrec.py` x2, `t_tnperfrec.py`, `t_perf_debug.js`), `src/qa/v10/bench/*`, this report.
