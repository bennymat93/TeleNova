import Foundation

// V10 (track I): the device profile of the iOS app, the same additive field the Android app gives the page
// (android DeviceProfile.java toJson, docs/ANDROID_APP.md "To the page"):
//   TeleNovaNative.device = {v:1, type, cls, tv, confidence, input, inputs, form, folded, scale, touchMin,
//     screen:{wDp,hDp,swDp,density,dpi,pxW,pxH,inches,ratio}, safe:{t,r,b,l}, insets:{t,r,b,l},
//     policy:{orientation,pip,immersive,dpad}, reasons, build:{manufacturer,brand,model,device,hardware,sdk},
//     ios:{idiom, version, window, mac, carplay, external, camera, lowPower, simulator}}      <- "ios" is iOS-only
// Pure Foundation (no UIKit): every rule is unit-tested by Tests/DeviceProfileTests.swift. DeviceSignals.swift reads
// the real values from UIKit / GameController / AVFoundation.
//
// iOS points are CSS px in the web view, so "dp" here = points (the same unit the Android profile gives the page).

struct DeviceSignals {
    var idiom = "phone"              // phone | pad | mac | tv | carPlay | vision | unspecified (UIUserInterfaceIdiom)
    var iosAppOnMac = false          // ProcessInfo.isiOSAppOnMac ("Designed for iPad" on an Apple-silicon Mac)
    var macCatalyst = false
    var model = ""                   // hardware id (utsname machine): "iPhone15,2", "iPad13,8"; simulator: its model
    var systemVersion = ""           // "17.5"
    var simulator = false
    var screenW = 0.0, screenH = 0.0 // UIScreen bounds in points, current orientation
    var pxW = 0, pxH = 0             // UIScreen nativeBounds (pixels, portrait)
    var scale = 1.0                  // UIScreen scale (2 / 3)
    var appW = 0.0, appH = 0.0       // the app's own window in points (smaller in Split View / Slide Over / Stage Manager)
    var windowW = 0.0, windowH = 0.0 // the page (web view) in points: the app window minus the strip above the page
    var safeT = 0.0, safeR = 0.0, safeB = 0.0, safeL = 0.0       // web view safe area: the PAGE keeps content out of it
    var insetT = 0.0, insetR = 0.0, insetB = 0.0, insetL = 0.0   // what the APP already keeps the page out of
    var touch = true
    var keyboard = false             // a hardware keyboard is attached (GCKeyboard)
    var pointer = false              // a mouse / trackpad is attached (GCMouse)
    var gamepad = false              // a game controller is attached (GCController)
    var pipSupported = false         // AVPictureInPictureController.isPictureInPictureSupported()
    var lowPower = false             // Low Power Mode
    var carPlay = false              // the audio route goes to CarPlay (AVAudioSession port .carAudio)
    var externalDisplay = false      // a second screen (HDMI adapter, AirPlay screen) is attached
    var camera = false               // a video capture device exists (no permission is asked to know this)
}

struct DeviceProfile {
    let s: DeviceSignals
    private(set) var cls = "unknown"
    private(set) var type = "unknown"
    private(set) var confidence = 0.3
    private(set) var reasons: [String] = []
    private(set) var inputs: [String] = []
    private(set) var input = "touch"
    private(set) var form = "normal"

    init(_ signals: DeviceSignals) {
        s = signals
        classify()
        inputModel()
        form = DeviceProfile.formOf(width, height)
    }

    /// The page's size: the app's window when known, else the screen.
    var width: Double { s.windowW > 0 ? s.windowW : s.screenW }
    var height: Double { s.windowH > 0 ? s.windowH : s.screenH }

    /// "full" when the app owns the whole screen; "split" in Split View / Slide Over / Stage Manager / a Mac window.
    var window: String {
        let aw = s.appW > 0 ? s.appW : s.windowW, ah = s.appH > 0 ? s.appH : s.windowH
        guard aw > 0, ah > 0, s.screenW > 0, s.screenH > 0 else { return "full" }
        let fullW = max(s.screenW, s.screenH), fullH = min(s.screenW, s.screenH)
        let w = max(aw, ah), h = min(aw, ah)
        return (w < fullW - 1 || h < fullH - 1) ? "split" : "full"
    }

    private mutating func set(_ c: String, _ conf: Double, _ why: String) {
        cls = c; confidence = conf; reasons.append(why); type = c
    }

    private mutating func classify() {
        if s.iosAppOnMac || s.macCatalyst || s.idiom == "mac" {
            set("desktop", 1.0, s.iosAppOnMac ? "ios-app-on-mac" : "idiom:mac")
        } else if s.idiom == "pad" {
            set("tablet", 1.0, "idiom:pad")
        } else if s.idiom == "phone" {
            set("phone", 1.0, "idiom:phone")
        } else if s.idiom == "vision" {
            set("tablet", 0.6, "idiom:vision")                   // an iPad app on Apple Vision Pro: a floating window
        } else {
            let sw = min(width, height)
            if sw > 0 { set(sw >= 600 ? "tablet" : "phone", 0.5, "sw:\(Int(sw))") } else { set("unknown", 0.3, "no-signal") }
        }
        // The web type follows the WINDOW, not the hardware: an iPad (or a Mac window) narrower than 600 pt - Slide
        // Over, a narrow Split View pane - gets the phone layout, so nothing is cut off (the Android foldable rule).
        if (cls == "tablet" || cls == "desktop") && width > 0 && width < 600 {
            type = "phone"
            reasons.append("window:\(Int(width))")
        }
        if s.carPlay { reasons.append("carplay-audio") }
        if s.externalDisplay { reasons.append("external-display") }
    }

    private mutating func inputModel() {
        if s.touch { inputs.append("touch") }
        if s.pointer { inputs.append("pointer") }
        if s.keyboard { inputs.append("keyboard") }
        if s.gamepad { inputs.append("gamepad") }
        if cls == "desktop" { input = "pointer" }
        else if s.touch { input = s.pointer ? "mixed" : "touch" }    // an iPad with a trackpad / Magic Keyboard
        else if s.gamepad { input = "dpad" }
        else if s.pointer { input = "pointer" }
        else { input = "touch" }
    }

    // ------------------------------------------------------------------ per-class window behaviour (all pure)
    var dpadFirst: Bool { input == "dpad" }

    /// Full-screen video: an iPhone turns sideways for a landscape video, a portrait video stays upright; an iPad,
    /// a Mac window, Vision keep the screen as it is.
    static let orientKeep = 0, orientLandscape = 1, orientUser = 2
    func fullscreenOrientation(videoW: Int, videoH: Int) -> Int {
        guard cls == "phone" else { return DeviceProfile.orientKeep }
        return videoW > 0 && videoH > videoW ? DeviceProfile.orientUser : DeviceProfile.orientLandscape
    }

    /// Picture in picture: where the system offers it (iPhone iOS 14+, iPad, Mac), never on an unknown device.
    var pipAllowed: Bool { s.pipSupported && (cls == "phone" || cls == "tablet" || cls == "desktop") }

    /// Status bar / home indicator hidden during playback: not in a Mac window (it keeps its title bar).
    var immersivePlayback: Bool { cls != "desktop" }

    /// 1 on every Apple device: there is no TV or car-strip screen an iOS app draws on (CarPlay is not open to a
    /// web view; an external screen mirrors the phone at the phone's size).
    var uiScale: Double { 1 }

    /// Apple's 44 pt minimum on touch screens; 0 without touch (a Mac window).
    var touchMin: Int { s.touch && cls != "desktop" ? 44 : 0 }

    static func formOf(_ wDp: Double, _ hDp: Double) -> String {
        guard wDp > 0, hDp > 0 else { return "normal" }
        let r = max(wDp, hDp) / min(wDp, hDp), land = wDp >= hDp
        if land && (r >= 2.2 || hDp < 480) { return "strip" }
        if land && r >= 1.9 { return "wide" }
        if !land && r >= 1.9 { return "tall" }
        return "normal"
    }

    /// Diagonal in inches from the hardware id, where it is known (pixels per inch are not readable on iOS).
    var inches: Double { DeviceProfile.knownInches(s.model, idiom: s.idiom, pxW: s.pxW, pxH: s.pxH) }

    static func knownInches(_ model: String, idiom: String, pxW: Int, pxH: Int) -> Double {
        // by native pixels: one size per panel family is close enough for the page's "how far is the viewer" hints
        let long = max(pxW, pxH), short = min(pxW, pxH)
        switch (long, short) {
        case (1136, 640): return 4.0
        case (1334, 750): return 4.7
        case (1792, 828): return 6.1
        case (2208, 1242): return 5.5
        case (2340, 1080): return 5.4
        case (2436, 1125): return 5.8
        case (2532, 1170), (2556, 1179): return 6.1
        case (2622, 1206): return 6.3
        case (2688, 1242): return 6.5
        case (2778, 1284), (2796, 1290): return 6.7
        case (2868, 1320): return 6.9
        case (2736, 1260): return 6.5
        // 2048 x 1536 is both the 9.7" iPad and the 7.9" iPad mini: unknown (0)
        case (2160, 1620): return 10.2
        case (2224, 1668): return 10.5
        case (2266, 1488): return 8.3
        case (2360, 1640): return 10.9
        case (2388, 1668), (2420, 1668): return 11.0
        case (2732, 2048): return 12.9
        case (2752, 2064): return 13.0
        default: return 0
        }
    }

    private static func r2(_ v: Double) -> Double { (v * 100).rounded() / 100 }

    /// The object the page sees (JSONSerialization-ready).
    func json() -> [String: Any] {
        let w = Int(width.rounded()), h = Int(height.rounded())
        let sw = min(w, h)
        let major = Int(s.systemVersion.split(separator: ".").first ?? "") ?? 0
        let idiomName: String = { switch s.idiom { case "pad": return "iPad"; case "phone": return "iPhone"; default: return s.idiom } }()
        let orientation = cls == "phone" ? "landscape-on-play" : "keep"
        return [
            "v": 1, "type": type, "cls": cls, "tv": "", "confidence": DeviceProfile.r2(confidence),
            "input": input, "inputs": inputs, "form": form, "folded": false, "scale": uiScale, "touchMin": touchMin,
            "screen": ["wDp": w, "hDp": h, "swDp": sw, "density": DeviceProfile.r2(s.scale), "dpi": Int((160 * s.scale).rounded()),
                       "pxW": s.pxW, "pxH": s.pxH, "inches": inches,
                       "ratio": DeviceProfile.r2(Double(max(w, h)) / Double(max(1, min(w, h))))] as [String: Any],
            "safe": ["t": Int(s.safeT.rounded()), "r": Int(s.safeR.rounded()), "b": Int(s.safeB.rounded()), "l": Int(s.safeL.rounded())],
            "insets": ["t": Int(s.insetT.rounded()), "r": Int(s.insetR.rounded()), "b": Int(s.insetB.rounded()), "l": Int(s.insetL.rounded())],
            "policy": ["orientation": orientation, "pip": pipAllowed, "immersive": immersivePlayback, "dpad": dpadFirst] as [String: Any],
            "reasons": reasons,
            "build": ["manufacturer": "Apple", "brand": "Apple", "model": s.model, "device": idiomName, "hardware": s.model, "sdk": major] as [String: Any],
            "ios": ["idiom": s.idiom, "version": s.systemVersion, "window": window, "mac": s.iosAppOnMac || s.macCatalyst,
                    "carplay": s.carPlay, "external": s.externalDisplay, "camera": s.camera, "lowPower": s.lowPower,
                    "simulator": s.simulator] as [String: Any]
        ]
    }

    /// The JSON text (keys sorted, so two equal profiles give the same text and an unchanged one is not sent again).
    func jsonText() -> String {
        guard let d = try? JSONSerialization.data(withJSONObject: json(), options: [.sortedKeys]),
              let t = String(data: d, encoding: .utf8) else { return "null" }
        // U+2028 / U+2029 are valid JSON but end a line in older JavaScript parsers: escape them for evaluateJavaScript
        return t.replacingOccurrences(of: "\u{2028}", with: "\\u2028").replacingOccurrences(of: "\u{2029}", with: "\\u2029")
    }
}
