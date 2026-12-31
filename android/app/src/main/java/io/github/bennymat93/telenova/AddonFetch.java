package io.github.bennymat93.telenova;

import android.util.Base64;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.URL;
import java.util.Arrays;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * TeleNovaNative.xfetch: one request of the viewer's own add-ons and plugins (web/addons.js, web/nuvio.js), done by the app
 * because the browser may not read a site without CORS. The Swift twin is AddonFetch in ios-app/Sources/HelperRelay.swift.
 *
 * Rules: http(s) to public hosts only - the name, the addresses it resolves to and every redirect are checked, so a plugin
 * never reaches the home network or this device; none of the app's cookies or accounts; a size and a time limit; at most 10
 * redirects, and a secret header does not follow one to another host. Nothing is stored or logged.
 */
final class AddonFetch {
    static final int MAX = 8 << 20, MAX_BODY = 1 << 20, HOPS = 10;
    private static final List<String> METHODS = Arrays.asList("GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS");
    private static final List<String> NOT_SENT = Arrays.asList("host", "content-length", "connection", "keep-alive", "transfer-encoding", "te",
            "trailer", "upgrade", "expect", "accept-encoding", "proxy-authorization", "proxy-connection");

    private AddonFetch() {}

    /** A name that can only be a public one (the addresses are checked apart: publicIp). */
    static boolean publicName(String host) {
        if (host == null) return false;
        String h = host.toLowerCase(Locale.ROOT);
        if (h.endsWith(".")) h = h.substring(0, h.length() - 1);
        if (h.isEmpty() || h.indexOf(':') >= 0 || h.indexOf('[') >= 0 || h.indexOf('.') < 0) return false;
        return !h.matches("(.*\\.)?(localhost|local|localdomain|lan|home|internal|intranet|corp|private|test|invalid|example|onion|arpa|ts\\.net)");
    }

    /** An address on the internet: not this device, the home network, a VPN's own range, or a broadcast one. */
    static boolean publicIp(byte[] a) {
        if (a == null) return false;
        if (a.length == 16) {
            boolean mapped = true;
            for (int i = 0; i < 10; i++) if (a[i] != 0) mapped = false;
            if (mapped && (a[10] & 255) == 255 && (a[11] & 255) == 255) return publicIp(Arrays.copyOfRange(a, 12, 16));
            if ((a[0] & 255) == 0 && (a[1] & 255) == 0x64 && (a[2] & 255) == 0xff && (a[3] & 255) == 0x9b) return publicIp(Arrays.copyOfRange(a, 12, 16));   // NAT64
            return (a[0] & 0xe0) == 0x20;                                             // 2000::/3, the global addresses
        }
        if (a.length != 4) return false;
        int x = a[0] & 255, y = a[1] & 255;
        if (x == 0 || x == 10 || x == 127 || x >= 224) return false;
        if (x == 100 && y >= 64 && y <= 127) return false;
        if (x == 169 && y == 254) return false;
        if (x == 172 && y >= 16 && y <= 31) return false;
        return !(x == 192 && (y == 168 || (y == 0 && (a[2] & 255) == 0)));
    }

    private static String check(URL u) {
        String p = u.getProtocol();
        if (!"https".equals(p) && !"http".equals(p) || u.getUserInfo() != null) return "bad_url";
        if (!publicName(u.getHost())) return "blocked";
        try {
            InetAddress[] all = InetAddress.getAllByName(u.getHost());
            for (InetAddress a : all) if (!publicIp(a.getAddress())) return "blocked";
            return all.length == 0 ? "dns" : null;
        } catch (Exception e) { return "dns"; }
    }

    private static JSONObject err(String code) throws Exception { return new JSONObject().put("error", code); }

    /** {url, method, headers, body (base64), ms, max, redirect} -> {status, url, headers, body (base64), cut} | {error}. A background thread. */
    static JSONObject run(JSONObject o) throws Exception {
        final long end = System.nanoTime() + Math.max(1000, Math.min(60000, o.optLong("ms", 25000))) * 1000000L;
        final int max = Math.max(1024, Math.min(MAX, o.optInt("max", MAX)));
        String method = o.optString("method", "GET").toUpperCase(Locale.ROOT);
        if (!METHODS.contains(method)) return err("bad_method");
        String b64 = o.optString("body", "");
        if (b64.length() > MAX_BODY / 3 * 4 + 8) return err("too_large");
        byte[] body = b64.isEmpty() || method.equals("GET") || method.equals("HEAD") ? null : Base64.decode(b64, Base64.DEFAULT);
        Map<String, String> send = new LinkedHashMap<>();
        JSONObject hs = o.optJSONObject("headers");
        if (hs != null) for (Iterator<String> it = hs.keys(); it.hasNext(); ) {
            String k = it.next(), v = hs.optString(k), lk = k.toLowerCase(Locale.ROOT);
            if (NOT_SENT.contains(lk) || !k.matches("[A-Za-z0-9!#$%&'*+.^_`|~-]{1,80}") || v.indexOf('\n') >= 0 || v.indexOf('\r') >= 0) continue;
            send.put(lk, v);
        }
        boolean manual = "manual".equals(o.optString("redirect"));
        URL u;
        try { u = new URL(o.optString("url")); } catch (Exception e) { return err("bad_url"); }
        for (int hop = 0; ; hop++) {
            String no = check(u);
            if (no != null) return err(no);
            int left = (int) ((end - System.nanoTime()) / 1000000L);
            if (left <= 0) return err("timeout");
            HttpURLConnection c = (HttpURLConnection) u.openConnection();
            try {
                c.setInstanceFollowRedirects(false);
                c.setUseCaches(false);
                c.setConnectTimeout(Math.min(15000, left));
                c.setReadTimeout(left);
                c.setRequestMethod(method);
                for (Map.Entry<String, String> e : send.entrySet()) c.setRequestProperty(e.getKey(), e.getValue());
                if (body != null) {
                    c.setDoOutput(true);
                    c.setFixedLengthStreamingMode(body.length);
                    try (OutputStream out = c.getOutputStream()) { out.write(body); }
                }
                int st = c.getResponseCode();
                String loc = c.getHeaderField("Location");
                if (!manual && loc != null && (st == 301 || st == 302 || st == 303 || st == 307 || st == 308)) {
                    if (hop >= HOPS) return err("redirects");
                    URL next;
                    try { next = new URL(u, loc); } catch (Exception e) { return err("bad_url"); }
                    if (!next.getHost().equalsIgnoreCase(u.getHost())) { send.remove("authorization"); send.remove("cookie"); }
                    else cookies(c, send);
                    if (st == 303 && !method.equals("HEAD") || (st == 301 || st == 302) && method.equals("POST")) { method = "GET"; body = null; send.remove("content-type"); }
                    u = next;
                    continue;
                }
                JSONObject h = new JSONObject();
                for (Map.Entry<String, List<String>> e : c.getHeaderFields().entrySet()) {
                    if (e.getKey() == null) continue;
                    String k = e.getKey().toLowerCase(Locale.ROOT);
                    if (k.startsWith("x-android-") || k.equals("content-encoding") || k.equals("transfer-encoding") || k.equals("content-length")) continue;      // the body arrives decoded
                    h.put(k, android.text.TextUtils.join(", ", e.getValue()));
                }
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                boolean cut = false;
                InputStream in = method.equals("HEAD") ? null : st >= 400 ? c.getErrorStream() : c.getInputStream();
                if (in != null) try (InputStream x = in) {
                    byte[] b = new byte[32768];
                    int n;
                    while ((n = x.read(b)) > 0) {
                        if (System.nanoTime() > end) return err("timeout");
                        if (out.size() + n > max) { cut = true; break; }
                        out.write(b, 0, n);
                    }
                }
                if (cut && send.get("range") == null) return err("too_large");
                return new JSONObject().put("status", st).put("url", u.toString()).put("headers", h).put("cut", cut)
                        .put("body", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
            } catch (java.net.SocketTimeoutException e) {
                return err("timeout");
            } catch (java.io.IOException e) {
                return err("net");
            } finally { c.disconnect(); }
        }
    }

    /** A site that sets a cookie and sends the reader on to itself expects it back in that same request. */
    private static void cookies(HttpURLConnection c, Map<String, String> send) {
        Map<String, String> jar = new LinkedHashMap<>();
        String have = send.get("cookie");
        if (have != null) for (String p : have.split(";\\s*")) { int i = p.indexOf('='); if (i > 0) jar.put(p.substring(0, i).trim(), p.substring(i + 1)); }
        for (Map.Entry<String, List<String>> e : c.getHeaderFields().entrySet()) {
            if (e.getKey() == null || !e.getKey().equalsIgnoreCase("set-cookie")) continue;
            for (String one : e.getValue()) { String p = one.split(";", 2)[0]; int i = p.indexOf('='); if (i > 0) jar.put(p.substring(0, i).trim(), p.substring(i + 1)); }
        }
        if (jar.isEmpty()) return;
        StringBuilder sb = new StringBuilder();
        for (Map.Entry<String, String> e : jar.entrySet()) { if (sb.length() > 0) sb.append("; "); sb.append(e.getKey()).append('=').append(e.getValue()); }
        send.put("cookie", sb.toString());
    }
}
