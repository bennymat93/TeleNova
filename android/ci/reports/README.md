# Android CI report

run: https://github.com/bennymat93/TeleNova/actions/runs/50019002160
commit: 66bcb855, signed: true, emulator jobs: success, version: 11.10.0

## android7 / bundled - OK  ({"api": "24", "abi": "x86", "model": "Android SDK built for x86", "characteristics": "emulator", "webview": "53.0.2785.124"})
- PASS app starts (debug build): `{"pid": "5046", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 1249\nTotalTime: 1249\nWaitTime: 1263\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.10.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 7.0; Android SDK built for x86 Build/NYC; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "phone", "dev": "", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS built-in copy shown (web of this commit): `{"want": "11.10.0", "got": "11.10.0"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 1, 4, 2, 5], "dcs": [[1, true, 429, ""], [2, true, 889, ""], [3, true, 258, ""], [4, true, 449, ""], [5, true, 905, ""]], "checks": [["browser", true, ""], ["clock", true, ""], ["net", true, ""], ["tg", true, "3,1,4,2,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2527, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2641}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-17 10:26:31", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.6, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 283], ["movies", "movies", 1350], ["tv", "tv", 1167], ["live", "live", 3158], ["radio", "radio", 438], ["youtube", "youtube", 1754], ["telegram", "telegram", 210], ["library", "library", 1907], ["catalog", "catalog", 862], ["browse", "browse", 168], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 283], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drives",`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 381, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## android7 / live - OK  ({"api": "24", "abi": "x86", "model": "Android SDK built for x86", "characteristics": "emulator", "webview": "53.0.2785.124"})
- PASS app starts (debug build): `{"pid": "4037", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 1561\nTotalTime: 1561\nWaitTime: 1582\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.10.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 7.0; Android SDK built for x86 Build/NYC; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "phone", "dev": "", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 1, 2, 4, 5], "dcs": [[1, true, 372, ""], [2, true, 481, ""], [3, true, 201, ""], [4, true, 900, ""], [5, true, 901, ""]], "checks": [["browser", true, ""], ["clock", true, ""], ["net", true, ""], ["tg", true, "3,1,2,4,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2247, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2371}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-17 10:24:31", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.2, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 283], ["movies", "movies", 1350], ["tv", "tv", 1167], ["live", "live", 3158], ["radio", "radio", 438], ["youtube", "youtube", 1661], ["telegram", "telegram", 210], ["library", "library", 1907], ["catalog", "catalog", 1350], ["browse", "browse", 168], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 283], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drives"`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 381, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## android9 / bundled - OK  ({"api": "28", "abi": "x86", "model": "AOSP on IA Emulator", "characteristics": "emulator", "webview": "69.0.3497.100"})
- PASS app starts (debug build): `{"pid": "5964", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 2022\nTotalTime: 2022\nWaitTime: 2129\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.10.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "phone", "dev": "", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS built-in copy shown (web of this commit): `{"want": "11.10.0", "got": "11.10.0"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 1, 2, 4, 5], "dcs": [[1, true, 661, ""], [2, true, 759, ""], [3, true, 514, ""], [4, true, 1161, ""], [5, true, 1265, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,1,2,4,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2619, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2726}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-17 10:27:09", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.6, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 283], ["movies", "movies", 1350], ["tv", "tv", 1167], ["live", "live", 3158], ["radio", "radio", 7924], ["youtube", "youtube", 1762], ["telegram", "telegram", 210], ["library", "library", 1907], ["catalog", "catalog", 1350], ["browse", "browse", 2025], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 283], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 610, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## android9 / live - OK  ({"api": "28", "abi": "x86", "model": "AOSP on IA Emulator", "characteristics": "emulator", "webview": "69.0.3497.100"})
- PASS app starts (debug build): `{"pid": "3378", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 2775\nTotalTime: 2775\nWaitTime: 2975\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.10.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "phone", "dev": "", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 3, 2, 5, 4], "dcs": [[1, true, 672, ""], [2, true, 881, ""], [3, true, 879, ""], [4, true, 1443, ""], [5, true, 1323, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,3,2,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 5329, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 5506}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-17 10:24:56", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.2, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 283], ["movies", "movies", 1350], ["tv", "tv", 1167], ["live", "live", 3158], ["radio", "radio", 361], ["youtube", "youtube", 1718], ["telegram", "telegram", 210], ["library", "library", 1907], ["catalog", "catalog", 1350], ["browse", "browse", 2025], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 283], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drives`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 610, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## phone / bundled - OK  ({"api": "35", "abi": "x86_64", "model": "sdk_gphone64_x86_64", "characteristics": "emulator", "webview": "124.0.6367.219"})
- PASS app starts (debug build): `{"pid": "4904", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1668\nWaitTime: 1671\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.10.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 15; sdk_gphone64_x86_64 Build/AE3A.240806.043; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.219 Mobile Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 842}`
- PASS built-in copy shown (web of this commit): `{"want": "11.10.0", "got": "11.10.0"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 4, 5, 3, 2], "dcs": [[1, true, 624, ""], [2, true, 1362, ""], [3, true, 948, ""], [4, true, 811, ""], [5, true, 888, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,4,5,3,2"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2780, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2978}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-17 10:26:51", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 65], ["search", "hub", 275], ["movies", "movies", 1310], ["tv", "tv", 1138], ["live", "live", 3185], ["radio", "radio", 7831], ["youtube", "youtube", 1797], ["telegram", "telegram", 209], ["library", "library", 1862], ["catalog", "catalog", 1310], ["browse", "browse", 7371], ["topics", "topics", 125], ["watch", "watch", 768], ["hub", "hub", 275], ["find", "find", 101], ["mysources", "mysources", 346], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 187], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 540, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## phone / live - OK  ({"api": "35", "abi": "x86_64", "model": "sdk_gphone64_x86_64", "characteristics": "emulator", "webview": "124.0.6367.219"})
- PASS app starts (debug build): `{"pid": "3039", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 3718\nWaitTime: 3750\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.10.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 15; sdk_gphone64_x86_64 Build/AE3A.240806.043; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.219 Mobile Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 842}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 2, 5, 1, 4], "dcs": [[1, true, 877, ""], [2, true, 703, ""], [3, true, 377, ""], [4, true, 1474, ""], [5, true, 870, ""]], "checks": [["browser", true, ""], ["clock", true, "-1"], ["net", true, ""], ["tg", true, "3,2,5,1,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3646, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3878}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-17 10:24:54", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.4, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 65], ["search", "hub", 275], ["movies", "movies", 1310], ["tv", "tv", 1138], ["live", "live", 3185], ["radio", "radio", 411], ["youtube", "youtube", 1652], ["telegram", "telegram", 209], ["library", "library", 1862], ["catalog", "catalog", 1310], ["browse", "browse", 7371], ["topics", "topics", 125], ["watch", "watch", 768], ["hub", "hub", 275], ["find", "find", 101], ["mysources", "mysources", 346], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 187], ["drives`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 540, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## tablet / bundled - OK  ({"api": "30", "abi": "x86_64", "model": "sdk_gphone_x86_64", "characteristics": "emulator", "webview": "83.0.4103.106"})
- PASS app starts (debug build): `{"pid": "6846", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1624\nWaitTime: 1643\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.10.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86_64 Build/RSR1.240422.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/83.0.4103.106 Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "tablet", "dev": "foldable", "bigint": true, "ws": true, "w": 1280, "h": 820}`
- PASS built-in copy shown (web of this commit): `{"want": "11.10.0", "got": "11.10.0"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 3, 4, 5], "dcs": [[1, true, 469, ""], [2, true, 624, ""], [3, true, 679, ""], [4, true, 1103, ""], [5, true, 1134, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,2,3,4,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2770, "authKey": true, "dc": 4, "answer": "ok:CA", "ms": 2878}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-17 10:27:12", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 1322], ["tv", "tv", 1150], ["live", "live", 3193], ["radio", "radio", 7740], ["youtube", "youtube", 1655], ["telegram", "telegram", 223], ["library", "library", 1871], ["catalog", "catalog", 1322], ["browse", "browse", 5774], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 649, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## tablet / live - OK  ({"api": "30", "abi": "x86_64", "model": "sdk_gphone_x86_64", "characteristics": "emulator", "webview": "83.0.4103.106"})
- PASS app starts (debug build): `{"pid": "3259", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 2322\nWaitTime: 2327\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.10.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86_64 Build/RSR1.240422.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/83.0.4103.106 Safari/537.36 TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "tablet", "dev": "foldable", "bigint": true, "ws": true, "w": 1280, "h": 820}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 3, 4, 5], "dcs": [[1, true, 371, ""], [2, true, 514, ""], [3, true, 593, ""], [4, true, 887, ""], [5, true, 1084, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,2,3,4,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3693, "authKey": true, "dc": 4, "answer": "ok:CA", "ms": 3813}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-17 10:25:12", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 1322], ["tv", "tv", 1150], ["live", "live", 3193], ["radio", "radio", 7740], ["youtube", "youtube", 1750], ["telegram", "telegram", 223], ["library", "library", 1871], ["catalog", "catalog", 1322], ["browse", "browse", 5774], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 649, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## tv / bundled - OK  ({"api": "30", "abi": "x86", "model": "AOSP TV on x86", "characteristics": "emulator", "webview": "90.0.4430.91"})
- PASS app starts (debug build): `{"pid": "5154", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 869\nWaitTime: 870\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.10.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; AOSP TV on x86 Build/RTU1.221129.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/90.0.4430.91 Mobile Safari/537.36 Android TV TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "tv", "dev": "tv", "bigint": true, "ws": true, "w": 960, "h": 540}`
- PASS built-in copy shown (web of this commit): `{"want": "11.10.0", "got": "11.10.0"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [4, 1, 5, 2, 3], "dcs": [[1, true, 1009, ""], [2, true, 5018, ""], [3, true, 5023, ""], [4, true, 958, ""], [5, true, 1032, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "4,1,5,2,3"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3247, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3419}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-17 10:26:37", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.5, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 1322], ["tv", "tv", 1150], ["live", "live", 3193], ["radio", "radio", 7788], ["youtube", "youtube", 1665], ["telegram", "telegram", 223], ["library", "library", 1871], ["catalog", "catalog", 1322], ["browse", "browse", 7017], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drive`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 545, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## tv / live - OK  ({"api": "30", "abi": "x86", "model": "AOSP TV on x86", "characteristics": "emulator", "webview": "90.0.4430.91"})
- PASS app starts (debug build): `{"pid": "2971", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1118\nWaitTime: 1124\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "11.10.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; AOSP TV on x86 Build/RTU1.221129.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/90.0.4430.91 Mobile Safari/537.36 Android TV TeleNovaApp/11.4.0-debug BNStream/11.4.0-debug", "dataShell": "tv", "dev": "tv", "bigint": true, "ws": true, "w": 960, "h": 540}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 3, 5, 4], "dcs": [[1, true, 657, ""], [2, true, 1095, ""], [3, true, 1228, ""], [4, true, 1737, ""], [5, true, 1343, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,2,3,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2794, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2982}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2026-12-17 10:24:39", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 298], ["movies", "movies", 296], ["tv", "tv", 1150], ["live", "live", 3193], ["radio", "radio", 7788], ["youtube", "youtube", 1598], ["telegram", "telegram", 223], ["library", "library", 1871], ["catalog", "catalog", 1322], ["browse", "browse", 7017], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 298], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drives`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 545, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

network checks really passed on: {"Telegram: diagnose() - browser, clock, network, DCs": ["tablet/bundled", "tablet/live", "phone/bundled", "phone/live", "tv/bundled", "tv/live"], "Telegram: MTProto connect + auth key + server answer": ["tablet/bundled", "tablet/live", "phone/bundled", "phone/live", "tv/bundled", "tv/live"]}
