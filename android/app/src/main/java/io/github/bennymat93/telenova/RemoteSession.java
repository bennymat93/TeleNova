package io.github.bennymat93.telenova;

import android.view.KeyEvent;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 11.5 phone remote (docs/PHONE_REMOTE.md 1.4, 1.5, 1.7): pairing, trusted phones, rate limits and the routing of
 * every controller message. Pure Java (KeyEvent constants only, inlined at compile time): RemoteSessionTest runs it.
 *
 *   key                                   -> Host.key (a real KeyEvent through MainActivity: page-first rules apply)
 *   ptr ptrAbs click btn scroll zoom      -> Host.pointer (RemotePointer: native mouse events + cursor on the TV)
 *   text compose edit clip.get focusNext
 *   player nav search                     -> the page's Agent (window.TNRemoteAgent.onMsg), with "cid" of the phone
 *   volume                                -> Host.volume (AudioManager)
 *   open                                  -> Host.open (only http(s) / magnet / tg / stremio)
 *   view ack rtc                          -> Host.view / Host.ack (RemoteCapture)
 *   ping                                  -> pong {ts, hts}
 * Agent -> phones: Host calls fromAgent(json); "to":cid = one phone, else all. The last full "state" is kept (patches
 * merged in) so a phone that (re)connects gets the whole picture at once.
 */
final class RemoteSession {
    /** One phone's socket. */
    interface Peer { boolean sendText(String json); boolean sendBinary(byte[] data); void close(); }

    /** The TV app around the session (MainActivity glue: RemoteHost). Called on the socket's thread. */
    interface Host {
        void key(int keyCode, String act);
        void pointer(Controller c, JSONObject m);
        void toAgent(String json);
        JSONObject volume(String op, double v);            // returns {v,max,muted} after the change (op null = read)
        void open(String url);
        void view(Controller c, String mode, String q, int fps);
        void ack(Controller c, int seq);
        /** A PIN pairing must be allowed on the TV; answer once (on any thread). */
        void confirm(String name, Answer a);
        JSONObject hostInfo();                              // welcome.host {name, platform, ver, screen}
        JSONArray caps();
        void controllersChanged(List<Controller> now);
        void saveTrusted(String json);
        long now();
    }
    interface Answer { void ok(boolean yes); }

    static final int MAX_CONTROLLERS = 4;
    static final long PAIR_TTL = 5 * 60_000L;
    static final int MAX_FAILS = 5;
    static final long LOCK_MS = 60_000L;
    static final double INPUT_RATE = 200, TEXT_RATE = 30;   // per second; text 30/s (spec says 10) so fast typing in
                                                             // "replace" mode (40 ms debounce = 25/s) is never dropped
    final class Controller {
        final int id; final String ip; final Peer peer;
        volatile String name = "", keyHash;
        volatile boolean authed;
        volatile String view = "off";
        final Bucket input = new Bucket(INPUT_RATE, INPUT_RATE), text = new Bucket(TEXT_RATE, TEXT_RATE * 2);
        Controller(int id, String ip, Peer peer) { this.id = id; this.ip = ip; this.peer = peer; }
        boolean send(JSONObject o) { return peer.sendText(o.toString()); }
    }

    /** Token bucket. */
    final class Bucket {
        final double rate, burst; double tokens; long at;
        Bucket(double rate, double burst) { this.rate = rate; this.burst = burst; tokens = burst; at = host.now(); }
        synchronized boolean take() {
            long n = host.now();
            tokens = Math.min(burst, tokens + (n - at) * rate / 1000.0);
            at = n;
            if (tokens < 1) return false;
            tokens -= 1;
            return true;
        }
    }

    private final Host host;
    private final SecureRandom rnd = new SecureRandom();
    private final List<Controller> list = new ArrayList<>();
    private final Map<String, long[]> fails = new HashMap<>();      // ip -> {count, lockedUntil}
    private final JSONArray trusted;                               // [{id, name, h (sha-256 of key), added, last}]
    private int nextId = 1;
    private String token, pin;
    private long pairExp;
    private JSONObject state;

    RemoteSession(Host host, String trustedJson) {
        this.host = host;
        JSONArray t;
        try { t = new JSONArray(trustedJson == null || trustedJson.isEmpty() ? "[]" : trustedJson); } catch (Exception e) { t = new JSONArray(); }
        trusted = t;
    }

    // ------------------------------------------------------------------ pairing codes (shown on the TV)
    /** {token, pin, exp}: renewed when used or expired. */
    synchronized JSONObject pairing() {
        if (token == null || host.now() >= pairExp) newPairing();
        JSONObject o = new JSONObject();
        try { o.put("token", token).put("pin", pin).put("exp", pairExp); } catch (Exception e) { /* never */ }
        return o;
    }

    synchronized void newPairing() {
        token = hex(16);
        pin = String.format(Locale.ROOT, "%06d", rnd.nextInt(1_000_000));
        pairExp = host.now() + PAIR_TTL;
    }

    synchronized JSONArray trustedList() {
        JSONArray a = new JSONArray();
        for (int i = 0; i < trusted.length(); i++) {
            JSONObject t = trusted.optJSONObject(i);
            if (t == null) continue;
            JSONObject o = new JSONObject();
            try { o.put("id", t.optString("id")).put("name", t.optString("name")).put("added", t.optLong("added")).put("last", t.optLong("last")); } catch (Exception e) { /* never */ }
            a.put(o);
        }
        return a;
    }

    /** Forget a trusted phone (and drop it if it is connected now). */
    void revoke(String id) {
        List<Controller> drop = new ArrayList<>();
        synchronized (this) {
            List<String> gone = new ArrayList<>();
            for (int i = trusted.length() - 1; i >= 0; i--) {
                JSONObject t = trusted.optJSONObject(i);
                if (t != null && (id == null || id.equals(t.optString("id")))) { gone.add(t.optString("h")); trusted.remove(i); }
            }
            for (Controller c : list) if (c.keyHash != null && gone.contains(c.keyHash)) drop.add(c);
            host.saveTrusted(trusted.toString());
        }
        for (Controller c : drop) c.peer.close();
    }

    synchronized List<Controller> controllers() { return new ArrayList<>(list); }

    // ------------------------------------------------------------------ connections
    Controller connect(Peer p, String ip) {
        synchronized (this) { Controller c = new Controller(nextId++, ip, p); list.add(c); return c; }
    }

    void disconnect(Controller c) {
        boolean was;
        synchronized (this) { was = list.remove(c) && c.authed; }
        if (was) {
            if (!"off".equals(c.view)) host.view(c, "off", null, 0);
            host.controllersChanged(controllers());
        }
    }

    void closeAll() { for (Controller c : controllers()) c.peer.close(); }

    private int authedCount() { int n = 0; for (Controller c : list) if (c.authed) n++; return n; }

    // ------------------------------------------------------------------ phone -> TV
    void onText(Controller c, String json) {
        JSONObject m;
        try { m = new JSONObject(json); } catch (Exception e) { return; }
        String t = m.optString("t");
        if ("ping".equals(t)) { send(c, obj("t", "pong", "ts", m.opt("ts"), "hts", host.now())); return; }
        if (!c.authed) {
            if ("hello".equals(t)) hello(c, m);
            else c.peer.close();
            return;
        }
        switch (t) {
            case "key": {
                if (!c.input.take()) return;
                int code = keyCode(m.optString("k"));
                if (code != 0) host.key(code, m.optString("act", "press"));
                return;
            }
            case "ptr": case "ptrAbs": case "click": case "btn": case "scroll": case "zoom":
                if (c.input.take()) host.pointer(c, m);
                return;
            case "text": case "compose":
                if (c.text.take()) agent(c, m);
                return;
            case "edit": case "clip.get": case "focusNext": case "player": case "nav": case "search":
                if (c.input.take()) agent(c, m);
                return;
            case "volume": {
                if (!c.input.take()) return;
                JSONObject v = host.volume(m.optString("op"), m.optDouble("v", 0));
                if (v != null) broadcast(obj("t", "statePatch", "volume", v));
                return;
            }
            case "open": {
                String u = m.optString("url");
                if (allowedOpen(u)) host.open(u.trim());
                return;
            }
            case "view": {
                String mode = m.optString("mode", "off");
                if (!"preview".equals(mode) && !"full".equals(mode)) mode = "off";
                c.view = mode;
                host.view(c, mode, m.optString("q", "mid"), Math.max(1, Math.min(30, m.optInt("fps", 15))));
                return;
            }
            case "ack": host.ack(c, m.optInt("seq")); return;
            case "bye": c.peer.close(); return;
            default: /* unknown: ignored (spec 1.5) */
        }
    }

    private void hello(Controller c, JSONObject m) {
        String name = m.optString("name", "").trim();
        if (name.length() > 40) name = name.substring(0, 40);
        c.name = name.isEmpty() ? "Phone" : name;
        String key = m.optString("key", ""), pair = m.optString("pair", "").trim();
        synchronized (this) {
            if (authedCount() >= MAX_CONTROLLERS) { deny(c, "full"); return; }
            if (locked(c.ip)) { deny(c, "locked"); return; }
            if (!key.isEmpty()) {
                String h = sha256(key);
                JSONObject t = findTrusted(h);
                if (t != null) {
                    try { t.put("last", host.now()); } catch (Exception e) { /* never */ }
                    host.saveTrusted(trusted.toString());
                    welcome(c, key, h);
                    return;
                }
                if (pair.isEmpty()) { fail(c.ip); deny(c, "badPair"); return; }
            }
            boolean live = token != null && host.now() < pairExp;
            if (live && eq(pair, token)) {                      // QR: proof of presence, no question on the TV
                newPairing();
                String k = hex(32);
                addTrusted(c.name, k);
                welcome(c, k, sha256(k));
                return;
            }
            if (!(live && pair.length() == 6 && eq(pair, pin))) { fail(c.ip); deny(c, locked(c.ip) ? "locked" : "badPair"); return; }
            newPairing();                                       // a PIN is used once
        }
        final String nm = c.name;
        host.confirm(nm, yes -> {
            if (!yes) { deny(c, "rejected"); return; }
            String k;
            synchronized (this) {
                if (authedCount() >= MAX_CONTROLLERS) { deny(c, "full"); return; }
                k = hex(32);
                addTrusted(nm, k);
            }
            welcome(c, k, sha256(k));
        });
    }

    private void welcome(Controller c, String key, String h) {
        JSONObject snap;
        synchronized (this) {
            c.keyHash = h;
            c.authed = true;
            fails.remove(c.ip);
            snap = state == null ? null : copy(state);
        }
        JSONObject w = obj("t", "welcome", "v", 1, "key", key, "host", host.hostInfo(), "caps", host.caps(), "cid", c.id);
        send(c, w);
        if (snap != null) send(c, snap);
        JSONObject v = host.volume(null, 0);
        if (v != null) send(c, obj("t", "statePatch", "volume", v));
        host.controllersChanged(controllers());
    }

    private void deny(Controller c, String reason) {
        send(c, obj("t", "deny", "reason", reason));
        c.peer.close();
    }

    private void agent(Controller c, JSONObject m) {
        try { m.put("cid", c.id); } catch (Exception e) { /* never */ }
        host.toAgent(m.toString());
    }

    // ------------------------------------------------------------------ TV page (Agent) -> phones
    void fromAgent(String json) {
        JSONObject m;
        try { m = new JSONObject(json); } catch (Exception e) { return; }
        String t = m.optString("t");
        if (t.isEmpty()) return;
        synchronized (this) {
            if ("state".equals(t)) state = copy(m);
            else if ("statePatch".equals(t)) {
                if (state == null) state = obj("t", "state");
                merge(state, m);
            }
        }
        int to = m.optInt("to", 0);
        m.remove("to");
        if (to > 0) { for (Controller c : controllers()) if (c.id == to && c.authed) send(c, m); }
        else broadcast(m);
    }

    void broadcast(JSONObject m) { String s = m.toString(); for (Controller c : controllers()) if (c.authed) c.peer.sendText(s); }

    void broadcastBinary(byte[] b, List<Controller> to) { for (Controller c : to) if (c.authed) c.peer.sendBinary(b); }

    synchronized JSONObject state() { return state == null ? null : copy(state); }

    // ------------------------------------------------------------------ rules
    static boolean allowedOpen(String u) {
        if (u == null) return false;
        String s = u.trim().toLowerCase(Locale.ROOT);
        return s.length() < 8192 && (s.startsWith("https://") || s.startsWith("http://") || s.startsWith("magnet:?")
                || s.startsWith("tg://") || s.startsWith("stremio://"));
    }

    /** Spec 1.5 key names -> Android key codes (0 = unknown). */
    static int keyCode(String k) {
        switch (k == null ? "" : k) {
            case "Up": return KeyEvent.KEYCODE_DPAD_UP;
            case "Down": return KeyEvent.KEYCODE_DPAD_DOWN;
            case "Left": return KeyEvent.KEYCODE_DPAD_LEFT;
            case "Right": return KeyEvent.KEYCODE_DPAD_RIGHT;
            case "Enter": return KeyEvent.KEYCODE_DPAD_CENTER;
            case "Back": case "Escape": return KeyEvent.KEYCODE_BACK;
            case "Home": return KeyEvent.KEYCODE_MOVE_HOME;          // the app's home (the system Home would leave the app)
            case "Menu": return KeyEvent.KEYCODE_MENU;
            case "PlayPause": return KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE;
            case "Play": return KeyEvent.KEYCODE_MEDIA_PLAY;
            case "Pause": return KeyEvent.KEYCODE_MEDIA_PAUSE;
            case "Stop": return KeyEvent.KEYCODE_MEDIA_STOP;
            case "FastForward": return KeyEvent.KEYCODE_MEDIA_FAST_FORWARD;
            case "Rewind": return KeyEvent.KEYCODE_MEDIA_REWIND;
            case "Next": return KeyEvent.KEYCODE_MEDIA_NEXT;
            case "Prev": return KeyEvent.KEYCODE_MEDIA_PREVIOUS;
            case "ChannelUp": return KeyEvent.KEYCODE_CHANNEL_UP;
            case "ChannelDown": return KeyEvent.KEYCODE_CHANNEL_DOWN;
            case "Red": return KeyEvent.KEYCODE_PROG_RED;
            case "Green": return KeyEvent.KEYCODE_PROG_GREEN;
            case "Yellow": return KeyEvent.KEYCODE_PROG_YELLOW;
            case "Blue": return KeyEvent.KEYCODE_PROG_BLUE;
            case "Tab": return KeyEvent.KEYCODE_TAB;
            case "Backspace": return KeyEvent.KEYCODE_DEL;
            case "Delete": return KeyEvent.KEYCODE_FORWARD_DEL;
            case "VolumeUp": return KeyEvent.KEYCODE_VOLUME_UP;
            case "VolumeDown": return KeyEvent.KEYCODE_VOLUME_DOWN;
            case "Mute": return KeyEvent.KEYCODE_VOLUME_MUTE;
            default: return 0;
        }
    }

    private boolean locked(String ip) {
        long[] f = fails.get(ip);
        return f != null && host.now() < f[1];
    }

    private void fail(String ip) {
        long[] f = fails.get(ip);
        if (f == null || (f[1] != 0 && host.now() >= f[1])) { f = new long[2]; fails.put(ip, f); }
        if (++f[0] >= MAX_FAILS) { f[1] = host.now() + LOCK_MS; f[0] = 0; }
    }

    private JSONObject findTrusted(String h) {
        for (int i = 0; i < trusted.length(); i++) {
            JSONObject t = trusted.optJSONObject(i);
            if (t != null && eq(h, t.optString("h"))) return t;
        }
        return null;
    }

    private void addTrusted(String name, String key) {
        try { trusted.put(obj("id", hex(6), "name", name, "h", sha256(key), "added", host.now(), "last", host.now())); } catch (Exception e) { /* never */ }
        while (trusted.length() > 20) trusted.remove(0);
        host.saveTrusted(trusted.toString());
    }

    private static void send(Controller c, JSONObject o) { c.send(o); }

    static void merge(JSONObject into, JSONObject patch) {
        for (Iterator<String> it = patch.keys(); it.hasNext(); ) {
            String k = it.next();
            if ("t".equals(k) || "to".equals(k)) continue;
            try { into.put(k, patch.get(k)); } catch (Exception e) { /* never */ }
        }
    }

    private static JSONObject copy(JSONObject o) { try { return new JSONObject(o.toString()); } catch (Exception e) { return new JSONObject(); } }

    static JSONObject obj(Object... kv) {
        JSONObject o = new JSONObject();
        for (int i = 0; i + 1 < kv.length; i += 2) {
            try { o.put((String) kv[i], kv[i + 1] == null ? JSONObject.NULL : kv[i + 1]); } catch (Exception e) { /* never */ }
        }
        return o;
    }

    /** Constant time, so a guess cannot be timed. */
    static boolean eq(String a, String b) {
        if (a == null || b == null) return false;
        return MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8));
    }

    static String sha256(String s) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8));
            StringBuilder b = new StringBuilder();
            for (byte x : d) b.append(String.format(Locale.ROOT, "%02x", x & 0xff));
            return b.toString();
        } catch (Exception e) { throw new IllegalStateException(e); }
    }

    private String hex(int bytes) {
        byte[] b = new byte[bytes];
        rnd.nextBytes(b);
        StringBuilder s = new StringBuilder();
        for (byte x : b) s.append(String.format(Locale.ROOT, "%02x", x & 0xff));
        return s.toString();
    }
}
