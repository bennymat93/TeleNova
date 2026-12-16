// Phone remote (docs/PHONE_REMOTE.md 1.4, 1.5, 1.11): the pure part of the host - WebSocket frames (RFC 6455),
// the handshake key, the local-address rule, pairing (one-time QR token, 6-digit PIN with lockout, trusted keys) and
// rate limits. Foundation + CryptoKit only, so the unit-test target compiles it without the app
// (Tests/RemoteProtoTests.swift). The sockets and the web view are in RemoteHost.swift.
import Foundation
import CryptoKit

enum RemoteProto {
    static let version = 1
    static let firstPort: UInt16 = 47900
    static let lastPort: UInt16 = 47909
    static let maxFrame = 256 * 1024          // largest message a controller may send
    static let maxControllers = 4
    static let service = "_telenova._tcp"
    static let inputPerSec = 200
    static let textPerSec = 10

    // ------------------------------------------------------------------ handshake
    static func acceptKey(_ key: String) -> String {
        let d = Insecure.SHA1.hash(data: Data((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").utf8))
        return Data(d).base64EncodedString()
    }

    // ------------------------------------------------------------------ who may connect
    /// RFC 1918, loopback, link-local, CGNAT 100.64/10 (Tailscale), IPv6 loopback / link-local / ULA. Nothing else.
    static func isLocal(_ host: String) -> Bool {
        var h = host.lowercased()
        if let i = h.firstIndex(of: "%") { h = String(h[..<i]) }
        if h.hasPrefix("::ffff:") { h = String(h.dropFirst(7)) }
        let parts = h.split(separator: ".", omittingEmptySubsequences: false)
        if parts.count == 4 {
            let p = parts.compactMap { Int($0) }
            guard p.count == 4, p.allSatisfy({ (0...255).contains($0) }) else { return false }
            switch (p[0], p[1]) {
            case (10, _), (127, _): return true
            case (172, 16...31), (192, 168), (169, 254): return true
            case (100, 64...127): return true
            default: return false
            }
        }
        guard h.contains(":") else { return false }
        return h == "::1" || h.hasPrefix("fe80:") || h.hasPrefix("fc") || h.hasPrefix("fd")
    }

    // ------------------------------------------------------------------ frames
    struct Frame: Equatable {
        let fin: Bool
        let op: UInt8
        let payload: Data
    }

    enum Parsed: Equatable {
        case need                  // not enough bytes yet
        case frame(Frame, Int)     // the frame and how many bytes it used
        case bad(String)           // close the connection
    }

    /// One frame from a controller. Controller frames must be masked (RFC 6455 5.1).
    static func parse(_ data: Data) -> Parsed {
        let b = [UInt8](data)
        if b.count < 2 { return .need }
        let fin = b[0] & 0x80 != 0
        let op = b[0] & 0x0F
        if b[0] & 0x70 != 0 { return .bad("rsv") }
        let masked = b[1] & 0x80 != 0
        if !masked { return .bad("unmasked") }
        var len = Int(b[1] & 0x7F)
        var i = 2
        if len == 126 {
            if b.count < 4 { return .need }
            len = Int(b[2]) << 8 | Int(b[3])
            i = 4
        } else if len == 127 {
            if b.count < 10 { return .need }
            var l: UInt64 = 0
            for k in 2..<10 { l = l << 8 | UInt64(b[k]) }
            if l > UInt64(maxFrame) { return .bad("too big") }
            len = Int(l)
            i = 10
        }
        if len > maxFrame { return .bad("too big") }
        if op >= 8 && (len > 125 || !fin) { return .bad("control frame") }
        if b.count < i + 4 + len { return .need }
        let mask = Array(b[i..<(i + 4)])
        i += 4
        var out = [UInt8](repeating: 0, count: len)
        for k in 0..<len { out[k] = b[i + k] ^ mask[k & 3] }
        return .frame(Frame(fin: fin, op: op, payload: Data(out)), i + len)
    }

    /// A server frame (never masked).
    static func encode(_ op: UInt8, _ payload: Data) -> Data {
        var h: [UInt8] = [0x80 | (op & 0x0F)]
        let n = payload.count
        if n < 126 {
            h.append(UInt8(n))
        } else if n <= 0xFFFF {
            h += [126, UInt8(n >> 8 & 0xFF), UInt8(n & 0xFF)]
        } else {
            h.append(127)
            for s in stride(from: 56, through: 0, by: -8) { h.append(UInt8(UInt64(n) >> UInt64(s) & 0xFF)) }
        }
        return Data(h) + payload
    }

    /// A controller frame (masked) - for the tests.
    static func encodeMasked(_ op: UInt8, _ payload: Data, mask: [UInt8] = [1, 2, 3, 4]) -> Data {
        var plain = [UInt8](encode(op, payload))
        plain[1] |= 0x80
        let head = plain.count - payload.count
        var out = Array(plain[0..<head]) + mask
        let p = [UInt8](payload)
        for k in 0..<p.count { out.append(p[k] ^ mask[k & 3]) }
        return Data(out)
    }

    /// Live-view frame (1.5): 1 byte type (1 = JPEG, 2 = WebP) + 4 byte sequence (big endian) + the image.
    static func viewFrame(type: UInt8, seq: UInt32, image: Data) -> Data {
        var h: [UInt8] = [type]
        for s in stride(from: 24, through: 0, by: -8) { h.append(UInt8(seq >> UInt32(s) & 0xFF)) }
        return Data(h) + image
    }

    // ------------------------------------------------------------------ helpers
    static func randomHex(_ bytes: Int) -> String {
        var g = SystemRandomNumberGenerator()
        return (0..<bytes).map { _ in String(format: "%02x", UInt8.random(in: 0...255, using: &g)) }.joined()
    }

    static func sha256Hex(_ s: String) -> String {
        SHA256.hash(data: Data(s.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    /// JSON text of a dictionary ("{}" when it cannot be written).
    static func json(_ o: [String: Any]) -> String {
        guard JSONSerialization.isValidJSONObject(o), let d = try? JSONSerialization.data(withJSONObject: o),
              let s = String(data: d, encoding: .utf8) else { return "{}" }
        return s
    }

    /// A JavaScript string literal of s (for evaluateJavaScript).
    static func jsString(_ s: String) -> String {
        guard let d = try? JSONSerialization.data(withJSONObject: [s]), let a = String(data: d, encoding: .utf8),
              a.count >= 2 else { return "\"\"" }
        return String(a.dropFirst().dropLast())
            .replacingOccurrences(of: "\u{2028}", with: "\\u2028").replacingOccurrences(of: "\u{2029}", with: "\\u2029")
    }
}

/// Messages per second per controller (a fixed one-second window).
struct RemoteRate {
    private var start: TimeInterval = 0
    private var n = 0
    mutating func allow(_ limit: Int, now: TimeInterval) -> Bool {
        if now - start >= 1 { start = now; n = 0 }
        n += 1
        return n <= limit
    }
}

/// Pairing (1.4): QR token (128-bit, single use, 5 min), PIN (6 digits, 5 min, 5 wrong per address -> 60 s lockout),
/// trusted controllers kept as SHA-256 of their session key (the key itself is never stored or logged).
final class RemotePairing {
    enum Result: Equatable {
        case ok(key: String, how: How)
        case deny(String)          // badPair | locked
    }
    enum How: Equatable { case token, pin, key }

    private(set) var token = ""
    private(set) var pin = ""
    private var issued = Date.distantPast
    private var fails: [String: (n: Int, until: Date)] = [:]
    private(set) var trusted: [String: String]          // sha256(key) -> controller name
    var ttl: TimeInterval = 300
    var maxFails = 5
    var lockFor: TimeInterval = 60
    var now: () -> Date = { Date() }
    private let save: ([String: String]) -> Void

    init(trusted: [String: String] = [:], save: @escaping ([String: String]) -> Void = { _ in }) {
        self.trusted = trusted
        self.save = save
    }

    var valid: Bool { now().timeIntervalSince(issued) < ttl }

    func renew() {
        token = RemoteProto.randomHex(16)
        var g = SystemRandomNumberGenerator()
        pin = String(format: "%06d", Int.random(in: 0...999_999, using: &g))
        issued = now()
    }

    func check(pair: String?, key: String?, name: String, from addr: String) -> Result {
        if let f = fails[addr], f.until > now() { return .deny("locked") }
        if let k = key, !k.isEmpty, trusted[RemoteProto.sha256Hex(k)] != nil {
            return .ok(key: k, how: .key)
        }
        if let p = pair, !p.isEmpty, valid {
            if !token.isEmpty && p == token {
                token = ""                                  // single use
                return .ok(key: trust(name), how: .token)
            }
            if !pin.isEmpty && p == pin {
                pin = ""
                return .ok(key: trust(name), how: .pin)
            }
        }
        var f = fails[addr] ?? (n: 0, until: Date.distantPast)
        f.n += 1
        if f.n >= maxFails { f = (n: 0, until: now().addingTimeInterval(lockFor)) }
        fails[addr] = f
        return .deny("badPair")
    }

    /// A PIN pairing the owner refused on the TV: the key must not stay trusted.
    func forget(key: String) { revoke(RemoteProto.sha256Hex(key)) }

    func revoke(_ id: String) {
        trusted[id] = nil
        save(trusted)
    }

    private func trust(_ name: String) -> String {
        let k = RemoteProto.randomHex(32)
        trusted[RemoteProto.sha256Hex(k)] = String(name.prefix(60))
        save(trusted)
        return k
    }
}
