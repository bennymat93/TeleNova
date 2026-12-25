package io.github.bennymat93.telenova;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * V10: which device the app runs on, from real signals (DeviceSignals.java collects them). PURE Java, no android.*
 * import, so the JVM unit test (src/test/.../DeviceProfileTest.java) runs every fixture of
 * android/research/car-research.md section 7 without a device. Rules = that report's section 8.
 *
 * Classes (field "cls"):  phone | tablet | foldable | androidtv | googletv | firetv | tvbox | car_headunit | car_box |
 *                         automotive | desktop | unknown
 * Web type (field "type", the shape android/research/web-device.md section 8 proposes for web/device.js):
 *                         phone | tablet | foldable | tv | car_headunit | car_box | automotive_os | desktop | unknown
 * Layout geometry is never taken from Build strings or xdpi: those only decide the class (input model, policies).
 */
final class DeviceProfile {

    // ------------------------------------------------------------------ inputs
    /** Everything the classifier looks at. Plain values; DeviceSignals fills them on the device, tests by hand. */
    static final class Signals {
        // Build
        String manufacturer = "", brand = "", model = "", device = "", board = "", hardware = "", display = "", fingerprint = "";
        int sdk = 34;
        // UiModeManager.getCurrentModeType(): Configuration.UI_MODE_TYPE_*
        int uiModeType = UI_NORMAL;
        // PackageManager features (names exactly as Android spells them, e.g. "android.software.leanback")
        Set<String> features = new HashSet<>();
        // installed packages among DeviceSignals.PROBE_PACKAGES (needs the <queries> entries of the manifest)
        Set<String> packages = new HashSet<>();
        boolean dex;                       // Samsung DeX (Configuration.semDesktopModeEnabled, by reflection)
        boolean hingeSensor;               // Sensor.TYPE_HINGE_ANGLE present (API 30+)
        // input devices really attached now (InputManager), not declared features
        boolean touchInput, dpadInput, rotaryInput, pointerInput, keyboardInput, gamepadInput;
        // 11.4.0: real touch-screen input devices counted (-1 = not known: touchInput decides). touchInput may also be
        // true from Configuration.TOUCHSCREEN_FINGER + the declared feature, which many TV boxes report falsely.
        int touchDevices = -1;
        // battery: BatteryManager.EXTRA_PRESENT; "acFull" = plugged into AC and at 100% (car boxes wired to 12 V)
        boolean batteryPresent = true, batteryAcFull;
        boolean camera = true, vibrator = true, telephony;
        // display: natural (rotation 0) size in physical pixels, densityDpi, xdpi / ydpi
        int naturalW = 1080, naturalH = 2400, densityDpi = 420;
        float xdpi, ydpi;
        // current configuration (dp) and the window's current insets (dp): system bars + cut-out (+ IME)
        int wDp, hDp, swDp;
        int insetT, insetR, insetB, insetL;
        boolean pipFeature = true, lowRam, multiWindow;
        // 24/12: the device's total RAM in MiB (ActivityManager.MemoryInfo.totalMem; 0 = unknown). web/fit.js reads ramMb /
        // lowRam: a "full depth" TV preset (Google TV, KM6) turns lite on only at 2 GB or less; MainActivity pre-rasters off-screen
        // tiles only from 3 GB (fullDepthMemory)
        long ramMb;
    }

    static final int UI_NORMAL = 1, UI_DESK = 2, UI_CAR = 3, UI_TELEVISION = 4, UI_APPLIANCE = 5, UI_WATCH = 6, UI_VR = 7;

    static final String F_LEANBACK = "android.software.leanback", F_LEANBACK_ONLY = "android.software.leanback_only",
            F_AUTOMOTIVE = "android.hardware.type.automotive", F_PC = "android.hardware.type.pc", F_ARC = "org.chromium.arc",
            F_ARC_DEVICE = "org.chromium.arc.device_management", F_FIRE_TV = "amazon.hardware.fire_tv",
            F_HINGE = "android.hardware.sensor.hinge_angle", F_TOUCH = "android.hardware.touchscreen",
            F_FAKETOUCH = "android.hardware.faketouch", F_GOOGLE_TV = "com.google.android.tv.installed";

    /** Head-unit vendor system packages (car-research.md rule 5) + the Google TV launcher. */
    static final String[] HEADUNIT_PACKAGES = {"com.syu.canbus", "com.syu.radio", "com.syu.ms", "com.android.launcher66",
            "android.microntek.service", "com.microntek.radio", "com.microntek.controlsettings", "com.ts.MainUI"};
    static final String GOOGLE_TV_LAUNCHER = "com.google.android.apps.tv.launcherx";

    private static final Pattern HEADUNIT_BUILD = Pattern.compile(
            "^(ums512|ums9620|sp9863a|uis78|px5|px6|px30|rk3326_mid|evb35|auto\\d{4}|t8$|sun8iw17)", Pattern.CASE_INSENSITIVE);
    private static final Pattern BOX_NAME = Pattern.compile("(ai ?box|carplay|picasou|ottocast|aibox|applepie|heyincar|carlinkit|play2video)",
            Pattern.CASE_INSENSITIVE);
    private static final Set<String> SOC_MODELS = new HashSet<>(java.util.Arrays.asList("QCM6125", "SM6225", "SM6115", "SM6350", "QCS6490", "SM6125"));
    /** Qualcomm reference-board codenames shipped unchanged on AI boxes; phones with the same SoC rename them. */
    private static final Set<String> SOC_CODENAMES = new HashSet<>(java.util.Arrays.asList("trinket", "bengal", "lito", "holi", "kona", "khaje"));
    private static final Set<String> FOLD_DEVICES = new HashSet<>(java.util.Arrays.asList("felix", "comet", "tangorpro_fold",
            "sc-55d", "sc-55e", "sc-56f", "sc-54d", "sc-54e", "sc-55f"));
    private static final Pattern FOLD_MODEL = Pattern.compile("^(SM-F9\\d\\d|SM-F7\\d\\d|SC-5[456][DEF])", Pattern.CASE_INSENSITIVE);
    private static final Pattern TV_SOC = Pattern.compile("(amlogic|rockchip|rk3\\d\\d\\d|rk30|rk3\\d|allwinner|sun\\d|realtek|rtd\\d|hisilicon|mstar|mt5\\d\\d\\d)",
            Pattern.CASE_INSENSITIVE);

    // ------------------------------------------------------------------ result
    String cls = "unknown", type = "unknown", tvFamily = "";
    double confidence;
    String input = "touch";                         // primary model: touch | dpad | rotary | pointer | mixed
    final List<String> inputs = new ArrayList<>();
    final List<String> reasons = new ArrayList<>();
    String form = "normal";                          // strip | wide | normal | tall
    boolean folded;                                  // a foldable in its narrow (phone) posture
    /** 10.0.2 (androidx.window FoldingFeature, set by the activity): "" = no fold feature, else flat | half (half-open, tabletop /
     *  book) ; hinge = the fold's rectangle in dp {l, t, r, b} or null; vertical = the fold runs top to bottom (book posture). */
    String posture = "";
    int[] hinge;
    boolean hingeVertical;

    /** the fold reported by the window manager; state is "flat" | "half" | "" (none), the rectangle in dp. */
    DeviceProfile withFold(String state, int[] rectDp, boolean vertical) {
        posture = "flat".equals(state) || "half".equals(state) ? state : "";
        hinge = posture.isEmpty() || rectDp == null || rectDp.length != 4 ? null : rectDp.clone();
        hingeVertical = hinge != null && vertical;
        return this;
    }
    int carScore;
    Signals s;

    private DeviceProfile() {}

    static DeviceProfile classify(Signals s) {
        DeviceProfile p = new DeviceProfile();
        p.s = s;
        p.decide();
        p.inputModel();
        p.form = formOf(s.wDp > 0 ? s.wDp : dp(s.naturalW, s.densityDpi), s.hDp > 0 ? s.hDp : dp(s.naturalH, s.densityDpi));
        return p;
    }

    private boolean f(String name) { return s.features.contains(name); }

    private void set(String c, double conf, String why) { cls = c; confidence = conf; reasons.add(why); type = typeOf(c); }

    static String typeOf(String cls) {
        switch (cls) {
            case "androidtv": case "googletv": case "firetv": case "tvbox": return "tv";
            case "automotive": return "automotive_os";
            default: return cls;
        }
    }

    private void decide() {
        String all = (s.manufacturer + " " + s.brand + " " + s.model + " " + s.device + " " + s.board + " " + s.hardware).toLowerCase(Locale.ROOT);
        // 1. Android Automotive OS
        if (f(F_AUTOMOTIVE)) { set("automotive", 1.0, "feature:automotive"); return; }
        // 2. TV: Fire TV, then leanback / television mode (Google TV = the Google TV launcher or its feature)
        boolean amazon = "amazon".equalsIgnoreCase(s.manufacturer) && s.model.toUpperCase(Locale.ROOT).startsWith("AFT");
        if (f(F_FIRE_TV) || (amazon && (f(F_LEANBACK) || s.uiModeType == UI_TELEVISION))) {
            tvFamily = "fire"; set("firetv", 1.0, f(F_FIRE_TV) ? "feature:fire_tv" : "model:AFT"); return;
        }
        if (f(F_LEANBACK) || f(F_LEANBACK_ONLY) || s.uiModeType == UI_TELEVISION) {
            boolean gtv = s.packages.contains(GOOGLE_TV_LAUNCHER) || f(F_GOOGLE_TV);
            tvFamily = gtv ? "google" : "android";
            set(gtv ? "googletv" : "androidtv", 1.0, f(F_LEANBACK) ? "feature:leanback" : "uimode:television");
            return;
        }
        // 3-4. desktop: ChromeOS (ARC), PC, Samsung DeX, desk mode
        if (f(F_ARC) || f(F_ARC_DEVICE) || f(F_PC)) { set("desktop", 1.0, f(F_PC) ? "feature:pc" : "feature:arc"); return; }
        if (s.dex) { set("desktop", 0.9, "dex"); return; }
        if (s.uiModeType == UI_DESK && !s.touchInput) { set("desktop", 0.7, "uimode:desk"); return; }

        // 5-10. cars without Android Automotive: a score
        int score = 0, corro = 0;
        boolean box = false, unit = false;
        for (String pkg : HEADUNIT_PACKAGES) if (s.packages.contains(pkg)) { score += 60; unit = true; reasons.add("pkg:" + pkg); break; }
        String brand = s.brand.toUpperCase(Locale.ROOT), model = s.model.toUpperCase(Locale.ROOT);
        if ((brand.equals("CARLINKIT") && model.startsWith("TBOX"))) { score += 60; box = true; reasons.add("pair:carlinkit"); }
        else if ((brand.equals("TEYES") && model.equals("CC4PRO")) || (brand.equals("ATOTO") && model.equals("X10"))) { score += 60; unit = true; reasons.add("pair:" + brand.toLowerCase(Locale.ROOT)); }
        if (HEADUNIT_BUILD.matcher(s.model).find() || HEADUNIT_BUILD.matcher(s.device).find() || HEADUNIT_BUILD.matcher(s.board).find()
                || HEADUNIT_BUILD.matcher(s.hardware).find() || s.display.contains("eng.hct") || s.fingerprint.contains("eng.hct")) {
            score += 40; unit = true; reasons.add("build:headunit");
        }
        if (SOC_MODELS.contains(model) || BOX_NAME.matcher(all).find()) { score += 40; box = true; reasons.add("name:box"); }
        else if (SOC_CODENAMES.contains(s.device.toLowerCase(Locale.ROOT)) && !s.batteryPresent) { score += 40; box = true; reasons.add("codename:soc"); }
        if (s.uiModeType == UI_CAR) { score += 30; unit = true; reasons.add("uimode:car"); }
        // 9. corroboration (never enough alone)
        int nw = Math.max(s.naturalW, s.naturalH), nh = Math.min(s.naturalW, s.naturalH);
        boolean landscape = s.naturalW > s.naturalH;
        double aspect = nh > 0 ? (double) nw / nh : 1;
        if (!s.batteryPresent || s.batteryAcFull) corro += 15;
        if (landscape && aspect >= 1.6 && nh <= 1200) corro += 10;
        if (s.densityDpi <= 240 && nw >= 1024) corro += 10;
        if (s.xdpi <= 0 || Math.abs(s.xdpi - s.densityDpi) < 1) corro += 5;
        if (!s.camera) corro += 5;
        if (!s.vibrator) corro += 5;
        // a touch screen, no battery, landscape and very wide: a car screen (ultra-wide head units with no vendor marks)
        if (s.touchInput && !s.batteryPresent && landscape && aspect >= 2.0 && score == 0) { score += 45; unit = true; reasons.add("shape:ultrawide"); }
        carScore = score + corro;
        if (score > 0 && (score + corro >= 60) && (score >= 60 || corro >= 15)) {
            String c = box && !unit ? "car_box" : unit && !box ? "car_headunit" : (s.hardware.toLowerCase(Locale.ROOT).contains("qcom") ? "car_box" : "car_headunit");
            if (box && unit && s.packages.isEmpty() && (brand.equals("CARLINKIT"))) c = "car_box";
            set(c, Math.min(1.0, (score + corro) / 100.0), "car-score:" + (score + corro));
            return;
        }
        // 11. foldable
        if (s.hingeSensor || f(F_HINGE) || FOLD_DEVICES.contains(s.device.toLowerCase(Locale.ROOT)) || FOLD_MODEL.matcher(s.model).find()) {
            folded = s.swDp > 0 && s.swDp < 600;
            set("foldable", 0.9, s.hingeSensor || f(F_HINGE) ? "sensor:hinge" : "model:fold");
            return;
        }
        // a TV box on tablet AOSP: no touch input, no battery, landscape, a remote or a TV SoC (car-research fixture 45)
        if (!s.touchInput && !s.batteryPresent && landscape && nw >= 1280 && (s.dpadInput || TV_SOC.matcher(all).find())) {
            tvFamily = "generic"; set("tvbox", 0.7, "shape:tvbox"); return;
        }
        // 11.4.0: a TV box on tablet firmware that claims a touch screen and / or a battery (fake): a remote / D-pad,
        // no real touch device, a landscape screen of TV size, no phone radio -> TV shell, not the tablet one
        boolean realTouch = s.touchDevices >= 0 ? s.touchDevices > 0 : s.touchInput;
        if (!realTouch && s.dpadInput && landscape && nw >= 1280 && !s.telephony
                && (!s.batteryPresent || s.batteryAcFull || TV_SOC.matcher(all).find() || !s.camera)) {
            tvFamily = "generic"; set("tvbox", 0.7, "shape:tvbox-remote"); return;
        }
        // 12. phone / tablet by smallest width; a fixed wide screen with no battery and no touch stays unknown
        int sw = s.swDp > 0 ? s.swDp : dp(nh, s.densityDpi);
        if (!s.touchInput && !s.batteryPresent && !f(F_TOUCH)) { set("unknown", 0.3, "no-touch-no-battery"); return; }
        if (sw < 600 && landscape && aspect >= 2.0 && !s.batteryPresent) { set("unknown", 0.3, "fixed_screen"); return; }
        set(sw >= 600 ? "tablet" : "phone", 0.8, "sw:" + sw);
    }

    private void inputModel() {
        if (s.touchInput) inputs.add("touch");
        if (s.dpadInput) inputs.add("dpad");
        if (s.rotaryInput) inputs.add("rotary");
        if (s.pointerInput) inputs.add("pointer");
        if (s.keyboardInput) inputs.add("keyboard");
        if (s.gamepadInput) inputs.add("gamepad");
        boolean tv = "tv".equals(type);
        if (tv) input = s.touchInput ? "mixed" : "dpad";
        else if ("desktop".equals(type)) input = "pointer";
        else if (s.touchInput) input = (s.dpadInput || s.rotaryInput) && isCar() ? "mixed" : "touch";
        else if (s.rotaryInput) input = "rotary";
        else if (s.dpadInput || s.gamepadInput) input = "dpad";
        else if (s.pointerInput) input = "pointer";
        else input = "touch";
    }

    // ------------------------------------------------------------------ per-class window behaviour (all pure)
    boolean isTv() { return "tv".equals(type); }

    /** 22/12: this device was a TV before (the activity keeps that in its preferences): a box that looks like a tablet
     *  or an unknown device at this start (its remote not awake yet) stays a TV. A touch screen ends it. */
    DeviceProfile stickyTv() {
        if (isTv() || s == null || s.touchInput || f(F_TOUCH) || !("unknown".equals(type) || "tablet".equals(type) || "desktop".equals(type))) return this;
        tvFamily = "generic";
        set("tvbox", 0.6, "sticky:tv-before");
        inputs.clear();
        inputModel();
        return this;
    }
    /** a device a person holds or sits at (system dialogs are fine there): not a TV, not a car unit / box */
    boolean handheldOrDesk() { return "phone".equals(cls) || "tablet".equals(cls) || "foldable".equals(cls) || "desktop".equals(cls); }
    boolean isCar() { return type.startsWith("car") || "automotive_os".equals(type); }

    /** D-pad / remote first: focus must always sit inside the page, a focus ring is drawn by the page. */
    boolean dpadFirst() { return "dpad".equals(input) || "rotary".equals(input) || (isTv() && !"touch".equals(input)); }

    /** The user agent says "Android TV" (the page picks its TV shell) - only for real TV-type devices. */
    boolean tvUserAgent() { return isTv(); }

    static final int ORIENT_KEEP = 0, ORIENT_LANDSCAPE = 1, ORIENT_USER = 2;

    /** Full-screen video: phones (and a folded foldable) turn sideways, a portrait video stays upright; everything
     *  else keeps the screen as it is (TVs, cars with fixed panels, tablets / desktop windows / unfolded foldables). */
    int fullscreenOrientation(int vidW, int vidH) {
        boolean phoneLike = "phone".equals(cls) || ("foldable".equals(cls) && folded);
        if (!phoneLike) return ORIENT_KEEP;
        return vidW > 0 && vidH > vidW ? ORIENT_USER : ORIENT_LANDSCAPE;
    }

    /** Picture in picture on Home: phones, tablets, foldables, desktop windows - never TV or car, and only when the
     *  device has the feature and is not low on memory. */
    boolean pipAllowed() {
        if (!s.pipFeature || s.lowRam || s.sdk < 26) return false;
        return "phone".equals(cls) || "tablet".equals(cls) || "foldable".equals(cls) || "desktop".equals(cls);
    }

    /** Hide the system bars during playback: not on head units / Android Automotive (their OEM bars are the only way
     *  out on units without hardware keys); a desktop window keeps its caption. */
    boolean immersivePlayback() {
        return !("car_headunit".equals(cls) || "automotive".equals(cls) || "desktop".equals(cls));
    }

    /** TV overscan-safe margin the PAGE should keep content out of (dp): 5% left/right and about 5% top/bottom of a
     *  960x540 screen (Android TV guideline 48 / 27 dp), scaled to the real size. Backgrounds still fill the screen. */
    int[] overscanDp() {
        if (!isTv()) return new int[]{0, 0, 0, 0};
        int w = s.wDp > 0 ? s.wDp : 960, h = s.hDp > 0 ? s.hDp : 540;
        int x = Math.round(w * 0.05f), y = Math.round(h * 0.05f);
        return new int[]{y, x, y, x};
    }

    /** One factor for the page's sizes so that nothing is clipped or out of proportion: TV keeps a 16:9 proportion of
     *  the width, a car strip (1280x480, 1920x720) shrinks toward its height, phones / tablets stay 1. */
    double uiScale() {
        int w = s.wDp, h = s.hDp;
        if (w <= 0 || h <= 0) return 1;
        if (isTv()) return round2(Math.max(0.6, Math.min(1, h / (w * 9.0 / 16))));
        if ("strip".equals(form) || (isCar() && h < 560)) return round2(Math.max(0.7, Math.min(1, h / 560.0)));
        return 1;
    }

    /** Minimum touch target the page should keep (dp): 48 for car screens (gloves, bumps), 44 for touch, 0 without touch. */
    int touchMinDp() {
        if (isCar() && s.touchInput) return 48;
        return s.touchInput ? 44 : 0;
    }

    static String formOf(int wDp, int hDp) {
        if (wDp <= 0 || hDp <= 0) return "normal";
        double r = (double) Math.max(wDp, hDp) / Math.min(wDp, hDp);
        boolean land = wDp >= hDp;
        if (land && (r >= 2.2 || hDp < 480)) return "strip";
        if (land && r >= 1.9) return "wide";
        if (!land && r >= 1.9) return "tall";
        return "normal";
    }

    static int dp(int px, int dpi) { return dpi > 0 ? Math.round(px * 160f / dpi) : px; }

    private static double round2(double v) { return Math.round(v * 100) / 100.0; }

    /** Screen diagonal in inches: from xdpi / ydpi when they look real, otherwise from densityDpi. */
    double inches() {
        float xd = s.xdpi > 20 ? s.xdpi : s.densityDpi, yd = s.ydpi > 20 ? s.ydpi : s.densityDpi;
        if (xd <= 0 || yd <= 0) return 0;
        double w = s.naturalW / (double) xd, h = s.naturalH / (double) yd;
        return Math.round(Math.sqrt(w * w + h * h) * 10) / 10.0;
    }

    // ------------------------------------------------------------------ JSON for the page (no org.json: pure)
    /** TeleNovaNative.device: {v:1, type, cls, tv, confidence, input, inputs, form, folded, scale, touchMin,
     *  screen:{wDp,hDp,swDp,density,dpi,pxW,pxH,inches,ratio}, safe:{t,r,b,l}, insets:{t,r,b,l},
     *  policy:{orientation, pip, immersive, dpad}, reasons, build:{manufacturer,brand,model,device,hardware,sdk}} */
    String toJson() {
        StringBuilder b = new StringBuilder(512);
        int w = s.wDp > 0 ? s.wDp : dp(s.naturalW, s.densityDpi), h = s.hDp > 0 ? s.hDp : dp(s.naturalH, s.densityDpi);
        int[] o = overscanDp();
        b.append("{\"v\":1,\"type\":").append(q(type)).append(",\"cls\":").append(q(cls)).append(",\"tv\":").append(q(tvFamily))
                .append(",\"confidence\":").append(round2(confidence)).append(",\"input\":").append(q(input)).append(",\"inputs\":").append(arr(inputs))
                .append(",\"form\":").append(q(form)).append(",\"folded\":").append(folded)
                .append(",\"scale\":").append(uiScale()).append(",\"touchMin\":").append(touchMinDp())
                .append(",\"screen\":{\"wDp\":").append(w).append(",\"hDp\":").append(h).append(",\"swDp\":").append(s.swDp > 0 ? s.swDp : Math.min(w, h))
                .append(",\"density\":").append(round2(s.densityDpi / 160.0)).append(",\"dpi\":").append(s.densityDpi)
                .append(",\"pxW\":").append(s.naturalW).append(",\"pxH\":").append(s.naturalH).append(",\"inches\":").append(inches())
                .append(",\"ratio\":").append(round2((double) Math.max(w, h) / Math.max(1, Math.min(w, h)))).append('}')
                .append(",\"safe\":{\"t\":").append(o[0]).append(",\"r\":").append(o[1]).append(",\"b\":").append(o[2]).append(",\"l\":").append(o[3]).append('}')
                .append(",\"insets\":{\"t\":").append(s.insetT).append(",\"r\":").append(s.insetR).append(",\"b\":").append(s.insetB).append(",\"l\":").append(s.insetL).append('}')
                .append(",\"policy\":{\"orientation\":").append(q("phone".equals(cls) || ("foldable".equals(cls) && folded) ? "landscape-on-play" : "keep"))
                .append(",\"pip\":").append(pipAllowed()).append(",\"immersive\":").append(immersivePlayback()).append(",\"dpad\":").append(dpadFirst()).append('}')
                .append(",\"posture\":{\"state\":").append(q(posture)).append(",\"hinge\":")
                .append(hinge == null ? "null" : "{\"l\":" + hinge[0] + ",\"t\":" + hinge[1] + ",\"r\":" + hinge[2] + ",\"b\":" + hinge[3] + ",\"vertical\":" + hingeVertical + "}").append('}')
                .append(",\"ramMb\":").append(Math.max(0, s.ramMb)).append(",\"lowRam\":").append(s.lowRam)
                .append(",\"reasons\":").append(arr(reasons))
                .append(",\"build\":{\"manufacturer\":").append(q(s.manufacturer)).append(",\"brand\":").append(q(s.brand)).append(",\"model\":").append(q(s.model))
                .append(",\"device\":").append(q(s.device)).append(",\"hardware\":").append(q(s.hardware)).append(",\"sdk\":").append(s.sdk).append("}}");
        return b.toString();
    }

    /** 24/12: Android's total RAM of a 3 GB device is ~2.8 GiB, of a 2 GB one ~1.8-1.9 (web/fit.js LOW_MB 2560): above it, and
     *  not a low-RAM device, there is memory for the WebView's off-screen tiles (smooth focus moves / scrolling on TV). */
    static final long FULL_MB = 2560;
    static boolean fullDepthMemory(long ramMb, boolean lowRam) { return !lowRam && ramMb > FULL_MB; }
    boolean fullDepth() { return fullDepthMemory(s.ramMb, s.lowRam); }

    private static String arr(List<String> l) {
        StringBuilder b = new StringBuilder("[");
        for (int i = 0; i < l.size(); i++) { if (i > 0) b.append(','); b.append(q(l.get(i))); }
        return b.append(']').toString();
    }

    static String q(String v) {
        if (v == null) return "\"\"";
        StringBuilder b = new StringBuilder(v.length() + 2).append('"');
        for (int i = 0; i < v.length() && i < 200; i++) {
            char c = v.charAt(i);
            if (c == '"' || c == '\\') b.append('\\').append(c);
            else if (c < 0x20 || c == 0x2028 || c == 0x2029 || c == '<' || c == '>') b.append(String.format(Locale.ROOT, "\\u%04x", (int) c));
            else b.append(c);
        }
        return b.append('"').toString();
    }

    List<String> reasonsView() { return Collections.unmodifiableList(reasons); }
}
