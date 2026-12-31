# Android CI report

run: https://github.com/bennymat93/TeleNova/actions/runs/53051606608
commit: ca75d287, signed: true, emulator jobs: success, version: 12.0.0

## android7 / bundled - OK  ({"api": "24", "abi": "x86", "model": "Android SDK built for x86", "characteristics": "emulator", "webview": "53.0.2785.124", "leanback": false})
- PASS app starts (debug build): `{"pid": "5000", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 1553\nTotalTime: 1553\nWaitTime: 1569\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "12.0.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 7.0; Android SDK built for x86 Build/NYC; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": true, "appVer": "11.16.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS old WebView: the app's shell runs before the page's scripts: `{"early": true, "ua": "Mozilla/5.0 (Linux; Android 7.0; Android SDK built for x86 Build/NYC; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug"}`
- PASS built-in copy shown (web of this commit): `{"want": "12.0.0", "got": "12.0.0"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 1, 4, 2, 5], "dcs": [[1, true, 592, ""], [2, true, 1005, ""], [3, true, 359, ""], [4, true, 598, ""], [5, true, 1052, ""]], "checks": [["browser", true, ""], ["clock", true, ""], ["net", true, ""], ["tg", true, "3,1,4,2,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2617, "authKey": true, "dc": 4, "answer": "ok:CA", "ms": 2739}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2027-01-01 00:03:48", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.5, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 610], ["movies", "movies", 971], ["tv", "tv", 1124], ["live", "live", 3070], ["radio", "radio", 438], ["youtube", "youtube", 1804], ["telegram", "telegram", 258], ["library", "library", 1907], ["catalog", "catalog", 971], ["browse", "browse", 168], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 610], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drives", `
- PASS file types: the app stayed open through all of them: `{"pid": ["4751", "4751"]}`
- PASS file types: all the common kinds play (40 of 40 kinds): `{"no": []}`
- PASS torrent engine: loads and answers: `{"abi": "x86", "answer": {"error": "engine_error", "v": 0}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 381, "telegram": true, "state": "off"}`
- PASS a new-episode reminder shows its notification: `{"answer": {"st": "granted", "n": 1}, "seen": true}`
- PASS no crash in logcat: `""`

## android7 / live - OK  ({"api": "24", "abi": "x86", "model": "Android SDK built for x86", "characteristics": "emulator", "webview": "53.0.2785.124", "leanback": false})
- PASS app starts (debug build): `{"pid": "4154", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 1775\nTotalTime: 1775\nWaitTime: 1796\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "12.0.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 7.0; Android SDK built for x86 Build/NYC; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": true, "appVer": "11.16.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 4, 1, 2, 5], "dcs": [[1, true, 601, ""], [2, true, 913, ""], [3, true, 364, ""], [4, true, 504, ""], [5, true, 1074, ""]], "checks": [["browser", true, ""], ["clock", true, ""], ["net", true, ""], ["tg", true, "3,4,1,2,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2784, "authKey": true, "dc": 4, "answer": "ok:CA", "ms": 2893}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2027-01-01 00:01:30", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.7, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 610], ["movies", "movies", 971], ["tv", "tv", 1124], ["live", "live", 3070], ["radio", "radio", 438], ["youtube", "youtube", 1804], ["telegram", "telegram", 258], ["library", "library", 1907], ["catalog", "catalog", 971], ["browse", "browse", 168], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 610], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drives", `
- PASS torrent engine: loads and answers: `{"abi": "x86", "answer": {"error": "engine_error", "v": 0}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 381, "telegram": true, "state": "off"}`
- PASS a new-episode reminder shows its notification: `{"answer": {"st": "granted", "n": 1}, "seen": true}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## android9 / bundled - OK  ({"api": "28", "abi": "x86", "model": "AOSP on IA Emulator", "characteristics": "emulator", "webview": "69.0.3497.100", "leanback": false})
- PASS app starts (debug build): `{"pid": "6477", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 1629\nTotalTime: 1629\nWaitTime: 1804\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "12.0.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": true, "appVer": "11.16.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS old WebView: the app's shell runs before the page's scripts: `{"early": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug"}`
- PASS built-in copy shown (web of this commit): `{"want": "12.0.0", "got": "12.0.0"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 3, 5, 4], "dcs": [[1, true, 695, ""], [2, true, 903, ""], [3, true, 909, ""], [4, true, 1396, ""], [5, true, 1244, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,2,3,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2814, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2939}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2027-01-01 00:04:10", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.1, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 610], ["movies", "movies", 971], ["tv", "tv", 1124], ["live", "live", 3070], ["radio", "radio", 8336], ["youtube", "youtube", 1723], ["telegram", "telegram", 258], ["library", "library", 1907], ["catalog", "catalog", 971], ["browse", "browse", 2022], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 610], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drives"`
- PASS file types: the app stayed open through all of them: `{"pid": ["6194", "6194"]}`
- PASS file types: all the common kinds play (40 of 40 kinds): `{"no": []}`
- PASS torrent engine: loads and answers: `{"abi": "x86", "answer": {"error": "engine_error", "v": 0}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 610, "telegram": true, "state": "off"}`
- PASS Continue watching outside the app: put, changed, taken away: `{"kind": {"t": "phone", "r": "granted"}, "answer": {"a": 1, "b": 1, "c": 0}}`
- PASS a new-episode reminder shows its notification: `{"answer": {"st": "granted", "n": 1}, "seen": true}`
- PASS no crash in logcat: `"IPCThreadState::getAndExecuteCommand()+173)\n12-31 23:00:46.367  1921  1921 F DEBUG   :     #16 pc 00045d58  /system/lib/libbinder.so (android::IPCThreadState::joinThreadPool(bool)+72)\n12-31 23:00:46.367  1921  1921 F DEBUG   :     #17 pc 00070f59  /system/lib/libbinder.so (android::PoolThread::threadLoop()+41)\n12-31 23:00:46.367  1921  1921 F DEBUG   :     #18 pc 0000e616  /system/lib/libutils.so (android::Thread::_threadLoop(void*)+326)\n12-31 23:00:46.367  1921  1921 F DEBUG   :     #19 pc`

## android9 / live - OK  ({"api": "28", "abi": "x86", "model": "AOSP on IA Emulator", "characteristics": "emulator", "webview": "69.0.3497.100", "leanback": false})
- PASS app starts (debug build): `{"pid": "4017", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nThisTime: 2799\nTotalTime: 2799\nWaitTime: 2907\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "12.0.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 9; AOSP on IA Emulator Build/PSR1.180720.122; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/69.0.3497.100 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": true, "appVer": "11.16.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 660}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 3, 5, 4], "dcs": [[1, true, 1196, ""], [2, true, 1344, ""], [3, true, 1453, ""], [4, true, 1848, ""], [5, true, 1697, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,2,3,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3821, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3955}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2027-01-01 00:01:43", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 5.6, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 64], ["search", "hub", 610], ["movies", "movies", 971], ["tv", "tv", 1124], ["live", "live", 3070], ["radio", "radio", 8336], ["youtube", "youtube", 1745], ["telegram", "telegram", 258], ["library", "library", 1907], ["catalog", "catalog", 1459], ["browse", "browse", 2022], ["topics", "topics", 133], ["watch", "watch", 768], ["hub", "hub", 610], ["find", "find", 100], ["mysources", "mysources", 345], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 188], ["drives`
- PASS torrent engine: loads and answers: `{"abi": "x86", "answer": {"error": "engine_error", "v": 0}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 610, "telegram": true, "state": "off"}`
- PASS Continue watching outside the app: put, changed, taken away: `{"kind": {"t": "phone", "r": "granted"}, "answer": {"a": 1, "b": 1, "c": 0}}`
- PASS a new-episode reminder shows its notification: `{"answer": {"st": "granted", "n": 1}, "seen": true}`
- PASS no crash in logcat: `"IPCThreadState::getAndExecuteCommand()+173)\n12-31 23:00:46.367  1921  1921 F DEBUG   :     #16 pc 00045d58  /system/lib/libbinder.so (android::IPCThreadState::joinThreadPool(bool)+72)\n12-31 23:00:46.367  1921  1921 F DEBUG   :     #17 pc 00070f59  /system/lib/libbinder.so (android::PoolThread::threadLoop()+41)\n12-31 23:00:46.367  1921  1921 F DEBUG   :     #18 pc 0000e616  /system/lib/libutils.so (android::Thread::_threadLoop(void*)+326)\n12-31 23:00:46.367  1921  1921 F DEBUG   :     #19 pc`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## car / bundled - OK  ({"api": "33", "abi": "x86_64", "model": "Android SDK built for x86_64", "characteristics": "automotive", "webview": "123.0.6312.99", "leanback": false})
- PASS app starts (debug build): `{"pid": "5915", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1700\nWaitTime: 1715\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "12.0.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 13; Android SDK built for x86_64 Build/TEA1.250515.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/123.0.6312.99 Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "tablet", "dev": "automotive_os", "bigint": true, "ws": true, "w": 1024, "h": 596}`
- PASS built-in copy shown (web of this commit): `{"want": "12.0.0", "got": "12.0.0"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 1, 2, 4, 5], "dcs": [[1, true, 497, ""], [2, true, 507, ""], [3, true, 271, ""], [4, true, 885, ""], [5, true, 998, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,1,2,4,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 1771, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 1875}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2027-01-01 00:04:37", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 625], ["movies", "movies", 962], ["tv", "tv", 1107], ["live", "live", 3080], ["radio", "radio", 8244], ["youtube", "youtube", 1772], ["telegram", "telegram", 271], ["library", "library", 1871], ["catalog", "catalog", 962], ["browse", "browse", 7571], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 625], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drives"`
- PASS file types: the app stayed open through all of them: `{"pid": ["5618", "5618"]}`
- PASS file types: all the common kinds play (40 of 40 kinds): `{"no": []}`
- PASS torrent engine: loads and answers: `{"abi": "x86_64", "answer": {"error": "timeout", "hash": "0123456789abcdef0123456789abcdef01234567", "peers": 0, "v": 1}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 649, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## car / live - OK  ({"api": "33", "abi": "x86_64", "model": "Android SDK built for x86_64", "characteristics": "automotive", "webview": "123.0.6312.99", "leanback": false})
- PASS app starts (debug build): `{"pid": "5093", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1623\nWaitTime: 1635\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "12.0.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 13; Android SDK built for x86_64 Build/TEA1.250515.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/123.0.6312.99 Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "tablet", "dev": "automotive_os", "bigint": true, "ws": true, "w": 1024, "h": 596}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 2, 1, 4, 5], "dcs": [[1, true, 439, ""], [2, true, 383, ""], [3, true, 283, ""], [4, true, 704, ""], [5, true, 832, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,2,1,4,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2026, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2146}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2027-01-01 00:02:34", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 625], ["movies", "movies", 962], ["tv", "tv", 1107], ["live", "live", 3080], ["radio", "radio", 8244], ["youtube", "youtube", 1781], ["telegram", "telegram", 271], ["library", "library", 1871], ["catalog", "catalog", 962], ["browse", "browse", 7571], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 625], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drives"`
- PASS torrent engine: loads and answers: `{"abi": "x86_64", "answer": {"error": "timeout", "hash": "0123456789abcdef0123456789abcdef01234567", "peers": 0, "v": 1}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 649, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## phone / bundled - OK  ({"api": "35", "abi": "x86_64", "model": "sdk_gphone64_x86_64", "characteristics": "emulator", "webview": "124.0.6367.219", "leanback": false})
- PASS app starts (debug build): `{"pid": "4910", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1255\nWaitTime: 1264\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "12.0.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 15; sdk_gphone64_x86_64 Build/AE3A.240806.043; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.219 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 842}`
- PASS built-in copy shown (web of this commit): `{"want": "12.0.0", "got": "12.0.0"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 2, 1, 4, 5], "dcs": [[1, true, 452, ""], [2, true, 419, ""], [3, true, 331, ""], [4, true, 729, ""], [5, true, 811, ""]], "checks": [["browser", true, ""], ["clock", true, "-1"], ["net", true, ""], ["tg", true, "3,2,1,4,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2232, "authKey": true, "dc": 4, "answer": "ok:CA", "ms": 2334}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2027-01-01 00:03:20", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.1, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 65], ["search", "hub", 602], ["movies", "movies", 950], ["tv", "tv", 1095], ["live", "live", 3072], ["radio", "radio", 8233], ["youtube", "youtube", 1787], ["telegram", "telegram", 257], ["library", "library", 1862], ["catalog", "catalog", 950], ["browse", "browse", 7556], ["topics", "topics", 125], ["watch", "watch", 768], ["hub", "hub", 602], ["find", "find", 101], ["mysources", "mysources", 346], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 187], ["drives"`
- PASS file types: the app stayed open through all of them: `{"pid": ["4624", "4624"]}`
- PASS file types: all the common kinds play (40 of 40 kinds): `{"no": []}`
- PASS torrent engine: loads and answers: `{"abi": "x86_64", "answer": {"error": "timeout", "hash": "0123456789abcdef0123456789abcdef01234567", "peers": 0, "v": 1}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 540, "telegram": true, "state": "off"}`
- PASS Continue watching outside the app: put, changed, taken away: `{"kind": {"t": "phone", "r": "ask"}, "answer": {"a": 1, "b": 1, "c": 0}}`
- PASS a new-episode reminder shows its notification: `{"answer": {"st": "granted", "n": 1}, "seen": true}`
- PASS no crash in logcat: `""`

## phone / live - OK  ({"api": "35", "abi": "x86_64", "model": "sdk_gphone64_x86_64", "characteristics": "emulator", "webview": "124.0.6367.219", "leanback": false})
- PASS app starts (debug build): `{"pid": "3190", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 2898\nWaitTime: 2919\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "12.0.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 15; sdk_gphone64_x86_64 Build/AE3A.240806.043; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.219 Mobile Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 842}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 4, 1, 2, 5], "dcs": [[1, true, 556, ""], [2, true, 716, ""], [3, true, 292, ""], [4, true, 407, ""], [5, true, 806, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,4,1,2,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2315, "authKey": true, "dc": 4, "answer": "ok:CA", "ms": 2432}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2027-01-01 00:01:11", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 4.1, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 65], ["search", "hub", 602], ["movies", "movies", 950], ["tv", "tv", 841], ["live", "live", 3072], ["radio", "radio", 8233], ["youtube", "youtube", 1787], ["telegram", "telegram", 257], ["library", "library", 1862], ["catalog", "catalog", 950], ["browse", "browse", 7556], ["topics", "topics", 125], ["watch", "watch", 768], ["hub", "hub", 602], ["find", "find", 101], ["mysources", "mysources", 346], ["srcedit", "srcedit", 291], ["srccheck", "srccheck", 187], ["drives",`
- PASS torrent engine: loads and answers: `{"abi": "x86_64", "answer": {"error": "timeout", "hash": "0123456789abcdef0123456789abcdef01234567", "peers": 0, "v": 1}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 540, "telegram": true, "state": "off"}`
- PASS Continue watching outside the app: put, changed, taken away: `{"kind": {"t": "phone", "r": "ask"}, "answer": {"a": 1, "b": 1, "c": 0}}`
- PASS a new-episode reminder shows its notification: `{"answer": {"st": "granted", "n": 1}, "seen": true}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## tablet / bundled - OK  ({"api": "30", "abi": "x86_64", "model": "sdk_gphone_x86_64", "characteristics": "emulator", "webview": "83.0.4103.106", "leanback": false})
- PASS app starts (debug build): `{"pid": "7079", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1799\nWaitTime: 1808\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "12.0.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86_64 Build/RSR1.240422.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/83.0.4103.106 Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "tablet", "dev": "foldable", "bigint": true, "ws": true, "w": 1280, "h": 820}`
- PASS built-in copy shown (web of this commit): `{"want": "12.0.0", "got": "12.0.0"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 3, 4, 5, 2], "dcs": [[1, true, 445, ""], [2, true, 1195, ""], [3, true, 633, ""], [4, true, 683, ""], [5, true, 1021, ""]], "checks": [["browser", true, ""], ["clock", true, "-1"], ["net", true, ""], ["tg", true, "1,3,4,5,2"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2873, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3002}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2027-01-01 00:04:04", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 625], ["movies", "movies", 962], ["tv", "tv", 1107], ["live", "live", 3080], ["radio", "radio", 8142], ["youtube", "youtube", 1699], ["telegram", "telegram", 271], ["library", "library", 1871], ["catalog", "catalog", 1431], ["browse", "browse", 5907], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 625], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drives`
- PASS file types: the app stayed open through all of them: `{"pid": ["6691", "6691"]}`
- PASS file types: all the common kinds play (40 of 40 kinds): `{"no": []}`
- PASS torrent engine: loads and answers: `{"abi": "x86_64", "answer": {"error": "timeout", "hash": "0123456789abcdef0123456789abcdef01234567", "peers": 0, "v": 1}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 649, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## tablet / live - OK  ({"api": "30", "abi": "x86_64", "model": "sdk_gphone_x86_64", "characteristics": "emulator", "webview": "83.0.4103.106", "leanback": false})
- PASS app starts (debug build): `{"pid": "3946", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 2894\nWaitTime: 2929\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "12.0.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86_64 Build/RSR1.240422.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/83.0.4103.106 Safari/537.36 TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "tablet", "dev": "foldable", "bigint": true, "ws": true, "w": 1280, "h": 820}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 4, 1, 5, 2], "dcs": [[1, true, 1432, ""], [2, true, 1858, ""], [3, true, 1430, ""], [4, true, 1431, ""], [5, true, 1434, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "3,4,1,5,2"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 4093, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 4223}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2027-01-01 00:01:51", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.4, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 625], ["movies", "movies", 962], ["tv", "tv", 1107], ["live", "live", 3080], ["radio", "radio", 8142], ["youtube", "youtube", 1865], ["telegram", "telegram", 271], ["library", "library", 1871], ["catalog", "catalog", 962], ["browse", "browse", 5907], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 625], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drives"`
- PASS torrent engine: loads and answers: `{"abi": "x86_64", "answer": {"error": "timeout", "hash": "0123456789abcdef0123456789abcdef01234567", "peers": 0, "v": 1}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 649, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

## tv / bundled - OK  ({"api": "30", "abi": "x86", "model": "AOSP TV on x86", "characteristics": "emulator", "webview": "90.0.4430.91", "leanback": true})
- PASS app starts (debug build): `{"pid": "5378", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1063\nWaitTime: 1065\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "12.0.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; AOSP TV on x86 Build/RTU1.221129.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/90.0.4430.91 Mobile Safari/537.36 Android TV TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "tv", "dev": "tv", "bigint": true, "ws": true, "w": 960, "h": 540}`
- PASS built-in copy shown (web of this commit): `{"want": "12.0.0", "got": "12.0.0"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [3, 2, 5, 1, 4], "dcs": [[1, true, 1712, ""], [2, true, 1151, ""], [3, true, 647, ""], [4, true, 1963, ""], [5, true, 1195, ""]], "checks": [["browser", true, ""], ["clock", true, "-1"], ["net", true, ""], ["tg", true, "3,2,5,1,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2978, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3139}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2027-01-01 00:03:56", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.2, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 625], ["movies", "movies", 1431], ["tv", "tv", 1107], ["live", "live", 3080], ["radio", "radio", 8190], ["youtube", "youtube", 1693], ["telegram", "telegram", 271], ["library", "library", 1871], ["catalog", "catalog", 1431], ["browse", "browse", 7196], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 625], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drive`
- PASS file types: the app stayed open through all of them: `{"pid": ["5125", "5125"]}`
- PASS file types: all the common kinds play (40 of 40 kinds): `{"no": []}`
- PASS torrent engine: loads and answers: `{"abi": "x86", "answer": {"error": "engine_error", "v": 0}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 545, "telegram": true, "state": "off"}`
- PASS TV: the page uses its TV layout: `{"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}`
- PASS TV: the D-pad moves a focus that is on screen and marked: `[{"hash": "#/movies", "shell": "tv", "el": "a.tile \"New\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"Ray Gunn2026 · ★ 7.5\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"Charlie Chaplin Festival\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"His Girl Friday1940\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"Charlie C`
- PASS TV: OK opens a movie and Back comes back to the list, focus on screen: `{"cards": {"card": true, "el": true}, "before": {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}, "after": {"hash": "#/catalog/m=movie&v=cine&title=cat_popular&cat=top", "shell": "tv", "el": "button.card \"The Further Mis-Adventur\"", "inView": true, "mark": true}, "back": {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}}`
- PASS Continue watching outside the app: put, changed, taken away: `{"kind": {"t": "tv", "r": "none"}, "answer": {"a": 1, "b": 1, "c": 0}}`
- PASS no crash in logcat: `""`

## tv / live - OK  ({"api": "30", "abi": "x86", "model": "AOSP TV on x86", "characteristics": "emulator", "webview": "90.0.4430.91", "leanback": true})
- PASS app starts (debug build): `{"pid": "3107", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1351\nWaitTime: 1358\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "12.0.0", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; AOSP TV on x86 Build/RTU1.221129.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/90.0.4430.91 Mobile Safari/537.36 Android TV TeleNovaApp/11.16.0-debug BNStream/11.16.0-debug", "early": false, "appVer": "11.16.0-debug", "dataShell": "tv", "dev": "tv", "bigint": true, "ws": true, "w": 960, "h": 540}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 3, 5, 4], "dcs": [[1, true, 347, ""], [2, true, 670, ""], [3, true, 670, ""], [4, true, 1264, ""], [5, true, 755, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,2,3,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3054, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3236}`
- PASS service worker active: `{"sw": true, "scope": "https://bennymat93.github.io/TeleNova/web/", "controlled": true}`
- PASS built-in helper (Real-Debrid clock through HelperRelay): `{"status": 200, "body": "2027-01-01 00:01:31", "helper": "https://helper.telenova.invalid"}`
- PASS player plays a public HLS stream: `{"time": 3.2, "native": false}`
- PASS every page draws, no new errors: `{"pages": [["home", "home", 82], ["search", "hub", 625], ["movies", "movies", 296], ["tv", "tv", 296], ["live", "live", 3080], ["radio", "radio", 8190], ["youtube", "youtube", 1790], ["telegram", "telegram", 271], ["library", "library", 1871], ["catalog", "catalog", 1431], ["browse", "browse", 7196], ["topics", "topics", 147], ["watch", "watch", 784], ["hub", "hub", 625], ["find", "find", 138], ["mysources", "mysources", 358], ["srcedit", "srcedit", 759], ["srccheck", "srccheck", 203], ["drives"`
- PASS torrent engine: loads and answers: `{"abi": "x86", "answer": {"error": "engine_error", "v": 0}}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 545, "telegram": true, "state": "off"}`
- PASS TV: the page uses its TV layout: `{"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}`
- PASS TV: the D-pad moves a focus that is on screen and marked: `[{"hash": "#/movies", "shell": "tv", "el": "a.tile \"New\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"Ray Gunn2026 · ★ 7.5\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"Charlie Chaplin Festival\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"His Girl Friday1940\"", "inView": true, "mark": true}, {"hash": "#/movies", "shell": "tv", "el": "button.card \"Charlie C`
- PASS TV: OK opens a movie and Back comes back to the list, focus on screen: `{"cards": {"card": true, "el": true}, "before": {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}, "after": {"hash": "#/catalog/m=movie&v=cine&title=cat_popular&cat=top", "shell": "tv", "el": "button.card \"The Further Mis-Adventur\"", "inView": true, "mark": true}, "back": {"hash": "#/movies", "shell": "tv", "el": "a.tile \"Popular\"", "inView": true, "mark": true}}`
- PASS Continue watching outside the app: put, changed, taken away: `{"kind": {"t": "tv", "r": "none"}, "answer": {"a": 1, "b": 1, "c": 0}}`
- PASS no crash in logcat: `""`
- PASS release APK installs and starts: `"Performing Streamed Install\nSuccess\n"`

network checks really passed on: {"Telegram: diagnose() - browser, clock, network, DCs": ["tablet/bundled", "tablet/live", "phone/bundled", "phone/live", "tv/bundled", "tv/live"], "Telegram: MTProto connect + auth key + server answer": ["tablet/bundled", "tablet/live", "phone/bundled", "phone/live", "tv/bundled", "tv/live"]}
