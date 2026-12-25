package io.github.bennymat93.telenova;

import android.view.KeyEvent;
import android.view.MotionEvent;

import java.util.ArrayList;
import java.util.List;

/**
 * 11.4.3: a PHYSICAL remote (IR / Bluetooth, real device id, scan codes) did nothing inside the app while a phone
 * remote app (keys injected after the IME stage, virtual device) worked. Pure key logic here (unit-tested), plus a
 * ring of the last 10 key / motion events for the "Remote diagnostics" screen in the app menu.
 */
final class RemoteKeys {
    private RemoteKeys() {}

    // API 25+ codes, as numbers so older compile targets / stubs do not matter
    static final int SYS_NAV_UP = 280, SYS_NAV_DOWN = 281, SYS_NAV_LEFT = 282, SYS_NAV_RIGHT = 283;
    // 23/12: API 23 codes, as numbers too: a car unit's knob / a remote's "navigate" keys, and the transport keys some
    // remotes and steering wheels send instead of fast forward / rewind
    static final int NAV_PREV = 260, NAV_NEXT = 261, NAV_IN = 262, NAV_OUT = 263;
    static final int SKIP_FWD = 272, SKIP_BACK = 273, STEP_FWD = 274, STEP_BACK = 275;

    /** A remote's D-pad-like key under the plain D-pad code the page knows; any other key unchanged. */
    static int normalize(int k) {
        switch (k) {
            case SYS_NAV_UP: return KeyEvent.KEYCODE_DPAD_UP;
            case SYS_NAV_DOWN: return KeyEvent.KEYCODE_DPAD_DOWN;
            case SYS_NAV_LEFT: return KeyEvent.KEYCODE_DPAD_LEFT;
            case SYS_NAV_RIGHT: return KeyEvent.KEYCODE_DPAD_RIGHT;
            // 23/12: a knob's "previous / next" turns like the rotary encoder (V10: clockwise = down), its press is OK
            case NAV_PREV: return KeyEvent.KEYCODE_DPAD_UP;
            case NAV_NEXT: return KeyEvent.KEYCODE_DPAD_DOWN;
            case NAV_IN: return KeyEvent.KEYCODE_DPAD_CENTER;
            case KeyEvent.KEYCODE_BUTTON_SELECT: case KeyEvent.KEYCODE_NUMPAD_ENTER: return KeyEvent.KEYCODE_DPAD_CENTER;
            default: return k;
        }
    }

    /** 23/12: a key that is a D-pad key for the page under another code (system navigation, a knob's navigate keys). */
    static boolean sysNav(int k) { return (k >= SYS_NAV_UP && k <= SYS_NAV_RIGHT) || (k >= NAV_PREV && k <= NAV_IN); }

    /** 23/12: the media key another transport key means, for every player: a remote's / steering wheel's skip or step
     *  forward / back = fast forward / rewind, a wired headset's single button = play / pause (the WebView never hands
     *  that button to the page: it went to another app's music while our player played). Any other key unchanged. */
    static int media(int k) {
        switch (k) {
            case SKIP_FWD: case STEP_FWD: return KeyEvent.KEYCODE_MEDIA_FAST_FORWARD;
            case SKIP_BACK: case STEP_BACK: return KeyEvent.KEYCODE_MEDIA_REWIND;
            case KeyEvent.KEYCODE_HEADSETHOOK: return KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE;
            default: return k;
        }
    }

    /** 23/12: the page's name (KeyboardEvent.key) of a game pad's player button: X / Y = play / pause, L1 / L2 = back,
     *  R1 / R2 = forward - what they do in the app's own player (V10), now for the page's player too. null = not one. */
    static String padMedia(int k) {
        switch (k) {
            case KeyEvent.KEYCODE_BUTTON_X: case KeyEvent.KEYCODE_BUTTON_Y: return "MediaPlayPause";
            case KeyEvent.KEYCODE_BUTTON_L1: case KeyEvent.KEYCODE_BUTTON_L2: return "MediaRewind";
            case KeyEvent.KEYCODE_BUTTON_R1: case KeyEvent.KEYCODE_BUTTON_R2: return "MediaFastForward";
            default: return null;
        }
    }

    /** 24/12: keys the PAGE answers under its own name (KeyboardEvent.key), sent to it by the app: Menu and a game pad's
     *  Start = "ContextMenu" (the focused item's menu, web/app.js menuKey; the app's own menu when the page has none there),
     *  Info = "Info" (the player's controls and details, web/player.js). null = not one. */
    static String pageKey(int k) {
        switch (k) {
            case KeyEvent.KEYCODE_MENU: case KeyEvent.KEYCODE_BUTTON_START: return "ContextMenu";
            case KeyEvent.KEYCODE_INFO: return "Info";
            default: return null;
        }
    }

    static boolean isArrow(int k) {
        return k == KeyEvent.KEYCODE_DPAD_UP || k == KeyEvent.KEYCODE_DPAD_DOWN || k == KeyEvent.KEYCODE_DPAD_LEFT || k == KeyEvent.KEYCODE_DPAD_RIGHT;
    }

    static boolean isOk(int k) { return k == KeyEvent.KEYCODE_DPAD_CENTER || k == KeyEvent.KEYCODE_ENTER; }

    /** A key from a real input device (not injected / virtual / the soft keyboard). */
    static boolean hardware(int deviceId, int flags) {
        // 23/12: device 0 is Android's "built-in keyboard", on cheap TV boxes the IR receiver of the remote: a real key too
        // (only -1, the virtual keyboard, is injected: adb, the phone remote, the system keyboard)
        return deviceId >= 0 && (flags & KeyEvent.FLAG_SOFT_KEYBOARD) == 0;
    }

    /**
     * Which keys go to the page before the system keyboard (IME) sees them. The IME stage is where a physical remote's
     * keys died (a focused text box keeps an IME connection; the IME ate arrows and, off a "TV" profile, OK); injected
     * phone-remote keys skip that stage, which is why they worked. Now: any key of a real device too.
     */
    static boolean pageFirst(int rawKey, boolean okFirst, boolean fromDpad, boolean imeShown, boolean hardware) {
        int k = normalize(rawKey);
        if (isOk(k)) return okFirst || (hardware && !imeShown);
        return isArrow(k) && (okFirst || fromDpad || hardware) && !imeShown;
    }

    /** A hat / D-pad axis (game pad, some remotes in "joystick" mode): the D-pad key it means, 0 for centre. */
    static int hatKey(float x, float y) {
        if (x <= -0.5f) return KeyEvent.KEYCODE_DPAD_LEFT;
        if (x >= 0.5f) return KeyEvent.KEYCODE_DPAD_RIGHT;
        if (y <= -0.5f) return KeyEvent.KEYCODE_DPAD_UP;
        if (y >= 0.5f) return KeyEvent.KEYCODE_DPAD_DOWN;
        return 0;
    }

    /**
     * 23/12: a game pad's left stick (AXIS_X / AXIS_Y) as a D-pad key, 0 for centre. It presses beyond 0.6 and lets go
     * under 0.35 (a dead zone and a gap: a stick that rests a little off centre, or wobbles at the edge, never presses or
     * repeats by itself); the stronger axis wins, and the key held now stays until its own axis lets go or the other
     * axis takes over. Before this the stick scrolled the page (the WebView's own joystick scrolling) and never moved
     * the focus. held = the key held now (0 = none).
     */
    static int stickKey(float x, float y, int held) {
        float ax = Math.abs(x), ay = Math.abs(y);
        if (held != 0) {
            boolean horiz = held == KeyEvent.KEYCODE_DPAD_LEFT || held == KeyEvent.KEYCODE_DPAD_RIGHT;
            float own = horiz ? x : y, other = horiz ? ay : ax;
            boolean neg = held == KeyEvent.KEYCODE_DPAD_LEFT || held == KeyEvent.KEYCODE_DPAD_UP;
            boolean still = neg ? own < -0.35f : own > 0.35f;
            if (still && !(other >= 0.6f && other > Math.abs(own))) return held;
        }
        if (ax < 0.6f && ay < 0.6f) return 0;
        if (ax >= ay) return x < 0 ? KeyEvent.KEYCODE_DPAD_LEFT : KeyEvent.KEYCODE_DPAD_RIGHT;
        return y < 0 ? KeyEvent.KEYCODE_DPAD_UP : KeyEvent.KEYCODE_DPAD_DOWN;
    }

    // ------------------------------------------------------------------ diagnostics ring
    private static final int MAX = 10;
    private static final List<String> LOG = new ArrayList<>();

    static synchronized void log(String line) {
        LOG.add(line);
        while (LOG.size() > MAX) LOG.remove(0);
    }

    static synchronized String dump() {
        if (LOG.isEmpty()) return "-";
        StringBuilder b = new StringBuilder();
        for (int i = LOG.size() - 1; i >= 0; i--) b.append(LOG.get(i)).append('\n');
        return b.toString();
    }

    static synchronized void clear() { LOG.clear(); }

    static String describe(KeyEvent e, String stage) {
        android.view.InputDevice d = e.getDevice();
        return stage + " key " + KeyEvent.keyCodeToString(e.getKeyCode()) + "(" + e.getKeyCode() + ")"
                + (e.getAction() == KeyEvent.ACTION_DOWN ? " down" : e.getAction() == KeyEvent.ACTION_UP ? " up" : " multi")
                + (e.getRepeatCount() > 0 ? " rep" + e.getRepeatCount() : "")
                + " scan=" + e.getScanCode() + " src=0x" + Integer.toHexString(e.getSource())
                + " dev=" + e.getDeviceId() + (d != null ? " '" + d.getName() + "'" : "")
                + " flags=0x" + Integer.toHexString(e.getFlags());
    }

    static String describe(MotionEvent ev) {
        android.view.InputDevice d = ev.getDevice();
        return "motion act=" + ev.getActionMasked() + " src=0x" + Integer.toHexString(ev.getSource())
                + " hat=" + ev.getAxisValue(MotionEvent.AXIS_HAT_X) + "," + ev.getAxisValue(MotionEvent.AXIS_HAT_Y)
                + " dev=" + ev.getDeviceId() + (d != null ? " '" + d.getName() + "'" : "");
    }
    /** 23/12: a D-pad arrow of a real input device goes to the WebView as a plain virtual-keyboard arrow. Chromium hands the
     *  arrows of a device that Android lists as a game pad (the Google TV remote and many Bluetooth remotes) to the page's
     *  Gamepad API instead of a keydown, once a page listened for game pads: only OK and Back still worked on such a box.
     *  With no device behind it the key is a key for every Chromium version. Everything else is passed on unchanged. */
    static KeyEvent unpad(KeyEvent e) {
        int k = e.getKeyCode();
        if (k < KeyEvent.KEYCODE_DPAD_UP || k > KeyEvent.KEYCODE_DPAD_RIGHT || e.getDeviceId() == android.view.KeyCharacterMap.VIRTUAL_KEYBOARD) return e;
        return new KeyEvent(e.getDownTime(), e.getEventTime(), e.getAction(), k, e.getRepeatCount(), e.getMetaState(),
                android.view.KeyCharacterMap.VIRTUAL_KEYBOARD, e.getScanCode(), e.getFlags(), android.view.InputDevice.SOURCE_DPAD);
    }

    /** 23/12: the code a key gets on the activity's last route (the official player's page, a full-screen view): a
     *  system-navigation arrow is an arrow and a remote's Select is OK there too, as in our page; numpad Enter stays (the
     *  service's page knows it as Enter). */
    static int forView(int k) { return k == KeyEvent.KEYCODE_NUMPAD_ENTER ? k : normalize(k); }

    /** 23/12: a key on the activity's last route: forView, then unpad. The official player's WebView and the full-screen
     *  view are no TnWebView: a service page that listens for game pads took a game-pad remote's arrows there as well. */
    static KeyEvent plain(KeyEvent e) {
        int k = e.getKeyCode(), n = forView(k);
        return unpad(n == k ? e : new KeyEvent(e.getDownTime(), e.getEventTime(), e.getAction(), n, e.getRepeatCount(), e.getMetaState(),
                e.getDeviceId(), e.getScanCode(), e.getFlags(), e.getSource()));
    }

    // ------------------------------------------------------------------ 11.4.4: the persistent journal (RemoteJournal)
    /** One key event into the short ring and the persistent journal: route = pageFirst / toIme / activity / ..., answer = the
     *  page's (or the activity's) return value, player = which player is open. Key codes only, never typed characters. */
    static void key(KeyEvent e, String stage, String route, Boolean answer, String player) {
        log(describe(e, stage) + " -> " + route + (answer == null ? "" : " =" + answer));
        // 22/12: a held arrow repeats 20-30 times a second, each a line in the file on the box's flash: the first repeat
        // and every 10th one are enough to show the hold
        int rep = e.getRepeatCount();
        if (rep > 1 && rep % 10 != 0) return;
        android.view.InputDevice d = e.getDevice();
        RemoteJournal.Key k = new RemoteJournal.Key();
        k.t = System.currentTimeMillis(); k.code = e.getKeyCode(); k.name = KeyEvent.keyCodeToString(e.getKeyCode());
        k.action = e.getAction(); k.repeat = e.getRepeatCount(); k.scan = e.getScanCode(); k.source = e.getSource(); k.flags = e.getFlags();
        k.dev = e.getDeviceId(); k.softKb = (e.getFlags() & KeyEvent.FLAG_SOFT_KEYBOARD) != 0; k.eventTime = e.getEventTime();
        if (d != null) { k.devName = d.getName(); k.vendor = d.getVendorId(); k.product = d.getProductId(); k.virtual = d.isVirtual(); }
        else k.virtual = e.getDeviceId() <= 0;
        k.stage = stage; k.route = route; k.answer = answer; k.player = player == null ? "" : player;
        RemoteJournal.get().key(k);
    }

    static void motion(MotionEvent ev, String route) {
        log(describe(ev) + " -> " + route);
        android.view.InputDevice d = ev.getDevice();
        RemoteJournal.get().motion(System.currentTimeMillis(), ev.getActionMasked(), ev.getSource(), ev.getAxisValue(MotionEvent.AXIS_HAT_X),
                ev.getAxisValue(MotionEvent.AXIS_HAT_Y), ev.getDeviceId(), d != null ? d.getName() : "", route);
    }
}
