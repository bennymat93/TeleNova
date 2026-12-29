package io.github.bennymat93.telenova;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.junit.Assume.assumeTrue;

import org.json.JSONObject;
import org.junit.Test;
import org.libtorrent4j.SessionManager;
import org.libtorrent4j.SessionParams;
import org.libtorrent4j.SettingsPack;
import org.libtorrent4j.TorrentBuilder;
import org.libtorrent4j.TorrentInfo;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Random;

/** 11.16.0: what is fetched first, and a real download between two sessions on this machine (Linux x86_64: GitHub, the cloud). */
public class TorrentCoreTest {
    @Test public void plan_onlyAroundTheReader() {
        int[] p = TorrentCore.plan(100, 10, 89, new int[]{40}, 20, 2);
        assertEquals(0, p[9]); assertEquals(0, p[39]); assertEquals(7, p[40]); assertEquals(7, p[43]); assertEquals(6, p[44]); assertEquals(4, p[60]); assertEquals(0, p[61]);
        assertEquals("the index at the end", 6, p[89]); assertEquals(6, p[88]); assertEquals(0, p[87]); assertEquals("another file", 0, p[90]);
        int[] two = TorrentCore.plan(100, 0, 99, new int[]{0, 95}, 10, 1);
        assertEquals(7, two[0]); assertEquals(7, two[95]); assertEquals(0, two[50]);
    }

    @Test public void mimeByName() { assertEquals("video/x-matroska", TorrentCore.mime("A.b.MKV")); assertEquals("video/mp4", TorrentCore.mime("x.mp4")); }

    private static boolean engine(File tmp) {
        try (InputStream in = TorrentCoreTest.class.getResourceAsStream("/lib/x86_64/libtorrent4j.so")) {
            if (in == null || !System.getProperty("os.arch").matches("amd64|x86_64")) return false;
            File so = new File(tmp, "libtorrent4j.so");
            Files.copy(in, so.toPath());
            System.setProperty("libtorrent4j.jni.path", so.getAbsolutePath());
            return TorrentCore.available();
        } catch (Throwable t) { return false; }
    }

    private static byte[] get(String url, String range) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection(java.net.Proxy.NO_PROXY);
        if (range != null) c.setRequestProperty("Range", range);
        c.setReadTimeout(60000);
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        byte[] b = new byte[65536];
        try (InputStream in = c.getInputStream()) { for (int n; (n = in.read(b)) > 0; ) o.write(b, 0, n); }
        return o.toByteArray();
    }

    @Test(timeout = 120000) public void aFileOfATorrentIsServedWhileItDownloads() throws Exception {
        File tmp = Files.createTempDirectory("tor").toFile();
        assumeTrue("no libtorrent for this machine", engine(tmp));
        File src = new File(tmp, "src/Pack"); assertTrue(src.mkdirs());
        byte[] film = new byte[24 << 20], other = new byte[8 << 20];
        new Random(5).nextBytes(film); new Random(6).nextBytes(other);
        Files.write(new File(src, "a.nfo").toPath(), Arrays.copyOf(other, 1000));
        Files.write(new File(src, "Show.S01E01.mkv").toPath(), film);
        Files.write(new File(src, "Show.S01E02.mkv").toPath(), other);
        byte[] tor = new TorrentBuilder().path(src).pieceSize(256 * 1024).flags(TorrentBuilder.V1_ONLY).generate().entry().bencode();
        TorrentInfo ti = new TorrentInfo(tor);
        SettingsPack p = new SettingsPack();
        p.listenInterfaces("127.0.0.1:0"); p.setEnableDht(false); p.setEnableLsd(false);
        SessionManager seed = new SessionManager(false);
        seed.start(new SessionParams(p));
        TorrentCore core = new TorrentCore(new File(tmp, "cache"));
        try {
            seed.download(ti, src.getParentFile());
            int port = 0;
            for (int i = 0; i < 100 && port == 0; i++) { Thread.sleep(50); port = seed.swig().listen_port(); }
            String link = "magnet:?xt=urn:btih:" + ti.infoHash().toHex() + "&x.pe=127.0.0.1:" + port;
            JSONObject m = core.call(new JSONObject().put("do", "meta").put("link", link).put("ms", 30000));
            assertEquals(m.toString(), 3, m.getJSONArray("files").length());
            int idx = -1;
            for (int i = 0; i < 3; i++) if (m.getJSONArray("files").getJSONObject(i).getString("name").endsWith("E01.mkv")) idx = i;
            String hash = m.getString("hash");
            JSONObject o = core.call(new JSONObject().put("do", "open").put("hash", hash).put("idx", idx));
            assertEquals(o.toString(), film.length, o.getLong("size"));
            JSONObject st = null;
            for (int i = 0; i < 300; i++) { st = core.call(new JSONObject().put("do", "stat").put("hash", hash)); if (st.getBoolean("ready")) break; Thread.sleep(50); }
            assertTrue(String.valueOf(st), st.getBoolean("ready"));
            String url = o.getString("url");
            assertArrayEquals("a jump into the middle", Arrays.copyOfRange(film, 15000001, 15300001), get(url, "bytes=15000001-15300000"));
            assertArrayEquals("the end", Arrays.copyOfRange(film, film.length - 5000, film.length), get(url, "bytes=-5000"));
            assertArrayEquals("the whole file", film, get(url, null));
            int code = ((HttpURLConnection) new URL(url.replaceAll("/tor/[0-9a-f]{8}", "/tor/00000000")).openConnection(java.net.Proxy.NO_PROXY)).getResponseCode();
            assertEquals("another token", 404, code);
            long kept = 0; File e2 = new File(tmp, "cache/" + hash + "/Pack/Show.S01E02.mkv");
            if (e2.exists()) { byte[] g = Files.readAllBytes(e2.toPath()); for (int i = 1 << 20; i < g.length - 256 * 1024; i++) if (g[i] != 0) kept++; }
            assertEquals("the other episode is not downloaded", 0, kept);
            assertEquals("gone", core.call(new JSONObject().put("do", "open").put("hash", "00").put("idx", 0)).getString("error"));
            core.call(new JSONObject().put("do", "close").put("hash", hash));
            File dir = new File(tmp, "cache/" + hash);
            for (int i = 0; i < 100 && dir.exists(); i++) Thread.sleep(50);
            assertFalse("the pieces are deleted", dir.exists());
        } finally { core.stop(); seed.stop(); TorrentCore.wipe(tmp); }
    }

    @Test(timeout = 20000) public void nobodyThere_isSaid() throws Exception {
        File tmp = Files.createTempDirectory("tor").toFile();
        assumeTrue("no libtorrent for this machine", engine(tmp));
        TorrentCore core = new TorrentCore(new File(tmp, "cache"));
        try { assertEquals("timeout", core.call(new JSONObject().put("do", "meta").put("link", "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567").put("ms", 1500)).getString("error")); }
        finally { core.stop(); TorrentCore.wipe(tmp); }
    }
}
