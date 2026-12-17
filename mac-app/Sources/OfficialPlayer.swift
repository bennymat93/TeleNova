import Cocoa
import WebKit

// 6.7: the "official player" on the Mac - the web player of a paid service the owner subscribes to (first: Partner
// TV+), in a second WKWebView laid over our page inside the same window, with our own slim bar on top.
// Bridge op {op:'official', url, title, service, hosts?} opens it, {op:'officialClose'} closes it. As on iOS:
//  * no user script, message handler or evaluateJavaScript in this view; the owner signs in on the service's own
//    page and the app never sees the password;
//  * WKWebsiteDataStore.default(): the sign-in stays between launches;
//  * top-level navigation stays on the service's site (registrable domain of the first address + "hosts");
//    frames (players, DRM licence servers, CDNs) are not limited.
// Esc closes it (when the video is not in full screen, where Esc leaves full screen first).
final class OfficialPlayerView: NSView, WKNavigationDelegate, WKUIDelegate {
    let service: String
    let channel: String
    private let startURL: URL
    private let allowed: [String]
    var onClose: ((String) -> Void)?                    // "close" | "guide" | "replace"

    private var web: WKWebView!
    private let titleField = NSTextField(labelWithString: "")
    private let backButton = NSButton()
    private let spinner = NSProgressIndicator()
    private var topC: NSLayoutConstraint!
    var topInset: CGFloat { get { topC.constant } set { if topC.constant != newValue { topC.constant = newValue } } }
    static let barHeight: CGFloat = 38

    init(frame: NSRect, url: URL, service: String, title: String, hosts: [String], topInset: CGFloat) {
        startURL = url
        self.service = service
        channel = title
        var a = [OfficialPlayerView.siteDomain(url.host ?? "")]
        for h in hosts {
            let x = h.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: ". "))
            if x.contains("."), !x.contains("/"), !a.contains(x) { a.append(x) }
        }
        allowed = a.filter { !$0.isEmpty }
        super.init(frame: frame)
        build(topInset: topInset)
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    // "tv.partner.co.il" -> "partner.co.il", "www.example.com" -> "example.com"
    static func siteDomain(_ host: String) -> String {
        let p = host.lowercased().split(separator: ".").map(String.init)
        guard p.count > 2 else { return p.joined(separator: ".") }
        let second = p[p.count - 2], top = p[p.count - 1]
        let n = (top.count == 2 && ["co", "com", "org", "net", "ac", "gov", "edu", "muni"].contains(second)) ? 3 : 2
        return p.suffix(n).joined(separator: ".")
    }

    private func isAllowed(_ u: URL?) -> Bool {
        // 11.10.0: + http for Home Assistant (service "ha"), as the iOS view: its home / Tailscale address is often http
        guard let u = u, u.scheme == "https" || (service == "ha" && u.scheme == "http"), let h = u.host?.lowercased() else { return false }
        return allowed.contains { h == $0 || h.hasSuffix("." + $0) }
    }

    private var baseTitle: String { [service, channel].filter { !$0.isEmpty }.joined(separator: " · ") }

    private func build(topInset: CGFloat) {
        wantsLayer = true
        layer?.backgroundColor = NSColor.black.cgColor
        autoresizingMask = [.width, .height]

        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .default()
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.preferences.javaScriptCanOpenWindowsAutomatically = true
        if #available(macOS 12.3, *) { cfg.preferences.isElementFullscreenEnabled = true }
        cfg.applicationNameForUserAgent = "Version/17.0 Safari/605.1.15"          // the service sees Safari
        web = WKWebView(frame: .zero, configuration: cfg)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true

        let bar = NSView()
        bar.wantsLayer = true
        bar.layer?.backgroundColor = NSColor(red: 0.07, green: 0.08, blue: 0.11, alpha: 1).cgColor

        func button(_ icon: String, _ text: String, _ sel: Selector) -> NSButton {
            let b = NSButton(title: text, target: self, action: sel)
            b.bezelStyle = .texturedRounded
            b.isBordered = false
            b.contentTintColor = .white
            b.attributedTitle = NSAttributedString(string: text, attributes: [.foregroundColor: NSColor.white,
                                                                             .font: NSFont.systemFont(ofSize: 13, weight: .semibold)])
            if #available(macOS 11.0, *), let im = NSImage(systemSymbolName: icon, accessibilityDescription: text) {
                b.image = im
                b.imagePosition = text.isEmpty ? .imageOnly : .imageLeading
            }
            b.toolTip = text.isEmpty ? nil : text
            return b
        }
        let close = button("xmark", "", #selector(closeTapped))
        close.toolTip = "סגירה (Esc)"
        backButton.target = self
        backButton.action = #selector(backTapped)
        backButton.isBordered = false
        backButton.contentTintColor = .white
        backButton.title = ""
        backButton.toolTip = "אחורה"
        if #available(macOS 11.0, *) { backButton.image = NSImage(systemSymbolName: "chevron.backward", accessibilityDescription: "אחורה") }
        let guide = button("list.bullet.rectangle", "ערוצים", #selector(guideTapped))
        titleField.textColor = .white
        titleField.font = .systemFont(ofSize: 13, weight: .semibold)
        titleField.alignment = .center
        titleField.lineBreakMode = .byTruncatingTail
        titleField.stringValue = baseTitle
        titleField.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        titleField.setContentHuggingPriority(.defaultLow, for: .horizontal)
        spinner.style = .spinning
        spinner.controlSize = .small
        spinner.isDisplayedWhenStopped = false

        let row = NSStackView(views: [close, backButton, titleField, spinner, guide])
        row.orientation = .horizontal
        row.alignment = .centerY
        row.spacing = 8
        row.edgeInsets = NSEdgeInsets(top: 0, left: 10, bottom: 0, right: 12)
        for v in [bar, web!, row] as [NSView] { v.translatesAutoresizingMaskIntoConstraints = false }
        bar.addSubview(row)
        addSubview(bar)
        addSubview(web)
        topC = bar.topAnchor.constraint(equalTo: topAnchor, constant: topInset)   // below the title bar's traffic lights
        NSLayoutConstraint.activate([
            topC,
            bar.leadingAnchor.constraint(equalTo: leadingAnchor),
            bar.trailingAnchor.constraint(equalTo: trailingAnchor),
            bar.heightAnchor.constraint(equalToConstant: OfficialPlayerView.barHeight),
            row.leadingAnchor.constraint(equalTo: bar.leadingAnchor),
            row.trailingAnchor.constraint(equalTo: bar.trailingAnchor),
            row.topAnchor.constraint(equalTo: bar.topAnchor),
            row.bottomAnchor.constraint(equalTo: bar.bottomAnchor),
            web.topAnchor.constraint(equalTo: bar.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: leadingAnchor),
            web.trailingAnchor.constraint(equalTo: trailingAnchor),
            web.bottomAnchor.constraint(equalTo: bottomAnchor)
        ])
        web.load(URLRequest(url: startURL))
        updateBack()
    }

    override var acceptsFirstResponder: Bool { true }
    override func cancelOperation(_ sender: Any?) { finish("close") }          // Esc
    override func keyDown(with event: NSEvent) { if event.keyCode == 53 { finish("close") } else { super.keyDown(with: event) } }

    private func updateBack() { backButton.isEnabled = web.canGoBack; backButton.alphaValue = web.canGoBack ? 1 : 0.35 }

    @objc private func backTapped() { if web.canGoBack { web.goBack() } }
    @objc private func closeTapped() { finish("close") }
    @objc private func guideTapped() { finish("guide") }

    func finish(_ why: String) {
        web.stopLoading()
        web.loadHTMLString("", baseURL: nil)                // the stream stops at once
        let cb = onClose
        onClose = nil
        removeFromSuperview()
        cb?(why)
    }

    // ------------------------------------------------------------------ navigation: the service's site only
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let u = navigationAction.request.url
        if navigationAction.targetFrame?.isMainFrame == false { decisionHandler(.allow); return }   // players, licences
        if u?.scheme == "about" || u?.scheme == "blob" || u?.scheme == "data" { decisionHandler(.allow); return }
        if isAllowed(u) { decisionHandler(.allow); return }
        decisionHandler(.cancel)
        flash("הכתובת מחוץ לשירות - נשארים כאן")
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) { spinner.startAnimation(nil) }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { spinner.stopAnimation(nil); updateBack() }
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) { updateBack() }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { spinner.stopAnimation(nil) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        spinner.stopAnimation(nil)
        let e = error as NSError                        // also 102: our own cancel of an off-site page
        if e.code == NSURLErrorCancelled || (e.domain == "WebKitErrorDomain" && e.code == 102) { return }
        flash("השירות לא נטען: " + error.localizedDescription)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if isAllowed(navigationAction.request.url) { webView.load(navigationAction.request) }
        else { flash("הכתובת מחוץ לשירות - נשארים כאן") }
        return nil
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping () -> Void) {
        let a = NSAlert(); a.messageText = message
        guard let w = window else { completionHandler(); return }
        a.beginSheetModal(for: w) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (Bool) -> Void) {
        let a = NSAlert(); a.messageText = message
        a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
        guard let w = window else { completionHandler(false); return }
        a.beginSheetModal(for: w) { r in completionHandler(r == .alertFirstButtonReturn) }
    }

    private func flash(_ text: String) {
        titleField.stringValue = text
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { [weak self] in
            guard let self = self, self.titleField.stringValue == text else { return }
            self.titleField.stringValue = self.baseTitle
        }
    }
}
