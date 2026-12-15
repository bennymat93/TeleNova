package io.github.bennymat93.telenova;

import android.net.Uri;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * 6.7.7: known ad / tracker hosts get an empty answer inside the app's WebView (a host and every sub-host of it).
 * Never on the list: youtube.com, ytimg.com, googlevideo.com, dailymotion.com, dmcdn.net, our own hosts.
 */
final class AdBlock {
    private static final Set<String> HOSTS = new HashSet<>(Arrays.asList(
            "doubleclick.net", "googlesyndication.com", "googleadservices.com", "adservice.google.com",
            "imasdk.googleapis.com", "googletagservices.com", "google-analytics.com", "googletagmanager.com",
            "adnxs.com", "adsrvr.org", "amazon-adsystem.com", "criteo.com", "criteo.net", "taboola.com", "outbrain.com",
            "scorecardresearch.com", "moatads.com", "pubmatic.com", "rubiconproject.com", "openx.net", "casalemedia.com",
            "smartadserver.com", "teads.tv", "spotxchange.com", "springserve.com", "innovid.com", "adform.net",
            "dmxleo.com", "dmxleo.dailymotion.com", "pebed.dm-event.net", "dm-event.net", "ads.dailymotion.com",
            // 11.1.x: the rest of the iOS list (ios-app/Sources/AdBlock.swift)
            "pagead2.googlesyndication.com", "yieldmo.com", "advertising.com", "quantserve.com", "zedo.com", "popads.net",
            "propellerads.com", "exoclick.com", "adsterra.com", "mgid.com", "revcontent.com", "33across.com",
            "sharethrough.com", "serving-sys.com", "flashtalking.com"));
    // 11.1.x: YouTube's own ad / ad-tracking paths inside its embed (same list as iOS ytPaths); the video, the player
    // and the page stay untouched
    private static final String[] YT_PATHS = {"/pagead/", "/api/stats/ads", "/get_midroll_", "/ptracking",
            "/api/stats/atr", "/youtubei/v1/log_event"};
    private static final Set<String> NEVER = new HashSet<>(Arrays.asList(
            "youtube.com", "youtube-nocookie.com", "ytimg.com", "googlevideo.com", "dailymotion.com", "dmcdn.net",
            "github.io", "githubusercontent.com"));

    static boolean blocked(Uri u) {
        String h = u == null ? null : u.getHost();
        if (h == null) return false;
        h = h.toLowerCase(Locale.ROOT);
        if (h.equals("youtube.com") || h.endsWith(".youtube.com") || h.equals("youtube-nocookie.com") || h.endsWith(".youtube-nocookie.com")) {
            String path = u.getPath() == null ? "" : u.getPath();
            for (String p : YT_PATHS) if (path.startsWith(p)) return true;
            String q = u.getEncodedQuery();
            return q != null && (q.startsWith("ad_type=") || q.contains("&ad_type="));
        }
        boolean hit = false;
        for (String x = h; ; ) {
            if (NEVER.contains(x) && !HOSTS.contains(h)) return false;
            if (HOSTS.contains(x)) hit = true;
            int i = x.indexOf('.');
            if (i < 0) break;
            x = x.substring(i + 1);
        }
        return hit;
    }

    static WebResourceResponse empty() {
        WebResourceResponse r = new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
        r.setStatusCodeAndReasonPhrase(204, "No Content");
        return r;
    }
}
