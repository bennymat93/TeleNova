# Android CI report

run: https://github.com/bennymat93/TeleNova/actions/runs/49146440143
commit: 9317783a, signed: false, emulator jobs: success, version: -

## android7 / bundled - OK  ({"api": "24", "abi": "x86", "model": "Android SDK built for x86", "characteristics": "emulator", "webview": "53.0.2785.124"})
- PASS app starts (debug build): `{"pid": "4848", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 946\nTotalTime: 946\nWaitTime: 952\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.7", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 7.0; Android SDK built for x86 Build/NYC; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/10.0.6-debug BNStream/10.0.6-debug", "dataShell": "phone", "dev": "", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS built-in copy shown (web of this commit): `{"want": "10.0.7", "got": "10.0.7"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 1, 4, 5, 2], "dcs": [[1, true, 481, ""], [2, true, 1109, ""], [3, true, 243, ""], [4, true, 567, ""], [5, true, 747, ""]], "checks": [["browser", true, ""], ["clock", true, ""], ["net", true, ""], ["tg", true, "3,1,4,5,2"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2781, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2936}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-13 19:29:51", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.6, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 283], ["movies", "movies", 1395], ["tv", "tv", 1119], ["live", "live", 3052], ["radio", "radio", 438], ["youtube", "youtube", 1730], ["telegram", "telegram", 210], ["library", "library", 1830], ["catalog", "catalog", 1395], ["browse", "browse", 168], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 283], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 267], ["srccheck", "srccheck", 188], ["drives"`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 370, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## android7 / live - FAILED  ({"api": "24", "abi": "x86", "model": "Android SDK built for x86", "characteristics": "emulator", "webview": "53.0.2785.124"})
- PASS app starts (debug build): `{"pid": "4066", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 1353\nTotalTime: 1353\nWaitTime: 1359\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.7", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 7.0; Android SDK built for x86 Build/NYC; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/10.0.6-debug BNStream/10.0.6-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 3, 2, 5, 4], "dcs": [[1, true, 715, ""], [2, true, 1056, ""], [3, true, 940, ""], [4, true, 1597, ""], [5, true, 1229, ""]], "checks": [["browser", true, ""], ["clock", true, ""], ["net", true, ""], ["tg", true, "1,3,2,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3103, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3306}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- FAIL built-in helper (Real-Debrid clock through HelperRelay): `{"__err": "Aborted"}`
- PASS player plays a public HLS stream: `{"time": 3.3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 283], ["movies", "movies", 1395], ["tv", "tv", 1119], ["live", "live", 3044], ["radio", "radio", 438], ["youtube", "youtube", 95], ["telegram", "telegram", 210], ["library", "library", 1830], ["catalog", "catalog", 1395], ["browse", "browse", 168], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 283], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 267], ["srccheck", "srccheck", 188], ["drives", `
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 370, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## android9 / bundled - OK  ({"api": "28", "abi": "x86", "model": "AOSP on IA Emulator", "characteristics": "emulator", "webview": "69.0.3497.100"})
- PASS app starts (debug build): `{"pid": "6085", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 1666\nTotalTime: 1666\nWaitTime: 1825\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.7", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/10.0.6-debug BNStream/10.0.6-debug", "dataShell": "phone", "dev": "", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS built-in copy shown (web of this commit): `{"want": "10.0.7", "got": "10.0.7"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 3, 2, 5, 4], "dcs": [[1, true, 606, ""], [2, true, 964, ""], [3, true, 863, ""], [4, true, 1510, ""], [5, true, 1125, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,3,2,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3135, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3279}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-13 19:30:12", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.1, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 283], ["movies", "movies", 1395], ["tv", "tv", 1119], ["live", "live", 3052], ["radio", "radio", 7822], ["youtube", "youtube", 1963], ["telegram", "telegram", 210], ["library", "library", 1830], ["catalog", "catalog", 1395], ["browse", "browse", 2025], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 283], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 267], ["srccheck", "srccheck", 188], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 599, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `"IPCThreadState::getAndExecuteCommand()+173)\n12-13 18:27:12.263  1924  1924 F DEBUG   :     #16 pc 00045d58  /system/lib/libbinder.so (android::IPCThreadState::joinThreadPool(bool)+72)\n12-13 18:27:12.263  1924  1924 F DEBUG   :     #17 pc 00070f59  /system/lib/libbinder.so (android::PoolThread::threadLoop()+41)\n12-13 18:27:12.263  1924  1924 F DEBUG   :     #18 pc 0000e616  /system/lib/libutils.so (android::Thread::_threadLoop(void*)+326)\n12-13 18:27:12.263  1924  1924 F DEBUG   :     #19 pc`

## android9 / live - FAILED  ({"api": "28", "abi": "x86", "model": "AOSP on IA Emulator", "characteristics": "emulator", "webview": "69.0.3497.100"})
- PASS app starts (debug build): `{"pid": "3312", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 3318\nTotalTime: 3318\nWaitTime: 3848\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.6", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/10.0.6-debug BNStream/10.0.6-debug", "dataShell": "phone", "dev": "", "bigint": true, "ws": true, "w": 412, "h": 660}`
- FAIL Telegram: diagnose() - browser, clock, network, DCs: `{"__err": "Cannot read property 'PyFloat' of undefined"}`
- FAIL Telegram: MTProto connect + auth key + server answer: `{"__err": "Cannot read property 'PyFloat' of undefined"}`
- FAIL service worker active: `{"sw": false, "scope": "", "controlled": false}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-13 19:28:19", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.7, "native": false}`
- FAIL every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 108], ["movies", "movies", 108], ["tv", "tv", 108], ["live", "live", 1259], ["radio", "radio", 7806], ["youtube", "youtube", 108], ["telegram", "telegram", 210], ["library", "library", 1830], ["catalog", "catalog", 108], ["browse", "browse", 2025], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 108], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 267], ["srccheck", "srccheck", 188], ["drives", `
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 109, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `"IPCThreadState::getAndExecuteCommand()+173)\n12-13 18:27:12.263  1924  1924 F DEBUG   :     #16 pc 00045d58  /system/lib/libbinder.so (android::IPCThreadState::joinThreadPool(bool)+72)\n12-13 18:27:12.263  1924  1924 F DEBUG   :     #17 pc 00070f59  /system/lib/libbinder.so (android::PoolThread::threadLoop()+41)\n12-13 18:27:12.263  1924  1924 F DEBUG   :     #18 pc 0000e616  /system/lib/libutils.so (android::Thread::_threadLoop(void*)+326)\n12-13 18:27:12.263  1924  1924 F DEBUG   :     #19 pc`

## phone / bundled - OK  ({"api": "35", "abi": "x86_64", "model": "sdk_gphone64_x86_64", "characteristics": "emulator", "webview": "124.0.6367.219"})
- PASS app starts (debug build): `{"pid": "4739", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 3741\nWaitTime: 3747\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.7", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 15; sdk_gphone64_x86_64 Build/AE3A.240806.043; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.219 Mobile Safari/537.36 TeleNovaApp/10.0.6-debug BNStream/10.0.6-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 842}`
- PASS built-in copy shown (web of this commit): `{"want": "10.0.7", "got": "10.0.7"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 2, 1, 4, 5], "dcs": [[1, true, 610, ""], [2, true, 421, ""], [3, true, 296, ""], [4, true, 774, ""], [5, true, 908, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,2,1,4,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2309, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2424}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-13 19:29:25", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.4, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 65], ["search", "hub", 275], ["movies", "movies", 1355], ["tv", "tv", 1090], ["live", "live", 3086], ["radio", "radio", 7731], ["youtube", "youtube", 1798], ["telegram", "telegram", 209], ["library", "library", 1787], ["catalog", "catalog", 1355], ["browse", "browse", 7371], ["topics", "topics", 125], ["watch", "watch", 768], ["hub", "hub", 275], ["find", "find", 101], ["mysources", "mysources", 346], ["srcedit", "srcedit", 267], ["srccheck", "srccheck", 187], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 529, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## phone / live - OK  ({"api": "35", "abi": "x86_64", "model": "sdk_gphone64_x86_64", "characteristics": "emulator", "webview": "124.0.6367.219"})
- PASS app starts (debug build): `{"pid": "2363", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 4088\nWaitTime: 4146\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.6", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 15; sdk_gphone64_x86_64 Build/AE3A.240806.043; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.219 Mobile Safari/537.36 TeleNovaApp/10.0.6-debug BNStream/10.0.6-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 842}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 2, 1, 5, 4], "dcs": [[1, true, 1039, ""], [2, true, 692, ""], [3, true, 619, ""], [4, true, 1231, ""], [5, true, 1228, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,2,1,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2923, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3056}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-13 19:27:37", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 65], ["search", "hub", 275], ["movies", "movies", 284], ["tv", "tv", 1090], ["live", "live", 3086], ["radio", "radio", 7731], ["youtube", "youtube", 1805], ["telegram", "telegram", 209], ["library", "library", 1787], ["catalog", "catalog", 1355], ["browse", "browse", 7371], ["topics", "topics", 125], ["watch", "watch", 768], ["hub", "hub", 275], ["find", "find", 101], ["mysources", "mysources", 346], ["srcedit", "srcedit", 267], ["srccheck", "srccheck", 187], ["drives`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 529, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## tablet / bundled - OK  ({"api": "30", "abi": "x86_64", "model": "sdk_gphone_x86_64", "characteristics": "emulator", "webview": "83.0.4103.106"})
- PASS app starts (debug build): `{"pid": "6576", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1135\nWaitTime: 1137\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.7", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86_64 Build/RSR1.240422.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/83.0.4103.106 Safari/537.36 TeleNovaApp/10.0.6-debug BNStream/10.0.6-debug", "dataShell": "tablet", "dev": "foldable", "bigint": true, "ws": true, "w": 1280, "h": 820}`
- PASS built-in copy shown (web of this commit): `{"want": "10.0.7", "got": "10.0.7"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 1, 4, 5, 2], "dcs": [[1, true, 577, ""], [2, true, 1047, ""], [3, true, 305, ""], [4, true, 584, ""], [5, true, 923, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,1,4,5,2"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2106, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2240}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-13 19:29:40", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 1367], ["tv", "tv", 1102], ["live", "live", 3094], ["radio", "radio", 7640], ["youtube", "youtube", 1690], ["telegram", "telegram", 223], ["library", "library", 1796], ["catalog", "catalog", 1367], ["browse", "browse", 5774], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 662], ["srccheck", "srccheck", 203], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 609, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## tablet / live - OK  ({"api": "30", "abi": "x86_64", "model": "sdk_gphone_x86_64", "characteristics": "emulator", "webview": "83.0.4103.106"})
- PASS app starts (debug build): `{"pid": "2743", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 2710\nWaitTime: 2717\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.6", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86_64 Build/RSR1.240422.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/83.0.4103.106 Safari/537.36 TeleNovaApp/10.0.6-debug BNStream/10.0.6-debug", "dataShell": "tablet", "dev": "foldable", "bigint": true, "ws": true, "w": 1280, "h": 820}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 2, 1, 5, 4], "dcs": [[1, true, 709, ""], [2, true, 669, ""], [3, true, 362, ""], [4, true, 1145, ""], [5, true, 1077, ""]], "checks": [["browser", true, ""], ["clock", true, "1"], ["net", true, ""], ["tg", true, "3,2,1,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2761, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2946}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-13 19:28:00", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.2, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 1367], ["tv", "tv", 1102], ["live", "live", 3094], ["radio", "radio", 7640], ["youtube", "youtube", 1746], ["telegram", "telegram", 223], ["library", "library", 1796], ["catalog", "catalog", 1367], ["browse", "browse", 5774], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 662], ["srccheck", "srccheck", 203], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 609, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## tv / bundled - OK  ({"api": "30", "abi": "x86", "model": "AOSP TV on x86", "characteristics": "emulator", "webview": "90.0.4430.91"})
- PASS app starts (debug build): `{"pid": "4446", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 956\nWaitTime: 968\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.7", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; AOSP TV on x86 Build/RTU1.221129.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/90.0.4430.91 Mobile Safari/537.36 Android TV TeleNovaApp/10.0.6-debug BNStream/10.0.6-debug", "dataShell": "tv", "dev": "tv", "bigint": true, "ws": true, "w": 960, "h": 540}`
- PASS built-in copy shown (web of this commit): `{"want": "10.0.7", "got": "10.0.7"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 3, 2, 5, 4], "dcs": [[1, true, 416, ""], [2, true, 714, ""], [3, true, 638, ""], [4, true, 1281, ""], [5, true, 973, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,3,2,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2301, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2431}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-13 19:28:57", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.1, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 1367], ["tv", "tv", 1102], ["live", "live", 3094], ["radio", "radio", 7688], ["youtube", "youtube", 1726], ["telegram", "telegram", 223], ["library", "library", 1796], ["catalog", "catalog", 1367], ["browse", "browse", 7017], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 662], ["srccheck", "srccheck", 203], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 545, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## tv / live - OK  ({"api": "30", "abi": "x86", "model": "AOSP TV on x86", "characteristics": "emulator", "webview": "90.0.4430.91"})
- PASS app starts (debug build): `{"pid": "2917", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1093\nWaitTime: 1094\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.6", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; AOSP TV on x86 Build/RTU1.221129.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/90.0.4430.91 Mobile Safari/537.36 Android TV TeleNovaApp/10.0.6-debug BNStream/10.0.6-debug", "dataShell": "tv", "dev": "tv", "bigint": true, "ws": true, "w": 960, "h": 540}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 1, 2, 5, 4], "dcs": [[1, true, 589, ""], [2, true, 1116, ""], [3, true, 353, ""], [4, true, 5053, ""], [5, true, 5052, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,1,2,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2119, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2247}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-13 19:27:16", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.2, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 296], ["tv", "tv", 1102], ["live", "live", 3094], ["radio", "radio", 7688], ["youtube", "youtube", 1726], ["telegram", "telegram", 223], ["library", "library", 1796], ["catalog", "catalog", 1367], ["browse", "browse", 7017], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 662], ["srccheck", "srccheck", 203], ["drives`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 545, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

