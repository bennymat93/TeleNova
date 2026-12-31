package io.github.bennymat93.telenova;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PictureInPictureParams;
import android.app.UiModeManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.Uri;
import android.util.Rational;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.os.SystemClock;
import android.util.Base64;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.webkit.ScriptHandler;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Collections;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * BN Stream (TeleNova) for Android: the browser version of the project in a WebView, on the site's own https origin.
 * The files of web/ are inside the APK and answer the requests for https://bennymat93.github.io/TeleNova/web/ ; when
 * the site has a newer WEB_VERSION the app shows the site itself (same origin, so logins and data are the same).
 */
public class MainActivity extends Activity {
    static final String HOST = "bennymat93.github.io";
    static final String ROOT = "/TeleNova/web/";
    static final String ORIGIN = "https://" + HOST;
    static final String BASE = ORIGIN + ROOT;
    static final String ACTION_FILES = "io.github.bennymat93.telenova.FILES";
    static final String ACTION_REFRESH = "io.github.bennymat93.telenova.REFRESH";
    static final String ACTION_MENU = "io.github.bennymat93.telenova.MENU";
    private static final String SW_UPDATE = "try{navigator.serviceWorker&&navigator.serviceWorker.getRegistration().then(function(r){r&&r.update()})}catch(e){}";
    private static final int REQ_CHOOSE_DEVICE = 1, REQ_CHOOSE_APP = 2, REQ_VOICE = 3, REQ_NOTIF = 4, REQ_REMIND = 5;

    private WebView web;
    private FrameLayout rootView;
    private SharedPreferences prefs;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private boolean tv;                       // the page gets "Android TV" in the user agent (profile.tvUserAgent)
    private DeviceProfile profile;            // V10: which device this is (DeviceProfile.java / DeviceSignals.java)
    private String deviceJs = "";
    private volatile String deviceJson = "";     // 22/12: read by LegacyBridge.device() on the page's thread
    private ScriptHandler deviceScript;       // device.js + the current profile, injected after shell.js
    private int inT, inR, inB, inL;           // the insets the page is kept inside (px)
    private boolean nativeOpen, nativePlaying; // the app's own player (NativePlayer) is open / plays
    private boolean orientationSet;           // full screen asked for an orientation that must be given back
    /** 11.18.0: "true" / "false" (the active network runs through a VPN), "null" when the system does not say */
    private String vpnOn() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
            if (cm == null || Build.VERSION.SDK_INT < 23) return "null";
            android.net.NetworkCapabilities c = cm.getNetworkCapabilities(cm.getActiveNetwork());
            return c == null ? "false" : String.valueOf(c.hasTransport(android.net.NetworkCapabilities.TRANSPORT_VPN));
        } catch (Exception e) { return "null"; }
    }

    private HeartRate hr;                     // window.TNNativeHR (null: no Bluetooth LE)
    private volatile boolean live;            // true: the site is shown; false: the files inside the APK
    private boolean sslFailed;                // the site's certificate was refused in this run
    private boolean liveFailed;               // the site could not be loaded in this run -> built-in copy
    private boolean webPaused;                // 22/12: WebView.onPause() while the app is behind another one
    private MediaKeys mediaKeys;              // 23/12: the app's one media session (headset, car, steering wheel, media panels)
    private boolean started;                  // 23/12: between onStart and onStop (the session's keys take the remote's way)
    private boolean mediaUsed;                // 23/12: something played in this run: the session answers (also while paused)
    private String shellJs = "";
    private boolean docStartScript;
    private boolean pageReady;
    private long createdAt, lastBack;
    private boolean backLong;
    private boolean playing;                  // a video of the page plays (shell.js "play")
    private int vidW, vidH;                   // its size: full-screen orientation and the picture-in-picture shape
    private ConnectivityManager.NetworkCallback netCb;

    private final Chrome chrome = new Chrome();
    private NativePlayer nplay;               // 6.7.6: Media3 under the page (NativePlayer.java)
    private RemoteHost remote;                // 11.5: the phone remote's TV side (RemoteHost.java, docs/PHONE_REMOTE.md)
    private OfficialPlayer official;          // 6.7: a service's own web player inside the app (OfficialPlayer.java)
    private boolean officialFs;               // the full-screen view shown is the official player's
    private View customView;
    private WebChromeClient.CustomViewCallback customCb;
    private ValueCallback<Uri[]> chooser;
    private String pendingLink;
    private String startHash = "";            // what follows BASE in the address the app was asked to open
    private int pendingTries;
    private final Map<String, Save> saves = new java.util.concurrent.ConcurrentHashMap<>();
    private final java.util.concurrent.ExecutorService relays = java.util.concurrent.Executors.newFixedThreadPool(4);
    private final java.util.concurrent.ExecutorService addonNet = java.util.concurrent.Executors.newFixedThreadPool(8);
    // 22/12: decoding audio and copying shared files have a thread of their own: they kept the 4 relay threads busy and
    // the link search's helper calls waited past their time limits on slow boxes
    private final java.util.concurrent.ExecutorService torrents = java.util.concurrent.Executors.newCachedThreadPool(r -> { Thread t = new Thread(r, "tn-torcall"); t.setDaemon(true); return t; });
    private volatile TorrentCore tor;
    private final java.util.concurrent.ExecutorService heavy = java.util.concurrent.Executors.newSingleThreadExecutor();
    private final Map<String, HelperRelay.Call> relayCalls = new java.util.concurrent.ConcurrentHashMap<>();

    /** Where an answer to the page goes: the WebMessage channel (modern WebView) or evaluateJavascript (old WebView). */
    interface Reply { void postMessage(String s); }

    /** A page-load token: only the page that got it from the app may use the old-WebView bridge (frames cannot read it). */
    private volatile String bridgeTok = "";
    private boolean webMsg;                   // WEB_MESSAGE_LISTENER is supported

    private final Reply jsReply = s -> {
        if (web != null) web.evaluateJavascript("(function(){var B=window.TNAndroid;if(B&&B.onmessage)B.onmessage({data:" + JSONObject.quote(s) + "})})()", null);
    };

    /** addJavascriptInterface bridge for WebViews that have no WebMessageListener (Android 7-10 boxes, head units, Fire OS). */
    final class LegacyBridge {
        @android.webkit.JavascriptInterface public void post(final String tok, final String msg) {
            if (tok == null || tok.isEmpty() || !(tok.equals(bridgeTok) || tok.equals(bootTok))) return;
            ui.post(() -> { if (web != null && appPage()) onMessage(msg, jsReply); });
        }
        /** 22/12: the device profile while the page starts. An old WebView gets shell.js / device.js only once the page
         *  has loaded, after app.js chose its layout; this object is there from the first line of the page. Only the
         *  device class (no personal data), as device.js gives it later. */
        @android.webkit.JavascriptInterface public String device() { String j = deviceJson; return j == null ? "" : j; }
        /** 24/12: an old WebView (no document-start scripts: Android 7-10 boxes, Chrome 69-86) ran the page's first
         *  scripts with no app at all: shell.js came by evaluateJavascript at onPageStarted (often lost: it ran before the
         *  new document) and at onPageFinished (after app.js had chosen its layout, after the subtitle order and the game
         *  pad rule had looked for the app). The page's first plain script (web/theme.js) asks for a key here and loads
         *  __tnapp/shell.js?k=<key> with document.write: shell.js + device.js then run before every deferred script.
         *  One key per page load (frames that call this later get nothing), the key is the bridge token too. */
        @android.webkit.JavascriptInterface public String boot() {
            synchronized (bootLock) {
                if (bootIssued) return "";
                bootIssued = true;
                bootKey = LinkRouter.hexToken(new java.security.SecureRandom());
                return bootKey;
            }
        }
    }

    // 24/12: the old-WebView boot key (LegacyBridge.boot): issued once per page load, served once, then the bridge token
    private final Object bootLock = new Object();
    private boolean bootIssued;
    private String bootKey = "";
    private volatile String bootTok = "";

    private static final class Save { File tmp; File dir; String name; OutputStream out; }

    /**
     * While the page's own keyboard is open (web/osk.js sets class="osk_on" on <html>), the WebView asks Android for no
     * keyboard: otherwise the system keyboard opened on top of the page's one (seen on Android TV). Remote and hardware
     * keys still reach the page; the system keyboard comes back as soon as the page's keyboard closes.
     */
    static final class TnWebView extends WebView {
        boolean noIme;
        /** TV / D-pad devices: OK (D-pad centre, Enter) reaches the page even when a text box has the focus. Without this the
         *  system keyboard (Gboard) took it in the IME stage: no keydown in the page, our own keyboard never opened. */
        boolean okFirst;
        TnWebView(Context c) { super(c); }
        @Override public boolean dispatchKeyEventPreIme(KeyEvent e) {
            int k = e.getKeyCode();
            // 11.4.3: a physical remote's key (real device) goes to the page first too, D-pad-like codes as plain D-pad
            boolean ime = imeShown();
            if (hasFocus() && RemoteKeys.pageFirst(k, okFirst, e.isFromSource(android.view.InputDevice.SOURCE_DPAD), ime,
                    RemoteKeys.hardware(e.getDeviceId(), e.getFlags()))) {
                int n = RemoteKeys.normalize(k);
                boolean ans = super.dispatchKeyEvent(RemoteKeys.unpad(n == k ? e : new KeyEvent(e.getDownTime(), e.getEventTime(), e.getAction(), n, e.getRepeatCount(),
                        e.getMetaState(), e.getDeviceId(), e.getScanCode(), e.getFlags(), e.getSource())));   // the page; consumed here whatever it answers
                RemoteKeys.key(e, "preIme", "pageFirst", ans, ime ? "ime" : "");                          // 11.4.4: remote log
                return true;
            }
            boolean r = super.dispatchKeyEventPreIme(e);
            RemoteKeys.key(e, "preIme", hasFocus() ? (r ? "preImeConsumed" : "toIme") : "nofocus", r, ime ? "ime" : "");
            return r;
        }
        /** 11.4.2: which keys go to the page before the system keyboard (IME) sees them. OK on TV (okFirst) as before; and
         *  the D-pad arrows of a remote / TV device whenever the system keyboard is not on the screen: a text box in the
         *  page kept an IME connection that ate every arrow (only OK, sent here first, still reached the page). */
        static boolean pageFirst(int k, boolean okFirst, boolean fromDpad, boolean imeShown) {
            return RemoteKeys.pageFirst(k, okFirst, fromDpad, imeShown, false);
        }
        private boolean imeShown() {
            if (noIme) return false;                      // the page's own keyboard is open: no system keyboard
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.view.WindowInsets w = getRootWindowInsets();
                return w != null && w.isVisible(android.view.WindowInsets.Type.ime());
            }
            // older Android: the system keyboard shrinks the window's visible part (more than 15 % of the screen)
            android.graphics.Rect r = new android.graphics.Rect();
            getWindowVisibleDisplayFrame(r);
            int h = getRootView().getHeight();
            return h > 0 && h - r.bottom > h * 0.15f;
        }
        /** 23/12: every key that reaches the page, whatever the route (RemoteKeys.unpad). */
        @Override public boolean dispatchKeyEvent(KeyEvent e) { return super.dispatchKeyEvent(RemoteKeys.unpad(e)); }
        @Override public android.view.inputmethod.InputConnection onCreateInputConnection(android.view.inputmethod.EditorInfo out) {
            return noIme ? null : super.onCreateInputConnection(out);
        }
        @Override public boolean onCheckIsTextEditor() { return !noIme && super.onCheckIsTextEditor(); }
    }

    // ------------------------------------------------------------------ life cycle
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        createdAt = SystemClock.elapsedRealtime();
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true);   // debug builds only: QA drives the page over adb (chrome://inspect)
        prefs = getSharedPreferences("shell", MODE_PRIVATE);
        RemoteJournal.init(new File(getFilesDir(), "remotelog"));          // 11.4.4: remote log (docs/REMOTE_LOG.md)
        // V10: the device class from real signals (leanback / automotive / touch / input devices / screen / battery);
        // "Android TV" in the user agent for every TV-type device (also TV boxes without leanback), never for cars
        profile = sticky(DeviceProfile.classify(DeviceSignals.read(this, 0, 0, 0, 0)));
        deviceJson = profile.toJson();
        tv = profile.tvUserAgent();
        if (BuildConfig.DEBUG) android.util.Log.i("TNDevice", deviceJson);     // debug builds only: emulator checks
        live = wantLive();
        // 11.14.x: "__tnNoBrowser": no browser app here (a car head unit, a Google TV): the Drive page offers the code sign-in only
        shellJs = (Scanner.available(this) ? "window.__tnQr=1;" : "") + (hasBrowser() ? "" : "window.__tnNoBrowser=1;")
                // 24/12: the app's version for the page (TeleNovaNative.version / build / webBuilt)
                + "window.__tnAppVer=" + JSONObject.quote(BuildConfig.VERSION_NAME) + ";window.__tnAppCode=" + BuildConfig.VERSION_CODE
                + ";window.__tnWebBuilt=" + JSONObject.quote(BuildConfig.WEB_VERSION) + ";" + readAsset("shell.js");
        deviceJs = readAsset("device.js");
        watchFold();
        if (HeartRate.available(this)) hr = new HeartRate(this, js -> { if (web != null) web.evaluateJavascript(js, null); });

        rootView = new FrameLayout(this);
        rootView.setBackgroundColor(0xff0b0d12);
        web = new TnWebView(this);
        ((TnWebView) web).okFirst = profile != null && profile.dpadFirst() && profile.isTv();
        web.setBackgroundColor(0xff0b0d12);
        rootView.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        official = new OfficialPlayer(this, new OfficialPlayer.Host() {
            @Override public void officialFullscreen(View v, WebChromeClient.CustomViewCallback cb) {
                if (customView != null) { cb.onCustomViewHidden(); return; }
                officialFs = true;
                chrome.onShowCustomView(v, cb);
            }
            @Override public void officialFullscreenExit() { if (officialFs) chrome.onHideCustomView(); }
            @Override public void officialClosed() {
                if (!playing) getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                syncSession();
                if (web != null) { web.requestFocus(); web.evaluateJavascript("try{window.TN&&TN.officialClosed&&TN.officialClosed()}catch(e){}", null); }
            }
            @Override public void officialList() {
                if (web != null) { web.requestFocus(); web.evaluateJavascript("try{window.TN&&TN.officialList&&TN.officialList()}catch(e){}", null); }
            }
        });
        nplay = new NativePlayer(this, rootView, web, 0xff0b0d12, this::nativeState);
        mediaKeys = new MediaKeys(this, this::sessionKey);
        PlaybackService.attach(this);
        rootView.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> { if (nplay != null) nplay.relayout(); });
        rootView.addView(official.box, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(rootView);
        if (Build.VERSION.SDK_INT >= 35) {               // edge to edge (targetSdk 35): the page sits inside the bars / keyboard
            rootView.setOnApplyWindowInsetsListener((v, in) -> {
                android.graphics.Insets b = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                if (b.left != inL || b.top != inT || b.right != inR || b.bottom != inB) {
                    inL = b.left; inT = b.top; inR = b.right; inB = b.bottom;
                    ui.removeCallbacks(deviceRefresh); ui.postDelayed(deviceRefresh, 200);   // the page hears the new insets
                }
                ((FrameLayout.LayoutParams) web.getLayoutParams()).setMargins(b.left, b.top, b.right, b.bottom);
                ((FrameLayout.LayoutParams) official.box.getLayoutParams()).setMargins(b.left, b.top, b.right, b.bottom);
                official.box.requestLayout();
                web.requestLayout();                       // the full-screen video (customView) is a sibling and keeps the whole screen
                return WindowInsets.CONSUMED;
            });
        }
        setupWeb();
        watchNetwork();

        // a start from Recents / after the system closed the app carries the old intent: its link is not opened again;
        // the page the viewer was on (the route after '#') comes back instead of the home page
        boolean replay = state != null || (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        startHash = replay ? savedHash(state) : readIntent(getIntent());
        web.loadUrl(BASE + startHash);
        cleanParts();
        remote().autoStart();                              // 11.5: the phone remote, when the owner chose "always on"
        web.requestFocus();
        checkSiteVersion();
        checkWebViewVersion();
        if (!prefs.getBoolean("hint", false)) {
            prefs.edit().putBoolean("hint", true).apply();
            Toast.makeText(this, R.string.hint_menu, Toast.LENGTH_LONG).show();
        }
    }

    // ------------------------------------------------------------------ background audio (PlaybackService)
    // two sources: the app's own player (audio only), and the page's radio / music (shell.js {t:'audio'}, window.__tnAudio)
    private boolean pageAudio;                // an <audio> of the page plays now
    private String pageAudioTitle = "";
    private boolean nativeBg() { return nplay != null && nplay.active(); }
    boolean backgroundPlaying() { return nativeBg() ? nplay.wantsPlay() : pageAudio; }
    String backgroundTitle() { return nativeBg() ? nplay.title : pageAudioTitle; }
    void backgroundCmd(String name) {
        if (nativeBg()) { nplay.cmd(nplay.currentId(), name, null); return; }
        if (web == null || !("play".equals(name) || "pause".equals(name))) return;
        web.evaluateJavascript("try{window.__tnAudio&&__tnAudio('" + name + "')}catch(e){}", null);
    }
    void stopBackgroundAudio() {
        if (nplay != null) nplay.close();
        if (web != null) web.evaluateJavascript("try{window.__tnAudio&&__tnAudio('pause')}catch(e){}", null);
    }

    // ------------------------------------------------------------------ 23/12: the media session (MediaKeys)
    MediaKeys mediaKeys() { return mediaKeys; }

    /** 23/12: the app's media session follows what plays: active once something played in this run (a paused film still
     *  answers the steering wheel's or the headset's play), off behind the screen unless sound goes on there. */
    private void syncSession() {
        if (mediaKeys == null) return;
        boolean nat = nplay != null && nplay.active(), off = official != null && official.isOpen();
        if (playing || pageAudio || nat || off) mediaUsed = true;
        boolean on = nat ? nplay.wantsPlay() : playing || pageAudio || off;
        mediaKeys.update(mediaUsed && (started || PlaybackService.running()), on, nat ? nplay.title : pageAudio ? pageAudioTitle : "", getString(R.string.app_name));
    }

    /** 23/12: a key of the media session (a Bluetooth headset / car, the steering wheel of a car box, a system / launcher /
     *  Google TV media panel), down and up. In front: the remote's route (dispatchKeyEvent), so the page's player, the app's
     *  own player, a full screen and the official player answer it as they answer the remote. Behind the screen: the sound
     *  that goes on there (the app's own player as in front, the page's radio by its play / pause); nothing starts hidden. */
    void sessionKey(KeyEvent e) {
        if (isFinishing() || isDestroyed()) return;
        int k = RemoteKeys.media(e.getKeyCode());
        boolean down = e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0;
        if (!started && k == KeyEvent.KEYCODE_MEDIA_STOP) {
            if (down) { stopBackgroundAudio(); PlaybackService.stop(this); syncSession(); }
            return;
        }
        RemoteKeys.key(e, "session", started ? "remote" : "background", null, playerNow());   // the remote log shows where it came from
        if (started || (nativeBg() && PlaybackService.running())) { dispatchKeyEvent(e); return; }
        if (!down || !PlaybackService.running()) return;
        if (k == KeyEvent.KEYCODE_MEDIA_PLAY) backgroundCmd("play");
        else if (k == KeyEvent.KEYCODE_MEDIA_PAUSE) backgroundCmd("pause");
        else if (k == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE) backgroundCmd(backgroundPlaying() ? "pause" : "play");
    }

    /** Android 13+: the notification right, asked once, the first time something plays that goes on behind the screen. */
    private void askNotifications() {
        if (Build.VERSION.SDK_INT < 33 || prefs.getBoolean("notifAsked", false) || profile == null || !profile.handheldOrDesk()
                || checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED) return;
        prefs.edit().putBoolean("notifAsked", true).apply();
        try { requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, REQ_NOTIF); } catch (Exception e) { /* no dialog */ }
    }

    // ------------------------------------------------------------------ robustness
    private String lastHash = "";             // the route of the page now (after '#'), kept over a crash / process death
    private int rebuilds;
    private long lastRebuild;

    /** The route to come back to: from the saved state, else the one stored a moment ago. Pairing / setup links are never kept. */
    private String savedHash(Bundle state) {
        String h = state != null ? state.getString("hash", "") : prefs.getString("lastHash", "");
        return okHash(h) ? h : "";
    }

    static boolean okHash(String h) {
        return h != null && h.length() > 1 && h.length() < 600 && h.startsWith("#/") && !h.startsWith("#setup=") && !h.startsWith("#pair=")
                && !h.contains("token") && !h.contains("access_token");
    }

    private void rememberHash(String url) {
        if (url == null) return;
        int i = url.indexOf('#');
        String h = i < 0 ? "" : url.substring(i);
        if (okHash(h)) { lastHash = h; prefs.edit().putString("lastHash", h).apply(); }
    }

    @Override protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putString("hash", lastHash);
    }

    /** The WebView's renderer died (out of memory on a TV box / head unit, or a crash): a new one is built, same page. */
    private void rebuildWeb() {
        if (isFinishing() || isDestroyed()) return;
        long now = SystemClock.elapsedRealtime();
        if (now - lastRebuild > 60000) rebuilds = 0;
        lastRebuild = now;
        if (++rebuilds > 4) { Toast.makeText(this, R.string.renderer_failed, Toast.LENGTH_LONG).show(); return; }   // not a loop
        if (nplay != null) nplay.shutdown();
        if (official != null && official.isOpen()) official.close();
        cancelRelays();
        abortSaves();
        if (customView != null) {
            rootView.removeView(customView); customView = null; customCb = null; officialFs = false;
            // 11.10.0: what the full screen changed goes back with it (onHideCustomView is not called for a dead renderer):
            // the phone stayed turned sideways, the system bars hidden and the picture under the camera cut-out
            immersive(false);
            if (orientationSet) { setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED); orientationSet = false; }
            if (Build.VERSION.SDK_INT >= 28) {
                WindowManager.LayoutParams wa = getWindow().getAttributes();
                wa.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT;
                getWindow().setAttributes(wa);
            }
        }
        WebView old = web;
        if (old != null) { rootView.removeView(old); try { old.destroy(); } catch (Exception e) { /* gone */ } }
        web = new TnWebView(this);
        ((TnWebView) web).okFirst = profile != null && profile.dpadFirst() && profile.isTv();
        web.setBackgroundColor(0xff0b0d12);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        if (Build.VERSION.SDK_INT >= 35) lp.setMargins(inL, inT, inR, inB);
        rootView.addView(web, 0, lp);
        nplay = new NativePlayer(this, rootView, web, 0xff0b0d12, this::nativeState);
        PlaybackService.attach(this);
        pageReady = false; playing = false; nativeOpen = false; nativePlaying = false; pageAudio = false;
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        syncSession();
        setupWeb();
        startHash = lastHash;
        web.loadUrl(BASE + startHash);
        web.requestFocus();
        Toast.makeText(this, R.string.renderer_restarted, Toast.LENGTH_SHORT).show();
    }

    @Override public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level >= TRIM_MEMORY_RUNNING_LOW && official != null) official.onTrim();   // a hidden service page frees its memory
        if (level >= TRIM_MEMORY_COMPLETE && web != null && !nativeOpen && !playing) web.freeMemory();
    }

    /** An old Android System WebView (Android 7-10 boxes, head units, Fire OS) cannot run the page: say what to do. */
    private void checkWebViewVersion() {
        try {
            android.content.pm.PackageInfo pi = WebViewCompat.getCurrentWebViewPackage(this);
            if (pi == null || !LinkRouter.webViewTooOld(pi.versionName)) return;
            // 22/12: a box that cannot update its WebView (no store) heard it at every start: once "don't show again", not for
            // this WebView version any more
            final String seenKey = "wv_never_" + pi.versionName;
            if (prefs.getBoolean(seenKey, false)) return;
            final String pkg = pi.packageName;
            new AlertDialog.Builder(this).setTitle(R.string.wv_old_title)
                    .setMessage(getString(R.string.wv_old_text, pi.versionName == null ? "?" : pi.versionName))
                    .setPositiveButton(R.string.wv_update, (d, w) -> {
                        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + pkg)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
                        catch (Exception e) {
                            try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=" + pkg)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
                            catch (Exception x) { Toast.makeText(this, R.string.wv_no_store, Toast.LENGTH_LONG).show(); }
                        }
                    }).setNegativeButton(R.string.upd_no, null)
                    .setNeutralButton(R.string.wv_never, (d, w) -> prefs.edit().putBoolean(seenKey, true).apply()).show();
        } catch (Throwable t) { /* no WebView package info: nothing to say */ }
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String hash = readIntent(intent);
        if (!hash.isEmpty()) { startHash = hash; web.loadUrl(BASE + hash); }   // a "#..." change: the page handles it itself
        pendingTries = 0;                                       // 11.10.0: a new link gets its own tries (an earlier one used them up)
        deliverLink();
    }

    @Override protected void onResume() {
        super.onResume();
        // back in the app: the service worker looks for a new web version (the page shows its own "reload" notice)
        if (web != null && pageReady) {
            web.evaluateJavascript(SW_UPDATE, null);
            // 6.5.1: Telegram checks its socket at once (a dead one is reconnected) instead of waiting for its own ping
            web.evaluateJavascript("try{window.TG&&TG.wake&&TG.wake(true)}catch(e){}", null);
        }
        PlaybackService.stop(this);                             // 11.10.0: started in onPause (a dialog, the shade): in front again
        Updater.resume(this);                                   // back from "allow installing apps": install now
        if (web != null) web.postDelayed(() -> journalSnapshot("resume"), 800);   // 11.4.4: remote log session snapshot
        // remote / D-pad devices: the focus is always inside the page when the app comes back
        if (web != null && customView == null && !(official != null && official.isOpen()) && !web.hasFocus()) web.requestFocus();   // 11.4.3: every device (a box seen as a tablet too)
    }

    // 11.6.0: the window gets the keys back (a dialog closed, the system's volume / notification panel, a TV box's
    // settings overlay, back from picture-in-picture) without onResume: the focus is put back where the keys are
    // read - the page, or the full-screen video's view - so the remote never presses into a view that cannot answer
    @Override public void onWindowFocusChanged(boolean has) {
        super.onWindowFocusChanged(has);
        if (has) ui.post(this::refocusKeys);
        else hatRelease();                                 // 23/12: a held hat does not repeat on behind a dialog / another app
    }

    /** 11.6.0: the view that should hear the remote has the focus (the page, the full-screen view, the official player). */
    private void refocusKeys() {
        if (isFinishing() || web == null) return;
        if (official != null && official.isOpen() && !officialFs) return;            // the official player keeps its own focus
        if (customView != null) { if (!customView.hasFocus()) { customView.setFocusable(true); customView.requestFocus(); } return; }
        if (!web.hasFocus()) web.requestFocus();
    }

    /** V10: rotation, fold / unfold, a new display, DeX, desk / car mode: the profile again, the page hears it. */
    @Override public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        ui.removeCallbacks(deviceRefresh);
        ui.postDelayed(deviceRefresh, 200);
    }

    private final Runnable deviceRefresh = this::refreshDevice;

    // 10.0.2: the fold of a foldable (androidx.window): half-open / flat + the hinge rectangle go into the device profile's
    // "posture", the page hears it through tn-device (web/device.js: data-posture, --hinge-*)
    private androidx.window.java.layout.WindowInfoTrackerCallbackAdapter foldTracker;
    private String foldState = "";
    private int[] foldRect;
    private boolean foldVert;
    private final androidx.core.util.Consumer<androidx.window.layout.WindowLayoutInfo> foldListener = info -> {
        String st = ""; int[] r = null; boolean vert = false;
        float d = getResources().getDisplayMetrics().density;
        for (androidx.window.layout.DisplayFeature f : info.getDisplayFeatures()) {
            if (!(f instanceof androidx.window.layout.FoldingFeature)) continue;
            androidx.window.layout.FoldingFeature ff = (androidx.window.layout.FoldingFeature) f;
            st = ff.getState() == androidx.window.layout.FoldingFeature.State.HALF_OPENED ? "half" : "flat";
            android.graphics.Rect b = ff.getBounds();
            r = new int[]{Math.round(b.left / d), Math.round(b.top / d), Math.round(b.right / d), Math.round(b.bottom / d)};
            vert = ff.getOrientation() == androidx.window.layout.FoldingFeature.Orientation.VERTICAL;
            break;
        }
        if (st.equals(foldState) && java.util.Arrays.equals(r, foldRect) && vert == foldVert) return;
        foldState = st; foldRect = r; foldVert = vert;
        ui.removeCallbacks(deviceRefresh);
        ui.post(deviceRefresh);
    };

    private void watchFold() {
        try {
            foldTracker = new androidx.window.java.layout.WindowInfoTrackerCallbackAdapter(androidx.window.layout.WindowInfoTracker.Companion.getOrCreate(this));
            foldTracker.addWindowLayoutInfoListener(this, androidx.core.content.ContextCompat.getMainExecutor(this), foldListener);
        } catch (Throwable t) { foldTracker = null; }              // a device without the library's needs: no posture, nothing else changes
    }

    private void refreshDevice() {
        if (web == null || isFinishing()) return;
        DeviceProfile np = sticky(DeviceProfile.classify(DeviceSignals.read(this, inT, inR, inB, inL))).withFold(foldState, foldRect, foldVert);
        boolean wasTv = tv;
        profile = np;
        String j = np.toJson();
        if (j.equals(deviceJson)) return;
        deviceJson = j;
        addDeviceScript();
        if (BuildConfig.DEBUG) android.util.Log.i("TNDevice", j);
        web.evaluateJavascript("window.__tnDev&&__tnDev(" + j + ")", null);
        // 22/12: the box turned out to be a TV (its remote woke up after the start) or stopped being one: the user agent,
        // the OK key's first stop and the page's layout follow now, not at the next start of the app
        if (np.tvUserAgent() != wasTv) {
            tv = np.tvUserAgent();
            ((TnWebView) web).okFirst = np.dpadFirst() && np.isTv();
            try {
                WebSettings ws = web.getSettings();
                String ua = ws.getUserAgentString().replace(" Android TV", "");
                if (tv) ua = ua.replace(" TeleNovaApp/", " Android TV TeleNovaApp/");
                ws.setUserAgentString(ua);
            } catch (Throwable t) { /* the page still gets the profile through tn-device */ }
            RemoteKeys.log("device: tv=" + tv + " (" + np.cls + ")");
        }
    }

    /** 22/12: once this device was a TV it stays one (see DeviceProfile.stickyTv); a TV now is remembered. */
    private DeviceProfile sticky(DeviceProfile p) {
        try {
            if (prefs != null && prefs.getBoolean("seen_tv", false)) p = p.stickyTv();
            if (prefs != null && p.isTv() && !prefs.getBoolean("seen_tv", false)) prefs.edit().putBoolean("seen_tv", true).apply();
        } catch (Throwable t) { /* the plain profile */ }
        return p;
    }

    /** device.js with the current profile in front (window.__tnDevInit), registered AFTER shell.js. */
    private String deviceScriptText() { return "window.__tnDevInit=" + deviceJson + ";" + (hr != null ? "window.__tnHrOk=1;" : "") + deviceJs; }

    private void addDeviceScript() {
        if (!docStartScript || web == null) return;
        try {
            if (deviceScript != null) deviceScript.remove();
            deviceScript = WebViewCompat.addDocumentStartJavaScript(web, deviceScriptText(), Collections.singleton(ORIGIN));
        } catch (Exception e) { deviceScript = null; }
    }

    /** The app's own player opened / closed / plays: screen on while it plays, system bars hidden while it is open. */
    private void nativeState(boolean open, boolean on) {
        boolean was = nativeOpen;
        nativeOpen = open;
        nativePlaying = open && on;
        if (nativePlaying || playing || customView != null) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else if (!(official != null && official.isOpen())) getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (open != was && customView == null && profile.immersivePlayback()) immersive(open);
        if (open != was) syncUnder();
        updatePip();
        syncSession();
        PlaybackService.refresh();
        // the first time RADIO / MUSIC plays (no picture): ask once for the notification right (Android 13+), for the
        // lock-screen controls. Never over a film: the system dialog covered the first seconds of every first video.
        if (on && open && nplay != null && nplay.audioOnly()) askNotifications();
    }

    /**
     * The app's own picture is a SurfaceView UNDER the page. In the page's full screen the page is drawn by the
     * full-screen view, and two things then covered the picture (seen on the emulator: sound and subtitles, black
     * screen): that view's black background, and the WebView left behind it, which paints the page's colour over its
     * whole area. Both are see-through while the app's player is open - also when it opens or closes during full screen.
     */
    private void syncUnder() {
        boolean full = customView != null;
        if (full) customView.setBackgroundColor(nativeOpen ? Color.TRANSPARENT : Color.BLACK);
        if (web != null) web.setAlpha(full && nativeOpen ? 0f : 1f);
        if (nplay != null) nplay.setFull(full);
    }

    @Override public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        super.onRequestPermissionsResult(req, perms, res);
        if (req == REQ_REMIND) {                                  // 12.0: "remind me of new episodes" (web/appkit.js)
            if (remReply != null) value(remReply, remKey, Reminders.allowed(this) ? "true" : "false");
            remReply = null;
            return;
        }
        if (req != HeartRate.REQ_PERM || hr == null) return;
        boolean ok = res.length > 0;
        for (int r : res) if (r != PackageManager.PERMISSION_GRANTED) ok = false;
        hr.onPermissions(ok);
    }

    /** 11.10.0: sound that goes on behind the screen: the app's own player with audio only, or the page's radio / music. */
    private boolean backgroundAudioWanted() {
        if (isChangingConfigurations() || isFinishing()) return false;   // leaving the app (Back twice, Exit): the player goes with it
        if (nplay != null && nplay.active()) return nplay.audioOnly() && nplay.wantsPlay();
        return pageAudio;
    }

    // 11.10.0: Android 12+ refuses a foreground service started from the background, and onStop already counts as the
    // background on many devices (the radio then stopped - or was frozen by the system - a few seconds after Home or the
    // power key). onPause is still in the foreground: the service starts here; back in the app (onResume / onStart)
    // it stops again. onStop below starts it too (older Android, a pause that did not come through here).
    @Override protected void onPause() {
        super.onPause();
        boolean inPip = Build.VERSION.SDK_INT >= 24 && isInPictureInPictureMode();
        if (!inPip && backgroundAudioWanted()) PlaybackService.start(this);
    }

    @Override protected void onStop() {
        super.onStop();
        boolean inPip = Build.VERSION.SDK_INT >= 24 && isInPictureInPictureMode();
        if (official != null) official.onStop(inPip);
        if (inPip) return;   // the small window goes on playing
        // radio / music of the app's own player goes on behind the screen (foreground service + lock-screen controls)
        if (nplay != null && nplay.active() && nplay.audioOnly() && nplay.wantsPlay() && !isChangingConfigurations() && !isFinishing()) {
            if (!PlaybackService.running() && !PlaybackService.start(this)) nplay.pause();   // 11.10.0: refused by the system: it pauses with the app, as said
        } else {
            if (nplay != null) nplay.pause();
            // the page's radio / music: the same service keeps the process alive and shows the controls
            if (pageAudio && !nativeBg() && !isChangingConfigurations() && !isFinishing() && !PlaybackService.running() && !PlaybackService.start(this) && web != null)
                web.evaluateJavascript("try{window.__tnAudio&&__tnAudio('pause')}catch(e){}", null);   // 11.10.0: refused: paused
        }
        // a video does not go on playing behind the screen; radio (audio) does
        if (web != null) web.evaluateJavascript("document.querySelectorAll('video').forEach(function(v){try{if(v.videoWidth>0)v.pause()}catch(e){}})", null);
        // 22/12: behind another TV app the page's drawing and animations rest (a weak box has no power to spare); not
        // while its radio / music plays on
        boolean audioOn = pageAudio || (nplay != null && nplay.active() && nplay.audioOnly() && nplay.wantsPlay());
        if (web != null && !audioOn && !webPaused) { web.onPause(); webPaused = true; }
        started = false;                                     // 23/12: the session keys go to the sound behind the screen, if any
        syncSession();
    }

    @Override protected void onStart() {
        super.onStart();
        started = true;                                      // 23/12: the session keys take the remote's way again
        syncSession();
        PlaybackService.stop(this);                          // back in front: the notification is not needed
        if (official != null) official.onStart();
        if (webPaused && web != null) { web.onResume(); webPaused = false; }
        // 22/12: on the built-in copy after a slow start: the site is tried again when the app comes back
        if (liveFailed) ui.postDelayed(backOnlineRetry, 1500);
    }

    @Override protected void onDestroy() {
        if (official != null) official.close();
        if (nplay != null) nplay.shutdown();
        // 11.10.0: the service holds no player of its own: with the activity gone its notification only showed a Play that
        // did nothing (Exit / Back twice while the radio played)
        if (!isChangingConfigurations()) PlaybackService.stop(this);
        if (hr != null) hr.stop();
        if (mediaKeys != null) { mediaKeys.release(); mediaKeys = null; }   // 23/12
        if (remote != null) remote.stop();
        if (foldTracker != null) { try { foldTracker.removeWindowLayoutInfoListener(foldListener); } catch (Throwable t) { /* gone */ } foldTracker = null; }
        ui.removeCallbacks(deviceRefresh);
        ui.removeCallbacks(liveTimeout);
        ui.removeCallbacks(backOnlineRetry);
        if (netCb != null) { try { ((ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE)).unregisterNetworkCallback(netCb); } catch (Exception e) { /* gone */ } netCb = null; }
        cancelRelays();
        relays.shutdownNow();
        addonNet.shutdownNow();
        heavy.shutdownNow();
        torrents.shutdownNow();
        { final TorrentCore tc = tor; tor = null; if (tc != null) tc.stop(); }
        abortSaves();
        if (web != null) { rootView.removeView(web); web.destroy(); web = null; }
        super.onDestroy();
    }

    /** The picture-in-picture window of what plays now: the video's shape (limits Android accepts). */
    @androidx.annotation.RequiresApi(26)
    private PictureInPictureParams pipParams() {
        boolean off = official != null && official.isOpen();     // the service's player: always a small window
        PictureInPictureParams.Builder b = new PictureInPictureParams.Builder();
        double r = 16.0 / 9;
        if (off) r = 16.0 / 9;
        else if (nativeOpen && nplay.w > 0 && nplay.h > 0) r = (double) nplay.w / nplay.h;
        else if (vidW > 0 && vidH > 0) r = (double) vidW / vidH;
        r = Math.max(1 / 2.39, Math.min(2.39, r));
        b.setAspectRatio(new Rational((int) Math.round(r * 1000), 1000));
        if (Build.VERSION.SDK_INT >= 31) {
            b.setAutoEnterEnabled(pipWanted()).setSeamlessResizeEnabled(true);   // Home / gesture: no flash, no onUserLeaveHint race
        }
        return b.build();
    }

    private boolean pipWanted() {
        boolean off = official != null && official.isOpen();
        // only a picture: audio-only playback has nothing to show in a small window
        boolean pic = (playing && vidW > 0) || (nativePlaying && !nplay.audioOnly()) || off;
        return profile != null && profile.pipAllowed() && pic && Build.VERSION.SDK_INT >= 26;
    }

    /** Keeps the system's picture-in-picture parameters current (Android 12+ enters the small window by itself). */
    private void updatePip() {
        if (Build.VERSION.SDK_INT < 26 || isFinishing() || isDestroyed()) return;
        try { setPictureInPictureParams(pipParams()); } catch (Exception e) { /* PiP off for this app / device */ }
    }

    /** Home while a video plays (phone / tablet): the video goes on in a small window. */
    @Override protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (Build.VERSION.SDK_INT >= 31) return;      // auto-enter (updatePip) does it
        if (!pipWanted()) return;
        enterPip();
    }

    private void enterPip() {
        if (Build.VERSION.SDK_INT < 26 || !pipWanted()) return;
        try { enterPictureInPictureMode(pipParams()); } catch (Exception e) { /* PiP turned off for this app / device */ }
    }

    @Override public void onPictureInPictureModeChanged(boolean pip, Configuration c) {
        super.onPictureInPictureModeChanged(pip, c);
        if (official != null) official.setPip(pip);
        if (web != null) web.evaluateJavascript("document.documentElement.classList.toggle('pip'," + pip + ")", null);
    }

    /** After a start on the built-in copy (no connection), the site comes back by itself once there is a network. */
    private void watchNetwork() {
        if (Build.VERSION.SDK_INT < 24) return;
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
            netCb = new ConnectivityManager.NetworkCallback() {
                @Override public void onAvailable(Network n) { ui.postDelayed(MainActivity.this::backOnline, 1500); }
            };
            cm.registerDefaultNetworkCallback(netCb);
        } catch (Exception e) { netCb = null; }
    }

    /** Back on the site after a start on the built-in copy - but never in the middle of a sign-in, a load or a save:
     *  the page says so (TN.busy, web 6.5.1); then it is asked again in 30 s. A page without TN.busy is never busy. */
    private void backOnline() {
        if (web == null || !liveFailed || live || "bundled".equals(prefs.getString("mode", "auto"))) return;
        // 22/12: a network that was there all along (only a slow first load) sends no "available" again: the site is
        // tried every 2 minutes for as long as the built-in copy shows, never in the middle of playing
        if (playing || nativeOpen || customView != null || !pageReady) { ui.removeCallbacks(backOnlineRetry); ui.postDelayed(backOnlineRetry, 120000); return; }
        web.evaluateJavascript("(function(){try{return !!(window.TN&&TN.busy&&TN.busy())}catch(e){return false}})()", v -> {
            if ("true".equals(v)) { ui.removeCallbacks(backOnlineRetry); ui.postDelayed(backOnlineRetry, 30000); }
            else if (web != null && liveFailed && !live && !playing && !nativeOpen && customView == null) refresh();
        });
    }
    private final Runnable backOnlineRetry = this::backOnline;

    // ------------------------------------------------------------------ which copy is shown
    private boolean wantLive() {
        // the site is the content (a web release shows after a refresh, no new APK); the copy inside the APK is for a
        // start without a connection, or when the owner chose "built-in only" in the app menu
        return !liveFailed && !"bundled".equals(prefs.getString("mode", "auto"));
    }

    /** Reads WEB_VERSION of the site in the background (shown in "About"). */
    private void checkSiteVersion() {
        new Thread(() -> {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(BASE + "version.js").openConnection();
                c.setConnectTimeout(6000); c.setReadTimeout(6000); c.setUseCaches(false);
                String body;
                try (InputStream in = c.getInputStream()) { body = new String(readAll(in, 64 * 1024), "UTF-8"); }
                Matcher m = Pattern.compile("WEB_VERSION\\s*=\\s*'([0-9][0-9A-Za-z.\\-]*)'").matcher(body);
                if (!m.find()) return;
                final String v = m.group(1);
                prefs.edit().putString("siteVersion", v).apply();
            } catch (Exception e) { /* offline: the stored answer stays */ }
        }, "tn-version").start();
    }

    // ------------------------------------------------------------------ WebView
    private void setupWeb() {
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        // http addons (fetch) and direct http links inside the https page: compatibility mode still blocks fetch and
        // auto-upgrades media to https, so allow all; scripts stay limited by the page CSP
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setSupportMultipleWindows(true);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);
        s.setSupportZoom(false);                 // the page has its own display-size control
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        // "Android TV" makes the page choose its TV layout (remote-control navigation) on TV devices and boxes
        s.setUserAgentString(s.getUserAgentString() + (tv ? " Android TV" : "") + " TeleNovaApp/" + BuildConfig.VERSION_NAME + " BNStream/" + BuildConfig.VERSION_NAME);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);     // embedded players (trailers)
        // 24/12 (owner: full design depth on Google TV / KM6, and speed): the service worker serves the site's files
        // (sw.js, versioned cache) - the WebView's own HTTP cache stays in its normal mode (never cache-first: an old
        // index.html would mix with new scripts). The renderer counts as important while the app is on the screen (the
        // system takes it last when memory runs short; not when the app is behind another one), and from 3 GB of RAM it
        // rasters the tiles just outside the screen too (rows that slide in on a remote's arrow are drawn already). The
        // WebView keeps no layer type of its own: it is hardware-drawn with the window (android:hardwareAccelerated), and a
        // hardware layer on it would add a second full-screen buffer over the native player's surface.
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        if (Build.VERSION.SDK_INT >= 26) {
            try { web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true); } catch (Exception e) { /* older WebView: default */ }
        }
        if (profile != null && profile.fullDepth()) s.setOffscreenPreRaster(true);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);

        ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest r) { return serve(r); }
        });
        webMsg = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER);
        boolean docStart = webMsg && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT);
        // 24/12: also where messages work but document-start scripts do not: its boot() brings shell.js in early
        if (!webMsg || !docStart) web.addJavascriptInterface(new LegacyBridge(), "TNAndroidJ");
        if (webMsg) {
            WebViewCompat.addWebMessageListener(web, "TNAndroid", Collections.singleton(ORIGIN),
                    (view, message, sourceOrigin, isMainFrame, reply) -> {
                        // the site's own origin AND the app's page (not another page of the same host)
                        if (isMainFrame && ORIGIN.equals(String.valueOf(sourceOrigin)) && appPage()) onMessage(message.getData(), reply::postMessage);
                    });
        }
        if (docStart) {
            WebViewCompat.addDocumentStartJavaScript(web, shellJs, Collections.singleton(ORIGIN));
            docStartScript = true;
            addDeviceScript();
        }
        web.setWebViewClient(new Client());
        web.setWebChromeClient(chrome);
        web.setDownloadListener((url, ua, disposition, mime, len) -> { if (!url.startsWith("blob:")) openExternal(url); });
    }

    /** A request for the web folder of the site is answered from the APK (unless the site itself is shown). */
    private WebResourceResponse serve(WebResourceRequest r) {
        if (AdBlock.blocked(r.getUrl())) return AdBlock.empty();   // 6.7.7: ad / tracker hosts (AdBlock.java)
        WebResourceResponse boot = bootScript(r);                  // 24/12: the old WebView's shell, live or built-in
        if (boot != null) return boot;
        if (live) return null;
        Uri u = r.getUrl();
        String p = u.getPath();
        if (!"https".equals(u.getScheme()) || !HOST.equals(u.getHost()) || p == null || !"GET".equalsIgnoreCase(r.getMethod())) return null;
        if (p.equals("/TeleNova/web")) p = ROOT;
        if (!p.startsWith(ROOT)) return null;
        String rel = p.substring(ROOT.length());
        if (rel.isEmpty()) rel = "index.html";
        if (rel.contains("..")) return plain(404, "Not Found");
        if (rel.startsWith("data/")) {                       // programme guide and other data the site refreshes daily
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(u.toString()).openConnection();
                c.setConnectTimeout(4000); c.setReadTimeout(8000);
                if (c.getResponseCode() == 200) return respond(mime(rel), c.getInputStream());
                c.disconnect();
            } catch (Exception e) { /* offline: the copy in the APK */ }
        }
        try { return respond(mime(rel), getAssets().open("web/" + rel)); }
        catch (IOException e) { return plain(404, "Not Found"); }
    }

    /** 24/12: GET https://<site>/TeleNova/.../__tnapp/shell.js?k=<the key boot() gave> -> shell.js + device.js with the key
     *  as the bridge token; any other key (or a second ask) -> an empty script. null: not this address. */
    private WebResourceResponse bootScript(WebResourceRequest r) {
        Uri u = r.getUrl();
        String p = u.getPath();
        if (!LinkRouter.isBootScript(u.getScheme(), u.getHost(), p, HOST) || !"GET".equalsIgnoreCase(r.getMethod())) return null;
        String k = u.getQueryParameter("k"), body = "";
        // a frame of another site (a trailer's player) that asked boot() first gets nothing: the script is the site's own
        String ref = null;
        try { Map<String, String> rh = r.getRequestHeaders(); if (rh != null) for (Map.Entry<String, String> en : rh.entrySet()) if ("referer".equalsIgnoreCase(en.getKey())) ref = en.getValue(); }
        catch (Exception e) { ref = null; }
        boolean own = ref == null || ref.isEmpty() || HOST.equals(Uri.parse(ref).getHost());
        synchronized (bootLock) {
            if (own && k != null && !k.isEmpty() && k.equals(bootKey)) {
                bootKey = "";                                     // served once
                bootTok = k;
                body = "window.__tnTok='" + k + "';window.__tnShellEarly=1;" + shellJs + "\n;" + deviceScriptText();
            }
        }
        Map<String, String> h = new HashMap<>();
        h.put("Cache-Control", "no-store");
        try {
            return new WebResourceResponse("text/javascript", "utf-8", 200, "OK", h, new ByteArrayInputStream(body.getBytes("UTF-8")));
        } catch (java.io.UnsupportedEncodingException e) { return null; }
    }

    private static WebResourceResponse respond(String mime, InputStream in) {
        Map<String, String> h = new HashMap<>();
        h.put("Cache-Control", "no-cache");
        boolean text = mime.startsWith("text/") || mime.contains("json") || mime.contains("javascript") || mime.contains("xml");
        return new WebResourceResponse(mime, text ? "utf-8" : null, 200, "OK", h, in);
    }

    private static WebResourceResponse plain(int status, String reason) {
        return new WebResourceResponse("text/plain", "utf-8", status, reason, new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }

    private static String mime(String path) {
        int i = path.lastIndexOf('.');
        switch (i < 0 ? "" : path.substring(i + 1).toLowerCase(Locale.ROOT)) {
            case "html": case "htm": return "text/html";
            case "js": case "mjs": return "text/javascript";
            case "css": return "text/css";
            case "json": case "map": return "application/json";
            case "webmanifest": return "application/manifest+json";
            case "png": return "image/png";
            case "jpg": case "jpeg": return "image/jpeg";
            case "webp": return "image/webp";
            case "gif": return "image/gif";
            case "svg": return "image/svg+xml";
            case "ico": return "image/x-icon";
            case "woff2": return "font/woff2";
            case "woff": return "font/woff";
            case "xml": return "text/xml";
            case "txt": return "text/plain";
            case "vtt": return "text/vtt";
            case "mp3": return "audio/mpeg";
            case "mp4": return "video/mp4";
            case "wasm": return "application/wasm";
            default: return "application/octet-stream";
        }
    }

    /** The page shown now is the app's own (https://bennymat93.github.io/TeleNova/web/...): only it gets the bridge. */
    private boolean appPage() {
        String u = web == null ? null : web.getUrl();
        return u != null && isApp(Uri.parse(u));
    }

    private static boolean isApp(Uri u) {
        String p = u.getPath();
        return "https".equals(u.getScheme()) && HOST.equals(u.getHost()) && p != null && (p.startsWith(ROOT) || p.equals("/TeleNova/web"));
    }

    private final class Client extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return serve(r); }

        /** The renderer is gone (the system took its memory, or it crashed): the app lives on with a fresh WebView. */
        @Override public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) {
            if (v == web) ui.post(MainActivity.this::rebuildWeb);
            return true;
        }

        @Override public void doUpdateVisitedHistory(WebView v, String url, boolean isReload) {
            if (v == web && url != null && isApp(Uri.parse(url))) rememberHash(url);
        }

        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (isApp(u)) return false;
            // 11.14.x: the Drive sign-in "in this tab" - Google refuses its page inside the WebView; it goes to a browser
            // app the same way as the pop-up's (the answer comes back to the page), or the page hears there is none
            if (r.isForMainFrame() && LinkRouter.isGoogleAuth(u.getScheme(), u.getHost(), u.getPath())) { openGoogleAuth(u); return true; }
            String sch = String.valueOf(u.getScheme());
            if (!r.isForMainFrame() && (sch.equals("https") || sch.equals("http") || sch.equals("about") || sch.equals("blob") || sch.equals("data"))) return false;
            openExternal(u.toString());
            return true;
        }

        @Override public void onPageStarted(WebView v, String url, Bitmap icon) {
            pageReady = false;
            synchronized (bootLock) { bootIssued = false; }       // 24/12: the next page load may ask for its boot key
            pageAudio = false;                                // a new document: its audio says so itself
            cancelRelays();                                   // requests of the document that is gone
            { final TorrentCore tc = tor; if (tc != null) tc.closeAll(); }      // and its torrents
            abortSaves();
            // 11.7.0: a new document (Reload in the menu, the page's own reload, the built-in copy taking over) never
            // knows the app's player of the old one: it went on playing - sound, no controls, a see-through page - until
            // the app was closed. (A '#' change of the same page is no new document and does not come here.)
            if (nplay != null && nplay.active()) nplay.close();
            playing = false;
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            ui.removeCallbacks(liveTimeout);
            if (live && isApp(Uri.parse(url))) ui.postDelayed(liveTimeout, profile != null && profile.isTv() ? 30000 : 15000);   // 22/12: TV boxes are slow to start
            if (!docStartScript && isApp(Uri.parse(url))) { injectShell(v, true); }
        }

        @Override public void onPageCommitVisible(WebView v, String url) {
            ui.removeCallbacks(liveTimeout);
            // 11.15.0: an old WebView (no document-start script) had the app's bridge only when everything had loaded:
            // on a slow device the page was in use without it. The new document is there now, so it gets it already here
            if (!docStartScript && isApp(Uri.parse(url))) injectShell(v, false);
        }

        @Override public void onPageFinished(WebView v, String url) {
            ui.removeCallbacks(liveTimeout);
            if (!isApp(Uri.parse(url))) return;
            if (!docStartScript) injectShell(v, false);
            pageReady = true;
            if (BuildConfig.DEBUG) v.evaluateJavascript("(function(){var N=window.TeleNovaNative||{};return [typeof N.device,N.device&&N.device.cls,"
                    + "typeof window.TNNativeHR,typeof N.player,document.documentElement.getAttribute('data-shell')].join(' ')})()",
                    r -> android.util.Log.i("TNDevice", "page: " + r));      // debug builds only: emulator checks
            startHash = "";
            pendingTries = 0;
            deliverLink();
        }

        @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
            if (r.isForMainFrame() && live && isApp(r.getUrl())) fallBack();
        }

        /** A certificate the device refuses (very often: the device clock is wrong). Never accepted; the built-in copy is shown. */
        @Override public void onReceivedSslError(WebView v, android.webkit.SslErrorHandler handler, android.net.http.SslError error) {
            handler.cancel();
            String u = error == null ? null : error.getUrl();
            if (live && u != null && isApp(Uri.parse(u))) { sslFailed = true; fallBack(); }
        }

        @Override public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse resp) {
            if (r.isForMainFrame() && live && isApp(r.getUrl()) && resp.getStatusCode() >= 400) fallBack();
        }
    }

    /** Old WebView: shell.js + device.js are evaluated (per page: start, first picture, finish; the script ignores a second run). */
    private void injectShell(WebView v, boolean fresh) {
                String pre = "";
        if (!webMsg) {
            if (fresh || bridgeTok.isEmpty()) bridgeTok = Long.toHexString(new java.security.SecureRandom().nextLong()) + Long.toHexString(SystemClock.elapsedRealtimeNanos());
            pre = "window.__tnTok='" + bridgeTok + "';";
        }
        v.evaluateJavascript(pre + shellJs, null);
        v.evaluateJavascript(deviceScriptText(), null);
    }

    private static boolean appPageUrl(String u) { return u != null && isApp(Uri.parse(u)); }

    /** The site shows nothing after 15 seconds (a very slow or captive connection): the built-in copy takes over. */
    private final Runnable liveTimeout = this::fallBack;

    /** The site did not answer (no connection and nothing cached): the copy inside the APK is shown instead. */
    private void fallBack() {
        ui.post(() -> {
            if (web == null || !live) return;
            ui.removeCallbacks(liveTimeout);
            liveFailed = true; live = false;
            web.loadUrl(BASE + startHash);
            ui.removeCallbacks(backOnlineRetry); ui.postDelayed(backOnlineRetry, 120000);   // 22/12: the site again in 2 minutes
            Toast.makeText(this, sslFailed ? R.string.offline_clock : R.string.offline_copy, Toast.LENGTH_LONG).show();
        });
    }

    private final class Chrome extends WebChromeClient {
        @Override public void onShowCustomView(View view, CustomViewCallback cb) {
            if (customView != null) { cb.onCustomViewHidden(); return; }
            customView = view; customCb = cb;
            rootView.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            // 11.6.0: the remote's keys go to the full-screen view (it carries the page now; the WebView behind it answers none)
            if (!view.hasFocus()) { view.setFocusable(true); view.requestFocus(); }
            syncUnder();
            if (profile.immersivePlayback()) immersive(true);         // head units keep their OEM bars
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            if (Build.VERSION.SDK_INT >= 28) {               // the picture also under a camera cut-out
                WindowManager.LayoutParams a = getWindow().getAttributes();
                a.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                getWindow().setAttributes(a);
            }
            // phones (and a folded foldable): a portrait video (h > w) stays upright, every other one turns the phone
            // sideways. Tablets, TVs, cars, desktop windows and unfolded foldables keep their screen (DeviceProfile)
            int o = profile.fullscreenOrientation(nativeOpen ? nplay.w : vidW, nativeOpen ? nplay.h : vidH);
            if (o != DeviceProfile.ORIENT_KEEP) {
                setRequestedOrientation(o == DeviceProfile.ORIENT_USER ? ActivityInfo.SCREEN_ORIENTATION_FULL_USER : ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                orientationSet = true;
            }
        }

        @Override public void onHideCustomView() {
            if (customView == null) return;
            rootView.removeView(customView);
            customView = null;
            syncUnder();
            boolean wasOfficial = officialFs;
            officialFs = false;
            if (customCb != null) customCb.onCustomViewHidden();
            customCb = null;
            immersive(nativeOpen && profile.immersivePlayback());      // the app's own player keeps the whole screen
            if (!playing && !nativePlaying && !(official != null && official.isOpen())) getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            if (Build.VERSION.SDK_INT >= 28) {
                WindowManager.LayoutParams a = getWindow().getAttributes();
                a.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT;
                getWindow().setAttributes(a);
            }
            if (orientationSet) { setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED); orientationSet = false; }
            if (wasOfficial && official != null && official.isOpen()) official.show();
            else if (web != null) web.requestFocus();
        }

        @Override public Bitmap getDefaultVideoPoster() { return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888); }

        @Override public void onPermissionRequest(PermissionRequest request) { request.deny(); }

        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
            if (chooser != null) chooser.onReceiveValue(null);
            chooser = cb;
            chooseFile();
            return true;
        }

        /** target=_blank / window.open: another app (browser, YouTube, Telegram) opens it; the app keeps one page. */
        @Override public boolean onCreateWindow(WebView v, boolean dialog, boolean userGesture, Message resultMsg) {
            final WebView tmp = new WebView(MainActivity.this);
            final boolean[] gone = {false};
            final Runnable drop = () -> { if (!gone[0]) { gone[0] = true; tmp.destroy(); } };
            tmp.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) {
                    Uri u = r.getUrl();
                    // Google Drive sign-in: the browser does it, the answer comes back by telenova://gdrive (state marked "tnapp-");
                    // the pop-up window object stays open meanwhile, so the page does not think the pop-up was closed
                    if (LinkRouter.isGoogleAuth(u.getScheme(), u.getHost(), u.getPath())) {
                        // 11.14.x: no browser app (car head unit, Google TV): the page was told so; this window closes
                        if (!openGoogleAuth(u)) { ui.post(drop); return true; }
                        gone[0] = true;                      // 'drop' no longer destroys it
                        if (oauthWin != null && oauthWin != tmp) { try { oauthWin.destroy(); } catch (Exception e) { /* gone */ } }
                        oauthWin = tmp;
                        ui.postDelayed(() -> { if (oauthWin == tmp) { oauthWin = null; try { tmp.destroy(); } catch (Exception e) { /* gone */ } } }, 10 * 60 * 1000L);
                        return true;
                    }
                    if (isApp(u) && web != null) web.loadUrl(u.toString()); else openExternal(u.toString());
                    ui.post(drop);
                    return true;
                }
            });
            ui.postDelayed(drop, 10000);                       // a window that never navigates is not kept either
            ((WebView.WebViewTransport) resultMsg.obj).setWebView(tmp);
            resultMsg.sendToTarget();
            return true;
        }
    }

    private void immersive(boolean on) {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c == null) return;
            if (on) { c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE); c.hide(WindowInsets.Type.systemBars()); }
            else c.show(WindowInsets.Type.systemBars());
        } else {
            getWindow().getDecorView().setSystemUiVisibility(on
                    ? View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    : View.SYSTEM_UI_FLAG_VISIBLE);
        }
    }

    /** 11.14.x: a browser app that can show Google's sign-in page: a real browser, not this app and not the system's
     *  "no browser" stub (Android TV / Google TV / Android Automotive answer web links with one). Needs the VIEW https
     *  entry in the manifest's queries (Android 11+ shows only what is listed). */
    private boolean hasBrowser() {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("https://accounts.google.com/")).addCategory(Intent.CATEGORY_BROWSABLE);
            java.util.List<android.content.pm.ResolveInfo> l = getPackageManager().queryIntentActivities(i, PackageManager.MATCH_DEFAULT_ONLY);
            if (l == null) return false;
            for (android.content.pm.ResolveInfo r : l) {
                String p = r == null || r.activityInfo == null ? null : r.activityInfo.packageName;
                if (p != null && !p.equals(getPackageName()) && !LinkRouter.browserStub(p)) return true;
            }
        } catch (Exception e) { /* no package manager answer: none */ }
        return false;
    }

    /** 11.14.x: Google's sign-in page in a browser app, its state marked "tnapp-" (gdrive_cb.html then hands the answer
     *  back by telenova://gdrive). false when this device has no browser app: the page hears "no_browser" (the state
     *  it asked for) and offers the sign-in with a code - before, a toast with the whole address and a page that
     *  waited 10 minutes. */
    private boolean openGoogleAuth(Uri u) {
        String state = LinkRouter.gdState(u.getQueryParameter("state"));
        if (hasBrowser()) {
            Uri.Builder nb = u.buildUpon().clearQuery();
            for (String n : u.getQueryParameterNames()) {
                for (String val : u.getQueryParameters(n)) nb.appendQueryParameter(n, "state".equals(n) ? LinkRouter.gdPrefix(val) : val);
            }
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, nb.build()).addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                return true;
            } catch (ActivityNotFoundException | SecurityException e) { /* the browser went away: as none */ }
        }
        tellGdrive(state, "no_browser");
        return false;
    }

    /** A Drive sign-in answer without a token (an error word) for the page, as its pop-up would send it. */
    private void tellGdrive(String state, String error) {
        if (web == null || !appPage()) return;
        try {
            JSONObject msg = new JSONObject().put("type", "tn_gdrive").put("state", state == null ? "" : state).put("token", "").put("expires", 0)
                    .put("error", String.valueOf(error).replaceAll("[^a-z_]", ""));
            web.evaluateJavascript("window.postMessage(" + msg + ", location.origin)", null);
        } catch (Exception e) { /* no page */ }
    }

    private void openExternal(String url) {
        try {
            if (url.startsWith("intent:")) {                     // an Android intent link (web/watch.js): the app it names, else its fallback address
                Intent in;
                try { in = Intent.parseUri(url, Intent.URI_INTENT_SCHEME); }
                catch (Exception bad) { in = null; }
                if (in != null) {
                    in.addCategory(Intent.CATEGORY_BROWSABLE);
                    in.setComponent(null);
                    in.setSelector(null);
                    in.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    try { startActivity(in); return; }
                    catch (ActivityNotFoundException e) {
                        String fb = LinkRouter.intentFallback(url);
                        if (fb != null) { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(fb)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return; }
                        if (in.getPackage() != null) { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + in.getPackage())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return; }
                    }
                }
                throw new ActivityNotFoundException();
            }
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (ActivityNotFoundException | SecurityException e) {
            Toast.makeText(this, getString(R.string.no_app, url.startsWith("tg:") ? "Telegram" : url.startsWith("intent:") ? "?" : url), Toast.LENGTH_LONG).show();
        }
    }

    // ------------------------------------------------------------------ keys: Back is the page's own "back"
    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        boolean r = activityKey(e);                       // 11.4.4: remote log - the route and the answer of every key
        RemoteKeys.key(e, "activity", keyRoute(e.getKeyCode()), r, playerNow());
        return r;
    }

    /** 11.4.4: which player has the keys now (remote log). */
    private String playerNow() {
        if (customView != null) return "fullscreen";
        if (official != null && official.isOpen()) return "official";
        if (nplay != null && nplay.active()) return "native";
        return "page";
    }

    /** 11.4.4: the branch of activityKey a key takes (remote log). */
    private String keyRoute(int k) {
        if (RemoteKeys.sysNav(k)) return "sysnav->page";
        if (k == KeyEvent.KEYCODE_BACK || k == RemoteKeys.NAV_OUT) return "back";
        if (k == KeyEvent.KEYCODE_MENU || k == KeyEvent.KEYCODE_BUTTON_START) return "menu";
        if (isMediaKey(k) && nplay != null && nplay.active()) return "nativePlayer";
        return "activity";
    }

    /** 11.4.4: a session snapshot for the remote log (device profile, Android, model, IME, focus, player, input devices). */
    private void journalSnapshot(String why) {
        try {
            java.util.List<int[]> ids = new java.util.ArrayList<>();
            java.util.List<String> names = new java.util.ArrayList<>();
            StringBuilder devs = new StringBuilder("[");
            for (int id : InputDevice.getDeviceIds()) {
                InputDevice d = InputDevice.getDevice(id);
                if (d == null) continue;
                boolean keys = (d.getSources() & (InputDevice.SOURCE_KEYBOARD | InputDevice.SOURCE_DPAD | InputDevice.SOURCE_GAMEPAD)) != 0;
                if (devs.length() > 1) devs.append(',');
                devs.append(new RemoteJournal.J().put("id", id).put("name", d.getName()).put("vendor", d.getVendorId()).put("product", d.getProductId())
                        .put("virtual", d.isVirtual()).put("external", android.os.Build.VERSION.SDK_INT >= 29 && d.isExternal())
                        .put("sources", "0x" + Integer.toHexString(d.getSources())).put("keyboardType", d.getKeyboardType()).end());
                if (keys && !d.isVirtual() && id > 0 && d.getKeyboardType() != InputDevice.KEYBOARD_TYPE_NONE
                        && !d.getName().toLowerCase(java.util.Locale.ROOT).matches(".*(power|volume|gpio|hdmi_cec|sleep|touch).*")) {
                    ids.add(new int[]{id}); names.add(d.getName());
                }
            }
            devs.append(']');
            View f = getCurrentFocus();
            TnWebView tw = web instanceof TnWebView ? (TnWebView) web : null;
            String ctx = new RemoteJournal.J().raw("profile", deviceJson == null || deviceJson.isEmpty() ? "{}" : deviceJson)
                    .put("android", android.os.Build.VERSION.RELEASE).put("sdk", android.os.Build.VERSION.SDK_INT)
                    .put("model", android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL).put("app", BuildConfig.VERSION_NAME)
                    .put("imeShown", tw != null && tw.imeShown()).put("okFirst", tw != null && tw.okFirst).put("noIme", tw != null && tw.noIme)
                    .put("focus", f == null ? "none" : f.getClass().getSimpleName() + (f == web ? "(web)" : ""))
                    .put("webFocus", web != null && web.hasFocus()).put("player", playerNow()).raw("devices", devs.toString()).end();
            RemoteJournal.get().session(System.currentTimeMillis(), why, ctx, ids, names);
        } catch (Throwable t) { /* the log must never break the app */ }
    }

    private boolean activityKey(KeyEvent e) {
        int k = e.getKeyCode();
        // 23/12: skip / step >> << = fast forward / rewind, a wired headset's button = play / pause, for every player
        int mk = RemoteKeys.media(k);
        if (mk != k) {
            e = new KeyEvent(e.getDownTime(), e.getEventTime(), e.getAction(), mk, e.getRepeatCount(), e.getMetaState(), e.getDeviceId(), e.getScanCode(), e.getFlags(), e.getSource());
            k = mk;
        }
        // 23/12: a media key that goes on into a WebView and is not used there comes back through the media session: known
        if (isMediaKey(k) && mediaKeys != null) mediaKeys.sent(e);
        // 11.4.3: system-navigation arrows (some remotes) are the D-pad arrows for the page; 23/12: a car knob's navigate keys too
        if (RemoteKeys.sysNav(k) && web != null && customView == null && !(official != null && official.isOpen())) {
            if (!web.hasFocus()) web.requestFocus();
            return web.dispatchKeyEvent(new KeyEvent(e.getDownTime(), e.getEventTime(), e.getAction(), RemoteKeys.normalize(k), e.getRepeatCount(), e.getMetaState()));
        }
        if (k == KeyEvent.KEYCODE_BACK || k == RemoteKeys.NAV_OUT) {   // 23/12: a car knob's "out" is Back
            if (e.getAction() == KeyEvent.ACTION_DOWN) {
                if (e.getRepeatCount() == 0) backLong = false;
                else if (e.isLongPress() && !backLong) { backLong = true; showMenu(); }
            } else if (e.getAction() == KeyEvent.ACTION_UP && !backLong && !e.isCanceled()) goBack();
            return true;
        }
        // 24/12: Menu / a game pad's Start = the page's ContextMenu (the focused card's menu, as a long press does); the app's
        // own menu when the page has none there (and always under the official player / a full-screen view). Info = the
        // page's Info (the player shows its controls). Before, Menu always opened the app's menu and Info did nothing.
        String pk = RemoteKeys.pageKey(k);
        if (pk != null && web != null && customView == null && !(official != null && official.isOpen())) {
            if (e.getAction() == KeyEvent.ACTION_UP && !e.isCanceled()) pageKeyOrMenu(pk);
            return true;
        }
        if (k == KeyEvent.KEYCODE_MENU) {
            if (e.getAction() == KeyEvent.ACTION_UP) showMenu();
            return true;
        }
        // voice search on a remote / car: the page's own search by voice (TeleNovaNative.voice) - a key the page does not use
        if ((k == KeyEvent.KEYCODE_SEARCH || k == KeyEvent.KEYCODE_VOICE_ASSIST) && web != null && customView == null && !(official != null && official.isOpen())) {   // 23/12: not under the official player (a search hidden under it)
            if (e.getAction() == KeyEvent.ACTION_UP) web.evaluateJavascript("try{window.dispatchEvent(new CustomEvent('tn-voice-key'))}catch(e){}", null);
            return true;
        }
        // media keys (headset, Bluetooth, steering wheel, remote): the app's own player when no page element wants them
        if (nplay != null && nplay.active() && customView == null && isMediaKey(k)) {
            boolean seekKey = k == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD || k == KeyEvent.KEYCODE_MEDIA_REWIND;
            // 22/12: a held >> / << seeks on, faster the longer it is held (10 s, then 30 s, then 60 s steps, every 3rd repeat)
            if (e.getAction() == KeyEvent.ACTION_DOWN && seekKey && e.getRepeatCount() > 0) {
                int r = e.getRepeatCount();
                if (r % 3 == 0) nplay.seekBy((k == KeyEvent.KEYCODE_MEDIA_REWIND ? -1 : 1) * (r < 15 ? 10 : r < 45 ? 30 : 60));
            }
            else if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0) mediaKeyToPlayer(k);
            return true;
        }
        // V10: a game pad: Start = menu, X / Y = play / pause, L1 / R1 = seek 10 s, B = Back, A = OK (the page knows Enter / D-pad centre)
        if (k == KeyEvent.KEYCODE_BUTTON_START) { if (e.getAction() == KeyEvent.ACTION_UP) showMenu(); return true; }
        if ((k == KeyEvent.KEYCODE_BUTTON_X || k == KeyEvent.KEYCODE_BUTTON_Y) && nplay != null && nplay.active()) {
            if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0) mediaKeyToPlayer(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE);
            return true;
        }
        if ((k == KeyEvent.KEYCODE_BUTTON_L1 || k == KeyEvent.KEYCODE_BUTTON_R1 || k == KeyEvent.KEYCODE_BUTTON_L2 || k == KeyEvent.KEYCODE_BUTTON_R2)
                && nplay != null && nplay.active()) {
            if (e.getAction() == KeyEvent.ACTION_DOWN) nplay.seekBy(k == KeyEvent.KEYCODE_BUTTON_L1 || k == KeyEvent.KEYCODE_BUTTON_L2 ? -10 : 10);
            return true;
        }
        // 23/12: the same player buttons for the page's player (also in its full screen): X / Y = play / pause, L / R = back /
        // forward, as the page's media keys (held L / R: every 3rd repeat). Not under the official player (its page has its own).
        String pad = RemoteKeys.padMedia(k);
        if (pad != null && web != null && !(official != null && official.isOpen()) && !(nplay != null && nplay.active())) {
            if (e.getAction() == KeyEvent.ACTION_DOWN && (e.getRepeatCount() == 0 || (!"MediaPlayPause".equals(pad) && e.getRepeatCount() % 3 == 0))) pageMediaKey(pad);
            return true;
        }
        // V10: a game pad: B = Back, A = OK (the page knows Enter / D-pad centre)
        if (k == KeyEvent.KEYCODE_BUTTON_B) { if (e.getAction() == KeyEvent.ACTION_UP) goBack(); return true; }
        if (k == KeyEvent.KEYCODE_BUTTON_A && web != null && customView == null && !(official != null && official.isOpen()))
            return web.dispatchKeyEvent(new KeyEvent(e.getDownTime(), e.getEventTime(), e.getAction(), KeyEvent.KEYCODE_DPAD_CENTER, e.getRepeatCount(), e.getMetaState()));
        // V10: remote / D-pad devices: a key that finds no focus (after a dialog, the official player, a native view)
        // puts the focus back into the page instead of being lost
        // 11.1.2: on every device (a TV box seen as a tablet / touch device had dpadFirst false: a physical remote's
        // keys found no focus and the page heard nothing); a remote's Select / numpad Enter is OK too
        // 11.6.0: the page's full-screen video (customView): a key that finds the focus outside that view (the WebView
        // keeps it, and in full screen the WebView answers no key - the page then heard nothing until Back) moves it there
        if (navKey(k) && customView != null && !officialFs && !customView.hasFocus()) {
            customView.setFocusable(true);
            customView.requestFocus();
        }
        if (navKey(k) && web != null && customView == null && !(official != null && official.isOpen())) {
            if (!web.hasFocus()) web.requestFocus();
            if (k == KeyEvent.KEYCODE_BUTTON_SELECT || k == KeyEvent.KEYCODE_NUMPAD_ENTER)
                return web.dispatchKeyEvent(new KeyEvent(e.getDownTime(), e.getEventTime(), e.getAction(), KeyEvent.KEYCODE_DPAD_CENTER, e.getRepeatCount(), e.getMetaState()));
        }
        // 23/12: the official player's page and the full-screen view get the arrows with no device behind them (a service
        // page that listens for game pads took the Google TV remote's arrows there), a remote's Select / system arrows as OK / arrows
        return super.dispatchKeyEvent(RemoteKeys.plain(e));
    }

    private static boolean isMediaKey(int k) {
        return k == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || k == KeyEvent.KEYCODE_MEDIA_PLAY || k == KeyEvent.KEYCODE_MEDIA_PAUSE
                || k == KeyEvent.KEYCODE_MEDIA_STOP || k == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD || k == KeyEvent.KEYCODE_MEDIA_REWIND
                || k == KeyEvent.KEYCODE_MEDIA_NEXT || k == KeyEvent.KEYCODE_MEDIA_PREVIOUS || k == KeyEvent.KEYCODE_HEADSETHOOK;
    }

    private void mediaKeyToPlayer(int k) {
        int pid = nplay.currentId();
        switch (k) {
            case KeyEvent.KEYCODE_MEDIA_PLAY: nplay.cmd(pid, "play", null); break;
            case KeyEvent.KEYCODE_MEDIA_PAUSE: nplay.cmd(pid, "pause", null); break;
            // Stop / Next / Previous mean what they mean in the page's player (close it / the next episode / back to the start):
            // the page gets the key; only the pure transport keys are answered here
            case KeyEvent.KEYCODE_MEDIA_STOP: pageMediaKey("MediaStop"); break;
            case KeyEvent.KEYCODE_MEDIA_NEXT: pageMediaKey("MediaTrackNext"); break;
            case KeyEvent.KEYCODE_MEDIA_PREVIOUS: pageMediaKey("MediaTrackPrevious"); break;
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD: nplay.seekBy(10); break;
            case KeyEvent.KEYCODE_MEDIA_REWIND: nplay.seekBy(-10); break;
            default: nplay.cmd(pid, nplay.wantsPlay() ? "pause" : "play", null); break;   // play / pause, headset hook
        }
    }

    /** 24/12: a key under the page's own name to the focused element; "ContextMenu" the page did not use -> the app's menu. */
    private void pageKeyOrMenu(final String name) {
        if (web == null) return;
        if (!web.hasFocus()) web.requestFocus();
        String js = "(function(){try{var t=document.activeElement||document.body;if(!t)return 0;var ev=new KeyboardEvent('keydown',{key:"
                + JSONObject.quote(name) + ",bubbles:true,cancelable:true});return t.dispatchEvent(ev)?0:1}catch(e){return -1}})()";
        web.evaluateJavascript(js, r -> { if ("ContextMenu".equals(name) && !"1".equals(r) && !isFinishing()) showMenu(); });
    }

    private void pageMediaKey(String name) {
        if (web != null) web.evaluateJavascript("(function(){try{(document.activeElement||document.body).dispatchEvent(new KeyboardEvent('keydown',{key:'" + name + "',bubbles:true,cancelable:true}))}catch(e){}})()", null);
    }

    private static boolean navKey(int k) {
        return k == KeyEvent.KEYCODE_DPAD_UP || k == KeyEvent.KEYCODE_DPAD_DOWN || k == KeyEvent.KEYCODE_DPAD_LEFT
                || k == KeyEvent.KEYCODE_DPAD_RIGHT || k == KeyEvent.KEYCODE_DPAD_CENTER || k == KeyEvent.KEYCODE_ENTER
                || k == KeyEvent.KEYCODE_NUMPAD_ENTER || k == KeyEvent.KEYCODE_BUTTON_SELECT;
    }

    /** V10: a car's rotary knob (and similar encoders): one step = one D-pad move in the page (clockwise = down). */
    private int hatDown;   // the D-pad key a hat axis holds down now (0 = centre)
    // 23/12: a held hat repeats like a held D-pad key (as Android's own hat-to-key conversion does, which this one replaces):
    // a game pad's D-pad moved one row of a list however long it was held
    private long hatAt;    // when the hat key went down
    private int hatRep;    // its repeats so far
    private final Runnable hatRepeat = new Runnable() {
        @Override public void run() {
            if (hatDown == 0 || web == null) return;
            if (customView != null || (official != null && official.isOpen())) { hatRelease(); return; }
            web.dispatchKeyEvent(new KeyEvent(hatAt, SystemClock.uptimeMillis(), KeyEvent.ACTION_DOWN, hatDown, ++hatRep));
            ui.postDelayed(this, android.view.ViewConfiguration.getKeyRepeatDelay());
        }
    };

    /** 23/12: a held hat lets go when its keys stop reaching the page (the window lost them, a full screen, the official
     *  player): the page hears the key go up, the repeats stop. */
    private void hatRelease() {
        ui.removeCallbacks(hatRepeat);
        if (hatDown != 0 && web != null) web.dispatchKeyEvent(new KeyEvent(hatAt, SystemClock.uptimeMillis(), KeyEvent.ACTION_UP, hatDown, 0));
        hatDown = 0; hatRep = 0;
    }

    @Override public boolean dispatchGenericMotionEvent(MotionEvent ev) {
        if (!ev.isFromSource(InputDevice.SOURCE_CLASS_POINTER)) RemoteKeys.motion(ev, customView == null ? playerNow() : "fullscreen");
        // 11.4.3: a remote / game pad that sends its D-pad as a hat axis (joystick / game-pad source): D-pad keys for the page
        // 23/12: not while the official player is open: the hat moved the focus to our page under it (the service's page
        // heard nothing, ours moved unseen); there the event goes on and Android turns it into D-pad keys for that page
        boolean offOpen = official != null && official.isOpen();
        if (web != null && customView == null && !offOpen && ev.getActionMasked() == MotionEvent.ACTION_MOVE
                && (ev.isFromSource(InputDevice.SOURCE_JOYSTICK) || ev.isFromSource(InputDevice.SOURCE_GAMEPAD) || ev.isFromSource(InputDevice.SOURCE_DPAD))) {
            int key = RemoteKeys.hatKey(ev.getAxisValue(MotionEvent.AXIS_HAT_X), ev.getAxisValue(MotionEvent.AXIS_HAT_Y));
            // 23/12: a game pad's left stick moves the focus like its D-pad (dead zone, hysteresis, held = repeats); before,
            // the WebView scrolled the page with it and the focus stayed where it was
            boolean stick = ev.isFromSource(InputDevice.SOURCE_JOYSTICK);
            if (key == 0 && stick) key = RemoteKeys.stickKey(ev.getAxisValue(MotionEvent.AXIS_X), ev.getAxisValue(MotionEvent.AXIS_Y), hatDown);
            if (key != hatDown) {
                long t = SystemClock.uptimeMillis();
                if (!web.hasFocus()) web.requestFocus();
                ui.removeCallbacks(hatRepeat);
                if (hatDown != 0) web.dispatchKeyEvent(new KeyEvent(hatAt, t, KeyEvent.ACTION_UP, hatDown, 0));
                if (key != 0) {
                    web.dispatchKeyEvent(new KeyEvent(t, t, KeyEvent.ACTION_DOWN, key, 0));
                    hatAt = t; hatRep = 0;
                    ui.postDelayed(hatRepeat, android.view.ViewConfiguration.getKeyRepeatTimeout());
                }
                hatDown = key;
                return true;
            }
            if (key != 0 || stick) return true;            // held hat: never left unhandled (the system would synthesize a second D-pad press);
                                                           // 23/12: a stick inside its dead zone does not scroll the page either
        }
        if (web != null && customView == null && !offOpen && ev.isFromSource(InputDevice.SOURCE_ROTARY_ENCODER) && ev.getAction() == MotionEvent.ACTION_SCROLL) {
            float v = ev.getAxisValue(MotionEvent.AXIS_SCROLL);
            if (v != 0) {
                int key = v < 0 ? KeyEvent.KEYCODE_DPAD_DOWN : KeyEvent.KEYCODE_DPAD_UP;
                long t = SystemClock.uptimeMillis();
                if (!web.hasFocus()) web.requestFocus();
                web.dispatchKeyEvent(new KeyEvent(t, t, KeyEvent.ACTION_DOWN, key, 0));
                web.dispatchKeyEvent(new KeyEvent(t, t, KeyEvent.ACTION_UP, key, 0));
                return true;
            }
        }
        return super.dispatchGenericMotionEvent(ev);
    }

    private void goBack() {
        if (customView != null && officialFs) { chrome.onHideCustomView(); return; }   // the service's full screen
        if (official != null && official.isOpen()) { official.close(); return; }      // Back closes the official player
        if (customView != null) {                      // full screen: the page leaves it (and keeps its own state)
            web.evaluateJavascript("(function(){try{var d=document;if(d.fullscreenElement){d.exitFullscreen();return 1}}catch(e){}return 0})()",
                    r -> { if (!"1".equals(r) && web != null) chrome.onHideCustomView(); });
            return;
        }
        // the page decides first: it knows its dialogs, keyboard and player (app.js TNBack). "true" = it used the key,
        // "false" = Home with nothing open. No answer (another page, an old one, a busy one) = the history, as before.
        final boolean[] done = {false};
        final Runnable old = () -> {
            if (done[0] || web == null) return;
            done[0] = true;
            if (web.canGoBack()) web.goBack(); else askExit();
        };
        ui.postDelayed(old, 1200);
        web.evaluateJavascript("(function(){try{return window.TNBack?!!TNBack():-1}catch(e){return -1}})()", r -> {
            if (done[0]) return;
            ui.removeCallbacks(old);
            if ("true".equals(r)) done[0] = true;
            else if ("false".equals(r)) { done[0] = true; askExit(); }
            else old.run();
        });
    }

    private void askExit() {
        long now = SystemClock.elapsedRealtime();
        if (now - lastBack < 2500) { finish(); return; }
        lastBack = now;
        Toast.makeText(this, R.string.back_again, Toast.LENGTH_SHORT).show();
    }

    // ------------------------------------------------------------------ app menu
    private void showMenu() {
        boolean auto = !"bundled".equals(prefs.getString("mode", "auto"));
        final String[] items = {getString(R.string.menu_files), getString(R.string.menu_reload),
                getString(auto ? R.string.menu_source_auto : R.string.menu_source_bundled), getString(R.string.menu_about), "Remote diagnostics / \u05d0\u05d1\u05d7\u05d5\u05df \u05e9\u05dc\u05d8", getString(R.string.menu_exit)};
        new AlertDialog.Builder(this).setTitle(R.string.menu_title).setItems(items, (d, which) -> {
            if (which == 0) openFiles();
            else if (which == 1) refresh();
            else if (which == 2) {
                prefs.edit().putString("mode", auto ? "bundled" : "auto").apply();
                liveFailed = false; live = wantLive(); web.reload();
            } else if (which == 3) {
                new AlertDialog.Builder(this).setTitle(R.string.app_name).setMessage(getString(R.string.about_text, BuildConfig.VERSION_NAME,
                        BuildConfig.WEB_VERSION, prefs.getString("siteVersion", "?"), getString(live ? R.string.src_site : R.string.src_bundled),
                        Storage.root(this).getAbsolutePath())).setPositiveButton(R.string.ok, null).show();
            } else if (which == 4) showRemoteLog();
            else finish();
        }).show();
    }

    /** 11.4.3: the last 10 key / motion events (code, scan code, source, device) - what the physical remote really sends. */
    private void showRemoteLog() {
        android.widget.TextView tv = new android.widget.TextView(this);
        tv.setTextSize(13); tv.setPadding(32, 16, 32, 16); tv.setTextIsSelectable(true);
        journalSnapshot("diagnostics");
        tv.setText(diagText());
        android.widget.ScrollView sv = new android.widget.ScrollView(this); sv.addView(tv);
        // 11.4.4: Send = the page's remote log Send (PC server, else the share sheet); no page -> the share sheet here
        AlertDialog dlg = new AlertDialog.Builder(this).setTitle("Remote diagnostics").setView(sv)
                .setPositiveButton("Send / \u05e9\u05dc\u05d9\u05d7\u05d4", null).setNeutralButton("Refresh", null).setNegativeButton("Clear", null).create();
        dlg.setOnShowListener(x -> {
            dlg.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
                if (web != null && pageReady) web.evaluateJavascript("try{window.TNRemoteLog?TNRemoteLog.send('diagnostics'):0}catch(e){}", r -> {
                    if (!"1".equals(r) && !"true".equals(r)) shareText("remote_log.txt", journalText());
                });
                else shareText("remote_log.txt", journalText());
            });
            dlg.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(v -> tv.setText(diagText()));
            dlg.getButton(AlertDialog.BUTTON_NEGATIVE).setOnClickListener(v -> { RemoteKeys.clear(); RemoteJournal.get().clear(); tv.setText(diagText()); });
        });
        dlg.show();
    }

    private String diagText() {
        StringBuilder b = new StringBuilder();
        java.util.List<String> all = RemoteJournal.get().lines();
        for (String l : all) if (l.contains("\"type\":\"warn\"")) b.append("WARNING ").append(l).append('\n');
        b.append("journal: ").append(all.size()).append(" entries (Settings > Remote log in the page shows all)\n\n");
        return b.append(RemoteKeys.dump()).toString();
    }

    private String journalText() {
        StringBuilder b = new StringBuilder("BN Stream remote log (native) ").append(BuildConfig.VERSION_NAME).append('\n');
        for (String l : RemoteJournal.get().lines()) b.append(l).append('\n');
        return b.toString();
    }

    /** 11.4.4: the share sheet with a text (the remote log); very long text keeps its newest part. */
    private void shareText(String name, String text) {
        ui.post(() -> {
            try {
                String s = text == null ? "" : text;
                if (s.length() > 400_000) s = s.substring(s.length() - 400_000);
                Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, name).putExtra(Intent.EXTRA_TEXT, s);
                startActivity(Intent.createChooser(i, name));
            } catch (Exception e) { Toast.makeText(this, "Share: " + e.getClass().getSimpleName(), Toast.LENGTH_LONG).show(); }
        });
    }

    /** 12.0: the share sheet with a title's address (only our own site's pages). */
    private boolean sharePage(String title, String url) {
        if (!url.startsWith("https://bennymat93.github.io/TeleNova/web/#/title/")) return false;
        try {
            Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, title)
                    .putExtra(Intent.EXTRA_TEXT, title.isEmpty() ? url : title + "\n" + url);
            startActivity(Intent.createChooser(i, null));
            return true;
        } catch (Exception e) { return false; }
    }

    // 12.0: the new-episode reminders (Reminders.java): granted | denied | ask | none (a TV or a car shows no notifications)
    private String remState() {
        if (profile == null || !profile.handheldOrDesk()) return "none";
        if (Reminders.allowed(this)) return "granted";
        return Build.VERSION.SDK_INT >= 33 && (!prefs.getBoolean("remAsked", false) || shouldShowRequestPermissionRationale("android.permission.POST_NOTIFICATIONS")) ? "ask" : "denied";
    }

    private String remKey;
    private Reply remReply;

    private void askReminders(String k, Reply reply) {
        if (!"ask".equals(remState())) { value(reply, k, "granted".equals(remState()) ? "true" : "false"); return; }
        remKey = k; remReply = reply;
        prefs.edit().putBoolean("remAsked", true).putBoolean("notifAsked", true).apply();
        try { requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, REQ_REMIND); }
        catch (Exception e) { remReply = null; value(reply, k, "false"); }
    }

    /** "Refresh": the page again from the site, and the service worker looks for a new web version. */
    private void refresh() {
        if (web == null) return;
        liveFailed = false; sslFailed = false; live = wantLive(); pageReady = false;
        web.evaluateJavascript(SW_UPDATE, null);
        web.reload();
        checkSiteVersion();
    }

    private void openFiles() { startActivity(new Intent(this, FilesActivity.class)); }

    // ------------------------------------------------------------------ links from outside
    /** Returns the "#..." to open the page with (a pairing link), and keeps another link for the page to open. */
    private String readIntent(Intent in) {
        if (in == null) return "";
        String a = in.getAction();
        Uri d = in.getData();
        if (ACTION_FILES.equals(a)) { ui.post(this::openFiles); return ""; }
        if (ACTION_MENU.equals(a)) { ui.post(this::showMenu); return ""; }
        if (ACTION_REFRESH.equals(a)) { ui.post(() -> { if (pageReady) refresh(); }); return ""; }
        if (Intent.ACTION_VIEW.equals(a) && d != null) {
            if ("bnstream".equals(d.getScheme())) {            // bnstream://setup/<payload> -> the page's #setup=<payload>
                String seg = d.getLastPathSegment();
                return "setup".equals(d.getHost()) && seg != null && seg.matches("[A-Za-z0-9_-]{40,4000}") ? "#setup=" + seg : "";
            }
            String sch = String.valueOf(d.getScheme());
            // the Google Drive sign-in answer (from the system browser): handed to the page, which is still waiting for it
            if (("telenova".equals(sch) && "gdrive".equals(d.getHost()))
                    || (isApp(d) && d.getPath() != null && d.getPath().endsWith("/gdrive_cb.html") && String.valueOf(d.getEncodedFragment()).contains("state=tnapp-"))) {
                pendingGd = d.getEncodedFragment();
                ui.post(this::deliverGdrive);
                return "";
            }
            if ("magnet".equals(sch) || "stremio".equals(sch)) { pendingLink = d.toString(); return ""; }
            if ("content".equals(sch)) { importShared(d); return ""; }       // a subtitle / playlist / backup / video opened with this app
            if ("telenova".equals(d.getScheme()) || isApp(d)) {
                String f = d.getEncodedFragment();
                String tail = f == null || f.isEmpty() ? "" : "#" + f;
                String path = d.getPath();
                return isApp(d) && path != null && path.endsWith("/gdrive_cb.html") ? "gdrive_cb.html" + tail : tail;
            }
            pendingLink = d.toString();
        } else if (Intent.ACTION_SEND.equals(a)) {
            Uri st = null;
            try { st = in.getParcelableExtra(Intent.EXTRA_STREAM); } catch (Exception e) { /* not a Uri */ }
            if (st != null && "content".equals(st.getScheme())) { importShared(st); return ""; }
            String t = in.getStringExtra(Intent.EXTRA_TEXT);
            Matcher m = Pattern.compile("(https?://\\S+|magnet:\\?\\S+|tg://\\S+)").matcher(t == null ? "" : t);
            if (m.find()) pendingLink = m.group(1);
        }
        return "";
    }

    /** A file another app hands over (open with / share): copied into the app's Files folder (Subtitles, Playlists, Backups ...). */
    private void importShared(final Uri u) {
        final android.content.ContentResolver cr = getContentResolver();
        heavy.execute(() -> {
            File dst = null;
            try {
                String name = null;
                try (android.database.Cursor c = cr.query(u, new String[]{android.provider.OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                    if (c != null && c.moveToFirst()) name = c.getString(0);
                } catch (Exception e) { /* no name column */ }
                if (name == null) name = u.getLastPathSegment();
                name = Storage.clean(name);
                File dir = new File(Storage.root(this), Storage.dirFor(name));
                dir.mkdirs();
                dst = Storage.unique(dir, name);
                try (InputStream in = cr.openInputStream(u); OutputStream out = new FileOutputStream(dst)) {
                    if (in == null) throw new IOException("no stream");
                    if (dir.getUsableSpace() < (64L << 20)) throw new IOException("no space");
                    Storage.copy(in, out);
                }
                final File f = dst;
                ui.post(() -> { if (!isFinishing()) saved(f); });
            } catch (Exception e) {
                if (dst != null) dst.delete();
                ui.post(() -> Toast.makeText(this, R.string.save_failed, Toast.LENGTH_LONG).show());
            }
        });
    }

    private String pendingGd;

    /** The Google sign-in answer: the state loses the "tnapp-" mark and goes to the page as the message its own pop-up would send. */
    private void deliverGdrive() {
        if (pendingGd == null || web == null) return;
        if (!pageReady || !appPage()) { ui.postDelayed(this::deliverGdrive, 700); if (++gdTries > 20) { pendingGd = null; gdTries = 0; } return; }
        Map<String, String> m = LinkRouter.params(pendingGd);
        pendingGd = null; gdTries = 0;
        String tok = m.get("access_token");
        if (!LinkRouter.gdTokenOk(tok)) tok = "";
        String exp = m.get("expires_in");
        long ex = 0;
        try { ex = Math.max(0, Math.min(86400, Long.parseLong(exp == null ? "0" : exp))); } catch (NumberFormatException e) { ex = 0; }
        String err = String.valueOf(m.get("error")).replaceAll("[^a-z_]", "");
        if (err.length() > 40 || "null".equals(err)) err = "";
        try {
            JSONObject msg = new JSONObject().put("type", "tn_gdrive").put("state", LinkRouter.gdStrip(String.valueOf(m.get("state"))))
                    .put("token", tok).put("expires", ex).put("error", err);
            web.evaluateJavascript("window.postMessage(" + msg + ", location.origin)", null);
        } catch (Exception e) { /* no page */ }
        if (oauthWin != null) { final WebView w = oauthWin; oauthWin = null; ui.postDelayed(() -> { try { w.destroy(); } catch (Exception e) { /* gone */ } }, 1500); }
    }

    private int gdTries;
    private WebView oauthWin;                 // the page's pop-up window object, kept open while the sign-in runs in the browser

    /** Hands a link to the page once it runs: Telegram and YouTube links open on their pages, others go to "paste a link". */
    private void deliverLink() {
        if (pendingLink == null || !pageReady || web == null) return;
        final String link = pendingLink;
        String js = "(function(u){try{if(!window.TN||!TN.go||!TN.link)return 0;"
                + "if(/^(https?:\\/\\/)?(t|telegram)\\.me\\/|^tg:/i.test(u)){TN.go(TN.link('telegram',{link:u}));return 1}"
                + "if(/youtu\\.?be/i.test(u)){TN.go(TN.link('youtube',{url:u}));return 1}"
                + "if(window.dispatchEvent(new CustomEvent('tn-open-link',{detail:{url:u,kind:" + JSONObject.quote(LinkRouter.kind(link)) + "},cancelable:true}))===false)return 1;"
                + "TN.go('#/services');return 2}catch(e){return 0}})(" + JSONObject.quote(link) + ")";
        web.evaluateJavascript(js, r -> {
            if ("0".equals(r)) { if (++pendingTries < 15) ui.postDelayed(this::deliverLink, 700); return; }
            if (!link.equals(pendingLink)) return;
            pendingLink = null;
            if ("2".equals(r)) {
                ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("link", link));
                Toast.makeText(this, R.string.link_copied, Toast.LENGTH_LONG).show();
            }
        });
    }

    // ------------------------------------------------------------------ cast / voice
    /** "Cast": the system chooser with every app that plays a video address (cast apps, external players, a TV box). */
    private boolean castTo(String url, String title) {
        Uri u = Uri.parse(url == null ? "" : url);
        if (!"https".equals(u.getScheme()) && !"http".equals(u.getScheme())) return false;
        String mime = url.toLowerCase(Locale.ROOT).contains(".m3u8") ? "application/x-mpegURL" : url.toLowerCase(Locale.ROOT).contains(".mpd") ? "application/dash+xml" : "video/*";
        Intent i = new Intent(Intent.ACTION_VIEW).setDataAndType(u, mime).putExtra("title", title == null ? "" : title);
        try { startActivity(Intent.createChooser(i, getString(R.string.cast_title)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return true; }
        catch (Exception e) { Toast.makeText(this, R.string.cast_none, Toast.LENGTH_LONG).show(); return false; }
    }

    private Reply voiceReply;
    private String voiceKey = "";

    /** Voice search: the system's speech recogniser (no microphone permission of our own); the page gets the text or null. */
    private void startVoice(String k, Reply reply) {
        try {
            if (voiceReply != null) value(voiceReply, voiceKey, "null");
            voiceReply = reply; voiceKey = k;
            Intent i = new Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                    .putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL, android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    .putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault().toLanguageTag());
            startActivityForResult(i, REQ_VOICE);
        } catch (Exception e) {
            voiceReply = null;
            value(reply, k, "null");
        }
    }

    // ------------------------------------------------------------------ <input type=file>
    private void chooseFile() {
        boolean hasFiles = false;
        File root = Storage.root(this);
        File[] top = root.listFiles();
        if (top != null) for (File f : top) { String[] in = f.isDirectory() ? f.list() : null; if (f.isFile() || (in != null && in.length > 0)) { hasFiles = true; break; } }
        final Intent doc = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
        if (!hasFiles) { chooseDevice(doc); return; }          // no system picker on the device: chooseDevice opens the app folder
        new AlertDialog.Builder(this).setTitle(R.string.choose_from)
                .setItems(new String[]{getString(R.string.from_app), getString(R.string.from_device)}, (d, w) -> { if (w == 0) chooseApp(); else chooseDevice(doc); })
                .setOnCancelListener(d -> chosen(null)).show();
    }

    private void chooseDevice(Intent doc) {
        try { startActivityForResult(doc, REQ_CHOOSE_DEVICE); }
        catch (ActivityNotFoundException e) { chooseApp(); }
    }

    private void chooseApp() { startActivityForResult(new Intent(this, FilesActivity.class).setAction(FilesActivity.ACTION_PICK), REQ_CHOOSE_APP); }

    private void chosen(Uri u) {
        if (chooser != null) chooser.onReceiveValue(u == null ? null : new Uri[]{u});
        chooser = null;
    }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_CHOOSE_DEVICE || req == REQ_CHOOSE_APP) chosen(res == RESULT_OK && data != null ? data.getData() : null);
        if (req == REQ_VOICE && voiceReply != null) {
            String text = null;
            if (res == RESULT_OK && data != null) {
                java.util.ArrayList<String> r = data.getStringArrayListExtra(android.speech.RecognizerIntent.EXTRA_RESULTS);
                if (r != null && !r.isEmpty()) text = r.get(0);
            }
            value(voiceReply, voiceKey, text == null ? "null" : JSONObject.quote(text));
            voiceReply = null;
        }
    }

    // ------------------------------------------------------------------ messages from shell.js
    private void onMessage(String data, Reply reply) {
        String k = "";
        try {
            JSONObject o = new JSONObject(data == null ? "{}" : data);
            k = o.optString("k");
            String t = o.optString("t", ""), id = o.optString("id");
            if (t.isEmpty()) t = o.optString("op", "");
            switch (t) {
                case "official":                              // 6.7: {op:'official', url, title, service}
                    official.open(o.optString("url"), o.optString("title"), o.optString("service"));
                    if (official.isOpen()) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    syncSession();                            // 23/12: the car's / headset's keys reach the service's player
                    return;
                case "officialClose": official.close(); return;
                case "officialShow": official.show(); return;
                case "scanqr": { final String sk = k; Scanner.scan(this, txt -> value(reply, sk, txt == null ? "null" : JSONObject.quote(txt))); return; }
                case "xfetch": {                                                             // web/addons.js, web/nuvio.js: a request of the viewer's own add-ons
                    final String xk = k; final JSONObject xo = o.optJSONObject("o") == null ? new JSONObject() : o.optJSONObject("o");
                    addonNet.execute(() -> {
                        String res;
                        try { res = AddonFetch.run(xo).toString(); } catch (Throwable e) { res = "{\"error\":\"net\"}"; }
                        final String r2 = res;
                        ui.post(() -> value(reply, xk, r2));
                    });
                    return;
                }
                case "mrange": {
                    final String mk = k; final JSONObject mo = o.optJSONObject("o") == null ? new JSONObject() : o.optJSONObject("o");
                    relays.execute(() -> {
                        String res;
                        try { res = MediaRelay.range(mo).toString(); } catch (Exception e) { res = "{\"error\":\"net\"}"; }
                        final String r2 = res;
                        ui.post(() -> value(reply, mk, r2));
                    });
                    return;
                }
                case "adecode": {                                                            // 11.5.0: AC-3 / E-AC-3 / DTS / TrueHD / Vorbis -> PCM for the AI reader
                    final String ak = k; final JSONObject ao = o.optJSONObject("o") == null ? new JSONObject() : o.optJSONObject("o");
                    heavy.execute(() -> {
                        String res = "{\"error\":\"codec\"}";
                        try {
                            String b64 = ao.optString("data", "");
                            org.json.JSONArray sz = ao.optJSONArray("sizes");
                            if (b64.length() > 0 && b64.length() < 33554432 && sz != null && sz.length() > 0) {
                                byte[] abuf = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
                                int[] sizes = new int[sz.length()]; long sum = 0;
                                for (int i = 0; i < sizes.length; i++) { sizes[i] = sz.optInt(i, 0); sum += sizes[i]; }
                                boolean okSizes = sum <= abuf.length;
                                for (int v : sizes) if (v <= 0) okSizes = false;
                                String pv = ao.optString("priv", "");
                                byte[] priv = pv.isEmpty() ? null : android.util.Base64.decode(pv, android.util.Base64.DEFAULT);
                                byte[] pcm = okSizes ? io.github.anilbeesetti.nextlib.media3ext.ffdecoder.TnAudioDecode.decode(
                                        ao.optString("codec", ""), abuf, sizes, ao.optInt("rate", 0), ao.optInt("chan", 0), priv) : null;
                                if (pcm != null) res = new JSONObject().put("rate", 16000).put("pcm", android.util.Base64.encodeToString(pcm, android.util.Base64.NO_WRAP)).toString();
                            }
                        } catch (Throwable e) { res = "{\"error\":\"codec\"}"; }
                        final String r2 = res;
                        ui.post(() -> value(reply, ak, r2));
                    });
                    return;
                }
                case "tor": {                                                                // 11.16.0: a torrent played in the app (TorrentCore; web/p2p.js decides)
                    final String tk = k; final JSONObject to = o.optJSONObject("o") == null ? new JSONObject() : o.optJSONObject("o");
                    torrents.execute(() -> {
                        String res;
                        try {
                            if ("caps".equals(to.optString("do"))) res = "{\"v\":" + (TorrentCore.available() ? 1 : 0) + "}";
                            else {
                                synchronized (torrents) { if (tor == null) tor = new TorrentCore(new java.io.File(getCacheDir(), "torrents")); }
                                res = tor.call(to).toString();
                            }
                        } catch (Throwable e) { res = "{\"error\":\"engine_error\"}"; }
                        final String r2 = res;
                        ui.post(() -> value(reply, tk, r2));
                    });
                    return;
                }
                case "np-caps": value(reply, k, NativePlayer.caps(profile.pipAllowed()).toString()); return;
                case "device": value(reply, k, deviceJson); return;                         // V10: the profile now
                case "hr-start":                                                             // V10: TNNativeHR.start
                    if (hr != null) hr.start();
                    else web.evaluateJavascript("window.__tnhrStart&&__tnhrStart(false,{\"error\":\"no_ble\"})", null);
                    return;
                case "hr-stop": if (hr != null) hr.stop(); return;
                case "vpn": value(reply, k, vpnOn()); return;                               // 11.18.0: p2p.js "only through a VPN"
                case "np-open": {
                    JSONObject r = nplay.open(o.optJSONObject("o") == null ? new JSONObject() : o.optJSONObject("o"));
                    value(reply, k, r.toString());
                    return;
                }
                case "np-cmd": nplay.cmd(o.optInt("pid"), o.optString("name"), o.opt("value")); return;         // back from our channel list without a new channel
                case "osk": {                                 // the page's own keyboard (web/osk.js) opened / closed
                    boolean on = o.optBoolean("on");
                    if (web instanceof TnWebView && ((TnWebView) web).noIme != on) {
                        ((TnWebView) web).noIme = on;
                        android.view.inputmethod.InputMethodManager imm = (android.view.inputmethod.InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
                        if (imm != null) {
                            if (on) imm.hideSoftInputFromWindow(web.getWindowToken(), 0);
                            imm.restartInput(web);
                        }
                    }
                    return;
                }
                case "play":
                    playing = o.optBoolean("on");
                    if (o.optInt("w") > 0 && o.optInt("h") > 0) { vidW = o.optInt("w"); vidH = o.optInt("h"); }
                    if (playing || nativePlaying || customView != null) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    // 11.7.0: not while a service's own player is open (the page pauses its video when that player opens:
                    // the screen then went dark in the middle of the service's film)
                    else if (!(official != null && official.isOpen())) getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    updatePip();
                    syncSession();                            // 23/12: the page's player has the media session
                    return;
                case "audio":                                   // shell.js: the page's radio / music started or stopped
                    pageAudio = o.optBoolean("on");
                    if (pageAudio) { pageAudioTitle = o.optString("title", ""); askNotifications(); }
                    syncSession();
                    PlaybackService.refresh();
                    return;
                case "pip": enterPip(); value(reply, k, pipWanted() ? "true" : "false"); return;      // TeleNovaNative.pip()
                case "cast": value(reply, k, castTo(o.optString("url"), o.optString("title")) ? "true" : "false"); return;
                case "voice": startVoice(k, reply); return;
                case "files": openFiles(); return;
                // 11.5 phone remote (TNShell.remote*): the page's Agent answers / the Settings screen's QR, PIN, phones
                case "remote-out": if (remote != null) remote.fromAgent(o.optString("s")); return;
                case "remote-info": value(reply, k, remote().info().toString()); return;
                case "remote-enable": value(reply, k, remote().enable(o.optBoolean("on"), o.optBoolean("always")).toString()); return;
                case "remote-revoke": remote().revoke(o.optString("id")); value(reply, k, remote().info().toString()); return;
                case "remote-ctl": startActivity(new Intent(this, RemoteControllerActivity.class)); return;
                case "menu": showMenu(); return;
                // 12.0 (web/appkit.js)
                case "share": value(reply, k, sharePage(o.optString("title"), o.optString("url")) ? "true" : "false"); return;
                case "haptic": {
                    boolean press = "press".equals(o.optString("kind"));
                    if (web != null) web.performHapticFeedback(press ? android.view.HapticFeedbackConstants.LONG_PRESS : android.view.HapticFeedbackConstants.CLOCK_TICK);
                    return;
                }
                case "rem-state": value(reply, k, JSONObject.quote(remState())); return;
                case "rem-ask": askReminders(k, reply); return;
                case "rem-set": value(reply, k, String.valueOf("none".equals(remState()) ? 0 : Reminders.set(this, String.valueOf(o.optJSONArray("list"))))); return;
                case "shelf-set": {
                    final java.util.List<Shelf.Item> items = Shelf.parse(o.optJSONArray("list"));
                    final boolean tvBox = profile.isTv(), hand = profile.handheldOrDesk();
                    final String hk = k;
                    heavy.execute(() -> {
                        int n = -1;
                        try { n = tvBox ? Shelf.tv(getApplicationContext(), items) : hand ? Shelf.phone(getApplicationContext(), items) : 0; }
                        catch (Exception e) { /* -1 */ }        // a TV box without the system's list, or a launcher that refuses
                        final int shown = n;
                        ui.post(() -> value(reply, hk, String.valueOf(shown)));
                    });
                    return;
                }
                case "remotelog-get": value(reply, k, RemoteJournal.get().json()); return;                  // 11.4.4: TNShell.remoteLog()
                case "remotelog-clear": RemoteJournal.get().clear(); RemoteKeys.clear(); value(reply, k, "true"); return;
                case "remotelog-snap": journalSnapshot(o.optString("why", "page")); value(reply, k, "true"); return;
                case "remotelog-share": shareText(o.optString("name", "remote_log.txt"), o.optString("text")); value(reply, k, "true"); return;
                case "refresh": refresh(); return;
                case "relay": relay(o, k, reply); return;
                case "clipread": {
                    ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                    CharSequence clip = null;
                    if (cm != null && cm.hasPrimaryClip() && cm.getPrimaryClip() != null && cm.getPrimaryClip().getItemCount() > 0)
                        clip = cm.getPrimaryClip().getItemAt(0).coerceToText(this);
                    value(reply, k, JSONObject.quote(clip == null ? "" : clip.toString()));
                    return;
                }
                case "clipwrite": {
                    ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                    boolean ok = false;
                    if (cm != null) { cm.setPrimaryClip(ClipData.newPlainText("BN Stream", o.optString("text"))); ok = true; }
                    value(reply, k, ok ? "true" : "false");
                    return;
                }
                case "update": {
                    final String uk = k;
                    // Android Automotive has no "install unknown apps": the car's store updates the app, so nothing is offered there
                    if ("automotive".equals(profile.cls)) { value(reply, uk, "{\"newer\":false,\"version\":null}"); return; }
                    Updater.check(this, (newer, name) -> {
                        try { value(reply, uk, new JSONObject().put("newer", newer).put("version", name == null ? JSONObject.NULL : name).toString()); }
                        catch (Exception e) { value(reply, uk, "null"); }
                    });
                    return;
                }
                case "relay-abort": { HelperRelay.Call c = relayCalls.remove(k); if (c != null) c.cancel(); return; }
                case "tgqr": {                                   // the QR sign-in link, confirmed in the Telegram app of this device
                    String u = o.optString("url");
                    if (u.matches("^tg://login\\?token=[A-Za-z0-9_-]+$")) openExternal(u);
                    return;
                }
                case "save0": case "save1": case "save2": {
                    // 10.0.2: file I/O (a big Telegram file arrives in 384 KB pieces) off the UI thread; one thread keeps the order
                    final JSONObject so = o; final String st = t, sk = k, sid = id;
                    saveIo.execute(() -> {
                        boolean good = true; File done = null;
                        try { done = saveOp(st, so, sid); } catch (Exception e) { good = false; }
                        final boolean g = good; final File d = done;
                        ui.post(() -> {
                            if (!g) { Toast.makeText(this, R.string.save_failed, Toast.LENGTH_LONG).show(); }
                            if (!sk.isEmpty()) { try { reply.postMessage((g ? "ok:" : "err:") + sk); } catch (Exception x) { /* page gone */ } }
                            if (g && d != null) saved(d);
                        });
                    });
                    return;
                }
                case "saveX": {
                    final String xid = id;
                    saveIo.execute(() -> {                         // after the pieces already queued
                        Save s = saves.remove(xid);
                        if (s != null) { try { s.out.close(); } catch (IOException e) { /* closing */ } s.tmp.delete(); }
                    });
                    return;
                }
                default: return;
            }
        } catch (Exception e) {
            if (!k.isEmpty()) { try { reply.postMessage("err:" + k); } catch (Exception x) { /* page gone */ } }
            String t = "";
            try { t = new JSONObject(data == null ? "{}" : data).optString("t"); } catch (Exception x) { /* not JSON */ }
            if (t.startsWith("save")) Toast.makeText(this, R.string.save_failed, Toast.LENGTH_LONG).show();   // only a file that was not saved
        }
    }

    private final java.util.concurrent.ExecutorService saveIo = java.util.concurrent.Executors.newSingleThreadExecutor(r -> { Thread t = new Thread(r, "tn-save"); t.setDaemon(true); return t; });

    /** One step of a file the page saves (save0 = open, save1 = a piece, save2 = done). Runs on saveIo; -> the finished file or null. */
    private File saveOp(String t, JSONObject o, String id) throws IOException {
        switch (t) {
            case "save0": {
                if (saves.size() > 4) throw new IOException("busy");
                Save s = new Save();
                s.name = Storage.clean(o.optString("name", "file"));
                s.dir = new File(Storage.root(this), Storage.dirFor(s.name));
                s.dir.mkdirs();
                long need = o.optLong("size", 0);
                if (need > 0 && s.dir.getUsableSpace() < need + (8L << 20)) throw new IOException("no space");
                s.tmp = File.createTempFile("save", ".part", s.dir);
                s.out = new java.io.BufferedOutputStream(new FileOutputStream(s.tmp), 256 * 1024);
                saves.put(id, s);
                return null;
            }
            case "save1": {
                Save s = saves.get(id);
                if (s == null) throw new IOException("unknown");
                s.out.write(Base64.decode(o.optString("b"), Base64.DEFAULT));
                return null;
            }
            default: {                                          // save2
                Save s = saves.remove(id);
                if (s == null) throw new IOException("unknown");
                s.out.close();
                // the full backup is ONE file: a new one replaces the old one; every other file gets a free name
                boolean single = Storage.FULL_BACKUP.equals(s.name);
                File dst = single ? new File(s.dir, s.name) : Storage.unique(s.dir, s.name);
                if (single && dst.exists() && !dst.delete()) { s.tmp.delete(); throw new IOException("replace"); }
                if (!s.tmp.renameTo(dst)) { s.tmp.delete(); throw new IOException("rename"); }
                return dst;
            }
        }
    }

    /** The built-in helper (HelperRelay): the request runs off the UI thread; the answer goes back piece by piece. */
    private void relay(final JSONObject req, final String k, final Reply reply) {
        if (k.isEmpty() || relayCalls.containsKey(k)) return;
        final HelperRelay.Call call = new HelperRelay.Call();
        relayCalls.put(k, call);
        relays.execute(() -> {
            String meta = "{\"status\":502,\"headers\":{}}";
            try {
                // 10.0.2: the body goes to the page piece by piece AS IT IS READ (before: the whole 41 MB was held, then cut)
                final HelperRelay.Answer a = HelperRelay.handle(req, call, piece -> sendPiece(reply, call, k, piece));
                final int step = HelperRelay.PIECE;                         // (an answer that was not streamed: errors, small bodies)
                JSONObject m = new JSONObject().put("status", a.status).put("headers", a.headers);
                if (a.reset) {                                              // the page drops the pieces it got and takes this (small) error body
                    m.put("reset", true).put("b", Base64.encodeToString(a.body, Base64.NO_WRAP));
                } else {
                    for (int off = 0; off < a.body.length && !call.cancelled; off += step) {
                        byte[] part = java.util.Arrays.copyOfRange(a.body, off, Math.min(a.body.length, off + step));
                        if (!sendPiece(reply, call, k, part)) return;
                    }
                }
                meta = m.toString();
            } catch (InterruptedException e) {
                return;                                                   // the activity is going away
            } catch (Throwable t) {                                       // OutOfMemoryError included: the page gets 502
                meta = "{\"status\":502,\"headers\":{},\"reset\":true}";
            } finally {
                relayCalls.remove(k);
            }
            if (call.cancelled) return;
            final String last = "R:" + k + ":" + meta;
            ui.post(() -> {
                try { if (web != null) reply.postMessage(last); } catch (Exception e) { /* the page is gone */ }
            });
        });
    }

    /** One piece to the page (base64, "B:<k>:..."), waiting until the UI thread has sent it: nothing piles up in memory. */
    private boolean sendPiece(final Reply reply, final HelperRelay.Call call, String k, byte[] piece) throws InterruptedException {
        if (call.cancelled) return false;
        final String msg = "B:" + k + ":" + Base64.encodeToString(piece, Base64.NO_WRAP);
        final java.util.concurrent.CountDownLatch sent = new java.util.concurrent.CountDownLatch(1);
        ui.post(() -> {
            try { if (web != null && !call.cancelled) reply.postMessage(msg); } catch (Exception e) { /* the page is gone */ }
            sent.countDown();
        });
        return sent.await(30, java.util.concurrent.TimeUnit.SECONDS) && !call.cancelled;
    }

    private void cancelRelays() {
        for (HelperRelay.Call c : relayCalls.values()) c.cancel();
        relayCalls.clear();
    }

    /** 11.5: the phone remote's TV side, made on first use. */
    private RemoteHost remote() {
        if (remote == null) remote = new RemoteHost(this, rootView, js -> ui.post(() -> { if (web != null && pageReady) web.evaluateJavascript(js, null); }));
        return remote;
    }

    /** The answer to a BNNative call of the page: V:<k>:<json>. */
    private void value(Reply reply, String k, String json) {
        if (k == null || k.isEmpty()) return;
        try { if (web != null) reply.postMessage("V:" + k + ":" + json); } catch (Exception e) { /* the page is gone */ }
    }

    private void abortSaves() {
        for (Save s : saves.values()) { try { s.out.close(); } catch (IOException e) { /* closing */ } s.tmp.delete(); }
        saves.clear();
    }

    /** Parts of files a closed app left behind. */
    private void cleanParts() {
        File[] dirs = Storage.root(this).listFiles();
        if (dirs == null) return;
        for (File d : dirs) {
            File[] in = d.isDirectory() ? d.listFiles() : null;
            if (in != null) for (File f : in) if (f.isFile() && f.getName().endsWith(".part")) f.delete();
        }
    }

    private void saved(File f) {
        String dir = f.getParentFile().getName();
        int label = Storage.dirLabel(dir);
        new AlertDialog.Builder(this).setTitle(R.string.saved_title)
                .setMessage(getString(R.string.saved_text, f.getName() + " (" + Storage.size(f.length()) + ")", label == 0 ? dir : getString(label)))
                .setPositiveButton(R.string.ok, null)
                .setNeutralButton(R.string.open_files, (d, w) -> startActivity(new Intent(this, FilesActivity.class).putExtra(FilesActivity.EXTRA_DIR, dir)))
                .show();
    }

    // ------------------------------------------------------------------ small helpers
    private String readAsset(String name) {
        try (InputStream in = getAssets().open(name)) { return new String(readAll(in, 1 << 20), "UTF-8"); }
        catch (IOException e) { return ""; }
    }

    private static byte[] readAll(InputStream in, int max) throws IOException {
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[16 * 1024];
        int n;
        while ((n = in.read(buf)) > 0 && out.size() < max) out.write(buf, 0, n);
        return out.toByteArray();
    }
}
