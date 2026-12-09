# 22 - V10 link pipeline plan (master plan, link part)

Branch `v10` (released 9.4.9). Inputs read in full: `docs/v10/phase0/04-pipeline-web.md` (P04), `05-pipeline-kodi.md` (P05),
`06-instrumentation-and-benchmark.md` (P06), `docs/v10/phase1/13-debrid-torrent-playback.md` (R13),
`src/qa/v10/bench/baseline.md`. Nothing was measured in this pass; every number in section 1 is copied from the baseline,
every file:line is quoted from P04 / P05 (their authors read the code; a few lines may have drifted - other agents edit
`sources.js` / `router.py`). Labels: **[M-sim]** measured against the local mock, **[C]** constant read from code,
**[R]** fetched research, **[H]** hypothesis / inference, **[D]** design value chosen here (to be tuned by measurement).
Paths: `W/` = `web/`, `T/` = `src/plugin.video.telescope/resources/lib/`, `N/` = `src/plugin.video.nova/resources/lib/`.

## 1. Measured baseline (copied from `src/qa/v10/bench/baseline.md`, run 2026-12-07, N=5, ms median / worst)

**ALL rows are SIMULATED** [M-sim]: every remote side is `src/qa/v10/bench/mock.js` on 127.0.0.1 with fixed latencies
(RD 60 ms per call, add-on 150 ms + 120 ms resolve, TorrServer metadata 700 ms + first piece 900 ms, Telegram 110 ms per
part, media first byte 25 ms - P06 s4). **No REAL number exists yet** (live.js was not run: no account). "first frame" =
`requestVideoFrameCallback` of a bare `<video>` in headless Edge 158, **not player.js**; Kodi has no player in the bench
("first 128 KB" = `router.range_check` answered). Telegram has no first-frame number (no SW bridge in the bare page)
and Kodi has no Telegram row at all. **So "as fast as Telegram" has no first-frame reference today, not even a
simulated one.** The only metric measured for Telegram and RD alike is "first 128 KB": Telegram 249 / 250, RD kept
link 39 / 54, RD cold 696-792. Step 0 (section 6) adds the missing Telegram rows; until then section 3 marks the
comparison as not demonstrated.

### 1.1 Web
| scenario | type | ok | resolve | first 128 KB | first frame | RD calls | result |
|---|---|---|---|---|---|---|---|
| rd_hash_cached | rd | 5/5 | 756 / 774 | 792 / 809 | 861 / 958 | 6 | |
| rd_hash_pack_named | rd | 5/5 | 741 / 760 | 792 / 796 | 865 / 881 | 6 | |
| rd_hash_pack_wrong_episode | rd | 0/5 | 741 / 757 | 776 / 808 | - | 6 | wrong_file x5: picked S01E05, wanted E03 |
| rd_hash_uncached | rd | 0/5 | - | - | - | 11 | no_answer_in_12s |
| rd_hash_zero_seeders | rd | 0/5 | - | - | - | 11 | no_answer_in_12s |
| rd_hash_dead | rd | 0/5 | 5545 / 5548 | - | - | 6 | magnet_error |
| rd_hash_429 | rd | 0/5 | 74 / 76 | - | - | 1 | too_many_requests |
| rd_hash_expired_link | rd | 0/5 | 747 / 762 | - | - | 6 | http_404 |
| rd_hash_slow_first_byte | rd | 5/5 | 736 / 753 | 3758 / 3760 | 6804 / 6810 | 6 | |
| rdv_cached_new | rd | 5/5 | 659 / 668 | 696 / 708 | 776 / 788 | 7 | |
| rdv_cached_owned | rd | 5/5 | 231 / 236 | 266 / 294 | 348 / 369 | 3 | |
| rdv_cached_repeat | rd | 5/5 | 0 / 1 | 39 / 54 | 120 / 137 | 7 | |
| rdv_pack | rd | 5/5 | 626 / 661 | 660 / 703 | 733 / 794 | 7 | |
| rdv_uncached | rd | 0/5 | 2195 / 2215 | - | - | 14 (1 del) | rd_notcached |
| rdv_removed (code 35) | rd | 0/5 | 149 / 152 | - | - | 2 | rd_removed |
| rdv_429 | rd | 5/5 | 75 / 75 | 232 / 251 | 303 / 326 | 1 | rate + add-on address fallback |
| rdv_429_placeholder | rd | 0/5 | 74 / 76 | - | - | 1 | placeholder caught |
| stremio_list | stremio | 5/5 | 157 / 178 | - | - | 0 | 3 rows |
| stremio_list_slow | stremio | 5/5 | 2508 / 2518 | - | - | 0 | 3 rows |
| stremio_direct_url | stremio | 5/5 | 158 / 169 | 195 / 220 | 271 / 299 | 0 | |
| stremio_resolve_url | stremio | 5/5 | 162 / 166 | 325 / 339 | 401 / 410 | 0 | |
| stremio_placeholder | stremio | 0/5 | 158 / 169 | - | - | 0 | placeholder caught |
| stremio_expired | stremio | 0/5 | 156 / 158 | - | - | 0 | http_404 |
| torrent_press | torrent | 5/5 | 0 / 1 | 951 / 953 | 1916 / 1933 | 0 | |
| torrent_check_press | torrent | 5/5 | 774 / 778 | 1722 / 1729 | 2683 / 2698 | 0 | |
| torrent_zero_seeders | torrent | 0/5 | 774 / 778 | - | - | 0 | p2p_no_peers |
| torrent_zero_seeders_press | torrent | 0/5 | 0 / 0 | - | - | 0 | timeout_12s |
| torrent_dead | torrent | 0/5 | 10005 / 10015 | - | - | 0 | p2p_no_metadata |
| torrent_pack | torrent | 0/5 | 770 / 779 | - | - | 0 | p2p_pack |
| torrent_wrong_episode | torrent | 0/5 | 774 / 779 | - | - | 0 | p2p_file_mismatch |
| tg_file | tg | 5/5 | 118 / 122 | 249 / 250 | n/a | 0 | |
| tg_slow_first_part | tg | 5/5 | 122 / 124 | 2654 / 2664 | n/a | 0 | |
| tg_flood | tg | 0/5 | 6149 / 6161 | - | - | 0 | tg_flood |
| direct_mp4 | direct | 5/5 | 0 / 0 | 43 / 55 | 121 / 133 | 0 | |
| direct_mp4_moov_end | direct | 5/5 | 0 / 0 | 40 / 45 | 167 / 168 | 0 | |
| direct_mkv | direct | 5/5 | 0 / 0 | 36 / 46 | 128 / 134 | 0 | |
| direct_slow_first_byte | direct | 5/5 | 0 / 0 | 3020 / 3027 | 6068 / 6069 | 0 | |
| direct_expired | direct | 0/5 | 0 / 0 | - | - | 0 | http_404 |
| direct_429 | direct | 0/5 | 0 / 0 | - | - | 0 | http_429 |

### 1.2 Kodi (no player; column 5 = range_check answered)
| scenario | type | ok | resolve | range_check done | RD calls | result |
|---|---|---|---|---|---|---|
| k_rd_hash_cached | rd | 5/5 | 603 / 606 | 635 / 669 | 6 | ok |
| k_rd_hash_repeat | rd | 5/5 | 2 / 4 | 47 / 64 | 6 | ok (5 min memory) |
| k_rd_hash_pack_episode | rd | 5/5 | 620 / 634 | 666 / 684 | 6 | ok |
| k_rd_hash_pack_wrong_episode | rd | 0/5 | 600 / 621 | 662 / 668 | 6 | wrong_file x5: picked S01E05 |
| k_rd_hash_uncached | rd | 0/5 | 2272 / 2274 | - | 11 (1 del) | rd_notcached |
| k_rd_hash_zero_seeders | rd | 0/5 | 2240 / 2281 | - | 11 (1 del) | rd_notcached |
| k_rd_hash_dead | rd | 0/5 | 4197 / 4211 | - | 12 (1 del) | no_video |
| k_rd_hash_429 | rd | 0/5 | 83 / 90 | - | 1 | rd_too_many_requests |
| k_rd_hash_expired_link | rd | 0/5 | 591 / 608 | - | 6 | range_dead HTTP 404 |
| k_rd_hash_slow_first_byte | rd | 5/5 | 619 / 621 | 2642 / 2646 | 6 | range_check: slow |
| k_rd_addon_url | rd | 5/5 | 167 / 171 | 213 / 217 | 0 | ok |
| k_rd_addon_placeholder | rd | 0/5 | 141 / 143 | - | 0 | placeholder caught |
| k_rd_addon_expired | rd | 0/5 | 142 / 147 | - | 0 | link_refused_404 |
| k_torrent_check_open | torrent | 5/5 | 764 / 766 | 1700 / 1711 | 0 | ok |
| k_torrent_zero_seeders | torrent | 0/5 | 766 / 786 | - | 0 | p2p_no_peers |
| k_torrent_dead | torrent | 0/5 | 10039 / 10055 | - | 0 | p2p_no_metadata |
| k_torrent_pack | torrent | 0/5 | 775 / 779 | - | 0 | p2p_pack |
| k_direct_ok | direct | 5/5 | 1 / 1 | 41 / 59 | 0 | ok |
| k_direct_slow_first_byte | direct | 5/5 | 1 / 2 | 2013 / 2024 | 0 | range_check: slow |
| k_direct_expired | direct | 0/5 | 0 / 1 | - | 0 | range_dead HTTP 404 |

### 1.3 Aggregate per source (web records, P06 s5) - failure rate = share of deliberately bad scenarios, NOT product quality
| source | n | ok | failRate | resolve med / worst | first frame med / worst |
|---|---|---|---|---|---|
| rd | 85 | 40 | 0.529 | 665 / 775 | 779 / 6811 |
| stremio | 30 | 20 | 0.333 | 159 / 170 | 343 / 410 |
| torrent | 35 | 10 | 0.714 | 1 / 778 | 2300 / 2698 |
| tg | 15 | 10 | 0.333 | - | - |
| direct | 30 | 20 | 0.333 | 0 / 0 | 141 / 6069 |

Not measured anywhere (P06 s4, s9): real RD / CDN / swarm / Telegram latency, real cache-hit and failure rate, player.js
start (engine pick, MSE, HLS, compat WASM), Kodi first frame, stalls per hour, weak-box decode start. `kodiAggregate` in
baseline.json is invalid (no `av_started` outside Kodi).

## 2. Root causes, ranked (torrent / RD versus Telegram)

Reference path: Telegram press = zero network before the player, first 512 KB already in memory
(`W/sources.js:2023,2105`; `W/tgplay.js:544-556,609`; Kodi `T/rpc.py:82-89`, `T/sources.py:1875`, `T/router.py:1664,1732`).
Bench: tg_file data at 249 ms vs cached RD 696-792 ms (about 3x) vs torrent 951-1722 ms (4-7x) [M-sim].

| # | Root cause | Code evidence | Bench evidence [M-sim] | Status |
|---|---|---|---|---|
| 1 | **Wrong file from a pack counts as success** (largest-file fallback) | `W/rd.js:34-42` (name, idx+1, biggest); `T/realdebrid.py:560-569` | rd_hash_pack_wrong_episode 0/5, k_rd_hash_pack_wrong_episode 0/5 | Proven. Ranked first: owner priority 1-2 ("nothing broken", "right content") |
| 2 | **Orphaned RD transfers**: web `rd.resolve` deletes only on `closed`, no ledger, no AbortSignal from the sheet; Kodi deletes on any exception unless the torrent is already `downloaded` (`T/realdebrid.py:812-817`, verified in review), so Kodi leaks only (a) every **successful** hash-mode torrent, kept untracked, and (b) service threads that outlive a plugin timeout | `W/rd.js:267-290,299-309`; `W/sources.js:2058,2064`; `T/realdebrid.py:802-803,812-817`; `T/rpc.py:59-62` | rd_hash_uncached: 11 calls, no delete, no answer in 12 s (rdv path: 14 calls incl. 1 delete) | Proven by code + call counts; the count of leftovers in a real account is not measured |
| 3 | **All RD work happens after the press, serially**: 6-7 REST calls (web), 5 + range_check (Kodi) | `W/rdv.js:219-271`, `W/rd.js:165,187`; `T/realdebrid.py:774-811`, `T/router.py:1817-1820` | resolve 659-756 web / 603 Kodi at 60 ms a call; 3 calls = 231; kept link = 0-2 | Proven in sim. Real cost at 150-300 ms a call = 1-2 s is [H] (P06 finding 1, linear extrapolation) |
| 4 | **Pre-computed RD results are thrown away**: pre-check deletes the verified torrent; hash rows ignore the verdict store; only top 3, 1 request / s; `TNRdv.warm()` has no caller; Kodi keeps a verdict, not a url | `W/rdv.js:303,21,130,312-326,424`; `W/sources.js:2023 vs 2050-2058`; `T/realdebrid.py:388-398,547-555` | rdv_cached_repeat 0 / 1 resolve, frame 120 / 137 vs rdv_cached_new 659 / 776 = the size of the available win | Proven |
| 5 | **Press shows nothing while RD resolves** (web sheet unchanged up to 6 s + 1.5 s; hash rows a modal up to 10 min; Kodi 10 s RPC) | `W/sources.js:2025,2076,2058`; `W/rdv.js:391-405`; `T/router.py:1760` | not in bench (no UI) | Code fact; perceived delay unmeasured |
| 6 | **Slow or dead first byte is detected late and paid twice**: probe and `<video>` each pay the first byte; watchdog 20 s; start controller stops switching at 3.5 s; failover serial (8 s + 6 s per RD candidate); Kodi blocking 2 s range_check and start-only failover | `W/sources.js:2112,1948,1955`; `W/player.js:1510-1512,1609`; `W/startctl.js:35`; `T/router.py:1766,1861-1876` | slow 3 s host: 128 KB at 3020-3758, frame 6068-6804; rd_hash_dead 5545, k 4197; expired link known at 591-762 | Doubling proven on bare `<video>`; whether player.js reuses probe bytes is [H] (P06 finding 7) |
| 7 | **Uncached / dead is learned slowly; old web hash path never answers** | `W/rd.js:30-31` (poll up to 3 s steps, maxWait 600 s `W/sources.js:2065`; the hash branch starts at 2057) | rd_hash_uncached no answer in 12 s vs rdv_uncached 2195, k 2272 | Proven |
| 8 | **Kodi main entry (nova tile) loses warm-up and failover**: pick cancels the job, `_warm_top` skipped, list not cached, TG rows via `Player().play`, `onPlayBackError` only `pvr://`; `playrd` chain needs the finished job | `N/providers.py:900,708-718,862`; `T/sources.py:1773,1235`; `T/router.py:2063-2071,2234`; nova `service.py:1423-1456` | not in bench (no Kodi player) | Code fact; the race in B4 is [H] |
| 9 | **Torrent starts cold and fails silently**: the list check drops the swarm; only half of the P2P deadlines is wired: `firstBytes` 15 s is used (`W/startctl.js:191`), `meta` 8 s has no reader outside its definition (`W/startctl.js:53`, grep in review; whether `player.js` reaches the start controller for every P2P start must be checked before step 8 is costed); TorrServer fetches without timeout; WebTorrent rows verify but `open()` always fails; Kodi `apply` + `cleanup` before open, 3 swarm checks serial holding `done` 17 s | `W/torrent.js:173,161,166-181`; `W/startctl.js:53`; `W/p2p.js:88`; `T/torengine.py:179-181,183-194,348-354`; `T/sources.py:1789` | torrent_check_press frame 2683 vs torrent_press 1916 (check adds 774 and gives no head start); zero seeders unchecked = 12 s timeout; dead = 10005 / 10039 | Proven in sim; real swarm behaviour unmeasured (mock has no BitTorrent wire) |
| 10 | **RD account hygiene differs per platform**: Kodi token refresh reactive (401) with 12 s timeout, no 429 handling in the play path, Torrentio hop 12 s > 10 s plugin limit; web proactive + `busyUntil` | `T/realdebrid.py:149-164,185,204-206,131`; `W/rd.js:171-173`; `W/rdv.js:62,236` | k_rd_hash_429 fails in 83 with no fallback; rdv_429 plays via the add-on address (frame 303) | Proven in sim |
| 11 | **Container / engine decided after the start for http sources** (MKV via RD: sniff, then compat script + WASM from jsDelivr; no CORS = no engine) | `W/player.js:1540-1556,183,206-207`; `W/compat.js:106,393` | not in bench (bare `<video>`; direct_mkv 128 / 134 is Edge native) | [H] - needs the player.js-in-page bench (step 0) |
| 12 | **Next episode / Back re-runs the whole search**; nothing resolved ahead; search gated on TMDb + Cinemeta with no timeout; Kodi picker waits for Telegram stages | `W/sources.js:2966,2089,2849,1254-1281,1427`; `W/player.js:2325`; `N/player_menus.py:570-586`; `T/sources.py:1029-1037,1145,1193` | stremio_list_slow 2508 is the only search-side number | Code fact; end-to-end cost unmeasured |
| 13 | Extra interpreter starts per RD press on Kodi (`Files.GetDirectory` + `PlayMedia(playrd)`) | `N/providers.py:270,911` | none | [H] - cost on a weak box not measured |

## 3. Targets

Definitions. **Press-to-first-frame (PFF)** = row press -> first decoded frame (web: `first_frame` mark `W/player.js:1997`;
Kodi: nova service `Player.onAVStarted`, `service.py:1120`). **Failure** = a press on a row shown as ready / verified that
ends in an error card (not counting an automatic switch that still reaches a frame inside the worst budget).
Two target sets: **bench** (same mock latencies as section 1; verifiable by the orchestrator today) and **real**
(goals; **verifiable only by the owner** with real accounts and devices via `bench/live.js` and the debug records).

| Type / case | Baseline [M-sim] | Bench target (med / worst) | Justification | Real goal (owner only) |
|---|---|---|---|---|
| Telegram, warmed | first 128 KB 249 / 250; **PFF not measured** | first 128 KB <= 260 / 300; PFF = `tg_file_page` of step 0, then "no regression" against it | reference path | PFF <= 1.5 s med / 4 s worst desktop; 2.5 / 6 s weak box [D]; needs owner's Telegram login |
| RD cached, pre-resolved (focused / top row, repeat, next episode) | resolve 0 / 1, frame 120 / 137 (rdv_cached_repeat) | resolve <= 5 / 20, frame <= 140 / 200 (0 calls: baseline 120 / 137 + margin); **and full-page PFF <= `tg_file_page` PFF + 100 ms once step 0 has produced both** | kept link = 0 calls. "As fast as Telegram" is **not demonstrated** until both full-page numbers exist | PFF <= Telegram median + 0.5 s [D] (same mark on both: `first_frame` web, `av_started` Kodi) |
| RD cached, cold press, in account | 231 / 236, frame 348 / 369 (3 calls) | <= 240 / 300, frame <= 360 / 450 | already the floor for 3 calls | <= 3 s desktop, <= 6 s weak TV (R13 s2.5 goal) |
| RD cached, cold press, not in account | 659-756, frame 776-861 (6-7 calls) | resolve <= 560 / 650 with <= 6 calls, frame <= 680 / 800; Kodi the same (corrected in review; the earlier 400 / 500 with 5 calls could not be derived) | the mock answers `magnet_conversion` to the first info (`mock.js:31` convPolls 1, `:94`), so the floor is add, info, info, select, info, unrestrict = 6 x 60 = 360 ms + one 150 ms poll wait (4.7) + about 40 ms overhead = about 550. Saves the list call and the delete-then-re-add. A first re-poll at 50 ms would give about 450 - tune only after the live run | same as above |
| RD uncached | web old path: none in 12 s; rdv 2195; Kodi 2272 | verdict <= 2300 / 2500 on every path, then automatic next candidate; 0 leftovers | 4 calls (240) + 150 wait + the 1.5 s cut after select + last poll and delete (120) = about 2010-2100, margin to 2300; rdv value is acceptable, old path must match it | verdict <= 4 s [D] |
| RD dead / code 35 / expired link | 5545 / 4197; 149; 747 / 591 | dead <= 4300 / 4600 both; 35 <= 160; expired <= 800 then switch; frame on the alternative <= +700 | dead = add 60 + the 4 s cut + delete = about 4.15 s; in the bench this equals the mock's `deadAfterMs` 4000 (`mock.js:31`), so the row checks the cut, not RD; alternative already resolved in parallel | real share of code-35 items unknown (R13 s1.2) |
| RD 429 | web rdv plays via add-on (303 / 326); rd.js / Kodi fail (74 / 83) | every path: fallback to the add-on address or next non-RD candidate, frame <= 330 / 400; no RD call for 30 s | 1 refused call 60-75 + add-on address 150 + frame about 80 = about 300 (today's rdv 303 / 326); rdv behaviour becomes the spec | real limit 250 / min [R]; ban length unknown |
| Stremio / add-on url | frame 271 / 299 direct, 401 / 410 resolve | no regression | already near direct | add-on latency is third party |
| Torrent (TorrServer), healthy, checked | frame 2683 / 2698 | <= 1950 / 2100 (swarm kept after the check = at least the unchecked 1916); stretch <= 1300 if metadata is retained [H] | = the unchecked press (1916 / 1933) + 2 %; with metadata retained: 15 + 900 piece + frame = about 1200-1300 | PFF <= 8 s med / 20 s worst healthy swarm [D]; only measurable on real swarms |
| Torrent 0 seeders / dead | 12 s timeout unchecked; 774; 10005 | **mock-only:** fail <= 1000 with `p2p_no_peers` on every path (the mock reports 0 seeders right after its 700 ms metadata; 774 today with the check); dead <= 8100 (`meta` 8 s deadline, `W/startctl.js:53`) | wire the existing deadlines | **real rule:** no metadata at 8 s = `p2p_no_metadata`; metadata but no first bytes at 15 s = `p2p_no_peers`; earlier only when the engine itself reports 0 connected peers after metadata. A real swarm does not answer in 1 s |
| Slow first byte 3 s | frame 6068-6804 | <= 3300 / 3500 (one request pays, or switch at the 4 s first-byte deadline) | 3000 first byte paid once + about 120 frame + overhead = 3120-3300; the 4 s deadline does not fire at 3 s | CDN behaviour real-only |
| Pack, any path | wrong file, success | 0 wrong-file plays: E03 selected when a file parses, else `pack_no_match` <= resolve time | correctness | - |
| Orphans | not counted | 0 torrents left in the mock account that are not in the keep set, in every scenario incl. abort | cleanup contract | owner checks the RD torrent list after a week of use |
| Live TV (HLS), My sources (Plex / Jellyfin / Emby / M3U), Internet Archive, embeds | **not in the bench** (traces exist: P04 s6-7) | no-regression rows added in step 0: `hls_live` (playlist + first segment from the mock), `mysrc_direct` (M3U entry and a Jellyfin-style url with a header), `ia_meta` (metadata hop, then file); target after V10 = the step-0 value +10 % at most; `ia_meta` shows feedback within 150 ms | these paths are url builders (4.2) and are not redesigned; they must not get slower | channel start <= 3 s desktop [D]; owner devices |
| Failure rate | bench failRate is scenario mix | 0 scenarios ending without a specific error code; 0 hangs to a harness timeout | - | <= 2 % of presses on ready rows end in an error card; <= 1 stall / hour [D] - debug records on the owner's devices |

Plainly: every "Real goal" cell, the Telegram first frame, Kodi first frame, cheap-box numbers, RD link lifetime, RD active-
torrent limit, the 35 rate and stall rate **cannot be verified without the owner's accounts and devices**.

## 4. Shared resolver layer (Web + Kodi)

### 4.1 Options
| | A: one spec, twin JS / Py, shared JSON vectors | B: one implementation in the Worker | C: JS core on Kodi via an embedded JS engine | D: Python core on web via Pyodide / WASM |
|---|---|---|---|---|
| Added latency per press | 0 | +1 hop per RD call or per resolve; Kodi gains a new dependency | 0 after load; engine start per plugin interpreter [H] | multi-MB runtime download + init before first resolve [H, not measured]; eager web payload today is 240 KB gzip (phase0/01) |
| Offline / helper down | works (Kodi talks to RD directly; web needs the helper only where RD has no CORS, as today `W/rd.js:165`) | nothing resolves; free-tier quotas become a product limit | works | works after first load |
| Privacy (tokens stay on device) | yes | **no**: the Worker would hold or see every token and every hash; today it only relays the header to an allow-list (`worker/index.js:34`) | yes | yes |
| Runs on cheap boxes | yes (Py 3.8, no native code) | yes | needs a native JS engine per platform (Android arm / arm64, CoreELEC, Windows) or a slow pure-Python one; none is in the add-ons today (grep: no quickjs / js2py / duktape) | weak TVs: memory + start cost [H] |
| Maintenance | two files per rule; proven here: `web/sleepcore.js` + `N/sleepcore.py` (`src/qa/t_sleepcore.py:38,56`, `src/qa/web/t_sleepcore.js`), `syncdoc`, `norm_vectors.json`, `score_vectors.json`, `xfer_vectors.json` | one file, plus deploy / versioning of a server | one file + engine packaging | one file + runtime packaging |
| Drift risk | medium; closed by vectors run in both test suites + shared data file | none | none | none |
| Verdict | **chosen** | rejected (privacy, single point of failure) | rejected (native binaries in a Kodi add-on) | rejected (size, weak devices) |

**Decision: A, hardened in two ways** so that drift is mechanical to detect:
1. **`linkspec.json`** (one data file, copied into both builds by the packager): weights, timeouts, TTLs, RD error-code
   classes, junk / quality / episode regexes (written in the common subset of JS and Python `re`), status tables. The
   twins contain no numbers of their own.
2. **Sans-IO core**: `linkcore` never does network. `step(state, event) -> {state, actions[]}` where actions are
   `{http: {id, method, path, body, timeoutMs}}`, `{wait: ms}`, `{journal: op}`, `{done: playable | error}`. A thin
   platform driver (`fetch` + AbortController on web; `requests` in the telescope service on Kodi) executes actions and
   feeds back events. A vector = scripted responses + the exact expected request sequence and result, so the whole RD
   state machine (not only pure helpers) is compared byte-for-byte between JS and Python.
Files: `web/linkcore.js`, `T/linkcore.py` (engine only; nova reaches it over the existing RPC - do not add a 12th
duplicated lib), `src/qa/v10/linkcore/vectors/*.json`, `src/qa/web/t_linkcore.js`, `src/qa/t_linkcore.py`; both test
runners fail when a vector file is not covered by both sides.

### 4.2 Common interface
```
Candidate   {key, src: tg|rd|debrid|addon|torrent|mysrc|ia|embed|direct, provider, title, hash?, fileIdx?, fileName?,
             url?, size?, res?, quality?, codec?, audio?, hdr?, langs[], seeders?, pack: none|season|series,
             want: {type, tmdb, imdb, s?, e?, abs?, year, titles[]}}
Availability{state: ready|cached|owned|unknown|uncached|dead|removed|rate|needs_auth, checkedAt, ttlMs, fileId?, bytesWarm?}
rank(cands, device, prefs, net)      -> [{key, score, reasons[]}]            (pure; vectors)
matchFile(files[], want, hint)       -> {fileId, why} | {error: pack_no_match} (pure; vectors)
resolve(cand, signal, opts{budgetMs, keep}) -> Playable | {error: CODE, retryAfterMs?, next: bool}
Playable    {url, headers?, mime?, container?, size?, fileName, expiresAt, via: kept|owned|added|addon|engine,
             handle: {kind, id}}     handle is what cleanup() releases
cancel(handle|signal) ; cleanup(reason: lost_race|closed|played|idle|sweep)   idempotent
cache.get/put(key = src:hash:fileId | url-hash, value, ttl)                   TTLs from linkspec.json
```
Error codes (one list for both platforms, mapped from RD codes per R13 s1.1): `rd_notcached, rd_dead, rd_removed(35),
rd_rate(34/429), rd_auth(8), rd_account(9,14,15,21,22,23,36), pack_no_match, file_mismatch, placeholder, http_404,
http_expired, slow_first_byte, p2p_no_peers, p2p_no_metadata, p2p_gate, engine_missing, tg_flood, timeout_<stage>, aborted`.
Per source type: tg = `resolve` is local (stream key), availability = head warmed; rd / other debrid = state machine
below; addon url = follow `/resolve` + placeholder rules (`placeholder_why`, already shared - P05 s5); torrent = engine
adapter `check / open / close`; mysrc, ia, embed, direct = url builders with the same Playable and error list.

### 4.3 RD state machine (one for hash rows, add-on `[RD+]` rows, torrents via RD, pasted magnets)
1. kept Playable not expired -> done (0 calls). 2. journal / account index has the hash `downloaded` -> info + unrestrict
(3 calls incl. a 60 s-cached list). 3. else addMagnet -> **journal write before any further await** -> info poll ->
`matchFile` -> selectFiles(**one file**) -> info poll -> unrestrict -> first-bytes check. 4. uncached at the cut ->
delete, `rd_notcached`. 5. add-on address is the fallback on `rd_rate` / budget miss (current rdv behaviour,
`W/rdv.js:409-412`). `instantAvailability` is never called (not in the docs; code 37 [R]).

### 4.4 Cancel + cleanup contract (no orphaned transfers)
- Journal (web: IndexedDB store replacing `rdv_added`; Kodi: sqlite `T/cache.py`) row `{id, hash, state: added|ready|
  in_use|kept_by_user, ts, owner: pre|press|race}` written right after the 201.
- Every exit path of `resolve` (`finally`): state not `ready / in_use / kept_by_user` -> DELETE (web `keepalive: true`);
  404 on delete = success [R].
- `ready` items (pre-resolved, cached) are **kept, not deleted** (reverses `W/rdv.js:303`): cap 6 per account [D],
  dropped after 30 min idle [R13 s1.3] or when the sheet's title changes; `in_use` until playback ends + 30 min.
- Sweep at start, every 10 min, on `pagehide` (web) / service tick (`T/service.py:661-700`): delete journal ids not
  `kept_by_user` past their TTL; the user's own torrents (not in the journal) are never touched.
- Guard: before an add for an uncached download, `activeCount` (`nb >= limit - 2` -> sweep first) [R].
- Kodi: `rd_resolve` RPC gets a cancel token; plugin timeout or pick of another row calls `rd_cancel` so the service
  thread stops and cleans (fixes `T/rpc.py:59-62`).
- **Several devices on one RD account** (web + Kodi of the same owner; added in review). The journal is per device,
  the account is shared. Rules: (1) a device deletes only ids in its **own** journal - unchanged; (2) a torrent found
  `downloaded` in the account but absent from the local journal may be reused, and is then journalled locally as
  `borrowed`: never deleted by this device, never counted as kept, its Playable trusted for 10 min only; (3) when
  device sync is on, a compact journal (`id, hash8, state, until, device`) rides in the existing sync doc and a sweep
  skips ids another device marks `in_use` / `ready`; (4) with sync off, the owner of a torrent cannot see a borrower,
  so a borrower must survive the delete: a 403 / 404 / 410 mid-film on a `borrowed` Playable re-runs the state machine
  for the same hash (cached = one cold press) before the chain moves on; (5) the sweep re-reads `/torrents/info/{id}`
  before a delete and skips an id whose state changed since it was journalled. **Unknown [R]:** whether an
  unrestricted link survives deletion of its torrent - the live run (step 11) must answer it; if links survive, rule 4
  never triggers.
- Proof: bench gains a second mock client: `two_clients_sweep` (A adds and keeps, B reuses and plays, A sweeps; pass =
  B keeps playing or recovers inside the failover budget, orphans 0, the mock run once with "link dies on delete" and
  once without) and `two_clients_rate` (both at full speed: no 429 from the mock's 250 / min).
- Proof: bench adds an **orphans** column = torrents in the mock account not in the keep set after each scenario + a new
  `abort_mid_resolve` scenario at each state; target 0.

### 4.5 Ranking and device input
`score = 1000*playableNow + A(avail) + R(res) + Q(src) + C(codec) + Au(audio) + L(lang) + S(seeders) + P(size) + M(memory) - penalties`
(weights = R13 s1.8 starting values, all [D], stored in `linkspec.json`): avail kept / ready +450, cached / owned +400,
unknown 0, uncached -300; res exact 120, one lower 90, one higher 80 (weak device 40), 4K without HEVC / AV1 hw -200;
src remux 40, bluray 35, webdl 30, webrip 20, hdtv 10, cam / ts excluded; repack +5, proper +4 (RTN defaults, MIT [R]);
codec per device +50 / -150, container-only remux -30, audio undecodable -60, video undecodable -400; lang +60, subs in
preferred +30; seeders `min(40, 10*log10(1+n))` for uncached only, 0 seeders excluded; size over 0.7 x measured line
-100; link memory: known good +80, bad / placeholder excluded for its TTL (web has it `W/sources.js:883`, Kodi gains it);
upscaled -80. Tie-break: playableNow, avail, res fit, source health, size. One merged list on both platforms (replaces
Kodi's fixed TG -> RD -> rest groups, `T/sources.py:2232,2335`); Telegram keeps its lead through `ready` + playableNow,
not through a hard-coded group. `reasons[]` are i18n keys shown in the row (he / en / ru).
**Device profile** `{containers{}, video{}, audio{}, hdr, maxRes, weak, passthrough}`: web = runtime probe at start
(`canPlayType` + `mediaCapabilities.decodingInfo`, cached per session, overridden by measured outcomes - R13 s2.3);
Kodi = static table per platform (`System.Platform.*`, audio passthrough settings) + the same measured-outcome override.
The probe results are [N] until run on the target TVs.

### 4.6 Pack / season-episode file matching (`matchFile`, replaces `W/rd.js:34-42`, `W/rdv.js:252-266`, `T/realdebrid.py:560-569`, `W/torrent.js:80-95`, `T/torrent.py:171-196`)
1. Video extensions only; drop sample / trailer / extras and files < 50 MB unless the total < 200 MB.
2. Episode: parsed season == S and episode == E (also `S01E01E02` ranges, absolute number, air date); an explicit
   `fileIdx` / `fileName` hint from the row wins only if it parses to the wanted S / E.
3. Tie: preferred resolution, then larger size.
4. Movie: largest video whose parsed title / year matches (similarity >= 0.9, RTN default [R]); else largest video.
5. Pack with no parsable match -> `pack_no_match`; a hint that parses to another episode -> `file_mismatch`.
   **Never "largest file" for an episode request.**
6. selectFiles with exactly that file; after select, `selected == 1` and `links.length == 1`, else fail and delete.
7. Size tolerance for P2P identity: 3 % exact, 25 % for a caption size (Kodi rule becomes the spec, `T/torrent.py:28-29`).
Cache key `hash:fileId`.

### 4.7 Stage timeouts (`linkspec.json`; [D] unless marked)
| Stage | Value | Today |
|---|---|---|
| RD per call | 6 s, abortable | web 6 s, Kodi 5 s, Torrentio hop 12 s |
| RD magnet conversion / cached poll | 150, 150, 200, 300, 500 ms then 1 s; cut "uncached" at 1.5 s after select, dead at 4 s | web 1.5 s caps, Kodi 4 s / 1.5 s / 8 s |
| Press budget first candidate / chained | 6 s / 8 s, then automatic next | web same; Kodi 10 s |
| Add-on `/resolve` hop | 6 s (under the Kodi plugin limit) | 12 s Kodi |
| First byte after url | 4 s -> switch to the parallel candidate; hard fail 12 s | web 20 s watchdog, Kodi 2 s check |
| Torrent metadata / first bytes | 8 s / 15 s (`W/startctl.js:53`, finally wired); engine HTTP calls 5 s | 20 s generic; none |
| Telegram | unchanged (part 15 s, start gate 4 s Kodi with `wait=1` for a single link) | - |
| Search complete() | TMDb 4 s, Cinemeta 3 s each, in parallel | none |

### 4.8 Behaviours (identical on Web and Kodi)
| Topic | Rule |
|---|---|
| Player-first press | The player surface opens at the press with a status line; resolve runs inside it (web: move `Rv.resolve` behind `pl.open`, `W/sources.js:2025 -> 2076`; Kodi: progress dialog at once, `setResolvedUrl` when ready). `setResolvedUrl` needs a plugin handle, which a press inside a BN window does not have [inference from the Kodi API, not tested]: V10 windows start playback by `PlayMedia(plugin://...)` of the same playable route, so the plugin path with its hooks stays the single start path - to be proven in the K0 spike (PLAN step K0) |
| Parallel resolve of best N | N = 2 [D]: candidate 1 and 2 start together when 1 is not `ready`; first Playable that passes the first-bytes check wins; the loser gets `cancel` + `cleanup(lost_race)`; a third starts only after a failure. RD cost <= 10 calls per press |
| Readiness outside the link list (added in review) | **Home / rails: 0 source searches and 0 RD calls per card.** A card shows a mark only from a verdict already kept on the device: resume deck and history (last good candidate + kept Playable), a hash present in the 60 s-cached `/torrents` list (1 call per minute at most, shared by the whole screen), a Telegram file whose probe is still held. No kept verdict = no mark (rule R4). **Title page:** opening it runs `find()` once (the search the link list would run anyway) and pre-resolves the top-ranked row only; it shows the arc until then. **Episodes:** a mark only on the resume episode and on the next episode (its pre-resolve below). RD budget: Home 0-1 call / min; title page <= 1 list + 6 (top row); link list + <= 3 add-probes x 6 = at most 25 calls per title, inside the 100 / min bucket |
| Pre-resolve | Top-ranked row when the list settles (title page or link list) + the focused row after 400 ms dwell (TV) [D]; only if the token bucket is > 50 % full; result stored as `ready` (kept torrent + Playable + first 128 KB fetched where the host allows range) |
| Background availability | Order: 1 `/torrents` list per 60 s (owned), add-on cached flags (hint only), then add-probe of at most the top 3, 1 at a time, lowest priority; other debrids use their batch endpoints (Premiumize `cache/check` [R]; TorBox / Debrid-Link [N]) behind `cacheHint(hashes[])` |
| Rate limit | Token bucket **100 / min per device** (corrected in review: the 250 / min limit is per account and two devices can be active; 2 x 100 leaves margin; with sync on, 200 / number of devices seen in the last 10 min); refused calls count [R]; web shared across tabs (BroadcastChannel), Kodi in the service. Priority: press > pre-resolve > background. On 429 / code 34: stop RD 30 s, backoff 1-2-4 s with jitter, max 3 tries, fall to add-on address / next candidate |
| Token refresh | Proactive at `exp - 5 min` on both (Kodi adopts `W/rd.js:171-173`), single-flight, 6 s timeout; one re-auth + retry on code 8; token never in a URL, log or perf record |
| Backoff / memory | dead 6 h, removed(35) 30 d, placeholder 3 d, good 7 d, negative cache 20 min, Playable 10 min or first 403 / 404 / 410 (RD link lifetime undocumented [R] - measure on the owner's account) |
| Failover | Same chain (5) at start **and** mid-film on both; Kodi: nova service handles `onPlayBackError` / stall for all sources, resumes at the last position |
| Resume | Position stored per title key (existing `player_resume` on web, Kodi bookmark + `setResumePoint`); a resume press prefers the last good candidate (`M` term) and its kept Playable |
| Next episode | At 60 % of the runtime or 120 s before the end [D]: run `find` for E+1 in the background, rank, pre-resolve the top candidate (same provider / release group preferred); the "next" press is then a `ready` press |
| Search cache | `find()` result kept 30 min per title key on web (Kodi has it, `T/sources.py:959-983,1236`); Back from the player reuses it |
| Subtitles | Search starts at the press with the title id (web today after metadata, `W/player.js:2136`); same provider order and auto-pick rule on both; never delays the first frame |
| Privacy | Tokens, hashes, urls stay on the device; perf records keep host + 8-hex path hash only (P06) |

## 5. Torrent engine per platform

| Platform | Option | For | Against | Decision |
|---|---|---|---|---|
| Web | W1 debrid only | no IP exposure, fastest first byte, works everywhere | needs an account | **primary** |
| | W2 user-supplied TorrServer url (exists: `W/torrent.js:157`) | real swarms, one HTTP API shared with Kodi / Android, GPL stays a separate process [R] | user must run it; CORS; mixed content from an https page to a LAN http address [N] | **secondary, opt-in** (off by default, IP notice kept) |
| | W3 WebTorrent in the page | MIT, no server | WebRTC-seeded torrents only, mp4-family only [R]; `open()` fails by construction today (`W/p2p.js:88`) | **removed**: rows no longer shown as verified |
| | W4 engine in the Worker / helper | no client install | Workers cannot join swarms; all traffic and hashes through our server | rejected |
| Kodi | K1 TorrServer over HTTP | same adapter + same bench mock as web; builds for Windows / Linux / arm64 / Android [R] | separate install | **first choice when present** |
| | K2 Torrest add-on (adapter exists `T/torengine.py:183-194`) | in-Kodi install, libtorrent-based | licence / maintenance not verified [N] | **second** |
| | K3 Elementum hand-off (`T/torengine.py:292`) | common on existing builds | its own UI, no timing or failover control | **last resort** |
| | K4 libtorrent bundled in our add-on | deadline API in-process | native binaries per platform, licence, size | rejected |
| Android (WebView shell) | A1 debrid | as W1 | - | **primary** |
| | A2 TorrServer app on the device / LAN | reuses W2 | install; cleartext to 127.0.0.1 from the shell [N] | **secondary, opt-in** |
| | A3 libtorrent4j inside the shell + local HTTP | no extra app, deadline API | native work, licence / maintenance [N], shell is at 8.0.2 (phase0/01) | deferred past V10.0 |
| | A4 WebTorrent | - | as W3 | rejected |

Engine order change on Kodi (today torrest -> torrserver -> elementum, `T/torengine.py:302-335`) is a setting default,
not a code removal. Common adapter contract: `check(hash, want) -> {state, seeds, fileId}` **without dropping** the
torrent for rows still on screen, `open(hash, fileId) -> Playable`, `close(handle)` on sheet close / lost race / idle,
head + tail preload where the engine exposes it ([N] for TorrServer / Torrest - read their API before step 8). Raw
torrent never starts silently after a debrid failure (R13 s2.2).

## 6. Implementation order

Each step is one commit set behind a `linkspec` flag (`link_v10.<step>`, default on once its bench gate passes); the
old path stays in the tree until the step after it is green. Rollback = flag off (no release needed for Kodi settings /
web `localStorage` override) or revert of that commit set. Gate for every step: `python src/qa/web/run_web_tests.py`,
`t_linkcore` on both sides, `node src/qa/v10/bench/bench.js --runs 5` compared with `baseline.json` (no scenario worse
by > 10 % median unless listed).

| # | Step | Measured after | Bench scenario that proves it | Rollback |
|---|---|---|---|---|
| 0 | Finish measurement: orphans column in the mock; `abort_mid_resolve`, `pre_resolved_press`, `race_two`, `next_episode`, `two_clients_sweep`, `two_clients_rate`, `hls_live`, `mysrc_direct`, `ia_meta` scenarios; full-page player.js run against the mock (real `first_frame` incl. engine pick) **including `tg_file_page`: the Telegram path through the service-worker bridge (the page served so that the worker registers; mocked GramJS as today) - this is the missing Telegram first frame**; a Kodi `k_tg_file` row (stream server with a mocked Telethon client, first 128 KB; if the harness cannot host it, say so and take Kodi Telegram only from live `perf_records` in step 7); RD-with-url marks (`W/sources.js:2025`); Kodi `av_started` in the nova service (`service.py:1120`) | new baseline v2 (must equal section 1 on shared rows) | all 60 + new | test-only, delete files |
| 1 | `linkspec.json` + `linkcore` twins: `matchFile`, error classes, `rank`; wire `matchFile` into the three RD pickers and both P2P verdicts | wrong-file plays; vectors green in JS and Py 3.8 grammar | rd_hash_pack_wrong_episode and k_ twin: 0/5 wrong_file -> 5/5 right file (or `pack_no_match`); rdv_pack, torrent_pack unchanged | flag `match` off -> old pickers |
| 2 | Journal + cleanup contract + sweep; AbortSignal into `rd.resolve` / `rd.magnet` / sheet; Kodi ledger + `rd_cancel` RPC | orphans per scenario; RD calls | orphans = 0 in rd_hash_uncached, zero_seeders, dead, expired, abort_mid_resolve, k_ twins | flag `journal` off (sweep stays read-only) |
| 3 | RD state machine in `linkcore` (sans-IO) replaces `W/rd.js:260` resolve, `W/rdv.js` chain, `T/realdebrid.py:_resolve`; account-index shortcut and proactive refresh on Kodi; token bucket + 429 fallback everywhere | resolve ms, call count, verdict times | rd_hash_cached <= 560 / 650 with <= 6 calls; rd_hash_uncached answers <= 2300; rd_hash_dead <= 4600; rd_hash_429 and k_rd_hash_429 play via fallback; k_rd_hash_cached <= 560 / 650 | flag `rdcore` off -> old resolvers (kept one release) |
| 4 | Player-first press (web) / immediate progress (Kodi); remove blocking `range_check` in favour of the first-bytes race | press -> player visible (new mark) <= 100 ms web; no PFF regression | full-page run of rdv_cached_new, stremio_resolve_url | flag `playerfirst` off |
| 5 | Keep-don't-delete + pre-resolve of top / focused row; hash rows use the kept Playable; `warm()` caller | resolve on a pre-resolved press; RD calls per sheet (<= bucket rules) | pre_resolved_press = rdv_cached_repeat numbers (<= 5 / 20, frame <= 140 / 200); orphans still 0 after sheet close | flag `preresolve` off (reverts to delete-after-check) |
| 6 | Parallel best-2 with cancel; 4 s first-byte deadline; probe bytes reused by the player; mid-film failover on Kodi | time to a working frame when candidate 1 is bad | rd_hash_slow_first_byte and direct_slow_first_byte <= 3300 / 3500; rd_hash_expired_link, rd_hash_dead with an alternative: frame <= resolve + 700; race_two orphans 0 | flag `race` off -> serial chain |
| 7 | Kodi nova-tile path: no cancel at pick, chain + warm-up for TG rows, `wait=1` for single links, one interpreter less per RD press | `[TN-PERF]` / `perf_records.jsonl`: picked -> av_started | run_kodi.py rows + **Kodi on this PC needs build 9.4.9+ (it runs 6.6.1 - phase0/03)**: live check via `qa_live.ps1` only | flag in telescope settings |
| 8 | Torrent: swarm kept after check for on-screen rows, deadlines wired, engine call timeouts, Kodi checks in parallel (3) and not holding `done`. **Owner decision D2 gates two parts:** approved = WebTorrent rows hidden + new Kodi engine order; not answered = rows stay but can never be marked verified, engine order unchanged | PFF torrent, fail times | torrent_check_press <= 1950 / 2100; torrent_zero_seeders_press fails <= 1000; torrent_dead <= 8100; k_torrent_* same | flag `p2p_v10` off |
| 9 | Search: `complete()` timeouts + parallel, `find()` cache, Kodi progressive list (RD rows do not wait for Telegram stages); next-episode pre-resolve; resume preference; subtitles at press | press on title -> first row -> first ready row (new marks); next-episode PFF | stremio_list_slow does not delay other groups; next_episode = pre_resolved numbers | per-feature flags |
| 10 | Merged ranking with device profile on both platforms; background availability within the bucket; reasons in rows | rank vectors; share of first presses that reach a frame on candidate 1 (debug records) | rank vectors (identical order JS / Py); bench mixed-list scenario picks the playable row first | flag `rank_v10` off -> old sort |
| 11 | **Owner live run** (cannot be done by agents): `live.js --runs 5` with the owner's token typed by the owner, debug records from the cheap box / old TV for a week | real PFF median / worst per type, failure %, stalls / hour, RD link lifetime, orphan count in the account | section 3 "Real goal" column | tune `linkspec.json` weights / timeouts only |

Order rationale: correctness and account safety (1-2) before speed (3-6), because the owner's first priority is "nothing
broken"; 3 before 5 because pre-resolve without the journal would multiply orphans; 7 depends on 3-6 existing in the engine.

## 7. Open items that block or weaken this plan
- No real-line number exists; all targets in the bench column assume the mock's 60 ms RD call.
- No Telegram first frame exists (web or Kodi), so the headline comparison is open until step 0.
- Two devices on one account: rules in 4.4 are design only; the mock has one client today.
- Kodi first frame and the nova-tile path were never measured (no player in the bench; local Kodi is on 6.6.1).
- RD link lifetime, active-torrent limit, code-35 share, concurrent-stream rule: undocumented [R]; owner account only.
- Keeping `ready` torrents in the account (4.4) trades a few visible entries for speed - **owner decision** if he
  prefers a strictly clean account (then pre-resolve keeps only the unrestricted link, and a cold press costs 3-5 calls).
- TorrServer / Torrest preload and "keep after check" APIs, their licences, and http-to-LAN from the https web app: [N].
- Regex common subset for `linkspec.json` must be enforced by a test (no lookbehind, no named-group syntax differences).
