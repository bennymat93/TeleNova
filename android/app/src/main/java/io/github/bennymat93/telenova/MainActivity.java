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

import androidx.webkit.JavaScriptReplyProxy;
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
    private static final int REQ_CHOOSE_DEVICE = 1, REQ_CHOOSE_APP = 2;

    private WebView web;
    private FrameLayout rootView;
    private SharedPreferences prefs;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private boolean tv;                       // the page gets "Android TV" in the user agent (profile.tvUserAgent)
    private DeviceProfile profile;            // V10: which device this is (DeviceProfile.java / DeviceSignals.java)
    private String deviceJs = "", deviceJson = "";
    private ScriptHandler deviceScript;       // device.js + the current profile, injected after shell.js
    private int inT, inR, inB, inL;           // the insets the page is kept inside (px)
    private boolean nativeOpen, nativePlaying; // the app's own player (NativePlayer) is open / plays
    private boolean orientationSet;           // full screen asked for an orientation that must be given back
    private HeartRate hr;                     // window.TNNativeHR (null: no Bluetooth LE)
    private volatile boolean live;            // true: the site is shown; false: the files inside the APK
    private boolean sslFailed;                // the site's certificate was refused in this run
    private boolean liveFailed;               // the site could not be loaded in this run -> built-in copy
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
    private OfficialPlayer official;          // 6.7: a service's own web player inside the app (OfficialPlayer.java)
    private boolean officialFs;               // the full-screen view shown is the official player's
    private View customView;
    private WebChromeClient.CustomViewCallback customCb;
    private ValueCallback<Uri[]> chooser;
    private String pendingLink;
    private String startHash = "";            // what follows BASE in the address the app was asked to open
    private int pendingTries;
    private final Map<String, Save> saves = new HashMap<>();
    private final java.util.concurrent.ExecutorService relays = java.util.concurrent.Executors.newFixedThreadPool(4);
    private final Map<String, HelperRelay.Call> relayCalls = new java.util.concurrent.ConcurrentHashMap<>();

    private static final class Save { File tmp; File dir; String name; OutputStream out; }

    /**
     * While the page's own keyboard is open (web/osk.js sets class="osk_on" on <html>), the WebView asks Android for no
     * keyboard: otherwise the system keyboard opened on top of the page's one (seen on Android TV). Remote and hardware
     * keys still reach the page; the system keyboard comes back as soon as the page's keyboard closes.
     */
    static final class TnWebView extends WebView {
        boolean noIme;
        TnWebView(Context c) { super(c); }
        @Override public android.view.inputmethod.InputConnection onCreateInputConnection(android.view.inputmethod.EditorInfo out) {
            return noIme ? null : super.onCreateInputConnection(out);
        }
        @Override public boolean onCheckIsTextEditor() { return !noIme && super.onCheckIsTextEditor(); }
    }

    // ------------------------------------------------------------------ life cycle
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        createdAt = SystemClock.elapsedRealtime();
        prefs = getSharedPreferences("shell", MODE_PRIVATE);
        // V10: the device class from real signals (leanback / automotive / touch / input devices / screen / battery);
        // "Android TV" in the user agent for every TV-type device (also TV boxes without leanback), never for cars
        profile = DeviceProfile.classify(DeviceSignals.read(this, 0, 0, 0, 0));
        deviceJson = profile.toJson();
        tv = profile.tvUserAgent();
        if (BuildConfig.DEBUG) android.util.Log.i("TNDevice", deviceJson);     // debug builds only: emulator checks
        live = wantLive();
        shellJs = (Scanner.available(this) ? "window.__tnQr=1;" : "") + readAsset("shell.js");
        deviceJs = readAsset("device.js");
        if (HeartRate.available(this)) hr = new HeartRate(this, js -> { if (web != null) web.evaluateJavascript(js, null); });

        rootView = new FrameLayout(this);
        rootView.setBackgroundColor(0xff0b0d12);
        web = new TnWebView(this);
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
                if (web != null) { web.requestFocus(); web.evaluateJavascript("try{window.TN&&TN.officialClosed&&TN.officialClosed()}catch(e){}", null); }
            }
            @Override public void officialList() {
                if (web != null) { web.requestFocus(); web.evaluateJavascript("try{window.TN&&TN.officialList&&TN.officialList()}catch(e){}", null); }
            }
        });
        nplay = new NativePlayer(this, rootView, web, 0xff0b0d12, this::nativeState);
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

        // a start from Recents / after the system closed the app carries the old intent: its link is not opened again
        boolean replay = state != null || (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        startHash = replay ? "" : readIntent(getIntent());
        web.loadUrl(BASE + startHash);
        cleanParts();
        web.requestFocus();
        checkSiteVersion();
        if (!prefs.getBoolean("hint", false)) {
            prefs.edit().putBoolean("hint", true).apply();
            Toast.makeText(this, R.string.hint_menu, Toast.LENGTH_LONG).show();
        }
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String hash = readIntent(intent);
        if (!hash.isEmpty()) { startHash = hash; web.loadUrl(BASE + hash); }   // a "#..." change: the page handles it itself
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
        Updater.resume(this);                                   // back from "allow installing apps": install now
        // remote / D-pad devices: the focus is always inside the page when the app comes back
        if (web != null && profile != null && profile.dpadFirst() && customView == null && !(official != null && official.isOpen())) web.requestFocus();
    }

    /** V10: rotation, fold / unfold, a new display, DeX, desk / car mode: the profile again, the page hears it. */
    @Override public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        ui.removeCallbacks(deviceRefresh);
        ui.postDelayed(deviceRefresh, 200);
    }

    private final Runnable deviceRefresh = this::refreshDevice;

    private void refreshDevice() {
        if (web == null || isFinishing()) return;
        DeviceProfile np = DeviceProfile.classify(DeviceSignals.read(this, inT, inR, inB, inL));
        profile = np;
        String j = np.toJson();
        if (j.equals(deviceJson)) return;
        deviceJson = j;
        addDeviceScript();
        if (BuildConfig.DEBUG) android.util.Log.i("TNDevice", j);
        web.evaluateJavascript("window.__tnDev&&__tnDev(" + j + ")", null);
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
    }

    @Override public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        super.onRequestPermissionsResult(req, perms, res);
        if (req != HeartRate.REQ_PERM || hr == null) return;
        boolean ok = res.length > 0;
        for (int r : res) if (r != PackageManager.PERMISSION_GRANTED) ok = false;
        hr.onPermissions(ok);
    }

    @Override protected void onStop() {
        super.onStop();
        boolean inPip = Build.VERSION.SDK_INT >= 24 && isInPictureInPictureMode();
        if (official != null) official.onStop(inPip);
        if (inPip) return;   // the small window goes on playing
        if (nplay != null) nplay.pause();
        // a video does not go on playing behind the screen; radio (audio) does
        if (web != null) web.evaluateJavascript("document.querySelectorAll('video').forEach(function(v){try{if(v.videoWidth>0)v.pause()}catch(e){}})", null);
    }

    @Override protected void onStart() {
        super.onStart();
        if (official != null) official.onStart();
    }

    @Override protected void onDestroy() {
        if (official != null) official.close();
        if (nplay != null) nplay.close();
        if (hr != null) hr.stop();
        ui.removeCallbacks(deviceRefresh);
        ui.removeCallbacks(liveTimeout);
        ui.removeCallbacks(backOnlineRetry);
        if (netCb != null) { try { ((ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE)).unregisterNetworkCallback(netCb); } catch (Exception e) { /* gone */ } netCb = null; }
        cancelRelays();
        relays.shutdownNow();
        abortSaves();
        if (web != null) { rootView.removeView(web); web.destroy(); web = null; }
        super.onDestroy();
    }

    /** Home while a video plays (phone / tablet): the video goes on in a small window. */
    @Override protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        boolean off = official != null && official.isOpen();     // the service's player: always a small window
        // V10: only where the device policy allows it (phone / tablet / foldable / desktop with the PiP feature)
        if (!profile.pipAllowed() || !(playing || nativePlaying || off) || Build.VERSION.SDK_INT < 26) return;
        try {
            PictureInPictureParams.Builder b = new PictureInPictureParams.Builder();
            if (off) b.setAspectRatio(new Rational(16, 9));
            else if (nativeOpen && nplay.w > 0 && nplay.h > 0) {
                double r = Math.max(1 / 2.39, Math.min(2.39, (double) nplay.w / nplay.h));
                b.setAspectRatio(new Rational((int) Math.round(r * 1000), 1000));
            } else if (vidW > 0 && vidH > 0) {
                double r = Math.max(1 / 2.39, Math.min(2.39, (double) vidW / vidH));   // the limits Android accepts
                b.setAspectRatio(new Rational((int) Math.round(r * 1000), 1000));
            }
            enterPictureInPictureMode(b.build());
        } catch (Exception e) { /* PiP turned off for this app / device */ }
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
        if (web == null || !liveFailed || live || "bundled".equals(prefs.getString("mode", "auto"))
                || playing || nativeOpen || customView != null || !pageReady) return;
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
        s.setTextZoom(100);
        s.setSupportZoom(false);                 // the page has its own display-size control
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        // "Android TV" makes the page choose its TV layout (remote-control navigation) on TV devices and boxes
        s.setUserAgentString(s.getUserAgentString() + (tv ? " Android TV" : "") + " TeleNovaApp/" + BuildConfig.VERSION_NAME + " BNStream/" + BuildConfig.VERSION_NAME);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);     // embedded players (trailers)
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);

        ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest r) { return serve(r); }
        });
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web, "TNAndroid", Collections.singleton(ORIGIN),
                    (view, message, sourceOrigin, isMainFrame, reply) -> {
                        // the site's own origin AND the app's page (not another page of the same host)
                        if (isMainFrame && ORIGIN.equals(String.valueOf(sourceOrigin)) && appPage()) onMessage(message.getData(), reply);
                    });
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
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

        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (isApp(u)) return false;
            String sch = String.valueOf(u.getScheme());
            if (!r.isForMainFrame() && (sch.equals("https") || sch.equals("http") || sch.equals("about") || sch.equals("blob") || sch.equals("data"))) return false;
            openExternal(u.toString());
            return true;
        }

        @Override public void onPageStarted(WebView v, String url, Bitmap icon) {
            pageReady = false;
            cancelRelays();                                   // requests of the document that is gone
            abortSaves();
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            ui.removeCallbacks(liveTimeout);
            if (live && isApp(Uri.parse(url))) ui.postDelayed(liveTimeout, 15000);
            if (!docStartScript && isApp(Uri.parse(url))) { v.evaluateJavascript(shellJs, null); v.evaluateJavascript(deviceScriptText(), null); }
        }

        @Override public void onPageCommitVisible(WebView v, String url) { ui.removeCallbacks(liveTimeout); }

        @Override public void onPageFinished(WebView v, String url) {
            ui.removeCallbacks(liveTimeout);
            if (!isApp(Uri.parse(url))) return;
            if (!docStartScript) { v.evaluateJavascript(shellJs, null); v.evaluateJavascript(deviceScriptText(), null); }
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

    /** The site shows nothing after 15 seconds (a very slow or captive connection): the built-in copy takes over. */
    private final Runnable liveTimeout = this::fallBack;

    /** The site did not answer (no connection and nothing cached): the copy inside the APK is shown instead. */
    private void fallBack() {
        ui.post(() -> {
            if (web == null || !live) return;
            ui.removeCallbacks(liveTimeout);
            liveFailed = true; live = false;
            web.loadUrl(BASE + startHash);
            Toast.makeText(this, sslFailed ? R.string.offline_clock : R.string.offline_copy, Toast.LENGTH_LONG).show();
        });
    }

    private final class Chrome extends WebChromeClient {
        @Override public void onShowCustomView(View view, CustomViewCallback cb) {
            if (customView != null) { cb.onCustomViewHidden(); return; }
            customView = view; customCb = cb;
            // the app's own player draws UNDER the page: a black full-screen view would hide its picture
            view.setBackgroundColor(nativeOpen ? Color.TRANSPARENT : Color.BLACK);
            rootView.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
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

    private void openExternal(String url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (ActivityNotFoundException | SecurityException e) {
            Toast.makeText(this, getString(R.string.no_app, url.startsWith("tg:") ? "Telegram" : url), Toast.LENGTH_LONG).show();
        }
    }

    // ------------------------------------------------------------------ keys: Back is the page's own "back"
    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        int k = e.getKeyCode();
        if (k == KeyEvent.KEYCODE_BACK) {
            if (e.getAction() == KeyEvent.ACTION_DOWN) {
                if (e.getRepeatCount() == 0) backLong = false;
                else if (e.isLongPress() && !backLong) { backLong = true; showMenu(); }
            } else if (e.getAction() == KeyEvent.ACTION_UP && !backLong && !e.isCanceled()) goBack();
            return true;
        }
        if (k == KeyEvent.KEYCODE_MENU) {
            if (e.getAction() == KeyEvent.ACTION_UP) showMenu();
            return true;
        }
        // V10: a game pad: B = Back, A = OK (the page knows Enter / D-pad centre)
        if (k == KeyEvent.KEYCODE_BUTTON_B) { if (e.getAction() == KeyEvent.ACTION_UP) goBack(); return true; }
        if (k == KeyEvent.KEYCODE_BUTTON_A && web != null && customView == null && !(official != null && official.isOpen()))
            return web.dispatchKeyEvent(new KeyEvent(e.getDownTime(), e.getEventTime(), e.getAction(), KeyEvent.KEYCODE_DPAD_CENTER, e.getRepeatCount(), e.getMetaState()));
        // V10: remote / D-pad devices: a key that finds no focus (after a dialog, the official player, a native view)
        // puts the focus back into the page instead of being lost
        if (e.getAction() == KeyEvent.ACTION_DOWN && navKey(k) && web != null && profile != null && profile.dpadFirst()
                && !web.hasFocus() && customView == null && !(official != null && official.isOpen())) web.requestFocus();
        return super.dispatchKeyEvent(e);
    }

    private static boolean navKey(int k) {
        return k == KeyEvent.KEYCODE_DPAD_UP || k == KeyEvent.KEYCODE_DPAD_DOWN || k == KeyEvent.KEYCODE_DPAD_LEFT
                || k == KeyEvent.KEYCODE_DPAD_RIGHT || k == KeyEvent.KEYCODE_DPAD_CENTER || k == KeyEvent.KEYCODE_ENTER;
    }

    /** V10: a car's rotary knob (and similar encoders): one step = one D-pad move in the page (clockwise = down). */
    @Override public boolean dispatchGenericMotionEvent(MotionEvent ev) {
        if (web != null && customView == null && ev.isFromSource(InputDevice.SOURCE_ROTARY_ENCODER) && ev.getAction() == MotionEvent.ACTION_SCROLL) {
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
                getString(auto ? R.string.menu_source_auto : R.string.menu_source_bundled), getString(R.string.menu_about), getString(R.string.menu_exit)};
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
            } else finish();
        }).show();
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
            if ("telenova".equals(d.getScheme()) || isApp(d)) {
                String f = d.getEncodedFragment();
                String tail = f == null || f.isEmpty() ? "" : "#" + f;
                String path = d.getPath();
                return isApp(d) && path != null && path.endsWith("/gdrive_cb.html") ? "gdrive_cb.html" + tail : tail;
            }
            pendingLink = d.toString();
        } else if (Intent.ACTION_SEND.equals(a)) {
            String t = in.getStringExtra(Intent.EXTRA_TEXT);
            Matcher m = Pattern.compile("(https?://\\S+|magnet:\\?\\S+|tg://\\S+)").matcher(t == null ? "" : t);
            if (m.find()) pendingLink = m.group(1);
        }
        return "";
    }

    /** Hands a link to the page once it runs: Telegram and YouTube links open on their pages, others go to "paste a link". */
    private void deliverLink() {
        if (pendingLink == null || !pageReady || web == null) return;
        final String link = pendingLink;
        String js = "(function(u){try{if(!window.TN||!TN.go||!TN.link)return 0;"
                + "if(/^(https?:\\/\\/)?(t|telegram)\\.me\\/|^tg:/i.test(u)){TN.go(TN.link('telegram',{link:u}));return 1}"
                + "if(/youtu\\.?be/i.test(u)){TN.go(TN.link('youtube',{url:u}));return 1}"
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
    }

    // ------------------------------------------------------------------ messages from shell.js
    private void onMessage(String data, JavaScriptReplyProxy reply) {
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
                    return;
                case "officialClose": official.close(); return;
                case "officialShow": official.show(); return;
                case "scanqr": { final String sk = k; Scanner.scan(this, txt -> value(reply, sk, txt == null ? "null" : JSONObject.quote(txt))); return; }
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
                case "np-caps": value(reply, k, NativePlayer.caps(profile.pipAllowed()).toString()); return;
                case "device": value(reply, k, deviceJson); return;                         // V10: the profile now
                case "hr-start":                                                             // V10: TNNativeHR.start
                    if (hr != null) hr.start();
                    else web.evaluateJavascript("window.__tnhrStart&&__tnhrStart(false,{\"error\":\"no_ble\"})", null);
                    return;
                case "hr-stop": if (hr != null) hr.stop(); return;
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
                    else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    return;
                case "files": openFiles(); return;
                case "menu": showMenu(); return;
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
                case "save0": {
                    if (saves.size() > 4) throw new IOException("busy");
                    Save s = new Save();
                    s.name = Storage.clean(o.optString("name", "file"));
                    s.dir = new File(Storage.root(this), Storage.dirFor(s.name));
                    s.dir.mkdirs();
                    long need = o.optLong("size", 0);
                    if (need > 0 && s.dir.getUsableSpace() < need + (8L << 20)) throw new IOException("no space");
                    s.tmp = File.createTempFile("save", ".part", s.dir);
                    s.out = new FileOutputStream(s.tmp);
                    saves.put(id, s);
                    break;
                }
                case "save1": {
                    Save s = saves.get(id);
                    if (s == null) throw new IOException("unknown");
                    s.out.write(Base64.decode(o.optString("b"), Base64.DEFAULT));
                    break;
                }
                case "save2": {
                    Save s = saves.remove(id);
                    if (s == null) throw new IOException("unknown");
                    s.out.close();
                    // the full backup is ONE file: a new one replaces the old one; every other file gets a free name
                    boolean single = Storage.FULL_BACKUP.equals(s.name);
                    File dst = single ? new File(s.dir, s.name) : Storage.unique(s.dir, s.name);
                    if (single && dst.exists() && !dst.delete()) { s.tmp.delete(); throw new IOException("replace"); }
                    if (!s.tmp.renameTo(dst)) { s.tmp.delete(); throw new IOException("rename"); }
                    saved(dst);
                    break;
                }
                case "saveX": {
                    Save s = saves.remove(id);
                    if (s != null) { s.out.close(); s.tmp.delete(); }
                    return;
                }
                default: return;
            }
            if (!k.isEmpty()) reply.postMessage("ok:" + k);
        } catch (Exception e) {
            if (!k.isEmpty()) { try { reply.postMessage("err:" + k); } catch (Exception x) { /* page gone */ } }
            String t = "";
            try { t = new JSONObject(data == null ? "{}" : data).optString("t"); } catch (Exception x) { /* not JSON */ }
            if (t.startsWith("save")) Toast.makeText(this, R.string.save_failed, Toast.LENGTH_LONG).show();   // only a file that was not saved
        }
    }

    /** The built-in helper (HelperRelay): the request runs off the UI thread; the answer goes back piece by piece. */
    private void relay(final JSONObject req, final String k, final JavaScriptReplyProxy reply) {
        if (k.isEmpty() || relayCalls.containsKey(k)) return;
        final HelperRelay.Call call = new HelperRelay.Call();
        relayCalls.put(k, call);
        relays.execute(() -> {
            String meta = "{\"status\":502,\"headers\":{}}";
            try {
                final HelperRelay.Answer a = HelperRelay.handle(req, call);
                final int step = 3 * 128 * 1024;                          // a multiple of 3: every piece is whole base64
                for (int off = 0; off < a.body.length && !call.cancelled; off += step) {
                    final String piece = "B:" + k + ":" + Base64.encodeToString(a.body, off, Math.min(step, a.body.length - off), Base64.NO_WRAP);
                    final java.util.concurrent.CountDownLatch sent = new java.util.concurrent.CountDownLatch(1);
                    ui.post(() -> {                                       // one piece at a time: nothing piles up in memory
                        try { if (web != null && !call.cancelled) reply.postMessage(piece); } catch (Exception e) { /* the page is gone */ }
                        sent.countDown();
                    });
                    if (!sent.await(30, java.util.concurrent.TimeUnit.SECONDS)) return;
                }
                meta = new JSONObject().put("status", a.status).put("headers", a.headers).toString();
            } catch (InterruptedException e) {
                return;                                                   // the activity is going away
            } catch (Throwable t) {                                       // OutOfMemoryError included: the page gets 502
                meta = "{\"status\":502,\"headers\":{}}";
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

    private void cancelRelays() {
        for (HelperRelay.Call c : relayCalls.values()) c.cancel();
        relayCalls.clear();
    }

    /** The answer to a BNNative call of the page: V:<k>:<json>. */
    private void value(JavaScriptReplyProxy reply, String k, String json) {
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
