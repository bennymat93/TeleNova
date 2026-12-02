package io.github.bennymat93.telenova;

import android.graphics.Color;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.view.SurfaceView;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.Tracks;
import androidx.media3.common.VideoSize;
import androidx.media3.common.text.Cue;
import androidx.media3.common.text.CueGroup;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

/**
 * 6.7.6: the app's own player behind the page (web/nativeplay.js, provider `nativeplay`). Media3 plays what the
 * WebView cannot (mkv, avi, ts, hevc...). Its SurfaceView sits UNDER the WebView; the page turns transparent
 * (html.nplay) and keeps drawing the toolbar and subtitles. Clear streams only; every time is in SECONDS.
 * One player at a time: a new open closes the old one.
 */
@androidx.annotation.OptIn(markerClass = androidx.media3.common.util.UnstableApi.class)
final class NativePlayer {
    private final MainActivity a;
    private final FrameLayout root;
    private final WebView web;
    private final int webBg;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private ExoPlayer p;
    private SurfaceView sv;
    private int id;
    private int seq;
    private boolean readySent, frameSent;
    private long t0;
    int w, h;

    NativePlayer(MainActivity a, FrameLayout root, WebView web, int webBg) {
        this.a = a; this.root = root; this.web = web; this.webBg = webBg;
    }

    boolean active() { return p != null; }

    static JSONObject caps() throws Exception {
        return new JSONObject().put("v", 1).put("engine", "media3")
                .put("containers", new JSONArray(new String[]{"mp4", "m4v", "mov", "mkv", "webm", "ts", "m2ts", "mpegts", "flv", "avi", "ogg", "mp3", "aac", "flac", "wav", "hls"}))
                .put("video", new JSONArray(new String[]{"h264", "hevc", "vp8", "vp9", "av1", "mpeg4", "mpeg2"}))
                .put("audio", new JSONArray(new String[]{"aac", "mp3", "opus", "vorbis", "flac", "pcm"}))
                .put("tg", false).put("pip", true);
    }

    /** {url, at, live, mime, headers, title} -> {id} | {error} */
    JSONObject open(JSONObject o) throws Exception {
        String url = o.optString("url");
        Uri u = Uri.parse(url);
        if (!"https".equals(u.getScheme()) && !"http".equals(u.getScheme())) return new JSONObject().put("error", "unsupported");
        close();
        Map<String, String> hd = new HashMap<>();
        JSONObject h0 = o.optJSONObject("headers");
        String ua = null;
        if (h0 != null) for (Iterator<String> it = h0.keys(); it.hasNext(); ) {
            String k = it.next(), v = h0.optString(k);
            if ("user-agent".equalsIgnoreCase(k)) ua = v; else hd.put(k, v);
        }
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
                .setAllowCrossProtocolRedirects(true).setConnectTimeoutMs(15000).setReadTimeoutMs(20000)
                .setDefaultRequestProperties(hd);
        if (ua != null) http.setUserAgent(ua);
        p = new ExoPlayer.Builder(a).setMediaSourceFactory(new DefaultMediaSourceFactory(a).setDataSourceFactory(http)).build();
        sv = new SurfaceView(a);
        root.addView(sv, 0, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT, android.view.Gravity.CENTER));
        root.setBackgroundColor(Color.BLACK);
        web.setBackgroundColor(Color.TRANSPARENT);
        p.setVideoSurfaceView(sv);
        id = ++seq;
        readySent = frameSent = false;
        w = h = 0;
        final int me = id;
        p.addListener(new Player.Listener() {
            @Override public void onPlaybackStateChanged(int s) {
                if (me != id) return;
                if (s == Player.STATE_BUFFERING) ev(me, "state", "state", "buffering");
                else if (s == Player.STATE_READY) { sendReady(me); ev(me, "state", "state", p.getPlayWhenReady() ? "playing" : "paused"); }
                else if (s == Player.STATE_ENDED) ev(me, "ended", null, null);
            }
            @Override public void onIsPlayingChanged(boolean on) { if (me == id) tick(); }
            @Override public void onVideoSizeChanged(VideoSize vs) { if (me == id && vs.width > 0) { w = vs.width; h = vs.height; fit(); } }
            @Override public void onRenderedFirstFrame() {
                if (me != id || frameSent) return;
                frameSent = true;
                sendReady(me);
                ev(me, "firstframe", "ms", System.currentTimeMillis() - t0);
            }
            @Override public void onTracksChanged(Tracks t) { if (me == id && readySent) { readySent = false; sendReady(me); } }
            @Override public void onCues(CueGroup g) {
                if (me != id) return;
                JSONArray l = new JSONArray();
                for (Cue c : g.cues) if (c.text != null && c.text.length() > 0) l.put(c.text.toString());
                send(me, "cues", "lines", l);
            }
            @Override public void onPositionDiscontinuity(Player.PositionInfo o1, Player.PositionInfo o2, int reason) {
                if (me == id && reason == Player.DISCONTINUITY_REASON_SEEK) ev(me, "state", "state", "seeked");
            }
            @Override public void onPlayerError(PlaybackException e) {
                if (me != id) return;
                try {
                    JSONObject d = new JSONObject().put("id", me).put("ev", "error").put("code", e.getErrorCodeName()).put("detail", String.valueOf(e.getMessage()));
                    dispatch(d);
                } catch (Exception x) { /* no page */ }
            }
        });
        MediaItem.Builder mb = new MediaItem.Builder().setUri(u);
        String mime = o.optString("mime");
        if (mime.contains("mpegurl") || url.toLowerCase().contains(".m3u8")) mb.setMimeType(MimeTypes.APPLICATION_M3U8);
        else if (mime.contains("dash") || url.toLowerCase().contains(".mpd")) mb.setMimeType(MimeTypes.APPLICATION_MPD);
        p.setMediaItem(mb.build());
        double at = o.optDouble("at", 0);
        if (at > 0 && !o.optBoolean("live")) p.seekTo((long) (at * 1000));
        p.setPlayWhenReady(true);
        t0 = System.currentTimeMillis();
        p.prepare();
        tick();
        return new JSONObject().put("id", me);
    }

    void cmd(int which, String name, Object value) {
        if (p == null || which != id) return;
        switch (name) {
            case "play": p.play(); break;
            case "pause": p.pause(); ev(id, "state", "state", "paused"); break;
            case "seek": p.seekTo((long) (num(value, 0) * 1000)); break;
            case "rate": p.setPlaybackParameters(new PlaybackParameters((float) Math.max(0.25, Math.min(4, num(value, 1))))); break;
            case "volume": p.setVolume((float) Math.max(0, Math.min(1, num(value, 1)))); break;
            case "mute": p.setVolume(Boolean.TRUE.equals(value) || "true".equals(String.valueOf(value)) ? 0f : 1f); break;
            case "audio": pick(C.TRACK_TYPE_AUDIO, (int) num(value, -1)); break;
            case "sub": pick(C.TRACK_TYPE_TEXT, (int) num(value, -1)); break;
            case "close": close(); break;
            default: break;
        }
    }

    void pause() { if (p != null) p.pause(); }

    void close() {
        ui.removeCallbacks(ticker);
        id = 0;                                        // nothing the released player still says reaches the page
        if (p != null) { p.release(); p = null; }
        if (sv != null) { root.removeView(sv); sv = null; }
        web.setBackgroundColor(webBg);
        root.setBackgroundColor(webBg);
        w = h = 0;
    }

    // ------------------------------------------------------------------ inside
    private static double num(Object v, double d) {
        try { return v instanceof Number ? ((Number) v).doubleValue() : Double.parseDouble(String.valueOf(v)); } catch (Exception e) { return d; }
    }

    /** the picture keeps its shape in the middle of the screen */
    private void fit() {
        if (sv == null || w <= 0 || h <= 0) return;
        int W = root.getWidth(), H = root.getHeight();
        if (W <= 0 || H <= 0) return;
        float r = (float) w / h;
        int vw = W, vh = Math.round(W / r);
        if (vh > H) { vh = H; vw = Math.round(H * r); }
        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) sv.getLayoutParams();
        lp.width = vw; lp.height = vh; lp.gravity = android.view.Gravity.CENTER;
        sv.setLayoutParams(lp);
    }

    void relayout() { ui.post(this::fit); }

    /** track ids: group index in the current tracks (stable while one item plays) */
    private void pick(int type, int gi) {
        if (p == null) return;
        if (gi < 0) {
            p.setTrackSelectionParameters(p.getTrackSelectionParameters().buildUpon().setTrackTypeDisabled(type, true).build());
            return;
        }
        List<Tracks.Group> gs = p.getCurrentTracks().getGroups();
        if (gi >= gs.size() || gs.get(gi).getType() != type) return;
        p.setTrackSelectionParameters(p.getTrackSelectionParameters().buildUpon().setTrackTypeDisabled(type, false)
                .setOverrideForType(new TrackSelectionOverride(gs.get(gi).getMediaTrackGroup(), 0)).build());
    }

    private void sendReady(int me) {
        if (readySent || p == null || p.getPlaybackState() == Player.STATE_IDLE) return;
        if (p.getPlaybackState() != Player.STATE_READY && !frameSent) return;
        readySent = true;
        try {
            JSONArray tr = new JSONArray();
            List<Tracks.Group> gs = p.getCurrentTracks().getGroups();
            for (int i = 0; i < gs.size(); i++) {
                Tracks.Group g = gs.get(i);
                String type = g.getType() == C.TRACK_TYPE_AUDIO ? "audio" : g.getType() == C.TRACK_TYPE_TEXT ? "sub" : null;
                if (type == null || g.length == 0) continue;
                Format f = g.getTrackFormat(0);
                tr.put(new JSONObject().put("id", i).put("type", type).put("lang", f.language == null ? "" : f.language)
                        .put("title", f.label == null ? "" : f.label).put("on", g.isSelected()));
            }
            long d = p.getDuration();
            VideoSize vs = p.getVideoSize();
            if (vs.width > 0) { w = vs.width; h = vs.height; }
            dispatch(new JSONObject().put("id", me).put("ev", "ready").put("dur", d == C.TIME_UNSET ? 0 : d / 1000.0)
                    .put("w", w).put("h", h).put("tracks", tr));
        } catch (Exception e) { /* no page */ }
    }

    private final Runnable ticker = new Runnable() {
        @Override public void run() {
            if (p == null) return;
            try {
                dispatch(new JSONObject().put("id", id).put("ev", "time").put("pos", p.getCurrentPosition() / 1000.0)
                        .put("buffered", p.getBufferedPosition() / 1000.0).put("playing", p.getPlayWhenReady()));
            } catch (Exception e) { /* no page */ }
            ui.postDelayed(this, 500);
        }
    };

    private void tick() { ui.removeCallbacks(ticker); ui.post(ticker); }

    private void ev(int me, String ev, String k, Object v) {
        try { JSONObject d = new JSONObject().put("id", me).put("ev", ev); if (k != null) d.put(k, v); dispatch(d); } catch (Exception e) { /* no page */ }
    }

    private void send(int me, String ev, String k, Object v) { ev(me, ev, k, v); }

    private void dispatch(JSONObject d) {
        web.evaluateJavascript("try{window.dispatchEvent(new CustomEvent('tn-nplayer',{detail:" + d + "}))}catch(e){}", null);
    }
}
