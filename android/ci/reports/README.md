# Android CI report

run: https://github.com/bennymat93/TeleNova/actions/runs/49142270573
commit: a8793156, signed: false, emulator jobs: failure, version: -

## phone - FAILED  ({"api": "35", "abi": "x86_64", "model": "sdk_gphone64_x86_64", "characteristics": "emulator", "webview": "124.0.6367.219"})
- FAIL app starts (debug build): `{"pid": ""}`
- FAIL smoke run: `"no WebView page over DevTools: "`

## tablet - OK  ({"api": "30", "abi": "x86_64", "model": "sdk_gphone_x86_64", "characteristics": "emulator", "webview": "83.0.4103.106"})
- PASS app starts (debug build): `{"pid": "2945"}`
- PASS page loads in the app: `{"ready": true, "web": "10.0.6", "android": true, "native": true, "shell": true, "ua": "Mozilla/5.0 (Linux; Android 11; sdk_gphone_x86_64 Build/RSR1.240422.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/83.0.4103.106 Safari/537.36 TeleNovaApp/10.0.6-debug BNStream/10.0.6-debug", "dataShell": "tablet", "dev": "foldable", "bigint": true, "ws": true, "w": 1280, "h": 820}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 3, 5, 4], "dcs": [[1, true, 564, ""], [2, true, 754, ""], [3, true, 816, ""], [4, true, 1208, ""], [5, true, 1156, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,2,3,5,4"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 3219, "authKey": true, "dc": 4, "answer": "ok:US", "ms": 3348}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 381, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

## tv - FAILED  ({"api": "30", "abi": "x86", "model": "AOSP TV on x86", "characteristics": "emulator", "webview": "90.0.4430.91"})
- PASS app starts (debug build): `{"pid": "2909"}`
- FAIL page loads in the app: `{"__err": "{\"id\": 1, \"error\": {\"code\": -32000, \"message\": \"Execution context was destroyed.\"}}"}`
- PASS Telegram: diagnose() - browser, clock, network, DCs: `{"reason": null, "reachable": [1, 2, 3, 4, 5], "dcs": [[1, true, 406, ""], [2, true, 5052, ""], [3, true, 5053, ""], [4, true, 5055, ""], [5, true, 5055, ""]], "checks": [["browser", true, ""], ["clock", true, "0"], ["net", true, ""], ["tg", true, "1,2,3,4,5"]]}`
- PASS Telegram: MTProto connect + auth key + server answer: `{"lib": true, "connected": true, "connectMs": 2209, "authKey": true, "dc": 4, "answer": "ok:CA", "ms": 2396}`
- PASS Telegram: sign-in page draws: `{"hash": "#/tglogin", "len": 317, "telegram": true, "state": "off"}`
- PASS no crash in logcat: `""`

