# V10 phase 0 - 03: Kodi screens inventory + Web vs Kodi gap table

Branch `v10`, repo version 9.4.9 (`src/plugin.video.nova/addon.xml:2`). Everything below is from files read / commands run
on 2026-12-08; inferences are marked *(inference)*. Paths are relative to the repo root; `N/` = `src/plugin.video.nova/`,
`L/` = `src/plugin.video.nova/resources/lib/`, `T/` = `src/plugin.video.telescope/resources/lib/`.

## 0. Headline facts

| # | Fact | Evidence |
|---|---|---|
| 1 | **The Kodi installed on this PC runs build 6.6.1, not 9.4.9** (both add-ons). A screenshot baseline taken now would be of an old build (no catalogue, My sources, Fell asleep, System data, v8 themes). | JSON-RPC `System.AddonVersion` = 6.6.1 for nova and telescope; `kodi.log` 2026-12-08 00:02:46 "[NovaTV] service ready 6.6.1"; Kodi 21.3, skin.fentastic 1.0.25, language Hebrew, windowed 1879x1992 |
| 2 | **Kodi 21 takes no screenshot while "Screenshot folder" is empty** - `TakeScreenshot` only opens a folder browser. On this profile the folder is empty. | `guisettings.xml` `debug.screenshotpath` empty; run: 2 x `Input.ExecuteAction screenshot` -> no file in `%APPDATA%\Kodi\cache` (special://temp per kodi.log) |
| 3 | Kodi UI = one router with **153 routes** in nova (152 keys in `N/default.py:982-1137` + `list`), **49 modes** in telescope (`T/router.py:2319-2330`), 3 custom skin windows, 4 Python `WindowDialog`s, 2 shipped include files, 13 skin-patch steps, 1 keymap. | sections 1-3 |
| 4 | Settings: nova `settings.xml` has **7 categories with literal English labels and no language files**; telescope has 10 categories with localised ids (he / en / ru). | `N/resources/settings.xml:3-119`; no `N/resources/language/`; `src/plugin.video.telescope/resources/language/` has 3 |
| 5 | The player surface (OSD + player menus) is **Hebrew-only literals** (no en / ru). | `N/resources/skin/Includes_VideoOsdBN.xml:165-204`, `L/player_menus.py:65-75,131-142` |

## 1. Kodi screens: plugin routes (nova, `N/default.py`)

How reached: home-screen tile / widget of the skin -> `plugin://plugin.video.nova/` (root) -> rows. `router()` at
`default.py:959`; folders run `simple[a]()`, actions (set `ACTIONS`, `default.py:1150-1153`) close the directory first
(`default.py:1141-1146`). Root rows are built in `root()` `default.py:238-273` in this order.

| Root row (order) | Route `a=` | Built by | Children / notes |
|---|---|---|---|
| All in one (gold, only until Telegram is set) | telescope `mode=aio` | `default.py:240-243` | login by user name + password |
| Search everything | `hub_search` | `default.py:590-605` | empty query -> search-type picker (`_ais_pick`, setting `ai_search_picker`) -> keyboard with history (`L/searchhist.py`), results `providers.hub_results`; "show N more" `grp`, "why not playable" `why` (`default.py:1103-1104`) |
| Movies / Series | `media_root&m=` | `default.py:422-450` | search, trending, popular, top, now playing, Israeli, family, docu, (tv: on air, Asia `asia*`, kids, Kukhnya `kukhnya`), `genres`, `langs`, `years`; lists `list` (`default.py:564`), `seasons` (680), `episodes` (755) |
| TV | `tv_root` | `L/iptv.py:959` | `tv_list`, `tv_countries`, `tv_country`, `tv_il` (IL line-up), `tv_catchup`, `tv_play`, `tv_do`; `tvradio` (`default.py:507`) |
| Radio | `radio_root` | `L/radio.py:151` | `radio_tags`, `radio_list` |
| Open catalogue (if `gcat_on`) | `cat_root` | `L/catmenu.py:56` | `cat_facet`, `cat_list`, `cat_search`, `cat_item` |
| Telegram (if engine on) | telescope root | `T/router.py:104` | see 1.2 |
| History | `history` | `default.py:888` | `history_clear` |
| Fell asleep (only when a link / mark exists) | `asleep` | `L/sleepkodi.py:504` | rows: `sleep_stats` (544), `sleep_pair` (550), `sleep_do`, `sleep_wipe` (633), `sleep_settings` |
| Favourites | `favs` | `default.py:912` | `fav_add`, `fav_rm` |
| Watchlist / where to watch | `watchlist` | `L/watchsvc.py` | `w_where`, `w_open`, `wl_add`, `wl_rm` |
| Edit sources | `src_menu[&cat=]` | `default.py:328-367` | 5 kinds: video / live / radio / tg / subs -> `libs`, `lib_cat`, `lib_open`, `accounts`, `src_iptv`, telescope `telegram` / `account` |
| Users: <name> | `users` | `L/users.py:453` | `user_do` |
| Accounts & keys | `accounts` | `L/services.py:302` | `svc&do=`, `acc&do=`, `web_pair` |
| Backup, restore, Google Drive | `bk_menu` | `default.py:370-396` | `svc&do=backup`, `sync_screen` (`L/sync_ui.py:102`), `bk_do`, `bk_restore`, `gd_menu` -> `gd`, `gd_browse`, `gd_play`; AIO login / save |
| Settings and system | `sys_menu` | `default.py:314-325` | `xfer`, `kodi_settings` (`L/kodisettings.py:92`) -> `kodi_go`, `profile_pick` (device type, `L/profiles.py:443`), `status` (`L/status.py:187`), `stats` (`L/sysstats_kodi.py:179,201`) -> `stats_credits`, `sysreport` |
| Transfer & Sync (gold) | `xfer` | `L/transfer.py:1393` | `pair_send`, `pair_receive` (`L/pairui.py`) |
| Update the whole build (gold) | `sysreport` | `L/sysupdate.py` | `sysupdate`, `sysfix`, `sysrollback` |

Routes not on the root: help centre `help`, `help_cats`, `help_guide`, `help_trouble`, `help_search`, `help_show`,
`help_about`, `help_lang` (`L/helpcenter.py:91-146`), contextual `help_topic` (`default.py:1156`, `L/bnhelp.py:160`);
topics `topic_root/cats/cat/top/search`, `hub_k*` (`L/topics.py:179`); My sources `mysrc`, `mysrc_add/del/check/move/toggle/open`
(`L/mysources.py`, reached from Settings > Sources `settings.xml:105`); `sources`, `prov_toggle`, `prov_all_on/off`,
`prov_install_all` (`L/providers.py:1103`); `ais` AI search (`L/aisearch.py:665`); search history `search_hist`, `ac`,
`ac_pick`, `sh_*`; YouTube / Dailymotion / Internet Archive `yt_channel`, `yt_search`, `dm_search`, `ia_search`,
`ia_item`, `ia_play`; clipboard `clip_paste/menu/copy` (`L/clipui.py`); `speedtest` (`L/speedtest.py:115`); `theme_pick`
(`default.py:1179`); live bar data `lb_epg`, `lb_channels`, `lb_play` (`L/livebar.py`); `live` (failover, `L/livefail.py`);
skin compatibility `noop<pov mode>` (`default.py:963-981`).

### 1.2 Telescope (Telegram engine) modes - `T/router.py:2319-2330`, root `:104-113`

Root rows: search menu, movies, tv shows, Hebrew, Russian, kids, Chiko, Telegram, account, settings.
Modes: `movies tvshows hebrew russian kids genres years list seasons episodes search_menu search ai_search tg_search
telegram dialogs chat discover join leave account login logout status ai_test clear_cache reinstall play playtg playurl
playrd settings chiko chiko_chat hub hub_go bots bot_ask bot_mark pin config_export config_import aio aio_save grp
rd_login rd_logout rd_status noop`. Custom window: `QRWindow(WindowDialog)` `T/router.py:1129` (QR login).
Unknown mode falls back to root (`T/router.py:2354`).

### 1.3 Wizard add-on - `src/plugin.program.novawizard/default.py:90-235`

One flow: `Dialog().select` (update / fresh install, `:97`) -> `DialogProgress` with percent + ETA (`tnprogress`) ->
`Dialog().ok` done / error. No own window.

## 2. Custom windows, dialogs, OSD, skin patches

| Element | File | Reached by | Notes |
|---|---|---|---|
| **BN player OSD** `videosd_bn` | `N/resources/skin/Includes_VideoOsdBN.xml:7-236` | OSD of full-screen video when player style = BN (registered by `skinpatch.bn_player` `L/skinpatch.py:188`, called `N/service.py:1630`) | one row: Sync 701, Subtitles 702, prev 601, rewind 602, play 201, stop 604, fwd 605, next 606, Next episode 703, Audio 704, Info 705, Settings 706, AI 707 (`:156-162` -> `a=ai_panel`), Skip 708 (`:212-218` -> `a=skip_now`), `?` 709; labels are Hebrew literals (`:165-204`) |
| OSD tech line `BN_OSDV8` | `N/resources/skin/Includes_BNV8.xml:144-157` | inside the OSD, off with `Skin.HasSetting(bn_v8_osd_off)` | resolution / codec / channels |
| Info dialog add-on `BN_InfoV8` (+ `BN_RatingGem`, `BN_Badges`) | `Includes_BNV8.xml:48-97` | patched last into `DialogVideoInfo.xml` (`skinpatch.v8_info` `:253`) | rating ring, 4K / 1080 / 720 / HDR / DV / 5.1 badges |
| Episodes view `BN_EpisodesV8` | `Includes_BNV8.xml:98-143` | `Container.Content(episodes)`; `skinpatch.default_views` `:382` (View_62_BNEpisodes.xml) | watched mark, progress, SxxEyy, plot |
| **Live-TV bar** window 1190 | `N/resources/skin/Custom_1190_BNLiveBar.xml` | keymap: OK / Enter / C / menu / guide / tap / click in FullscreenLiveTV (`N/resources/keymaps/bn_player.xml:25-60`) | live subtitles button, exit TV, now / next, EPG list 9100, channel strip 9200 (`lb_*` routes) |
| **AI hold card** window 1191 | `Custom_1191_BNAiPre.xml` | service before playback while subtitles are prepared (`L/aipre.py:2`) | seconds, %, "Play now" / "AI off" via `NovaTV.AIPre.Act` (`:55,62`) |
| **Skip button** window 1192 | `Custom_1192_BNSkip.xml` | `N/service.py:1352` when OSD closed | -> `a=skip_now` (`default.py:1163`) |
| Player menus (plain `Dialog().select`) | `L/player_menus.py` | OSD buttons + keys | `sync()` :59 (offset slider, +/-, step, 2-mark sync, audio delay), `settings()` :127 (auto-next, audio / subtitle / video settings, audio stream, speed, view mode, A-B loop, jump to time, screenshot), `audio()` :201, `appearance()` :238, `picker()` :396, `subtitles()` :506, `next_episode()` :570 |
| BN subtitles menu | `L/subsmenu.py:155-173` | "כתוביות BN" button patched into DialogSubtitles / OSD (`skinpatch._menu_button` `:152`) | every track incl. AI, generate, search, sync |
| AI panel | `default.py:1215-1244` | OSD 707 | on / off, target language (17 codes `:1212`), %, phase, model, recoveries |
| AI subtitle buttons | `skinpatch._ai_buttons` `:67`, `ai_status_label` `:285` | every player style of the skin + subtitle window | status line from `NovaTV.AISubsText` (`N/service.py:62`) |
| Live subtitles menu | `L/livesubs.py:178` | key V / T / subtitle in live TV (`bn_player.xml:31-32,39`) | |
| "Still watching?" | `L/sleepkodi.py:223-244` | sleep watch during playback | notification, then `yesnocustom` with autoclose, volume ducked |
| QR / link windows (`WindowDialog`, 1280x720 coordinates) | `L/webpair.py:105`, `L/weblink.py:80`, `L/transfer.py:1151`, `T/router.py:1129` | `web_pair`, links to the web app, Transfer, Telegram QR login | drawn with raw ControlImage / ControlLabel - not themed |
| Keyboard extras | `skinpatch.keyboard_buttons` `:349`, `keyboard_complete` `:407` | DialogKeyboard.xml | Paste, Clipboard history, suggestion panel (`a=ac`) |
| Notification bar | `skinpatch.notification` `:790` | DialogNotification.xml | 500x100 slim bar at the top |
| Home layout | `skinpatch.home_layout` `:841` | Home.xml / Includes_Buttons.xml | side column 0..503, centred buttons |
| Other patch steps | `skinpatch.apply` `:15-59`: `expr_fixes`, `focus_label`, `wellformed`, `depth`, `includes_fix`, `top_sub`, themes (`L/bnthemes.py` 8 themes `:22`) | run by `N/service.py:1602-1630`, `L/sysupdate.py:156`; POV removal `depov.patch_skin` `N/service.py:2044` | target skin is hard-coded `skin.fentastic` (`N/service.py:1602,1905`) |
| Keymap | `N/resources/keymaps/bn_player.xml` | installed to userdata/keymaps by the service | G/H subtitle delay, J/K audio delay, V subtitles menu, Shift+S sync, B audio language, T next subtitle, [ ] tempo, Ctrl+E settings, N next episode, A aspect, Shift+P screenshot |
| Context menus | `default.py:520-526` (add favourite, where to watch, add to watchlist), `:545-560` (Telegram source, search everywhere), `:792-795` (episode), `:926-937` (remove favourite); `L/iptv.py:1255`, `L/radio.py:215` (favourite); `L/mysources.py:1343` (recheck, on/off, ...); `L/providers.py:955,1098,1130` (add-on settings, toggle); `L/searchhist.py:212`; `L/sleepkodi.py:528,537`; `L/watchsvc.py:394,492,513,532`; telescope `T/router.py:224,274` (choose source), `:624-629` (search in chat, leave), `:778,835` | long press / C / menu key | |
| Notifications | counted call sites: `service.py` 11, `player_menus.py` 10, `sleepkodi.py` 7, `default.py` 7, `gdrive_ui.py` 6, `livesubs.py` 5 | | headings differ: 'BN Stream' (`default.py:1205`), 'TeleNova' (`:1250,1308,1312`), 'BN' (`player_menus.py:478`) |

### 2.1 Settings categories

Nova (`N/resources/settings.xml`, old-format, English labels): General `:3`, Global catalogue `:24`, Appearance and player `:34`,
Sleep `:49`, Subtitles `:70`, Sources `:102`, Live TV `:112`. Telescope (`src/plugin.video.telescope/resources/settings.xml`):
Telegram `:3`, metadata `:13`, AI `:18`, Chiko `:28`, Real-Debrid / StremThru / OpenSubtitles `:33`, Torrent `:48`, bots `:58`,
results / quality `:67`, streaming `:86`, advanced `:92`.

## 3. Kodi screenshots: what was done, why none were kept, how to capture

What ran (once, about 2 minutes): Kodi was started (it was not running), JSON-RPC TCP 9090 answered without any setting
change (`services.esenabled` = true; the HTTP server 8080 is off), `Player.GetActivePlayers` was empty before each step,
two windows were activated (home, nova root), two `screenshot` actions sent, then `Application.Quit` - Kodi is not
running again (checked with `tasklist`). No setting was changed, `deploy_local.py` was not run. Side effect to know: the
add-on services started as on any normal Kodi start ("skin patches: 0 changed" in kodi.log).

Why no baseline was captured (not forced):
1. Kodi wrote no file - with an empty "Screenshot folder" it only opens a folder chooser (closed by the script with Back).
   Capturing needs that one setting set; the task forbids changing settings.
2. The installed build is 6.6.1; a 9.4.9 baseline needs the build updated first, which only `deploy_local.py` / the
   in-app updater does (not allowed in this task).

Owner steps (about 10 minutes):
1. Start Kodi, run "Update the whole build" until the add-on shows 9.4.9 (or `python src/qa/deploy_local.py` in a
   session that is allowed to).
2. Either set Settings > System > Logging > Screenshot folder once, or let the script do it for the run and restore it.
3. Nothing playing, then: `python src/qa/v10/kodi_shots.py --set-path` (add `--start` to launch and quit Kodi itself).
   Output: `design/v10/baseline/kodi/NN-name.png` + `index.json` (versions, resolution, captured / skipped).
4. Optional `--private` adds accounts, users, status, Telegram account, Google Drive - review those images before commit
   (they can show account names).
5. By hand, during a played video (the script never plays): press M / OK for the OSD, then Shift+P for each of: OSD,
   Subtitles menu (V), Sync menu (Shift+S), Settings menu (Ctrl+E), AI panel (OSD "AI"), info dialog (I) with the v8
   rating ring, skip button (first minutes of an episode), AI hold card (start a title with AI subtitles on and no
   Hebrew subtitles), live-TV bar (play a channel, OK), "Still watching?" (only with a linked sleep hub).

Script: `src/qa/v10/kodi_shots.py` - 41 screens + 5 private; refuses to run on a version mismatch (`--any-version`
overrides), checks `Player.GetActivePlayers` before every step, restores `debug.screenshotpath` to the exact previous
value, returns to Home, quits Kodi only when it started it. Compiles (`py_compile` OK); the start / navigate / quit path
ran for real, the capture path is untested because of reason 1.

## 4. Web vs Kodi gap table

Web evidence: menu `web/shell_core.js:69-76`, routes found in `web/app.js` / `web/shell_core.js` (`#/hub movies tv live radio
telegram history favs users settings backup stats sleep devcheck faults mine browse catalog title aio tglogin bn find search
searchhist`), `web/MODULES.md:74-92`, `web/twins.js:22-93`. Status: **W** web only, **K** Kodi only, **D** both but different, **=** same.

### 4.1 Navigation and screens

| Feature | Status | Web | Kodi | Difference |
|---|---|---|---|---|
| Home | D | own home page + rail / tabs (`shell_core.js:77-79`) | skin Home (skin.fentastic patched, `skinpatch.py:841`) + the add-on root list | two different information architectures: web = 16 menu entries in 3 groups (watch / mine / system); Kodi root = up to 18 flat rows in another order (`default.py:238-273`) |
| Main menu order | D | hub, movies, tv, live, radio, telegram, youtube, topics, history, favs, users, srcedit, services, backup, settings, info | search, movies, series, TV, radio, catalogue, Telegram, history, fell asleep, favourites, watchlist, edit sources, users, accounts, backup, settings+system, transfer, update | YouTube and Topics are top-level on web, not on the Kodi root; Watchlist, Catalogue, Fell asleep, Transfer, Update are top-level on Kodi only |
| Movies / series browse | D | `catalog.js` pages `movies`, `tv`, `catalog`, `browse`, `title` | `media_root`, `list`, `seasons`, `episodes` | web has a title page (`#/title`); Kodi opens the skin's info dialog + list of links (`default.py:608-617`) |
| Open catalogue (9.4) | D | `metaindex.js`, `#/browse` | `cat_root` ... (`catmenu.py`) | same switches (`gcat_*`, twins `:78-83`); separate UI code |
| Live TV | D | `iptv.js` page `live`, in-page player | Kodi PVR (pvr.iptvsimple) + live bar 1190 + `tv_root` lists | Kodi has channel up / down keys, EPG list in the bar, catch-up (`tv_catchup`); web EPG via `epg.js` |
| Radio | = / D | `radio.js` | `radio.py` | own radio lists: web store `radio_own` is web-only sync (`twins.js:98`) |
| Telegram browse | D | `telegram.js`, `tgsearch.js`, `tglogin.js` (in-browser client) | telescope add-on (separate engine, 49 modes) | Kodi has Chiko, bots menu, discover / join / leave, kids / Hebrew / Russian rows; web login is its own session (never copied) |
| YouTube / Dailymotion / Internet Archive | D | pages `youtube`, embeds (`embedplay.js`) | `yt_channel`, `yt_search`, `dm_search`, `ia_*` in results | web plays official embeds; Kodi resolves / uses add-ons; `dm_player_id` is a web-only need (`settings.xml:110`) |
| Topics hub | D | menu entry `topics` | routes exist (`hub_k`, `topic_*`) but no root row | reachable on Kodi only through skin tiles / widgets *(inference: no `folder()` for it in `root()`)* |
| History / favourites | = | `history`, `favs` | `history`, `favs` | synced document (`syncdoc.js` / `syncdoc.py`) |
| Watchlist + where to watch | D | `watch.js` (inside title page) | root row `watchlist`, context menu `w_where` | same 4 synced keys (`twins.js:71-74`) |
| Users / profiles | D | `users_ui.js` page | `users.menu` list + PIN gate (`default.py:303`) | |
| Fell asleep list | D | `#/sleep` page | `asleep` folder, only shown when there is data (`default.py:258`) | |
| System data (stats) | D | `#/stats` (`stats.js`, 615 lines) | `stats` folders + credits text (`sysstats_kodi.py`) | same numbers source (catalogue), different layout |
| Status | D | page `status` (`status.js`) | `status` listing; optional table at start (`settings.xml:73`) | |
| Help | D | `help.js` page (735 lines) | help centre folders + text viewer; `?` rows in menus | Kodi reads `resources/help/guide.json`, `trouble.json` + `help/web` copies |
| **Device check** | **W** | `#/devcheck` (`devcheck.js`) | none (no devcheck / faultlog module in `L/`) | Kodi has only `speedtest` + `status` |
| **Local fault log** | **W** | `#/faults` (`faultlog.js`) | none - faults go to kodi.log | |
| Device type | D | page `device` (zoom, TV mode) | `profile_pick` wizard: tunes Kodi cache per device (`profiles.py:443`) | |
| Build update / rollback / auto-fix | K | (service worker update only) | `sysreport`, `sysupdate`, `sysfix`, `sysrollback`; wizard add-on | |
| Kodi settings shortcuts | K | - | `kodi_settings` | |
| "Download Kodi" / about | W | `bn`, `about` | `help_about` text only | |
| Clipboard paste / history | K | browser clipboard | `clip_*`, keyboard buttons | |
| News + weather ticker | K | none (no `weather` in web/*.js) | `ticker`, `ticker_city` (`settings.xml:20-21`) | |
| Navigation sounds | K | none | `ui_sounds` + `resource.uisounds.nova` | |

### 4.2 Search

| Feature | Status | Web | Kodi |
|---|---|---|---|
| Search everything | D | hub page, live results per provider, on-screen keyboard `osk.js` | `hub_search` -> one list; Kodi keyboard + suggestion panel |
| AI search modes | D | 10: text, desc, actor, image, clip, quote, audio, similar, mood, now (`web/aisearch.js:19`) | 8: no `audio`, no `now` (`L/aisearch.py:22`) |
| Search history | = | `searchhist` | `search_hist`, `sh_*` |
| Per-box search (telegram / youtube / radio / topics) | D | `BOX_MODES` (`aisearch.js:21-26`) | separate routes `w_search`, `w_topic_search`, `w_hub_k_search`, `w_help_search` |

### 4.3 Sources

| Feature | Status | Notes |
|---|---|---|
| My sources types | = | 15 identical types on both: stremio, m3u, xtream, xmltv, tg, radio, direct, dir, rss, json_catalog, json_list, list, jellyfin, emby, plex (`web/mysources.js:13-14`, `L/mysources.py:21-22`); same 5 kinds (`:15` / `:23`) |
| My sources sync | D | web <-> web through `WEB_STORES` `mysrc`, `mysrc_tombs` (`twins.js:98`); Kodi gets only the facades (stremio_servers, iptv.json, pinned_chats; `mysources.py:25`) - direct / rss / json / jellyfin / emby / plex entries do not cross between web and Kodi *(inference from the twin table: no `mysrc` twin)* |
| Stremio servers, RD token / auth, Torrentio switches, StremThru, Telegram pins / bots | = | twins `twins.js:33-61` |
| Torrent / P2P | D | web: `torrent.js`, `p2p.js` (browser engine); Kodi: torrest / torrserver / elementum (`telescope settings.xml:49-55`); all torrent settings are device-local on both (`twins.js:108`) |
| Provider add-ons ("Libraries": install, enable, Kodi add-on sources) | K | `libs`, `lib_cat`, `lib_install`, `prov_*`; web `library.js` lists, cannot install add-ons |
| Result filters: strict, language preference, min quality, hide CAM, probe count / timeout, only good, max Mbit, max results, autoplay, search limit / timeout | D | Kodi: 17 settings in telescope `settings.xml:68-84`; web has `min_quality` / `hide_cam` / `lang_pref` in `sources.js` but no twin rows - **none of these sync** |
| Telegram first (`tg_first`) | K | `settings.xml:103`; no web key |
| Chiko, bot timeouts / max, aliases / verify AI | K | telescope settings `:24-31,62-63,94-95` |

### 4.4 Player

| Feature | Status | Web (`web/player.js` keys `pl_*`) | Kodi |
|---|---|---|---|
| Transport, seek, next episode, auto-next | D | `pl_next`, `pl_autonext`, `pl_next_in` | OSD 601-606, 703; auto-next is Kodi's own setting (`player_menus.py:129`) |
| Speed | D | `pl_speed` | tempo [ ] keys / settings menu; refused when `Player.TempoEnabled` is false (`player_menus.py:163-164`) |
| Aspect / fit | D | contain / cover (`pl_fit_*`) | 6 view modes (`player_menus.py:170-171`) |
| Audio track | D | `pl_audio` (browser tracks, often none: `pl_audio_none`) | audio menu + audio delay +/-0.025 s |
| Quality switch / next link / "play elsewhere" / copy link | W | `pl_quality`, `pl_next_link`, `pl_elsewhere`, `pl_copy` | source change = back to the list of links |
| Compatibility mode, codec explanations (`pl_why_*`, `pl_fmt_*`) | W | yes | not needed (native decoders) |
| Cast, Picture-in-picture | W | `pl_cast`, `pl_pip` | none |
| A-B loop, jump to time, screenshot | K | none found (grep) | `player_menus.py:140-142` |
| Skip intro / recap / next | D | `skipintro.js`, `introdb.js`, `introfp.js` (fingerprint) - no settings keys named `skip_*` in web | 4 settings `skip_button`, `skip_auto`, `skip_learn`, `skip_introdb` (`settings.xml:39-42`), window 1192; **not in twins** |
| Resume the same video | D | `pl_resume` prompt | setting `resume_same` Ask / Always / Never (`settings.xml:87`); no twin |
| Tech line (resolution / codec) | K | `pl_dbg_title` debug only | `BN_OSDV8` |
| Keyboard map | D | not verified (no match for my grep in `player.js`) | VLC-style keymap (section 2) |
| Themes | = ids | 8 packs (`twins.js:136-137`) | 8 themes (`bnthemes.py:22`), synced by the `theme` codec | rendering differs: CSS vs skin colour files |
| Reduce motion | K | none (grep) | `reduce_motion` (`settings.xml:38`) |

### 4.5 Subtitles and AI

| Feature | Status | Notes |
|---|---|---|
| AI engine settings `ai_mode`, `ai_quality`, `ai_strict_hold`, `ai_pc_boost`, `ai_dst_lang`; Gemini / Claude keys, extra keys, model, provider | = | twins `twins.js:24-31,67-76` |
| AI panel in the player | D | web: large panel (55 `pl_ai_*` strings: keys, quota, log, library, pairing, presets); Kodi: one 4-row select (`default.py:1228-1233`) |
| AI hold before play | D | web `pl_ai_prep` / `pl_ai_playnow`; Kodi window 1191 + `ai_prepare`, `ai_wait` (`settings.xml:74-75`, not twins) |
| Subtitle offset / manual sync | D | web `pl_offset`, earlier / later, `pl_autosync`; Kodi sync menu adds 2-mark sync, step size, audio delay (`player_menus.py:65-75`) |
| Auto-align downloaded subtitles to speech | D | Kodi `auto_align` (`settings.xml:72`); web `pl_autosync`; no twin |
| Online subtitle search | D | web `subs.js` (OpenSubtitles key twin `:29-30`, Ktuvit local); Kodi Wizdom (`player_menus.py:294-308`), Ktuvit, OpenSubtitles, plus Kodi subtitle add-ons |
| Subtitle library on disk: folder, keep rules, preferred source, rename / delete | K | `subs_folder`, `subs_cleanup`, `subs_keep_last`, `subs_pref_source` (`settings.xml:82-85`), `player_menus.py:449-480` |
| PC subtitle server | D | Kodi `sub_server` (local, device-only) + `sub_server_remote` <-> web `subs_server_url` (`twins.js:37`) |
| Live-TV real-time subtitles | D | web `subs.js` `S.live`; Kodi `livesubs.py` menu + live bar button |
| Subtitle appearance | D | web `pl_subs_settings`; Kodi `appearance()` `player_menus.py:238` + Kodi's own subtitle settings |

### 4.6 Settings (web/twins.js vs settings.xml)

| Group | Count | Items |
|---|---|---|
| Synced twins (same meaning both sides) | 58 rows in `TWINS` (`twins.js:22-93`, counted with node) | keys, RD, Stremio, StremThru, bots, pins, theme, iptv.json, where-to-watch, Dailymotion id, AI engine, `gcat_*` (6), sleep behaviour (10) |
| Kodi settings with **no web twin** (visible ones) | - | nova: `content_lang` (web has its own, not twinned), `ticker`, `ticker_city`, `reduce_motion`, `skip_*` (4), `sleep_learn`, `sleep_saver`, `sleep_next`, `sleep_duck`, `ai_subs`, `auto_align`, `status_on_start`, `ai_prepare`, `ai_wait`, `sub_server`, `gd_auto`, `gd_keep`, `subs_*` (4), `resume_same`, `tg_first`, `ai_search_picker`, `free_epg`, `epg_lang`, `iptv_refresh_h`; telescope: all of results / quality `:68-84`, streaming `:87-90`, Chiko, `adult`, `meta_language`, `gemini_model`, `ai_aliases`, `ai_verify*`, `rd_cloud`, `rd_max`, `use_telemedia` |
| Deliberately per device (never synced, both sides) | `twins.js:100-113` | `lite`, `ui_sounds`, `open_on_start`, `readahead`, `cache_mb`, `max_mbit`, torrent_*, `sleep_on`, `sleep_sync`, `sleep_link`, device profile, sync passphrase |
| Web settings with no Kodi twin | section "web" pass-through (`twins.js:17`) | zoom, home rows, OSK language, volume, helper token, web Drive client, `radio_own`, `iptv_off`, `tg_link`, `mysrc` |
| Language of the settings screen | D | web: he / en / ru; Kodi nova: English literals only; Kodi telescope: he / en / ru |

### 4.7 Sync, backup, pairing

| Feature | Status | Notes |
|---|---|---|
| Account document sync | = protocol | `syncdoc.js` / `syncdoc.py`, `websync.js` / `autosync.py`; one twin table, tested by `src/qa/t_autosync.py` (comment `twins.js:114`) |
| Sync settings screen | D | web inside backup / settings; Kodi `sync_screen` dialog (`sync_ui.py:102`) |
| Backup / restore file | D | web `.tncfg` (`backup.js`, 8 `t`-flag rows); Kodi full backup zip (`backup.py`) + auto backup |
| Google Drive | D | separate OAuth clients by design (`twins.js:38-39`); Kodi adds `gd_browse` / `gd_play` |
| All in one | = idea | web `#/aio`; Kodi telescope `aio`, `aio_save` |
| Transfer & pairing (QR) | D | web `transfer.js`; Kodi `transfer.py` + `pairui.py` + `webpair.py` (QR `WindowDialog`) |

### 4.8 Sleep guard

| Item | Status | Web (`web/sleep.js`) | Kodi |
|---|---|---|---|
| Detection sources | D | 4 methods: Web Bluetooth, native, hub, simulator (`sleep.js:1598`) | hub link code only (`settings.xml:50-52`) |
| Behaviour settings (delay, prompt, margin, cool-down, hours, action, resume rule, naps, live) | = | twins `twins.js:84-93` | same ids |
| Sensitivity, per-kind (movies / series), fade, keep days, tray icon, auto-reconnect, record | W | `DEF` `sleep.js:889-891` | none |
| Volume duck %, screensaver after pause, block auto-next while drowsy | K | none | `sleep_duck`, `sleep_saver`, `sleep_next` (`settings.xml:64-66`) |
| Learning | D | `learnNights` default 2 | `sleep_learn` slider 0-7 |
| Prompt | D | in-page overlay | notification + `yesnocustom` (`sleepkodi.py:231-237`) |
| Marks list, stats, wipe | D | `#/sleep` page | folder + text viewer (`sleepkodi.py:504-547,633`) |

## 5. Kodi-side bugs / inconsistencies found in code

| # | Sev | Where | Finding |
|---|---|---|---|
| K1 | high | this PC's Kodi profile | Installed add-ons are 6.6.1 while the repo / site is 9.4.9: local Kodi tests and screenshots do not exercise the released code (measured over JSON-RPC, see 0.1). |
| K2 | high | `N/resources/settings.xml:3-119` | Every label of the main add-on's settings is an English literal; there is no `resources/language` folder. A Hebrew-first product shows an English settings screen; the web settings are trilingual. |
| K3 | high | `N/resources/skin/Includes_VideoOsdBN.xml:165-204`; `L/player_menus.py:65-75,118,131-142,474,478` | OSD button labels and all player menus are Hebrew literals - an English / Russian user gets Hebrew in the player; one row is English inside the Hebrew menu ("Toggle subtitle", `player_menus.py:137`). `player_menus.py` uses `ui_lang` only at `:512`. |
| K4 | med | `N/resources/skin/Custom_1190_BNLiveBar.xml:69,76,83,90` | Live bar texts switch on `System.Language` Hebrew / else English: no Russian, and it follows Kodi's language, not the add-on's interface language used elsewhere (`ui_lang`). |
| K5 | med | `N/resources/keymaps/bn_player.xml:20`; `L/player_menus.py:142,196-197` | Screenshot (Shift+P and the "צילום מסך" row) runs `TakeScreenshot`; with Kodi's screenshot folder empty (the default of this build) it opens a folder browser over the video and saves nothing (measured). |
| K6 | med | `N/resources/settings.xml:73,77-78,87` | Category "Subtitles" holds unrelated settings: `status_on_start`, Google Drive `gd_auto` / `gd_keep`, `resume_same`. Web groups these under status / backup / player. |
| K7 | med | `default.py:1205` vs `:1250,1308,1312`; `player_menus.py:478`; `settings.xml:12`; `T/` uses its own | Four product names in user-facing text: "BN Stream", "TeleNova", "BN", "NovaTV" ("Open NovaTV on Kodi start"). |
| K8 | med | `L/webpair.py:105-112`, `L/weblink.py:80-88`, `L/transfer.py:1151`, `T/router.py:1129` | Four QR / link screens are raw `WindowDialog`s with fixed 1280x720 coordinates and Kodi default colours (`deepskyblue` labels) - outside the theme system, no skin XML. |
| K9 | med | `N/service.py:1602,1905,2044` | All skin work is hard-wired to `skin.fentastic`; the three custom windows and the OSD exist only after the patch step copies them into that skin (`skinpatch.py:188-193`). Another skin = no BN OSD, no live bar, no skip button. |
| K10 | low | `default.py:1023-1028` vs `ACTIONS` `:1150-1153` | `sleep_stats`, `sleep_pair`, `sleep_do`, `sleep_wipe`, `sleep_settings` are non-folder rows (`sleepkodi.py:509-539`) but not in `ACTIONS`, unlike every other action route; if Kodi passes a real handle the directory request is never closed. *(Suspected - needs a live check.)* |
| K11 | low | `default.py:1188-1193` | Theme picker marks the current theme in `label2` ('* ') but calls `select(..., useDetails=False)`, where label2 is not drawn *(inference from Kodi's select dialog)*; only the preselect shows it. |
| K12 | low | `default.py:1228-1233` | AI panel row 3 (percent / phase / model) is a selectable row that does nothing; the web panel shows state as non-interactive text. |
| K13 | low | `default.py:258-259,261` | "Fell asleep" and "Watchlist" reuse the History / Favourites icons. |
| K14 | low | `default.py:1212` vs `settings.xml:96` | AI target language: 17 fixed codes in the panel, free text in settings ("code, he = Hebrew"). |
| K15 | low | `L/aisearch.py:22` vs `web/aisearch.js:19` | Kodi lacks search modes `audio` and `now`. |
| K16 | low | repo root `Includes_BNV8.xml` | Untracked 0-byte file with the name of the shipped include (`N/resources/skin/Includes_BNV8.xml`, 157 lines) - stray; also untracked `src/App.test.tsx`, `test.mjs`. |
| K17 | info | `src/qa/shots.py:10,56` | The existing screenshot helper sets `debug.screenshotpath` and then writes it back as empty, not as the previous value (the new `kodi_shots.py` restores the exact value). |

## 6. What this means for "identical on Web and Kodi" (decision inputs)

1. The Kodi UI is three layers with different owners: plugin directory lists drawn by skin.fentastic views, three BN
   windows + the BN OSD (the only pixels BN fully controls), and stock Kodi dialogs (`select`, `yesno`, text viewer,
   keyboard) for every menu. Identical look to the web needs BN-owned windows (WindowXML) for at least: home, title
   page, list of links, player menus, settings, prompts - today none of those exist as BN windows.
2. Smallest high-value parity fixes: K2 + K3 (language), K7 (one name), 4.4 skip-intro and resume settings into
   `twins.js`, device check + fault log on Kodi, the menu order in 4.1.
3. Behaviour parity is already strong where the twin table applies (58 rows); the gaps are the player surface, result
   filters, and anything stored only in `WEB_STORES`.
