package io.github.bennymat93.telenova;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.util.Map;
import org.junit.Test;

public class LinkRouterTest {
    @Test public void kinds() {
        assertEquals(LinkRouter.MAGNET, LinkRouter.kind("magnet:?xt=urn:btih:abc"));
        assertEquals(LinkRouter.STREMIO, LinkRouter.kind("stremio://example.com/manifest.json"));
        assertEquals(LinkRouter.TELEGRAM, LinkRouter.kind("https://t.me/channel/12"));
        assertEquals(LinkRouter.TELEGRAM, LinkRouter.kind("tg://resolve?domain=x"));
        assertEquals(LinkRouter.YOUTUBE, LinkRouter.kind("https://www.youtube.com/watch?v=1"));
        assertEquals(LinkRouter.YOUTUBE, LinkRouter.kind("https://youtu.be/abc"));
        assertEquals(LinkRouter.SUBTITLE, LinkRouter.kind("https://x.org/a/b.SRT?dl=1"));
        assertEquals(LinkRouter.CONFIG, LinkRouter.kind("https://x.org/backup.tncfg"));
        assertEquals(LinkRouter.MEDIA, LinkRouter.kind("https://x.org/movie.mkv"));
        assertEquals(LinkRouter.OTHER, LinkRouter.kind("https://example.com/page"));
        assertEquals(LinkRouter.OTHER, LinkRouter.kind(null));
    }

    @Test public void stremioManifest() {
        assertEquals("https://example.com/manifest.json", LinkRouter.stremioManifest("stremio://example.com/manifest.json"));
        assertNull(LinkRouter.stremioManifest("https://example.com/manifest.json"));
        assertNull(LinkRouter.stremioManifest("stremio://"));
        assertNull(LinkRouter.stremioManifest("stremio://a b"));
    }

    @Test public void fragmentParams() {
        Map<String, String> m = LinkRouter.params("#access_token=ya29.a0Af_x&state=tnapp-abc%20d&expires_in=3599&error=");
        assertEquals("ya29.a0Af_x", m.get("access_token"));
        assertEquals("tnapp-abc d", m.get("state"));
        assertEquals("3599", m.get("expires_in"));
        assertEquals("", m.get("error"));
        assertTrue(LinkRouter.params(null).isEmpty());
    }

    @Test public void driveState() {
        assertEquals("tnapp-xyz", LinkRouter.gdPrefix("xyz"));
        assertEquals("tnapp-xyz", LinkRouter.gdPrefix("tnapp-xyz"));
        assertEquals("xyz", LinkRouter.gdStrip("tnapp-xyz"));
        assertEquals("xyz", LinkRouter.gdStrip("xyz"));
        assertTrue(LinkRouter.gdTokenOk("ya29.a0AfH6SMBx-1234567890abcdef"));
        assertFalse(LinkRouter.gdTokenOk("short"));
        assertFalse(LinkRouter.gdTokenOk("has space in it that is long enough......"));
        assertFalse(LinkRouter.gdTokenOk(null));
    }

    @Test public void intentFallback() {
        String u = "intent://x.com/y#Intent;scheme=https;package=com.a;S.browser_fallback_url=https%3A%2F%2Fx.com%2Fy;end";
        assertEquals("https://x.com/y", LinkRouter.intentFallback(u));
        assertNull(LinkRouter.intentFallback("intent://x#Intent;scheme=https;end"));
        assertNull(LinkRouter.intentFallback("intent://x#Intent;S.browser_fallback_url=javascript%3Aalert(1);end"));
    }

    @Test public void webViewVersion() {
        assertEquals(120, LinkRouter.webViewMajor("120.0.6099.144"));
        assertEquals(-1, LinkRouter.webViewMajor("abc"));
        assertEquals(-1, LinkRouter.webViewMajor(null));
        assertTrue(LinkRouter.webViewTooOld("68.0.3440.91"));
        assertFalse(LinkRouter.webViewTooOld("80.0.3987.162"));
        assertFalse(LinkRouter.webViewTooOld(null));
    }

    @Test public void restoredRouteIsSafe() {
        assertTrue(MainActivity.okHash("#/tv"));
        assertFalse(MainActivity.okHash("#setup=abcdefabcdefabcdef"));
        assertFalse(MainActivity.okHash("#pair=1234"));
        assertFalse(MainActivity.okHash("#/x?access_token=1"));
        assertFalse(MainActivity.okHash(""));
        assertFalse(MainActivity.okHash(null));
    }
    /** 11.14.x: Google's sign-in page goes to a browser app; the system's "no browser" stubs are no browser. */
    @Test public void googleAuthAndBrowserStubs() {
        assertTrue(LinkRouter.isGoogleAuth("https", "accounts.google.com", "/o/oauth2/v2/auth"));
        assertTrue(LinkRouter.isGoogleAuth("https", "accounts.google.com", "/o/oauth2/auth"));
        assertFalse(LinkRouter.isGoogleAuth("http", "accounts.google.com", "/o/oauth2/v2/auth"));
        assertFalse(LinkRouter.isGoogleAuth("https", "accounts.google.com.evil.io", "/o/oauth2/v2/auth"));
        assertFalse(LinkRouter.isGoogleAuth("https", "accounts.google.com", "/signin"));
        assertFalse(LinkRouter.isGoogleAuth("https", "accounts.google.com", null));
        assertTrue(LinkRouter.browserStub("com.google.android.tv.frameworkpackagestubs"));
        assertTrue(LinkRouter.browserStub("com.android.car.frameworkpackagestubs"));
        assertTrue(LinkRouter.browserStub(null));
        assertTrue(LinkRouter.browserStub(""));
        assertFalse(LinkRouter.browserStub("com.android.chrome"));
        assertFalse(LinkRouter.browserStub("org.mozilla.firefox"));
        assertFalse(LinkRouter.browserStub("com.android.browser"));
        assertEquals("ab12cd", LinkRouter.gdState("tnapp-ab12cd"));
        assertEquals("ab12cd", LinkRouter.gdState("ab12cd"));
        assertEquals("", LinkRouter.gdState("a\"b"));
        assertEquals("", LinkRouter.gdState(null));
    }

    // 24/12: the old WebView's early shell (MainActivity.bootScript, web/theme.js)
    @Test public void bootScriptAddress() {
        String H = "bennymat93.github.io";
        assertTrue(LinkRouter.isBootScript("https", H, "/TeleNova/web/__tnapp/shell.js", H));
        assertTrue(LinkRouter.isBootScript("https", H, "/TeleNova/__tnapp/shell.js", H));
        assertFalse(LinkRouter.isBootScript("http", H, "/TeleNova/web/__tnapp/shell.js", H));
        assertFalse(LinkRouter.isBootScript("https", "evil.example", "/TeleNova/web/__tnapp/shell.js", H));
        assertFalse(LinkRouter.isBootScript("https", H, "/Other/__tnapp/shell.js", H));
        assertFalse(LinkRouter.isBootScript("https", H, "/TeleNova/web/shell.js", H));
        assertFalse(LinkRouter.isBootScript("https", H, "/TeleNova/../x/__tnapp/shell.js", H));
        assertFalse(LinkRouter.isBootScript("https", H, null, H));
    }

    @Test public void bootKeyShape() {
        java.util.Random r = new java.util.Random(7);
        String a = LinkRouter.hexToken(r), b = LinkRouter.hexToken(r);
        assertTrue(a.matches("[0-9a-f]{32}"));      // web/theme.js accepts [a-z0-9]{8,64} only
        assertFalse(a.equals(b));
    }
}
