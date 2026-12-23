package io.github.bennymat93.telenova;

/**
 * 11.14.x: the APK is no longer a public file on the site. It is handed out by the helper Worker
 * (worker/index.js, /dl/apk) after the owner's PIN: the updater sends the PIN in the X-TN-Pin header and the
 * versionCode that apk/version.json named (?v=), so the file it gets is the one whose SHA-256 it checks.
 * Pure (no Android classes): JVM unit-tested in DlPinTest.
 */
final class DlPin {
    static final String URL = "https://telenova-helper.hmi-analyzer.workers.dev/dl/apk";
    static final String HEADER = "X-TN-Pin";
    static final String PREF = "dlpin";             // in the "upd" SharedPreferences (app-private storage)

    static final int OK = 0, ASK = 1, BUSY = 2, FAIL = 3;

    private DlPin() {}

    /** What was typed, digits only (a remote's number keys, an on-screen keyboard), at most 12. */
    static String clean(CharSequence typed) {
        StringBuilder b = new StringBuilder();
        if (typed != null) for (int i = 0; i < typed.length() && b.length() < 12; i++) {
            char c = typed.charAt(i);
            if (c >= '0' && c <= '9') b.append(c);
        }
        return b.toString();
    }

    /** A PIN the Worker can accept: 4-12 digits. */
    static boolean valid(String pin) {
        return pin != null && pin.matches("[0-9]{4,12}");
    }

    /** The download address for the version that apk/version.json named. */
    static String url(long versionCode) {
        return versionCode > 0 ? URL + "?v=" + versionCode : URL;
    }

    /** The Worker's answer: 200 the file; 401 / 403 a wrong (or changed) PIN - ask again; 429 too many wrong PINs. */
    static int outcome(int http) {
        if (http == 200) return OK;
        if (http == 401 || http == 403) return ASK;
        if (http == 429) return BUSY;
        return FAIL;
    }
}
