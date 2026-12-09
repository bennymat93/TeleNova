# V10 Phase 2 / 21 - Design direction: "Kav" (קו)

One direction, as the owner asked. Inputs: `docs/v10/phase0/01..06`, `docs/v10/phase1/11`, `docs/DESIGN_PRINCIPLES.md` (rules 1-35),
`web/style.css:9-44,1112-1136`. Deliverables next to this file:

| File | What |
|---|---|
| `docs/v10/phase2/mock.html` | static mock: home, title page, link list (RTL Hebrew, no scripts, 0 external requests) |
| `docs/v10/phase2/tokens-example/bn.tokens.json` | prototype token source (DTCG shape), full palette + type + sizes + motion |
| `docs/v10/phase2/tokens-example/tokens_build.py` | prototype generator (Python stdlib, 150 lines), `--check` = contrast gate |
| `docs/v10/phase2/tokens-example/out/*` | generated: `tokens.css`, `colors_bn_dark.xml`, `colors_bn_light.xml`, `Font_bn.xml`, `Includes_Tokens.xml`, `textures.json`, `contrast.md` |

Honesty marks: **(m)** = computed / measured in this session by a command; **[K]** = Kodi skinning behaviour taken from
phase1/11 and not verified on a device; **[I]** = inference / proposal. Nothing here was seen on a real TV or in Kodi.
Contrast numbers are WCAG 2.x ratios computed from the shipped hex by `tokens_build.py`.

## 1. Three concepts weighed

| | A. "Glass Marquee" (evolve today's look) | B. "Poster Wall" (art-led) | **C. "Kav" (flat planes + one line)** |
|---|---|---|---|
| Organising idea | Indigo glass panels, gold glow, gem ring; what `style.css:1118-1125` already does (`--glass`, `--glass-blur:blur(24px)`, `--glow-accent`, `--bg-grad`) | Full-bleed backdrop of the focused title, scrim gradients, poster rows; the Netflix / Plex / Stremio family | Opaque flat planes, type-led; a single warm line is the only ornament and always means position / progress / readiness; UI shows link readiness before the press |
| Strengths | Continuity with 9.x; rich on a good screen | Familiar; artwork does the work | Every pixel is a solid colour, a line, text or a poster: identical from one CSS rule and from one 8x8 white PNG + `colordiffuse` in Kodi; highest luminance contrast; cheapest to draw |
| 720p washed-out TV | Glass edges, 1 px rims and glows vanish; large gradient (`--bg-grad`) bands on 8-bit panels (phase1/11 U13) | Scrim gradients band; text legibility depends on each backdrop; lifted blacks flatten the art | No gradients, shadows or thin strokes to lose; focus is a near-white plate (12.6:1 even in the washed simulation, section 3) |
| 360 px phone | Blur costs GPU memory on weak WebViews (U14); `html.lite` already turns it off (`shell_core.js:54-59`), so two looks exist | Backdrop leaves little room; one backdrop download per focus | Text-first rows fit 360 px without a second layout language; nothing to switch off |
| Kodi engine | No blur, no real shadow, no CSS gradient (phase1/11 section 2.2 "Not available") - every effect needs a pre-rendered substitute; today 23 4K textures (`bn_textures.py`) | Needs fanart per focus + full-screen layers; overdraw budget (rule 35) and slow boxes | Native: `colordiffuse`, 9-slice ring, `diffuse` mask, zoom / fade tweens. 4 small textures (section 7) |
| Distinct from other apps | Medium (glass is common) | Low (it is the category default) | High: no hero backdrop, no glass; readiness and the link ladder are first-class |
| Build cost [I] | Low on web, high on Kodi (substitutes, two looks) | Medium on web, high on Kodi | Lowest on both; one look for strong and weak devices, so no `lite` fork |

Why C wins: the owner's priorities are (1) nothing broken, (2) a press starts the right content at once, (3) Web and Kodi
identical, (4) original. A and B rely on effects that Kodi does not have and that weak panels destroy, so parity would be
a permanent chase of substitutes. C is defined only by things both engines draw natively, costs least to build and to
run, and its one original idea (showing readiness and resume state with the same line) serves priority 2 directly
instead of decorating it.

## 2. Kav - the core idea

Flat, opaque ink-navy planes, warm paper text, and one amber line ("kav"): the line is the only ornament in the product
and it always carries state - where you are (selected tab, recommended link), how far along (progress), and whether a
press will play instantly (readiness). Everything else is Rubik type and artwork; there is no blur, glass, shadow,
gradient or glow anywhere, so the same picture comes out of a CSS rule and out of a Kodi texture tint.

Fixed rules of the language:
1. Planes: `bg` (page) < `s1` (row / panel) < `s2` (control, raised) < `s3` (hover / track). Depth = lightness step, never shadow.
2. Focus (one style, 2 cues, rule 15): **paper**. Flat controls invert to a paper plate with ink text + a paper ring; cards get the paper ring, their caption plate inverts, and only the artwork scales 1.05.
3. Amber is never focus. Amber = the kav (state) and the single primary action per screen.
4. State is never colour-only: readiness uses shape (filled dot / open arc / hollow square / slash) + a word.
5. Two radii (12 / 6 at 1080), strokes >= 3 px at 1080 (>= 2 physical px at 720p), ring 6 px (4 physical px at 720p).

## 3. Palette (authored in OKLCH, shipped as sRGB hex on both targets)

Source: `tokens-example/bn.tokens.json`; hex by `tokens_build.py` (m). Neutrals share hue 265 (ink), text hue 90 (paper).

| Token | Dark OKLCH (L C H) | Dark hex | Light OKLCH | Light hex |
|---|---|---|---|---|
| bg | 0.17 0.022 265 | `#0B0F19` | 0.965 0.006 90 | `#F5F3EF` |
| s1 | 0.215 0.024 265 | `#141925` | 1 0 0 | `#FFFFFF` |
| s2 | 0.265 0.026 265 | `#1F2532` | 0.93 0.008 90 | `#EAE8E2` |
| s3 | 0.33 0.028 265 | `#2E3544` | 0.89 0.010 90 | `#DDDBD3` |
| line (decorative) | 0.40 0.026 265 | `#414856` | 0.84 0.010 90 | `#CDCAC3` |
| line-strong (control edge) | 0.63 0.022 265 | `#838997` | 0.56 0.015 265 | `#70757E` |
| text | 0.955 0.012 90 | `#F3F0E7` | 0.21 0.022 265 | `#131823` |
| text2 | 0.82 0.014 265 | `#C0C4CD` | 0.40 0.022 265 | `#424854` |
| text3 | 0.71 0.018 265 | `#9CA2AD` | 0.45 0.020 265 | `#505561` |
| accent (kav, primary fill) | 0.80 0.14 80 | `#EDB345` | same | `#EDB345` |
| on-accent | 0.20 0.03 80 | `#1D1406` | same | `#1D1406` |
| accent-text | = accent | `#EDB345` | 0.47 0.10 75 | `#7B5100` (gamut-clipped) |
| focus / on-focus | 0.955 0.03 90 / = bg | `#F8F0DA` / `#0B0F19` | = text / = bg | `#131823` / `#F5F3EF` |
| ok | 0.80 0.15 155 | `#61DA92` | 0.47 0.12 155 | `#006E3B` (gamut-clipped) |
| danger | 0.74 0.15 25 | `#FB817A` | 0.50 0.18 27 | `#B32322` |
| info | 0.78 0.09 240 | `#81BFEB` | 0.48 0.12 250 | `#1A609E` |
| live / on-live | 0.52 0.19 27 / 1 0 0 | `#BE2323` / `#FFFFFF` | same | same |

Contrast (m; `out/contrast.md`; gate = WCAG 2.2, 4.5 text / 3 non-text; 0 gate failures). "Washed" = the same pair after
mapping 0-255 to 16-235 (a limited-range signal shown full-range: lifted black, dimmed white) - a computed simulation,
not a TV measurement.

| Pair | Need | Dark | Dark washed | Light | Light washed |
|---|---|---|---|---|---|
| text on bg / s2 / s3 | 4.5 | 16.81 / 13.46 / 10.78 | 12.56 / 9.87 / 8.04 | 16.02 / 14.49 / 12.81 | 11.77 / 10.74 / 9.60 |
| text2 on bg / s2 | 4.5 | 10.96 / 8.78 | 8.52 / 6.70 | 8.29 / 7.50 | 6.39 / 5.83 |
| text3 on bg / s2 | 4.5 | 7.46 / 5.98 | 6.05 / 4.76 | 6.74 / 6.09 | 5.35 / 4.89 |
| accent-text on bg / s2 | 4.5 | 10.15 / 8.13 | 7.92 / 6.23 | 6.28 / 5.68 | 5.09 / 4.65 |
| on-accent on accent | 4.5 | 9.64 | 7.45 | 9.64 | 7.45 |
| on-focus on focus (inverted plate) | 4.5 | 16.84 | 12.58 | 16.02 | 11.77 |
| focus ring on bg / s2 | 3 | 16.84 / 13.49 | 12.58 / 9.89 | 16.02 / 14.49 | 11.77 / 10.74 |
| line-strong on bg / s2 | 3 | 5.46 / 4.38 | 4.60 / 3.62 | 4.18 / 3.78 | 3.56 / 3.25 |
| ok on bg / s2 | 4.5 | 10.90 / 8.73 | 8.43 / 6.62 | 5.75 / 5.20 | 4.78 / 4.36 |
| danger on bg / s2 | 4.5 | 7.77 / 6.23 | 6.20 / 4.87 | 5.96 / 5.39 | 5.12 / 4.67 |
| info on s2 | 4.5 | 7.73 | 5.96 | 5.34 | 4.43 |
| on-live on live | 4.5 | 6.08 | 5.25 | 6.08 | 5.25 |

Notes: `line` (2.08:1 on bg, m) is decorative only - never the sole edge of a control. `bg` L 0.17 is at the floor of
phase1/11 U13(b) (not below the `#0b0d12` level, never `#000`). In the washed simulation the old gold focus ring
(`#e2b13c` on `#0b0d12`, `style.css:10-11`) gives 7.72:1; the paper ring gives 12.58:1 (m). Light theme is for phone /
desktop; the TV shell and Kodi default to dark. The 8 theme packs (`theme.js:22+`) collapse to dark + light [I - owner may want accent variants later; the token file allows it without new CSS].

## 4. Typography

**Rubik**, static TTF Regular 400 / Medium 500 / Bold 700, bundled on both targets. Reason: the only family in the
research with Hebrew + Latin + Cyrillic in one file set (phase1/11 section 1.2), and Kodi drops any glyph the TTF
lacks and fakes bold when no static bold exists (phase1/11 section 2.1, 1.2). Today neither side bundles a font
(`web/style.css:1136` names Rubik without `@font-face`). Web: `web/fonts/Rubik-{Regular,Medium,Bold}.woff2` +
`@font-face` with `font-display:swap`, precached by the service worker. Kodi: the same three as TTF. No second
typeface, no italics, no Light. Open: copy `OFL.txt` into the repo and read its Reserved Font Name clause before
subsetting (phase1/11 open item 5); file sizes not measured.

| Step | TV / Kodi px on the 1920x1080 canvas | Physical px at 720p (x0.667, m arithmetic) | Compact px (phone / tablet / desktop) | Weight | Use |
|---|---|---|---|---|---|
| label | 24 | 16 | 13 | Medium | meta, chips, readiness, captions |
| body | 28 | 18.7 | 16 | Regular | rows, buttons, synopsis |
| title | 34 | 22.7 | 20 | Medium | row headers, card title on focus |
| headline | 44 | 29.3 | 25 | Bold | resume title, sheet titles |
| display | 64 | 42.7 | 32 | Bold | title page name only |

5 sizes (rule 3 allows 6); TV floor 24 px (rule 1); the smallest size is Medium, not Regular, because at 720p it is 16
physical px. Line height 1.2 for headline / display, 1.4 body. Titles are one line with truncation / scroll on focus
on both targets (Kodi wraps before bidi, phase1/11 U10). Every Latin or numeric run inside Hebrew is isolated: `<bdi>`
on web (the mock does this everywhere; fixes the class of D8), separate labels on Kodi until the U+2068/2069 device
test is done. Desktop at >1920 px scales the root (`calc(100vw/120)`), which removes D5 (4K PC with 9-10 px text).

## 5. Motion

| Token | Value | Kodi equivalent | What moves, and why |
|---|---|---|---|
| dur-fast | 150 ms | `time="150"` | focus: plate colour, ring, artwork scale 1.00 -> 1.05 - confirms "you are here" within one remote repeat |
| dur-mid | 250 ms | `time="250"` | the kav: slides under the newly selected tab, grows to a new progress / readiness value; sheets (link ladder, menus) slide 24 px + fade from the inline-end edge - shows where the layer came from |
| dur-slow | 400 ms | `time="400"` | only player open / close (fade to the picture) |
| ease-out | `cubic-bezier(0,0,0,1)` | `tween="cubic" easing="out"` | everything that enters or follows focus |
| ease-inout | `cubic-bezier(0.2,0,0,1)` | `tween="cubic" easing="inout"` | the kav travelling between two positions |
| focus-scale | 1.05 (cards only; rows and buttons do not scale) | `effect="zoom" end="105"` | rule 16 |

Rules: page changes are a 150 ms fade, never a full-screen slide (cheapest on both; no layout). Posters fade in 200 ms
over a flat `s2` plate (Kodi `fadetime`, phase1/11 section 2.1). **That flat plate is the skeleton** the brief asks
for: every card, row and text block has a same-size `s2` / `s3` placeholder from the first paint, so nothing shifts
when data arrives; only the moving shimmer is left out (cost on weak boxes, no Kodi equivalent). One looping animation exists:
the "checking" readiness arc (opacity pulse 1200 ms; web `@keyframes`, Kodi `pulse` [K]); it stops when the state
resolves. No bounce / elastic / parallax / autoplay previews. `prefers-reduced-motion` and the existing Kodi "reduce
motion" setting set all durations to 0 and scale to 1 (generated, section 9).

## 6. How it looks

Checked on the mock with Playwright Chromium (m): 9 runs (360x800, 768x1024, 1920x1080, 3840x2160, TV scale at 1280x720 /
1920x1080 / 3840x2160, light, washed): horizontal overflow 0 px in all, 0 external requests, 48 keyboard-focusable
elements, smallest text 13 px compact, 16 px at TV-scale 1280x720, 24 px at 1920, 48 px at 3840.
Re-checked after the review fixes (m, `mock-owner.html`, current Chromium only): 320, 360, 768, 1366x768, 1920, 3840
and TV scale 1280x720 / 1920 / 3840: `dir=rtl`, 0 px overflow, 0 external requests, 51 / 51 focusables with a ring,
header bar no longer scrolls at 320-360 (scrollWidth = clientWidth), body font resolves to the inlined Rubik.

| | 720p washed-out TV | 360 px phone |
|---|---|---|
| Layout | 1920 canvas scaled x0.667; safe area 96 / 54 canvas px; resume deck = 1 large card + 3 rows; rails show 6.5 posters with 40 px gaps (rule 11) | one column: resume card (still on top), 3 resume rows, chips wrap, rail shows 2.5 posters; link rows become 2-3 text lines |
| What survives | all information is text >= 16 physical px, solid planes one lightness step apart, 4 px ring, 4 px kav; nothing depends on hue, thin strokes or gradients. Focused control = paper plate, the largest luminance jump on the screen | same components, compact tokens; targets 44 px (`--ctl`); no blur to disable, so no separate `lite` look |
| Known weak spots | planes `bg`/`s1` are only 1.09:1 apart (m: 16.81 vs 15.42 text ratios) - on a crushed-black panel rows may merge with the page; that is why row content never depends on the plane edge, and why Device check keeps a grey-ramp card (phase1/11 U13d) | 6 columns of the link ladder do not fit: file name and audio drop to their own lines (mock) |

Mock notes: toggles at the top are mock-only (`:has()` checkboxes): TV scale, light, washed approximation (a CSS
filter, cruder than the computed table in section 3). `mock.html` is the small source without fonts;
`mock-owner.html` (written by `python src/qa/v10/mock_embed.py`, 392 KB) inlines Rubik Regular + Bold so a phone or TV
shows the real typeface. No Rubik Medium exists on this PC, so weight 500 is drawn with Regular there.
Review changes in the mock: focus rules use plain `:focus`; no `aspect-ratio` / `inset-inline`; the readiness sentence
is a normal inline run; on a phone the six entries are one bar of equal cells ("שידור חי" becomes "חי"), which in the
product is fixed to the bottom edge; Home rail cards carry a readiness mark only where a verdict is already kept
(2 of 9 in the example), the title page states the best link only, episodes mark only resume and next. Posters are placeholder gradients; the product itself draws no gradients.

## 7. Mapping to the Kodi engine

Target: BN-owned WindowXML windows inside the add-on (phase1/11 option A; phase0/03 section 6 item 1), 1080 canvas.

| Element | Web | Kodi | Native? |
|---|---|---|---|
| Flat planes | `background:var(--bn-s1)` | `<texture colordiffuse="bn_s1">bn_white.png</texture>` (8x8 white) | native |
| Rounded plane / poster | `border-radius` | 9-slice `bn_mask.png` as `diffuse` (56x56 at 2x, border 24) [K] | substitute, 1 texture |
| Focus ring | `outline` + `outline-offset` | 9-slice `bn_ring.png` (80x80 at 2x, border 36, stroke 12) tinted `bn_focus`, `<visible>Control.HasFocus()` | substitute, 1 texture |
| Inverted plate | `.inv:focus{background;color}` + pointer reset (7a) | `<texturefocus colordiffuse="bn_focus">`, `<focusedcolor>bn_on_focus</focusedcolor>` vs `<textcolor>bn_text</textcolor>` | native |
| Kav (progress / readiness / selected) | `<span class="kav"><i style="width:62%">` | `<control type="progress">` with `bn_white.png` tints, or an image whose width is set from Python | native |
| Readiness shapes | CSS shapes | 4 small PNGs (dot / arc / square / slash) tinted by `colordiffuse` - not font glyphs (a missing glyph vanishes) | substitute, 4 textures |
| Focus zoom, fades, slides | CSS transition | generated `bn_anim_focus` include (section 9), `WindowOpen` fade / slide | native |
| Rails | flex + scroll | `fixedlist` / `list` horizontal, `scrolltime=200`, `preloaditems` [K] | native (better than web: focus memory built in) |
| Poster fade-in | `transition:opacity` | `<fadetime>200</fadetime>` + flat fallback texture | native |
| RTL | `dir=rtl` + logical properties | explicit right alignment and mirrored `onleft/onright` per language condition (rule 33) | manual - cost item |
| Type | `@font-face` Rubik | `Font.xml` entries `bn_label..bn_display` -> `Rubik-*.ttf` | see risk R1 |
| Responsive layout | media queries | none: one 1080 layout; 720p is Kodi's own scaling | n/a |
| Peek line (details of the focused card) | sibling shown on focus | one label bound to `Container(id).ListItem.Property(peek)` | native, cheaper than web |

Not needed at all in Kav, therefore no substitute to build: blur / glass, shadows, gradients, glow, skeleton shimmer,
variable font weights. Texture count drops from 23 generated 4K PNGs (`bn_textures.py`) to 7 small ones [I for the
final count; `out/textures.json` lists the 4 structural ones]. Fentastic patching (`skinpatch.py`) stays only for the
OSD / player injections that already exist.

## 7a. Minimum browser engine and CSS rules for old TVs (added in review)

Facts (m, grep of 9.4.9 `web/style.css`): focus is already written as plain `:focus` plus a
`:focus:not(:focus-visible)` reset (`style.css:73-74`) and the TV shell uses `:focus` only (`:76`); `gap:` appears 79
times unguarded, `aspect-ratio` sits behind `@supports` (`style.css:4` states the rule), `inset-inline*` 7 times.
Which engines the owner's TVs run is **not measured**; that old webOS / Tizen engines lack `:focus-visible`,
flex `gap` and `aspect-ratio` is inference.

| Rule for V10 CSS | Why |
|---|---|
| **Floor = what 9.4.9 needs today**: custom properties, flexbox, grid, ES2017. V10 may not raise it. On the floor every screen must be operable: focus visible, nothing overlapping, text readable; spacing may be coarser | "old TVs" is a stated goal; no V10 feature may cost a device that works now |
| Focus: `X:focus{ring / plate}` then `X:focus:not(:focus-visible){reset}`; never a rule that exists only as `:focus-visible`. TV shell: `:focus` only | an engine without `:focus-visible` drops the second rule whole and keeps the first (the 9.4.9 pattern) |
| The plate reset uses `--plate` / `--ink` resting colours declared per component (see mock) | a reset must know what to go back to |
| `aspect-ratio` only inside `@supports (aspect-ratio:1)`, after a fixed height or padding-top line | 9.4.9 rule, `style.css:1337-1338` |
| Flex `gap` cannot be detected by `@supports`. V10 components space flex children with margins (`.row>*+*{margin-inline-start}`) or use grid, where `gap` is old; flex `gap` is allowed only where a missing gap leaves controls touching but usable | 9.4.9 already relies on it 79 times, so this is "no worse", improved where cheap |
| `inset-inline`, `:has()`, `clamp()`, `dvh`: never unguarded; `:has()` not at all in product CSS | the mock's three toggles use `:has()` - mock only |
| Gate (PLAN U2 / U3): the focus walk and one screenshot set run in an old Chromium build (the oldest Playwright can still drive on this PC, version recorded) **and** the owner reads the engine version off his oldest TV from Device check (it copies the user agent, `web/devcheck.js:570`); the floor row above is then replaced by that measured number | today's headless check uses current Chromium only and proves nothing for old engines |

## 8. Unlike Netflix / Apple TV / Plex / Stremio

Observations from general knowledge of those apps, not a study [I]. **The brief's research items "leading streaming
UIs" and "10-foot UI sources" were not carried out** (phase1/11 fetched none of them and holds no URL); this table
is therefore an opinion, and "clearly unlike" is unproven until the bounded research step RS in PLAN section 7 runs.

| Them | Kav |
|---|---|
| Netflix / Plex: hero backdrop + autoplay preview drives the home screen | no hero, no backdrop: home opens on a resume deck with the Play button focused; details live in a one-line peek under the rail |
| Apple TV: glass, parallax posters, depth by blur and shadow | flat opaque planes; depth is a lightness step; focus is an inverted paper plate, not lift + glow |
| All four: focus colour = brand or white glow, accent used everywhere | paper = focus only; amber = state only (the kav) |
| Stremio: stream list is raw release names per add-on | "ladder": one ranked list with fixed columns (state, source, quality, size, audio / subs), recommended row marked, file name demoted to a caption |
| None show whether a press will start instantly | readiness dot on cards, title page and episodes; resume card names the link it will use |
| Hebrew is a mirrored translation | designed RTL-first; numbers / Latin isolated; play glyph and seek bar keep time direction |

## 9. Interface ideas, each tied to a Phase 0 finding

| # | Idea | Observed problem it answers |
|---|---|---|
| I1 | **Resume deck**: first thing on Home; Play focused on entry, one press resumes with the remembered link; 3 more resume rows beside it | Kodi root is up to 18 flat rows (`default.py:238-273`, phase0/03 4.1); rules 27-28; "known good link" memory exists on web only (phase0/05 section 5); next episode = full re-search (`sources.js:2966`) |
| I2 | **Readiness on the surface** (dot + word; **only where a verdict already exists**: resume / history cards, files already in the account, the title page after its one search, the resume and next episode - phase2/22 section 4.8 "Readiness outside the link list"; a discovery card has no mark): filled = resolved and playable now, arc = checking, square = needs download, slash = failed | RD work happens after the press, serially and invisibly (`sources.js:2025`, `rdv.js:391-405`); pre-check results are discarded (`rdv.js:303`); "cached" no longer means playable (phase1/13: error 35). The UI can only show this if the resolver pre-resolves the top links on focus - that is the phase-3 resolver work, this is its display |
| I3 | **Play = best link, ladder is optional**: title page primary button plays the recommended link; "all links" opens the ladder | picker opens only after alias wait, paging, AI verify (phase0/05 B6); Kodi has no title page at all (`default.py:608-617`) |
| I4 | **The ladder**: one merged ranking on both platforms, fixed columns, filter chips with counts (ready now / 4K / 1080p / Hebrew dub / with subtitles), matched file shown for packs | web = one merged list, Kodi = fixed TG -> RD -> rest groups (phase0/05 section 5); a pack with no file hint plays the largest file and counts as success (phase0/06 bench bug) - the row states which file will play |
| I5 | **Failure stays in place**: a failed row turns to "not available" with the reason, the next row starts by itself, focus stays in the ladder / player | unplayable file shows only a spinner (D13); dead link found only at 20 s and failover is serial (phase0/04); nova tile path loses failover entirely (phase0/05 B3) |
| I6 | **Switch source without leaving the player**: Up in the player opens the top of the same ladder as a strip (3 ready rows + "more") | next link / quality switch are web-only (phase0/03 4.4); Kodi has no mid-film failover (B14) |
| I7 | **Press feedback rule**: any press that needs the network turns the pressed control into a stage label ("resolving link" -> "buffering") within 150 ms | RD press waits up to 6 s + 1.5 s with the sheet unchanged (`sources.js:2025`); Internet Archive press waits up to 15 s silently (`sources.js:1536,1561`) |
| I8 | **Search**: one field; the mode selector sits after the field as a chip row, not inside it; first focus on a page is never a text field on TV; results grouped by kind with local hits (history, favourites, resume) first; header keeps the start of the query, isolated | D1 (icon over the mode button, `style.css:150-152`), D2 (keyboard opens by itself on 8 TV pages, `osk.js:221-232`), D9, D4 (`hub.js:386`); AI modes 10 web vs 8 Kodi (phase0/03 4.2) |
| I9 | **"How much time do you have?"** chips on Home (under 30 min / 90 min / whole evening / with kids / surprise me) -> a short filtered shelf from sources already loaded | finding something to watch today needs a walk through 16 menu entries (web) or 18 rows (Kodi) in different orders (phase0/03 4.1); cheap: filters by runtime / type, no new data source [I] |
| I10 | **One menu on both**: Home, Movies, Series, Live, Search, More (everything else, same order) | menu structure and order differ between web and Kodi (phase0/03 4.1); four product names in UI text (K7) - the header says "BN Stream" only |
| I11 | **Peek line** instead of a hero: one text line under a rail describes the focused card (year, kind, length, readiness) | hero + first-run home pull ~0.8 MB of data and 10 long tasks at cpu x6 (phase0/01); a text line costs no request |

## 10. Design system: one source of truth

### 10.1 Format and location - options

| Option | How | For | Against | Verdict |
|---|---|---|---|---|
| **1. DTCG JSON + in-repo Python generator** | `src/design/bn.tokens.json` (DTCG 2025.10 shape: `$type`, `$value`, aliases `{a.b}`, OKLCH colour objects, `$extensions` for TV values and Kodi tween names) -> `src/tools/tokens_build.py` | repo tooling is already Python (`src/tools/bump.py`, `package.py`, `bn_textures.py`); stdlib only, no install; Kodi outputs (ARGB, Font.xml, constants, texture sizes) are custom anyway; contrast gate runs in the same script; prototype exists and runs (150 lines) | we own the generator; DTCG is a Community Group report, not a standard (phase1/11 U5) | **chosen** |
| 2. Style Dictionary | same JSON, Node tool with custom formats | ready-made CSS output, ecosystem | adds Node + npm dependencies to a repo with no bundler and no package manifest for the web (phase0/01: plain script tags); every Kodi format would still be hand-written as a custom formatter; OKLCH -> hex and the contrast gate still custom | rejected: more moving parts for the same custom code |
| 3. Hand-kept twin files + a parity test | `web/tokens.css` and Kodi XML edited by hand, a QA test compares values | zero tooling | two places to edit for ever; `style.css` already has 613 `--` mentions (phase1/11 U5) and Kodi values live in regex patches; drift is the current disease (11 byte-identical libs duplicated, version in 6+ places - phase0/01 section 9) | rejected |
| 4. CSS as the source, parsed to Kodi | generator reads `tokens.css` | web needs no build | CSS cannot carry Kodi-only facts (tween name, font file per weight, TV px) or OKLCH authoring with a hex guarantee | rejected |

Location and flow [I]: source `src/design/bn.tokens.json`; generator `src/tools/tokens_build.py`; outputs are
**committed** (web has no build step): `web/tokens.css` (loaded before `style.css`, added to the `sw.js` precache list),
`src/plugin.video.nova/resources/skins/Default/colors/defaults.xml` [K: verify that add-on windows read their own
colours file], `.../1080i/Includes_Tokens.xml` [K: phase1/11 open item 3], `Font_bn.xml` fragment, `textures.json` read
by `bn_textures.py`. Safety net that does not depend on [K]: the generator can also substitute `{{bn.color.bg}}` /
`{{bn.size.ring}}` in window XML templates at build time, so a window works even if Kodi ignores the add-on's colours /
includes files. Release recipe gains one line (`python src/tools/tokens_build.py --check`) and one QA test: outputs are
up to date with the JSON, and no hex literal / px font size outside the generated files in new V10 CSS and XML.

### 10.2 Worked example - 6 tokens (real output of the prototype, m)

Source (`bn.tokens.json`, abridged):
```json
"color":  {"$type":"color","dark":{
   "bg":     {"$value":{"colorSpace":"oklch","components":[0.17,0.022,265]}},
   "accent": {"$value":{"colorSpace":"oklch","components":[0.80,0.14,80]}},
   "focus":  {"$value":{"colorSpace":"oklch","components":[0.955,0.03,90]}}}},
"font":   {"size":{"$type":"dimension",
   "body":   {"$value":{"value":16,"unit":"px"},"$extensions":{"bn.tv":28,"bn.weight":"Regular"}}}},
"size":   {"$type":"dimension",
   "ring":   {"$value":{"value":3,"unit":"px"},"$extensions":{"bn.tv":6}}},
"motion": {"dur":{"$type":"duration","fast":{"$value":{"value":150,"unit":"ms"}}},
           "ease":{"out":{"$type":"cubicBezier","$value":[0,0,0,1],"$extensions":{"bn.kodi":{"tween":"cubic","easing":"out"}}}}}
```

| Token | Web (`out/tokens.css`) | Kodi |
|---|---|---|
| color.dark.bg | `--bn-bg:#0b0f19` | `colors`: `<color name="bn_bg">FF0B0F19</color>` |
| color.dark.accent | `--bn-accent:#edb345` | `<color name="bn_accent">FFEDB345</color>` |
| color.dark.focus | `--bn-focus:#f8f0da` (light block: `#131823`) | `<color name="bn_focus">FFF8F0DA</color>` (light colours file: `FF131823`) |
| font.size.body | `:root{--bn-fs-body:16px}` and `:root[data-shell=tv]{--bn-fs-body:1.75rem}` (= 28 px of the 1920 canvas, same unit scheme as `style.css:41`) | `Font.xml`: `<font><name>bn_body</name><filename>Rubik-Regular.ttf</filename><size>28</size></font>` |
| size.ring | `--bn-ring:3px`; TV `0.375rem` | `<constant name="bn_ring">6</constant>`; `textures.json`: `bn_ring.png` 80x80, border 36, stroke 12 (2x, like `bn_textures.py`) |
| motion.dur.fast + ease.out | `--bn-dur-fast:150ms; --bn-ease-out:cubic-bezier(0,0,0,1)`; reduced motion block sets `0ms` | `<constant name="bn_dur_fast">150</constant>` and include `bn_anim_focus`: `<animation effect="zoom" start="100" end="105" center="auto" time="150" tween="cubic" easing="out" reversible="false">Focus</animation>` |

Use on each side:
```css
.card:focus-visible .art{outline:var(--bn-ring) solid var(--bn-focus);outline-offset:var(--bn-ring);
  transform:scale(var(--bn-focus-scale));transition:transform var(--bn-dur-fast) var(--bn-ease-out)}
```
```xml
<control type="image"><texture border="36" colordiffuse="bn_focus">bn_ring.png</texture>
  <visible>Control.HasFocus(50)</visible><include>bn_anim_focus</include></control>
<control type="label"><font>bn_body</font><textcolor>bn_text</textcolor></control>
```

## 11. Risks and build cost

| # | Risk | Mitigation |
|---|---|---|
| R1 | Add-on WindowXML windows use the **active skin's** font names [K] (phase1/11 section 2.3) - Rubik may not be reachable from an add-on window | first prototype task (K0, a hard gate): test on the PC's Kodi 21.3. The fallback is **new work, not existing code**: `skinpatch.py` has no `Font.xml` handling today (review grep: only font names inside patched controls; phase1/11:103 "not verified"). It needs: a `Font.xml` patch step adding the `bn_*` entries, copying the 3 TTFs into the skin's `fonts/`, re-applying after every skin update (as the other patch steps do at service start), and a rule for a non-Fentastic skin (windows fall back to that skin's default font and the look differs - stated to the user in Device check). Cost S-M [E], only if K0 fails R1 |
| R2 | Add-on colours / includes files not honoured [K] | build-time template substitution (10.1) |
| R3 | Flat can read as plain | the quality is in type, spacing and the consistency of the kav; judge on the mock before building. Artwork carries the colour |
| R4 | Readiness UI promises what the resolver must deliver; a wrong "ready" is worse than none | show the dot only from a real verdict (web `rdv` verdict store, Telegram probe, Kodi link test); no verdict = no dot. Home never searches per card (phase2/22 4.8); the mock was redrawn to match. Depends on the resolver work |
| R5 | `bg` / `s1` planes merge on crushed-black panels | content never relies on the plane edge; display-check card; `s1` could move to L 0.23 after a device look |
| R6 | Kodi RTL is manual (no mirroring) | one set of param includes for row / card / button, each with an RTL variant; 6 window types only |
| R7 | Collapsing 8 theme packs to dark + light removes a shipped feature (theme ids are synced 8 = 8, phase0/03) | **owner decision**; accent variants are a 2-token change per theme if wanted |
| R8 | Migration of `style.css` (1351 lines, own token names `--s1`, `--fs-*`) | alias phase: `--s1:var(--bn-s1)` etc. in one block, then delete old names screen by screen; D11 / D12 inline styles go at the same time |

**No Kodi estimate is firm before K0**: every Kodi row above marked [K] (window fonts, colours, includes, masks,
`pulse`, `preloaditems`) has not been seen on a device, and kodi.wiki was unreachable during research.

Build cost, relative [I - no hours measured]: tokens + generator + fonts = small (prototype done); web re-skin = medium
(token aliasing first, then home / title / ladder / search / player chrome); Kodi = the large item regardless of
direction: 6 BN windows (home, title, ladder, search, player strip, prompt), XML + Python controller each - Kav keeps
each one to planes, labels, lists and 7 textures. Runtime cost: no blur / shadow layers, no backdrop downloads, no
shimmer; at most 2 full-screen layers per window (rule 35).
