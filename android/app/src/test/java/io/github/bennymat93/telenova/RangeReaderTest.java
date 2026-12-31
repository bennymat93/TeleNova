package io.github.bennymat93.telenova;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.Collections;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;

/** RangeReader against a small HTTP server that can hang, cut, slow down or refuse. */
public class RangeReaderTest {
    private byte[] file;
    private ServerSocket ss;
    private final AtomicInteger conns = new AtomicInteger(), open = new AtomicInteger(), most = new AtomicInteger();
    private volatile long hangAt = -1, cutAt = -1;         // once, when a body reaches this byte
    private volatile int perConn;                          // bytes per second of one connection, 0 = no limit
    private volatile int maxConns = 99;
    private volatile boolean ranges = true, redirect;

    @Before public void up() throws Exception {
        RangeReader.forget(); RangeReader.needBps = 0;
        file = new byte[20 << 20];
        for (int i = 0; i < file.length; i++) file[i] = (byte) (i * 31 + (i >> 9));
        ss = new ServerSocket(0, 50, InetAddress.getLoopbackAddress());
        Thread t = new Thread(() -> { while (!ss.isClosed()) { try { Socket s = ss.accept(); Thread h = new Thread(() -> serve(s)); h.setDaemon(true); h.start(); } catch (IOException e) { return; } } });
        t.setDaemon(true); t.start();
    }
    @After public void down() throws Exception { ss.close(); }

    private void serve(Socket s) {
        boolean counted = false;
        try (Socket x = s) {
            BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream()));
            String line = in.readLine(), range = null, path = line.split(" ")[1];
            for (String l; (l = in.readLine()) != null && !l.isEmpty(); ) if (l.toLowerCase().startsWith("range:")) range = l.substring(6).trim();
            OutputStream out = s.getOutputStream();
            if (redirect && path.equals("/f")) { out.write("HTTP/1.1 302 Found\r\nLocation: /g\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".getBytes()); return; }
            conns.incrementAndGet(); counted = true;
            int now = open.incrementAndGet();
            most.accumulateAndGet(now, Math::max);
            if (now > maxConns) { out.write("HTTP/1.1 429 Too Many\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".getBytes()); return; }
            int a = 0, b = file.length - 1;
            if (range != null && ranges) { String[] r = range.substring(6).split("-"); a = Integer.parseInt(r[0]); if (r.length > 1) b = Math.min(b, Integer.parseInt(r[1])); }
            out.write(((range != null && ranges ? "HTTP/1.1 206 Partial\r\nContent-Range: bytes " + a + "-" + b + "/" + file.length : "HTTP/1.1 200 OK")
                    + "\r\nContent-Length: " + (b - a + 1) + "\r\nConnection: close\r\n\r\n").getBytes());
            int step = perConn > 0 ? Math.max(1024, perConn / 20) : 65536;
            for (int p = a; p <= b; p += step) {
                int n = Math.min(step, b - p + 1);
                if (hangAt >= p && hangAt < p + n) { hangAt = -1; out.flush(); Thread.sleep(30000); return; }
                if (cutAt >= p && cutAt < p + n) { cutAt = -1; return; }
                out.write(file, p, n);
                if (perConn > 0) Thread.sleep(50);
            }
            out.flush();
        } catch (Exception e) { /* the reader went away */ } finally { if (counted) open.decrementAndGet(); }
    }

    private RangeReader reader() { return new RangeReader("http://127.0.0.1:" + ss.getLocalPort() + "/f", Collections.emptyMap()); }
    private long all(RangeReader r, long from, long max) throws IOException {
        byte[] b = new byte[65536];
        long p = from, end = Math.min(file.length, from + max);
        while (p < end) {
            int n = r.read(b, 0, (int) Math.min(b.length, end - p));
            if (n < 0) break;
            for (int i = 0; i < n; i++) if (b[i] != file[(int) p + i]) throw new AssertionError("wrong byte at " + (p + i));
            p += n;
        }
        return p - from;
    }

    @Test public void wholeFileOnOneConnection() throws Exception {
        RangeReader r = reader();
        assertEquals(file.length, r.open(0));
        assertEquals(file.length, all(r, 0, file.length));
        assertEquals(-1, r.read(new byte[10], 0, 10));
        assertEquals(1, conns.get());
        r.close();
    }

    @Test public void aSilentConnectionIsReplacedWithinSeconds() throws Exception {
        hangAt = 5_000_000;
        RangeReader r = reader();
        r.open(0);
        long t = System.nanoTime();
        assertEquals(file.length, all(r, 0, file.length));
        long ms = (System.nanoTime() - t) / 1_000_000;
        assertTrue("took " + ms, ms >= 3500 && ms < 7000);
        assertEquals(2, conns.get());
        r.close();
    }

    @Test public void aCutConnectionGoesOn() throws Exception {
        cutAt = 7_000_000; redirect = true;
        RangeReader r = reader();
        assertEquals(file.length - 1000, r.open(1000));
        assertEquals(file.length - 1000, all(r, 1000, file.length));
        r.close();
    }

    @Test public void aServerWithoutRanges() throws Exception {
        ranges = false;
        RangeReader r = reader();
        assertEquals(file.length - 70000, r.open(70000));
        assertFalse(r.ranged());
        assertEquals(1 << 20, all(r, 70000, 1 << 20));
        r.close();
    }

    @Test public void theServersRefusalIsReported() throws Exception {
        maxConns = 0;
        try { reader().open(0); fail(); } catch (RangeReader.Status e) { assertEquals(429, e.code); }
    }

    @Test public void aLineSlowerThanTheFilmGetsMoreConnections() throws Exception {
        perConn = 500_000; RangeReader.needBps = 8_000_000;            // 4 Mbit/s a connection, the film needs 8
        RangeReader r = reader();
        r.open(0);
        long t = System.nanoTime();
        assertEquals(12 << 20, all(r, 0, 12 << 20));
        double s = (System.nanoTime() - t) / 1e9;
        assertTrue("one connection needs 25 s, took " + s, s < 17);
        assertTrue(r.boosted());
        assertTrue(most.get() >= 3);
        r.close();
    }

    @Test public void aHostThatRefusesSeveralGoesBackToOne() throws Exception {
        perConn = 500_000; RangeReader.needBps = 8_000_000; maxConns = 1;
        RangeReader r = reader();
        r.open(0);
        assertEquals(5 << 20, all(r, 0, 5 << 20));
        assertFalse(r.boosted());
        r.close();
        int n = conns.get();
        r = reader(); r.open(0); all(r, 0, 4 << 20);                     // and it is not asked again
        assertFalse(r.boosted());
        assertTrue(conns.get() <= n + 3);                              // (the closed one may still be counted there: a retry)
        r.close();
    }
}
