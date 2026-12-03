# TeleNova - QA / upgrade programme: progress

- 2026-12-03: TeleNova 7.0.1 released: Transfer & Sync tool (web transfer.js + Worker /xfer relay with Durable Object + Kodi transfer.py / p256.py; receiver shows a 4-digit code box + QR, sender shows the code + scanner; ECDH P-256 end to end, 6-digit check, Telegram via login token not session copy, merge / replace + undo), Users owner lock (PIN owner + per-profile PIN, PBKDF2, recovery code, acl in the sync document v3, web store.js / users_ui.js, Kodi acl.py / users.py), fast-start controller (web startctl.js + player.js wiring, compat abort, helper via:'media'), Kodi |Referer= fix for AI audio and shorter RD / engine waits, AI panel reason + iPhone Safari top bar fixes. Tests: WEB TESTS OK (t_faststart, t_transfer, t_users_acl, t_cross701), full Python list, all with mocks. Worker: /xfer deployed once by builder T; the second-round worker fixes (/64 limits, global miss budget) are NOT deployed yet. Not done: sources.js chain functions (warm / take / left / scout), TNSubEngine.prefetch, media-range relay and native QR scanners in the apps, Kodi K1/K2/K4-K6/K8, Kodi live AI, Kodi receiver 6-digit confirm, Kodi<->web byte vector test. Not verified: anything live (browser, two devices, Kodi, 5 s target). Next: wrangler deploy of the worker fixes; sources.js chain; live checks; then 7.0.2 (YouTube filter + subtitle sync, RD reliability, link filter 2.0).
- 2026-12-03: TeleNova 7.0.0 (V7.0) released: AI subtitles 2.0 on web and Kodi without the PC (web subengine.js / audiofetch.js / aicache.js / tmlib.js / aikeys.js / airesolve.js; Kodi aieng.py / aiaudio.py / aigem.py / aikeys.py / ailib.py / aiwire.py / aipre.py). Pre-roll at most 15 s with a card, engine never pauses, Gemini ear + hedged draft from both providers + Claude quality / polish, key rotation, free MT last resort with upgrade, guardian, live TV delay 8-15 s, translation library with Drive appdata sync, AI button / panel / language window; also the compact "continue watching" strip. Tests: all release unit tests, WEB TESTS OK, t_aieng.py, t_ai_e2e.js (mock providers), desktop Chromium run with mock providers. Not verified: real keys, Kodi live, iOS play() after the pre-roll, TV devices, real HLS / MP4 with CORS. Not done: G6 machine wired into initSubs, helper.js via:'media', compat.js hooks, prefetch, MKV / Opus audio on the web, Kodi live AI, Kodi library Drive sync. Next: owner tests with real keys; 7.0.1 = transfer tool + user permissions; player start <= 5 s.

- 2026-12-02: TeleNova 6.7.7 released: same grouping rule on the web global search page (web/hub.js: sourceOrder, cutGroups, 3 per source + "show N more from X" / "show less", TMDB titles group too; strings hub_grp_more/less he/en/ru; test t_hubgroups.js) and on the Kodi nova movie/series title rows (providers.draw_titles, default.py category search cut to 3). Kodi Dailymotion Player ID now 3-16 like web. Tests: unit list + WEB TESTS OK + synthetic browser page. Not checked live: real searches, Kodi, TV remote, RTL. Next: owner creates the Dailymotion partner Player ID; live checks.
- 2026-12-02: TeleNova 6.7.6 released: every search result list grouped by source (Telegram, Real-Debrid, YouTube, others, Dailymotion last), best 3 per source + "show N more" / "show less" per group, "show hidden" kept separate (web sources.js / catalog.js, Kodi srcgroups.py in telescope + nova). Dailymotion plays through geo.dailymotion.com/player/<PlayerID>.html with a "Dailymotion Player ID" setting (services screen, synced twin dm_player_id); without it Dailymotion rows are hidden with the reason. No own ads; YouTube rel=0 etc. Tests: t_srcgroups, t_groups.js, t_embed.js, run_web_tests OK, local browser check with synthetic data. Not checked live: Kodi, real Player ID, TV devices. Next: owner creates the Dailymotion partner Player ID; hub.js global search grouping; live checks.
- 2026-12-02: TeleNova 6.7.5 released: player speed, formats, reliability. Web: start without waiting for the link test (sources.js startPre / player.js pre), sniff v2 + verdict (more containers), pickEngine routing straight to the built-in engine, Telegram first part alone (tgplay.js A1, head map, prewarm), vendor cache-first in sw.js, TNPerf start-timing log (perf.js, Status page), nativeplay.js (inert until an app ships the bridge). YouTube + Dailymotion inside our player through the official embeds (embedplay.js, TNEmbed; yt.js / hub.js / catalog.js / app.js trailers go through player.open({embed})). Everything plays inside the app (t_noexternal.js guards it; paid services are information rows on web and Kodi). Kodi: telescope partial list before the link test, staged first read, warm, sniff table, Real-Debrid resolved-link memory; nova hubwait.py, dm.py, lazy imports, live look-ahead, R1 guard rows. Tests: all release unit tests + 8 new web tests + 7 new Python tests pass; desktop Chromium run with local samples (all formats played except WMV, YouTube played, Dailymotion embed refused with 403). Not checked live: Kodi, iPhone / Safari, Android app, TV browsers, Telegram / Real-Debrid starts. Next: owner decision on Dailymotion (partner Player ID or hide the results), live check of 6.7.3-6.7.5, native playback bridge in the apps (design section C, see HANDOFF).
- 2026-12-02: TeleNova 6.7.4 released: automatic move to the next good link inside the player (web: sources.js linkChain / playedWhy / netReach, player.js switchLink with "moving to the next link (2/5)" + Cancel, same position, no move when offline / live / cancelled, failed links remembered; Kodi: telescope nextlink.py, router _play_chain / _StartWatch for mode=play and playrd, strings 30987-30989); Kodi skin now shows the AI subtitle status (skinpatch ai_status_label in VideoOSD.xml, subsmenu sets the text on start / retry); UI part 2 leftovers (home hero card, radio station cards with a playing mark, TV menus in four columns, tablet rail labels, guide chapter #look67); fixes: live translation retry loop without a pause (web/subs.js), two name-only links sharing one key (web/sources.js). Tests: t_nextlink.py, t_failover.js and additions; all unit + web tests green. Nothing checked in live playback (no real Stremio add-on / Real-Debrid / AI key; Kodi not deployed or restarted); the UI was looked at in a browser at 375 / 768 / 1440 / TV, the last two CSS fixes were not rendered. Apps stay 6.7.3 (they show the live site).
- 2026-12-02: TeleNova 6.7.3 released: AI subtitles mark + status (web: menu mark moves to the AI row on the press, status line, chip on the picture with Retry on failure, the showing subtitle stays until translated lines exist; Kodi: aistatus.py, NovaTV.AISubs JSON property, one "BN AI" track, AI again on the next episode); link list scrolling / selection (web: sticky header, kept row and scroll position on every list change, chosen row focused again after the player; Kodi: listfocus.py keeps the focused row over Container.Refresh); Kodi only_good switch + "show hidden (N)" with reasons (he/en/ru). Tests: all release tests OK (39 qa t_*.py incl. t_aistatus, t_listfocus; agentC; t_profiles; run_web_tests; t_ai_hold.js, t_subs_tracks.js). Not checked: live playback in Kodi / browser, the skin text, visual check. Next: live check of the three items, UI part 2 leftovers, app builds.
- 2026-12-02: TeleNova 6.7.0 released: legal "where to watch" hub (web/watch.js, Kodi watchsvc.py, watch_services.json web+Kodi byte-identical). Public data verified with a source per field: Android/Android TV packages, iOS ids, search URLs (Netflix, Prime, Apple TV, Plex), YouTube channels of Kan 11 / Kan Educational / Kan Archive / Reshet 13 / i24NEWS Hebrew / Knesset 99. Web provider matching now equals Kodi (name + aliases, '+' = 'plus'). Unverified: yes+ Android pkg, mako and Now 14 YouTube, broadcaster search URLs, TMDB provider ids. Next (owner): a working browser player URL for Partner TV+ if one exists; confirm Keshet 12 / Now 14 YouTube channels.
- 2026-12-01: TeleNova 6.6.4 released: web Google Drive sign-in "redirect_uri_mismatch" fixed. Root cause: web/twins.js synced web gdrive_client <-> Kodi nova gd_client_id, so the browser used Kodi's Desktop OAuth client. Twin removed; web uses its own gdrive_web_client (section "web") with DEFAULT_WEB_CLIENT fallback in web/gdrive.js; setup card guide + mismatch hint (he/en/ru), guide.html; tests t_twins.js. Next (owner): create a "Web application" OAuth client (origin https://bennymat93.github.io, redirect https://bennymat93.github.io/TeleNova/web/gdrive_cb.html) and paste its id in the web Drive screen, or send it to set DEFAULT_WEB_CLIENT.
- 2026-12-01: TeleNova 6.6.3 released: AI keys - pasted keys are cleaned (whitespace, line breaks, zero-width / no-break spaces, quotes, x-api-key / Bearer labels), new Gemini AQ. keys and longer Claude keys accepted, shape check only warns (sv_odd_key), the Test call is the proof; Telegram key form uses the same cleaner; tests in src/qa/web/t_content.js. Next (owner): paste the Claude key again and press Test.
- 2026-12-01: TeleNova 6.6.2 released: Claude (Anthropic) API key for real-time AI subtitle translation next to Gemini (web/ai.js provider layer, web/subs.js live scheduler, settings rows, sync twins, guide section 3a; Kodi claude.py in nova + telescope, aipick.py, mtrans.py, settings, strings; tests t_ai.js, t_claude.py). PC subtitle server nova_subs.py (outside the repo) got Claude support separately. Next (owner): enter the Claude key, press Test, play a film with AI translation.
- 2026-11-27: TeleNova 6.6.1 released: Telegram sound fix on the web (built-in engine holds sound until a tap, "tap for sound" prompt; iOS audioSession playback so the silent switch does not mute; files go to the engine only when no audio track is playable - DTS/TrueHD/Opus/Vorbis on Safari; saved mute no longer carries over). Next (owner): check sound on iPhone in Safari and the app, incl. the silent switch.
- 2026-11-27: TeleNova 6.6.0 (V6.6) released (was planned as 6.5.1): Telegram connection supervisor (web + Kodi), player start fixes and a new symmetric toolbar, compact link sheet, shared progress percent + time left (web/progress.js, Kodi tnprogress.py), 67 UX / performance fixes, V6.6 guide section. Next (owner, on a device): airplane mode during playback, long background, Wi-Fi to mobile switch, QR sign-in, the new toolbar look.
- 2026-11-19: BN Stream for Mac 6.0.1 released (`mac/BN-Stream-macOS-6.0.1.zip`, release `mac-6.0.1`, page `mac/`): universal, macOS 12+, desktop layout, built-in helper, open/save panels, Google sign-in sheet; checked on the CI runner (service worker, helper, Real-Debrid code, HLS playback, download saved, no cut at 760x560 and 1600x1000). Not checked: the file-open panel (needs a real click) and real sign-ins.

Updated 2026-11-18 19:40, after TeleNova 4.3.0 (web version 5.0, 62 tested world channels - 91 play, paged Telegram search, media flags, TV failure log, architecture map; OpenSubtitles key test and AI subtitle server fixed). Earlier: 4.2.9 (web pairing by QR, resume points in the sync document, login QR drawn on the device, web modules + EPG job committed). Earlier: 4.2.8 (QA + display review). Per-version detail: README.md; defects: docs/BUGS.md; coverage: docs/QA_MATRIX.md.

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
PROGRESS  ▓▓▓▓▓▓▓▓▓▓▓░░░░░░░░░  Overall: 55%
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
✅ Phase 0 — Map the build                  100%
✅ Phase 1 — Design research                100%
▶️ Phase 2 — Intensive QA                    30%   ← CURRENT
✅ Phase 3 — Weakness analysis              100%  (docs/WEAKNESSES.md, status 24/11)
▶️ Phase 4 — Screen adaptation               40%  (web: 375 / 1280 px measured, 6.0; skin not yet)
▶️ Phase 5 — Redesign and UX                 50%  (web + apps 6.0 design pass, Kodi menus 6.0.1)
▶️ Phase 6 — Fix, verify, regress            45%
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Extra tracks asked for by the owner
✅ Subtitles: certain detection of Hebrew   100%  (4.0.1)
✅ Set up once, restore everywhere          100%  (4.1.0: users + continuous sync, verified live with a second
                                                   stand-in device against the real account)
▶️ Finding / checking / verifying links      80%  (4.0.4: StremThru + OpenSubtitles ID, off by default, not run
                                                   with real keys; shortlist 1-10 done, 5 and 9 not yet run on the real account)
✅ One screen for every service             100%  (4.0.4)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
FIXES IDENTIFIED: 29  |  Fixed: 28 |  Pending: 1
  Critical: 0          High: 11 (11 fixed)
  Medium:  9 (8 fixed) Low:  2 (0 fixed)
```

## Phases and their steps

| Phase | Steps | Done |
|---|---|---|
| 0 Map | structure map · Kodi API check · `docs/ARCHITECTURE.md` · checkers (kodi-addon-checker, xmllint, pyflakes) | pyflakes-style check (`src/qa/undef.py`) and Python 3.8 syntax run on every change; the rest open |
| 1 Research | 10-foot UI · competitors · visual language · UX · player and subtitles · Kodi specifics · Design Rules | `docs/DESIGN_PRINCIPLES.md` (35 rules) |
| 2 QA | functionality · performance · visual · code and security | Telegram playback and search, subtitles, exit; live-profile suites (`qa_live.ps1`) |
| 3 Weaknesses | list · alternatives · decisions | `docs/WEAKNESSES.md`: 18 entries with status 24/11 |
| 4 Screens | `<res>` entries · relative layout · safe area · text overflow · RTL · checker tool · screenshots | - |
| 5 Redesign | design system · focus · home · states · OSD · performance · 2-3 directions | - |
| 6 Fix | by severity · tests · regression · fresh-eyes review | fixes below, each with a test |

## Fix list

| ID | Sev. | What | Where | Status |
|---|---|---|---|---|
| BUG-001 | High | Telegram stream froze 1-3 s again and again (flood waits caused by uncounted cancelled requests) | `tgclient.py` pacing | fixed 4.0.0, verified in Kodi |
| BUG-002 | High | Picture took 5-10 s to return after a jump and stuttered after it (old connections and the subtitle server's ffmpeg shared the stream) | `stream.py` | fixed 4.0.0, verified in Kodi |
| BUG-003 | High | Engine never read the build's TMDb token: titles searched by their English name only | `service.py`, `router.py` | fixed 4.0.0 |
| BUG-004 | High | Global Telegram search returns the newest hits only: files in the user's own chats were not found | `sources._deep` | fixed 4.0.0 |
| BUG-005 | Medium | Every search waited 6-16 s for a Gemini model that did not answer | `gemini.py`, `sources.py` | fixed 4.0.0 |
| BUG-006 | Medium | Source list made before the Telegram login was served after it | `sources.find` cache key | fixed 4.0.0 |
| BUG-007 | Medium | A request in flight could be dropped half-way by Python's garbage collector | `tgclient._spawn` | fixed 4.0.0 |
| BUG-008 | High | "Hebrew" label trusted blindly: mislabelled / empty / broken tracks stopped the subtitle search; unlabelled Hebrew tracks were missed | `subprobe.py`, `service.py`, guard v17 | fixed 4.0.1, verified in Kodi |
| BUG-009 | Medium | Burned-in Hebrew subtitles not recognised: a second subtitle was fetched on top | `hardsub.py` | fixed 4.0.1, verified in Kodi |
| BUG-010 | High | The configuration export carries the Telegram session: two devices online with it can lose the login on both (AUTH_KEY_DUPLICATED) | `configio.py`, `service.config_export` | fixed 4.2.0: no session in the file, an old file's session is ignored; pairing gives each device its own login |
| BUG-011 | Medium | Kodi is slow to exit right after a Telegram film when the AI subtitle server is reading it (the server cannot cancel a job) | `kodi-build\server\nova_subs.py` (outside this repository) | fixed 4.0.2 on our side: the stream server releases its connections, the hub's wait for the server watches the abort flag; exit after a Telegram film = exit when idle (18-20 s) |
| BUG-012 | Medium | A broken request parameter shows a raw error notification to the viewer | `plugin.video.nova/default.py` | fixed 4.2.7 (ValueError / IndexError quiet too; `qa/t_bug012.py`) |
| BUG-013 | Low | First request into a far, never-read region of a very large Telegram file can take 7-15 s (Telegram's side); a second request is sent after 3 s | `tgclient.py` | mitigated |
| BUG-014 | Low | TV channels: the first open of a stream sometimes fails in the demuxer and the retry adds 8-10 s | `service.py` tv retry / stream sources | improved 4.2.7: the retry waits for the failed player (0.3 s instead of a fixed 2 s); 4.3.0: every failed open is classified from Kodi's log and kept in `tv_fail.json` - read it after real use |
| BUG-015 | High | Kodi never closed after Telegram playback (server threads in a socket read Windows does not wake) | \stream.App.shutdown\, \service._post_wait\ | fixed 4.0.2, verified in Kodi |
| BUG-016 | High | Files too heavy for the account's real rate were offered and stalled | \sources.playable\, setting \max_mbit\ | fixed 4.0.2 |
| BUG-021 | High | After "Log out" the engine could not connect again until Kodi restarted (Telethon client reused after log_out closed its session) | `tgclient.logout`, `reconnect` | fixed 4.2.0, found in the live pairing test |
| BUG-022 | High | QR login could hang (the accepted-update fell between short waits) or fail with LoginTokenMigrateTo (account in another data centre) | `tgclient.qr_wait`, `_qr_settle` | fixed 4.2.0, found in the live pairing test |
| BUG-023 | High | A restore wrote empty values over working keys (an automatic backup from before Telegram was set up wiped api id / hash) | `backup.keep_filled` | fixed 4.2.6 |
| BUG-024 | High | iPad lost touch scrolling / selection: the computer's device profile and skin touch mode came over by backup / sync | `profiles.repair` | fixed 4.2.3 (not yet seen on the iPad) |
| BUG-025 | High | Car box: TMDb unreachable on its network, every list empty | `netfix.py` | fixed 4.2.4 (not yet seen on the box) |
| BUG-026 | Medium | AI subtitle server kept transcribing after the viewer left; crashed once (0xC0000409) at an idle unload | `kodi-build/server/nova_subs.py` (outside) | fixed 4.2.5 / 4.2.7 |
| BUG-027 | Low | Search said nothing when Telegram was not logged in on a device | `router.hub` | fixed 4.2.1 |
| BUG-028 | Medium | OpenSubtitles key test answered "http 400" for a good key (the test sent sixteen zeros as the file hash; the API refuses that value before it looks at the key) | `opensubs.check_key` | fixed 4.3.0 |
| BUG-029 | Medium | AI subtitle server: a source ffmpeg cannot read (403 / expired address) left the job in "ahead" for 30 minutes with no error and no subtitles | `kodi-build/server/nova_subs.py` (outside) | fixed 18/11, verified with a refused address |
| BUG-019 | High | First version of the guide filler replaced real guide ids while one guide source was down (found by the 4.1.2 review) | `iptv.fill_unserved` | fixed before release: ids are never replaced |
| BUG-020 | Medium | First version of the guide filler built ids from Hebrew names that kept only digits: two channels could share a row (review) | `iptv.fill_unserved` | fixed before release: sha1 of the full name |
| BUG-018 | Medium | The free-guide refresh rewrote the TV guide without the build's own rows: 13 channels showed an empty guide again | `iptv.py` free guide apply | fixed 4.1.2 (`livefail.own_rows`, test in `t_epg_xml.py`) |
| BUG-017 | Medium | Every bot was asked for every title: one-series and advert bots wasted the search time | \sources.content_bots\ | fixed 4.0.2, tested against the real bots |

## Last release: TeleNova 4.1.2 (2026-11-16, evening)

| Step | Estimate | State |
|---|---|---|
| TV channels: official direct streams for 9 channels that played only through Idan+, Musawa, logos in the add-on, guide for Kalkala 10 and the subtitled feeds, filler guide rows | done in code | unit tests pass; **bug found and fixed**: the free-guide refresh dropped the filler rows (BUG-018) |
| Telegram engine: quiet mode (bot chats muted, answers marked read), archived chats searched | done in code | 25/25 engine tests |
| Web version 4.2: users / history / favourites / search history shared with the Kodi build, Telegram sync in the browser | done in code | WEB TESTS OK; GramJS bundle rebuilt from npm byte-identical; real Telegram login in a browser not tested |
| Live QA on the owner's profile (`qa_live.ps1`, channel rounds, audit) | done | crawl 167 screens 0 errors; playback 10/11 (Internet Archive film at the 60 s limit, also on 12/11); stress 0; TV rounds 16/16; audit 41/41 logos + guide |
| Package 4.1.2, docs, publish | done | build 100.3 MB in 2 parts |

## 6.1.3 (2026-11-24)
Done: filter links by source (Kodi + web); smooth-on-this-connection-first ordering; web measures the line at each search and auto-tests the top 8.

## 6.5.0 (2026-11-25) - V6.5
Done: sync phase 2 (clock-skew fix via the Telegram server offset, keyed list merges incl. EPG, optional sync passphrase envelope for keys, Kodi sync screen); web V6.5 redesign (elevation / 3D, Lite look, the ⋯ menu); web and Kodi bug fixes; Kodi skin depth patch; Russian Kodi guide. Open: Android / iOS / Mac 6.5 app builds (own sessions); passphrase on two real devices (owner).

## Next

6.7.4 (02/12): next-link failover inside the player (web + Kodi), AI status label in the Kodi OSD, UI part 2 leftovers, two web fixes. Unit-tested + UI seen in a browser; no live playback check. Open, in order: (1) live check of 6.7.3 + 6.7.4 in Kodi (deploy_local.py + qa_live.ps1 when idle: onPlayBackError failover, OSD label in the five player styles, listfocus, show hidden) and in a browser with real Real-Debrid / Stremio links and the AI server; (2) AI server side (second worker, /cache in nova_subs.py, outside the repo); (3) Kodi failover for hub rows played as a direct address (Telegram stream, Internet Archive); (4) owner checks on real devices (TV look, Lite mode, apps); (5) Partner TV+ parked by the owner.
6.7.3 (02/12): AI subtitles mark/status (web + Kodi), link list scrolling/selection (web + Kodi), Kodi only_good switch + show hidden. Unit-tested only. Open, in order: (1) live check of 6.7.3 in Kodi (deploy_local.py + qa_live.ps1 when idle) and in a browser against the AI server; (2) UI part 2 leftovers - hero banner, radio station cards, TV menus, the TV look never seen, Telegram labels at 768px, guide.html section on the new design, browser check 375/768/1440/TV dark+light; (3) AI server side (second worker, /cache in nova_subs.py, outside the repo); (4) second QA round + Android / iOS / Mac builds (published apps are still 6.6.0); (5) Partner TV+ parked by the owner.
6.7.2 (02/12): a. RD placeholder detection + good/bad link memory (web + telescope); b. "only good links" + "show hidden (N)" with reasons, source health, compact YouTube; c. UI part 2 partial (home chips, live now-playing, 2-col settings); d. Claude streaming, seek abort, adaptive fast model, pool of 2, shared /cache, budget cap, auto model in Kodi. Left: see HANDOFF open tasks a-d notes (live checks, hero/radio/TV UI, PC server side); e (QA + app builds) and f (Partner, parked) open.
6.7.1 (02/12, interim): AI shared modules + auto model, search pipeline rewrite, UI redesign part 1. Open, in order (details + files in src/HANDOFF.md "open tasks"):
a. Real-Debrid placeholder videos: detect before play, RD-cached rows by default, auto-failover, remember bad links (web sources.js/player.js, Kodi sources.py/player).
b. Result quality: "only good links" + "show hidden (N)" with reasons, per-source health, verified-first ranking, YouTube compact group. No default torrent indexers.
c. UI redesign part 2: app.js, watch.js, telegram.js/TV menus, radio.js; browser check 375/768/1440/TV dark+light.
d. AI leftovers: Kodi claude_model "auto", streaming first batch, abort on seek, server /cache, budget cap, fast:true, deploy to this PC.
e. Second QA round on 6.7.1 + Android/iOS/Mac 6.7.1 builds.
f. Partner TV+: parked by the owner.

Done 19/11: v6.0 - one version 6.0.0 for Kodi, web and apps; design pass (smaller buttons, less scrolling, shortcut buttons removed).

Owner's instruction (18/11): work economically - targeted tests, no wide fan-out, early local commits.

0. Web player: every file type (MKV / AVI / TS, HEVC, AC3 / DTS) through a fallback engine (`web/compat.js`, since 5.1). Done.
1. Playback on a slow / poor connection, every version: done (Kodi `t_slowwatch.py`, `t_linkspeed.py`; web player buffer / step down).
2. TV channels: 91 play since 4.3.0 (29 Israeli + 62 world). Owner's decisions: Al Jazeera, Russian state channels, the 7 FAST feeds; logos for 54 world channels.
3. Link shortlist items 5 and 9: run against the real account and real files.
4. BUG-014: read `tv_fail.json` after real use.
5. Phases 4-5 left: the skin at 16:9 / during playback / RTL and its six invalid XML files.
6. Owner's decisions: TorBox. OpenSubtitles: the "http 400" was our bug (BUG-028) - test the key again.
7. Needs the owner's devices: iPad touch repair (4.2.3), car box TMDb route (4.2.4), two physical devices pairing + the 2FA step (4.2.0).
