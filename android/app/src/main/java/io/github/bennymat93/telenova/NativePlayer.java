package io.github.bennymat93.telenova;

import android.graphics.Color;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.view.SurfaceView;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.media3.common.AudioAttributes;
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
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.ui.SubtitleView;
import io.github.anilbeesetti.nextlib.media3ext.ffdecoder.NextRenderersFactory;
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
    private SubtitleView subs;               // 16: picture subtitles (PGS / VobSub / DVB) are drawn here; text cues go to the page
    private float volume = 1f;               // the level "mute" gives back
    private boolean muted;
    private int netRetries;
    private boolean ffmpegOk = true;
    private int id;
    private int seq;
    private boolean readySent, frameSent;
    private long t0;
    private boolean live;
    private int liveRetries;
    int w, h;

    /** V10: the activity hears when the native picture opens / closes / plays (screen on, immersive, PiP). */
    interface Host { void nativeState(boolean open, boolean playing); }
    private final Host host;

    NativePlayer(MainActivity a, FrameLayout root, WebView web, int webBg, Host host) {
        this.a = a; this.root = root; this.web = web; this.webBg = webBg; this.host = host;
    }

    String title = "";
    int currentId() { return id; }

    boolean active() { return p != null; }
    /** a stream that has no picture (radio, music): it may go on playing behind the screen */
    boolean audioOnly() {
        return p != null && p.getPlaybackState() == Player.STATE_READY && !p.getCurrentTracks().isTypeSelected(C.TRACK_TYPE_VIDEO);
    }
    boolean wantsPlay() { return p != null && p.getPlayWhenReady(); }
    boolean playing() { return p != null && p.isPlaying(); }

    private static final String[][] VIDEO = {{"h264", "video/avc"}, {"hevc", "video/hevc"}, {"vp8", "video/x-vnd.on2.vp8"},
            {"vp9", "video/x-vnd.on2.vp9"}, {"av1", "video/av01"}, {"mpeg4", "video/mp4v-es"}, {"mpeg2", "video/mpeg2"}};
    private static final String[][] AUDIO_HW = {{"ac3", "audio/ac3"}, {"eac3", "audio/eac3"}, {"dts", "audio/vnd.dts"}, {"truehd", "audio/true-hd"}};
    private static java.util.Set<String> decoders;
    /** true: the FFmpeg audio extension (nextlib) is part of this APK (it is, for arm64, armv7, x86, x86_64). */
    static final boolean FFMPEG_AUDIO = true;

    /** V10: the video codecs of THIS device (MediaCodecList) instead of a fixed list, plus the surround codecs it can
     *  decode; pip = the device policy (DeviceProfile.pipAllowed). Shape unchanged (web/nativeplay.js caps v1). */
    static JSONObject caps(boolean pip) throws Exception {
        if (decoders == null) {
            java.util.Set<String> d = new java.util.HashSet<>();
            try {
                for (android.media.MediaCodecInfo i : new android.media.MediaCodecList(android.media.MediaCodecList.ALL_CODECS).getCodecInfos())
                    if (!i.isEncoder()) for (String t : i.getSupportedTypes()) d.add(t.toLowerCase(java.util.Locale.ROOT));
            } catch (Throwable t) { /* unknown: every video codec is offered, as before */ }
            decoders = d;
        }
        JSONArray video = new JSONArray(), audio = new JSONArray(new String[]{"aac", "mp3", "opus", "vorbis", "flac", "pcm"});
        for (String[] v : VIDEO) if (decoders.isEmpty() || decoders.contains(v[1])) video.put(v[0]);
        // AC3 / E-AC3 / DTS / TrueHD: the device's own decoder, or else the bundled FFmpeg software decoder (FfmpegAudio)
        for (String[] v : AUDIO_HW) if (FFMPEG_AUDIO || decoders.contains(v[1])) audio.put(v[0]);
        return new JSONObject().put("v", 1).put("engine", "media3")
                .put("containers", new JSONArray(new String[]{"mp4", "m4v", "mov", "mkv", "webm", "ts", "m2ts", "mpegts", "flv", "avi", "ogg", "mp3", "aac", "flac", "wav", "hls", "dash"}))
                .put("video", video).put("audio", audio)
                .put("tg", true).put("pip", pip);
    }

    /** {url, at, live, mime, headers, title} -> {id} | {error} */
    JSONObject open(JSONObject o) throws Exception {
        close();
        String url = o.optString("url");
        // 10.0.2: a Telegram file of the page (tg: {key, size, mime, name}): the bytes come from the page through the
        // loopback server (TgServer); the player reads an address like any other
        JSONObject tg = o.optJSONObject("tg");
        if (tg != null && tg.optString("key").length() > 0) {
            long size = tg.optLong("size", 0);
            if (size <= 0) return new JSONObject().put("error", "source");
            try {
                if (tgServer == null) tgServer = new TgServer(this::askPage);
            } catch (java.io.IOException e) { return new JSONObject().put("error", "source"); }
            url = tgUrl = tgServer.open(tg.optString("key"), size, tg.optString("mime"), tg.optString("name"));
        }
        Uri u = Uri.parse(url);
        if (!"https".equals(u.getScheme()) && !"http".equals(u.getScheme())) return new JSONObject().put("error", "unsupported");
        title = o.optString("title", "");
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
        // V10: audio focus (a navigation prompt, a call or another player pauses / ducks it - critical in a car) and
        // "becoming noisy" (headphones / Bluetooth gone: pause)
        // Audio the phone cannot decode in hardware (AC3 / E-AC3 / DTS / TrueHD) goes to the FFmpeg software decoder
        // (extension mode ON = after the device's own decoders); a decoder that fails to start falls back to the next one
        DefaultRenderersFactory rf;
        try {
            rf = new NextRenderersFactory(a).setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON).setEnableDecoderFallback(true);
        } catch (Throwable t) {                                   // the native library did not load (an unusual ABI): plain player
            ffmpegOk = false;
            rf = new DefaultRenderersFactory(a).setEnableDecoderFallback(true);
        }
        p = new ExoPlayer.Builder(a, rf).setMediaSourceFactory(new DefaultMediaSourceFactory(a).setDataSourceFactory(http))
                .setAudioAttributes(new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
                .setHandleAudioBecomingNoisy(true).build();
        // the viewer's languages first (contract field langs, default ['he']): audio track and embedded subtitles
        JSONArray langs = o.optJSONArray("langs");
        if (langs != null && langs.length() > 0) {
            String[] l = new String[Math.min(4, langs.length())];
            for (int i = 0; i < l.length; i++) l[i] = langs.optString(i, "");
            p.setTrackSelectionParameters(p.getTrackSelectionParameters().buildUpon().setPreferredAudioLanguages(l).setPreferredTextLanguages(l).build());
        }
        live = o.optBoolean("live");
        liveRetries = 0;
        netRetries = 0;
        volume = 1f; muted = false;
        sv = new SurfaceView(a);
        subs = new SubtitleView(a);
        subs.setApplyEmbeddedStyles(true);
        subs.setUserDefaultStyle();
        subs.setUserDefaultTextSize();
        root.addView(sv, 0, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT, android.view.Gravity.CENTER));
        root.addView(subs, 1, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        subs.setFocusable(false);
        root.setBackgroundColor(Color.BLACK);
        web.setBackgroundColor(Color.TRANSPARENT);
        p.setVideoSurfaceView(sv);
        // 10.0.2 QA: back in the app with a PAUSED video (Home and back, a call, the voice / share window) the new surface
        // stayed black until Play. A paused player draws nothing by itself on a surface it gets later: the same position
        // is asked for again, which decodes and shows that frame (no effect while it plays - frames come anyway).
        surfaceLost = false;
        sv.getHolder().addCallback(new android.view.SurfaceHolder.Callback() {
            @Override public void surfaceCreated(android.view.SurfaceHolder h) {
                if (!surfaceLost) return;
                surfaceLost = false;
                final ExoPlayer me0 = p;
                ui.postDelayed(() -> {
                    if (p == null || p != me0 || p.isPlaying() || p.getPlayWhenReady() || live) return;
                    int st = p.getPlaybackState();
                    if (st != Player.STATE_READY && st != Player.STATE_BUFFERING) return;
                    // (the very same millisecond is no seek for the player - it does nothing - so it is one beside it)
                    long pos = p.getCurrentPosition(), dur = p.getDuration();
                    p.seekTo(dur > 0 && pos + 1 >= dur ? Math.max(0, pos - 1) : pos + 1);
                }, 120);
            }
            @Override public void surfaceChanged(android.view.SurfaceHolder h, int f, int w0, int h0) { }
            @Override public void surfaceDestroyed(android.view.SurfaceHolder h) { surfaceLost = true; }
        });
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
            @Override public void onIsPlayingChanged(boolean on) { if (me == id) { tick(); host.nativeState(true, on); } }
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
                List<Cue> pics = new java.util.ArrayList<>();
                for (Cue c : g.cues) {
                    if (c.bitmap != null) pics.add(c);                     // PGS / VobSub / DVB: drawn by the SubtitleView
                    else if (c.text != null && c.text.length() > 0) l.put(c.text.toString());
                }
                if (subs != null) subs.setCues(pics);
                send(me, "cues", "lines", l);
            }
            @Override public void onPositionDiscontinuity(Player.PositionInfo o1, Player.PositionInfo o2, int reason) {
                if (me == id && reason == Player.DISCONTINUITY_REASON_SEEK) ev(me, "state", "state", "seeked");
            }
            @Override public void onPlayerError(PlaybackException e) {
                if (me != id) return;
                // a live stream that fell behind its window: back to the live edge (at most 3 times), no error shown
                if (live && e.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW && liveRetries++ < 3 && p != null) {
                    p.seekToDefaultPosition();
                    p.prepare();
                    return;
                }
                // a video on demand that lost its connection: three quiet retries from where it stopped
                if (!live && p != null && netRetries++ < 3 && (e.errorCode == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED
                        || e.errorCode == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT)) {
                    final long pos = p.getCurrentPosition();
                    ui.postDelayed(() -> { if (me == id && p != null) { p.seekTo(pos); p.prepare(); } }, 1500L * netRetries);
                    return;
                }
                try {
                    JSONObject d = new JSONObject().put("id", me).put("ev", "error").put("code", e.getErrorCodeName()).put("detail", String.valueOf(e.getMessage()));
                    dispatch(d);
                } catch (Exception x) { /* no page */ }
            }
        });
        MediaItem.Builder mb = new MediaItem.Builder().setUri(u);
        String mime = o.optString("mime");
        if (mime.contains("mpegurl") || url.toLowerCase(java.util.Locale.ROOT).contains(".m3u8")) mb.setMimeType(MimeTypes.APPLICATION_M3U8);
        else if (mime.contains("dash") || url.toLowerCase(java.util.Locale.ROOT).contains(".mpd")) mb.setMimeType(MimeTypes.APPLICATION_MPD);
        p.setMediaItem(mb.build());
        double at = o.optDouble("at", 0);
        if (at > 0 && !o.optBoolean("live")) p.seekTo((long) (at * 1000));
        p.setPlayWhenReady(!o.optBoolean("paused"));            // V7.0 field: the pre-roll holds the start
        t0 = System.currentTimeMillis();
        p.prepare();
        tick();
        host.nativeState(true, false);
        return new JSONObject().put("id", me);
    }

    void cmd(int which, String name, Object value) {
        if (p == null || which != id) return;
        switch (name) {
            case "play": p.play(); break;
            case "pause": p.pause(); ev(id, "state", "state", "paused"); break;
            case "seek": p.seekTo((long) (num(value, 0) * 1000)); break;
            case "rate": p.setPlaybackParameters(new PlaybackParameters((float) Math.max(0.25, Math.min(4, num(value, 1))))); break;
            case "volume": volume = (float) Math.max(0, Math.min(1, num(value, 1))); if (!muted) p.setVolume(volume); break;
            case "mute": muted = Boolean.TRUE.equals(value) || "true".equals(String.valueOf(value)); p.setVolume(muted ? 0f : volume); break;
            case "audio": pick(C.TRACK_TYPE_AUDIO, (int) num(value, -1)); break;
            case "sub": pick(C.TRACK_TYPE_TEXT, (int) num(value, -1)); break;
            case "close": close(); break;
            default: break;
        }
    }

    /** seconds forward / back (game pad shoulder buttons, media keys) */
    void seekBy(int sec) { if (p != null) p.seekTo(Math.max(0, p.getCurrentPosition() + sec * 1000L)); }

    void pause() { if (p != null) p.pause(); }

    private boolean surfaceLost;             // the picture's surface went away (the app left the screen) and is not back yet
    private TgServer tgServer;
    private String tgUrl;

    /** TgServer asks the page for the bytes of a range; the page POSTs them back to the push address (web/nativeplay.js tgRead). */
    private void askPage(String key, long start, long end, String pushUrl) {
        final String js = "(function(){var u=" + JSONObject.quote(pushUrl) + ";var f=function(){try{fetch(u+'?e=1',{method:'POST',body:new Uint8Array(0),credentials:'omit'}).catch(function(){})}catch(e){}};"
                + "try{var P=window.TNNPlay;if(!P||!P.tgRead){f();return}P.tgRead(" + JSONObject.quote(key) + "," + start + "," + end + ",{push:u}).catch(f)}catch(e){f()}})()";
        ui.post(() -> { try { web.evaluateJavascript(js, null); } catch (Exception e) { /* page gone */ } });
    }

    /** the activity is going away: the loopback server stops with it */
    void shutdown() {
        close();
        if (tgServer != null) { tgServer.stop(); tgServer = null; }
    }

    void close() {
        if (tgServer != null && tgUrl != null) { tgServer.close(tgUrl); tgUrl = null; }
        ui.removeCallbacks(ticker);
        id = 0;                                        // nothing the released player still says reaches the page
        boolean was = p != null;
        if (p != null) { p.release(); p = null; }
        if (sv != null) { root.removeView(sv); sv = null; }
        if (subs != null) { root.removeView(subs); subs = null; }
        web.setBackgroundColor(webBg);
        root.setBackgroundColor(webBg);
        w = h = 0;
        if (was) host.nativeState(false, false);
    }

    // ------------------------------------------------------------------ inside
    private static double num(Object v, double d) {
        try { return v instanceof Number ? ((Number) v).doubleValue() : Double.parseDouble(String.valueOf(v)); } catch (Exception e) { return d; }
    }

    /** the picture keeps its shape in the middle of the PAGE's area (V10: inside the same bar / cut-out margins as the
     *  page, so the picture and the page's controls line up; the root's size while the page has none yet) */
    private void fit() {
        if (sv == null || w <= 0 || h <= 0) return;
        int X = web.getLeft(), Y = web.getTop(), W = web.getWidth(), H = web.getHeight();
        if (full || W <= 0 || H <= 0) { X = 0; Y = 0; W = root.getWidth(); H = root.getHeight(); }
        if (W <= 0 || H <= 0) return;
        float r = (float) w / h;
        int vw = W, vh = Math.round(W / r);
        if (vh > H) { vh = H; vw = Math.round(H * r); }
        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) sv.getLayoutParams();
        lp.width = vw; lp.height = vh; lp.gravity = android.view.Gravity.TOP | android.view.Gravity.START;
        lp.leftMargin = X + (W - vw) / 2; lp.topMargin = Y + (H - vh) / 2;
        sv.setLayoutParams(lp);
        if (subs != null) subs.setLayoutParams(new FrameLayout.LayoutParams(lp));   // picture subtitles use the picture's frame
    }

    void relayout() { ui.post(this::fit); }

    private boolean full;
    /** the page's full screen covers the whole window (also the bar / cut-out margins): the picture follows it */
    void setFull(boolean on) { if (full != on) { full = on; relayout(); } }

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
