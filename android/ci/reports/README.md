# Android CI report

run: https://github.com/bennymat93/TeleNova/actions/runs/49143231510
commit: 19da64ac, signed: false, emulator jobs: success, version: -

## phone - OK  ({"api": "35", "abi": "x86_64", "model": "sdk_gphone64_x86_64", "characteristics": "emulator", "webview": "124.0.6367.219"})
- PASS app starts (debug build): `{"pid": "2366", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 5068\nWaitTime: 5070\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.6", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 15; sdk_gphone64_x86_64 Build/AE3A.240806.043; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.219 Mobile Safari/537.36 TeleNovaApp/10.0.6-debug BNStream/10.0.6-debug", "dataShell": "phone", "dev": "phone", "bigint": true, "ws": true, "w": 412, "h": 842}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 3, 5, 4], "dcs": [[1, true, 225, ""], [2, true, 793, ""], [3, true, 817, ""], [4, true, 1192, ""], [5, true, 1076, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,2,3,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2448, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2570}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 371, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## tablet - OK  ({"api": "30", "abi": "x86_64", "model": "sdk_gphone_x86_64", "characteristics": "emulator", "webview": "83.0.4103.106"})
- PASS app starts (debug build): `{"pid": "2965", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1912\nWaitTime: 1915\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.6", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86_64 Build/RSR1.240422.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/83.0.4103.106 Safari/537.36 TeleNovaApp/10.0.6-debug BNStream/10.0.6-debug", "dataShell": "tablet", "dev": "foldable", "bigint": true, "ws": true, "w": 1280, "h": 820}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 3, 5, 4], "dcs": [[1, true, 371, ""], [2, true, 560, ""], [3, true, 588, ""], [4, true, 1012, ""], [5, true, 921, ""]], "checks": [["browser", true, ""], ["clock", true, "1"], ["net", true, ""], ["tg", true, "1,2,3,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 22734, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 22870}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 381, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## tv - OK  ({"api": "30", "abi": "x86", "model": "AOSP TV on x86", "characteristics": "emulator", "webview": "90.0.4430.91"})
- PASS app starts (debug build): `{"pid": "2924", "am": "Starting: Intent { cmp=io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity }\nStatus: ok\nLaunchState: COLD\nActivity: io.github.bennymat93.telenova.debug/io.github.bennymat93.telenova.MainActivity\nTotalTime: 1988\nWaitTime: 1990\nComplete", "log": ""}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.6", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; AOSP TV on x86 Build/RTU1.221129.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/90.0.4430.91 Mobile Safari/537.36 Android TV TeleNovaApp/10.0.6-debug BNStream/10.0.6-debug", "dataShell": "tv", "dev": "tv", "bigint": true, "ws": true, "w": 960, "h": 540}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 4, 3, 2, 5], "dcs": [[1, true, 484, ""], [2, true, 5006, ""], [3, true, 649, ""], [4, true, 616, ""], [5, true, 5010, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,4,3,2,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2621, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 2741}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 317, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

