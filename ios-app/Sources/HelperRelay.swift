import Foundation

// The TeleNova "helper Worker" built into the app. The web page needs a relay for the few services that give no
// browser CORS (Real-Debrid, StremThru, Ktuvit, the epgshare01 EPG, YouTube innertube). On the web that relay is a
// Cloudflare Worker the viewer deploys (worker/index.js); here the app does the same job itself, so nothing has to
// be deployed or typed. bridge.js sends the page's helper requests here instead of to the network.
//
// The rules are the Worker's own (keep both in step): https only, allow-listed hosts (YouTube only under
// /youtubei/v1/), only the listed request / response headers, a secret header only to the hosts it belongs to, the
// cookie relay only for Ktuvit, redirects reported and never followed blindly. Nothing is stored or logged.

private let relayAllow: [String: [String]] = [          // host -> path prefixes ([] = any path)
    "api.real-debrid.com": [],
    "stremthru.13377001.xyz": [],
    "stremthru.elfhosted.com": [],
    "www.ktuvit.me": [],
    "epgshare01.online": [],
    "www.youtube.com": ["/youtubei/v1/", "/oembed"],
    // 11.5.2: the same hosts as the Worker (worker/index.js ALLOW): TorBox, the oEmbed checks, t.me public pages
    // 11.16.0: the whole TorBox service - Usenet, web downloads, its streams, its search
    "api.torbox.app": ["/v1/api/torrents/", "/v1/api/usenet/", "/v1/api/webdl/", "/v1/api/stream/", "/v1/api/user/me"],
    "search-api.torbox.app": ["/torrents/", "/usenet/"],
    "www.tiktok.com": ["/oembed"],
    "publish.twitter.com": ["/oembed"],
    "vimeo.com": ["/api/oembed.json"],
    "t.me": [],
    "youtubei.googleapis.com": ["/youtubei/v1/"],
    "www.dailymotion.com": ["/player/metadata/video/"],          // 11.1.x web/dmstream.js
    "cdndirector.dailymotion.com": ["/cdn/manifest/video/"],
    // 11.5.0: the free OpenSubtitles source (web/subs.js osfree) - public subtitle files, no secrets
    "opensubtitles-v3.strem.io": ["/subtitles/"],
    "subs5.strem.io": [],
    "subs.strem.io": []
]
private let relayPassReq = ["authorization", "content-type", "accept", "accept-language", "range", "x-goog-api-key",
                            "x-youtube-client-name", "x-youtube-client-version", "x-stremthru-authorization"]
// content-encoding / content-length are not passed back: URLSession hands over the decoded body
private let relayPassRes = ["content-type", "content-range", "accept-ranges", "cache-control", "etag", "last-modified", "retry-after"]
private let relaySecretHosts: [String: [String]] = [
    "authorization": ["api.real-debrid.com", "api.torbox.app", "search-api.torbox.app", "stremthru.13377001.xyz", "stremthru.elfhosted.com"],
    "x-stremthru-authorization": ["stremthru.13377001.xyz", "stremthru.elfhosted.com"],
    "x-goog-api-key": ["www.youtube.com", "youtubei.googleapis.com"]
]
private let relayCookieHosts = ["www.ktuvit.me"]
private let relayMaxBody = 5 * 1024 * 1024
private let relayMaxAnswer = 48 * 1024 * 1024

final class HelperRelay: NSObject, URLSessionTaskDelegate {
    static let shared = HelperRelay()

    private lazy var session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.httpCookieStorage = nil                       // cookies travel only in the relayed headers
        c.httpShouldSetCookies = false
        c.urlCache = nil
        c.requestCachePolicy = .reloadIgnoringLocalCacheData
        c.timeoutIntervalForRequest = 30
        return URLSession(configuration: c, delegate: self, delegateQueue: nil)
    }()

    // 11.5: the viewer's own Home Assistant over the home network / Tailscale (web/ha.js): http or https, any port, a home
    // address only (10/8, 172.16/12, 192.168/16, 100.64/10, *.ts.net, *.local, a one-word MagicDNS name), /auth/ /api/
    // /manifest.json only. Same rule as HelperRelay.java homeTarget.
    static func homeHost(_ h: String) -> Bool {
        if h.hasSuffix(".ts.net") || h.hasSuffix(".local") { return true }
        if h.range(of: "^[a-z0-9-]{1,63}$", options: .regularExpression) != nil { return h.range(of: "^[0-9]+$", options: .regularExpression) == nil }
        let p = h.split(separator: ".").compactMap { Int($0) }
        guard p.count == 4, h.split(separator: ".").count == 4, p.allSatisfy({ $0 >= 0 && $0 <= 255 }) else { return false }
        return p[0] == 10 || (p[0] == 172 && (16...31).contains(p[1])) || (p[0] == 192 && p[1] == 168) || (p[0] == 100 && (64...127).contains(p[1]))
    }

    static func homeTarget(_ target: String) -> URL? {
        guard let c = URLComponents(string: target), let sc = c.scheme?.lowercased(), sc == "http" || sc == "https",
              c.user == nil, c.password == nil, let host = c.host?.lowercased(), homeHost(host), let url = c.url else { return nil }
        let path = c.percentEncodedPath
        if path.contains("..") || path.lowercased().contains("%2e") { return nil }
        return (path.hasPrefix("/auth/") || path.hasPrefix("/api/") || path == "/manifest.json"
                || path == "/ha/find") ? url : nil      // 11.4.4: the PC server's Home Assistant finder (hafind.py)
    }

    static func allowed(_ target: String) -> URL? {
        if let h = homeTarget(target) { return h }
        guard let c = URLComponents(string: target), c.scheme?.lowercased() == "https", c.user == nil, c.password == nil,
              c.port == nil || c.port == 443, let host = c.host?.lowercased(), let url = c.url,
              let paths = relayAllow[host] else { return nil }
        if !paths.isEmpty {        // 11.5.2: a path limit cannot be left with dot segments (as on Android)
            let raw = c.percentEncodedPath
            if raw.contains("..") || raw.lowercased().contains("%2e") { return nil }
            if !paths.contains(where: { url.path.hasPrefix($0) }) { return nil }
        }
        return url
    }

    // a redirect is never followed here: it is reported to the page, which asks again if the new host is allowed
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }

    // msg: {method, headers (lower-case names), body (base64)} -> reply {status, headers, body (base64)}
    func handle(_ msg: [String: Any], reply: @escaping ([String: Any]) -> Void) {
        func json(_ status: Int, _ obj: [String: Any], _ headers: [String: String] = [:]) {
            var h = headers
            h["content-type"] = "application/json"
            h["cache-control"] = "no-store"
            let d = (try? JSONSerialization.data(withJSONObject: obj)) ?? Data()
            reply(["status": status, "headers": h, "body": d.base64EncodedString()])
        }
        var headers: [String: String] = [:]
        for (k, v) in (msg["headers"] as? [String: Any]) ?? [:] { if let s = v as? String { headers[k.lowercased()] = s } }
        guard let url = HelperRelay.allowed(headers["x-tn-target"] ?? "") else { json(403, ["error": "host"]); return }
        let host = (url.host ?? "").lowercased()
        let method = ((msg["method"] as? String) ?? "GET").uppercased()
        guard ["GET", "POST", "PUT", "DELETE", "HEAD"].contains(method) else { json(405, ["error": "method"]); return }

        var req = URLRequest(url: url)
        req.httpMethod = method
        for k in relayPassReq {
            guard let v = headers[k], !v.isEmpty else { continue }
            if let only = relaySecretHosts[k], !only.contains(host), !(k == "authorization" && HelperRelay.homeHost(host)) { continue }     // a secret never leaves for another host
            req.setValue(v, forHTTPHeaderField: k)
        }
        if let ck = headers["x-tn-cookie"], !ck.isEmpty, relayCookieHosts.contains(host) { req.setValue(ck, forHTTPHeaderField: "Cookie") }
        req.setValue("Mozilla/5.0 (TeleNova helper)", forHTTPHeaderField: "User-Agent")
        if host.hasSuffix("dailymotion.com") {             // 11.1.x: the master answers only a request shaped like Dailymotion's player (403 E005)
            req.setValue("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", forHTTPHeaderField: "User-Agent")
            req.setValue("https://www.dailymotion.com/", forHTTPHeaderField: "Referer")
            req.setValue("https://www.dailymotion.com", forHTTPHeaderField: "Origin")
        }
        if method != "GET" && method != "HEAD", let b = msg["body"] as? String, !b.isEmpty {
            guard let d = Data(base64Encoded: b), d.count <= relayMaxBody else { json(413, ["error": "too_large"]); return }
            req.httpBody = d
        }

        session.dataTask(with: req) { data, resp, error in
            DispatchQueue.main.async {
                guard error == nil, let http = resp as? HTTPURLResponse else { json(502, ["error": "upstream"]); return }
                var h: [String: String] = [:]
                for (k, v) in http.allHeaderFields {
                    if let ks = (k as? String)?.lowercased(), relayPassRes.contains(ks), let vs = v as? String { h[ks] = vs }
                }
                if relayCookieHosts.contains(host), let all = http.allHeaderFields as? [String: String] {
                    let cs = HTTPCookie.cookies(withResponseHeaderFields: all, for: url)
                    if !cs.isEmpty { h["x-tn-set-cookie"] = cs.map { $0.name + "=" + $0.value }.joined(separator: "; ") }
                }
                if (300..<400).contains(http.statusCode) {
                    let loc = http.value(forHTTPHeaderField: "Location") ?? ""
                    let next = URL(string: loc, relativeTo: url).flatMap { HelperRelay.allowed($0.absoluteString) }
                    let red: Any = next.map { $0.absoluteString as Any } ?? NSNull()
                    h["x-tn-status"] = String(http.statusCode)
                    json(200, ["redirect": red], h)
                    return
                }
                let body = data ?? Data()
                if body.count > relayMaxAnswer { json(502, ["error": "too_large"]); return }
                if h["cache-control"] == nil { h["cache-control"] = "no-store" }
                reply(["status": http.statusCode, "headers": h, "body": body.base64EncodedString()])
            }
        }.resume()
    }
}

// 7.0.1: the media-range relay for the AI audio reader (web/helper.js via:'media', web/audiofetch.js). Media bytes
// never go through the helper Worker; when a media host gives no browser CORS the page asks the app for one byte range.
// Rules: when the page registered a play (TNMediaRelay.play) only that URL with its headers, otherwise any http(s)
// URL with no headers (8.0.2); GET with Range only, at most 1 MiB per request, http(s) only, no cookies or cache of the app. A new play
// replaces the registration; stop clears it.
final class MediaRangeRelay: NSObject, URLSessionDataDelegate {
    static let shared = MediaRangeRelay()
    static let maxBytes = 1_048_576
    private static let blockedHeaders: Set<String> = ["cookie", "host", "range", "content-length", "connection",
                                                      "transfer-encoding", "authorization-proxy", "proxy-authorization"]

    private var playURL: URL?
    private var playHeaders: [String: String] = [:]
    private var jobs: [Int: Job] = [:]                  // by task id, touched on the session's serial queue only
    private let queue: OperationQueue = { let q = OperationQueue(); q.maxConcurrentOperationCount = 1; return q }()

    private final class Job {
        var data = Data()
        var response: HTTPURLResponse?
        let cap: Int
        let start: Int64
        let done: ([String: Any]) -> Void
        init(cap: Int, start: Int64, _ done: @escaping ([String: Any]) -> Void) { self.cap = cap; self.start = start; self.done = done }
    }

    private lazy var session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.httpCookieStorage = nil
        c.httpShouldSetCookies = false
        c.urlCache = nil
        c.requestCachePolicy = .reloadIgnoringLocalCacheData
        c.timeoutIntervalForRequest = 20
        c.httpMaximumConnectionsPerHost = 4
        return URLSession(configuration: c, delegate: self, delegateQueue: queue)
    }()

    // {op:'mediaPlay', url, headers} (url '' = stop) -> true | error text
    func register(_ msg: [String: Any]) -> String? {
        let s = (msg["url"] as? String) ?? ""
        if s.isEmpty { playURL = nil; playHeaders = [:]; return nil }
        guard let u = URL(string: s), let sc = u.scheme?.lowercased(), sc == "http" || sc == "https", u.host != nil else {
            return "bad_url"
        }
        var h: [String: String] = [:]
        for (k, v) in (msg["headers"] as? [String: Any]) ?? [:] {
            let n = k.lowercased()
            if let vs = v as? String, !MediaRangeRelay.blockedHeaders.contains(n), !n.hasPrefix("x-tn-"), h.count < 16,
               vs.count < 4096, !vs.contains("\r"), !vs.contains("\n") { h[n] = vs }
        }
        playURL = u
        playHeaders = h
        return nil
    }

    // {op:'mediaRange', url, start, end} -> {status, range, body (base64)} | {error}
    func range(_ msg: [String: Any], reply: @escaping ([String: Any]) -> Void) {
        // 8.0.2: web/audiofetch.js reads any host (Real-Debrid included) without registering first. With a play
        // registered only that URL (and its headers) is read; with none, any http(s) URL, with no headers at all -
        // the same as a no-cors GET the page could start itself, minus the CORS check.
        let s = (msg["url"] as? String) ?? ""
        let want: URL
        if let reg = playURL {
            guard s == reg.absoluteString || URL(string: s) == reg else { reply(["error": "not_registered"]); return }
            want = reg
        } else {
            guard let u = URL(string: s), let sc = u.scheme?.lowercased(), sc == "http" || sc == "https", u.host != nil,
                  u.user == nil, u.password == nil else { reply(["error": "bad_url"]); return }
            want = u
        }
        let start = (msg["start"] as? NSNumber)?.int64Value ?? -1
        var end = (msg["end"] as? NSNumber)?.int64Value ?? -1
        guard start >= 0, end >= start else { reply(["error": "bad_range"]); return }
        end = min(end, start + Int64(MediaRangeRelay.maxBytes) - 1)
        var req = URLRequest(url: want)
        req.httpMethod = "GET"
        if playURL != nil { for (k, v) in playHeaders { req.setValue(v, forHTTPHeaderField: k) } }
        req.setValue("bytes=\(start)-\(end)", forHTTPHeaderField: "Range")
        req.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
        let task = session.dataTask(with: req)
        let job = Job(cap: Int(end - start + 1), start: start) { r in DispatchQueue.main.async { reply(r) } }
        queue.addOperation { [weak self] in
            self?.jobs[task.taskIdentifier] = job
            task.resume()
        }
    }

    // a redirect is followed only to http(s); the registered headers go along (URLSession keeps them)
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        let sc = request.url?.scheme?.lowercased()
        completionHandler(sc == "http" || sc == "https" ? request : nil)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
                    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        jobs[dataTask.taskIdentifier]?.response = response as? HTTPURLResponse
        completionHandler(.allow)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard let job = jobs[dataTask.taskIdentifier] else { return }
        let room = job.cap - job.data.count
        if room > 0 { job.data.append(data.prefix(room)) }
        if job.data.count >= job.cap {                  // a server that ignores Range: stop at the cap
            jobs[dataTask.taskIdentifier] = nil
            dataTask.cancel()
            finish(job)
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let job = jobs.removeValue(forKey: task.taskIdentifier) else { return }
        if error != nil { job.done(["error": "upstream"]); return }   // a cut transfer is never a short 206
        finish(job)
    }

    private func finish(_ job: Job) {
        guard let r = job.response else { job.done(["error": "upstream"]); return }
        guard (200..<300).contains(r.statusCode) else { job.done(["error": "status", "status": r.statusCode]); return }
        // 200 = the whole file from byte 0: right only when byte 0 was asked for
        if r.statusCode != 206 && job.start > 0 { job.done(["error": "no_range", "status": r.statusCode]); return }
        job.done(["status": r.statusCode, "range": r.value(forHTTPHeaderField: "Content-Range") ?? "",
                  "body": job.data.base64EncodedString()])
    }
}

// TeleNovaNative.xfetch: one request of the viewer's own add-ons and plugins (web/addons.js, web/nuvio.js), done by the app
// because the browser may not read a site without CORS. The Android twin is AddonFetch.java (keep both in step).
// Rules: http(s) to public hosts only - the name, the addresses it resolves to and every redirect are checked, so a plugin
// never reaches the home network or this device; none of the app's cookies or accounts; a size and a time limit; at most 10
// redirects, and a secret header does not follow one to another host. Nothing is stored or logged. iOS allows no plain http
// to public sites (ATS), so such an address is asked over https.
final class AddonFetch: NSObject, URLSessionDataDelegate {
    static let shared = AddonFetch()
    static let maxBytes = 8 << 20, maxBody = 1 << 20, hops = 10
    private static let methods: Set<String> = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]
    private static let notSent: Set<String> = ["host", "content-length", "connection", "keep-alive", "transfer-encoding", "te", "trailer",
                                               "upgrade", "expect", "accept-encoding", "proxy-authorization", "proxy-connection"]

    private final class Job {
        var data = Data()
        var response: HTTPURLResponse?
        var hop = 0
        var stop = ""                                   // why it was ended here
        let cap: Int, manual: Bool, ranged: Bool
        let done: ([String: Any]) -> Void
        init(cap: Int, manual: Bool, ranged: Bool, _ done: @escaping ([String: Any]) -> Void) { self.cap = cap; self.manual = manual; self.ranged = ranged; self.done = done }
    }
    private var jobs: [Int: Job] = [:]                  // by task id, touched on the session's serial queue only
    private let queue: OperationQueue = { let q = OperationQueue(); q.maxConcurrentOperationCount = 1; return q }()
    private let names = DispatchQueue(label: "tn.addonfetch.dns", attributes: .concurrent)

    private lazy var session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.httpCookieStorage = nil
        c.httpShouldSetCookies = false
        c.urlCache = nil
        c.urlCredentialStorage = nil
        c.requestCachePolicy = .reloadIgnoringLocalCacheData
        c.timeoutIntervalForRequest = 60
        c.timeoutIntervalForResource = 60
        return URLSession(configuration: c, delegate: self, delegateQueue: queue)
    }()

    static func publicName(_ host: String) -> Bool {
        var h = host.lowercased()
        if h.hasSuffix(".") { h.removeLast() }
        if h.isEmpty || h.contains(":") || h.contains("[") || !h.contains(".") { return false }
        return h.range(of: "^(.*\\.)?(localhost|local|localdomain|lan|home|internal|intranet|corp|private|test|invalid|example|onion|arpa|ts\\.net)$",
                       options: .regularExpression) == nil
    }

    static func publicIp(_ a: [UInt8]) -> Bool {
        if a.count == 16 {
            if a[0..<10].allSatisfy({ $0 == 0 }) && a[10] == 255 && a[11] == 255 { return publicIp(Array(a[12..<16])) }
            if a[0] == 0 && a[1] == 0x64 && a[2] == 0xff && a[3] == 0x9b { return publicIp(Array(a[12..<16])) }      // NAT64
            return a[0] & 0xe0 == 0x20                  // 2000::/3, the global addresses
        }
        guard a.count == 4 else { return false }
        let x = a[0], y = a[1]
        if x == 0 || x == 10 || x == 127 || x >= 224 { return false }
        if x == 100 && (64...127).contains(y) { return false }
        if x == 169 && y == 254 { return false }
        if x == 172 && (16...31).contains(y) { return false }
        return !(x == 192 && (y == 168 || (y == 0 && a[2] == 0)))
    }

    // nil = every address of this name is public
    private static func dnsFault(_ host: String) -> String? {
        var hints = addrinfo()
        hints.ai_socktype = SOCK_STREAM
        var list: UnsafeMutablePointer<addrinfo>?
        guard getaddrinfo(host, nil, &hints, &list) == 0, let first = list else { return "dns" }
        defer { freeaddrinfo(first) }
        var one: UnsafeMutablePointer<addrinfo>? = first
        var n = 0
        while let p = one {
            var bytes: [UInt8] = []
            if p.pointee.ai_family == AF_INET {
                bytes = p.pointee.ai_addr.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { s in withUnsafeBytes(of: s.pointee.sin_addr) { Array($0) } }
            } else if p.pointee.ai_family == AF_INET6 {
                bytes = p.pointee.ai_addr.withMemoryRebound(to: sockaddr_in6.self, capacity: 1) { s in withUnsafeBytes(of: s.pointee.sin6_addr) { Array($0) } }
            }
            if !bytes.isEmpty { n += 1; if !publicIp(bytes) { return "blocked" } }
            one = p.pointee.ai_next
        }
        return n == 0 ? "dns" : nil
    }

    // the address as it is asked (https), or why not
    private static func target(_ s: String) -> (url: URL?, error: String) {
        guard var c = URLComponents(string: s), let sc = c.scheme?.lowercased(), sc == "http" || sc == "https", c.user == nil, c.password == nil,
              let host = c.host else { return (nil, "bad_url") }
        if !publicName(host) { return (nil, "blocked") }
        if sc == "http" { c.scheme = "https"; if c.port == 80 { c.port = nil } }
        return (c.url, "bad_url")
    }

    // {url, method, headers, body (base64), ms, max, redirect} -> {status, url, headers, body (base64), cut} | {error}
    func run(_ msg: [String: Any], reply: @escaping ([String: Any]) -> Void) {
        let t = AddonFetch.target((msg["url"] as? String) ?? "")
        guard let url = t.url, let host = url.host else { reply(["error": t.error]); return }
        let method = ((msg["method"] as? String) ?? "GET").uppercased()
        guard AddonFetch.methods.contains(method) else { reply(["error": "bad_method"]); return }
        var req = URLRequest(url: url)
        req.httpMethod = method
        var ranged = false
        for (k, v) in (msg["headers"] as? [String: Any]) ?? [:] {
            guard let s = v as? String, !AddonFetch.notSent.contains(k.lowercased()), !s.contains("\r"), !s.contains("\n"),
                  k.range(of: "^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,80}$", options: .regularExpression) != nil else { continue }
            if k.lowercased() == "range" { ranged = true }
            req.setValue(s, forHTTPHeaderField: k)
        }
        if method != "GET" && method != "HEAD", let b = msg["body"] as? String, !b.isEmpty {
            guard let d = Data(base64Encoded: b), d.count <= AddonFetch.maxBody else { reply(["error": "too_large"]); return }
            req.httpBody = d
        }
        let ms = max(1000, min(60000, (msg["ms"] as? NSNumber)?.doubleValue ?? 25000))
        let cap = max(1024, min(AddonFetch.maxBytes, (msg["max"] as? NSNumber)?.intValue ?? AddonFetch.maxBytes))
        let job = Job(cap: cap, manual: (msg["redirect"] as? String) == "manual", ranged: ranged) { r in DispatchQueue.main.async { reply(r) } }
        names.async { [weak self] in
            guard let self = self else { return }
            if let no = AddonFetch.dnsFault(host) { job.done(["error": no]); return }
            let task = self.session.dataTask(with: req)
            self.queue.addOperation { self.jobs[task.taskIdentifier] = job; task.resume() }
            self.names.asyncAfter(deadline: .now() + ms / 1000) { [weak self] in
                self?.queue.addOperation { if self?.jobs[task.taskIdentifier] === job { job.stop = "timeout"; task.cancel() } }
            }
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        guard let job = jobs[task.taskIdentifier], !job.manual else { completionHandler(nil); return }
        job.hop += 1
        let t = AddonFetch.target(request.url?.absoluteString ?? "")
        guard job.hop <= AddonFetch.hops, let next = t.url, let host = next.host else {
            job.stop = job.hop > AddonFetch.hops ? "redirects" : t.error
            completionHandler(nil); task.cancel(); return
        }
        var req = request
        req.url = next
        if host.lowercased() != (response.url?.host ?? "").lowercased() {
            req.setValue(nil, forHTTPHeaderField: "Authorization")
            req.setValue(nil, forHTTPHeaderField: "Cookie")
        } else if let from = response.url, let all = response.allHeaderFields as? [String: String] {
            // a site that sets a cookie and sends the reader on to itself expects it back in that same request
            var jar: [(String, String)] = []
            for p in (task.currentRequest?.value(forHTTPHeaderField: "Cookie") ?? "").components(separatedBy: "; ") {
                if let i = p.firstIndex(of: "=") { jar.append((String(p[..<i]), String(p[p.index(after: i)...]))) }
            }
            for c in HTTPCookie.cookies(withResponseHeaderFields: all, for: from) { jar.removeAll { $0.0 == c.name }; jar.append((c.name, c.value)) }
            if !jar.isEmpty { req.setValue(jar.map { $0.0 + "=" + $0.1 }.joined(separator: "; "), forHTTPHeaderField: "Cookie") }
        }
        names.async {
            if let no = AddonFetch.dnsFault(host) { self.queue.addOperation { job.stop = no; completionHandler(nil); task.cancel() }; return }
            completionHandler(req)
        }
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
                    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        jobs[dataTask.taskIdentifier]?.response = response as? HTTPURLResponse
        completionHandler(.allow)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard let job = jobs[dataTask.taskIdentifier] else { return }
        if job.data.count + data.count <= job.cap { job.data.append(data); return }
        if job.ranged { jobs[dataTask.taskIdentifier] = nil; dataTask.cancel(); finish(job, cut: true) } else { job.stop = "too_large"; dataTask.cancel() }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let job = jobs.removeValue(forKey: task.taskIdentifier) else { return }
        if !job.stop.isEmpty { job.done(["error": job.stop]); return }
        if let e = error { job.done(["error": (e as? URLError)?.code == .timedOut ? "timeout" : "net"]); return }
        finish(job, cut: false)
    }

    private func finish(_ job: Job, cut: Bool) {
        guard let r = job.response else { job.done(["error": "net"]); return }
        var h: [String: String] = [:]
        for (k, v) in r.allHeaderFields {
            guard let ks = (k as? String)?.lowercased(), let vs = v as? String,
                  !["content-encoding", "content-length", "transfer-encoding"].contains(ks) else { continue }       // the body arrives decoded
            h[ks] = vs
        }
        job.done(["status": r.statusCode, "url": r.url?.absoluteString ?? "", "headers": h, "cut": cut, "body": job.data.base64EncodedString()])
    }
}
