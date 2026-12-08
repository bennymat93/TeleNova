# BN Stream V10 - Phase 1 findings (short)

One row per finding: where it comes from and which V10 decision it changes. Detail: `phase1/11-ui-and-kodi-engine.md`
(R11), `phase1/13-debrid-torrent-playback.md` (R13). Marks: **F** fetched page, **S** search snippet only,
**C** read in this repository, **I** inference, **N** not verified.

| # | Finding | Source | V10 decision it changes |
|---|---|---|---|
| 1 | Real-Debrid allows 250 requests / minute; refused (429) calls count too | F: api.real-debrid.com docs (R13 s1) | Token bucket of 100 / minute per device (two devices share one account), priority press > pre-resolve > background; on 429 stop RD for 30 s and fall back |
| 2 | `/torrents/instantAvailability` is not in the official docs; error 37 = disabled endpoint | F docs; S for "disabled Nov 2024" | Never call it. Availability comes from the account's torrent list, add-on hints and an add-probe of at most the top 3 rows |
| 3 | RD refuses some cached files with error 35 ("infringing file") | F: ElfHosted post (R13) | "Cached" is not "playable": 35 is a per-item failure, remembered 30 days, the next candidate starts. The readiness mark is shown only from a real verdict |
| 4 | RD link lifetime, active-torrent limit and concurrent-stream rules are undocumented | F docs (absence) | Keep a resolved link 10 minutes or until the first 403 / 404 / 410; cap kept torrents at 6; measure on the owner's account (live run) |
| 5 | RD device-flow auth: `expires_in` on the token, refresh token valid until revoked | F docs; C `web/rd.js:176-220` | Proactive refresh 5 minutes before expiry on Kodi too (web already does it) |
| 6 | AllDebrid has no instant check any more; Premiumize has a batch `cache/check` and answers errors with HTTP 200 | F | Other debrids sit behind one `cacheHint(hashes[])` adapter; always read the JSON status, not the HTTP code |
| 7 | TorBox, Debrid-Link, StremThru, Torrentio, MediaFusion docs could not be read | N | No V10 behaviour depends on them; the Stremio stream shape stays an inference to verify in P1 |
| 8 | RTN (rank-torrent-name) is MIT; default weights are small (repack 5, proper 4), title threshold 0.9 | F | Ranking terms and the 0.9 title match are starting values in `linkspec.json`; all weights tunable, none measured |
| 9 | Comet and TorrServer are GPL-3.0; WebTorrent is MIT | F | GPL code is never copied; TorrServer is used only as a separate process over HTTP |
| 10 | Umbrella, Fen-light, POV, Seren, a4kScrapers, ResolveURL: licences and ranking code not read | N (brief item not done) | Ranking weights are our own starting values; optional research step RS (PLAN D13) |
| 11 | libtorrent `set_piece_deadline` orders pieces by deadline; 8 priority levels | F | Deadline mode is preferred where an engine exposes it; TeleNova bundles no engine, so this is a requirement on the TorrServer / Torrest adapters, unverified for them (N) |
| 12 | WebTorrent in a browser reaches only WebRTC-seeded torrents and fully supports only mp4-family files | F | WebTorrent playback is not a V10 engine; hiding its rows waits for owner decision D2 |
| 13 | Chrome MKV support unconfirmed; HEVC on by default since M107 but hardware-dependent; ManagedMediaSource on Safari is experimental | S / F mixed | No static codec table: a runtime probe (`canPlayType` + `decodingInfo`) feeds the device profile used by ranking; per-browser tables are missing (N) |
| 14 | DTCG token format 2025.10 is a Community Group report, not a W3C standard; supports OKLCH | F: W3C | Tokens in DTCG shape, compiled by our own stdlib Python generator (no Node toolchain); Kodi gets hex ARGB |
| 15 | WCAG 3 is a Working Draft with no fixed contrast algorithm | F: W3C | WCAG 2.2 ratios are the gate (`tokens_build.py --check`); APCA only as an advisory number |
| 16 | Material motion tokens: 50-1000 ms, standard easing `cubic-bezier(0.2,0,0,1)` | F: material-web | Three durations 150 / 250 / 400 ms, cubic ease-out, no bounce |
| 17 | Kodi tweeners include cubic / quad ease-out | F: Kodi Omega source | Motion tokens map 1:1 to Kodi `tween="cubic" easing="out"` |
| 18 | Kodi text shaping is LTR-only with no font fallback; bidi runs per line after wrapping; no variable-font axes | F: Kodi Omega source | Bundle static Rubik Regular / Medium / Bold; titles on one line; readiness shapes are textures, not glyphs |
| 19 | Rubik is the only checked family with Hebrew + Latin + Cyrillic; all checked families are OFL | F: google/fonts METADATA (full OFL text not read) | Rubik on both targets; today web has no `@font-face` and Kodi no bundled font (C `web/style.css:1136`) |
| 20 | Add-on WindowXML windows use the active skin's fonts; whether they see the add-on's colours / includes is unverified | N (kodi.wiki returned 403) | K0 spike is a hard gate before any Kodi estimate; fallbacks: build-time substitution (prototype exists), `Font.xml` patch (new work) |
| 21 | `setMimeType` + `setContentLookup(False)` skips Kodi's HEAD request; `setResumePoint` replaces deprecated properties | F: Kodi docs | Used on every V10 list item; one request less per start on Kodi |
| 22 | Kodi 21 cache defaults: buffer mode 4, memory 20 MB, read factor 400 | F: Kodi source (meaning of mode 4 not read) | No cache setting is changed by V10 until measured on a box |
| 23 | Blur, shadows, gradients and rounded corners have no native Kodi equivalent | R11 s2.4 (I from source; C: 23 generated textures today) | Chosen design "Kav" uses none of them: flat planes, one line, a paper focus ring - about 7 small textures |
| 24 | Leading streaming interfaces and 10-foot sources were not studied in Phase 1 (35 sourced rules already exist in `docs/DESIGN_PRINCIPLES.md`) | N (brief item not done) | "Unlike Netflix / Apple TV / Plex / Stremio" is an opinion; optional step RS |
| 25 | Old TV browser engines lacking `:focus-visible` / flex `gap` / `aspect-ratio` | I (not measured); C: 9.4.9 already writes focus as `:focus` + reset (`web/style.css:73-76`) | V10 keeps the 9.4.9 engine floor; focus never depends on `:focus-visible`; gate G-g and owner item D14 |
