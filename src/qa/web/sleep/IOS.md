# V9.0 sleep watch - iOS / iPadOS / Mac shell brief (for the ios-app/ and mac-app/ owners)

Owner decision: NO paid Apple Developer account. So no watchOS app and no HealthKit (it needs signing entitlements;
sideload behaviour not verified). Apple Watch support goes through third-party apps that make the watch broadcast its
heart rate as a standard BLE Heart Rate sensor (service 0x180D) - which apps work is not verified per app; the Setup
screen says so. Safari / WKWebView pages have no Web Bluetooth, so the app needs a CoreBluetooth bridge.

## Bridge contract: `window.TNNativeHR` (same as Android, read by `NativeBridgeSource` in web/sleep.js)
```
TNNativeHR.available() -> boolean
TNNativeHR.start(onSample, onStatus) -> Promise<{name, id}>
    onSample: {"hr": 61, "contact": true|false|null, "rr": [ms], "battery": 0-100|null}
    onStatus: {"connected": true|false}
TNNativeHR.stop()
```
The shells already have `WKScriptMessageHandlerWithReply`: inject a user script that defines `TNNativeHR` and calls
`webkit.messageHandlers.tnhr.postMessage({op: 'start'|'stop'|'available'})`; deliver samples with
`evaluateJavaScript("window.__tnhr && __tnhr(" + json + ")")`.

## Native side (Swift, `HRCentral.swift`)
- `CBCentralManager.scanForPeripherals(withServices: [CBUUID(string: "180D")])`, picker list, connect, discover
  `2A37`, `setNotifyValue(true)`, parse the flags byte (uint16 bit0, contact bits1-2, energy bit3, RR bit4 in 1/1024 s).
- Battery `180F/2A19` every 10 minutes when present.
- Info.plist: `NSBluetoothAlwaysUsageDescription` (he/en/ru text: "to read heart rate from your watch or band while
  you watch, to pause when you fall asleep; the data stays on this device").
- Background: the player is in the foreground anyway; `bluetooth-central` background mode only for the hub case
  (iPad/iPhone as a sensor hub for a TV), not verified for free sideloaded builds.
- Never log HR values; nothing leaves the device except hub STATES to the Worker mailbox (`PUT /sleep/<32 hex>`,
  states only, see ANDROID.md "Mailbox").

## Built in 11.18.0
`ios-app/Sources/HeartRate.swift` + `HrParse.swift` (shared with the Mac app), `window.TNNativeHR` in both `Resources/bridge.js`
(ops `hrStart` / `hrStop`), tests `ios-app/Tests/HrParseTests.swift` and `t_bridge_sleep.js`. Not tried with a real watch.
An app older than 11.18.0 still shows "needs an app update"; the hub on another device works as before.
