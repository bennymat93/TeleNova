RESEARCH REPORT: Android car / TV / desktop device identification (read-only, no files changed)

**Headline:** real `getprop` dumps for AI boxes and most head units could not be retrieved, so only a minority of fixture values are sourced. Geekbench and XDA returned HTTP 403 and DeviceAtlas hides its values behind a login. Ottocast, MMB, Heyincar, ApplePie, Binize, Carluex, EKIY and JoyeAuto have no sourced Build string at all. The detector must therefore be signal-based, with a remote-updatable string table and a manual override.

## 0. Verified in repo
- `C:\My Projects\novaTV Addon\android\app\src\main\java\io\github\bennymat93\telenova\MainActivity.java:140-141` is the only device classification today: `tv = getPackageManager().hasSystemFeature(PackageManager.FEATURE_LEANBACK) || (um != null && um.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION);`
- `MainActivity.java:329` passes it to the web app through the user agent: `s.setUserAgentString(s.getUserAgentString() + (tv ? " Android TV" : "") + " TeleNovaApp/" + BuildConfig.VERSION_NAME + " BNStream/" + ...)`.
- `OfficialPlayer.java:131` rewrites the user agent (strips `; wv)` and `Version/x.y`).
- A grep of `android/**/*.java` and `*.xml` found no use of `Build.MODEL`/`MANUFACTURER`, `densityDpi`, `smallestScreenWidthDp` or `addJavascriptInterface`.

## 1. Sources and how far each was verified
| Tag | Source | Status |
|---|---|---|
| S1 | Google Play supported-devices list, https://storage.googleapis.com/play_public/supported_devices.csv (columns: Retail Branding, Marketing Name, Device, Model) | Read directly |
| S2 | Geekbench listings, e.g. https://browser.geekbench.com/v5/cpu/10954650 and https://browser.geekbench.com/v5/compute/3518950 | Search snippet only (pages 403) |
| S3 | DeviceAtlas https://deviceatlas.com/device-data/devices/unknown/qcm6125/69653143 and https://deviceatlas.com/device-data/devices/unknown/ums512-1h10-natv/74191811 | Model name read; all other fields login-restricted |
| S4 | PX5 owner page https://sites.google.com/site/fr3db3rt/home/categories/android/px5-android-car-radio | Read directly |
| S5 | PX5 MTCE reverse-engineering gist https://gist.github.com/alufers/d0ca1679cfc63d5d571743b054eb17d5 | Read directly |
| S6 | XDA Hal9k thread https://forum.xda-developers.com/t/rom-px5-px6-px30-q-10-hal9k-mod-v5-for-mtcx-hctx-head-units-with-android-10-9-8-6.4314163/post-85424361 | Snippet only (403) |
| S7 | XDA post https://forum.xda-developers.com/t/no-mcu-information-showing-up-in-settings.4061297/post-84820347 | Snippet only |
| S8 | open-headunit wiki https://github.com/andreknieriem/open-headunit/wiki/Supported-Hardware | Read (restated, not verbatim). DPI column is the Android Auto projection DPI users chose, not `ro.sf.lcd_density` |
| S9 | FYT Launcher Mod https://github.onedrive11.workers.dev/vasyl91/FYT-Launcher-Mod | Read directly |
| S10 | FytHWOneKey https://www.github.com/hvdwolf/FytHWOneKey | Snippet only |
| S11 | Geekbench https://browser.geekbench.com/v6/cpu/8318236 | Snippet only; device type unknown |
| S12 | Android TV hardware https://developer.android.com/training/tv/get-started/hardware | Read directly |
| S13 | AAOS overview https://developer.android.com/training/cars/platforms/automotive-os | Read directly |
| S14 | Car display compat https://source.android.com/docs/automotive/app_compat/car_display_compat | Read directly |
| S15 | CarUxRestrictions https://developer.android.com/reference/android/car/drivingstate/CarUxRestrictions | Read directly |
| S16 | Amazon https://developer.amazon.com/docs/device-specs/identify-fire-tv-devices.html and https://developer.amazon.com/docs/device-specs/device-specifications-fire-tv-streaming-media-player.html | First read directly; second snippet only |
| S17 | Samsung DeX https://developer.samsung.com/samsung-dex/modify-optimizing | Read directly |
| S18 | ChromeOS https://developer.android.com/games/playgames/pg-chromeos and https://developer.android.com/topic/arc/manifest | Snippet only |
| S19 | Carlinkit retail pages https://carlinkitcarplay.com/products/tbox-plus, https://manuals.plus/asin/B0CNN8S1BQ, https://www.carplaylife.com/video/carlinkit-tbox-uhd-660-carplay-ai-box-adapter-with-hdmi-review/ | Snippet only |
| S20 | Topway TS10 manual https://manuals.plus/ae/1005010021091289 and XDA NavRadio thread title https://forum.xda-developers.com/t/dev-new-navradio-app-for-topway-based-units-t3-and-t8allwinner-ts9-intel-ts10-uis7862-and-ts18-uis8151.4024701/post-81319815 | Snippet only |
| S21 | AAOS emulator profiles https://developer.android.com/training/cars/testing/emulator | Snippet only |
| S22 | AI-box DPI article https://www.carplaylife.com/?p=44505 | Snippet only |

In S1, Device = `Build.DEVICE` and Model = `Build.MODEL`. Retail Branding is not guaranteed to equal `Build.BRAND` or `Build.MANUFACTURER`.

## 2. Category A – AI CarPlay boxes
| Fact | Value | Source |
|---|---|---|
| Carlinkit Play-certified entry | brand "CARLINKIT", device "TBOX", model "TBOX" (only Carlinkit row) | S1 |
| Carlinkit retail model codes | "CPC200-Tbox", "CPC200-Tbox Plus", "CPC200-Tbox AR" (not Build strings) | S19 |
| Tbox Plus SoC / OS | QCM6125, Android 13, 4+64 or 8+128 GB | S19 |
| Tbox UHD | sold as "660" / "QSM6225" with HDMI out | S19 |
| A box whose model string is the SoC name | vendor "Unknown", model "QCM6125" | S3 |
| Other SoCs sold in AI boxes | SM6115, SM6225, SM6350, "665 SM6125" | https://www.hktdc.com/event/hkelectronicsfairse/en/product/1Z03P9FPI, https://alibaba.com/product-detail/Qualcomm-665-SM6125-CarPlay-AI-Box_1601044957156.html (snippets) |
| Default density | many boxes ship a low "mobile" DPI, changed by the user in developer options | S22 |
| Brands absent from the Play list | Ottocast, PICASOU, MMB, Heyincar, Binize, Carluex, EKIY, ApplePie, Joying, Dasaita, Eonon, Xtrons, Junsun, Mekede, Isudar | S1 (grep returned no rows) |

Assumed, not sourced:
- Hardware is `qcom`; device or board is often the Qualcomm codename (`trinket`, `bengal`, `lito`).
- Telephony is declared on SIM/LTE variants. A battery is reported as absent or as permanently USB/AC charging at 100%.
- A touchscreen is declared (touch is injected from the car over the CarPlay channel). GPS is declared. Leanback is not.
- `uiModeType` is NORMAL, `sdkInt` is 29–33.
- Screen size follows the car's CarPlay stream, not a physical panel. Typical values: 1280x720, 1920x720, 1280x480, 800x480, 1920x1080, with density 160–240.
- Launcher package names are unknown. Do not hard-code guesses.

## 3. Category B – Aftermarket head units
| Family | Sourced strings | Source |
|---|---|---|
| FYT / Unisoc UIS7862 | Geekbench model "sprd ums512_1h10_Natv" (manufacturer "sprd", model "ums512_1h10_Natv"), board "ums512_1h10", Android 10, CPU "ARM UIS7862A" | S2, S3 |
| FYT packages | launcher `com.android.launcher66`; `com.syu.canbus`; `com.syu.radio`; system apps run under `android.uid.system` | S9, S10 |
| FYT resolution | 2000x1200 tested | S9 |
| FYT repo topic tags | sc9863, uis7862, uis8581, ums512 | https://github.com/hvdwolf/FET |
| FYT 7870 | "7870" detected by the launcher mod; "FYT-7862S and FYT-7870 platforms" | S9, https://manuals.plus/ae/1005008258047724 |
| MTCD/MTCE PX5 | model "px5(1024x600)"; build "px5-userdebug 8.0.0 OPR5.170623.007 eng.hct.20180510.131628 test-keys"; MCU "MTCE_XRC2_V2.84_1" | S4 |
| PX5 boot | `androidboot.hardware=rk30board`; DTS model "Rockchip PX5 EVB V11"; `mtc,cpu = "PX5"`; default LVDS panel 800x480; SoC rk3368 | S5 |
| MTCx/HCTx | MCU prefixes MTCD_, MTCE_, MTCP_, MTCH_, HCTG_; PX5 = rk3368, PX6 = rk3399, PX30 = rk3326 ("rk3326_mid"); resolutions 800x480, 1024x600, 1280x720, 1920x1080; Android 6/8/9/10 | S6 |
| MediaTek unit | model "evb3561sv_w_65_m0 (full_evb3561sv_w_65_m0)", manufacturer "alps" | S7 |
| MediaTek auto board | "alps auto8678p1_64_bsp_wifi" | S11 |
| Topway | TS10 = "DW750", Android 10; T3/T8 Allwinner, TS9 Intel, TS10 UIS7862, TS18 UIS8151 | S20 |
| Ownice K7 | TS10-based, UIS7862, Android 10, 720p | S8 |
| QF K706 "TS10" 9" | UIS8581A / SC9863A, Android 10, 1280x720 | S8 |
| Ultrawide unit | 1920x720, Android 8.1 | S8 |
| Ainavi V5 12.3" | 2400x900, Android 12/13 | S8 |
| TEYES in Play list | "TEYES","CC4PRO","CC4PRO","CC4PRO" (CC3, CC3 2K, X1 absent) | S1 |
| ATOTO in Play list | "ATOTO","X10", device "Multifunctional_Tablet", model "X10" (S8, A6 absent) | S1 |
| OEM non-AAOS Android units | Honda device "koelsch", model "MY15ADA"/"MY16ADA"/"MY19ADA"; Honda "pl0a"/"22M Gathers"; Ford "Omni8" | S1 |

Assumed, not sourced:
- Packages `com.syu.ms`, `com.syu.settings`, `com.fyt.*`, `android.microntek.service`, `com.microntek.*`, `com.hct.*`, `com.ts.MainUI`, `com.ts.*`.
- Manufacturer or brand values "rockchip", "HCT", "FYT", "SPRD" (only "sprd" and "alps" are sourced, above).
- Density is 160 or 240 regardless of panel size; `xdpi`/`ydpi` are copied from the density.
- `android.hardware.type.automotive` is not declared and `uiModeType` is NORMAL (some firmwares may report CAR).
- Battery is absent or always AC; telephony is declared on 4G-SIM units.

Name collisions seen in S1 that would be false positives for string rules:
- "Winnovo","TS10","TS10","TS10" and "Sansei","TS10A1" (TS10 is also a Topway head-unit name).
- "LYNKNEX","PX5", device "LYNKNEX-PX5" (device type unknown).
- "Hisense","PX530", device "PX8" and "Hisense","PX3000" are TVs or projectors.
- "PAX (CN)","A960", device "UIS8581E_A14" is a payment terminal on the same Unisoc family.
- "Audi AG" / "Porsche", device "sdis1" are rear-seat tablets.

## 4. Category C – Android Automotive OS
| Fact | Source |
|---|---|
| Feature `android.hardware.type.automotive`; apps declare it with `uses-feature` | S13 |
| Fixed orientation, portrait or landscape; apps must not require `screen.portrait`, `screen.landscape`, `wifi` or `camera` | S13 |
| Many units lack `android.hardware.location.network` (no telephony stack); app widgets and picture-in-picture are often missing; no guaranteed back affordance; OEM may forbid immersive mode; system bars may sit left, right or bottom and are larger | S13 |
| Activities are blocked while driving unless they carry `<meta-data android:name="distractionOptimized" android:value="true">`; Play allows that only for `CarAppActivity` | S13 |
| `CarUxRestrictions`: `isRequiresDistractionOptimization()`, `getActiveRestrictions()`, `getMaxContentDepth()`, `getMaxCumulativeContentItems()`, `getMaxRestrictedStringLength()`, `isSameRestrictions()` | S15 |
| Constants: BASELINE 0, NO_DIALPAD 1, NO_FILTERING 2, LIMIT_STRING_LENGTH 4, NO_KEYBOARD 8, NO_VIDEO 16, LIMIT_CONTENT 32, NO_SETUP 64, NO_TEXT_MESSAGE 128, NO_VOICE_TRANSCRIPTION 256, FULLY_RESTRICTED 511 | S15 |
| Display compat: feature `android.software.car.display_compatibility`, `CarPackageManager.requiresDisplayCompat(..)`; declaring the automotive `uses-feature` exempts the app | S14 |
| Emulator profiles: 1024x768, 1080x600, portrait 800x1280 (API 33+) | S21 |
| GM: device "gminfo37", models "gminfo37"/"gminfo38"; VCU devices "aegean"/"burmese" | S1 |
| Polestar: devices "ihu_abl_car", "ihu42", "moose" (model "Polestar"); "jalapeno" (model "PS4"); emulator "ihu_emulator" (model "Polestar 2") | S1 |
| Volvo: "ihu_abl_car", "ihu42", "moose" (model "Volvo"); EX30 "habanero"; emulator "ihu_emulator" (model "Volvo XC40") | S1 |
| Renault OpenR Link "aivi2_full" / "AIVI2 FULL"; Nissan "aivi2_b" / "AIVI2 B"; Honda "emu_pub_h_30a_g_car" / "IVI-SYSTEM"; Rivian "xmm_revc_r1" / "Rivian" | S1 |
| Google emulator "emulator_car64_x86_64" / "Car on x86_64 emulator"; "generic_64bitonly_x86_64" / "Automotive SDK built for x86_64" | S1 |

Assumed: `UiModeManager.getCurrentModeType()` returns `UI_MODE_TYPE_CAR` (3) on AAOS. The Polestar 2 and GM panel sizes are not sourced.

## 5. Category D – TV
| Fact | Source |
|---|---|
| Recommended check is `hasSystemFeature(PackageManager.FEATURE_LEANBACK)` | S12 |
| TVs do not support touchscreen, faketouch, telephony, camera, nfc, location.gps, microphone, sensor, screen.portrait | S12 |
| Some TV devices do have pointer remotes or touch displays (`android.software.leanback.supports_touch` property) | S12 |
| Fire TV: feature `amazon.hardware.fire_tv`; model matching is discouraged because non-Amazon makers ship Fire OS | S16 |
| Fire TV models: AFTN (Fire TV 3rd Gen); AFTKA (Stick 4K Max 2021, API 28); AFTMM (Stick 4K 2018, also Nebula and TCL soundbars); AFTSSS (Stick 3rd Gen 2020, API 28); AFTKM (API 30, Fire OS 8) | S16 |
| Chromecast "sabrina"/"Chromecast"; "boreal"/"Chromecast HD"; Google TV Streamer "kirkwood"; onn 2K stick "stephen"; Sony "BRAVIA_ATV2"/"BRAVIA 4K GB" | S1 |

Assumed false positives:
- Generic Amlogic/Rockchip/Allwinner "TV boxes" running tablet AOSP: no leanback, touchscreen or faketouch declared, 1920x1080 at 160/240 dpi, no battery.
- Projectors, which behave as either of the two kinds above.
- Portal or smart-display devices.

## 6. Category E – Pitfalls
| Pitfall | Status |
|---|---|
| ChromeOS: feature `org.chromium.arc`; `android.hardware.type.pc` (FEATURE_PC) | S18. `org.chromium.arc.device_management` and `ro.boot.hardware.context` are unverified |
| Samsung DeX: reflect `Configuration.semDesktopModeEnabled == Configuration.SEM_DESKTOP_MODE_ENABLED`, catch `NoSuchFieldException`/`IllegalAccessException`; density switches between xxxhdpi and mdpi on entering DeX (a configuration change) | S17 |
| DeX API is reported to work only with an external display attached | https://forum.developer.samsung.com/t/detect-if-samsung-dex-is-on-when-external-display-not-connected/24663 (snippet) |
| Fire TV model strings are unreliable | S16 |
| Head-unit Build strings are generic board names ("px5(1024x600)", "evb3561sv_w_65_m0", "ums512_1h10_Natv"); brand lives in the MCU version string, not in Build | S4, S7, S2, S6 |
| Car screen density is user-tunable, and projected resolution differs from the panel (2400x900 panel run at 1080p) | S8, S22 |
| `xdpi`/`ydpi` are bogus on head units, boxes and TVs, so never compute physical inches from them | Assumed (developer lore) |
| `smallestScreenWidthDp` on a 1024x600 @160 unit is 600 ("tablet"); on 1280x480 @160 it is 480 and on 1920x720 @240 it is 480 ("phone"), although the screen is wide | Arithmetic |
| `ACTION_BATTERY_CHANGED` with `EXTRA_PRESENT=false`, or permanently AC at 100%, on boxes, head units and TVs | Assumed |
| Foldables: Jetpack WindowManager `FoldingFeature` | Not fetched |
| Foldable models: Pixel Fold "felix", Pixel 9 Pro Fold "comet", Galaxy Z Fold5/6/7 docomo models SC-55D/SC-55E/SC-56F, Z Flip5/6/7 SC-54D/SC-54E/SC-55F | S1 |

## 7. Unit-test fixtures (48)
- Convention: a value followed by `[Sx]` is sourced from that tag; every other value is typical/assumed.
- Columns: label | expected | manufacturer | brand | model | device | hardware | sdkInt | WxH | densityDpi | xdpi/ydpi | uiModeType | features | hasBattery | hasTelephony | hasTouch | package hints.
- Feature abbreviations: T = touchscreen, FT = faketouch, TEL = telephony, GPS = location.gps, LB = leanback, AUTO = type.automotive, PC = type.pc, ARC = org.chromium.arc, FTV = amazon.hardware.fire_tv, HINGE = sensor.hinge_angle.

1. Carlinkit TBOX certified | car_box | CARLINKIT | CARLINKIT[S1] | TBOX[S1] | TBOX[S1] | qcom | 33[S19] | 1920x720 | 240 | 240/240 | NORMAL | T,GPS,TEL | false | true | true | none
2. Carlinkit Tbox Plus, SoC-named | car_box | QUALCOMM | qti | QCM6125[S3] | trinket | qcom | 33[S19] | 1280x720 | 160 | 160/160 | NORMAL | T,GPS,TEL | false | true | true | none
3. Carlinkit Tbox UHD | car_box | CARLINKIT | CARLINKIT | TBOX | TBOX | qcom | 33[S19] | 1920x1080 | 240 | 240/240 | NORMAL | T,GPS | false | false | true | none
4. Carlinkit Tbox on 1280x480 car | car_box | CARLINKIT | CARLINKIT | TBOX[S1] | TBOX[S1] | qcom | 33 | 1280x480 | 160 | 160/160 | NORMAL | T,GPS,TEL | false | true | true | none
5. Ottocast PICASOU 2 | car_box | Ottocast | Ottocast | PICASOU 2 | bengal | qcom | 29 | 1280x720 | 160 | 160/160 | NORMAL | T,GPS,TEL | false | true | true | none
6. Ottocast OttoAibox P3 | car_box | Ottocast | Ottocast | P3 | bengal | qcom | 32 | 1920x720 | 240 | 240/240 | NORMAL | T,GPS,TEL | false | true | true | none
7. Ottocast Play2Video Pro | car_box | Ottocast | Ottocast | Play2Video Pro | generic | qcom | 31 | 1280x720 | 160 | 160/160 | NORMAL | T | false | false | true | none
8. MMB box | car_box | MMB | MMB | MMB | trinket | qcom | 33 | 1920x720 | 200 | 200/200 | NORMAL | T,GPS,TEL | false | true | true | none
9. Heyincar box | car_box | Heyincar | Heyincar | AI Box | bengal | qcom | 33 | 1280x720 | 160 | 160/160 | NORMAL | T,GPS | false | false | true | none
10. ApplePie Rocket Plus | car_box | Exploter | ApplePie | ApplePie | lito | qcom | 33 | 1920x720 | 240 | 240/240 | NORMAL | T,GPS,TEL | false | true | true | none
11. Generic SM6225 box, 800x480 car | car_box | QUALCOMM | qti | SM6225 | bengal | qcom | 33 | 800x480 | 160 | 160/160 | NORMAL | T,GPS | false | false | true | none
12. Generic box, battery always AC at 100% | car_box | QUALCOMM | qti | QCM6125[S3] | trinket | qcom | 33 | 1920x720 | 160 | 160/160 | NORMAL | T,GPS,TEL | true (AC, 100%) | true | true | none
13. FYT UIS7862 | car_headunit | sprd[S2] | sprd | ums512_1h10_Natv[S2] | ums512_1h10[S2] | ums512_1h10 | 29[S2] | 1280x720 | 160 | 160/160 | NORMAL | T,GPS,TEL | false | true | true | com.syu.canbus[S9], com.syu.radio[S10], com.android.launcher66[S9]
14. FYT 2K | car_headunit | sprd | sprd | ums512_1h10_Natv[S2] | ums512_1h10 | ums512_1h10 | 29 | 2000x1200[S9] | 240 | 240/240 | NORMAL | T,GPS,TEL | false | true | true | com.syu.canbus[S9], com.android.launcher66[S9]
15. FYT UIS7870 | car_headunit | sprd | sprd | ums9620_2h10_car | ums9620_2h10 | ums9620_2h10 | 33 | 2000x1200 | 240 | 240/240 | NORMAL | T,GPS,TEL | false | true | true | com.syu.canbus, com.syu.ms
16. FYT UIS8581A | car_headunit | sprd | sprd | sp9863a_1h10 | sp9863a_1h10 | sp9863a_1h10 | 29[S8] | 1280x720[S8] | 160 | 160/160 | NORMAL | T,GPS | false | false | true | com.syu.ms
17. FYT ultrawide | car_headunit | sprd | sprd | ums512_1h10_Natv | ums512_1h10 | ums512_1h10 | 29 | 1920x720 | 160 | 160/160 | NORMAL | T,GPS,TEL | false | true | true | com.syu.canbus
18. FYT Tesla-style portrait | car_headunit | sprd | sprd | ums512_1h10_Natv | ums512_1h10 | ums512_1h10 | 29 | 1200x1920 | 240 | 240/240 | NORMAL | T,GPS | false | false | true | com.syu.canbus
19. TEYES CC4PRO certified | car_headunit | TEYES | TEYES[S1] | CC4PRO[S1] | CC4PRO[S1] | unknown | 33 | 2000x1200 | 240 | 240/240 | NORMAL | T,GPS,TEL | false | true | true | com.syu.ms
20. TEYES CC3 | car_headunit | sprd | sprd | ums512_1h10_Natv | ums512_1h10 | ums512_1h10 | 29 | 1280x720 | 160 | 160/160 | NORMAL | T,GPS,TEL | false | true | true | com.syu.ms
21. MTCE PX5, Android 8 | car_headunit | rockchip | rockchip | px5(1024x600)[S4] | px5[S4] | rk30board[S5] | 26[S4] | 1024x600[S4] | 160 | 160/160 | NORMAL | T,GPS | false | false | true | android.microntek.service, com.microntek.radio
22. MTCE PX5, Android 10 | car_headunit | rockchip | rockchip | px5 | px5[S6] | rk30board | 29[S6] | 1280x720[S6] | 160 | 160/160 | NORMAL | T,GPS | false | false | true | android.microntek.service
23. MTCD PX5, 800x480 | car_headunit | rockchip | rockchip | px5 | px5 | rk30board[S5] | 26 | 800x480[S5] | 160 | 160/160 | NORMAL | T,GPS | false | false | true | com.microntek.radio
24. PX6 rk3399 | car_headunit | rockchip | rockchip | px6 | px6[S6] | rk30board | 29 | 1920x1080[S6] | 240 | 240/240 | NORMAL | T,GPS | false | false | true | android.microntek.service
25. PX30 | car_headunit | rockchip | rockchip | px30 | rk3326_mid[S6] | rk30board | 29[S6] | 1024x600[S6] | 160 | 160/160 | NORMAL | T,GPS | false | false | true | android.microntek.service
26. MTK "alps" unit | car_headunit | alps[S7] | alps | evb3561sv_w_65_m0[S7] | evb3561sv_w_65_m0 | mt3561 | 27 | 1024x600 | 160 | 160/160 | NORMAL | T,GPS | false | false | true | none
27. MTK auto8678 | car_headunit | alps[S11] | alps | auto8678p1_64_bsp_wifi[S11] | auto8678p1_64_bsp_wifi | mt8678 | 34 | 1920x1080 | 240 | 240/240 | NORMAL | T,GPS | false | false | true | none
28. Topway TS10 (Ownice K7) | car_headunit | sprd | sprd | ums512_1h10_Natv | ums512_1h10 | ums512_1h10 | 29[S8] | 1280x720[S8] | 160 | 160/160 | NORMAL | T,GPS,TEL | false | true | true | com.ts.MainUI
29. Topway Allwinner T8 | car_headunit | Allwinner | Allwinner | QUAD-CORE T8 | t8 | sun8iw17p1 | 27 | 1024x600 | 160 | 160/160 | NORMAL | T,GPS | false | false | true | com.ts.MainUI
30. ATOTO X10 certified | car_headunit | ATOTO | ATOTO[S1] | X10[S1] | Multifunctional_Tablet[S1] | unknown | 33 | 1280x720 | 160 | 160/160 | NORMAL | T,GPS | false | false | true | none
31. Ainavi 12.3" | car_headunit | unknown | unknown | unknown | unknown | unknown | 32[S8] | 2400x900[S8] | 240 | 240/240 | NORMAL | T,GPS | false | false | true | none
32. Honda Display Audio (non-AAOS OEM) | car_headunit | Honda | Honda[S1] | MY15ADA[S1] | koelsch[S1] | unknown | 19 | 800x480 | 160 | 160/160 | CAR | T,GPS | false | false | true | none
33. Polestar 2 | automotive_os | Polestar | Polestar[S1] | Polestar[S1] | ihu_abl_car[S1] | unknown | 29 | 1152x1536 | 160 | 160/160 | CAR | AUTO[S13],T,GPS | false | false | true | com.android.car*
34. Volvo XC40 | automotive_os | Volvo | Volvo[S1] | Volvo[S1] | ihu_abl_car[S1] | unknown | 29 | 1152x1536 | 160 | 160/160 | CAR | AUTO,T,GPS | false | false | true | none
35. Volvo EX30 | automotive_os | Volvo | Volvo[S1] | EX30[S1] | habanero[S1] | unknown | 33 | 1080x1920 | 160 | 160/160 | CAR | AUTO,T,GPS | false | false | true | none
36. GM Infotainment 3.7 | automotive_os | General Motors | General Motors[S1] | gminfo37[S1] | gminfo37[S1] | unknown | 29 | 1920x1080 | 160 | 160/160 | CAR | AUTO,T,GPS | false | false | true | none
37. Renault OpenR Link | automotive_os | Renault | Renault[S1] | AIVI2 FULL[S1] | aivi2_full[S1] | unknown | 29 | 1250x1562 | 160 | 160/160 | CAR | AUTO,T,GPS | false | false | true | none
38. AAOS emulator | automotive_os | Google | Google[S1] | Car on x86_64 emulator[S1] | emulator_car64_x86_64[S1] | ranchu | 33 | 1024x768[S21] | 160 | 160/160 | CAR | AUTO,T | false | false | true | none
39. Rivian R1 | automotive_os | Rivian | Rivian[S1] | Rivian[S1] | xmm_revc_r1[S1] | unknown | 31 | 1920x1200 | 160 | 160/160 | CAR | AUTO,T,GPS | false | false | true | none
40. Chromecast with Google TV | tv | Google | Google[S1] | Chromecast[S1] | sabrina[S1] | amlogic | 31 | 1920x1080 | 320 | 320/320 | TELEVISION | LB[S12] | false | false[S12] | false[S12] | none
41. Google TV Streamer | tv | Google | Google[S1] | Google TV Streamer[S1] | kirkwood[S1] | unknown | 34 | 1920x1080 | 320 | 320/320 | TELEVISION | LB | false | false | false | none
42. Fire TV Stick 4K Max | tv | Amazon | Amazon | AFTKA[S16] | kara | mt8696 | 28[S16] | 1920x1080 | 320 | 320/320 | TELEVISION | FTV[S16],LB | false | false | false | com.amazon.tv.launcher
43. Fire TV Stick 3rd Gen | tv | Amazon | Amazon | AFTSSS[S16] | sheldon | mt8695 | 28[S16] | 1920x1080 | 320 | 320/320 | TELEVISION | FTV[S16] | false | false | false | none
44. Sony Bravia | tv | Sony | Sony[S1] | BRAVIA 4K GB[S1] | BRAVIA_ATV2[S1] | unknown | 28 | 1920x1080 | 320 | 320/320 | TELEVISION | LB | false | false | false | none
45. Generic AOSP TV box (trap) | tv | Amlogic | Amlogic | X96 Max | generic | amlogic | 28 | 1920x1080 | 240 | 240/240 | NORMAL | T,FT (no LB) | false | false | "true" (declared only) | none
46. Pixel Fold | foldable | Google | google | Pixel Fold[S1] | felix[S1] | felix | 34 | 2208x1840 | 420 | 380/380 | NORMAL | T,TEL,GPS,HINGE | true | true | true | none
47. Pixel 9 Pro Fold | foldable | Google | google | Pixel 9 Pro Fold[S1] | comet[S1] | comet | 35 | 2152x2076 | 390 | 373/373 | NORMAL | T,TEL,GPS,HINGE | true | true | true | none
48. Galaxy Z Fold6 (docomo) | foldable | samsung | samsung | SC-55E[S1] | SC-55E[S1] | qcom | 34 | 2160x1856 | 420 | 374/374 | NORMAL | T,TEL,GPS,HINGE | true | true | true | none
49. Pixel Tablet | tablet | Google | google | Pixel Tablet[S1] | tangorpro[S1] | tangorpro | 34 | 2560x1600 | 320 | 276/276 | NORMAL | T,GPS | true | false | true | none
50. Winnovo TS10 tablet (trap for "TS10") | tablet | Winnovo | Winnovo[S1] | TS10[S1] | TS10[S1] | mt8168 | 33 | 1280x800 | 160 | 160/160 | NORMAL | T | true | false | true | none
51. Audi rear-seat tablet (trap for car brand) | tablet | Audi AG | Audi AG[S1] | Audi tablet[S1] | sdis1[S1] | unknown | 23 | 1920x1200 | 240 | 240/240 | NORMAL | T | true | false | true | none
52. PAX A960 terminal (trap for "UIS8581") | phone | PAX | PAX (CN)[S1] | A960[S1] | UIS8581E_A14[S1] | unknown | 34 | 720x1440 | 320 | 320/320 | NORMAL | T,TEL | true | true | true | none
53. Chromebook (ARC) | desktop | Google | google | generic Chromebook | generic | unknown | 33 | 1920x1080 | 160 | 160/160 | NORMAL | ARC[S18],PC[S18],T | true | false | true | none
54. Samsung S24 in DeX | desktop | samsung | samsung | SM-S921B | e1s | unknown | 34 | 1920x1080 | 160[S17] | 160/160 | DESK | T,TEL + semDesktopModeEnabled[S17] | true | true | true | none
55. Generic phone | phone | Google | google | Pixel 8 | shiba | shiba | 34 | 1080x2400 | 420 | 428/428 | NORMAL | T,TEL,GPS | true | true | true | none
56. Unknown: no touch, no leanback, no battery | unknown | unknown | unknown | unknown | unknown | unknown | 30 | 1920x1080 | 160 | 0/0 | NORMAL | none | false | false | false | none

## 8. Recommended detection rules
Evaluate in this order; hard rules short-circuit, soft rules add to a score.

| # | Rule | Result | Weight | False-positive risk |
|---|---|---|---|---|
| 1 | `hasSystemFeature("android.hardware.type.automotive")` | automotive_os | hard | Very low. An aftermarket ROM could spoof it |
| 2 | `amazon.hardware.fire_tv`, or FEATURE_LEANBACK / `android.software.leanback_only`, or `UI_MODE_TYPE_TELEVISION` | tv | hard | Low. Touch TVs exist, so pass `hasTouch` separately |
| 3 | `org.chromium.arc` or `android.hardware.type.pc` | desktop | hard | Low |
| 4 | DeX reflection true, or `UI_MODE_TYPE_DESK` | desktop (dynamic; re-evaluate in `onConfigurationChanged`) | hard | Low. Reflection may vanish on a future One UI, so wrap in try/catch |
| 5 | Any head-unit package present: `com.syu.canbus`, `com.syu.radio`, `com.android.launcher66` (sourced); `com.syu.ms`, `android.microntek.service`, `com.microntek.*`, `com.ts.MainUI` (assumed). Needs `<queries>` entries on API 30+ | car_headunit | +60 | Low. These are vendor system packages |
| 6 | MODEL/DEVICE/BOARD matches `^ums512`, `^ums9620`, `^sp9863a`, `^uis78`, `^px5`, `^px6`, `^px30`, `rk3326_mid`, `^evb35`, `^auto\d{4}`; or `Build.DISPLAY`/fingerprint contains `eng.hct` | car_headunit | +40 | Medium. The Unisoc and Rockchip names also appear on tablets and terminals (PAX "UIS8581E_A14", LYNKNEX "PX5"). Require one corroborating signal from rule 9 |
| 7 | BRAND or MODEL in {CARLINKIT/TBOX, TEYES/CC4PRO, ATOTO/X10} | car_box or car_headunit per table | +60 | Low for the exact pair. Never match a bare "TS10", "PX5" or "X10" |
| 8 | MODEL equals a bare Qualcomm SoC name (`QCM6125`, `SM6225`, `SM6115`, `SM6350`, `QCS6490`) or matches `(?i)(ai ?box|carplay|picasou|ottocast|aibox)` | car_box | +40 | Medium. Qualcomm reference boards also use SoC names. Require rule 9 |
| 9 | Corroboration: battery `EXTRA_PRESENT=false` or permanently plugged at 100% (+15); landscape natural orientation with aspect at least 1.6 and height at most 1200 px (+10); density at most 240 with long side at least 1024 px (+10); `xdpi` equals `densityDpi` or is 0 (+5); no camera feature (+5); no vibrator (+5) | car-ish | up to +50 | High alone (matches AOSP TV boxes, kiosks, signage). Never classify on rule 9 only; return unknown with `hint=fixed_screen` and use a touch-large layout |
| 10 | `UI_MODE_TYPE_CAR` without the automotive feature | car_headunit | +30 | Medium. A phone in a car dock or legacy car mode also reports CAR |
| 11 | Jetpack WindowManager reports a `FoldingFeature`, or `android.hardware.sensor.hinge_angle`, or DEVICE in {felix, comet} | foldable | hard, evaluated after rules 1–8 | Low. Dual-screen devices are also caught, which is acceptable |
| 12 | Otherwise `smallestScreenWidthDp >= 600` gives tablet, else phone | tablet / phone | fallback | Head units and boxes that miss rules 5–8 land here: 1024x600 @160 reads as tablet (acceptable layout); 1920x720 @240 and 1280x480 @160 read as phone with sw=480. Add a guard: sw < 600, landscape, aspect at least 2.0 and no battery gives unknown/fixed_screen, not phone |

Thresholds: a score of 60 or more classifies; 40–59 classifies only with at least 15 from rule 9. Splitting car_box from car_headunit when only rule 9 fires: a `qcom` hardware value with no vendor head-unit package suggests car_box (weak, +10); Unisoc, Rockchip, MediaTek or Allwinner hardware suggests car_headunit.

Design consequences for the web layout:
- Size the layout from the WebView's CSS viewport (`innerWidth`, `innerHeight`, `devicePixelRatio`) and safe-area insets. Never use Build strings or `xdpi` for geometry.
- Use the device profile only for the input model (D-pad or touch), touch-target scale and driving restrictions.
- Ship a user override ("Device type" setting) and a diagnostics dump, because sourced fingerprints for boxes are scarce. The dump should list the fixture fields above so real fingerprints can be collected from users.
- For AAOS, the public-SDK way to reach `CarUxRestrictions` is `androidx.car.app` or `android.car.Car` (from memory, not fetched). A plain WebView activity is blocked while driving unless it is distraction-optimized (S13).