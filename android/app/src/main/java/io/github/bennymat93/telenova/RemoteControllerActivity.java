package io.github.bennymat93.telenova;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.speech.RecognizerIntent;
import android.text.InputType;
import android.view.Gravity;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.net.InetAddress;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.json.JSONObject;

/**
 * 11.5 phone remote, the PHONE side ("Remote for the TV", docs/PHONE_REMOTE.md 1.10): a chooser (TVs found on the
 * Wi-Fi by RemoteNsd, Scan the TV's QR, or type the address shown on the TV), then a WebView on the TV's own page
 * http://<tv>:<port>/r/ (the controller UI is served by the TV: same origin as its WebSocket, no mixed content).
 * The last TV is opened at once next time; the page keeps its own trusted key (localStorage of that origin).
 *
 * Bridge window.TNRemoteNative (only while the WebView shows a private-network address):
 *   vibrate(ms) | listen(lang) -> window.TNRemoteNative_onVoice(text|null) | clipGet() | clipSet(s) | keepScreenOn(on)
 *   | sharedText() -> the text/link shared to "Send to TV" (once) | chooser() back to the TV list
 * Shared links ("Send to TV" in Android's share sheet) are kept until the page reads them with sharedText().
 */
public class RemoteControllerActivity extends Activity {
    private static final Pattern ADDR = Pattern.compile("^(?:https?://)?([0-9a-fA-F.:\\[\\]]+?)(?::(\\d{2,5}))?(/.*)?$");

    private SharedPreferences prefs;
    private WebView web;
    private LinearLayout list;
    private ScrollView chooserView;
    private RemoteNsd nsd;
    private final Map<String, String> found = new LinkedHashMap<>();
    private String shared;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        prefs = getSharedPreferences("remote_ctl", MODE_PRIVATE);
        readShare(getIntent());
        String last = prefs.getString("last", null);
        if (last != null && getIntent().getData() == null) openTv(last);
        else if (getIntent().getData() != null && isTvUrl(getIntent().getData().toString())) openTv(getIntent().getData().toString());
        else showChooser();
    }

    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        readShare(i);
        if (shared != null && web != null) web.evaluateJavascript("try{window.dispatchEvent(new Event('tn-remote-share'))}catch(e){}", null);
    }

    private void readShare(Intent i) {
        if (i == null || !Intent.ACTION_SEND.equals(i.getAction())) return;
        String t = i.getStringExtra(Intent.EXTRA_TEXT);
        Matcher m = Pattern.compile("(https?://\\S+|magnet:\\?\\S+|tg://\\S+)").matcher(t == null ? "" : t);
        shared = m.find() ? m.group(1) : (t == null || t.trim().isEmpty() ? null : t.trim());
    }

    // ------------------------------------------------------------------ the chooser
    private void showChooser() {
        if (web != null) { web.destroy(); web = null; }
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        int p = dp(18);
        box.setPadding(p, p, p, p);
        box.setBackgroundColor(0xFF0E1116);
        boolean he = Locale.getDefault().getLanguage().matches("he|iw");
        boolean ru = "ru".equals(Locale.getDefault().getLanguage());
        box.addView(text(he ? "שלט לטלוויזיה" : ru ? "Пульт для ТВ" : "Remote for the TV", 22, true));
        box.addView(text(he ? "בטלוויזיה: הגדרות ← שלט מהטלפון. אותה רשת Wi-Fi." : ru ? "На ТВ: Настройки → Пульт с телефона. Одна сеть Wi-Fi."
                : "On the TV: Settings -> Phone remote. Same Wi-Fi network.", 14, false));
        list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        box.addView(list);
        list.addView(text(he ? "מחפש טלוויזיות ברשת..." : ru ? "Поиск ТВ в сети..." : "Looking for TVs on the network...", 14, false));
        if (Scanner.available(this)) {
            Button scan = button(he ? "סריקת הקוד מהטלוויזיה" : ru ? "Сканировать QR с ТВ" : "Scan the QR on the TV");
            scan.setOnClickListener(v -> Scanner.scan(this, txt -> { if (txt != null && isTvUrl(txt)) openTv(txt); }));
            box.addView(scan);
        }
        final EditText addr = new EditText(this);
        addr.setHint(he ? "כתובת מהטלוויזיה, למשל 192.168.1.20:47900" : ru ? "Адрес с ТВ, напр. 192.168.1.20:47900" : "Address from the TV, e.g. 192.168.1.20:47900");
        addr.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        addr.setTextColor(Color.WHITE);
        addr.setHintTextColor(0xFF8A93A0);
        String last = prefs.getString("last", null);
        if (last != null) addr.setText(Uri.parse(last).getEncodedAuthority());
        box.addView(addr);
        Button go = button(he ? "התחברות" : ru ? "Подключить" : "Connect");
        go.setOnClickListener(v -> { String u = normalize(addr.getText().toString()); if (u != null) openTv(u); else addr.setError("?"); });
        box.addView(go);
        chooserView = new ScrollView(this);
        chooserView.setBackgroundColor(0xFF0E1116);
        chooserView.addView(box);
        setContentView(chooserView);
        if (nsd == null) nsd = new RemoteNsd(this);
        nsd.discover(new RemoteNsd.Found() {
            @Override public void found(String name, String host, int port) {
                runOnUiThread(() -> { found.put(name, "http://" + (host.contains(":") ? "[" + host + "]" : host) + ":" + port + "/r/"); fill(); });
            }
            @Override public void lost(String name) { runOnUiThread(() -> { found.remove(name); fill(); }); }
        });
    }

    private void fill() {
        if (list == null) return;
        list.removeAllViews();
        for (Map.Entry<String, String> e : found.entrySet()) {
            Button b = button(e.getKey().replaceFirst("^BN Stream - ", ""));
            final String u = e.getValue();
            b.setOnClickListener(v -> openTv(u));
            list.addView(b);
        }
    }

    /** "192.168.1.20:47900" / "http://..." -> http://ip:port/r/ (private addresses only), else null. */
    static String normalize(String s) {
        Matcher m = ADDR.matcher(s == null ? "" : s.trim());
        if (!m.matches()) return null;
        String host = m.group(1), port = m.group(2) == null ? String.valueOf(RemoteServer.PORT0) : m.group(2);
        try { if (!RemoteServer.allowedSource(InetAddress.getByName(host.replace("[", "").replace("]", "")))) return null; }
        catch (Exception e) { return null; }
        String path = m.group(3);
        return "http://" + host + ":" + port + (path == null || !path.startsWith("/r/") ? "/r/" : path);
    }

    /** Only a TV's own page on the local network (the QR of the TV, or a found / typed address). */
    static boolean isTvUrl(String u) {
        try {
            Uri x = Uri.parse(u);
            String h = x.getHost();
            return "http".equals(x.getScheme()) && h != null && x.getPath() != null && x.getPath().startsWith("/r/")
                    && h.matches("[0-9a-fA-F.:\\[\\]]+") && RemoteServer.allowedSource(InetAddress.getByName(h.replace("[", "").replace("]", "")));
        } catch (Exception e) { return false; }
    }

    // ------------------------------------------------------------------ the TV's page
    private void openTv(String url) {
        if (!isTvUrl(url)) { showChooser(); return; }
        if (nsd != null) nsd.stopDiscovery();
        Uri u = Uri.parse(url);
        prefs.edit().putString("last", "http://" + u.getEncodedAuthority() + "/r/").apply();   // never the pairing token
        web = new WebView(this);
        web.setBackgroundColor(0xFF0E1116);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setUserAgentString(s.getUserAgentString() + " BNStreamRemote/" + BuildConfig.VERSION_NAME);
        web.addJavascriptInterface(new Bridge(), "TNRemoteNative");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                String to = r.getUrl().toString();
                if (isTvUrl(to)) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (Exception e) { /* none */ }
                return true;
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, android.webkit.WebResourceError e) {
                if (r.isForMainFrame()) runOnUiThread(() -> showChooser());     // TV off / other network: back to the list
            }
        });
        web.setWebChromeClient(new WebChromeClient());
        setContentView(web);
        web.loadUrl(url);
    }

    @Override public void onBackPressed() {
        if (web != null && web.canGoBack()) { web.goBack(); return; }
        if (web != null) { web.evaluateJavascript("(function(){try{return !!(window.TNRemoteUI&&TNRemoteUI.back&&TNRemoteUI.back())}catch(e){return false}})()",
                v -> { if (!"true".equals(v)) finish(); }); return; }
        super.onBackPressed();
    }

    @Override protected void onDestroy() {
        if (nsd != null) nsd.stopDiscovery();
        if (web != null) { web.destroy(); web = null; }
        super.onDestroy();
    }

    private boolean pageOk() {
        WebView w = web;
        return w != null && w.getUrl() != null && isTvUrl(w.getUrl());
    }

    final class Bridge {
        @JavascriptInterface public void vibrate(int ms) {
            runOnUiThread(() -> {
                if (!pageOk()) return;
                Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                if (v == null) return;
                int t = Math.max(1, Math.min(200, ms));
                if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createOneShot(t, VibrationEffect.DEFAULT_AMPLITUDE));
                else v.vibrate(t);
            });
        }
        @JavascriptInterface public String clipGet() {
            ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
            if (cm == null || !cm.hasPrimaryClip() || cm.getPrimaryClip() == null || cm.getPrimaryClip().getItemCount() == 0) return "";
            CharSequence c = cm.getPrimaryClip().getItemAt(0).coerceToText(RemoteControllerActivity.this);
            return c == null ? "" : c.toString();
        }
        @JavascriptInterface public void clipSet(String s) {
            runOnUiThread(() -> {
                ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                if (cm != null && pageOk()) cm.setPrimaryClip(ClipData.newPlainText("BN Stream", s == null ? "" : s));
            });
        }
        @JavascriptInterface public void keepScreenOn(boolean on) {
            runOnUiThread(() -> { if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); });
        }
        @JavascriptInterface public String sharedText() { String s = shared; shared = null; return s == null ? "" : s; }
        @JavascriptInterface public void chooser() { runOnUiThread(() -> { prefs.edit().remove("last").apply(); showChooser(); }); }
        @JavascriptInterface public void listen(String lang) { runOnUiThread(() -> startVoice(lang)); }
    }

    // ------------------------------------------------------------------ voice typing
    /** The system's speech screen (no microphone permission of our own). */
    private void startVoice(String lang) {
        if (!pageOk()) return;
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        if (lang != null && lang.matches("[a-zA-Z-]{2,12}")) i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
        try { startActivityForResult(i, 71); } catch (Exception e) { voiceDone(null); }
    }

    @Override protected void onActivityResult(int code, int res, Intent data) {
        super.onActivityResult(code, res, data);
        if (code != 71) return;
        List<String> l = res == RESULT_OK && data != null ? data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS) : null;
        voiceDone(l == null || l.isEmpty() ? null : l.get(0));
    }

    private void voiceDone(String text) {
        runOnUiThread(() -> {
            if (web != null) web.evaluateJavascript("try{window.TNRemoteNative_onVoice&&TNRemoteNative_onVoice(" + (text == null ? "null" : JSONObject.quote(text)) + ")}catch(e){}", null);
        });
    }

    // ------------------------------------------------------------------ small views
    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    private TextView text(String s, int sp, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(bold ? Color.WHITE : 0xFFB8C0CC);
        if (bold) t.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        t.setPadding(0, dp(6), 0, dp(10));
        t.setGravity(Gravity.START);
        return t;
    }

    private Button button(String s) {
        Button b = new Button(this);
        b.setText(s);
        b.setAllCaps(false);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(8);
        b.setLayoutParams(lp);
        return b;
    }
}
