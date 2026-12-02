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
        "spotxchange.com", "springserve.com", "innovid.com", "serving-sys.com", "flashtalking.com"
    ]
    // never blocked, even if a list above is later widened
    static let keep = ["youtube.com", "youtube-nocookie.com", "ytimg.com", "googlevideo.com", "dailymotion.com",
                       "dmcdn.net", "github.io", "githubusercontent.com"]

    static var json: String {
        let rules = hosts.filter { h in !keep.contains { h == $0 || h.hasSuffix("." + $0) } }.map { h -> String in
            let rx = "^[a-z]+://([^/:]+\\.)?" + h.replacingOccurrences(of: ".", with: "\\.") + "[/:?]"
            return "{\"trigger\":{\"url-filter\":\"\(rx)\"},\"action\":{\"type\":\"block\"}}"
        }
        return "[" + rules.joined(separator: ",") + "]"
    }

    static func install(on web: WKWebView) {
        WKContentRuleListStore.default()?.compileContentRuleList(forIdentifier: "tn-adblock-1",
                                                                 encodedContentRuleList: json) { [weak web] list, err in
            DispatchQueue.main.async {
                if let l = list { web?.configuration.userContentController.add(l) }
                else if let e = err { NSLog("TeleNova adblock: \(e)") }
            }
        }
    }
}
