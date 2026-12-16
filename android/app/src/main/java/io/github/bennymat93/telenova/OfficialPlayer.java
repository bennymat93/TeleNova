package io.github.bennymat93.telenova;

import android.annotation.SuppressLint;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Message;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.util.Locale;

/**
 * 6.7: the official web player of a paid service the owner subscribes to (first: Partner TV+), shown INSIDE the app
 * over our page: our slim bar on top (close, service + channel, our channel list) and the service's own page below.
 *
 * The service's page plays by itself; the owner signs in there himself. The app never reads, injects into or stores
 * anything of that page: no scripts, no bridge, no password. Its sign-in stays because WebView keeps cookies and DOM
 * storage on disk (one profile for the app). Widevine (RESOURCE_PROTECTED_MEDIA_ID) is granted only to the service's
 * own site; links to another site are blocked (the overlay never becomes a general browser).
 */
final class OfficialPlayer {
    interface Host {
        void officialFullscreen(View v, WebChromeClient.CustomViewCallback cb);   // the service's player went full screen
        void officialFullscreenExit();
        void officialClosed();                                                    // closed: tell the page
        void officialList();                                                      // "channels": our list over it
    }

    private final MainActivity a;
    private final Host host;
    final FrameLayout box;              // the whole overlay (bar + page); a child of the app's root view
    private final LinearLayout bar;
    private final TextView titleView;
    private WebView ov;
    private boolean homeOpen;           // 11.5: Home Assistant on a home address: its http pages may load too
    private String site = "";           // the registrable domain the overlay may stay on, e.g. "partner.co.il"
    private boolean pip;

    @SuppressLint("SetJavaScriptEnabled")
    OfficialPlayer(MainActivity a, Host host) {
        this.a = a; this.host = host;
        float d = a.getResources().getDisplayMetrics().density;
        box = new FrameLayout(a);
        box.setBackgroundColor(Color.BLACK);
        box.setVisibility(View.GONE);
        box.setClickable(true);                             // touches never fall through to our page below

        bar = new LinearLayout(a);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(0xff0b0d12);
        int barH = (int) (48 * d);                       // 48 dp: the touch / D-pad target size
        bar.addView(button("✕", label("close"), v -> close()), new LinearLayout.LayoutParams(barH, barH));
        titleView = new TextView(a);
        titleView.setTextColor(Color.WHITE);
        titleView.setTextSize(15);
        titleView.setTypeface(Typeface.DEFAULT_BOLD);
        titleView.setSingleLine(true);
        titleView.setEllipsize(TextUtils.TruncateAt.END);
        titleView.setPadding((int) (4 * d), 0, (int) (8 * d), 0);
        bar.addView(titleView, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        bar.addView(button("☰", label("list"), v -> { hide(); host.officialList(); }), new LinearLayout.LayoutParams(barH, barH));
        box.addView(bar, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, barH, Gravity.TOP));
    }

    private TextView button(String glyph, String desc, View.OnClickListener l) {
        TextView b = new TextView(a);
        b.setText(glyph);
        b.setTextColor(Color.WHITE);
        b.setTextSize(20);
        b.setGravity(Gravity.CENTER);
        b.setContentDescription(desc);
        b.setFocusable(true);
        b.setClickable(true);
        b.setOnClickListener(l);
        b.setBackgroundResource(android.R.drawable.list_selector_background);
        return b;
    }

    private static String label(String what) {
        String l = Locale.getDefault().getLanguage();
        boolean he = "iw".equals(l) || "he".equals(l), ru = "ru".equals(l);
        if ("close".equals(what)) return he ? "סגירה" : ru ? "Закрыть" : "Close";
        return he ? "רשימת הערוצים" : ru ? "Список каналов" : "Channel list";
    }

    boolean isOpen() { return box.getVisibility() == View.VISIBLE; }
    boolean exists() { return ov != null; }

    /** {op:'official', url, title, service}: open (or switch the channel of) the overlay. */
    @SuppressLint("SetJavaScriptEnabled")
    void open(String url, String title, String service) {
        Uri u = Uri.parse(url == null ? "" : url);
        // 11.5: the viewer's Home Assistant (web/ha.js, service "ha") may be http on a home / Tailscale address
        boolean home = "ha".equals(service) && u.getHost() != null && ("http".equals(u.getScheme()) || "https".equals(u.getScheme()))
                && HelperRelay.homeHost(u.getHost().toLowerCase(Locale.ROOT));
        if (!home && (!"https".equals(u.getScheme()) || u.getHost() == null)) {      // only a real https page of a service
            Toast.makeText(a, "URL?", Toast.LENGTH_SHORT).show();
            return;
        }
        String s = home ? u.getHost().toLowerCase(Locale.ROOT) : siteOf(u.getHost());
        homeOpen = home;
        if (ov != null && !s.equals(site)) destroyWeb();                    // another service: a fresh view
        site = s;
        if (ov == null) {
            ov = new WebView(a);
            ov.setBackgroundColor(Color.BLACK);
            WebSettings st = ov.getSettings();
            st.setJavaScriptEnabled(true);
            st.setDomStorageEnabled(true);                                  // the service's sign-in stays (on disk)
            st.setDatabaseEnabled(true);
            st.setMediaPlaybackRequiresUserGesture(false);
            st.setSupportMultipleWindows(true);
            st.setJavaScriptCanOpenWindowsAutomatically(true);
            st.setAllowFileAccess(false);
            st.setAllowContentAccess(false);
            st.setLoadWithOverviewMode(true);
            st.setUseWideViewPort(true);
            st.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            // the service sees a normal Chrome for Android (no "wv" / app marks): some players refuse WebViews
            st.setUserAgentString(st.getUserAgentString().replace("; wv)", ")").replaceAll(" Version/\\d+\\.\\d+", ""));
            CookieManager.getInstance().setAcceptCookie(true);
            CookieManager.getInstance().setAcceptThirdPartyCookies(ov, true);   // the service's own sign-in / CDN hosts
            ov.setWebViewClient(new OvClient());
            ov.setWebChromeClient(new OvChrome());
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
            lp.topMargin = bar.getLayoutParams().height;
            box.addView(ov, 0, lp);
        }
        titleView.setText(TextUtils.isEmpty(service) ? (TextUtils.isEmpty(title) ? u.getHost() : title)
                : TextUtils.isEmpty(title) ? service : service + "  ·  " + title);
        if (!url.equals(ov.getUrl())) ov.loadUrl(url);
        show();
    }

    void show() {
        if (ov == null) return;
        box.setVisibility(View.VISIBLE);
        box.bringToFront();
        ov.onResume();
        ov.requestFocus();
    }

    /** Our channel list over it: the overlay hides but keeps its page (a tap on a channel opens it again). */
    void hide() { box.setVisibility(View.GONE); }

    /** {op:'officialClose'} or the close button / Back: the service's page is unloaded (sign-in kept). */
    void close() {
        boolean was = ov != null;
        host.officialFullscreenExit();
        destroyWeb();
        box.setVisibility(View.GONE);
        if (was) host.officialClosed();
    }

    private void destroyWeb() {
        if (ov == null) return;
        CookieManager.getInstance().flush();                                // the sign-in reaches the disk now
        box.removeView(ov);
        ov.stopLoading();
        ov.loadUrl("about:blank");
        ov.destroy();
        ov = null;
    }

    void onStop(boolean inPip) {
        if (ov == null) return;
        CookieManager.getInstance().flush();
        if (!inPip) ov.onPause();                                          // the service's page stops behind the screen
    }

    /** Low memory (a TV box, a head unit): a hidden overlay is closed; a visible one stays. */
    void onTrim() { if (ov != null && !isOpen()) destroyWeb(); }

    void onStart() { if (ov != null && isOpen()) ov.onResume(); }

    void setPip(boolean on) {
        pip = on;
        bar.setVisibility(on ? View.GONE : View.VISIBLE);
        if (ov != null) {
            FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) ov.getLayoutParams();
            lp.topMargin = on ? 0 : bar.getLayoutParams().height;
            ov.setLayoutParams(lp);
        }
    }

    // ------------------------------------------------------------------ which addresses belong to the service
    /** "www.partner.co.il" -> "partner.co.il"; "tv.example.com" -> "example.com" (a two-part suffix keeps 3 labels). */
    static String siteOf(String h) {
        h = h.toLowerCase(Locale.ROOT);
        String[] p = h.split("\\.");
        if (p.length <= 2) return h;
        String sl = p[p.length - 2];
        boolean twoPart = p[p.length - 1].length() == 2
                && (sl.equals("co") || sl.equals("com") || sl.equals("org") || sl.equals("net") || sl.equals("gov")
                || sl.equals("ac") || sl.equals("muni") || sl.equals("idf") || sl.equals("k12"));
        int keep = twoPart ? 3 : 2;
        StringBuilder b = new StringBuilder();
        for (int i = p.length - keep; i < p.length; i++) { if (b.length() > 0) b.append('.'); b.append(p[i]); }
        return b.toString();
    }

    boolean sameSite(Uri u) {
        String h = u == null ? null : u.getHost();
        if (h == null || site.isEmpty()) return false;
        h = h.toLowerCase(Locale.ROOT);
        return h.equals(site) || h.endsWith("." + site);
    }

    private final class OvClient extends WebViewClient {
        /** The service's page crashed or the system took its memory: the overlay closes (no crash of the app). */
        @Override public boolean onRenderProcessGone(WebView w, android.webkit.RenderProcessGoneDetail d) {
            if (w == ov) new android.os.Handler(android.os.Looper.getMainLooper()).post(OfficialPlayer.this::close);
            return true;
        }
        @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) {
            Uri u = r.getUrl();
            String sc = u.getScheme();
            if ((("https".equals(sc) || (homeOpen && "http".equals(sc))) && sameSite(u)) || "about".equals(sc) || "blob".equals(sc) || "data".equals(sc)) return false;
            if (r.isForMainFrame()) Toast.makeText(a, u.getHost() == null ? String.valueOf(sc) : u.getHost(), Toast.LENGTH_SHORT).show();
            return true;                                                    // another site: blocked, stays in the overlay
        }
    }

    private final class OvChrome extends WebChromeClient {
        /** Widevine for the service's own player only; camera / microphone / anything else: no. */
        @Override public void onPermissionRequest(PermissionRequest req) {
            boolean drm = false;
            for (String r : req.getResources()) if (PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID.equals(r)) drm = true;
            if (drm && "https".equals(req.getOrigin().getScheme()) && sameSite(req.getOrigin()))
                req.grant(new String[]{PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID});
            else req.deny();
        }

        @Override public void onShowCustomView(View view, CustomViewCallback cb) { host.officialFullscreen(view, cb); }
        @Override public void onHideCustomView() { host.officialFullscreenExit(); }
        @Override public Bitmap getDefaultVideoPoster() { return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888); }

        /** window.open / target=_blank inside the service: the same overlay, if it is the same site. */
        @Override public boolean onCreateWindow(WebView v, boolean dialog, boolean userGesture, Message resultMsg) {
            WebView.HitTestResult h = v.getHitTestResult();
            String url = h == null ? null : h.getExtra();
            if (url != null && sameSite(Uri.parse(url)) && url.startsWith("https:")) { v.loadUrl(url); }
            return false;
        }
    }
}
