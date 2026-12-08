# V10 step K0 - Kodi spike (2026-12-08)

Gate of PLAN section 7, row K0: **passed** - a pass / fail exists for every [K] item and every playback hook, and the
Kodi baseline exists (41 of 41 screens). K1 may start. Everything below was run on this PC:
Kodi **21.3** (Git 20251031-a3a448d26b), skin Fentastic 1.0.25, language Hebrew, Kodi window **1879x1992 windowed**,
`plugin.video.nova` / `plugin.video.telescope` 9.4.9.

How it was run: a test add-on `plugin.video.bnk0spike` (source `src/qa/v10/kodi_spike/addon/`, never shipped) holding
one WindowXML with a numbered control per question, driven by `src/qa/v10/kodi_spike/spike.py`
(`setup` / `run <tag>` / `direct <tag>` / `cleanup`). The window script reads its own controls back, takes the
screenshots and plays only a 30 s clip that ffmpeg generates. Three runs: `run1` (no font patch), `run2` (skin
`Font.xml` patched for the run), `run3` (no font patch, final playback order). Evidence folder (not committed, like all
of `design/`): `design/v10/kodi_spike/run1|run2|run3/` (`results.json`, `events.jsonl`, PNGs) and
`design/v10/kodi_spike/kodi-log-excerpt.txt`.

## 0. Where the plan was wrong about this PC

| Plan says | Found | Effect |
|---|---|---|
| local Kodi runs build 6.6.1 (PLAN 119-120, D5) | `System.AddonVersion(plugin.video.nova)` = **9.4.9** before any change | D5 was only a 7-file refresh: `deploy_local.py` copied `settings.xml`, `slowwatch.py`, 2x `tnperf.py`, 2x `tnperfrec.py`, telescope `router.py` (the committed instrumentation of 0ec0889f) |
| `deploy_local.py` brings Kodi "to the current build" | it copies only `plugin.video.nova` + `plugin.video.telescope`, never `addon.xml`, never the wizard / sounds / repository add-ons | fine for K0 - K2; a version change still needs the real update path |
| capture needs `--set-path` (a setting change) or the owner's manual set | the builtin `TakeScreenshot(<file>,sync)` writes a PNG with **no** screenshot folder set (145 - 209 ms per shot, `results.json` `shots`) | new `kodi_shots.py --via-addon`; no Kodi setting was read or written in K0 |

## 1. Results per question

"Evidence" names a control id of `bnk0_main.xml`, a file under `design/v10/kodi_spike/`, or a log line.

### A. Fonts (R1)

| Question | Result | Evidence |
|---|---|---|
| Add-on's own `1080i/Font.xml` + `fonts/*.ttf` used by its WindowXML | **FAIL** - the name is unknown, the label is drawn in the skin's default font | run1 + run3 `01-static.png`: crop of 202 (`bnk0_font`) is pixel-identical to 201 (`font13`) (`201==202 True`) |
| Unknown font name | falls back to the skin default, text stays visible (different size only) | 203 |
| Same font name added to the **skin's** `Font.xml` (+ TTF in the skin's `fonts/`) | **PASS** - the add-on window draws the new face, Hebrew and Latin | run2 `01-static.png` / `03-rail-focused.png`: 202 is the test serif face, `201==202 False` |

**Fallback chosen (R1):** the new skinpatch step the plan already costed: add the `bn_*` `<font>` entries to every
`<fontset>` of the active skin's `Font.xml` (Fentastic has 2: `Default`, `Arial`), copy the 3 Rubik TTFs into the skin's
`fonts/`, re-apply at service start like the other patch steps. Under a skin we do not patch, BN windows name `bn_*`
fonts that do not exist and Kodi falls back to that skin's default font (203) - readable, different look.
The spike's own patch was removed again (`Font.xml` restored from its backup, TTF deleted; checked: 0 `bnk0` left).

### B. Colours (R2)

| Question | Result | Evidence |
|---|---|---|
| Hex literal in `<textcolor>` / `colordiffuse` | PASS | 211, 217 |
| Name from the add-on's `colors/defaults.xml` | **FAIL** - the label is **invisible** and the image is transparent (not a fallback colour) | 212, 216 missing in every `01-static.png`; `[COLOR bnk0_gold]` text also missing (219) |
| Name from the active skin's colours (`accent_color`) | PASS (follows the owner's skin theme) | 213, 218 |
| `$INFO[Window.Property(bn.col)]` set from Python, in `<textcolor>` and in `colordiffuse` | PASS | 215, 214, focus ring of the rail |
| `[COLOR AARRGGBB]` inside a label | PASS | 219 |

**Fallback chosen (R2 colours):** build-time substitution - `tokens_build.py` writes ARGB hex into the window XML
(the safety net of phase2/21 10.1 becomes the only path; `colors/defaults.xml` is not generated for Kodi). A wrong
name makes text vanish, so the generator's `--check` must fail on any non-hex colour in a BN window. Runtime colours
(accent per theme pack, D1) go through one window property per colour - proven to work.

### C. Includes (R2)

| Question | Result | Evidence |
|---|---|---|
| `<include content="X">` defined in the add-on's own `1080i/Includes.xml` | **FAIL** | control 221 does not exist (`Non-Existent Control 221`); log `Skin has invalid include: BNK0_Own` |
| `<include file="Includes_BNK0.xml" ...>` | **FAIL** - `file=` is resolved inside the **active skin's** xml folder | log `Error loading include file ...\skin.fentastic\xml\Includes_BNK0.xml` |
| `<include file="special://home/addons/...">` | **FAIL** - the path is appended to the skin folder | log `...\skin.fentastic\xml\special:\\home\addons\...` |
| `$VAR[...]` / `<constant>` from the add-on's `Includes.xml` | **FAIL** | log `$VAR[BNK0_Var] is not defined`; control 227 width = 0 |
| Include defined in the **active skin** (`HiddenObject` of Fentastic) | PASS | control 225 reads back x = -3000, y = -3000, w = 1, h = 1 |

**Fallback chosen (R2 includes):** build-time expansion. Window sources are templates; the generator inlines the
shared pieces (row, card, button, RTL variants, focus animation) and the token values, and writes plain XML with no
`<include>`, `$VAR` or `<constant>` of ours. This keeps BN windows independent of the skin. (Second option, not
chosen: ship `Includes_Tokens.xml` into the skin through skinpatch as `Includes_BNV8.xml` is today - it works, row 5,
but ties every window to a patched skin.)

### D. 9-slice and masks

| Question | Result | Evidence |
|---|---|---|
| 9-slice plane `<texture border="24">` (56x56 source) at 500x100 and 150x225 | PASS - same corner at both sizes | 233, 234 |
| 9-slice ring `border="36"` (80x80, stroke 12), tinted | PASS | 235, 237, rail focus ring in `03-rail-focused.png` |
| Rounded poster by a small 56x56 `diffuse` mask | **FAIL** - `diffuse` is stretched over the whole image, it is not 9-sliced: every card becomes an ellipse | 231, 232, 236 and the rail in run1 `01-static.png` |
| `diffuse` mask drawn in the slot's own shape (340x510, radius 24 at 2x) | PASS | 238 and the rail in run2 / run3 `03-rail-focused.png` |
| Tinted `progress` control from the white texture (the kav), `setPercent` from Python | PASS | 520 |
| `pulse` animation | PASS | pixel (1820,45): (64,55,37) in `01-static.png`, (184,145,68) 0.6 s later |

**Fallback chosen:** one mask texture **per card shape** (poster 2:3, landscape 16:9, square), generated by
`bn_textures.py` at 2x of the slot; phase2/21 section 7 row "Rounded plane / poster" must say this (planes use the
9-slice border, pictures use a shape-sized diffuse mask).

### E. RTL labels

| Question | Result | Evidence |
|---|---|---|
| Hebrew-first mixed line, right aligned, no marks | PASS - correct order | 241 |
| Latin-first line (`S02E05 - ...`), no marks | **wrong** - laid out left-to-right, full stop on the right | 244 |
| Same with U+200F first | PASS | 246 |
| U+2068 .. U+2069 around the Latin parts | PASS, no box glyphs with the skin font (the first isolate also made the line RTL) | 243, 247 |
| Wrapped `textbox`, right aligned | PASS | 245 |
| Rail order | **not mirrored**: item 1 is at the left and the list grows to the right | `03-rail-focused.png` (items 10 .. 18 left to right) |

**Rule for K1:** every label whose text can start with a Latin letter or digit gets U+200F in front (in Python, one
helper); isolates only where a file name sits inside a Hebrew sentence. The right-to-left rail is **not solved by this
spike** (see section 4).

### F. Rail, focus, animation cost

| Measure | Value | Evidence |
|---|---|---|
| `doModal` to `onInit` (first open, 38 controls + fade) | 363 - 373 ms | `opens[0]`, 3 runs |
| Reopen of the same window class | 196 - 200 ms | `opens[2]` |
| Window opened from inside a plugin call (`endOfDirectory(False)` then `doModal`) | works, 322 ms to `onInit` | run1 `events.jsonl` `direct_init`; JSON-RPC saw window 13000 |
| `addItems` of 200 ListItems with art + a property | 3 - 12 ms | `fill_200_items_ms` |
| `fixedlist` + `focusposition` + `scrolltime` + `preloaditems` + focus zoom + ring | works; 60 moves at 100 ms and 150 moves at 30 ms end on the expected item (61, then 11 after wrap) | `focus_cost` |
| Peek line bound to `Container(500).ListItem.Property(peek)` | follows the focus | 530, `peek_after` |
| `System.FPS` idle / during 100 ms moves / during 30 ms moves | 53.6 - 60.5 / 52.6 - 60.5 / 58.5 - 60.5 | `focus_cost` (run1, run2) |

The FPS numbers are a desktop GPU at the 60 Hz cap: they show that the window has no pathological cost, **not** what
a TV box does. No box was measured.

### G. Playback started from the WindowXML

Clip: local 30 s H.264 file. Times are from the press to the callback, heard by an `xbmc.Player` subclass owned by
the window script (run3; run2 within 150 ms).

| Case | Result | Evidence (`results.json` `steps.play_*`) |
|---|---|---|
| `PlayMedia(plugin://...)` from the window, route answers `setResolvedUrl(handle, True, li)` | PASS - the plugin got a real handle (24 - 38), `onPlayBackStarted` 332 ms, `onAVStarted` 1459 ms | `playmedia_resolved` |
| Resume point through `InfoTagVideo.setResumePoint` on the resolved item | PASS - position 7.91 s one second after AV start for resume = 7 | same |
| Resume through the `StartOffset` property on the **resolved** item | **FAIL** - starts at 0 (0.91 s) | `playmedia_startoffset` |
| `xbmc.Player().play(url, listitem)` straight from the window (the 6.7.5 `play_item` way), `StartOffset` on that item | PASS - `onAVStarted` 1208 ms, position 11.93 s for 11 | `player_play_direct` |
| `xbmc.Player().play('plugin://...')` | PASS - handle given, resume by tag 5.91 s | `player_play_plugin` |
| The live TeleNova service hooks during a window-started playback | PASS - the running `plugin.video.nova` service reacted to the clip (its "downloading subtitles" notice is on the capture) | run2 `p-playmedia_resolved-a-playing.png` |
| Window left open while the video plays | PASS - fullscreen video (12005) goes on top by itself; on stop Kodi returns to the same window instance with focus id 500 and rail position 10 unchanged | `state_end`, `rail_pos_end` |
| Window **closed at `onAVStarted`** (the plan's wording) | **FAIL** - closing drops the viewer out of fullscreen: the video keeps playing behind a non-fullscreen screen | `state_after_close`: `fullscreenvideo:false`, `player_has_video:true`; `p-playmedia_resolved-b-window-closed.png` |
| Reopen with the saved focus (`selectItem` + `setFocusId` in `onInit`) | PASS (199 ms) - but the position must be read with `getSelectedPosition()`: the `Container(id)` info label is empty while the video window is on top (run2 saved 0 instead of 10) | `focus_after_reopen` run3 vs run2 |
| Failover, dead **local** address resolved | window hears `onPlayBackStopped` after 533 ms, **no `onPlayBackError`**, and Kodi puts up its "playback failed" OK dialog, which the window must close before the next start; next candidate: `onAVStarted` 1404 ms later | `failover_badfile_first`, `failover_next` |
| Failover, dead **http** address (connection refused) resolved | window hears `onPlayBackStopped` only after **51.5 s** of Kodi's own retries under a busy dialog | `failover_badhttp` (51324 / 51524 ms in two runs) |
| `setResolvedUrl(handle, False, li)` | **no callback at all** and no dialog within 10 s | `resolved_false` |
| Player callbacks while the script waits in `threading.Event.wait()` | **not delivered** - none for 25 s although the main thread sat in `doModal`; they arrive in one burst at the next Kodi call. Delivered on time when the waiting thread polls through `xbmc.Monitor().waitForAbort()` | run1 `events.jsonl` (first callback 120 s after the first start) vs run2 / run3 |

**What a BN window does (decision for K1 / K2, replaces "close at onAVStarted"):**
1. The window **stays open** under the video. Nothing to reopen; Back from the player lands on the same row.
2. Start = `PlayMedia` of the existing playable route (or `Player().play(url, li)` for the `play_item` path); the
   resume point goes on the item with `setResumePoint`, never `StartOffset` on a resolved item.
3. A candidate is never handed to Kodi unprobed: a dead http address costs 51 s. The resolver's own check (the Range
   probe of phase0/05) must say "alive" first; this is the existing rule, now with a number.
4. Failure signals to the window: `onPlayBackStopped` without a preceding `onAVStarted` = this candidate failed ->
   close `okdialog`, start the next one. A route that gives up (`setResolvedUrl False`) must also set a home-window
   property (for example `BN.PlayFail=<id>`), because Kodi tells the window nothing; the window also keeps its own
   deadline.
5. Every wait in window code is a `waitForAbort` poll, never a bare `Event.wait` / `time.sleep` (one helper in the
   window base class, plus a test that greps BN window modules for the bare forms).

### H. Baseline captures

`python src/qa/v10/kodi_shots.py --via-addon` -> **41 captured, 0 skipped** in `design/v10/baseline/kodi/` (24 MB,
`index.json` inside). `--set-path` and the manual set were not needed. Limits: the owner's Kodi runs in a
1879x1992 window, so every capture (baseline and spike) is the 1920x1080 canvas stretched to that shape - geometry
inside the canvas is right, proportions on the PNG are not; the fullscreen setting was not touched. The `--private`
screens and the player / OSD states were not captured (the script never plays the owner's content).

## 2. Summary: works / does not / fallback

| Item | Verdict | Fallback |
|---|---|---|
| R1 own fonts in an add-on window | fails | skin `Font.xml` patch + TTF copy (proven); other skins: default font |
| R2 colours by name | fails (text vanishes) | hex written at build time; runtime colours by window property (proven) |
| R2 includes / variables / constants | fail | build-time expansion (chosen); skin-installed include file works too |
| 9-slice planes and rings | work | - |
| Rounded pictures by a small mask | fails | one diffuse mask per card shape (proven) |
| RTL text | works with U+200F on Latin-first lines | helper in Python |
| RTL rail order | not mirrored, not solved | section 4 |
| pulse, progress, fixedlist, preloaditems, peek line, focus zoom | work | - |
| PlayMedia + setResolvedUrl + resume + onAVStarted from a window | work | resume by `setResumePoint` only |
| Close at AV start | fails | keep the window open |
| Failure heard by the window | partly (late, or never) | probe first, property signal, own deadline |
| Captures | work without a setting | `--via-addon` |

## 3. Cost of K1 and K2 (firm, from what was built and measured here)

Hours of agent work including tests and captures; the range is the estimate's own error, not an open question.

**K1 - 20 h (18 - 22).** The plan said 12 - 18 h for six windows; K1 is three windows plus all shared ground, and three
[K] assumptions failed, each adding generator or patch work.

| Part | Hours |
|---|---|
| Generator: window templates -> plain XML (hex colours, sizes, inlined shared pieces), `--check` rules (no colour name, no include of ours), shape masks in `bn_textures.py` | 3 |
| Font step in `skinpatch.py` (entries in every fontset, TTF copy, re-apply at start, undo, non-Fentastic rule) + test | 2 |
| Window base class: open by route, poll-wait helper, player listener, stay-open policy, dialog closing, fail property, focus memory | 2.5 |
| Home window (resume deck, rails, peek line) | 3 |
| Title window | 2.5 |
| Ladder window (rows, readiness marks, kav) | 3 |
| RTL: U+200F helper, mirrored navigation, right-to-left rail (section 4) | 1.5 |
| Route table + tests from a favourite and from a widget, Back behaviour | 1.5 |
| Gate: `kodi_shots.py --via-addon` side by side with the web shots, `qa_live.ps1`, log clean, fixes | 2 |

**K2 - 16 h (14 - 18).**

| Part | Hours |
|---|---|
| Search window | 3 |
| Player strip (source strip over the video) | 3 |
| Prompt dialog | 1 |
| Nova-tile path (P7) | 1.5 |
| Mid-film failover on the rules of section G (probe first, property signal, deadline) | 2 |
| Settings and player menus in he / en / ru (K2 - K4) | 3 |
| K5 screenshot key (the `TakeScreenshot(<file>)` builtin found here), K6 category fix | 1 |
| Tests, captures, perf records picked -> av_started | 1.5 |

What would move these numbers: a TV box that cannot hold the frame rate with the rail animation (not measured -
would add a "reduced motion on weak devices" pass, about 2 h), and the right-to-left rail if both approaches of
section 4 fail (about 2 h more, or rails stay left-to-right in V10.0).

## 4. Not verified

- **No TV box / Android device**: all numbers are this PC (desktop GPU, 60 Hz). Frame rate, texture memory and open
  time on a box are unknown.
- **Right-to-left rail**: only the default left-to-right order was seen. To try first in K1: feeding the items
  reversed with the focus position at the right end; second: a horizontally flipped list with flipped item layouts.
- **The real TeleNova play routes** (`a=play`, `ia_play`, Telegram, RD) were not started from the window: that would
  play the owner's content and use the accounts. Proven instead with the same Kodi mechanisms (`setResolvedUrl` with a
  handle, `Player().play(url, li)`); the live service did react to the test clip.
- **Kodi's own bookmark resume** (the "resume from" prompt for a title watched before) was not exercised; only resume
  points set by the add-on.
- **Skins other than Fentastic**, and Kodi versions other than 21.3.
- **Rubik itself**: the font test used a Windows system face copied at install time (Rubik was not in the repo yet).
  Hebrew glyph coverage of the three Rubik files inside Kodi is for K1's first capture.
- 16:9 fullscreen captures (the Kodi window on this PC is 1879x1992); `--private` screens; player / OSD states.

## 5. Side effects on this PC (all undone)

- `deploy_local.py`: 7 files refreshed in the installed nova / telescope (stay; they are the committed build).
- Test add-on installed, enabled, disabled and its folder deleted; Kodi's add-on database keeps a disabled entry for a
  missing add-on until Kodi drops it at a later start.
- Skin `Font.xml` patched for run2 only and restored byte-for-byte from its backup; the test TTF removed.
- While the clip played, the live nova service ran its usual start-of-playback flow for it (a subtitle search for a
  title named "BN K0 clip") - four short plays per run.
- Kodi was started three times and is **not running** now (port 9090 closed). No setting, login or userdata file was
  opened or changed.

## 6. For the next step

- Reuse: `spike.py setup` + `kodi_shots.py --via-addon` + `spike.py cleanup` is the capture recipe until K2 ships the
  screenshot key. `spike.py` refuses to start when Kodi already runs.
- `Files.GetDirectory` on a route that ends with `endOfDirectory(False)` answers "Invalid params" over JSON-RPC although
  the route ran; ignore that reply.
- phase2/21 section 7 rows to correct when K1 starts: "Rounded plane / poster" (shape-sized mask), "Type" (skin patch is
  the path, not a risk), 10.1 (no `colors/defaults.xml` / `Includes_Tokens.xml` for Kodi; build-time expansion only).
- PLAN section 7 row K0 item 3 says "close at `onAVStarted`, reopen with the same focus on stop": superseded by
  section G here (stay open).
