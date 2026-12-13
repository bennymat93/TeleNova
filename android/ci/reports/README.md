# Android CI report

run: https://github.com/bennymat93/TeleNova/actions/runs/49143980754
commit: 3d805ee9, signed: false, emulator jobs: failure, version: -

## android7 - FAILED  ({"api": "24", "abi": "x86", "model": "Android SDK built for x86", "characteristics": "emulator", "webview": "53.0.2785.124"})
- PASS app starts (debug build): `{"pid": "3977", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 1150\nTotalTime: 1150\nWaitTime: 1177\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.6", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 7.0; Android SDK built for x86 Build/NYC; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/10.0.6-debug BNStream/10.0.6-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 660}`
- FAIL Telegram: diagnose() - browser, clock, network, DCs: `{"__err": "Cannot read property 'PyFloat' of undefined"}`
- FAIL Telegram: MTProto connect + auth key + server answer: `{"__err": "Cannot read property 'PyFloat' of undefined"}`
- FAIL service worker active: `{"sw": false, "scope": "", "controlled": false}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-13 19:04:11", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.5, "native": false}`
- FAIL every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 108], ["movies", "movies", 108], ["tv", "tv", 108], ["live", "live", 3050], ["radio", "radio", 422], ["youtube", "youtube", 108], ["telegram", "telegram", 210], ["library", "library", 1830], ["catalog", "catalog", 108], ["browse", "browse", 168], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 108], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 267], ["srccheck", "srccheck", 188], ["drives", "d`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 109, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## android9 - FAILED  ({"api": "28", "abi": "x86", "model": "AOSP on IA Emulator", "characteristics": "emulator", "webview": "69.0.3497.100"})
- PASS app starts (debug build): `{"pid": "3471", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 1849\nTotalTime: 1849\nWaitTime: 1957\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.6", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/10.0.6-debug BNStream/10.0.6-debug", "dataShell": "phone", "dev": "", "bigint": true, "ws": true, "w": 412, "h": 660}`
- FAIL Telegram: diagnose() - browser, clock, network, DCs: `{"__err": "Cannot read property 'PyFloat' of undefined"}`
- FAIL Telegram: MTProto connect + auth key + server answer: `{"__err": "Cannot read property 'PyFloat' of undefined"}`
- FAIL service worker active: `{"sw": false, "scope": "", "controlled": false}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-13 19:04:08", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.1, "native": false}`
- FAIL every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 108], ["movies", "movies", 108], ["tv", "tv", 108], ["live", "live", 3050], ["radio", "radio", 7806], ["youtube", "youtube", 108], ["telegram", "telegram", 210], ["library", "library", 1830], ["catalog", "catalog", 108], ["browse", "browse", 2025], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 108], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 267], ["srccheck", "srccheck", 188], ["drives", `
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 109, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `"IPCThreadState::getAndExecuteCommand()+173)\n12-13 18:03:37.933  1898  1898 F DEBUG   :     #16 pc 00045d58  /system/lib/libbinder.so (android::IPCThreadState::joinThreadPool(bool)+72)\n12-13 18:03:37.933  1898  1898 F DEBUG   :     #17 pc 00070f59  /system/lib/libbinder.so (android::PoolThread::threadLoop()+41)\n12-13 18:03:37.933  1898  1898 F DEBUG   :     #18 pc 0000e616  /system/lib/libutils.so (android::Thread::_threadLoop(void*)+326)\n12-13 18:03:37.933  1898  1898 F DEBUG   :     #19 pc`

## phone - FAILED  ({"api": "35", "abi": "x86_64", "model": "sdk_gphone64_x86_64", "characteristics": "emulator", "webview": "124.0.6367.219"})
- PASS app starts (debug build): `{"pid": "2187", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 2829\nWaitTime: 2856\nComplete", "log": ""}`
- FAIL smoke run: `"Connection to remote host was lost."`

## tablet - OK  ({"api": "30", "abi": "x86_64", "model": "sdk_gphone_x86_64", "characteristics": "emulator", "webview": "83.0.4103.106"})
- PASS app starts (debug build): `{"pid": "2648", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 3491\nWaitTime: 3514\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.6", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86_64 Build/RSR1.240422.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/83.0.4103.106 Safari/537.36 TeleNovaApp/10.0.6-debug BNStream/10.0.6-debug", "dataShell": "tablet", "dev": "foldable", "bigint": true, "ws": true, "w": 1280, "h": 820}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 1, 2, 4, 5], "dcs": [[1, true, 473, ""], [2, true, 530, ""], [3, true, 261, ""], [4, true, 1106, ""], [5, true, 1299, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,1,2,4,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 5352, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 5492}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-13 19:04:32", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.2, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 898], ["tv", "tv", 848], ["live", "live", 3115], ["radio", "radio", 7640], ["youtube", "youtube", 1683], ["telegram", "telegram", 223], ["library", "library", 1796], ["catalog", "catalog", 1367], ["browse", "browse", 5774], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 662], ["srccheck", "srccheck", 203], ["drives"`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 609, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## tv - FAILED  ({"api": "30", "abi": "x86", "model": "AOSP TV on x86", "characteristics": "emulator", "webview": "90.0.4430.91"})
- PASS app starts (debug build): `{"pid": "2915", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1667\nWaitTime: 1670\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.6", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; AOSP TV on x86 Build/RTU1.221129.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/90.0.4430.91 Mobile Safari/537.36 Android TV TeleNovaApp/10.0.6-debug BNStream/10.0.6-debug", "dataShell": "tv", "dev": "tv", "bigint": true, "ws": true, "w": 960, "h": 540}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [5, 2, 3, 4, 1], "dcs": [[1, true, 3009, ""], [2, true, 3008, ""], [3, true, 3008, ""], [4, true, 3008, ""], [5, true, 3007, ""]], "checks": [["browser", true, ""], ["clock", true, "1"], ["net", true, ""], ["tg", true, "5,2,3,4,1"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3217, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3365}`
- FAIL service worker active: `{"sw": false, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": false}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-13 19:04:44", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.1, "native": false}`
- FAIL every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 1367], ["tv", "tv", 1102], ["live", "live", 3115], ["radio", "radio", 7688], ["youtube", "youtube", 1726], ["telegram", "telegram", 223], ["library", "library", 1796], ["catalog", "catalog", 1367], ["browse", "browse", 7017], ["topics", "topics", 147], ["watch", "watch", 0], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 662], ["srccheck", "srccheck", 203], ["drives"`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 545, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

