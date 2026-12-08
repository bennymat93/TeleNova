import UIKit
import AVFoundation
import AVKit
import GameController

// V10 (track I): reads the real signals for DeviceProfile.swift. Only public API, nothing that asks a permission:
// the camera is checked for existence (no capture session), the audio route is read, not changed.
enum DeviceSignalsReader {
    static func idiomName(_ i: UIUserInterfaceIdiom) -> String {
        switch i {
        case .phone: return "phone"
        case .pad: return "pad"
        case .tv: return "tv"
        case .carPlay: return "carPlay"
        case .mac: return "mac"
        default:
            if #available(iOS 17.0, *), i == .vision { return "vision" }
            return "unspecified"
        }
    }

    static let hardwareModel: String = {
        if let sim = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"], !sim.isEmpty { return sim }
        var u = utsname()
        uname(&u)
        return withUnsafeBytes(of: &u.machine) { raw in
            String(decoding: raw.prefix(while: { $0 != 0 }), as: UTF8.self)
        }
    }()

    static let hasCamera: Bool = AVCaptureDevice.default(for: .video) != nil

    static var carPlayAudio: Bool {
        AVAudioSession.sharedInstance().currentRoute.outputs.contains { $0.portType == .carAudio }
    }

    /// web view safe area = what the page keeps out of; app insets = the strip above the web view (status bar /
    /// offline bar) that the app keeps the page out of.
    @MainActor static func read(view: UIView, webView: UIView?, appTop: CGFloat) -> DeviceSignals {
        var s = DeviceSignals()
        let screen = view.window?.screen ?? UIScreen.main
        let p = ProcessInfo.processInfo
        s.idiom = idiomName(UIDevice.current.userInterfaceIdiom)
        s.iosAppOnMac = p.isiOSAppOnMac
        s.macCatalyst = p.isMacCatalystApp
        s.model = hardwareModel
        s.systemVersion = UIDevice.current.systemVersion
        #if targetEnvironment(simulator)
        s.simulator = true
        #endif
        s.screenW = Double(screen.bounds.width); s.screenH = Double(screen.bounds.height)
        s.pxW = Int(screen.nativeBounds.width); s.pxH = Int(screen.nativeBounds.height)
        s.scale = Double(screen.scale)
        let app = view.window?.bounds ?? view.bounds
        s.appW = Double(app.width); s.appH = Double(app.height)
        let page = webView ?? view
        s.windowW = Double(page.bounds.width); s.windowH = Double(page.bounds.height)
        let safe = page.safeAreaInsets
        s.safeT = Double(safe.top); s.safeR = Double(safe.right); s.safeB = Double(safe.bottom); s.safeL = Double(safe.left)
        s.insetT = Double(appTop)
        s.touch = !(s.iosAppOnMac || s.macCatalyst || s.idiom == "mac")
        s.keyboard = GCKeyboard.coalesced != nil
        s.pointer = !GCMouse.mice().isEmpty
        s.gamepad = !GCController.controllers().isEmpty
        s.pipSupported = AVPictureInPictureController.isPictureInPictureSupported()
        s.lowPower = p.isLowPowerModeEnabled
        s.carPlay = carPlayAudio
        s.externalDisplay = UIScreen.screens.count > 1
        s.camera = hasCamera
        return s
    }

    /// Notifications after which the profile may have changed (besides layout / trait changes of the view itself).
    static let changeNotifications: [Notification.Name] = [
        .GCKeyboardDidConnect, .GCKeyboardDidDisconnect, .GCMouseDidConnect, .GCMouseDidDisconnect,
        .GCControllerDidConnect, .GCControllerDidDisconnect,
        AVAudioSession.routeChangeNotification,
        UIScreen.didConnectNotification, UIScreen.didDisconnectNotification,
        Notification.Name.NSProcessInfoPowerStateDidChange
    ]
}
