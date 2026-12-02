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
            "dmxleo.com", "dmxleo.dailymotion.com", "pebed.dm-event.net", "dm-event.net", "ads.dailymotion.com"));
    private static final Set<String> NEVER = new HashSet<>(Arrays.asList(
            "youtube.com", "youtube-nocookie.com", "ytimg.com", "googlevideo.com", "dailymotion.com", "dmcdn.net",
            "github.io", "githubusercontent.com"));

    static boolean blocked(Uri u) {
        String h = u == null ? null : u.getHost();
        if (h == null) return false;
        h = h.toLowerCase(Locale.ROOT);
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
