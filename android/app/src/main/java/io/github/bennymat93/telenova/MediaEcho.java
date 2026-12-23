package io.github.bennymat93.telenova;

/**
 * 23/12: the media keys that went into a WebView (our page, a service's official player), so that the app's media
 * session (MediaKeys) knows its own echo. The WebView hands a media key the page did not use to the system's media
 * session (AudioManager.dispatchMediaKeyEvent): while the app's session is active that is the app again, and the same
 * key would go round for ever (a page with no player: play / pause toggled on and on). The echo is the same event: same
 * key, action, down time and event time. Pure (unit-tested); every call on the UI thread.
 */
final class MediaEcho {
    private static final int MAX = 16;
    private static final long KEEP_MS = 5000;     // a key the page did not use comes back within milliseconds

    private final int[] code = new int[MAX], action = new int[MAX];
    private final long[] down = new long[MAX], time = new long[MAX], at = new long[MAX];
    private int next;

    /** A media key on its way into a WebView. now = SystemClock.uptimeMillis(). */
    void sent(int keyCode, int act, long downTime, long eventTime, long now) {
        int i = next;
        next = (next + 1) % MAX;
        code[i] = keyCode; action[i] = act; down[i] = downTime; time[i] = eventTime; at[i] = now;
    }

    /** True (and forgotten) when this key is one that went into a WebView a moment ago: the page did not use it. */
    boolean echo(int keyCode, int act, long downTime, long eventTime, long now) {
        for (int i = 0; i < MAX; i++) {
            if (at[i] == 0 || now - at[i] > KEEP_MS) continue;
            if (code[i] == keyCode && action[i] == act && down[i] == downTime && time[i] == eventTime) { at[i] = 0; return true; }
        }
        return false;
    }
}
