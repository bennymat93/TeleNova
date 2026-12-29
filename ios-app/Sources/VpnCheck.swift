import CFNetwork
import Foundation

// 11.18.0: is a VPN carrying this device's traffic now? For the torrent setting "play only through a VPN" (web/p2p.js):
// a page cannot know, the system can. The scoped proxy settings list the interfaces that carry routes; a VPN's is a
// tunnel (utun / ipsec / ppp / tap / tun). Tunnels the system keeps for itself (iCloud, Handoff) are not listed there.
enum VpnCheck {
    static func isTunnel(_ name: String) -> Bool {
        let n = name.lowercased()
        return ["utun", "ipsec", "ppp", "tap", "tun"].contains { n.hasPrefix($0) }
    }

    static var on: Bool {
        guard let cf = CFNetworkCopySystemProxySettings()?.takeRetainedValue() as? [String: Any],
              let scoped = cf["__SCOPED__"] as? [String: Any] else { return false }
        return scoped.keys.contains(where: isTunnel)
    }
}
