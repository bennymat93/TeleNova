# V9.0 sleep watch - Android shell brief (for the android/ owner)

The web side is in `web/sleep.js` (self.TNSleep). An Android WebView has no Web Bluetooth, so the app must add a native
heart-rate bridge. No paid accounts or Play services are needed: it is plain BLE GATT, the standard Heart Rate service.

## Bridge contract: `window.TNNativeHR` (read by `NativeBridgeSource` in web/sleep.js)
```
TNNativeHR.available() -> boolean                    // BLE present and the app build has the bridge
TNNativeHR.start(onSample, onStatus) -> Promise<{name, id}>
    onSample(json | object): {"hr": 61, "contact": true|false|null, "rr": [ms, ...], "battery": 0-100|null}
    onStatus(json | object): {"connected": true|false}
TNNativeHR.stop()
```
Today the shell uses `evaluateJavascript` only (no `addJavascriptInterface`). Suggested shape: a small
`@JavascriptInterface` object `TNNativeHRBridge` plus a JS shim injected on page load that wraps it into the Promise
API above and delivers samples with `evaluateJavascript("window.__tnhr && __tnhr(" + json + ")")`.

## Native side
- Scan with a filter on service UUID `0000180d-0000-1000-8000-00805f9b34fb`; show a picker (name + RSSI).
- Connect `BluetoothGatt`, enable notifications on `00002a37-...` (write the CCC descriptor `00002902-...`), parse in
  JS (send the raw bytes as a hex string field `raw` if easier - web/sleep.js `core.parseHR` accepts byte arrays; then
  map `raw` -> bytes before calling onSample) or parse natively (flags bit0 uint16, bits1-2 contact, bit3 energy,
  bit4 RR in 1/1024 s).
- Battery: read `0x180F/0x2A19` every 10 minutes when present.
- Permissions: `BLUETOOTH_SCAN` (with `neverForLocation`), `BLUETOOTH_CONNECT` on API 31+; `ACCESS_FINE_LOCATION`
  on API <= 30. Ask only when the viewer presses "Connect" in the Sleep setup.
- Auto-reconnect with back-off (2 s x tries, at most 6) after `onConnectionStateChange` DISCONNECTED.
- Health data stays in the WebView's own storage; the bridge must not log HR values or send them anywhere.

## Important existing behaviour (verified in the design)
`MainActivity.java` onStop pauses every `<video>`: a phone with its screen off cannot be the player. Phase 3 (9.0.x):
a foreground service (`connectedDevice`) running the detector in Java (port of `core.Detector`, same JSON trace vectors
as `src/qa/web/t_sleep.js`) posting states to the Worker mailbox `PUT /sleep/<32 hex>` (states only, see below),
so the phone can be the hub for an Android TV / Kodi player while its screen is off.

## Mailbox (already deployed in worker/index.js)
`PUT /sleep/<32 hex>` body `{"v":1,"seq":n,"state":"NO_DATA|AWAKE|DROWSY|PROBABLY|DETECTED","conf":0-1,"tier":"B|C",
"onset_age_s":n|null,"detect_age_s":n|null}` (<= 512 bytes, 10-minute TTL, any other field is dropped);
`GET` returns it plus `age_s`; `DELETE` clears it. Send a heartbeat every 30 s; the player treats > 150 s as NO_DATA.
Origin header must be an allowed web origin (the WebView page origin already is).

## Android TV / streamers
Most TV boxes have BLE; the same bridge lets the TV app read a band directly (player and sensor on one device).
