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
import androidx.media3.exoplayer.upstream.DefaultBandwidthMeter;
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy;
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
    // 24/12 (owner: the strict subtitle order - the page waits up to 12 s for this player's track list): the last 'ready'
    // the page got for this item (duration / size / tracks). A 'ready' goes out as soon as the file's tracks are known and
    // again whenever any of it changes (a late HLS / CEA-608 track, the picture's size); never twice the same.
    private String readySig;
    // 24/12: the page chose a subtitle (or none) for this item: until then libVLC's own pick of a "default" track is undone
    // (the page alone decides which subtitle shows - one renderer; Media3 selects no text track by itself, see open())
    private boolean subPicked;
    private long t0;
    // 11.14.11 (owner 23/12, stalls): the state the page was last told (one event per real change; see stateNow), a quiet
    // network retry in progress (the page keeps its spinner meanwhile), when the last error was, the buffer of this item
    private String lastSt;
    private boolean retrying;
    private long lastErrAt;
    private BufferPlan plan;
    private DefaultBandwidthMeter bw;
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

    boolean active() { return p != null || v != null; }
    /** a stream that has no picture (radio, music): it may go on playing behind the screen */
    boolean audioOnly() {
        if (v != null) return v.playing() && !v.hasVideo();
        return p != null && p.getPlaybackState() == Player.STATE_READY && !p.getCurrentTracks().isTypeSelected(C.TRACK_TYPE_VIDEO);
    }
    boolean wantsPlay() { return v != null ? v.wantsPlay() : p != null && p.getPlayWhenReady(); }
    /** 11.10.0: the player plays or will as soon as it can (buffering, a short focus loss): what keeps the screen on -
     *  the same rule as Media3's own PlayerView (ready or buffering, and play wanted). */
    private boolean keepOn() {
        if (p == null) return false;
        int st = p.getPlaybackState();
        return p.getPlayWhenReady() && (st == Player.STATE_READY || st == Player.STATE_BUFFERING);
    }
    boolean playing() { return v != null ? v.playing() : p != null && p.isPlaying(); }

    // ------------------------------------------------------------------ 11.4.0: libVLC, the second engine
    private VlcEngine v;                     // non-null while libVLC plays the current item (p is then null)
    private Uri curUri;
    private String curUa, curRef;
    private static boolean vlcBroken;        // the native library did not load on this device: never tried again

    private static final java.util.Set<String> VLC_EXT = new java.util.HashSet<>(java.util.Arrays.asList(
            "wmv", "asf", "wma", "rm", "rmvb", "ra", "ram", "vob", "divx", "xvid", "3gp2", "3g2", "dv", "f4v", "mxf",
            "nsv", "ogm", "mpg", "mpeg", "m2v", "vro", "wtv", "dvr-ms", "amv", "ape", "wv", "mka", "mk3d"));
    /** 11.4.0: containers Media3 cannot open at all: straight to libVLC (no failed first try). Pure. */
    static boolean vlcFirst(String url, String mime, String name) {
        String m = mime == null ? "" : mime.toLowerCase(java.util.Locale.ROOT);
        if (m.contains("ms-wmv") || m.contains("ms-asf") || m.contains("ms-wma") || m.contains("realmedia")
                || m.contains("vnd.rn-") || m.contains("x-pn-realaudio") || m.contains("divx")) return true;
        return VLC_EXT.contains(ext(name)) || VLC_EXT.contains(ext(url));
    }
    static String ext(String s) {
        if (s == null) return "";
        String x = s.toLowerCase(java.util.Locale.ROOT);
        int q = x.indexOf('?'); if (q >= 0) x = x.substring(0, q);
        int hsh = x.indexOf('#'); if (hsh >= 0) x = x.substring(0, hsh);
        int sl = x.lastIndexOf('/'); if (sl >= 0) x = x.substring(sl + 1);
        int d = x.lastIndexOf('.');
        return d < 0 ? "" : x.substring(d + 1);
    }
    /** 11.4.0: Media3 errors that mean "this format / codec is not mine" (not a network or source error). Pure. */
    static boolean exoCantPlay(int code) {
        return code == PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED
                || code == PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED
                || code == PlaybackException.ERROR_CODE_PARSING_MANIFEST_UNSUPPORTED
                || code == PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED
                || code == PlaybackException.ERROR_CODE_DECODING_FORMAT_EXCEEDS_CAPABILITIES
                || code == PlaybackException.ERROR_CODE_DECODER_INIT_FAILED
                || code == PlaybackException.ERROR_CODE_DECODER_QUERY_FAILED
                || code == PlaybackException.ERROR_CODE_DECODING_FAILED
                || code == PlaybackException.ERROR_CODE_AUDIO_TRACK_INIT_FAILED;
    }

    /** the same item, same id, same controls, in libVLC from posMs. false: libVLC is not available. */
    private boolean toVlc(int me, long posMs, boolean play) {
        if (vlcBroken || curUri == null || me != id) return false;
        SurfaceView nsv = new SurfaceView(a);
        try {
            v = new VlcEngine(a, nsv, new VlcEngine.Listener() {
                @Override public void onState(String s) {
                    ui.post(() -> {
                        if (me != id || v == null) return;
                        if ("ended".equals(s)) { lastSt = null; ev(me, "ended", null, null); }      // (11.17.0: the "playing" of a second viewing is told again)
                        else { if (!"buffering".equals(s)) sendReady(me); sendState(me, s); }
                        if ("playing".equals(s) || "paused".equals(s)) { tick(); host.nativeState(true, "playing".equals(s)); }
                        if ("playing".equals(s) && v.wantsPlay()) vlcFocus(true);      // 11.7.0: audio focus (see vlcFocus)
                    });
                }
                @Override public void onError(String detail) {
                    ui.post(() -> { if (me == id) try { dispatch(new JSONObject().put("id", me).put("ev", "error").put("code", "ERROR_CODE_VLC").put("detail", detail)); } catch (Exception x) { /* no page */ } });
                }
                @Override public void onSize(int w0, int h0) { ui.post(() -> { if (me == id) { w = w0; h = h0; fit(); if (v != null) sendReady(me); } }); }
                @Override public void onFirstFrame() {
                    ui.post(() -> { if (me != id || frameSent) return; frameSent = true; sendReady(me); ev(me, "firstframe", "ms", System.currentTimeMillis() - t0); });
                }
                @Override public void onTracks() { ui.post(() -> { if (me == id && v != null) { vlcNoAutoSub(); sendReady(me); } }); }
            });
        } catch (Throwable t) {                               // no libVLC for this ABI: Media3's own error goes to the page
            vlcBroken = true;
            v = null;
            return false;
        }
        if (p != null) { p.release(); p = null; }
        if (sv != null) root.removeView(sv);
        sv = nsv;
        root.addView(sv, 0, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT, android.view.Gravity.CENTER));
        if (subs != null) subs.setCues(java.util.Collections.emptyList());
        readySent = frameSent = false;
        readySig = null;                               // the same item, a new engine: its own track ids go to the page
        vlcBytes0 = -1; vlcNet = 0;
        lastSt = null; retrying = false;
        v.volume(muted ? 0f : volume);
        v.open(curUri, curUa, curRef, live ? 0 : posMs, play);
        ev(me, "engine", "engine", "vlc");
        tick();
        return true;
    }

    // 11.7.0: libVLC asks Android for no audio focus and ignores "becoming noisy" (Media3 does both itself, see open()):
    // a call, a navigation prompt or another player played OVER the film, and pulled headphones / a Bluetooth speaker
    // that went away left it playing out loud. The same rules as Media3 here: a loss pauses (a short one plays on when it
    // ends), "may duck" lowers the sound, noisy pauses.
    private android.media.AudioManager am;
    private Object focusReq;                 // AudioFocusRequest (Android 8+)
    private boolean focusHeld, focusPaused, ducked;
    private final android.media.AudioManager.OnAudioFocusChangeListener focusL = ch -> ui.post(() -> {
        if (v == null) return;
        if (ch == android.media.AudioManager.AUDIOFOCUS_LOSS || ch == android.media.AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            boolean was = v.wantsPlay();
            if (ch == android.media.AudioManager.AUDIOFOCUS_LOSS) vlcFocus(false);
            else focusPaused = was;
            if (was) { v.pause(); sendState(id, "paused"); }
        } else if (ch == android.media.AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
            ducked = true; v.volume(muted ? 0f : volume * 0.25f);
        } else if (ch == android.media.AudioManager.AUDIOFOCUS_GAIN) {
            ducked = false; v.volume(muted ? 0f : volume);
            if (focusPaused) { focusPaused = false; v.play(); }
        }
    });
    private final android.content.BroadcastReceiver noisy = new android.content.BroadcastReceiver() {
        @Override public void onReceive(android.content.Context c, android.content.Intent i) {
            ui.post(() -> { if (v != null && v.wantsPlay()) { v.pause(); sendState(id, "paused"); } });
        }
    };
    private boolean noisyOn;

    private void vlcFocus(boolean on) {
        try {
            if (am == null) am = (android.media.AudioManager) a.getSystemService(android.content.Context.AUDIO_SERVICE);
            if (on) {
                if (!noisyOn) {
                    try { a.registerReceiver(noisy, new android.content.IntentFilter(android.media.AudioManager.ACTION_AUDIO_BECOMING_NOISY)); noisyOn = true; }
                    catch (Exception e) { /* no receiver: the focus below still counts */ }
                }
                if (focusHeld || am == null) return;
                int r;
                if (android.os.Build.VERSION.SDK_INT >= 26) {
                    if (focusReq == null) focusReq = new android.media.AudioFocusRequest.Builder(android.media.AudioManager.AUDIOFOCUS_GAIN)
                            .setAudioAttributes(new android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_MEDIA)
                                    .setContentType(android.media.AudioAttributes.CONTENT_TYPE_MOVIE).build())
                            .setOnAudioFocusChangeListener(focusL, ui).build();
                    r = am.requestAudioFocus((android.media.AudioFocusRequest) focusReq);
                } else {
                    r = am.requestAudioFocus(focusL, android.media.AudioManager.STREAM_MUSIC, android.media.AudioManager.AUDIOFOCUS_GAIN);
                }
                focusHeld = r == android.media.AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
            } else {
                focusPaused = false; ducked = false;
                if (noisyOn) { noisyOn = false; try { a.unregisterReceiver(noisy); } catch (Exception e) { /* not registered */ } }
                if (!focusHeld || am == null) return;
                focusHeld = false;
                if (android.os.Build.VERSION.SDK_INT >= 26 && focusReq != null) am.abandonAudioFocusRequest((android.media.AudioFocusRequest) focusReq);
                else am.abandonAudioFocus(focusL);
            }
        } catch (Exception e) { /* no audio service: plays as before */ }
    }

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
        for (String v : videoCodecs(decoders, FFMPEG_AUDIO)) video.put(v);
        // AC3 / E-AC3 / DTS / TrueHD: the device's own decoder, or else the bundled FFmpeg software decoder (FfmpegAudio)
        for (String[] v : AUDIO_HW) if (FFMPEG_AUDIO || decoders.contains(v[1])) audio.put(v[0]);
        return new JSONObject().put("v", 1).put("engine", "media3")
                .put("containers", new JSONArray(containers(VlcEngine.present() && !vlcBroken)))
                .put("video", video).put("audio", audio)
                .put("tg", true).put("pip", pip)
                // 11.2.2: embedded subtitle tracks the player shows (text ones go to the page as cues, pictures drawn here)
                .put("subs", new JSONArray(new String[]{"srt", "ass", "ssa", "webvtt", "ttml", "tx3g", "pgs", "vobsub", "dvb"}))
                .put("tenbit", true)
                .put("engines", new JSONArray(VlcEngine.present() && !vlcBroken ? new String[]{"media3", "vlc"} : new String[]{"media3"}));
    }

    /** The file kinds offered to the page. 12.0.0: the ones only libVLC opens are offered only where libVLC is (an x86
     *  release has none): the page then goes straight to its built-in engine. Pure. */
    static java.util.List<String> containers(boolean vlc) {
        java.util.List<String> out = new java.util.ArrayList<>(java.util.Arrays.asList("mp4", "m4v", "mov", "mkv", "webm", "ts", "m2ts", "mpegts",
                "flv", "avi", "ogg", "mp3", "aac", "flac", "wav", "hls", "dash", "vob", "mpg", "mpeg", "divx", "3gp", "3g2", "f4v", "mka"));
        // 11.4.0: libVLC (VlcEngine) plays these inside the app
        if (vlc) out.addAll(java.util.Arrays.asList("wmv", "asf", "wma", "rm", "rmvb", "mxf", "ogm", "ape", "wv"));
        return out;
    }

    /** 11.2.2: the video codecs offered to the page. The device's own decoders, plus - with the bundled FFmpeg extension
     *  (nextlib) - its software decoders (H.264 / HEVC incl. 10-bit / VP8 / VP9 / MPEG-4 / MPEG-2), so a phone or TV box
     *  without the hardware decoder still plays inside the app. Unknown device list: every codec, as before. Pure. */
    static java.util.List<String> videoCodecs(java.util.Set<String> dec, boolean ffmpeg) {
        java.util.List<String> out = new java.util.ArrayList<>();
        for (String[] v : VIDEO)
            if (dec == null || dec.isEmpty() || dec.contains(v[1]) || (ffmpeg && FFMPEG_VIDEO.contains(v[0]))) out.add(v[0]);
        return out;
    }
    private static final java.util.Set<String> FFMPEG_VIDEO = new java.util.HashSet<>(java.util.Arrays.asList("h264", "hevc", "vp8", "vp9", "mpeg4", "mpeg2"));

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
        curUri = u; curUa = null; curRef = null;
        Map<String, String> hd = new HashMap<>();
        JSONObject h0 = o.optJSONObject("headers");
        String ua = null;
        if (h0 != null) for (Iterator<String> it = h0.keys(); it.hasNext(); ) {
            String k = it.next(), v = h0.optString(k);
            if ("user-agent".equalsIgnoreCase(k)) ua = v; else hd.put(k, v);
            if ("referer".equalsIgnoreCase(k)) curRef = v;
        }
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
                .setAllowCrossProtocolRedirects(true).setConnectTimeoutMs(15000).setReadTimeoutMs(url.startsWith("http://127.0.0.1:") ? 95000 : 20000)      // (this device: a torrent's piece / a Telegram part may take a while)
                .setDefaultRequestProperties(hd);
        live = o.optBoolean("live");
        if (ua != null) http.setUserAgent(ua);
        curUa = ua;
        // 12.0: one file from a host on the network: RangeReader (a silent connection is replaced within seconds, several of
        // them on a line slower than the film); HLS / DASH and this device's own servers as before
        String lo = url.toLowerCase(java.util.Locale.ROOT), mi = o.optString("mime").toLowerCase(java.util.Locale.ROOT);
        boolean list = mi.contains("mpegurl") || mi.contains("dash") || lo.contains(".m3u8") || lo.contains(".mpd");
        RangeReader.needBps = 0; RangeSource.lastSize = 0;
        final androidx.media3.datasource.DataSource.Factory files = live || list || url.startsWith("http://127.0.0.1:") || url.startsWith("http://localhost:")
                ? http : new RangeSource.Factory(hd, ua);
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
        // 11.14.11 (owner 23/12, stalls on a TV box): the forward buffer by the heap this device really has (BufferPlan), one
        // steady stream of reads (min = max), a longer refill after a stall; a read that fails is retried inside the loader
        // (6 times, 1-5 s apart, from the same byte) before the player hears of it - the buffer the picture plays from is kept;
        // the Wi-Fi stays in its high-performance mode while the film plays (WAKE_MODE_NETWORK: a TV box's Wi-Fi power saving
        // throttled the line), and the network estimate (the stall line of the fault log) comes from the shared meter
        plan = planNow(live);
        StartControl lc = new StartControl(plan);
        try { bw = DefaultBandwidthMeter.getSingletonInstance(a); } catch (Throwable t) { bw = null; }
        ExoPlayer.Builder pb = new ExoPlayer.Builder(a, rf).setMediaSourceFactory(new DefaultMediaSourceFactory(a).setDataSourceFactory(files)
                        .setLoadErrorHandlingPolicy(new DefaultLoadErrorHandlingPolicy(live ? DefaultLoadErrorHandlingPolicy.DEFAULT_MIN_LOADABLE_RETRY_COUNT_PROGRESSIVE_LIVE : LOAD_RETRIES)))
                .setLoadControl(lc)
                .setWakeMode(C.WAKE_MODE_NETWORK)
                .setAudioAttributes(new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
                .setHandleAudioBecomingNoisy(true);
        if (bw != null) pb.setBandwidthMeter(bw);
        p = pb.build();
        // the viewer's languages first (contract field langs, default ['he']): audio track and embedded subtitles
        JSONArray langs = o.optJSONArray("langs");
        if (langs != null && langs.length() > 0) {
            String[] l = new String[Math.min(4, langs.length())];
            for (int i = 0; i < l.length; i++) l[i] = langs.optString(i, "");
            p.setTrackSelectionParameters(p.getTrackSelectionParameters().buildUpon().setPreferredAudioLanguages(l).build());
        }
        // 24/12 (owner's subtitle order, one renderer): no text track is selected by the player itself - the page reads the
        // track list ('ready') and picks one (cmd sub <id>) or none (cmd sub -1). Before, the preferred text language made
        // Media3 show a track of the file (a forced one too, or a picture track drawn here) before the page had decided.
        p.setTrackSelectionParameters(p.getTrackSelectionParameters().buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build());
        subPicked = false;
        liveRetries = 0;
        netRetries = 0;
        lastSt = null; retrying = false; lastErrAt = 0;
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
        readySig = null;
        w = h = 0;
        final int me = id;
        p.addListener(new Player.Listener() {
            @Override public void onPlaybackStateChanged(int s) {
                if (me != id) return;
                if (s == Player.STATE_READY) { retrying = false; sendReady(me); }
                if (s == Player.STATE_ENDED) { lastSt = null; ev(me, "ended", null, null); }
                else stateNow(me);                             // 11.14.11: buffering / playing / paused, once per change
                host.nativeState(true, keepOn());              // 11.10.0: see keepOn
            }
            // 11.10.0: "playing" for the activity (screen on, PiP, lock-screen state) is keepOn(), not isPlaying(): isPlaying is
            // false while the player buffers, so the screen went dark in the middle of a film that waited for the network
            @Override public void onIsPlayingChanged(boolean on) { if (me == id) { tick(); host.nativeState(true, keepOn()); } }
            // 11.14.11: play() / pause() of a player that is already READY changes no playback state, so the page never heard
            // "playing" after the subtitle hold let the film go (its spinner had only the 'time' ticks to go by)
            @Override public void onPlayWhenReadyChanged(boolean pwr, int reason) { if (me == id) host.nativeState(true, keepOn()); if (me == id && p != null && p.getPlaybackState() == Player.STATE_READY) stateNow(me); }
            @Override public void onVideoSizeChanged(VideoSize vs) { if (me == id && vs.width > 0) { w = vs.width; h = vs.height; fit(); sendReady(me); } }
            @Override public void onRenderedFirstFrame() {
                if (me != id || frameSent) return;
                frameSent = true;
                sendReady(me);
                ev(me, "firstframe", "ms", System.currentTimeMillis() - t0);
            }
            @Override public void onTracksChanged(Tracks t) {
                if (me != id) return;
                // 11.4.0: a picture no decoder here can show (WMV3 / VC-1 / RealVideo in mkv/avi): libVLC instead of sound only
                if (t.containsType(C.TRACK_TYPE_VIDEO) && !t.isTypeSupported(C.TRACK_TYPE_VIDEO, true) && p != null
                        && toVlc(me, p.getCurrentPosition(), p.getPlayWhenReady())) return;
                sendReady(me);                                 // 24/12: the list as soon as it is known, and every change of it
            }
            // 24/12: the duration may come just after the track list (the tracks wait for it in sendReady)
            @Override public void onTimelineChanged(androidx.media3.common.Timeline tl, int reason) { if (me == id) sendReady(me); }
            @Override public void onCues(CueGroup g) {
                if (me != id) return;
                JSONArray l = new JSONArray();
                List<Cue> pics = new java.util.ArrayList<>();
                for (Cue c : g.cues) {
                    if (c.bitmap != null) pics.add(c);                     // PGS / VobSub / DVB: drawn by the SubtitleView
                    else if (c.text != null && c.text.length() > 0) l.put(c.text.toString());
                }
                if (subs != null) subs.setCues(pics);
                // 11.6.0: + how many picture cues are on now (the page's check that a chosen track of the file is not empty)
                try { dispatch(new JSONObject().put("id", me).put("ev", "cues").put("lines", l).put("pics", pics.size())); } catch (Exception e) { /* no page */ }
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
                // 11.14.11: per drop, not per film (a minute without an error gives them back), also a connection that broke
                // mid-read (IO_UNSPECIFIED: "unexpected end of stream", a reset); the page keeps its spinner meanwhile
                long now = System.currentTimeMillis();
                netRetries = BufferPlan.retriesAfter(netRetries, lastErrAt == 0 ? Long.MAX_VALUE : now - lastErrAt);
                lastErrAt = now;
                if (!live && p != null && BufferPlan.netRetry(e.errorCode, NET_RETRY) && netRetries++ < 3) {
                    final long pos = p.getCurrentPosition();
                    retrying = true;
                    sendState(me, "buffering");
                    ui.postDelayed(() -> { if (me == id && p != null) { p.seekTo(pos); p.prepare(); } }, 1500L * netRetries);
                    return;
                }
                retrying = false;
                // 11.4.0: a container / codec Media3 cannot handle: the same item in libVLC, same id and controls
                if (p != null && exoCantPlay(e.errorCode) && toVlc(me, p.getCurrentPosition(), p.getPlayWhenReady())) return;
                try {
                    JSONObject d = new JSONObject().put("id", me).put("ev", "error").put("code", e.getErrorCodeName()).put("detail", String.valueOf(e.getMessage()));
                    dispatch(d);
                } catch (Exception x) { /* no page */ }
            }
        });
        MediaItem.Builder mb = new MediaItem.Builder().setUri(u);
        // 11.7.0: the type in lower case - "application/x-mpegURL" / "application/vnd.apple.mpegURL" (the usual spelling)
        // did not match, and an HLS address without ".m3u8" (a live channel /play?id=...) was opened as a plain file
        String mime = o.optString("mime").toLowerCase(java.util.Locale.ROOT);
        if (mime.contains("mpegurl") || url.toLowerCase(java.util.Locale.ROOT).contains(".m3u8")) mb.setMimeType(MimeTypes.APPLICATION_M3U8);
        else if (mime.contains("dash") || url.toLowerCase(java.util.Locale.ROOT).contains(".mpd")) mb.setMimeType(MimeTypes.APPLICATION_MPD);
        double at = o.optDouble("at", 0);
        JSONObject tg1 = o.optJSONObject("tg");
        if (vlcFirst(url, mime, tg1 != null ? tg1.optString("name") : o.optString("name", title))) {
            t0 = System.currentTimeMillis();
            host.nativeState(true, false);
            if (toVlc(me, (long) (at * 1000), !o.optBoolean("paused"))) return new JSONObject().put("id", me);
            // no libVLC on this device: Media3 tries (it may still play the audio, or report the error)
        }
        p.setMediaItem(mb.build());
        if (at > 0 && !o.optBoolean("live")) p.seekTo((long) (at * 1000));
        p.setPlayWhenReady(!o.optBoolean("paused"));            // V7.0 field: the pre-roll holds the start
        t0 = System.currentTimeMillis();
        p.prepare();
        tick();
        host.nativeState(true, false);
        return new JSONObject().put("id", me);
    }

    void cmd(int which, String name, Object value) {
        if (which != id) return;
        if ("fit".equals(name)) { cover = "cover".equals(String.valueOf(value)); fit(); return; }      // 12.0: "fill the screen"
        if (v != null) { vlcCmd(name, value); return; }
        if (p == null) return;
        switch (name) {
            case "play": p.play(); break;
            case "pause": p.pause(); sendState(id, "paused"); break;
            case "seek": p.seekTo((long) (num(value, 0) * 1000)); break;
            case "rate": p.setPlaybackParameters(new PlaybackParameters((float) Math.max(0.25, Math.min(4, num(value, 1))))); break;
            case "volume": volume = (float) Math.max(0, Math.min(1, num(value, 1))); if (!muted) p.setVolume(volume); break;
            case "mute": muted = Boolean.TRUE.equals(value) || "true".equals(String.valueOf(value)); p.setVolume(muted ? 0f : volume); break;
            case "audio": pick(C.TRACK_TYPE_AUDIO, (int) num(value, -1)); break;
            case "sub": subPicked = true; pick(C.TRACK_TYPE_TEXT, (int) num(value, -1)); break;
            case "close": close(); break;
            default: break;
        }
    }

    private void vlcCmd(String name, Object value) {
        switch (name) {
            case "play": focusPaused = false; vlcFocus(true); v.play(); break;           // 11.7.0: focus before the sound
            case "pause": focusPaused = false; v.pause(); sendState(id, "paused"); break;
            case "seek": v.seek((long) (num(value, 0) * 1000)); ev(id, "state", "state", "seeked"); break;
            case "rate": v.rate((float) Math.max(0.25, Math.min(4, num(value, 1)))); break;
            case "volume": volume = (float) Math.max(0, Math.min(1, num(value, 1))); if (!muted) v.volume(ducked ? volume * 0.25f : volume); break;
            case "mute": muted = Boolean.TRUE.equals(value) || "true".equals(String.valueOf(value)); v.volume(muted ? 0f : ducked ? volume * 0.25f : volume); break;
            case "audio": v.setAudio((int) num(value, -1)); break;
            case "sub": subPicked = true; v.setSpu((int) num(value, -1)); break;
            case "close": close(); break;
            default: break;
        }
    }

    /** seconds forward / back (game pad shoulder buttons, media keys) */
    void seekBy(int sec) {
        if (v != null) v.seek(v.time() + sec * 1000L);
        else if (p != null) p.seekTo(Math.max(0, p.getCurrentPosition() + sec * 1000L));
    }

    void pause() { focusPaused = false; if (v != null) v.pause(); else if (p != null) p.pause(); }   // 11.7.0: never resumed by a focus gain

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
        boolean was = p != null || v != null;
        if (p != null) { p.release(); p = null; }
        if (v != null) { v.release(); v = null; }
        vlcFocus(false);                               // 11.7.0: the focus / noisy receiver of libVLC go with it
        curUri = null;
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
        if (cover ? vh < H : vh > H) { vh = H; vw = Math.round(H * r); }      // (cover: the rest is cut at the screen's edge)
        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) sv.getLayoutParams();
        lp.width = vw; lp.height = vh; lp.gravity = android.view.Gravity.TOP | android.view.Gravity.START;
        lp.leftMargin = X + (W - vw) / 2; lp.topMargin = Y + (H - vh) / 2;
        sv.setLayoutParams(lp);
        if (v != null) v.windowSize(vw, vh);
        if (subs != null) subs.setLayoutParams(new FrameLayout.LayoutParams(lp));   // picture subtitles use the picture's frame
    }

    void relayout() { ui.post(this::fit); }

    private boolean full, cover;
    /** the page's full screen covers the whole window (also the bar / cut-out margins): the picture follows it */
    void setFull(boolean on) { if (full != on) { full = on; relayout(); } }

    /** track ids: group index in the current tracks (stable while one item plays) */
    private void pick(int type, int gi) {
        if (p == null) return;
        if (gi < 0) {
            p.setTrackSelectionParameters(p.getTrackSelectionParameters().buildUpon().setTrackTypeDisabled(type, true).build());
            if (type == C.TRACK_TYPE_TEXT && subs != null) subs.setCues(java.util.Collections.<Cue>emptyList());   // 24/12: 'sub -1' clears a picture line at once
            return;
        }
        List<Tracks.Group> gs = p.getCurrentTracks().getGroups();
        if (gi >= gs.size() || gs.get(gi).getType() != type) return;
        p.setTrackSelectionParameters(p.getTrackSelectionParameters().buildUpon().setTrackTypeDisabled(type, false)
                .setOverrideForType(new TrackSelectionOverride(gs.get(gi).getMediaTrackGroup(), 0)).build());
    }

    private void sendReady(int me) {
        if (me != id) return;
        if (v != null) { sendReadyVlc(me); return; }
        if (p == null) return;
        int st = p.getPlaybackState();
        if (st == Player.STATE_IDLE) return;
        Tracks ts = p.getCurrentTracks();
        long d = p.getDuration();
        // 24/12: READY (or a frame) as before, and now also the moment the file's tracks are known - Media3 lists an MKV's /
        // MP4's tracks and an HLS master's renditions once it has read the header, while it still BUFFERS the picture
        // (a slow debrid start took longer than the page's 12 s wait for the list: the source search and the AI started
        // beside a Hebrew track of the file)
        if (!TrackPolicy.readyNow(st == Player.STATE_READY, frameSent, !ts.isEmpty(), d != C.TIME_UNSET, live)) return;
        try {
            JSONArray tr = new JSONArray();
            List<Tracks.Group> gs = ts.getGroups();
            for (int i = 0; i < gs.size(); i++) {
                Tracks.Group g = gs.get(i);
                String type = g.getType() == C.TRACK_TYPE_AUDIO ? "audio" : g.getType() == C.TRACK_TYPE_TEXT ? "sub" : null;
                if (type == null || g.length == 0) continue;
                // 24/12: a text track no decoder here can show is not offered (the page would pick it and show nothing)
                if ("sub".equals(type) && !g.isSupported()) continue;
                Format f = g.getTrackFormat(0);
                tr.put(new JSONObject().put("id", i).put("type", type).put("lang", f.language == null ? "" : f.language)
                        .put("title", TrackPolicy.title(f.label, (f.selectionFlags & C.SELECTION_FLAG_FORCED) != 0)).put("on", g.isSelected())
                        .put("forced", (f.selectionFlags & C.SELECTION_FLAG_FORCED) != 0));
            }
            VideoSize vs = p.getVideoSize();
            if (vs.width > 0) { w = vs.width; h = vs.height; }
            double dur = d == C.TIME_UNSET ? 0 : d / 1000.0;
            if (dur > 60 && RangeSource.lastSize > 0) RangeReader.needBps = (long) (RangeSource.lastSize * 8 / dur);      // 12.0: what this film needs of the line
            String sig = TrackPolicy.readySig(tr.toString(), dur, live, w > 0 && h > 0);
            if (sig.equals(readySig)) return;
            readySig = sig;
            readySent = true;
            // 11.6.0: pics = its 'cues' events count the picture subtitles too (the page may then call a silent track empty)
            dispatch(new JSONObject().put("id", me).put("ev", "ready").put("dur", dur)
                    .put("w", w).put("h", h).put("tracks", tr).put("pics", true)
                    .put("engine", "media3").put("plan", plan == null ? "" : plan.toString()));
        } catch (Exception e) { /* no page */ }
    }

    /** 24/12: libVLC turns on a subtitle the file marks "default" by itself; until the page has chosen, it is off again
     *  (one renderer: the page decides; a libVLC track would be drawn under the page's own subtitle). */
    private void vlcNoAutoSub() {
        if (v == null || subPicked) return;
        try { if (v.spuOn() >= 0) v.setSpu(-1); } catch (Throwable t) { /* no track list yet */ }
    }

    /** libVLC tracks: the id is libVLC's own track id (what cmd audio / sub gives back) */
    private void sendReadyVlc(int me) {
        if (v == null) return;
        vlcNoAutoSub();
        if (v.length() <= 0 && !live && !frameSent && !v.playing()) return;   // its first tracks come before the length
        try {
            JSONArray tr = new JSONArray();
            org.videolan.libvlc.MediaPlayer.TrackDescription[] au = v.audio(), sp = v.spu();
            int ao = v.audioOn(), so = v.spuOn();
            if (au != null) for (org.videolan.libvlc.MediaPlayer.TrackDescription d : au) if (d.id >= 0)
                tr.put(new JSONObject().put("id", d.id).put("type", "audio").put("lang", "").put("title", d.name == null ? "" : d.name).put("on", d.id == ao));
            if (sp != null) for (org.videolan.libvlc.MediaPlayer.TrackDescription d : sp) if (d.id >= 0)
                tr.put(new JSONObject().put("id", d.id).put("type", "sub").put("lang", "").put("title", d.name == null ? "" : d.name).put("on", d.id == so));
            double dur = v.length() / 1000.0;
            String sig = TrackPolicy.readySig(tr.toString(), dur, live, w > 0 && h > 0);
            if (sig.equals(readySig)) return;
            readySig = sig;
            readySent = true;
            dispatch(new JSONObject().put("id", me).put("ev", "ready").put("dur", dur)
                    .put("w", w).put("h", h).put("tracks", tr).put("engine", "vlc"));
        } catch (Exception e) { /* no page */ }
    }

    private final Runnable ticker = new Runnable() {
        @Override public void run() {
            if (v != null) {
                try {
                    dispatch(new JSONObject().put("id", id).put("ev", "time").put("pos", v.time() / 1000.0)
                            .put("buffered", v.time() / 1000.0).put("playing", v.wantsPlay()).put("buf", v.buffering()).put("net", vlcNetKbps()));
                } catch (Exception e) { /* no page */ }
                ui.postDelayed(this, 500);
                return;
            }
            if (p == null) return;
            try {
                // 11.14.11: buf = the player waits for data right now (the page's spinner follows it every tick, so a lost
                // event can no longer leave the spinner over a playing film); kbps / net: the stall line of the fault log
                dispatch(new JSONObject().put("id", id).put("ev", "time").put("pos", p.getCurrentPosition() / 1000.0)
                        .put("buffered", p.getBufferedPosition() / 1000.0).put("playing", p.getPlayWhenReady())
                        .put("buf", retrying || p.getPlaybackState() == Player.STATE_BUFFERING).put("kbps", videoKbps()).put("net", netKbps()));
            } catch (Exception e) { /* no page */ }
            ui.postDelayed(this, 500);
        }
    };

    private void tick() { ui.removeCallbacks(ticker); ui.post(ticker); }

    // ------------------------------------------------------------------ 11.14.11: state, buffer, rates
    /** quiet retries inside Media3's loader before a read error reaches the player (default 3) */
    static final int LOAD_RETRIES = 6;
    /** the errors a fresh read from the same place may cure (see onPlayerError) */
    static final int[] NET_RETRY = {PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED,
            PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT, PlaybackException.ERROR_CODE_IO_UNSPECIFIED};

    private BufferPlan planNow(boolean isLive) {
        boolean low = false;
        try {
            android.app.ActivityManager am0 = (android.app.ActivityManager) a.getSystemService(android.content.Context.ACTIVITY_SERVICE);
            low = am0 != null && am0.isLowRamDevice();
        } catch (Exception e) { /* unknown: not low */ }
        Runtime rt = Runtime.getRuntime();
        return BufferPlan.of(rt.maxMemory(), rt.totalMemory() - rt.freeMemory(), low, isLive);
    }

    /** the page hears the player's state once per real change: buffering (waits for data, or a quiet network retry) |
     *  playing (ready and play wanted) | paused (ready, held) */
    private void stateNow(int me) {
        if (p == null || me != id) return;
        int s = p.getPlaybackState();
        String st = retrying || s == Player.STATE_BUFFERING ? "buffering" : s == Player.STATE_READY ? (p.getPlayWhenReady() ? "playing" : "paused") : null;
        if (st != null) sendState(me, st);
    }
    private void sendState(int me, String st) {
        if (me != id || st == null || st.equals(lastSt)) return;
        lastSt = st;
        ev(me, "state", "state", st);
    }

    /** the picture's bit rate (kbit/s) as the file states it; 0 = not stated (most MKV) */
    private int videoKbps() {
        try {
            Format f = p == null ? null : p.getVideoFormat();
            if (f == null) return 0;
            int b = f.bitrate > 0 ? f.bitrate : f.averageBitrate > 0 ? f.averageBitrate : f.peakBitrate;
            return b > 0 ? b / 1000 : 0;
        } catch (Exception e) { return 0; }
    }
    // 24/12: libVLC's network rate for the stall line (Media3 has its bandwidth meter): bytes read over the last ~4 s
    private long vlcBytes0 = -1, vlcAt0;
    private int vlcNet;
    private int vlcNetKbps() {
        long b = v == null ? -1 : v.readBytes(), now = android.os.SystemClock.elapsedRealtime();
        if (b < 0) return 0;
        if (vlcBytes0 < 0 || b < vlcBytes0) { vlcBytes0 = b; vlcAt0 = now; return vlcNet; }
        if (now - vlcAt0 >= 4000) { vlcNet = (int) Math.min(Integer.MAX_VALUE, (b - vlcBytes0) * 8 / Math.max(1, now - vlcAt0)); vlcBytes0 = b; vlcAt0 = now; }
        return vlcNet;
    }
    /** what the line gives (kbit/s), Media3's own estimate of the reads so far */
    private int netKbps() {
        try { long b = bw == null ? 0 : bw.getBitrateEstimate(); return b > 0 ? (int) Math.min(Integer.MAX_VALUE, b / 1000) : 0; } catch (Exception e) { return 0; }
    }

    private void ev(int me, String ev, String k, Object v) {
        try { JSONObject d = new JSONObject().put("id", me).put("ev", ev); if (k != null) d.put(k, v); dispatch(d); } catch (Exception e) { /* no page */ }
    }

    private void send(int me, String ev, String k, Object v) { ev(me, ev, k, v); }

    private void dispatch(JSONObject d) {
        web.evaluateJavascript("try{window.dispatchEvent(new CustomEvent('tn-nplayer',{detail:" + d + "}))}catch(e){}", null);
    }
}
