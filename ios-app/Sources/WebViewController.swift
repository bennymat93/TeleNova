import UIKit
import WebKit
import SafariServices
import AuthenticationServices
import Network
import UniformTypeIdentifiers
import SwiftUI

// One WKWebView around the TeleNova web version.
//
// Where the page comes from (see ios/README-app.md):
//  * live:  https://bennymat93.github.io/TeleNova/web/ - an App-Bound Domain (Info.plist WKAppBoundDomains +
//           limitsNavigationsToAppBoundDomains), the only way a WKWebView gets a service worker. The page's own
//           service worker then gives the offline shell and the Telegram playback proxy (/tgstream/), exactly as in
//           Safari, and a new web version arrives without a new IPA.
//  * local: the copy of web/ inside the app, served by LocalServer on 127.0.0.1 - only when the live site cannot be
//           reached and the service worker has nothing cached yet. Separate storage, no service worker.
final class WebViewController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply,
                               WKDownloadDelegate, UIDocumentPickerDelegate, UIScrollViewDelegate,
                               ASWebAuthenticationPresentationContextProviding {
    static let site = URL(string: "https://bennymat93.github.io/TeleNova/web/")!
    static let background = UIColor(red: 11 / 255, green: 13 / 255, blue: 18 / 255, alpha: 1)   // #0b0d12, the page's own

    private enum Mode { case live, local }
    private enum Pick { case browse, importing }
    private struct Save { let handle: FileHandle; let tmp: URL; let name: String }

    private var webView: WKWebView!
    private var mode = Mode.live
    private var pick = Pick.browse
    private var saves: [String: Save] = [:]
    private var downloads: [ObjectIdentifier: URL] = [:]
    private let menuButton = WideButton(type: .system)
    private let offlineBar = UIButton(type: .system)
    private let statusShade = UIView()                     // solid strip behind the clock: page content never shows there
    private let tgButton = UIButton(type: .system)          // "confirm the sign-in in the Telegram app"
    private var tgLogin: URL?
    private var keyboardUp = false
    private var authSession: ASWebAuthenticationSession?
    private let monitor = NWPathMonitor()
    private var online = true
    private var playing = false                         // 6.5: a video plays (bridge.js op "play")
    private var pendingLink: String?
    // V10: the device profile (DeviceProfile.swift) and the full-screen orientation policy
    private var lastDevice = ""
    private var deviceQueued = false
    private var videoW = 0, videoH = 0
    private var lockLandscape = false
    private var fullscreenObs: NSKeyValueObservation?
    // 24/12: the page's player fills the whole screen (iPhone: .pl-root.pl-fill instead of the system player, so the page's
    // subtitles and AI lines stay on the picture) - bridge.js op "fill"; the app then gives the page the whole screen
    private var pageFill = false

    private let selftest = ProcessInfo.processInfo.arguments.contains("-selftest")
    private let forceOffline = ProcessInfo.processInfo.arguments.contains("-forceOffline")
    private let tour = ProcessInfo.processInfo.arguments.contains("-tour")
    private let playtest = ProcessInfo.processInfo.arguments.contains("-playtest")
    private var selftestDone = false

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
    // iPad: the page's wide layout puts its logo in the top corner, under the clock - so no status bar there
    override var prefersHomeIndicatorAutoHidden: Bool { playing }
    override var prefersStatusBarHidden: Bool { UIDevice.current.userInterfaceIdiom == .pad || lockLandscape || pageFill }
    // V10: an iPhone turns sideways for a landscape video in full screen (profile policy "landscape-on-play");
    // otherwise the Info.plist set (iPhone: no upside down; iPad: all four, needed for Split View / Stage Manager)
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
        if lockLandscape { return .landscape }
        return UIDevice.current.userInterfaceIdiom == .pad ? .all : .allButUpsideDown
    }

    // ------------------------------------------------------------------ view
    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = WebViewController.background

        let cfg = WKWebViewConfiguration()
        cfg.limitsNavigationsToAppBoundDomains = true
        cfg.websiteDataStore = .default()
        cfg.allowsInlineMediaPlayback = true
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.allowsPictureInPictureMediaPlayback = true
        cfg.allowsAirPlayForMediaPlayback = true
        if #available(iOS 15.4, *) { cfg.preferences.isElementFullscreenEnabled = true }
        let ver = (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "0"
        // the default is "Mobile/15E148"; the page's checks expect a Safari-like string
        cfg.applicationNameForUserAgent = "Version/17.0 Mobile/15E148 Safari/604.1 TeleNovaApp/" + ver
        if let u = Bundle.main.url(forResource: "bridge", withExtension: "js"), let src = try? String(contentsOf: u, encoding: .utf8) {
            // V10: the profile at document start (window.__tnDevInit, read by bridge.js); later values: pushDevice()
            let dev = "window.__tnDevInit=" + currentProfile().jsonText() + ";\n"
            cfg.userContentController.addUserScript(
                WKUserScript(source: dev + src, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .page))
        }
        cfg.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "telenova")
        // 11.5: phone remote host (RemoteHost.swift, docs/PHONE_REMOTE.md 1.11)
        cfg.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "tnRemote")

        webView = WKWebView(frame: view.bounds, configuration: cfg)
        RemoteHost.shared.attach(webView)
        RemoteHost.shared.confirm = { [weak self] name, done in
            let a = UIAlertController(title: nil, message: "לאשר שליטה מהטלפון \(name)?", preferredStyle: .alert)
            a.addAction(UIAlertAction(title: "ביטול", style: .cancel) { _ in done(false) })
            a.addAction(UIAlertAction(title: "אישור", style: .default) { _ in done(true) })
            if let s = self { s.show(a) } else { done(false) }
        }
        AdBlock.install(on: webView)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isOpaque = false
        webView.backgroundColor = WebViewController.background
        webView.scrollView.backgroundColor = WebViewController.background
        webView.scrollView.contentInsetAdjustmentBehavior = .never     // the page handles the notch (viewport-fit=cover)
        // pull down at the top of the page = reload (a new web version shows after a reload, no new IPA needed)
        let pull = UIRefreshControl()
        pull.tintColor = .white
        pull.addTarget(self, action: #selector(pulled(_:)), for: .valueChanged)
        webView.scrollView.refreshControl = pull
        webView.scrollView.alwaysBounceVertical = true
        webView.allowsBackForwardNavigationGestures = true            // edge swipe = the page's own back (hash history)
        webView.allowsLinkPreview = false
        webView.scrollView.delegate = self                            // no pinch zoom: the page has its own size control
        view.addSubview(webView)

        statusShade.backgroundColor = WebViewController.background
        statusShade.isUserInteractionEnabled = false
        view.addSubview(statusShade)
        setUpOfflineBar()
        setUpMenuButton()
        setUpTgButton()
        let nc = NotificationCenter.default
        nc.addObserver(self, selector: #selector(keyboardChanged(_:)), name: UIResponder.keyboardWillShowNotification, object: nil)
        nc.addObserver(self, selector: #selector(keyboardChanged(_:)), name: UIResponder.keyboardWillHideNotification, object: nil)
        for n in DeviceSignalsReader.changeNotifications {
            nc.addObserver(self, selector: #selector(deviceMayHaveChanged), name: n, object: nil)
        }
        if #available(iOS 16.0, *) {
            fullscreenObs = webView.observe(\.fullscreenState, options: []) { [weak self] _, _ in
                DispatchQueue.main.async { self?.updateOrientationLock() }
            }
        }

        monitor.pathUpdateHandler = { [weak self] path in
            DispatchQueue.main.async {
                guard let self = self else { return }
                let was = self.online
                self.online = path.status == .satisfied
                if self.online && !was { self.autoLive() }
            }
        }
        monitor.start(queue: DispatchQueue(label: "telenova.net"))

        if forceOffline { goLocal() } else { loadSite() }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        placeMenuButton()
        let tgWidth = min(view.bounds.width - 32, 360)
        tgButton.frame = CGRect(x: (view.bounds.width - tgWidth) / 2, y: view.bounds.height - view.safeAreaInsets.bottom - 132,
                                width: tgWidth, height: 50)
        let top = view.safeAreaInsets.top
        statusShade.frame = CGRect(x: 0, y: 0, width: view.bounds.width, height: top)
        statusShade.isHidden = top < 1 || pageFill
        offlineBar.frame = CGRect(x: 0, y: 0, width: view.bounds.width, height: top + 34)
        offlineBar.alpha = pageFill ? 0 : 1
        // The page starts BELOW the status bar (and below the offline bar when it shows). Nothing of the page can
        // then end up behind the clock - the page's header with its back button always sits under it. (Before, the
        // page ran under the status bar and its header was hidden there on some screens of a real iPhone.)
        // The web view's own top safe area becomes 0 by itself, so the page adds no padding of its own.
        // 24/12: the page's player fills the screen (pageFill): the whole screen, the page keeps out of the notch itself
        let barHeight: CGFloat = pageFill ? 0 : (offlineBar.isHidden ? top : top + 34)
        let frame = CGRect(x: 0, y: barHeight, width: view.bounds.width, height: view.bounds.height - barHeight)
        if webView.frame != frame { webView.frame = frame }
        if let p = nplayer, p.frame != frame { p.frame = frame }
        offlineBar.contentEdgeInsets = UIEdgeInsets(top: top, left: 12, bottom: 0, right: 12)
        scheduleDevice()                 // rotation, Split View / Stage Manager resize, offline bar, safe area
    }

    override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        scheduleDevice()
    }

    override func traitCollectionDidChange(_ previousTraitCollection: UITraitCollection?) {
        super.traitCollectionDidChange(previousTraitCollection)
        scheduleDevice()
    }

    // ------------------------------------------------------------------ V10: device profile to the page
    // TeleNovaNative.device + window event 'tn-device' (bridge.js), the same additive field as the Android app.
    private func currentProfile() -> DeviceProfile {
        let wv: UIView? = webView
        let appTop = max(0, wv?.frame.minY ?? 0)                        // the strip above the page (status / offline bar)
        return DeviceProfile(DeviceSignalsReader.read(view: view, webView: wv, appTop: appTop))
    }

    @objc private func deviceMayHaveChanged() {
        DispatchQueue.main.async { [weak self] in self?.scheduleDevice() }   // route changes arrive on another thread
    }

    /// Several layout passes in a row (a rotation) give one update, 150 ms after the last.
    private func scheduleDevice() {
        guard isViewLoaded, webView != nil, !deviceQueued else { return }
        deviceQueued = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { [weak self] in
            self?.deviceQueued = false
            self?.pushDevice(force: false)
        }
    }

    /// force: a new document (it got the profile of the moment the web view was made at its document start)
    private func pushDevice(force: Bool) {
        guard isViewLoaded, let wv = webView else { return }
        let text = currentProfile().jsonText()
        if !force && text == lastDevice { return }
        lastDevice = text
        wv.evaluateJavaScript("try{window.__tnDev&&window.__tnDev(\(text))}catch(e){}", completionHandler: nil)
    }

    /// Full-screen orientation (profile policy): an iPhone in element full screen with a landscape (or not yet
    /// known) video turns sideways; a portrait video, an iPad and a Mac window stay as they are. Released when the
    /// full screen ends, the video stops or the page changes.
    private func updateOrientationLock() {
        var want = false
        if #available(iOS 16.0, *), let wv = webView, playing {
            // 24/12: also the page's own full screen (pageFill); 12.0: the app's picture lies under the page and follows it
            let fs = wv.fullscreenState == .inFullscreen || wv.fullscreenState == .enteringFullscreen || pageFill
            want = fs && currentProfile().fullscreenOrientation(videoW: videoW, videoH: videoH) == DeviceProfile.orientLandscape
        }
        guard want != lockLandscape else { return }
        lockLandscape = want
        setNeedsStatusBarAppearanceUpdate()
        if #available(iOS 16.0, *) {
            setNeedsUpdateOfSupportedInterfaceOrientations()
            if want, let scene = view.window?.windowScene {
                scene.requestGeometryUpdate(.iOS(interfaceOrientations: .landscape)) { _ in /* the system said no: stays */ }
            }
        }
    }

    func scrollViewWillBeginZooming(_ scrollView: UIScrollView, with view: UIView?) {
        scrollView.pinchGestureRecognizer?.isEnabled = false
    }

    func scrollViewDidEndZooming(_ scrollView: UIScrollView, with view: UIView?, atScale scale: CGFloat) {
        if scrollView.zoomScale != scrollView.minimumZoomScale { scrollView.setZoomScale(scrollView.minimumZoomScale, animated: false) }
    }

    // ------------------------------------------------------------------ loading
    private func loadSite(hash: String = "") {
        mode = .live
        let url = URL(string: WebViewController.site.absoluteString + hash) ?? WebViewController.site
        webView.load(URLRequest(url: url, cachePolicy: .useProtocolCachePolicy, timeoutInterval: 25))
    }

    @objc private func pulled(_ sender: UIRefreshControl) {
        if mode == .local || webView.url == nil { if !forceOffline { loadSite() } } else { webView.reload() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { sender.endRefreshing() }
    }

    // 23/12: an iPad's (or an iPhone's) hardware keyboard: the Mac app's menu shortcuts, listed when ⌘ is held. Only ⌘
    // combinations: every plain key (arrows, Esc, Tab, Space, Enter) stays the page's, as before.
    override var keyCommands: [UIKeyCommand]? {
        func cmd(_ input: String, _ mods: UIKeyModifierFlags, _ action: Selector, _ title: String) -> UIKeyCommand {
            UIKeyCommand(title: title, image: nil, action: action, input: input, modifierFlags: mods, propertyList: nil)
        }
        return [cmd("[", .command, #selector(keyBack), "Back"), cmd("]", .command, #selector(keyForward), "Forward"),
                cmd("f", .command, #selector(keySearch), "Search"), cmd("r", .command, #selector(keyReload), "Reload"),
                cmd("h", [.command, .shift], #selector(keyHome), "Home")]
    }
    @objc private func keyBack() { webView.evaluateJavaScript("history.back()", completionHandler: nil) }
    @objc private func keyForward() { webView.evaluateJavaScript("history.forward()", completionHandler: nil) }
    @objc private func keyHome() { webView.evaluateJavaScript("location.hash = '#/'", completionHandler: nil) }
    @objc private func keySearch() {                     // the same as the Mac app's Search (MacWebController.openSearch)
        webView.evaluateJavaScript("(function(){var i=document.querySelector('.top input[type=search], .top input, #q');if(i){i.focus();i.select&&i.select();}else{location.hash='#/hub';}})()",
                                   completionHandler: nil)
    }
    @objc private func keyReload() { if mode == .local || webView.url == nil { if !forceOffline { loadSite() } } else { webView.reload() } }

    private func goLocal() {
        guard LocalServer.shared.hasFiles else { showLoadError(); return }
        LocalServer.shared.start { [weak self] port in
            guard let self = self else { return }
            guard let p = port, let url = URL(string: "http://127.0.0.1:\(p)/") else { self.showLoadError(); return }
            self.mode = .local
            self.offlineBar.isHidden = false
            self.view.setNeedsLayout()
            self.webView.load(URLRequest(url: url))
            self.probeLive()
        }
    }

    // 24/12: the copy inside the app is the fallback of a moment (no network at the first start, the site answering 5xx).
    // It has its own storage and the web version of the build, so while the line is up the live site is asked every
    // minute (one small file, no cache) and the app goes back to it as soon as it answers (autoLive waits while the page
    // is busy). Before, only a change of the network or a return to the foreground brought the live site back.
    private var probing = false
    private func probeLive() {
        guard mode == .local, !forceOffline, !probing else { return }
        probing = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 60) { [weak self] in
            guard let self = self else { return }
            self.probing = false
            guard self.mode == .local else { return }
            guard self.online, let u = URL(string: WebViewController.site.absoluteString + "version.js") else { self.probeLive(); return }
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

    private func showLoadError() {
        if selftest { writeSelftest(["error": "load failed, no local copy"]); return }
        let a = UIAlertController(title: "אין חיבור", message: "לא ניתן לטעון את BN Stream. בדקו את החיבור לאינטרנט.", preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "ניסיון חוזר", style: .default) { [weak self] _ in self?.loadSite() })
        a.addAction(UIAlertAction(title: "סגירה", style: .cancel))
        show(a)
    }

    private var baseURL: URL {
        if mode == .local, LocalServer.shared.port != 0, let u = URL(string: "http://127.0.0.1:\(LocalServer.shared.port)/") { return u }
        return WebViewController.site
    }

    private func isApp(_ url: URL?) -> Bool {
        guard let u = url, let host = u.host else { return false }
        if u.scheme == "https" && host == WebViewController.site.host && u.path.hasPrefix("/TeleNova/") { return true }
        if u.scheme == "http" && host == "127.0.0.1" && LocalServer.shared.port != 0 && u.port == Int(LocalServer.shared.port) { return true }
        return false
    }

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

    func cameToForeground() {
        guard isViewLoaded else { return }
        scheduleDevice()                                 // V10: a keyboard, CarPlay or a screen may have come or gone
        if mode == .local {                              // the listening socket does not survive a suspended app
            LocalServer.shared.start { [weak self] port in
                guard let self = self, self.mode == .local else { return }
                if let p = port, self.webView.url?.port != Int(p) {
                    if self.online && !self.forceOffline { self.loadSite() } else { self.goLocal() }   // the page is dead anyway
                } else { self.autoLive() }
            }
        } else if webView.url == nil && !webView.isLoading {
            loadSite()
        } else { wakePage() }
    }

    // ------------------------------------------------------------------ links from outside (QR, clipboard, telenova://)
    @discardableResult
    func handleIncoming(_ text: String) -> Bool {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty, t.count < 4000 else { return false }
        if let r = t.range(of: "pair=\\d{3,12}\\.[0-9a-fA-F]{32}", options: .regularExpression) {
            go(hash: "#" + String(t[r]), reload: true)           // the page reads #pair= when it starts
            return true
        }
        if t.range(of: "^\\d{3,12}[.\\s:]+[0-9a-fA-F]{32}$", options: .regularExpression) != nil {
            let p = t.components(separatedBy: CharacterSet(charactersIn: ". :\t")).filter { !$0.isEmpty }
            if p.count == 2 { go(hash: "#pair=" + p[0] + "." + p[1], reload: true); return true }
        }
        if let r = t.range(of: "^(https?://)?(t|telegram)\\.me/\\S+$", options: [.regularExpression, .caseInsensitive]) {
            var link = String(t[r])
            if !link.lowercased().hasPrefix("http") { link = "https://" + link }
            if link.lowercased().hasPrefix("http://") { link = "https://" + String(link.dropFirst(7)) }
            go(hash: "#/telegram/link=" + link, reload: false)
            return true
        }
        if t.range(of: "^tg://login\\?token=[A-Za-z0-9_-]+$", options: .regularExpression) != nil, let u = URL(string: t) {
            UIApplication.shared.open(u, options: [:], completionHandler: nil)   // a Telegram sign-in code: Telegram confirms it
            return true
        }
        // "move the whole setup to another device" (web 5.2.1): bnstream://setup/<payload> from the page's
        // "Open in the BN Stream app" button, or the https link itself (scanned / pasted): .../web/#setup=<payload>
        if let r = t.range(of: "^bnstream://setup/[A-Za-z0-9_-]+$", options: [.regularExpression, .caseInsensitive]) {
            let payload = String(t[r]).components(separatedBy: "/").last ?? ""
            go(hash: "#setup=" + payload, reload: true)
            return true
        }
        if let r = t.range(of: "#setup=[A-Za-z0-9_-]+$", options: .regularExpression) {
            go(hash: String(t[r]), reload: true)
            return true
        }
        if t.lowercased().hasPrefix("telenova:") || t.lowercased().hasPrefix("bnstream:") {
            let frag = URLComponents(string: t)?.fragment ?? ""
            go(hash: frag.isEmpty ? "#/" : "#" + frag, reload: false)
            return true
        }
        if let u = URL(string: t), isApp(u), u.scheme == "https" {
            mode = .live
            webView.load(URLRequest(url: u))
            return true
        }
        return false
    }

    private func go(hash: String, reload: Bool) {
        guard isViewLoaded else { pendingLink = hash; return }
        // 11.7.0: a link that comes while the page is still loading (a cold start from a telenova:// link or a scanned
        // code) waits for didFinish: the script ran in the empty document still on screen, and its reload cancelled the load
        if webView.isLoading { pendingLink = hash; return }
        if isApp(webView.url), let d = try? JSONEncoder().encode(hash), let q = String(data: d, encoding: .utf8) {
            webView.evaluateJavaScript("location.hash = \(q);" + (reload ? " location.reload();" : ""), completionHandler: nil)
        } else if mode == .local, let u = URL(string: baseURL.absoluteString + hash) {
            webView.load(URLRequest(url: u))
        } else {
            loadSite(hash: hash)
        }
    }

    func quickAction(_ type: String) -> Bool {
        switch type {
        case "files": showFiles()
        case "import": importFiles()
        case "scan": scanPair()
        default: return false
        }
        return true
    }

    // ------------------------------------------------------------------ navigation
    // A link that leaves the page. An app that owns the address gets it (t.me -> Telegram, YouTube -> its app);
    // any other web page opens in a Safari sheet INSIDE the app, so the page underneath keeps running - a sign-in
    // that waits for an approval on another site (Real-Debrid's device page) is not cut off by leaving the app.
    private func openOutside(_ url: URL) {
        let scheme = (url.scheme ?? "").lowercased()
        guard scheme == "http" || scheme == "https" else {
            UIApplication.shared.open(url, options: [:], completionHandler: nil)
            return
        }
        if selftest { return }
        UIApplication.shared.open(url, options: [.universalLinksOnly: true]) { [weak self] opened in
            guard let self = self, !opened else { return }
            let sheet = SFSafariViewController(url: url)
            sheet.preferredBarTintColor = WebViewController.background
            sheet.preferredControlTintColor = .white
            sheet.dismissButtonStyle = .done
            self.show(sheet)
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { decisionHandler(.cancel); return }
        let scheme = (url.scheme ?? "").lowercased()
        if navigationAction.shouldPerformDownload && (scheme == "blob" || scheme == "data" || isApp(url)) {
            decisionHandler(.download)
            return
        }
        if scheme == "about" || scheme == "blob" || scheme == "data" { decisionHandler(.allow); return }
        if scheme != "http" && scheme != "https" {                   // tg:, mailto:, itms-apps: ...
            openOutside(url)
            decisionHandler(.cancel)
            return
        }
        guard let frame = navigationAction.targetFrame else {        // target=_blank / window.open: the system browser
            openOutside(url)                                         // (t.me links open the Telegram app)
            decisionHandler(.cancel)
            return
        }
        if frame.isMainFrame && !isApp(url) {
            openOutside(url)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if navigationResponse.isForMainFrame, mode == .live, !forceOffline,
           let http = navigationResponse.response as? HTTPURLResponse, http.statusCode >= 500 {
            decisionHandler(.cancel)
            goLocal()
            return
        }
        decisionHandler(navigationResponse.canShowMIMEType ? .allow : .download)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    private func ignorable(_ error: Error) -> Bool {
        let e = error as NSError
        return (e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled) || (e.domain == "WebKitErrorDomain" && e.code == 102)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if ignorable(error) { return }
        if mode == .live { goLocal() } else { updateMenuButton(pageFailed: true); showLoadError() }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if mode == .live && webView.url?.scheme == "https" { offlineBar.isHidden = true; view.setNeedsLayout() }
        if let h = pendingLink { pendingLink = nil; go(hash: h, reload: h.hasPrefix("#pair=") || h.hasPrefix("#setup=")) }
        if selftest && !selftestDone { selftestDone = true; if playtest { runPlaytest() } else if tour { runTour() } else { runSelftest() } }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        closeNativePlayer()
        setPlaying(false)
        setPageFill(false)
        webView.reload()
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        closeNativePlayer()                              // 11.4.0: a new document cannot drive the app's own player
        heartRate.stop()                                 // 11.18.0: ... nor hear the sensor
        if playing { setPlaying(false) }
        setPageFill(false)                               // 24/12: a new document has no full-screen player
        pushDevice(force: true)                          // the new document has the profile of its document start
    }

    // 24/12: the page's player fills the screen (iPhone, instead of the system player that showed no page subtitles):
    // no status bar, no strip above the page, no floating button; a landscape film turns the iPhone sideways
    private func setPageFill(_ on: Bool) {
        guard on != pageFill else { return }
        pageFill = on
        menuButton.alpha = on ? 0 : 0.7
        menuButton.isUserInteractionEnabled = !on
        webView.scrollView.refreshControl?.isEnabled = !on && !playing && !keyboardUp
        setNeedsStatusBarAppearanceUpdate()
        view.setNeedsLayout()
        updateOrientationLock()
    }

    // 6.5: while a video plays the screen stays awake, the home indicator hides and pull-to-refresh is off
    private func setPlaying(_ on: Bool) {
        playing = on
        UIApplication.shared.isIdleTimerDisabled = on
        webView.scrollView.refreshControl?.isEnabled = !on && !keyboardUp && !pageFill
        setNeedsUpdateOfHomeIndicatorAutoHidden()
        if !on { videoW = 0; videoH = 0 }
        updateOrientationLock()
    }

    // ------------------------------------------------------------------ page dialogs and new windows
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let u = navigationAction.request.url, u.scheme == "http" || u.scheme == "https" { openOutside(u) }
        return nil
    }

    private var top: UIViewController {
        var t: UIViewController = self
        while let p = t.presentedViewController, !p.isBeingDismissed { t = p }
        return t
    }

    // a page dialog whose answer is never given crashes the web view, so it is shown only when it really can be
    private var canPresentNow: Bool {
        let t = top
        return t.viewIfLoaded?.window != nil && t.presentedViewController == nil && !t.isBeingPresented && !t.isBeingDismissed
    }

    private func show(_ c: UIViewController) {
        if let pop = c.popoverPresentationController, pop.sourceView == nil {
            pop.sourceView = menuButton.isHidden ? view : menuButton
            pop.sourceRect = menuButton.isHidden ? CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1) : menuButton.bounds
        }
        top.present(c, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        if selftest || !canPresentNow { completionHandler(); return }
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "אישור", style: .default) { _ in completionHandler() })
        show(a)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        if selftest { completionHandler(true); return }
        if !canPresentNow { completionHandler(false); return }
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "ביטול", style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "אישור", style: .default) { _ in completionHandler(true) })
        show(a)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        if selftest { completionHandler(defaultText); return }
        if !canPresentNow { completionHandler(nil); return }
        let a = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        a.addTextField { $0.text = defaultText }
        a.addAction(UIAlertAction(title: "ביטול", style: .cancel) { _ in completionHandler(nil) })
        a.addAction(UIAlertAction(title: "אישור", style: .default) { [weak a] _ in completionHandler(a?.textFields?.first?.text ?? "") })
        show(a)
    }

    // ------------------------------------------------------------------ files: exports from the page
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        let origin = message.frameInfo.securityOrigin
        let trusted = message.frameInfo.isMainFrame &&
            ((origin.protocol == "https" && origin.host == WebViewController.site.host) ||
             (origin.protocol == "http" && origin.host == "127.0.0.1"))
        if message.name == "tnRemote" {
            if trusted { RemoteHost.shared.fromPage(message.body, reply: replyHandler) } else { replyHandler(nil, "refused") }
            return
        }
        guard trusted, let body = message.body as? [String: Any], let op = body["op"] as? String else {
            replyHandler(nil, "refused")
            return
        }
        switch op {
        case "begin":
            let id = UUID().uuidString
            let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("save-" + id)
            FileManager.default.createFile(atPath: tmp.path, contents: nil)
            guard let h = try? FileHandle(forWritingTo: tmp) else { replyHandler(nil, "cannot write"); saveFailed(); return }
            saves[id] = Save(handle: h, tmp: tmp, name: (body["name"] as? String) ?? "file")
            replyHandler(["id": id], nil)
        case "chunk":
            guard let id = body["id"] as? String, let s = saves[id], let b64 = body["data"] as? String,
                  let data = Data(base64Encoded: b64) else { replyHandler(nil, "bad chunk"); return }
            // 11.5.2: the old write(_:) raises an Objective-C exception on a full disk and ends the app
            do { try s.handle.write(contentsOf: data) } catch { replyHandler(nil, "cannot write"); return }
            replyHandler(true, nil)
        case "end", "abort":
            guard let id = body["id"] as? String, let s = saves.removeValue(forKey: id) else { replyHandler(nil, "unknown"); return }
            try? s.handle.close()
            // 11.7.0: the page sends "abort" only after a failure, and its link click swallows the error: say so here
            if op == "abort" { try? FileManager.default.removeItem(at: s.tmp); replyHandler(true, nil); saveFailed(); return }
            let dst = FileStore.destination(for: s.name)
            do {
                try FileManager.default.moveItem(at: s.tmp, to: dst)
                replyHandler(["ok": true, "path": FileStore.shortPath(dst)] as [String: Any], nil)
                saved(dst)
            } catch {
                try? FileManager.default.removeItem(at: s.tmp)
                replyHandler(nil, "cannot save")
                saveFailed()                                  // 11.7.0
            }
        case "dataurl":
            guard let url = body["url"] as? String, let comma = url.firstIndex(of: ",") else { replyHandler(nil, "bad"); return }
            let head = url[..<comma].lowercased(), payload = String(url[url.index(after: comma)...])
            let data = head.hasSuffix(";base64") ? Data(base64Encoded: payload) : (payload.removingPercentEncoding ?? payload).data(using: .utf8)
            let dst = FileStore.destination(for: (body["name"] as? String) ?? "file")
            guard let d = data, (try? d.write(to: dst)) != nil else { replyHandler(nil, "cannot save"); saveFailed(); return }   // 11.7.0: alert
            replyHandler(["ok": true, "path": FileStore.shortPath(dst)] as [String: Any], nil)
            saved(dst)
        case "relay": HelperRelay.shared.handle(body) { replyHandler($0, nil) }
        case "xfetch": AddonFetch.shared.run((body["o"] as? [String: Any]) ?? [:]) { replyHandler($0, nil) }      // web/addons.js, web/nuvio.js
        case "adecode":                                  // 11.5.0: AC-3 / E-AC-3 -> PCM for the AI reader (AudioDecode.swift)
            let o = (body["o"] as? [String: Any]) ?? [:]
            DispatchQueue.global(qos: .userInitiated).async {
                let r = AudioDecode.decode(o)
                DispatchQueue.main.async { replyHandler(r, nil) }
            }
        case "tgqr":
            let text = (body["url"] as? String) ?? ""
            let ok = text.range(of: "^tg://login\\?token=[A-Za-z0-9_-]+$", options: .regularExpression) != nil
            tgLogin = ok ? URL(string: text) : nil
            updateTgButton()
            replyHandler(true, nil)
        case "gauth":
            guard let s = body["url"] as? String, let u = URL(string: s), u.host == "accounts.google.com" else {
                replyHandler(nil, "bad"); return
            }
            googleSignIn(u) { replyHandler(true, nil) }
        case "clipRead": replyHandler(UIPasteboard.general.string ?? "", nil)
        case "clipWrite": UIPasteboard.general.string = (body["text"] as? String) ?? ""; replyHandler(true, nil)
        case "update": checkAppUpdate { replyHandler($0, nil) }
        case "play":
            videoW = (body["w"] as? NSNumber)?.intValue ?? 0
            videoH = (body["h"] as? NSNumber)?.intValue ?? 0
            setPlaying((body["on"] as? Bool) ?? false); replyHandler(true, nil)
        case "device":                                   // V10: the current profile (also pushed on every change)
            let text = currentProfile().jsonText()
            replyHandler((try? JSONSerialization.jsonObject(with: Data(text.utf8))) ?? NSNull(), nil)
        case "files": showFiles(); replyHandler(true, nil)
        case "import": importFiles(); replyHandler(true, nil)
        // 12.0 (web/appkit.js, Resources/bridge.js): the menu's row, share, a light tap, reminders, titles behind the icon
        case "menu": menuSheet(); replyHandler(true, nil)
        case "menuRow":
            UserDefaults.standard.set(true, forKey: "menuRow")
            updateMenuButton()
            replyHandler(true, nil)
        case "share": replyHandler(sharePage((body["title"] as? String) ?? "", (body["url"] as? String) ?? ""), nil)
        case "haptic":
            if (body["kind"] as? String) == "press" { press.impactOccurred() } else { tick.selectionChanged() }
            replyHandler(true, nil)
        case "remState": Reminders.state { replyHandler($0, nil) }
        case "remAsk": Reminders.ask { replyHandler($0, nil) }
        case "remSet": Reminders.set((body["list"] as? [[String: Any]]) ?? []); replyHandler(true, nil)
        case "shelfSet": Reminders.shortcuts((body["list"] as? [[String: Any]]) ?? []); replyHandler(true, nil)
        case "scan": scanPair(); replyHandler(true, nil)
        case "scanQr": scanQr { replyHandler($0 ?? NSNull(), nil) }
        case "hrStart":                                  // 11.18.0: the sleep watch's sensor (HeartRate.swift)
            if selftest || !canPresentNow { replyHandler(nil, "busy"); return }
            heartRate.start { replyHandler($0, $0 == nil ? ($1 ?? "hr") : nil) }
        case "hrStop": heartRate.stop(); replyHandler(true, nil)
        case "vpn": replyHandler(VpnCheck.on, nil)       // 11.18.0: torrents "only through a VPN" (web/p2p.js)
        case "mediaPlay": let e = MediaRangeRelay.shared.register(body); replyHandler(e == nil ? true : nil, e)
        case "mediaRange": MediaRangeRelay.shared.range(body) { replyHandler($0, nil) }
        case "official": replyHandler(openOfficial(body), nil)
        case "officialClose": official?.finish("close"); replyHandler(true, nil)
        // 11.2.x: the app's own player (NativePlayer.swift, MobileVLCKit): window.TeleNovaNative.player in bridge.js
        case "npCaps": replyHandler(NativePlayerHub.caps, nil)
        case "npOpen": npOpen(body) { replyHandler($0, nil) }
        case "npCmd":
            let id = (body["id"] as? NSNumber)?.intValue ?? -1
            let name = (body["name"] as? String) ?? ""
            if let p = nplayer, p.id == id {
                p.command(name, body["value"])
                if name == "close" { nplayer = nil; setPlaying(false); pageUnder(false) }
            }
            replyHandler(true, nil)
        // 24/12: the page's player fills the screen (bridge.js watches .pl-root.pl-fill)
        case "fill": setPageFill((body["on"] as? Bool) ?? false); replyHandler(true, nil)
        // 24/12: voice search (web/device.js TeleNovaNative.voice): the words heard, or null
        case "voice":
            if selftest || !canPresentNow { replyHandler(NSNull(), nil); return }
            VoiceSearch.shared.listen(lang: (body["lang"] as? String) ?? "he", from: self) { replyHandler($0 ?? NSNull(), nil) }
        default: replyHandler(nil, "unknown op")
        }
    }

    // 6.7: the official player of a paid service, inside the app (OfficialPlayer.swift). Answers true when it opened.
    private weak var official: OfficialPlayerController?

    private func openOfficial(_ body: [String: Any]) -> Bool {
        // 11.5: the viewer's Home Assistant (service "ha", web/ha.js) may be http on a home / Tailscale address
        let isHome = (body["service"] as? String) == "ha"
        guard let s = body["url"] as? String, let u = URL(string: s), let h = u.host?.lowercased(),
              u.scheme == "https" || (isHome && u.scheme == "http" && HelperRelay.homeHost(h)) else { return false }
        let hosts = (body["hosts"] as? [String]) ?? []
        let o = OfficialPlayerController(url: u, service: (body["service"] as? String) ?? "",
                                         title: (body["title"] as? String) ?? "", hosts: hosts)
        o.onClose = { [weak self] why in
            guard let self = self else { return }
            self.setPlaying(false)
            let js = "try{window.dispatchEvent(new CustomEvent('tn-official',{detail:{closed:true,to:'\(why)'}}))}catch(e){}"
            self.webView.evaluateJavaScript(js, completionHandler: nil)
        }
        let show = { [weak self] in
            guard let self = self else { return }
            self.official = o
            self.setPlaying(true)                       // screen stays on while the service plays
            self.present(o, animated: true)
        }
        if let old = official {                         // a new channel replaces the open one
            old.onClose = nil
            old.finish("replace", then: show)
        } else if let p = presentedViewController {
            p.dismiss(animated: false, completion: show)
        } else { show() }
        return true
    }

    // ------------------------------------------------------------------ 11.2.x: the app's own player
    private var nplayer: NativePlayerView?
    private var npSeq = 0

    private func closeNativePlayer() {
        guard let p = nplayer else { return }
        nplayer = nil
        p.finish()
        pageUnder(false)
    }

    /// 12.0: the picture lies UNDER the page while it plays: the web view is see-through then (html.nplay does the same to
    /// the page itself), so the page's one player - its buttons, subtitles, popups and gestures - is on every film
    private func pageUnder(_ on: Bool) {
        let c: UIColor = on ? .clear : WebViewController.background
        webView.backgroundColor = c
        webView.scrollView.backgroundColor = c
        if #available(iOS 15.0, *) { webView.underPageBackgroundColor = on ? .clear : nil }
        view.backgroundColor = on ? .black : WebViewController.background
        statusShade.backgroundColor = on ? .black : WebViewController.background
        updateOrientationLock()
    }

    // {url, at, live, mime, headers, title, langs, paused, tg} -> {id} | {error}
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
            guard let self = self else { got(nil); return }          // never leave the proxy waiting
            self.tgRead(key, start, end, got)
        }
        let go: (URL, [String]) -> Void = { [weak self] url, opts in
            guard let self = self else { done(["error": "busy"]); return }
            if let old = self.nplayer { self.nplayer = nil; old.finish() }
            let p = NativePlayerView(frame: self.webView.frame, id: id, url: url, at: at, live: live, paused: paused, title: title, options: opts)
            p.emit = { [weak self] d in self?.npEmit(d) }
            p.onPageKey = { [weak self] k in self?.pageMediaKey(k) }      // 23/12: AirPods / car / lock screen next, previous, stop
            self.view.insertSubview(p, belowSubview: self.webView)
            self.nplayer = p
            self.videoW = 0; self.videoH = 0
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
        // 24/12: the film's size decides the orientation rule (a portrait video stays upright)
        if (d["ev"] as? String) == "ready", let w = (d["w"] as? NSNumber)?.intValue, let h = (d["h"] as? NSNumber)?.intValue,
           w > 0, h > 0, w != videoW || h != videoH {
            videoW = w; videoH = h
            updateOrientationLock()
        }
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

    private func saved(_ url: URL) {
        if selftest { return }
        let a = UIAlertController(title: "הקובץ נשמר",
                                  message: "קבצים › BN Stream › " + FileStore.shortPath(url).replacingOccurrences(of: "/", with: " › "),
                                  preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "שיתוף / שמירה במקום אחר", style: .default) { [weak self] _ in self?.share([url]) })
        a.addAction(UIAlertAction(title: "אישור", style: .cancel))
        show(a)
    }

    // 11.7.0: a save that failed (full disk, unreadable file) was silent - the page's download click ignores the answer
    private func saveFailed() {
        if selftest { return }
        let a = UIAlertController(title: "השמירה נכשלה", message: "לא ניתן היה לשמור את הקובץ. בדקו שיש מקום פנוי במכשיר ונסו שוב.",
                                  preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "אישור", style: .cancel))
        show(a)
    }

    private func share(_ urls: [URL]) {
        show(UIActivityViewController(activityItems: urls, applicationActivities: nil))
    }

    // downloads the browser engine starts by itself (a file the page links to on its own site)
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
                  completionHandler: @escaping (URL?) -> Void) {
        let dst = FileStore.destination(for: suggestedFilename)
        downloads[ObjectIdentifier(download)] = dst
        completionHandler(dst)
    }

    func downloadDidFinish(_ download: WKDownload) {
        if let u = downloads.removeValue(forKey: ObjectIdentifier(download)) { saved(u) }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let u = downloads.removeValue(forKey: ObjectIdentifier(download)) { try? FileManager.default.removeItem(at: u) }
        if selftest { return }
        let a = UIAlertController(title: "ההורדה נכשלה", message: error.localizedDescription, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "אישור", style: .cancel))
        show(a)
    }

    // ------------------------------------------------------------------ files: the app's own browser
    func showFiles() {
        pick = .browse
        let p = UIDocumentPickerViewController(forOpeningContentTypes: [UTType.item], asCopy: false)
        p.directoryURL = FileStore.docs
        p.allowsMultipleSelection = true
        p.delegate = self
        show(p)
    }

    func importFiles() {
        pick = .importing
        let p = UIDocumentPickerViewController(forOpeningContentTypes: [UTType.item], asCopy: true)
        p.allowsMultipleSelection = true
        p.delegate = self
        show(p)
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        if urls.isEmpty { return }
        if pick == .importing { filesImported(FileStore.importFiles(urls)) } else { share(urls) }
    }

    func filesImported(_ urls: [URL]) {
        guard isViewLoaded, !selftest else { return }
        let a = UIAlertController(
            title: urls.isEmpty ? "הייבוא נכשל" : "יובאו \(urls.count) קבצים",
            message: urls.isEmpty ? "לא ניתן היה להעתיק את הקובץ." :
                "הקבצים נמצאים ב: קבצים › BN Stream › Imports.\nכדי להשתמש בהם (שחזור גיבוי, כתוביות, רשימת ערוצים) בחרו אותם מתוך המסך המתאים באפליקציה.",
            preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "אישור", style: .cancel))
        show(a)
    }

    func scanPair() {
        // V10: no camera (a Mac without one, the simulator): say so instead of an empty scanner (as on Android)
        guard DeviceSignalsReader.hasCamera else { note("אין מצלמה במכשיר הזה. אפשר להדביק את הקישור במקום לסרוק אותו."); return }
        let s = QRScannerController()
        s.onCode = { [weak self] code in
            guard let self = self else { return }
            if !self.handleIncoming(code) { self.note("הקוד שנסרק אינו קישור של BN Stream או של טלגרם.") }
        }
        let nav = UINavigationController(rootViewController: s)
        nav.overrideUserInterfaceStyle = .dark
        show(nav)
    }

    // 7.0.1: the Transfer & Sync tool (web/transfer.js) asks for one QR code; the text goes back as it is, nil = cancelled
    private var qrAnswer: ((String?) -> Void)?
    func scanQr(_ done: @escaping (String?) -> Void) {
        if qrAnswer != nil || !DeviceSignalsReader.hasCamera { done(nil); return }   // one scanner at a time; no camera = cancelled
        if !canPresentNow { done(nil); return }       // 11.5.2: another screen is up: present() would do nothing and the page would wait for ever
        qrAnswer = done
        let s = QRScannerController()
        s.heading = "סריקת קוד"
        s.onCode = { [weak self] code in let d = self?.qrAnswer; self?.qrAnswer = nil; d?(code) }
        s.onCancel = { [weak self] in let d = self?.qrAnswer; self?.qrAnswer = nil; d?(nil) }
        let nav = UINavigationController(rootViewController: s)
        nav.overrideUserInterfaceStyle = .dark
        nav.modalPresentationStyle = .fullScreen        // no swipe-down that would leave the page waiting
        show(nav)
    }

    // 11.18.0: the list of heart-rate sensors; no swipe-down that would leave the page waiting ("cancel" is in the list)
    private var hrSheet: UIViewController?
    private lazy var heartRate = HeartRate(
        js: { [weak self] code in self?.webView.evaluateJavaScript(code, completionHandler: nil) },
        show: { [weak self] list in
            let c = UIHostingController(rootView: HrPickView(list: list))
            c.isModalInPresentation = true
            c.overrideUserInterfaceStyle = .dark
            self?.hrSheet = c
            self?.show(c)
        },
        hide: { [weak self] in self?.hrSheet?.dismiss(animated: true); self?.hrSheet = nil })

    private func pasteLink() {
        if let s = UIPasteboard.general.string, handleIncoming(s) { return }
        note("בלוח אין קישור צימוד של BN Stream או קישור t.me.")
    }

    private func note(_ text: String) {
        let a = UIAlertController(title: nil, message: text, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "אישור", style: .cancel))
        show(a)
    }

    // ------------------------------------------------------------------ the small floating menu button
    private func setUpMenuButton() {
        let b = menuButton
        b.setImage(UIImage(systemName: "ellipsis"), for: .normal)
        b.tintColor = .white
        b.backgroundColor = UIColor(white: 0.1, alpha: 0.62)
        b.layer.cornerRadius = 19
        b.layer.borderWidth = 1
        b.layer.borderColor = UIColor(white: 1, alpha: 0.18).cgColor
        b.alpha = 0.7
        b.accessibilityLabel = "תפריט האפליקציה"
        b.showsMenuAsPrimaryAction = true
        // 12.0: made at each opening (the "show the floating button" line has a state), the same list as menuSheet()
        b.menu = UIMenu(title: "BN Stream", children: [UIDeferredMenuElement.uncached { [weak self] done in
            done((self?.menuItems() ?? []).map { i in UIAction(title: i.title, image: UIImage(systemName: i.icon)) { _ in i.run() } })
        }])
        b.addGestureRecognizer(UIPanGestureRecognizer(target: self, action: #selector(dragMenu(_:))))
        view.addSubview(b)
        updateMenuButton()
    }

    private struct MenuItem { let title: String, icon: String, run: () -> Void }

    // the app's own menu, one list for the floating button and for the row "App menu" in the page's settings
    private func menuItems() -> [MenuItem] {
        var items = [
            MenuItem(title: "קבצי האפליקציה", icon: "folder") { [weak self] in self?.showFiles() },
            MenuItem(title: "ייבוא קבצים לאפליקציה", icon: "square.and.arrow.down") { [weak self] in self?.importFiles() }
        ]
        if DeviceSignalsReader.hasCamera {               // V10: the QR item only where a camera exists
            items.append(MenuItem(title: "סריקת קוד צימוד (QR)", icon: "qrcode.viewfinder") { [weak self] in self?.scanPair() })
        }
        items.append(MenuItem(title: "הדבקת קישור (צימוד / t.me)", icon: "doc.on.clipboard") { [weak self] in self?.pasteLink() })
        items.append(MenuItem(title: "רענון", icon: "arrow.clockwise") { [weak self] in
            guard let self = self else { return }
            if self.mode == .local || self.webView.url == nil { self.loadSite() } else { self.webView.reload() }
        })
        let floats = !menuButton.isHidden
        if floats {
            items.append(MenuItem(title: "החזרת הכפתור לפינה התחתונה", icon: "arrow.down.left") { [weak self] in
                UserDefaults.standard.removeObject(forKey: "menuPosX")
                UserDefaults.standard.removeObject(forKey: "menuPosY")
                self?.view.setNeedsLayout()
            })
        }
        items.append(MenuItem(title: floats ? "הסתרת הכפתור הצף" : "הצגת כפתור צף על המסך", icon: floats ? "eye.slash" : "eye") { [weak self] in
            UserDefaults.standard.set(!floats, forKey: "menuFloat")
            self?.updateMenuButton()
        })
        return items
    }

    // 12.0: the page has a row for this menu (Settings > App, web/appkit.js), so nothing floats over it any more unless the
    // viewer asks for the button. It comes back by itself when the page cannot be loaded, and with a page that has no row.
    private func updateMenuButton(pageFailed: Bool = false) {
        let d = UserDefaults.standard
        let off = selftest && ProcessInfo.processInfo.arguments.contains("-noMenuButton")
        menuButton.isHidden = off || (d.bool(forKey: "menuRow") && !d.bool(forKey: "menuFloat") && !pageFailed)
    }

    private func menuSheet() {
        guard canPresentNow else { return }
        let a = UIAlertController(title: nil, message: nil, preferredStyle: .actionSheet)
        for i in menuItems() { a.addAction(UIAlertAction(title: i.title, style: .default) { _ in i.run() }) }
        a.addAction(UIAlertAction(title: "ביטול", style: .cancel))
        show(a)
    }

    // 12.0: the share sheet with a title's address (only our own site's pages)
    private func sharePage(_ title: String, _ address: String) -> Bool {
        guard canPresentNow, address.hasPrefix("https://bennymat93.github.io/TeleNova/web/#/title/"), let u = URL(string: address) else { return false }
        show(UIActivityViewController(activityItems: title.isEmpty ? [u] : [title, u], applicationActivities: nil))
        return true
    }

    private let tick = UISelectionFeedbackGenerator()
    private let press = UIImpactFeedbackGenerator(style: .medium)

    // a page of the app opened from outside the web view: a reminder that was tapped, a title behind the app's icon
    func open(page hash: String) {
        guard Reminders.okHash(hash) else { return }
        go(hash: hash, reload: false)
    }

    // Where the button may sit. Its home is the bottom corner, inside the strip under the page's tab bar (beside the
    // home indicator), where the page draws nothing - so it never covers content. It can be dragged anywhere.
    private let menuSize: CGFloat = 32                    // drawn size; WideButton answers a 44 pt touch
    private func menuBounds() -> (minX: CGFloat, maxX: CGFloat, minY: CGFloat, maxY: CGFloat) {
        let safe = view.safeAreaInsets, size = menuSize
        let minX = safe.left + 8, maxX = max(minX + 1, view.bounds.width - safe.right - size - 8)
        let minY = safe.top + 6
        // with a home indicator (bottom inset of 20 or more) the button goes into that strip; else just above the edge
        let bottomGap: CGFloat = safe.bottom >= 20 ? max(1, (safe.bottom - size) / 2) : 6
        let maxY = max(minY + 1, view.bounds.height - size - bottomGap)
        return (minX, maxX, minY, maxY)
    }

    private func placeMenuButton() {
        let d = UserDefaults.standard, r = menuBounds()
        // "menuPosX/Y" (not the keys of builds 1-5, whose default was the middle of the side edge)
        let fx = d.object(forKey: "menuPosX") as? Double ?? 0.0, fy = d.object(forKey: "menuPosY") as? Double ?? 1.0
        menuButton.frame = CGRect(x: r.minX + CGFloat(fx) * (r.maxX - r.minX), y: r.minY + CGFloat(fy) * (r.maxY - r.minY),
                                  width: menuSize, height: menuSize)
        menuButton.layer.cornerRadius = menuSize / 2
    }

    @objc private func dragMenu(_ g: UIPanGestureRecognizer) {
        let r = menuBounds()
        let t = g.translation(in: view)
        g.setTranslation(.zero, in: view)
        var f = menuButton.frame
        f.origin.x = min(max(f.origin.x + t.x, r.minX), r.maxX)
        f.origin.y = min(max(f.origin.y + t.y, r.minY), r.maxY)
        menuButton.frame = f
        if g.state == .ended || g.state == .cancelled {
            let fx = f.midX < view.bounds.midX ? 0.0 : 1.0               // rests on the nearer side edge
            UserDefaults.standard.set(fx, forKey: "menuPosX")
            UserDefaults.standard.set(Double((f.origin.y - r.minY) / (r.maxY - r.minY)), forKey: "menuPosY")
            UIView.animate(withDuration: 0.2) { self.placeMenuButton() }
        }
    }

    // ------------------------------------------------------------------ "Update everything": a newer app release?
    // The newest IPA is a GitHub release "ios-<version>"; when it is newer than this app, the viewer is offered it.
    // 6.5: the page gets the answer too - a JSON text {"newer": bool, "version": "x.y.z" | null} or {"error": "..."}
    // (the same shape as the Android app)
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
            let tags = list.compactMap { $0["tag_name"] as? String }.filter { $0.hasPrefix("ios-") }.map { String($0.dropFirst(4)) }
            func parts(_ v: String) -> [Int] { v.split(separator: ".").map { Int($0.filter(\.isNumber)) ?? 0 } }
            func newer(_ a: String, _ b: String) -> Bool {
                let x = parts(a), y = parts(b)
                for i in 0..<max(x.count, y.count) { let p = i < x.count ? x[i] : 0, q = i < y.count ? y[i] : 0; if p != q { return p > q } }
                return false
            }
            guard let best = tags.max(by: { newer($1, $0) }), newer(best, mine) else { answer(["newer": false, "version": NSNull()]); return }
            answer(["newer": true, "version": best])
            DispatchQueue.main.async {
                guard let self = self, !self.selftest else { return }
                let a = UIAlertController(title: "גרסה חדשה של האפליקציה: \(best)",
                                          message: "מותקנת \(mine). אפשר להוריד את קובץ ה-IPA החדש ולהתקין אותו מעל הקיים (הנתונים נשמרים).",
                                          preferredStyle: .alert)
                a.addAction(UIAlertAction(title: "להורדה", style: .default) { _ in
                    if let u = URL(string: "https://github.com/bennymat93/TeleNova/releases/tag/ios-\(best)") { UIApplication.shared.open(u) }
                })
                a.addAction(UIAlertAction(title: "אחר כך", style: .cancel))
                self.show(a)
            }
        }.resume()
    }

    // ------------------------------------------------------------------ Google sign-in (Drive)
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        view.window ?? ASPresentationAnchor()
    }

    // Google's own page in the system sign-in sheet (shares the Safari sign-in, so the account is usually one tap).
    // The answer comes back as telenova://gdrive#access_token=...&state=tnapp-...; it is handed to the page as the
    // message the pop-up of web/gdrive.js would have sent. The token goes nowhere else and is not kept here.
    private func googleSignIn(_ url: URL, done: @escaping () -> Void) {
        authSession?.cancel()
        let s = ASWebAuthenticationSession(url: url, callbackURLScheme: "telenova") { [weak self] cb, err in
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
                } else if err != nil {
                    msg["error"] = "access_denied"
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

    // ------------------------------------------------------------------ Telegram sign-in on this device, keyboard
    private func setUpTgButton() {
        let b = tgButton
        b.setTitle("אישור ההתחברות באפליקציית טלגרם", for: .normal)
        b.setImage(UIImage(systemName: "paperplane.fill"), for: .normal)
        b.titleLabel?.font = .systemFont(ofSize: 16, weight: .semibold)
        b.titleLabel?.adjustsFontSizeToFitWidth = true
        b.titleLabel?.minimumScaleFactor = 0.7
        b.tintColor = .white
        b.setTitleColor(.white, for: .normal)
        b.backgroundColor = UIColor(red: 0.16, green: 0.58, blue: 0.87, alpha: 1)
        b.layer.cornerRadius = 14
        b.imageEdgeInsets = UIEdgeInsets(top: 0, left: -6, bottom: 0, right: 6)
        b.isHidden = true
        b.addTarget(self, action: #selector(confirmInTelegram), for: .touchUpInside)
        view.addSubview(b)
    }

    // shown only while the page shows a sign-in QR and the Telegram app is installed
    private func updateTgButton() {
        let installed = URL(string: "tg://").map { UIApplication.shared.canOpenURL($0) } ?? false
        tgButton.isHidden = !(tgLogin != nil && !keyboardUp && installed)
    }

    @objc private func confirmInTelegram() {
        guard let u = tgLogin else { return }
        UIApplication.shared.open(u, options: [:], completionHandler: nil)
    }

    // while typing: no floating button over a field, and no accidental pull-to-refresh that would wipe a half-typed code
    @objc private func keyboardChanged(_ n: Notification) {
        keyboardUp = n.name == UIResponder.keyboardWillShowNotification
        menuButton.alpha = keyboardUp ? 0 : 0.7
        menuButton.isUserInteractionEnabled = !keyboardUp
        webView.scrollView.refreshControl?.isEnabled = !keyboardUp && !playing && !pageFill
        webView.scrollView.alwaysBounceVertical = !keyboardUp
        updateTgButton()
        // iOS pushes the page up to show a field above the keyboard and does not always put it back: the page's
        // header (back button, title) then stays under the status bar. Put the page back inside its limits.
        if !keyboardUp {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in self?.settleScroll() }
        }
    }

    private func settleScroll() {
        let sv = webView.scrollView
        let maxY = max(0, sv.contentSize.height - sv.bounds.height)
        let y = min(max(sv.contentOffset.y, 0), maxY)
        if abs(y - sv.contentOffset.y) > 0.5 { sv.setContentOffset(CGPoint(x: 0, y: y), animated: true) }
        webView.evaluateJavaScript("window.scrollTo(window.scrollX, Math.min(window.scrollY, Math.max(0, (document.scrollingElement||document.documentElement).scrollHeight - innerHeight)))", completionHandler: nil)
    }

    private func setUpOfflineBar() {
        let b = offlineBar
        b.setTitle("אין חיבור: מוצג העותק המובנה באפליקציה. הקישו לניסיון חוזר", for: .normal)
        b.titleLabel?.font = .systemFont(ofSize: 13, weight: .medium)
        b.titleLabel?.adjustsFontSizeToFitWidth = true
        b.titleLabel?.minimumScaleFactor = 0.6
        b.setTitleColor(.white, for: .normal)
        b.backgroundColor = UIColor(red: 0.55, green: 0.25, blue: 0.05, alpha: 0.96)
        b.isHidden = true
        b.addTarget(self, action: #selector(retryLive), for: .touchUpInside)
        view.addSubview(b)
    }

    @objc private func retryLive() {
        if !forceOffline { loadSite() }
    }

    // ------------------------------------------------------------------ self-test (simulator run in the workflow)
    // Launched with "-selftest": waits for the page, asks it what works, tries one export, and writes the answers to
    // Documents/selftest-<mode>.json, which the workflow reads from the simulator's app container.
    private func runSelftest() {
        let js = """
        const out = {href: location.href, ua: navigator.userAgent, w: innerWidth, h: innerHeight, title: document.title};
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        for (let i = 0; i < 40 && !self.TN; i++) await wait(250);
        await wait(3000);
        out.tn = !!self.TN; out.ver = self.WEB_VERSION || ''; out.shell = document.documentElement.dataset.shell || '';
        out.input = document.documentElement.dataset.input || '';
        out.standalone = navigator.standalone === true; out.native = !!window.TeleNovaNative;
        out.device = (window.TeleNovaNative && window.TeleNovaNative.device) || null;
        out.secure = self.isSecureContext === true; out.swApi = 'serviceWorker' in navigator;
        out.fullscreenApi = !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
        out.mse = !!(self.MediaSource || self.ManagedMediaSource); out.hls = !!self.Hls;
        out.oldBrowserPanel = !!(document.getElementById('oldbrowser') && !document.getElementById('oldbrowser').hidden);
        out.text = (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 160);
        if (out.swApi) {
          try {
            const reg = await Promise.race([navigator.serviceWorker.ready, wait(20000).then(() => null)]);
            out.swReady = !!reg; out.swState = reg && reg.active ? reg.active.state : '';
            for (let i = 0; i < 20 && !navigator.serviceWorker.controller; i++) await wait(250);
            out.swControls = !!navigator.serviceWorker.controller;
            const r = await fetch('tgstream/selftest_key_0001', {headers: {Range: 'bytes=0-1'}});
            out.tgstreamStatus = r.status;
            out.cacheNames = await caches.keys();
          } catch (e) { out.swError = String(e); }
        }
        try {
          out.idb = await new Promise((res, rej) => {
            const q = indexedDB.open('tn_selftest', 1);
            q.onupgradeneeded = () => q.result.createObjectStore('s');
            q.onsuccess = () => { q.result.close(); res(true); };
            q.onerror = () => rej(q.error);
          });
        } catch (e) { out.idbError = String(e); }
        try { localStorage.setItem('tn_selftest', '1'); out.ls = localStorage.getItem('tn_selftest') === '1'; } catch (e) { out.lsError = String(e); }
        try {
          const H = 'https://helper.telenova.invalid';
          out.helperSetting = self.TN && self.TN.settings ? self.TN.settings.helper() : '';
          out.helperPing = await (await fetch(H + '/ping')).json();
          const rt = await fetch(H + '/p', {headers: {'X-TN-Target': 'https://api.real-debrid.com/rest/1.0/time'}});
          out.helperRelay = {status: rt.status, text: (await rt.text()).slice(0, 40)};
          const rf = await fetch(H + '/p', {headers: {'X-TN-Target': 'https://example.com/'}});
          out.helperRefused = {status: rf.status, body: await rf.json()};
          const ry = await fetch(H + '/p', {headers: {'X-TN-Target': 'https://www.youtube.com/watch'}});
          out.helperPathRule = ry.status;
          if (self.TN && self.TN.loadScript) {
            await self.TN.loadScript('helper.js');
            out.tnHelperHas = self.TNHelper.has();
            const rh = await self.TNHelper.fetch('https://api.real-debrid.com/rest/1.0/time');
            out.tnHelperFetch = rh.status;
          }
          const rd = await fetch(H + '/p', {headers: {'X-TN-Target': 'https://api.real-debrid.com/oauth/v2/device/code?client_id=X245A4XAIBGVM&new_credentials=yes'}});
          const rj = await rd.json().catch(() => ({}));
          out.rdDeviceCode = {status: rd.status, hasDeviceCode: !!rj.device_code, hasUserCode: !!rj.user_code};
        } catch (e) { out.helperError = String(e); }
        // (the Telegram phone sign-in test passed in 2.6.1 - code step in ~4 s - and was removed: repeated codes
        //  requested from CI could make Telegram slow down the owner's API id)
        // one real playback: Apple's public HLS test stream in a <video> of the page (native HLS of WebKit)
        try {
          const v = document.createElement('video');
          v.muted = true; v.playsInline = true; v.setAttribute('playsinline', '');
          v.src = 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8';
          document.body.appendChild(v);
          await v.play().catch((e) => { out.playError = String(e); });
          for (let i = 0; i < 40 && v.currentTime < 2; i++) await wait(250);
          out.playback = {time: Math.round(v.currentTime * 10) / 10, w: v.videoWidth, h: v.videoHeight, err: v.error ? v.error.code : 0};
          v.pause(); v.remove();
        } catch (e) { out.playError = String(e); }
        try {
          out.bnNative = !!(window.BNNative && BNNative.fullUpdate && BNNative.clipRead && BNNative.clipWrite);
          await BNNative.clipWrite('bn-clip-test-61');
          out.clipRoundTrip = (await navigator.clipboard.readText()) === 'bn-clip-test-61';
          location.hash = '#/hub'; await wait(2500);
          // 24/12: voice search (VoiceSearch.swift): the page shows its microphone where TeleNovaNative.voice exists
          out.voiceApi = typeof window.TeleNovaNative.voice === 'function';
          out.micButton = !!document.getElementById('qvoice');
          const inp = document.querySelector('#view input[type=search], #view input[type=text], .top input');
          if (inp) { inp.focus(); inp.click(); }
          await wait(1200);
          const bar = document.querySelector('.osk_bar');
          out.oskBar = !!(bar && bar.getBoundingClientRect().height > 0);
          if (bar) {
            const bs = bar.querySelectorAll('button');
            bs[0] && bs[0].click(); await wait(600);                       // keyboard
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
            bs[1] && bs[1].click(); await wait(800);                       // paste
            out.oskPasted = inp ? inp.value.indexOf('bn-clip-test-61') >= 0 : false;
          }
        } catch (e) { out.oskError = String(e); }
        // 24/12: the page's full screen on iPhone (.pl-root.pl-fill): the app gives the page the whole screen and back
        try {
          out.fillApi = typeof window.TeleNovaNative.fill === 'function';
          const h0 = innerHeight, d = document.createElement('div');
          d.className = 'pl-root pl-fill'; document.body.appendChild(d);
          await wait(900); const h1 = innerHeight;
          d.remove(); await wait(900);
          out.fill = {before: h0, during: h1, after: innerHeight, grew: h1 > h0, back: innerHeight === h0};
        } catch (e) { out.fillError = String(e); }
        out.tgShims = typeof self.dropPending === 'function' && typeof self.setFlood === 'function';
        try { self.dropPending(); self.setFlood(0); out.tgShimsRun = true; } catch (e) { out.tgShimsRun = String(e); }
        try {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(new Blob(['selftest export ok'], {type: 'application/zip'}));
          a.download = 'selftest-backup.zip';
          a.click();
          const big = new Uint8Array(2 * 1024 * 1024 + 5); big[big.length - 1] = 7;
          const r = await window.TeleNovaNative.save(new Blob([big]), 'selftest-big.srt');
          out.bigSave = r;
          await window.TeleNovaNative.save(new Blob(['first full backup, longer text']), 'BN_Stream_backup.tncfg');
          out.oneBackup = await window.TeleNovaNative.save(new Blob(['second']), 'BN_Stream_backup.tncfg');
          await wait(1500);
        } catch (e) { out.exportError = String(e); }
        return JSON.stringify(out);
        """
        webView.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { [weak self] result in
            var out: [String: Any] = [:]
            switch result {
            case .success(let v):
                if let s = v as? String, let d = s.data(using: .utf8),
                   let o = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] { out = o } else { out["raw"] = "\(v)" }
            case .failure(let e):
                out["jsError"] = "\(e)"
            }
            self?.writeSelftest(out)
        }
    }

    // ------------------------------------------------------------------ layout tour (CI only, "-selftest -tour")
    // Visits every page, measures what is cut off / sticks out / cannot scroll, and saves a picture of the top and
    // of the bottom of each page to Documents/tour/. The workflow uploads that folder.
    private static let tourPages = ["#/", "#/movies", "#/tv", "#/live", "#/radio", "#/telegram", "#/youtube", "#/topics",
        "#/search", "#/searchhist", "#/hub", "#/library", "#/catalog", "#/mine", "#/favs", "#/history", "#/users",
        "#/services", "#/backup", "#/gdrive", "#/status", "#/help", "#/about", "#/settings", "#/settings/accounts",
        "#/tglogin", "#/device", "#/bn", "#/aio", "#/srcedit", "#/info"]

    private static let measureJS = """
    const W = innerWidth, H = innerHeight, out = {hash: location.hash, w: W, h: H};
    const sc = document.scrollingElement || document.documentElement;
    out.pageScrollW = sc.scrollWidth; out.pageScrollH = sc.scrollHeight;
    const name = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\\s+/).slice(0, 3).join('.') : '');
    const txt = (e) => (e.innerText || e.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim().slice(0, 50);
    const inXScroller = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') return true; } return false; };
    const sticks = [], clipped = [];
    for (const e of document.querySelectorAll('body *')) {
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const cs = getComputedStyle(e);
      if (cs.visibility === 'hidden' || cs.position === 'fixed' && r.top > H) continue;
      if ((r.right > W + 1 || r.left < -1) && !inXScroller(e) && sticks.length < 12) sticks.push({el: name(e), l: Math.round(r.left), r: Math.round(r.right), t: txt(e)});
      const ox = cs.overflowX, oy = cs.overflowY;
      const hides = (v) => v === 'hidden' || v === 'clip';
      const meant = cs.textOverflow === 'ellipsis' || cs.webkitLineClamp && cs.webkitLineClamp !== 'none' || e.matches('.sr,.sprite,img,video,canvas,svg,iframe');
      if (!meant && ((hides(oy) && e.scrollHeight > e.clientHeight + 2) || (hides(ox) && e.scrollWidth > e.clientWidth + 2)) && clipped.length < 12) {
        clipped.push({el: name(e), sw: e.scrollWidth, cw: e.clientWidth, sh: e.scrollHeight, ch: e.clientHeight, t: txt(e)});
      }
      if (cs.textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1 && clipped.length < 24) clipped.push({el: name(e), ellipsis: true, t: txt(e)});
    }
    out.sticksOut = sticks; out.clipped = clipped;
    const tabs = document.getElementById('tabs'), tr = tabs && tabs.getBoundingClientRect();
    const tabsTop = tr && tr.height && getComputedStyle(tabs).display !== 'none' ? tr.top : H;
    out.tabsTop = Math.round(tabsTop);
    scrollTo(0, 1e7); await new Promise((r) => setTimeout(r, 400));
    out.scrolledTo = Math.round(scrollY); out.canScroll = scrollY > 0 || sc.scrollHeight <= H + 1;
    const view = document.getElementById('view');
    let last = null;
    if (view) for (const e of view.querySelectorAll('*')) { const r = e.getBoundingClientRect(); if (r.height && (!last || r.bottom > last.b)) last = {b: r.bottom, el: name(e), t: txt(e)}; }
    const tabs2 = tabs && tabs.getBoundingClientRect();
    const top2 = tabs2 && tabs2.height && getComputedStyle(tabs).display !== 'none' ? tabs2.top : innerHeight;
    out.lastBottom = last ? Math.round(last.b) : null; out.lastEl = last;
    out.hiddenUnderTabs = !!(last && last.b > top2 + 1);
    return JSON.stringify(out);
    """

    private func tourDir() -> URL {
        let d = FileStore.docs.appendingPathComponent("tour")
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }

    private func snap(_ name: String, _ done: @escaping () -> Void) {
        let cfg = WKSnapshotConfiguration()
        webView.takeSnapshot(with: cfg) { [weak self] img, _ in
            if let d = img?.pngData(), let self = self { try? d.write(to: self.tourDir().appendingPathComponent(name + ".png")) }
            done()
        }
    }

    private func runTour(_ i: Int = 0, _ results: [[String: Any]] = []) {
        let pages = WebViewController.tourPages
        guard i < pages.count else {
            if let d = try? JSONSerialization.data(withJSONObject: results, options: [.prettyPrinted, .sortedKeys]) {
                try? d.write(to: tourDir().appendingPathComponent("tour.json"))
            }
            try? Data("done".utf8).write(to: tourDir().appendingPathComponent("done.txt"))
            return
        }
        let hash = pages[i]
        let tag = String(format: "%02d", i) + "-" + hash.replacingOccurrences(of: "#/", with: "").replacingOccurrences(of: "/", with: "_")
        let name = tag.hasSuffix("-") ? tag + "home" : tag
        let q = (try? JSONEncoder().encode(hash)).flatMap { String(data: $0, encoding: .utf8) } ?? "\"#/\""
        webView.evaluateJavaScript("scrollTo(0,0); location.hash = \(q);", completionHandler: nil)
        DispatchQueue.main.asyncAfter(deadline: .now() + 3.0) { [weak self] in
            guard let self = self else { return }
            self.snap(name + "-top") {
                self.webView.callAsyncJavaScript(WebViewController.measureJS, arguments: [:], in: nil, in: .page) { r in
                    var o: [String: Any] = ["page": hash]
                    if case .success(let v) = r, let str = v as? String, let d = str.data(using: .utf8),
                       let j = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] { o = j; o["page"] = hash }
                    else if case .failure(let e) = r { o["error"] = "\(e)" }
                    self.snap(name + "-bottom") {
                        self.runTour(i + 1, results + [o])
                    }
                }
            }
        }
    }

    // ------------------------------------------------------------------ play test (CI only, "-selftest -forceOffline -playtest")
    // Opens every file of web/_samples (made by make_samples.sh in the simulator build) in the app's own player and
    // records whether it plays - natively or through the built-in engine (compat.js) - and what the player says.
    private func runPlaytest() {
        let js = """
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        for (let i = 0; i < 40 && !self.TN; i++) await wait(250);
        await wait(2000);
        const names = ['mp4_h264_aac.mp4'];
        const full = {'mkv_hevc10_eac351.mkv': 1, 'mkv_h264_dts51.mkv': 1, 'mkv_hevc_2160p.mkv': 1};
        const P = await TN.provider('player');
        const out = {compatSupported: null, results: []};
        try { const c = await TN.provider('compat'); out.compatSupported = c.supported(); } catch (e) { out.compatError = String(e); }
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
            if (toEnd) { r.full = best >= 7.6; r.wallSec = Math.round((Date.now() - t0) / 100) / 10; r.speed = Math.round(best / ((Date.now() - t0) / 1000) * 100) / 100;
              const cp = document.querySelector('.cp-box, [class*=cp-]'); r.engine = /built-in|המובנה|встро/i.test(seen) ? 'built-in' : 'browser'; }
            const v = document.querySelector('.pl-video');
            r.time = Math.round(best * 10) / 10;
            r.plays = best > 1.5;
            r.w = v ? v.videoWidth : 0; r.err = v && v.error ? v.error.code : 0;
            r.text = seen;
          } catch (e) { r.error = String(e); }
          try { P.close(); } catch (e) { /* closed */ }
          await wait(800);
          out.results.push(r);
        }
        // ---- 12.0.1: the player over the links sheet at every display size (html zoom): it must cover the whole screen
        out.sizes = [];
        for (const z of [0.6, 0.8, 1, 1.2]) {
          const r = {zoom: z};
          try {
            TN.modal('<div style="height:1600px">links</div>', {label: 'links'});
            TN.settings.set('zoom', Math.round(z * 100));      // the real setting: a resize decides the size again from it
            P.open({url: new URL('_samples/mp4_h264_aac.mp4', location.href).href, title: 'size'});
            await wait(2500);
            const R = document.querySelector('.pl-root'), b = R.getBoundingClientRect(), W = innerWidth, T = innerHeight;
            const at = (x, y) => { const e = document.elementFromPoint(x, y); return !!e && R.contains(e); };
            r.corners = [at(2, 2), at(W - 3, 2), at(2, T - 3), at(W - 3, T - 3)];
            r.box = [b.left, b.top, b.width, b.height].map(Math.round); r.win = [W, T]; r.own = [R.offsetWidth, R.offsetHeight]; r.fill = R.classList.contains('pl-fill');
            const old = document.createElement('style'); old.textContent = '.pl-root.pl-fill{width:100vw!important;height:100dvh!important}'; document.head.append(old); await wait(150);
            const o = R.getBoundingClientRect(); r.before = {corners: [at(2, 2), at(W - 3, 2), at(2, T - 3), at(W - 3, T - 3)], box: [o.left, o.top, o.width, o.height].map(Math.round)}; old.remove(); await wait(150);
            r.drawn = parseFloat(document.documentElement.style.zoom) || 1;
            r.ok = r.corners.every(Boolean) && Math.abs(r.drawn - z) < 0.16 && Math.abs(b.width / W - b.height / T) < 0.01;
          } catch (e) { r.error = String(e); }
          try { P.close(); TN.closeModal(); } catch (e) { /* closed */ }
          await wait(600);
          out.sizes.push(r);
        }
        TN.settings.set('zoom', 80); TN.modal('<div style="height:1600px">links</div>', {label: 'links'}); P.open({url: new URL('_samples/mp4_h264_aac.mp4', location.href).href, title: 'size 80'}); await wait(2500); document.querySelector('.pl-root').dispatchEvent(new MouseEvent('mousemove', {bubbles: true}));
        // ---- AI subtitles from the sound, end to end through the player's own button; Gemini is a stand-in that
        // records what would be sent (the owner's key is never used by tests) and answers with one line per chunk
        out.ai = [];
        self.__tnAiTestKey = 'TEST';
        const sent = [];
        const realFetch = window.fetch;
        window.fetch = async function (u, init) {
          if (String(u).indexOf('generativelanguage.googleapis.com') >= 0) {
            const body = JSON.parse(init.body);
            const part = body.contents[0].parts.find((x) => x.inline_data);
            const n = sent.length + 1;
            sent.push({model: String(u).split('/models/')[1].split(':')[0], mime: part.inline_data.mime_type, b64: part.inline_data.data.length});
            if (n <= 3) {
              const bin = atob(part.inline_data.data), u8 = new Uint8Array(bin.length);
              for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
              const ext = /aac/.test(part.inline_data.mime_type) ? 'aac' : /wav/.test(part.inline_data.mime_type) ? 'wav' : /mp3/.test(part.inline_data.mime_type) ? 'mp3' : 'bin';
              await window.TeleNovaNative.save(new Blob([u8]), 'aichunk-' + n + '.' + ext.replace('aac', 'adts'));
            }
            const txt = JSON.stringify({cues: [{s: 0.5, e: 2.5, t: 'בדיקה ' + n}]});
            return new Response(JSON.stringify({candidates: [{content: {parts: [{text: txt}]}}]}), {status: 200, headers: {'content-type': 'application/json'}});
          }
          return realFetch.apply(this, arguments);
        };
        for (const src of []) {
          const r = {src};
          const head = await realFetch(src, {method: 'HEAD'}).catch(() => null);
          if (!head || !head.ok) { r.missing = true; out.ai.push(r); continue; }
          const before = sent.length;
          try {
            P.open({url: new URL(src, location.href).href, title: 'AI test'});
            await wait(3500);
            const sb = document.querySelector('.pl-subs'); if (sb) sb.click();
            await wait(800);
            const btn = Array.from(document.querySelectorAll('#pl-root button, #pl-root [role=button], #pl-root .pl-act')).find((b) => /✦/.test(b.textContent || ''));
            r.button = !!btn;
            if (btn) btn.click();
            let cues = 0, label = '';
            for (let i = 0; i < 75; i++) {
              await wait(400);
              const v = document.querySelector('.pl-video');
              const tr = v && Array.from(v.textTracks).find((t) => t.mode === 'showing');
              cues = tr && tr.cues ? tr.cues.length : 0; label = tr ? tr.label : '';
              if (cues >= 2) break;
            }
            const v = document.querySelector('.pl-video');
            const tr = v && Array.from(v.textTracks).find((t) => t.mode === 'showing');
            r.cues = cues; r.label = label; r.requests = sent.length - before;
            r.firstCue = tr && tr.cues && tr.cues.length ? {s: tr.cues[0].startTime, t: tr.cues[0].text} : null;
            r.audioCtx = !!self.__tnAiCtx && self.__tnAiCtx.state;
            const root = document.getElementById('pl-root');
            r.text = root ? (root.innerText || '').replace(/\\s+/g, ' ').slice(0, 200) : '';
          } catch (e) { r.error = String(e); }
          try { P.close(); } catch (e) { /* closed */ }
          await wait(1000);
          out.ai.push(r);
        }
        out.aiSent = sent;
        window.fetch = realFetch;
        return JSON.stringify(out);
        """
        webView.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { r in
            var out: [String: Any] = [:]
            switch r {
            case .success(let v):
                if let s = v as? String, let d = s.data(using: .utf8), let o = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] { out = o }
            case .failure(let e): out["jsError"] = "\(e)"
            }
            if let d = try? JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted, .sortedKeys]) {
                try? d.write(to: FileStore.docs.appendingPathComponent("playtest.json"))
            }
        }
    }

    private func writeSelftest(_ page: [String: Any]) {
        var out = page
        out["mode"] = mode == .live ? "live" : "local"
        out["files"] = FileStore.listing()
        let big = FileStore.docs.appendingPathComponent("Subtitles/selftest-big.srt")
        out["bigSize"] = ((try? FileManager.default.attributesOfItem(atPath: big.path))?[.size] as? NSNumber)?.intValue ?? -1
        let backups = FileStore.listing().filter { $0.hasPrefix("Backups/BN_Stream_backup") }
        let one = FileStore.docs.appendingPathComponent("Backups/BN_Stream_backup.tncfg")
        out["oneBackupFiles"] = backups
        out["oneBackupSize"] = ((try? FileManager.default.attributesOfItem(atPath: one.path))?[.size] as? NSNumber)?.intValue ?? -1
        out["safeArea"] = ["top": view.safeAreaInsets.top, "bottom": view.safeAreaInsets.bottom]
        out["bundleWebIndex"] = LocalServer.shared.hasFiles
        out["appVersion"] = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""
        let name = "selftest-" + (forceOffline ? "local" : "live") + ".json"
        if let d = try? JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted, .sortedKeys]) {
            try? d.write(to: FileStore.docs.appendingPathComponent(name))
        }
    }
}
