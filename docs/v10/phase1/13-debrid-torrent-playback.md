# 13 - Debrid resolver + torrent streaming + web playback (V10 phase 1)

Evidence legend: [F] fetched page this session (URL given); [S] web search snippet only (weaker); [I] inference; [N] not verified - must be measured/checked before relying. Fetch budget was ~16; items marked [N] were not reachable (see section 9).

## 0. Current code baseline (web/rd.js)
- Auth: device flow with `new_credentials=yes` (web/rd.js:201), credentials fetch (rd.js:211), token via `grant_type` GRANT (rd.js:176, 216), expiry `expires_in` default 3600 (rd.js:180, 220). Matches the doc flow [F].
- Torrent path: `addMagnet` (rd.js:268) -> `selectFiles` of ONE best file (rd.js:277) -> on `closed` fire-and-forget `DELETE /torrents/delete` (rd.js:286) -> `unrestrict/link` of `links[0]` (rd.js:290). Dead marks expire after 6 h (rd.js:254).
- No `instantAvailability` call found in the hits listed at rd.js 176-377 (grep pattern included it; zero matches) - good, it is already not used.
- Risk [I]: delete is fire-and-forget at rd.js:286 and only on the `closed` branch; crash/tab-close between addMagnet and delete leaves orphans. V10 needs a persisted "pending ids" journal (section 1.6).

## PART 1 - Debrid

### 1.1 Real-Debrid REST (https://api.real-debrid.com/ [F])
| Topic | Documented fact | V10 decision |
|---|---|---|
| Auth header | `Authorization: Bearer <token>` (or `auth_token` URL param) | Header only; never URL param (leaks in logs). |
| Private token | "Never ever use your private API token for public applications" | Never ship a private token; user-specific device flow only. |
| Open-source flow | Device flow with `new_credentials=yes` -> per-user `client_id`/`client_secret`; public client id exists, scopes unrestrict/torrents/downloads/user, "can have stricter limits than service limits" | Keep current flow; do NOT use the shared client id for polling-heavy work. |
| Polling | poll token endpoint every 5 s until user approves | rd.js uses `max(3, interval)` (rd.js:207) - OK, use `>=5` to be doc-safe. |
| Token life | response has `expires_in` (seconds) and `refresh_token` that "only expires when your application rights are revoked by user" | Store `exp`; refresh at `exp - 120 s`, and once on any error_code 8 (bad token); then retry the call once. Refresh uses the *device* grant type with `code=<refresh_token>` (doc example is odd; the code at rd.js:176 does exactly this and works [I]). |
| Rate limit | 250 requests/min; refused requests return 429 AND still count; brute force -> block of unspecified length | Client budget 200/min (80 %), token-bucket, shared across tabs (BroadcastChannel/Worker). On 429: stop that account for 30 s, exponential backoff 1-2-4-8 s with jitter, max 3 tries. |
| addMagnet | POST `magnet`; optional `host`; 201 with `id`,`uri`; errors 400/401/403(locked or not premium)/503 | Always check 201 and persist `id` immediately. |
| info | GET `/torrents/info/{id}`; statuses: magnet_error, magnet_conversion, waiting_files_selection, queued, downloading, downloaded, error, virus, compressing, uploading, dead; `files[].selected` 0/1; `links`; `seeders` only when downloading/magnet_conversion; `speed` only downloading/compressing/uploading | State machine in 1.3. |
| selectFiles | POST `files` = comma ids or `all`; 204; 202 = already done; 404 bad id | Treat 202 as success. |
| delete | DELETE -> 204; 401/403/404 | Treat 404 as success (idempotent). |
| unrestrict/link | POST `link`; optional `password`, `remote` (0/1 uses remote traffic and lifts dedicated-server/account-sharing protections) | Never set `remote` by default. |
| activeCount | GET returns `nb` and `limit` | Call before any uncached add; refuse if `nb >= limit-1`. |
| Link lifetime | NOT documented; downloads carry `generated` timestamp only | [N] measure; until measured cache unrestricted URL <= 10 min or until first 403/410; cache the *hoster link* (info.links[i]) up to the torrent's presence in account, re-unrestrict on demand. |
| IP / concurrency | only error codes 22 "IP Address not allowed", 21 "Too many active downloads", 23 traffic exhausted, 36 Fair Usage Limit; no documented numbers | Map each to a distinct UI message; don't retry 22/23/36. |

Error codes (all, [F]): -1 internal; 1 missing param; 2 bad param; 3 unknown method; 4 method not allowed; 5 slow down; 6 resource unreachable; 7 not found; 8 bad token; 9 permission denied; 10 2FA needed; 11 2FA pending; 12 invalid login; 13 invalid password; 14 account locked; 15 not activated; 16 unsupported hoster; 17 hoster maintenance; 18 hoster limit; 19 hoster temp unavailable; 20 hoster not for free; 21 too many active downloads; 22 IP not allowed; 23 traffic exhausted; 24 file unavailable; 25 service unavailable; 26 upload too big; 27 upload error; 28 file not allowed; 29 torrent too big; 30 torrent file invalid; 31 action already done; 32 image res error; 33 torrent already active; 34 too many requests; 35 infringing file; 36 fair usage limit; **37 disabled endpoint**.

Classification for the resolver: RETRY = 5, 34, 19, 25, 503, 429 ; RE-AUTH = 8 ; FAIL-FAST-ACCOUNT = 9, 14, 15, 22, 23, 36, 21 ; SKIP-ITEM-TRY-NEXT = 24, 29, 30, 33(reuse existing id), 35, 16-20 ; BENIGN = 31, 202.

### 1.2 instantAvailability - status
- The official docs page does NOT list `/torrents/instantAvailability` at all [F: api.real-debrid.com]; error code 37 "Disabled endpoint" exists [F].
- Community: Nov 22 2024 thread says RD disabled the cache-check API around a DMCA purge of cached content [S: https://axebps-redlib.hf.space/r/Addons4Kodi/comments/1gx5hos/rd_stopped_working_now/lyf1zl3]; DMM keeps its own index as replacement [S: patreon.com/posts/116666686]. Unverified user claim that AllDebrid and Debrid-Link removed theirs too [S] - AllDebrid docs confirm below.
- No RD maintainer statement was retrievable [N]. Decision: treat the endpoint as dead; never call it; no feature flag needed.
- May 2026: RD refuses playback of a large set of already-cached files with "File was removed from debrid service due to copyright infringement" (error_code 35 `infringing_file`); API and subscription still work; ElfHosted drops those results before they reach users [F: https://store.elfhosted.com/blog/2026/05/12/real-debrid-filtering-may-2026/]. => "cached" no longer implies "playable"; resolver must treat 35 as per-item failure and fall to the next candidate.

### 1.3 Cache determination without instantAvailability (RD)
Pattern used by apps [S/I]: add -> info -> if `downloaded` use, else delete. V10 exact sequence:

Cached/uncached probe for ONE candidate (hash H):
1. `GET /torrents` (list, once per session, cached 60 s) - if an entry with same hash exists and `downloaded`, reuse its id (no add; avoids code 33/dupes and saves a call).
2. `POST addMagnet(magnet:?xt=urn:btih:H)` -> id; JOURNAL.write(id, ts).
3. `GET info/id` (poll every 400 ms for first 2 s, then 1 s; max 8 s): 
   - `waiting_files_selection` -> choose file(s) by rules in 1.7 -> `selectFiles` -> poll again (cached torrents flip to `downloaded` within ~1-2 polls [I - measure]).
   - `downloaded` -> go to step 5.
   - `magnet_conversion` / `queued` / `downloading` after 8 s -> UNCACHED.
   - `magnet_error` / `error` / `virus` / `dead` -> FAILED.
4. UNCACHED: default action = DELETE now and report "not cached" (do not leave transfers). Only if the user explicitly chose "download to RD" keep it, then show progress (info.progress/speed/seeders) and journal as `kept`.
5. CACHED: `POST unrestrict/link` with `links[k]` for the chosen file -> URL; keep the torrent id (needed until link used) and delete it after playback ends or after 30 min idle, unless the user "keeps" it.
Orphan guarantees [I]: (a) journal in IndexedDB/Kodi settings written BEFORE the add response is awaited is impossible, so write immediately after; (b) on startup and every 10 min, `GET /torrents` and delete entries that are in journal with status != downloaded and age > 15 min, or `added` by us (`filename` unknown) with `progress<100` and no `kept` flag; (c) `finally` blocks on abort/timeouts call delete with `keepalive:true`; (d) hard cap: if `activeCount.nb >= limit-2`, run cleanup before adding.

### 1.4 Pre-check within rate limit
Budget 250/min => at most ~3 calls per candidate (add, info x1-2, delete) => do not probe more than ~25 candidates/min, and never probe in parallel more than 3. Decision:
- Do NOT pre-probe RD per candidate in result lists. Use a free cache-hint layer first: StremThru/Torrentio-style cached flags (1.6) or provider endpoints (1.5) for other debrids; for RD show "unknown" and probe only the top 3 ranked candidates lazily on focus/press, in order, each timeboxed 8 s.
- On press: probe candidate #1 and #2 concurrently (2x3 calls), cancel loser's add via delete. Typical cost 6 calls.
- Keep local verified cache: `hash -> {cached:true, ts}` for 6 h (positive) / 20 min (negative) (matches rd.js dead TTL 6 h at rd.js:254 for dead; negatives should be shorter because cache fills [I]).

### 1.5 Other debrids (cache-check endpoints that exist)
| Service | Auth | Cache check | Limits | Source |
|---|---|---|---|---|
| AllDebrid | PIN flow: `GET /v4.1/pin/get` (pin, check, expires_in 600) -> poll `POST /v4/pin/check` -> apikey; Bearer header | `magnet/instant` NOT documented any more; only `ready` boolean in `POST /v4/magnet/upload` response and `magnet/status` (status 4 = ready, 0-3 processing, 5-15 errors) | 12 req/s, 600/min, 429 or 503; max 30 active magnets (`MAGNET_TOO_MANY_ACTIVE`); `link/unlock` may return `delayed` id, poll >= every 5 s; unlocked-link lifetime not stated; history links deleted after 3 days | [F] https://docs.alldebrid.com/ |
| Premiumize | OAuth 2 (PKCE default; Device Code for TVs) or API key Bearer; scope `full` | `POST /api/cache/check` `items[]` -> parallel arrays `response` (bool), `filename`, `filesize`; `POST /api/transfer/directdl` gives `content[]` {path,size,link} without storing | no numeric limit documented; error `rate_limit_reached` arrives with HTTP 200 -> check JSON `status` | [F] https://www.premiumize.me/api |
| TorBox | API key | `checkcached` endpoint exists (via community/Comet support) | [N] docs not fetchable (Swagger page rendered empty) | [N] |
| Debrid-Link | OAuth2 | `/seedbox/cached` reported | [N] | [S] |
Decision: the resolver interface = `cacheHint(hashes[]) -> Map<hash,{cached:bool|null}>` implemented natively for Premiumize (batch), TorBox/Debrid-Link ([N] verify), AllDebrid via upload-ready (add = probe, delete after), RD via 1.3.

### 1.6 StremThru / Stremio route
- Comet: GPL-3.0; supports RD, AllDebrid, Premiumize, TorBox, Debrid-Link, Debrider, EasyDebrid, OffCloud, PikPak, "Direct Torrent"; uses a torrent ranking library ("TPR") for sorting; cache method not stated on the page [F https://github.com/g0ldyy/comet]. StremThru docs host was unreachable [N] (docs.stremthru.com DNS failure).
- Stremio add-on protocol [I from general knowledge, [N] not re-fetched]: `GET /stream/{type}/{id}.json` returns `streams[]` with `url` (already debrid-resolved or a resolve redirect), `name` (often contains cached marker), `description`, `behaviorHints.bingeGroup`, `videoSize`, `filename`. Cache state is encoded in the name/description string (e.g. a lightning marker) not a typed field -> parse defensively.
- Decision: support "Stremio add-on" as one optional source type (configurable manifest URL from user, never bundled with a user's debrid token in URL logs); treat its ordering as a hint only; re-rank locally.
- Privacy [I]: Torrentio/Comet-style URLs embed the debrid token in the path; store like a secret, redact in logs.

### 1.7 Season / episode / pack file-matching rules
Derived from RTN's parsed fields (season[], episode[], is_complete, language, resolution, quality, codec, audio, hdr, bitDepth, remux, repack, proper, upscaled) [F https://github.com/dreulavelle/rank-torrent-name, MIT] and current code (rd.js:277 selects one `best.id`).
1. Parse every file path in `info.files` (video ext only: mkv mp4 avi ts m4v webm; ignore sample, trailer, `.nfo`, < 50 MB unless total < 200 MB).
2. Episode: pick file where parsed season == S and episode == E (or absolute number/date for anime/daily); tie-break by (a) bigger size (b) matching preferred resolution; if several episodes map in one file ("S01E01E02"), accept when E in set.
3. Pack (season/complete): select ONLY the matched file (`selectFiles` with that id) so RD caches/loads a single file; fall back to "all" only when no file parses.
4. Movie: largest video file whose parsed year/title passes similarity >= 0.9 (RTN `title_match` default [F]); if none, largest video file.
5. Reject the torrent when parsed season != S for single-season torrents, or when no file matches S/E in a pack (never play "first file").
6. Cache-key for hash+file: `H:fileIdx`.
7. Re-check after `selectFiles`: info.files `selected==1` count must be 1; links length should equal selected count.

### 1.8 Ranking formula (V10 shared resolver)
Open-source references (techniques only):
| Project | Licence | Technique noted |
|---|---|---|
| RTN rank-torrent-name | MIT [F] | per-attribute weights (default 0 except repack 5, proper 4, dubbed 4, subbed 2); `fetch` boolean filter via required/exclude/preferred regexes; `title_match` threshold 0.9; `check_trash`. Safe to port algorithms. |
| Comet | GPL-3.0 [F] | uses ranking lib, multi-debrid. Do not copy code. |
| TorrServer | GPL-3.0 [F] | external engine only (talk over HTTP, no code reuse). |
| PTT / parse-torrent-title, guessit, Umbrella, Fen-light, POV, Seren, a4kScrapers, ResolveURL, Jackett/Prowlarr, Torrentio | [N] licences and sorting code not read this session | Do before implementing: read LICENSE of each; PTT is MIT [I, unverified]; guessit LGPL [I, unverified]; ResolveURL GPL-3.0 [I, unverified]. |

Formula (score = sum; higher better; all weights are starting values to be tuned with measured data [I]):
`score = 1000*playableNow + 400*cached(null=0) + R(res) + Q(src) + C(codec,device) + A(audio,device) + L(lang) + S(seeders) + P(pack/size) - penalties`
- playableNow: device can direct-play container+codecs (section 8 rule). Dominant because a press that needs transcode is worst for the owner's #1 priority "starts immediately".
- cached: verified cached on user's debrid = +400; unknown = 0; verified uncached = -300 (needs download).
- R(res) vs user pref (default 1080p): exact 120; one step lower 90; one step higher 80 (on weak device 40); 4K on device without HEVC/AV1 hw = -200; 720p 60; SD 0; unknown 20.
- Q(src): remux 40 (only if device bitrate OK), bluray 35, webdl 30, webrip 20, hdtv 10, cam/ts/telesync = exclude (fetch=false). Repack +5, proper +4 [RTN defaults F].
- C(codec,device): H.264 +50 (universal), HEVC +50 if device passes MediaCapabilities else -150, AV1 +40 if supported else -150; 10-bit on non-10-bit-capable -80; HDR/DV: HDR10 +20 if display+decoder support else -60 (tone mapping not available in web).
- A(audio): AAC/AC3/EAC3 +20 where device decodes; TrueHD/DTS/DTS-HD/Atmos: +0 on web (not decodable in most browsers: -60), +30 on Kodi passthrough capable.
- L(lang): audio language == UI/preferred +60; subtitles available in preferred +30; dubbed +4 / subbed +2 baseline from RTN; multi-audio +15.
- S(seeders) for uncached: `min(40, 10*log10(1+seeders))`; 0 seeders = exclude for uncached.
- P: size proximity to target bitrate (1080p WEB 4-8 GB/h ok); oversize for weak network (> 0.7 x measured bandwidth) -100; pack-with-matching-episode -0 (neutral), full-series pack for single episode -10.
- Penalties: upscaled -80, `fetch=false` exclude, unknown group -0, hash in dead set (rd.js:254 style) exclude 6 h.
Tie-breaker order: playableNow, cached, resolution fit, seeders, size.

### 1.9 Timeouts and fallback order (resolver)
- Per-call HTTP timeout 8 s (RD) with abort; probe total 8 s (1.3); whole "press -> URL" budget 20 s before showing the next candidate automatically.
- Fallback order: (1) already-resolved local cache of last good URL (HEAD test, 1 request) -> (2) Telegram/own library source if present -> (3) debrid cached candidates by score (try top 2 in parallel, max 3 sequential) -> (4) other debrid services configured -> (5) uncached -> offer "download to debrid" with progress (not auto) -> (6) torrent engine (Part 2) per platform -> error with specific reason (code classification 1.1).
- Unrestricted URL expiry used for caching: 10 min in memory; re-unrestrict on 403/404/410 once; keep `H:fileIdx -> hoster link` up to 24 h ([I]; lifetime undocumented [N], measure by HEAD at 1/6/24 h).
- Playback failure after URL resolved (error 35 / 24 / network) -> mark `H` bad 6 h and auto-advance.

## PART 2 - Torrent streaming and web playback

### 2.1 Streaming mechanics
| Technique | Evidence | Decision |
|---|---|---|
| Time-critical pieces: libtorrent `set_piece_deadline(piece, ms)` - "pieces with a more recent deadline will always be prioritized"; best effort; `alert_when_available` yields read_piece_alert for already-downloaded pieces; `reset_piece_deadline`, `clear_piece_deadlines` | [F https://www.libtorrent.org/reference-Torrent_Handle.html] | Use deadlines for the read window, not pure sequential. |
| Request logic: pieces sorted by deadline; each block to peer with lowest estimated queue time; 10 % slowest peers excluded; stops when top peer queue > 2 s; runs 1/s; 30 s no-payload fallback to peak rate | [F https://www.libtorrent.org/streaming.html] | Deadline spacing: piece i of the window gets deadline `base + i * (pieceSize / targetBitrate)` ms; refresh every 1 s as playhead moves. |
| Sequential vs deadline: sequential keeps queues full but a slow peer can hold piece 0 while fast peers fetch later ones; deadline logic manages queues so urgent pieces get the best slots | [F streaming.html] | Prefer deadline mode; sequential only as fallback in engines without deadlines (e.g. WebTorrent/ simple servers). |
| Piece priority: 8 levels, default 4, priority 0 = skip; priority beats rarity; settable only after metadata | [F Torrent_Handle] | Set selected file's pieces to 4+, others 0 (equivalent of RD selectFiles). |
| First/last pieces (MP4 moov at end, MKV cues/SeekHead) | [I] - not stated on fetched pages; well-known practice; verify in Torrest/TorrServer code [N] | Always request head (first ~2-4 MB) and tail (last ~1-2 MB, or ~1 % of file) with top priority/deadline 0-1 s before the sequential window. |
| Metadata: magnet -> metadata via DHT/trackers/PEX | [N] not fetched | Append a curated tracker list; timeouts: metadata <= 15 s else fail over to debrid. Measure. |

Buffer / read-ahead numbers ([I], starting values to tune by measurement, none measured):
- Start playback when: head+tail present AND contiguous bytes from playhead >= max(8 MB, 15 s x bitrate); resume threshold after stall: 30 s x bitrate.
- Read-ahead window (deadline-set pieces): 30 s (weak box) / 60 s (desktop) / hard cap 150 MB RAM or disk cache; piece size typical 1-16 MB -> at least 4 pieces in window.
- Connection limit: 50-100 peers on boxes (not 200+); upload cap 50 % of measured up-bandwidth to avoid starving ACKs.
- Seek: clear deadlines, re-apply from new offset, again head/tail not needed.

### 2.2 Engine options per platform
| Platform | Option | Maintenance / licence | Fit |
|---|---|---|---|
| Browser | WebTorrent (browser build): only WebRTC peers - "can only download torrents that are explicitly seeded to web peers"; no TCP/uTP; only .mp4/.m4v/.m4a fully supported incl. seeking; MIT | [F webtorrent faq.md] | Share of swarms reachable: no figure published [N]; [I] small. Decision: NOT a primary engine; only for WebRTC-seeded content. |
| Browser | webtorrent-hybrid | Node-only (WebRTC+TCP) [F] | Useful only server-side (Worker can't). |
| Browser | Debrid HTTP URL (route 1) | - | Primary for web. |
| Browser | Self-hosted TorrServer/own server as HTTP engine | see below | Secondary: user supplies LAN/VPS URL; CORS must be enabled. |
| Kodi | Elementum / Torrest (Quasar descendants) / TorrServer addon-style / python libtorrent bindings | licence/maintenance [N] not fetched this session (do before choosing) | Candidates: (a) Elementum, (b) Torrest, (c) TorrServer over HTTP. Rank by: platform builds (Android arm/arm64, Windows, CoreELEC) and no need to ship native code in our add-on. |
| Kodi / Android TV | TorrServer (YouROK): GPL-3.0; active (2,679 commits; GStreamer builds noted); Windows/Linux/macOS/Docker/arm64; Android needs Android toolchain build, guide for Android TV box exists; HTTP API (Swagger at `/swagger/index.html`, `/stream`, `/torrents`); iOS XCFramework min iOS 18 (GPL-3.0 derivative warning) | [F https://github.com/YouROK/TorrServer] | Best external engine: language-agnostic HTTP, Kodi and web both can use; GPL means ship as separate process, talk HTTP, do not link. |
| Android shell | libtorrent4j (wraps libtorrent, deadline API) ; TorrServer binary; debrid route | libtorrent4j licence/maintenance [N] | Decision candidate: debrid first; TorrServer as optional local service; libtorrent4j only if in-process needed. |
| All | Debrid | 1.x | Preferred when user has account: no IP exposure, fastest first byte. |

Recommendation (decision, [I]): Web = debrid only (+ optional user-supplied TorrServer URL). Kodi = debrid first, then TorrServer (HTTP) / Elementum if already installed by user (detect via JSON-RPC `Addons.GetAddons`). Android shell = debrid + TorServer optional. Verification of Elementum/Torrest/libtorrent4j licences and last-release dates is an open item (section 9).

Safety defaults: raw torrent engines expose the user's IP to the swarm; default OFF unless user enables; show a one-line notice; offer "bind to VPN interface" setting only where the engine supports it (TorrServer/libtorrent `outgoing_interfaces`/`listen_interfaces` [I, N]); never silently fall back from debrid to raw torrent.

### 2.3 Web playback compatibility (state as verified/not)
| Item | Finding | Source |
|---|---|---|
| MKV in Chrome/Edge | Native Matroska support not confirmed: Aug 2025 Chromium-discuss request for native MKV demuxer for HEVC Main10 4K HDR; Chrome leniently plays some MKV renamed .webm (old report) | [S https://groups.google.com/a/chromium.org/g/chromium-discuss/c/r9zMg-zTcIA] [N] test `canPlayType('video/x-matroska')` on target browsers; do not rely |
| MKV in Firefox | bug 1988848 "Matroska support for HEVC and other codecs" resolved, fixed in Firefox 145 | [S https://bugzilla.mozilla.org/show_bug.cgi?id=1988848] |
| HEVC in Chrome | enabled by default in M107 for first three APIs on all platforms (MediaRecorder-related Intent to Ship), tied to MP4 signalling `hev1`/`hvc1`; hardware dependent | [S https://groups.google.com/a/chromium.org/g/blink-dev/c/YJ1QijNiHeM] |
| ManagedMediaSource | MSE variant where UA may evict buffer; `startstreaming`/`endstreaming` events; on Safari only active when `disableRemotePlayback=true` or an HLS `<source>` alternative is present; marked experimental / not Baseline | [F https://developer.mozilla.org/en-US/docs/Web/API/ManagedMediaSource] |
| hls.js on iOS 17.1+ via ManagedMediaSource | [N] general knowledge only | verify in hls.js docs |
| MediaCapabilities.decodingInfo reliability vs canPlayType | [N] page not retrievable (404) | measure on each target device |
| AV1, Opus, AC-3/E-AC-3/DTS per browser; Tizen/webOS | [N] not fetched | Build a runtime capability probe (below) instead of a static table |
| mp4box.js / ffmpeg.wasm / libav.js / mpegts.js remux costs | [N] | measure on weakest TV (see 2.5) |

Codec-compat scoring rule usable in ranking (per device, computed at runtime, cached per session):
1. At app start run a probe matrix once: for each of {container mp4, webm, mkv, ts} x {h264, hevc, av1, vp9} x {aac, ac3, eac3, opus, dts, truehd}: `video.canPlayType(mime)` AND `navigator.mediaCapabilities.decodingInfo({type:'file'|'media-source', video:{contentType, width, height, bitrate, framerate}, audio:{...}})` -> keep `supported`, `smooth`, `powerEfficient`.
2. Candidate score contribution C = +50 when container+video+audio all `supported && smooth`; +25 when supported but not `smooth`/powerEfficient=false on a weak device class; -150 when any unsupported but remux-fixable (container only: mkv->fmp4 remux is cheap, so only -30; audio unsupported e.g. DTS/TrueHD with video OK: -60 requires audio transcode, expensive in web); -400 when video codec unsupported (transcode forced).
3. Weak-device class (Tizen/webOS, Android TV box, `navigator.hardwareConcurrency <= 4` or `deviceMemory <= 2`): treat remux as -30 and any wasm transcode as exclude.
4. Never trust `canPlayType` "maybe" alone; require decodingInfo `supported` when API exists; fall back to canPlayType "probably" only.
5. After the first real play, store measured outcome (error / stall / first-frame ms) per (device,container,codec) and override the rule (feedback learning) [I].

### 2.4 Direct file vs HLS, range/CORS
[I; not fetched - verify]: `<video src>` direct needs `Accept-Ranges: bytes`, correct `Content-Type`, and for cross-origin playback with subtitles/canvas `Access-Control-Allow-Origin` plus `Access-Control-Expose-Headers: Content-Range, Content-Length`; debrid hoster URLs are fixed - the web app cannot add CORS headers, so direct `<video>` (no fetch) is the only no-proxy route; fetch-based MSE/remux needs CORS -> goes through worker/ proxy (worker/ exists). Trade-off: direct file = fastest start, seeks by range, no remux; HLS = adaptive, native in Safari, needs packaging server (no packager for debrid links).

### 2.5 Press-to-first-frame techniques (evidence)
| Technique | Evidence level | Decision |
|---|---|---|
| Resolve while user hovers/focuses (speculative resolve top 1 candidate, cancel on blur) | [I] limited by 250 req/min RD limit [F] | On TV focus >= 400 ms resolve #1 only (cost 3 calls); never for lists > 1 focus/s. |
| `<link rel=preconnect>` to hoster host once known (after first unrestrict) | [N] standard web feature, not fetched | Preconnect at unrestrict time, before setting video.src. |
| `preload="auto"`, set `src` immediately, `autoplay` after user gesture | [I] | Use. |
| Head+tail fetch order (moov / cues) via range request | [I] mechanics; no page fetched | For MP4 w/ moov at end: fast-start check by ranged fetch of first 64 KB; if moov missing, ranged tail fetch + feed MSE (remux path); otherwise native. |
| 103 Early Hints / fetchpriority | [N] | Only for static assets on our host (GitHub Pages cannot send 103) -> skip. |
| `requestVideoFrameCallback` to measure first frame | [N] | Use as metric: t(press) -> first rVFC; store p50/p95 per device; fall back to `loadeddata`/`playing`. |
| Media Session API | [N] | Add metadata + actions (play/pause/seek) for remotes/lock screen. |
| Keep RD torrent id of last played item for resume (skip add) | [I] | Yes within 30 min. |
Target numbers are NOT measured here; define budgets (cached RD press -> first frame <= 3 s on desktop, <= 6 s on weak TV) as goals [I] and measure via rVFC.

## 3. Decision summary for V10 shared resolver
1. RD call sequence = 1.3 (list-reuse -> add -> info poll -> selectFiles(single matched file) -> unrestrict -> delete-after). Never call instantAvailability.
2. Journal + sweeper to prevent orphans; `activeCount` guard.
3. Token bucket 200/min, 429 backoff, error-code classification (1.1).
4. Rank per 1.8; device codec term from runtime probe (2.3).
5. Engines: web = debrid (+ optional user TorrServer URL); Kodi = debrid -> TorrServer HTTP -> Elementum; Android = debrid -> TorrServer.
6. Deadline-based piece policy with head/tail first (2.1) wherever an engine supports it.

## 9. Open items / not verified (do before implementation)
- RD: link lifetime, activeCount limit value, numeric concurrent-stream/IP rule (undocumented) - measure on owner's account via sanctioned dev run only; no maintainers' statement about instantAvailability retrieved.
- TorBox and Debrid-Link endpoint docs (Swagger/Postman pages not renderable via fetch).
- StremThru docs host unreachable; Torrentio/MediaFusion not read.
- Licences/ranking code of Umbrella, Fen-light, POV, Seren, a4kScrapers, ResolveURL, PTT, guessit, Jackett/Prowlarr not read (fetch budget).
- Elementum, Torrest, libtorrent4j maintenance/licence; libtorrent python bindings per platform (Android TV boxes).
- Browser matrix (Safari/iOS HEVC, AV1, E-AC-3, Tizen/webOS), MediaCapabilities reliability, mp4box/ffmpeg.wasm CPU costs, `fetchpriority`, rVFC details: only partially verifiable; build the runtime probe and measure.
- WebTorrent share-of-swarms reachable: no published figure.

## Sources fetched
https://api.real-debrid.com/ ; https://store.elfhosted.com/blog/2026/05/12/real-debrid-filtering-may-2026/ ; https://docs.alldebrid.com/ ; https://www.premiumize.me/api ; https://github.com/g0ldyy/comet ; https://github.com/dreulavelle/rank-torrent-name ; https://www.libtorrent.org/streaming.html ; https://www.libtorrent.org/reference-Torrent_Handle.html ; https://github.com/webtorrent/webtorrent/blob/master/docs/faq.md ; https://github.com/YouROK/TorrServer ; https://developer.mozilla.org/en-US/docs/Web/API/ManagedMediaSource. Searches: RD instantAvailability removal; Chrome MKV/HEVC.
