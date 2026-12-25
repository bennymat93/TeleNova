package io.github.bennymat93.telenova;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.UiModeManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.FeatureInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.hardware.Sensor;
import android.hardware.SensorManager;
import android.hardware.input.InputManager;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Vibrator;
import android.util.DisplayMetrics;
import android.view.Display;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.Surface;

/**
 * V10: reads the real signals of this device into DeviceProfile.Signals (the classifier itself is pure Java).
 * Static facts (Build, features, packages, battery, sensors) are read once; the configuration, input devices and
 * insets again on every change.
 */
final class DeviceSignals {
    private static DeviceProfile.Signals base;

    static DeviceProfile.Signals read(Activity a, int insetT, int insetR, int insetB, int insetL) {
        DeviceProfile.Signals s = new DeviceProfile.Signals();
        DeviceProfile.Signals b = base == null ? (base = staticFacts(a)) : base;
        s.manufacturer = b.manufacturer; s.brand = b.brand; s.model = b.model; s.device = b.device; s.board = b.board;
        s.hardware = b.hardware; s.display = b.display; s.fingerprint = b.fingerprint; s.sdk = b.sdk;
        s.features = b.features; s.packages = b.packages; s.hingeSensor = b.hingeSensor; s.batteryPresent = b.batteryPresent;
        s.batteryAcFull = b.batteryAcFull; s.camera = b.camera; s.vibrator = b.vibrator; s.telephony = b.telephony;
        s.pipFeature = b.pipFeature; s.lowRam = b.lowRam;
        try {
            UiModeManager um = (UiModeManager) a.getSystemService(Context.UI_MODE_SERVICE);
            s.uiModeType = um == null ? DeviceProfile.UI_NORMAL : um.getCurrentModeType();
        } catch (Exception e) { s.uiModeType = DeviceProfile.UI_NORMAL; }
        s.dex = dex(a.getResources().getConfiguration());
        inputs(a, s);
        display(a, s);
        Configuration c = a.getResources().getConfiguration();
        s.wDp = c.screenWidthDp; s.hDp = c.screenHeightDp; s.swDp = c.smallestScreenWidthDp;
        if (Build.VERSION.SDK_INT >= 24) s.multiWindow = a.isInMultiWindowMode();
        float d = a.getResources().getDisplayMetrics().density;
        if (d > 0) { s.insetT = Math.round(insetT / d); s.insetR = Math.round(insetR / d); s.insetB = Math.round(insetB / d); s.insetL = Math.round(insetL / d); }
        return s;
    }

    private static DeviceProfile.Signals staticFacts(Context c) {
        DeviceProfile.Signals s = new DeviceProfile.Signals();
        s.manufacturer = str(Build.MANUFACTURER); s.brand = str(Build.BRAND); s.model = str(Build.MODEL); s.device = str(Build.DEVICE);
        s.board = str(Build.BOARD); s.hardware = str(Build.HARDWARE); s.display = str(Build.DISPLAY); s.fingerprint = str(Build.FINGERPRINT);
        s.sdk = Build.VERSION.SDK_INT;
        PackageManager pm = c.getPackageManager();
        try { for (FeatureInfo f : pm.getSystemAvailableFeatures()) if (f != null && f.name != null) s.features.add(f.name); }
        catch (Exception e) { /* none listed */ }
        String[] probe = new String[DeviceProfile.HEADUNIT_PACKAGES.length + 1];
        System.arraycopy(DeviceProfile.HEADUNIT_PACKAGES, 0, probe, 0, DeviceProfile.HEADUNIT_PACKAGES.length);
        probe[probe.length - 1] = DeviceProfile.GOOGLE_TV_LAUNCHER;
        for (String p : probe) {                 // visible through the <queries> list of the manifest (API 30+)
            try { pm.getPackageInfo(p, 0); s.packages.add(p); } catch (Exception e) { /* not installed */ }
        }
        s.camera = pm.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY);
        s.telephony = pm.hasSystemFeature(PackageManager.FEATURE_TELEPHONY);
        s.pipFeature = Build.VERSION.SDK_INT >= 26 && pm.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
        try { Vibrator v = (Vibrator) c.getSystemService(Context.VIBRATOR_SERVICE); s.vibrator = v != null && v.hasVibrator(); }
        catch (Exception e) { s.vibrator = false; }
        try {
            ActivityManager am = (ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE);
            s.lowRam = am != null && am.isLowRamDevice();
            if (am != null) { ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo(); am.getMemoryInfo(mi); s.ramMb = mi.totalMem >> 20; }
        }
        catch (Exception e) { s.lowRam = false; }
        if (Build.VERSION.SDK_INT >= 30) {
            try { SensorManager sm = (SensorManager) c.getSystemService(Context.SENSOR_SERVICE); s.hingeSensor = sm != null && sm.getDefaultSensor(Sensor.TYPE_HINGE_ANGLE) != null; }
            catch (Exception e) { s.hingeSensor = false; }
        }
        try {
            Intent bat = c.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            if (bat != null) {
                s.batteryPresent = bat.getBooleanExtra(BatteryManager.EXTRA_PRESENT, true);
                int lvl = bat.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), scale = bat.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
                int plug = bat.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0);
                // corroboration only (car-research rule 9): a box wired to 12 V that fakes a full battery on AC
                s.batteryAcFull = plug == BatteryManager.BATTERY_PLUGGED_AC && scale > 0 && lvl * 100 / scale >= 100;
            }
        } catch (Exception e) { /* unknown: a battery is assumed */ }
        return s;
    }

    private static void inputs(Context c, DeviceProfile.Signals s) {
        s.touchInput = s.dpadInput = s.rotaryInput = s.pointerInput = s.keyboardInput = s.gamepadInput = false;
        int touch = 0;
        boolean listed = false;
        try {
            InputManager im = (InputManager) c.getSystemService(Context.INPUT_SERVICE);
            int[] ids = im == null ? InputDevice.getDeviceIds() : im.getInputDeviceIds();
            for (int id : ids) {
                InputDevice d = InputDevice.getDevice(id);
                if (d == null) continue;
                int src = d.getSources();
                listed = true;
                if (has(src, InputDevice.SOURCE_TOUCHSCREEN)) { s.touchInput = true; if (!d.isVirtual()) touch++; }
                if (has(src, InputDevice.SOURCE_DPAD) && !d.isVirtual()) s.dpadInput = true;
                if (has(src, InputDevice.SOURCE_ROTARY_ENCODER)) s.rotaryInput = true;
                if (has(src, InputDevice.SOURCE_MOUSE) || has(src, InputDevice.SOURCE_TOUCHPAD)) s.pointerInput = true;
                if (has(src, InputDevice.SOURCE_GAMEPAD) || has(src, InputDevice.SOURCE_JOYSTICK)) s.gamepadInput = true;
                if (!d.isVirtual() && d.getKeyboardType() == InputDevice.KEYBOARD_TYPE_ALPHABETIC) s.keyboardInput = true;
                // a remote that reports itself only as a keyboard with arrow keys
                if (!d.isVirtual() && has(src, InputDevice.SOURCE_KEYBOARD)) {
                    boolean[] k = d.hasKeys(KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_CENTER);
                    if (k.length == 2 && k[0] && k[1]) s.dpadInput = true;
                }
            }
        } catch (Exception e) { /* nothing known */ }
        s.touchDevices = listed ? touch : -1;
        Configuration cf = c.getResources().getConfiguration();
        if (cf.touchscreen == Configuration.TOUCHSCREEN_FINGER && !s.touchInput && s.features.contains(DeviceProfile.F_TOUCH)) s.touchInput = true;
        if (cf.navigation == Configuration.NAVIGATION_DPAD) s.dpadInput = true;
    }

    private static boolean has(int sources, int src) { return (sources & src) == src; }

    @SuppressWarnings("deprecation")
    private static void display(Activity a, DeviceProfile.Signals s) {
        try {
            Display d = Build.VERSION.SDK_INT >= 30 ? a.getDisplay() : a.getWindowManager().getDefaultDisplay();
            DisplayMetrics m = new DisplayMetrics();
            d.getRealMetrics(m);
            int rot = d.getRotation();
            boolean turned = rot == Surface.ROTATION_90 || rot == Surface.ROTATION_270;
            s.naturalW = turned ? m.heightPixels : m.widthPixels;
            s.naturalH = turned ? m.widthPixels : m.heightPixels;
            s.densityDpi = m.densityDpi;
            s.xdpi = turned ? m.ydpi : m.xdpi;
            s.ydpi = turned ? m.xdpi : m.ydpi;
        } catch (Exception e) { /* defaults */ }
    }

    /** Samsung DeX: Configuration.semDesktopModeEnabled == SEM_DESKTOP_MODE_ENABLED (car-research.md S17). */
    private static boolean dex(Configuration c) {
        try {
            Class<?> k = c.getClass();
            int on = k.getField("SEM_DESKTOP_MODE_ENABLED").getInt(k);
            return k.getField("semDesktopModeEnabled").getInt(c) == on;
        } catch (Throwable t) { return false; }
    }

    private static String str(String v) { return v == null ? "" : v; }
}
