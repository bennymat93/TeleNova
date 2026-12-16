// Phone remote, host side of the iOS and Mac apps (docs/PHONE_REMOTE.md 1.11). One file for both apps
// (mac-app/project.yml lists it, as it does LocalServer.swift).
//
// A phone (or any browser) on the same network opens http://<ip>:<port>/r/ (the controller page, web/remote/ from the
// app bundle) and talks over ws://<ip>:<port>/ws in the JSON protocol of PHONE_REMOTE.md 1.5. This file:
// - Network.framework NWListener on 0.0.0.0:47900 (47901-47909 if taken), Bonjour _telenova._tcp; a minimal HTTP/1.1
//   server (/r/, /health) and RFC 6455 WebSocket on the same port (frames in RemoteProto.swift);
// - only local addresses (RemoteProto.isLocal), at most 4 controllers, rate limits, pairing by QR token / PIN / key;
// - controller input -> the page's agent: window.TNRemoteAgent.onMsg(jsonString) (web/remote_agent.js);
// - agent output (webkit.messageHandlers.tnRemote.postMessage(jsonString)) -> the controllers;
// - live view B: WKWebView.takeSnapshot -> JPEG binary frames, at most 10 fps, paced by the controller's ack.
// iOS: works only while the app is in the foreground (the OS suspends sockets); the listener is stopped on
// background and started again on return. No full mirror (mode A) here.
import Foundation
import Network
import WebKit
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif

final class RemoteHost {
    static let shared = RemoteHost()

    /// the page that runs the agent: attach(_:) from WebViewController / MacWebController (main thread)
    private(set) weak var webView: WKWebView?
    private var screen: [String: Int] = ["w": 0, "h": 0]
    /// on-TV question for a PIN pairing ("allow phone X?"); answers on the main thread
    var confirm: ((String, @escaping (Bool) -> Void) -> Void)?

    let pairing: RemotePairing
    private let q = DispatchQueue(label: "tn.remote.host")
    private var listener: NWListener?
    private var port: UInt16 = 0
    private var portTry: UInt16 = RemoteProto.firstPort
    private var enabled = false
    private var always = false
    private var lastController = Date()
    private var conns: [ObjectIdentifier: Conn] = [:]
    private var lastState: [String: Any]?
    private var clipWait: [Int: (Conn, Any)] = [:]
    private var clipSeq = 0
    private var viewTimer: DispatchSourceTimer?
    private var idleTimer: DispatchSourceTimer?
    private var snapping = false
    private var frameSeq: UInt32 = 0
    private var toPage: [String] = []                 // controller messages waiting for the next main-thread turn
    private var pageScheduled = false

    private static let trustKey = "tnRemoteTrusted"

    private final class Conn {
        let c: NWConnection
        let addr: String
        var buf = Data()
        var frag = Data()
        var ws = false
        var authed = false
        var name = ""
        var input = RemoteRate()
        var text = RemoteRate()
        var view = "off"
        var fps = 8
        var quality: CGFloat = 0.7
        var waitAck = false
        var sentAt = Date.distantPast
        init(_ c: NWConnection, _ addr: String) { self.c = c; self.addr = addr }
    }

    private init() {
        let saved = (UserDefaults.standard.dictionary(forKey: RemoteHost.trustKey) as? [String: String]) ?? [:]
        pairing = RemotePairing(trusted: saved) { UserDefaults.standard.set($0, forKey: RemoteHost.trustKey) }
        #if canImport(UIKit)
        let nc = NotificationCenter.default
        nc.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: nil) { [weak self] _ in
            self?.q.async { self?.closeListener() }
        }
        nc.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: nil) { [weak self] _ in
            self?.q.async { if self?.enabled == true { self?.openListener() } }
        }
        #endif
    }

    func attach(_ w: WKWebView) {
        webView = w
        #if canImport(UIKit)
        RemoteHost.deviceName = "BN Stream " + UIDevice.current.model
        #else
        RemoteHost.deviceName = Host.current().localizedName ?? "BN Stream Mac"
        #endif
        let size = ["w": Int(w.bounds.width), "h": Int(w.bounds.height)]
        q.async { self.screen = size }
    }

    // ------------------------------------------------------------------ page side (bridge.js TeleNovaNative.remote)
    /// webkit.messageHandlers.tnRemote: a string = a message of the agent for the controllers; a dictionary {op} =
    /// the settings screen (start / stop / info / renew / revoke). The caller checked the frame's origin.
    func fromPage(_ body: Any, reply: @escaping (Any?, String?) -> Void) {
        if let s = body as? String {
            q.async { self.agentOut(s) }
            reply(true, nil)
            return
        }
        guard let d = body as? [String: Any], let op = d["op"] as? String else { reply(nil, "bad"); return }
        q.async {
            switch op {
            case "out":
                if let m = d["msg"] as? [String: Any] { self.agentOut(RemoteProto.json(m)) }
                else if let s = d["msg"] as? String { self.agentOut(s) }
            case "start":
                self.always = (d["always"] as? Bool) ?? self.always
                self.enabled = true
                self.lastController = Date()
                if !self.pairing.valid { self.pairing.renew() }
                self.openListener()
            case "stop":
                self.enabled = false
                self.closeListener()
            case "renew": self.pairing.renew()
            case "revoke": if let id = d["id"] as? String { self.pairing.revoke(id) }
            default: break
            }
            // the listener reports its port a moment later; answer after it settled
            self.q.asyncAfter(deadline: .now() + (op == "start" ? 0.4 : 0)) {
                let i = self.info()
                DispatchQueue.main.async { reply(i, nil) }
            }
        }
    }

    /// {on, ip, port, url, token, pin, name, platform, controllers:[name], trusted:[{id, name}]}
    private func info() -> [String: Any] {
        let ip = RemoteHost.lanIP() ?? ""
        let on = listener != nil && port != 0
        var url = ""
        if on && !ip.isEmpty {
            let n = RemoteHost.deviceName.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? ""
            url = "http://\(ip):\(port)/r/#p=\(pairing.token)&n=\(n)"
        }
        return ["on": on, "ip": ip, "port": Int(port), "url": url, "token": pairing.token, "pin": pairing.pin,
                "valid": pairing.valid, "name": RemoteHost.deviceName, "platform": RemoteHost.platform,
                "always": always,
                "controllers": conns.values.filter { $0.authed }.map { $0.name },
                "trusted": pairing.trusted.map { ["id": $0.key, "name": $0.value] }]
    }

    // ------------------------------------------------------------------ listener
    private func openListener() {
        if listener != nil { return }
        portTry = RemoteProto.firstPort
        listen()
        startIdleTimer()
    }

    private func listen() {
        guard enabled, let p = NWEndpoint.Port(rawValue: portTry) else { return }
        let params = NWParameters.tcp
        params.allowLocalEndpointReuse = true
        guard let l = try? NWListener(using: params, on: p) else { nextPort(); return }
        l.service = NWListener.Service(name: RemoteHost.deviceName, type: RemoteProto.service)
        l.stateUpdateHandler = { [weak self, weak l] st in
            guard let self = self, let l = l, self.listener === l else { return }
            switch st {
            case .ready:
                self.port = l.port?.rawValue ?? self.portTry
                self.notifyPage()
            case .failed:
                l.cancel()
                self.listener = nil
                self.port = 0
                self.nextPort()
            default: break
            }
        }
        l.newConnectionHandler = { [weak self] c in self?.accept(c) }
        listener = l
        l.start(queue: q)
    }

    private func nextPort() {
        if portTry >= RemoteProto.lastPort { notifyPage(); return }
        portTry += 1
        q.asyncAfter(deadline: .now() + 0.05) { self.listen() }
    }

    private func closeListener() {
        listener?.cancel()
        listener = nil
        port = 0
        for c in conns.values { c.c.cancel() }
        conns.removeAll()
        stopView()
        idleTimer?.cancel()
        idleTimer = nil
        notifyPage()
    }

    /// 15 minutes without a controller -> stop (unless "always on")
    private func startIdleTimer() {
        idleTimer?.cancel()
        let t = DispatchSource.makeTimerSource(queue: q)
        t.schedule(deadline: .now() + 60, repeating: 60)
        t.setEventHandler { [weak self] in
            guard let self = self else { return }
            if self.conns.values.contains(where: { $0.authed }) { self.lastController = Date(); return }
            if !self.always && Date().timeIntervalSince(self.lastController) > 15 * 60 {
                self.enabled = false
                self.closeListener()
            }
        }
        idleTimer = t
        t.resume()
    }

    // ------------------------------------------------------------------ connections
    private func accept(_ c: NWConnection) {
        var addr = ""
        if case let .hostPort(host, _) = c.endpoint {
            addr = "\(host)"
        }
        guard RemoteProto.isLocal(addr), conns.count < 16 else { c.cancel(); return }
        let k = Conn(c, addr)
        conns[ObjectIdentifier(k)] = k
        c.stateUpdateHandler = { [weak self, weak k] st in
            guard let self = self, let k = k else { return }
            switch st {
            case .failed, .cancelled: self.drop(k)
            default: break
            }
        }
        c.start(queue: q)
        read(k)
    }

    private func drop(_ k: Conn) {
        guard conns.removeValue(forKey: ObjectIdentifier(k)) != nil else { return }
        k.c.cancel()
        clipWait = clipWait.filter { $0.value.0 !== k }
        if k.authed {
            lastController = Date()
            sendPage(["t": "bye", "name": k.name, "n": authedCount])
            notifyPage()
        }
        if !conns.values.contains(where: { $0.view == "preview" }) { stopView() }
    }

    private var authedCount: Int { conns.values.filter { $0.authed }.count }

    private func read(_ k: Conn) {
        k.c.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self, weak k] data, _, done, err in
            guard let self = self, let k = k else { return }
            if let d = data, !d.isEmpty {
                k.buf.append(d)
                if k.ws { self.wsData(k) } else { self.httpData(k) }
            }
            if done || err != nil { self.drop(k); return }
            if self.conns[ObjectIdentifier(k)] != nil { self.read(k) }
        }
    }

    // ------------------------------------------------------------------ HTTP
    private func httpData(_ k: Conn) {
        guard let end = k.buf.range(of: Data("\r\n\r\n".utf8)) else {
            if k.buf.count > 16384 { drop(k) }
            return
        }
        let head = String(decoding: k.buf[k.buf.startIndex..<end.lowerBound], as: UTF8.self)
        k.buf.removeSubrange(k.buf.startIndex..<end.upperBound)
        var lines = head.components(separatedBy: "\r\n")
        let first = lines.removeFirst().split(separator: " ")
        guard first.count >= 2 else { drop(k); return }
        var h: [String: String] = [:]
        for l in lines {
            if let i = l.firstIndex(of: ":") {
                h[l[..<i].lowercased()] = l[l.index(after: i)...].trimmingCharacters(in: .whitespaces)
            }
        }
        var path = String(first[1])
        if let i = path.firstIndex(where: { $0 == "?" || $0 == "#" }) { path = String(path[..<i]) }
        path = path.removingPercentEncoding ?? path

        if path == "/ws", (h["upgrade"] ?? "").lowercased() == "websocket", let key = h["sec-websocket-key"] {
            let resp = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
                "Sec-WebSocket-Accept: \(RemoteProto.acceptKey(key))\r\n\r\n"
            k.ws = true
            k.c.send(content: Data(resp.utf8), completion: .contentProcessed { _ in })
            if !k.buf.isEmpty { wsData(k) }
            return
        }
        guard first[0] == "GET" || first[0] == "HEAD" else { respond(k, 405, "text/plain", Data("method".utf8)); return }
        if path == "/health" {
            let body = RemoteProto.json(["ok": true, "app": "telenova-remote", "v": RemoteProto.version,
                                         "platform": RemoteHost.platform, "port": Int(port)])
            respond(k, 200, "application/json", Data(body.utf8))
            return
        }
        if path == "/" || path == "/r" {
            respond(k, 302, "text/plain", Data(), extra: "Location: /r/\r\n")
            return
        }
        if path.hasPrefix("/r/") {
            var rel = String(path.dropFirst(3))
            if rel.isEmpty || rel.hasSuffix("/") { rel += "index.html" }
            if rel.contains("..") || rel.hasPrefix("/") || rel.contains("\\") { respond(k, 400, "text/plain", Data()); return }
            if let root = RemoteHost.remoteRoot, let d = try? Data(contentsOf: root.appendingPathComponent(rel)) {
                respond(k, 200, RemoteHost.mime(rel), first[0] == "HEAD" ? Data() : d)
            } else {
                respond(k, 404, "text/plain", Data("not found".utf8))
            }
            return
        }
        respond(k, 404, "text/plain", Data("not found".utf8))
    }

    private func respond(_ k: Conn, _ code: Int, _ type: String, _ body: Data, extra: String = "") {
        let text = [200: "OK", 302: "Found", 400: "Bad Request", 404: "Not Found", 405: "Method Not Allowed"][code] ?? "Error"
        let head = "HTTP/1.1 \(code) \(text)\r\nContent-Type: \(type)\r\nContent-Length: \(body.count)\r\n" +
            "Cache-Control: no-cache\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n" + extra + "\r\n"
        k.c.send(content: Data(head.utf8) + body, completion: .contentProcessed { [weak self, weak k] _ in
            guard let self = self, let k = k else { return }
            self.q.async { self.drop(k) }
        })
    }

    private static var remoteRoot: URL? {
        guard let r = Bundle.main.resourceURL else { return nil }
        for p in ["web/remote", "remote"] {
            let u = r.appendingPathComponent(p, isDirectory: true)
            if FileManager.default.fileExists(atPath: u.appendingPathComponent("index.html").path) { return u }
        }
        return nil
    }

    private static func mime(_ p: String) -> String {
        switch (p as NSString).pathExtension.lowercased() {
        case "html": return "text/html; charset=utf-8"
        case "js", "mjs": return "text/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json", "webmanifest": return "application/json"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "webp": return "image/webp"
        case "woff2": return "font/woff2"
        default: return "application/octet-stream"
        }
    }

    // ------------------------------------------------------------------ WebSocket
    private func wsData(_ k: Conn) {
        while true {
            switch RemoteProto.parse(k.buf) {
            case .need: return
            case .bad: close(k, 1002); return
            case let .frame(f, used):
                k.buf.removeSubrange(k.buf.startIndex..<(k.buf.startIndex + used))
                switch f.op {
                case 0x0, 0x1:
                    k.frag.append(f.payload)
                    if k.frag.count > RemoteProto.maxFrame { close(k, 1009); return }
                    if f.fin {
                        let s = String(decoding: k.frag, as: UTF8.self)
                        k.frag = Data()
                        onText(k, s)
                    }
                case 0x2: break                               // the controller sends no binary
                case 0x8: close(k, 1000); return
                case 0x9: k.c.send(content: RemoteProto.encode(0xA, f.payload), completion: .contentProcessed { _ in })
                default: break
                }
                if conns[ObjectIdentifier(k)] == nil { return }
            }
        }
    }

    private func close(_ k: Conn, _ code: UInt16) {
        let d = Data([UInt8(code >> 8), UInt8(code & 0xFF)])
        k.c.send(content: RemoteProto.encode(0x8, d), completion: .contentProcessed { [weak self, weak k] _ in
            guard let self = self, let k = k else { return }
            self.q.async { self.drop(k) }
        })
    }

    private func send(_ k: Conn, _ m: [String: Any]) {
        k.c.send(content: RemoteProto.encode(0x1, Data(RemoteProto.json(m).utf8)), completion: .contentProcessed { _ in })
    }

    private func sendText(_ k: Conn, _ s: String) {
        k.c.send(content: RemoteProto.encode(0x1, Data(s.utf8)), completion: .contentProcessed { _ in })
    }

    // ------------------------------------------------------------------ controller -> host
    private func onText(_ k: Conn, _ s: String) {
        guard let d = s.data(using: .utf8), var m = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any],
              let t = m["t"] as? String else { return }
        if !k.authed {
            if t == "hello" { hello(k, m) } else { close(k, 1008) }
            return
        }
        let now = Date().timeIntervalSince1970
        if !k.input.allow(RemoteProto.inputPerSec, now: now) { return }
        if (t == "text" || t == "compose") && !k.text.allow(RemoteProto.textPerSec, now: now) { return }
        switch t {
        case "ping":
            send(k, ["t": "pong", "ts": m["ts"] ?? 0, "hts": Int(now * 1000)])
        case "bye":
            close(k, 1000)
        case "ack":
            k.waitAck = false
        case "view":
            let mode = (m["mode"] as? String) ?? "off"
            k.view = mode == "preview" ? "preview" : "off"          // "full" (mode A) is not offered here
            k.fps = max(1, min(10, (m["fps"] as? Int) ?? 8))
            k.quality = ["low": 0.45, "mid": 0.6, "high": 0.8][(m["q"] as? String) ?? "mid"] ?? 0.6
            k.waitAck = false
            if conns.values.contains(where: { $0.view == "preview" }) { startView() } else { stopView() }
        case "rtc", "hello":
            break
        case "clip.get":
            clipSeq += 1
            clipWait[clipSeq] = (k, m["id"] ?? NSNull())
            m["id"] = clipSeq
            toAgent(RemoteProto.json(m))
        default:
            // key ptr ptrAbs click btn scroll zoom text compose edit focusNext player volume open nav search
            toAgent(s)
        }
    }

    private func hello(_ k: Conn, _ m: [String: Any]) {
        let name = String(((m["name"] as? String) ?? "Phone").prefix(60))
        if authedCount >= RemoteProto.maxControllers { send(k, ["t": "deny", "reason": "full"]); close(k, 1008); return }
        switch pairing.check(pair: m["pair"] as? String, key: m["key"] as? String, name: name, from: k.addr) {
        case let .deny(reason):
            send(k, ["t": "deny", "reason": reason])
            close(k, 1008)
        case let .ok(key, how):
            if how != .pin { welcome(k, name, key); return }
            // a PIN is not proof of being in the room with the TV: the owner confirms on screen (1.4 step 4)
            let ask = confirm
            DispatchQueue.main.async {
                guard let ask = ask else { self.q.async { self.refuse(k, key) }; return }
                ask(name) { yes in self.q.async { if yes { self.welcome(k, name, key) } else { self.refuse(k, key) } } }
            }
        }
    }

    private func refuse(_ k: Conn, _ key: String) {
        pairing.forget(key: key)
        send(k, ["t": "deny", "reason": "rejected"])
        close(k, 1008)
    }

    private func welcome(_ k: Conn, _ name: String, _ key: String) {
        guard conns[ObjectIdentifier(k)] != nil else { return }
        k.authed = true
        k.name = name
        lastController = Date()
        let ver = (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "0"
        send(k, ["t": "welcome", "v": RemoteProto.version, "key": key,
                 "host": ["name": RemoteHost.deviceName, "platform": RemoteHost.platform, "ver": ver, "screen": screen],
                 "caps": ["viewB"]])
        if let st = lastState { send(k, st) }
        sendPage(["t": "hello", "name": name, "n": authedCount])
        notifyPage()
    }

    // ------------------------------------------------------------------ host page <-> agent
    private func toAgent(_ json: String) {
        toPage.append(json)
        if pageScheduled { return }
        pageScheduled = true
        DispatchQueue.main.async {
            let batch: [String] = self.q.sync {
                let b = self.toPage
                self.toPage = []
                self.pageScheduled = false
                return b
            }
            let js = "(function(){var A=window.TNRemoteAgent;if(!A||!A.onMsg)return;" +
                batch.map { "A.onMsg(" + RemoteProto.jsString($0) + ");" }.joined() + "})()"
            self.webView?.evaluateJavaScript(js, completionHandler: nil)
        }
    }

    private func sendPage(_ m: [String: Any]) { toAgent(RemoteProto.json(m)) }

    /// the settings screen hears window event 'tn-remote' {on, port, controllers} when something changed
    private func notifyPage() {
        let i = info()
        let d = RemoteProto.json(["on": i["on"] ?? false, "port": i["port"] ?? 0, "controllers": i["controllers"] ?? []])
        DispatchQueue.main.async {
            self.webView?.evaluateJavaScript("window.dispatchEvent(new CustomEvent('tn-remote',{detail:" + d + "}))",
                                             completionHandler: nil)
        }
    }

    /// a message of the agent: to every controller, except clip (only the one that asked)
    private func agentOut(_ s: String) {
        guard let d = s.data(using: .utf8), var m = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any],
              let t = m["t"] as? String else { return }
        switch t {
        case "state":
            lastState = m
        case "statePatch":
            if var st = lastState { for (a, b) in m where a != "t" { st[a] = b }; lastState = st }
        case "clip":
            guard let id = m["id"] as? Int, let w = clipWait.removeValue(forKey: id) else { return }
            m["id"] = w.1
            send(w.0, m)
            return
        default: break
        }
        for k in conns.values where k.authed { sendText(k, s) }
    }

    // ------------------------------------------------------------------ live view B
    private func startView() {
        if viewTimer != nil { return }
        let t = DispatchSource.makeTimerSource(queue: q)
        t.schedule(deadline: .now(), repeating: .milliseconds(100))           // 10 fps ceiling
        t.setEventHandler { [weak self] in self?.viewTick() }
        viewTimer = t
        t.resume()
    }

    private func stopView() {
        viewTimer?.cancel()
        viewTimer = nil
    }

    private func viewTick() {
        let now = Date()
        // a controller is due when its own fps interval passed and it acked the last frame (or 300 ms went by)
        let due = conns.values.filter {
            $0.authed && $0.view == "preview" && now.timeIntervalSince($0.sentAt) >= 1.0 / Double($0.fps) &&
                (!$0.waitAck || now.timeIntervalSince($0.sentAt) > 0.3)
        }
        if due.isEmpty || snapping { return }
        snapping = true
        let quality = due.map { $0.quality }.max() ?? 0.6
        DispatchQueue.main.async {
            guard let w = self.webView, w.window != nil else { self.q.async { self.snapping = false }; return }
            let cfg = WKSnapshotConfiguration()
            #if canImport(UIKit)
            let scale = w.window?.screen.scale ?? 2
            #else
            let scale = w.window?.backingScaleFactor ?? 2
            #endif
            cfg.snapshotWidth = NSNumber(value: Double(min(w.bounds.width, 960 / scale)))
            let size = ["w": Int(w.bounds.width), "h": Int(w.bounds.height)]
            w.takeSnapshot(with: cfg) { img, _ in
                let jpeg = img.flatMap { RemoteHost.jpeg($0, quality) }
                self.q.async {
                    self.snapping = false
                    self.screen = size
                    guard let jpeg = jpeg else { return }
                    self.frameSeq &+= 1
                    let frame = RemoteProto.encode(0x2, RemoteProto.viewFrame(type: 1, seq: self.frameSeq, image: jpeg))
                    let at = Date()
                    for k in due where self.conns[ObjectIdentifier(k)] != nil {
                        k.waitAck = true
                        k.sentAt = at
                        k.c.send(content: frame, completion: .contentProcessed { _ in })
                    }
                }
            }
        }
    }

    #if canImport(UIKit)
    private static func jpeg(_ img: UIImage, _ q: CGFloat) -> Data? { img.jpegData(compressionQuality: q) }
    #else
    private static func jpeg(_ img: NSImage, _ q: CGFloat) -> Data? {
        guard let tiff = img.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff) else { return nil }
        return rep.representation(using: .jpeg, properties: [.compressionFactor: q])
    }
    #endif

    // ------------------------------------------------------------------ device
    static var platform: String {
        #if canImport(UIKit)
        return "ios"
        #else
        return "mac"
        #endif
    }

    /// set on the main thread by attach(_:) (UIDevice is main-thread only)
    static var deviceName = "BN Stream"

    /// the Wi-Fi / Ethernet IPv4 address (en*), else any other local IPv4
    static func lanIP() -> String? {
        var ifa: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&ifa) == 0, let first = ifa else { return nil }
        defer { freeifaddrs(ifa) }
        var other: String?
        for p in sequence(first: first, next: { $0.pointee.ifa_next }) {
            let f = p.pointee
            guard let sa = f.ifa_addr, sa.pointee.sa_family == UInt8(AF_INET),
                  f.ifa_flags & UInt32(IFF_UP) != 0, f.ifa_flags & UInt32(IFF_LOOPBACK) == 0 else { continue }
            var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            guard getnameinfo(sa, socklen_t(sa.pointee.sa_len), &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST) == 0
            else { continue }
            let ip = String(cString: host)
            guard RemoteProto.isLocal(ip), !ip.hasPrefix("169.254.") else { continue }
            if String(cString: f.ifa_name).hasPrefix("en") { return ip }
            if other == nil { other = ip }
        }
        return other
    }
}
