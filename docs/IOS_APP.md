# BN Stream - the iOS / iPadOS app (V10, step I)

One unsigned IPA for iPhone and iPad (also runs as "Designed for iPad" on an Apple-silicon Mac). It is the live web
version (`web/`) in a `WKWebView` (`ios-app/`), with a built-in copy of `web/` for offline starts. Built only by the
`ios-app` GitHub workflow (macOS runner, owner's minutes); this PC is Windows. Older history and traps:
`ios-app/HANDOFF.md`. The Android counterpart of this step: `docs/ANDROID_APP.md`.

## Build and checks

| What | Where | Needs |
| --- | --- | --- |
| Checks without a Mac (project file, `bridge.js` syntax + device test, sample JSON, Swift bracket balance) | `python ios-app/Tests/check.py` | node, PyYAML |
| Unit tests of the device rules (`Tests/DeviceProfileTests.swift`, target `TeleNovaTests`, no host app) | `ios-app/build.sh test [udid]` | Mac, Xcode, XcodeGen |
| IPA / simulator build, self-test, tour, playtest | `.github/workflows/ios-app.yml` (not changed by V10) | macOS runner |

The self-test JSON (`Documents/selftest-live.json`) now also carries `device` = the profile the page saw.

## Device classes on Apple devices

`DeviceProfile.swift` (pure Foundation, unit-tested) classifies what `DeviceSignalsReader.swift` reads (public API
only, nothing that asks a permission):

| `cls` | Web `type` | Decided by |
| --- | --- | --- |
| desktop | desktop (phone when the window is narrower than 600 pt) | `ProcessInfo.isiOSAppOnMac` / Catalyst / idiom mac |
| tablet | tablet (phone when the app window is narrower than 600 pt: Slide Over, a narrow Split View or Stage Manager window) | idiom pad (iPad app on Apple Vision Pro: tablet, confidence 0.6) |
| phone | phone | idiom phone |
| tablet / phone / unknown | same | any other idiom: smallest side >= 600 pt / < 600 pt (confidence 0.5); no size at all: unknown |

Signals: idiom, hardware id (`utsname`, simulator model), iOS version, screen points / native pixels / scale, the app
window (multitasking), the page (web view) size and its safe area, the strip above the page, attached hardware
keyboard (`GCKeyboard`), mouse / trackpad (`GCMouse`), game controllers, Picture in Picture support, Low Power Mode,
CarPlay audio route, a second screen, camera present.

There is no TV, Fire TV, TV box, car head unit or Android Automotive class on iOS: an iOS app never draws on such a
screen.

### CarPlay: what is possible and what is not
- **Not possible:** showing BN Stream (or any web view, or video) on the CarPlay screen. CarPlay only shows apps in
  Apple's entitled categories (audio, navigation, communication, EV charging, parking, quick food ordering, ...), built
  from Apple's fixed templates (`CPTemplate`), with an entitlement Apple grants per app. A web page is not a template,
  and video apps are not a CarPlay category. An unsigned / self-signed IPA cannot hold the entitlement anyway.
- **Possible and done:** the app knows when the phone's sound goes to CarPlay (audio route `.carAudio`) and tells the
  page (`ios.carplay: true`, reason `carplay-audio`, `tn-device` when it changes). Sound already keeps playing in the
  background and with the screen locked (`UIBackgroundModes: audio`), so radio / audio-only content plays through the
  car's speakers like any audio app's sound, controlled on the phone.
- The owner's car device is an Android "CarPlay AI box" (class `car_box` of the Android app), not Apple CarPlay.

## To the page (additive; the web side is unchanged and works without it)

`bridge.js` adds, beside the existing `TeleNovaNative` members:
- `TeleNovaNative.device` - the same object the Android app gives (`docs/ANDROID_APP.md` "To the page"):
  `{v:1, type, cls, tv:'', confidence, input:'touch'|'mixed'|'pointer'|'dpad', inputs:[touch, pointer, keyboard,
  gamepad], form:'strip'|'wide'|'normal'|'tall', folded:false, scale:1, touchMin:44|0, screen:{wDp,hDp,swDp,density,
  dpi,pxW,pxH,inches,ratio}, safe:{t,r,b,l}, insets:{t,r,b,l}, policy:{orientation,pip,immersive,dpad}, reasons,
  build:{manufacturer:'Apple',brand:'Apple',model,device:'iPhone'|'iPad',hardware,sdk:<iOS major>}}` plus iOS-only
  `ios:{idiom, version, window:'full'|'split', mac, carplay, external, camera, lowPower, simulator}`.
  Sizes are points (= CSS px in the web view); `wDp/hDp` = the page's own area.
- `window` event `tn-device` (detail = the new profile) after rotation, Split View / Stage Manager resize, safe-area
  change, keyboard / mouse / game pad connect, CarPlay audio route, external screen, Low Power Mode, return to the
  foreground. An unchanged profile sends no event.
- `TeleNovaNative.deviceNow()` -> Promise of the profile measured now (bridge op `device`).
- The profile is in place at document start (`window.__tnDevInit` in front of `bridge.js`) and re-sent on every new
  document, so the page can read it before its first paint.

Field meaning on iOS:
- `safe` = what the PAGE keeps its content out of: the web view's own safe area (landscape notch / Dynamic Island
  sides, the home indicator). The page reaches the same values through `env(safe-area-inset-*)` (`viewport-fit=cover`).
- `insets` = what the APP already keeps the page out of: `t` = the status bar strip (and the offline bar when shown);
  the page starts below it (since 2.6.1). Left / right / bottom are 0: the page runs edge to edge there.
- `scale` is always 1 and `touchMin` 44 pt on touch (Apple's minimum), 0 in a Mac window.

## Window behaviour per class

| | iPhone | iPad | Mac window |
| --- | --- | --- | --- |
| Orientations | portrait + both landscapes (no upside down) | all four (needed for Split View / Stage Manager) | the window |
| Full-screen video | turns to landscape for a landscape or not-yet-known video (iOS 16+, element full screen); a portrait video stays upright; released on exit / stop / new page | kept | kept |
| Picture in picture | where the system supports it (`AVPictureInPictureController`) | same | same |
| During playback | screen stays on, home indicator hides, pull-to-refresh off, status bar hidden while turned | same (status bar always hidden on iPad, see `WEB_CHANGES_NEEDED.md` 6) | screen stays on |
| Layout | page below the status bar, safe area to the page | Split View / Slide Over / Stage Manager: the page gets the window size, type `phone` under 600 pt | type `phone` under 600 pt |
| QR scanning | camera | camera | menu item hidden and `scanQr()` answers `null` without a camera |

Keyboard (iPad Magic Keyboard), trackpad and game controllers reach the page through WebKit itself (key events,
pointer events, the Gamepad API); the app only reports that they are attached.

## Native playback hand-off
The Android app plays clear streams in its own Media3 player through `TeleNovaNative.player` (contract
`web/nativeplay.js`). The Android track of V10 improved that player; it did not add the hand-off (it existed since
6.7.5). **iOS does not have it** and does not expose `TeleNovaNative.player`, so `nativeplay.js` stays inert in the app
and the page plays in its own `<video>`, which on iOS already is Apple's AVFoundation player (HLS, MP4 / MOV, AirPlay,
PiP). A native player is only worth adding for what AVFoundation cannot play (MKV, AC3 / DTS in non-Apple
containers): that is the open "iOS / Mac VLCKit" item (a new dependency, an IPA size jump, and a Mac to build and
test it). It is listed in `ios-app/HANDOFF.md` and not started in V10.

## Not changed
`.github/workflows/ios-app.yml`, the bundle id, signing (unsigned IPA), the update check (GitHub releases `ios-*`),
file import / export, the helper relay, Google sign-in, the official-player overlay, the web files.

## Verified / not verified
Verified on Windows: `python ios-app/Tests/check.py` (project file and paths, `bridge.js` syntax, the device part of
`bridge.js` in a fake page - 16 checks, sample JSON fields, bracket balance of every Swift file).
Not verified (needs a Mac / the workflow / a device): Swift compilation, `TeleNovaTests`, the profile on a simulator
(the self-test JSON will show it), the landscape turn in element full screen, Split View / Stage Manager updates,
CarPlay audio detection in a car, an external screen, a Mac.
