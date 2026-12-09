# V10 Phase 1 / 11 - UI research and Kodi 21 engine

Method and honesty notes:
- Fetched (primary): Kodi source on GitHub, branch `Omega` (raw.githubusercontent.com/xbmc/xbmc/Omega/...), google/fonts METADATA, W3C DTCG + WCAG 3 pages, Material Web tokens, developer.android.com typography.
- **kodi.wiki returned HTTP 403 for every URL and web.archive.org is blocked** (same as docs/DESIGN_PRINCIPLES.md:3). Everything marked `[K]` is Kodi skinning-manual knowledge NOT re-verified this session; confirm on a device before relying on it. Everything marked `[I]` is inference.
- Not fetched (budget): Netflix/Apple/Plex UX studies, Apple HIG pages, Fire TV, BBC, Carbon, APCA spec, OFL full texts, kodi forum posts. Existing sourced 10-foot rules already live in `docs/DESIGN_PRINCIPLES.md` (92 lines, rules 1-35) and are reused, not repeated.
- Kodi target: `build.json:4` `"kodi": "21"`; base skin `skin.fentastic` (`src/plugin.video.nova/resources/build_addons.txt:27`).

## 0. Current state in the repo (read)

| Fact | Where |
|---|---|
| Web tokens are plain CSS custom properties, one `:root` block: colours, `--fs-1..6` = 12/14/16/20/26/36 px, `--sp-1..8` 4..64, radii 6/10/14/18, elevation e0-e4, gold accent `#e2b13c` | `web/style.css:9-21` |
| Web font stack names Rubik / Noto Sans Hebrew / Heebo but **no `@font-face` anywhere and no `web/fonts/` dir** -> on a box without these installed the browser/WebView silently falls back to system-ui (look differs per device) | `web/style.css:1136`; grep `@font-face` empty |
| Web light theme exists; phone/tablet/desktop shells via `data-shell` | `web/style.css:25-37` |
| Web min font token is 12 px (`--fs-1`), 14 px (`--fs-2`) - below the TV rule "no UI text under 24 px" (DESIGN_PRINCIPLES rule 1) | `web/style.css:14` |
| Kodi side is a **patch layer on top of skin.fentastic**: `skinpatch.py` has ~27 functions that regex-edit skin XML (player buttons, home layout, depth, focus label, notification, ...) | `src/plugin.video.nova/resources/lib/skinpatch.py:15-841` |
| Add-on ships 4 XML include/custom files (Custom_1190 live bar 230 lines, 1191 AI pre, 1192 skip, Includes_BNV8 157, Includes_VideoOsdBN 313) and 23 generated 4K PNG textures (glass 9-slice border 48, shadow border 64, focus ring border 40, gold buttons, badges, ring 00..10) | `resources/skin/*.xml`; `src/tools/bn_textures.py:1-14` |
| **No add-on WindowXML of its own**: grep `WindowXML` in `src/plugin.video.nova` finds no class; windows are built with skin patches / `xbmcgui.Dialog` | grep result (only `Window`/dialog usage in default.py, clipui.py, livebar.py ...) |
| Playback: `setResolvedUrl` used in providers.py:1072, livefail.py:268-316, gdrive_ui.py:393; service has `onAVStarted` (service.py:1120) and `onPlayBackStarted` (service.py:1415); telescope has its own `onAVStarted` (router.py:1746) | files cited |
| Bundled Kodi fonts: none found (`find *.ttf/*.otf/*.woff2` outside worktrees returned nothing) -> Kodi uses the skin's font (Fentastic) for Hebrew | find result |

## PART 1 - UI research

### 1.1 Findings -> decisions (each maps to token / rule / component)

| # | Finding (source) | Decision for V10 |
|---|---|---|
| U1 | Android TV: default typeface Roboto; pick legible fonts with large counters; thin lines not recognisable at a glance; avoid decorative fonts; 15-style type scale (display/headline/title/body/label x L/M/S) (developer.android.com/design/ui/tv/guides/styles/typography). The page gives no numbers. | TOKEN: 15-style scale is overkill; keep one scale of 6 steps but re-base for TV: label 24 / body 28 / title 34 / headline 44 / display 64 px at 1080p. Web `--fs-1/2` (12/14) allowed only in `[data-shell=phone|desktop]`, never `tv`. |
| U2 | Existing sourced values: tvOS min 23 pt / default 29; Fire TV min 14 sp (~28 px); safe area 5 % (96 / 54 px at 1080p); focus scale 1.025-1.10 (DESIGN_PRINCIPLES.md:10-15) | TOKEN `--safe-x:96px; --safe-y:54px` (same numbers in Kodi XML); `--focus-scale:1.06` (cards), `1.03` (large hero). |
| U3 | WCAG 2.2: text 4.5:1, non-text 3:1 (1.4.11), focus indicator not hidden (2.4.11), focus appearance 2.4.13 (>=2 px perimeter, 3:1) (DESIGN_PRINCIPLES.md:41; w3.org/TR/WCAG22). Target size minimum 2.5.8 is 24x24 CSS px (WCAG 2.2 text; not re-fetched) [I from memory]. | RULE: focus ring 4 px gold `#e2b13c` on `#0b0d12` (measure ratio in the token test); every pointer target >= 44 px on phone (`--ctl` already 44 `web/style.css:870`), >= 56 px on TV. |
| U4 | **WCAG 3.0 is still a Working Draft (10 Sep 2026); "The contrast algorithm used in WCAG 3 is yet to be determined"; WCAG 2 is not deprecated** (w3.org/TR/wcag-3.0). | DECISION: keep WCAG 2.2 ratio as the gate. Use APCA only as an advisory second number for large light-on-dark display text; never as pass/fail. |
| U5 | **DTCG Format Module 2025.10 published 28 Oct 2025 as a Community Group final report (not a W3C standard); supports Display P3, Oklch and all CSS Color 4 spaces** (w3.org/community/design-tokens). | TOKEN SOURCE: `tokens.json` in DTCG 2025.10 format is the single source; generator emits `web/tokens.css` and the Kodi `Variables/colors/*.xml` + `Constants`. Hand-written tokens would diverge (web has 613 `--` mentions in style.css today). |
| U6 | Material 3 motion tokens (material-web v0_192): durations short1..4 = 50/100/150/200 ms, medium1..4 = 250/300/350/400, long1..4 = 450/500/550/600, extra-long 700-1000; easing standard `cubic-bezier(0.2,0,0,1)`, emphasized-decelerate `(0.05,0.7,0.1,1)`, emphasized-accelerate `(0.3,0,0.8,0.15)`, standard-decelerate `(0,0,0,1)` (raw.githubusercontent.com/material-components/material-web/main/tokens/versions/v0_192/_md-sys-motion.scss). Apple / Carbon durations not fetched. | TOKEN set `--dur-fast:150ms` (focus), `--dur-mid:250ms` (card expand), `--dur-slow:400ms` (window), `--ease-out:cubic-bezier(0,0,0,1)`, `--ease-in-out:cubic-bezier(0.2,0,0,1)`. No bounce/elastic (matches DESIGN_PRINCIPLES rule 22). |
| U7 | `prefers-reduced-motion` (CSS) and WCAG 2.3.3 (AAA) animation from interaction [I]. | RULE: every transition token resolves to `0ms` under `@media (prefers-reduced-motion: reduce)` and a Kodi setting "Reduce motion" that selects a constants set with time=0. |
| U8 | Colour: OKLCH is now expressible in the token format (U5) and in CSS; Kodi `<color>` accepts only ARGB hex (see 2.x) [K]. | TOKEN: author palette in OKLCH (even lightness steps -> predictable contrast), **compile to sRGB hex** for both targets; ship hex only. Reject runtime `oklch()` on web: older WebViews on cheap boxes lack it [I]. |
| U9 | Hebrew fonts (google/fonts METADATA, all OFL): see table 1.2 | DECISION: **Rubik** is the only candidate with Hebrew + Latin + Cyrillic in one file family. |
| U10 | Kodi has no layout mirroring (DESIGN_PRINCIPLES.md:80-81); bidi is done per line **after** wrapping by `CGUITextLayout::BidiTransform` -> `BidiFlip` -> `g_charsetConverter.utf32logicalToVisualBiDi` (GUITextLayout.cpp, Omega). Kodi has no isolate-control handling visible in that file; `ParseText` strips only `[B] [I] [COLOR] [UPPERCASE] [TABS] [CR]` markup. | RULE (both): a Latin/numeric run inside Hebrew gets bidi isolation on web (`<bdi>` / `unicode-bidi:isolate`); on Kodi insert U+2068 ... U+2069 (FSI/PDI) or U+200F (RLM) around the Latin run **only after a device test** that the converter honours them [I - unverified]; fallback: put titles with Latin on their own line `halign=right` and keep numbers in separate labels. |
| U11 | RTL mirroring rules [I from W3C/Material practice, not fetched]: mirror layout, back/forward arrows, progress bar fill direction, list chevrons, "next episode" skip; do NOT mirror play triangle (media direction is time, not text), clocks, checkmarks, search magnifier, volume, numbers/timecodes, logos. | RULE: icon manifest has `mirror: true|false`; progress/seek bars in the player stay LTR (time axis) while rows/menus flip. Web uses logical properties (`inset-inline`, `margin-inline`), Kodi uses a `$LOCALIZE`/`Language.Direction`-style condition [K: `String.IsEqual(System.Language...)` - check name]. |
| U12 | Fluid type with `clamp()` and container queries are CSS-only; Kodi has no equivalents (fixed 1920x1080 or 3840x2160 canvas scaled by Kodi) [K]. | TOKEN: on web TV shell use fixed px at 1080 (no clamp); clamp only for phone/desktop. Do not promise fluid type on Kodi. |
| U13 | Weak displays (inference + prior repo rules): 8-bit gradients band; 720p panels make 24 px strokes blurry; limited-range RGB (16-235) turns `#0b0d12` into crushed/washed black; low-DPI font hinting changes Hebrew shapes. | RULE: (a) no large smooth gradients - use a 2-stop gradient with noise/dither PNG overlay on web, a pre-dithered 1920x1080 JPEG on Kodi; (b) background never pure `#000` and never below `#0b0d12`-equivalent so limited-range boxes keep shadow detail; (c) minimum stroke 2 px, focus ring 4 px; (d) include a "Display check" test card (grey ramp 0..255 step 16 + 5 % / 95 % patches) in Device check (exists: `web/devcheck.js`). |
| U14 | Low-end memory: Android WebView on cheap boxes; heavy `filter: blur()`, `backdrop-filter`, large box-shadows and many `will-change` layers cost GPU memory [I; measure]. | RULE: no `backdrop-filter`/`filter:blur` in `data-shell=tv`; shadows only e1/e2; max 2 full-screen layers (matches DESIGN_PRINCIPLES rule 35). Measure with the existing QA harness before freezing. |

### 1.2 Hebrew typefaces (google/fonts METADATA.pb, main branch)

| Family | Licence | Subsets (coverage) | Axes / files | Verdict |
|---|---|---|---|---|
| Rubik | OFL | arabic, cyrillic, cyrillic-ext, hebrew, latin, latin-ext | wght 300-900 variable | **Primary.** Hebrew + Latin + Cyrillic in one family; already first in `web/style.css:1136` but never bundled. |
| Heebo | OFL | hebrew, latin, latin-ext, math, symbols (no Cyrillic) | wght 100-900 | Fallback for Hebrew+Latin only; Cyrillic would fall through. |
| Assistant | OFL | hebrew, latin, latin-ext | wght 200-800 | Acceptable fallback, no Cyrillic. |
| IBM Plex Sans Hebrew | OFL | cyrillic-ext, hebrew, latin, latin-ext | static 100-700 | Good for Hebrew + Latin; Cyrillic only "ext" - verify Basic Cyrillic before use. |
| Noto Sans Hebrew | OFL | cyrillic-ext, greek-ext, hebrew, latin, latin-ext | wght 100-900 | Safe wide-coverage fallback. |
| Alef, Open Sans Hebrew, Frank Ruhl Libre | **not checked** | - | - | Skip (Frank Ruhl Libre is serif; decorative at 10 ft per U1). |

- OFL permits bundling and embedding in apps and skins; the full licence text was **not** read - before shipping, copy each `OFL.txt` (and check "Reserved Font Name" clauses: subsetting/renaming rules) into the repo. Marked [I].
- Kodi loads fonts through FreeType. Variable fonts: Kodi has no axis selection code in `GUIFontTTF.cpp` (only `FONT_STYLE_BOLD` -> synthetic `GLYPH_STRENGTH_BOLD`, `LIGHT` -> `-48`, italics -> oblique shear). **Therefore ship static TTFs (Regular 400, Medium 500, Bold 700) generated from the variable file** and declare them as separate `<font>` entries; do not use `<style>bold</style>` on Rubik (synthetic bolding looks heavy) [I from source].

### 1.3 Things existing apps do badly that we can beat (observations, not studies)

| Weak spot in others [I] | V10 answer |
|---|---|
| Hebrew/RTL is an afterthought: mirrored layout but wrong icon flips, mixed Hebrew/English titles reorder punctuation | Icon `mirror` manifest + bidi isolation rule (U10/U11); Hebrew-first QA screens with mixed strings |
| Look differs per platform (Kodi skins vs web) | One DTCG token file compiled to CSS and Kodi XML (U5) |
| Autoplay trailers and parallax on weak boxes stutter | No live blur / video-in-card on `tv` shell; static hero + 1 crossfade (150-250 ms) |
| Washed-out/banded gradients on cheap TVs | U13 rules + display check card |
| Fonts silently substituted | Bundle Rubik static TTF/WOFF2, identical glyphs on web and Kodi |
| Tiny secondary text | Min 24 px token floor, enforced by a lint over tokens |
| Slow first press to play | Treated in Part 2 (3.x) - keep the pressed item as a placeholder window with busy state, never a blank screen |

## PART 2 - Kodi 21 (Omega) engine

### 2.1 Facts verified in Omega source

| Topic | Fact (file) | Consequence |
|---|---|---|
| Tween types | `LinearTweener, QuadTweener, CubicTweener, CircleTweener, BackTweener, SineTweener, BounceTweener, ElasticTweener`; modes `EASE_IN, EASE_OUT, EASE_INOUT` (default EASE_OUT) (`xbmc/guilib/Tween.h`) | Closest to M3 `standard-decelerate (0,0,0,1)` = Cubic/Quad ease out; closest to `standard (0.2,0,0,1)` = Cubic easeinout. Never use Back/Bounce/Elastic (rule 22). |
| Font shaping | `CGUIFontTTFBase` uses **HarfBuzz** shaping per script run but hardcodes `HB_DIRECTION_LTR`; no fribidi code in this file; no fallback fonts (missing glyph -> `GetCharacter` returns nullptr, skipped) (`GUIFontTTF.cpp`) | Hebrew works because the string is reordered to **visual order before** shaping (below). A glyph missing in the TTF (e.g. Cyrillic in Heebo) simply vanishes -> the TTF must cover every script we show. |
| Bidi | `CGUITextLayout::UpdateStyled` wraps text first, then `BidiTransform` per line -> `BidiFlip` -> `utf32logicalToVisualBiDi`; only `forceLTRReadingOrder` controls base direction (`GUITextLayout.cpp`) | Wrapping happens in **logical** order, so wrapped multi-line mixed Hebrew/English can break oddly; keep titles to one line with scroll / truncation. Base direction detection lives in `CharsetConverter` (not read). |
| Texture glyph cache | glyph texture width clamped to `GetMaxTextureSize()`; failed `CacheCharacter` clears cache and retries once; bold = `GLYPH_STRENGTH_BOLD 24` (`GUIFontTTF.cpp`) | Big fonts (64+ px) x many glyphs may thrash cache on weak GPUs [I]; keep display font <= 2 sizes. |
| `CGUIImage` | crossfade via `m_crossFadeTime` (forced >= 1 if lazy-load with fallback); old texture kept in `m_fadingTextures`; load is non-blocking (`ReadyToRender`), falls back to `<fallback>` texture; `AllocateOnDemand` frees textures when hidden if dynamic alloc; `UpdateDiffuseColor` marks dirty region only if colour changed (`GUIImage.cpp`) | `fadetime` is the supported poster crossfade; fallback image prevents blank cards; hidden images free GPU memory. Aspect-ratio/border/flip logic is in the texture class, not read. |
| Settings (cache) | `filecache.buffermode` default **4**, `filecache.memorysize` default **20** (MB), `filecache.readfactor` default **400**, `filecache.chunksize` default **131072**; all level 2 (expert); memorysize/readfactor/chunksize enabled only when buffermode != 3 (`system/settings/settings.xml`, Omega) | Kodi 21 exposes cache in the GUI (expert level). Values in the file are option-list indexes/units - **semantics of buffermode 4 not read** [K: 4 = ?]. Do not ship advancedsettings.xml cache tweaks; set via `Settings.SetSettingValue` JSON-RPC if needed, test on a box. |
| ListItem props | `inputstream` ("Set the inputstream add-on that will be used"), `IsPlayable` ("mandatory for playable items"), `MimeType`, `StartOffset` (seconds); `ResumeTime/TotalTime` deprecated -> `InfoTagVideo.setResumePoint()`; `setContentLookup(False)` stops HEAD requests; `setMimeType` can avoid HEAD (`xbmc/interfaces/legacy/ListItem.h`) | For direct http(s)/debrid URLs set `setMimeType` + `setContentLookup(False)` to skip a HEAD round-trip (saves one RTT before play). Use `setResumePoint`, not the deprecated props. |
| `setResolvedUrl` | "Callback ... plugin has been resolved to a url"; `succeeded` bool; listitem = item to play (`ModuleXbmcplugin.h`) | A plugin invoked for a playable item **must** call it (even `False`) or Kodi waits; repo does (livefail.py:268 passes `False` on failure). Any slow resolve (RD unrestrict, torrent) before it blocks the dialog -> show busy, resolve in <=few seconds or hand off to a service/Player.play path. |

### 2.2 Skinning-manual items `[K]` (kodi.wiki 403; verify on device)

| Topic | What I know | Decision |
|---|---|---|
| Animation types | `WindowOpen, WindowClose, Visible, Hidden, VisibleChange, Focus, Unfocus, Conditional`; effects `fade, slide, rotate(x/y/z), zoom`; attrs `time, delay, tween, easing, reversible, pulse, loop, center, start, end, condition` | Map web tokens: fade+slide+zoom only. Effects restricted to alpha/transform of a whole control = cheap; they never re-layout. |
| Perf cost | Animations on large controls re-render the whole region each frame; Kodi renders dirty regions only if enabled ("dirty region rendering" setting); full-screen layers + overdraw are the main cost (DESIGN_PRINCIPLES.md:90 cites kodi.wiki Skin_Optimizations: overdraw target ~2.5, Estuary home ~4.2) | Measure overdraw on the V10 home before freezing; budget <= 3. |
| Includes | `<include name="x"><param name="p" default="..."/>` ... `$PARAM[p]`; `<definition>`, `<variable>` (conditional string values), `<constant>`; expressions via `<expression>` returning bool strings | Tokens compile to `Constants`/`Variables` in an `Includes_Tokens.xml`; param includes for card/button components (one definition, many uses). |
| Colours/themes | `colors/*.xml` palette files referenced by name, ARGB hex only; user picks theme in skin settings | Generated from DTCG tokens; light theme = second colors file. |
| Fonts | `Font.xml` `<fontset id unicode="true">`, `<font><name><filename><size>` (+`<aspect>`,`<style>`), font13 required (DESIGN_PRINCIPLES.md:70) | One Rubik fontset; sizes are fixed px per `<font>`. |
| Textures | `Textures.xbt` via TexturePacker (DXT/PNG packing; faster load, lower decode time) [K]; add-on media folder can hold loose PNG/JPG | Pack the 23+ `v8_*` textures into XBT only for the skin patch if load time shows up in profiling; loose files ok for add-on windows. |
| Image tags | `<texture border="l,t,r,b">` 9-slice, `aspectratio` stretch/scale/keep/center, `diffuse` (mask texture, cheap rounded corners), `colordiffuse`, `fadetime`, `<bordertexture>` | **Rounded posters = `diffuse` rounded-rect mask PNG** (repo already uses 9-slice glass/shadow). |
| Resolution | `<res width="1920" height="1080" aspect="16:9" scalemode="stretch">`; coordinates in that canvas; Kodi scales (4K uses same canvas); overscan = GUI calibration/skin zoom | One 1080i canvas; textures at 2x (already done in `bn_textures.py`). |
| Containers | `list`, `panel`, `fixedlist` (focus fixed at `focusposition`, content scrolls), `wraplist` (wraps, `focusposition`), `epggrid`; `onleft/onright/onup/ondown`; `pagecontrol`; `scrolltime`; `preloaditems` | Home rails = `fixedlist orientation=horizontal` with `focusposition`, `movement`, `scrolltime=200`. |
| **Not available** | No blur / backdrop-filter, no real shadows (use pre-rendered 9-slice shadow), no gradients except texture/`colordiffuse` gradient (`<colordiffuse>` on 2 colors via `GradientColor`-less diffuse), no arbitrary-radius rounding, no CSS filters, no variable fonts, no layout engine/flex, no per-glyph colour gradients | see 2.4 |

### 2.3 Add-on windows vs skin patch `[K + I]`

- `xbmcgui.WindowXML` / `WindowXMLDialog(xmlFilename, addonPath, defaultSkin='Default', defaultRes='1080i')` loads `resources/skins/Default/1080i/<name>.xml` from the **add-on**, falling back to the add-on's own skin folders, independent of the active skin. Fonts: the window uses the **active skin's fonts** (font names refer to the current skin's Font.xml) [K]; textures: from the add-on's `media/` folder via `special://home/addons/<id>/resources/skins/Default/media/` (resolved relative to the add-on skin) [K]. Whether the active skin's `Includes.xml` are available inside add-on windows: **unverified, test** [I].
- Consequence: a window built this way looks identical regardless of skin, but **fonts cannot differ from the active skin** unless the add-on window references `font*` names that the skin defines. Workaround: our skin patch (`skinpatch.py`) already edits Fentastic Font.xml? - not verified in this research; decide in V10 phase 2.

### 2.4 Decisions requested

**(1) Making Kodi look like the token-driven web design - three options**

| Option | What | Cost (estimates [I]) | Risk | Fit |
|---|---|---|---|---|
| A. Own WindowXML UI inside the add-on (home, details, picker, search windows as `WindowXML`) + Kodi native for playback/OSD | Add-on controls every pixel of its screens; independent of the active skin; tokens compiled into the add-on's own `Includes_Tokens.xml` + fonts | ~6-10 windows x (XML + Python controller); weeks, medium | Fonts come from active skin (2.3) unless we also install our own font set; list virtualisation (fixedlist) handled by Kodi, good; players OSD/dialogs remain skin-owned | **Best compromise**: "same look" for our content screens; Kodi still owns library/settings/OSD. |
| B. Patch the existing skin (today: skin.fentastic + regex patches, `skinpatch.py`) | Edit skin XML at install time | Low per change, but 27 patch functions already; each Fentastic update can silently break a regex | High fragility (regex on third-party XML), look limited by skin structure | Keep only for small injections (buttons, badges); do not use to reach pixel parity. |
| C. Full custom skin (own `skin.bn` with Font.xml, colors, Includes, all windows incl. Home, Video OSD, DialogSettings, etc.) | Full control incl. fonts, OSD, dialogs, seek bar | Largest: ~60+ XML files (Estuary-size), RTL conditions everywhere, device QA | Skin must be maintained across Kodi releases; owners' other features (Fentastic widgets) lost | Only if A proves insufficient; start with A and grow it into C window by window (the same includes/tokens carry over). |

Recommendation: **A now, with a thin custom font/colour set shipped as a skin-independent add-on resource, keep B only for OSD/player injections, and keep C as the long-term merge target.** Real numbers (hours, fps) must come from a prototype - none were measured here.

**(2) Web effects with no Kodi equivalent -> closest native substitute**

| Web effect | Kodi substitute |
|---|---|
| `backdrop-filter` / blur glass | Pre-rendered blurred artwork (generated at cache time) or dark `colordiffuse` scrim + 9-slice glass PNG (`v8_glass.png` exists) |
| CSS `box-shadow` elevation | 9-slice shadow textures per elevation (e1/e2/e3) - `v8_shadow.png` border 64 exists |
| `border-radius` on images | `diffuse` rounded mask, or pre-rounded textures from the image service |
| CSS gradients / dithering | Pre-rendered gradient PNG (full-width 1 px column stretched) with baked dither |
| Variable font weights | Separate static Regular/Medium/Bold TTF `<font>` entries |
| `clamp()` / container queries | None; separate includes per aspect via `<res>` entries |
| `prefers-reduced-motion` | Skin bool setting + constant for animation `time` |
| `oklch()`, `color-mix()` | Pre-compiled hex ARGB in colours files |
| Spring/elastic easing | Cubic/Quad tweener ease-out (decision U6) |
| Skeleton shimmer | Static grey placeholder + `fadetime` crossfade when art arrives |

**(3) What Kodi does better than the web side**
- Fast, native list/fixedlist focus handling and D-pad semantics (`onup/ondown`, focus memory, `pagecontrol`) - no JS focus manager needed.
- `fadetime` crossfade + non-blocking texture load + fallback image built in; hidden-image free (`GUIImage.cpp`).
- Texture cache on disk and `Textures.xbt` packing for instant start.
- Native player: refresh-rate matching (`videoplayer.adjustrefreshrate` option 0-3, `settings.xml`), hardware decode, passthrough, ISA for DRM/adaptive, subtitle rendering pipeline.
- GPU-composited alpha/slide/zoom animations on whole controls (cheap, no layout).
- Background services (`service.py`) that keep running while UI is closed; JSON-RPC on 9090.

### 2.5 Playback and UI-thread decisions `[K + source]`

| Topic | Fact / source | Decision |
|---|---|---|
| Handing a URL | `setResolvedUrl(handle, True, listitem)` from a plugin route (repo: providers.py:1072); `xbmc.Player().play(url, listitem)` from scripts/services | Instant-play path: item `IsPlayable=true`, resolve inside <= 1-2 s; if a long resolve (RD/torrent add) is needed, return `setResolvedUrl(False)` quickly and start `Player().play` from a service thread after a busy dialog [I]. |
| Headers | URL suffix `\|Header=value&...` (pipe) or `ListItem.setProperty('inputstream.adaptive.manifest_headers', ...)` for ISA [K] | Pipe headers for plain http; ISA headers for DASH/HLS; always URL-encode values. |
| MIME / lookup | `setMimeType(...)` + `setContentLookup(False)` avoid HEAD (ListItem.h) | Set for all debrid direct links (known mkv/mp4). |
| InputStream | `inputstream.adaptive` = DASH/HLS/Smooth (+ Widevine); `inputstream.ffmpegdirect` = live/timeshift/catchup/streams that Kodi's default player misreads [K] | Default: Kodi native player for mkv/mp4 over http; ISA only for manifests; ffmpegdirect for IPTV live if native fails. |
| Resume | `InfoTagVideo.setResumePoint(resume, total)`; `ResumeTime/TotalTime` props deprecated; `StartOffset` seconds (ListItem.h) | Migrate any `ResumeTime` use to `setResumePoint` (grep not done here). |
| Callbacks | `onAVStarted` fires after audio/video actually start; `onPlayBackStarted` fires earlier (before streams are open) [K]; repo uses both: service.py:1120, 1415 | Use `onAVStarted` for "playback really started" metrics and subtitle switching (repo already does, service.py:1211), `onPlayBackStarted` only to show UI. |
| Cache | Expert settings `filecache.*` (defaults buffermode 4, memorysize 20 MB, readfactor 400, chunksize 131072, level 2) | Kodi 21 stores these as settings, not only advancedsettings.xml [I from settings.xml]. On 1-2 GB boxes keep 20 MB; raise only after measuring rebuffer. |
| UI thread | Plugin directory has a timeout and shows a busy dialog; Python add-on code blocks it [K] | No network in `onInit`; build lists from cache and refresh in a thread; services run work in `threading.Thread` and post results via window properties. |
| Subtitles | `Player().setSubtitles(path)`, `showSubtitles(bool)`, `getAvailableSubtitleStreams()` [K] | Existing flow stays; just ensure Hebrew-capable font (U9). |

## Open items / to verify (cheap, high value)
1. Read kodi.wiki pages from a normal browser (Animating_Controls, Fonts, Skin_Optimizations, Add-on_unicode_WindowXML) - this session got 403 on all.
2. Device test: do U+2068/2069 or U+200F change Hebrew/Latin ordering in Kodi labels? (U10)
3. Device test: do add-on `WindowXML` windows see the skin's `Includes.xml` and fonts? (2.3)
4. Check whether skinpatch ever touches Fentastic `Font.xml`; verify Fentastic font covers Hebrew + Cyrillic.
5. Read full OFL.txt for Rubik / Heebo before bundling; add `OFL.txt` + attribution to repo.
6. Measure: overdraw on the V10 home, WebView memory with/without backdrop-filter - nothing measured in this report.
