import WebKit

// 6.7.7: known ad / tracker hosts are blocked in the main WKWebView (also inside YouTube / Dailymotion iframes,
// which are frames of that view). Video hosts and our own hosts are never listed here.
enum AdBlock {
    static let hosts = [
        "doubleclick.net", "googlesyndication.com", "googleadservices.com", "adservice.google.com",
        "imasdk.googleapis.com", "pagead2.googlesyndication.com", "googletagservices.com", "google-analytics.com",
        "googletagmanager.com", "adnxs.com", "adsrvr.org", "amazon-adsystem.com", "criteo.com", "criteo.net",
        "taboola.com", "outbrain.com", "scorecardresearch.com", "moatads.com", "rubiconproject.com",
        "pubmatic.com", "openx.net", "casalemedia.com", "smartadserver.com", "teads.tv", "adform.net",
        "yieldmo.com", "advertising.com", "quantserve.com", "zedo.com", "popads.net", "propellerads.com",
        "exoclick.com", "adsterra.com", "mgid.com", "revcontent.com", "33across.com", "sharethrough.com",
        "spotxchange.com", "springserve.com", "innovid.com", "serving-sys.com", "flashtalking.com",
        "dmxleo.com", "dm-event.net"                       // 11.1.x: Dailymotion's ad / ad-tracking hosts
    ]
    // 11.1.x: ad hosts under a kept domain (listed one by one, the keep filter would drop them)
    static let exact = ["ads.dailymotion.com", "dmxleo.dailymotion.com"]
    // never blocked, even if a list above is later widened
    static let keep = ["youtube.com", "youtube-nocookie.com", "ytimg.com", "googlevideo.com", "dailymotion.com",
                       "dmcdn.net", "github.io", "githubusercontent.com"]

    // 11.1.x: YouTube's own ad / ad-tracking paths inside the embed (the fallback when the direct stream of
    // web/ytstream.js is not available). The video, the player and the page stay untouched. WebKit rule regexes have
    // no "|": one rule per path.
    static let ytPaths = ["pagead/", "api/stats/ads", "get_midroll_", "ptracking", "api/stats/atr", "youtubei/v1/log_event"]

    static var json: String {
        var filters = hosts.filter { h in !keep.contains { h == $0 || h.hasSuffix("." + $0) } }.map { h -> String in
            "^[a-z]+://([^/:]+\\.)?" + h.replacingOccurrences(of: ".", with: "\\.") + "[/:?]"
        }
        for h in exact { filters.append("^[a-z]+://" + h.replacingOccurrences(of: ".", with: "\\.") + "[/:?]") }
        for host in ["youtube\\.com", "youtube-nocookie\\.com"] {
            for p in ytPaths { filters.append("^https?://([^/:]+\\.)?" + host + "/" + p.replacingOccurrences(of: ".", with: "\\.")) }
            filters.append("^https?://([^/:]+\\.)?" + host + "/.*[?&]ad_type=")
        }
        // JSONSerialization escapes the backslashes properly (a raw "\\." inside a JSON string is not valid JSON)
        let rules: [[String: Any]] = filters.map { ["trigger": ["url-filter": $0], "action": ["type": "block"]] }
        guard let d = try? JSONSerialization.data(withJSONObject: rules), let s = String(data: d, encoding: .utf8) else { return "[]" }
        return s
    }

    static func install(on web: WKWebView) {
        WKContentRuleListStore.default()?.compileContentRuleList(forIdentifier: "tn-adblock-3",
                                                                 encodedContentRuleList: json) { [weak web] list, err in
            DispatchQueue.main.async {
                if let l = list { web?.configuration.userContentController.add(l) }
                else if let e = err { NSLog("TeleNova adblock: \(e)") }
            }
        }
    }
}
