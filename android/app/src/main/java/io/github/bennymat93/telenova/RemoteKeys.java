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

    /** A remote's D-pad-like key under the plain D-pad code the page knows; any other key unchanged. */
    static int normalize(int k) {
        switch (k) {
            case SYS_NAV_UP: return KeyEvent.KEYCODE_DPAD_UP;
            case SYS_NAV_DOWN: return KeyEvent.KEYCODE_DPAD_DOWN;
            case SYS_NAV_LEFT: return KeyEvent.KEYCODE_DPAD_LEFT;
            case SYS_NAV_RIGHT: return KeyEvent.KEYCODE_DPAD_RIGHT;
            case KeyEvent.KEYCODE_BUTTON_SELECT: case KeyEvent.KEYCODE_NUMPAD_ENTER: return KeyEvent.KEYCODE_DPAD_CENTER;
            default: return k;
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
