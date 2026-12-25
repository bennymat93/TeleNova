package io.github.bennymat93.telenova;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.json.JSONObject;
import org.junit.Test;

import java.util.ArrayList;
import java.util.List;

/**
 * Device classes from android/research/car-research.md section 7 (fixtures 1-56, sourced values marked there) plus a
 * few extra traps. Columns: label | expected cls | manufacturer | brand | model | device | hardware | sdk | WxH (natural
 * px) | dpi | xdpi | uiMode | features | battery (true/false/acfull) | touch input | packages | extra inputs.
 * Features: T touchscreen, FT faketouch, TEL telephony, GPS, LB leanback, AUTO automotive, PC, ARC, FTV fire_tv,
 * HINGE hinge sensor, DEX Samsung DeX on, NOCAM no camera.
 */
public class DeviceProfileTest {
    static final String[] FIXTURES = {
        "Carlinkit TBOX|car_box|CARLINKIT|CARLINKIT|TBOX|TBOX|qcom|33|1920x720|240|240|NORMAL|T,GPS,TEL|false|true||",
        "Carlinkit Tbox Plus SoC-named|car_box|QUALCOMM|qti|QCM6125|trinket|qcom|33|1280x720|160|160|NORMAL|T,GPS,TEL|false|true||",
        "Carlinkit Tbox UHD|car_box|CARLINKIT|CARLINKIT|TBOX|TBOX|qcom|33|1920x1080|240|240|NORMAL|T,GPS|false|true||",
        "Carlinkit on 1280x480|car_box|CARLINKIT|CARLINKIT|TBOX|TBOX|qcom|33|1280x480|160|160|NORMAL|T,GPS,TEL|false|true||",
        "Ottocast PICASOU 2|car_box|Ottocast|Ottocast|PICASOU 2|bengal|qcom|29|1280x720|160|160|NORMAL|T,GPS,TEL|false|true||",
        "Ottocast P3|car_box|Ottocast|Ottocast|P3|bengal|qcom|32|1920x720|240|240|NORMAL|T,GPS,TEL|false|true||",
        "Ottocast Play2Video Pro|car_box|Ottocast|Ottocast|Play2Video Pro|generic|qcom|31|1280x720|160|160|NORMAL|T|false|true||",
        "MMB box|car_box|MMB|MMB|MMB|trinket|qcom|33|1920x720|200|200|NORMAL|T,GPS,TEL|false|true||",
        "Heyincar box|car_box|Heyincar|Heyincar|AI Box|bengal|qcom|33|1280x720|160|160|NORMAL|T,GPS|false|true||",
        "ApplePie Rocket Plus|car_box|Exploter|ApplePie|ApplePie|lito|qcom|33|1920x720|240|240|NORMAL|T,GPS,TEL|false|true||",
        "Generic SM6225 800x480|car_box|QUALCOMM|qti|SM6225|bengal|qcom|33|800x480|160|160|NORMAL|T,GPS|false|true||",
        "Box fake battery AC 100%|car_box|QUALCOMM|qti|QCM6125|trinket|qcom|33|1920x720|160|160|NORMAL|T,GPS,TEL|acfull|true||",
        "FYT UIS7862|car_headunit|sprd|sprd|ums512_1h10_Natv|ums512_1h10|ums512_1h10|29|1280x720|160|160|NORMAL|T,GPS,TEL|false|true|com.syu.canbus,com.syu.radio,com.android.launcher66|",
        "FYT 2K|car_headunit|sprd|sprd|ums512_1h10_Natv|ums512_1h10|ums512_1h10|29|2000x1200|240|240|NORMAL|T,GPS,TEL|false|true|com.syu.canbus,com.android.launcher66|",
        "FYT UIS7870|car_headunit|sprd|sprd|ums9620_2h10_car|ums9620_2h10|ums9620_2h10|33|2000x1200|240|240|NORMAL|T,GPS,TEL|false|true|com.syu.canbus,com.syu.ms|",
        "FYT UIS8581A|car_headunit|sprd|sprd|sp9863a_1h10|sp9863a_1h10|sp9863a_1h10|29|1280x720|160|160|NORMAL|T,GPS|false|true|com.syu.ms|",
        "FYT ultrawide|car_headunit|sprd|sprd|ums512_1h10_Natv|ums512_1h10|ums512_1h10|29|1920x720|160|160|NORMAL|T,GPS,TEL|false|true|com.syu.canbus|",
        "FYT Tesla-style portrait|car_headunit|sprd|sprd|ums512_1h10_Natv|ums512_1h10|ums512_1h10|29|1200x1920|240|240|NORMAL|T,GPS|false|true|com.syu.canbus|",
        "TEYES CC4PRO|car_headunit|TEYES|TEYES|CC4PRO|CC4PRO|unknown|33|2000x1200|240|240|NORMAL|T,GPS,TEL|false|true|com.syu.ms|",
        "TEYES CC3|car_headunit|sprd|sprd|ums512_1h10_Natv|ums512_1h10|ums512_1h10|29|1280x720|160|160|NORMAL|T,GPS,TEL|false|true|com.syu.ms|",
        "MTCE PX5 A8|car_headunit|rockchip|rockchip|px5|px5|rk30board|26|1024x600|160|160|NORMAL|T,GPS|false|true|android.microntek.service,com.microntek.radio|",
        "MTCE PX5 A10|car_headunit|rockchip|rockchip|px5|px5|rk30board|29|1280x720|160|160|NORMAL|T,GPS|false|true|android.microntek.service|",
        "MTCD PX5 800x480|car_headunit|rockchip|rockchip|px5|px5|rk30board|26|800x480|160|160|NORMAL|T,GPS|false|true|com.microntek.radio|",
        "PX6 rk3399|car_headunit|rockchip|rockchip|px6|px6|rk30board|29|1920x1080|240|240|NORMAL|T,GPS|false|true|android.microntek.service|",
        "PX30|car_headunit|rockchip|rockchip|px30|rk3326_mid|rk30board|29|1024x600|160|160|NORMAL|T,GPS|false|true|android.microntek.service|",
        "MTK alps unit|car_headunit|alps|alps|evb3561sv_w_65_m0|evb3561sv_w_65_m0|mt3561|27|1024x600|160|160|NORMAL|T,GPS|false|true||",
        "MTK auto8678|car_headunit|alps|alps|auto8678p1_64_bsp_wifi|auto8678p1_64_bsp_wifi|mt8678|34|1920x1080|240|240|NORMAL|T,GPS|false|true||",
        "Topway TS10|car_headunit|sprd|sprd|ums512_1h10_Natv|ums512_1h10|ums512_1h10|29|1280x720|160|160|NORMAL|T,GPS,TEL|false|true|com.ts.MainUI|",
        "Topway Allwinner T8|car_headunit|Allwinner|Allwinner|QUAD-CORE T8|t8|sun8iw17p1|27|1024x600|160|160|NORMAL|T,GPS|false|true|com.ts.MainUI|",
        "ATOTO X10|car_headunit|ATOTO|ATOTO|X10|Multifunctional_Tablet|unknown|33|1280x720|160|160|NORMAL|T,GPS|false|true||",
        "Ainavi 12.3 ultrawide|car_headunit|unknown|unknown|unknown|unknown|unknown|32|2400x900|240|240|NORMAL|T,GPS|false|true||",
        "Honda Display Audio|car_headunit|Honda|Honda|MY15ADA|koelsch|unknown|19|800x480|160|160|CAR|T,GPS|false|true||",
        "Polestar 2|automotive|Polestar|Polestar|Polestar|ihu_abl_car|unknown|29|1152x1536|160|160|CAR|AUTO,T,GPS|false|true||",
        "Volvo XC40|automotive|Volvo|Volvo|Volvo|ihu_abl_car|unknown|29|1152x1536|160|160|CAR|AUTO,T,GPS|false|true||",
        "Volvo EX30|automotive|Volvo|Volvo|EX30|habanero|unknown|33|1080x1920|160|160|CAR|AUTO,T,GPS|false|true||rotary",
        "GM Info 3.7|automotive|General Motors|General Motors|gminfo37|gminfo37|unknown|29|1920x1080|160|160|CAR|AUTO,T,GPS|false|true||",
        "Renault OpenR Link|automotive|Renault|Renault|AIVI2 FULL|aivi2_full|unknown|29|1250x1562|160|160|CAR|AUTO,T,GPS|false|true||",
        "AAOS emulator|automotive|Google|Google|Car on x86_64 emulator|emulator_car64_x86_64|ranchu|33|1024x768|160|160|CAR|AUTO,T|false|true||",
        "Rivian R1|automotive|Rivian|Rivian|Rivian|xmm_revc_r1|unknown|31|1920x1200|160|160|CAR|AUTO,T,GPS|false|true||",
        "Chromecast with Google TV|googletv|Google|Google|Chromecast|sabrina|amlogic|31|1920x1080|320|320|TELEVISION|LB|false|false|com.google.android.apps.tv.launcherx|dpad",
        "Google TV Streamer|googletv|Google|Google|Google TV Streamer|kirkwood|unknown|34|1920x1080|320|320|TELEVISION|LB|false|false|com.google.android.apps.tv.launcherx|dpad",
        "Fire TV Stick 4K Max|firetv|Amazon|Amazon|AFTKA|kara|mt8696|28|1920x1080|320|320|TELEVISION|FTV,LB|false|false||dpad",
        "Fire TV Stick 3rd Gen|firetv|Amazon|Amazon|AFTSSS|sheldon|mt8695|28|1920x1080|320|320|TELEVISION|FTV|false|false||dpad",
        "Sony Bravia|androidtv|Sony|Sony|BRAVIA 4K GB|BRAVIA_ATV2|unknown|28|1920x1080|320|320|TELEVISION|LB|false|false||dpad",
        "Generic AOSP TV box (trap)|tvbox|Amlogic|Amlogic|X96 Max|generic|amlogic|28|1920x1080|240|240|NORMAL|T,FT|false|false||dpad",
        "Pixel Fold|foldable|Google|google|Pixel Fold|felix|felix|34|2208x1840|420|380|NORMAL|T,TEL,GPS,HINGE|true|true||",
        "Pixel 9 Pro Fold|foldable|Google|google|Pixel 9 Pro Fold|comet|comet|35|2152x2076|390|373|NORMAL|T,TEL,GPS,HINGE|true|true||",
        "Galaxy Z Fold6 docomo|foldable|samsung|samsung|SC-55E|SC-55E|qcom|34|2160x1856|420|374|NORMAL|T,TEL,GPS,HINGE|true|true||",
        "Pixel Tablet|tablet|Google|google|Pixel Tablet|tangorpro|tangorpro|34|2560x1600|320|276|NORMAL|T,GPS|true|true||",
        "Winnovo TS10 tablet (trap)|tablet|Winnovo|Winnovo|TS10|TS10|mt8168|33|1280x800|160|160|NORMAL|T|true|true||",
        "Audi rear-seat tablet (trap)|tablet|Audi AG|Audi AG|Audi tablet|sdis1|unknown|23|1920x1200|240|240|NORMAL|T|true|true||",
        "PAX A960 terminal (trap)|phone|PAX|PAX (CN)|A960|UIS8581E_A14|unknown|34|720x1440|320|320|NORMAL|T,TEL|true|true||",
        "Chromebook ARC|desktop|Google|google|generic Chromebook|generic|unknown|33|1920x1080|160|160|NORMAL|ARC,PC,T|true|true||pointer,keyboard",
        "Samsung S24 in DeX|desktop|samsung|samsung|SM-S921B|e1s|unknown|34|1920x1080|160|160|DESK|T,TEL,DEX|true|true||pointer",
        "Generic phone|phone|Google|google|Pixel 8|shiba|shiba|34|1080x2400|420|428|NORMAL|T,TEL,GPS|true|true||",
        "Unknown no touch no leanback no battery|unknown|unknown|unknown|unknown|unknown|unknown|30|1920x1080|160|0|NORMAL||false|false||",
        // extra traps (values typical, not sourced)
        "Phone in a car dock (car mode)|phone|samsung|samsung|SM-S921B|e1s|qcom|34|1080x2340|420|425|CAR|T,TEL,GPS|acfull|true||",
        "Nvidia Shield|androidtv|NVIDIA|NVIDIA|SHIELD Android TV|darcy|darcy|30|1920x1080|320|320|TELEVISION|LB|false|false||dpad,gamepad",
        "Galaxy Tab S9 in DeX|desktop|samsung|samsung|SM-X710|gts9wifi|qcom|34|2560x1600|320|274|NORMAL|T,DEX|true|true||keyboard,pointer",
        "Galaxy Z Flip6 by model|foldable|samsung|samsung|SM-F741B|b6q|qcom|34|1080x2640|420|425|NORMAL|T,TEL|true|true||",
        "Bigger phone 1440p|phone|samsung|samsung|SM-S928B|e3q|qcom|34|1440x3120|600|500|NORMAL|T,TEL,GPS|true|true||",
        "Kiosk tablet without battery|tablet|rockchip|rockchip|rk3568_r|rk3568_r|rk30board|30|1920x1200|240|240|NORMAL|T|false|true||",
        "Generic ultrawide touch screen, no battery|car_headunit|QUALCOMM|qti|Generic|generic|qcom|33|1920x720|240|240|NORMAL|T|false|true||",
        "11.4: TV box claiming touch + battery, remote|tvbox|Amlogic|Amlogic|X96 Max|x96max|amlogic|28|1920x1080|240|240|NORMAL|T,FT|true|true||dpad,notouchdev",
    };

    static DeviceProfile.Signals parse(String line, String[] col) {
        DeviceProfile.Signals s = new DeviceProfile.Signals();
        s.manufacturer = col[2]; s.brand = col[3]; s.model = col[4]; s.device = col[5]; s.hardware = col[6]; s.board = col[5];
        s.sdk = Integer.parseInt(col[7]);
        String[] wh = col[8].split("x");
        s.naturalW = Integer.parseInt(wh[0]); s.naturalH = Integer.parseInt(wh[1]);
        s.densityDpi = Integer.parseInt(col[9]);
        s.xdpi = s.ydpi = Float.parseFloat(col[10]);
        switch (col[11]) {
            case "CAR": s.uiModeType = DeviceProfile.UI_CAR; break;
            case "TELEVISION": s.uiModeType = DeviceProfile.UI_TELEVISION; break;
            case "DESK": s.uiModeType = DeviceProfile.UI_DESK; break;
            default: s.uiModeType = DeviceProfile.UI_NORMAL;
        }
        for (String f : col[12].split(",")) {
            switch (f.trim()) {
                case "T": s.features.add(DeviceProfile.F_TOUCH); break;
                case "FT": s.features.add(DeviceProfile.F_FAKETOUCH); break;
                case "TEL": s.telephony = true; break;
                case "LB": s.features.add(DeviceProfile.F_LEANBACK); break;
                case "AUTO": s.features.add(DeviceProfile.F_AUTOMOTIVE); break;
                case "PC": s.features.add(DeviceProfile.F_PC); break;
                case "ARC": s.features.add(DeviceProfile.F_ARC); break;
                case "FTV": s.features.add(DeviceProfile.F_FIRE_TV); break;
                case "HINGE": s.features.add(DeviceProfile.F_HINGE); s.hingeSensor = true; break;
                case "DEX": s.dex = true; break;
                case "NOCAM": s.camera = false; break;
                default: break;
            }
        }
        s.batteryPresent = !"false".equals(col[13]);
        s.batteryAcFull = "acfull".equals(col[13]);
        s.touchInput = Boolean.parseBoolean(col[14]);
        if (col.length > 15) for (String p : col[15].split(",")) if (!p.isEmpty()) s.packages.add(p);
        if (col.length > 16) for (String i : col[16].split(",")) {
            if (i.equals("dpad")) s.dpadInput = true;
            if (i.equals("rotary")) s.rotaryInput = true;
            if (i.equals("pointer")) s.pointerInput = true;
            if (i.equals("keyboard")) s.keyboardInput = true;
            if (i.equals("gamepad")) s.gamepadInput = true;
            if (i.equals("notouchdev")) s.touchDevices = 0;
        }
        // the configuration as the app sees it in its natural orientation (no bars)
        s.wDp = DeviceProfile.dp(s.naturalW, s.densityDpi);
        s.hDp = DeviceProfile.dp(s.naturalH, s.densityDpi);
        s.swDp = Math.min(s.wDp, s.hDp);
        return s;
    }

    static String[] cols(String line) { return line.split("\\|", -1); }

    @Test public void everyFixtureGetsItsClass() {
        assertTrue("at least 40 fixtures", FIXTURES.length >= 40);
        List<String> wrong = new ArrayList<>();
        for (String line : FIXTURES) {
            String[] c = cols(line);
            DeviceProfile p = DeviceProfile.classify(parse(line, c));
            if (!c[1].equals(p.cls)) wrong.add(c[0] + ": expected " + c[1] + ", got " + p.cls + " " + p.reasonsView() + " score " + p.carScore);
        }
        assertTrue(String.join("\n", wrong), wrong.isEmpty());
    }

    @Test public void webTypeAndJsonForEveryFixture() throws Exception {
        for (String line : FIXTURES) {
            String[] c = cols(line);
            DeviceProfile p = DeviceProfile.classify(parse(line, c));
            JSONObject j = new JSONObject(p.toJson());                  // valid JSON, the fields web/device.js reads
            assertEquals(1, j.getInt("v"));
            assertEquals(DeviceProfile.typeOf(c[1]), j.getString("type"));
            assertEquals(c[1], j.getString("cls"));
            assertTrue(j.getJSONObject("screen").getInt("wDp") > 0);
            assertTrue(j.getDouble("scale") > 0 && j.getDouble("scale") <= 1);
            assertTrue(j.has("safe") && j.has("insets") && j.has("policy") && j.has("inputs"));
            assertTrue(j.getDouble("confidence") > 0 && j.getDouble("confidence") <= 1);
        }
    }

    private static DeviceProfile byLabel(String label) {
        for (String line : FIXTURES) if (line.startsWith(label + "|")) return DeviceProfile.classify(parse(line, cols(line)));
        throw new AssertionError("no fixture " + label);
    }

    // 22/12: a box that was a TV before stays one while its remote sleeps at a start; a touch device never becomes one
    @Test public void stickyTv() {
        DeviceProfile box = byLabel("Unknown no touch no leanback no battery").stickyTv();
        assertTrue(box.isTv());
        assertEquals("dpad", box.input);
        assertFalse(byLabel("Generic phone").stickyTv().isTv());
        assertFalse(byLabel("Kiosk tablet without battery").stickyTv().isTv());
        assertTrue(byLabel("Generic AOSP TV box (trap)").stickyTv().isTv());
    }

    @Test public void tvFamiliesAndInput() {
        assertEquals("fire", byLabel("Fire TV Stick 3rd Gen").tvFamily);
        assertEquals("google", byLabel("Chromecast with Google TV").tvFamily);
        assertEquals("android", byLabel("Sony Bravia").tvFamily);
        assertEquals("generic", byLabel("Generic AOSP TV box (trap)").tvFamily);
        DeviceProfile tv = byLabel("Sony Bravia");
        assertEquals("dpad", tv.input);
        assertTrue(tv.dpadFirst());
        assertTrue(tv.tvUserAgent());
        assertFalse(byLabel("Carlinkit TBOX").tvUserAgent());     // a car screen with touch never gets the TV shell
        assertEquals("touch", byLabel("Generic phone").input);
        assertEquals("mixed", byLabel("Volvo EX30").input);
        assertEquals("pointer", byLabel("Chromebook ARC").input);
    }

    @Test public void orientationPolicy() {
        DeviceProfile phone = byLabel("Generic phone");
        assertEquals(DeviceProfile.ORIENT_LANDSCAPE, phone.fullscreenOrientation(1920, 1080));
        assertEquals(DeviceProfile.ORIENT_USER, phone.fullscreenOrientation(1080, 1920));     // a portrait video stays upright
        assertEquals(DeviceProfile.ORIENT_LANDSCAPE, phone.fullscreenOrientation(0, 0));
        for (String l : new String[]{"Pixel Tablet", "Sony Bravia", "FYT Tesla-style portrait", "Carlinkit TBOX", "Volvo EX30", "Chromebook ARC", "Pixel Fold"})
            assertEquals(l, DeviceProfile.ORIENT_KEEP, byLabel(l).fullscreenOrientation(1920, 1080));
        // a folded foldable behaves as a phone
        String fold = null;
        for (String line : FIXTURES) if (line.startsWith("Galaxy Z Flip6")) fold = line;
        DeviceProfile.Signals s = parse(fold, cols(fold));
        DeviceProfile p = DeviceProfile.classify(s);
        assertTrue(p.folded);
        assertEquals(DeviceProfile.ORIENT_LANDSCAPE, p.fullscreenOrientation(1920, 1080));
    }

    @Test public void pipAndImmersivePolicy() {
        assertTrue(byLabel("Generic phone").pipAllowed());
        assertTrue(byLabel("Pixel Tablet").pipAllowed());
        assertFalse(byLabel("Sony Bravia").pipAllowed());
        assertFalse(byLabel("Carlinkit TBOX").pipAllowed());
        assertFalse(byLabel("Polestar 2").pipAllowed());
        assertFalse(byLabel("Honda Display Audio").pipAllowed());     // sdk 19 and a car
        assertTrue(byLabel("Generic phone").immersivePlayback());
        assertTrue(byLabel("Sony Bravia").immersivePlayback());
        assertTrue(byLabel("Carlinkit TBOX").immersivePlayback());
        assertFalse(byLabel("FYT UIS7862").immersivePlayback());
        assertFalse(byLabel("Polestar 2").immersivePlayback());
        assertFalse(byLabel("Chromebook ARC").immersivePlayback());
        DeviceProfile.Signals s = parse(FIXTURES[54], cols(FIXTURES[54]));
        s.pipFeature = false;
        assertFalse(DeviceProfile.classify(s).pipAllowed());
        s.pipFeature = true; s.lowRam = true;
        assertFalse(DeviceProfile.classify(s).pipAllowed());
    }

    @Test public void scaleFormAndSafeArea() {
        assertEquals("strip", DeviceProfile.formOf(1280, 480));
        assertEquals("strip", DeviceProfile.formOf(1920, 720));
        assertEquals("wide", DeviceProfile.formOf(1280, 600));       // 1024x600 head unit at 160 dpi: 1.71 = normal
        assertEquals("normal", DeviceProfile.formOf(1024, 600));
        assertEquals("normal", DeviceProfile.formOf(960, 540));
        assertEquals("tall", DeviceProfile.formOf(411, 914));
        assertEquals(1.0, byLabel("Generic phone").uiScale(), 0.001);
        assertEquals(1.0, byLabel("Sony Bravia").uiScale(), 0.001);   // 960x540 is 16:9
        double strip = byLabel("Carlinkit on 1280x480").uiScale();
        assertTrue("strip shrinks: " + strip, strip < 1 && strip >= 0.7);
        int[] o = byLabel("Sony Bravia").overscanDp();
        assertEquals(27, o[0]); assertEquals(48, o[1]);              // Android TV guideline at 960x540
        assertEquals(0, byLabel("Generic phone").overscanDp()[1]);
        assertEquals(48, byLabel("FYT UIS7862").touchMinDp());
        assertEquals(0, byLabel("Sony Bravia").touchMinDp());
    }

    @Test public void jsonEscapesBuildStrings() throws Exception {
        DeviceProfile.Signals s = parse(FIXTURES[54], cols(FIXTURES[54]));
        s.model = "x\"</script><b>\\\n";
        JSONObject j = new JSONObject(DeviceProfile.classify(s).toJson());
        assertEquals(s.model, j.getJSONObject("build").getString("model"));
        assertFalse(DeviceProfile.classify(s).toJson().contains("</script>"));
    }

    // 24/12: web/fit.js reads ramMb / lowRam (a full-depth TV preset turns lite on at 2 GB or less)
    @Test public void jsonCarriesMemory() throws Exception {
        DeviceProfile.Signals s = parse(FIXTURES[54], cols(FIXTURES[54]));
        s.ramMb = 3800; s.lowRam = false;
        JSONObject j = new JSONObject(DeviceProfile.classify(s).toJson());
        assertEquals(3800, j.getLong("ramMb"));
        assertFalse(j.getBoolean("lowRam"));
        assertTrue(DeviceProfile.fullDepthMemory(2850, false));     // a 3 GB box
        assertFalse(DeviceProfile.fullDepthMemory(1900, false));    // a 2 GB box
        assertFalse(DeviceProfile.fullDepthMemory(8000, true));     // Android's low-RAM flag wins
        assertFalse(DeviceProfile.fullDepthMemory(0, false));       // unknown
    }

    @Test public void heartRateParse() throws Exception {
        // flags 0x16: uint8 HR, contact supported + detected, RR present; HR 61, RR 1024/1024 s = 1000 ms
        JSONObject j = new JSONObject(HrParse.json(new byte[]{0x16, 61, 0x00, 0x04}, -1));
        assertEquals(61, j.getInt("hr"));
        assertTrue(j.getBoolean("contact"));
        assertEquals(1000, j.getJSONArray("rr").getInt(0));
        assertTrue(j.isNull("battery"));
        // uint16 HR, contact not supported, energy field skipped, battery 80
        j = new JSONObject(HrParse.json(new byte[]{0x09, (byte) 0x2c, 0x01, 0x10, 0x00}, 80));
        assertEquals(300, j.getInt("hr"));
        assertTrue(j.isNull("contact"));
        assertEquals(80, j.getInt("battery"));
        assertEquals(null, HrParse.json(new byte[]{0x01}, -1));      // too short: no sample
    }

    /** 10.0.2: the fold of a foldable goes into the profile (androidx.window result set by the activity) */
    @Test public void postureOfAFoldable() throws Exception {
        DeviceProfile.Signals s = parse(FIXTURES[54], cols(FIXTURES[54]));
        DeviceProfile p = DeviceProfile.classify(s);
        JSONObject j = new JSONObject(p.toJson());
        assertEquals("", j.getJSONObject("posture").getString("state"));
        assertTrue(j.getJSONObject("posture").isNull("hinge"));
        j = new JSONObject(p.withFold("half", new int[]{400, 0, 412, 800}, true).toJson());
        assertEquals("half", j.getJSONObject("posture").getString("state"));
        assertEquals(400, j.getJSONObject("posture").getJSONObject("hinge").getInt("l"));
        assertTrue(j.getJSONObject("posture").getJSONObject("hinge").getBoolean("vertical"));
        j = new JSONObject(p.withFold("weird", new int[]{1, 2, 3, 4}, true).toJson());
        assertEquals("", j.getJSONObject("posture").getString("state"));
        assertTrue(j.getJSONObject("posture").isNull("hinge"));
        j = new JSONObject(p.withFold("flat", new int[]{1, 2}, false).toJson());          // a rectangle that is not 4 numbers is dropped
        assertTrue(j.getJSONObject("posture").isNull("hinge"));
    }
}
