package io.github.bennymat93.telenova;

import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Pure string helpers for links that reach the app from outside (no android.* classes: JVM unit tests run them).
 * The activity decides what to do with the kind; the page opens the matching screen.
 */
final class LinkRouter {
    private LinkRouter() { }

    static final String TELEGRAM = "telegram", YOUTUBE = "youtube", MAGNET = "magnet", STREMIO = "stremio", MEDIA = "media",
            SUBTITLE = "subtitle", PLAYLIST = "playlist", CONFIG = "config", OTHER = "other";

    /** What a link is: decided from the text only. */
    static String kind(String link) {
        if (link == null) return OTHER;
        String u = link.trim(), l = u.toLowerCase(Locale.ROOT);
        if (l.startsWith("magnet:")) return MAGNET;
        if (l.startsWith("stremio:") || l.startsWith("stremio-")) return STREMIO;
        if (l.matches("^(https?://)?(t|telegram)\\.me/.*") || l.startsWith("tg:")) return TELEGRAM;
        if (l.matches("^https?://([a-z0-9-]+\\.)*(youtube\\.com|youtu\\.be)/.*")) return YOUTUBE;
        String path = l;
        int q = path.indexOf('?'); if (q >= 0) path = path.substring(0, q);
        int h = path.indexOf('#'); if (h >= 0) path = path.substring(0, h);
        if (path.endsWith(".srt") || path.endsWith(".vtt") || path.endsWith(".ass") || path.endsWith(".ssa") || path.endsWith(".sub")) return SUBTITLE;
        if (path.endsWith(".m3u") || path.endsWith(".m3u8") && path.contains("playlist")) return PLAYLIST;
        if (path.endsWith(".tncfg")) return CONFIG;
        if (path.matches(".*\\.(mp4|mkv|avi|webm|mov|ts|m4v|mpd|m3u8|mp3|flac|aac|ogg|wav)$")) return MEDIA;
        return OTHER;
    }

    /** "stremio://host/manifest.json" -> "https://host/manifest.json" (the add-on's own address); others: null. */
    static String stremioManifest(String link) {
        if (link == null) return null;
        String l = link.trim();
        if (!l.toLowerCase(Locale.ROOT).startsWith("stremio://")) return null;
        String rest = l.substring("stremio://".length());
        if (rest.isEmpty() || rest.contains(" ")) return null;
        return "https://" + rest;
    }

    /** "a=1&b=2" (a URL fragment or query) -> map; values are percent-decoded, bad escapes stay as they are. */
    static Map<String, String> params(String s) {
        Map<String, String> m = new LinkedHashMap<>();
        if (s == null) return m;
        if (s.startsWith("#") || s.startsWith("?")) s = s.substring(1);
        for (String part : s.split("&")) {
            if (part.isEmpty()) continue;
            int i = part.indexOf('=');
            String k = i < 0 ? part : part.substring(0, i), v = i < 0 ? "" : part.substring(i + 1);
            m.put(dec(k), dec(v));
        }
        return m;
    }

    private static String dec(String v) {
        try { return java.net.URLDecoder.decode(v, "UTF-8"); } catch (Exception e) { return v; }
    }

    /** The Google sign-in answer comes back with state "tnapp-<state>"; the page asked for "<state>". */
    static final String GD_PREFIX = "tnapp-";

    static String gdPrefix(String state) { return state == null ? null : state.startsWith(GD_PREFIX) ? state : GD_PREFIX + state; }

    static String gdStrip(String state) { return state != null && state.startsWith(GD_PREFIX) ? state.substring(GD_PREFIX.length()) : state; }

    /** A token as web/gdrive_cb.js accepts it (it never goes into a page unchecked). */
    static boolean gdTokenOk(String t) { return t != null && t.matches("[A-Za-z0-9._~+/-]{20,4096}"); }

    /** Google's sign-in (consent) page: https://accounts.google.com/o/oauth2/... Google refuses it inside a WebView
     *  (403 disallowed_useragent), so it is never loaded in the app's own page or pop-up. */
    static boolean isGoogleAuth(String scheme, String host, String path) {
        return "https".equals(scheme) && "accounts.google.com".equals(host) && path != null && path.startsWith("/o/oauth2/");
    }

    /** 24/12: the address an old WebView's page loads the app's shell from (MainActivity.bootScript, web/theme.js):
     *  https://<the site>/TeleNova/<...>/__tnapp/shell.js - any page folder of the site (/TeleNova/web/ or /TeleNova/). */
    static boolean isBootScript(String scheme, String host, String path, String siteHost) {
        return "https".equals(scheme) && siteHost != null && siteHost.equals(host) && path != null
                && path.startsWith("/TeleNova/") && path.endsWith("/__tnapp/shell.js") && !path.contains("..");
    }

    /** 24/12: a one-page-load key for the old WebView's bridge: 32 lower-case hex characters (web/theme.js checks the shape). */
    static String hexToken(java.util.Random r) {
        return String.format(Locale.ROOT, "%016x%016x", r.nextLong(), r.nextLong());
    }

    /** A package that takes web links only to say that there is no browser: the "framework package stubs" of Android TV /
     *  Google TV (com.google.android.tv.frameworkpackagestubs) and Android Automotive (com.android.car.frameworkpackagestubs). */
    static boolean browserStub(String pkg) {
        return pkg == null || pkg.isEmpty() || pkg.toLowerCase(Locale.ROOT).contains("packagestubs");
    }

    /** The state of a sign-in request (its "state" query value) the page asked for, without the app's mark; "" when none. */
    static String gdState(String q) {
        if (q == null) return "";
        String s = gdStrip(q);
        return s != null && s.matches("[A-Za-z0-9_-]{1,80}") ? s : "";
    }

    /** An intent: link -> {fallback browser url or null}; "intent://x#Intent;scheme=https;S.browser_fallback_url=...;end" */
    static String intentFallback(String url) {
        if (url == null) return null;
        int i = url.indexOf("S.browser_fallback_url=");
        if (i < 0) return null;
        String v = url.substring(i + "S.browser_fallback_url=".length());
        int e = v.indexOf(';');
        if (e >= 0) v = v.substring(0, e);
        v = dec(v);
        return v.startsWith("https://") || v.startsWith("http://") ? v : null;
    }

    /** Oldest Android System WebView (Chrome) major version the page's script can run on. */
    static final int MIN_WEBVIEW_MAJOR = 80;

    /** "120.0.6099.144" -> 120; unknown -> -1 */
    static int webViewMajor(String versionName) {
        if (versionName == null) return -1;
        int i = 0;
        while (i < versionName.length() && Character.isDigit(versionName.charAt(i))) i++;
        if (i == 0) return -1;
        try { return Integer.parseInt(versionName.substring(0, i)); } catch (NumberFormatException e) { return -1; }
    }

    /** true only when the version is known and below the minimum (an unknown one is given the benefit of the doubt). */
    static boolean webViewTooOld(String versionName) {
        int m = webViewMajor(versionName);
        return m > 0 && m < MIN_WEBVIEW_MAJOR;
    }
}
