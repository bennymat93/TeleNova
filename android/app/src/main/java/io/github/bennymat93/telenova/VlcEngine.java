package io.github.bennymat93.telenova;

import android.content.Context;
import android.net.Uri;
import android.view.SurfaceView;

import org.videolan.libvlc.LibVLC;
import org.videolan.libvlc.Media;
import org.videolan.libvlc.MediaPlayer;
import org.videolan.libvlc.interfaces.IVLCVout;

import java.util.ArrayList;

/**
 * 11.4.0: the second engine of NativePlayer (libVLC 3.x). Plays what Media3 cannot open or decode - WMV / ASF / RM /
 * RMVB / VOB / old codecs (WMV3, VC-1, RealVideo, Cinepak ...). NativePlayer keeps its SurfaceView, controls and page
 * events; this class only wraps libVLC so the player can call the same verbs. Every time is in MILLISECONDS here.
 */
final class VlcEngine {
    interface Listener {
        void onState(String s);            // buffering | playing | paused | ended
        void onError(String detail);
        void onSize(int w, int h);
        void onFirstFrame();
        void onTracks();
    }

    private static LibVLC lib;              // one per process (loading the native library is slow)
    private final MediaPlayer mp;
    private final Listener l;
    private boolean wantPlay = true, first, ended;
    private volatile boolean buffering;     // 11.14.11: waits for data now (between a Buffering < 100 and its 100 / Playing)
    private long startAt;
    private boolean begun;                  // 11.17.0: this run of the file has reported Playing (libVLC drops a seek made before)

    /** 12.0.0: is libVLC part of this install (x86 releases leave it out)? Cheap: looks for the file, loads nothing. */
    static boolean present() {
        try {
            return ((dalvik.system.BaseDexClassLoader) VlcEngine.class.getClassLoader()).findLibrary("vlcjni") != null;
        } catch (Throwable t) { return false; }
    }

    /** 12.0.0: loaded here before libVLC does it itself: when a library is missing or does not load, libVLC's own loader
     *  ends the whole process (System.exit), so the app closed on every x86 device at the first file Media3 could not
     *  play. Here the same failure is an ordinary error, thrown to NativePlayer.toVlc, and the page goes on. */
    private static void load() {
        if (!present()) throw new UnsatisfiedLinkError("no libVLC in this build");
        try { System.loadLibrary("c++_shared"); } catch (UnsatisfiedLinkError e) { /* linked by the next one, or inside it */ }
        System.loadLibrary("vlc");
        System.loadLibrary("vlcjni");
    }

    /** throws when the native library is missing for this ABI (x86 releases leave it out) or does not load */
    VlcEngine(Context c, SurfaceView sv, Listener l) {
        this.l = l;
        if (lib == null) {
            load();
            ArrayList<String> opt = new ArrayList<>();
            opt.add("--no-drop-late-frames");
            opt.add("--no-skip-frames");
            opt.add("--http-reconnect");
            opt.add("--network-caching=3000");
            opt.add("--audio-time-stretch");
            opt.add("--no-sub-autodetect-file");
            lib = new LibVLC(c.getApplicationContext(), opt);
        }
        mp = new MediaPlayer(lib);
        IVLCVout vo = mp.getVLCVout();
        vo.setVideoView(sv);
        vo.attachViews((vout, w, h, vw, vh, sarNum, sarDen) -> {
            int dw = vw > 0 ? vw : w, dh = vh > 0 ? vh : h;
            if (sarNum > 0 && sarDen > 0 && sarNum != sarDen) dw = dw * sarNum / sarDen;
            if (dw > 0 && dh > 0) l.onSize(dw, dh);
        });
        mp.setEventListener(e -> {
            switch (e.type) {
                // 11.14.11 (owner 23/12, a spinner over a playing film): libVLC sends Buffering many times a second while its
                // cache refills and, once playing, never a second Playing when it is full again - the page heard "buffering"
                // and nothing after it. Now: one "buffering" when the wait begins, and the state it ends in at 100 %.
                case MediaPlayer.Event.Buffering:
                    if (ended) break;
                    if (e.getBuffering() < 100f) { if (!buffering) { buffering = true; l.onState("buffering"); } }
                    else if (buffering) { buffering = false; l.onState(wantPlay ? "playing" : "paused"); }
                    break;
                case MediaPlayer.Event.Playing:
                    begun = true;
                    if (startAt > 0) { mp.setTime(startAt); startAt = 0; }
                    buffering = false;
                    l.onState("playing"); break;
                case MediaPlayer.Event.Paused: buffering = false; l.onState("paused"); break;
                case MediaPlayer.Event.EndReached: ended = true; buffering = false; l.onState("ended"); break;
                case MediaPlayer.Event.EncounteredError: l.onError("vlc"); break;
                case MediaPlayer.Event.Vout: if (e.getVoutCount() > 0 && !first) { first = true; l.onFirstFrame(); } break;
                case MediaPlayer.Event.ESAdded: case MediaPlayer.Event.ESDeleted: case MediaPlayer.Event.LengthChanged: l.onTracks(); break;
                default: break;
            }
        });
    }

    void open(Uri u, String ua, String referer, long atMs, boolean play) {
        Media m = new Media(lib, u);
        m.setHWDecoderEnabled(true, false);                     // hardware when the codec has one, else software
        if (ua != null && ua.length() > 0) m.addOption(":http-user-agent=" + ua);
        if (referer != null && referer.length() > 0) m.addOption(":http-referrer=" + referer);
        mp.setMedia(m);
        m.release();
        startAt = atMs;
        begun = ended = false;
        wantPlay = play;
        mp.play();
        if (!play) mp.pause();
    }

    void play() { wantPlay = true; if (ended) again(0); else mp.play(); }
    /** 11.17.0: a film that reached its end stays in libVLC's "ended" state: play() and setTime() did nothing there ("Watch
     *  again" and a seek back after the end of a WMV / RealVideo file). It has to be stopped and started once more. */
    private void again(long ms) {
        ended = false; begun = false; startAt = Math.max(0, ms);
        mp.stop();
        mp.play();
        if (!wantPlay) mp.pause();
    }
    void pause() { wantPlay = false; mp.pause(); }
    void seek(long ms) {
        if (ended) { again(ms); return; }
        if (!begun) { startAt = Math.max(0, ms); return; }      // before the first picture: where it will start (the old start place won)
        mp.setTime(Math.max(0, ms));
    }
    void rate(float r) { mp.setRate(r); }
    void volume(float v) { mp.setVolume(Math.round(Math.max(0, Math.min(1, v)) * 100)); }
    boolean wantsPlay() { return wantPlay; }
    boolean playing() { return mp.isPlaying(); }
    boolean buffering() { return buffering && wantPlay; }
    long time() { return Math.max(0, mp.getTime()); }
    long length() { return Math.max(0, mp.getLength()); }
    boolean hasVideo() { return mp.getVideoTracksCount() > 0; }
    /** 24/12: bytes read from the source so far (libVLC's input statistics; -1 = not known): the stall line's network rate
     *  (web/player.js stallLine 'net', as Media3's bandwidth estimate gives it). */
    long readBytes() {
        org.videolan.libvlc.interfaces.IMedia m = null;
        try {
            m = mp.getMedia();                                  // retained: released below
            org.videolan.libvlc.interfaces.IMedia.Stats st = m == null ? null : m.getStats();
            return st == null ? -1 : st.readBytes & 0xffffffffL;
        } catch (Throwable t) { return -1; }
        finally { if (m != null) try { m.release(); } catch (Throwable t) { /* gone */ } }
    }

    void windowSize(int w, int h) { if (w > 0 && h > 0) mp.getVLCVout().setWindowSize(w, h); }

    /** tracks as {id, name, on}; id -1 = "off" is left out */
    MediaPlayer.TrackDescription[] audio() { return mp.getAudioTracks(); }
    MediaPlayer.TrackDescription[] spu() { return mp.getSpuTracks(); }
    int audioOn() { return mp.getAudioTrack(); }
    int spuOn() { return mp.getSpuTrack(); }
    void setAudio(int id) { mp.setAudioTrack(id); }
    void setSpu(int id) { mp.setSpuTrack(id); }

    void release() {
        try { mp.setEventListener(null); } catch (Throwable t) { /* gone */ }
        try { mp.stop(); } catch (Throwable t) { /* gone */ }
        try { mp.getVLCVout().detachViews(); } catch (Throwable t) { /* gone */ }
        try { mp.release(); } catch (Throwable t) { /* gone */ }
    }
}
