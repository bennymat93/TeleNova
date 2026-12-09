# V10 Phase 0 - 04: WEB link pipeline, search to first frame

Branch `v10` (9.4.9). Source: code reading only (`web/*.js`). **No timing was measured in this pass**: every number
below is a constant read from code (timeout, cap, TTL), never an observed latency. Anything marked *(inference)* is
reasoning from code, not an observed run. Paths are `web/` unless stated.

## 0. Shared spine (all source types)

| # | Step | file:function:line | Network | Timeout / retry | Blocks UI? | User sees |
|---|------|--------------------|---------|-----------------|-----------|-----------|
| S1 | Open links sheet | sources.js:pick:2163 | - | - | no | modal + 5 skeleton rows (2168) |
| S2 | Line speed read | sources.js:measureNet:2134 | speed.cloudflare.com 1 MB then 3 MB (serial) | 4 s each; kept 5 min | no, but auto-play waits for it (`netDone`, 2839) | nothing |
| S3 | Title-only sources start first | sources.js:find:1424-1425 | archive.org search, api.dailymotion.com | soft/hard 6/15 s, 5/12 s (DEADLINES 692) | no | rows as they come |
| S4 | Complete request | sources.js:complete:1248 | TMDb `/{type}/{id}?append=external_ids`; if no imdb: Cinemeta search, title then original, **serial** (1279) | **no timeout on either** | blocks every id-based source (1427 `await`) | "searching" |
| S5 | Fan-out, all at once | sources.js:find:1432-1438 | providers (`tgsearch`, `rd`), each Stremio add-on, My sources, IA, DM, extras | per group soft/hard: tg 15/60 s, rd+addons 8/25 s, default 8/25 s (692-693) | no (progressive `onRows`) | rows appear; "still searching" after soft |
| S6 | Draw / rank / filter | sources.js:arrange:1444, sortRows:215, dedup:232, judge:763, tierOf:812 | - | - | sync on main thread per partial | list, frozen order (563) |
| S7 | Background link tests | sources.js:draw:2750, newTester:2526 (pool of 3), testRow:1688 | TG: part 0 (512 KB); http: `Range 0-131071` | probeUrl 12 s (1656); results kept 6 h ok / 20 min bad | no | per-row badge |
| S8 | RD verdicts | sources.js:rdvKick:2456 -> rdv.js:verify:366, pre:312 | see RD table | see RD table | no | verified / hidden-with-reason |
| S9 | Torrent swarm checks | sources.js:p2pKick:2444 -> p2p.js:kick:129 -> torrent.js:checkTop:101 | TorrServer `/torrents` add+get+drop | 10 s per row, top 3, 3 at once (torrent.js:22) | no | "checking" / verified |
| S10 | Focus dwell 250 ms | sources.js:2431 -> preconnect:2375, prewarm:2383, aiPrefetch:2403 | `<link rel=preconnect>` (max 4 hosts); TG part 0 (max 6 per sheet) | - | no | nothing |
| S11 | **Press** | sources.js:play:1859 | per type, below | | | |
| S12 | Player module | sources.js:2076 `TN.provider('player')` | player.js (precached by sw.js:13) | none | awaited | - |
| S13 | Player DOM | player.js:open:577, perf `open` 683 | - | - | sync | black player + spinner |
| S14 | Engine pick | player.js:startLink:1504, pickEngine:199 | compat: engine script + WASM from cdn.jsdelivr.net (compat.js:106) | compat load 25 s, play 12 s (compat.js:393,411) | no | spinner |
| S15 | `v.src` / hls.js | player.js:start:1362, 1398-1460 | media host | watchdog below | no | spinner, picture covered <= 800 ms while `pre` runs (watchPre:1564) |
| S16 | Start controller | startctl.js:make:80; budget 5000 ms, LAST_SWITCH 3500, 1 scout before 3.5 s / 2 after (33-41, 127) | scout: `Range` <= 128 KB, 3 s (sources.js:scoutRow:1046) | never marks a row bad on timeout | no | status line `pl_st_*`, "heavy"/"stuck" card at 5 s |
| S17 | First frame | player.js:firstFrame:1997 (perf `first_frame`) | - | - | - | picture |
| S18 | Subtitles | player.js:initSubs:2456 (called at 2136, after metadata) -> subs.js | wizdom / OpenSubtitles / YIFY / Ktuvit | 15 s search, 30 s file (subs.js:154-337) | no | subs appear late |
| S19 | AI subs pre-roll (if on) | player.js:2778 `PRE_MS = 90000`, 3021 | AI engine | **holds playback up to 90 s** | yes (by design) | pre-roll card |

Stall / failover (all types): watchdog `watch()` player.js:1596 - no progress before first frame = fail at **20 s**
(Telegram **40 s**) (1609); playing stall: nudge at 8 s, one reload at 25 s, then fail (241, 242-253). hls.js: fatal network
error retried 6 times, 1-16 s backoff (1438-1442). Failover = `switchLink` (1254) -> `links.next` -> `linkChain.next`
(sources.js:1013), max 5 links (`CHAIN_MAX`, 971); the next 2 non-RD rows are pre-resolved 1.5 s after the press
(`chain.warm(2)`, 1963; never RD/torrent rows, 994-996). Resume: `keepAt` (153), seek set right after `v.src` (1397).

## 1. Telegram

| # | Step | file:function:line | Network | Timeout / retry | Blocks? | User sees |
|---|------|--------------------|---------|-----------------|---------|-----------|
| T1 | Search | tgsearch.js:find:793 | IndexedDB cache first (796-797); else MTProto global + pinned chats (pool 3) + bots (pool 3) | bot 14 s (36); group hard 60 s | no | cached rows at once, partial every 400 ms (827) |
| T2 | Engine warm for MKV rows | sources.js:1405-1406 | compat script | - | no | - |
| T3 | Prewarm on focus / auto-test | sources.js:2383, 1688 -> tgplay.js:probe:569 | `getMessages` + part 0 (512 KB, tgplay.js:39) | message 15 s, client 35 s (431-436) | no | badge with Mbit |
| T4 | Head kept | tgplay.js:headPut:523 | - | 6 files, 30 min (59) | - | - |
| T5 | Press | sources.js:play: no RD branch, `startPre` returns null for `r.tg` (2105) | **none** | - | no | player at once |
| T6 | Open stream | player.js:openTg:1663 -> tgplay.js:open:536 | SW ready (4 s cap, 340); message + part 0 **reused** from T4 (544-556) else `tgSource` | whole open 45 s (1686) | no | spinner |
| T7 | Tests silenced | tgplay.js:quietTests:530 (called 538, 542) | - | - | - | - |
| T8 | Engine | player.js:1698-1702: MP4 family -> `<video>` at once; else `directCompat` sniffs part 0 (cached) | - | - | no | - |
| T9 | First range | tgplay.js:read:264: cold start = part 0 alone, then parts 1-3 high priority (285-288) | MTProto `iterDownload` | part 15 s then retry (42, 456) | no | first frame |
| T10 | Stall | watchdog 40 s; Telegram card + Retry with a **new** stream (player.js:1131-1138) | | | | error card with reason |
| T11 | Next episode | tgsearch.js:play `next` -> `nextInChat` (1046) / player.js:goNext:2325 | see B13 | | | |

## 2. Real-Debrid - add-on rows with a url (`[RD+]` Torrentio/Comet style)

| # | Step | file:function:line | Network (in order) | Timeout / retry | Blocks? | User sees |
|---|------|--------------------|--------------------|-----------------|---------|-----------|
| R1 | Search | rd.js:sources:234 | Torrentio `/stream/...json` (key in path, via helper when present) | 25 s (246) | no | rows |
| R2 | Verdicts, top 6 | rdv.js:verify:366 (`noAdd`), accountIndex:185 | `/torrents?limit=500` (1/min), `/torrents/info/{id}` | 6 s per call (rd.js:165); 3 workers | no | verified mark |
| R3 | Pre-check, top **3** per title | rdv.js:pre:312, chainPre:274 | addMagnet -> info -> unrestrict -> **delete**, strictly serial | paced 1 request / s (`PRE_GAP`, 21; pace:130) => >= 4-5 s per row | no | verified mark |
| R4 | Link refresh | sources.js:2472 -> rdv.js:keepFresh:425 | unrestrict | every 5 min, 2 rows | no | - |
| R5 | Press | sources.js:play:2023-2033 `await Rv.resolve(r, {timeout: 6000})` | below | 6 s budget + <= 1.5 s settle (rdv.js:391-405) | **yes: nothing on screen changes** (player opens only at 2076) | sheet still shown |
| R5a | verdict has fresh url (< 20 min) | rdv.js:check:335 | none | - | - | - |
| R5b | verdict ok, url stale | rdv.js:check:347-353 | 1x unrestrict | 6 s | yes | - |
| R5c | in account, no verdict | rdv.js:chain:219-234 | `/torrents` -> info -> unrestrict (serial) | 6 s each | yes | - |
| R5d | not in account | rdv.js:chain:240-271 | addMagnet -> info (poll 150 ms, cap 1.5 s) -> selectFiles -> info -> poll cap 1.5 s -> unrestrict | 6 s each; total capped by R5 | yes | - |
| R5e | budget missed / temp / rate | rdv.js:resolve:409-412 | falls back to the add-on url with the current token | - | - | - |
| R6 | Token refresh | rd.js:fresh:171 (before every call, 187) | OAuth `/token` when < 5 min left | 6 s | yes, in line | - |
| R7 | Check beside start | sources.js:startPre:2104 | preflight `Range 0-1` (6 s, 1717) or probeUrl 128 KB (12 s) **in parallel with `v.src`** | - | no; covers picture <= 800 ms | - |
| R8 | Player | S12-S17; MKV / HEVC / AC3 -> compat engine after sniff (engineNow:1540) | RD download host | watchdog 20 s | no | spinner |
| R9 | Failover | linkChain.resolve: sources.js:1947-1958 `Rv.resolve(x, {timeout: 8000})` + preflight 6 s | as R5 | 8 s + 6 s per candidate, serial | spinner + "link n of m" card | |

## 3. Real-Debrid - hash-mode rows (`status: 'rd'`, no url; rd.js:253) and torrents through RD

| # | Step | file:function:line | Network | Timeout / retry | Blocks? | User sees |
|---|------|--------------------|---------|-----------------|---------|-----------|
| H1 | Press, not verified | sources.js:1865-1868 `TN.confirm` | - | - | **modal, default No** | "Not ready on RD. Start downloading?" |
| H2 | Resolve | sources.js:2050-2058 -> rd.js:resolve:260 | addMagnet -> info -> selectFiles -> info -> poll -> unrestrict, serial | 6 s per call; poll 300 / 600 / 1200 then 3000 ms (rd.js:30-31); `maxWait: 600000` = **10 min** | modal with text + Back | "adding...", "not cached n%" |
| H3 | Player | 2076 | | | | |

The rdv verdict store is **not consulted** on this path: 2023 requires `url`, so a hash row that R3 already verified
(unrestricted url stored, TTL 20 min, rdv.js:15) is re-added from zero at 2058. And R3 deleted the torrent right
after verifying it (`finally { await drop(id) }`, rdv.js:303), so the press cannot find it in the account either.

## 4. Torrent / magnet on this device (P2P)

| # | Step | file:function:line | Network | Timeout / retry | Blocks? | User sees |
|---|------|--------------------|---------|-----------------|---------|-----------|
| P1 | Gate | torrent.js:gate:57 (off / notice / VPN / engine) - default `torrent_p2p: false` (24) | - | - | - | "pending + reason" |
| P2 | Check top 3 | torrent.js:checkTop:101; TorrServer adapter check:166-175 | POST `/torrents` add, then get, then **drop** (173) | 10 s (22); adapter `fetch` has **no timeout of its own** | no | verified + seeds |
| P3 | Press (no RD token only, 2037) | sources.js:2037-2049 -> p2p.js:open:137 | `TN.load('p2p')`; `closeAll()`; `engine.open` builds a url, **no network** (torrent.js:176-179) | - | notice dialog first time (139) | - |
| P4 | Player | `<video src=TorrServer /stream?link=hash&index=n&play>` | TorrServer re-adds the torrent, fetches metadata, finds peers *(inference: check dropped it at P2)* | generic watchdog **20 s** (player.js:1609); `p2pDeadlines` {meta 8 s, firstBytes 15 s} (startctl.js:53) is defined but **not referenced in player.js** (grep) | no | spinner |
| P5 | WebTorrent engine | p2p.js:webTorrentEngine:60 | check works (metadata + 3 s wait, 80-83) | `open()` **always returns `engine_error`** (88) | - | verified row that can never play |
| P6 | With an RD token | torrent rows go to H1-H3 (2050); P2P only inside the failover chain (1943) | | | | |
| P7 | Pasted magnet | rd.js:magnet:299 | rd.resolve, default maxWait 360 s (281) | - | modal | "adding..." |

## 5. Stremio add-ons (direct http / HLS rows)

| # | Step | file:function:line | Network | Timeout / retry | Blocks? | User sees |
|---|------|--------------------|---------|-----------------|---------|-----------|
| A1 | Search | sources.js:addonRows:1220 (ids tried **serially**, 1223) -> addonRowsFor:1230 | `{base}/stream/{type}/{id}.json` per add-on (cap 40, 1212), all add-ons parallel | fetch 25 s (1235); no retry; **no result cache** | no | rows |
| A2 | Parse | sources.js:parseStream:91, norm:1337 | - | - | - | - |
| A3 | Test | S7 (only `cached` / `direct`, never RD-flagged `/resolve`, 2160-2161) | Range 128 KB | 12 s | no | badge |
| A4 | Press | play: no await before the player unless RD-flagged; `startPre` 2104: null if tested < 2 min ago (2107) or HLS | preflight / probe beside start | 6 s / 12 s | no | player at once |
| A5 | Player | startLink 1509: `<video>` at once unless verdict says "no" | media host / hls.js manifest | hls retries 6x manifest, 8x fragment (1417-1418) | no | first frame |
| A6 | Stand-in video | phCheck (1304) on `durationchange`; preBad (1578) -> switchLink | - | - | - | "next link" flash |

## 6. My sources (Plex / Jellyfin / Emby / M3U / own index)

| # | Step | file:function:line | Network | Timeout / retry | Blocks? | User sees |
|---|------|--------------------|---------|-----------------|---------|-----------|
| M1 | Search | sources.js:mysrcRows:1498 -> mysources.js `search` | owner's servers | group default 8 / 25 s | no | rows (max 40, 1509) |
| M2 | Press | row.open -> `play({url: M.playUrl(r)})` (1504): key added only now | none | - | no | player |
| M3 | History / resume | player.js:msKey:562 (awaited at 579 only for such urls) | sealed store read | - | short | - |
| M4 | Magnet rows | 1512-1515 -> info-hash row -> section 3 or 4 | | | | |
| M5 | Player | S12-S17; MKV from Jellyfin -> compat if CORS readable (`bytesOk`, 183) else `<video>` only | | 20 s watchdog | | |

## 7. Internet Archive / YouTube / Dailymotion / direct link

| # | Step | file:function:line | Network | Timeout / retry | Blocks? | User sees |
|---|------|--------------------|---------|-----------------|---------|-----------|
| I1 | IA search | sources.js:iaRows:1524 | `TN.archive` (8 rows) | 6 / 15 s | no | rows |
| I2 | IA press | row.open 1536 -> iaFile:1557 | `archive.org/metadata/{id}` **at press time** | 15 s | **yes, awaited before the player; no feedback** | nothing until it answers; falls back to the iframe page |
| I3 | IA play | play() again with the file url; never tested -> probeUrl 128 KB beside start | archive.org download | 12 s | no | player |
| Y1 | YouTube rows | norm:1344; ytKick:2498 -> ytCheck:842 | YT Data API / helper | 8-10 s | no | "private" reason |
| Y2 | YT / DM press | play:1998-2017: `perfMark('pre' skipped)`, `pl.open({embed})` | none | - | no | player |
| Y3 | Embed ready | embedplay.js:create:605 | official iframe | `readyMs` 15 s, `blockedMs` 2.5 s (58, 629, 645) | no | spinner then embed |
| Y4 | Embed failure | player.js:1142-1147 -> switchLink | | | | next result with reason |
| D1 | DM search | sources.js:dmRows:1571 | api.dailymotion.com | fetch has **no own timeout** (group hard 12 s only stops waiting) | no | rows |
| D2 | DM without player id | unplayable -> note (1883-1884) | - | - | - | one line, nothing opens |
| L1 | Pasted link | hub.js:go:308, linkTarget:124; magnet -> P7 | | | | |

## 8. Why Telegram starts fastest and most reliably today (from code)

1. **Zero network between press and player.** A `tg` row skips the RD branch (needs `url`, sources.js:2023), skips
   `startPre` (2105 returns null) and has no confirm dialog. RD-with-url awaits up to 6 s + 1.5 s (2025, rdv.js:405)
   and hash rows sit in a modal for up to 10 min (2058) *before* the player exists.
2. **The first 512 KB and the message are already in memory.** Focus dwell (250 ms) and the auto-test both call
   `tgplay.probe`, which stores `{src, head}` (tgplay.js:609); `open()` reuses both and seeds part 0 into the stream
   cache (544-556). RD's equivalent warm-up fetches only an API answer (a url), never media bytes; `chain.warm`
   explicitly excludes RD / torrent rows (sources.js:994-996).
3. **One long-lived connection, no per-link handshake** - reads ride the logged-in MTProto client (`TG.client()`,
   tgplay.js:431). RD needs TLS to api.real-debrid.com, maybe the helper Worker, then a new download host; `preconnect`
   covers only the row's *listed* host (2375-2381), which for an RD row is the add-on, not the final CDN *(inference)*.
4. **The row is the file.** A Telegram document id is deterministic: no cached / uncached state, no file picking in a
   pack, no stand-in video, no token rotation, no account limits. RD has all five (rdv.js:54-93 verdict tables).
5. **Same-origin bytes.** `/tgstream/<key>` is served by the service worker, so `bytesOk` is always true
   (player.js:185): sniff and the compat engine always work. An RD / add-on host without CORS gives `cors === false`
   and can never use the engine (206-207) - an MKV there just fails in `<video>`.
6. **Engine known before the press.** MKV / AVI / TS rows warm the compat engine at search time (sources.js:1405);
   `directCompat` goes straight to it (player.js:1648). Other sources learn the container only from the 128 KB probe
   that runs *beside* the start, then switch engine mid-start (`engineNow`, 1540).
7. **It owns its line.** `quietTests()` kills competing tests (tgplay.js:530); a cold start gives part 0 the line alone
   (285). For http sources the probe (128 KB) competes with the `<video>`'s own first request on the same host.
8. **Patient, self-healing reads.** 15 s per part then retry (42), flood waits surfaced, 40 s watchdog instead of 20 s,
   and a Telegram-specific card that retries with a new stream (player.js:1131-1138).
9. **Search is cached** in IndexedDB (tgsearch.js:796); add-on / Torrentio results are fetched again on every `pick()`.

## 9. Bottlenecks, serial waits, missing caches / cancellation, dead ends

| # | Problem | Where | Kind |
|---|---------|-------|------|
| B1 | RD press awaits resolve with **no UI change** (sheet stays, no spinner, no player) up to 7.5 s | sources.js:2025; player opened at 2076 | blocking, no feedback |
| B2 | Hash-mode RD rows ignore the verdict store and the pre-check's stored url; always re-add the magnet | sources.js:2023 vs 2050-2058; rdv.js:15, 303 | missing cache use |
| B3 | Pre-check deletes the verified torrent at once, so the click repeats addMagnet -> info -> select -> info -> unrestrict | rdv.js:303 (chainPre finally), chain:240-271 | pre-compute thrown away |
| B4 | Pre-check is serial at 1 request / s and covers only 3 rows per title | rdv.js:21, 130-141, 312-326 | serial, could be parallel within RD limits |
| B5 | RD chain is 3-6 strictly serial REST calls, each 6 s cap, each preceded by `fresh()` | rdv.js:219-271; rd.js:165, 187 | serial |
| B6 | `rd.resolve` **orphans**: a torrent it adds is deleted only on `closed` (286); on timeout, thrown error, `no_link`, dead status or abort it stays in the account, and it is never recorded in `rdv_added`, so `sweep` cannot clean it | rd.js:267-290; rdv.js:416 | missing cancellation |
| B7 | `rd.resolve` from the sheet gets **no AbortSignal** (`{say, maxWait}` only); closing is noticed only at the next poll (<= 3 s), and a failover `alt()` after an error leaves the RD download running | sources.js:2058, 2064 | missing cancellation |
| B8 | `rd.magnet` (pasted magnet) same: no signal, no cleanup | rd.js:299-309 | missing cancellation |
| B9 | First RD call of a session may pay a failed direct attempt before the helper (`via: 'try'` goes direct until `directFailed` has the host) | rd.js:165; helper.js:106, 120-125 | extra round trip *(inference: depends on RD CORS)* |
| B10 | `complete()` gates all id-based sources on TMDb + up to 2 serial Cinemeta fetches with **no timeout** | sources.js:1254, 1266, 1279-1281, 1427 | serial, unbounded |
| B11 | `addonRows` tries episode ids serially (anime / absolute numbering) | sources.js:1223 | serial |
| B12 | No cache of `find()` results: Back from the player (`back: () => pick(q)`, 2089) and every failover-to-sheet (`pick(q)`, 1970) re-runs the whole fan-out | sources.js:2849 | missing cache |
| B13 | Next episode = `leave()` + `sources.open(n)` = `pick` (2966): closes the player, opens the sheet, full search; plays by itself only if `sources_auto` is on (default **false**, 1205, 2839) and after `netDone`. Nothing of the next episode is resolved ahead; the 30 s-before-end card only shows a button | player.js:2201, 2262-2266, 2325-2330 | no prefetch, likely dead end at the sheet *(inference; not run)* |
| B14 | Probe (128 KB) runs in parallel with `<video>` on the same url: doubles first-byte load on slow lines; for an add-on `/resolve` url it is a second resolve request | sources.js:2112; player.js:1510-1512 | contention *(inference)* |
| B15 | Picture hidden up to 800 ms waiting for `pre` | player.js:1564 | fixed wait |
| B16 | Container learned late: non-Telegram MKV starts in `<video>`, fails or is sniffed, then engine script + WASM from jsDelivr | player.js:1540-1556; compat.js:106, 393 | late engine pick, third-party CDN at play time |
| B17 | P2P: check drops the swarm (173), press starts cold; no P2P-specific deadline wired (startctl `p2pDeadlines` unused); 20 s watchdog | torrent.js:173; player.js:1609 | pre-compute thrown away |
| B18 | WebTorrent rows can be "verified" yet `open()` always fails | p2p.js:88 | failure by construction |
| B19 | TorrServer calls have no timeout (only checkTop's 10 s wrapper stops waiting; `open` / `close` / `setLimits` none) | torrent.js:161, 166-181 | unbounded |
| B20 | IA press awaits `iaFile` (15 s) with no feedback | sources.js:1536-1537, 1561 | blocking, no feedback |
| B21 | `dmRows`, Cinemeta: fetch without own abort timer (the hard deadline stops waiting, not the request) | sources.js:1574, 1281 | leaked requests |
| B22 | Failover candidates resolve serially: RD 8 s + preflight 6 s each; only non-RD rows are pre-warmed | sources.js:1948, 1955; 994 | serial |
| B23 | Before-first-frame failure is declared only at 20 s; start controller stops switching at 3.5 s unless a hard error | player.js:1609; startctl.js:35, 116 | slow failure detection |
| B24 | `TNRdv.warm()` exists and is exported but has no caller (grep) | rdv.js:424, 494 | dead code |
| B25 | Subtitles start only after metadata (`initSubs` at 2136); provider searches 15 s + 30 s | player.js:2136; subs.js | late start, could run at press |
| B26 | AI pre-roll may hold a ready video up to 90 s | player.js:2778 | by design; counts outside the 5 s budget (startctl.js:231) |
| B27 | Failure paths with no fallback: RD `needs_helper` / `no_token` / `rd_expired` end in a text line (2064-2066); `alt` absent when the row is last (1967) -> message only; P2P gate reasons never move on (2043); `unplayable` -> note (1884); player module missing -> `r.open()` or nothing (2077) | sources.js | dead ends |
| B28 | Auto-play waits for `measureNet` (up to ~8 s) | sources.js:2512, 2839 | serial |

## 10. Root causes ranked by expected impact (ANALYSIS - not measured)

1. **RD does its real work after the press, serially, with nothing shown** (B1, B3, B5, B2). Telegram does the
   equivalent work before the press and keeps the bytes. Largest expected gain: keep verified RD items resolved
   (do not delete, or keep the unrestricted url and use it for hash rows too), open the player first, resolve inside it.
2. **Hash-mode / torrent-through-RD path is a separate, older pipeline** (rd.js:resolve) without verdicts, budget,
   signal or cleanup (B2, B6, B7). Expected: slowest starts and the orphaned RD transfers.
3. **Container / engine decided after the start for http sources** (B16, B14, B15) - a second start for every MKV.
4. **Next episode restarts from the sheet** (B13) - breaks continuous watching for every source type.
5. **Slow failure detection and serial failover** (B23, B22): a dead link costs up to 20 s, then 8 + 6 s per candidate.
6. **Search gating and no result cache** (B10, B12, B11): each return to the sheet pays the full fan-out.
7. **P2P cold start + WebTorrent dead end** (B17, B18, B19) - small audience (off by default) but fails every time.
8. **Blocking presses without feedback** (B20, H1 confirm) and unbounded fetches (B21).
9. **Subtitles / AI hold** (B25, B26) - after first frame, but part of "starts smoothly".

## 11. Instrumentation today and what a press-to-first-frame timer needs

Exists:
- `web/perf.js` (`TNPerf`): one record per press, ring of 20 in `pl_perf`, host name only (privacy filter, 19). Stages:
  click, pre, rd, module, open, tg_source, tg_part0, sniff, link_ready, engine_pick, engine_ready, src_set, manifest,
  metadata, first_frame, playing, resume_seek, subs_start, switch, error (15-16). First mark of a stage wins (118).
- Marks placed: sources.js `click` (1649), `pre` (2125 / 2008 / 2075), `p2p` (2048), `rd` (2068), `link_ready` (2079);
  player.js `module` 582, `open` 683, `engine_pick` 1511 / 1531, `src_set` 1397, `manifest` 1450, `first_frame` 1997,
  `switch` 1264, `promote` 1300, `budget` 2051, `budget_miss` 2081, `hedge` 2095; tgplay.js `tg_source` / `tg_part0` (547, 555).
- `startctl.js`: 5 s budget, `netTime()` = first frame minus blocked and pre-roll hold (244), `state()` stage names.
- `faultlog.js` (369 lines, local fault log) - not read in this pass.

Gaps for a trustworthy timer:
1. **RD-with-url resolve is invisible**: `perfMark('rd')` exists only on the hash path (2068). Add `rd_resolve_start` /
   `rd_resolve_end` around 2025 with the branch taken (R5a-R5e) and the count of REST calls.
2. `perfBegin` runs **after** the confirm dialog and the `unplayable` check (1888) - fine for net time, but the record
   does not say a dialog was shown; kind is `rd` only for hash rows (1647), so RD-with-url is filed as `link`.
3. No per-call RD timing (addMagnet / info / selectFiles / unrestrict) and no helper-vs-direct flag.
4. No source-type dimension beyond `kind` + `from` (group): add route = tg / rd-url / rd-hash / p2p / addon / mysrc /
   ia / embed, container, engine finally used, whether head / url was prewarmed, number of links tried.
5. Failover chain: only the first `switch` is kept (first-wins); per-link sub-records are needed.
6. P2P: no metadata / first-byte marks (TorrServer side is opaque; first `progress` event can stand in).
7. Search phase is not timed at all (press on a title -> first row -> first verified row); `find()` has soft / hard
   deadlines but records nothing.
8. Records are device-local, ring of 20, no aggregate (p50 / p95 per route) and no export for the QA matrix.
9. Embed: `first_frame` for an iframe is the embed's "playing" state, not a decoded frame - label it separately.
