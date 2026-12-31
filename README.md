# BN Stream / TeleNova 9.0

One app for movies, series, live TV and radio from **your own** sources - on the web, as an installed app (Android,
iPhone / iPad, Mac) and in Kodi 21. Hebrew / English / Russian, right-to-left aware, one set of accounts and settings
that syncs between every device.

**Install in Kodi:** Kodi > Settings > File manager > Add source > `https://bennymat93.github.io/TeleNova/` > Add-ons >
> 8.0.1: YouTube player fills the frame and follows our controls; Korean / Chinese / Japanese / anime series rows; AI subtitles from text tracks; Kodi 3D rating badges.

Install from zip file > `repository.telenova-11.16.1.zip`, then install **TeleNova Wizard** from the repository.
Guides: [user guide](https://bennymat93.github.io/TeleNova/guide.html) ·
[adding sources](https://bennymat93.github.io/TeleNova/sources_guide.html) · inside the app: the **?** button next to
every title.

## What is new in V9.4

- **Open global catalogue** - an index of hundreds of thousands of movies, series and anime (Hebrew / English / Russian
  names, years, genres, countries, languages, episode counts) built only from open, licensed data: Wikidata (CC0),
  TVmaze (CC BY-SA), anime-offline-database (ODbL) and Internet Archive (public domain / Creative Commons items only),
  plus the exact TMDB title counts from TMDB's public daily exports (numbers only). Browse with filters that show exact
  counts, infinite scroll and he/en/ru search (niqqud and ё aware). Synopses come from TMDB with your key, otherwise
  from Wikipedia / TVmaze, always with the source named. The index is built by `src/tools/catalog/` and published by a
  GitHub Actions workflow of this repository into `catalog/v1/` (daily light run, weekly full run). `catalog/` is a
  separate database under its own licences (ODbL / CC BY-SA share-alike for derived parts), not the code licence.
- **System data** (Settings > System data; Kodi: Settings and system) - the real live numbers: titles, episodes, live
  channels, radio, sources, add-ons, extensions, providers and tools. Unknown numbers show "—" with the reason. Tap a
  number to see the items by category.
- **Credits and licences** screen. This product uses the TMDB API but is not endorsed or certified by TMDB.
## What is new in V9.0

- **Sleep watch ("I fell asleep watching")** - a watch or band that broadcasts live heart rate over standard Bluetooth
  (chest straps and HR bands, watches with an HR-broadcast mode, Apple Watch through third-party HR-broadcast apps - no
  paid developer account) notices that you fell asleep during playback. Before any pause it always asks "Still
  watching?"; only when nobody answers does it pause, explain why, log the night in a table and mark the title. One-time
  calibration, two learning evenings, a "Fell asleep" screen that resumes from the estimated onset minus 5 minutes, an
  accuracy screen, and personal learning from your "I'm awake" answers. Off until you agree; heart-rate data stays on
  the device. On iPhone / iPad and Android streamers a phone or computer next to the watch acts as a sensor hub and
  sends only a state (never heart rate). Kodi: Settings > Sleep. An estimate, not a medical device.

## What is new in V8.0

- **The Nova Night look** - deep-blue night with Nova gold, cards with depth and soft shadows, 3D icons that stay sharp
  at 4K, smooth transitions, and a layout of its own for phones, tablets, computers and TVs. New app icon: **Orbit
  Lens** (a sphere with an orbit ring).
- **Themes** - Settings > Appearance: a theme picker with a live preview. Nova Night is the default (existing users are
  moved to it once and can switch back), **Classic** keeps the 7.x look exactly, plus more original themes. The choice
  syncs to every device; Kodi gets matching colour themes in the skin settings.
- **A "?" next to every tool** - help on exactly that screen, window or settings group: topic tree, search inside help,
  back / forward, breadcrumbs, related topics, deep links (`web/#/help/<topic>`) and a link to the full guide. Kodi
  shows the same text from a "?" entry in every menu.
- **Skip intro** - in series episodes, plus "skip recap" and "next episode" over the end credits.

## Everything in one place (6.x - 8.0)

| Area | What you get |
| --- | --- |
| Search | One search over the catalogue, Telegram, Real-Debrid, YouTube, your own sources, channels and radio; results grouped by source; paste any link |
| AI search | Find a title by description, quote, actor, image, clip (link or file), audio, a similar title or a mood; every suggestion is checked against the catalogue |
| Links | Every link scored 0-100% and marked verified / pending / hidden with the reason; the best verified one starts by itself, a failed one is replaced within seconds |
| Real-Debrid | Cached files at full speed; the top three links are checked ahead without starting a download |
| Torrents | magnet / torrent links from sources **you** added: Real-Debrid first, then your own engine (Torrest / TorrServer / Elementum in Kodi, TorrServer on the web), off until enabled per device, with an IP notice and an optional VPN requirement |
| Player | Every file type (MKV, HEVC, AC3, DTS through the built-in player), keyboard and remote keys, picture in picture, skip intro, resume on every device |
| Subtitles | Built-in, found automatically, or **AI subtitles** (Gemini + Claude, ready within 15 s, always ahead of playback, translation library in your Google Drive), manual and automatic sync |
| Live TV and radio | Official free channels from Israel and the world with a programme guide, radio stations, your own M3U / Xtream lists |
| Telegram | Search and play from your own channels and groups |
| My sources | Stremio add-ons, M3U, EPG, Telegram channels, direct links, RSS, Jellyfin / Plex / Emby, files or QR - type detected, checked in depth, score and counters per source |
| Accounts & services | Every connection on one screen; several AI keys rotate |
| Transfer & sync | Move every setting to a new device with a 4-digit code or QR; history, favourites, resume points, settings and theme stay in sync |
| Users & PIN | Several users, an owner code, optional personal PINs (stored as hashes only) |
| Backup | Encrypted backup file or automatic Google Drive backup |
| Self-repair | Hangs, broken storage and network faults are detected and fixed by themselves; System status shows the log |

No DRM content is played, and TeleNova adds no sources of its own: what plays comes from the services and sources each
user connects.

## Windows

Download [`windows/TeleNova-Setup.cmd`](https://bennymat93.github.io/TeleNova/windows/TeleNova-Setup.cmd) and double-click it.
It installs Kodi 21 when it is missing, downloads the build in two parts, joins and checks them against the SHA-256 in
`build.json`, and creates a desktop shortcut. An existing `%APPDATA%\Kodi` folder is renamed to a backup
folder, never deleted. For the Microsoft Store version of Kodi use the wizard inside Kodi instead.

## Web version and apps

[`web/`](https://bennymat93.github.io/TeleNova/web/) runs in any browser: phones, tablets, computers and TV browsers,
and installs as an app (Add to Home Screen / Install app). The Android, iPhone / iPad and Mac apps show the live site
in their own window with a built-in player, so every site update reaches them without reinstalling.

- A layout per device (phone, tablet, desktop, TV 10-foot view), keyboard and remote navigation, reduced-motion and
  high-contrast support.
- Themes are CSS custom-property sets on `html[data-theme-pack]` (`window.TNTheme`); help is `window.TNHelp`
  (`web/help.js`, texts in `web/data/help/he.json`, `en.json`, `ru.json` - the same texts make the topic chapters of
  `guide.html`: `python src/qa/web/help/build_guide.py`).
- The same users, history, favourites and search history as the Kodi build; details and the verified hash of the bundled
  Telegram client: [`web/README.md`](web/README.md).

## Add-ons in this repository

| Add-on | Version | What it does |
| --- | --- | --- |
| `plugin.video.nova` (TeleNova) | 11.16.1 | The hub: TMDb catalogue, every title opens its list of links, search across every source, IPTV, radio, history, favourites, accounts, subtitles |
| `plugin.video.telescope` (TeleNova Telegram) | 11.16.1 | The Telegram engine: exact movie / episode matching, link testing, range-streaming proxy. Own settings screen |
| `plugin.program.novawizard` (TeleNova Wizard) | 11.16.1 | Installs and updates the build (multi-part download, SHA-256 check) |
| `resource.uisounds.nova` | 11.16.1 | Navigation sounds |
| `repository.telenova` | 11.16.1 | This repository |

The add-on ids are unchanged so that settings, history and favourites survive every update.

# Release history

## TeleNova 7.1.1 (2026-12-03) - Real-Debrid pre-check of the top 3 links (no downloads started, torrents deleted at once)

## TeleNova 7.1.0 (2026-12-03) - V7.1: AI search, My sources, self-heal

- **AI search** (חיפוש AI): a mode picker next to every search box - image (all image types), actor, free description, quote, clip link, similar, mood, now on air. Needs a Gemini or Claude key; every title is checked against a real catalogue, made-up titles are never shown. Quota or AI failure: a note, then plain text search.
- **My sources** (מקורות שלי): add a Stremio add-on, M3U, RSS or direct link; type and name detected, a check counts valid links per kind, then the source joins every relevant search. Broken links are hidden with a reason; results play by kind (radio, live, film).
- **Self-heal** (תיקון עצמי): global error capture, a guard per page, corrupted settings repaired to defaults, searches re-run when the network returns.
- Not checked with real AI keys, real sources or on Kodi live; see `src/HANDOFF.md`.

## TeleNova 7.0.2 (2026-12-03) - Real-Debrid link verifier, subtitle sync, faster fail-over

- **Real-Debrid link verifier** (web, new `web/rdv.js`): Real-Debrid rows are checked against Real-Debrid's own API; removed (copyright / virus), gone or stand-in files are hidden with a reason. Background checks only read your account list and never add a torrent, so they never start a Real-Debrid download; only your click may add one, and a torrent we added that is not ready is deleted at once. Unchecked Real-Debrid rows are never auto-played.
- **Link filter**: stand-in words match whole words only (no more hiding "Wait Until Dark"), Telegram busy / flood errors no longer count against a link, labelled evaluation set in CI (0 good links hidden, 0 bad links shown on the corpus).
- **Subtitle sync**: earlier / later buttons (0.1 / 0.5 s) and reset in the subtitles and AI panels, saved per title; automatic sync of found subtitles from 3 short Gemini speech samples (offset + 23.976/25 fps drift).
- **Faster fail-over**: a first link that never answers now switches in about 1.7 s (was 36 s); a failing AI no longer holds the film for 15 s.
- **Shared plumbing**: one network scheduler (playback first), one Telegram line and flood timer, one timer manager, quota-aware storage; transfer quota errors roll back with Undo.
- **Kodi**: Real-Debrid error codes read first (copyright removals remembered 30 days), file locks for favourites / history / Drive sync, no content lookup on direct plays.
- Not checked live with a real Real-Debrid account, real Gemini or on a TV; see `src/HANDOFF.md`.

## TeleNova 7.0.1 (2026-12-03) - Transfer & Sync, a lock for users, faster starts

- **Transfer & Sync** (System screen, web and Kodi): move every setting, account and API key to another device. The receiving device shows a 4-digit code box and a QR; the sending device shows the code and can scan the QR. End-to-end encrypted (the relay only sees sealed bytes), a 6-digit check on both screens, limited tries. Telegram is never copied: the new device signs in with a Telegram login token approved by the old one. Merge or Replace, with undo for 24 hours, and a "set up by hand" list.
- **Users lock**: an owner PIN and optional per-profile PINs (stored only as hashes), a recovery code, synced to every device; only the owner or the profile's own PIN can change, switch to or delete a profile.
- **Faster starts** (web): a start controller with hard deadlines that moves to the next link early; Kodi: shorter Real-Debrid / engine waits, AI audio now keeps the link's Referer.
- Fixes: the AI panel shows why it failed and lets you add a key; iPhone Safari top bar no longer hidden.
- Not checked live yet; see `src/HANDOFF.md` for what is left.

## TeleNova 7.0.0 (2026-12-03) - V7.0: AI subtitles 2.0
- **One AI engine on every device, no PC needed.** Web `web/subengine.js` (TNSubEngine) with `audiofetch.js` (reads only the audio of HLS / MP4 links), `aicache.js` (per-title cache), `tmlib.js` (translation library), `aikeys.js` (several keys per provider, rotation), `airesolve.js` (which subtitle source wins); Kodi twin `aieng.py` + `aiaudio.py`, `aigem.py`, `aikeys.py`, `ailib.py`, `aiwire.py`, `aipre.py`. The ASUS PC server is an optional booster only (`ai_pc_boost`).
- **Gemini hears, both draft, Claude polishes:** Gemini transcribes with speakers and voice gender; the draft is asked from both providers at once (first valid answer wins); Sonnet for quality, Opus polish in idle time; free machine translation as a marked last resort that is upgraded when quota returns.
- **No video stops:** a pre-roll of at most 15 s with a countdown card (percent, library share, Play now / Without AI); after that the translation stays ahead of the playhead; the engine never pauses or plays the video. A title seen before starts at once.
- **Guardian:** per-model latency / failure learning, hedged requests, key parking, fast tier when the lead shrinks, watchdog, restart without losing work, a short recovery log in the AI panel.
- **New UI:** an "AI" button in the player toolbar with a progress ring, AI panel (state, model, quality preset Fast / Balanced / Best, keys), a language window (target / source, auto-detect). Kodi: OSD "AI" button and panel.
- **Live TV (web):** the channel plays 8-15 s behind the edge so subtitles are ready; "Back to live".
- **Library:** local index (IndexedDB), exact use only in the same gender / register context, near matches as hints; synced to the owner's Google Drive hidden app folder (`drive.appdata`).
- Tested with mock providers only (unit tests, an end-to-end simulation and a desktop Chromium run with local samples). Not verified with real keys, on Kodi, iOS or TV devices.

## TeleNova 6.7.5 (2026-12-02) - A faster player, more file types, everything plays inside the app

- Player start: the film starts without waiting for the link test (the test runs beside it and a dead link moves to the next one); a Telegram file answers its first request with the first part alone; a file the browser cannot play goes straight to the built-in engine when the link test already knows it. Measured on local samples in a desktop browser: an MKV with AC3 sound has sound after about 1.1 s instead of about 5.3 s, a TS file moves after about 0.3 s instead of 1.8 s (both when the link was tested first). Telegram and Real-Debrid starts were not measured.
- File types: MP4 / MOV / M4V, WebM, MKV (H.264, HEVC), AVI, TS / M2TS, MPEG-PS, FLV, HLS (VOD and live), sound in AAC / MP3 / Opus / AC3 / E-AC3 / DTS. WMV / ASF / RealMedia cannot play in a browser: such a result is marked with the reason instead of a dead click. Clear streams only, no DRM.
- YouTube and Dailymotion play inside our own player (the official embedded players under our toolbar): resume point, speed, our subtitle overlay by the video's clock. Not possible through the official players: choosing quality on YouTube, reading YouTube caption text (YouTube's own captions can be switched on instead), AI translation from sound. **Dailymotion plays on the web only with a Player ID: Dailymotion ended embeds without one (403 Forbidden) and lets only business customers (Dailymotion Edge) create players. Without an ID its results are not offered.**
- Everything plays inside the app: no new tab, no VLC / outside-app hand-off for playing. A paid service (Netflix etc.) is an information row ("available on X") on the web and in Kodi; inside the Android / iOS / Mac apps it keeps using the in-app official player window.
- Kodi: the link list opens on the first results instead of waiting for all link tests (untested rows are marked), the Telegram engine reads the first part of a file alone and warms the top links, a resolved Real-Debrid link is kept for 5 minutes, live TV checks the next source in parallel; a row that cannot play on this device is marked and explains why.
- A start-timing log (Status page, "Start timing") shows where the time of the last 20 starts went.
- Checked by unit tests and by a desktop Chromium run with local samples; not checked: iPhone / Safari, Android app, TV browsers, live Kodi, Telegram and Real-Debrid starts with real accounts.

## TeleNova 6.7.4 (2026-12-02) - The player moves to the next link by itself

- Player: when a link fails (or turns out to be a stand-in video), the player moves to the next good link in the same window, from the same position, up to 5 links, showing "moving to the next link (2/5)" with Cancel. It does not move when the device is offline, on live streams, or after Cancel; a link that failed is remembered as bad. In Kodi the same happens for links opened through the Telegram engine, with a notification "link n of total".
- Kodi: the AI subtitle status is now shown in the player OSD.
- Look: the home banner is a card, radio stations are compact cards with a "playing now" mark, TV menus use four equal columns and the TV settings use the full width.
- Fixes: a failed live-translation batch is retried with a growing pause instead of at once; two different links with the same name no longer hide each other.
- Checked by unit tests and by looking at the pages in a browser; not yet checked in live playback.

## TeleNova 6.7.3 (2026-12-02) - AI subtitles you can see, a link list that stays put

- AI subtitles: the mark in the subtitle menu moves to the AI row the moment it is pressed, with a status line (contacting the server, translating with percent, waiting, failed with the real reason) and a small status chip on the picture; a failure offers Retry. The subtitle on screen stays until the translated lines are really there. Kodi shows the same status in the subtitle window and player menus, keeps one "BN AI" track, and makes AI subtitles again for the next episode of a show.
- Link list: the title and action row stay at the top while the list scrolls; rows arriving, test results and "show hidden" no longer move the row under your hand; the chosen row is marked and focused again after the player. In Kodi the list refresh after link tests keeps the focused row instead of jumping to the top.
- Kodi: "Only good links" switch in the Telegram engine settings (on by default) and a "Show hidden (N)" row with the reasons.
- Checked by unit tests only; not yet checked in live playback.

## TeleNova 6.7.2 (2026-12-02) - Only good links, no placeholder videos

- Real-Debrid placeholder videos ("removed for copyright", "being downloaded") are recognised and skipped; bad links are remembered, links that played go first.
- Search shows only good links by default, with "show hidden (N)" and the reason for each; YouTube results are folded to the best 1-2.
- AI subtitles: Claude streams the first lines, cancels on seek, switches to the fast model when needed, shares translations through the PC cache, optional monthly budget cap; "auto" model in Kodi.
- UI: compact home chips, live channels with now-playing and progress, two-column settings.

## TeleNova 6.7.1 (2026-12-02) - Smarter AI subtitles, faster search

- Claude and Gemini share one set of rules, an automatic model choice, a glossary for names, clearer error messages and a usage meter. Search rewritten: results appear progressively in a stable order, links are tested in the background, duplicates merged. First part of a cleaner design.

## TeleNova 6.7.0 (2026-12-02) - Where to watch, legally

- New hub (web `#/watch`, Kodi "Where to watch"): pick your paid services; a title shows where it streams in Israel (JustWatch via TMDB) and opens the official app or site. Free official live channels, verified official YouTube channels and public-domain / Creative Commons Internet Archive items play here. Israeli channel line-up, catch-up links to the broadcasters' sites, a synced watchlist. Store ids, packages and channel ids come only from public pages checked for this release.

## TeleNova 6.6.4 (2026-12-01) - Google Drive sign-in on the web fixed

- Web Drive sign-in failed with "Error 400: redirect_uri_mismatch": since 6.2.0 the browser received Kodi's Drive client id (a Desktop client) through sync. The web now keeps its own Web application client id (`gdrive_web_client`), never synced with Kodi; the setup card explains the client type, origin and redirect URI step by step.

## TeleNova 6.6.3 (2026-12-01) - AI keys: pasted keys cleaned

- Pasted Gemini / Claude keys are cleaned of spaces, line breaks, invisible characters, quotes and labels; new Gemini (AQ.) and Claude key forms are accepted, and the Test call decides.

## TeleNova 6.6.2 (2026-12-01) - Claude for real-time AI subtitles

- A Claude (Anthropic) API key can now translate subtitles in real time with AI, next to Gemini, on the web and in Kodi (Settings > Services, press Test).

## TeleNova 6.6.1 (2026-11-27) - Telegram sound fix on the web

- Telegram videos on the web play with sound: a "tap for sound" prompt when the browser holds it, the iPhone silent switch no longer mutes, files go to the built-in engine only when the browser cannot play their audio (DTS / TrueHD / Opus / Vorbis on Safari), and a saved mute no longer carries over.

## TeleNova 6.6.0 (2026-11-27) - V6.6: steady Telegram, a calmer player

- Telegram connection supervisor on the web and in Kodi: a dropped or sleeping connection comes back by itself.
- Player: start fixes, a new symmetric toolbar, press and hold for 2x.
- Compact link sheet; one progress display (percent + time left) everywhere.
- 67 UX and performance fixes; the guide has a V6.6 section.

## TeleNova 6.0 (2026-11-19) - one version everywhere, cleaner screens

- One number, 6.0.0, for the Kodi add-ons, the web version and the Android / iOS apps.
- Less scrolling: smaller buttons, compact tiles, the welcome card's two buttons side by side, All in one framed
  with its button centred; shortcut buttons that only jumped to a page already in the menu are gone.

## TeleNova 5.2.0 / web 5.6.0 (2026-11-19) - Edit sources, one menu entry per job

- **Edit sources** (web, apps and Kodi): one place per kind of content - films and series, live TV, radio and music,
  Telegram, YouTube, subtitles. Each shows its sources, switches them on / off, adds / edits / removes / checks them, and
  searches every source of that category at once. Live TV takes M3U, Xtream Codes (server + user + password -> its
  M3U and XMLTV) and guide (XMLTV) addresses; radio takes your own stations.
- **One menu entry per job**: Library -> Edit sources; help, status, about and "BN Stream for Kodi" -> Information and
  help; Google Drive -> inside Backup; device type -> Settings. In Kodi: Backup, restore and Google Drive; Settings and
  system (Kodi settings, device type, status, update).
- **All in one from every version**: Kodi can now save / update the vault too (merged with what the site saved).

## TeleNova 5.1.0 / web 5.5.0 / apps v3.0 (2026-11-19) - All in one

- **All in one**: one user name and password bring back every account and service on any device (Kodi, the apps, the
  site). The owner saves once from a device where everything works (Accounts & services -> All in one -> Save / update);
  a new device uses the "All in one" button on its main screen. The setup is sealed on the device with a key made from
  the user name and password (PBKDF2, 310 000 rounds); its address at the helper is made from them too, so the helper
  never sees either and there is nothing to guess offline (misses are limited per network). Telegram then signs in by
  itself through a device of the household that is open. No user name or password is in this repository.
- Kodi: the hub's main menu shows "All in one" first until Telegram is set up; a signed-in Kodi approves the household's
  new devices by itself (5.0.2).

## TeleNova 5.0.1 / web 5.3.1 (2026-11-19) - the open ends closed

- **The whole setup to another device, lists included.** "Show the transfer code" (Backup page) now carries settings, keys,
  the Real-Debrid sign-in, the Telegram details AND the users with their history, favourites and searches. The sealed
  blob waits 15 minutes in the helper's read-once drop box; the QR code / link carries only its id; the six-digit code
  opens it on the other device. A Telegram login itself is never copied (two devices on one login lose both) - the
  other device confirms once. Checked on the live site against wiped storage.
- **AI translation on YouTube videos.** The video stays in YouTube's player (a browser cannot get the stream); the
  owner's AI subtitle server makes Hebrew subtitles from the video id and they are drawn over the player, in step with
  it. Checked on the live site. The server is reached over https through a Cloudflare tunnel and found by itself
  (helper `/ai`); it works while the owner's PC is on.
- **"AI translation now"** in the player's subtitle panel for any video with a public address.
- **Search**: every source is named with what it gave (count / none / not connected / no answer); Hebrew and Russian
  titles are found without a TMDb key (Wikidata -> IMDb id).
- **Accounts**: quick setup (Telegram and Real-Debrid, one press each), Telegram without typing API details (the helper
  hands them out when its owner stored them), an interrupted phone sign-in resumes at the code step.
- **Kodi 5.0.1**: live channels (inputstream.adaptive) start at a quality the connection can carry on every device.
- Home shows the main menu like the Kodi build; the YouTube page has ready-made topics.

## TeleNova 5.0.0 (2026-11-18) - apps for Android and iOS, every file type in the browser, weak connections

**Apps** (they show the web version, so a web update arrives with a refresh - no new install):

- Android: [`BN-Stream-Android-11.18.1.apk`](https://github.com/bennymat93/TeleNova/releases/download/v11.18.1/BN-Stream-Android-11.18.1.apk) - one APK for phones, tablets,
  Android TV and car units; a files screen for backups / exports. Details and what was verified: [`apk/README.md`](apk/README.md).
- iPhone / iPad: [`ios/TeleNova-Web-11.18.0.ipa`](https://bennymat93.github.io/TeleNova/ios/TeleNova-Web-11.18.0.ipa),
  **unsigned** - sign it yourself (Sideloadly / AltStore / your own certificate): [`ios/README-app.md`](ios/README-app.md).
  Built on GitHub Actions (`.github/workflows/ios-app.yml`); not run on a real device by us.

**Web version 5.1**

- **Every file type plays.** What a browser cannot decode - MKV / AVI / MPEG-TS, HEVC, AC3 / E-AC3 / DTS sound - goes
  to a built-in engine by itself (`web/compat.js`, libmedia AVPlayer 1.3.1, LGPL, in `web/vendor/avplayer-1.3.1/`),
  from the position reached and behind the same buttons. Checked in Chromium with MKV HEVC + AC3, MKV H.264 + DTS and
  AVI XviD + MP3. Not checked: Safari / iOS, a real Telegram file, subtitles inside the file. 4K HEVC decoded in
  software is slow on weak devices.
- **Display size**: 100 % by default; − / + buttons or a typed percentage (50-200) on the More page and in
  Settings > General. No automatic zoom while typing.
- **Weak connections**: every HLS stream starts at the quality the line gave last time, holds a 60-180 s buffer, asks
  again for a segment that did not arrive (8 times), reconnects (6 times, growing waits) and steps one quality level
  down after three stops within a minute instead of stopping.

**Kodi build**

- **Files are judged against the connection, not only against their source** (`linkspeed.py`): a short download
  measures the line (at most 4 s, kept 10 minutes; 24 Mbit/s and more = no limit). Files that need more than three
  quarters of it are not listed, a lighter copy goes first, and when nothing fits the three lightest stay, marked.
- **A player that keeps stopping to load is noticed** (`slowwatch.py` in the hub): three stops, or 25 s of loading,
  within three minutes -> one notice, and the engine measures the line again before the next list of links.
  Unit-tested (`qa/t_linkspeed.py`, `qa/t_slowwatch.py`); starts cleanly in Kodi; **not yet seen on a really slow line**.
- **Every link gets a recommendation, 0-100 %, and the list is sorted by it** (`recommend.py`; in the browser
  `recOf` in `web/sources.js`): right file 30 + link tested and working 25 + smooth on this connection now 25
  (the line is sampled three times, the middle reading counts) + Hebrew sound / subtitles 12 + picture 8.
  An untested link is never above 60, a doubtful match never above 45, a file the connection or the device
  cannot handle never above 35. The row starts with the number and its tier (highly recommended / recommended /
  fair / less recommended); the details window shows what it is made of. Unit-tested (`qa/t_recommend.py`,
  `t_sources.js`); **not seen on real Telegram links** - Telegram is not connected in the Kodi of the build PC.
- Everything of 4.3.0 below (62 world channels, paged Telegram search, media flags, TV failure log).
- The guides were updated: `guide.html` ("מה חדש בגרסה 5.0"), the help inside Kodi and inside the web version, this file.

## TeleNova 4.3.0 (2026-11-18) - web version 5.0, more channels, deeper Telegram search

**Web version 5.0** ([`web/`](https://bennymat93.github.io/TeleNova/web/)) - rebuilt after an audit of what the browser
version really did (`docs/web-audit/`):

- New interface: a side rail on computers and televisions, a bottom bar on phones, a Home screen made of rows
  (continue watching, favourites, live now with channel logos, trending, radio, recent searches), a title sheet with Play / Trailer,
  one focus style for remote / keyboard / touch, light loading states instead of empty boxes.
- The catalogue opens without any key (Cinemeta); a TMDb key adds Hebrew texts, Israeli lists and languages.
- Player of its own (not a sheet): keyboard and remote keys, speed, audio tracks, subtitles with their own settings
  (sources, language, size / colour, offset), next episode, resume points shared with Kodi.
- Live TV: the build's channel table with logos and the guide (now / next + a guide sheet), favourites, a stream check;
  radio with favourites and "recently played".
- Telegram in the browser: sign-in by QR / phone / pairing, file search with paging, playback through the service
  worker; a film or episode played from Telegram is marked watched and gets "next episode" like any other source.
- Accounts & services on one screen (Telegram, Real-Debrid token, TMDb, Gemini, OpenSubtitles, helper), backup /
  restore in the Kodi shape, Google Drive, status, help in Hebrew / English / Russian.
- Tests: every module test and the helper Worker's test now run from `python src/qa/web/run_web_tests.py`
  (was: the sync core only). New `t_shell.js` (92 checks) found that Favourites / History lit the wrong tab on phones.

**Kodi build**

- **62 more TV channels**, each tested by downloading a real segment (`resources/channels_world.json`, `qa/check_channels.py`):
  news in English / French / German / Spanish / Arabic, Russian-language, music, documentary, sport, kids. With the 29
  Israeli channels 91 play. Only the broadcasters' own free streams; they join the existing channel list by group.
- OpenSubtitles: a good key was reported as "http 400" - the key test sent a file hash the API refuses. Fixed.
- Telegram search goes further back (`docs/RESEARCH-sources.md` item 5): when a title has fewer than 8 good files, the
  global search is paged (2 pages x 3 queries, 4 s at most, stops at a flood wait) - `tgclient.search_more`,
  `sources.Finder._older`.
- Files are judged by what their header says (item 9, `mediaflags.py`): an MP4 whose index is promised at the end
  and is not there (a cut file) is dropped; Dolby Vision profile 5 and AV1 are hidden on a device that cannot show
  them; direct HTTP sources get one mid-file read. Not yet run against real files / the real account.
- BUG-014 (a TV channel sometimes fails on its first open): from now on what Kodi's log says about the failed open
  is classified (expired address, connection limit, network, plugin, adaptive, demuxer) and the last 30 cases are
  kept in `tv_fail.json` in the add-on's profile - addresses reduced to scheme://host, no path, query or header.
  The cause itself is still open; the file is what will name it. Test: `qa/t_tvfail.py`.
- `docs/ARCHITECTURE.md` rewritten for this version (components, flows, data files, release pipeline, test map).

## TeleNova 4.2.1 - 4.2.8 (2026-11-17) - fixes from real use

- **4.2.1** the search says why Telegram is missing: a device whose Telegram engine is not logged in gets one row
  ("Telegram is not connected on this device") that opens the login, instead of a silent empty section.
- **4.2.2** StremThru (`stremthru.13377001.xyz`) is on by default: Real-Debrid links are checked before they are
  listed. Devices that never touched the switch are turned on once; a device switched off by its owner stays off.
- **4.2.3** iPad / iPhone: touch scrolling and selection came back. A computer's device profile and skin touch mode
  had reached the iPad by backup / sync; every start now puts the iOS profile and touch mode back. The device profile
  is no longer synced.
- **4.2.4** car boxes and phone networks that cannot reach the movie database: TMDb requests fall back to
  `api.tmdb.org`, then to addresses taken over HTTPS (Cloudflare / Google by IP). One short message instead of a stack
  of errors.
- **4.2.5** AI subtitles follow the viewer: the PC server transcribes at most 20 minutes ahead, pauses after 90 s
  without a viewer and ends after 30 minutes (what was done is kept), frees the GPU after 10 idle minutes, runs below
  normal priority. Measured: 16 minutes of film in 165 s on a GTX 1050 laptop, translation ~1 s per 4 minutes.
- **4.2.6** a restore never writes an empty value over a working key (an automatic backup from before Telegram was set
  up wiped the PC's Telegram keys).
- **4.2.7** quiet broken links, faster TV channel retry, episode ranges / season packs / junk files in the Telegram
  engine, one entry per release across Telegram / Real-Debrid / Stremio, the skin's unparsable conditions fixed, a
  crash log and a safe model unload in the subtitle server.
- **4.2.8** one version for every add-on again, a new full build, the guide brought up to date. QA on the owner's
  profile: 167 screens / 3,182 items with 0 errors, stress 0 failures, playback 10 / 11 (one external radio stream).
  Display fixes from a screenshot review: the focused row showed "[B/]" and lost its text when the label was bold
  (section headers, the services summary, search headers) - labels no longer carry bold and the focused row gets a
  dark shadow; gold headers stay readable on the gold bar; seasons without a poster take the show's; "Specials" no
  longer shows "S0"; radio: Arabic letters the font cannot draw are dropped from mixed names, directory tags hidden,
  redirect addresses resolved (Glglz played after 35 s, now ~20 s); a service check that answered "http 400" shows
  as an error, not "active"; Internet Archive / YouTube no longer listed as "not installed"; IPTV stays "active"
  when one guide source is down; the OpenSubtitles / Ktuvit texts say "off by default" again (4.2.2 had changed them).

## TeleNova 6.5.0 (V6.5) - sync phase 2 and a new look

- **Sync clock fix**: each device learns its clock offset from the Telegram server, so a device with a wrong clock no
  longer lets old changes overwrite new ones.
- **Keyed list merges**: history, favourites, searches, IPTV / EPG lists merge item by item instead of whole-list wins.
- **Sync passphrase (optional)**: keys and tokens travel sealed in the sync document (`secrets` envelope,
  PBKDF2 + HMAC, Kodi `syncseal.py` and web `websync.js`); the passphrase stays on each device.
- **Kodi sync screen**: TeleNova > Backup & sync > Sync settings - categories per device, the account's devices, the
  passphrase.
- **Web V6.5**: redesign with elevation / 3D cards, a Lite look for weak devices, the ⋯ menu, many fixes.
- **Kodi**: skin depth patch, Russian guide, bug fixes.

## TeleNova 6.2.0 - full sync between Kodi, the apps and the web

The web app and the iOS / Android / Mac apps are now full peers of the build's sync document (Telegram Saved
Messages): settings, IPTV sources, Stremio servers, Real-Debrid and API keys travel both ways through one twins table
(`web/twins.js`), with per-key stamps and the join rule (a new device never overwrites the account). Device-only keys
(screen, theme, network speed, Kodi `lite` / `readahead` / `cache_mb` / `max_mbit` ...) and the Telegram session never
travel; the plain backup carries no keys. Settings > Sync shows the state and "Sync now". Plan: `docs/SYNC-PLAN.md`
(phase 2: optional sync passphrase, keyed list merges).

## TeleNova 4.2.0 - send my setup to another device

**Pairing** (TeleNova > Backup & sync): set the build up once, then a new device on the same network gets everything
with no typing on a remote.
- New device: "Receive setup from another device" - it waits, announces itself on the network and shows its name and
  address. Configured device: "Send my setup to another device" - finds it (or takes the typed address).
- Both screens show the same 6-digit code; the viewer confirms on both. The code comes from an ephemeral
  Diffie-Hellman exchange (RFC 3526 group 14) with a commitment, so a device in the middle shows two different codes
  (it matches once in a million). Everything after it is encrypted and authenticated (SHAKE-256 keystream,
  HMAC-SHA256 per frame and sequence). Python standard library only: works on Windows, Android, iOS, macOS.
- What is sent: every syncable setting of the hub, the Telegram engine and All_Subs, the users and their lists.
  **Never the Telegram session**: the new device gets a login of its own - it sends a login token through the channel
  and the configured device approves it (`auth.acceptLoginToken`); a two-step password is typed on the configured
  device. After that the continuous sync takes over.
- Progress is reported while a slow device applies the setup (131 settings took ~4 minutes on an emulator).

**Fixed in the Telegram engine**
- After "Log out", no new login was possible until Kodi was restarted (the client reused a closed session).
- A QR login could hang (the "accepted" notice fell between two waits) or fail when the account lives in another
  Telegram data centre (`LoginTokenMigrateTo`).
- The configuration file (.tncfg) no longer carries the Telegram session, and an older file's session is not
  restored: one login key on two devices makes Telegram end it on both (BUG-010).

**Checks**: `src/qa/t_pairing.py` 44 checks (RFC vectors, tampering, replay, a man in the middle 5/5, cancel at every
wait, wrong password, slow devices, a port scanner first); a security review by 49 agents upheld 5 defects, all fixed;
live: this PC -> Kodi on an Android emulator with the owner's account (he allowed it; the test device was logged out
again after each run): discovery, the same code on both screens, the setup arrived (131 values), the PC approved the
new device's Telegram login. Live result (17/11, 01:17): discovery by beacon, the same code on both screens (752 998), the setup arrived, the PC approved the new device's Telegram login; the account has two-step verification and the owner was away from the PC, so the password step was not completed live - it is covered by the simulated tests (wrong password, retry, no password). Each device kept its own session, the PC stayed logged in, the test device was logged out again.

## TeleNova 4.1.2 - more channels with their own streams, a guide for every Israeli channel, quiet Telegram

**TV channels**
- Official direct streams (found on the broadcasters' own pages, checked live on 16/11) for channels that played
  only through Idan+: Kan Educational, Kan 11 subtitled, Knesset Channel, Kalkala 10, Channel 16, Kabbalah 66,
  Kabbalah Russian, Reshet 13 and Reshet 13 subtitled. They start faster and do not depend on another add-on. Reshet
  13's direct stream is 720p only, so Idan+ stays first there and the direct stream is the fallback. A second host
  for Hidabroot. Research: `docs/RESEARCH-il-channels-2.md`.
- New channel: Musawa (Arabic, for Arab citizens of Israel).
- Logos ship inside the add-on (`resources/media/logos`, 32 channels) instead of pointing at web addresses that
  come and go.
- Guide: Kalkala 10 matched ("ערוץ הכלכלה"); subtitled feeds show their main channel's programmes; every Israeli
  channel that no guide covers shows "<name> - live broadcast" instead of an empty row. A channel's own guide id is
  never replaced, so a guide that is down for one refresh takes its place again by itself. The guide file is now
  always valid XML (a bare "&" in a free guide or in a translated title made it unreadable for strict readers).
- Live audit of the Israel group (`src/qa/t_il_audit.py`): 41 channels, 0 missing logos, 0 without programmes
  today (was 20).

**Telegram engine**
- Quiet mode (on by default, setting in the engine): a chat the engine writes to (a bot asked for a title) is
  muted and its answers marked as read, a channel joined because a bot demanded it is muted and archived - a search
  no longer makes the phone ring or leaves unread counters. Searching itself is unchanged.
- Archived chats are searched and listed too (most viewers archive their sources); the chat list reads every chat.

**Web version 4.2** - see the Web version section above.

**Checks**: engine 25/25, Real-Debrid 10/10, web suite (documents byte-identical to the build's Python in both
directions, Kodi + browser on one account), guide XML and filler tests; a review by four independent agents with
three skeptics per finding upheld two defects in the new guide filler - both fixed before release (ids were being
replaced while a guide was down; Hebrew names could collide). Not tested: a real Telegram login inside a browser,
quiet mode's mute state read back from Telegram (the only way would run a second copy of the session, which can
log the account out).

## TeleNova 4.1.1 - Idan+ can no longer wait for ever; backups without device files

- **The hang of 16/11.** Kodi stopped responding while Keshet 12 and then Reshet 13 were being opened through
  Idan+. Every request of Idan+'s `common.OpenURL` was made without a time limit: when a broadcaster's server does
  not answer, the add-on waits for ever, the channel never opens and its Python threads pile up. `idanpatch.py` now
  gives every one of those requests a limit (12 s, 20 s for the scraper call) - at service start and in the build -
  so a channel that cannot be reached fails cleanly and TeleNova's failover / "not available right now" takes over.
  The hang itself could not be reproduced (three clean playback rounds); with YouTube out of the picture the eight
  main channels started 32 times out of 32 in 6-23 s (`qa/t_tv_rounds.py`).
- **Backups hold no device files.** Made from a real profile, the ordinary backup carried the Telegram engine's
  downloaded libraries (built for the device they were fetched on) and compiled files: 487 files. They are left out
  now - 68 files, 2.6 MB. `port.json` is left out too.
- **Full backup on installs that were updated through the repository.** They had no list of the build's add-ons,
  so "add-ons installed on top" was always empty. The list now also travels with the hub
  (`resources/build_addons.txt`, written by the build script).
- **Users, live.** `qa/t_users_live.py` drives the real screens: a second user is created with the on-screen
  keyboard, starts with empty lists while the first user's 99 history entries wait aside, switching back and
  deleting work, the profile ends as it began.
- The 4.0.4 per-device sync (one zip per device, a question at start) that 4.1.0 replaced was removed from the code
  and its tests (`cloudsync.py` 365 -> 123 lines).

## TeleNova 4.1.0 - users, continuous sync between devices, full backup with add-ons

- **Users** (`users.py`, hub > Users): every user has their own history, favourites and search history; service
  logins and settings belong to the household. Create, switch, rename, delete; which user is active is each
  device's own choice.
- **Continuous sync, nothing to press** (`autosync.py`, `syncdoc.py`): every device logged in to the same Telegram
  account runs one small round about every 90 seconds - users, each user's content, the settings of the hub, the
  Telegram engine and the subtitle add-on (keys, service logins, choices), IPTV sources. No question, no restart:
  settings are written through Kodi and take effect at once, lists are merged. A new device needs its Telegram
  login only. On by default (it can be switched off in the same screen); the document is one sealed file in the
  account's own Saved Messages, the Telegram login itself is never in it, and neither is what belongs to one
  device (the PC server's address, debug switches, ports).
  The merge rules keep everybody's changes and give the same result on every device whatever the order: union for
  history / favourites / searches (later use wins, removals and clearings travel as marks), last change wins per
  setting, and a value a device never changed carries time 0 - so a freshly installed device takes everything and
  never pushes its empty defaults. `qa/t_syncdoc.py` merges four random devices in all 24 orders, 60 rounds;
  `qa/t_autosync.py` runs the real loop with two and three devices against a stand-in cloud (new device, changes on
  both sides at once, the account unreachable, a user deleted elsewhere, no writes while idle).
- **Full backup** (`backup.py`): besides the ordinary file (settings, logins, users, content) a full one that also
  holds the data of every add-on and the add-ons installed on top of the build; after a full restore they are
  registered and switched on at the next start. A backup can never replace an add-on the build ships
  (`allowed_addon_member`), and the viewer is told before add-ons are written.
- **A backup into any user**: "favourites, history and searches only - into the user ..." merges the personal
  content of any backup file into the active user without touching anything else and without a restart.
- **Search**: the same file uploaded separately to several channels (same name, same size to the byte) is one
  row; the other copies become its mirrors (`hints.merge_same_files`).
- Docs: `docs/ARCHITECTURE.md`, `docs/BUGS.md` (31 recorded defects, 6 open), `docs/WEAKNESSES.md`,
  `docs/QA_MATRIX.md`.
- Not added: Meir TV and 103FM (YouTube, daytime only) - on a day YouTube bot-checks the address its add-on needs
  30-65 s per video, so no further YouTube-based channels for now.

## TeleNova 4.0.8 - the new design from the first frame, AI subtitles in Hebrew only

- **Lists no longer open in one design and jump to another.** Every list opened in the skin's first view and was
  switched a moment later by a command the add-on sent after the list was already on the screen
  (`Container.SetViewMode`); that command is gone. The skin picks the view while the list loads
  (`skinpatch.default_views`): the wide-picture view is valid for episodes and single videos only, every other list
  (menus, films, series, seasons) takes the details view. Measured in Kodi by sampling the view every 0.15 s
  (`qa/t_view_live.py`): menus, film lists, series lists, seasons and episodes show one view from the first sample
  on. A view the viewer picks by hand is no longer overridden at the next open.
- **AI / machine subtitles: Hebrew only** (`mtrans.hebrew_only`, used by the add-on and by the PC subtitle
  server). An engine sometimes hands a line back untranslated - Gemini skips one, Google returns the source, the
  last resort kept the original on purpose - and the subtitle jumped between Hebrew and English / Russian. Every
  translated line is now checked: a line that is not Hebrew is translated again on its own (the job's language
  first, then auto-detect), and one that still is not Hebrew is not shown. Gemini's instructions say so too.
  Checked against the real engines: three foreign lines came back in Hebrew. `qa/t_hebrew_only.py`.
  The PC server files (`nova_subs.py`, `live_restream.py`) are not part of this repository; they were patched on the
  owner's PC with dated copies next to them.

## TeleNova 4.0.7 - search history, suggestions while typing, a clearer Telegram account screen

- **Suggestions under the search box** (`searchhist.py`, `skinpatch.keyboard_complete`): the skin's on-screen
  keyboard has a suggestion panel that nothing fed (it waited for an add-on the build does not carry). TeleNova
  feeds it: with nothing typed the latest searches, while typing the earlier searches that contain the text first
  and then titles from the catalogue, the best known first (Hebrew and Latin). A press puts the suggestion into the
  box; the keyboard stays open. Only in SEARCH boxes - a search sets a window property while its keyboard is open -
  so what is typed into a key, address or password box is never looked up and never stored.
  Played live (`qa/t_kb_live.py`): typing "matr" lists The Matrix first, "פאו" lists פאודה; the panel is reached
  with the arrows and a press fills the box.
- **Search history**: every search of the hub and of the Telegram engine is remembered (60, newest first, one
  entry per text). A new "Search history" screen repeats a search with one press, removes one from the context
  menu, or clears all. The history is part of the setup that follows the account.
- **Telegram account screen**: the state on top in one line (connected as ... / not connected / API details
  missing), then the two ways to log in as numbered rows that say what happens in each ("phone number > code from
  the Telegram app > two-step verification", "QR code - fastest, no typing") with the steps in the side text, then
  Real-Debrid, settings and backup, tools - each under its own heading.
- Tests: `qa/t_searchhist.py`, `qa/t_kb_live.py`.

## TeleNova 4.0.6 - Telegram login by phone that can be finished, YouTube live as TV channels

- **Login by phone number, step by step** (`tgauth.py`, engine `send_code` / `resend_code` / `sign_in` /
  `sign_in_password`, `router._phone_login`): number -> the code Telegram sends to the app on another device (or by
  SMS) -> the two-step verification password -> connected. Before, every mistake - a mistyped code, a wrong
  password, a number without its country code - ended the login with a raw error, and the next try asked Telegram
  for a new code; Telegram limits code requests per number, so after a few tries the number was blocked for hours.
  Now a code is asked for once and stays valid: a wrong code or password is typed again, a local number
  (`054...`) is accepted, the screen says where the code went, an empty code field offers "send it another way"
  (SMS / call, when Telegram allows it), the password prompt shows the account's hint, and a block is reported with
  the time to wait and the note that the QR login is not affected. Codes and passwords never reach the log.
  Verified against the build's Telethon (error classes, code delivery types); `qa/t_tgauth.py` runs the whole flow
  against a stand-in Telegram. No real login was run - a test would spend the owner's code requests.
- **A broadcaster's permanent YouTube live broadcast as a TV channel** (`ytlive.py`): the list keeps the channel
  (`yt:UC...`), the video that is live now is looked up when the channel is opened (no API key), and it plays
  through the YouTube add-on. Three official streams added and played in Kodi: Western Wall live cameras, Lev
  HaMedina 91FM studio video, Kol Chai Music clip channel. 36 Israeli channels with licensed sources.
  `docs/RESEARCH-il-channels.md` lists what was checked: the public free lists hold nothing more that is licensed
  (the rest are restreams of pay channels), and the official YouTube channels of news sites and radio stations
  broadcast by day only - they could not be verified at night and are listed there for a daytime check.

## TeleNova 4.0.5 - better lists: Hebrew names, synced subtitles, dead links remembered, faster search

- **A bot that rarely answers no longer holds every search.** A one-series bot that had answered once in six
  requests was still asked for every title and each search waited 11 s for it. A bot with at least four requests
  and one answer in four or fewer now rests for 30 days (it is still asked first for the series it is named after).
  Measured on the real account: an episode search 25.5 s -> 10.3 s, a film 16.9 s -> 4.1 s.
- **Hebrew names from Wikidata** (`hints.py`, keyless): the Hebrew label and spelling variants of the title by its
  IMDb id join TMDb's translations as search names. Asked in the background, kept 30 days.
- **"A Hebrew subtitle in sync exists"** (Wizdom, keyless): the release names that have a Hebrew subtitle for the
  film / episode are compared with every source; the same release, or the same group and source, gets a few points
  and the mark "Wizdom" in the list. A ranking signal only - never a reason to drop a file. A bare "Title.1994" is
  not a release and marks nothing.
- **Real-Debrid links that cannot be played are remembered** (`realdebrid.py`): a file Real-Debrid refuses
  (`infringing_file`) is left out of the lists for 30 days, a torrent that turned out not to be there for 6 hours.
  Network and login failures say nothing about a link and are not remembered. The file keeps hashed names only -
  never a link or the account's key.
- **The length of the very episode.** The link test compared a file with the series' usual episode length; it now
  uses the length of the wanted episode (TMDb season data), and a file far longer than it (several episodes glued
  together, a film under the episode's name) is listed last and marked.
- Tests: `qa/t_hints.py`, a fourth rule test in `qa/agentC/test_botrules.py`, `qa/t_find_live.py` (a real search
  through the running engine).

## TeleNova 4.0.4 - every service on one screen, a setup that follows the Telegram account

- **Services and connections** (`services.py`, hub > Accounts): one row per service with its state - active, off,
  API key missing, login needed, needs setting up, error (with the reason) - and a summary line. One press opens what
  can be done: switch on / off, connect, type the key, open the page that issues the key in the device's own browser
  (`weblink.py`: Windows, Android, macOS, Linux; the address and a QR code are always shown for boxes without a
  browser), test now. The checks run in parallel: the screen opens in about 2 s.
- **Three optional services, all off by default.**
  - *StremThru* (`stremthru.py`): asks a StremThru instance which torrents Real-Debrid really has, file by file, and
    lists those the index did not mark. The Real-Debrid key is sent to that instance - the viewer is told before
    switching it on. API verified against the project's docs and source; not exercised with a real key.
  - *OpenSubtitles ID* (`opensubs.py`): the file fingerprint (first + last 64 KB) of the few best Telegram files
    whose identity rests on the name alone; another film / episode is dropped, a match is marked certain. Needs the
    viewer's free API key. Not exercised with a real key.
  - *Ktuvit, own account* (`ktuvitauth.py`, All_Subs guard v18): the viewer's account instead of the add-on's
    shared one. The site's own password encoding was read from its login script and reimplemented (PBKDF2 + AES-CBC
    + SHA-256, standard library only); the plain password is never stored. Not tested against a real account.
- **The setup follows the Telegram account** (`cloudsync.py`, engine `cloud_*` RPC): settings, keys, service
  logins, IPTV lists, favourites and history as one sealed file (18 KB) in the account's own Saved Messages; one
  file per device. A device uploads after a change (at most every 10 minutes), and offers a newer setup of another
  device at start. A new device: log in to Telegram, answer "yes". The Telegram login itself is never in that file,
  nor anything that belongs to one device (caches, downloaded libraries, device type). Off until switched on.
  Upload, list, download, replace and delete were run against the real account (`qa/t_cloud_live.py`).
- **Export / import with everything** (the Telegram login too) is on the same screen, in the backup menu and in the
  Telegram engine's account screen.
- Tests: `qa/t_services.py` (states, sync decisions, restore, what the synced copy holds, the Ktuvit patch),
  `t_stremthru.py`, `t_opensubs.py`, `t_ktuvitauth.py`, `t_cloud_live.py`.

## TeleNova 4.0.3 - subtitled feeds

- Four more licensed channels: the broadcasters' feeds for the hard of hearing of Kan 11, Keshet 12, Reshet 13 and
  the Knesset channel (33 channels with licensed failover, all played in Kodi).

## TeleNova 4.0.2 - Kodi closes at once, heavy files out of the list, 29 licensed Israeli channels

Every add-on of the repository carries the same number from now on (hub, Telegram engine, wizard, repository).

- **Leaving Kodi after Telegram playback.** Kodi waits for every thread of an add-on; the threads of the local
  streaming server sat in a socket read that Windows does not wake with `shutdown()`. The server now keeps the open
  connections and releases the handles themselves (`socket.close(sock.detach())`), stops the Telegram client with a
  3-second limit and cancels the reads in flight. Measured: Kodi's process ends 14 s after "exit" (before: it never
  ended and had to be killed). `qa/t_exit.py`.
- **Files that cannot play cleanly are not offered.** The account's real rate is measured (4.3-4.5 MB/s without
  Premium). A Telegram file whose data rate is above 80% of it (about 29 Mbit/s) would stall, so it is left out of
  the list - before and after the probe. Two 4K HDR files under the limit were played from Telegram with no stall,
  so 4K as such stays. Other sources: new setting "heaviest file" (`max_mbit`, 40 Mbit/s, 0 = no limit).
- **Bots, tested against the account's real bots** (23 bots, 6 with video). A bot named after a series is asked
  first and in its own words ("עונה 5 פרק 20" - it delivered the file), and is not asked for other titles. A bot that
  gave nothing in two tries rests for 30 days; a bot the viewer marked is always asked. `qa/agentC/test_botrules.py`,
  `qa/t_bots_live.py`.
- **Israeli channels: 14 -> 29 with licensed failover.** What Idan+ carries and really plays is now in the channel
  list whether or not a free playlist brings it: Kalkala 10, Channel 16, Kabbalah 66 and its Russian channel,
  Reshet's comedy / vacation / reality channels, Keshet's Eretz Nehederet / Savri Maranan / comedy / drama / music /
  food channels, 100FM Radius and 89.1FM video. A channel a playlist also carries keeps that stream, between the
  broadcaster's own and Idan+ (`live_extra.json`). All 29 were played in Kodi (`qa/t_live_keys.py`); Big Brother 26,
  Musayof, Ynet Live and the Sport 5 site broadcast did not start and were left out. Paid cable and satellite
  channels have no licensed free source and stay out.

## TeleNova 4.0.1 - Hebrew subtitles: the text decides, not the label

- **What is inside the tracks** (`subprobe.py`): at the start of a film the subtitle tracks of the file itself are
  read (the Matroska track table, then stretches of the file until every text track has shown what it is - 2 to 10 MB
  in practice, 24 MB at most). Each track gets a verdict: Hebrew text, another language, broken encoding, empty,
  picture subtitles (cannot be read), unknown. A track labelled Hebrew that holds English, is empty or is saved in a
  wrong encoding no longer stops the search; Hebrew in a track without any label is found and switched on; a full
  Hebrew track that only carries the "forced" flag (uploaders set it so that players show the track) counts as full.
- **The decision** (`subprobe.decide`, `service.py` `verify_embedded`): Hebrew inside -> that track is switched on,
  nothing is searched or generated. No Hebrew inside -> the search (All_Subs) and the AI generation run as before.
  All_Subs waits for the verdict (`subspatch.py` guard v17, Window property `NovaTV.HebInside`: wait / yes / no).
- **Subtitles burned into the picture** (`hardsub.py`): three frames of the playing film (the lower third) are
  shown to Gemini - is there subtitle text in the picture, in which script; up to three rounds, an answer counts
  only when two frames agree. Burned-in Hebrew -> the subtitles that were added are switched off again. Burned-in
  subtitles in another language -> the Hebrew subtitles are shown on an opaque black box (Kodi's subtitle
  background); the viewer's own style is saved and put back when the film ends, also after a crash. Without a
  Gemini key only the file name is a hint ("HebSub", "ת.מ", "HC", "KORSUB") and nothing is switched on its strength.
- **Engine 4.0.1** (`stream.py`): TeleNova's own short reads are answered at once (the check took 25 s behind the
  player's buffering, 2.6 s now) and never count as the picture.
- **Checked in Kodi on real Telegram files**: a film with a Hebrew track -> "yes" after 2.6 s, track on; an episode
  whose only track is English -> "no", Hebrew subtitle fetched; a "HebSub" release with no tracks -> Hebrew seen in two
  of three frames after about a minute, the fetched subtitle switched off. Not exercised on a real file: the black
  box for foreign burned-in subtitles (unit-tested only), MP4 text tracks (the label still decides there).
- Tests: `src/qa/t_subprobe.py` (16 cases on Matroska files built in the test, plus `live` on real files),
  `src/qa/t_hardsub.py` (22), `src/qa/t_subs_kodi.py` (inside Kodi).
- Research for the next steps: `docs/RESEARCH-device-transfer.md` (set up once, restore on every device - design
  chosen, not implemented), `docs/RESEARCH-sources.md` (finding / checking / verifying links - shortlist and open
  questions), `docs/DESIGN_PRINCIPLES.md` (35 binding design rules for the skin).
## TeleNova 4.0.0 - Telegram playback and search, measured against a real account

Everything below was measured with a logged-in (non-Premium) Telegram account, outside Kodi (`src/qa/tg_bench.py`)
and inside it (`src/qa/tg_play_test.py`: plays a file, jumps three times, counts the time the picture stands still).

**What limits a Telegram stream (findings)**

- A part of a file nobody read lately arrives at about 4.3 MB/s whatever is done: 2.2 MB/s with one request at a
  time, 3.8 with two, 4.2 with four, 4.3-4.5 with eight or twelve, on one connection. More connections add nothing.
- Parts that were read a moment ago arrive at 7-9 MB/s, and that is what Telegram answers with `FLOOD_WAIT`
  (1-3 s without a byte): the account is held to an average rate.
- A request that was cancelled after a seek is still answered by the server; the engine did not count it.
- Kodi keeps several connections of one film open (the picture, the index at the end, and after a jump the old
  position, which it goes on reading slowly). They shared the stream equally.
- On a PC that also runs the AI subtitle server, its ffmpeg opens the same film a few seconds into playback and
  downloads all of it next to the picture.

**Engine (`plugin.video.telescope` 4.0.0)**

- `tgclient.py`: one counter of what is really on the wire (a cancelled request keeps its slot until its answer
  came; one that only waited costs nothing), a queue in which the part a player is blocked on goes first, a
  self-imposed rate (a non-Premium account starts at 4.5 MB/s, a flood wait lowers it, 10 clean seconds raise it),
  a second request when the player's part is not answered in 3 s, four requests side by side instead of eight.
- `stream.py`: after a seek only what was not sent yet is given up - what is on its way is finished and cached;
  an older connection stands back only while a newer one is really pulling data; a reader that is not Kodi's
  player (ffmpeg of the subtitle server) gets what the player leaves over; connections are closed when Kodi
  exits. One log line per connection says what was delivered and how evenly (`served N MB ...`), plus
  `slow answer from Telegram`, `the engine was held up`, `Telegram asked to wait ... paced to ...`.
- Heavy file (3.6 GB, 1080p H.264) in Kodi, same test before / after: picture back after a jump in 4.8-9.9 s /
  1.8-3.9 s; picture standing still in the 15 s after a jump 3.4-7.5 s / 0.0-0.5 s; start 4.3 s / 2.9-3.4 s.

**Search**

- The engine never read the TMDb token the build ships with (`tmdb_token` of TeleNova), so it had no Hebrew or
  Russian names of a title and searched by the English name only. Fixed (`service.py`, `router.py`).
- Telegram's search over all chats returns the newest hits only (measured: a group gave 3 files of a series in the
  global search and 66 from the inside). The chats that showed files of the title, and chats that proved
  themselves in earlier searches (`lib:chats` in the cache), are now searched from the inside (`sources._deep`,
  `tgclient.search_in`).
- More ways of naming an episode are asked for: Hebrew name + `S01E03`, `ע1 פ3`, Latin name + `1x03`.
- The AI no longer holds a search up: names are asked for in the background and waited for 3 s at most, a model
  that does not answer is left alone for ten minutes (`gemini.py`; with a free key `gemini-flash-latest` did not
  answer in 40 s, the Flash-Lite models did in 1-4 s - the light model is now the default).
- A source list made while Telegram was not connected is no longer served after the login (cache key).
- Same four titles before / after (Telegram sources, seconds): 9 in 9.9 s / 14 in 9.6 s; 19 in 19.1 s / 25 in
  8.3 s; 4 in 7.4 s / 25 in 5.4 s; 6 in 7.4 s / 11 in 2.3 s.

**Known and open**

- A 4K remux of tens of GB needs more than the ~36 Mbit/s a non-Premium account gets from Telegram.
- Kodi can still take long to exit right after a Telegram film was played while the AI subtitle server was
  reading it (the server has no way to cancel a job; it keeps downloading the film after playback stopped).
- The first request into a far, never-read region of a very large file sometimes takes 7-15 s on Telegram's side.
- Bots were not exercised against real bots in this round (no bot is written to by the QA tools).
- Guide: new chapter "adding bots, channels and groups to the search" (`guide.html#sources`,
  `TeleNova-sources-guide.pdf`). Research notes on other builds and tools: `src/RESEARCH-kodi-groups.md`.
## Build 3.3.3 - slim notification, home screen on one axis

Skin changes only (`skinpatch.py` in `plugin.video.nova`; applied to the build, and once by the service on boxes
that update from the repository, followed by one skin reload):

- **Notification** (`skinpatch.notification`): Kodi's pop-up is a slim bar in the top right corner - 500 x 100
  instead of 720 x 160 (the visible box is about 76 high), at the top edge instead of 100 below it; both text
  lines have explicit colours.
- **Home screen** (`skinpatch.home_layout`): the menu buttons are centred in the side column (they stood 25 from
  the left and about 80 from the right), the five toolbar icons stand on the same axis at equal distances, the
  update and help icons are drawn at the same visual size as the others, icon and text sit on the vertical middle
  of each menu button.
- Checked on Windows in a 4:3 window (screenshots, arrow-key navigation through the toolbar). Not checked on a
  16:9 screen or during playback, when a sixth toolbar button (full screen) appears.
- QA tools: `src/qa/qa_live.ps1` runs the suites on the profile as it is (`qa_all.ps1` deletes the Kodi profile,
  logins included); `t_rd_live.py` tests Real-Debrid with the logged-in account - 3 titles, 15 sources each,
  9 of 9 links resolved and served video.

## Build 3.3.2 - Paste on the keyboard, configuration transfer, iPhone / iPad

- **Real-Debrid** (engine 3.3.4, `realdebrid.py`): sources = torrents RD already holds (Torrentio index by IMDb
  id; with the key only `[RD+]` cached entries are listed) + the account's own RD cloud (matched by name, the
  episode file picked at play time). Lighter checks than Telegram: index entries for the IMDb id are accepted
  unless the name contradicts the title / episode; no download test while searching; at play the link is
  resolved and a failing one hands over to the next source. Results: **Telegram, then Real-Debrid, then the
  rest**, each group with its own share of the list. Login: RD device code (open-source client id) or a pasted
  token; expired tokens are refreshed. Option to not send the key to the index (then the cache is checked at
  play time through RD itself; a torrent that is not cached is removed from the account again).

- **Paste button** on the build's on-screen keyboard (under voice search): disabled and grey while nothing is
  copied, enabled as soon as text is copied. A press appends the whole copied text; the field is read back and
  restored if it does not hold exactly the expected text - never a partial paste; repeated presses do not hang.
  Kodi itself pastes only on Windows / macOS and only with Ctrl+V; the build reads the device clipboard directly:
  Windows (user32), Android (ClipboardManager through Kodi's own JNI environment), iOS / tvOS (UIPasteboard
  through the Objective-C runtime), macOS (pbpaste), Linux (wl-paste / xclip / xsel).
- **Clipboard history** button: every copied / pasted text, newest first, pin / unpin (pinned stay on top),
  delete, clear (pinned kept). On Android / iOS the system allows reading only when Paste is pressed, so there the
  history records pastes.
- **Telegram configuration export / import** (Account & Status): one `.tncfg` file with every engine setting, the
  Telegram session (no new login on the other device) and the bot choices; optional password (PBKDF2 200k rounds,
  sealed with HMAC-SHA256: a wrong password or a damaged file is refused and nothing is changed).
- **No more offer to install the dedicated BN Stream app** on Android.
- **iOS**: the download page now serves **Kodi 21.3** (official package, repacked as .ipa, content unchanged) -
  the build is tuned for Kodi 21 and several of its settings do not exist in 20.5. Kodi 21.3 for iOS carries
  pvr.iptvsimple and inputstream.adaptive itself (the build's Windows copies are removed on first start) and has
  `ctypes` built in; its OpenSSL lacks the IGE function, so the Telegram engine now uses Apple's CommonCrypto
  (estimated several MB/s; was 0.1). On macOS the engine never loads `/usr/lib/libcrypto.dylib` (Apple aborts any
  process that does).
- Not verified on a physical iPhone / Mac / Android phone: the Apple and Android clipboard paths and CommonCrypto
  were written against the system APIs and checked for symbol availability, not run.

## Telegram engine 3.3.3 (build 3.3.2) - bots, discovery, every link tested, new result rows

**Bots**
- A bot chat is a chat like any other now: it is listed in "My channels & groups" (tagged `bot`), its files can be
  browsed and searched, and the chats of the content bots are searched by name in every search.
- **Bots that send files only on request** are asked for the title while the searches run (`tgbots.py`): the engine
  writes the title (after `/start` when the bot was never opened), reads the answers - including answers the bot
  edits in place (result pages) - takes the video files, presses only the buttons whose text fits the wanted
  film / episode, follows `t.me/<bot>?start=<code>` links to file-store bots and `t.me/<channel>/<id>` links, and
  stops when the bot goes quiet. Inline bots are queried as well; their files play without being sent anywhere.
- Which bots are asked: bots written in the settings, bots switched on in the new **My bots** screen, and - when
  "also ask bots that already sent me videos" is on - bots whose chat already holds a video. No other bot is ever
  written to; Telegram's own service bots are excluded by name. An automatic bot that answered four requests with
  nothing rests for a day; bots that deliver are asked first.
- A bot that demands joining a channel first is reported, not obeyed: the user is asked once ("join and ask
  again?"). Joining without asking is a setting, off by default.
- New settings category **Bots**: on/off, automatic bots, list of bots, bots per search (3), wait per bot (14 s),
  auto-join.

**Discovery**
- "Discover" is a menu: text search, Telegram's **similar channels** for the channels the account already has
  (`channels.GetChannelRecommendations`), and ready topic searches (movie bots, Hebrew, Russian, English, kids).
- A search runs several wordings at once and returns channels, groups **and bots**, ranked (found by more
  wordings, then audience), with "joined" marked; scam / fake / restricted chats are never listed.
- A public channel opens **without joining**; "include in every search (without joining)" adds its @name to the
  pinned chats, which now accept @names and t.me links next to numeric ids.

**Every link tested, the file itself checked**
- The link test covers every source that is listed (it was the first six), all at once - one 128 KiB request per
  link through the client's pacing gate. In the simulated run 15 links are tested in under 6 seconds.
- A dead link whose file also sits in another chat is replaced by that copy and tested again; otherwise removed.
- `mediainfo.py` reads the Matroska / MP4 header from the bytes the test downloads anyway: real duration, picture
  size, video codec, audio and subtitle languages. A "movie" that really runs 4 minutes is removed; Hebrew
  subtitles / audio found **inside** the file are marked with a tick; a missing quality is filled from the real
  picture size; an episode whose inner title names another episode is moved down and marked.
- "Search Telegram files directly" runs as a job with progress: videos only, one row per file, best fit first,
  bots asked, links tested.

**Result rows**
- Source list: line 1 - quality (colour by quality), codec, languages, size, length, test result with the
  measured speed, match percentage; line 2 - where it comes from (bot / channel / group and its name) and the file
  name. The heading says how many links were tested, how many work and how many were removed.
- File lists (chat browsing, free search): clean title with year or SxxEyy, quality tag, size, length, source.

Verified with 23 new unit tests against a scripted fake Telegram (`src/qa/agentC/test_bots.py`: button lists,
file-store deep links, join walls, edited result pages, silent bots, mirrors, samples) plus the 26 existing ones.
Not verified against the real Telegram service: no account is connected on the test machine.

## TeleNova 3.3.1 - defaults tuned against Kodi 21's own source

Every id, value and default below was checked in the Omega branch of Kodi (`system/settings/settings.xml`,
`AdvancedSettings.cpp`, `FileCache.cpp`), not taken from tuning guides - most of those still describe the
`<cache>` section of advancedsettings.xml, which Kodi 21 no longer reads.

- **Adaptive read-ahead** (`filecache.readfactor` 0): 4x while the buffer is empty after a start or a seek, down to
  1.5x when it is full. The cache size still follows the device profile (32-256 MB, at most 64 MB for a 32-bit box).
- **A crash on Android removed.** Kodi announces itself on the local network (`services.zeroconf`, on by default on
  Android); with the network down at that moment the whole app aborted (seen on an Android 15 emulator: SIGABRT in
  `NsdServiceInfo.setHost`). It is off now, together with the search for Windows shares (`services.wsdiscovery`).
  The shipped settings file marked both as "default", so each platform used its own default.
- **Shorter TV guide**: no past day, 2 days ahead (1 on 32-bit boxes, phones and cars) - the guide database and
  every import shrink with it; no pop-up at every guide import; the aerial signal meter is off.
- **32-bit streaming boxes**: menus drawn at 720p (`videoscreen.limitgui`, far less texture memory), menu sounds off
  (they reopened the audio device at every key press), adaptive streams capped at 1080p with a smaller buffer.
- **Cars**: adaptive streams capped at 720p, menu sounds off.
- Audio output mode back to Kodi's default ("optimized"), adaptive streams start at the measured speed instead of
  a fixed 1.5 Mbit/s, the web interface asks for a password when somebody switches it on, no pop-up for every
  add-on update, the build no longer carries the display resolution of the machine it was made on.
- `curlclienttimeout` 15 -> 20 s: Kodi's default is 30 s (not 10, as the old comment said); 15 s cut slow links off.
- A box that updates from the repository gets the new values once: its device profile is applied again.
- All_Subs guard v14 (no subtitle search on a live stream opened by its address) is withdrawn (v16): TV channels
  are already skipped by guard v11, and it was one question less to a player in the middle of a channel change.
- **Known Kodi limit, not fixed:** a play / stop command that arrives while Kodi shows its "busy" dialog for a
  channel that is still opening can freeze Kodi (about one run in three of the zapping test when commands are
  fired into the dialog; 0 of 5 when the test waits for the dialog like a viewer has to). The original 3.2.0
  build freezes the same way. The on-screen menus and a remote cannot send a command at that moment; remote-control
  apps that talk to Kodi directly can.

## Telegram engine 3.3.2 - fast decryption on Android (the real cause of the freezing)

- On Android the engine found no reachable OpenSSL and decrypted block by block in Python: the status line said
  `pycryptodome, 0.1 MB/s` and a video froze every few seconds. The engine now carries its own AES-IGE library
  for Android as well (`resources/bin/android-*/libtnige.so`: ARM 64-bit with the CPU's AES instructions, ARM
  32-bit, x86, x86_64 - built from `src/native/tnige.c` with the NDK).
- Kodi's data folder is on shared storage, where Android refuses to load code from; the library is copied to
  Kodi's private folder (where Kodi puts its own binary add-ons) and loaded from there. Both candidate files for
  the process's pointer size are tried, and a self-test against the Python implementation runs before it is used.
- Checked: all four Android builds give exactly the output of the Windows build that was verified against
  OpenSSL (run on Android 15 / 16 emulators); inside Kodi 21.3 for Android the status line changed from
  `pycryptodome, 0.1 MB/s` to `tnige-armv8, 5.0 MB/s` on an emulator that translates ARM code (a real ARM device
  is much faster). Not yet run on a physical device.
- When the library cannot be loaded, the reason is written next to the speed in the log and in
  Telegram > Account & status > Connection status.

## Telegram engine 3.3.1 - playback that froze every few seconds

- The player often keeps two connections to one file (the picture, and the index at the end of the file). Since
  3.3.0 every new request cancelled the read-ahead of the other connection: data already being downloaded was
  thrown away and asked for again. Read-ahead is now cancelled only when no open connection needs it.
- Telegram answers too many file requests at once with a flood wait. Each request used to sleep by itself while
  the others kept asking, which kept the limit alive. One shared gate now holds every request for the time
  Telegram asks, the number of requests sent side by side is halved (never below 2) and grows back slowly.
- Every stall longer than 4 s and every flood wait is written to Kodi's log with its reason
  (`slow chunk ...`, `Telegram asked to wait ...`), without switching debug logging on.
- Not verified against a real Telegram account (unit tests with a simulated client only).

## 3.3.0 - fast Telegram decryption on Windows, cleaner build

- **Telegram engine on Windows:** Kodi for Windows has no reachable OpenSSL, so chunks were decrypted block by block
  in Python at about 0.2 MB/s. The engine now carries its own small AES-IGE library (`resources/bin/win-*/tnige.dll`,
  AES-NI when the CPU has it, checked against OpenSSL): about 350 MB/s inside Kodi.
- **Removed from the build (about 24 MB unpacked):** the modified copy of Estuary (Kodi's own stays as the fallback
  skin), Python modules nothing uses (beautifulsoup4, soupsieve, dateutil, future, html5lib, kodi-six, routing, six,
  webencodings), music-library scrapers, and the old POV wizard's icons, screenshots and files.
- **Favourites:** the entries that opened removed add-ons (anime, POV wizard, quick update, speed test, favourites
  order) are gone; boxes that update from the repository get the same clean-up once.
- **Embedded Hebrew subtitles are recognised properly.** A Hebrew track is found by its language code *or* by its
  name ("Hebrew" / "עברית" on a track marked `und` - common in Telegram uploads), and the track list is read until it
  stops changing (up to 8 s) instead of giving up 1.5 s into the video. With a full Hebrew track the subtitle add-on
  (All_Subs, guard v13) does not search at all; without one it searches as before. A *forced* Hebrew track (foreign
  lines only) does not count as subtitles of the whole video.
- A live stream opened by its address (not through the TV service) is not searched for subtitles (All_Subs guard
  v14, same rule in TeleNova), and All_Subs no longer fills the log with `EXCEPTION: Kodi is not playing` lines
  after a video is closed quickly (guard v15).
- **Backups:** restoring a backup or a locked profile made on an older build skips the settings of add-ons the build
  no longer has and drops favourites that open them. New backups no longer include All Subs Plus and Magneto.
  `src/tools/nvp_clean.py` removes the same from the two shipped encrypted profiles (asks for their password).
- No more `Unknown addon id` errors (`plugin.video.pov`, `plugin.video.telemedia`) in the log.
- **Wizard 3.3.0 - it works again.** The wizard asked for `xbmc.python` 3.1.0; Kodi 21 has 3.0.1, so Kodi kept it
  disabled and it could not be installed from the repository. Fixed, and TeleNova repairs and switches on a wizard
  that is already installed. "Update" no longer replaces the viewer's own Kodi favourites / sources / passwords;
  "Fresh install (wipe everything)" now really removes the old settings folders (it left all of them, accounts
  included).
- **Skin buttons that did nothing:** "replace source" in the player and Play / seasons / episodes in the information
  window open the same title in TeleNova; "search by year" opens the year list; items with no TeleNova counterpart
  (collections, people, Trakt lists, the POV wizard's skin switch) are hidden.
- **Device profiles, chosen by themselves.** At the first start the build recognises the device and applies its
  profile: Windows computer, streaming box 64-bit, streaming box 32-bit (small cache for the weak boxes), Android
  phone / tablet, Android car screen, iPhone / iPad, Mac. Each profile needs two independent signs that agree, the
  device is read three times and all readings must match - only then is it applied without a question; otherwise
  the viewer is asked with the best guess first. Change it any time in TeleNova > Device type.
- **Safer data:** favourites / history are never overwritten after a failed read (retry + `.bak` copy), caches and
  the channel list are written atomically, a restore accepts only settings files, new backups carry no Google
  Drive sign-in, unlocking a profile no longer needs 150-200 MB of memory.
- **Telegram engine:** reconnects by itself after an outage, answers at once after Kodi starts, no duplicate chunk
  downloads, a seek drops the old read-ahead, results are no longer cut to the 6 tested links, link speed is
  measured correctly, the stream address carries a signed token (other programs on the device cannot read it), API
  keys never reach the log, better file-name rules (trailers, Russian season / episode words, COMPLETE, Heb.Dub).
- **Defaults:** the remote-control port no longer listens on the whole network, Hebrew subtitle files in
  Windows-1255 display correctly, "play next" only for series, original audio language, a "trending this week" row
  first on Movies and Series, POV / DarkSubs names replaced, the skin's widget database rebuilt for TeleNova.
- **Quieter and lighter:** no error box for a stale link, no status collection at start in light mode, slower
  polling loops, a channel that failed is tested again and comes back, empty lists say so.
- `guide.html` rewritten for 3.3 with screenshots, the device profiles and "the most content from Telegram".
- **Faster:** a season's episode list with missing Hebrew descriptions opens in about 4 s instead of 10-15 (the
  translations run side by side); radio lists are answered from a 6-hour cache and retried once when every mirror
  refuses right after start; the Telegram engine's menus open about a second sooner.
- The build package is one file again: `build/TeleNova-3.3.0.zip.part0` (99 MB, was 111 MB).

## 3.2.0 - light build for average and weaker TV boxes

- Removed (and switched off on boxes that update): All Subs Plus (a second automatic subtitle search at every
  start of a video), its plugin cache service, Unpause Jumpback, keyboard autocompletion.
- Light mode (TeleNova setting, on by default): no news ticker, no topic pre-loading, no periodic stream checks,
  no status table at start; backups, Drive sync, IPTV and guide refresh wait until nothing is playing.
- A video is never paused at its start for subtitles unless the setting is turned on again.
- Memory: Kodi video cache is an eighth of the memory (64 MB on a 2 GB box, was 128), the Telegram engine keeps
  48 MB of chunks (was 128).
- Telegram engine: looks for OpenSSL inside Kodi's own library on Android; measures the decryption speed and shows
  it on its status page, with a notice when the device is too slow for heavy files.

## 3.1.1 - subtitles at the start of a video

- A video with its own Hebrew subtitle track: the track is chosen about a second after the start and **nothing is
  searched** (TeleNova, and All_Subs through guard v12).
- Without one, the video is no longer paused while subtitles are looked for. It was paused for up to 25 seconds
  and then waited for an AI subtitle server that a TV box usually cannot reach; now the server gets one 1.5-second
  check, and only when it answers (and the setting asks for it) is the start held.
- Streams of the Telegram engine are local to the box, so the AI server on another machine is not asked for them.
- Player calls made while a video closes can no longer raise inside the subtitle check.

## 3.1.0

- **TeleNova** is the new name of NovaTV. The Telegram engine stays a separate add-on with its own settings, and
  TeleNova uses it everywhere: search all sources, Movies > Search, Series > Search, and every movie / episode.
- **Links like Telemedia:** choosing a title opens one list - Telegram links first (matched by TMDb id, exact
  season and episode, tested), then the other sources. When nothing passes the strict rules the close matches are
  listed, marked `?`.
- **POV removed.** The build no longer contains POV, its repository, or the add-ons that gave no content
  (version check, speed tester, Archive.org add-on, Vimeo, Dailymotion, Red Bull TV, Formula 1, Motorsport Hub,
  Documentary Heaven, Films For Action, ESA, FOSDEM, media.ccc.de, TekThing). The skin's POV links (search, home
  rows, season and episode buttons) point at TeleNova; POV favourites were removed. A box that updates from the
  repository gets the same change once, with a backup copy of every file it touches (`*.pre-telenova`).
- **Faster search:** one Telegram request per query instead of two, a Telegram rate limit fails that one query
  instead of freezing the search, 12-second limit, slow stragglers are not waited for, AI and the channel list
  never hold a search up, link test reads 128 KB. The link list opens as soon as Telegram answered; other sources
  get a few seconds at most.
- **Stability:** a slow box can no longer turn real matches into "nothing found"; an unexpected answer of the
  radio directory no longer breaks the search page; first-run setup of the Telegram engine installs `pyaes` from
  its source archive and retries downloads; the engine installs PyCryptodome for faster decryption.
- **Build:** `build/TeleNova-3.3.0.zip.part0` (one or more parts, each under GitHub's 100 MB limit), joined and checked by
  the wizard and by the Windows installer.

## Notes

- `build.json` lists the parts of the build package and its SHA-256. No APK files are kept in this repository.
- TeleScope AI keeps its own settings screen (login, Chiko Media, Gemini); NovaTV only links to it.
- Content availability depends on the services and Telegram chats each user has access to.
