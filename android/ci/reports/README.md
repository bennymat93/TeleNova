# Android CI report

run: https://github.com/bennymat93/TeleNova/actions/runs/51230883007
commit: 3e65f231, signed: true, emulator jobs: success, version: 11.14.5

## android7 / bundled - OK  ({"api": "24", "abi": "x86", "model": "Android SDK built for x86", "characteristics": "emulator", "webview": "53.0.2785.124", "leanback": false})
- PASS app starts (debug build): `{"pid": "4919", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 985\nTotalTime: 985\nWaitTime: 1060\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.14.5", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 7.0; Android SDK built for x86 Build/NYC; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.14.3-debug BNStream/11.14.3-debug", "dataShell": "phone", "dev": "", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS built-in copy shown (web of this commit): `{"want": "11.14.5", "got": "11.14.5"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 3, 5, 4], "dcs": [[1, true, 798, ""], [2, true, 1103, ""], [3, true, 1135, ""], [4, true, 1752, ""], [5, true, 1296, ""]], "checks": [["browser", true, ""], ["clock", true, ""], ["net", true, ""], ["tg", true, "1,2,3,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2864, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3052}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-23 03:51:57", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 283], ["movies", "movies", 1392], ["tv", "tv", 1169], ["live", "live", 3027], ["radio", "radio", 438], ["youtube", "youtube", 1594], ["telegram", "telegram", 210], ["library", "library", 1907], ["catalog", "catalog", 1392], ["browse", "browse", 168], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 283], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drives"`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 381, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## android7 / live - OK  ({"api": "24", "abi": "x86", "model": "Android SDK built for x86", "characteristics": "emulator", "webview": "53.0.2785.124", "leanback": false})
- PASS app starts (debug build): `{"pid": "3993", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 1104\nTotalTime: 1104\nWaitTime: 1108\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.14.5", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 7.0; Android SDK built for x86 Build/NYC; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.14.3-debug BNStream/11.14.3-debug", "dataShell": "phone", "dev": "", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 3, 5, 4], "dcs": [[1, true, 1163, ""], [2, true, 1463, ""], [3, true, 1545, ""], [4, true, 2112, ""], [5, true, 1676, ""]], "checks": [["browser", true, ""], ["clock", true, ""], ["net", true, ""], ["tg", true, "1,2,3,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3150, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3314}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-23 03:49:58", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.5, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 283], ["movies", "movies", 1392], ["tv", "tv", 1169], ["live", "live", 3023], ["radio", "radio", 438], ["youtube", "youtube", 1647], ["telegram", "telegram", 210], ["library", "library", 1907], ["catalog", "catalog", 1392], ["browse", "browse", 168], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 283], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drives"`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 381, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## android9 / bundled - FAILED  ({"api": "28", "abi": "x86", "model": "AOSP on IA Emulator", "characteristics": "emulator", "webview": "69.0.3497.100", "leanback": false})
- PASS app starts (debug build): `{"pid": "6292", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 2380\nTotalTime: 2380\nWaitTime: 2599\nComplete", "log": ""}`
- FAIL page loads in the app: `{"ready": true, "web": "11.14.5", "android": false, "native": false, "shell": false, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.14.3-debug BNStream/11.14.3-debug", "dataShell": "phone", "dev": "", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS built-in copy shown (web of this commit): `{"want": "11.14.5", "got": "11.14.5"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 2, 5, 1, 4], "dcs": [[1, true, 1486, ""], [2, true, 1342, ""], [3, true, 1101, ""], [4, true, 2004, ""], [5, true, 1434, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,2,5,1,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3390, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3547}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-23 03:52:48", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.5, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 283], ["movies", "movies", 1392], ["tv", "tv", 1169], ["live", "live", 3027], ["radio", "radio", 7928], ["youtube", "youtube", 1821], ["telegram", "telegram", 210], ["library", "library", 1907], ["catalog", "catalog", 1392], ["browse", "browse", 2025], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 283], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 610, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## android9 / live - OK  ({"api": "28", "abi": "x86", "model": "AOSP on IA Emulator", "characteristics": "emulator", "webview": "69.0.3497.100", "leanback": false})
- PASS app starts (debug build): `{"pid": "3299", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 3025\nTotalTime: 3025\nWaitTime: 3152\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.14.5", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.14.3-debug BNStream/11.14.3-debug", "dataShell": "phone", "dev": "", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [2, 1, 3, 5, 4], "dcs": [[1, true, 1023, ""], [2, true, 1011, ""], [3, true, 1357, ""], [4, true, 1654, ""], [5, true, 1378, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "2,1,3,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 7483, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 7691}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-23 03:50:18", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.8, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 283], ["movies", "movies", 904], ["tv", "tv", 1169], ["live", "live", 3023], ["radio", "radio", 7928], ["youtube", "youtube", 1594], ["telegram", "telegram", 210], ["library", "library", 1907], ["catalog", "catalog", 1392], ["browse", "browse", 2025], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 283], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drives`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 610, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## phone / bundled - OK  ({"api": "35", "abi": "x86_64", "model": "sdk_gphone64_x86_64", "characteristics": "emulator", "webview": "124.0.6367.219", "leanback": false})
- PASS app starts (debug build): `{"pid": "4685", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 2105\nWaitTime: 2107\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.14.5", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 15; sdk_gphone64_x86_64 Build/AE3A.240806.043; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.219 Mobile Safari/537.36 TeleNovaApp/11.14.3-debug BNStream/11.14.3-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 842}`
- PASS built-in copy shown (web of this commit): `{"want": "11.14.5", "got": "11.14.5"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 3, 5, 4], "dcs": [[1, true, 758, ""], [2, true, 813, ""], [3, true, 900, ""], [4, true, 1406, ""], [5, true, 986, ""]], "checks": [["browser", true, ""], ["clock", true, "1"], ["net", true, ""], ["tg", true, "1,2,3,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2599, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2743}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-23 03:52:11", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 65], ["search", "hub", 275], ["movies", "movies", 1352], ["tv", "tv", 1140], ["live", "live", 3069], ["radio", "radio", 7835], ["youtube", "youtube", 1577], ["telegram", "telegram", 209], ["library", "library", 1862], ["catalog", "catalog", 1352], ["browse", "browse", 7371], ["topics", "topics", 125], ["watch", "watch", 768], ["hub", "hub", 275], ["find", "find", 101], ["mysources", "mysources", 346], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 187], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 540, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## phone / live - OK  ({"api": "35", "abi": "x86_64", "model": "sdk_gphone64_x86_64", "characteristics": "emulator", "webview": "124.0.6367.219", "leanback": false})
- PASS app starts (debug build): `{"pid": "3114", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 5159\nWaitTime: 5167\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.14.5", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 15; sdk_gphone64_x86_64 Build/AE3A.240806.043; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.219 Mobile Safari/537.36 TeleNovaApp/11.14.3-debug BNStream/11.14.3-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 842}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 3, 5, 4], "dcs": [[1, true, 410, ""], [2, true, 683, ""], [3, true, 684, ""], [4, true, 1119, ""], [5, true, 784, ""]], "checks": [["browser", true, ""], ["clock", true, "1"], ["net", true, ""], ["tg", true, "1,2,3,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3496, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3703}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-23 03:50:09", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.1, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 65], ["search", "hub", 275], ["movies", "movies", 1352], ["tv", "tv", 1140], ["live", "live", 3065], ["radio", "radio", 7835], ["youtube", "youtube", 1560], ["telegram", "telegram", 209], ["library", "library", 1862], ["catalog", "catalog", 1352], ["browse", "browse", 7371], ["topics", "topics", 125], ["watch", "watch", 768], ["hub", "hub", 275], ["find", "find", 101], ["mysources", "mysources", 346], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 187], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 540, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## tablet / bundled - OK  ({"api": "30", "abi": "x86_64", "model": "sdk_gphone_x86_64", "characteristics": "emulator", "webview": "83.0.4103.106", "leanback": false})
- PASS app starts (debug build): `{"pid": "6605", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1471\nWaitTime: 1474\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.14.5", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86_64 Build/RSR1.240422.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/83.0.4103.106 Safari/537.36 TeleNovaApp/11.14.3-debug BNStream/11.14.3-debug", "dataShell": "tablet", "dev": "foldable", "bigint": true, "ws": true, "w": 1280, "h": 820}`
- PASS built-in copy shown (web of this commit): `{"want": "11.14.5", "got": "11.14.5"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 1, 2, 5, 4], "dcs": [[1, true, 702, ""], [2, true, 738, ""], [3, true, 468, ""], [4, true, 1263, ""], [5, true, 1021, ""]], "checks": [["browser", true, ""], ["clock", true, "-1"], ["net", true, ""], ["tg", true, "3,1,2,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2777, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2904}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-23 03:51:55", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.1, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 1364], ["tv", "tv", 1152], ["live", "live", 3077], ["radio", "radio", 7744], ["youtube", "youtube", 1795], ["telegram", "telegram", 223], ["library", "library", 1871], ["catalog", "catalog", 1364], ["browse", "browse", 5774], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 649, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## tablet / live - OK  ({"api": "30", "abi": "x86_64", "model": "sdk_gphone_x86_64", "characteristics": "emulator", "webview": "83.0.4103.106", "leanback": false})
- PASS app starts (debug build): `{"pid": "3557", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 2326\nWaitTime: 2335\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.14.5", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86_64 Build/RSR1.240422.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/83.0.4103.106 Safari/537.36 TeleNovaApp/11.14.3-debug BNStream/11.14.3-debug", "dataShell": "tablet", "dev": "foldable", "bigint": true, "ws": true, "w": 1280, "h": 820}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 3, 2, 5, 4], "dcs": [[1, true, 345, ""], [2, true, 601, ""], [3, true, 563, ""], [4, true, 1133, ""], [5, true, 913, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,3,2,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3161, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3293}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-23 03:50:02", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 1364], ["tv", "tv", 1152], ["live", "live", 3073], ["radio", "radio", 7744], ["youtube", "youtube", 1632], ["telegram", "telegram", 223], ["library", "library", 1871], ["catalog", "catalog", 1364], ["browse", "browse", 5774], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 649, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## tv / bundled - OK  ({"api": "30", "abi": "x86", "model": "AOSP TV on x86", "characteristics": "emulator", "webview": "90.0.4430.91", "leanback": true})
- PASS app starts (debug build): `{"pid": "5226", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 886\nWaitTime: 888\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.14.5", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; AOSP TV on x86 Build/RTU1.221129.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/90.0.4430.91 Mobile Safari/537.36 Android TV TeleNovaApp/11.14.3-debug BNStream/11.14.3-debug", "dataShell": "tv", "dev": "tv", "bigint": true, "ws": true, "w": 960, "h": 540}`
- PASS built-in copy shown (web of this commit): `{"want": "11.14.5", "got": "11.14.5"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 1, 4, 5, 2], "dcs": [[1, true, 481, ""], [2, true, 1447, ""], [3, true, 293, ""], [4, true, 597, ""], [5, true, 1138, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,1,4,5,2"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2473, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2570}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-23 03:52:01", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 1364], ["tv", "tv", 1152], ["live", "live", 3077], ["radio", "radio", 7792], ["youtube", "youtube", 1610], ["telegram", "telegram", 223], ["library", "library", 1871], ["catalog", "catalog", 895], ["browse", "browse", 7017], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drives`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 545, "telegram": true, "state": "off"}`
- PASS TV: the page uses its TV layout: `{"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}`
- PASS TV: the D-pad moves a focus that is on screen and marked: `[{"hash": "#/movies", "shell": "tv", "el": "a.tile \"New\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Documentary\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"En nombre de otro2026\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"Dune: Part Two2024 · ★ 8\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"En nombre de otro2026`
- PASS TV: OK opens a movie and Back comes back to the list, focus on screen: `{"cards": {"card": true, "el": true}, "before": {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}, "after": {"hash": "#/catalog/m=movie&v=cine&title=cat_popular&cat=top", "shell": "tv", "el": "button.card \"Ray Gunn2026\"", "inView": true, "mark": true}, "back": {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}}`
- PASS no crash in logcat: `""`

## tv / live - OK  ({"api": "30", "abi": "x86", "model": "AOSP TV on x86", "characteristics": "emulator", "webview": "90.0.4430.91", "leanback": true})
- PASS app starts (debug build): `{"pid": "2935", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1094\nWaitTime: 1096\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.14.5", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; AOSP TV on x86 Build/RTU1.221129.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/90.0.4430.91 Mobile Safari/537.36 Android TV TeleNovaApp/11.14.3-debug BNStream/11.14.3-debug", "dataShell": "tv", "dev": "tv", "bigint": true, "ws": true, "w": 960, "h": 540}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 5, 3, 4], "dcs": [[1, true, 229, ""], [2, true, 5001, ""], [3, true, 5002, ""], [4, true, 5002, ""], [5, true, 5001, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,2,5,3,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2388, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2492}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-23 03:49:42", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.6, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 895], ["tv", "tv", 1152], ["live", "live", 3073], ["radio", "radio", 7792], ["youtube", "youtube", 1632], ["telegram", "telegram", 223], ["library", "library", 1871], ["catalog", "catalog", 1364], ["browse", "browse", 7017], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drives`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 545, "telegram": true, "state": "off"}`
- PASS TV: the page uses its TV layout: `{"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}`
- PASS TV: the D-pad moves a focus that is on screen and marked: `[{"hash": "#/movies", "shell": "tv", "el": "a.tile \"New\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Documentary\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"En nombre de otro2026\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"Dune: Part Two2024 · ★ 8\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"En nombre de otro2026`
- PASS TV: OK opens a movie and Back comes back to the list, focus on screen: `{"cards": {"card": true, "el": true}, "before": {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}, "after": {"hash": "#/catalog/m=movie&v=cine&title=cat_popular&cat=top", "shell": "tv", "el": "button.card \"Ray Gunn2026\"", "inView": true, "mark": true}, "back": {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

network checks really passed on: {"Telegram: diagnose() - browser, clock, network, DCs": ["tablet/live", "tablet/bundled", "phone/live", "phone/bundled", "tv/live", "tv/bundled"], "Telegram: MTProto connect + auth key + server answer": ["tablet/live", "tablet/bundled", "phone/live", "phone/bundled", "tv/live", "tv/bundled"]}
