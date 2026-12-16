package io.github.anilbeesetti.nextlib.media3ext.ffdecoder;

import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.decoder.DecoderInputBuffer;
import androidx.media3.decoder.SimpleDecoderOutputBuffer;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;
import java.util.List;

/**
 * 11.5.0 (TeleNova): frames of a sound Gemini does not take (AC-3, E-AC-3, DTS, TrueHD, Vorbis) -> 16 kHz mono
 * 16-bit PCM, with the FFmpeg decoders that are already in the APK (nextlib). Lives in nextlib's package because its
 * FfmpegAudioDecoder is package-private; only its public SimpleDecoder API is used. Called off the UI thread by
 * io.github.bennymat93.telenova.MainActivity ("adecode"), for web/audiofetch.js decodePack.
 */
public final class TnAudioDecode {
    private TnAudioDecode() {}

    public static String mimeOf(String kind) {
        switch (kind) {
            case "ac3": return "audio/ac3";
            case "eac3": return "audio/eac3";
            case "dts": return "audio/vnd.dts";
            case "truehd": return "audio/true-hd";
            case "vorbis": return "audio/vorbis";
            default: return null;
        }
    }

    /** Xiph-laced CodecPrivate (Matroska Vorbis) -> [identification, setup], as FFmpeg's vorbis extradata wants. */
    static List<byte[]> vorbisInit(byte[] priv) {
        List<byte[]> out = new ArrayList<>();
        if (priv == null || priv.length < 3 || priv[0] != 2) return out;
        int p = 1;
        int[] len = new int[2];
        for (int i = 0; i < 2; i++) { int v = 0; while (p < priv.length && (priv[p] & 0xff) == 255) { v += 255; p++; } if (p >= priv.length) return out; v += priv[p++] & 0xff; len[i] = v; }
        int a = p, b = a + len[0], c = b + len[1];
        if (c > priv.length) return out;
        byte[] id = new byte[len[0]]; System.arraycopy(priv, a, id, 0, len[0]);
        byte[] setup = new byte[priv.length - c]; System.arraycopy(priv, c, setup, 0, setup.length);
        out.add(id); out.add(setup);
        return out;
    }

    /** -> 16 kHz mono little-endian PCM16, or null when no decoder / nothing decoded. */
    public static byte[] decode(String kind, byte[] data, int[] sizes, int rate, int chan, byte[] priv) throws Exception {
        String mime = mimeOf(kind);
        if (mime == null || !FfmpegLibrary.supportsFormat(mime)) return null;
        int max = 1;
        for (int s : sizes) max = Math.max(max, s);
        Format.Builder fb = new Format.Builder().setSampleMimeType(mime)
                .setSampleRate(rate > 0 ? rate : 48000).setChannelCount(chan > 0 ? chan : 2);
        if ("vorbis".equals(kind)) fb.setInitializationData(vorbisInit(priv));
        FfmpegAudioDecoder dec = new FfmpegAudioDecoder(fb.build(), 16, 16, max + 64, false);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        double carry = 0, acc = 0; int accN = 0;
        try {
            int i = 0, off = 0;
            boolean eos = false;
            long until = System.currentTimeMillis() + 60000;
            while (System.currentTimeMillis() < until) {
                DecoderInputBuffer in;
                while (!eos && (in = dec.dequeueInputBuffer()) != null) {
                    if (i >= sizes.length) { in.setFlags(C.BUFFER_FLAG_END_OF_STREAM); dec.queueInputBuffer(in); eos = true; break; }
                    int n = sizes[i];
                    in.ensureSpaceForWrite(n);
                    in.data.put(data, off, n);
                    in.timeUs = i * 32000L;
                    in.flip();                          // 11.5.2: the decoder reads limit() as the packet size
                    dec.queueInputBuffer(in);
                    off += n; i++;
                }
                SimpleDecoderOutputBuffer ob = dec.dequeueOutputBuffer();
                if (ob == null) { Thread.sleep(2); continue; }
                if (ob.isEndOfStream()) { ob.release(); break; }
                ByteBuffer d = ob.data;
                int ch = Math.max(1, dec.getChannelCount()), sr = Math.max(8000, dec.getSampleRate());
                double step = sr / 16000.0;
                if (d != null) {
                    d.order(ByteOrder.LITTLE_ENDIAN);
                    int frames = d.remaining() / (2 * ch), base = d.position();
                    for (int f = 0; f < frames; f++) {
                        int s = 0;
                        for (int k = 0; k < ch; k++) s += d.getShort(base + (f * ch + k) * 2);
                        acc += (double) s / ch; accN++;
                        carry += 1;
                        if (carry >= step) {                       // box average down to 16 kHz
                            carry -= step;
                            int v = (int) Math.max(-32768, Math.min(32767, Math.round(acc / accN)));
                            out.write(v & 0xff); out.write((v >> 8) & 0xff);
                            acc = 0; accN = 0;
                        }
                    }
                }
                ob.release();
            }
        } finally {
            dec.release();
        }
        return out.size() > 0 ? out.toByteArray() : null;
    }
}
