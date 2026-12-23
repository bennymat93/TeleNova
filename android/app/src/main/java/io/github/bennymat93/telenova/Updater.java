package io.github.bennymat93.telenova;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.app.PendingIntent;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.InputFilter;
import android.text.InputType;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;

/**
 * "Update everything" (web/app.js fullUpdate -> BNNative.fullUpdate): reads apk/version.json on the project's site;
 * when it names a newer versionCode, offers it, downloads the APK, checks its SHA-256 against version.json and hands it
 * to the system installer, which always asks the person. The same signing key is required by Android, so only a real
 * BN Stream build can replace this one. Nothing installs by itself.
 * 11.14.x: version.json is still read from the site, but the APK is no longer public there: it comes from the helper
 * Worker (DlPin.URL) with the owner's download PIN in a header. The PIN is asked once (a numeric dialog that a TV
 * remote's number keys or the on-screen keyboard fill), kept in the app's private "upd" preferences, and asked again
 * only when the Worker refuses it (401 / 403).
 */
final class Updater {
    static final String BASE = "https://bennymat93.github.io/TeleNova/apk/";

    interface Done { void done(boolean newer, String version); }

    private static final Handler UI = new Handler(Looper.getMainLooper());
    private static volatile boolean busy;
    private static File pending;                 // downloaded and checked, waiting for "allow installing apps"

    private Updater() {}

    /** What apk/version.json says, judged against the installed versionCode (pure: JVM unit-tested). */
    static final class Info {
        boolean newer;
        long code;
        String name, file = "TeleNova.apk", sha = "";
    }

    /** {versionName, versionCode, webVersion, file, sha256}; a file name with a path or a bad hash is never "newer". */
    static Info parse(String json, long installedCode) {
        Info i = new Info();
        try {
            JSONObject j = new JSONObject(json);
            i.name = j.optString("versionName", null);
            i.code = j.optLong("versionCode", 0);
            i.newer = i.code > installedCode;
            i.file = j.optString("file", i.file);
            i.sha = j.optString("sha256", "").toLowerCase(Locale.ROOT);
            if (!i.file.matches("[A-Za-z0-9._-]{1,80}\\.apk") || i.file.contains("..") || !i.sha.matches("[0-9a-f]{64}")) i.newer = false;
        } catch (Exception e) { i.newer = false; }
        return i;
    }

    static void check(final Activity a, final Done cb) {
        new Thread(() -> {
            Info info;
            try { info = parse(new String(get(BASE + "version.json", 64 * 1024), "UTF-8"), BuildConfig.VERSION_CODE); }
            catch (Exception e) { info = new Info(); }
            final boolean n = info.newer;
            final String v = info.name, f = info.file, h = info.sha;
            final long code = info.code;
            UI.post(() -> {
                cb.done(n, v);
                if (n && !busy && !a.isFinishing()) offer(a, v, f, h, code);
            });
        }, "tn-update-check").start();
    }

    private static void offer(final Activity a, String version, final String file, final String sha, final long code) {
        new AlertDialog.Builder(a).setTitle(R.string.upd_title)
                .setMessage(a.getString(R.string.upd_text, version, BuildConfig.VERSION_NAME))
                .setNegativeButton(R.string.upd_no, null)
                .setPositiveButton(R.string.upd_yes, (d, w) -> withPin(a, false, pin -> download(a, file, sha, code, pin)))
                .show();
    }

    interface PinReady { void ready(String pin); }

    /** The download PIN: the one kept on this device, or asked now (again = the Worker refused the kept one). */
    private static void withPin(final Activity a, boolean again, final PinReady cb) {
        if (a.isFinishing()) return;
        final android.content.SharedPreferences sp = a.getSharedPreferences("upd", Activity.MODE_PRIVATE);
        String kept = "";
        try { kept = sp.getString(DlPin.PREF, ""); } catch (Exception e) { kept = ""; }
        if (!again && DlPin.valid(kept)) { cb.ready(kept); return; }
        final EditText in = new EditText(a);
        in.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_VARIATION_PASSWORD);
        in.setFilters(new InputFilter[]{new InputFilter.LengthFilter(12)});
        in.setImeOptions(EditorInfo.IME_ACTION_DONE | EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        in.setSingleLine(true);
        in.setTextSize(28);
        in.setGravity(android.view.Gravity.CENTER);
        android.widget.FrameLayout box = new android.widget.FrameLayout(a);
        int pad = (int) (24 * a.getResources().getDisplayMetrics().density);
        box.setPadding(pad, pad / 2, pad, 0);
        box.addView(in);
        final AlertDialog dlg = new AlertDialog.Builder(a).setTitle(R.string.upd_pin_title)
                .setMessage(again ? R.string.upd_pin_wrong : R.string.upd_pin_text).setView(box)
                .setNegativeButton(R.string.cancel, null)
                .setPositiveButton(R.string.ok, null)          // set below: a too-short PIN keeps the dialog open
                .create();
        // 23/12: once only. A keyboard's / remote's Enter reaches the listener below twice (key down and key up): the same
        // PIN started two downloads, two progress windows, two requests to the Worker
        final boolean[] sent = {false};
        final Runnable done = () -> {
            if (sent[0]) return;
            String pin = DlPin.clean(in.getText());
            if (!DlPin.valid(pin)) { Toast.makeText(a, R.string.upd_pin_short, Toast.LENGTH_SHORT).show(); return; }
            sent[0] = true;
            try { sp.edit().putString(DlPin.PREF, pin).apply(); } catch (Exception e) { /* asked again next time */ }
            close(dlg);
            cb.ready(pin);
        };
        // OK / Enter on the remote, or "done" on the on-screen keyboard
        in.setOnEditorActionListener((v, id, ev) -> { if (ev == null || ev.getAction() == android.view.KeyEvent.ACTION_DOWN) done.run(); return true; });
        dlg.setOnShowListener(d -> {
            dlg.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> done.run());
            in.requestFocus();
        });
        if (dlg.getWindow() != null) dlg.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
        dlg.show();
    }

    /** The Worker refused the kept PIN: forget it, so it is asked again. */
    private static void forgetPin(Activity a) {
        try { a.getSharedPreferences("upd", Activity.MODE_PRIVATE).edit().remove(DlPin.PREF).apply(); } catch (Exception e) { /* no storage */ }
    }

    private static void download(final Activity a, final String file, final String sha, final long code, final String pin) {
        busy = true;
        final boolean[] stop = {false};
        // 6.5.1: a progress window - percent, MB and the time left - with Cancel
        final android.widget.ProgressBar bar = new android.widget.ProgressBar(a, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(1000); bar.setIndeterminate(true);
        final android.widget.TextView info = new android.widget.TextView(a);
        info.setPadding(0, 16, 0, 0);
        android.widget.LinearLayout box = new android.widget.LinearLayout(a);
        box.setOrientation(android.widget.LinearLayout.VERTICAL);
        int pad = (int) (24 * a.getResources().getDisplayMetrics().density);
        box.setPadding(pad, pad / 2, pad, 0);
        box.addView(bar); box.addView(info);
        final AlertDialog dlg = new AlertDialog.Builder(a).setTitle(R.string.upd_loading).setView(box).setCancelable(false)
                .setNegativeButton(R.string.upd_no, (d, w) -> stop[0] = true).show();
        final long t0 = android.os.SystemClock.elapsedRealtime();
        new Thread(() -> {
            File out = null;
            try {
                File dir = new File(a.getCacheDir(), "update");
                dir.mkdirs();
                File[] old = dir.listFiles();
                if (old != null) for (File x : old) x.delete();
                out = new File(dir, "BN-Stream-update.apk");
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                // 11.14.x: from the helper Worker, with the download PIN (the APK is not on the site any more)
                HttpURLConnection c = (HttpURLConnection) new URL(DlPin.url(code)).openConnection();
                c.setConnectTimeout(15000); c.setReadTimeout(30000); c.setUseCaches(false);
                c.setRequestProperty(DlPin.HEADER, pin);
                final int rc = c.getResponseCode(), how = DlPin.outcome(rc);
                if (how == DlPin.ASK || how == DlPin.BUSY) {
                    c.disconnect();
                    out.delete();
                    UI.post(() -> {
                        busy = false; close(dlg);
                        if (a.isFinishing()) return;
                        if (how == DlPin.BUSY) { Toast.makeText(a, R.string.upd_pin_busy, Toast.LENGTH_LONG).show(); return; }
                        forgetPin(a);
                        withPin(a, true, p -> download(a, file, sha, code, p));
                    });
                    return;
                }
                if (how != DlPin.OK) throw new java.io.IOException("http " + rc);
                try (InputStream in = c.getInputStream(); OutputStream o = new FileOutputStream(out)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    long total = 0, len = c.getContentLengthLong(), shown = 0;
                    while ((n = in.read(buf)) > 0) {
                        if (stop[0]) throw new java.io.IOException("cancelled");
                        total += n;
                        if (total > 200L * 1024 * 1024) throw new java.io.IOException("too large");
                        md.update(buf, 0, n); o.write(buf, 0, n);
                        long now = android.os.SystemClock.elapsedRealtime();
                        if (now - shown >= 250) { shown = now; final long got = total; UI.post(() -> progress(bar, info, got, len, now - t0)); }
                    }
                } finally { c.disconnect(); }
                StringBuilder got = new StringBuilder();
                for (byte b : md.digest()) got.append(String.format(Locale.ROOT, "%02x", b));
                if (!got.toString().equals(sha)) throw new java.io.IOException("sha256 differs");
                final File ok = out;
                UI.post(() -> { busy = false; close(dlg); if (!a.isFinishing()) install(a, ok); });
            } catch (Exception e) {
                if (out != null) out.delete();
                UI.post(() -> { busy = false; close(dlg); if (!a.isFinishing() && !stop[0]) Toast.makeText(a, R.string.upd_failed, Toast.LENGTH_LONG).show(); });
            }
        }, "tn-update-download").start();
    }

    private static void close(AlertDialog d) { try { if (d.isShowing()) d.dismiss(); } catch (Exception e) { /* window gone */ } }

    /** "42%  ·  12.3 / 29.0 MB  ·  0:35" (the last part: time left at the speed so far). */
    private static void progress(android.widget.ProgressBar bar, android.widget.TextView info, long got, long len, long ms) {
        String mb = String.format(Locale.ROOT, "%.1f", got / 1048576.0);
        if (len <= 0) { info.setText(mb + " MB"); return; }
        bar.setIndeterminate(false);
        bar.setProgress((int) (got * 1000 / len));
        String t = "";
        if (ms > 1000 && got > 0) {
            long left = (long) ((len - got) * (ms / (double) got) / 1000);
            t = String.format(Locale.ROOT, "  \u00b7  %d:%02d", left / 60, left % 60);
        }
        info.setText(String.format(Locale.ROOT, "%d%%  \u00b7  %s / %.1f MB", got * 100 / len, mb, len / 1048576.0) + t);
    }

    private static void install(final Activity a, File apk) {
        if (Build.VERSION.SDK_INT >= 26 && !a.getPackageManager().canRequestPackageInstalls()) {
            pending = apk;
            keep(a, true);
            new AlertDialog.Builder(a).setTitle(R.string.upd_title).setMessage(R.string.upd_allow)
                    .setNegativeButton(R.string.upd_no, (d, w) -> { pending = null; keep(a, false); })
                    .setPositiveButton(R.string.ok, (d, w) -> {
                        try { a.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + a.getPackageName()))); }
                        catch (Exception e) {
                            // some TV / box images have no such screen: the general security settings, with the way there said
                            try { a.startActivity(new Intent(Settings.ACTION_SECURITY_SETTINGS)); Toast.makeText(a, R.string.upd_allow_tv, Toast.LENGTH_LONG).show(); }
                            catch (Exception e2) { pending = null; Toast.makeText(a, R.string.upd_failed, Toast.LENGTH_LONG).show(); }
                        }
                    }).show();
            return;
        }
        pending = null;
        keep(a, false);
        // 10.0.2: a PackageInstaller session (works on TV boxes and head units that have no handler for the VIEW intent
        // and tells the app how it ended); the system still asks the person. The old intent is the fallback.
        // The copy into the session (30-45 MB) runs off the UI thread: on a slow box it takes seconds (no ANR).
        if (installing) return;
        installing = true;
        new Thread(() -> {
            final boolean ok = session(a, apk);
            UI.post(() -> {
                installing = false;
                if (!ok && !a.isFinishing() && !view(a, apk)) Toast.makeText(a, R.string.upd_failed, Toast.LENGTH_LONG).show();
            });
        }, "tn-update-install").start();
    }

    private static volatile boolean installing;

    /** 11.10.0: "a checked update waits for the install permission" survives the end of the process (see resume). */
    private static void keep(Activity a, boolean on) {
        try { a.getSharedPreferences("upd", Activity.MODE_PRIVATE).edit().putBoolean("pending", on).apply(); } catch (Exception e) { /* no storage */ }
    }

    /** The system's own installer screen for the checked file (the way before 10.0.2, and the fallback). -> false: no such screen */
    static boolean view(android.content.Context c, File apk) {
        try {
            Uri u = FileProvider.getUriForFile(c, c.getPackageName() + ".files", apk);
            Intent in = new Intent(Intent.ACTION_VIEW).setDataAndType(u, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            c.startActivity(in);
            return true;
        } catch (Exception e) { return false; }
    }

    /** the downloaded and checked update, while it is still in the cache (InstallReceiver's fallback); null when gone */
    static File cached(android.content.Context c) {
        File f = new File(new File(c.getCacheDir(), "update"), "BN-Stream-update.apk");
        return f.isFile() && f.length() > 0 ? f : null;
    }

    private static boolean session(Activity a, File apk) {
        try {
            PackageInstaller pi = a.getPackageManager().getPackageInstaller();
            PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            sp.setAppPackageName(a.getPackageName());
            if (Build.VERSION.SDK_INT >= 31) sp.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);   // an update of this app by its own installer needs no extra tap where the system allows it
            int id = pi.createSession(sp);
            try (PackageInstaller.Session se = pi.openSession(id)) {
                try (InputStream in = new java.io.FileInputStream(apk); OutputStream o = se.openWrite("BN-Stream.apk", 0, apk.length())) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) o.write(buf, 0, n);
                    se.fsync(o);
                }
                Intent cb = new Intent(a, InstallReceiver.class).setAction(InstallReceiver.ACTION).setPackage(a.getPackageName());
                int fl = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);   // the system adds EXTRA_STATUS / EXTRA_INTENT
                se.commit(PendingIntent.getBroadcast(a, id, cb, fl).getIntentSender());
            } catch (Exception e) { try { pi.abandonSession(id); } catch (Exception x) { /* already gone */ } return false; }
            return true;
        } catch (Exception e) { return false; }
    }

    /** Back in the app after "allow installing apps": the checked file goes to the installer. */
    static void resume(Activity a) {
        // 11.10.0: Android 11 ends the app's process when "install unknown apps" is allowed for it: the checked file
        // waiting for that (only in memory) was forgotten and the update needed a second download. It is remembered.
        if (pending == null && a.getSharedPreferences("upd", Activity.MODE_PRIVATE).getBoolean("pending", false)) {
            File c = cached(a);
            android.content.pm.PackageInfo pi = null;
            try { pi = c == null ? null : a.getPackageManager().getPackageArchiveInfo(c.getPath(), 0); } catch (Exception e) { pi = null; }
            @SuppressWarnings("deprecation") long code = pi == null ? 0 : (Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode);
            if (code > BuildConfig.VERSION_CODE) pending = c; else keep(a, false);     // only a file that is still newer
        }
        final File p = pending;
        if (p == null || !p.isFile()) return;
        if (Build.VERSION.SDK_INT >= 26 && !a.getPackageManager().canRequestPackageInstalls()) return;
        install(a, p);
    }

    private static byte[] get(String url, int max) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(10000); c.setReadTimeout(10000); c.setUseCaches(false);
        c.setRequestProperty("Cache-Control", "no-cache");
        try (InputStream in = c.getInputStream()) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0 && out.size() < max) out.write(buf, 0, n);
            return out.toByteArray();
        } finally { c.disconnect(); }
    }
}
