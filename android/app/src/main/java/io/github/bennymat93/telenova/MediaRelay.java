package io.github.bennymat93.telenova;

import android.net.Uri;
import android.util.Base64;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Iterator;
import java.util.Locale;

/**
 * 7.0.1: self.TNMediaRelay.range({url, start, end, headers}) for the AI audio reader (web/helper.js via:'media'):
 * one GET with a Range header, done by the app so a media server without CORS can still be read. http(s) only,
 * no cookies of the app, at most 1 MiB a call; the answer goes back as base64. Never through our Worker.
 */
final class MediaRelay {
    static final int MAX = 1 << 20;

    /** -> {status, headers:{content-type, content-range, content-length}, b64} | {error} */
    static JSONObject range(JSONObject o) throws Exception {
        Uri u = Uri.parse(o.optString("url"));
        String sc = String.valueOf(u.getScheme()).toLowerCase(Locale.ROOT);
        if (!("https".equals(sc) || "http".equals(sc)) || u.getHost() == null) return new JSONObject().put("error", "scheme");
        long start = Math.max(0, o.optLong("start", 0));
        long end = o.has("end") && !o.isNull("end") ? o.optLong("end") : start + MAX - 1;
        if (end < start) end = start;
        if (end - start + 1 > MAX) end = start + MAX - 1;
        HttpURLConnection c = (HttpURLConnection) new URL(u.toString()).openConnection();
        try {
            c.setConnectTimeout(15000);
            c.setReadTimeout(20000);
            c.setInstanceFollowRedirects(true);
            c.setUseCaches(false);
            JSONObject h = o.optJSONObject("headers");
            if (h != null) for (Iterator<String> it = h.keys(); it.hasNext(); ) {
                String k = it.next(), lk = k.toLowerCase(Locale.ROOT);
                if (lk.equals("cookie") || lk.equals("range") || lk.equals("host") || lk.startsWith("sec-") || lk.equals("origin")) continue;
                c.setRequestProperty(k, h.optString(k));
            }
            c.setRequestProperty("Range", "bytes=" + start + "-" + end);
            c.setRequestProperty("Accept-Encoding", "identity");
            int st = c.getResponseCode();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            if (st >= 200 && st < 300) {
                try (InputStream in = c.getInputStream()) {
                    byte[] b = new byte[16384];
                    int n;
                    while (out.size() < MAX && (n = in.read(b, 0, Math.min(b.length, MAX - out.size()))) > 0) out.write(b, 0, n);
                }
            }
            JSONObject hd = new JSONObject();
            for (String k : new String[]{"Content-Type", "Content-Range", "Content-Length", "Accept-Ranges"}) {
                String v = c.getHeaderField(k);
                if (v != null) hd.put(k.toLowerCase(Locale.ROOT), v);
            }
            return new JSONObject().put("status", st).put("headers", hd).put("b64", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
        } finally {
            c.disconnect();
        }
    }
}
