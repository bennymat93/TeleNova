package io.github.bennymat93.telenova;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.libtorrent4j.AddTorrentParams;
import org.libtorrent4j.FileStorage;
import org.libtorrent4j.Priority;
import org.libtorrent4j.SessionHandle;
import org.libtorrent4j.SessionManager;
import org.libtorrent4j.SessionParams;
import org.libtorrent4j.SettingsPack;
import org.libtorrent4j.TorrentFlags;
import org.libtorrent4j.TorrentHandle;
import org.libtorrent4j.TorrentInfo;
import org.libtorrent4j.TorrentStatus;
import org.libtorrent4j.swig.settings_pack;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 11.16.0 (owner): torrents played inside the app. libtorrent joins the swarm, this class fetches the pieces the player
 * reads next and hands them over on 127.0.0.1 like any other address (Range requests, Media3 / libVLC / the page's video).
 * The page decides everything (web/p2p.js: the viewer's consent, which file of the torrent, when to stop):
 *
 *   meta {link, ms, up}   -> {hash, files: [{name, size}], peers, seeds} | {error: timeout | engine_error}
 *   open {hash, idx}      -> {url, size} | {error: no_space | file_mismatch | gone}
 *   stat {hash}           -> {ready, have, need, peers, seeds, rate}
 *   close {hash}          the swarm is left and the downloaded pieces are deleted
 *
 * Only the pieces around the player's place are fetched (AHEAD bytes), never the whole torrent. No android.* classes: the
 * whole loop runs in a JVM test against a second session. No indexer, no list of torrents, no tracker of the app's own.
 */
final class TorrentCore {
    static final long AHEAD = 96L << 20;               // fetched ahead of the player
    static final long HEAD = 3L << 20;                 // in hand before the player starts
    static final long TAIL = 1L << 20;                 // an MKV index / an MP4 moov sits at the end
    static final long SPARE = 200L << 20;              // free space left on the device
    static final long PIECE_WAIT_MS = 90000;

    private static final class Item {
        final String hash; final TorrentHandle h; final File dir;
        volatile TorrentInfo ti;
        volatile int idx = -1;
        volatile String token = "";
        final Set<long[]> readers = ConcurrentHashMap.newKeySet();       // each open connection: {its place in the file}
        volatile int lastFirst = -1;
        Item(String hash, TorrentHandle h, File dir) { this.hash = hash; this.h = h; this.dir = dir; }
    }

    private final File root;
    private final Map<String, Item> items = new ConcurrentHashMap<>();
    private final SecureRandom rnd = new SecureRandom();
    private final ExecutorService pool = Executors.newCachedThreadPool(r -> { Thread t = new Thread(r, "tn-tor"); t.setDaemon(true); return t; });
    private SessionManager sm;
    private ServerSocket ss;
    private volatile boolean stopped;

    TorrentCore(File root) {
        this.root = root;
        wipe(root);                                    // what a killed app left behind
    }

    /** Is libtorrent there for this processor? */
    static boolean available() {
        try { return org.libtorrent4j.LibTorrent.version() != null; } catch (Throwable t) { return false; }
    }

    JSONObject call(JSONObject o) {
        try {
            String d = o.optString("do");
            switch (d) {
                case "meta": return meta(o.optString("link"), Math.max(1000, Math.min(60000, o.optInt("ms", 20000))), o.optInt("up", 0));
                case "open": return open(hashOf(o), o.optInt("idx", -1));
                case "stat": return stat(hashOf(o));
                case "close": close(hashOf(o)); return new JSONObject().put("ok", true);
                default: return err("engine_error");
            }
        } catch (Throwable t) { return err("engine_error"); }
    }

    private static String hashOf(JSONObject o) { return o.optString("hash").toLowerCase(Locale.ROOT); }

    private static JSONObject err(String why) {
        JSONObject r = new JSONObject();
        try { r.put("error", why); } catch (JSONException e) { /* a plain string */ }
        return r;
    }

    // ------------------------------------------------------------------ the session

    private synchronized void start(int upKb) throws IOException {
        if (stopped) throw new IOException("stopped");
        if (ss == null) {
            ss = new ServerSocket(0, 16, InetAddress.getByAddress(new byte[]{127, 0, 0, 1}));
            Thread t = new Thread(this::acceptLoop, "tn-tor-accept");
            t.setDaemon(true);
            t.start();
        }
        if (sm == null) {
            SettingsPack p = new SettingsPack();
            p.connectionsLimit(120);
            p.activeDownloads(4);
            p.setInteger(settings_pack.int_types.connection_speed.swigValue(), 60);
            p.setInteger(settings_pack.int_types.peer_connect_timeout.swigValue(), 6);
            p.setInteger(settings_pack.int_types.request_timeout.swigValue(), 12);
            p.setInteger(settings_pack.int_types.piece_timeout.swigValue(), 8);
            // nothing is wanted between the file list and the viewer's choice: libtorrent took that for "done", left every
            // seed and did not call them back for a minute
            p.setBoolean(settings_pack.bool_types.close_redundant_connections.swigValue(), false);
            p.setInteger(settings_pack.int_types.min_reconnect_time.swigValue(), 5);
            p.setString(settings_pack.string_types.user_agent.swigValue(), "libtorrent/2.1");
            SessionParams sp = new SessionParams(p);
            sp.setPosixDiskIO();                       // a piece is on the disk before it counts as "have": the server reads the file itself
            SessionManager m = new SessionManager(false);
            m.start(sp);
            sm = m;
        }
        sm.uploadRateLimit(upKb > 0 ? upKb * 1024 : 0);
    }

    /** the page that asked for them is gone */
    void closeAll() { for (String h : items.keySet()) close(h); }

    void stop() {
        stopped = true;
        closeAll();
        synchronized (this) {
            try { if (ss != null) ss.close(); } catch (IOException e) { /* closing */ }
            final SessionManager m = sm;
            sm = null;
            if (m != null) { Thread t = new Thread(m::stop, "tn-tor-stop"); t.setDaemon(true); t.start(); }     // (it says goodbye to the trackers: not on the caller's thread)
        }
        pool.shutdownNow();
    }

    JSONObject meta(String link, int ms, int upKb) throws Exception {
        if (link == null || !link.toLowerCase(Locale.ROOT).startsWith("magnet:?")) return err("engine_error");
        start(upKb);
        AddTorrentParams p = AddTorrentParams.parseMagnetUri(link);
        String hash = (p.getInfoHashes().hasV1() ? p.getInfoHashes().getV1() : p.getInfoHashes().getBest()).toHex().toLowerCase(Locale.ROOT);
        long until = System.currentTimeMillis() + ms;
        Item it;
        synchronized (items) {
            it = items.get(hash);
            if (it == null) {
                File dir = new File(root, hash);
                dir.mkdirs();
                p.setSavePath(dir.getAbsolutePath());
                // UPLOAD_MODE: no piece is asked for before nothing is marked as wanted (below). (DEFAULT_DONT_DOWNLOAD would
                // also mark the files, and libtorrent keeps the pieces of such files in a side file)
                p.setFlags(p.getFlags().and_(TorrentFlags.AUTO_MANAGED.inv()).and_(TorrentFlags.PAUSED.inv()).or_(TorrentFlags.UPLOAD_MODE));
                TorrentHandle h = new SessionHandle(sm.swig()).addTorrent(p, new org.libtorrent4j.ErrorCode(new org.libtorrent4j.swig.error_code()));
                it = new Item(hash, h, dir);
                items.put(hash, it);
            }
        }
        while (it.ti == null) {
            if (items.get(hash) != it) return err("gone");
            TorrentStatus s = it.h.status();
            if (s.hasMetadata()) {
                TorrentInfo ti = it.h.torrentFile();
                if (ti != null) { it.h.prioritizePieces(Priority.array(Priority.IGNORE, ti.numPieces())); it.h.unsetFlags(TorrentFlags.UPLOAD_MODE); it.ti = ti; break; }      // nothing is fetched before a file is chosen
            }
            if (System.currentTimeMillis() > until) return err("timeout").put("hash", hash).put("peers", s.numPeers());
            Thread.sleep(120);
        }
        JSONArray files = new JSONArray();
        FileStorage fs = it.ti.files();
        for (int i = 0; i < fs.numFiles(); i++) files.put(new JSONObject().put("name", fs.filePath(i)).put("size", fs.fileSize(i)));
        TorrentStatus s = it.h.status();
        return new JSONObject().put("hash", hash).put("files", files).put("peers", Math.max(s.numPeers(), s.listPeers())).put("seeds", Math.max(s.numSeeds(), s.numComplete()));
    }

    JSONObject open(String hash, int idx) throws Exception {
        Item it = items.get(hash);
        if (it == null || it.ti == null) return err("gone");
        FileStorage fs = it.ti.files();
        if (idx < 0 || idx >= fs.numFiles() || fs.fileSize(idx) <= 0) return err("file_mismatch");
        long size = fs.fileSize(idx);
        if (root.getUsableSpace() < size + SPARE) return err("no_space");
        it.idx = idx;
        it.token = hex(16);
        window(it, true);
        return new JSONObject().put("url", "http://127.0.0.1:" + ss.getLocalPort() + "/tor/" + it.token + TgServer.ext(fs.filePath(idx))).put("size", size).put("name", fs.fileName(idx));
    }

    JSONObject stat(String hash) throws Exception {
        Item it = items.get(hash);
        if (it == null || it.ti == null || it.idx < 0) return err("gone");
        TorrentStatus s = it.h.status();
        long size = it.ti.files().fileSize(it.idx), need = 0, have = 0;
        int[] a = pieces(it, 0, Math.min(size, HEAD) - 1), b = pieces(it, Math.max(0, size - TAIL), size - 1);
        for (int k = 0; k < 2; k++) for (int[] r = k == 0 ? a : b; r[0] <= r[1]; r[0]++) {
            if (k == 1 && r[0] <= pieces(it, 0, Math.min(size, HEAD) - 1)[1]) continue;
            need++;
            if (it.h.havePiece(r[0])) have++;
        }
        return new JSONObject().put("ready", have >= need).put("have", have).put("need", need).put("peers", s.numPeers()).put("seeds", s.numSeeds()).put("rate", s.downloadPayloadRate()).put("done", s.totalDone());
    }

    void close(String hash) {
        Item it;
        synchronized (items) { it = items.remove(hash); }
        if (it == null) return;
        it.token = "";
        SessionManager m = sm;
        try { if (m != null) m.remove(it.h); } catch (Throwable t) { /* gone */ }
        final File d = it.dir;
        try { pool.execute(() -> { for (int i = 0; i < 5 && d.exists() && !items.containsKey(hash); i++) { wipe(d); nap(400); } }); } catch (RuntimeException e) { wipe(d); }      // (a last write may still be on its way)
    }

    // ------------------------------------------------------------------ which pieces

    /** the pieces of bytes from..to (inclusive) of the chosen file -> {first, last} */
    private static int[] pieces(Item it, long from, long to) {
        FileStorage fs = it.ti.files();
        long off = fs.fileOffset(it.idx), pl = it.ti.pieceLength();
        return new int[]{(int) ((off + from) / pl), (int) ((off + Math.max(from, to)) / pl)};
    }

    /** Pure: the priority of every piece. head = the places being read (piece numbers); ahead = pieces after each. */
    static int[] plan(int n, int first, int last, int[] places, int ahead, int tail) {
        int[] p = new int[n];
        for (int x : places) for (int i = Math.max(first, x); i <= Math.min(last, x + ahead); i++) p[i] = Math.max(p[i], i - x < 4 ? 7 : i - x < Math.max(4, ahead / 4) ? 6 : 4);
        for (int i = Math.max(first, last - tail + 1); i <= last; i++) p[i] = Math.max(p[i], 6);
        return p;
    }

    private void window(Item it, boolean fresh) {
        long size = it.ti.files().fileSize(it.idx), pl = it.ti.pieceLength();
        int[] all = pieces(it, 0, size - 1);
        long[][] rs = it.readers.toArray(new long[0][]);
        int[] places = new int[Math.max(1, rs.length)];
        places[0] = all[0];
        for (int i = 0; i < rs.length; i++) places[i] = pieces(it, Math.min(size - 1, rs[i][0]), 0)[0];
        int sig = Arrays.hashCode(places);
        if (!fresh && sig == it.lastFirst) return;
        it.lastFirst = sig;
        int ahead = (int) Math.max(4, Math.min(AHEAD / pl, 400)), tail = pieces(it, size - 1, 0)[0] - pieces(it, Math.max(0, size - TAIL), 0)[0] + 1;
        int[] v = plan(it.ti.numPieces(), all[0], all[1], places, ahead, tail);
        Priority[] pr = new Priority[v.length];
        for (int i = 0; i < v.length; i++) pr[i] = v[i] >= 7 ? Priority.TOP_PRIORITY : v[i] == 6 ? Priority.SIX : v[i] == 4 ? Priority.DEFAULT : Priority.IGNORE;
        it.h.prioritizePieces(pr);
        it.h.clearPieceDeadlines();
        int urgent = (int) Math.max(3, Math.min(24, (8L << 20) / pl));
        for (int x : places) for (int i = 0; i < urgent && x + i <= all[1]; i++) if (!it.h.havePiece(x + i)) it.h.setPieceDeadline(x + i, 200 + i * 250);
        if (rs.length == 0) for (int i = Math.max(all[0], all[1] - tail + 1); i <= all[1]; i++) if (!it.h.havePiece(i)) it.h.setPieceDeadline(i, 1500);
    }

    // ------------------------------------------------------------------ the address the player reads

    private void acceptLoop() {
        while (!stopped) {
            try { final Socket s = ss.accept(); pool.execute(() -> serve(s)); }
            catch (IOException e) { if (stopped) return; }
            catch (RuntimeException e) { return; }
        }
    }

    private Item byToken(String path) {
        String r = path.startsWith("/tor/") ? path.substring(5) : "";
        String t = r.length() >= 32 ? r.substring(0, 32) : "";
        if (!t.matches("[0-9a-f]{32}")) return null;
        for (Item it : items.values()) if (t.equals(it.token)) return it;
        return null;
    }

    private void serve(Socket s) {
        try {
            s.setSoTimeout(30000);
            s.setTcpNoDelay(true);
            InputStream in = new BufferedInputStream(s.getInputStream(), 8192);
            OutputStream out = s.getOutputStream();
            String line = TgServer.readLine(in);
            if (line == null) return;
            String[] rl = line.split(" ");
            Map<String, String> h = new HashMap<>();
            for (int i = 0; i < 64; i++) {
                String l = TgServer.readLine(in);
                if (l == null || l.isEmpty()) break;
                int c = l.indexOf(':');
                if (c > 0) h.put(l.substring(0, c).trim().toLowerCase(Locale.ROOT), l.substring(c + 1).trim());
            }
            String host = h.get("host"), me = String.valueOf(ss.getLocalPort());
            if (rl.length < 2 || (host != null && !host.equals("127.0.0.1:" + me) && !host.equals("localhost:" + me))) { TgServer.head(out, 403, "Forbidden", "Content-Length: 0\r\n"); return; }
            if (rl[0].equals("OPTIONS")) { TgServer.head(out, 204, "No Content", "Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: *\r\nContent-Length: 0\r\n"); return; }
            Item it = byToken(rl[1]);
            if (it == null || !(rl[0].equals("GET") || rl[0].equals("HEAD"))) { TgServer.head(out, 404, "Not Found", "Content-Length: 0\r\n"); return; }
            play(it, out, rl[0].equals("HEAD"), h.get("range"));
        } catch (IOException e) {
            /* the player went away */
        } catch (RuntimeException e) {
            /* never takes the app down */
        } finally {
            try { s.close(); } catch (IOException e) { /* closed */ }
        }
    }

    static String mime(String name) {
        String e = TgServer.ext(name);
        switch (e) {
            case ".mp4": case ".m4v": return "video/mp4";
            case ".mkv": return "video/x-matroska";
            case ".webm": return "video/webm";
            case ".avi": return "video/x-msvideo";
            case ".mov": return "video/quicktime";
            case ".ts": case ".m2ts": return "video/mp2t";
            default: return "application/octet-stream";
        }
    }

    private void play(Item it, OutputStream out, boolean headOnly, String range) throws IOException {
        FileStorage fs = it.ti.files();
        final String token = it.token;
        long size = fs.fileSize(it.idx);
        long[] r = TgServer.range(range, size);
        if (r == null) { TgServer.head(out, 416, "Range Not Satisfiable", "Content-Range: bytes */" + size + "\r\nContent-Length: 0\r\n"); return; }
        boolean part = range != null && !range.trim().isEmpty();
        TgServer.head(out, part ? 206 : 200, part ? "Partial Content" : "OK", "Content-Type: " + mime(fs.fileName(it.idx)) + "\r\nAccept-Ranges: bytes\r\n"
                + (part ? "Content-Range: bytes " + r[0] + "-" + r[1] + "/" + size + "\r\n" : "") + "Content-Length: " + (r[1] - r[0] + 1) + "\r\n");
        if (headOnly) return;
        long[] me = {r[0]};
        it.readers.add(me);
        RandomAccessFile f = null;
        try {
            window(it, false);
            long pos = r[0], pl = it.ti.pieceLength(), off = fs.fileOffset(it.idx);
            byte[] buf = new byte[256 * 1024];
            while (pos <= r[1]) {
                int p = (int) ((off + pos) / pl);
                long until = System.currentTimeMillis() + PIECE_WAIT_MS;
                while (!it.h.havePiece(p)) {
                    if (!token.equals(it.token) || stopped || System.currentTimeMillis() > until) return;       // closing short: the player sees a failed read and asks again
                    nap(60);
                }
                if (!token.equals(it.token)) return;
                if (f == null) f = new RandomAccessFile(new File(fs.filePath(it.idx, it.dir.getAbsolutePath())), "r");
                long end = Math.min(r[1], (p + 1L) * pl - off - 1);
                f.seek(pos);
                while (pos <= end) {
                    int n = f.read(buf, 0, (int) Math.min(buf.length, end - pos + 1));
                    if (n <= 0) return;
                    out.write(buf, 0, n);
                    pos += n;
                }
                out.flush();
                me[0] = pos;
                window(it, false);
            }
        } finally {
            it.readers.remove(me);
            if (f != null) try { f.close(); } catch (IOException e) { /* closed */ }
        }
    }

    // ------------------------------------------------------------------ small helpers

    private static void nap(long ms) { try { Thread.sleep(ms); } catch (InterruptedException e) { Thread.currentThread().interrupt(); } }

    private String hex(int bytes) {
        byte[] b = new byte[bytes];
        rnd.nextBytes(b);
        StringBuilder sb = new StringBuilder();
        for (byte x : b) sb.append(String.format(Locale.ROOT, "%02x", x));
        return sb.toString();
    }

    /** deletes a folder of this class (the torrent cache only) */
    static void wipe(File f) {
        File[] l = f.listFiles();
        if (l != null) for (File x : l) wipe(x);
        f.delete();
    }
}
