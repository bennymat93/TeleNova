import Foundation
import Network

// 11.2.x: a loopback HTTP server for the app's own player (NativePlayer.swift). VLC 3 sends only a user agent and a
// referrer of its own, so a link that needs other request headers (Authorization, Cookie, Origin ...) is read here
// with those headers and passed on, Range and all; a Telegram file of the page is read from the page itself
// (TNNPlay.tgRead, at most 1 MiB a call). Only 127.0.0.1, random port, one unguessable path per play.
final class MediaProxy: NSObject, URLSessionDataDelegate {
    static let shared = MediaProxy()

    enum Source {
        case http(URL, [String: String])
        case tg(key: String, size: Int64, mime: String)
    }

    /// reads bytes [start, end] of a Telegram stream of the page; called on the main queue
    var tgReader: ((String, Int64, Int64, @escaping (Data?) -> Void) -> Void)?

    private let queue = DispatchQueue(label: "telenova.mediaproxy")
    private var listener: NWListener?
    private var port: UInt16 = 0
    private var sources: [String: Source] = [:]
    private var jobs: [Int: Job] = [:]
    private var waiters: [(Bool) -> Void] = []

    private final class Job {
        let c: NWConnection
        let isHead: Bool
        var task: URLSessionDataTask?
        var headSent = false
        var pending = 0
        var suspended = false
        var dead = false
        init(_ c: NWConnection, isHead: Bool) { self.c = c; self.isHead = isHead }
    }

    private lazy var session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.httpCookieStorage = nil
        c.httpShouldSetCookies = false
        c.urlCache = nil
        c.requestCachePolicy = .reloadIgnoringLocalCacheData
        c.timeoutIntervalForRequest = 30
        c.httpMaximumConnectionsPerHost = 6
        let q = OperationQueue()
        q.maxConcurrentOperationCount = 1
        q.underlyingQueue = queue
        return URLSession(configuration: c, delegate: self, delegateQueue: q)
    }()

    /// a loopback address that serves `src`; nil when the server cannot start. `done` runs on the main queue.
    func address(for src: Source, _ done: @escaping (URL?) -> Void) {
        queue.async {
            self.startIfNeeded { ok in
                var out: URL?
                if ok {
                    let token = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
                    if self.sources.count > 8 { self.sources.removeAll() }      // older plays are over
                    self.sources[token] = src
                    var name = "media"
                    if case .tg(_, _, let mime) = src, mime.contains("matroska") { name = "media.mkv" }
                    out = URL(string: "http://127.0.0.1:\(self.port)/m/\(token)/\(name)")
                }
                DispatchQueue.main.async { done(out) }
            }
        }
    }

    func forgetAll() { queue.async { self.sources.removeAll() } }

    private func startIfNeeded(_ done: @escaping (Bool) -> Void) {
        if listener != nil && port != 0 { done(true); return }
        if listener != nil { waiters.append(done); return }      // 11.4.0: starting - one listener, every caller answered
        let p = NWParameters.tcp
        p.allowLocalEndpointReuse = true
        p.requiredLocalEndpoint = NWEndpoint.hostPort(host: NWEndpoint.Host.ipv4(IPv4Address.loopback), port: .any)
        guard let l = try? NWListener(using: p) else { done(false); return }
        var answered = false
        l.stateUpdateHandler = { [weak self, weak l] st in
            guard let self = self else { return }
            switch st {
            case .ready:
                if answered { return }
                answered = true
                self.port = l?.port?.rawValue ?? 0
                done(self.port != 0)
                let w = self.waiters; self.waiters = []
                w.forEach { $0(self.port != 0) }
            case .failed, .cancelled:
                self.listener = nil
                self.port = 0
                if answered { return }
                answered = true
                done(false)
                let w = self.waiters; self.waiters = []
                w.forEach { $0(false) }
            default: break
            }
        }
        l.newConnectionHandler = { [weak self] c in
            guard let self = self else { c.cancel(); return }
            c.start(queue: self.queue)
            self.readHead(c, Data())
        }
        listener = l
        l.start(queue: queue)
    }

    private func readHead(_ c: NWConnection, _ soFar: Data) {
        c.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, isComplete, error in
            guard let self = self else { c.cancel(); return }
            var buf = soFar
            if let d = data { buf.append(d) }
            if let end = buf.range(of: Data([13, 10, 13, 10])) {
                self.answer(c, String(decoding: buf.subdata(in: 0..<end.lowerBound), as: UTF8.self))
            } else if error != nil || isComplete || buf.count > 65536 {
                c.cancel()
            } else {
                self.readHead(c, buf)
            }
        }
    }

    private func reply(_ c: NWConnection, _ status: String, _ headers: [String: String], close: Bool) {
        var head = "HTTP/1.1 \(status)\r\n"
        var h = headers
        h["Connection"] = "close"
        if h["Content-Length"] == nil && close { h["Content-Length"] = "0" }
        for (k, v) in h { head += "\(k): \(v)\r\n" }
        head += "\r\n"
        c.send(content: Data(head.utf8), completion: .contentProcessed { _ in if close { c.cancel() } })
    }

    /// "bytes=a-b" against a known size -> (start, end) or nil (no / unusable range)
    static func range(_ header: String?, size: Int64) -> (Int64, Int64)? {
        guard let r = header?.trimmingCharacters(in: .whitespaces), r.hasPrefix("bytes="), size > 0 else { return nil }
        let one = r.dropFirst(6).split(separator: ",").first.map(String.init) ?? ""
        let ab = one.trimmingCharacters(in: .whitespaces).components(separatedBy: "-")
        guard ab.count == 2 else { return nil }
        if ab[0].isEmpty, let n = Int64(ab[1]) { return (max(0, size - n), size - 1) }
        guard let a = Int64(ab[0]) else { return nil }
        let b = Int64(ab[1]) ?? (size - 1)
        return (a, min(b, size - 1))
    }

    private func answer(_ c: NWConnection, _ head: String) {
        let lines = head.components(separatedBy: "\r\n")
        let first = (lines.first ?? "").components(separatedBy: " ")
        guard first.count >= 2, first[0] == "GET" || first[0] == "HEAD" else { reply(c, "405 Method Not Allowed", [:], close: true); return }
        let parts = first[1].split(separator: "/").map(String.init)
        guard parts.count >= 2, parts[0] == "m", let src = sources[parts[1]] else { reply(c, "404 Not Found", [:], close: true); return }
        var rangeHeader: String?
        for l in lines.dropFirst() where l.lowercased().hasPrefix("range:") {
            rangeHeader = String(l.dropFirst(6)).trimmingCharacters(in: .whitespaces)
        }
        let job = Job(c, isHead: first[0] == "HEAD")
        c.stateUpdateHandler = { [weak self, weak job] st in
            guard let self = self, let job = job else { return }
            switch st {
            case .failed, .cancelled:
                job.dead = true
                if let t = job.task { t.cancel(); self.jobs.removeValue(forKey: t.taskIdentifier) }
            default: break
            }
        }
        switch src {
        case .http(let url, let headers):
            var req = URLRequest(url: url)
            req.httpMethod = job.isHead ? "HEAD" : "GET"
            for (k, v) in headers { req.setValue(v, forHTTPHeaderField: k) }
            if let r = rangeHeader { req.setValue(r, forHTTPHeaderField: "Range") }
            let t = session.dataTask(with: req)
            job.task = t
            jobs[t.taskIdentifier] = job
            t.resume()
        case .tg(let key, let size, let mime):
            serveTg(job, key: key, size: size, mime: mime, range: rangeHeader)
        }
    }

    // ------------------------------------------------------------------ a link, with the page's headers
    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
                    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        guard let job = jobs[dataTask.taskIdentifier], !job.dead, let r = response as? HTTPURLResponse else {
            completionHandler(.cancel); return
        }
        var h: [String: String] = [:]
        for name in ["Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "Last-Modified", "ETag"] {
            if let v = r.value(forHTTPHeaderField: name) { h[name] = v }
        }
        let reason = HTTPURLResponse.localizedString(forStatusCode: r.statusCode).capitalized
        job.headSent = true
        reply(job.c, "\(r.statusCode) \(reason)", h, close: job.isHead)
        completionHandler(job.isHead ? .cancel : .allow)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard let job = jobs[dataTask.taskIdentifier], !job.dead else { dataTask.cancel(); return }
        job.pending += data.count
        if job.pending > 8 * 1_048_576 && !job.suspended { job.suspended = true; dataTask.suspend() }
        let n = data.count
        job.c.send(content: data, completion: .contentProcessed { [weak job] err in
            guard let job = job else { return }
            job.pending -= n
            if err != nil { job.dead = true; job.task?.cancel(); job.c.cancel(); return }
            if job.suspended && job.pending < 2 * 1_048_576 { job.suspended = false; job.task?.resume() }
        })
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let job = jobs.removeValue(forKey: task.taskIdentifier) else { return }
        if !job.headSent { reply(job.c, "502 Bad Gateway", [:], close: true); return }
        if job.isHead { return }
        job.c.send(content: nil, contentContext: .finalMessage, isComplete: true, completion: .contentProcessed { _ in job.c.cancel() })
    }

    // ------------------------------------------------------------------ a Telegram file of the page
    private func serveTg(_ job: Job, key: String, size: Int64, mime: String, range: String?) {
        guard size > 0 else { reply(job.c, "404 Not Found", [:], close: true); return }
        let type = mime.isEmpty ? "application/octet-stream" : mime
        var start: Int64 = 0, end = size - 1
        var status = "200 OK"
        var h = ["Content-Type": type, "Accept-Ranges": "bytes"]
        if let r = MediaProxy.range(range, size: size) {
            guard r.0 < size, r.1 >= r.0 else {
                reply(job.c, "416 Range Not Satisfiable", ["Content-Range": "bytes */\(size)"], close: true); return
            }
            (start, end) = r
            status = "206 Partial Content"
            h["Content-Range"] = "bytes \(start)-\(end)/\(size)"
        }
        h["Content-Length"] = String(end - start + 1)
        reply(job.c, status, h, close: job.isHead)
        if !job.isHead { pump(job, key: key, at: start, end: end) }
    }

    private func pump(_ job: Job, key: String, at: Int64, end: Int64) {
        if job.dead { return }
        if at > end { job.c.send(content: nil, contentContext: .finalMessage, isComplete: true, completion: .contentProcessed { _ in job.c.cancel() }); return }
        let to = min(end, at + 1_048_575)
        guard let read = tgReader else { job.c.cancel(); return }
        DispatchQueue.main.async {
            read(key, at, to) { data in
                self.queue.async {
                    guard let d = data, !d.isEmpty, !job.dead else { job.c.cancel(); return }
                    let next = at + Int64(d.count)
                    job.c.send(content: d, completion: .contentProcessed { err in
                        self.queue.async {
                            if err != nil { job.dead = true; job.c.cancel(); return }
                            self.pump(job, key: key, at: next, end: end)
                        }
                    })
                }
            }
        }
    }
}
