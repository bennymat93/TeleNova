# Android CI report

run: https://github.com/bennymat93/TeleNova/actions/runs/52419150401
commit: 77ffd9f1, signed: true, emulator jobs: success, version: 11.16.1

## android7 / bundled - FAILED  ({"api": "24", "abi": "x86", "model": "Android SDK built for x86", "characteristics": "emulator", "webview": "53.0.2785.124"})
- FAIL smoke run: `"Command '['adb', 'install', '-r', '-g', 'apks/debug.apk']' timed out after 300 seconds"`

## android7 / live - OK  ({"api": "24", "abi": "x86", "model": "Android SDK built for x86", "characteristics": "emulator", "webview": "53.0.2785.124", "leanback": false})
- PASS app starts (debug build): `{"pid": "4044", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 1354\nTotalTime: 1354\nWaitTime: 1397\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.16.1", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 7.0; Android SDK built for x86 Build/NYC; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": true, "appVer": "11.16.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 2, 1, 5, 4], "dcs": [[1, true, 1043, ""], [2, true, 890, ""], [3, true, 599, ""], [4, true, 1532, ""], [5, true, 1046, ""]], "checks": [["browser", true, ""], ["clock", true, ""], ["net", true, ""], ["tg", true, "3,2,1,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2815, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3002}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-29 01:50:21", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.5, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 610], ["movies", "movies", 1410], ["tv", "tv", 1124], ["live", "live", 3016], ["radio", "radio", 438], ["youtube", "youtube", 1628], ["telegram", "telegram", 258], ["library", "library", 1907], ["catalog", "catalog", 1410], ["browse", "browse", 168], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 610], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drives"`
- PASS torrent engine: loads and answers: `{"abi": "x86", "answer": {"error": "engine_error", "v": 0}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 381, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## android9 / bundled - OK  ({"api": "28", "abi": "x86", "model": "AOSP on IA Emulator", "characteristics": "emulator", "webview": "69.0.3497.100", "leanback": false})
- PASS app starts (debug build): `{"pid": "6161", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 2631\nTotalTime: 2631\nWaitTime: 2749\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.16.1", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": true, "appVer": "11.16.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS old WebView: the app's shell runs before the page's scripts: `{"early": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug"}`
- PASS built-in copy shown (web of this commit): `{"want": "11.16.1", "got": "11.16.1"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 2, 5, 1, 4], "dcs": [[1, true, 1464, ""], [2, true, 1272, ""], [3, true, 1130, ""], [4, true, 1986, ""], [5, true, 1330, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,2,5,1,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3225, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3384}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-29 01:53:25", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.7, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 610], ["movies", "movies", 1410], ["tv", "tv", 1124], ["live", "live", 3016], ["radio", "radio", 8198], ["youtube", "youtube", 1666], ["telegram", "telegram", 258], ["library", "library", 1907], ["catalog", "catalog", 1410], ["browse", "browse", 2025], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 610], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drive`
- PASS torrent engine: loads and answers: `{"abi": "x86", "answer": {"error": "engine_error", "v": 0}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 610, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## android9 / live - OK  ({"api": "28", "abi": "x86", "model": "AOSP on IA Emulator", "characteristics": "emulator", "webview": "69.0.3497.100", "leanback": false})
- PASS app starts (debug build): `{"pid": "3517", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 3470\nTotalTime: 3470\nWaitTime: 3776\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.16.1", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": true, "appVer": "11.16.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 5, 3, 4], "dcs": [[1, true, 1155, ""], [2, true, 1288, ""], [3, true, 1517, ""], [4, true, 1893, ""], [5, true, 1346, ""]], "checks": [["browser", true, ""], ["clock", true, "-1"], ["net", true, ""], ["tg", true, "1,2,5,3,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 5238, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 5657}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-29 01:50:47", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.9, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 610], ["movies", "movies", 1410], ["tv", "tv", 1124], ["live", "live", 3016], ["radio", "radio", 8198], ["youtube", "youtube", 1628], ["telegram", "telegram", 258], ["library", "library", 1907], ["catalog", "catalog", 1410], ["browse", "browse", 2025], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 610], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drive`
- PASS torrent engine: loads and answers: `{"abi": "x86", "answer": {"error": "engine_error", "v": 0}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 610, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## phone / bundled - OK  ({"api": "35", "abi": "x86_64", "model": "sdk_gphone64_x86_64", "characteristics": "emulator", "webview": "124.0.6367.219", "leanback": false})
- PASS app starts (debug build): `{"pid": "4915", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1728\nWaitTime: 1735\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.16.1", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 15; sdk_gphone64_x86_64 Build/AE3A.240806.043; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.219 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 842}`
- PASS built-in copy shown (web of this commit): `{"want": "11.16.1", "got": "11.16.1"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 2, 1, 4, 5], "dcs": [[1, true, 2530, ""], [2, true, 2528, ""], [3, true, 2346, ""], [4, true, 2838, ""], [5, true, 2903, ""]], "checks": [["browser", true, ""], ["clock", true, "-2"], ["net", true, ""], ["tg", true, "3,2,1,4,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2055, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2167}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-29 01:52:35", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.2, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 65], ["search", "hub", 602], ["movies", "movies", 901], ["tv", "tv", 1095], ["live", "live", 3035], ["radio", "radio", 8098], ["youtube", "youtube", 1630], ["telegram", "telegram", 257], ["library", "library", 1862], ["catalog", "catalog", 1370], ["browse", "browse", 7371], ["topics", "topics", 125], ["watch", "watch", 768], ["hub", "hub", 602], ["find", "find", 101], ["mysources", "mysources", 346], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 187], ["drives`
- PASS torrent engine: loads and answers: `{"abi": "x86_64", "answer": {"error": "timeout", "hash": "0123456789abcdef0123456789abcdef01234567", "peers": 0, "v": 1}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 540, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## phone / live - OK  ({"api": "35", "abi": "x86_64", "model": "sdk_gphone64_x86_64", "characteristics": "emulator", "webview": "124.0.6367.219", "leanback": false})
- PASS app starts (debug build): `{"pid": "3068", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 3854\nWaitTime: 3878\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.16.1", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 15; sdk_gphone64_x86_64 Build/AE3A.240806.043; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.219 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 842}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 3, 4, 2, 5], "dcs": [[1, true, 474, ""], [2, true, 961, ""], [3, true, 627, ""], [4, true, 648, ""], [5, true, 1026, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,3,4,2,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2571, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2681}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-29 01:50:28", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.2, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 65], ["search", "hub", 602], ["movies", "movies", 901], ["tv", "tv", 1095], ["live", "live", 3035], ["radio", "radio", 8098], ["youtube", "youtube", 1630], ["telegram", "telegram", 257], ["library", "library", 1862], ["catalog", "catalog", 901], ["browse", "browse", 7371], ["topics", "topics", 125], ["watch", "watch", 768], ["hub", "hub", 602], ["find", "find", 101], ["mysources", "mysources", 346], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 187], ["drives"`
- PASS torrent engine: loads and answers: `{"abi": "x86_64", "answer": {"error": "timeout", "hash": "0123456789abcdef0123456789abcdef01234567", "peers": 0, "v": 1}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 540, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## tablet / bundled - OK  ({"api": "30", "abi": "x86_64", "model": "sdk_gphone_x86_64", "characteristics": "emulator", "webview": "83.0.4103.106", "leanback": false})
- PASS app starts (debug build): `{"pid": "6773", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1506\nWaitTime: 1508\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.16.1", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86_64 Build/RSR1.240422.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/83.0.4103.106 Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "tablet", "dev": "foldable", "bigint": true, "ws": true, "w": 1280, "h": 820}`
- PASS built-in copy shown (web of this commit): `{"want": "11.16.1", "got": "11.16.1"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 2, 1, 4, 5], "dcs": [[1, true, 824, ""], [2, true, 714, ""], [3, true, 654, ""], [4, true, 1116, ""], [5, true, 1384, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,2,1,4,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2254, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2355}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-29 01:52:26", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.1, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 625], ["movies", "movies", 913], ["tv", "tv", 1107], ["live", "live", 3043], ["radio", "radio", 8007], ["youtube", "youtube", 1662], ["telegram", "telegram", 271], ["library", "library", 1871], ["catalog", "catalog", 1382], ["browse", "browse", 5774], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 625], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drives`
- PASS torrent engine: loads and answers: `{"abi": "x86_64", "answer": {"error": "timeout", "hash": "0123456789abcdef0123456789abcdef01234567", "peers": 0, "v": 1}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 649, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## tablet / live - OK  ({"api": "30", "abi": "x86_64", "model": "sdk_gphone_x86_64", "characteristics": "emulator", "webview": "83.0.4103.106", "leanback": false})
- PASS app starts (debug build): `{"pid": "3596", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 2438\nWaitTime: 2442\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.16.1", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86_64 Build/RSR1.240422.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/83.0.4103.106 Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "tablet", "dev": "foldable", "bigint": true, "ws": true, "w": 1280, "h": 820}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 4, 3, 5, 2], "dcs": [[1, true, 730, ""], [2, true, 1523, ""], [3, true, 1011, ""], [4, true, 975, ""], [5, true, 1335, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,4,3,5,2"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2664, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2794}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-29 01:50:18", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.7, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 625], ["movies", "movies", 1382], ["tv", "tv", 1107], ["live", "live", 3043], ["radio", "radio", 8007], ["youtube", "youtube", 1659], ["telegram", "telegram", 271], ["library", "library", 1871], ["catalog", "catalog", 1382], ["browse", "browse", 5774], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 625], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drive`
- PASS torrent engine: loads and answers: `{"abi": "x86_64", "answer": {"error": "timeout", "hash": "0123456789abcdef0123456789abcdef01234567", "peers": 0, "v": 1}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 649, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## tv / bundled - OK  ({"api": "30", "abi": "x86", "model": "AOSP TV on x86", "characteristics": "emulator", "webview": "90.0.4430.91", "leanback": true})
- PASS app starts (debug build): `{"pid": "5246", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1173\nWaitTime: 1175\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.16.1", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; AOSP TV on x86 Build/RTU1.221129.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/90.0.4430.91 Mobile Safari/537.36 Android TV TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "tv", "dev": "tv", "bigint": true, "ws": true, "w": 960, "h": 540}`
- PASS built-in copy shown (web of this commit): `{"want": "11.16.1", "got": "11.16.1"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 1, 2, 4, 5], "dcs": [[1, true, 572, ""], [2, true, 721, ""], [3, true, 325, ""], [4, true, 1299, ""], [5, true, 5028, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,1,2,4,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2280, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2415}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-29 01:52:46", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.8, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 625], ["movies", "movies", 296], ["tv", "tv", 1107], ["live", "live", 3043], ["radio", "radio", 8055], ["youtube", "youtube", 1643], ["telegram", "telegram", 271], ["library", "library", 1871], ["catalog", "catalog", 1382], ["browse", "browse", 7017], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 625], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drives`
- PASS torrent engine: loads and answers: `{"abi": "x86", "answer": {"error": "engine_error", "v": 0}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 545, "telegram": true, "state": "off"}`
- PASS TV: the page uses its TV layout: `{"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}`
- PASS TV: the D-pad moves a focus that is on screen and marked: `[{"hash": "#/movies", "shell": "tv", "el": "a.tile \"New\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Documentary\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"En nombre de otro2026\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"Dune: Part Two2024 · ★ 8\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"En nombre de otro2026`
- PASS TV: OK opens a movie and Back comes back to the list, focus on screen: `{"cards": {"card": true, "el": true}, "before": {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}, "after": {"hash": "#/catalog/m=movie&v=cine&title=cat_popular&cat=top", "shell": "tv", "el": "button.card \"Ray Gunn2026 · ★ 7.5\"", "inView": true, "mark": true}, "back": {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}}`
- PASS no crash in logcat: `""`

## tv / live - OK  ({"api": "30", "abi": "x86", "model": "AOSP TV on x86", "characteristics": "emulator", "webview": "90.0.4430.91", "leanback": true})
- PASS app starts (debug build): `{"pid": "2899", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1506\nWaitTime: 1508\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.16.1", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; AOSP TV on x86 Build/RTU1.221129.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/90.0.4430.91 Mobile Safari/537.36 Android TV TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "tv", "dev": "tv", "bigint": true, "ws": true, "w": 960, "h": 540}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 3, 2, 4, 5], "dcs": [[1, true, 465, ""], [2, true, 860, ""], [3, true, 716, ""], [4, true, 1728, ""], [5, true, 1858, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,3,2,4,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3349, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3505}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-29 01:50:19", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.4, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 625], ["movies", "movies", 296], ["tv", "tv", 853], ["live", "live", 3043], ["radio", "radio", 8055], ["youtube", "youtube", 1643], ["telegram", "telegram", 364], ["library", "library", 1871], ["catalog", "catalog", 1382], ["browse", "browse", 7017], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 625], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drives"`
- PASS torrent engine: loads and answers: `{"abi": "x86", "answer": {"error": "engine_error", "v": 0}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 545, "telegram": true, "state": "off"}`
- PASS TV: the page uses its TV layout: `{"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}`
- PASS TV: the D-pad moves a focus that is on screen and marked: `[{"hash": "#/movies", "shell": "tv", "el": "a.tile \"New\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Documentary\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"En nombre de otro2026\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"Dune: Part Two2024 · ★ 8\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"En nombre de otro2026`
- PASS TV: OK opens a movie and Back comes back to the list, focus on screen: `{"cards": {"card": true, "el": true}, "before": {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}, "after": {"hash": "#/catalog/m=movie&v=cine&title=cat_popular&cat=top", "shell": "tv", "el": "button.card \"Ray Gunn2026 · ★ 7.5\"", "inView": true, "mark": true}, "back": {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

network checks really passed on: {"Telegram: diagnose() - browser, clock, network, DCs": ["tablet/live", "tablet/bundled", "phone/live", "phone/bundled", "tv/live", "tv/bundled"], "Telegram: MTProto connect + auth key + server answer": ["tablet/live", "tablet/bundled", "phone/live", "phone/bundled", "tv/live", "tv/bundled"]}
