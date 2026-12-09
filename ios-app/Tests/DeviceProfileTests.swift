import XCTest

// V10 (track I): DeviceProfile.swift rules (pure, no UIKit). Run on a Mac:
//   xcodebuild test -project TeleNova.xcodeproj -scheme TeleNovaTests -destination 'platform=iOS Simulator,name=iPhone 15'
// The JSON of the iPhone fixture must equal Tests/device_sample.json, the sample the node test of bridge.js uses
// (ios-app/Tests/t_bridge_device.js), so the two ends of the bridge agree.
final class DeviceProfileTests: XCTestCase {
    private func iPhone15() -> DeviceSignals {
        var s = DeviceSignals()
        s.idiom = "phone"; s.model = "iPhone15,4"; s.systemVersion = "17.5"
        s.screenW = 393; s.screenH = 852; s.pxW = 1179; s.pxH = 2556; s.scale = 3
        s.appW = 393; s.appH = 852; s.windowW = 393; s.windowH = 793; s.safeB = 34; s.insetT = 59
        s.touch = true; s.pipSupported = true; s.camera = true
        return s
    }

    private func iPadPro11(windowW: Double = 1194, windowH: Double = 834) -> DeviceSignals {
        var s = DeviceSignals()
        s.idiom = "pad"; s.model = "iPad13,4"; s.systemVersion = "17.5"
        s.screenW = 1194; s.screenH = 834; s.pxW = 1668; s.pxH = 2388; s.scale = 2
        s.appW = windowW; s.appH = windowH; s.windowW = windowW; s.windowH = windowH; s.safeB = 20
        s.touch = true; s.pipSupported = true; s.camera = true
        return s
    }

    func testIPhone() {
        let p = DeviceProfile(iPhone15())
        XCTAssertEqual(p.cls, "phone"); XCTAssertEqual(p.type, "phone"); XCTAssertEqual(p.confidence, 1)
        XCTAssertEqual(p.input, "touch"); XCTAssertEqual(p.inputs, ["touch"]); XCTAssertEqual(p.form, "tall")
        XCTAssertEqual(p.touchMin, 44); XCTAssertEqual(p.uiScale, 1); XCTAssertTrue(p.pipAllowed); XCTAssertTrue(p.immersivePlayback)
        XCTAssertFalse(p.dpadFirst); XCTAssertEqual(p.window, "full"); XCTAssertEqual(p.inches, 6.1)
    }

    func testIPhoneJsonEqualsTheBridgeSample() throws {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("device_sample.json")
        let want = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? NSDictionary
        let got = try JSONSerialization.jsonObject(with: Data(DeviceProfile(iPhone15()).jsonText().utf8)) as? NSDictionary
        XCTAssertNotNil(want); XCTAssertEqual(got, want)
    }

    func testIPhoneLandscapeIsStrip() {
        var s = iPhone15()
        s.screenW = 852; s.screenH = 393; s.appW = 852; s.appH = 393; s.windowW = 852; s.windowH = 393; s.safeL = 59; s.safeR = 59; s.safeB = 21; s.insetT = 0
        let p = DeviceProfile(s)
        XCTAssertEqual(p.form, "strip")                    // 393 pt high: under 480, the page's short layout
        XCTAssertEqual(p.json()["safe"] as? [String: Int], ["t": 0, "r": 59, "b": 21, "l": 59])
    }

    func testFullscreenOrientation() {
        let phone = DeviceProfile(iPhone15())
        XCTAssertEqual(phone.fullscreenOrientation(videoW: 1920, videoH: 1080), DeviceProfile.orientLandscape)
        XCTAssertEqual(phone.fullscreenOrientation(videoW: 0, videoH: 0), DeviceProfile.orientLandscape)
        XCTAssertEqual(phone.fullscreenOrientation(videoW: 1080, videoH: 1920), DeviceProfile.orientUser)
        XCTAssertEqual(DeviceProfile(iPadPro11()).fullscreenOrientation(videoW: 1920, videoH: 1080), DeviceProfile.orientKeep)
        XCTAssertEqual((DeviceProfile(iPadPro11()).json()["policy"] as? [String: Any])?["orientation"] as? String, "keep")
    }

    func testIPadFullScreen() {
        let p = DeviceProfile(iPadPro11())
        XCTAssertEqual(p.cls, "tablet"); XCTAssertEqual(p.type, "tablet"); XCTAssertEqual(p.window, "full")
        XCTAssertEqual(p.form, "normal"); XCTAssertEqual(p.inches, 11.0)
    }

    func testIPadSlideOverGetsThePhoneLayout() {
        let p = DeviceProfile(iPadPro11(windowW: 320, windowH: 834))
        XCTAssertEqual(p.cls, "tablet"); XCTAssertEqual(p.type, "phone"); XCTAssertEqual(p.window, "split")
        XCTAssertTrue(p.reasons.contains("window:320"))
    }

    func testIPadHalfSplitStaysTablet() {
        let p = DeviceProfile(iPadPro11(windowW: 694, windowH: 834))
        XCTAssertEqual(p.type, "tablet"); XCTAssertEqual(p.window, "split")
    }

    func testIPadPortraitStageManagerWindow() {
        var s = iPadPro11(windowW: 500, windowH: 700)
        s.screenW = 834; s.screenH = 1194
        let p = DeviceProfile(s)
        XCTAssertEqual(p.type, "phone"); XCTAssertEqual(p.window, "split")
    }

    func testIPadWithTrackpadAndKeyboard() {
        var s = iPadPro11(); s.pointer = true; s.keyboard = true
        let p = DeviceProfile(s)
        XCTAssertEqual(p.input, "mixed"); XCTAssertEqual(p.inputs, ["touch", "pointer", "keyboard"])
        XCTAssertEqual(p.touchMin, 44)
    }

    func testGamepadOnPhoneStaysTouch() {
        var s = iPhone15(); s.gamepad = true
        let p = DeviceProfile(s)
        XCTAssertEqual(p.input, "touch"); XCTAssertEqual(p.inputs, ["touch", "gamepad"]); XCTAssertFalse(p.dpadFirst)
    }

    func testIOSAppOnMac() {
        var s = iPadPro11(windowW: 1100, windowH: 760); s.idiom = "pad"; s.iosAppOnMac = true; s.touch = false
        s.screenW = 1512; s.screenH = 982; s.pointer = true; s.keyboard = true; s.camera = false
        let p = DeviceProfile(s)
        XCTAssertEqual(p.cls, "desktop"); XCTAssertEqual(p.type, "desktop"); XCTAssertEqual(p.input, "pointer")
        XCTAssertEqual(p.touchMin, 0); XCTAssertFalse(p.immersivePlayback); XCTAssertTrue(p.pipAllowed)
        XCTAssertEqual(p.window, "split"); XCTAssertEqual((p.json()["ios"] as? [String: Any])?["mac"] as? Bool, true)
    }

    func testNarrowMacWindowGetsThePhoneLayout() {
        var s = iPadPro11(windowW: 420, windowH: 760); s.iosAppOnMac = true; s.touch = false
        XCTAssertEqual(DeviceProfile(s).type, "phone")
    }

    func testVisionAndUnknownIdioms() {
        var v = iPadPro11(); v.idiom = "vision"
        let pv = DeviceProfile(v)
        XCTAssertEqual(pv.cls, "tablet"); XCTAssertEqual(pv.confidence, 0.6)
        var u = iPadPro11(); u.idiom = "unspecified"
        XCTAssertEqual(DeviceProfile(u).cls, "tablet"); XCTAssertEqual(DeviceProfile(u).confidence, 0.5)
        var n = DeviceSignals(); n.idiom = "unspecified"
        XCTAssertEqual(DeviceProfile(n).cls, "unknown"); XCTAssertFalse(DeviceProfile(n).pipAllowed)
    }

    func testNoPipWhereTheSystemHasNone() {
        var s = iPhone15(); s.pipSupported = false
        XCTAssertFalse(DeviceProfile(s).pipAllowed)
    }

    func testCarPlayAndExternalScreenAreReportedNotGuessed() {
        var s = iPhone15(); s.carPlay = true; s.externalDisplay = true
        let p = DeviceProfile(s)
        XCTAssertEqual(p.cls, "phone")                     // the page still runs on the phone's own screen
        XCTAssertTrue(p.reasons.contains("carplay-audio")); XCTAssertTrue(p.reasons.contains("external-display"))
        let ios = p.json()["ios"] as? [String: Any]
        XCTAssertEqual(ios?["carplay"] as? Bool, true); XCTAssertEqual(ios?["external"] as? Bool, true)
    }

    func testFormOf() {
        XCTAssertEqual(DeviceProfile.formOf(1920, 720), "strip")
        XCTAssertEqual(DeviceProfile.formOf(1280, 480), "strip")
        XCTAssertEqual(DeviceProfile.formOf(1024, 600), "normal")
        XCTAssertEqual(DeviceProfile.formOf(1920, 1000), "wide")
        XCTAssertEqual(DeviceProfile.formOf(393, 793), "tall")
        XCTAssertEqual(DeviceProfile.formOf(0, 0), "normal")
    }

    func testInches() {
        XCTAssertEqual(DeviceProfile.knownInches("", idiom: "pad", pxW: 1536, pxH: 2048), 0)       // 9.7" or mini: unknown
        XCTAssertEqual(DeviceProfile.knownInches("", idiom: "phone", pxW: 1290, pxH: 2796), 6.7)
        XCTAssertEqual(DeviceProfile.knownInches("", idiom: "pad", pxW: 2064, pxH: 2752), 13.0)
    }

    func testJsonTextIsStableAndEscapesLineSeparators() {
        var s = iPhone15(); s.model = "x\u{2028}y"
        let t = DeviceProfile(s).jsonText()
        XCTAssertFalse(t.contains("\u{2028}")); XCTAssertTrue(t.contains("\\u2028"))
        XCTAssertEqual(DeviceProfile(iPhone15()).jsonText(), DeviceProfile(iPhone15()).jsonText())
    }
}
