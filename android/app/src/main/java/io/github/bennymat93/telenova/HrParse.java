package io.github.bennymat93.telenova;

/**
 * V10: one Heart Rate Measurement (GATT 0x2A37) -> the sample JSON of the TNNativeHR contract
 * (src/qa/web/sleep/ANDROID.md): {"hr":61,"contact":true|false|null,"rr":[ms,...],"battery":0-100|null}.
 * Pure Java (unit-tested). Values are never logged.
 */
final class HrParse {
    private HrParse() {}

    /** null when the packet is too short to hold a heart rate. battery < 0 = unknown. */
    static String json(byte[] v, int battery) {
        if (v == null || v.length < 2) return null;
        int flags = v[0] & 0xff, i = 1;
        boolean wide = (flags & 0x01) != 0;
        if (v.length < (wide ? 3 : 2)) return null;
        int hr = wide ? ((v[1] & 0xff) | ((v[2] & 0xff) << 8)) : (v[1] & 0xff);
        i += wide ? 2 : 1;
        String contact = (flags & 0x04) == 0 ? "null" : ((flags & 0x02) != 0 ? "true" : "false");
        if ((flags & 0x08) != 0) i += 2;                 // energy expended: not used
        StringBuilder rr = new StringBuilder("[");
        if ((flags & 0x10) != 0) {
            for (int n = 0; i + 1 < v.length; i += 2, n++) {
                int raw = (v[i] & 0xff) | ((v[i + 1] & 0xff) << 8);
                if (n > 0) rr.append(',');
                rr.append(Math.round(raw * 1000.0 / 1024.0));
            }
        }
        rr.append(']');
        return "{\"hr\":" + hr + ",\"contact\":" + contact + ",\"rr\":" + rr + ",\"battery\":" + (battery < 0 ? "null" : String.valueOf(Math.min(100, battery))) + "}";
    }
}
