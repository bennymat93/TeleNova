package io.github.bennymat93.telenova;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioManager;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.ViewGroup;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.InetAddress;
import java.util.ArrayList;
import java.util.List;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 11.5 phone remote: MainActivity's side of RemoteServer / RemoteSession (docs/PHONE_REMOTE.md 1.4, 1.7, 1.10).
 * Started from the page (TNShell.remoteEnable(true), Settings -> "Phone remote"); stops by itself after 15 minutes
 * without a phone unless "always on". While a phone is connected: Wi-Fi high-performance lock + partial wake lock.
 *
 * Page bridge (shell.js): remoteOut(json) -> fromAgent; remoteInfo() -> info(); remoteEnable(on, always);
 * remoteRevoke(id). Messages to the page: window.TNRemoteAgent.onMsg(json), plus {t:"controllers"} on changes.
 */
final class RemoteHost implements RemoteSession.Host {
    interface Page { void eval(String js); }

    private static final long IDLE_STOP = 15 * 60_000L;

    private final Activity act;
    private final ViewGroup root;
    private final Page page;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final SharedPreferences prefs;
    private RemoteSession session;
    private RemoteServer server;
    private RemoteNsd nsd;
    private RemotePointer pointer;
    private RemoteCapture capture;
    private final List<RemoteSession.Controller> viewers = new ArrayList<>();
    private WifiManager.WifiLock wifiLock;
    private PowerManager.WakeLock wakeLock;
    private AlertDialog asking;

    RemoteHost(Activity act, ViewGroup root, Page page) {
        this.act = act;
        this.root = root;
        this.page = page;
        prefs = act.getSharedPreferences("remote", Context.MODE_PRIVATE);
    }

    /** Started again when the app opens if the owner chose "always on". */
    void autoStart() { if (prefs.getBoolean("always", false)) enable(true, true); }

    boolean on() { return server != null; }

    synchronized JSONObject enable(boolean on, boolean always) {
        prefs.edit().putBoolean("always", on && always).apply();
        if (on && server == null) {
            try {
                session = new RemoteSession(this, prefs.getString("trusted", "[]"));
                server = new RemoteServer(session, this::asset, InetAddress.getByAddress(new byte[]{0, 0, 0, 0}));
                nsd = new RemoteNsd(act);
                nsd.register(deviceName(), server.port);
                ui.removeCallbacks(idleStop);
                ui.postDelayed(idleStop, IDLE_STOP);
            } catch (Exception e) { stop(); }
        } else if (!on) stop();
        return info();
    }

    synchronized void stop() {
        ui.removeCallbacks(idleStop);
        if (nsd != null) { nsd.unregister(); nsd = null; }
        if (server != null) { server.stop(); server = null; }
        session = null;
        ui.post(() -> {
            if (capture != null) { capture.stop(); capture = null; }
            if (pointer != null) { pointer.release(); pointer = null; }
            if (asking != null) { asking.dismiss(); asking = null; }
            synchronized (viewers) { viewers.clear(); }
            locks(false);
        });
    }

    private final Runnable idleStop = new Runnable() {
        @Override public void run() {
            RemoteSession s = session;
            if (s != null && s.controllers().isEmpty() && !prefs.getBoolean("always", false)) stop();
            else if (s != null) ui.postDelayed(this, IDLE_STOP);
        }
    };

    /** What the Settings screen shows: QR address, PIN, trusted phones, connected phones. */
    synchronized JSONObject info() {
        JSONObject o = new JSONObject();
        try {
            o.put("on", server != null).put("always", prefs.getBoolean("always", false)).put("name", deviceName());
            if (server != null && session != null) {
                String ip = RemoteServer.lanAddress();
                JSONObject p = session.pairing();
                o.put("ip", ip == null ? JSONObject.NULL : ip).put("port", server.port)
                        .put("token", p.optString("token")).put("pin", p.optString("pin")).put("exp", p.optLong("exp"))
                        .put("url", ip == null ? JSONObject.NULL : "http://" + ip + ":" + server.port + "/r/#p=" + p.optString("token")
                                + "&n=" + android.net.Uri.encode(deviceName()));
                o.put("trusted", session.trustedList());
                JSONArray c = new JSONArray();
                for (RemoteSession.Controller x : session.controllers()) if (x.authed) c.put(RemoteSession.obj("cid", x.id, "name", x.name));
                o.put("controllers", c);
            } else o.put("trusted", trustedFromPrefs());
        } catch (Exception e) { /* never */ }
        return o;
    }

    synchronized void revoke(String id) {
        if (session != null) session.revoke(id == null || id.isEmpty() ? null : id);
        else {
            RemoteSession s = new RemoteSession(this, prefs.getString("trusted", "[]"));
            s.revoke(id == null || id.isEmpty() ? null : id);
        }
    }

    private JSONArray trustedFromPrefs() { return new RemoteSession(this, prefs.getString("trusted", "[]")).trustedList(); }

    /** TNShell.remoteOut from the page's Agent. */
    void fromAgent(String json) { RemoteSession s = session; if (s != null) s.fromAgent(json); }

    // ------------------------------------------------------------------ RemoteSession.Host
    @Override public void key(int code, String a) {
        ui.post(() -> {
            long t = SystemClock.uptimeMillis();
            boolean dpad = code >= KeyEvent.KEYCODE_DPAD_UP && code <= KeyEvent.KEYCODE_DPAD_CENTER;
            int src = dpad ? InputDevice.SOURCE_DPAD : InputDevice.SOURCE_KEYBOARD;
            if (!"up".equals(a)) act.dispatchKeyEvent(new KeyEvent(t, t, KeyEvent.ACTION_DOWN, code, 0, 0, -1, 0, KeyEvent.FLAG_FROM_SYSTEM, src));
            if (!"down".equals(a)) act.dispatchKeyEvent(new KeyEvent(t, t, KeyEvent.ACTION_UP, code, 0, 0, -1, 0, KeyEvent.FLAG_FROM_SYSTEM, src));
        });
    }

    @Override public void pointer(RemoteSession.Controller c, JSONObject m) {
        ui.post(() -> {
            if (pointer == null) pointer = new RemotePointer(root, (nx, ny, vis) -> {
                RemoteSession s = session;
                if (s != null) s.broadcast(RemoteSession.obj("t", "cursor", "x", nx, "y", ny, "visible", vis));
            });
            switch (m.optString("t")) {
                case "ptr": pointer.move((float) m.optDouble("dx", 0), (float) m.optDouble("dy", 0)); break;
                case "ptrAbs": pointer.moveAbs((float) m.optDouble("x", 0.5), (float) m.optDouble("y", 0.5)); break;
                case "click": pointer.click(m.optString("b", "left"), m.optInt("n", 1)); break;
                case "btn": pointer.button(m.optString("act")); break;
                case "scroll": pointer.scroll((float) m.optDouble("dx", 0), (float) m.optDouble("dy", 0), "line".equals(m.optString("mode"))); break;
                default: toAgent(m.toString());                       // zoom: the page decides (player / zoomable only)
            }
        });
    }

    @Override public void toAgent(String json) {
        page.eval("(function(){try{var A=window.TNRemoteAgent;if(A&&A.onMsg)A.onMsg(" + JSONObject.quote(json) + ")}catch(e){}})()");
    }

    @Override public JSONObject volume(String op, double v) {
        AudioManager am = (AudioManager) act.getSystemService(Context.AUDIO_SERVICE);
        if (am == null) return null;
        int s = AudioManager.STREAM_MUSIC, max = am.getStreamMaxVolume(s);
        if (op != null) switch (op) {
            case "up": am.adjustStreamVolume(s, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI); break;
            case "down": am.adjustStreamVolume(s, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI); break;
            case "set": am.setStreamVolume(s, (int) Math.round(Math.max(0, Math.min(max, v <= 1 ? v * max : v))), AudioManager.FLAG_SHOW_UI); break;
            case "mute": am.adjustStreamVolume(s, Build.VERSION.SDK_INT >= 23 ? AudioManager.ADJUST_TOGGLE_MUTE : AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI); break;
            default:
        }
        boolean muted = Build.VERSION.SDK_INT >= 23 && am.isStreamMute(s);
        return RemoteSession.obj("v", am.getStreamVolume(s), "max", max, "muted", muted);
    }

    @Override public void open(String url) {
        ui.post(() -> {
            try {
                Intent i = new Intent(Intent.ACTION_SEND).setClass(act, MainActivity.class).setType("text/plain")
                        .putExtra(Intent.EXTRA_TEXT, url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                act.startActivity(i);                                  // MainActivity.readIntent -> the page opens the link
            } catch (Exception e) { /* no activity */ }
        });
    }

    @Override public void view(RemoteSession.Controller c, String mode, String q, int fps) {
        ui.post(() -> {
            boolean none;
            synchronized (viewers) { viewers.remove(c); if (!"off".equals(mode)) viewers.add(c); none = viewers.isEmpty(); }
            if (!"off".equals(mode)) {
                if ("full".equals(mode)) c.send(RemoteSession.obj("t", "toast", "s", "full mirror: not in this version, preview instead"));
                if (capture == null) capture = new RemoteCapture(act, d -> {
                    RemoteSession s = session;
                    List<RemoteSession.Controller> to;
                    synchronized (viewers) { to = new ArrayList<>(viewers); }
                    if (s != null) s.broadcastBinary(d, to);
                });
                capture.start(q, fps);
            } else if (none && capture != null) { capture.stop(); capture = null; }
        });
    }

    @Override public void ack(RemoteSession.Controller c, int seq) { ui.post(() -> { if (capture != null) capture.ack(seq); }); }

    @Override public void confirm(String name, RemoteSession.Answer a) {
        ui.post(() -> {
            if (act.isFinishing()) { a.ok(false); return; }
            final boolean[] done = {false};
            String he = "לאשר את הטלפון \"" + name + "\" כשלט?";
            AlertDialog d = new AlertDialog.Builder(act)
                    .setTitle("BN Stream")
                    .setMessage(he + "\n\nAllow \"" + name + "\" as a remote?")
                    .setPositiveButton(android.R.string.ok, (x, w) -> { if (!done[0]) { done[0] = true; a.ok(true); } })
                    .setNegativeButton(android.R.string.cancel, (x, w) -> { if (!done[0]) { done[0] = true; a.ok(false); } })
                    .setOnDismissListener(x -> { if (!done[0]) { done[0] = true; a.ok(false); } asking = null; })
                    .create();
            asking = d;
            d.show();
            ui.postDelayed(() -> { if (!done[0]) d.dismiss(); }, 30000);
        });
    }

    @Override public JSONObject hostInfo() {
        android.util.DisplayMetrics dm = act.getResources().getDisplayMetrics();
        boolean tv = act.getPackageManager().hasSystemFeature("android.software.leanback");
        return RemoteSession.obj("name", deviceName(), "platform", tv ? "androidtv" : "android", "ver", BuildConfig.VERSION_NAME,
                "screen", RemoteSession.obj("w", dm.widthPixels, "h", dm.heightPixels));
    }

    @Override public JSONArray caps() { return new JSONArray().put("ptrNative").put("viewB").put("volume").put("keys"); }

    @Override public void controllersChanged(List<RemoteSession.Controller> now) {
        JSONArray a = new JSONArray();
        int n = 0;
        for (RemoteSession.Controller c : now) if (c.authed) { a.put(RemoteSession.obj("cid", c.id, "name", c.name)); n++; }
        toAgent(RemoteSession.obj("t", "controllers", "list", a).toString());
        final boolean any = n > 0;
        ui.post(() -> {
            locks(any);
            if (!any) {
                if (capture != null) { capture.stop(); capture = null; }
                synchronized (viewers) { viewers.clear(); }
                ui.removeCallbacks(idleStop);
                ui.postDelayed(idleStop, IDLE_STOP);
            }
        });
    }

    @Override public void saveTrusted(String json) { prefs.edit().putString("trusted", json).apply(); }

    @Override public long now() { return System.currentTimeMillis(); }

    // ------------------------------------------------------------------ helpers
    private byte[] asset(String rel) {
        try (InputStream in = act.getAssets().open("web/remote/" + rel)) {
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] b = new byte[16384];
            int r;
            while ((r = in.read(b)) > 0) o.write(b, 0, r);
            return o.toByteArray();
        } catch (Exception e) { return null; }
    }

    private String deviceName() {
        String n = null;
        try { n = android.provider.Settings.Global.getString(act.getContentResolver(), "device_name"); } catch (Exception e) { /* none */ }
        if (n == null || n.trim().isEmpty()) n = Build.MODEL;
        return "BN Stream - " + n.trim();
    }

    private void locks(boolean on) {
        try {
            if (on) {
                if (wifiLock == null) {
                    WifiManager w = (WifiManager) act.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                    if (w != null) {
                        @SuppressWarnings("deprecation") int mode = Build.VERSION.SDK_INT >= 29 ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                        wifiLock = w.createWifiLock(mode, "tn-remote");
                        wifiLock.setReferenceCounted(false);
                        wifiLock.acquire();
                    }
                }
                if (wakeLock == null) {
                    PowerManager pm = (PowerManager) act.getSystemService(Context.POWER_SERVICE);
                    if (pm != null) { wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "telenova:remote"); wakeLock.setReferenceCounted(false); wakeLock.acquire(4 * 3600_000L); }
                }
            } else {
                if (wifiLock != null) { wifiLock.release(); wifiLock = null; }
                if (wakeLock != null) { wakeLock.release(); wakeLock = null; }
            }
        } catch (Throwable t) { /* locks are best effort */ }
    }
}
