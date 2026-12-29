import Foundation

// 11.18.0: the pure half of the sleep watch's Bluetooth bridge (HeartRate.swift), the twin of Android's HrParse.java:
// one Heart Rate Measurement (GATT 0x2A37) -> the sample of the TNNativeHR contract (src/qa/web/sleep/IOS.md):
// {"hr":61,"contact":true|false|null,"rr":[ms,...],"battery":0-100|null}. Values are never logged.
enum HrParse {
    /// nil when the packet is too short to hold a heart rate; battery < 0 = unknown
    static func json(_ v: [UInt8], battery: Int) -> String? {
        guard v.count >= 2 else { return nil }
        let flags = v[0], wide = flags & 0x01 != 0
        guard v.count >= (wide ? 3 : 2) else { return nil }
        let hr = wide ? Int(v[1]) | Int(v[2]) << 8 : Int(v[1])
        var i = wide ? 3 : 2
        let contact = flags & 0x04 == 0 ? "null" : (flags & 0x02 != 0 ? "true" : "false")
        if flags & 0x08 != 0 { i += 2 }                 // energy expended: not used
        var rr: [String] = []
        if flags & 0x10 != 0 {
            while i + 1 < v.count {
                let raw = Int(v[i]) | Int(v[i + 1]) << 8
                rr.append(String(Int((Double(raw) * 1000 / 1024).rounded())))
                i += 2
            }
        }
        let bat = battery < 0 ? "null" : String(min(100, battery))
        return "{\"hr\":\(hr),\"contact\":\(contact),\"rr\":[\(rr.joined(separator: ","))],\"battery\":\(bat)}"
    }

    /// signal strength in words a list row can show: 0...3 bars
    static func bars(_ rssi: Int) -> Int { rssi >= -60 ? 3 : rssi >= -75 ? 2 : rssi >= -90 ? 1 : 0 }
}
