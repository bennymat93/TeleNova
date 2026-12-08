# V10 phase 3 - which other sources can improve themselves automatically (like the Telegram scout)

Owner's question: "besides Telegram, which sources can be found, checked and improved automatically and continuously?"
Status: research + proposal only. No code was changed. Written 2026-12-08.

Marks used on every claim:
- **[code]** read in the code. Line numbers are from branch `v10` (`git show v10:<path>`), because this worktree was
  cut from `gh-pages`; the files named here differ between the two only where noted.
- **[docs: URL]** read in a current web page on 2026-12-08.
- **[assumption]** my judgement, not checked.

Pages I could NOT read usefully: the OpenSubtitles REST docs (stoplight.io pages render empty to a fetcher, so the
quota numbers below come from forum posts and are marked as such); the StremThru GitHub README (gave no endpoint
detail; the docs site did); `github.com/Viren070/stremio-addons-config-generator` (404); the second half of
`api.strem.io/addonscollection.json` (read the first 100 kB only).

---

## 0. The rule this proposal must respect (read first)

Two standing design decisions already in the code limit what "automatic discovery" may do:

- `web/torrent.js:2-3` **[code]**: "The app adds NO torrent source or indexer: this file only decides what to do with
  infoHash / magnet rows that the owner's Stremio add-ons and My sources entries already return." (design 4יב)
- `web/mysources.js:5` **[code]**: "Boundaries: nothing is bundled or suggested, no indexers".

So for every kind below I separate:
1. **Health + ranking of what the owner already has** - fully inside the rules, can be 100 % automatic.
2. **Refreshing free public lists the app already uses** (iptv-org, radio-browser, epgshare01, tracker lists) - inside
   the rules (they are already bundled), can be automatic.
3. **Discovering NEW sources of a kind** (new Stremio add-ons, new indexers) - this breaks 4יב / mysources:5 unless the
   owner changes that decision. It is listed as **owner decision O-1**, not as work.

The Telegram scout is a special case the owner asked for in words (auto-join channels/groups/bots he is not in, after a
quality check). Nothing here widens that permission to other kinds.

Never automatic for any kind **[assumption, follows CLAUDE.md safety rules]**: creating an account, logging in,
entering a key or password, paying, accepting terms, pressing "configure" on an add-on that needs configuration,
adding a magnet to the owner's Real-Debrid account in the background (already a rule: `web/rdv.js` "background verify
reads the account list only and never adds a magnet", docs/PROGRESS.md 7.0.2 entry **[code]**).

---

## 1. Step 1 - every kind of source today and how its list is kept

| # | Kind | Where (web / Kodi) | How the list is kept today |
|---|------|--------------------|----------------------------|
| 1 | Telegram files (search in chats, channels, groups) | `web/tgsearch.js`, `web/telegram.js`; Kodi `telescope/.../tgclient.py`, `tgbots.py` | Owner's own dialogs (main list + archive, `tgsearch.js:114` `allDialogs`, used at `:698`). Hand-joined. Scout = this V10 track. **[code]** |
| 2 | Telegram bots | `web/tgsearch.js:639-692` (`bots.auto`), Kodi `tgbots.py:465` `with_videos` | **Half automatic**: with `tgsearch_bots_auto` on, bot chats that already hold a video are asked, list cached one day (`tg_bots_auto`, `tgsearch.js:672-689`), max 30 bots checked. Per-bot stats `{asked, hits, files, last, error}` (`bots.note`, `tgsearch.js:659-668`). Owner marks on/off by hand (`bots.mark`). **[code]** |
| 3 | Stremio add-on servers (the owner's manifest URLs) | `web/sources.js:1212-1244` (`ADDON_CAP = 40`, `addons()`, `addonRowsFor`), settings form `sources.js:2890-2914`; Kodi `telescope/.../backends.py:171` `StremioServers` | **By hand**: owner pastes a manifest URL. No health record; each search asks every add-on with a 25 s cut (`sources.js:1232-1236`), per-source deadlines `DEADLINES.addons = [8000, 25000]` (`sources.js:692`). **[code]** |
| 4 | Torrentio (+ Real-Debrid) | `web/rd.js:169` `TORRENTIO`; Kodi `telescope/.../realdebrid.py:24` | **Fixed** one public instance. **[code]** |
| 5 | Debrid cache check (StremThru) | `web/services.js:21` `ST_DEFAULT`, `services.js:80-88` `stCached` (reads `/v0/store/torz/check`); Kodi `stremthru.py:29` `BASES` (2 instances), `stremthru.py:172` `health()` | **Fixed** list of 2 public instances; Kodi can ask `/v0/health`; no ranking between them. **[code]** |
| 6 | Torrent trackers (added to magnets) | Kodi `telescope/.../realdebrid.py:27` `TRACKERS` (3 fixed UDP trackers); web takes trackers only from the add-on's own `sources` (`web/torrent.js:54` `trackersOf`, `torrent.js:185`, `p2p.js:65`) | **Fixed** (Kodi) / whatever the add-on sent (web). **[code]** |
| 7 | P2P engine (TorrServer / WebTorrent) | `web/torrent.js`, `web/p2p.js`; Kodi `torengine.py` | Owner's own engine URL; per-row swarm check (`checkTop`, `MIN_PEERS = 3`, `torrent.js:21`). **[code]** |
| 8 | Owner's "My sources" (stremio, m3u, xtream, xmltv, tg, radio, direct, dir, rss, json, jellyfin, emby, plex) | `web/mysources.js:13-14` `TYPES`, deep check + `scoreOf` `mysources.js:412-430`; Kodi `nova/.../mysources.py:21`, `score_of :381`, `deep_check :609` | **By hand + checked once**: a deep check (sample, valid/broken, quantity, quality, speed, freshness, duplicates) when added; score never blocks adding. Not re-checked on a schedule (no timer found) **[code; "no timer" = grep found none]**. |
| 9 | Live TV playlists | `web/iptv.js:105-107` (9 iptv-org lists), `iptv.js:658` world by country (`iptv-org.github.io/api/countries.json`), own playlists `iptv_own`; Kodi `nova/.../iptv.py:46-58` `FREE` | **Fixed** free lists (iptv-org rebuilds them) + **by-hand** dead check: "Check streams" button, results kept one day per browser (`iptv.js:298-330` `PROBE_KEY 'iptv_probe'`, `checkAll`). **[code]** |
| 10 | TV guide (EPG) | `web/epg.js:2-4,54` -> `web/data/epg_il.json`, built by `.github/workflows/epg.yml` every 6 h from epgshare01; own XMLTV `epg_own`; Kodi `nova/.../epg.py:16` | **Automatic** refresh of ONE fixed feed. No freshness alarm and no second feed. **[code]** |
| 11 | Radio | `web/radio.js:47-48` 5 fixed radio-browser mirrors, `BASE_Q = {hidebroken, order: clickcount}` (`radio.js:55`); Kodi `nova/.../radio.py:12` | **Fixed** mirror list; station health is radio-browser's own (`hidebroken`). **[code]** |
| 12 | Subtitles | `web/subs.js:4-14` wizdom / opensubs / yify / ktuvit / subsrv / subs_ai, URLs at `subs.js:154,171,215,251`; Kodi `nova/.../player_menus.py:294` wizdom, `telescope/.../opensubs.py:5`; Stremio `stream.subtitles` (`sources.js:79`) | **Fixed** provider list, fixed order. No per-provider stats. **[code]** |
| 13 | Metadata / catalogue | `web/catalog.js:162` Cinemeta, TMDb (`TN.tmdb`); open catalogue `catalog/v1` built by `.github/workflows/catalog.yml` (daily light, weekly full) | **Automatic** already (catalog/v1/README.md). **[code]** |
| 14 | Internet Archive, YouTube, Dailymotion | `web/sources.js:1559-1573` (IA, DM), `sources.js:858-869` (YT) | Public APIs, fixed. Nothing to discover. **[code]** |
| 15 | Helper Worker allow-list | `worker/index.js:13-24` `ALLOW` + env `ALLOW_HOSTS` | **By hand** (deploy). **[code]** |

Existing pieces to build on **[code]**: `linkMemory` (`web/sources.js:884-900`, good 7 d / bad 1 d / placeholder 3 d,
per row key, P2P apart); `scoreOf` weights in `mysources.js:412-430`; `TN.every` (clock.js) and `TN.net` (netsched.js)
schedulers (PROGRESS 7.0.2); the two GitHub Actions jobs (`epg.yml` cron `17 */6 * * *`, shared concurrency group
`pages-data`) that already publish small JSON files next to the app without secrets.

---

## 2. Step 2 - per kind: what can be found, measured and ranked automatically

### 2.1 Stremio add-ons (kind 3)
- **Candidates**: today only the owner's list. Public catalogues exist: Stremio's own
  `https://api.strem.io/addonscollection.json` (array of `{transportUrl, manifest}`, ~58+ entries)
  **[docs: https://api.strem.io/addonscollection.json]** and the community site stremio-addons.net (categories incl.
  Torrents, Debrid, Subtitles, Live TV; no API mentioned) **[docs: https://stremio-addons.net/]**. Using them = owner
  decision O-1.
- **Measured without the owner**: the manifest gives `version`, `resources`, `types`, `idPrefixes`,
  `behaviorHints.configurationRequired`, `p2p`, `adult` **[docs:
  https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/api/responses/manifest.md]** -> a cheap daily check
  "manifest answers, same id, not suddenly configurationRequired". Per search: answer time, HTTP errors, rows returned,
  and - the real quality signal - share of its rows that later **played** (linkMemory good/bad already keyed per row,
  `sources.js:884`) and share hidden as placeholder / dead. Stream fields: `infoHash`, `fileIdx`,
  `behaviorHints.videoSize/filename/notWebReady` **[docs: .../responses/stream.md]**.
- **Re-check**: passive on every search (free); active manifest ping once a day; back-off when failing.
- **Never automatic**: adding/removing an add-on (owner's list), opening `/configure`, anything with a token in the URL
  (the URL itself can hold the viewer's token, `sources.js:11` **[code]** -> store only the hostname + a hash).
- **Risk**: low for ranking. Auto-demoting a slow add-on can hide the only source of a rare title -> demote = "ask it
  later / shorter deadline", never "skip".

### 2.2 Debrid cache as a quality signal (kinds 4, 5)
- RD removed its instant-availability endpoint in Nov 2024; tools moved to their own cache indexes (DMM)
  **[docs, community, unverified: https://store.elfhosted.com/blog/2026/05/12/real-debrid-filtering-may-2026/ ,
  https://github.com/debridmediamanager/awesome-debrid]**. RD also filters some cached files from playback (May 2026,
  same ElfHosted post) -> "cached" is a hint, not proof.
- StremThru `GET /v0/store/torz/check?hash=<≤500 hashes>&sid=` returns per hash `status` in
  `cached | queued | downloading | processing | downloaded | uploading | failed | invalid | unknown`, files only when
  cached **[docs: https://docs.stremthru.13377001.xyz/api/torz]**; store chosen with `X-StremThru-Store-Name`, token in
  `X-StremThru-Store-Authorization` **[docs: https://docs.stremthru.13377001.xyz/api/store]**. The app already parses
  `cached` (`services.js:80-88` **[code]**).
- **Measured**: per StremThru instance - `/v0/health` answer time (Kodi already has `health()`, `stremthru.py:172`
  **[code]**), share of checks answered; per add-on - share of its hashes that are `cached` = strong per-source quality
  signal, computed from data the app already fetches.
- **Re-check**: instance health every 6 h + on failure; cached share passively.
- **Never automatic**: the check needs the owner's debrid token (sent only to that host, as today); never add a magnet
  to the account to "test" it (rdv.js rule).
- **Risk**: public StremThru instances are third-party; sending the token to them is already the owner's choice
  (`stremthru_on`, services.js:15 **[code]**). Ranking between the two fixed instances adds no new exposure.

### 2.3 Torrent trackers (kind 6)
- **Candidates**: ngosang/trackerslist - `trackers_best` (20), `_all` (91), `_all_udp`, `_all_https`, `_all_ws` (3, for
  WebTorrent), updated **daily** by a bot that tests trackers, sorted "by popularity and latency", duplicates by
  domain/IP removed; mirrors on raw.githubusercontent, ngosang.github.io and jsDelivr
  **[docs: https://github.com/ngosang/trackerslist]**.
- **Measured**: the list is pre-measured upstream; locally only "the file is fresh (≤ 3 days) and has ≥ 10 lines".
  The browser cannot test UDP trackers at all **[assumption: browsers have no UDP]** - only `wss` ones matter for
  WebTorrent.
- **Re-check**: daily via the existing Actions pattern -> `web/data/trackers.json`; Kodi reads the same file from the site.
- **Never automatic**: nothing account-related here. Trackers are not indexers -> inside 4יב **[assumption]**.
- **Risk**: low; a bad list only slows peer discovery. Keep the 3 fixed Kodi trackers as fallback.

### 2.4 Live TV playlists (kind 9)
- **Candidates**: iptv-org API `streams.json` with per stream `quality`, `referrer`, `user_agent`, and `labels`
  ("Geo-blocked", "Not 24/7"); also `channels.json`, `feeds.json`, `guides.json`, `blocklist.json`
  **[docs: https://github.com/iptv-org/api]**. The page documents no `status`/"last checked" field -> health must be
  measured by us.
- **Measured**: per stream URL - answers (HTTP 2xx and a playlist that parses), answer time, for HLS a second fetch of
  one media segment (real playability), same URL dead for N days. Today this is a one-day per-browser button
  (`iptv.js:298-330` **[code]**).
- **Where to measure - the real choice** (see 3.2): the browser (sees Israeli geo, slow, per device), a GitHub Actions
  runner (central, but in the US -> Israeli channels look dead **[assumption]**), the owner's Kodi PC (Israeli IP,
  always on, Python, no CORS) - best for IL channels.
- **Re-check**: IL/Hebrew lists every 6 h, others daily; dead streams with back-off.
- **Never automatic**: Xtream / paid lists (they carry user+password, `mysources.js:6` **[code]**); never add
  playlists from unknown sites (piracy + malware risk **[assumption]**); the `PAID_IL` filter (`iptv.js:125`) stays.
- **Risk**: medium - geo false "dead"; mitigate: a stream is demoted only when the device class that plays it failed.

### 2.5 TV guide / EPG (kind 10)
- **Candidates**: epgshare01 per-source XMLTV (`.xml.gz` + `.txt` + `.pdf`; IL file `epg_ripper_IL1` last modified
  07-Dec-2026 23:34) **[docs: https://epgshare01.online/epgshare01/]**; iptv-org/epg is a grabber you run yourself
  (`npm run grab --- --sites=...` -> `guide.xml`), no official prebuilt files **[docs: https://github.com/iptv-org/epg]**;
  iptv-org API `guides.json` maps channel -> site **[docs: https://github.com/iptv-org/api]**.
- **Measured**: freshness (last programme end - now ≥ 48 h), coverage (share of the app's IL channel table with a
  programme now), duplicates; all computable inside `gen_epg.py` at build time.
- **Re-check**: already every 6 h; add a "stale" flag in the JSON and a second feed when stale.
- **Never automatic**: nothing account-bound. **Risk**: low; a second grabber adds Actions minutes and site-scraping
  fragility (M).

### 2.6 Radio (kind 11)
- **Candidates**: radio-browser; server list by DNS of `all.api.radio-browser.info` or SRV `_api._tcp.radio-browser.info`,
  retry the next server on failure, send a "speaking" User-Agent, send `/json/url/<uuid>` "click" per user play
  **[docs: https://api.radio-browser.info/]**; `/json/servers` for clients without DNS **[docs:
  https://de1.api.radio-browser.info/]**.
- **Measured (already by radio-browser)**: `lastcheckok` (majority vote of test servers in several countries),
  `lastcheckoktime`, `ssl_error`, `clickcount` (24 h), `clicktrend`, `votes`, `bitrate`, `codec`, `hls`
  **[docs: https://de1.api.radio-browser.info/]**. We only need to read them: rank by `lastcheckok`, `ssl_error = 0`
  (an https page cannot play http), recent `lastcheckoktime`, then clicks.
- **Re-check**: per list load (already); mirror list weekly instead of the fixed 5 (`radio.js:47` **[code]**).
- **Never automatic**: votes (they are public actions in the owner's name **[assumption]**). Click reporting is
  requested by the API docs but is a data share -> owner decision O-3.
- **Risk**: very low.

### 2.7 Subtitles (kind 12)
- **Candidates**: fixed providers; Stremio add-ons can also return `stream.subtitles` (`sources.js:79` **[code]**).
- **Measured**: per provider - answer time, error rate, "found a Hebrew subtitle" rate, how often the chosen subtitle
  needed a sync fix (subtitle sync exists since 7.0.2, PROGRESS **[code]**), downloads that failed. OpenSubtitles has a
  daily download quota per key/user; public numbers vary (200/day older free tier, reports of 10-20/day)
  **[docs, community, unverified: https://forum.jellyfin.org/t-opensubtitles-limitations ,
  https://community.firecore.com/t/opensubtitles-reducing-limit-from-200-per-day-to-10/52109.md]** -> count our own
  downloads and stop before the quota.
- **Re-check**: passive (every subtitle search). **Never automatic**: ktuvit / OpenSubtitles logins, new keys.
- **Risk**: low. Auto-reorder could move wizdom (Hebrew, best for the owner) down on one bad day -> order by a slow
  EWMA (half-life ~1 week) **[assumption]**.

### 2.8 Metadata (kind 13), IA / YouTube / Dailymotion (kind 14), helper allow-list (kind 15)
Already automatic (catalogue jobs) or nothing to discover. Only an answer-time/error health record helps (to show
"TMDb slow, using Cinemeta"). Not ranked below.

### 2.9 My sources (kind 8)
The deep check exists but runs once. A scheduled light re-check (sample 20 items, not 100) per source per week, with
the same `scoreOf`, turns "score when added" into "score now", and lets the search order the owner's own sources by
it. Tokens stay in `mysrc_tokens` (`mysources.js:6` **[code]**). **Risk**: a re-check of a Jellyfin/Plex source uses
the owner's token against his own server - fine; of an Xtream list it logs in each time -> weekly at most.

---

## 3. Choices compared

### 3.1 Where do the checks run?
| Option | + | - |
|---|---|---|
| A. In each browser, on use (passive) + a light timer when the app is open | No infra; sees the real device/geo/CORS; zero extra requests for passive data | Per device; nothing happens while the app is closed; costs battery on phones |
| B. GitHub Actions cron -> `web/data/*.json` (like `epg.yml`) | Runs when nobody is online; one result for all devices and Kodi; no secrets needed for public lists | US runner IP (geo false-dead for IL TV); public data only (no tokens may go there); Actions minutes |
| C. Owner's Kodi PC service (always on, Israeli IP) | Real geo, no CORS, can test UDP trackers and HLS segments | Only when the PC is on; results must be synced to the web (sync doc) |
| D. Helper Worker cron | Central, fast | Worker stores nothing by design (`worker/index.js:4` **[code]**); would need KV + changes the "logs nothing" promise |

**Choice**: B for public lists (trackers, EPG freshness, iptv-org labels, radio mirrors), A for everything that uses
the owner's own sources or tokens (add-ons, StremThru, subtitles, My sources), C as an optional second opinion for IL
live TV. Not D. **[assumption]**

### 3.2 How is health stored?
| Option | + | - |
|---|---|---|
| A. Each module its own cache (as today: `iptv_probe`, `tg_bots_auto`, bot stats, linkmem) | No shared change | 5 formats, no common UI, each re-invents back-off |
| B. One `src_health` record per source, shared helper (below) | Built once; one "Sources health" screen; same back-off; scout reuses it | One more module; needs a migration of the bot stats |
| C. Reuse the My-sources check record for everything | Score formula exists | Heavy (deep check) and tied to mysrc entries; bundled lists are not mysrc entries |

**Choice**: B, with `scoreOf` from `mysources.js` as the score function (C's good part).

### 3.3 Stremio add-on discovery (owner decision O-1)
| Option | + | - |
|---|---|---|
| A. None (today, 4יב) | Zero legal / safety exposure | Owner keeps adding by hand |
| B. Suggest only: a weekly list of non-torrent, non-adult, not-`configurationRequired` add-ons from `addonscollection.json`, owner taps "add" | Owner stays in control; candidates pre-checked | Changes 4יב ("nothing suggested") |
| C. Auto-add like the Telegram scout | Fully hands-off | Breaks 4יב; torrent add-ons expose the IP (`p2p` hint); terms of some add-ons |

**Recommendation**: A in V10; B after V10 only if the owner says so. C not recommended.

---

## 4. Step 3 - ranked proposal (max 8)

| Rank | Item | Gain | Cost | Risk | V10? |
|---|---|---|---|---|---|
| 1 | **Source-health core** (`web/srchealth.js` + `src/.../srchealth.py` twin, design note §5) used by the Telegram scout first | Every item below plugs in; scout built once | S-M | Low | **V10** (scout needs it anyway) |
| 2 | **Stremio add-on health + order**: passive timing/rows/played share per add-on, daily manifest ping, slow/dead add-ons get a short deadline and go last, "configurationRequired"/manifest-gone flagged to the owner | Faster first link (fewer 25 s waits), better order | S | Low | **V10** |
| 3 | **Debrid-cache share as a per-source signal + StremThru instance pick** (`/v0/health`, fastest of `BASES`) | Sources whose links are really cached rise; dead StremThru instance skipped | S | Low (no new token exposure) | **V10** |
| 4 | **Tracker list refresh**: daily Action -> `web/data/trackers.json` from `trackers_best` (+ `_all_ws` for WebTorrent); Kodi `realdebrid.py` and web magnets use it, the 3 fixed ones as fallback | Faster RD/P2P start for weak swarms | S | Low | V10 (small) |
| 5 | **Radio**: mirrors from `/json/servers` weekly, rank by `lastcheckok`/`ssl_error`/`lastcheckoktime` | Fewer dead/http-only stations on an https page | S | Very low | V10 or 10.x |
| 6 | **Live TV health**: Action reads iptv-org `streams.json` labels + `blocklist.json`, marks "Geo-blocked / Not 24/7"; browser and Kodi PC probes feed the health record (seen-dead only where the same device class failed) | Dead channels last, without the owner pressing "Check" | M | Medium (geo false-dead) | After V10 |
| 7 | **Subtitle provider order by measured hit rate + OpenSubtitles quota guard** | Fewer empty searches, no "quota reached" surprise | S-M | Low | After V10 |
| 8 | **EPG freshness + coverage alarm, second feed when stale** (coverage computed in `gen_epg.py`; second feed = an iptv-org/epg grab of IL sites) | No silent stale guide | M | Low | After V10 |

Not ranked, needs the owner: **O-1** Stremio add-on discovery (3.3); **O-2** a weekly light re-check of My sources
(logs into Xtream lists weekly); **O-3** sending radio-browser click reports (the API asks for it; it shares what the
owner plays, anonymously by station). My-sources re-check would be rank 9.

---

## 5. Shared design note - one "source health" record for every kind

One record per source, any kind. Same shape in web (`TN.kv`/`TN.put` key `src_health`, per device, not synced; a
small summary may ride in the sync document later) and in Kodi (JSON file in the add-on profile).

```js
// key: kind + ':' + id. id = a stable, SECRET-FREE id: Telegram numeric peer id, add-on hostname + 8-hex hash of the
// redacted base, iptv stream URL hash, provider name. Never a full URL that may hold a token, never an invite link.
{
  k: 'addon:torrentio.strem.fun#a1b2c3d4',
  kind: 'tg_chat' | 'tg_bot' | 'addon' | 'stremthru' | 'tracker' | 'iptv' | 'epg' | 'radio_mirror' | 'subs' | 'mysrc',
  name: 'torrentio.strem.fun',          // display only, hostname / public title
  origin: 'owner' | 'bundled' | 'scout',// owner-added is never removed automatically
  state: 'ok' | 'slow' | 'down' | 'quarantine' | 'candidate',
  score: 0..100, conf: 'low' | 'ok',    // score = mysources scoreOf(parts) - one formula
  parts: {validShare, quantity, quality, speed, fresh, unique},
  checked: 1733650000, okAt: 1733650000,// unix seconds
  fails: 0,                             // consecutive; reset on success
  next: 1733736400,                     // next active check = checked + min(7 d, base * 2^fails)
  latMs: 820,                           // EWMA of answer time
  contrib: {asked: 40, rows: 312, played: 9, hidden: 21, cached: 120, lastPlayed: 1733600000},
  why: ['timeout', 'manifest_changed']  // short codes, translated in the UI
}
```

API (both twins, pure core + thin storage, Python 3.8 syntax for the Kodi side):
`get(k)`, `note(k, {ok, ms, rows, played, hidden, cached, why})` (passive, called by searches/players),
`due(kind, now)` -> keys whose `next` passed (the scheduler asks only these), `rank(keys)` -> best first,
`state(k)` -> how the caller treats it (`slow`: short deadline; `down`: ask last / skip active pings until `next`;
`quarantine`: scout-only state for a candidate that failed the quality bar), `forget(k)`.

Rules: a source the owner added is never deleted or hidden by the record - only ordered and given a shorter wait;
`down` needs ≥ 3 consecutive fails over ≥ 24 h; a device-only reason (no CORS, no P2P engine, geo) is never stored as a
fault of the source (the same rule linkMemory already has for P2P, `sources.js:888-891` **[code]**); no record holds a
token, cookie, invite hash or account detail; logs show `name` only.

Tests the implementer should add: back-off math, owner-origin never removed, device reasons ignored, web/Kodi twins
give the same score on shared vectors (like `src/qa/v10/linkcore/vectors`).
