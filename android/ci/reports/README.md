# Android CI report

run: https://github.com/bennymat93/TeleNova/actions/runs/51154320301
commit: fdd7e0ec, signed: true, emulator jobs: success, version: 11.14.2

## android7 / bundled - OK  ({"api": "24", "abi": "x86", "model": "Android SDK built for x86", "characteristics": "emulator", "webview": "53.0.2785.124"})
- PASS app starts (debug build): `{"pid": "5050", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 1267\nTotalTime: 1267\nWaitTime: 1281\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.14.2", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 7.0; Android SDK built for x86 Build/NYC; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "phone", "dev": "", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS built-in copy shown (web of this commit): `{"want": "11.14.2", "got": "11.14.2"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 3, 4, 5, 2], "dcs": [[1, true, 249, ""], [2, true, 1029, ""], [3, true, 420, ""], [4, true, 548, ""], [5, true, 931, ""]], "checks": [["browser", true, ""], ["clock", true, ""], ["net", true, ""], ["tg", true, "1,3,4,5,2"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2785, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2925}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-22 21:01:34", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.7, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 283], ["movies", "movies", 1392], ["tv", "tv", 1169], ["live", "live", 3044], ["radio", "radio", 438], ["youtube", "youtube", 1739], ["telegram", "telegram", 210], ["library", "library", 1907], ["catalog", "catalog", 1392], ["browse", "browse", 168], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 283], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drives"`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 381, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## android7 / live - FAILED  ({"api": "24", "abi": "x86", "model": "Android SDK built for x86", "characteristics": "emulator", "webview": "53.0.2785.124"})
- PASS app starts (debug build): `{"pid": "4206", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 1455\nTotalTime: 1455\nWaitTime: 1529\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.14.2", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 7.0; Android SDK built for x86 Build/NYC; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 3, 2, 5, 4], "dcs": [[1, true, 769, ""], [2, true, 1037, ""], [3, true, 985, ""], [4, true, 1538, ""], [5, true, 1437, ""]], "checks": [["browser", true, ""], ["clock", true, ""], ["net", true, ""], ["tg", true, "1,3,2,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3481, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3609}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- FAIL built-in helper (Real-Debrid clock through HelperRelay): `{"result": {"__err": "Aborted"}, "device_net": {"online": true, "how": "validated"}}`
- PASS player plays a public HLS stream: `{"time": 3.3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 283], ["movies", "movies", 1392], ["tv", "tv", 1169], ["live", "live", 3054], ["radio", "radio", 438], ["youtube", "youtube", 95], ["telegram", "telegram", 210], ["library", "library", 1907], ["catalog", "catalog", 1392], ["browse", "browse", 168], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 283], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drives", `
- FAIL Telegram: sign-in page draws: `{"__err": "TN is not defined"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## android9 / bundled - OK  ({"api": "28", "abi": "x86", "model": "AOSP on IA Emulator", "characteristics": "emulator", "webview": "69.0.3497.100"})
- PASS app starts (debug build): `{"pid": "6181", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 1790\nTotalTime: 1790\nWaitTime: 1894\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.14.2", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "phone", "dev": "", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS built-in copy shown (web of this commit): `{"want": "11.14.2", "got": "11.14.2"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 4, 3, 2, 5], "dcs": [[1, true, 835, ""], [2, true, 1347, ""], [3, true, 1055, ""], [4, true, 951, ""], [5, true, 1445, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,4,3,2,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3099, "authKey": true, "dc": 4, "answer": "ok:CA", "ms": 3202}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-22 21:01:13", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.1, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 283], ["movies", "movies", 1392], ["tv", "tv", 1169], ["live", "live", 3044], ["radio", "radio", 7928], ["youtube", "youtube", 1867], ["telegram", "telegram", 210], ["library", "library", 1907], ["catalog", "catalog", 1392], ["browse", "browse", 2025], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 283], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 610, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `"IPCThreadState::getAndExecuteCommand()+173)\n12-22 19:58:05.311  1917  1917 F DEBUG   :     #16 pc 00045d58  /system/lib/libbinder.so (android::IPCThreadState::joinThreadPool(bool)+72)\n12-22 19:58:05.311  1917  1917 F DEBUG   :     #17 pc 00070f59  /system/lib/libbinder.so (android::PoolThread::threadLoop()+41)\n12-22 19:58:05.311  1917  1917 F DEBUG   :     #18 pc 0000e616  /system/lib/libutils.so (android::Thread::_threadLoop(void*)+326)\n12-22 19:58:05.311  1917  1917 F DEBUG   :     #19 pc`

## android9 / live - OK  ({"api": "28", "abi": "x86", "model": "AOSP on IA Emulator", "characteristics": "emulator", "webview": "69.0.3497.100"})
- PASS app starts (debug build): `{"pid": "3450", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 2159\nTotalTime: 2159\nWaitTime: 2174\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.14.2", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "phone", "dev": "", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 4, 1, 5, 2], "dcs": [[1, true, 1381, ""], [2, true, 1575, ""], [3, true, 1137, ""], [4, true, 1169, ""], [5, true, 1533, ""]], "checks": [["browser", true, ""], ["clock", true, "1"], ["net", true, ""], ["tg", true, "3,4,1,5,2"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 5787, "authKey": true, "dc": 4, "answer": "ok:CA", "ms": 5976}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-22 20:58:49", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.9, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 283], ["movies", "movies", 1392], ["tv", "tv", 1169], ["live", "live", 3054], ["radio", "radio", 7928], ["youtube", "youtube", 1863], ["telegram", "telegram", 210], ["library", "library", 1907], ["catalog", "catalog", 1392], ["browse", "browse", 2025], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 283], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 610, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `"IPCThreadState::getAndExecuteCommand()+173)\n12-22 19:58:05.311  1917  1917 F DEBUG   :     #16 pc 00045d58  /system/lib/libbinder.so (android::IPCThreadState::joinThreadPool(bool)+72)\n12-22 19:58:05.311  1917  1917 F DEBUG   :     #17 pc 00070f59  /system/lib/libbinder.so (android::PoolThread::threadLoop()+41)\n12-22 19:58:05.311  1917  1917 F DEBUG   :     #18 pc 0000e616  /system/lib/libutils.so (android::Thread::_threadLoop(void*)+326)\n12-22 19:58:05.311  1917  1917 F DEBUG   :     #19 pc`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## phone / bundled - OK  ({"api": "35", "abi": "x86_64", "model": "sdk_gphone64_x86_64", "characteristics": "emulator", "webview": "124.0.6367.219"})
- PASS app starts (debug build): `{"pid": "4796", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1521\nWaitTime: 1529\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.14.2", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 15; sdk_gphone64_x86_64 Build/AE3A.240806.043; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.219 Mobile Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 842}`
- PASS built-in copy shown (web of this commit): `{"want": "11.14.2", "got": "11.14.2"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 5, 3, 4], "dcs": [[1, true, 514, ""], [2, true, 836, ""], [3, true, 955, ""], [4, true, 1326, ""], [5, true, 841, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,2,5,3,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2707, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2879}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-22 21:01:15", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.1, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 65], ["search", "hub", 275], ["movies", "movies", 1352], ["tv", "tv", 1140], ["live", "live", 3086], ["radio", "radio", 7835], ["youtube", "youtube", 1775], ["telegram", "telegram", 209], ["library", "library", 1862], ["catalog", "catalog", 1352], ["browse", "browse", 7371], ["topics", "topics", 125], ["watch", "watch", 768], ["hub", "hub", 275], ["find", "find", 101], ["mysources", "mysources", 346], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 187], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 540, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## phone / live - OK  ({"api": "35", "abi": "x86_64", "model": "sdk_gphone64_x86_64", "characteristics": "emulator", "webview": "124.0.6367.219"})
- PASS app starts (debug build): `{"pid": "3327", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 3989\nWaitTime: 4060\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.14.2", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 15; sdk_gphone64_x86_64 Build/AE3A.240806.043; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.219 Mobile Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 842}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 4, 3, 5, 2], "dcs": [[1, true, 365, ""], [2, true, 1100, ""], [3, true, 663, ""], [4, true, 540, ""], [5, true, 718, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,4,3,5,2"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2906, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3148}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-22 20:59:22", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.1, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 65], ["search", "hub", 275], ["movies", "movies", 1352], ["tv", "tv", 1140], ["live", "live", 3096], ["radio", "radio", 7835], ["youtube", "youtube", 1775], ["telegram", "telegram", 209], ["library", "library", 1862], ["catalog", "catalog", 1352], ["browse", "browse", 7371], ["topics", "topics", 125], ["watch", "watch", 768], ["hub", "hub", 275], ["find", "find", 101], ["mysources", "mysources", 346], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 187], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 540, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## tablet / bundled - OK  ({"api": "30", "abi": "x86_64", "model": "sdk_gphone_x86_64", "characteristics": "emulator", "webview": "83.0.4103.106"})
- PASS app starts (debug build): `{"pid": "6415", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1367\nWaitTime: 1370\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.14.2", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86_64 Build/RSR1.240422.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/83.0.4103.106 Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "tablet", "dev": "foldable", "bigint": true, "ws": true, "w": 1280, "h": 820}`
- PASS built-in copy shown (web of this commit): `{"want": "11.14.2", "got": "11.14.2"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 3, 5, 4], "dcs": [[1, true, 601, ""], [2, true, 870, ""], [3, true, 936, ""], [4, true, 1567, ""], [5, true, 1029, ""]], "checks": [["browser", true, ""], ["clock", true, "-1"], ["net", true, ""], ["tg", true, "1,2,3,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3500, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3669}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-22 21:01:08", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 1364], ["tv", "tv", 1152], ["live", "live", 3094], ["radio", "radio", 7744], ["youtube", "youtube", 1693], ["telegram", "telegram", 223], ["library", "library", 1871], ["catalog", "catalog", 1364], ["browse", "browse", 5774], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 649, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## tablet / live - OK  ({"api": "30", "abi": "x86_64", "model": "sdk_gphone_x86_64", "characteristics": "emulator", "webview": "83.0.4103.106"})
- PASS app starts (debug build): `{"pid": "3232", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 2303\nWaitTime: 2342\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.14.2", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86_64 Build/RSR1.240422.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/83.0.4103.106 Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "tablet", "dev": "foldable", "bigint": true, "ws": true, "w": 1280, "h": 820}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 3, 5, 4], "dcs": [[1, true, 454, ""], [2, true, 777, ""], [3, true, 840, ""], [4, true, 1435, ""], [5, true, 916, ""]], "checks": [["browser", true, ""], ["clock", true, "-1"], ["net", true, ""], ["tg", true, "1,2,3,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3701, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3871}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-22 20:59:10", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.1, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 1364], ["tv", "tv", 1152], ["live", "live", 3104], ["radio", "radio", 7744], ["youtube", "youtube", 1788], ["telegram", "telegram", 223], ["library", "library", 1871], ["catalog", "catalog", 1364], ["browse", "browse", 5774], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 649, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## tv / bundled - OK  ({"api": "30", "abi": "x86", "model": "AOSP TV on x86", "characteristics": "emulator", "webview": "90.0.4430.91"})
- PASS app starts (debug build): `{"pid": "5207", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 862\nWaitTime: 864\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.14.2", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; AOSP TV on x86 Build/RTU1.221129.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/90.0.4430.91 Mobile Safari/537.36 Android TV TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "tv", "dev": "tv", "bigint": true, "ws": true, "w": 960, "h": 540}`
- PASS built-in copy shown (web of this commit): `{"want": "11.14.2", "got": "11.14.2"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 3, 4, 5], "dcs": [[1, true, 974, ""], [2, true, 1717, ""], [3, true, 5052, ""], [4, true, 5055, ""], [5, true, 5055, ""]], "checks": [["browser", true, ""], ["clock", true, "-1"], ["net", true, ""], ["tg", true, "1,2,3,4,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2364, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2503}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-22 21:00:29", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.4, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 1364], ["tv", "tv", 1152], ["live", "live", 3093], ["radio", "radio", 7792], ["youtube", "youtube", 1757], ["telegram", "telegram", 223], ["library", "library", 1871], ["catalog", "catalog", 1364], ["browse", "browse", 7017], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 545, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## tv / live - OK  ({"api": "30", "abi": "x86", "model": "AOSP TV on x86", "characteristics": "emulator", "webview": "90.0.4430.91"})
- PASS app starts (debug build): `{"pid": "3008", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1038\nWaitTime: 1048\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.14.2", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; AOSP TV on x86 Build/RTU1.221129.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/90.0.4430.91 Mobile Safari/537.36 Android TV TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "tv", "dev": "tv", "bigint": true, "ws": true, "w": 960, "h": 540}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 3, 4, 5, 2], "dcs": [[1, true, 711, ""], [2, true, 1482, ""], [3, true, 920, ""], [4, true, 948, ""], [5, true, 1285, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,3,4,5,2"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2744, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2892}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-22 20:58:32", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.7, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 296], ["tv", "tv", 870], ["live", "live", 3104], ["radio", "radio", 7792], ["youtube", "youtube", 1716], ["telegram", "telegram", 223], ["library", "library", 1871], ["catalog", "catalog", 1364], ["browse", "browse", 7017], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drives"`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 545, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

network checks really passed on: {"Telegram: diagnose() - browser, clock, network, DCs": ["tablet/live", "tablet/bundled", "phone/live", "phone/bundled", "tv/live", "tv/bundled"], "Telegram: MTProto connect + auth key + server answer": ["tablet/live", "tablet/bundled", "phone/live", "phone/bundled", "tv/live", "tv/bundled"]}
