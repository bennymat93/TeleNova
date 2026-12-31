# Android CI report

run: https://github.com/bennymat93/TeleNova/actions/runs/52997891735
commit: ddcbebf4, signed: true, emulator jobs: success, version: 11.18.1

## android7 / bundled - OK  ({"api": "24", "abi": "x86", "model": "Android SDK built for x86", "characteristics": "emulator", "webview": "53.0.2785.124", "leanback": false})
- PASS app starts (debug build): `{"pid": "5049", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 1430\nTotalTime: 1430\nWaitTime: 1527\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.18.1", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 7.0; Android SDK built for x86 Build/NYC; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": true, "appVer": "11.16.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS old WebView: the app's shell runs before the page's scripts: `{"early": true, "ua": "Mozilla/5.0 (Linux; Android 7.0; Android SDK built for x86 Build/NYC; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug"}`
- PASS built-in copy shown (web of this commit): `{"want": "11.18.1", "got": "11.18.1"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 3, 4, 2, 5], "dcs": [[1, true, 243, ""], [2, true, 896, ""], [3, true, 409, ""], [4, true, 469, ""], [5, true, 954, ""]], "checks": [["browser", true, ""], ["clock", true, ""], ["net", true, ""], ["tg", true, "1,3,4,2,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2430, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2548}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-31 17:26:31", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.2, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 615], ["movies", "movies", 1464], ["tv", "tv", 1129], ["live", "live", 3051], ["radio", "radio", 438], ["youtube", "youtube", 1990], ["telegram", "telegram", 258], ["library", "library", 1907], ["catalog", "catalog", 976], ["browse", "browse", 168], ["topics", "topics", 138], ["watch", "watch", 768], ["hub", "hub", 615], ["find", "find", 112], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drives",`
- PASS torrent engine: loads and answers: `{"abi": "x86", "answer": {"error": "engine_error", "v": 0}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 381, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## android7 / live - OK  ({"api": "24", "abi": "x86", "model": "Android SDK built for x86", "characteristics": "emulator", "webview": "53.0.2785.124", "leanback": false})
- PASS app starts (debug build): `{"pid": "4183", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 1746\nTotalTime: 1746\nWaitTime: 1801\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.18.1", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 7.0; Android SDK built for x86 Build/NYC; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": true, "appVer": "11.16.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 1, 4, 5, 2], "dcs": [[1, true, 741, ""], [2, true, 1311, ""], [3, true, 569, ""], [4, true, 821, ""], [5, true, 1305, ""]], "checks": [["browser", true, ""], ["clock", true, ""], ["net", true, ""], ["tg", true, "3,1,4,5,2"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2925, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3047}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-31 17:24:18", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 615], ["movies", "movies", 976], ["tv", "tv", 1129], ["live", "live", 3051], ["radio", "radio", 438], ["youtube", "youtube", 1811], ["telegram", "telegram", 258], ["library", "library", 1907], ["catalog", "catalog", 976], ["browse", "browse", 168], ["topics", "topics", 138], ["watch", "watch", 768], ["hub", "hub", 615], ["find", "find", 112], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drives", `
- PASS torrent engine: loads and answers: `{"abi": "x86", "answer": {"error": "engine_error", "v": 0}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 381, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## android9 / bundled - OK  ({"api": "28", "abi": "x86", "model": "AOSP on IA Emulator", "characteristics": "emulator", "webview": "69.0.3497.100", "leanback": false})
- PASS app starts (debug build): `{"pid": "6284", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 1849\nTotalTime: 1849\nWaitTime: 1884\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.18.1", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": true, "appVer": "11.16.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS old WebView: the app's shell runs before the page's scripts: `{"early": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug"}`
- PASS built-in copy shown (web of this commit): `{"want": "11.18.1", "got": "11.18.1"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 1, 2, 4, 5], "dcs": [[1, true, 752, ""], [2, true, 777, ""], [3, true, 514, ""], [4, true, 1186, ""], [5, true, 1258, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,1,2,4,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2710, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2814}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-31 17:26:36", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.2, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 615], ["movies", "movies", 976], ["tv", "tv", 867], ["live", "live", 3051], ["radio", "radio", 8280], ["youtube", "youtube", 1998], ["telegram", "telegram", 258], ["library", "library", 1907], ["catalog", "catalog", 976], ["browse", "browse", 2022], ["topics", "topics", 138], ["watch", "watch", 768], ["hub", "hub", 615], ["find", "find", 112], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drives",`
- PASS torrent engine: loads and answers: `{"abi": "x86", "answer": {"error": "engine_error", "v": 0}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 610, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## android9 / live - OK  ({"api": "28", "abi": "x86", "model": "AOSP on IA Emulator", "characteristics": "emulator", "webview": "69.0.3497.100", "leanback": false})
- PASS app starts (debug build): `{"pid": "3558", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 2116\nTotalTime: 2116\nWaitTime: 2355\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.18.1", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": true, "appVer": "11.16.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 4, 3, 2, 5], "dcs": [[1, true, 665, ""], [2, true, 1333, ""], [3, true, 1080, ""], [4, true, 901, ""], [5, true, 1453, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,4,3,2,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3842, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 4419}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-31 17:24:20", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.5, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 615], ["movies", "movies", 976], ["tv", "tv", 867], ["live", "live", 3051], ["radio", "radio", 8280], ["youtube", "youtube", 1917], ["telegram", "telegram", 258], ["library", "library", 1907], ["catalog", "catalog", 976], ["browse", "browse", 2022], ["topics", "topics", 138], ["watch", "watch", 768], ["hub", "hub", 615], ["find", "find", 112], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drives",`
- PASS torrent engine: loads and answers: `{"abi": "x86", "answer": {"error": "engine_error", "v": 0}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 610, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## car / bundled - OK  ({"api": "33", "abi": "x86_64", "model": "Android SDK built for x86_64", "characteristics": "automotive", "webview": "123.0.6312.99", "leanback": false})
- PASS app starts (debug build): `{"pid": "6125", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1521\nWaitTime: 1522\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.18.1", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 13; Android SDK built for x86_64 Build/TEA1.250515.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/123.0.6312.99 Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "tablet", "dev": "automotive_os", "bigint": true, "ws": true, "w": 1024, "h": 596}`
- PASS built-in copy shown (web of this commit): `{"want": "11.18.1", "got": "11.18.1"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 2, 1, 5, 4], "dcs": [[1, true, 707, ""], [2, true, 595, ""], [3, true, 479, ""], [4, true, 1223, ""], [5, true, 869, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,2,1,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2853, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2985}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-31 17:27:15", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.2, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 625], ["movies", "movies", 1431], ["tv", "tv", 1107], ["live", "live", 3097], ["radio", "radio", 8189], ["youtube", "youtube", 1806], ["telegram", "telegram", 271], ["library", "library", 1871], ["catalog", "catalog", 1431], ["browse", "browse", 7571], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 625], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drive`
- PASS torrent engine: loads and answers: `{"abi": "x86_64", "answer": {"error": "timeout", "hash": "0123456789abcdef0123456789abcdef01234567", "peers": 0, "v": 1}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 649, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## car / live - OK  ({"api": "33", "abi": "x86_64", "model": "Android SDK built for x86_64", "characteristics": "automotive", "webview": "123.0.6312.99", "leanback": false})
- PASS app starts (debug build): `{"pid": "5296", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1655\nWaitTime: 1675\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.18.1", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 13; Android SDK built for x86_64 Build/TEA1.250515.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/123.0.6312.99 Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "tablet", "dev": "automotive_os", "bigint": true, "ws": true, "w": 1024, "h": 596}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 4, 1, 5, 2], "dcs": [[1, true, 534, ""], [2, true, 931, ""], [3, true, 357, ""], [4, true, 485, ""], [5, true, 805, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,4,1,5,2"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2087, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2272}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-31 17:25:10", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 625], ["movies", "movies", 962], ["tv", "tv", 1107], ["live", "live", 3097], ["radio", "radio", 8189], ["youtube", "youtube", 1962], ["telegram", "telegram", 271], ["library", "library", 1871], ["catalog", "catalog", 1431], ["browse", "browse", 7571], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 625], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drives`
- PASS torrent engine: loads and answers: `{"abi": "x86_64", "answer": {"error": "timeout", "hash": "0123456789abcdef0123456789abcdef01234567", "peers": 0, "v": 1}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 649, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## phone / bundled - OK  ({"api": "35", "abi": "x86_64", "model": "sdk_gphone64_x86_64", "characteristics": "emulator", "webview": "124.0.6367.219", "leanback": false})
- PASS app starts (debug build): `{"pid": "4919", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1285\nWaitTime: 1300\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.18.1", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 15; sdk_gphone64_x86_64 Build/AE3A.240806.043; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.219 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 842}`
- PASS built-in copy shown (web of this commit): `{"want": "11.18.1", "got": "11.18.1"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 1, 2, 5, 4], "dcs": [[1, true, 788, ""], [2, true, 792, ""], [3, true, 524, ""], [4, true, 1260, ""], [5, true, 881, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,1,2,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2778, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2917}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-31 17:25:49", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.1, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 65], ["search", "hub", 607], ["movies", "movies", 1424], ["tv", "tv", 1100], ["live", "live", 3089], ["radio", "radio", 8178], ["youtube", "youtube", 1975], ["telegram", "telegram", 257], ["library", "library", 1862], ["catalog", "catalog", 1424], ["browse", "browse", 7556], ["topics", "topics", 130], ["watch", "watch", 768], ["hub", "hub", 607], ["find", "find", 113], ["mysources", "mysources", 346], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 187], ["drive`
- PASS torrent engine: loads and answers: `{"abi": "x86_64", "answer": {"error": "timeout", "hash": "0123456789abcdef0123456789abcdef01234567", "peers": 0, "v": 1}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 540, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## phone / live - OK  ({"api": "35", "abi": "x86_64", "model": "sdk_gphone64_x86_64", "characteristics": "emulator", "webview": "124.0.6367.219", "leanback": false})
- PASS app starts (debug build): `{"pid": "3188", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 3588\nWaitTime: 3619\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.18.1", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 15; sdk_gphone64_x86_64 Build/AE3A.240806.043; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.219 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 842}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 1, 4, 5, 2], "dcs": [[1, true, 404, ""], [2, true, 883, ""], [3, true, 216, ""], [4, true, 467, ""], [5, true, 590, ""]], "checks": [["browser", true, ""], ["clock", true, "1"], ["net", true, ""], ["tg", true, "3,1,4,5,2"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2313, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2509}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-31 17:23:48", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.4, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 65], ["search", "hub", 607], ["movies", "movies", 955], ["tv", "tv", 1100], ["live", "live", 3089], ["radio", "radio", 8178], ["youtube", "youtube", 1776], ["telegram", "telegram", 257], ["library", "library", 1862], ["catalog", "catalog", 1424], ["browse", "browse", 7556], ["topics", "topics", 130], ["watch", "watch", 768], ["hub", "hub", 607], ["find", "find", 113], ["mysources", "mysources", 346], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 187], ["drives`
- PASS torrent engine: loads and answers: `{"abi": "x86_64", "answer": {"error": "timeout", "hash": "0123456789abcdef0123456789abcdef01234567", "peers": 0, "v": 1}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 540, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## tablet / bundled - OK  ({"api": "30", "abi": "x86_64", "model": "sdk_gphone_x86_64", "characteristics": "emulator", "webview": "83.0.4103.106", "leanback": false})
- PASS app starts (debug build): `{"pid": "6772", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1695\nWaitTime: 1696\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.18.1", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86_64 Build/RSR1.240422.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/83.0.4103.106 Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "tablet", "dev": "foldable", "bigint": true, "ws": true, "w": 1280, "h": 820}`
- PASS built-in copy shown (web of this commit): `{"want": "11.18.1", "got": "11.18.1"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 4, 3, 5, 2], "dcs": [[1, true, 906, ""], [2, true, 1233, ""], [3, true, 910, ""], [4, true, 909, ""], [5, true, 1179, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,4,3,5,2"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2972, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3093}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-31 17:26:28", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.1, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 625], ["movies", "movies", 962], ["tv", "tv", 853], ["live", "live", 3097], ["radio", "radio", 8087], ["youtube", "youtube", 2113], ["telegram", "telegram", 271], ["library", "library", 1871], ["catalog", "catalog", 1431], ["browse", "browse", 5907], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 625], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drives"`
- PASS torrent engine: loads and answers: `{"abi": "x86_64", "answer": {"error": "timeout", "hash": "0123456789abcdef0123456789abcdef01234567", "peers": 0, "v": 1}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 649, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## tablet / live - OK  ({"api": "30", "abi": "x86_64", "model": "sdk_gphone_x86_64", "characteristics": "emulator", "webview": "83.0.4103.106", "leanback": false})
- PASS app starts (debug build): `{"pid": "3281", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 2549\nWaitTime: 2553\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.18.1", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86_64 Build/RSR1.240422.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/83.0.4103.106 Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "tablet", "dev": "foldable", "bigint": true, "ws": true, "w": 1280, "h": 820}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 3, 5, 4], "dcs": [[1, true, 676, ""], [2, true, 774, ""], [3, true, 779, ""], [4, true, 1151, ""], [5, true, 1067, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,2,3,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 4944, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 5083}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-31 17:24:18", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 625], ["movies", "movies", 962], ["tv", "tv", 853], ["live", "live", 3097], ["radio", "radio", 8087], ["youtube", "youtube", 1776], ["telegram", "telegram", 271], ["library", "library", 1871], ["catalog", "catalog", 962], ["browse", "browse", 5907], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 625], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drives",`
- PASS torrent engine: loads and answers: `{"abi": "x86_64", "answer": {"error": "timeout", "hash": "0123456789abcdef0123456789abcdef01234567", "peers": 0, "v": 1}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 649, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## tv / bundled - OK  ({"api": "30", "abi": "x86", "model": "AOSP TV on x86", "characteristics": "emulator", "webview": "90.0.4430.91", "leanback": true})
- PASS app starts (debug build): `{"pid": "4752", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 899\nWaitTime: 900\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.18.1", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; AOSP TV on x86 Build/RTU1.221129.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/90.0.4430.91 Mobile Safari/537.36 Android TV TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "tv", "dev": "tv", "bigint": true, "ws": true, "w": 960, "h": 540}`
- PASS built-in copy shown (web of this commit): `{"want": "11.18.1", "got": "11.18.1"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 3, 5, 4], "dcs": [[1, true, 776, ""], [2, true, 902, ""], [3, true, 1358, ""], [4, true, 1508, ""], [5, true, 1456, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,2,3,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2416, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2554}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-31 17:26:05", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 625], ["movies", "movies", 1431], ["tv", "tv", 1107], ["live", "live", 3097], ["radio", "radio", 8135], ["youtube", "youtube", 1770], ["telegram", "telegram", 271], ["library", "library", 1871], ["catalog", "catalog", 1431], ["browse", "browse", 7196], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 625], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drive`
- PASS torrent engine: loads and answers: `{"abi": "x86", "answer": {"error": "engine_error", "v": 0}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 545, "telegram": true, "state": "off"}`
- PASS TV: the page uses its TV layout: `{"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}`
- PASS TV: the D-pad moves a focus that is on screen and marked: `[{"hash": "#/movies", "shell": "tv", "el": "a.tile \"New\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Documentary\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"Dune2021 · ★ 8.0\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"En nombre de otro2026\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"Dune2021 · ★ 8.0\"", "inView"`
- PASS TV: OK opens a movie and Back comes back to the list, focus on screen: `{"cards": {"card": true, "el": true}, "before": {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}, "after": {"hash": "#/catalog/m=movie&v=cine&title=cat_popular&cat=top", "shell": "tv", "el": "button.card \"The Further Mis-Adventur\"", "inView": true, "mark": true}, "back": {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}}`
- PASS no crash in logcat: `""`

## tv / live - OK  ({"api": "30", "abi": "x86", "model": "AOSP TV on x86", "characteristics": "emulator", "webview": "90.0.4430.91", "leanback": true})
- PASS app starts (debug build): `{"pid": "3063", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1232\nWaitTime: 1234\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.18.1", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; AOSP TV on x86 Build/RTU1.221129.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/90.0.4430.91 Mobile Safari/537.36 Android TV TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "tv", "dev": "tv", "bigint": true, "ws": true, "w": 960, "h": 540}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [5, 4, 1, 2, 3], "dcs": [[1, true, 5004, ""], [2, true, 5009, ""], [3, true, 5009, ""], [4, true, 1328, ""], [5, true, 1028, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "5,4,1,2,3"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2432, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2607}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-31 17:23:42", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 4.1, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 625], ["movies", "movies", 962], ["tv", "tv", 853], ["live", "live", 3097], ["radio", "radio", 20], ["youtube", "youtube", 1923], ["telegram", "telegram", 271], ["library", "library", 1871], ["catalog", "catalog", 1431], ["browse", "browse", 7196], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 625], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drives", `
- PASS torrent engine: loads and answers: `{"abi": "x86", "answer": {"error": "engine_error", "v": 0}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 545, "telegram": true, "state": "off"}`
- PASS TV: the page uses its TV layout: `{"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}`
- PASS TV: the D-pad moves a focus that is on screen and marked: `[{"hash": "#/movies", "shell": "tv", "el": "a.tile \"New\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Documentary\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"Dune2021 · ★ 8.0\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"En nombre de otro2026\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"Dune2021 · ★ 8.0\"", "inView"`
- PASS TV: OK opens a movie and Back comes back to the list, focus on screen: `{"cards": {"card": true, "el": true}, "before": {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}, "after": {"hash": "#/catalog/m=movie&v=cine&title=cat_popular&cat=top", "shell": "tv", "el": "button.card \"The Further Mis-Adventur\"", "inView": true, "mark": true}, "back": {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

network checks really passed on: {"Telegram: diagnose() - browser, clock, network, DCs": ["tablet/bundled", "tablet/live", "phone/bundled", "phone/live", "tv/bundled", "tv/live"], "Telegram: MTProto connect + auth key + server answer": ["tablet/bundled", "tablet/live", "phone/bundled", "phone/live", "tv/bundled", "tv/live"]}
