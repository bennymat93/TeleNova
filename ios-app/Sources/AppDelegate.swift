import UIKit
import AVFoundation
import UserNotifications

// TeleNova for iPhone / iPad: one WKWebView around the web version (see WebViewController.swift).
@main
final class AppDelegate: UIResponder, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    var window: UIWindow?
    private var web: WebViewController? { window?.rootViewController as? WebViewController }

    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        FileStore.prepare()
        AppDelegate.keepWebDataOffBackups()
        // sound keeps playing with the silent switch on and when the app is in the background (UIBackgroundModes: audio)
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default, options: [])
        let w = UIWindow(frame: UIScreen.main.bounds)
        w.backgroundColor = WebViewController.background
        w.overrideUserInterfaceStyle = .dark
        w.rootViewController = WebViewController()
        w.makeKeyAndVisible()
        window = w
        UNUserNotificationCenter.current().delegate = self        // 12.0: before this method ends, or a tap that starts the app is lost
        return true
    }

    // 11.10.0: the page's storage (Library/WebKit: localStorage, IndexedDB) holds the Telegram session. In an iCloud or
    // Finder backup it would be restored onto a second iPhone too, and two devices on one Telegram session end both
    // logins (AUTH_KEY_DUPLICATED). The folder is kept out of backups; after a restore the user signs in again.
    static func keepWebDataOffBackups() {
        let fm = FileManager.default
        guard let lib = fm.urls(for: .libraryDirectory, in: .userDomainMask).first else { return }
        for name in ["WebKit", "Cookies"] {
            var dir = lib.appendingPathComponent(name, isDirectory: true)
            try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
            var v = URLResourceValues()
            v.isExcludedFromBackup = true
            try? dir.setResourceValues(v)
        }
    }

    // telenova://... links, and files sent to the app from another app ("Open in TeleNova" / share sheet)
    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        if url.isFileURL {
            let saved = FileStore.importFiles([url])
            web?.filesImported(saved)
            return !saved.isEmpty
        }
        return web?.handleIncoming(url.absoluteString) ?? false
    }

    // long press on the app icon
    func application(_ application: UIApplication, performActionFor shortcutItem: UIApplicationShortcutItem,
                     completionHandler: @escaping (Bool) -> Void) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in
            if shortcutItem.type == Reminders.shortcutType {               // 12.0: a title to continue
                self?.web?.open(page: (shortcutItem.userInfo?["hash"] as? String) ?? "")
                completionHandler(true)
                return
            }
            completionHandler(self?.web?.quickAction(shortcutItem.type) ?? false)
        }
    }

    // 12.0: a new-episode reminder (Reminders.swift): shown also while the app is open; a tap opens the series
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .list])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler completionHandler: @escaping () -> Void) {
        let hash = (response.notification.request.content.userInfo["hash"] as? String) ?? ""
        DispatchQueue.main.async { [weak self] in
            self?.web?.open(page: hash)
            completionHandler()
        }
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        web?.cameToForeground()
    }
}
