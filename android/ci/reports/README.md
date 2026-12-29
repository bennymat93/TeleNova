# Android CI report

run: https://github.com/bennymat93/TeleNova/actions/runs/52445272203
commit: cafeacf7, signed: true, emulator jobs: success, version: 11.17.0

## android7 / bundled - FAILED  ({"api": "24", "abi": "x86", "model": "Android SDK built for x86", "characteristics": "emulator", "webview": "53.0.2785.124"})
- FAIL smoke run: `"Command '['adb', 'install', '-r', '-g', 'apks/debug.apk']' timed out after 300 seconds"`

## android7 / live - OK  ({"api": "24", "abi": "x86", "model": "Android SDK built for x86", "characteristics": "emulator", "webview": "53.0.2785.124", "leanback": false})
- PASS app starts (debug build): `{"pid": "4187", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 1474\nTotalTime: 1474\nWaitTime: 1524\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.17.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 7.0; Android SDK built for x86 Build/NYC; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": true, "appVer": "11.16.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 1, 4, 2, 5], "dcs": [[1, true, 514, ""], [2, true, 1013, ""], [3, true, 443, ""], [4, true, 618, ""], [5, true, 1172, ""]], "checks": [["browser", true, ""], ["clock", true, ""], ["net", true, ""], ["tg", true, "3,1,4,2,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3374, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3484}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-29 05:06:52", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.7, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 610], ["movies", "movies", 1410], ["tv", "tv", 1124], ["live", "live", 3058], ["radio", "radio", 438], ["youtube", "youtube", 1681], ["telegram", "telegram", 258], ["library", "library", 1907], ["catalog", "catalog", 1410], ["browse", "browse", 168], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 610], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drives"`
- PASS torrent engine: loads and answers: `{"abi": "x86", "answer": {"error": "engine_error", "v": 0}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 381, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## android9 / bundled - OK  ({"api": "28", "abi": "x86", "model": "AOSP on IA Emulator", "characteristics": "emulator", "webview": "69.0.3497.100", "leanback": false})
- PASS app starts (debug build): `{"pid": "6218", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 2689\nTotalTime: 2689\nWaitTime: 2783\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.17.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": true, "appVer": "11.16.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS old WebView: the app's shell runs before the page's scripts: `{"early": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug"}`
- PASS built-in copy shown (web of this commit): `{"want": "11.17.0", "got": "11.17.0"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 3, 4, 5, 2], "dcs": [[1, true, 721, ""], [2, true, 1467, ""], [3, true, 958, ""], [4, true, 1044, ""], [5, true, 1359, ""]], "checks": [["browser", true, ""], ["clock", true, "1"], ["net", true, ""], ["tg", true, "1,3,4,5,2"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2860, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2966}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-29 05:09:44", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 610], ["movies", "movies", 1410], ["tv", "tv", 1124], ["live", "live", 3058], ["radio", "radio", 8198], ["youtube", "youtube", 1722], ["telegram", "telegram", 258], ["library", "library", 1907], ["catalog", "catalog", 1410], ["browse", "browse", 2025], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 610], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drive`
- PASS torrent engine: loads and answers: `{"abi": "x86", "answer": {"error": "engine_error", "v": 0}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 610, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## android9 / live - OK  ({"api": "28", "abi": "x86", "model": "AOSP on IA Emulator", "characteristics": "emulator", "webview": "69.0.3497.100", "leanback": false})
- PASS app starts (debug build): `{"pid": "3637", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 3828\nTotalTime: 3828\nWaitTime: 4068\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.17.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": true, "appVer": "11.16.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 4, 1, 5, 2], "dcs": [[1, true, 1077, ""], [2, true, 1819, ""], [3, true, 630, ""], [4, true, 937, ""], [5, true, 1338, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,4,1,5,2"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 8890, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 9015}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-29 05:07:14", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 610], ["movies", "movies", 1410], ["tv", "tv", 1124], ["live", "live", 3058], ["radio", "radio", 8198], ["youtube", "youtube", 1634], ["telegram", "telegram", 258], ["library", "library", 1907], ["catalog", "catalog", 1410], ["browse", "browse", 2025], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 610], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drive`
- PASS torrent engine: loads and answers: `{"abi": "x86", "answer": {"error": "engine_error", "v": 0}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 610, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## phone / bundled - OK  ({"api": "35", "abi": "x86_64", "model": "sdk_gphone64_x86_64", "characteristics": "emulator", "webview": "124.0.6367.219", "leanback": false})
- PASS app starts (debug build): `{"pid": "4745", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1718\nWaitTime: 1827\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.17.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 15; sdk_gphone64_x86_64 Build/AE3A.240806.043; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.219 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 842}`
- PASS built-in copy shown (web of this commit): `{"want": "11.17.0", "got": "11.17.0"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 2, 5, 1, 4], "dcs": [[1, true, 1250, ""], [2, true, 913, ""], [3, true, 780, ""], [4, true, 1548, ""], [5, true, 1003, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,2,5,1,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2997, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3342}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-29 05:09:13", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.1, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 65], ["search", "hub", 602], ["movies", "movies", 1370], ["tv", "tv", 1095], ["live", "live", 3100], ["radio", "radio", 8098], ["youtube", "youtube", 1632], ["telegram", "telegram", 257], ["library", "library", 1862], ["catalog", "catalog", 1370], ["browse", "browse", 7371], ["topics", "topics", 125], ["watch", "watch", 768], ["hub", "hub", 602], ["find", "find", 101], ["mysources", "mysources", 346], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 187], ["drive`
- PASS torrent engine: loads and answers: `{"abi": "x86_64", "answer": {"error": "timeout", "hash": "0123456789abcdef0123456789abcdef01234567", "peers": 0, "v": 1}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 540, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## phone / live - OK  ({"api": "35", "abi": "x86_64", "model": "sdk_gphone64_x86_64", "characteristics": "emulator", "webview": "124.0.6367.219", "leanback": false})
- PASS app starts (debug build): `{"pid": "3057", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 4005\nWaitTime: 4029\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.17.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 15; sdk_gphone64_x86_64 Build/AE3A.240806.043; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.219 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 842}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 5, 3, 4], "dcs": [[1, true, 418, ""], [2, true, 553, ""], [3, true, 692, ""], [4, true, 1049, ""], [5, true, 636, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,2,5,3,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3147, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3335}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-29 05:07:11", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 65], ["search", "hub", 602], ["movies", "movies", 1370], ["tv", "tv", 1095], ["live", "live", 3100], ["radio", "radio", 8098], ["youtube", "youtube", 1685], ["telegram", "telegram", 257], ["library", "library", 1862], ["catalog", "catalog", 1370], ["browse", "browse", 7371], ["topics", "topics", 125], ["watch", "watch", 768], ["hub", "hub", 602], ["find", "find", 101], ["mysources", "mysources", 346], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 187], ["drive`
- PASS torrent engine: loads and answers: `{"abi": "x86_64", "answer": {"error": "timeout", "hash": "0123456789abcdef0123456789abcdef01234567", "peers": 0, "v": 1}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 540, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## tablet / bundled - OK  ({"api": "30", "abi": "x86_64", "model": "sdk_gphone_x86_64", "characteristics": "emulator", "webview": "83.0.4103.106", "leanback": false})
- PASS app starts (debug build): `{"pid": "6521", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1465\nWaitTime: 1469\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.17.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86_64 Build/RSR1.240422.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/83.0.4103.106 Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "tablet", "dev": "foldable", "bigint": true, "ws": true, "w": 1280, "h": 820}`
- PASS built-in copy shown (web of this commit): `{"want": "11.17.0", "got": "11.17.0"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 4, 3, 2, 5], "dcs": [[1, true, 418, ""], [2, true, 1083, ""], [3, true, 613, ""], [4, true, 609, ""], [5, true, 1090, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,4,3,2,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2178, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2283}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-29 05:08:55", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 625], ["movies", "movies", 1382], ["tv", "tv", 1107], ["live", "live", 3108], ["radio", "radio", 8007], ["youtube", "youtube", 1670], ["telegram", "telegram", 271], ["library", "library", 1871], ["catalog", "catalog", 1382], ["browse", "browse", 5774], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 625], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drive`
- PASS torrent engine: loads and answers: `{"abi": "x86_64", "answer": {"error": "timeout", "hash": "0123456789abcdef0123456789abcdef01234567", "peers": 0, "v": 1}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 649, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## tablet / live - OK  ({"api": "30", "abi": "x86_64", "model": "sdk_gphone_x86_64", "characteristics": "emulator", "webview": "83.0.4103.106", "leanback": false})
- PASS app starts (debug build): `{"pid": "3575", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 2802\nWaitTime: 2813\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.17.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86_64 Build/RSR1.240422.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/83.0.4103.106 Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "tablet", "dev": "foldable", "bigint": true, "ws": true, "w": 1280, "h": 820}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 3, 4, 2, 5], "dcs": [[1, true, 349, ""], [2, true, 923, ""], [3, true, 485, ""], [4, true, 502, ""], [5, true, 1055, ""]], "checks": [["browser", true, ""], ["clock", true, "1"], ["net", true, ""], ["tg", true, "1,3,4,2,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 4587, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 4686}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-29 05:06:51", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 625], ["movies", "movies", 1382], ["tv", "tv", 1107], ["live", "live", 3108], ["radio", "radio", 8007], ["youtube", "youtube", 1660], ["telegram", "telegram", 271], ["library", "library", 1871], ["catalog", "catalog", 1382], ["browse", "browse", 5774], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 625], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drive`
- PASS torrent engine: loads and answers: `{"abi": "x86_64", "answer": {"error": "timeout", "hash": "0123456789abcdef0123456789abcdef01234567", "peers": 0, "v": 1}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 649, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## tv / bundled - OK  ({"api": "30", "abi": "x86", "model": "AOSP TV on x86", "characteristics": "emulator", "webview": "90.0.4430.91", "leanback": true})
- PASS app starts (debug build): `{"pid": "5374", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 852\nWaitTime: 858\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.17.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; AOSP TV on x86 Build/RTU1.221129.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/90.0.4430.91 Mobile Safari/537.36 Android TV TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "tv", "dev": "tv", "bigint": true, "ws": true, "w": 960, "h": 540}`
- PASS built-in copy shown (web of this commit): `{"want": "11.17.0", "got": "11.17.0"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 4, 5, 3, 2], "dcs": [[1, true, 737, ""], [2, true, 1638, ""], [3, true, 1423, ""], [4, true, 842, ""], [5, true, 984, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,4,5,3,2"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3211, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3379}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-29 05:09:17", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.5, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 625], ["movies", "movies", 1382], ["tv", "tv", 1107], ["live", "live", 3108], ["radio", "radio", 8055], ["youtube", "youtube", 1661], ["telegram", "telegram", 271], ["library", "library", 1871], ["catalog", "catalog", 1382], ["browse", "browse", 7017], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 625], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drive`
- PASS torrent engine: loads and answers: `{"abi": "x86", "answer": {"error": "engine_error", "v": 0}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 545, "telegram": true, "state": "off"}`
- PASS TV: the page uses its TV layout: `{"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}`
- PASS TV: the D-pad moves a focus that is on screen and marked: `[{"hash": "#/movies", "shell": "tv", "el": "a.tile \"New\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Documentary\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"En nombre de otro2026\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"Dune: Part Two2024 · ★ 8\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"En nombre de otro2026`
- PASS TV: OK opens a movie and Back comes back to the list, focus on screen: `{"cards": {"card": true, "el": true}, "before": {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}, "after": {"hash": "#/catalog/m=movie&v=cine&title=cat_popular&cat=top", "shell": "tv", "el": "button.card \"Ray Gunn2026 · ★ 7.5\"", "inView": true, "mark": true}, "back": {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}}`
- PASS no crash in logcat: `""`

## tv / live - OK  ({"api": "30", "abi": "x86", "model": "AOSP TV on x86", "characteristics": "emulator", "webview": "90.0.4430.91", "leanback": true})
- PASS app starts (debug build): `{"pid": "3092", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1410\nWaitTime: 1412\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.17.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; AOSP TV on x86 Build/RTU1.221129.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/90.0.4430.91 Mobile Safari/537.36 Android TV TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "tv", "dev": "tv", "bigint": true, "ws": true, "w": 960, "h": 540}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 3, 2, 4, 5], "dcs": [[1, true, 428, ""], [2, true, 5006, ""], [3, true, 760, ""], [4, true, 5008, ""], [5, true, 5008, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,3,2,4,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2754, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2990}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-29 05:07:09", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.6, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 625], ["movies", "movies", 1382], ["tv", "tv", 1107], ["live", "live", 3108], ["radio", "radio", 8055], ["youtube", "youtube", 1644], ["telegram", "telegram", 271], ["library", "library", 1871], ["catalog", "catalog", 1382], ["browse", "browse", 7017], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 625], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drive`
- PASS torrent engine: loads and answers: `{"abi": "x86", "answer": {"error": "engine_error", "v": 0}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 545, "telegram": true, "state": "off"}`
- PASS TV: the page uses its TV layout: `{"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}`
- PASS TV: the D-pad moves a focus that is on screen and marked: `[{"hash": "#/movies", "shell": "tv", "el": "a.tile \"New\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Documentary\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"En nombre de otro2026\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"Dune: Part Two2024 · ★ 8\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"En nombre de otro2026`
- PASS TV: OK opens a movie and Back comes back to the list, focus on screen: `{"cards": {"card": true, "el": true}, "before": {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}, "after": {"hash": "#/catalog/m=movie&v=cine&title=cat_popular&cat=top", "shell": "tv", "el": "button.card \"Ray Gunn2026 · ★ 7.5\"", "inView": true, "mark": true}, "back": {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

network checks really passed on: {"Telegram: diagnose() - browser, clock, network, DCs": ["tablet/live", "tablet/bundled", "phone/live", "phone/bundled", "tv/live", "tv/bundled"], "Telegram: MTProto connect + auth key + server answer": ["tablet/live", "tablet/bundled", "phone/live", "phone/bundled", "tv/live", "tv/bundled"]}
