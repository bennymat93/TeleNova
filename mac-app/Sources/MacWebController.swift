import Cocoa
import WebKit
import AuthenticationServices
import Network
import SwiftUI

// BN Stream for Mac: the live site https://bennymat93.github.io/TeleNova/web/ in a WKWebView (a new web version arrives
// with a reload), with the copy of web/ inside the app as the offline fallback (LocalServer on 127.0.0.1). The page
// lays itself out as the desktop shell (wide window, mouse). The helper Worker is built in (HelperRelay).
final class MacWebController: NSViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply,
                              WKDownloadDelegate, ASWebAuthenticationPresentationContextProviding {
    static let site = URL(string: "https://bennymat93.github.io/TeleNova/web/")!
    static let background = NSColor(red: 11 / 255, green: 13 / 255, blue: 18 / 255, alpha: 1)

    private enum Mode { case live, local }
    private var webView: WKWebView!
    private var mode = Mode.live
    private var authSession: ASWebAuthenticationSession?
    private var downloads: [ObjectIdentifier: URL] = [:]
    private var pendingLink: String?
    private var playActivity: NSObjectProtocol?           // 6.5: the display stays awake while a video plays
    private var playing = false
    private let monitor = NWPathMonitor()
    private var online = true
    private var loadErrorShown = false

    let selftest = ProcessInfo.processInfo.arguments.contains("-selftest")
    private let playtest = ProcessInfo.processInfo.arguments.contains("-playtest")
    private var selftestDone = false
    private var openPanelSeen = false
    private lazy var outDir: URL = {
        let a = ProcessInfo.processInfo.arguments
        if let i = a.firstIndex(of: "-out"), i + 1 < a.count { return URL(fileURLWithPath: a[i + 1]) }
        return FileManager.default.temporaryDirectory.appendingPathComponent("bnstream-selftest")
    }()

    override func loadView() {
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .default()                    // persistent: storage stays between launches
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.preferences.javaScriptCanOpenWindowsAutomatically = true
        if #available(macOS 12.3, *) { cfg.preferences.isElementFullscreenEnabled = true }
        let ver = (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "0"
        cfg.applicationNameForUserAgent = "Version/17.0 Safari/605.1.15 BNStreamMac/" + ver + " TeleNovaApp/" + ver   // TeleNovaApp/: web/app.js keeps viewport-fit=cover
        if let u = Bundle.main.url(forResource: "bridge", withExtension: "js"), let src = try? String(contentsOf: u, encoding: .utf8) {
            cfg.userContentController.addUserScript(WKUserScript(source: src, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .page))
        }
        cfg.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "telenova")
        // 11.5: phone remote host (../ios-app/Sources/RemoteHost.swift, docs/PHONE_REMOTE.md 1.11)
        cfg.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "tnRemote")
        webView = WKWebView(frame: NSRect(x: 0, y: 0, width: 1280, height: 820), configuration: cfg)
        RemoteHost.shared.attach(webView)
        RemoteHost.shared.confirm = { name, done in
            let a = NSAlert()
            a.messageText = "לאשר שליטה מהטלפון \(name)?"
            a.addButton(withTitle: "אישור")
            a.addButton(withTitle: "ביטול")
            done(a.runModal() == .alertFirstButtonReturn)
        }
        AdBlock.install(on: webView)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true      // two-finger swipe = the page's own back
        webView.allowsMagnification = false
        webView.setValue(false, forKey: "drawsBackground")      // the page's dark colour, no white flash
        webView.autoresizingMask = [.width, .height]
        if #available(macOS 13.3, *) { webView.isInspectable = true }
        let holder = NSView(frame: webView.frame)
        holder.wantsLayer = true
        holder.layer?.backgroundColor = MacWebController.background.cgColor
        holder.addSubview(webView)
        view = holder
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        let z = UserDefaults.standard.double(forKey: "pageZoom")       // 6.5: the zoom is kept between launches
        if z >= 0.5 && z <= 2.0 { webView.pageZoom = CGFloat(z) }
        for name in [NSWindow.didEnterFullScreenNotification, NSWindow.didExitFullScreenNotification] {
            NotificationCenter.default.addObserver(self, selector: #selector(fullScreenChanged(_:)), name: name, object: nil)
        }
        NotificationCenter.default.addObserver(self, selector: #selector(appActive), name: NSApplication.didBecomeActiveNotification, object: nil)
        // 6.5: back to the live site by itself when the connection returns (as on iOS)
        monitor.pathUpdateHandler = { [weak self] path in
            DispatchQueue.main.async {
                guard let self = self else { return }
                let was = self.online
                self.online = path.status == .satisfied
                if self.online && !was { self.autoLive() }
            }
        }
        monitor.start(queue: DispatchQueue(label: "bnstream.net"))
        if forceOffline { goLocal() } else { loadSite() }
    }

    deinit { monitor.cancel(); if let a = playActivity { ProcessInfo.processInfo.endActivity(a) } }

    override func viewDidLayout() {
        super.viewDidLayout()
        // the page starts under the title bar's traffic lights: keep it below them
        // 6.5: measured from the window (title bar height differs by macOS version and toolbar; 0 in full screen)
        let top: CGFloat = view.window.map { max(0, $0.frame.height - $0.contentLayoutRect.height) } ?? 28
        webView.frame = NSRect(x: 0, y: 0, width: view.bounds.width, height: max(0, view.bounds.height - top))
        if let p = nplayer, p.frame != webView.frame { p.frame = webView.frame }
        official?.topInset = top                            // 6.7: the official player's bar follows full screen
    }

    // ------------------------------------------------------------------ loading
    private let forceOffline = ProcessInfo.processInfo.arguments.contains("-forceOffline")

    @objc private func appActive() { wakePage() }

    // 6.5.1: an automatic return to the live site waits while the page says it is busy (Telegram sign-in, a stream
    // starting, a save) - TN.busy() of the web side; an older page without it answers "not busy". Manual refresh
    // stays immediate.
    private var autoLiveWaiting = false
    private func autoLive() {
        guard mode == .local, online, !forceOffline, !playing, !autoLiveWaiting else { return }
        webView.evaluateJavaScript("!!(window.TN&&TN.busy&&TN.busy())") { [weak self] r, _ in
            guard let self = self, self.mode == .local, self.online, !self.playing else { return }
            if (r as? Bool) == true {
                self.autoLiveWaiting = true
                DispatchQueue.main.asyncAfter(deadline: .now() + 30) { [weak self] in self?.autoLiveWaiting = false; self?.autoLive() }
            } else { self.loadSite() }
        }
    }

    // 6.5.1: back in front - the page checks its Telegram connection at once (TG.wake of the web side, when it exists)
    private func wakePage() {
        guard mode == .live, webView.url != nil else { return }
        webView.evaluateJavaScript("try{window.TG&&TG.wake&&TG.wake()}catch(e){}", completionHandler: nil)
    }

    private func loadSite(hash: String = "") {
        mode = .live
        let url = URL(string: MacWebController.site.absoluteString + hash) ?? MacWebController.site
        webView.load(URLRequest(url: url, cachePolicy: .useProtocolCachePolicy, timeoutInterval: 25))
    }

    private func goLocal() {
        guard LocalServer.shared.hasFiles else { showLoadError(); return }
        LocalServer.shared.start { [weak self] port in
            guard let self = self else { return }
            guard let p = port, let url = URL(string: "http://127.0.0.1:\(p)/") else { self.showLoadError(); return }
            self.mode = .local
            self.webView.load(URLRequest(url: url))
            self.probeLive()
        }
    }

    // 24/12 (as on iOS): while the copy inside the app shows and the line is up, the live site is asked every minute (one
    // small file, no cache) and the app goes back to it as soon as it answers
    private var probing = false
    private func probeLive() {
        guard mode == .local, !forceOffline, !probing else { return }
        probing = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 60) { [weak self] in
            guard let self = self else { return }
            self.probing = false
            guard self.mode == .local else { return }
            guard self.online, let u = URL(string: MacWebController.site.absoluteString + "version.js") else { self.probeLive(); return }
            var r = URLRequest(url: u, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10)
            r.httpMethod = "HEAD"
            URLSession.shared.dataTask(with: r) { [weak self] _, resp, _ in
                DispatchQueue.main.async {
                    guard let self = self, self.mode == .local else { return }
                    if (resp as? HTTPURLResponse)?.statusCode == 200 { self.autoLive() }
                    self.probeLive()
                }
            }.resume()
        }
    }

    // 6.5: no live site and no local copy - say so instead of a blank window
    private func showLoadError() {
        if selftest || loadErrorShown { return }
        guard let w = view.window else {                    // not in its window yet (first launch): a moment later
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in if self?.view.window != nil { self?.showLoadError() } }
            return
        }
        loadErrorShown = true
        let a = NSAlert()
        a.messageText = "BN Stream cannot load"
        a.informativeText = "There is no connection to the site right now. Check the internet connection and try again."
        a.addButton(withTitle: "Try again"); a.addButton(withTitle: "Quit")
        a.beginSheetModal(for: w) { [weak self] r in
            self?.loadErrorShown = false
            if r == .alertFirstButtonReturn { self?.loadSite() } else { NSApp.terminate(nil) }
        }
    }

    private func isApp(_ url: URL?) -> Bool {
        guard let u = url, let host = u.host else { return false }
        if u.scheme == "https" && host == MacWebController.site.host && u.path.hasPrefix("/TeleNova/") { return true }
        if u.scheme == "http" && host == "127.0.0.1" && LocalServer.shared.port != 0 && u.port == Int(LocalServer.shared.port) { return true }
        return false
    }

    @discardableResult
    func handleIncoming(_ text: String) -> Bool {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty, t.count < 4000 else { return false }
        if t.hasPrefix("telenova://gdrive") { return true }        // answered by the sign-in sheet itself
        if let r = t.range(of: "^bnstream://setup/[A-Za-z0-9_-]+$", options: [.regularExpression, .caseInsensitive]) {
            go(hash: "#setup=" + (String(t[r]).components(separatedBy: "/").last ?? ""), reload: true); return true
        }
        if let r = t.range(of: "pair=\\d{3,12}\\.[0-9a-fA-F]{32}", options: .regularExpression) {
            go(hash: "#" + String(t[r]), reload: true); return true
        }
        if let r = t.range(of: "^(https?://)?(t|telegram)\\.me/\\S+$", options: [.regularExpression, .caseInsensitive]) {
            var link = String(t[r])                                  // 6.5: t.me links open in the app's Telegram screen
            if !link.lowercased().hasPrefix("http") { link = "https://" + link }
            if link.lowercased().hasPrefix("http://") { link = "https://" + String(link.dropFirst(7)) }
            go(hash: "#/telegram/link=" + link, reload: false); return true
        }
        if t.lowercased().hasPrefix("telenova:") || t.lowercased().hasPrefix("bnstream:") {
            let frag = URLComponents(string: t)?.fragment ?? ""
            go(hash: frag.isEmpty ? "#/" : "#" + frag, reload: false); return true
        }
        return false
    }

    private func go(hash: String, reload: Bool) {
        guard webView != nil else { pendingLink = hash; return }
        // 11.7.0: a link that comes while the page is still loading (the app started by a telenova:// link) waits for
        // didFinish: the script ran in the empty document still showing, and its reload cancelled the page's load
        if webView.isLoading { pendingLink = hash; return }
        if isApp(webView.url), let d = try? JSONEncoder().encode(hash), let q = String(data: d, encoding: .utf8) {
            webView.evaluateJavaScript("location.hash = \(q);" + (reload ? " location.reload();" : ""), completionHandler: nil)
        } else { loadSite(hash: hash) }
    }

    // ------------------------------------------------------------------ menu actions
    @objc func reloadPage(_ s: Any?) { if mode == .local || webView.url == nil { loadSite() } else { webView.reload() } }
    @objc func goBack(_ s: Any?) { webView.evaluateJavaScript("history.back()", completionHandler: nil) }
    @objc func goForward(_ s: Any?) { webView.evaluateJavaScript("history.forward()", completionHandler: nil) }
    @objc func goHome(_ s: Any?) { webView.evaluateJavaScript("location.hash = '#/'", completionHandler: nil) }
    @objc func openSearch(_ s: Any?) {
        webView.evaluateJavaScript("""
        (function () { var i = document.querySelector('.top input[type=search], .top input, #q');
          if (i) { i.focus(); i.select && i.select(); } else { location.hash = '#/hub'; } })()
        """, completionHandler: nil)
    }
    @objc func zoomReset(_ s: Any?) { setZoom(1) }
    @objc func zoomIn(_ s: Any?) { setZoom(min(2.0, webView.pageZoom + 0.1)) }
    @objc func zoomOut(_ s: Any?) { setZoom(max(0.5, webView.pageZoom - 0.1)) }
    private func setZoom(_ z: CGFloat) { webView.pageZoom = z; UserDefaults.standard.set(Double(z), forKey: "pageZoom") }

    // ------------------------------------------------------------------ navigation
    private func openOutside(_ url: URL) { if !selftest { NSWorkspace.shared.open(url) } }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { decisionHandler(.cancel); return }
        let scheme = (url.scheme ?? "").lowercased()
        if navigationAction.shouldPerformDownload { decisionHandler(.download); return }
        if scheme == "about" || scheme == "blob" || scheme == "data" { decisionHandler(.allow); return }
        if scheme != "http" && scheme != "https" { openOutside(url); decisionHandler(.cancel); return }
        guard let frame = navigationAction.targetFrame else { openOutside(url); decisionHandler(.cancel); return }
        if frame.isMainFrame && !isApp(url) { openOutside(url); decisionHandler(.cancel); return }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        // 6.5: the live site answers with a server error - the copy inside the app instead (as on iOS)
        if navigationResponse.isForMainFrame, mode == .live, !ProcessInfo.processInfo.arguments.contains("-forceOffline"),
           let http = navigationResponse.response as? HTTPURLResponse, http.statusCode >= 500, isApp(http.url) {
            decisionHandler(.cancel); goLocal(); return
        }
        decisionHandler(navigationResponse.canShowMIMEType ? .allow : .download)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let e = error as NSError
        if e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled { return }
        // 11.10.0: 102 = "frame load interrupted" - a page link that became a download (a .zip / .apk the window cannot
        // show) or our own cancel; it is no load failure (as on iOS): the window stays on the live site
        if e.domain == "WebKitErrorDomain" && e.code == 102 { return }
        if mode == .live { goLocal() } else { showLoadError() }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if let h = pendingLink { pendingLink = nil; go(hash: h, reload: h.hasPrefix("#pair=") || h.hasPrefix("#setup=")) }
        if selftest && !selftestDone { selftestDone = true; if playtest { runPlaytest() } else { runSelftest() } }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { closeNativePlayer(); setPlaying(false); webView.reload() }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) { closeNativePlayer(); heartRate.stop(); if playing { setPlaying(false) } }

    // 11.4.0: a new page (or a crashed one) has no player to drive the app's own player: it closes with it
    private func closeNativePlayer() { if let p = nplayer { nplayer = nil; p.finish(); pageUnder(false) } }

    // 6.5: the display does not sleep while a video plays
    private func setPlaying(_ on: Bool) {
        playing = on
        if on && playActivity == nil {
            playActivity = ProcessInfo.processInfo.beginActivity(options: [.idleDisplaySleepDisabled, .userInitiated], reason: "Playback")
        } else if !on, let a = playActivity {
            ProcessInfo.processInfo.endActivity(a); playActivity = nil
        }
    }

    // new windows (target=_blank, window.open): the default browser
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let u = navigationAction.request.url, u.scheme == "http" || u.scheme == "https" { openOutside(u) }
        return nil
    }

    // ------------------------------------------------------------------ files: <input type=file> and downloads
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping ([URL]?) -> Void) {
        if selftest { openPanelSeen = true; completionHandler(nil); return }
        let p = NSOpenPanel()
        p.allowsMultipleSelection = parameters.allowsMultipleSelection
        p.canChooseDirectories = false
        p.canChooseFiles = true
        guard let w = view.window else { completionHandler(nil); return }
        p.beginSheetModal(for: w) { r in completionHandler(r == .OK ? p.urls : nil) }
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
                  completionHandler: @escaping (URL?) -> Void) {
        let downloadsDir = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        if selftest {
            let u = outDir.appendingPathComponent(suggestedFilename)
            try? FileManager.default.removeItem(at: u)
            downloads[ObjectIdentifier(download)] = u
            completionHandler(u)
            return
        }
        let p = NSSavePanel()
        p.nameFieldStringValue = suggestedFilename
        p.directoryURL = downloadsDir
        p.canCreateDirectories = true
        guard let w = view.window else { completionHandler(nil); return }
        p.beginSheetModal(for: w) { [weak self] r in
            guard r == .OK, let u = p.url else { completionHandler(nil); return }
            try? FileManager.default.removeItem(at: u)          // the save panel already asked "replace?"
            self?.downloads[ObjectIdentifier(download)] = u
            completionHandler(u)
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        if let u = downloads.removeValue(forKey: ObjectIdentifier(download)), !selftest {
            NSWorkspace.shared.activateFileViewerSelecting([u])
        }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        // 11.7.0: a download that failed after a place was chosen was silent (a cancelled save panel registers none)
        guard downloads.removeValue(forKey: ObjectIdentifier(download)) != nil, !selftest, let w = view.window else { return }
        let a = NSAlert(); a.messageText = "ההורדה נכשלה"; a.informativeText = error.localizedDescription
        a.addButton(withTitle: "OK")
        a.beginSheetModal(for: w, completionHandler: nil)
    }

    // ------------------------------------------------------------------ page dialogs
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping () -> Void) {
        if selftest { completionHandler(); return }
        let a = NSAlert(); a.messageText = message; a.addButton(withTitle: "OK")
        guard let w = view.window else { completionHandler(); return }
        a.beginSheetModal(for: w) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (Bool) -> Void) {
        if selftest { completionHandler(true); return }
        let a = NSAlert(); a.messageText = message; a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
        guard let w = view.window else { completionHandler(false); return }
        a.beginSheetModal(for: w) { r in completionHandler(r == .alertFirstButtonReturn) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        if selftest { completionHandler(defaultText); return }
        let a = NSAlert(); a.messageText = prompt
        let f = NSTextField(frame: NSRect(x: 0, y: 0, width: 280, height: 24)); f.stringValue = defaultText ?? ""
        a.accessoryView = f; a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
        guard let w = view.window else { completionHandler(nil); return }
        a.beginSheetModal(for: w) { r in completionHandler(r == .alertFirstButtonReturn ? f.stringValue : nil) }
    }

    // 7.0.1: one QR code for the Transfer & Sync tool (QRScanner.swift), nil = cancelled
    private var qrAnswer: ((String?) -> Void)?
    private func scanQr(_ done: @escaping (String?) -> Void) {
        if qrAnswer != nil { done(nil); return }        // one scanner at a time
        qrAnswer = done
        let sheet = QRScanSheet { [weak self] text in let d = self?.qrAnswer; self?.qrAnswer = nil; d?(text) }
        presentAsSheet(sheet)
    }

    // 11.18.0: the list of heart-rate sensors, as a sheet of the window
    private var hrSheet: NSViewController?
    private lazy var heartRate = HeartRate(
        js: { [weak self] code in self?.webView.evaluateJavaScript(code, completionHandler: nil) },
        show: { [weak self] list in
            let c = NSHostingController(rootView: HrPickView(list: list).frame(width: 420, height: 440))
            self?.hrSheet = c
            self?.presentAsSheet(c)
        },
        hide: { [weak self] in if let c = self?.hrSheet { self?.dismiss(c) }; self?.hrSheet = nil })

    // ------------------------------------------------------------------ bridge (bridge.js)
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        let o = message.frameInfo.securityOrigin
        let trusted = message.frameInfo.isMainFrame &&
            ((o.protocol == "https" && o.host == MacWebController.site.host) || (o.protocol == "http" && o.host == "127.0.0.1"))
        if message.name == "tnRemote" {
            if trusted { RemoteHost.shared.fromPage(message.body, reply: replyHandler) } else { replyHandler(nil, "refused") }
            return
        }
        guard trusted, let body = message.body as? [String: Any], let op = body["op"] as? String else { replyHandler(nil, "refused"); return }
        switch op {
        case "relay": HelperRelay.shared.handle(body) { replyHandler($0, nil) }
        case "xfetch": AddonFetch.shared.run((body["o"] as? [String: Any]) ?? [:]) { replyHandler($0, nil) }      // web/addons.js, web/nuvio.js
        case "gauth":
            guard let s = body["url"] as? String, let u = URL(string: s), u.host == "accounts.google.com" else { replyHandler(nil, "bad"); return }
            googleSignIn(u) { replyHandler(true, nil) }
        case "clipRead": replyHandler(NSPasteboard.general.string(forType: .string) ?? "", nil)
        case "clipWrite":
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString((body["text"] as? String) ?? "", forType: .string)
            replyHandler(true, nil)
        case "update": checkAppUpdate { replyHandler($0, nil) }
        case "play": setPlaying((body["on"] as? Bool) ?? false); replyHandler(true, nil)
        case "official": replyHandler(openOfficial(body), nil)
        case "officialClose": official?.finish("close"); replyHandler(true, nil)
        case "scanQr": scanQr { replyHandler($0 ?? NSNull(), nil) }
        case "hrStart":                                  // 11.18.0: the sleep watch's sensor (../ios-app/Sources/HeartRate.swift)
            heartRate.start { replyHandler($0, $0 == nil ? ($1 ?? "hr") : nil) }
        case "hrStop": heartRate.stop(); replyHandler(true, nil)
        case "vpn": replyHandler(VpnCheck.on, nil)       // 11.18.0: torrents "only through a VPN" (web/p2p.js)
        case "mediaPlay": let e = MediaRangeRelay.shared.register(body); replyHandler(e == nil ? true : nil, e)
        case "mediaRange": MediaRangeRelay.shared.range(body) { replyHandler($0, nil) }
        // 11.4.0: the app's own player (NativePlayer.swift, VLCKit for macOS): window.TeleNovaNative.player in bridge.js
        case "npCaps": replyHandler(NativePlayerHub.caps, nil)
        case "npOpen": npOpen(body) { replyHandler($0, nil) }
        case "npCmd":
            let id = (body["id"] as? NSNumber)?.intValue ?? -1
            if let p = nplayer, p.id == id {
                let name = (body["name"] as? String) ?? ""
                p.command(name, body["value"])
                if name == "close" { nplayer = nil; setPlaying(false); pageUnder(false) }
            }
            replyHandler(true, nil)
        // 12.0: the page's full screen is the window's own (WebKit's element full screen moves the page to another window,
        // away from the picture under it)
        case "fill": setFill((body["on"] as? Bool) ?? false, gone: (body["gone"] as? Bool) ?? false); replyHandler(true, nil)
        default: replyHandler(nil, "unknown op")
        }
    }

    // ------------------------------------------------------------------ 11.4.0: the app's own player
    private var nplayer: NativePlayerView?
    private var npSeq = 0

    /// the strip under the title bar goes black with the film
    private func pageUnder(_ on: Bool) {
        view.layer?.backgroundColor = on ? NSColor.black.cgColor : MacWebController.background.cgColor
        if #available(macOS 12.0, *) { webView.underPageBackgroundColor = on ? .clear : nil }
    }

    private var filled = false                       // this full screen is the player's: it leaves with the player
    private func setFill(_ on: Bool, gone: Bool) {
        guard let w = view.window else { return }
        let full = w.styleMask.contains(.fullScreen)
        if on && !full { filled = true; w.toggleFullScreen(nil) }
        else if !on && full && (filled || !gone) { filled = false; w.toggleFullScreen(nil) }
        else if !on { filled = false }
    }

    @objc private func fullScreenChanged(_ n: Notification) {
        guard let w = view.window, (n.object as? NSWindow) === w else { return }
        let full = w.styleMask.contains(.fullScreen)
        if !full { filled = false }
        webView.evaluateJavaScript("try{window.__tnFull&&window.__tnFull(\(full))}catch(e){}", completionHandler: nil)
    }

    // {url, at, live, mime, headers, title, paused, tg} -> {id} | {error}
    private func npOpen(_ body: [String: Any], _ done: @escaping ([String: Any]) -> Void) {
        npSeq += 1
        let id = npSeq
        let at = (body["at"] as? NSNumber)?.doubleValue ?? 0
        let live = (body["live"] as? Bool) ?? false
        let paused = (body["paused"] as? Bool) ?? false
        let title = (body["title"] as? String) ?? ""
        var headers: [String: String] = [:]
        for (k, v) in (body["headers"] as? [String: Any]) ?? [:] {
            if let s = v as? String, !s.contains("\r"), !s.contains("\n"), headers.count < 16 { headers[k] = s }
        }
        MediaProxy.shared.tgReader = { [weak self] key, start, end, got in
            guard let self = self else { got(nil); return }
            self.tgRead(key, start, end, got)
        }
        let go: (URL, [String]) -> Void = { [weak self] url, opts in
            guard let self = self else { done(["error": "busy"]); return }
            if let old = self.nplayer { self.nplayer = nil; old.finish() }
            let p = NativePlayerView(frame: self.webView.frame, id: id, url: url, at: at, live: live, paused: paused, title: title, options: opts)
            p.emit = { [weak self] d in self?.npEmit(d) }
            p.onPageKey = { [weak self] k in self?.pageMediaKey(k) }      // 23/12: media keys / AirPods next, previous, stop
            // 12.0: UNDER the page, which is see-through while it plays (html.nplay): the page's one player is on every film
            self.view.addSubview(p, positioned: .below, relativeTo: self.webView)
            self.nplayer = p
            self.setPlaying(true)
            self.pageUnder(true)
            done(["id": id])
        }
        if let tg = body["tg"] as? [String: Any], let key = tg["key"] as? String, !key.isEmpty {
            let size = (tg["size"] as? NSNumber)?.int64Value ?? 0
            guard size > 0 else { done(["error": "source"]); return }
            MediaProxy.shared.address(for: .tg(key: key, size: size, mime: (tg["mime"] as? String) ?? "")) { u in
                if let u = u { go(u, []) } else { done(["error": "source"]) }
            }
            return
        }
        guard let s = body["url"] as? String, let u = URL(string: s), let sc = u.scheme?.lowercased(),
              sc == "http" || sc == "https" || sc == "file" else { done(["error": "source"]); return }
        let plan = NativePlayerHub.plan(headers, url: s, mime: (body["mime"] as? String) ?? "", live: live)
        if plan.proxy && sc != "file" {
            MediaProxy.shared.address(for: .http(u, headers)) { pu in
                if let pu = pu { go(pu, []) } else { go(u, plan.options) }
            }
        } else { go(u, plan.options) }
    }

    /// 23/12: a media key of the system's controls for the page (as the Android app hands it its steering-wheel keys): the
    /// page's player (web/player.js) goes to the next episode / channel or closes, the app's player with it.
    private func pageMediaKey(_ name: String) {
        guard ["MediaTrackNext", "MediaTrackPrevious", "MediaStop"].contains(name) else { return }
        webView.evaluateJavaScript("(function(){try{(document.activeElement||document.body).dispatchEvent(new KeyboardEvent('keydown',{key:'" + name + "',bubbles:true,cancelable:true}))}catch(e){}})()",
                                   completionHandler: nil)
    }

    private func npEmit(_ d: [String: Any]) {
        guard JSONSerialization.isValidJSONObject(d), let data = try? JSONSerialization.data(withJSONObject: d),
              let json = String(data: data, encoding: .utf8) else { return }
        if (d["ev"] as? String) == "ended" || (d["ev"] as? String) == "error" { setPlaying(false) }
        webView.evaluateJavaScript("try{window.dispatchEvent(new CustomEvent('tn-nplayer',{detail:" + json + "}))}catch(e){}",
                                   completionHandler: nil)
    }

    // bytes of a Telegram stream of the page (web/nativeplay.js tgRead, base64, at most 1 MiB)
    private func tgRead(_ key: String, _ start: Int64, _ end: Int64, _ got: @escaping (Data?) -> Void) {
        let js = "return await self.TNNPlay.tgRead(k, s, e, {b64: true});"
        webView.callAsyncJavaScript(js, arguments: ["k": key, "s": Double(start), "e": Double(end)], in: nil, in: .page) { r in
            if case .success(let v) = r, let str = v as? String, let d = Data(base64Encoded: str) { got(d) } else { got(nil) }
        }
    }

    // 6.7: the official player of a paid service, over our page in the same window (OfficialPlayer.swift).
    // Answers true when it opened.
    private weak var official: OfficialPlayerView?

    private func openOfficial(_ body: [String: Any]) -> Bool {
        // 11.10.0: as on iOS (11.5) - the viewer's Home Assistant (service "ha", web/ha.js) may be http on a home /
        // Tailscale address; https only refused it and the page's "open Home Assistant" did nothing on the Mac
        let isHome = (body["service"] as? String) == "ha"
        guard let s = body["url"] as? String, let u = URL(string: s), let h = u.host?.lowercased(),
              u.scheme == "https" || (isHome && u.scheme == "http" && HelperRelay.homeHost(h)) else { return false }
        if let old = official { old.onClose = nil; old.finish("replace") }      // a new channel replaces the open one
        let top: CGFloat = view.window.map { max(0, $0.frame.height - $0.contentLayoutRect.height) } ?? 28
        let o = OfficialPlayerView(frame: view.bounds, url: u, service: (body["service"] as? String) ?? "",
                                   title: (body["title"] as? String) ?? "", hosts: (body["hosts"] as? [String]) ?? [],
                                   topInset: top)
        o.onClose = { [weak self] why in
            guard let self = self else { return }
            self.setPlaying(false)
            let js = "try{window.dispatchEvent(new CustomEvent('tn-official',{detail:{closed:true,to:'\(why)'}}))}catch(e){}"
            self.webView.evaluateJavaScript(js, completionHandler: nil)
            self.view.window?.makeFirstResponder(self.webView)
        }
        view.addSubview(o)
        official = o
        setPlaying(true)                                    // the display stays awake while the service plays
        view.window?.makeFirstResponder(o)
        return true
    }

    // "Update everything": a newer Mac release (GitHub release "mac-<version>") is offered
    // 6.5: the page gets the answer too - {"newer": bool, "version": "x.y.z" | null} or {"error": "..."} as JSON text
    private func checkAppUpdate(_ done: @escaping (String) -> Void = { _ in }) {
        let mine = (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "0"
        func answer(_ o: [String: Any]) {
            let d = (try? JSONSerialization.data(withJSONObject: o)) ?? Data()
            let text = String(data: d, encoding: .utf8) ?? "{}"
            DispatchQueue.main.async { done(text) }
        }
        guard let url = URL(string: "https://api.github.com/repos/bennymat93/TeleNova/releases?per_page=40") else { answer(["error": "url"]); return }
        var req = URLRequest(url: url); req.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        URLSession.shared.dataTask(with: req) { [weak self] data, _, err in
            guard let data = data, let list = (try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]] else {
                answer(["error": err?.localizedDescription ?? "no answer"]); return
            }
            let tags = list.compactMap { $0["tag_name"] as? String }.filter { $0.hasPrefix("mac-") }.map { String($0.dropFirst(4)) }
            func parts(_ v: String) -> [Int] { v.split(separator: ".").map { Int($0.filter(\.isNumber)) ?? 0 } }
            func newer(_ a: String, _ b: String) -> Bool {
                let x = parts(a), y = parts(b)
                for i in 0..<max(x.count, y.count) { let p = i < x.count ? x[i] : 0, q = i < y.count ? y[i] : 0; if p != q { return p > q } }
                return false
            }
            guard let best = tags.max(by: { newer($1, $0) }), newer(best, mine) else { answer(["newer": false, "version": NSNull()]); return }
            answer(["newer": true, "version": best])
            DispatchQueue.main.async {
                guard let self = self, !self.selftest, let w = self.view.window else { return }
                let a = NSAlert()
                a.messageText = "A newer BN Stream for Mac: \(best)"
                a.informativeText = "Installed: \(mine). Download the new version and replace the app in Applications (your data stays)."
                a.addButton(withTitle: "Download"); a.addButton(withTitle: "Later")
                a.beginSheetModal(for: w) { r in
                    if r == .alertFirstButtonReturn, let u = URL(string: "https://bennymat93.github.io/TeleNova/mac/") { NSWorkspace.shared.open(u) }
                }
            }
        }.resume()
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { view.window ?? NSWindow() }

    // Google's page in the system sign-in sheet; the answer (telenova://gdrive#...) goes to the page as the pop-up's message
    private func googleSignIn(_ url: URL, done: @escaping () -> Void) {
        authSession?.cancel()
        let s = ASWebAuthenticationSession(url: url, callbackURLScheme: "telenova") { [weak self] cb, _ in
            DispatchQueue.main.async {
                defer { done() }
                guard let self = self else { return }
                var msg: [String: Any] = ["type": "tn_gdrive", "state": "", "token": "", "expires": 0, "error": "access_denied"]
                if let cb = cb, let frag = URLComponents(url: cb, resolvingAgainstBaseURL: false)?.fragment {
                    var q = URLComponents(); q.percentEncodedQuery = frag
                    var v: [String: String] = [:]
                    for i in q.queryItems ?? [] { v[i.name] = i.value ?? "" }
                    var state = v["state"] ?? ""
                    if state.hasPrefix("tnapp-") { state = String(state.dropFirst(6)) }
                    msg = ["type": "tn_gdrive", "state": state, "token": v["access_token"] ?? "",
                           "expires": Int(v["expires_in"] ?? "") ?? 0, "error": v["error"] ?? ""]
                }
                guard let d = try? JSONSerialization.data(withJSONObject: msg), let js = String(data: d, encoding: .utf8) else { return }
                self.webView.evaluateJavaScript("window.postMessage(\(js), location.origin);", completionHandler: nil)
            }
        }
        s.presentationContextProvider = self
        s.prefersEphemeralWebBrowserSession = false
        authSession = s
        if !s.start() { done() }
    }

    // ------------------------------------------------------------------ self-test (CI: "-selftest -out <dir>")
    private static let pages = ["#/", "#/srcedit", "#/aio", "#/services", "#/backup"]
    private static let measureJS = """
    const W = innerWidth, H = innerHeight, out = {hash: location.hash, w: W, h: H};
    const sc = document.scrollingElement || document.documentElement;
    out.pageScrollW = sc.scrollWidth;
    const name = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\\s+/).slice(0, 2).join('.') : '');
    const inX = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o !== 'visible') return true; } return false; };
    const sticks = [], clipped = [];
    for (const e of document.querySelectorAll('body *')) {
      const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue;
      const cs = getComputedStyle(e);
      if ((r.right > W + 1 || r.left < -1) && !inX(e) && sticks.length < 8) sticks.push(name(e));
      const meant = cs.textOverflow === 'ellipsis' || (cs.webkitLineClamp && cs.webkitLineClamp !== 'none') || e.matches('.sr,.sprite,img,video,canvas,svg,iframe');
      const hid = (v) => v === 'hidden' || v === 'clip';
      if (!meant && ((hid(cs.overflowY) && e.scrollHeight > e.clientHeight + 2) || (hid(cs.overflowX) && e.scrollWidth > e.clientWidth + 2)) && clipped.length < 8 && !e.closest('details:not([open])')) clipped.push(name(e) + ' ' + e.scrollWidth + '/' + e.clientWidth);
    }
    out.sticksOut = sticks; out.clipped = clipped;
    out.shell = document.documentElement.dataset.shell || '';
    out.rail = !!(document.getElementById('rail') && getComputedStyle(document.getElementById('rail')).display !== 'none');
    out.tabs = !!(document.getElementById('tabs') && getComputedStyle(document.getElementById('tabs')).display !== 'none');
    out.text = (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 200);
    return JSON.stringify(out);
    """

    private func snap(_ name: String, _ done: @escaping () -> Void) {
        webView.takeSnapshot(with: nil) { [weak self] img, _ in
            if let self = self, let img = img, let tiff = img.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
               let png = rep.representation(using: .png, properties: [:]) {
                try? png.write(to: self.outDir.appendingPathComponent(name + ".png"))
            }
            done()
        }
    }

    private func measure(_ tag: String, _ sizes: [NSSize], _ i: Int, _ acc: [[String: Any]], _ done: @escaping ([[String: Any]]) -> Void) {
        let pages = MacWebController.pages
        let total = sizes.count * pages.count
        guard i < total else { done(acc); return }
        let size = sizes[i / pages.count], page = pages[i % pages.count]
        if i % pages.count == 0, let w = view.window {
            var f = w.frame; f.size = size; w.setFrame(f, display: true)
        }
        webView.evaluateJavaScript("scrollTo(0,0); location.hash = '\(page)';", completionHandler: nil)
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { [weak self] in
            guard let self = self else { return }
            let name = "\(tag)-\(Int(size.width))-" + (page == "#/" ? "home" : page.replacingOccurrences(of: "#/", with: ""))
            self.snap(name) {
                self.webView.callAsyncJavaScript(MacWebController.measureJS, arguments: [:], in: nil, in: .page) { r in
                    var o: [String: Any] = ["page": page, "window": "\(Int(size.width))x\(Int(size.height))"]
                    if case .success(let v) = r, let s = v as? String, let d = s.data(using: .utf8),
                       let j = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] { o.merge(j) { a, _ in a } }
                    self.measure(tag, sizes, i + 1, acc + [o], done)
                }
            }
        }
    }

    // CI only ("-selftest -forceOffline -playtest -out <dir>"): the sample files of make_samples.sh (copied into the
    // web copy of the test build) through the app's own player; the hard ones (HEVC 10-bit + E-AC3 5.1, DTS 5.1,
    // 2160p HEVC) must play to the end, and the speed of decoding is measured
    private func runPlaytest() {
        try? FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
        let js = """
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        for (let i = 0; i < 40 && !self.TN; i++) await wait(250);
        await wait(2000);
        const names = ['mp4_h264_aac.mp4', 'mkv_h264_ac3.mkv', 'mkv_hevc_eac3.mkv', 'avi_mpeg4_mp3.avi', 'webm_vp9_opus.webm',
          'mkv_hevc10_eac351.mkv', 'mkv_h264_dts51.mkv', 'mkv_hevc_2160p.mkv'];
        const full = {'mkv_hevc10_eac351.mkv': 1, 'mkv_h264_dts51.mkv': 1, 'mkv_hevc_2160p.mkv': 1};
        const P = await TN.provider('player');
        const out = {results: []};
        for (const n of names) {
          const r = {file: n};
          const head = await fetch('_samples/' + n, {method: 'HEAD'}).catch(() => null);
          if (!head || !head.ok) { r.missing = true; out.results.push(r); continue; }
          try {
            P.open({url: new URL('_samples/' + n, location.href).href, title: n});
            let best = 0, seen = '';
            const t0 = Date.now(), toEnd = !!full[n];
            for (let i = 0; i < (toEnd ? 150 : 50); i++) {
              await wait(400);
              const v = document.querySelector('.pl-video');
              if (v && v.currentTime > best) best = v.currentTime;
              const root = document.getElementById('pl-root');
              const txt = root ? (root.innerText || '').replace(/\\s+/g, ' ').trim() : '';
              if (txt && txt.length > seen.length) seen = txt.slice(0, 220);
              if (!toEnd && best > 3) break;
              if (toEnd && best >= 7.6) break;
            }
            r.time = Math.round(best * 10) / 10; r.plays = best > 1.5; r.text = seen;
            if (toEnd) { r.full = best >= 7.6; r.wallSec = Math.round((Date.now() - t0) / 100) / 10; r.speed = Math.round(best / ((Date.now() - t0) / 1000) * 100) / 100; }
          } catch (e) { r.error = String(e); }
          try { P.close(); } catch (e) { /* closed */ }
          await wait(800);
          out.results.push(r);
        }
        return JSON.stringify(out);
        """
        webView.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { [weak self] r in
            guard let self = self else { return }
            var out: [String: Any] = [:]
            if case .success(let v) = r, let s = v as? String, let d = s.data(using: .utf8),
               let j = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] { out = j }
            else if case .failure(let e) = r { out["jsError"] = "\(e)" }
            if let d = try? JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted, .sortedKeys]) {
                try? d.write(to: self.outDir.appendingPathComponent("playtest.json"))
            }
        }
    }

    private func runSelftest() {
        try? FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
        let js = """
        const out = {};
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        for (let i = 0; i < 40 && !self.TN; i++) await wait(250);
        await wait(2500);
        out.tn = !!self.TN; out.ver = self.WEB_VERSION || ''; out.shell = document.documentElement.dataset.shell || '';
        out.native = !!window.TeleNovaNative; out.ua = navigator.userAgent;
        out.swApi = 'serviceWorker' in navigator;
        try { const reg = await Promise.race([navigator.serviceWorker.ready, wait(15000).then(() => null)]); out.swReady = !!reg;
              for (let i = 0; i < 20 && !navigator.serviceWorker.controller; i++) await wait(250); out.swControls = !!navigator.serviceWorker.controller; } catch (e) { out.swError = String(e); }
        try { const H = 'https://helper.telenova.invalid';
              out.helperPing = await (await fetch(H + '/ping')).json();
              const rd = await fetch(H + '/p', {headers: {'X-TN-Target': 'https://api.real-debrid.com/oauth/v2/device/code?client_id=X245A4XAIBGVM&new_credentials=yes'}});
              const rj = await rd.json().catch(() => ({})); out.rdDeviceCode = {status: rd.status, ok: !!rj.device_code};
              const rf = await fetch(H + '/p', {headers: {'X-TN-Target': 'https://example.com/'}}); out.helperRefused = rf.status;
        } catch (e) { out.helperError = String(e); }
        try { const v = document.createElement('video'); v.muted = true; v.playsInline = true;
              v.src = 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8';
              document.body.appendChild(v); await v.play().catch((e) => { out.playError = String(e); });
              for (let i = 0; i < 40 && v.currentTime < 2; i++) await wait(250);
              out.playback = {time: Math.round(v.currentTime * 10) / 10, w: v.videoWidth, h: v.videoHeight, err: v.error ? v.error.code : 0};
              v.pause(); v.remove(); } catch (e) { out.playError = String(e); }
        try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['selftest'], {type: 'application/octet-stream'}));
              a.download = 'BN_Stream_backup.tncfg'; document.body.appendChild(a); a.click(); a.remove(); await wait(2000); } catch (e) { out.downloadError = String(e); }
        try {
          out.bnNative = !!(window.BNNative && BNNative.fullUpdate && BNNative.clipRead && BNNative.clipWrite);
          await BNNative.clipWrite('bn-clip-test-61');
          out.clipRoundTrip = (await navigator.clipboard.readText()) === 'bn-clip-test-61';
          location.hash = '#/hub'; await wait(2500);
          const inp = document.querySelector('#view input[type=search], #view input[type=text], .top input');
          if (inp) { inp.focus(); inp.click(); }
          await wait(1200);
          const bar = document.querySelector('.osk_bar');
          out.oskBar = !!(bar && bar.getBoundingClientRect().height > 0);
          if (bar) {
            const bs = bar.querySelectorAll('button');
            bs[0] && bs[0].click(); await wait(600);
            const keys = Array.from(document.querySelectorAll('.osk_kbd .osk_k'));
            const letter = keys.find((k) => k.textContent.trim().length === 1 && !/[0-9 ⇧⌫⏎✕]/.test(k.textContent));
            const before = inp ? inp.value : '';
            if (letter) letter.click();
            await wait(300);
            out.oskTyped = inp ? inp.value !== before : false;
            const langKey = keys.find((k) => /🌐/.test(k.textContent));
            const l1 = langKey ? langKey.textContent : '';
            if (langKey) langKey.click();
            await wait(300);
            const k2 = Array.from(document.querySelectorAll('.osk_kbd .osk_k')).find((k) => /🌐/.test(k.textContent));
            out.oskLangCycle = !!(k2 && k2.textContent !== l1);
            if (inp) inp.value = '';
            bs[1] && bs[1].click(); await wait(800);
            out.oskPasted = inp ? inp.value.indexOf('bn-clip-test-61') >= 0 : false;
          }
        } catch (e) { out.oskError = String(e); }
        try { location.hash = '#/backup'; await wait(2500);
              const f = document.querySelector('input[type=file]'); out.fileInputs = document.querySelectorAll('input[type=file]').length;
              if (f) { f.click(); await wait(1500); } } catch (e) { out.fileError = String(e); }
        return JSON.stringify(out);
        """
        webView.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { [weak self] r in
            guard let self = self else { return }
            var out: [String: Any] = ["mode": self.mode == .live ? "live" : "local",
                                      "appVersion": Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""]
            if case .success(let v) = r, let s = v as? String, let d = s.data(using: .utf8),
               let j = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] { out.merge(j) { a, _ in a } }
            else if case .failure(let e) = r { out["jsError"] = "\(e)" }
            out["openPanelShown"] = self.openPanelSeen
            out["downloadSaved"] = FileManager.default.fileExists(atPath: self.outDir.appendingPathComponent("BN_Stream_backup.tncfg").path)
            self.measure("win", [NSSize(width: 760, height: 560), NSSize(width: 1600, height: 1000)], 0, []) { pages in
                out["pages"] = pages
                if let d = try? JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted, .sortedKeys]) {
                    try? d.write(to: self.outDir.appendingPathComponent("selftest.json"))
                }
                try? Data("done".utf8).write(to: self.outDir.appendingPathComponent("done.txt"))
            }
        }
    }
}
