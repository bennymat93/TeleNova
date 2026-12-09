# V10 phase 0 / 02 - Baseline screenshot index

Generated from `design/v10/baseline/` (not committed). Walker: `node src/qa/v10/shots.mjs --base http://127.0.0.1:<port>/ --viewports <list> [--routes <file>] [--mock <module>] [--lang he|en] [--out <dir>]`.
Defaults: Hebrew RTL, dark scheme, DPR 1, viewport-only PNG, service worker blocked, reduced motion. Viewport dirs: `360x800` (phone shell), `768x1024` (tablet shell), `1366x768` and `1920x1080` (desktop shell), `1920x1080-tv` and `3840x2160-tv` (smart-TV user agent, so the app itself picks the TV shell), `3840x2160` (desktop shell at 4K, shows what a 4K PC gets).
Route sets: `routes.json` = no TMDB key, real network (what a fresh user sees); `routes_mock.json` = `-mock` suffix, synthetic TMDB + SVG posters (`mock_tmdb.mjs`), other hosts blocked; `routes_comp.json` = components/states/dialogs/player drawn by calling `TN.*` from the page (`mock_media.mjs` serves a generated WAV so the player UI can open).
Raw probe data per shot (shell, focus, console errors, failed requests, overflow, clipped text): `design/v10/baseline/_log.*.json`.

Legend per row: viewports that have the file are listed by directory; "shell" is `data-shell` measured by the probe.

| File name (`<viewport>/<file>`) | Screen | What it shows | Hash | Set | Viewports present | Shell(s) |
|---|---|---|---|---|---|---|
| `home.png` | Home | Home screen: hero/continue rows/home rows (no TMDB key: need-key states) | `#/` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `menu.png` | More (menu) | Grouped menu tiles: watch / mine / system | `#/menu` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `mine.png` | My things | Phone-bar entry for favourites + history | `#/mine` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `hub.png` | Search hub | Search entry + category picker | `#/hub` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `search-results.png` | Search results | Provider rows for query 'matrix' | `#/search/matrix` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `searchhist.png` | Search history | List of past searches (empty) | `#/searchhist` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `movies.png` | Movies root | Movies catalogue root (no key) | `#/movies` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `tv.png` | TV series root | Series catalogue root (no key) | `#/tv` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `title-movie.png` | Title page (no key) | Title detail without TMDB key | `#/title/movie/603` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `browse.png` | Open metadata index | metaindex browse (TeleNova/catalog/v1) | `#/browse` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `live.png` | Live TV | IPTV channels grid | `#/live` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `radio.png` | Radio | Radio stations | `#/radio` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `youtube.png` | YouTube | YouTube page (needs key) | `#/youtube` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `topics.png` | Topics | Learning topics | `#/topics` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `telegram.png` | Telegram | Telegram page without login | `#/telegram` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `tglogin.png` | Telegram login | Telegram login flow, first step | `#/tglogin` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `favs.png` | Favourites | Favourites (empty) | `#/favs` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `history.png` | History | Watch history (empty) | `#/history` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `users.png` | Users | Profiles | `#/users` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `library.png` | Library switches | Providers on/off | `#/library` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `srcedit.png` | Edit sources | Sources home | `#/srcedit` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `srcedit-video.png` | Edit sources: video | Video category | `#/srcedit/video` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `mysources.png` | My sources | Own media servers / links | `#/mysources` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `aio.png` | All in one | AIO add-on panel | `#/aio` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `find.png` | AI search | AI search picker | `#/find` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `watch.png` | Where to watch | Official links | `#/watch` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `services.png` | Services and keys | Key rows | `#/services` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `device.png` | Device | Device profile page | `#/device` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `devcheck.png` | Device check | Capability probe page | `#/devcheck` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `faults.png` | Fault log | Local fault log | `#/faults` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `backup.png` | Backup | Backup page | `#/backup` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `gdrive.png` | Google Drive | Drive backup page | `#/gdrive` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `settings-general.png` | Settings: General | Settings tab general | `#/settings` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `settings-playback.png` | Settings: Playback | Settings tab playback | `#/settings/playback` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `settings-accounts.png` | Settings: Accounts | Settings tab accounts | `#/settings/accounts` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `settings-data.png` | Settings: Data | Settings tab data | `#/settings/data` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `settings-sources.png` | Settings: Sources | Settings tab sources | `#/settings/sources` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `settings-stats.png` | Settings: Stats | Settings tab stats | `#/settings/stats` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `settings-sleep.png` | Settings: Sleep | Settings tab sleep | `#/settings/sleep` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `settings-app.png` | Settings: App | Settings tab app | `#/settings/app` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `sleep.png` | Sleep watch | Sleep watch page | `#/sleep` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `stats.png` | System stats | Stats + credits | `#/stats` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `info.png` | Information | Info and help hub | `#/info` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `help.png` | Help | Help articles | `#/help` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `status.png` | Status | Service status | `#/status` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `about.png` | About | Version, update, cache | `#/about` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `bn.png` | BN | BN page | `#/bn` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `notfound.png` | Not found | Unknown route | `#/no_such_page` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `home-offline.png` | Home offline | Offline state | `#/` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `movies-error.png` | Movies network error | TMDB blocked with a key set | `#/movies` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `menu-focus.png` | Menu keyboard focus | Focus ring after Tab x3 | `#/menu` | nokey/real | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160, 3840x2160-tv | desktop/phone/tablet/tv |
| `home-en.en.png` | Home (English) | English home | `#/` | nokey/real | 360x800, 1920x1080 | desktop/phone |
| `home-mock.png` | Home (mock TMDB) | Home rows with synthetic posters | `#/` | mock | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160-tv | desktop/phone/tablet/tv |
| `movies-mock.png` | Movies root (mock) | Genre/row tiles | `#/movies` | mock | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160-tv | desktop/phone/tablet/tv |
| `tv-mock.png` | Series root (mock) |  | `#/tv` | mock | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160-tv | desktop/phone/tablet/tv |
| `catalog-popular-mock.png` | Catalog list (mock) | Poster grid | `#/catalog/m=movie&v=list&path=%2Fmovie%2Fpopular` | mock | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160-tv | desktop/phone/tablet/tv |
| `title-movie-mock.png` | Title movie (mock) | Detail page | `#/title/movie/603` | mock | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160-tv | desktop/phone/tablet/tv |
| `title-tv-mock.png` | Title series (mock) | Detail with seasons | `#/title/tv/1399` | mock | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160-tv | desktop/phone/tablet/tv |
| `search-results-mock.png` | Search (mock) | Results rows | `#/search/matrix` | mock | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160-tv | desktop/phone/tablet/tv |
| `hub-mock.png` | Search hub (mock) |  | `#/hub` | mock | 360x800, 768x1024, 1366x768, 1920x1080, 1920x1080-tv, 3840x2160-tv | desktop/phone/tablet/tv |
| `player-vod.png` | Player (VOD, audio sample) | Player overlay on a generated WAV: controls, top bar | `#/searchhist` | component | 360x800, 1366x768, 1920x1080-tv | desktop/phone/tv |
| `player-vod-menu.png` | Player with panel | Player after pressing the settings key (panel/menu if bound) | `#/searchhist` | component | 360x800, 1366x768, 1920x1080-tv | desktop/phone/tv |
| `player-live.png` | Player (live) | Live mode: LIVE chip, no seek bar | `#/searchhist` | component | 360x800, 1366x768, 1920x1080-tv | desktop/phone/tv |
| `player-error.png` | Player: unplayable file | Player failure state (junk bytes) | `#/searchhist` | component | 360x800, 1366x768, 1920x1080-tv | desktop/phone/tv |
| `state-empty.png` | State: empty | Component: State: empty | `#/searchhist` | component | 360x800, 1366x768, 1920x1080-tv | desktop/phone/tv |
| `state-error.png` | State: error | Component: State: error | `#/searchhist` | component | 360x800, 1366x768, 1920x1080-tv | desktop/phone/tv |
| `state-offline.png` | State: offline | Component: State: offline | `#/searchhist` | component | 360x800, 1366x768, 1920x1080-tv | desktop/phone/tv |
| `state-need-key.png` | State: need-key | Component: State: need-key | `#/searchhist` | component | 360x800, 1366x768, 1920x1080-tv | desktop/phone/tv |
| `state-need-login.png` | State: need-login | Component: State: need-login | `#/searchhist` | component | 360x800, 1366x768, 1920x1080-tv | desktop/phone/tv |
| `state-loading.png` | State: loading | Component: State: loading | `#/searchhist` | component | 360x800, 1366x768, 1920x1080-tv | desktop/phone/tv |
| `skeleton-poster.png` | Skeleton: poster | Component: Skeleton: poster | `#/searchhist` | component | 360x800, 1366x768, 1920x1080-tv | desktop/phone/tv |
| `skeleton-wide.png` | Skeleton: wide | Component: Skeleton: wide | `#/searchhist` | component | 360x800, 1366x768, 1920x1080-tv | desktop/phone/tv |
| `skeleton-detail.png` | Skeleton: detail | Component: Skeleton: detail | `#/searchhist` | component | 360x800, 1366x768, 1920x1080-tv | desktop/phone/tv |
| `skeleton-row.png` | Skeleton: row | Component: Skeleton: row | `#/searchhist` | component | 360x800, 1366x768, 1920x1080-tv | desktop/phone/tv |
| `modal-s.png` | Modal size s | Component: Modal size s | `#/searchhist` | component | 360x800, 1366x768, 1920x1080-tv | desktop/phone/tv |
| `modal-m.png` | Modal size m | Component: Modal size m | `#/searchhist` | component | 360x800, 1366x768, 1920x1080-tv | desktop/phone/tv |
| `modal-l.png` | Modal size l | Component: Modal size l | `#/searchhist` | component | 360x800, 1366x768, 1920x1080-tv | desktop/phone/tv |
| `confirm.png` | Confirm box (danger) | Component: Confirm box (danger) | `#/searchhist` | component | 360x800, 1366x768, 1920x1080-tv | desktop/phone/tv |
| `menu-pop.png` | Popover menu | Component: Popover menu | `#/searchhist` | component | 360x800, 1366x768, 1920x1080-tv | desktop/phone/tv |
| `toast.png` | Toast with action | Component: Toast with action | `#/searchhist` | component | 360x800, 1366x768, 1920x1080-tv | desktop/phone/tv |

Total PNG files: 467 in 7 viewport directories.
