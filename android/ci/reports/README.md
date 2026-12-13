# Android CI report

run: https://github.com/bennymat93/TeleNova/actions/runs/49178006914
commit: a5ebcdc9, signed: true, emulator jobs: success, version: 10.0.8

## android7 / bundled - OK  ({"api": "24", "abi": "x86", "model": "Android SDK built for x86", "characteristics": "emulator", "webview": "53.0.2785.124"})
- PASS app starts (debug build): `{"pid": "5014", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 931\nTotalTime: 931\nWaitTime: 954\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.8", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 7.0; Android SDK built for x86 Build/NYC; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/10.0.7-debug BNStream/10.0.7-debug", "dataShell": "phone", "dev": "", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS built-in copy shown (web of this commit): `{"want": "10.0.8", "got": "10.0.8"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 1, 2, 5, 4], "dcs": [[1, true, 378, ""], [2, true, 543, ""], [3, true, 217, ""], [4, true, 1022, ""], [5, true, 874, ""]], "checks": [["browser", true, ""], ["clock", true, ""], ["net", true, ""], ["tg", true, "3,1,2,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2310, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2438}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-14 00:26:55", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.1, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 283], ["movies", "movies", 1395], ["tv", "tv", 1119], ["live", "live", 3098], ["radio", "radio", 438], ["youtube", "youtube", 1632], ["telegram", "telegram", 210], ["library", "library", 1830], ["catalog", "catalog", 1395], ["browse", "browse", 168], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 283], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 267], ["srccheck", "srccheck", 188], ["drives"`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 370, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## android7 / live - OK  ({"api": "24", "abi": "x86", "model": "Android SDK built for x86", "characteristics": "emulator", "webview": "53.0.2785.124"})
- PASS app starts (debug build): `{"pid": "4073", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 1231\nTotalTime: 1231\nWaitTime: 1246\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.8", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 7.0; Android SDK built for x86 Build/NYC; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/10.0.7-debug BNStream/10.0.7-debug", "dataShell": "phone", "dev": "", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 3, 2, 5, 4], "dcs": [[1, true, 235, ""], [2, true, 556, ""], [3, true, 399, ""], [4, true, 1041, ""], [5, true, 882, ""]], "checks": [["browser", true, ""], ["clock", true, ""], ["net", true, ""], ["tg", true, "1,3,2,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2933, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3063}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-14 00:24:59", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 283], ["movies", "movies", 907], ["tv", "tv", 1119], ["live", "live", 3098], ["radio", "radio", 438], ["youtube", "youtube", 1644], ["telegram", "telegram", 210], ["library", "library", 1830], ["catalog", "catalog", 1395], ["browse", "browse", 168], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 283], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 267], ["srccheck", "srccheck", 188], ["drives",`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 370, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## android9 / bundled - OK  ({"api": "28", "abi": "x86", "model": "AOSP on IA Emulator", "characteristics": "emulator", "webview": "69.0.3497.100"})
- PASS app starts (debug build): `{"pid": "6326", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 1706\nTotalTime: 1706\nWaitTime: 1753\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.8", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/10.0.7-debug BNStream/10.0.7-debug", "dataShell": "phone", "dev": "", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS built-in copy shown (web of this commit): `{"want": "10.0.8", "got": "10.0.8"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 3, 5, 4], "dcs": [[1, true, 884, ""], [2, true, 1108, ""], [3, true, 1145, ""], [4, true, 1575, ""], [5, true, 1508, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,2,3,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3175, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3309}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-14 00:27:45", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.1, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 283], ["movies", "movies", 1395], ["tv", "tv", 1119], ["live", "live", 3098], ["radio", "radio", 7822], ["youtube", "youtube", 1705], ["telegram", "telegram", 210], ["library", "library", 1830], ["catalog", "catalog", 1395], ["browse", "browse", 2025], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 283], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 267], ["srccheck", "srccheck", 188], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 599, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `"e::handleMessage(android::Message const&)+34)\n12-13 23:24:46.090  1806  1806 F DEBUG   :     #14 pc 0001364e  /system/lib/libutils.so (android::Looper::pollInner(int)+414)\n12-13 23:24:46.090  1806  1806 F DEBUG   :     #15 pc 0001340b  /system/lib/libutils.so (android::Looper::pollOnce(int, int*, int*, void**)+43)\n12-13 23:24:46.090  1806  1806 F DEBUG   :     #16 pc 0008662d  /system/lib/libsurfaceflinger.so (android::impl::MessageQueue::waitMessage()+109)\n12-13 23:24:46.090  1806  1806 F `

## android9 / live - OK  ({"api": "28", "abi": "x86", "model": "AOSP on IA Emulator", "characteristics": "emulator", "webview": "69.0.3497.100"})
- PASS app starts (debug build): `{"pid": "3425", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 2134\nTotalTime: 2134\nWaitTime: 2244\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.7", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/10.0.7-debug BNStream/10.0.7-debug", "dataShell": "phone", "dev": "", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 2, 1, 5, 4], "dcs": [[1, true, 1059, ""], [2, true, 1019, ""], [3, true, 767, ""], [4, true, 1468, ""], [5, true, 1337, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,2,1,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 4845, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 4981}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-14 00:25:36", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 4.1, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 283], ["movies", "movies", 1395], ["tv", "tv", 1119], ["live", "live", 3098], ["radio", "radio", 7822], ["youtube", "youtube", 1669], ["telegram", "telegram", 210], ["library", "library", 1830], ["catalog", "catalog", 1395], ["browse", "browse", 2025], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 283], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 267], ["srccheck", "srccheck", 188], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 599, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `"e::handleMessage(android::Message const&)+34)\n12-13 23:24:46.090  1806  1806 F DEBUG   :     #14 pc 0001364e  /system/lib/libutils.so (android::Looper::pollInner(int)+414)\n12-13 23:24:46.090  1806  1806 F DEBUG   :     #15 pc 0001340b  /system/lib/libutils.so (android::Looper::pollOnce(int, int*, int*, void**)+43)\n12-13 23:24:46.090  1806  1806 F DEBUG   :     #16 pc 0008662d  /system/lib/libsurfaceflinger.so (android::impl::MessageQueue::waitMessage()+109)\n12-13 23:24:46.090  1806  1806 F `
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## phone / bundled - OK  ({"api": "35", "abi": "x86_64", "model": "sdk_gphone64_x86_64", "characteristics": "emulator", "webview": "124.0.6367.219"})
- PASS app starts (debug build): `{"pid": "5078", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1253\nWaitTime: 1289\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.8", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 15; sdk_gphone64_x86_64 Build/AE3A.240806.043; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.219 Mobile Safari/537.36 TeleNovaApp/10.0.7-debug BNStream/10.0.7-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 842}`
- PASS built-in copy shown (web of this commit): `{"want": "10.0.8", "got": "10.0.8"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 4, 1, 5, 2], "dcs": [[1, true, 654, ""], [2, true, 888, ""], [3, true, 403, ""], [4, true, 561, ""], [5, true, 857, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,4,1,5,2"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2179, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2283}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-14 00:26:57", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.2, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 65], ["search", "hub", 275], ["movies", "movies", 1355], ["tv", "tv", 1090], ["live", "live", 3100], ["radio", "radio", 411], ["youtube", "youtube", 1634], ["telegram", "telegram", 209], ["library", "library", 1787], ["catalog", "catalog", 1355], ["browse", "browse", 7371], ["topics", "topics", 125], ["watch", "watch", 768], ["hub", "hub", 275], ["find", "find", 101], ["mysources", "mysources", 346], ["srcedit", "srcedit", 267], ["srccheck", "srccheck", 187], ["drives`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 529, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## phone / live - OK  ({"api": "35", "abi": "x86_64", "model": "sdk_gphone64_x86_64", "characteristics": "emulator", "webview": "124.0.6367.219"})
- PASS app starts (debug build): `{"pid": "2284", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 5254\nWaitTime: 5269\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.7", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 15; sdk_gphone64_x86_64 Build/AE3A.240806.043; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.219 Mobile Safari/537.36 TeleNovaApp/10.0.7-debug BNStream/10.0.7-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 842}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 4, 3, 5, 2], "dcs": [[1, true, 433, ""], [2, true, 1174, ""], [3, true, 753, ""], [4, true, 710, ""], [5, true, 929, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,4,3,5,2"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2280, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2422}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-14 00:25:05", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.4, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 65], ["search", "hub", 275], ["movies", "movies", 886], ["tv", "tv", 1090], ["live", "live", 3100], ["radio", "radio", 7731], ["youtube", "youtube", 1663], ["telegram", "telegram", 209], ["library", "library", 1787], ["catalog", "catalog", 1355], ["browse", "browse", 7371], ["topics", "topics", 125], ["watch", "watch", 768], ["hub", "hub", 275], ["find", "find", 101], ["mysources", "mysources", 346], ["srcedit", "srcedit", 267], ["srccheck", "srccheck", 187], ["drives`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 529, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## tablet / bundled - OK  ({"api": "30", "abi": "x86_64", "model": "sdk_gphone_x86_64", "characteristics": "emulator", "webview": "83.0.4103.106"})
- PASS app starts (debug build): `{"pid": "6687", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1757\nWaitTime: 1781\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.8", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86_64 Build/RSR1.240422.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/83.0.4103.106 Safari/537.36 TeleNovaApp/10.0.7-debug BNStream/10.0.7-debug", "dataShell": "tablet", "dev": "foldable", "bigint": true, "ws": true, "w": 1280, "h": 820}`
- PASS built-in copy shown (web of this commit): `{"want": "10.0.8", "got": "10.0.8"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 2, 1, 5, 4], "dcs": [[1, true, 1021, ""], [2, true, 931, ""], [3, true, 565, ""], [4, true, 1422, ""], [5, true, 1187, ""]], "checks": [["browser", true, ""], ["clock", true, "-1"], ["net", true, ""], ["tg", true, "3,2,1,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2890, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3015}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-14 00:27:56", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 1367], ["tv", "tv", 1102], ["live", "live", 3108], ["radio", "radio", 7640], ["youtube", "youtube", 1653], ["telegram", "telegram", 223], ["library", "library", 1796], ["catalog", "catalog", 1367], ["browse", "browse", 5774], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 662], ["srccheck", "srccheck", 203], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 609, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## tablet / live - OK  ({"api": "30", "abi": "x86_64", "model": "sdk_gphone_x86_64", "characteristics": "emulator", "webview": "83.0.4103.106"})
- PASS app starts (debug build): `{"pid": "2949", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 2422\nWaitTime: 2443\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.7", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86_64 Build/RSR1.240422.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/83.0.4103.106 Safari/537.36 TeleNovaApp/10.0.7-debug BNStream/10.0.7-debug", "dataShell": "tablet", "dev": "foldable", "bigint": true, "ws": true, "w": 1280, "h": 820}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [5, 3, 1, 2, 4], "dcs": [[1, true, 6802, ""], [2, true, 6834, ""], [3, true, 6581, ""], [4, true, 7407, ""], [5, true, 2273, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "5,3,1,2,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 6565, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 6709}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-14 00:25:58", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.2, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 1367], ["tv", "tv", 1102], ["live", "live", 3108], ["radio", "radio", 7640], ["youtube", "youtube", 1632], ["telegram", "telegram", 223], ["library", "library", 1796], ["catalog", "catalog", 1367], ["browse", "browse", 5774], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 662], ["srccheck", "srccheck", 203], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 609, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## tv / bundled - OK  ({"api": "30", "abi": "x86", "model": "AOSP TV on x86", "characteristics": "emulator", "webview": "90.0.4430.91"})
- PASS app starts (debug build): `{"pid": "5226", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 888\nWaitTime: 889\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.8", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; AOSP TV on x86 Build/RTU1.221129.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/90.0.4430.91 Mobile Safari/537.36 Android TV TeleNovaApp/10.0.7-debug BNStream/10.0.7-debug", "dataShell": "tv", "dev": "tv", "bigint": true, "ws": true, "w": 960, "h": 540}`
- PASS built-in copy shown (web of this commit): `{"want": "10.0.8", "got": "10.0.8"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 3, 5, 4], "dcs": [[1, true, 660, ""], [2, true, 828, ""], [3, true, 1100, ""], [4, true, 1778, ""], [5, true, 1368, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,2,3,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2210, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2345}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-14 00:26:49", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.2, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 1367], ["tv", "tv", 1102], ["live", "live", 3108], ["radio", "radio", 7688], ["youtube", "youtube", 1628], ["telegram", "telegram", 223], ["library", "library", 1796], ["catalog", "catalog", 1367], ["browse", "browse", 7017], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 662], ["srccheck", "srccheck", 203], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 545, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## tv / live - OK  ({"api": "30", "abi": "x86", "model": "AOSP TV on x86", "characteristics": "emulator", "webview": "90.0.4430.91"})
- PASS app starts (debug build): `{"pid": "2942", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1323\nWaitTime: 1326\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.7", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; AOSP TV on x86 Build/RTU1.221129.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/90.0.4430.91 Mobile Safari/537.36 Android TV TeleNovaApp/10.0.7-debug BNStream/10.0.7-debug", "dataShell": "tv", "dev": "tv", "bigint": true, "ws": true, "w": 960, "h": 540}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 1, 2, 4, 5], "dcs": [[1, true, 432, ""], [2, true, 581, ""], [3, true, 264, ""], [4, true, 1083, ""], [5, true, 5003, ""]], "checks": [["browser", true, ""], ["clock", true, "1"], ["net", true, ""], ["tg", true, "3,1,2,4,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2584, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2711}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-14 00:24:53", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.4, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 898], ["tv", "tv", 1102], ["live", "live", 3108], ["radio", "radio", 7688], ["youtube", "youtube", 1642], ["telegram", "telegram", 223], ["library", "library", 1796], ["catalog", "catalog", 898], ["browse", "browse", 7017], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 662], ["srccheck", "srccheck", 203], ["drives"`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 545, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

