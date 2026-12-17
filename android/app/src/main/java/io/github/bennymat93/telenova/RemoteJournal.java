package io.github.bennymat93.telenova;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;

/**
 * 11.4.4 remote log (docs/REMOTE_LOG.md): a persistent ring journal of every key / motion event the app sees, with the
 * route it took and the page's answer, session snapshots (device profile, Android, model, IME, focus, player) and
 * automatic warnings with the likely cause. Last {@link #MAX} entries; a JSON object per line in
 * files/remotelog/journal.jsonl, rotated to journal.1.jsonl every MAX lines (so the newest MAX..2*MAX survive a restart).
 * Pure Java (no android.*): unit-tested in RemoteJournalTest. Never holds typed text: key codes only.
 */
final class RemoteJournal {
    static final int MAX = 500;

    /** One key event, already read from the KeyEvent / InputDevice (RemoteKeys.key does that). */
    static final class Key {
        long t; int code; String name = ""; int action; int repeat; int scan; int source; int flags;
        int dev; String devName = ""; int vendor; int product; boolean virtual; boolean softKb;
        String stage = ""; String route = ""; Boolean answer; String player = ""; long eventTime;
        boolean down() { return action == 0; }
        boolean hardware() { return dev > 0 && !virtual && !softKb; }
    }

    private static RemoteJournal shared;
    static synchronized RemoteJournal init(File dir) {
        if (shared == null) shared = new RemoteJournal(dir, Executors.newSingleThreadExecutor());
        return shared;
    }
    /** The app's journal; an in-memory one before init (never null). */
    static synchronized RemoteJournal get() {
        if (shared == null) shared = new RemoteJournal(null, Runnable::run);
        return shared;
    }

    private final File file, old;
    private final Object fileLock = new Object();  // disk I/O never holds the journal lock (UI-thread key() stays fast)
    private final Executor io;
    private final ArrayDeque<String> ring = new ArrayDeque<>();
    private int fileLines;

    RemoteJournal(File dir, Executor io) {
        this.io = io;
        if (dir != null) { //noinspection ResultOfMethodCallIgnored
            dir.mkdirs(); file = new File(dir, "journal.jsonl"); old = new File(dir, "journal.1.jsonl"); }
        else { file = null; old = null; }
        if (file != null) {
            for (String l : read(old)) push(l);
            List<String> cur = read(file);
            for (String l : cur) push(l);
            fileLines = cur.size();
        }
    }

    private static List<String> read(File f) {
        List<String> out = new ArrayList<>();
        if (f == null || !f.isFile()) return out;
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
            String l;
            while ((l = r.readLine()) != null) if (l.startsWith("{")) out.add(l);
        } catch (Exception e) { /* a broken file: start again */ }
        return out;
    }

    private void push(String line) {
        ring.addLast(line);
        while (ring.size() > MAX) ring.removeFirst();
    }

    /** Adds one JSON line (memory + file). */
    synchronized void add(String line) {
        push(line);
        if (file == null) return;
        final boolean rotate = ++fileLines >= MAX;
        if (rotate) fileLines = 0;
        io.execute(() -> {
            synchronized (fileLock) {
                try (Writer w = new OutputStreamWriter(new FileOutputStream(file, true), StandardCharsets.UTF_8)) {
                    w.write(line); w.write('\n');
                } catch (Exception e) { /* storage full: memory still has it */ }
                if (rotate) { //noinspection ResultOfMethodCallIgnored
                    old.delete(); //noinspection ResultOfMethodCallIgnored
                    file.renameTo(old); }
            }
        });
    }

    synchronized List<String> lines() { return new ArrayList<>(ring); }
    synchronized int size() { return ring.size(); }

    /** The whole journal as a JSON array (oldest first) - TNShell.remoteLog() reads this. */
    synchronized String json() {
        StringBuilder b = new StringBuilder("[");
        boolean first = true;
        for (String l : ring) { if (!first) b.append(','); b.append(l); first = false; }
        return b.append(']').toString();
    }

    synchronized void clear() {
        ring.clear(); fileLines = 0; seen.clear(); lastWarn.clear(); downs.clear(); pendingIme = null; imeEaten = 0;
        if (file == null) return;
        io.execute(() -> { synchronized (fileLock) { //noinspection ResultOfMethodCallIgnored
            file.delete(); //noinspection ResultOfMethodCallIgnored
            old.delete(); } });
    }

    // ------------------------------------------------------------------ entries
    // 11.12.0: a digit or letter key is written as "char" with no code or scan code (a PIN typed with the remote's
    // digit keys must not end up in the journal), as the web remotelog does
    static boolean printable(int c) { return (c >= 7 && c <= 16) || (c >= 29 && c <= 54) || (c >= 144 && c <= 153); }
    static String keyJson(Key k) {
        boolean ch = printable(k.code);
        return new J().put("t", k.t).put("type", "key").put("code", ch ? 0 : k.code).put("name", ch ? "char" : k.name)
                .put("action", k.action == 0 ? "down" : k.action == 1 ? "up" : "multi").put("repeat", k.repeat).put("scan", ch ? 0 : k.scan)
                .put("source", "0x" + Integer.toHexString(k.source)).put("flags", "0x" + Integer.toHexString(k.flags))
                .put("dev", k.dev).put("devName", k.devName).put("vendor", k.vendor).put("product", k.product)
                .put("virtual", k.virtual).put("softKb", k.softKb).put("stage", k.stage).put("route", k.route)
                .put("answer", k.answer).put("player", k.player).end();
    }

    /** A key event: the entry, then any warning it completes. */
    synchronized List<String> key(Key k) {
        List<String> warn = new ArrayList<>();
        // a key passed to the IME stage (preIme "toIme") that never reached the activity: the IME took it
        if ("preIme".equals(k.stage)) {
            if (pendingIme != null) imeConsumed(pendingIme, warn, k.t);
            pendingIme = "toIme".equals(k.route) && k.down() ? k : null;
        } else if ("activity".equals(k.stage) && pendingIme != null) {
            if (pendingIme.eventTime == k.eventTime && pendingIme.code == k.code) pendingIme = null;
        }
        add(keyJson(k));
        if (k.down() && k.repeat == 0) {
            if (k.stage.startsWith("preIme") || "activity".equals(k.stage) && !sawPreIme(k)) {
                downs.addLast(k);
                while (downs.size() > 20) downs.removeFirst();
                seen.put(k.dev, k.hardware() ? 1 : seen.containsKey(k.dev) ? seen.get(k.dev) : 0);
                softOnly(k.t, warn);
                silentDevices(k.t, warn);
            }
        }
        for (String w : warn) add(w);
        return warn;
    }

    private boolean sawPreIme(Key k) {
        for (Key d : downs) if (d.eventTime == k.eventTime && d.code == k.code && d != k) return true;
        return false;
    }

    synchronized void motion(long t, int action, int source, float hatX, float hatY, int dev, String devName, String route) {
        add(new J().put("t", t).put("type", "motion").put("action", action).put("source", "0x" + Integer.toHexString(source))
                .put("hat", hatX + "," + hatY).put("dev", dev).put("devName", devName).put("route", route).end());
    }

    /** A session snapshot: the caller builds the JSON body (device profile, Android, model, IME, focus, player, devices). */
    synchronized void session(long t, String why, String context, List<int[]> physical, List<String> physicalNames) {
        add(new J().put("t", t).put("type", "session").put("why", why).raw("ctx", context == null || context.isEmpty() ? "{}" : context).end());
        known.clear();
        if (physical != null) for (int i = 0; i < physical.size(); i++)
            known.put(physical.get(i)[0], physicalNames != null && i < physicalNames.size() ? physicalNames.get(i) : "?");
    }

    // ------------------------------------------------------------------ warnings
    static final long WARN_GAP = 5 * 60_000L;
    private final ArrayDeque<Key> downs = new ArrayDeque<>();
    private final Map<Integer, Integer> seen = new HashMap<>();     // device id -> 1 when a hardware key came from it
    private final Map<Integer, String> known = new HashMap<>();     // physical key devices in the last snapshot
    private final Map<String, Long> lastWarn = new HashMap<>();
    private Key pendingIme;
    private int imeEaten;

    private void warn(List<String> out, long t, String code, String msg, String cause) {
        Long last = lastWarn.get(code);
        if (last != null && t - last < WARN_GAP) return;
        lastWarn.put(code, t);
        out.add(new J().put("t", t).put("type", "warn").put("code", code).put("msg", msg).put("cause", cause).end());
    }

    private void imeConsumed(Key k, List<String> out, long now) {
        pendingIme = null;
        if (RemoteKeys.isArrow(RemoteKeys.normalize(k.code)) || RemoteKeys.isOk(RemoteKeys.normalize(k.code))) {
            add(new J().put("t", now).put("type", "ime-consumed").put("code", k.code).put("name", k.name).put("dev", k.dev).end());
            if (++imeEaten >= 3) warn(out, now, "ime_ate", imeEaten + " remote keys were taken by the system keyboard (IME) before the page",
                    "a text box keeps an IME connection or the system keyboard is on screen; see RemoteKeys.pageFirst (route toIme)");
        }
    }

    private void softOnly(long t, List<String> out) {
        if (downs.size() < 12) return;
        for (Key d : downs) if (d.hardware()) return;
        warn(out, t, "soft_only", "the last " + downs.size() + " key presses all came with the soft-keyboard flag / a virtual device",
                "only injected keys (phone remote app, accessibility, adb) reach the app; a physical remote's keys are not delivered to it "
                        + "(remote paired to another device, IR not received, HDMI-CEC handled by the TV, or the remote is in 'mouse' mode)");
    }

    private void silentDevices(long t, List<String> out) {
        if (known.isEmpty()) return;
        int injected = 0;
        for (Key d : downs) if (!d.hardware()) injected++;
        if (injected < 8) return;
        Set<Integer> heard = new HashSet<>();
        for (Map.Entry<Integer, Integer> e : seen.entrySet()) if (e.getValue() == 1) heard.add(e.getKey());
        for (Map.Entry<Integer, String> e : known.entrySet()) {
            if (heard.contains(e.getKey())) continue;
            warn(out, t, "silent_dev_" + e.getKey(), "no events from input device '" + e.getValue() + "' (id " + e.getKey()
                            + ") while " + injected + " injected / app-remote keys worked",
                    "the physical remote is connected but its presses never reach this app: check pairing, batteries, CEC / IR, "
                            + "or the system / launcher swallows them");
        }
    }

    // ------------------------------------------------------------------ tiny JSON writer (no org.json: unit tests)
    static final class J {
        private final StringBuilder b = new StringBuilder("{");
        J put(String k, Object v) {
            if (b.length() > 1) b.append(',');
            str(k); b.append(':');
            if (v == null) b.append("null");
            else if (v instanceof Number || v instanceof Boolean) b.append(v);
            else str(String.valueOf(v));
            return this;
        }
        J raw(String k, String json) { if (b.length() > 1) b.append(','); str(k); b.append(':').append(json); return this; }
        String end() { return b.append('}').toString(); }
        private void str(String s) {
            b.append('"');
            for (int i = 0; i < s.length(); i++) {
                char c = s.charAt(i);
                if (c == '"' || c == '\\') b.append('\\').append(c);
                else if (c < 0x20) b.append(String.format("\\u%04x", (int) c));
                else b.append(c);
            }
            b.append('"');
        }
        static String q(String s) { J j = new J(); j.b.setLength(0); j.str(s == null ? "" : s); return j.b.toString(); }
    }
}
