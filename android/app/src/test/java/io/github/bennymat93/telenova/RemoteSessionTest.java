package io.github.bennymat93.telenova;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

/** 11.5 phone remote: pairing, lockout, trusted keys, rate limits, routing, WebSocket framing, the server end to end. */
public class RemoteSessionTest {

    static final class FakePeer implements RemoteSession.Peer {
        final List<JSONObject> got = new CopyOnWriteArrayList<>();
        final List<byte[]> bin = new CopyOnWriteArrayList<>();
        volatile boolean closed;
        @Override public boolean sendText(String json) { try { got.add(new JSONObject(json)); } catch (Exception e) { throw new AssertionError(e); } return true; }
        @Override public boolean sendBinary(byte[] d) { bin.add(d); return true; }
        @Override public void close() { closed = true; }
        JSONObject last() { return got.isEmpty() ? null : got.get(got.size() - 1); }
        JSONObject find(String t) { for (JSONObject o : got) if (t.equals(o.optString("t"))) return o; return null; }
    }

    static final class FakeHost implements RemoteSession.Host {
        long now = 1_000_000;
        boolean allow = true;
        String trusted = "[]";
        final List<String> calls = new ArrayList<>();
        final List<String> agent = new ArrayList<>();
        @Override public void key(int code, String act) { calls.add("key " + code + " " + act); }
        @Override public void pointer(RemoteSession.Controller c, JSONObject m) { calls.add("ptr " + m.optString("t")); }
        @Override public void toAgent(String json) { agent.add(json); }
        @Override public JSONObject volume(String op, double v) { if (op != null) calls.add("vol " + op); return RemoteSession.obj("v", 5, "max", 15, "muted", false); }
        @Override public void open(String url) { calls.add("open " + url); }
        @Override public void view(RemoteSession.Controller c, String mode, String q, int fps) { calls.add("view " + mode + " " + q + " " + fps); }
        @Override public void ack(RemoteSession.Controller c, int seq) { calls.add("ack " + seq); }
        @Override public void confirm(String name, RemoteSession.Answer a) { calls.add("confirm " + name); a.ok(allow); }
        @Override public JSONObject hostInfo() { return RemoteSession.obj("name", "TV", "platform", "androidtv", "ver", "11.5.0"); }
        @Override public JSONArray caps() { return new JSONArray().put("ptrNative"); }
        @Override public void controllersChanged(List<RemoteSession.Controller> n) { calls.add("ctl " + n.size()); }
        @Override public void saveTrusted(String json) { trusted = json; }
        @Override public long now() { return now; }
    }

    private final FakeHost host = new FakeHost();
    private final RemoteSession s = new RemoteSession(host, "[]");

    private RemoteSession.Controller hello(FakePeer p, String ip, JSONObject extra) throws Exception {
        RemoteSession.Controller c = s.connect(p, ip);
        JSONObject h = RemoteSession.obj("t", "hello", "v", 1, "name", "Pixel 8");
        for (java.util.Iterator<String> it = extra.keys(); it.hasNext(); ) { String k = it.next(); h.put(k, extra.get(k)); }
        s.onText(c, h.toString());
        return c;
    }

    private RemoteSession.Controller paired(FakePeer p) throws Exception {
        String tok = s.pairing().getString("token");
        return hello(p, "192.168.1.30", RemoteSession.obj("pair", tok));
    }

    @Test public void qrTokenPairsOnceWithoutAskingTheTv() throws Exception {
        String tok = s.pairing().getString("token");
        assertEquals(32, tok.length());
        FakePeer p = new FakePeer();
        RemoteSession.Controller c = hello(p, "192.168.1.30", RemoteSession.obj("pair", tok));
        JSONObject w = p.find("welcome");
        assertNotNull(w);
        assertTrue(c.authed);
        assertEquals(64, w.getString("key").length());
        assertEquals("androidtv", w.getJSONObject("host").getString("platform"));
        assertFalse(host.calls.toString().contains("confirm"));
        assertFalse("the key itself is never stored", host.trusted.contains(w.getString("key")));
        assertTrue(host.trusted.contains(RemoteSession.sha256(w.getString("key"))));
        // the token is single use
        FakePeer p2 = new FakePeer();
        hello(p2, "192.168.1.31", RemoteSession.obj("pair", tok));
        assertEquals("badPair", p2.last().getString("reason"));
        assertTrue(p2.closed);
        assertFalse(tok.equals(s.pairing().getString("token")));
    }

    @Test public void savedKeyReconnectsWithoutPairing() throws Exception {
        FakePeer p = new FakePeer();
        paired(p);
        String key = p.find("welcome").getString("key");
        RemoteSession again = new RemoteSession(host, host.trusted);            // app restarted: trusted list from prefs
        FakePeer p2 = new FakePeer();
        RemoteSession.Controller c = again.connect(p2, "192.168.1.30");
        again.onText(c, RemoteSession.obj("t", "hello", "v", 1, "key", key, "name", "Pixel 8").toString());
        assertTrue(c.authed);
        assertEquals(key, p2.find("welcome").getString("key"));
        FakePeer p3 = new FakePeer();
        RemoteSession.Controller c3 = again.connect(p3, "192.168.1.32");
        again.onText(c3, RemoteSession.obj("t", "hello", "v", 1, "key", "0000", "name", "x").toString());
        assertFalse(c3.authed);
        assertEquals("badPair", p3.find("deny").getString("reason"));
    }

    @Test public void pinNeedsTvConfirmationAndIsSingleUse() throws Exception {
        String pin = s.pairing().getString("pin");
        assertTrue(pin.matches("\\d{6}"));
        FakePeer p = new FakePeer();
        RemoteSession.Controller c = hello(p, "10.0.0.5", RemoteSession.obj("pair", pin));
        assertTrue(host.calls.contains("confirm Pixel 8"));
        assertTrue(c.authed);
        host.allow = false;
        String pin2 = s.pairing().getString("pin");
        FakePeer q = new FakePeer();
        RemoteSession.Controller d = hello(q, "10.0.0.6", RemoteSession.obj("pair", pin2));
        assertFalse(d.authed);
        assertEquals("rejected", q.find("deny").getString("reason"));
    }

    @Test public void wrongPinsLockTheAddressForAMinute() throws Exception {
        String pin = s.pairing().getString("pin");
        String wrong = pin.equals("000000") ? "111111" : "000000";
        for (int i = 0; i < RemoteSession.MAX_FAILS; i++) hello(new FakePeer(), "192.168.1.66", RemoteSession.obj("pair", wrong));
        FakePeer p = new FakePeer();
        RemoteSession.Controller c = hello(p, "192.168.1.66", RemoteSession.obj("pair", pin));
        assertFalse(c.authed);
        assertEquals("locked", p.find("deny").getString("reason"));
        // another address is not locked
        FakePeer o = new FakePeer();
        assertTrue(hello(o, "192.168.1.67", RemoteSession.obj("pair", s.pairing().getString("token"))).authed);
        host.now += RemoteSession.LOCK_MS + 1;
        FakePeer p2 = new FakePeer();
        assertTrue(hello(p2, "192.168.1.66", RemoteSession.obj("pair", s.pairing().getString("pin"))).authed);
    }

    @Test public void pairingCodesExpireAfterFiveMinutes() throws Exception {
        String tok = s.pairing().getString("token");
        host.now += RemoteSession.PAIR_TTL + 1;
        FakePeer p = new FakePeer();
        assertFalse(hello(p, "192.168.1.30", RemoteSession.obj("pair", tok)).authed);
        assertFalse(tok.equals(s.pairing().getString("token")));
    }

    @Test public void atMostFourPhones() throws Exception {
        for (int i = 0; i < 4; i++) assertTrue(paired(new FakePeer()).authed);
        FakePeer p = new FakePeer();
        assertFalse(paired(p).authed);
        assertEquals("full", p.find("deny").getString("reason"));
    }

    @Test public void nothingButHelloBeforePairing() throws Exception {
        FakePeer p = new FakePeer();
        RemoteSession.Controller c = s.connect(p, "192.168.1.30");
        s.onText(c, "{\"t\":\"key\",\"k\":\"Up\"}");
        assertTrue(p.closed);
        assertTrue(host.calls.isEmpty());
        FakePeer q = new FakePeer();
        RemoteSession.Controller d = s.connect(q, "192.168.1.31");
        s.onText(d, "{\"t\":\"ping\",\"ts\":5}");
        assertEquals("pong", q.last().getString("t"));
        assertEquals(5, q.last().getInt("ts"));
    }

    @Test public void routing() throws Exception {
        FakePeer p = new FakePeer();
        RemoteSession.Controller c = paired(p);
        host.calls.clear();
        s.onText(c, "{\"t\":\"key\",\"k\":\"Up\"}");
        s.onText(c, "{\"t\":\"key\",\"k\":\"Nope\"}");
        s.onText(c, "{\"t\":\"ptr\",\"dx\":3,\"dy\":-2}");
        s.onText(c, "{\"t\":\"click\",\"b\":\"right\",\"n\":1}");
        s.onText(c, "{\"t\":\"volume\",\"op\":\"up\"}");
        s.onText(c, "{\"t\":\"open\",\"url\":\"magnet:?xt=urn:btih:abc\"}");
        s.onText(c, "{\"t\":\"open\",\"url\":\"javascript:alert(1)\"}");
        s.onText(c, "{\"t\":\"open\",\"url\":\"file:///sdcard/x\"}");
        s.onText(c, "{\"t\":\"view\",\"mode\":\"preview\",\"q\":\"high\",\"fps\":99}");
        s.onText(c, "{\"t\":\"ack\",\"seq\":7}");
        s.onText(c, "{\"t\":\"whatever\"}");
        assertEquals("[key " + RemoteSession.keyCode("Up") + " press, ptr ptr, ptr click, vol up, open magnet:?xt=urn:btih:abc, view preview high 30, ack 7]", host.calls.toString());
        JSONObject vol = null;
        for (JSONObject o : p.got) if ("statePatch".equals(o.optString("t")) && o.has("volume")) vol = o;
        assertNotNull(vol);
        assertEquals(15, vol.getJSONObject("volume").getInt("max"));
        s.onText(c, "{\"t\":\"text\",\"s\":\"שלום\",\"mode\":\"insert\"}");
        s.onText(c, "{\"t\":\"edit\",\"op\":\"paste\"}");
        s.onText(c, "{\"t\":\"search\",\"q\":\"matrix\"}");
        assertEquals(3, host.agent.size());
        JSONObject t = new JSONObject(host.agent.get(0));
        assertEquals("שלום", t.getString("s"));
        assertEquals(c.id, t.getInt("cid"));
    }

    @Test public void agentStateIsKeptAndSentToNewPhones() throws Exception {
        FakePeer a = new FakePeer();
        RemoteSession.Controller ca = paired(a);
        s.fromAgent("{\"t\":\"state\",\"screen\":\"home\",\"title\":\"Home\",\"field\":null}");
        s.fromAgent("{\"t\":\"statePatch\",\"screen\":\"search\",\"field\":{\"value\":\"ab\",\"kind\":\"search\"}}");
        assertEquals("statePatch", a.last().getString("t"));
        JSONObject st = s.state();
        assertEquals("search", st.getString("screen"));
        assertEquals("Home", st.getString("title"));
        assertEquals("state", st.getString("t"));
        FakePeer b = new FakePeer();
        paired(b);
        JSONObject got = b.find("state");
        assertNotNull(got);
        assertEquals("ab", got.getJSONObject("field").getString("value"));
        // "to" = only that phone, and "to" is not passed on
        int before = b.got.size();
        s.fromAgent("{\"t\":\"clip\",\"id\":3,\"s\":\"copied\",\"to\":" + ca.id + "}");
        assertEquals(before, b.got.size());
        assertEquals("copied", a.last().getString("s"));
        assertFalse(a.last().has("to"));
    }

    @Test public void inputIsRateLimited() throws Exception {
        FakePeer p = new FakePeer();
        RemoteSession.Controller c = paired(p);
        host.calls.clear();
        for (int i = 0; i < 500; i++) s.onText(c, "{\"t\":\"ptr\",\"dx\":1,\"dy\":1}");
        assertEquals((int) RemoteSession.INPUT_RATE, host.calls.size());
        host.now += 1000;                                   // a second later the bucket is full again
        for (int i = 0; i < 500; i++) s.onText(c, "{\"t\":\"ptr\",\"dx\":1,\"dy\":1}");
        assertEquals(2 * (int) RemoteSession.INPUT_RATE, host.calls.size());
        host.agent.clear();
        for (int i = 0; i < 200; i++) s.onText(c, "{\"t\":\"text\",\"s\":\"a\"}");
        assertEquals((int) (RemoteSession.TEXT_RATE * 2), host.agent.size());
    }

    @Test public void revokeDropsTheConnectedPhone() throws Exception {
        FakePeer p = new FakePeer();
        paired(p);
        JSONArray t = s.trustedList();
        assertEquals(1, t.length());
        assertFalse(t.getJSONObject(0).has("h"));
        s.revoke(t.getJSONObject(0).getString("id"));
        assertTrue(p.closed);
        assertEquals(0, s.trustedList().length());
        assertEquals("[]", host.trusted);
    }

    @Test public void keyNames() throws Exception {
        String[] names = {"Up", "Down", "Left", "Right", "Enter", "Back", "Home", "Menu", "PlayPause", "Play", "Pause", "Stop",
                "FastForward", "Rewind", "Next", "Prev", "ChannelUp", "ChannelDown", "Red", "Green", "Yellow", "Blue", "Tab",
                "Escape", "Backspace", "Delete", "VolumeUp", "VolumeDown", "Mute"};
        for (String n : names) assertTrue(n, RemoteSession.keyCode(n) != 0);
        assertEquals(0, RemoteSession.keyCode("Power"));
    }

    @Test public void addressRules() throws Exception {
        for (String a : new String[]{"127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.0.10", "169.254.1.1", "100.64.0.1", "100.127.255.1", "fd00::1", "fe80::1", "::ffff:192.168.1.2"})
            assertTrue(a, RemoteServer.allowedSource(InetAddress.getByName(a)));
        for (String a : new String[]{"8.8.8.8", "100.128.0.1", "172.32.0.1", "2001:4860::1", "::ffff:8.8.8.8"})
            assertFalse(a, RemoteServer.allowedSource(InetAddress.getByName(a)));
        assertTrue(RemoteServer.originOk(null, "192.168.1.2:47900"));
        assertTrue(RemoteServer.originOk("http://192.168.1.2:47900", "192.168.1.2:47900"));
        assertFalse(RemoteServer.originOk("https://evil.example", "192.168.1.2:47900"));
        assertTrue(RemoteServer.safePath("index.html"));
        assertFalse(RemoteServer.safePath("../shell.js"));
        assertFalse(RemoteServer.safePath("/etc/passwd"));
        assertTrue(RemoteSession.allowedOpen("https://youtu.be/x"));
        assertFalse(RemoteSession.allowedOpen("intent://x#Intent;end"));
    }

    @Test public void websocketFraming() throws Exception {
        assertEquals("s3pPLMBiTxaQ9kYGzzhZRbK+xOo=", RemoteServer.acceptKey("dGhlIHNhbXBsZSBub25jZQ=="));   // RFC 6455 1.3
        byte[] payload = new byte[70000];
        for (int i = 0; i < payload.length; i++) payload[i] = (byte) i;
        for (int n : new int[]{5, 300, 70000}) {
            byte[] d = java.util.Arrays.copyOf(payload, n);
            RemoteServer.Frame f = RemoteServer.readFrame(new ByteArrayInputStream(clientFrame(0x2, d)), RemoteServer.MAX_MSG);
            assertTrue(f.fin);
            assertEquals(2, f.op);
            assertTrue(java.util.Arrays.equals(d, f.data));
        }
        try { RemoteServer.readFrame(new ByteArrayInputStream(clientFrame(0x2, new byte[300])), 100); throw new AssertionError("too big accepted"); }
        catch (java.io.IOException e) { /* expected */ }
        byte[] unmasked = RemoteServer.frame(0x1, "hi".getBytes(StandardCharsets.UTF_8));
        try { RemoteServer.readFrame(new ByteArrayInputStream(unmasked), 100); throw new AssertionError("unmasked accepted"); }
        catch (java.io.IOException e) { /* expected */ }
        assertEquals(70000 + 10, RemoteServer.frame(0x2, payload).length);
        assertEquals("TWFu", RemoteServer.base64("Man".getBytes(StandardCharsets.US_ASCII)));
        assertEquals("TWE=", RemoteServer.base64("Ma".getBytes(StandardCharsets.US_ASCII)));
    }

    /** The server on the loopback address: health, the page, a WebSocket hello -> welcome -> key. */
    @Test public void serverEndToEnd() throws Exception {
        FakeHost h = new FakeHost();
        h.now = System.currentTimeMillis();
        RemoteSession rs = new RemoteSession(h, "[]");
        RemoteServer srv = new RemoteServer(rs, p -> "index.html".equals(p) ? "<html>remote</html>".getBytes(StandardCharsets.UTF_8) : null,
                InetAddress.getByName("127.0.0.1"));
        try {
            assertTrue(srv.port >= RemoteServer.PORT0 && srv.port < RemoteServer.PORT0 + RemoteServer.PORTS);
            assertTrue(get(srv.port, "/health").contains("telenova-remote"));
            assertTrue(get(srv.port, "/r/").contains("<html>remote</html>"));
            assertTrue(get(srv.port, "/r/../x").startsWith("HTTP/1.1 404"));
            try (Socket so = new Socket("127.0.0.1", srv.port)) {
                so.setSoTimeout(5000);
                OutputStream o = so.getOutputStream();
                InputStream in = so.getInputStream();
                o.write(("GET /ws HTTP/1.1\r\nHost: 127.0.0.1:" + srv.port + "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                        + "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
                String head = RemoteServer.readHead(in);
                assertTrue(head, head.startsWith("HTTP/1.1 101") && head.contains("s3pPLMBiTxaQ9kYGzzhZRbK+xOo="));
                String tok = rs.pairing().getString("token");
                o.write(clientFrame(0x1, RemoteSession.obj("t", "hello", "v", 1, "pair", tok, "name", "Test").toString().getBytes(StandardCharsets.UTF_8)));
                JSONObject w = new JSONObject(serverText(in));
                assertEquals("welcome", w.getString("t"));
                o.write(clientFrame(0x1, "{\"t\":\"key\",\"k\":\"Enter\"}".getBytes(StandardCharsets.UTF_8)));
                o.write(clientFrame(0x1, "{\"t\":\"ping\",\"ts\":1}".getBytes(StandardCharsets.UTF_8)));
                String pong = null;
                for (int i = 0; i < 5 && pong == null; i++) { String m = serverText(in); if (m.contains("pong")) pong = m; }
                assertNotNull(pong);
                assertTrue(h.calls.contains("key " + RemoteSession.keyCode("Enter") + " press"));
            }
            // another page's Origin is refused
            try (Socket so = new Socket("127.0.0.1", srv.port)) {
                so.getOutputStream().write(("GET /ws HTTP/1.1\r\nHost: 127.0.0.1:" + srv.port + "\r\nOrigin: https://evil.example\r\nUpgrade: websocket\r\n"
                        + "Connection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
                assertTrue(RemoteServer.readHead(so.getInputStream()).startsWith("HTTP/1.1 403"));
            }
        } finally { srv.stop(); }
    }

    /** tests/remote/protocol_fixtures.json (the shared contract, written by the web / docs task): every phone -> TV
     *  example is routed without an exception, and every TV -> phone example passes through fromAgent. Skipped when absent. */
    @Test public void protocolFixtures() throws Exception {
        File f = null;
        for (String p : new String[]{"../../tests/remote/protocol_fixtures.json", "../tests/remote/protocol_fixtures.json", "tests/remote/protocol_fixtures.json"}) {
            File x = new File(p);
            if (x.isFile()) { f = x; break; }
        }
        if (f == null) return;
        Object root = new org.json.JSONTokener(new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8)).nextValue();
        List<JSONObject> msgs = new ArrayList<>();
        collect(root, msgs);
        FakePeer p = new FakePeer();
        RemoteSession.Controller c = paired(p);
        for (JSONObject m : msgs) {
            String t = m.optString("t");
            if ("hello".equals(t) || "bye".equals(t)) continue;
            s.onText(c, m.toString());
            s.fromAgent(m.toString());
        }
        assertTrue(c.authed);
    }

    private static void collect(Object o, List<JSONObject> out) throws Exception {
        if (o instanceof JSONObject) {
            JSONObject j = (JSONObject) o;
            if (j.has("t") && j.get("t") instanceof String) out.add(j);
            for (java.util.Iterator<String> it = j.keys(); it.hasNext(); ) collect(j.get(it.next()), out);
        } else if (o instanceof JSONArray) {
            JSONArray a = (JSONArray) o;
            for (int i = 0; i < a.length(); i++) collect(a.get(i), out);
        }
    }

    private static String get(int port, String path) throws Exception {
        try (Socket so = new Socket("127.0.0.1", port)) {
            so.setSoTimeout(5000);
            so.getOutputStream().write(("GET " + path + " HTTP/1.1\r\nHost: x\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            InputStream in = so.getInputStream();
            byte[] buf = new byte[4096];
            int r;
            while ((r = in.read(buf)) > 0) b.write(buf, 0, r);
            return b.toString("UTF-8");
        }
    }

    private static String serverText(InputStream in) throws Exception {
        int b0 = in.read(), b1 = in.read();
        int len = b1 & 0x7f;
        if (len == 126) len = (in.read() << 8) | in.read();
        byte[] d = new byte[len];
        int o = 0;
        while (o < len) o += in.read(d, o, len - o);
        assertEquals(0x81, b0);
        return new String(d, StandardCharsets.UTF_8);
    }

    private static byte[] clientFrame(int op, byte[] d) {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        b.write(0x80 | op);
        int n = d.length;
        if (n < 126) b.write(0x80 | n);
        else if (n < 65536) { b.write(0x80 | 126); b.write(n >> 8); b.write(n & 0xff); }
        else { b.write(0x80 | 127); for (int i = 7; i >= 0; i--) b.write(i >= 4 ? 0 : (n >> (8 * i)) & 0xff); }
        byte[] mask = {0x11, 0x22, 0x33, 0x44};
        b.write(mask, 0, 4);
        for (int i = 0; i < n; i++) b.write(d[i] ^ mask[i & 3]);
        return b.toByteArray();
    }
}
