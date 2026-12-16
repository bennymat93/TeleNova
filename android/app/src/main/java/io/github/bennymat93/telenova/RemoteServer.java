package io.github.bennymat93.telenova;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Collections;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 11.5 phone remote (docs/PHONE_REMOTE.md 1.10): the TV side's local-network server. Plain HTTP/1.1 + RFC 6455
 * WebSocket, no new dependency (same style as TgServer, which stays on 127.0.0.1 and is untouched).
 *
 *   GET /health          {"ok":true,"app":"telenova-remote","v":1}
 *   GET /r/...           the controller page (web/remote/ bundled in the APK as assets/web/remote/)
 *   GET /ws              WebSocket: text frames = JSON messages of RemoteSession, binary frames = live-view pictures
 *
 * Only private / link-local / CGNAT (Tailscale) / loopback sources are answered; anything else is dropped without a
 * byte. Ports 47900-47909 (first free). No android.* classes: RemoteSessionTest runs the server on the JVM.
 */
final class RemoteServer {
    /** The controller page's files (null = not in this build). */
    interface Assets { byte[] read(String path); }

    static final int PORT0 = 47900, PORTS = 10;
    static final int MAX_MSG = 256 * 1024;              // spec 1.4.6: max 256 KB per message
    static final int IDLE_MS = 10000;                   // controller pings every 2 s; 10 s of silence = gone
    private static final String WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

    final int port;
    private final ServerSocket ss;
    private final RemoteSession session;
    private final Assets assets;
    private final ExecutorService pool = Executors.newCachedThreadPool(r -> { Thread t = new Thread(r, "tn-remote"); t.setDaemon(true); return t; });
    private volatile boolean stopped;

    RemoteServer(RemoteSession session, Assets assets, InetAddress bind) throws IOException {
        this.session = session;
        this.assets = assets;
        ServerSocket s = null;
        IOException last = null;
        for (int p = PORT0; p < PORT0 + PORTS && s == null; p++) {
            try {
                ServerSocket t = new ServerSocket();
                t.setReuseAddress(true);
                t.bind(new InetSocketAddress(bind, p), 16);
                s = t;
            } catch (IOException e) { last = e; }
        }
        if (s == null) throw last != null ? last : new IOException("no free port");
        ss = s;
        port = ss.getLocalPort();
        Thread t = new Thread(this::acceptLoop, "tn-remote-accept");
        t.setDaemon(true);
        t.start();
    }

    void stop() {
        stopped = true;
        try { ss.close(); } catch (IOException e) { /* closed */ }
        session.closeAll();
        pool.shutdownNow();
    }

    private void acceptLoop() {
        while (!stopped) {
            try {
                Socket s = ss.accept();
                if (!allowedSource(s.getInetAddress())) { try { s.close(); } catch (IOException e) { /* gone */ } continue; }
                pool.execute(() -> serve(s));
            } catch (IOException e) {
                if (stopped) return;
            } catch (java.util.concurrent.RejectedExecutionException e) { return; }
        }
    }

    // ------------------------------------------------------------------ address rules
    /** Spec 1.4.5: loopback, RFC 1918, link-local, CGNAT 100.64/10 (Tailscale), IPv6 ULA fc00::/7 + link-local. */
    static boolean allowedSource(InetAddress a) {
        if (a == null) return false;
        if (a.isLoopbackAddress() || a.isLinkLocalAddress() || a.isSiteLocalAddress()) return true;
        byte[] b = a.getAddress();
        if (a instanceof Inet4Address) {
            int b0 = b[0] & 0xff, b1 = b[1] & 0xff;
            return b0 == 100 && b1 >= 64 && b1 <= 127;
        }
        if (a instanceof Inet6Address) {
            if ((b[0] & 0xfe) == 0xfc) return true;        // fc00::/7
            boolean mapped = true;                          // ::ffff:a.b.c.d
            for (int i = 0; i < 10; i++) if (b[i] != 0) mapped = false;
            if (mapped && (b[10] & 0xff) == 0xff && (b[11] & 0xff) == 0xff) {
                try { return allowedSource(InetAddress.getByAddress(new byte[]{b[12], b[13], b[14], b[15]})); }
                catch (IOException e) { return false; }
            }
        }
        return false;
    }

    /** The LAN IPv4 address to show in the QR: Wi-Fi / Ethernet private address first, then Tailscale, else null. */
    static String lanAddress() {
        String cgnat = null;
        try {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback()) continue;
                for (InetAddress a : Collections.list(n.getInetAddresses())) {
                    if (!(a instanceof Inet4Address)) continue;
                    if (a.isSiteLocalAddress()) return a.getHostAddress();
                    if (cgnat == null && allowedSource(a) && !a.isLinkLocalAddress()) cgnat = a.getHostAddress();
                }
            }
        } catch (Exception e) { /* no interfaces */ }
        return cgnat;
    }

    // ------------------------------------------------------------------ HTTP
    private void serve(Socket s) {
        try {
            s.setTcpNoDelay(true);                         // latency over throughput: every key / move goes out at once
            s.setSoTimeout(IDLE_MS);
            InputStream in = new BufferedInputStream(s.getInputStream());
            OutputStream out = s.getOutputStream();
            String head = readHead(in);
            if (head == null) { s.close(); return; }
            String[] lines = head.split("\r\n");
            String[] rl = lines[0].split(" ");
            if (rl.length < 2 || !"GET".equals(rl[0])) { status(out, 405, "text/plain", "method".getBytes(StandardCharsets.UTF_8)); s.close(); return; }
            Map<String, String> h = new HashMap<>();
            for (int i = 1; i < lines.length; i++) {
                int c = lines[i].indexOf(':');
                if (c > 0) h.put(lines[i].substring(0, c).trim().toLowerCase(Locale.ROOT), lines[i].substring(c + 1).trim());
            }
            String path = rl[1];
            int q = path.indexOf('?');
            if (q >= 0) path = path.substring(0, q);
            if ("/ws".equals(path) && "websocket".equalsIgnoreCase(h.get("upgrade"))) { websocket(s, in, out, h); return; }
            if ("/health".equals(path)) {
                status(out, 200, "application/json", "{\"ok\":true,\"app\":\"telenova-remote\",\"v\":1}".getBytes(StandardCharsets.UTF_8));
            } else if ("/".equals(path) || "/r".equals(path)) {
                out.write(("HTTP/1.1 302 Found\r\nLocation: /r/\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            } else if (path.startsWith("/r/")) {
                String rel = path.substring(3);
                if (rel.isEmpty()) rel = "index.html";
                byte[] body = safePath(rel) && assets != null ? assets.read(rel) : null;
                if (body == null) status(out, 404, "text/plain", "not found".getBytes(StandardCharsets.UTF_8));
                else status(out, 200, mime(rel), body);
            } else {
                status(out, 404, "text/plain", "not found".getBytes(StandardCharsets.UTF_8));
            }
            out.flush();
            s.close();
        } catch (IOException e) {
            try { s.close(); } catch (IOException x) { /* gone */ }
        }
    }

    static boolean safePath(String p) {
        return p.length() < 200 && p.matches("[A-Za-z0-9._/-]+") && !p.contains("..") && !p.startsWith("/");
    }

    static String mime(String p) {
        String e = p.substring(p.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        switch (e) {
            case "html": return "text/html; charset=utf-8";
            case "js": case "mjs": return "text/javascript; charset=utf-8";
            case "css": return "text/css; charset=utf-8";
            case "json": case "webmanifest": return "application/json";
            case "svg": return "image/svg+xml";
            case "png": return "image/png";
            case "webp": return "image/webp";
            case "ico": return "image/x-icon";
            case "woff2": return "font/woff2";
            default: return "application/octet-stream";
        }
    }

    private static void status(OutputStream out, int code, String type, byte[] body) throws IOException {
        String msg = code == 200 ? "OK" : code == 404 ? "Not Found" : code == 403 ? "Forbidden" : "Error";
        out.write(("HTTP/1.1 " + code + " " + msg + "\r\nContent-Type: " + type + "\r\nContent-Length: " + body.length
                + "\r\nCache-Control: no-cache\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
        out.write(body);
    }

    /** The request head up to the empty line (max 16 KB), or null. */
    static String readHead(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        int st = 0, c;
        while ((c = in.read()) >= 0) {
            b.write(c);
            st = (c == '\r' && (st == 0 || st == 2)) ? st + 1 : (c == '\n' && (st == 1 || st == 3)) ? st + 1 : 0;
            if (st == 4) return b.toString("ISO-8859-1").trim();
            if (b.size() > 16384) return null;
        }
        return null;
    }

    // ------------------------------------------------------------------ WebSocket
    /** A browser page may connect only from the page this server serves (same host:port) or with no Origin (native). */
    static boolean originOk(String origin, String host) {
        if (origin == null || origin.isEmpty()) return true;
        return host != null && origin.equalsIgnoreCase("http://" + host);
    }

    static String acceptKey(String key) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-1").digest((key + WS_GUID).getBytes(StandardCharsets.US_ASCII));
            return base64(d);
        } catch (Exception e) { throw new IllegalStateException(e); }
    }

    private void websocket(Socket s, InputStream in, OutputStream out, Map<String, String> h) throws IOException {
        String key = h.get("sec-websocket-key");
        if (key == null || !originOk(h.get("origin"), h.get("host"))) { status(out, 403, "text/plain", "forbidden".getBytes(StandardCharsets.UTF_8)); s.close(); return; }
        out.write(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: "
                + acceptKey(key) + "\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
        out.flush();
        Conn conn = new Conn(s, out);
        RemoteSession.Controller c = session.connect(conn, s.getInetAddress().getHostAddress());
        try {
            ByteArrayOutputStream frag = null;
            while (!stopped) {
                Frame f = readFrame(in, MAX_MSG);
                if (f.op == 0x8) break;                                    // close
                if (f.op == 0x9) { conn.send(0xA, f.data); continue; }     // ping -> pong
                if (f.op == 0xA) continue;
                if (f.op == 0x1 || f.op == 0x2 || f.op == 0x0) {
                    if (f.op != 0x0) frag = new ByteArrayOutputStream();
                    if (frag == null) break;
                    frag.write(f.data);
                    if (frag.size() > MAX_MSG) break;
                    if (f.fin) {
                        byte[] all = frag.toByteArray();
                        frag = null;
                        session.onText(c, new String(all, StandardCharsets.UTF_8));
                    }
                }
            }
        } catch (IOException e) { /* closed / timeout / bad frame */ }
        finally {
            session.disconnect(c);
            conn.close();
        }
    }

    static final class Frame {
        final boolean fin; final int op; final byte[] data;
        Frame(boolean fin, int op, byte[] data) { this.fin = fin; this.op = op; this.data = data; }
    }

    /** One client frame (RFC 6455 5.2). Client frames must be masked; a bigger payload than max is an error. */
    static Frame readFrame(InputStream in, int max) throws IOException {
        int b0 = in.read(), b1 = in.read();
        if (b0 < 0 || b1 < 0) throw new EOFException();
        boolean fin = (b0 & 0x80) != 0, masked = (b1 & 0x80) != 0;
        int op = b0 & 0x0f;
        long len = b1 & 0x7f;
        if (len == 126) len = (rd(in) << 8) | rd(in);
        else if (len == 127) { len = 0; for (int i = 0; i < 8; i++) len = (len << 8) | rd(in); }
        if (!masked) throw new IOException("unmasked client frame");
        if (len < 0 || len > max) throw new IOException("frame too big");
        byte[] mask = new byte[4];
        readFully(in, mask);
        byte[] d = new byte[(int) len];
        readFully(in, d);
        for (int i = 0; i < d.length; i++) d[i] ^= mask[i & 3];
        return new Frame(fin, op, d);
    }

    /** A server frame (never masked). */
    static byte[] frame(int op, byte[] data) {
        int n = data.length;
        ByteArrayOutputStream b = new ByteArrayOutputStream(n + 10);
        b.write(0x80 | op);
        if (n < 126) b.write(n);
        else if (n < 65536) { b.write(126); b.write(n >> 8); b.write(n & 0xff); }
        else { b.write(127); for (int i = 7; i >= 0; i--) b.write(i >= 4 ? 0 : (n >> (8 * i)) & 0xff); }
        b.write(data, 0, n);
        return b.toByteArray();
    }

    private static long rd(InputStream in) throws IOException { int c = in.read(); if (c < 0) throw new EOFException(); return c; }
    private static void readFully(InputStream in, byte[] b) throws IOException {
        int o = 0;
        while (o < b.length) { int r = in.read(b, o, b.length - o); if (r < 0) throw new EOFException(); o += r; }
    }

    /** One WebSocket connection: writes are serialized; a stuck write (dead phone) ends the connection. */
    static final class Conn implements RemoteSession.Peer {
        private final Socket s; private final OutputStream out; private volatile boolean closed;
        Conn(Socket s, OutputStream out) { this.s = s; this.out = out; }
        synchronized void send(int op, byte[] data) throws IOException { if (closed) throw new IOException("closed"); out.write(frame(op, data)); out.flush(); }
        @Override public boolean sendText(String json) { try { send(0x1, json.getBytes(StandardCharsets.UTF_8)); return true; } catch (IOException e) { close(); return false; } }
        @Override public boolean sendBinary(byte[] data) { try { send(0x2, data); return true; } catch (IOException e) { close(); return false; } }
        @Override public void close() {
            if (closed) return;
            synchronized (this) { try { out.write(frame(0x8, new byte[0])); out.flush(); } catch (IOException e) { /* gone */ } }
            closed = true;
            try { s.close(); } catch (IOException e) { /* gone */ }
        }
    }

    private static final char[] B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".toCharArray();
    /** java.util.Base64 is API 26; minSdk is 24. */
    static String base64(byte[] d) {
        StringBuilder sb = new StringBuilder((d.length + 2) / 3 * 4);
        for (int i = 0; i < d.length; i += 3) {
            int n = (d[i] & 0xff) << 16 | (i + 1 < d.length ? (d[i + 1] & 0xff) << 8 : 0) | (i + 2 < d.length ? d[i + 2] & 0xff : 0);
            sb.append(B64[n >> 18 & 63]).append(B64[n >> 12 & 63]);
            sb.append(i + 1 < d.length ? B64[n >> 6 & 63] : '=');
            sb.append(i + 2 < d.length ? B64[n & 63] : '=');
        }
        return sb.toString();
    }
}
