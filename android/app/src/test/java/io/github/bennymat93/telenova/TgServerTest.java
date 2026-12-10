package io.github.bennymat93.telenova;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Arrays;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;

public class TgServerTest {
    private byte[] file;
    private TgServer srv;
    private final AtomicInteger asks = new AtomicInteger();
    private volatile boolean pageFails;

    @Before public void up() throws Exception {
        file = new byte[2 * TgServer.CHUNK + 12345];
        for (int i = 0; i < file.length; i++) file[i] = (byte) (i * 31 + (i >> 8));
        // the "page": reads the range out of the file and POSTs it to the push address (what TNNPlay.tgRead does)
        srv = new TgServer((key, start, end, pushUrl) -> {
            asks.incrementAndGet();
            new Thread(() -> {
                try {
                    HttpURLConnection c = (HttpURLConnection) new URL(pageFails ? pushUrl + "?e=1" : pushUrl).openConnection();
                    c.setRequestMethod("POST");
                    c.setDoOutput(true);
                    byte[] b = pageFails ? new byte[0] : Arrays.copyOfRange(file, (int) start, (int) end + 1);
                    c.setFixedLengthStreamingMode(b.length);
                    try (OutputStream o = c.getOutputStream()) { o.write(b); }
                    assertEquals(204, c.getResponseCode());
                } catch (Exception e) { /* the test sees the missing bytes */ }
            }).start();
        });
    }

    @After public void down() { srv.stop(); }

    private static byte[] read(HttpURLConnection c) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (InputStream in = c.getInputStream()) {
            byte[] b = new byte[65536];
            int n;
            while ((n = in.read(b)) > 0) out.write(b, 0, n);
        }
        return out.toByteArray();
    }

    private HttpURLConnection get(String url, String range) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setReadTimeout(20000);
        if (range != null) c.setRequestProperty("Range", range);
        return c;
    }

    @Test public void wholeFileWithoutRange() throws Exception {
        String u = srv.open("k1", file.length, "video/x-matroska", "Movie.MKV");
        assertTrue(u.endsWith(".mkv"));
        HttpURLConnection c = get(u, null);
        assertEquals(200, c.getResponseCode());
        assertEquals("video/x-matroska", c.getContentType());
        assertArrayEquals(file, read(c));
        assertEquals(3, asks.get());                          // 3 chunks of 1 MiB
    }

    @Test public void rangeInTheMiddle() throws Exception {
        String u = srv.open("k1", file.length, "video/mp4", "a.mp4");
        long a = TgServer.CHUNK - 100, b = TgServer.CHUNK + 200;
        HttpURLConnection c = get(u, "bytes=" + a + "-" + b);
        assertEquals(206, c.getResponseCode());
        assertEquals("bytes " + a + "-" + b + "/" + file.length, c.getHeaderField("Content-Range"));
        assertArrayEquals(Arrays.copyOfRange(file, (int) a, (int) b + 1), read(c));
    }

    @Test public void openEndedAndSuffix() throws Exception {
        String u = srv.open("k1", file.length, "", "");
        HttpURLConnection c = get(u, "bytes=" + (file.length - 5000) + "-");
        assertEquals(206, c.getResponseCode());
        assertArrayEquals(Arrays.copyOfRange(file, file.length - 5000, file.length), read(c));
        c = get(u, "bytes=-777");
        assertEquals(206, c.getResponseCode());
        assertArrayEquals(Arrays.copyOfRange(file, file.length - 777, file.length), read(c));
        assertEquals("application/octet-stream", get(u, "bytes=0-0").getContentType());
    }

    @Test public void notSatisfiableAndUnknown() throws Exception {
        String u = srv.open("k1", file.length, "video/mp4", "a.mp4");
        assertEquals(416, get(u, "bytes=" + file.length + "-").getResponseCode());
        assertEquals(404, get(u.replaceAll("/tg/[0-9a-f]{32}", "/tg/" + "0".repeat(32)), null).getResponseCode());
        srv.close(u);
        assertEquals(404, get(u, null).getResponseCode());
    }

    @Test public void headAnswersTheSize() throws Exception {
        String u = srv.open("k1", file.length, "video/mp4", "a.mp4");
        HttpURLConnection c = get(u, null);
        c.setRequestMethod("HEAD");
        assertEquals(200, c.getResponseCode());
        assertEquals(file.length, c.getContentLengthLong());
        assertEquals(0, asks.get());
    }

    @Test public void pageCannotReadEndsTheBodyShort() throws Exception {
        pageFails = true;
        String u = srv.open("k1", file.length, "video/mp4", "a.mp4");
        HttpURLConnection c = get(u, "bytes=0-99");
        assertEquals(206, c.getResponseCode());
        try { byte[] got = read(c); assertTrue(got.length < 100); } catch (IOException e) { /* a truncated body is an error to the reader: also right */ }
    }

    @Test public void foreignHostAndUnknownPushAreRefused() throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL("http://127.0.0.1:" + srv.port + "/push/" + "a".repeat(32)).openConnection();
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        c.setFixedLengthStreamingMode(1);
        try (OutputStream o = c.getOutputStream()) { o.write(1); }
        assertEquals(404, c.getResponseCode());
        try (java.net.Socket so = new java.net.Socket("127.0.0.1", srv.port)) {                // a rebinding page: its own name in Host
            so.getOutputStream().write("GET /tg/x HTTP/1.1\r\nHost: evil.example\r\n\r\n".getBytes("ISO-8859-1"));
            so.setSoTimeout(5000);
            String first = new java.io.BufferedReader(new java.io.InputStreamReader(so.getInputStream(), "ISO-8859-1")).readLine();
            assertTrue(first, first.contains("403"));
        }
    }

    @Test public void preflightAllowsThePage() throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL("http://127.0.0.1:" + srv.port + "/push/" + "a".repeat(32)).openConnection();
        c.setRequestMethod("OPTIONS");
        assertEquals(204, c.getResponseCode());
        assertEquals("*", c.getHeaderField("Access-Control-Allow-Origin"));
        assertEquals("true", c.getHeaderField("Access-Control-Allow-Private-Network"));
    }

    @Test public void pureHelpers() {
        assertEquals(".mkv", TgServer.ext("A B.MKV"));
        assertEquals("", TgServer.ext("noext"));
        assertEquals("", TgServer.ext("x.toolongext"));
        assertEquals("", TgServer.ext("x.m/v"));
        String t = "0123456789abcdef0123456789abcdef";
        assertEquals(t, TgServer.tokenOf("http://127.0.0.1:5/tg/" + t + ".mkv"));
        assertNull(TgServer.tokenOf("/tg/short"));
        assertNull(TgServer.tokenOf(null));
        assertArrayEquals(new long[]{0, 99}, TgServer.range(null, 100));
        assertArrayEquals(new long[]{10, 99}, TgServer.range("bytes=10-", 100));
        assertArrayEquals(new long[]{10, 99}, TgServer.range("bytes=10-5000", 100));
        assertArrayEquals(new long[]{90, 99}, TgServer.range("bytes=-10", 100));
        assertArrayEquals(new long[]{0, 99}, TgServer.range("bytes=-1000", 100));
        assertNull(TgServer.range("bytes=100-", 100));
        assertNull(TgServer.range("bytes=50-10", 100));
        assertNull(TgServer.range("bytes=0-1", 0));
        assertArrayEquals(new long[]{0, 99}, TgServer.range("bytes=0-1,5-6", 100));
        assertArrayEquals(new long[]{0, 99}, TgServer.range("items=1", 100));
    }
}
