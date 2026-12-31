package io.github.bennymat93.telenova;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * 10.0.2: Telegram files in the app's own player (caps tg:true of web/nativeplay.js). Telegram bytes live in the PAGE
 * (its session, its parts cache, its flood queue); the player is native. This is the bridge between them: a tiny HTTP
 * server on 127.0.0.1 (this device only) that Media3 reads like any other address.
 *
 *   player -> GET /tg/<token>[.ext]  Range: bytes=a-b
 *   server -> asks the page (Asker): TNNPlay.tgRead(key, start, end, {push: "http://127.0.0.1:<port>/push/<id>"})
 *   page   -> POST /push/<id>        the bytes of that range   (POST /push/<id>?e=1 = it could not read them)
 *   server -> answers the player with 206 + the bytes, one chunk after the other, the next chunk already asked for
 *
 * No android.* classes: the JVM unit test (TgServerTest) runs the whole loop. Nothing leaves the device; tokens and push
 * ids are 128-bit random, the socket is bound to the loopback address only, and a stream is gone when its player closes.
 */
final class TgServer {
    /** Asks the page for bytes start..end (inclusive) of a stream; the page answers by POSTing them to pushUrl. */
    interface Asker { void ask(String key, long start, long end, String pushUrl); }

    static final int CHUNK = 1 << 20;                 // one request to the page = 1 MiB (its own parts cache is of this order)
    static final int PART = 1 << 19;                  // a Telegram part of web/tgplay.js
    static final int AHEAD = 2;                       // pieces asked for behind the one being written
    static final int MAX_PUSH = 4 << 20;              // a push bigger than this is refused
    static final long WAIT_MS = 90000;                // a Telegram flood wait can take this long; then the player gets an error

    private static final class Stream {
        final String key, mime; final long size;
        Stream(String key, long size, String mime) { this.key = key; this.size = size; this.mime = mime; }
    }

    private static final class Pending {
        final CountDownLatch done = new CountDownLatch(1);
        volatile byte[] data;
        volatile boolean failed;
    }

    final int port;
    private final ServerSocket ss;
    private final Asker asker;
    private final ExecutorService pool = Executors.newCachedThreadPool(r -> { Thread t = new Thread(r, "tn-tgsrv"); t.setDaemon(true); return t; });
    private final Map<String, Stream> streams = new ConcurrentHashMap<>();
    private final Map<String, Pending> pending = new ConcurrentHashMap<>();
    private final SecureRandom rnd = new SecureRandom();
    private volatile boolean stopped;

    TgServer(Asker asker) throws IOException {
        this.asker = asker;
        ss = new ServerSocket(0, 16, InetAddress.getByAddress(new byte[]{127, 0, 0, 1}));
        port = ss.getLocalPort();
        Thread t = new Thread(this::acceptLoop, "tn-tgsrv-accept");
        t.setDaemon(true);
        t.start();
    }

    /** A stream of the page (key from web/tgplay.js) -> the address the player opens. */
    String open(String key, long size, String mime, String name) {
        String token = hex(16);
        streams.put(token, new Stream(key, size, mime == null || mime.isEmpty() ? "application/octet-stream" : mime));
        return "http://127.0.0.1:" + port + "/tg/" + token + ext(name);
    }

    void close(String url) {
        String t = tokenOf(url);
        if (t != null) streams.remove(t);
    }

    void stop() {
        stopped = true;
        streams.clear();
        for (Pending p : pending.values()) { p.failed = true; p.done.countDown(); }
        pending.clear();
        try { ss.close(); } catch (IOException e) { /* closing */ }
        pool.shutdownNow();
    }

    boolean hasStreams() { return !streams.isEmpty(); }

    // ------------------------------------------------------------------ pure helpers (unit-tested)

    /** ".mkv" of a file name (letters / digits, up to 5), else "" - a player sniffs better with an extension. */
    static String ext(String name) {
        if (name == null) return "";
        int d = name.lastIndexOf('.');
        if (d < 0 || name.length() - d > 6) return "";
        String e = name.substring(d).toLowerCase(Locale.ROOT);
        return e.matches("\\.[a-z0-9]{1,5}") ? e : "";
    }

    /** the token (32 hex) in "http://127.0.0.1:p/tg/<token>[.ext]" or in the path "/tg/<token>..."; null when none */
    static String tokenOf(String urlOrPath) {
        if (urlOrPath == null) return null;
        int i = urlOrPath.indexOf("/tg/");
        if (i < 0) return null;
        String r = urlOrPath.substring(i + 4);
        return r.length() >= 32 && r.substring(0, 32).matches("[0-9a-f]{32}") ? r.substring(0, 32) : null;
    }

    /** Range header -> {start, end} inclusive; none / unreadable = the whole file; null = not satisfiable (416). */
    static long[] range(String header, long size) {
        if (size <= 0) return null;
        long[] all = {0, size - 1};
        if (header == null || header.trim().isEmpty()) return all;
        String s = header.trim().toLowerCase(Locale.ROOT);
        if (!s.startsWith("bytes=") || s.indexOf(',') >= 0) return all;
        String r = s.substring(6).trim();
        int d = r.indexOf('-');
        if (d < 0) return all;
        try {
            String a = r.substring(0, d).trim(), b = r.substring(d + 1).trim();
            long st, en;
            if (a.isEmpty()) {
                long n = Long.parseLong(b);
                if (n <= 0) return null;
                st = Math.max(0, size - n); en = size - 1;
            } else {
                st = Long.parseLong(a);
                en = b.isEmpty() ? size - 1 : Math.min(Long.parseLong(b), size - 1);
            }
            if (st < 0 || st >= size || en < st) return null;
            return new long[]{st, en};
        } catch (NumberFormatException e) { return all; }
    }

    /** the last byte of the piece that starts at `at` of a read from `first` to `last`: the first piece ends with the
     *  Telegram part it starts in (with the next one when under 64 KB is left of it), the others are CHUNK long */
    static long pieceEnd(long at, long first, long last) {
        if (at != first) return Math.min(last, at + CHUNK - 1);
        long e = (at / PART + 1) * PART - 1;
        if (e - at + 1 < 65536) e += PART;
        return Math.min(last, e);
    }

    // ------------------------------------------------------------------ server

    private void acceptLoop() {
        while (!stopped) {
            try {
                final Socket s = ss.accept();
                pool.execute(() -> serve(s));
            } catch (IOException e) {
                if (stopped) return;
            } catch (RuntimeException e) {
                return;                                  // the pool was shut down
            }
        }
    }

    private String hex(int bytes) {
        byte[] b = new byte[bytes];
        rnd.nextBytes(b);
        StringBuilder sb = new StringBuilder();
        for (byte x : b) sb.append(String.format(Locale.ROOT, "%02x", x));
        return sb.toString();
    }

    static String readLine(InputStream in) throws IOException {
        StringBuilder sb = new StringBuilder();
        int c;
        while ((c = in.read()) >= 0) {
            if (c == '\n') break;
            if (c != '\r') sb.append((char) c);
            if (sb.length() > 8192) throw new IOException("line");
        }
        return c < 0 && sb.length() == 0 ? null : sb.toString();
    }

    private static final String CORS = "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Private-Network: true\r\nAccess-Control-Expose-Headers: *\r\n";

    static void head(OutputStream out, int code, String text, String extra) throws IOException {
        out.write(("HTTP/1.1 " + code + " " + text + "\r\n" + CORS + "Connection: close\r\n" + extra + "\r\n").getBytes(StandardCharsets.ISO_8859_1));
        out.flush();
    }

    private void serve(Socket s) {
        try {
            s.setSoTimeout(30000);
            s.setTcpNoDelay(true);
            InputStream in = new BufferedInputStream(s.getInputStream(), 8192);
            OutputStream out = s.getOutputStream();
            String line = readLine(in);
            if (line == null) return;
            String[] rl = line.split(" ");
            if (rl.length < 2) { head(out, 400, "Bad Request", "Content-Length: 0\r\n"); return; }
            Map<String, String> h = new HashMap<>();
            for (int i = 0; i < 64; i++) {
                String l = readLine(in);
                if (l == null || l.isEmpty()) break;
                int c = l.indexOf(':');
                if (c > 0) h.put(l.substring(0, c).trim().toLowerCase(Locale.ROOT), l.substring(c + 1).trim());
            }
            // a web page that resolved some other name to this address (DNS rebinding) is turned away
            String host = h.get("host");
            if (host != null && !(host.equals("127.0.0.1:" + port) || host.equals("localhost:" + port))) { head(out, 403, "Forbidden", "Content-Length: 0\r\n"); return; }
            String method = rl[0].toUpperCase(Locale.ROOT), target = rl[1];
            String path = target, query = "";
            int q = target.indexOf('?');
            if (q >= 0) { path = target.substring(0, q); query = target.substring(q + 1); }
            if (method.equals("OPTIONS")) {
                head(out, 204, "No Content", "Access-Control-Allow-Methods: POST, GET, OPTIONS\r\nAccess-Control-Allow-Headers: *\r\nAccess-Control-Max-Age: 600\r\nContent-Length: 0\r\n");
                return;
            }
            if (path.startsWith("/push/") && method.equals("POST")) { push(in, out, h, path.substring(6), query.contains("e=1")); return; }
            if (path.startsWith("/tg/") && (method.equals("GET") || method.equals("HEAD"))) { play(out, method.equals("HEAD"), path, h.get("range")); return; }
            head(out, 404, "Not Found", "Content-Length: 0\r\n");
        } catch (IOException e) {
            /* the player or the page went away */
        } catch (RuntimeException e) {
            /* never takes the app down */
        } finally {
            try { s.close(); } catch (IOException e) { /* closed */ }
        }
    }

    private void push(InputStream in, OutputStream out, Map<String, String> h, String id, boolean error) throws IOException {
        Pending p = id.matches("[0-9a-f]{32}") ? pending.get(id) : null;
        if (p == null) { head(out, 404, "Not Found", "Content-Length: 0\r\n"); return; }
        long len;
        try { len = Long.parseLong(h.getOrDefault("content-length", "-1")); } catch (NumberFormatException e) { len = -1; }
        if (len < 0) { head(out, 411, "Length Required", "Content-Length: 0\r\n"); return; }
        if (len > MAX_PUSH) { p.failed = true; p.done.countDown(); head(out, 413, "Payload Too Large", "Content-Length: 0\r\n"); return; }
        byte[] b = new byte[(int) len];
        int off = 0;
        while (off < b.length) {
            int n = in.read(b, off, b.length - off);
            if (n < 0) break;
            off += n;
        }
        if (off < b.length || error) p.failed = true; else p.data = b;
        p.done.countDown();
        head(out, 204, "No Content", "Content-Length: 0\r\n");
    }

    private Pending request(Stream st, long start, long end, List<String> mine) {
        String id = hex(16);
        Pending p = new Pending();
        pending.put(id, p);
        mine.add(id);
        try {
            asker.ask(st.key, start, end, "http://127.0.0.1:" + port + "/push/" + id);
        } catch (RuntimeException e) { p.failed = true; p.done.countDown(); }
        return p;
    }

    private byte[] await(Pending p) {
        try {
            if (!p.done.await(WAIT_MS, TimeUnit.MILLISECONDS) || p.failed) return null;
            return p.data;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return null;
        }
    }

    private void play(OutputStream out, boolean headOnly, String path, String rangeHeader) throws IOException {
        String tok = tokenOf(path);
        Stream st = tok == null ? null : streams.get(tok);
        if (st == null) { head(out, 404, "Not Found", "Content-Length: 0\r\n"); return; }
        long[] r = range(rangeHeader, st.size);
        if (r == null) { head(out, 416, "Range Not Satisfiable", "Content-Range: bytes */" + st.size + "\r\nContent-Length: 0\r\n"); return; }
        boolean partial = rangeHeader != null && !rangeHeader.trim().isEmpty();
        long len = r[1] - r[0] + 1;
        head(out, partial ? 206 : 200, partial ? "Partial Content" : "OK", "Content-Type: " + st.mime + "\r\nAccept-Ranges: bytes\r\n"
                + (partial ? "Content-Range: bytes " + r[0] + "-" + r[1] + "/" + st.size + "\r\n" : "") + "Content-Length: " + len + "\r\n");
        if (headOnly) return;
        List<String> mine = new ArrayList<>();
        try {
            // 12.0: the first piece is one Telegram part (the picture does not wait for two), and two more pieces are always
            // on their way behind the one being written: a single slow answer of Telegram is hidden by them
            long asked = r[0];
            java.util.ArrayDeque<Pending> q = new java.util.ArrayDeque<>();
            java.util.ArrayDeque<Long> lens = new java.util.ArrayDeque<>();
            while (true) {
                while (q.size() < 1 + AHEAD && asked <= r[1]) {
                    long e = pieceEnd(asked, r[0], r[1]);
                    q.add(request(st, asked, e, mine));
                    lens.add(e - asked + 1);
                    asked = e + 1;
                }
                Pending cur = q.poll();
                if (cur == null) return;
                long want = lens.poll();
                byte[] d = await(cur);
                if (d == null || d.length == 0) return;                      // closing short: the player sees a failed read and retries
                int n = (int) Math.min(d.length, want);
                out.write(d, 0, n);
                out.flush();
                if (n < want) return;
            }
        } finally {
            for (String id : mine) pending.remove(id);
        }
    }

    /** test hook: how many page requests are waiting */
    int waiting() { return pending.size(); }
}
