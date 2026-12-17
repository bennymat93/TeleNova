# Android CI report

run: https://github.com/bennymat93/TeleNova/actions/runs/50012106182
commit: 7c4b6b66, signed: true, emulator jobs: success, version: 11.9.0

## android7 / bundled - OK  ({"api": "24", "abi": "x86", "model": "Android SDK built for x86", "characteristics": "emulator", "webview": "53.0.2785.124"})
- PASS app starts (debug build): `{"pid": "5046", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 1087\nTotalTime: 1087\nWaitTime: 1108\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.9.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 7.0; Android SDK built for x86 Build/NYC; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "phone", "dev": "", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS built-in copy shown (web of this commit): `{"want": "11.9.0", "got": "11.9.0"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 1, 2, 5, 4], "dcs": [[1, true, 394, ""], [2, true, 558, ""], [3, true, 236, ""], [4, true, 1038, ""], [5, true, 871, ""]], "checks": [["browser", true, ""], ["clock", true, ""], ["net", true, ""], ["tg", true, "3,1,2,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2582, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2799}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-17 09:46:56", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.6, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 283], ["movies", "movies", 1350], ["tv", "tv", 1167], ["live", "live", 3144], ["radio", "radio", 438], ["youtube", "youtube", 1711], ["telegram", "telegram", 210], ["library", "library", 1907], ["catalog", "catalog", 1350], ["browse", "browse", 168], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 283], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drives"`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 381, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## android7 / live - OK  ({"api": "24", "abi": "x86", "model": "Android SDK built for x86", "characteristics": "emulator", "webview": "53.0.2785.124"})
- PASS app starts (debug build): `{"pid": "4077", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 1373\nTotalTime: 1373\nWaitTime: 1392\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.9.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 7.0; Android SDK built for x86 Build/NYC; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "phone", "dev": "", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 3, 2, 5, 4], "dcs": [[1, true, 214, ""], [2, true, 562, ""], [3, true, 372, ""], [4, true, 1044, ""], [5, true, 849, ""]], "checks": [["browser", true, ""], ["clock", true, ""], ["net", true, ""], ["tg", true, "1,3,2,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2861, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2995}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-17 09:44:53", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.4, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 283], ["movies", "movies", 1350], ["tv", "tv", 1167], ["live", "live", 3144], ["radio", "radio", 438], ["youtube", "youtube", 1670], ["telegram", "telegram", 210], ["library", "library", 1907], ["catalog", "catalog", 1350], ["browse", "browse", 168], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 283], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drives"`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 381, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## android9 / bundled - OK  ({"api": "28", "abi": "x86", "model": "AOSP on IA Emulator", "characteristics": "emulator", "webview": "69.0.3497.100"})
- PASS app starts (debug build): `{"pid": "6203", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 1921\nTotalTime: 1921\nWaitTime: 1978\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.9.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "phone", "dev": "", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS built-in copy shown (web of this commit): `{"want": "11.9.0", "got": "11.9.0"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 3, 5, 4], "dcs": [[1, true, 1002, ""], [2, true, 1275, ""], [3, true, 1299, ""], [4, true, 1974, ""], [5, true, 1395, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,2,3,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3258, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3440}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-17 09:47:18", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 283], ["movies", "movies", 1350], ["tv", "tv", 1167], ["live", "live", 3144], ["radio", "radio", 7924], ["youtube", "youtube", 1615], ["telegram", "telegram", 210], ["library", "library", 1907], ["catalog", "catalog", 1350], ["browse", "browse", 2025], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 283], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 610, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `"IPCThreadState::getAndExecuteCommand()+173)\n12-17 08:44:25.024  1898  1898 F DEBUG   :     #16 pc 00045d58  /system/lib/libbinder.so (android::IPCThreadState::joinThreadPool(bool)+72)\n12-17 08:44:25.024  1898  1898 F DEBUG   :     #17 pc 00070f59  /system/lib/libbinder.so (android::PoolThread::threadLoop()+41)\n12-17 08:44:25.024  1898  1898 F DEBUG   :     #18 pc 0000e616  /system/lib/libutils.so (android::Thread::_threadLoop(void*)+326)\n12-17 08:44:25.024  1898  1898 F DEBUG   :     #19 pc`

## android9 / live - OK  ({"api": "28", "abi": "x86", "model": "AOSP on IA Emulator", "characteristics": "emulator", "webview": "69.0.3497.100"})
- PASS app starts (debug build): `{"pid": "3621", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 3086\nTotalTime: 3086\nWaitTime: 3319\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.9.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "phone", "dev": "", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 2, 5, 1, 4], "dcs": [[1, true, 1314, ""], [2, true, 1272, ""], [3, true, 897, ""], [4, true, 1984, ""], [5, true, 1284, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,2,5,1,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3452, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3612}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-17 09:45:11", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.7, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 283], ["movies", "movies", 1350], ["tv", "tv", 1167], ["live", "live", 3144], ["radio", "radio", 7924], ["youtube", "youtube", 1662], ["telegram", "telegram", 210], ["library", "library", 1907], ["catalog", "catalog", 1350], ["browse", "browse", 2025], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 283], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 610, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `"IPCThreadState::getAndExecuteCommand()+173)\n12-17 08:44:25.024  1898  1898 F DEBUG   :     #16 pc 00045d58  /system/lib/libbinder.so (android::IPCThreadState::joinThreadPool(bool)+72)\n12-17 08:44:25.024  1898  1898 F DEBUG   :     #17 pc 00070f59  /system/lib/libbinder.so (android::PoolThread::threadLoop()+41)\n12-17 08:44:25.024  1898  1898 F DEBUG   :     #18 pc 0000e616  /system/lib/libutils.so (android::Thread::_threadLoop(void*)+326)\n12-17 08:44:25.024  1898  1898 F DEBUG   :     #19 pc`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## phone / bundled - OK  ({"api": "35", "abi": "x86_64", "model": "sdk_gphone64_x86_64", "characteristics": "emulator", "webview": "124.0.6367.219"})
- PASS app starts (debug build): `{"pid": "4985", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 2405\nWaitTime: 2422\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.9.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 15; sdk_gphone64_x86_64 Build/AE3A.240806.043; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.219 Mobile Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 842}`
- PASS built-in copy shown (web of this commit): `{"want": "11.9.0", "got": "11.9.0"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 4, 5, 3, 2], "dcs": [[1, true, 608, ""], [2, true, 1517, ""], [3, true, 1028, ""], [4, true, 916, ""], [5, true, 1012, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,4,5,3,2"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2419, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2562}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-17 09:47:05", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 65], ["search", "hub", 275], ["movies", "movies", 1310], ["tv", "tv", 1138], ["live", "live", 3177], ["radio", "radio", 7831], ["youtube", "youtube", 1601], ["telegram", "telegram", 209], ["library", "library", 1862], ["catalog", "catalog", 1310], ["browse", "browse", 7371], ["topics", "topics", 125], ["watch", "watch", 768], ["hub", "hub", 275], ["find", "find", 101], ["mysources", "mysources", 346], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 187], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 540, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## phone / live - OK  ({"api": "35", "abi": "x86_64", "model": "sdk_gphone64_x86_64", "characteristics": "emulator", "webview": "124.0.6367.219"})
- PASS app starts (debug build): `{"pid": "2222", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 5934\nWaitTime: 5940\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.9.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 15; sdk_gphone64_x86_64 Build/AE3A.240806.043; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.219 Mobile Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 842}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 3, 5, 4], "dcs": [[1, true, 1311, ""], [2, true, 1386, ""], [3, true, 1694, ""], [4, true, 1965, ""], [5, true, 1708, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,2,3,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2865, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3038}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-17 09:45:01", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.1, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 65], ["search", "hub", 275], ["movies", "movies", 1310], ["tv", "tv", 1138], ["live", "live", 3177], ["radio", "radio", 7831], ["youtube", "youtube", 1601], ["telegram", "telegram", 209], ["library", "library", 1862], ["catalog", "catalog", 1310], ["browse", "browse", 7371], ["topics", "topics", 125], ["watch", "watch", 768], ["hub", "hub", 275], ["find", "find", 101], ["mysources", "mysources", 346], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 187], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 540, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## tablet / bundled - OK  ({"api": "30", "abi": "x86_64", "model": "sdk_gphone_x86_64", "characteristics": "emulator", "webview": "83.0.4103.106"})
- PASS app starts (debug build): `{"pid": "6609", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1279\nWaitTime: 1290\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.9.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86_64 Build/RSR1.240422.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/83.0.4103.106 Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "tablet", "dev": "foldable", "bigint": true, "ws": true, "w": 1280, "h": 820}`
- PASS built-in copy shown (web of this commit): `{"want": "11.9.0", "got": "11.9.0"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 3, 2, 5, 4], "dcs": [[1, true, 455, ""], [2, true, 719, ""], [3, true, 713, ""], [4, true, 1191, ""], [5, true, 1091, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,3,2,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2704, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2911}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-17 09:46:54", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.1, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 1322], ["tv", "tv", 1150], ["live", "live", 3185], ["radio", "radio", 7740], ["youtube", "youtube", 1590], ["telegram", "telegram", 223], ["library", "library", 1871], ["catalog", "catalog", 1322], ["browse", "browse", 5774], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 649, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## tablet / live - OK  ({"api": "30", "abi": "x86_64", "model": "sdk_gphone_x86_64", "characteristics": "emulator", "webview": "83.0.4103.106"})
- PASS app starts (debug build): `{"pid": "3356", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 2071\nWaitTime: 2078\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.9.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86_64 Build/RSR1.240422.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/83.0.4103.106 Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "tablet", "dev": "foldable", "bigint": true, "ws": true, "w": 1280, "h": 820}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 2, 1, 5, 4], "dcs": [[1, true, 613, ""], [2, true, 610, ""], [3, true, 382, ""], [4, true, 1152, ""], [5, true, 967, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,2,1,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3874, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3998}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-17 09:44:55", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.2, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 1322], ["tv", "tv", 1150], ["live", "live", 3185], ["radio", "radio", 7740], ["youtube", "youtube", 1670], ["telegram", "telegram", 223], ["library", "library", 1871], ["catalog", "catalog", 1322], ["browse", "browse", 5774], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 649, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## tv / bundled - OK  ({"api": "30", "abi": "x86", "model": "AOSP TV on x86", "characteristics": "emulator", "webview": "90.0.4430.91"})
- PASS app starts (debug build): `{"pid": "5265", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 993\nWaitTime: 996\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.9.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; AOSP TV on x86 Build/RTU1.221129.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/90.0.4430.91 Mobile Safari/537.36 Android TV TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "tv", "dev": "tv", "bigint": true, "ws": true, "w": 960, "h": 540}`
- PASS built-in copy shown (web of this commit): `{"want": "11.9.0", "got": "11.9.0"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 4, 1, 5, 2], "dcs": [[1, true, 601, ""], [2, true, 1147, ""], [3, true, 434, ""], [4, true, 564, ""], [5, true, 1016, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,4,1,5,2"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2529, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2633}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-17 09:46:47", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.2, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 1322], ["tv", "tv", 1150], ["live", "live", 3185], ["radio", "radio", 7788], ["youtube", "youtube", 1696], ["telegram", "telegram", 223], ["library", "library", 1871], ["catalog", "catalog", 1322], ["browse", "browse", 7017], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 545, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## tv / live - OK  ({"api": "30", "abi": "x86", "model": "AOSP TV on x86", "characteristics": "emulator", "webview": "90.0.4430.91"})
- PASS app starts (debug build): `{"pid": "2977", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1030\nWaitTime: 1032\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.9.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; AOSP TV on x86 Build/RTU1.221129.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/90.0.4430.91 Mobile Safari/537.36 Android TV TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "tv", "dev": "tv", "bigint": true, "ws": true, "w": 960, "h": 540}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 2, 1, 5, 4], "dcs": [[1, true, 779, ""], [2, true, 659, ""], [3, true, 469, ""], [4, true, 1156, ""], [5, true, 1127, ""]], "checks": [["browser", true, ""], ["clock", true, "-1"], ["net", true, ""], ["tg", true, "3,2,1,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2335, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2453}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-17 09:44:31", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.6, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 1322], ["tv", "tv", 1150], ["live", "live", 22], ["radio", "radio", 368], ["youtube", "youtube", 1734], ["telegram", "telegram", 223], ["library", "library", 1871], ["catalog", "catalog", 1322], ["browse", "browse", 7017], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drives",`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 545, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

