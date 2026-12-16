package io.github.bennymat93.telenova;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.SystemClock;
import android.view.PixelCopy;
import android.view.View;

import java.io.ByteArrayOutputStream;

/**
 * 11.5 phone remote, live view mode B "preview" (docs/PHONE_REMOTE.md 1.10): pictures of the app's own window, no
 * consent dialog. PixelCopy of the window (API 26+; older: the view tree drawn into a bitmap) at up to 960 px wide,
 * WebP lossy (API 30+) or JPEG, encoded on a background thread. Ack-paced (spec 1.7): the next picture is taken only
 * after the phones acknowledged the previous one ({t:"ack",seq}) or 300 ms passed, so no queue builds up on slow Wi-Fi.
 * A video in the native player (a SurfaceView layer) is not in these pictures; the phone shows the player panel and the
 * state's poster instead. Mode A (full mirror, MediaProjection + H.264 over WebRTC) is not built yet: caps has no "viewA".
 *
 * Binary frame: 1 byte type (1 = JPEG, 2 = WebP) + 4 bytes seq (big endian) + the picture.
 */
final class RemoteCapture {
    interface Sink { void frame(byte[] data); }

    private static final long ACK_WAIT = 300;

    private final Activity act;
    private final Sink sink;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private HandlerThread thread;
    private Handler work;
    private volatile boolean running, busy;
    private volatile int seq, acked;
    private volatile long sentAt;
    private int width = 960, quality = 70;
    private long interval = 66;
    private Bitmap bmp;

    RemoteCapture(Activity act, Sink sink) { this.act = act; this.sink = sink; }

    /** q low|mid|high, fps 1..30. Called again = new settings. */
    void start(String q, int fps) {
        width = "low".equals(q) ? 640 : "high".equals(q) ? 1280 : 960;
        quality = "low".equals(q) ? 55 : "high".equals(q) ? 82 : 70;
        interval = 1000L / Math.max(1, Math.min(30, fps));
        if (running) return;
        running = true;
        thread = new HandlerThread("tn-remote-cap");
        thread.start();
        work = new Handler(thread.getLooper());
        acked = seq;
        ui.post(tick);
    }

    void stop() {
        running = false;
        ui.removeCallbacks(tick);
        if (thread != null) { thread.quitSafely(); thread = null; }
        work = null;
    }

    boolean running() { return running; }

    void ack(int s) {
        if (s > acked) acked = s;
        if (running && s == seq && !busy) { ui.removeCallbacks(tick); ui.post(tick); }
    }

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (!running) return;
            long now = SystemClock.uptimeMillis();
            long due = sentAt + interval;
            boolean waiting = acked < seq && now - sentAt < ACK_WAIT;
            if (busy || waiting || now < due) { ui.postDelayed(this, Math.max(5, Math.min(interval, waiting ? 20 : due - now))); return; }
            grab();
            ui.postDelayed(this, interval);
        }
    };

    private void grab() {
        View v = act.getWindow().getDecorView();
        int vw = v.getWidth(), vh = v.getHeight();
        if (vw <= 0 || vh <= 0 || work == null) return;
        int w = Math.min(width, vw), h = Math.max(1, Math.round(vh * (w / (float) vw)));
        if (bmp == null || bmp.getWidth() != w || bmp.getHeight() != h) bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        busy = true;
        final Bitmap b = bmp;
        if (Build.VERSION.SDK_INT >= 26) {
            try {
                PixelCopy.request(act.getWindow(), b, r -> {
                    if (r == PixelCopy.SUCCESS) encode(b); else busy = false;
                }, ui);
                return;
            } catch (Throwable t) { /* window not ready: the view tree below */ }
        }
        try {
            Canvas c = new Canvas(b);
            c.scale(w / (float) vw, h / (float) vh);
            v.draw(c);
            encode(b);
        } catch (Throwable t) { busy = false; }
    }

    private void encode(Bitmap src) {
        Handler wk = work;
        if (wk == null) { busy = false; return; }
        final Bitmap copy = src.copy(Bitmap.Config.ARGB_8888, false);   // the next grab may reuse src while this one encodes
        final int q = quality;
        wk.post(() -> {
            try {
                ByteArrayOutputStream o = new ByteArrayOutputStream(64 * 1024);
                o.write(0); o.write(0); o.write(0); o.write(0); o.write(0);
                byte type;
                if (Build.VERSION.SDK_INT >= 30) { copy.compress(Bitmap.CompressFormat.WEBP_LOSSY, q, o); type = 2; }
                else { copy.compress(Bitmap.CompressFormat.JPEG, q, o); type = 1; }
                byte[] d = o.toByteArray();
                int s = seq + 1;
                d[0] = type; d[1] = (byte) (s >>> 24); d[2] = (byte) (s >>> 16); d[3] = (byte) (s >>> 8); d[4] = (byte) s;
                seq = s;
                sentAt = SystemClock.uptimeMillis();
                if (running && d.length <= RemoteServer.MAX_MSG * 4) sink.frame(d);
            } catch (Throwable t) { /* skip this picture */ }
            finally { copy.recycle(); busy = false; }
        });
    }
}
