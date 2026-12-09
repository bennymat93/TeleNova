# V10 step K1 - Kodi BN windows: home, title, ladder (2026-12-08)

Track KODI, branch `v10-k1-kodi-windows` (cut from `v10` at the speed-up checkpoint, 2169364c). Built on
[K0-kodi-spike.md](K0-kodi-spike.md) (section G is the rule book of the window code) and phase2/21 "Kav".
Everything is behind the add-on setting **`ui_v10`, off by default**: with it off every BN route shows the 9.4.9
screen of that route, so the rollback of PLAN row K1 is one switch. K2 (search, player strip, prompt, failover) is
not started.

## 1. What exists

| Part | File(s) | Notes |
|---|---|---|
| Route table | `resources/lib/bnwin_routes.py` | `decide()` pure; `dispatch()` is the one call of the router hook; `open_route()` is the only way into a window (the title page opens the ladder through it too) |
| Router hook | `default.py`, 2 lines in `router()` | `if a == 'bn': return ...bnwin_routes.dispatch(HANDLE, p, globals())` - nothing else of default.py changed |
| Window base | `resources/lib/bnwin_base.py` | XML variant choice, he / en / ru strings, `nap()` = the one wait (waitForAbort), one Player listener, `watch_start()` (AV start / stop without AV / `BN.PlayFail` / own deadline), `close_fail_dialog()`, focus memory per route + args, right-to-left rails, skeleton plates |
| Pure helpers | `resources/lib/bnwin_core.py` | U+200F rule, rail order, XML name, ladder rank / columns / chips / failed rows, next episode, peek line, bare-wait grep |
| Home | `bnwin_home.py`, `_tpl/bn_home.xml` | 6-entry menu (Home + the 9.4.9 screens Movies, Series, Live, Search, More), resume deck (1 card, Play focused on entry, + 3 rows, from `history.json` `play`), 3 rails (trending movies / series, top rated), peek line per rail |
| Title | `bnwin_title.py`, `_tpl/bn_title.xml` | name, meta, synopsis, poster, dimmed backdrop; Play (amber, the one primary action), All links (ladder route), favourite; series: season chips + episodes with resume / next mark; movies: "more like this" rail |
| Ladder | `bnwin_ladder.py`, `_tpl/bn_ladder.xml` | one ranked list, fixed columns (rank, readiness shape + word, quality, size, audio, source, file), chips with counts, kav under the recommended row, failed row stays in place with its reason |
| Shared pieces | `_tpl/_shared.xml` | plane, rounded plane, ring, button, primary button, chips, poster card + rail, row plate, row text, readiness mark, ladder row |
| Generator | `resources/lib/bnwin_build.py` | templates -> 12 plain files in `1080i/` (per window: RTL + LTR mirror, bn fonts + skin fonts); `--check` = stale or rule break -> exit 1; `--textures` writes the 10 PNGs |
| Textures | `skins/Default/media/` (42 KB) | `bn_white`, `bn_mask` (9-slice), `bn_ring` (9-slice), masks per card shape (`poster` 2:3, `land` 16:9, `thumb`), readiness `dot / arc / square / slash` |
| Fonts | `skins/Default/fonts/Rubik-{Regular,Medium,Bold}.ttf` + `OFL.txt` | copies of `src/design/fonts/`, the source for the skinpatch font step (shared request 1) |
| Setting | `resources/settings.xml`, new category "V10 preview" | `ui_v10` (bool, false) + "Open the new BN home" action |
| Captures | `src/qa/v10/kodi_shots.py --bn` | rows 70-73 (home, movie title, series title, movie ladder); records which screen was on (`BN.Route`) |
| Tests | `src/qa/t_bnwin_routes.py`, `t_bnwin_core.py`, `t_bnwin_build.py`, `t_bnwin_windows.py` | section 4 |

## 2. The route table

| URL | Opens | When it does not open a window (fallback = 9.4.9) |
|---|---|---|
| `?a=bn&w=home` | BN Home | `ui_v10` off, or a widget listing -> root menu |
| `?a=bn&w=title&m=movie&id=<tmdb>[&q=]` | BN title page | off / widget -> the link list (`a=play`, query from TMDb when `q` is missing) |
| `?a=bn&w=title&m=tv&id=<tmdb>` | BN title page (series) | off / widget -> seasons |
| `?a=bn&w=ladder&m=movie\|episode&id=<tmdb>&q=[&s=&e=&alt=]` | BN link ladder | off / widget -> the link list of that movie / episode |
| a bad or missing parameter, unknown `w` | - | root menu |
| every other URL of the add-on (`''`, `media_root`, `list`, `seasons`, `episodes`, `play`, `history`, `favs`, ...) | unchanged | never reaches `bnwin_routes` |

How each opener behaves: `RunPlugin` / `PlayMedia` / a keymap `RunPlugin` (handle -1) -> window.
`ActivateWindow(Videos,<url>,return)` (a Kodi favourite of a folder) -> `endOfDirectory(False)` then the window (K0 F,
322 ms). A directory request from anywhere else (a Fentastic widget on Home) -> the old rows, so a widget never pops
a modal window. Back closes the window and returns to what opened it; title -> ladder -> Back returns to the title.
Presses inside the windows call the 9.4.9 entry points unchanged: `RunPlugin(?a=play ...)` (the resolver's own link
list), `?a=fav_add`, `ActivateWindow(Videos, <old screen>, return)`, and in the ladder the tail of
`providers._pick` (`telegram_cancel`, `why`, folder, `play_item`, `PlayMedia`).

## 3. K0 findings applied, and decisions

- Fonts (K0 A): windows name `bn_label .. bn_display`; `bnwin_base.skin_has_bn_fonts()` reads the active skin's
  `Font.xml` and, when any fontset lacks `bn_body`, opens the `_sf` file that names the skin's own fonts
  (`font12 / 13 / 14 / 45 / 60`, all present in Fentastic). So the windows read correctly before and after the
  skinpatch font step.
- Colours (K0 B): hex only, written by the generator; `--check` fails on any colour name (`textcolor`,
  `colordiffuse`, ...). `$INFO[...]` stays allowed for the runtime-colour path.
- Includes (K0 C): build-time expansion; `--check` fails on `<include`, `$VAR[`, `<constant`.
- Masks (K0 D): pictures use a diffuse mask in the slot's own shape; planes and the ring are 9-slice.
  **Deviation from `src/design/out/textures.json`:** `bn_mask` / `bn_ring` are written at 1x (28 px r12, 40 px
  stroke 6, border 12 / 18), because a 9-slice border is drawn at as many canvas px as texture px: the 2x ring (80 px,
  stroke 12, border 36) would draw a 12 px ring where the token says 6.
- RTL (K0 E): `T()` puts U+200F in front of every Latin / digit-first label (right-to-left interface only); rails and
  chips are fed reversed with the focus on the right end (K0's first approach); positions are mapped back with
  `logical_index`. The LTR files are the generator's mirror (left, align, onleft / onright, slide x).
- Playback (K0 G): the window stays open; `watch_start` polls with `waitForAbort`; stop without AV start = failed
  -> Kodi's OK dialog closed, the row marked; `BN.PlayFail` (Home property) is honoured when a route sets it (none
  does yet - K2); the window's own deadline is 90 s. `t_bnwin_build.py` greps every window module for bare waits.
- Readiness on Home only where a verdict is kept (PLAN 2): the resume card (history). The title page runs **no**
  source search in K1 (that is the pipeline's step; it marks only a remembered link / resume / next episode).
- Ladder: Telegram rows tested -> "ready" (dot), untested -> "checking" (pulsing arc), other sources -> "not
  checked" (square), blocked / failed -> slash. Rank: state, source order, quality, Hebrew audio, size.

## 4. Gate - what was run (this PC, Python 3.13 for the tests)

| Check | Result |
|---|---|
| `python src/qa/t_bnwin_routes.py` - decide() table; url() round trip; every route has module + XML; the real `default.router` run with fake Kodi modules: 10 old URLs (root, media_root, seasons, episodes, play, history, favs, list, genres, noop POV button) reach the same function with `ui_v10` off **and** on; `a=bn` off -> root / seasons / link list; on -> window; widget -> old rows; broken id -> root | BNWIN ROUTES OK |
| `python src/qa/t_bnwin_core.py` | BNWIN CORE OK |
| `python src/qa/t_bnwin_windows.py` - the 3 windows with fake controls: fill, reversed rails, deck press = remembered route, card -> title route, menu -> old screen, Back + focus memory, empty history, series next episode / play / ladder / menu key, movie meta / mark, ladder rows / chips / press -> `play_item` / failed row stays | BNWIN WINDOWS OK |
| `python src/qa/t_bnwin_build.py` - generator `--check` (12 files, 0 stale, 0 rule problems), well-formed XML, every control id the modules use exists in all 4 variants, mirror, fonts per variant, 3.8 syntax, no bare waits, `ui_v10` once and off, textures exist | BNWIN BUILD OK |
| `ast.parse(feature_version=(3, 8))` of `default.py`, every `bnwin_*.py`, `kodi_shots.py` | ok |
| `python src/qa/undef.py` on the same files (copied to a scratch folder, since undef skips `qa\`) | no undefined name |
| `settings.xml` and all `_tpl/*.xml` / `1080i/*.xml` well-formed | yes (ElementTree) |

## 5. Not verified

- **Nothing was seen in Kodi.** Kodi was not running (9090 closed) and the BN windows can only be loaded by the
  installed `plugin.video.nova`: that needs `deploy_local.py` of this unreleased branch into the owner's Kodi and
  `ui_v10` switched on in the owner's add-on settings. Not done from a parallel track. So unverified: that Kodi
  accepts the generated XML (controls, navigation set from Python with `controlDown` / `controlUp`, `grouplist` of
  rail groups, pulse on the arc), the `WindowXML(..., route=, args=)` constructor with extra keywords, focus memory across the video,
  `Window.IsActive(videos)` as the widget test, Hebrew in Rubik, the K1 screenshots and the side-by-side with the web
  shots, `qa_live.ps1`, "every route opened from a favourite and from a widget", 0 add-on errors in `kodi.log`.
- How to run that gate: `python src/qa/deploy_local.py` (owner OK), switch on "V10 preview > New BN screens",
  `python src/qa/v10/kodi_spike/spike.py setup`, `python src/qa/v10/kodi_shots.py design/v10/k1/kodi --bn --via-addon`,
  `spike.py cleanup`; favourites to test: `RunPlugin(plugin://plugin.video.nova/?a=bn&w=home)` and
  `ActivateWindow(10025,"plugin://plugin.video.nova/?a=bn&w=title&m=tv&id=1399",return)`; a Fentastic widget on
  `plugin://plugin.video.nova/?a=bn&w=home` must show the root rows.
- Not built in K1 (left for K2 / extras, by the plan): "how much time" chips (I9), the title page's own source search
  and "Play = best link" (I3 needs the pipeline), the next ladder row starting by itself and the probe-first rule
  (I5 / K0 G3), mid-film failover, search window, player strip, prompt, the settings language files.
- Rail order right-to-left uses reversed feeding only; a rail of more than 20 items (paging) is not supported that way.
- No TV box, no skin other than Fentastic, no Kodi other than 21.3 (the K0 limits stand).

## 6. Requests to the main session (files this track does not own)

1. `src/plugin.video.nova/resources/lib/skinpatch.py`: the font step K0 chose - add the five `<font>` entries of
   `src/design/out/Font_bn.xml` to **every** `<fontset>` of the active skin's `Font.xml` (Fentastic: `Default`,
   `Arial`), copy `resources/skins/Default/fonts/Rubik-*.ttf` into the skin's `fonts/`, re-apply at service start,
   undo with the other patch steps. Until then the windows open their `_sf` files (skin fonts).
2. `default.py` already carries the 2-line hook (`if a == 'bn': ...`), committed on this branch - please keep it when
   merging.
3. phase2/21 section 7 row "Rounded plane / poster", 10.1 and `textures.json`: the 1x 9-slice sizes of section 3
   above (and K0 section 6's list of corrections).
4. Release build: `resources/skins/Default/_tpl/` and `resources/lib/bnwin_build.py` are build inputs; they may ship
   (small) or be left out of the zip.

## 7. Step K2 (2026-12-09, branch `v10-k2`)

| Part | File(s) | Switch |
|---|---|---|
| Search `?a=bn&w=search[&q=]`, player strip `?a=bn&w=strip`, question box `bnwin_prompt.ask()` | `bnwin_search.py`, `bnwin_strip.py`, `bnwin_prompt.py`, `_tpl/bn_{search,strip,prompt}.xml` (24 generated files now) | `ui_v10` (off); fallbacks: the 9.4.9 search, the same links in Kodi's list |
| Nova-tile path (P7): warm-up of the first Telegram row, no cancel at the press, RD resolved over RPC (no `playrd` interpreter), next link when a start fails | `linkrun.py`, hooks in `providers._pick`, the ladder, service thread `run_job` | linkspec flag `novatile` (off), hidden engine setting `link_v10_novatile` |
| Mid-film failover: error, early end, 20 s stall -> a fresh address of the same RD link, else the next good link, same second; a stop by the viewer is never replaced | `linkrun.py` (`Watch`, `follow`) | flag `midfail` (off), `link_v10_midfail` |
| Settings in he / en / ru | `src/tools/settings_lang.py` (table + generator; run it after any change or merge of `settings.xml`) | always on |
| Player menus, player buttons, live bar in he / en / ru | `menutext.py`, `player_menus._t`, `BN_L_*` variables in `Includes_VideoOsdBN.xml` | always on |
| K5 screenshot (Shift+P, menu row) saves a file and says where; K6 categories, new "Backup and sync" | `player_menus.screenshot`, `settings_lang.MOVED` | always on |

"Switch source": first row of the player's settings menu, or Ctrl+L. Tests: `t_linkrun.py`, `t_menutext.py`, `t_bnwin_*.py`.
Changed in K1 code: `watch_start` makes its own Player listener per worker thread (from knowledge of Kodi's callback
code, not measured: events go to the thread that made the Player).
Nothing of K2 was seen in Kodi; `picked -> av_started` was not measured. The gate of section 5 applies unchanged.
