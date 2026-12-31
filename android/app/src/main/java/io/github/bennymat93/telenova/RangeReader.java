package io.github.bennymat93.telenova;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayDeque;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/**
 * 12.0: how the app's player reads one file over HTTP (Real-Debrid and any other host that serves ranges). Media3's own
 * reader holds one connection: when it hangs, the film waits the whole read timeout (20 s) before another is tried, and a
 * host that limits each connection limits the film. Here:
 *  - the start is one plain connection, as before (nothing is slower);
 *  - a connection that goes silent for STALL_MS[0] is replaced by a new one from the same byte (then 6 s, 9 s ...; the same for a server that does not answer), and
 *    one that ends early is continued; the player hears of it only when all of them failed;
 *  - when the line is slower than the film needs (needBps, told by the player), the next pieces are read over CONNS
 *    connections side by side. It is kept only when it really is faster, and never tried again on a host that refuses it.
 * No android.* classes: JVM test RangeReaderTest. One reader is used by one thread (Media3's loader).
 */
final class RangeReader {
    static final int CONNECT_MS = 8000;
    static final int[] STALL_MS = {4000, 6000, 9000, 12000};
    static final int CONNS = 3, PIECE = 2 << 20;
    static final long SLOW_FOR_MS = 5000, TRY_MS = 9000;

    /** the server's own answer that is not a file */
    static final class Status extends IOException {
        final int code; final String text; final Map<String, List<String>> headers;
        Status(int code, String text, Map<String, List<String>> headers) { super("HTTP " + code); this.code = code; this.text = text; this.headers = headers; }
    }

    /** hosts that refused, or gained nothing from, several connections (this run of the app) */
    private static final Set<String> single = ConcurrentHashMap.newKeySet();
    static void forget() { single.clear(); }

    /** bits per second this film needs (size / length, set by the player once both are known); 0 = unknown */
    static volatile long needBps;
    /** diagnostics for the fault log: connections replaced, times several were used */
    static volatile int replaced, boosts;

    private final String asked;
    private final Map<String, String> headers;
    private String at;                               // the address after redirects
    private long pos, size = -1;                     // next byte to hand over; the file's size (-1 unknown)
    private boolean ranges;                          // the server answers ranges
    private HttpURLConnection con;
    private InputStream in;
    private Map<String, List<String>> answer;
    private volatile boolean closed;

    // several connections
    private ExecutorService pool;
    private final ArrayDeque<Future<byte[]>> pieces = new ArrayDeque<>();
    private final ArrayDeque<Long> starts = new ArrayDeque<>();
    private final Set<HttpURLConnection> cons = ConcurrentHashMap.newKeySet();
    private long nextPiece;
    private byte[] cur; private int curAt;
    private long boostAt, boostBytes, boostWait;

    // the line's speed: bytes over the time spent waiting inside read() (a full buffer does not count as a slow line)
    private long waitNs, waited, slowMs;
    private double oneBps;

    RangeReader(String url, Map<String, String> headers) { this.asked = url; this.at = url; this.headers = headers; }

    /** opens at `from`; -> the bytes from there to the end, or -1 when the server does not say */
    long open(long from) throws IOException {
        pos = from;
        IOException last = null;
        for (int tries = 0; con == null; tries++) {
            if (closed || tries > 2) throw last == null ? new IOException("closed") : last;
            try { connect(from, tries); } catch (Status e) {
                if (tries > 1 || (e.code != 429 && e.code != 503)) throw e;
                last = e;
                rest(500L * (tries + 1));                // a jump closes one connection and opens the next
            } catch (java.net.SocketTimeoutException e) { last = e; replaced++; }
        }
        return size < 0 ? -1 : size - from;
    }

    String url() { return at; }
    long size() { return size; }
    boolean ranged() { return ranges; }
    boolean boosted() { return pool != null; }
    Map<String, List<String>> headers() { return answer; }

    int read(byte[] b, int off, int len) throws IOException {
        if (len == 0) return 0;
        if (size >= 0 && pos >= size) return -1;
        long t = System.nanoTime();
        int n = pool != null || cur != null ? readPieces(b, off, len) : readOne(b, off, len);
        long d = System.nanoTime() - t;
        if (n > 0) { pos += n; meter(n, d); }
        return n;
    }

    // ------------------------------------------------------------------ one connection
    private int readOne(byte[] b, int off, int len) throws IOException {
        IOException last = null;
        for (int tries = 0; ; tries++) {
            if (closed) throw new IOException("closed");
            try {
                if (in == null) connect(pos, tries);
                int n = in.read(b, off, len);
                if (n > 0) return n;
                if (size < 0 || pos >= size) return -1;
                last = new IOException("ended early at " + pos + " of " + size);
            } catch (Status e) {
                // an address made for one visit (a redirect that expired): once more from the first address
                if (tries == 0 && !at.equals(asked)) { at = asked; last = e; }
                // "too many": the connections just closed are still counted there for a moment
                else if ((e.code == 429 || e.code == 503) && tries < 3) { last = e; rest(700L * (tries + 1)); }
                else throw e;
            } catch (IOException e) { last = e; }
            if (closed || !ranges || tries >= STALL_MS.length) throw last;
            drop();
            replaced++;
        }
    }

    private static void rest(long ms) throws IOException {
        try { Thread.sleep(ms); } catch (InterruptedException e) { throw new java.io.InterruptedIOException(); }
    }

    private void connect(long from, int tries) throws IOException {
        Object[] r = dial(from, -1, STALL_MS[Math.min(tries, STALL_MS.length - 1)]);
        con = (HttpURLConnection) r[0]; in = (InputStream) r[1];
        answer = con.getHeaderFields();
    }

    /** -> {connection, body}; follows redirects between http and https too (HttpURLConnection does not) */
    private Object[] dial(long from, long to, int silentMs) throws IOException {
        String u = at;
        for (int hop = 0; hop < 12; hop++) {
            HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection();
            cons.add(c);
            boolean ok = false;
            try {
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(CONNECT_MS);
                c.setReadTimeout(silentMs);               // (it cannot be changed once the answer is being read)
                for (Map.Entry<String, String> h : headers.entrySet()) c.setRequestProperty(h.getKey(), h.getValue());
                c.setRequestProperty("Accept-Encoding", "identity");
                if (from > 0 || to >= 0 || ranges) c.setRequestProperty("Range", "bytes=" + from + "-" + (to >= 0 ? String.valueOf(to) : ""));
                else c.setRequestProperty("Range", "bytes=0-");
                int code = c.getResponseCode();
                if (code >= 300 && code < 400 && c.getHeaderField("Location") != null) {
                    u = new URL(new URL(u), c.getHeaderField("Location")).toString();
                    if (!u.startsWith("http://") && !u.startsWith("https://")) throw new IOException("redirect to " + u.split(":")[0]);
                    continue;
                }
                if (code != 200 && code != 206) throw new Status(code, c.getResponseMessage(), c.getHeaderFields());
                if (code == 206) {
                    long total = total(c.getHeaderField("Content-Range"));
                    ranges = true;
                    if (total > 0) size = total;
                    else if (size < 0 && to < 0) { long l = length(c); if (l >= 0) size = from + l; }
                } else {
                    if (to >= 0) throw new Status(code, "no ranges", c.getHeaderFields());
                    long l = length(c);
                    if (l >= 0) size = l;
                    skip(c.getInputStream(), from);              // a server without ranges: the bytes before it are read past
                }
                InputStream s = c.getInputStream();
                at = u;
                ok = true;
                return new Object[]{c, s};
            } finally { if (!ok) { cons.remove(c); c.disconnect(); } }
        }
        throw new IOException("too many redirects");
    }

    private static long length(HttpURLConnection c) {
        try { return Long.parseLong(String.valueOf(c.getHeaderField("Content-Length")).trim()); } catch (NumberFormatException e) { return -1; }
    }

    /** "bytes 0-99/1234" -> 1234; -1 when it does not say */
    static long total(String contentRange) {
        if (contentRange == null) return -1;
        int i = contentRange.lastIndexOf('/');
        try { return i < 0 ? -1 : Long.parseLong(contentRange.substring(i + 1).trim()); } catch (NumberFormatException e) { return -1; }
    }

    private static void skip(InputStream in, long n) throws IOException {
        byte[] b = new byte[65536];
        while (n > 0) { int r = in.read(b, 0, (int) Math.min(b.length, n)); if (r < 0) throw new IOException("past the end"); n -= r; }
    }

    private void drop() {
        HttpURLConnection c = con;
        con = null; in = null;
        if (c != null) { cons.remove(c); try { c.disconnect(); } catch (RuntimeException e) { /* closing */ } }
    }

    // ------------------------------------------------------------------ is the line keeping up?
    private void meter(int n, long ns) {
        waited += n; waitNs += ns;
        if (waitNs < 1_000_000_000L) return;
        double bps = waited * 8e9 / waitNs;
        long ms = waitNs / 1_000_000L;
        waited = 0; waitNs = 0;
        long need = needBps;
        if (pool == null) {
            oneBps = oneBps == 0 ? bps : oneBps * 0.6 + bps * 0.4;
            slowMs = need > 0 && bps < need * 1.3 ? slowMs + ms : 0;
            if (slowMs >= SLOW_FOR_MS && ranges && size > 0 && size - pos > 4L * PIECE && !single.contains(host())) boost();
        }
    }

    private String host() { try { return new URL(at).getHost(); } catch (IOException e) { return at; } }

    // ------------------------------------------------------------------ several connections
    private void boost() {
        drop();
        boosts++;
        pool = Executors.newFixedThreadPool(CONNS, r -> { Thread t = new Thread(r, "tn-range"); t.setDaemon(true); return t; });
        nextPiece = pos; cur = null; curAt = 0;
        boostAt = System.nanoTime(); boostBytes = 0; boostWait = 0;
        fill();
    }

    private void fill() {
        while (pieces.size() < CONNS + 1 && nextPiece < size) {
            final long a = nextPiece, b = Math.min(size, a + PIECE) - 1;
            starts.add(a);
            pieces.add(pool.submit(() -> piece(a, b)));
            nextPiece = b + 1;
        }
    }

    private byte[] piece(long a, long b) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream((int) (b - a + 1));
        byte[] buf = new byte[65536];
        IOException last = null;
        for (int tries = 0; tries < STALL_MS.length && !closed; tries++) {
            HttpURLConnection c = null;
            try {
                Object[] r = dial(a + out.size(), b, STALL_MS[tries]);
                c = (HttpURLConnection) r[0];
                InputStream s = (InputStream) r[1];
                int n;
                while (a + out.size() <= b && (n = s.read(buf, 0, (int) Math.min(buf.length, b - a + 1 - out.size()))) > 0) out.write(buf, 0, n);
                if (a + out.size() > b) return out.toByteArray();
                last = new IOException("piece ended early");
            } catch (Status e) { throw e; } catch (IOException e) { last = e; replaced++; } finally {
                if (c != null) { cons.remove(c); c.disconnect(); }
            }
        }
        throw last == null ? new IOException("closed") : last;
    }

    private int readPieces(byte[] b, int off, int len) throws IOException {
        if (cur == null || curAt >= cur.length) {
            fill();
            Future<byte[]> f = pieces.poll();
            starts.poll();
            if (f == null) return -1;
            long t = System.nanoTime();
            try { cur = f.get(45, TimeUnit.SECONDS); curAt = 0; } catch (InterruptedException e) {
                throw new java.io.InterruptedIOException();
            } catch (java.util.concurrent.ExecutionException | TimeoutException e) {
                // refused or broken: one connection again, from the byte the film is at
                back(e.getCause() instanceof Status);
                return readOne(b, off, len);
            }
            fill();
            boostBytes += cur.length;
            boostWait += System.nanoTime() - t;
            if (boostAt != 0 && (System.nanoTime() - boostAt) / 1_000_000L > TRY_MS) {
                // (over the time the film waited for them: a player whose buffer is full does not make a line slow)
                boolean better = boostBytes * 8e9 / Math.max(1, boostWait) > oneBps * 1.15;
                boostAt = 0;
                if (!better) { byte[] keep = cur; back(true); cur = keep; }
            }
        }
        int n = Math.min(len, cur.length - curAt);
        System.arraycopy(cur, curAt, b, off, n);
        curAt += n;
        if (pool == null && curAt >= cur.length) cur = null;
        return n;
    }

    /** one connection again; never = this host is not asked for several any more */
    private void back(boolean never) {
        if (never) single.add(host());
        stopPieces();
        cur = null; curAt = 0; slowMs = 0;
    }

    private void stopPieces() {
        ExecutorService p = pool;
        pool = null;
        for (Future<byte[]> f : pieces) f.cancel(true);
        pieces.clear(); starts.clear();
        if (p != null) p.shutdownNow();
        for (HttpURLConnection c : cons) if (c != con) { try { c.disconnect(); } catch (RuntimeException e) { /* closing */ } cons.remove(c); }
    }

    void close() {
        closed = true;
        stopPieces();
        drop();
        for (HttpURLConnection c : cons) { try { c.disconnect(); } catch (RuntimeException e) { /* closing */ } }
        cons.clear();
    }
}
