import UIKit
import UserNotifications

// 12.0 (web/appkit.js; the Android app has Reminders.java / Shelf.java): what the page hands over to be shown outside it.
// * "a new episode is out": the page works out the dates and sends the whole list; iOS shows each one at its time, also
//   when the app is closed. Local notifications only - nothing leaves the device, no push service.
// * the titles in the middle of being watched, behind a long press on the app's icon.
enum Reminders {
    static let shortcutType = "title"
    private static let prefix = "ep-"

    /// Only a title's page may be opened from a notification or the icon.
    static func okHash(_ h: String) -> Bool {
        h.range(of: "^#/title/(movie|tv)/[0-9]{1,12}$", options: .regularExpression) != nil
    }

    static func state(_ done: @escaping (String) -> Void) {
        UNUserNotificationCenter.current().getNotificationSettings { s in
            let v: String
            switch s.authorizationStatus {
            case .notDetermined: v = "ask"
            case .denied: v = "denied"
            default: v = "granted"
            }
            DispatchQueue.main.async { done(v) }
        }
    }

    static func ask(_ done: @escaping (Bool) -> Void) {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { ok, _ in
            DispatchQueue.main.async { done(ok) }
        }
    }

    /// The page's list replaces the one kept by iOS (which holds at most 64 waiting ones).
    static func set(_ list: [[String: Any]]) {
        let center = UNUserNotificationCenter.current()
        center.getPendingNotificationRequests { old in
            center.removePendingNotificationRequests(withIdentifiers: old.map { $0.identifier }.filter { $0.hasPrefix(prefix) })
            for o in list.prefix(30) {
                guard let id = o["id"] as? String, id.hasPrefix(prefix), id.count < 60, let title = o["title"] as? String, !title.isEmpty,
                      let hash = o["hash"] as? String, okHash(hash), let ms = (o["at"] as? NSNumber)?.doubleValue else { continue }
                let when = Date(timeIntervalSince1970: ms / 1000)
                guard when.timeIntervalSinceNow > 1 else { continue }
                let c = UNMutableNotificationContent()
                c.title = String(title.prefix(160))
                c.body = String(((o["body"] as? String) ?? "").prefix(160))
                c.sound = .default
                c.userInfo = ["hash": hash]
                let parts = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: when)
                center.add(UNNotificationRequest(identifier: id, content: c, trigger: UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)))
            }
        }
    }

    static func shortcuts(_ list: [[String: Any]]) {
        UIApplication.shared.shortcutItems = list.prefix(2).compactMap { o in
            guard let title = o["title"] as? String, !title.isEmpty, let hash = o["hash"] as? String, okHash(hash) else { return nil }
            let sub = (o["sub"] as? String) ?? ""
            return UIApplicationShortcutItem(type: shortcutType, localizedTitle: title, localizedSubtitle: sub.isEmpty ? nil : sub,
                                             icon: UIApplicationShortcutIcon(type: .play), userInfo: ["hash": hash as NSString])
        }
    }
}
