import UIKit
import WebKit
import SafariServices

// 6.7: the "official player" - the web player of a paid service the owner subscribes to (first: Partner TV+),
// shown INSIDE the app over our page, with our own slim bar on top. Bridge op {op:'official', url, title, service,
// hosts?} opens it, {op:'officialClose'} closes it.
//  * The service's page plays by itself: no user script, no message handler and no evaluateJavaScript in this view
//    (and in an app with WKAppBoundDomains WebKit would refuse them for a foreign site anyway). The owner signs in on
//    the service's own page; the app never sees or stores the password.
//  * WKWebsiteDataStore.default(): the service's cookies stay, so the sign-in survives a relaunch.
//  * Top-level navigation stays on the service's site (the registrable domain of the first address plus the "hosts"
//    the page passes); frames (players, DRM licence servers, CDNs) are not limited.
//  * The Safari button reopens the current address in SFSafariViewController - still inside the app - for a service
//    whose DRM does not play in a WKWebView. It has Safari's own cookies, so a separate sign-in there.
// a small button with a touch target of at least 44 x 44 pt
final class WideButton: UIButton {
    override func point(inside point: CGPoint, with event: UIEvent?) -> Bool {
        let dx = min(0, (bounds.width - 44) / 2), dy = min(0, (bounds.height - 44) / 2)
        return bounds.insetBy(dx: dx, dy: dy).contains(point)
    }
}

final class OfficialPlayerController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    let startURL: URL
    let service: String
    let channel: String
    private let allowed: [String]
    var onClose: ((String) -> Void)?                    // "close" | "guide"

    private var web: WKWebView!
    private let bar = UIView()
    private let titleLabel = UILabel()
    private let backButton = UIButton(type: .system)
    private let spinner = UIActivityIndicatorView(style: .medium)
    private var barHeight: NSLayoutConstraint!

    init(url: URL, service: String, title: String, hosts: [String]) {
        startURL = url
        self.service = service
        channel = title
        var a = [OfficialPlayerController.siteDomain(url.host ?? "")]
        for h in hosts {
            let x = h.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: ". "))
            if x.contains("."), !x.contains("/"), !a.contains(x) { a.append(x) }
        }
        allowed = a.filter { !$0.isEmpty }
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = .fullScreen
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
        guard let u = u, u.scheme == "https" || (service == "ha" && u.scheme == "http"), let h = u.host?.lowercased() else { return false }
        return allowed.contains { h == $0 || h.hasSuffix("." + $0) }
    }

    override var prefersStatusBarHidden: Bool { view.bounds.width > view.bounds.height }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func loadView() {
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .default()
        cfg.allowsInlineMediaPlayback = true
        cfg.allowsPictureInPictureMediaPlayback = true
        cfg.allowsAirPlayForMediaPlayback = true
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.preferences.javaScriptCanOpenWindowsAutomatically = true
        if #available(iOS 16.4, *) { cfg.preferences.isElementFullscreenEnabled = true }
        cfg.applicationNameForUserAgent = "Version/17.0 Mobile/15E148 Safari/604.1"   // the service sees Safari
        web = WKWebView(frame: .zero, configuration: cfg)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        web.isOpaque = false
        web.backgroundColor = .black
        web.scrollView.backgroundColor = .black
        web.scrollView.contentInsetAdjustmentBehavior = .never

        let root = UIView()
        root.backgroundColor = .black
        bar.backgroundColor = UIColor(red: 0.07, green: 0.08, blue: 0.11, alpha: 1)
        for v in [bar, web!] as [UIView] { v.translatesAutoresizingMaskIntoConstraints = false; root.addSubview(v) }

        func button(_ icon: String, _ label: String, _ sel: Selector) -> UIButton {
            let b = UIButton(type: .system)
            b.setImage(UIImage(systemName: icon), for: .normal)
            b.tintColor = .white
            b.accessibilityLabel = label
            b.addTarget(self, action: sel, for: .touchUpInside)
            b.widthAnchor.constraint(equalToConstant: 44).isActive = true
            return b
        }
        let close = button("xmark", "סגירה", #selector(closeTapped))
        backButton.setImage(UIImage(systemName: "chevron.backward"), for: .normal)
        backButton.tintColor = .white
        backButton.accessibilityLabel = "אחורה"
        backButton.addTarget(self, action: #selector(backTapped), for: .touchUpInside)
        backButton.widthAnchor.constraint(equalToConstant: 44).isActive = true
        let guide = UIButton(type: .system)
        guide.setImage(UIImage(systemName: "list.bullet.rectangle"), for: .normal)
        guide.setTitle(" ערוצים", for: .normal)
        guide.titleLabel?.font = .systemFont(ofSize: 15, weight: .semibold)
        guide.tintColor = .white
        guide.addTarget(self, action: #selector(guideTapped), for: .touchUpInside)
        let safari = button("safari", "פתיחה בתצוגת Safari", #selector(safariTapped))
        titleLabel.textColor = .white
        titleLabel.font = .systemFont(ofSize: 15, weight: .semibold)
        titleLabel.textAlignment = .center
        titleLabel.lineBreakMode = .byTruncatingTail
        titleLabel.text = baseTitle
        spinner.color = .white
        spinner.hidesWhenStopped = true

        let row = UIStackView(arrangedSubviews: [close, backButton, titleLabel, spinner, safari, guide])
        row.axis = .horizontal
        row.alignment = .center
        row.spacing = 4
        row.translatesAutoresizingMaskIntoConstraints = false
        titleLabel.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        titleLabel.setContentHuggingPriority(.defaultLow, for: .horizontal)
        bar.addSubview(row)

        barHeight = bar.heightAnchor.constraint(equalToConstant: 44)
        let g = root.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            bar.topAnchor.constraint(equalTo: g.topAnchor),
            bar.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            bar.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            barHeight,
            row.leadingAnchor.constraint(equalTo: g.leadingAnchor, constant: 6),
            row.trailingAnchor.constraint(equalTo: g.trailingAnchor, constant: -8),
            row.topAnchor.constraint(equalTo: bar.topAnchor),
            row.bottomAnchor.constraint(equalTo: bar.bottomAnchor),
            web.topAnchor.constraint(equalTo: bar.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: g.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: g.trailingAnchor),
            web.bottomAnchor.constraint(equalTo: root.bottomAnchor)
        ])
        // the strip above the bar (status bar / notch) in the bar's colour
        let top = UIView()
        top.backgroundColor = bar.backgroundColor
        top.translatesAutoresizingMaskIntoConstraints = false
        root.insertSubview(top, belowSubview: bar)
        NSLayoutConstraint.activate([
            top.topAnchor.constraint(equalTo: root.topAnchor), top.bottomAnchor.constraint(equalTo: bar.topAnchor),
            top.leadingAnchor.constraint(equalTo: root.leadingAnchor), top.trailingAnchor.constraint(equalTo: root.trailingAnchor)
        ])
        view = root
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        web.load(URLRequest(url: startURL))
        updateBack()
    }

    override func viewWillTransition(to size: CGSize, with coordinator: UIViewControllerTransitionCoordinator) {
        super.viewWillTransition(to: size, with: coordinator)
        coordinator.animate(alongsideTransition: { _ in
            self.setNeedsStatusBarAppearanceUpdate()
        })
    }

    // hardware keyboard: Escape / Cmd+W close, Cmd+[ goes back, Cmd+R reloads
    override var canBecomeFirstResponder: Bool { true }
    override func viewDidAppear(_ animated: Bool) { super.viewDidAppear(animated); becomeFirstResponder() }
    override var keyCommands: [UIKeyCommand]? {
        let keys = [UIKeyCommand(input: UIKeyCommand.inputEscape, modifierFlags: [], action: #selector(closeTapped)),
                    UIKeyCommand(input: "w", modifierFlags: .command, action: #selector(closeTapped)),
                    UIKeyCommand(input: "[", modifierFlags: .command, action: #selector(backTapped)),
                    UIKeyCommand(input: "r", modifierFlags: .command, action: #selector(reloadTapped))]
        if #available(iOS 15.0, *) { keys.forEach { $0.wantsPriorityOverSystemBehavior = true } }
        return keys
    }
    @objc private func reloadTapped() { web.reload() }

    private func updateBack() { backButton.isEnabled = web.canGoBack; backButton.alpha = web.canGoBack ? 1 : 0.35 }

    @objc private func backTapped() { if web.canGoBack { web.goBack() } }
    @objc private func closeTapped() { finish("close") }
    @objc private func guideTapped() { finish("guide") }
    @objc private func safariTapped() {
        let u = isAllowed(web.url) ? web.url! : startURL
        let s = SFSafariViewController(url: u)
        s.preferredBarTintColor = bar.backgroundColor
        s.preferredControlTintColor = .white
        s.dismissButtonStyle = .close
        present(s, animated: true)
    }

    func finish(_ why: String, then: (() -> Void)? = nil) {
        web.stopLoading()
        web.loadHTMLString("", baseURL: nil)                // the stream stops at once
        let cb = onClose
        onClose = nil
        // from the presenter: the Safari view or an alert on top goes too, not only them
        (presentingViewController ?? self).dismiss(animated: true) { cb?(why); then?() }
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

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) { spinner.startAnimating() }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { spinner.stopAnimating(); updateBack() }
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) { updateBack() }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { spinner.stopAnimating() }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        spinner.stopAnimating()
        let e = error as NSError                        // also 102: our own cancel of an off-site page
        if e.code == NSURLErrorCancelled || (e.domain == "WebKitErrorDomain" && e.code == 102) { return }
        flash("השירות לא נטען: " + error.localizedDescription)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

    // a pop-up (sign-in, "watch") opens in this same view when it stays on the service's site
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if isAllowed(navigationAction.request.url) { webView.load(navigationAction.request) }
        else { flash("הכתובת מחוץ לשירות - נשארים כאן") }
        return nil
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping () -> Void) {
        guard presentedViewController == nil else { completionHandler(); return }
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "אישור", style: .default) { _ in completionHandler() })
        present(a, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (Bool) -> Void) {
        guard presentedViewController == nil else { completionHandler(false); return }
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "ביטול", style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "אישור", style: .default) { _ in completionHandler(true) })
        present(a, animated: true)
    }

    private var baseTitle: String { [service, channel].filter { !$0.isEmpty }.joined(separator: " · ") }

    private func flash(_ text: String) {
        titleLabel.text = text
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { [weak self] in
            guard let self = self, self.titleLabel.text == text else { return }
            self.titleLabel.text = self.baseTitle
        }
    }
}
