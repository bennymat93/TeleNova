# 05 - Kodi link pipeline (press -> first frame), per source type

Branch `v10` (released 9.4.9). Static trace from code. **No live timing was measured in this pass**: every number below is a
constant read from the cited file, not an observed duration. Inferences are marked *(inference)*.
Paths: `T/` = `src/plugin.video.telescope/resources/lib/`, `N/` = `src/plugin.video.nova/resources/lib/`, `W/` = `web/`.

## 0. Architecture in one screen

| Piece | Where | Role |
|---|---|---|
| Engine service (long-lived) | `T/service.py:129` `Service`, loop `:661-700` | Holds Telethon client, `Finder`, `RealDebrid`, stream HTTP server + JSON-RPC on 127.0.0.1 (`port.json`). Loop itself only ticks every 10 s (watchdog every 30 s, cache purge daily) - it is **not** in the play path. |
| Engine plugin (one Python interpreter per press) | `T/router.py:2334` `run` | `mode=play / playrd / playtg / playurl / hub`. Talks to the service with `rpc.call` (`T/rpc.py:23`, HTTP POST, default timeout 90 s, 3 tries, waits up to 75 s for a starting engine `:19`). |
| Nova plugin | `src/plugin.video.nova/default.py:608` `play` -> `N/providers.py:768` `fallback_pick` | The title tile. Reads the engine through **`Files.GetDirectory`** of `plugin://plugin.video.telescope/?mode=hub...` (`N/providers.py:270`, `:729`) = a second interpreter start per listing. |
| Nova service | `src/plugin.video.nova/service.py:1100` `Player` | After AV start: history, subtitle flow, skip-intro, sleep. `onPlayBackError` retries **only `pvr://`** (`:1423-1456`). |

Entry paths that end in playback:

| # | Entry | Code | Failover chain? | Pre-warm? |
|---|---|---|---|---|
| P1 | Nova title tile `?a=play` | `default.py:1108` -> `providers.fallback_pick:768` -> `_pick:869` -> `play_item:830` (`xbmc.Player().play`) or `PlayMedia(playrd url)` `:911` | TG rows: **none**. RD rows: via `playrd` if the job list is still readable | **none** when the list was the early (`partial=1`) one - see B3 |
| P2 | Engine picker `mode=play` (context menu "Telegram sources", engine menus) | `router.play:1618` -> `_play_chain:1801` -> `setResolvedUrl:1857` | yes, 5 links (`T/nextlink.py:10`) | yes (`router.py:1664`, `:1732`, `T/sources.py:1774`) |
| P3 | Hub search rows (`mode=hub&q=`) drawn by nova | `router.hub:2176`; row path = stream url or `mode=playrd&job=` (`:2237-2241`) | RD only | first TG row of a *tested* list only (`:2234`) |
| P4 | `playtg` / `playurl` | `router.py:2117`, `:861` | none | none |

## 1. Shared front half: search -> parse -> rank (engine `Finder.find`, `T/sources.py:937`)

Runs in service thread `telescope-find` (`:710`). The plugin polls `find_status` every 100 ms under a modal
`DialogProgress` (`router._wait_job:1588-1615`); P1 shows a `DialogProgressBG` instead (`N/providers.py:773`).

| Step | file:function:line | Network | Timeout / retry | Thread / blocking | Viewer sees |
|---|---|---|---|---|---|
| S1 list cache | `sources.py:959-983` key `src:type:id:s:e:[t][r][:slowN][:all][:fast]` | none (sqlite `T/cache.py:9`) | TTL 1800 s (`:1236`) | find thread | instant list |
| S2 metadata / aliases | `build_target :985`, `:1023-1050` | TMDb, Wikidata, AI aliases | Wikidata <= 2 s, AI <= `ai_alias_wait` 3 s (`:1029-1037`) | find thread, **serial before collect** | "metadata" stage |
| S3 fan-out | `:1006-1018` | TG `search` per query (Telethon futures); bridge; Stremio servers `T/backends.py:228` (thread per server, GET timeout 20 s `:174`, join 22 s `:245`); `rd.streams` -> Torrentio GET timeout 12 s (`T/realdebrid.py:131`, `:276`); `rd.cloud` `/torrents?limit=100` (`:326`) | pool of 8 (`sources.py:299`) | parallel | "telegram_search" |
| S4 collect | `_collect :1398-1443` | - | `search_timeout` 12 s (settings.xml:84); bots +`bot_timeout` 14+1.5 s; early stop only when >= 5 good rows and > 3 s (`:1437`) | find thread | progress 15-50 % |
| S5 paging / deep | `_older :1074`, `_deep :1079` | more TG reads | own budgets | find thread, **serial after collect** | - |
| S6 match + AI verify | `matcher.evaluate :1115`, `ai.verify :1145` | AI call | 6 s | serial | "ai_verify" |
| S7 only_good | `only_good :2299`, rules `quality_reasons :242-281` | - | - | - | hidden count row |
| S8 Wizdom wait, playable, device_fit | `:1191-1205` | Wizdom (asked at S3) | 1.5 s wait (`:1193`); `linkspeed` uses a kept reading (KEEP 300 s `T/linkspeed.py:33`) | serial | - |
| S9 **early list published** | `job.partial :1211` | - | - | - | picker opens (`router.py:1599-1603`, `[TN-PERF] list_partial`) |
| S10 link test | `probe :1606` | TG rows: `read_head` 128 KiB (`PROBE_BYTES :223`); **url rows: `http_head_bytes(url, timeout, 1 MiB)`** (`:1631`); RD rows not tested (`:1618-1621`); torrent rows `torengine.check_rows` in a thread | `probe_timeout`: code default 12 s (`:1617`), settings default 6 s (settings.xml:75); up to 40 rows at once; mirrors retried <= 2 | behind the open picker | rows say "not tested" |
| S11 second reads, OpenSubs id, `_warm_top(2)` | `:1758-1774` | TG tail / mid reads; chunk 0 of the 2 best tested TG rows | skipped when `job.cancel` | find thread | - |
| S12 torrent join | `:1788-1789` | - | waits the P2P thread up to `TOTAL_S+2` = 17 s | **blocks `done`** when torrent rows exist | list stays "partial" |
| S13 union_dedup, order, rank, cache | `:1224-1238`; `order_groups :2335` (TG, RD cap `rd_max`, others); `recommend.rank` | - | not cached when cancelled (`:1235`) | - | `list_full` |

Ranking facts (Kodi): group order TG -> RD -> rest (`sources.py:2232`, `srcgroups.ordered` in `router.py:1663`); inside a group by
score; RD rows get a flat +5 and are appended after TG rows (`:1621`, `:1785`); slow rows -15 and `heavy` (`:1746`, `:1769`); line cap from
`linkspeed` (0.75 of a Cloudflare reading, `T/linkspeed.py:27-35`); TG cap = 0.8 x sustained rate (`sources.py:1250`).
Link-test memory: ok 6 h, fail 20 min (`sources.py:178-179`). `only_good` = setting, default on (settings.xml:77).

## 2. Press -> first frame, per source type

Common to P2: all steps run in the plugin's script thread (not Kodi's GUI thread); Kodi keeps its own busy state until
`setResolvedUrl` *(inference from the plugin contract)*. `_perf` stages are from `T/tnperf.py:21`.

### 2.1 Telegram (engine stream server)

| # | file:function:line | Network | Timeout / retry | Thread / blocks | Viewer sees |
|---|---|---|---|---|---|
| 1 | `router.play:1730-1732` `_perf('picked')`, `_warm(row)` | RPC `warm` (local), service starts chunk 0 + last 2 chunks at low priority (`T/service.py:275-305`, `T/stream.py:336-362`) | 3 s; max 3 files warming (`service.py:273`) | plugin; answers at once | nothing |
| 2 | `_tested_rows:1575` | RPC `find_status` (local) | 5 s | plugin | nothing |
| 3 | `_play_chain.open_row:1813` -> `rpc.stream_url` (`T/rpc.py:82-89`) | **none**: reads `port.json`, HMAC | - | plugin | nothing |
| 4 | `range_check:1772` | skipped for 127.0.0.1 | - | - | - |
| 5 | `setResolvedUrl:1857`, `_perf('resolved')` | - | - | - | Kodi opens player |
| 6 | Kodi GET `/stream/...` -> `App.file_info` (`T/stream.py:499`) | TG `file_info` only if not kept (kept 30 min after warm, `service.py:297`) | 30 s (`service.py:271`) | server thread per connection | black / spinner |
| 7 | start gate `stream.py:521-537` | waits chunk 0 | **4 s** then HTTP 503 (`start_fail_s :700`), first read of a file only; `?wait=1` would disable it but **no code emits it** (grep: only `stream.py:520,528`) | server thread | 503 -> Kodi error |
| 8 | staged read `:558-564`, read-ahead `readahead` (setting default 6), `parallel` 4 | TG `upload.getFile` 1 MiB chunks (`T/tgclient.py:18`), flood gate (`:1053`) | chunk timeout 30 s, 3 retries (`stream.py:158`, `:692`) | server thread | `first_byte` logged `:627-632` |
| 9 | `_StartWatch.onAVStarted:1746` | - | plugin stays up to `START_WAIT` 12 s (`:1762`, `:1862`) | plugin (only if chain > 1) | picture; `av_started` |

### 2.2 Real-Debrid (three shapes of an RD row)

All through RPC `rd_resolve` (`T/service.py:811-813`): plugin timeout `RD_PLAY_TIMEOUT` 10 s, engine-start wait 4 s
(`router.py:1760-1761`, `:2057`); viewer sees a `DialogProgressBG` "Real-Debrid" (`:2053`). Resolved url kept 5 min in memory
(`realdebrid.py:657`), dropped on `rd_forget` (`router.py:1883`).

| Shape | # | file:line | Network (serial) | Timeout / retry |
|---|---|---|---|---|
| **Key mode** (Torrentio `[RD+]` url, default: `rd_torrentio_key` true, settings.xml:37) | 1 | `realdebrid._resolve:736-741` | GET Torrentio `/resolve` url, no redirect follow (Torrentio does add/select/unrestrict server-side *(inference)*) | `self.timeout` **12 s** (`:131`) - longer than the plugin's 10 s RPC limit |
| | 2 | `:750-755` `_tiny` | HEAD on the target only when promised size > 200 MB | 1.5 s at a debrid host, 4 s elsewhere |
| | 3 | `router.range_check:1766` | GET `Range: bytes=0-1` on the CDN url (only when chain > 1) | 2 s; slow = kept |
| **Hash mode** (no key sent, or StremThru-confirmed rows `realdebrid.py:311`, or a torrent row routed to RD `router.py:1935`) | 1 | `:776` | POST `/torrents/addMagnet` | 5 s per call (`API_S :658`, `:181`) |
| | 2 | `:781-787` | GET `/torrents/info` , polled 0.15/0.15/0.2/0.3/0.5 s (`POLL :660`) | <= 4 s of `magnet_conversion` |
| | 3 | `:796` | POST `/torrents/selectFiles` **one file** (`idx`, else `_pick :560`) | 5 s |
| | 4 | `:800-811` | GET `/torrents/info` poll | `wait` 8 s; `queued/downloading` > 1.5 s = "not cached" (`NOT_CACHED_S :659`) |
| | 5 | `:803` -> `unrestrict :571` | POST `/unrestrict/link` | 5 s |
| | 6 | `range_check` | as above | 2 s |
| **Cloud** (`rd.torrent` id) | 1-2 | `:765-773` | GET `/torrents/info`, POST `/unrestrict/link` | 5 s each |

Worst case of hash mode by its own limits: 5 + 4 + 5 + 8 + 5 s of service work, but the plugin gives up at 10 s
(`rpc.call` raises `timeout`, `T/rpc.py:59-62`) while the service thread keeps going.

Token refresh: **reactive** - only after an HTTP 401 (`realdebrid.py:185`), then POST `/oauth/v2/token` with the 12 s timeout
(`:154-156`) and the call is repeated: one press per token lifetime pays 2 extra round trips.
Rate limit in the play path: none. A 429 becomes a generic `RDError('rd torrents: ...')` (`:204-206`), `dead_for` returns 0
(`:642-653`), the chain walks to the next RD row and calls RD again. Only the background pre-check backs off (429 / code 34 -> 300 s,
`:514-516`; 12 adds/min, 1 s gap `:396`).
Orphans: a failed hash-mode resolve deletes its torrent (`:812-817`); a **successful** one leaves the torrent in the account
and nothing records its id (no counterpart of web `rdv_added`). A plugin-side timeout does not cancel the service thread.
Dead memory: refused 30 d, gone 6 h, placeholder 3 d, on disk (`:582`, `:601`); pre-check verdicts in memory (`PRE_TTL :397`).

### 2.3 Torrent / magnet (`backend == 'torrent'`, rows only from the owner's Stremio servers / My sources: `T/torrent.py:2-7`)

| # | file:line | Network | Timeout | Viewer sees |
|---|---|---|---|---|
| 1 | `router._torrent_route:1929-1938` | RD hash-mode sequence of 2.2 first when RD is connected | 10 s RPC | "Real-Debrid" BG bar |
| 2 | `_torrent_open:1941-1957` | - | modal yes/no for P2P enable + IP notice (first time) | 2 dialogs |
| 3 | `torengine.detect:302-335` | `GET /status` (Torrest) or `/echo` (TorrServer) | 2 s each, order torrest -> torrserver -> elementum | - |
| 4 | `torengine.cleanup`, `eng.apply:202/268` | settings GET + POST | 3 s + 3 s, **before** open | - |
| 5a | `Torrest.open:183-194` | POST `/add/magnet`; if no known idx: poll `/files` every 0.5 s | 5 s; metadata `META_S` 10 s (`T/torrent.py:26`) | nothing (no dialog) |
| 5b | `TorrServer.open:255-260` | none (url built) | - | - |
| 5c | `Elementum.open:292` | `plugin://plugin.video.elementum/play?uri=` hand-off | - | Elementum's own UI |
| 6 | `range_check` | http engines on 127.0.0.1 are skipped; a remote TorrServer gets the 2 s check | 2 s | - |
| 7 | `setResolvedUrl` -> Kodi reads `/torrents/<h>/files/<i>/serve` or `/stream/..&play` | swarm | Kodi's own | buffering |

Engine: **external only** (Torrest add-on, a TorrServer url, Elementum). **No piece prioritisation exists in TeleNova code** - no
deadline / priority / preload call anywhere in `T/torengine.py`; the serve url is handed over and buffering is whatever the
engine does. List-time check: at most 3 swarms, one at a time, 15 s total (`T/torrent.py:25-27`, `torengine.check_rows:338`), and
the check **removes** the torrent afterwards (`:179-181`), so the press re-adds it and re-fetches metadata from zero.

### 2.4 Stremio add-ons / servers (http url rows, `backend == 'stremio'`)

Search: `StremioServers.streams` (`T/backends.py:228`). Test: 1 MiB GET per row at list time (`sources.py:1631`). Press:
`open_row` returns the url as is (`router.py:1813`), `range_check` 2 s, `setResolvedUrl`. No placeholder / tiny-file check on
this path in Kodi (`placeholder_why` is only called from `realdebrid._resolve`, `:744`, `:753`, `:759`).

### 2.5 My sources (`N/mysources.py`)

`stremio` type is written into the engine's `stremio_servers` setting (facade, `:25`, `:1107`) -> identical to 2.4.
Other types are searched only in hub search: `mysources.search:1194` (per-source threads, 10 s join `:1220`, device index),
rows go into `run_search` (`N/providers.py:310-312`). Press: `PlayMedia(it['file'])` (`providers.py:911`) - Kodi opens the address
itself: no test, no chain, no `[TN-PERF]` after `picked`.

### 2.6 Hub rows and direct links

`router.hub:2176`: `q=` with SxxExx uses the reduced search (`fast`: search 5 s, probe 4 s, 6 probes, no AI/bots, `:2185-2187`,
deadline 10.5 s `:2210`); a tmdb request without `fast` waits up to 75 s. Nova side: `run_search` gives every provider
`per_timeout` 12 s (`providers.py:291`), 5 interpreter slots (`:295`); TG rows are plain `http://127.0.0.1` items (Kodi plays
them directly), RD rows are `mode=playrd&job=` (`router.py:2237`). `playurl` (`:861`) = `setResolvedUrl` with no check.

### 2.7 After the first frame (nova service, never blocks the start)

| Topic | Code | Behaviour |
|---|---|---|
| Subtitles | `service.py:1147` -> `Flow._run:483` | Thread; waits for a steady track list (<= 16 x 0.5 s, `:526-537`), reads embedded tracks, then All_Subs / AI. Subtitles are switched **off** at every start (`:1176`, again at +1 s / +2 s `:1214`). The AI pre-roll may pause the picture after start (`:264`). |
| Resume | `service.py:1198-1200` | Kodi's own resume; setting `resume_same` (2 = seek to 0). No engine-side resume point; `play_item` passes tmdb id + S/E so Kodi's bookmark has a title (`providers.py:846-858`). |
| Next episode | `N/player_menus.py:570-586` | Manual button: `PlayerControl(Next)` or `RunPlugin(?a=play ... e+1)` = the **whole search + picker again**; no pre-resolve, no auto-advance. |
| Failover on error | `router._play_chain:1861-1895` | Only while the P2 / playrd plugin is still alive: watches `onPlayBackError` for 12 s, then `watch.play(next)`. Mid-film failure: nothing. |

## 3. Why Telegram starts fastest (from code)

1. **Resolve costs no network**: `rpc.stream_url` is a file read + HMAC (`T/rpc.py:82-89`); RD needs 1-5 serial HTTPS calls.
2. **Bytes are fetched before the press**: chunk 0 of the 2 best tested rows at the end of the link test (`sources.py:1875-1893`),
   chunk 0 + tail of the first row when the picker opens and of the pressed row (`router.py:1664`, `:1732`).
3. **The link test already read 128 KiB of the same file** over the same warm MTProto connection (`sources.py:1633`).
4. **`file_info` is kept 30 min** by the warm call (`service.py:297`), so the player's GET does no lookup.
5. **No 2 s `range_check`** for local addresses (`router.py:1772`); remote RD / add-on urls pay it when a next link exists.
6. **Staged first read** (one chunk alone, then read-ahead, `stream.py:555-560`) and the tail fetched for MP4 `moov` / MKV cues.
7. Fails fast: 4 s start gate -> next link (`stream.py:521-537`), where RD may sit for the 10 s RPC limit.
RD / torrent have none of 2-4: RD rows are never touched before the press except the top-3 pre-check, which deliberately
deletes what it added and keeps only a verdict, not a url (`realdebrid.py:388-398`, `:547-555`).

## 4. Bottlenecks and failure paths (ranked, analysis)

| Rank | Issue | Evidence | Effect |
|---|---|---|---|
| B1 | RD resolve happens only **after** the press, serially (5 calls hash mode; Torrentio hop key mode) + 2 s range check | `realdebrid.py:774-811`, `router.py:1817-1820` | The whole RD latency is inside press->frame; nothing resolved ahead for the top row |
| B2 | Key-mode Torrentio GET has 12 s timeout vs 10 s plugin limit; service thread not cancelled | `realdebrid.py:131`, `:738`; `router.py:1760` | A slow Torrentio = 10 s wait, then next link; orphan work continues |
| B3 | **Nova tile path (P1) loses warm-up and failover**: `telegram_cancel()` on pick sets `job.cancel` (`providers.py:900`, `:708-718`) -> `_warm_top` skipped (`sources.py:1773`), list not cached (`:1235`); hub warms only tested lists (`router.py:2234`); TG rows are played with `Player().play` (`providers.py:862`), no chain; nova `onPlayBackError` handles only `pvr://` | cited | The main entry point is the slowest and has no next-link for Telegram; a 4 s 503 ends in Kodi's error |
| B4 | `playrd` from P1/P3 needs the finished job list (`router._job_rows:2063-2071` returns `[]` unless `done`); P1 cancels the job at the press | `router.py:2088-2091` | RD failover is a race *(inference)*: chain of 1 when the job is not done yet |
| B5 | Extra interpreter starts: P1 lists through `Files.GetDirectory` (1 interpreter), RD press = `PlayMedia(plugin://...playrd)` (another) | `providers.py:270`, `:911` | Fixed cost per press on weak boxes (not measured) |
| B6 | Search front half is serial in places: aliases wait <= 3 s, `_older`, `_deep`, AI verify 6 s, Wizdom 1.5 s, all before `job.partial` | `sources.py:1029-1037`, `:1074-1081`, `:1145`, `:1193` | RD / add-on rows that arrived in 1 s wait for Telegram's stages before the picker opens |
| B7 | Torrent rows hold `done` up to 17 s; P2P check removes the torrent it just added | `sources.py:1789`; `torengine.py:179-181` | Tested list late; metadata fetched twice |
| B8 | Torrent open: engine `apply` (2 calls, 3 s each) + `cleanup` before `open`; no piece priority; Torrest metadata wait 10 s with no dialog | `router.py:1968-1974`; `torengine.py:183-194` | Silent wait, slow first frame |
| B9 | RD token refresh reactive (401) with 12 s timeout | `realdebrid.py:149-164`, `:185` | Periodic slow press |
| B10 | No 429 handling in play path; chain repeats RD calls on up to 5 rows | `realdebrid.py:204-206`, `:642-653` | Can deepen a rate limit |
| B11 | Successful hash-mode resolves accumulate torrents in the RD account; nothing tracks them | `realdebrid.py:802-803`, `:812-817` | Account clutter / active-slot limits *(inference)* |
| B12 | Add-on url rows are tested with a 1 MiB GET each at list time, up to 40 rows | `sources.py:1616`, `:1631` | Line contention with the row being started |
| B13 | Stream start gate cannot be turned off for a single link (`wait=1` never sent) | `stream.py:528`, grep | A lone Telegram link slower than 4 s fails instead of waiting |
| B14 | Mid-film failure and next episode have no automatic path | `router.py:1861-1876`; `player_menus.py:570` | Stall = stop; next episode = full search |
| B15 | `av_started` is logged only when a watcher exists (chain > 1 and not last) | `router.py:1845-1859` | Timing data missing for most presses |

Failure paths (what the viewer gets): RD refuses / not cached / placeholder -> toast "link n of m" and next row
(`router.py:1823-1826`); all failed -> toast + `setResolvedUrl(False)` (`:1840-1842`); P2P refused by viewer -> press ends
(`:1837-1839`); engine starting -> 4 s then next link (`:1761`); engine down -> `service_down` after 3 tries with 1 s + 2 s sleeps
(`rpc.py:63-65`); TG 503 at 4 s -> Kodi error -> chain (P2 only).

## 5. Web vs Kodi resolver differences (input for the shared resolver layer)

| Area | Web | Kodi | 
|---|---|---|
| RD resolver | `W/rdv.js` engine: account index first (already-downloaded torrent -> info + unrestrict, `:221-235`), then add (`:240`) | No account-index shortcut at play: always add-magnet in hash mode (`realdebrid.py:776`); `rd_owned` is only a list tag (`:353`) |
| RD click budget | 6 s first link, 8 s chained (`W/sources.js:2025`, `:1948`), abort + 1.5 s settle + delete (`rdv.js:23`, `:388-405`) | 10 s RPC, service not aborted (`router.py:1760`) |
| RD per-call timeout | 6 s (`W/rd.js:165`) | 5 s (`realdebrid.py:658`), Torrentio hop 12 s |
| RD poll | 150 ms, cap 1.5 s per phase (`rdv.js:23`, `:250`, `:260`) | 0.15-0.5 s, 4 s conversion, 1.5 s not-cached, 8 s total (`realdebrid.py:659-660`, `:782`, `:798`) |
| File selection | `rdv`: selects **all video files**, then `linkFor(info, fileIdx)` (`rdv.js:252-254`, `:266`); `rd.js` pick: by file name, then `fileIdx+1`, then biggest (`:34-42`) | selects **one** file: `idx`, else SxxExx regex, else biggest; then `links[0]` (`realdebrid.py:560-569`, `:789-803`) |
| Pack without episode match | P2P: `pack` rejection when > 1 video and no match (`W/torrent.js:80`) | P2P: `pack` when no match at all (`T/torrent.py:171-172`); RD: silently falls to the biggest video (`realdebrid.py:569`) |
| Size tolerance (P2P) | 3 % always (`torrent.js:95`) | 3 % exact, 25 % for a caption size, skipped for packs (`T/torrent.py:28-29`, `:193-196`) |
| Token refresh | proactive, 5 min before expiry (`rd.js:171-173`) | reactive on 401 (`realdebrid.py:185`) |
| Rate limit | code 34 / 429 -> `rate` verdict, `busyUntil`; pre-check 30/min (`rdv.js:21`, `:62`, `:236`) | play path none; pre-check 12/min, 300 s stop (`realdebrid.py:396`, `:514`) |
| Orphans | every add recorded in `rdv_added`, deleted unless kept, `sweep()` retries (`rdv.js:143`, `:201-213`, `:496`) | only failures deleted; no ledger |
| Torrent -> RD route | a chained torrent row never goes through RD (would start a download, `sources.js:1942`, `linkChain.warm :994-996`); a pressed one may wait up to 600 s with a progress sheet (`:2058`) | pressed torrent row: RD first, 1.5 s not-cached cut, then P2P (`router.py:1929-1938`); chain enters only P2P-verified rows (`nextlink.py:32`) |
| P2P engines | browser engine / TorrServer (`W/torrent.js:157`), 3 swarms **in parallel** (`:118`) | Torrest / TorrServer / Elementum, 3 swarms **one at a time** (`torengine.py:348-354`) |
| Ranking | one list by `verRank, safeOf, probeRank, sick, fitOf, rec.pct` (`sources.js:198`); `STATUS_RANK` tg = cached = 0 (`:124`); 0-100 score `recOf :139` | fixed group order TG -> RD -> rest, score inside (`sources.py:2232`, `:2335`); `T/recommend.py:161` |
| only-good rules | `judge :763`: requested title words removed before junk match, `cam`, `offtopic`, `duration`, device, link memory, `p2p_*`; richer junk words | `quality_reasons :242`: junk / seeds / year / episode / pack / needrd / notcached; title names **not** removed first; cam handled separately by score (`sources.py:1184`) |
| Source deadlines | per group soft/hard: TG 15/60 s, RD 8/25, add-ons 8/25 (`sources.js:692`); list is progressive per source | one `search_timeout` 12 s for all; list appears once, after every stage (B6) |
| Pre-play check | none blocking: `startPre` runs beside the start (2-byte or 128 KB, `sources.js:2104-2119`) | blocking 2 s `range_check` before `setResolvedUrl` |
| Placeholder / tiny video | every add-on url (`preflight`, `judge` on duration, `playedWhy`) | RD-resolve path only |
| Failover | in-player `linkChain` (5), next 2 links resolved ahead 1.5 s after the click (`:1963`), stall nudge 8 s / reload 25 s (`W/player.js:241`), works mid-film from the same position | 5 links, only at start, only on `onPlayBackError` within 12 s, P2 / playrd only |
| Memory | link test 6 h / 20 min (`sources.js:630`); link memory bad 1 d, placeholder 3 d, good 7 d (`:883`); `rdv` TTLs incl. resolved url 20 min (`rdv.js:15`); RD dead 6 h | link test 6 h / 20 min (same); RD dead 30 d / 6 h / 3 d; resolved url 5 min in RAM; **no "known good" memory**, no source-health score |
| Next episode / resume | `nextEpisode :1306` + `player_autonext` (`player.js:2256`); own resume store `player_resume` (`sources.js:1582`) | manual, full re-search; Kodi bookmarks |
| Shared already | reason strings, `nextlink.key` = web `rowKey`, P2P states, CHAIN 5, `placeholder_why` rules, `[RD+]` handling | |

## 6. Timing logs today and what a press-to-first-frame timer needs

Existing: `[TN-PERF] stage=<name> ms=<since click>` in kodi.log, t0 in a Home-window property so both add-ons and the service
share it (`T/tnperf.py:19-24`, identical file in nova per `src/qa/t_nova675.py:358`). Stages: `click` (`router.py:1624`, `:2086`,
`:2118`; `providers.py:788`), `list_partial` / `list_full`, `picked`, `resolved`, `first_byte` (TG stream only, `stream.py:627-632`),
`av_started` (`router.py:1748`). Also: `hub search <id>: n items in x s` (`providers.py:322`), `search: .. in x s` (`sources.py:1071`),
`probe: .. in x s` (`:1819`), per-connection stream summary (`stream.py:678`).

Gaps for a real timer:
1. `click` is re-marked by each layer (nova, then `playrd`), so t0 moves; the list-wait and the press are one record. Needs two
   anchors: `open` (tile) and `press` (row).
2. `av_started` missing for single-link plays, last-link plays, `playtg`, hub rows, nova `play_item`, My sources (B15). The nova
   service `Player.onAVStarted` (`service.py:1120`) is the one place that sees every start - mark it there.
3. No `first_byte` for RD / add-on / torrent urls (Kodi reads them itself); `av_started` is the only end mark there.
4. No per-step RD marks (add / select / ready / unrestrict), no `range_check` mark, no engine mark for torrents, no outcome
   (`error`, `switch n`) and no route label (tg / rd-key / rd-hash / p2p) - the web timer has these (`W/perf.js:14`).
5. First rendered frame is not observable from Python; `onAVStarted` is the closest event *(inference)*.
6. Lines live only in kodi.log: no ring buffer / summary like web `TNPerf` (`perf.js:13`).

## 7. What the shared resolver layer must unify (derived from 4 and 5)

One spec for: file selection in packs (web selects all videos + index; Kodi one file), RD budgets (6 / 8 s vs 10 s), the
account-index shortcut, proactive token refresh, rate-limit state, the add ledger + sweep, link memory ("known good"), the
ranking function, `judge` rules, and resolve-ahead of the next links. Kodi-specific work: give P1 the chain + warm-up (B3/B4),
resolve the top RD row before the press, stop cancelling the job at pick, move the end mark to the nova service.
