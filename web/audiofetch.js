'use strict';
// V7.0 (design700 D2-A, D3): the sound of a video, read AHEAD of the picture without playing it, for the subtitle engine
// (subengine.js). The demux helpers moved here from aisubs.js (aisubs.js takes them from here).
//
// PUBLIC API (self.TNAudioFetch; require()-able in node):
//   open(ctx, deps?) -> Promise<reader | null>     ctx = {src, kind: 'file'|'hls'|'live'|'embed', video?, hls?, nativeBuf?() -> s}
//     reader = {how: 'hls' | 'mp4' | 'mkv' | 'yt' | 'none', via: 'direct'|'pc'|'relay'|'native'|'yt', live: bool, duration: s | 0, why?: string,
//               read(from, to, signal) -> Promise<{mime, bytes, start, dur} | null>,   seconds of the video's own clock
//               edge() -> s (live: the newest second the playlist holds), close()}
//     open() returns {how: 'none', why} when the source cannot be read here ('cors', 'encrypted', 'codec', 'mkv', 'embed')
//   plan(ctx) -> ['direct','pc','rdrelay'|'relay','native','text','retry'] | ['yt']  8.0.1: the reader chain for a URL
//   governor(video, nativeBuf?) -> {slots() -> 1..3, ahead() -> s}   C2: prefetch competes with playback; >= 30 s
//                                  buffered ahead -> up to 3 requests, else 1 (Telegram /tgstream/: at most 2)
//   pack(chunk) -> {mime, bytes}   C3: the original AAC as it is (never WAV except a short first chunk); Opus via
//                                  WebCodecs is NOT done yet (needs an Ogg muxer) - reported, not claimed
//   helpers: tsAudio, packedAudio, adtsFrames, adtsHeader, speechSegs, silenceCut, align, wav, decodeMono, concat, b64,
//            parseM3u8, mp4Index, coalesce
(function (G) {
  if (G.TNAudioFetch) { if (typeof module !== 'undefined' && module.exports) module.exports = G.TNAudioFetch; return; }

  // ------------------------------------------------------------ demux helpers (from aisubs.js, unchanged behaviour)
  function tsAudio(buf) {
    const d = new Uint8Array(buf);
    let pmt = -1, apid = -1, kind = 0;
    const parts = [];
    let cur = null;
    for (let off = 0; off + 188 <= d.length; off += 188) {
      if (d[off] !== 0x47) { const n = d.indexOf(0x47, off + 1); if (n < 0) break; off = n - 188; continue; }
      const pusi = (d[off + 1] & 0x40) !== 0, pid = ((d[off + 1] & 0x1f) << 8) | d[off + 2], afc = (d[off + 3] >> 4) & 3;
      let p = off + 4;
      if (afc === 2) continue;
      if (afc === 3) p += 1 + d[p];
      if (p >= off + 188) continue;
      if (pid === 0 && pusi) { p += 1 + d[p]; pmt = ((d[p + 10] & 0x1f) << 8) | d[p + 11]; continue; }
      if (pid === pmt && pusi && apid < 0) {
        p += 1 + d[p];
        const secLen = ((d[p + 1] & 0x0f) << 8) | d[p + 2], end = Math.min(p + 3 + secLen - 4, off + 188);
        const piLen = ((d[p + 10] & 0x0f) << 8) | d[p + 11];
        for (let q = p + 12 + piLen; q + 5 <= end;) {
          const st = d[q], epid = ((d[q + 1] & 0x1f) << 8) | d[q + 2], esLen = ((d[q + 3] & 0x0f) << 8) | d[q + 4];
          // 11.5.0: AAC / MP3 first; AC-3 (0x81), E-AC-3 (0x87) and private data carrying an AC-3 / E-AC-3 / DTS
          // descriptor (0x6A / 0x7A / 0x7B) are decoded on the device (decodePack)
          let k = st === 0x0f || st === 0x03 || st === 0x04 ? st : st === 0x81 ? 'ac3' : st === 0x87 ? 'eac3' : 0;
          if (st === 0x06) for (let r = q + 5; r + 2 <= q + 5 + esLen && !k; r += 2 + d[r + 1]) k = d[r] === 0x6a ? 'ac3' : d[r] === 0x7a ? 'eac3' : d[r] === 0x7b ? 'dts' : 0;
          if (k && (apid < 0 || (typeof kind === 'string' && typeof k === 'number'))) { apid = epid; kind = k; }
          q += 5 + esLen;
        }
        continue;
      }
      if (pid !== apid) continue;
      if (pusi) {
        if (d[p] === 0 && d[p + 1] === 0 && d[p + 2] === 1) p += 9 + d[p + 8];
        cur = true;
      }
      if (cur && p < off + 188) parts.push(d.subarray(p, off + 188));
    }
    if (apid < 0) return {mime: '', why: 'noaudio'};
    if (typeof kind === 'string') return {mime: '', why: 'codec', dec: kind, bytes: concat(parts)};
    return {mime: kind === 0x0f ? 'audio/aac' : 'audio/mp3', bytes: concat(parts)};
  }
  function packedAudio(buf) {
    const d = new Uint8Array(buf);
    let p = 0;
    while (d[p] === 0x49 && d[p + 1] === 0x44 && d[p + 2] === 0x33) {
      const size = ((d[p + 6] & 0x7f) << 21) | ((d[p + 7] & 0x7f) << 14) | ((d[p + 8] & 0x7f) << 7) | (d[p + 9] & 0x7f);
      p += 10 + size;
    }
    if (d[p] === 0xff && (d[p + 1] & 0xf6) === 0xf0) return {mime: 'audio/aac', bytes: d.subarray(p)};
    if (d[p] === 0xff && (d[p + 1] & 0xe0) === 0xe0) return {mime: 'audio/mp3', bytes: d.subarray(p)};
    if (d[p] === 0x0b && d[p + 1] === 0x77) return {mime: '', why: 'codec', dec: (d[p + 5] >> 3) > 10 ? 'eac3' : 'ac3', bytes: d.subarray(p)};   // 11.5.0: raw AC-3 / E-AC-3 segments
    return null;
  }
  const concat = (list) => { let n = 0; for (const x of list) n += x.length; const o = new Uint8Array(n); let i = 0; for (const x of list) { o.set(x, i); i += x.length; } return o; };
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return G.btoa ? G.btoa(s) : Buffer.from(s, 'binary').toString('base64'); };
  function wav(pcm) {
    const out = new Uint8Array(44 + pcm.length * 2), v = new DataView(out.buffer);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
    w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    v.setUint16(22, 1, true); v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    w(36, 'data'); v.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, pcm[i] * 32767)), true);
    return out;
  }
  function speechSegs(x, sr) {
    const hop = Math.max(1, Math.round(sr * 0.02)), n = Math.floor(x.length / hop);
    if (n < 5) return [];
    const en = new Float32Array(n);
    for (let i = 0; i < n; i++) { let a = 0; for (let k = i * hop, z = k + hop; k < z; k++) a += x[k] * x[k]; en[i] = Math.sqrt(a / hop); }
    const sorted = Float32Array.from(en).sort();
    const floor = sorted[Math.floor(n * 0.15)], peak = sorted[Math.floor(n * 0.97)];
    const thr = Math.max(floor * 2.5, floor + (peak - floor) * 0.12, 0.004);
    const segs = [];
    let on = -1, quiet = 0, loud = 0;
    for (let i = 0; i < n; i++) {
      if (en[i] > thr) { loud++; quiet = 0; if (on < 0 && loud >= 3) on = i - 2; }
      else { loud = 0; if (on >= 0 && ++quiet >= 15) { segs.push({s: on * 0.02, e: (i - quiet + 1) * 0.02}); on = -1; quiet = 0; } }
    }
    if (on >= 0) segs.push({s: on * 0.02, e: n * 0.02});
    return segs.filter((g) => g.e - g.s >= 0.12);
  }
  // 11.17.0: where somebody speaks, for the subtitle sync. The band of the voice only (about 250-3500 Hz: a film's bass and
  // hiss are left out) and a threshold that follows the scene (10 s around): one loud scene no longer hides quiet talk
  function voiceSegs(x, sr) {
    const hop = Math.max(1, Math.round(sr * 0.02)), n = Math.floor(x.length / hop);
    if (n < 25) return [];
    const ah = Math.exp(-2 * Math.PI * 250 / sr), al = 1 - Math.exp(-2 * Math.PI * 3500 / sr), lv = new Float32Array(n);
    let px = 0, h1 = 0, h2 = 0, p1 = 0, l1 = 0;
    for (let i = 0; i < n; i++) {
      let a = 0;
      for (let k = i * hop, z = k + hop; k < z; k++) {
        const y = ah * (h1 + x[k] - px); px = x[k]; h1 = y;
        const y2 = ah * (h2 + y - p1); p1 = y; h2 = y2;
        l1 += al * (y2 - l1);
        a += l1 * l1;
      }
      lv[i] = 10 * Math.log10(a / hop + 1e-9);
    }
    const sm = new Float32Array(n);
    for (let i = 0; i < n; i++) { let a = 0, c = 0; for (let k = Math.max(0, i - 2); k <= Math.min(n - 1, i + 2); k++) { a += lv[k]; c++; } sm[i] = a / c; }
    const step = 100, thr = [];
    for (let b = 0; b < n; b += step) {
      const w = Array.from(sm.subarray(Math.max(0, b - 250), Math.min(n, b + step + 250))).sort((p, q) => p - q);
      const lo = w[Math.floor(w.length * 0.15)], hi = w[Math.floor(w.length * 0.92)];
      thr.push(hi - lo < 6 ? Infinity : Math.max(-62, lo + (hi - lo) * 0.45));
    }
    const out = [];
    let on = -1, quiet = 0;
    for (let i = 0; i < n; i++) {
      if (sm[i] > thr[Math.floor(i / step)]) { if (on < 0) on = i; quiet = 0; }
      else if (on >= 0 && ++quiet >= 20) { out.push({s: on * 0.02, e: (i - quiet + 1) * 0.02}); on = -1; quiet = 0; }
    }
    if (on >= 0) out.push({s: on * 0.02, e: n * 0.02});
    return out.filter((g) => g.e - g.s >= 0.2);
  }
  function silenceCut(segs, target, total) {
    let best = -1, bestLen = 0;
    const gaps = [];
    for (let i = 0; i <= segs.length; i++) {
      const a = i === 0 ? 0 : segs[i - 1].e, b = i === segs.length ? total : segs[i].s;
      if (b > a) gaps.push({a, b});
    }
    for (const g of gaps) {
      const mid = (g.a + g.b) / 2;
      if (mid < target - 4 || mid > Math.min(total - 0.3, target + 1)) continue;
      if (g.b - g.a > bestLen) { bestLen = g.b - g.a; best = mid; }
    }
    return best;
  }
  async function decodeMono(bytes, ac) {
    ac = ac || G.__tnAiCtx;
    // 11.17.0: no sound context of the player (it is made in a tap, for the AI only): an offline one decodes as well
    if (!ac || !ac.decodeAudioData) { const OC = G.OfflineAudioContext || G.webkitOfflineAudioContext; try { ac = OC ? new OC(1, 1, 44100) : null; } catch (e) { ac = null; } }
    if (!ac || !ac.decodeAudioData) return null;
    try {
      const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      const ab = await new Promise((ok, no) => { const p = ac.decodeAudioData(buf, ok, no); if (p && p.then) p.then(ok, no); });
      const a = ab.getChannelData(0), b = ab.numberOfChannels > 1 ? ab.getChannelData(1) : a;
      const out = new Float32Array(a.length); for (let i = 0; i < a.length; i++) out[i] = (a[i] + b[i]) / 2;
      return {x: out, sr: ab.sampleRate};
    } catch (e) { return null; }
  }
  // ------------------------------------------------------------ 11.5.0: ANY sound -> 16 kHz mono WAV for Gemini
  // Gemini takes wav / mp3 / aiff / aac / ogg / flac. Films and series very often carry AC-3 / E-AC-3 (DD / DDP 5.1),
  // DTS, TrueHD, Vorbis or plain PCM; before 11.5.0 those stopped the AI path with why 'codec'. Now the frames are decoded
  // here, on the device, to PCM, mixed to mono, brought to 16 kHz and sent as WAV. Ways, first that works (remembered per
  // codec for the session):
  //   native - the apps: TeleNovaNative.audioDecode (Android MediaCodec, iOS AVAudioConverter) - the system decoders
  //   wc     - WebCodecs AudioDecoder when this browser has the codec (isConfigSupported)
  //   wa     - Web Audio decodeAudioData of the raw AC-3 / E-AC-3 stream (Apple's CoreAudio decodes both)
  //   wasm   - 11.14.4: the playback engine's FFmpeg WebAssembly decoder (compat.js pcmDecode: AC-3, E-AC-3, DTS,
  //            Vorbis on any browser / WebView with WebAssembly; the same vendored, hash-checked files as playback),
  //            tried last because it loads the engine script and a decoder file (0.3-2 MB) the first time
  //   pcm    - plain PCM is converted right here (no decoder needed)
  // None works -> {why: 'codec', codec}: the text path / another source (the old behaviour). TrueHD has no decoder in
  // the engine (libmedia 1.3.1): it stays 'codec' unless the app's system decoder takes it.
  const DEC_WC = {ac3: ['ac-3'], eac3: ['ec-3'], dts: ['dtsc', 'dtsx', 'dtse', 'dtsh'], truehd: ['mlpa'], vorbis: ['vorbis']};
  const decWay = {};                       // kind -> the way that worked ('native' | 'wc' | 'wa' | 'wasm'), or 'none'
  const DEC_ORDER = ['native', 'wc', 'wa', 'wasm'];   // 11.14.4: the engine's WebAssembly decoder last
  const concatF = (list) => { let n = 0; for (const x of list) n += x.length; const o = new Float32Array(n); let i = 0; for (const x of list) { o.set(x, i); i += x.length; } return o; };
  const unb64 = (s) => {
    const bin = G.atob ? G.atob(String(s || '')) : Buffer.from(String(s || ''), 'base64').toString('binary');
    const o = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i); return o;
  };
  // mono Float32 at sr -> 16 kHz (box average: also the low-pass that keeps speech clean)
  function down16(x, sr) {
    if (!sr || Math.abs(sr - 16000) < 1) return x;
    const r = sr / 16000, n = Math.floor(x.length / r), out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.floor(i * r), b = Math.min(x.length, Math.max(a + 1, Math.floor((i + 1) * r)));
      let s = 0; for (let k = a; k < b; k++) s += x[k];
      out[i] = s / (b - a);
    }
    return out;
  }
  // interleaved PCM -> mono Float32. m: {chan, bits (16/24/32), float, be}
  function pcmMono(bytes, m) {
    const ch = Math.max(1, m.chan || 2), bits = m.bits || 16, bps = bits >> 3, fr = Math.floor(bytes.length / (bps * ch));
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), le = !m.be, out = new Float32Array(fr);
    for (let i = 0; i < fr; i++) {
      let s = 0;
      for (let c = 0; c < ch; c++) {
        const p = (i * ch + c) * bps;
        if (m.float) s += bits === 64 ? v.getFloat64(p, le) : v.getFloat32(p, le);
        else if (bits === 16) s += v.getInt16(p, le) / 32768;
        else if (bits === 24) { const b0 = bytes[p + (le ? 0 : 2)], b1 = bytes[p + 1], b2 = bytes[p + (le ? 2 : 0)]; s += (((b2 << 24) | (b1 << 16) | (b0 << 8)) >> 8) / 8388608; }
        else if (bits === 32) s += v.getInt32(p, le) / 2147483648;
        else s += (bytes[p] - 128) / 128;
      }
      out[i] = s / ch;
    }
    return out;
  }
  // AC-3 / E-AC-3 elementary stream -> its sync frames (0x0B77), with the rate / channels of the first one
  const AC3_SIZE = [[64, 69, 96], [64, 70, 96], [80, 87, 120], [80, 88, 120], [96, 104, 144], [96, 105, 144], [112, 121, 168], [112, 122, 168],
    [128, 139, 192], [128, 140, 192], [160, 174, 240], [160, 175, 240], [192, 208, 288], [192, 209, 288], [224, 243, 336], [224, 244, 336],
    [256, 278, 384], [256, 279, 384], [320, 348, 480], [320, 349, 480], [384, 417, 576], [384, 418, 576], [448, 487, 672], [448, 488, 672],
    [512, 557, 768], [512, 558, 768], [640, 696, 960], [640, 697, 960], [768, 835, 1152], [768, 836, 1152], [896, 975, 1344], [896, 976, 1344],
    [1024, 1114, 1536], [1024, 1115, 1536], [1152, 1253, 1728], [1152, 1254, 1728], [1280, 1393, 1920], [1280, 1394, 1920]];
  const AC3_CH = [2, 1, 2, 3, 3, 4, 4, 5];
  function ac3Frames(d) {
    const out = [];
    let rate = 0, chan = 0, kind = '';
    for (let p = 0; p + 7 <= d.length;) {
      if (d[p] !== 0x0b || d[p + 1] !== 0x77) { p++; continue; }
      const bsid = d[p + 5] >> 3;
      let len = 0, sr = 0, ch = 0;
      if (bsid <= 10) {
        const fs = d[p + 4] >> 6, code = d[p + 4] & 0x3f;
        if (fs === 3 || code >= 38) { p++; continue; }
        len = AC3_SIZE[code][fs] * 2; sr = [48000, 44100, 32000][fs]; ch = AC3_CH[d[p + 6] >> 5];
        if (!kind) kind = 'ac3';
      } else if (bsid <= 16) {
        len = ((((d[p + 2] & 7) << 8) | d[p + 3]) + 1) * 2;
        const fs = d[p + 4] >> 6;
        sr = fs === 3 ? [24000, 22050, 16000][(d[p + 4] >> 4) & 3] || 24000 : [48000, 44100, 32000][fs];
        ch = AC3_CH[(d[p + 4] >> 1) & 7] + (d[p + 4] & 1);
        if (!kind) kind = 'eac3';
      } else { p++; continue; }
      if (len < 7 || p + len > d.length) break;
      out.push(d.subarray(p, p + len));
      if (!rate) { rate = sr; chan = ch; }
      p += len;
    }
    return {frames: out, rate, chan, kind};
  }
  // 11.14.4: a DTS elementary stream (MPEG-TS) -> its frames: core sync 7F FE 80 01 (16-bit big-endian), each frame
  // running to the next core sync at or after the core's FSIZE (a DTS-HD extension substream stays with its core).
  // The WebAssembly decoder takes one frame per packet (the whole stream as one packet gave only its first frame).
  // No core sync found -> the stream as one piece (as before).
  const DTS_SR = [0, 8000, 16000, 32000, 0, 0, 11025, 22050, 44100, 0, 0, 12000, 24000, 48000, 0, 0];
  const DTS_CH = [1, 2, 2, 2, 2, 3, 3, 4, 4, 5, 6, 6, 6, 7, 8, 8];
  function dtsFrames(d) {
    const sync = (i) => d[i] === 0x7f && d[i + 1] === 0xfe && d[i + 2] === 0x80 && d[i + 3] === 0x01;
    let p = 0;
    while (p + 10 <= d.length && !sync(p)) p++;
    if (p + 10 > d.length) return {frames: d.length ? [d] : [], rate: 0, chan: 0};
    const out = [], am = ((d[p + 7] & 0x0f) << 2) | (d[p + 8] >> 6);
    const rate = DTS_SR[(d[p + 8] >> 2) & 0x0f] || 0, chan = am < 16 ? DTS_CH[am] : 0;
    while (p + 10 <= d.length) {
      const size = ((((d[p + 5] & 3) << 12) | (d[p + 6] << 4) | (d[p + 7] >> 4)) + 1);
      let q = p + Math.max(96, size);
      while (q + 4 <= d.length && !sync(q)) q++;
      if (q + 4 > d.length) { if (p + size <= d.length) out.push(d.subarray(p)); break; }
      out.push(d.subarray(p, q));
      p = q;
    }
    return {frames: out, rate, chan, kind: 'dts'};
  }
  async function decNative(kind, frames, m) {
    const N = G.TeleNovaNative;
    if (!N || typeof N.audioDecode !== 'function') return null;
    const r = await N.audioDecode({codec: kind, rate: m.rate || 0, chan: m.chan || 0, bits: m.bits || 0,
      data: b64(concat(frames)), sizes: frames.map((f) => f.length), priv: m.priv ? b64(m.priv) : ''});
    if (!r || !r.pcm || !r.rate) return null;
    const raw = unb64(r.pcm), n = raw.length >> 1, v = new DataView(raw.buffer, raw.byteOffset, raw.byteLength), x = new Float32Array(n);
    for (let i = 0; i < n; i++) x[i] = v.getInt16(i * 2, true) / 32768;
    return x.length ? {x, sr: Number(r.rate)} : null;
  }
  async function decWebCodecs(kind, frames, m) {
    const AD = G.AudioDecoder, EC = G.EncodedAudioChunk;
    if (typeof AD !== 'function' || typeof EC !== 'function') return null;
    for (const codec of DEC_WC[kind] || []) {
      const cfg = {codec, sampleRate: m.rate || 48000, numberOfChannels: m.chan || 2};
      if (m.priv && kind === 'vorbis') cfg.description = m.priv;
      let ok = false;
      try { ok = !!(await AD.isConfigSupported(cfg)).supported; } catch (e) { ok = false; }
      if (!ok) continue;
      const parts = [];
      let sr = 0;
      const dec = new AD({output: (ad) => {
        try {
          const n = ad.numberOfFrames, ch = ad.numberOfChannels, mono = new Float32Array(n), tmp = new Float32Array(n);
          sr = ad.sampleRate;
          for (let c = 0; c < ch; c++) { ad.copyTo(tmp, {planeIndex: c, format: 'f32-planar'}); for (let i = 0; i < n; i++) mono[i] += tmp[i] / ch; }
          parts.push(mono);
        } catch (e) { /* this frame is lost; the rest go on */ } finally { try { ad.close(); } catch (e) { /* closed */ } }
      }, error: () => {}});
      try {
        dec.configure(cfg);
        let ts = 0;
        for (const f of frames) { dec.decode(new EC({type: 'key', timestamp: ts, data: f})); ts += 32000; }
        await dec.flush();
      } catch (e) { /* what came out is kept */ } finally { try { dec.close(); } catch (e) { /* closed */ } }
      if (parts.length) return {x: concatF(parts), sr: sr || cfg.sampleRate};
    }
    return null;
  }
  // 11.14.4: the engine's WebAssembly decoder (compat.js, loaded on demand like the player does)
  async function decWasm(kind, frames, m) {
    let C = G.TNCompat;
    if ((!C || typeof C.pcmDecode !== 'function') && G.TN && typeof G.TN.provider === 'function') C = await G.TN.provider('compat').catch(() => null);
    if (!C || typeof C.pcmDecode !== 'function') return null;
    const r = await C.pcmDecode(kind, frames, m);
    return r && r.x && r.x.length ? r : null;
  }
  async function decAudioData(kind, frames) {
    if (kind !== 'ac3' && kind !== 'eac3') return null;
    const OC = G.OfflineAudioContext || G.webkitOfflineAudioContext;
    let ac = null;
    try { ac = OC ? new OC(1, 1, 16000) : null; } catch (e) { try { ac = OC ? new OC(1, 1, 48000) : null; } catch (x) { ac = null; } }
    ac = ac || G.__tnAiCtx;
    const r = ac ? await decodeMono(concat(frames), ac) : null;
    return r && r.x.length ? r : null;
  }
  // frames of one kind -> {mime: 'audio/wav', bytes} | {mime: '', why: 'codec', codec: kind}
  async function decodePack(kind, frames, m) {
    m = m || {};
    if (!frames || !frames.length) return {mime: '', bytes: null, why: 'codec', codec: kind};
    if (kind === 'pcm') return {mime: 'audio/wav', bytes: wav(down16(pcmMono(concat(frames), m), m.rate || 48000))};
    const ways = {native: decNative, wc: decWebCodecs, wa: decAudioData, wasm: decWasm};
    const all = DEC_ORDER, had = decWay[kind];
    const order = had === 'none' ? [] : had ? [had].concat(all.filter((w) => w !== had)) : all;
    let later = false;
    for (const w of order) {
      let r = null;
      try { r = await ways[w](kind, frames, m); } catch (e) { r = null; if (e && e.code === 'load') later = true; }
      if (r && r.x && r.x.length) { decWay[kind] = w; return {mime: 'audio/wav', bytes: wav(down16(r.x, r.sr)), decoded: kind, way: w}; }
    }
    // 11.14.4: 'none' is remembered only when every way really answered; a decoder file that could not be read now
    // (no network for a moment) is asked again on the next chunk
    if (!had && !later) decWay[kind] = 'none';
    return {mime: '', bytes: null, why: 'codec', codec: kind};
  }
  const mkvDec = (codec) => (codec === 'A_AC3' || codec === 'A_AC3/BSID9' || codec === 'A_AC3/BSID10' ? 'ac3' : codec === 'A_EAC3' ? 'eac3'
    : /^A_DTS/.test(codec) ? 'dts' : codec === 'A_TRUEHD' || codec === 'A_MLP' ? 'truehd' : codec === 'A_VORBIS' ? 'vorbis' : /^A_PCM\//.test(codec) ? 'pcm' : '');
  const mp4Dec = (type) => ({'ac-3': 'ac3', 'ec-3': 'eac3', dtsc: 'dts', dtse: 'dts', dtsh: 'dts', dtsl: 'dts', dtsx: 'dts', mlpa: 'truehd',
    sowt: 'pcm', twos: 'pcm', lpcm: 'pcm', in24: 'pcm', in32: 'pcm', fl32: 'pcm', fl64: 'pcm', raw: 'pcm'})[type] || '';
  function adtsFrames(d) {
    const SR = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
    const out = [];
    let sr = 0;
    for (let p = 0; p + 7 <= d.length;) {
      if (d[p] !== 0xff || (d[p + 1] & 0xf6) !== 0xf0) { p++; continue; }
      const len = ((d[p + 3] & 3) << 11) | (d[p + 4] << 3) | (d[p + 5] >> 5);
      if (len < 7 || p + len > d.length) break;
      if (!sr) sr = SR[(d[p + 2] >> 2) & 15] || 48000;
      out.push({off: p, len});
      p += len;
    }
    return {frames: out, dur: 1024 / (sr || 48000)};
  }
  // the speech segments of the clip move each line to where its words really are (D1 "snap to onsets")
  function align(cues, segs, clipLen) {
    const out = [];
    for (const c of cues) {
      let s = Math.max(0, c.s), e = Math.min(clipLen + 0.5, c.e);
      if (segs.length) {
        let bestS = null, bestE = null;
        for (const g of segs) {
          if (Math.abs(g.s - s) <= 1.2 && (bestS === null || Math.abs(g.s - s) < Math.abs(bestS - s))) bestS = g.s;
          if (Math.abs(g.e - e) <= 1.2 && g.e > (bestS != null ? bestS : s) && (bestE === null || Math.abs(g.e - e) < Math.abs(bestE - e))) bestE = g.e;
        }
        const inSpeech = (t) => segs.some((g) => t >= g.s - 0.05 && t <= g.e + 0.05);
        if (bestS == null && !inSpeech(s)) { const nx = segs.find((g) => g.s > s && g.s - s <= 2.5); if (nx) bestS = nx.s; }
        if (bestE == null && !inSpeech(e)) { const pv = segs.filter((g) => g.e < e && e - g.e <= 2.5 && g.e > (bestS != null ? bestS : s)).pop(); if (pv) bestE = pv.e; }
        if (bestS != null) s = bestS;
        if (bestE != null) e = bestE + 0.15;
      }
      const need = Math.min(7, Math.max(1.0, String(c.t || '').replace(/\s+/g, ' ').length / 17));
      if (e - s < need) e = s + need;
      if (e - s > 7) e = s + 7;
      out.push(Object.assign({}, c, {s, e}));
    }
    out.sort((a, b) => a.s - b.s);
    for (let i = 0; i + 1 < out.length; i++) if (out[i].e > out[i + 1].s - 0.05) out[i].e = Math.max(out[i].s + 0.6, out[i + 1].s - 0.05);
    return out;
  }
  // 7-byte ADTS header for one raw AAC frame (objType from the AudioSpecificConfig, 1 = Main, 2 = LC)
  function adtsHeader(len, objType, freqIdx, chan) {
    const n = len + 7;
    return new Uint8Array([0xff, 0xf1, (((objType || 2) - 1) << 6) | ((freqIdx & 15) << 2) | ((chan >> 2) & 1),
      ((chan & 3) << 6) | ((n >> 11) & 3), (n >> 3) & 0xff, ((n & 7) << 5) | 0x1f, 0xfc]);
  }

  // ------------------------------------------------------------ HLS: audio rendition or the lowest variant
  function parseM3u8(text, base) {
    const lines = String(text || '').split(/\r?\n/);
    const abs = (u) => { try { return new URL(u, base).href; } catch (e) { return u; } };
    const attr = (l) => { const o = {}; l.replace(/([A-Z0-9-]+)=("[^"]*"|[^,]*)/g, (m, k, v) => { o[k] = v.replace(/^"|"$/g, ''); return m; }); return o; };
    if (lines.some((l) => l.startsWith('#EXT-X-STREAM-INF'))) {
      const variants = [], audio = [];
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        if (l.startsWith('#EXT-X-MEDIA:')) { const a = attr(l); if (a.TYPE === 'AUDIO' && a.URI) audio.push({uri: abs(a.URI), group: a['GROUP-ID'], def: a.DEFAULT === 'YES', lang: a.LANGUAGE || ''}); }
        if (l.startsWith('#EXT-X-STREAM-INF:')) {
          const a = attr(l); let u = '';
          for (let k = i + 1; k < lines.length; k++) { if (lines[k] && !lines[k].startsWith('#')) { u = lines[k].trim(); break; } }
          if (u) variants.push({uri: abs(u), bw: Number(a.BANDWIDTH) || 0, audio: a.AUDIO || '', codecs: a.CODECS || ''});
        }
      }
      return {master: true, variants, audio};
    }
    const segs = [];
    let t = 0, dur = 0, seq = 0, map = null, key = '', ended = false;
    for (const l of lines) {
      if (l.startsWith('#EXT-X-MEDIA-SEQUENCE:')) seq = Number(l.split(':')[1]) || 0;
      else if (l.startsWith('#EXTINF:')) dur = parseFloat(l.slice(8)) || 0;
      else if (l.startsWith('#EXT-X-MAP:')) { const a = attr(l); map = a.URI ? abs(a.URI) : null; }
      else if (l.startsWith('#EXT-X-KEY:')) { const a = attr(l); key = a.METHOD && a.METHOD !== 'NONE' ? a.METHOD : ''; }
      else if (l.startsWith('#EXT-X-ENDLIST')) ended = true;
      else if (l && !l.startsWith('#')) { segs.push({uri: abs(l.trim()), start: t, dur, sn: seq + segs.length, map, key}); t += dur; dur = 0; }
    }
    return {master: false, segs, total: t, ended};
  }
  // C2: the bandwidth governor - prefetch only while the picture's own buffer is healthy
  function governor(video, nativeBuf, src) {
    const ahead = () => {
      try {
        if (typeof nativeBuf === 'function') { const n = Number(nativeBuf()); if (isFinite(n)) return n; }
        const b = video && video.buffered, t = (video && video.currentTime) || 0;
        if (!b) return 60;
        for (let i = 0; i < b.length; i++) if (b.start(i) <= t + 0.5 && b.end(i) > t) return b.end(i) - t;
        return 0;
      } catch (e) { return 60; }
    };
    // 8.0.1: a debrid link is read one request at a time (RD-safe mode, see the reader chain below)
    const deb = isDebrid(String(src || ''));
    // 7.0.2 (harmony 5): 0 while the picture rebuffers (under 5 s ahead, playing) and the subtitles are well ahead
    // (lead > 20 s): the AI reader never competes with a starving player
    const rebuf = () => { try { return !!video && !video.paused && !video.ended && (video.readyState < 3 || ahead() < 5); } catch (e) { return false; } };
    return {ahead, slots: (lead) => { const a = ahead(); if (a < 5 && rebuf()) return lead == null || lead > 20 ? 0 : 1; return deb ? 1 : a >= 30 ? 3 : 2; }};   // 9.4.8: 2+ so reading N+1 overlaps transcribing N (the TG AI read stays lowest priority)
  }
  // C3: what goes up - the original AAC / MP3 as it is (Opus re-encode not implemented: no Ogg muxer yet)
  const pack = (chunk) => ({mime: chunk.mime, bytes: chunk.bytes});

  async function getBuf(url, o) {
    const r = await (o.fetch || G.fetch)(url, {credentials: 'omit', signal: o.signal, headers: o.range ? {Range: 'bytes=' + o.range[0] + '-' + o.range[1]} : undefined});
    if (!r.ok && r.status !== 206) throw Object.assign(new Error('http ' + r.status), {status: r.status});
    let buf = new Uint8Array(await r.arrayBuffer());
    // 9.4.2: a hop that caps its answers (Telegram SW 2 MB, PC /range 2 MB, relay 4 MB) returns a short 206: keep
    // reading the rest of the range so the reader never works on a window with holes
    if (o.range && r.status === 206 && buf.length) {
      const want = o.range[1] - o.range[0] + 1, parts = [buf];
      let got = buf.length;
      for (let i = 0; got < want && i < 64; i++) {
        if (o.signal && o.signal.aborted) break;
        const r2 = await (o.fetch || G.fetch)(url, {credentials: 'omit', signal: o.signal, headers: {Range: 'bytes=' + (o.range[0] + got) + '-' + o.range[1]}});
        if (r2.status !== 206) break;
        const b2 = new Uint8Array(await r2.arrayBuffer());
        if (!b2.length) break;
        parts.push(b2); got += b2.length;
      }
      if (parts.length > 1) buf = concat(parts);
    }
    return {buf, r};
  }
  async function hlsReader(ctx, deps) {
    const f = deps.fetch || G.fetch;
    const txt = async (u) => { const r = await f(u, {credentials: 'omit'}); if (!r.ok) throw Object.assign(new Error('http ' + r.status), {status: r.status}); return r.text(); };
    let url = ctx.src;
    let pl = parseM3u8(await txt(url), url);
    if (pl.master) {
      const def = pl.audio.find((a) => a.def) || pl.audio[0];
      if (def) url = def.uri;
      else { const v = pl.variants.slice().sort((a, b) => a.bw - b.bw)[0]; if (!v) return {how: 'none', why: 'empty'}; url = v.uri; }
      pl = parseM3u8(await txt(url), url);
    }
    if (pl.segs.some((s) => s.key)) return {how: 'none', why: 'encrypted'};
    const live = !pl.ended;
    // the video's own clock for live: hls.js keeps fragment.start per sn; same sn -> the offset between the two clocks
    const shift = () => {
      try {
        const h = ctx.hls, lv = h && h.levels && h.levels[h.currentLevel >= 0 ? h.currentLevel : 0];
        const fr = lv && lv.details && lv.details.fragments;
        if (!fr || !fr.length) return 0;
        for (const s of pl.segs) { const m = fr.find((x) => x.sn === s.sn); if (m) return m.start - s.start; }
      } catch (e) { /* none */ }
      return 0;
    };
    let off = live ? shift() : 0, refreshed = Date.now();
    const inits = {};
    const refresh = async () => {
      if (!live || Date.now() - refreshed < 3000) return;
      refreshed = Date.now();
      try {
        const old = pl.segs;
        const np = parseM3u8(await txt(url), url);
        // continue the time line by sn
        const a = old.find((s) => s.sn === (np.segs[0] && np.segs[0].sn));
        const base = a ? a.start : (old.length ? old[old.length - 1].start + old[old.length - 1].dur : 0);
        let t = base;
        for (const s of np.segs) { s.start = t; t += s.dur; }
        pl = np;
        off = shift() || off;
      } catch (e) { /* the next refresh */ }
    };
    return {
      how: 'hls', live, duration: live ? 0 : pl.total,
      edge: () => { const l = pl.segs[pl.segs.length - 1]; return l ? l.start + l.dur + off : 0; },
      async read(from, to, signal) {
        await refresh();
        const want = pl.segs.filter((s) => s.start + off + s.dur > from && s.start + off < to);
        if (!want.length) return null;
        const parts = [];
        let mime = '';
        for (const s of want) {
          const {buf} = await getBuf(s.uri, {signal, fetch: f});
          let got = buf[0] === 0x47 ? tsAudio(buf) : packedAudio(buf);
          if (!got && s.map) {
            if (!inits[s.map]) inits[s.map] = (await getBuf(s.map, {signal, fetch: f})).buf;
            got = {mime: 'audio/mp4', bytes: concat([inits[s.map], buf])};
            // fMP4 chunks are sent one by one (an init per chunk)
            if (want.length > 1) { parts.push(got.bytes); mime = 'audio/mp4'; break; }
          }
          if (got && got.dec && got.bytes) {                     // 11.5.0: AC-3 / E-AC-3 / DTS: decoded below
            if (mime && mime !== 'dec:' + got.dec) break;
            mime = 'dec:' + got.dec; parts.push(got.bytes); continue;
          }
          if (!got || !got.mime) return {mime: '', bytes: null, why: (got && got.why) || 'format', start: want[0].start + off, dur: 0};
          if (mime && mime !== got.mime) break;
          mime = got.mime; parts.push(got.bytes);
        }
        const lastSeg = want[Math.max(0, parts.length - 1)], start = want[0].start + off;
        const end = lastSeg.start + off + lastSeg.dur;
        if (mime.startsWith('dec:')) {
          const kind = mime.slice(4), es = concat(parts), fr = kind === 'dts' ? dtsFrames(es) : ac3Frames(es);
          const pk = await decodePack(kind, fr.frames, {rate: fr.rate, chan: fr.chan});
          return Object.assign(pk, {start, dur: end - start});
        }
        return {mime, bytes: concat(parts), start, dur: end - start};
      },
      close() {}
    };
  }

  // ------------------------------------------------------------ MP4: the audio sample table, coalesced byte ranges
  const u32 = (d, p) => ((d[p] << 24) >>> 0) + (d[p + 1] << 16) + (d[p + 2] << 8) + d[p + 3];
  const typ = (d, p) => String.fromCharCode(d[p], d[p + 1], d[p + 2], d[p + 3]);
  function boxes(d, s, e) {
    const out = [];
    for (let p = s; p + 8 <= e;) {
      let size = u32(d, p), hdr = 8;
      if (size === 1) { size = u32(d, p + 8) * 4294967296 + u32(d, p + 12); hdr = 16; }
      if (size === 0) size = e - p;
      if (size < hdr) break;
      out.push({type: typ(d, p + 4), s: p + hdr, e: Math.min(e, p + size), at: p, size});
      p += size;
    }
    return out;
  }
  const child = (d, b, t) => boxes(d, b.s, b.e).find((x) => x.type === t);
  // the moov bytes -> {timescale, samples: [{off, size, t, d}], asc: {obj, freq, chan}} of the first sound track
  // 11.5.0: every sound track is looked at; AAC (mp4a) wins, else the first one the device can decode (AC-3, E-AC-3,
  // DTS, TrueHD, PCM -> ix.dec + ix.meta, decoded by decodePack); none -> {codec}
  function mp4Table(d, stbl, ts) {
    const stts = child(d, stbl, 'stts'), stsz = child(d, stbl, 'stsz'), stsc = child(d, stbl, 'stsc');
    const stco = child(d, stbl, 'stco'), co64 = child(d, stbl, 'co64');
    if (!stts || !stsz || !stsc) return null;
    const sizes = [];
    const fixed = u32(d, stsz.s + 4), cnt = u32(d, stsz.s + 8);
    for (let i = 0; i < cnt; i++) sizes.push(fixed || u32(d, stsz.s + 12 + i * 4));
    const chunks = [];
    if (stco) { const n = u32(d, stco.s + 4); for (let i = 0; i < n; i++) chunks.push(u32(d, stco.s + 8 + i * 4)); }
    else if (co64) { const n = u32(d, co64.s + 4); for (let i = 0; i < n; i++) chunks.push(u32(d, co64.s + 8 + i * 8) * 4294967296 + u32(d, co64.s + 12 + i * 8)); }
    const sc = []; { const n = u32(d, stsc.s + 4); for (let i = 0; i < n; i++) sc.push([u32(d, stsc.s + 8 + i * 12), u32(d, stsc.s + 12 + i * 12)]); }
    const deltas = []; { const n = u32(d, stts.s + 4); for (let i = 0; i < n; i++) { const c = u32(d, stts.s + 8 + i * 8), dl = u32(d, stts.s + 12 + i * 8); for (let k = 0; k < c; k++) deltas.push(dl); } }
    const samples = [];
    let si = 0, t = 0;
    for (let ci = 0; ci < chunks.length && si < sizes.length; ci++) {
      let per = 0;
      for (const [first, n] of sc) { if (first - 1 <= ci) per = n; else break; }
      let off = chunks[ci];
      for (let k = 0; k < per && si < sizes.length; k++, si++) {
        const dl = deltas[si] || 1024;
        samples.push({off, size: sizes[si], t: t / ts, d: dl / ts});
        off += sizes[si]; t += dl;
      }
    }
    return {samples, duration: t / ts};
  }
  function mp4Index(d) {
    const moov = boxes(d, 0, d.length).find((b) => b.type === 'moov');
    if (!moov) return null;
    let firstCodec = '', alt = null;
    for (const trak of boxes(d, moov.s, moov.e).filter((b) => b.type === 'trak')) {
      const mdia = child(d, trak, 'mdia'); if (!mdia) continue;
      const hdlr = child(d, mdia, 'hdlr'); if (!hdlr || typ(d, hdlr.s + 8) !== 'soun') continue;
      const mdhd = child(d, mdia, 'mdhd'), minf = child(d, mdia, 'minf');
      const stbl = minf && child(d, minf, 'stbl');
      if (!mdhd || !stbl) continue;
      const ts = (d[mdhd.s] === 1 ? u32(d, mdhd.s + 20) : u32(d, mdhd.s + 12)) || 1;
      const stsd = child(d, stbl, 'stsd');
      const entry = stsd && boxes(d, stsd.s + 8, stsd.e)[0];
      if (!entry) continue;
      if (!firstCodec) firstCodec = entry.type;
      if (entry.type !== 'mp4a') {
        const kind = mp4Dec(entry.type.trim());
        if (kind && !alt) {
          const tb = mp4Table(d, stbl, ts);
          const sizeBits = (d[entry.s + 18] << 8) | d[entry.s + 19];
          const meta = {chan: (d[entry.s + 16] << 8) | d[entry.s + 17], bits: sizeBits || 16, rate: u32(d, entry.s + 24) / 65536,
            be: entry.type === 'twos' || entry.type === 'in24' || entry.type === 'in32', float: /^fl/.test(entry.type)};
          if (tb) alt = {timescale: ts, samples: tb.samples, duration: tb.duration, dec: kind, meta, codec: entry.type};
        }
        continue;
      }
      // mp4a: 28 bytes of audio sample entry, then esds
      const esds = boxes(d, entry.s + 28, entry.e).find((b) => b.type === 'esds');
      let asc = {obj: 2, freq: 4, chan: 2};
      if (esds) {
        for (let p = esds.s + 4; p < esds.e - 2; p++) {
          if (d[p] === 0x05) {                                 // DecoderSpecificInfo
            let q = p + 1; while (d[q] & 0x80) q++; q++;
            asc = {obj: d[q] >> 3, freq: ((d[q] & 7) << 1) | (d[q + 1] >> 7), chan: (d[q + 1] >> 3) & 15};
            break;
          }
        }
      }
      const tb = mp4Table(d, stbl, ts);
      if (!tb) continue;
      return {timescale: ts, samples: tb.samples, asc, duration: tb.duration};
    }
    return alt || (firstCodec ? {codec: firstCodec} : null);
  }
  // byte ranges of samples merged when the gap is <= 256 KB (D2-A)
  function coalesce(samples, gap) {
    gap = gap == null ? 262144 : gap;
    const out = [];
    for (const s of samples) {
      const l = out[out.length - 1];
      if (l && s.off - l.e <= gap && s.off >= l.s) { l.e = Math.max(l.e, s.off + s.size); l.items.push(s); }
      else out.push({s: s.off, e: s.off + s.size, items: [s]});
    }
    return out;
  }
  async function mp4Reader(ctx, deps) {
    const f = deps.fetch || G.fetch;
    const url = ctx.src;
    let head;
    try { head = await getBuf(url, {range: [0, 65535], fetch: f}); } catch (e) { return {how: 'none', why: e && e.status ? 'http' : 'cors', status: (e && e.status) || 0}; }
    const d0 = head.buf;
    let total = 0;
    try { const cr = head.r.headers.get('content-range'); total = cr ? Number(String(cr).split('/')[1]) || 0 : 0; } catch (e) { total = 0; }
    if (head.r.status === 200 && d0.length > 65536) return {how: 'none', why: 'norange'};     // the host ignores Range
    if (d0[0] === 0x1a && d0[1] === 0x45 && d0[2] === 0xdf && d0[3] === 0xa3) {
      // 7.1.4: MKV / WebM (EBML): a bigger head so Info + Tracks are usually inside it
      let big = head;
      try { big = await getBuf(url, {range: [0, MKV_HEAD - 1], fetch: f}); } catch (e) { big = head; }
      return mkvReader(ctx, deps, big, total);
    }
    // find moov: in the head, or at the offset the top-level boxes point to
    let moovBytes = null;
    let p = 0;
    for (;;) {
      if ((total && p >= total) || p > 1e12) break;
      let size, type;
      if (p + 16 <= d0.length) { size = u32(d0, p); type = typ(d0, p + 4); if (size === 1) size = u32(d0, p + 8) * 4294967296 + u32(d0, p + 12); }
      else {
        const b = (await getBuf(url, {range: [p, p + 15], fetch: f})).buf; size = u32(b, 0); type = typ(b, 4);
        if (size === 1) size = u32(b, 8) * 4294967296 + u32(b, 12);
      }
      if (!size || size < 8) break;
      if (type === 'moov') {
        moovBytes = p + size <= d0.length ? d0.subarray(p, p + size) : (await getBuf(url, {range: [p, p + size - 1], fetch: f})).buf;
        break;
      }
      p += size;
      if (total && p >= total) break;
      if (p > 8e9) break;
    }
    if (!moovBytes) return {how: 'none', why: 'nomoov'};
    const ix = mp4Index(moovBytes);
    if (!ix || !ix.samples) return {how: 'none', why: 'codec', codec: (ix && ix.codec) || ''};
    return {
      how: 'mp4', live: false, duration: ix.duration, edge: () => ix.duration, codec: ix.dec ? ix.codec : 'mp4a',
      async read(from, to, signal) {
        const want = ix.samples.filter((s) => s.t + s.d > from && s.t < to);
        if (!want.length) return null;
        const parts = [];
        for (const rg of coalesce(want)) {
          const {buf} = await getBuf(url, {range: [rg.s, rg.e - 1], signal, fetch: f});
          for (const s of rg.items) {
            const raw = buf.subarray(s.off - rg.s, s.off - rg.s + s.size);
            if (ix.dec) parts.push(raw);
            else parts.push(adtsHeader(raw.length, ix.asc.obj, ix.asc.freq, ix.asc.chan), raw);
          }
        }
        const start = want[0].t, last = want[want.length - 1];
        if (ix.dec) return Object.assign(await decodePack(ix.dec, parts, ix.meta), {start, dur: last.t + last.d - start, requests: coalesce(want).length});
        return {mime: 'audio/aac', bytes: concat(parts), start, dur: last.t + last.d - start, requests: coalesce(want).length};
      },
      close() {}
    };
  }

  // ------------------------------------------------------------ 7.1.4: MKV / WebM - the audio track by EBML (port of
  // aiaudio.py mkv_audio + subprobe.py): head -> Info/Tracks (SeekHead if needed) -> Cues -> cluster byte ranges ->
  // the audio track's blocks. AAC -> ADTS (audio/aac), Opus -> Ogg (audio/ogg), MP3 -> audio/mpeg, FLAC -> audio/flac.
  // AC-3 / E-AC-3 / DTS / TrueHD / Vorbis: Gemini does not take them (its audio list: wav, mp3, aiff, aac, ogg, flac)
  // -> why 'codec' (the text path or the app does them).
  const EB = {SEG: 0x18538067, SEEKHEAD: 0x114D9B74, SEEK: 0x4DBB, SEEKID: 0x53AB, SEEKPOS: 0x53AC, INFO: 0x1549A966, SCALE: 0x2AD7B1,
    DUR: 0x4489, TRACKS: 0x1654AE6B, ENTRY: 0xAE, NUM: 0xD7, TYPE: 0x83, CODEC: 0x86, PRIV: 0x63A2, AUDIO: 0xE1, FREQ: 0xB5, CHAN: 0x9F,
    DEF: 0x88, CUES: 0x1C53BB6B, CUEPT: 0xBB, CUETIME: 0xB3, CUEPOS: 0xB7, CUETRACK: 0xF7, CUECLU: 0xF1, CLUSTER: 0x1F43B675, TC: 0xE7,
    SBLOCK: 0xA3, GROUP: 0xA0, BLOCK: 0xA1};
  // an EBML element id (marker kept) or size (marker removed); null when cut
  function vint(d, p, keep) {
    if (p >= d.length) return null;
    const b = d[p];
    let len = 1, m = 0x80;
    while (len <= 8 && !(b & m)) { len++; m >>= 1; }
    if (len > 8 || p + len > d.length) return null;
    let v = keep ? b : (b & (m - 1)), allOnes = (b & (m - 1)) === m - 1;
    for (let i = 1; i < len; i++) { v = v * 256 + d[p + i]; if (d[p + i] !== 0xff) allOnes = false; }
    return {v, len, unknown: !keep && allOnes};
  }
  // the children of [s, e): {id, s (data), e (data end), h (header start)}; an unknown size runs to e
  function ebml(d, s, e) {
    const out = [];
    for (let p = s; p < e;) {
      const id = vint(d, p, true); if (!id) break;
      const sz = vint(d, p + id.len, false); if (!sz) break;
      const ds = p + id.len + sz.len, de = sz.unknown ? e : ds + sz.v;
      out.push({id: id.v, s: ds, e: Math.min(de, e), h: p, cut: de > e, size: sz.unknown ? -1 : sz.v});
      if (sz.unknown) break;
      p = de;
    }
    return out;
  }
  const uint = (d, s, e) => { let v = 0; for (let i = s; i < e; i++) v = v * 256 + d[i]; return v; };
  const flt = (d, s, e) => { const dv = new DataView(d.buffer, d.byteOffset + s, e - s); return e - s === 4 ? dv.getFloat32(0) : e - s === 8 ? dv.getFloat64(0) : 0; };
  const str = (d, s, e) => { let o = ''; for (let i = s; i < e && d[i]; i++) o += String.fromCharCode(d[i]); return o; };
  const kid = (d, el, id) => ebml(d, el.s, el.e).find((x) => x.id === id);
  function mkvTracks(d, el) {
    const out = [];
    for (const t of ebml(d, el.s, el.e)) {
      if (t.id !== EB.ENTRY) continue;
      const o = {num: 0, type: 0, codec: '', priv: null, freq: 0, chan: 0, def: true};
      for (const c of ebml(d, t.s, t.e)) {
        if (c.id === EB.NUM) o.num = uint(d, c.s, c.e);
        else if (c.id === EB.TYPE) o.type = uint(d, c.s, c.e);
        else if (c.id === EB.CODEC) o.codec = str(d, c.s, c.e);
        else if (c.id === EB.PRIV) o.priv = d.slice(c.s, c.e);
        else if (c.id === EB.DEF) o.def = uint(d, c.s, c.e) !== 0;
        else if (c.id === EB.AUDIO) for (const a of ebml(d, c.s, c.e)) { if (a.id === EB.FREQ) o.freq = flt(d, a.s, a.e); else if (a.id === EB.CHAN) o.chan = uint(d, a.s, a.e); else if (a.id === 0x6264) o.bits = uint(d, a.s, a.e); }
      }
      out.push(o);
    }
    return out;
  }
  const mkvKind = (codec) => (/^A_AAC/.test(codec) ? 'aac' : codec === 'A_OPUS' ? 'opus' : /^A_MPEG\/L3/.test(codec) ? 'mp3' : codec === 'A_FLAC' ? 'flac' : '');
  function pickAudio(tracks) {
    const au = tracks.filter((t) => t.type === 2);
    if (!au.length) return {why: 'noaudio'};
    const ok = au.filter((t) => mkvKind(t.codec));
    if (ok.length) return {t: ok.find((t) => t.def) || ok[0]};
    // 11.5.0: no track Gemini takes as is: the default decodable one (AC-3 / E-AC-3 / DTS / TrueHD / Vorbis / PCM),
    // decoded on the device by decodePack. A decoder-friendly kind first (AC-3 / E-AC-3 / PCM work on most devices).
    const rank = (t) => ({pcm: 0, ac3: 1, eac3: 1, vorbis: 2, dts: 3, truehd: 4})[mkvDec(t.codec)];
    const dec = au.filter((t) => mkvDec(t.codec)).sort((a, b) => (b.def - a.def) || (rank(a) - rank(b)));
    if (dec.length) return {t: Object.assign({}, dec[0], {dec: mkvDec(dec[0].codec)})};
    return {why: 'codec', codec: au[0].codec};
  }
  const FREQS = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
  function aacConf(t) {
    if (t.priv && t.priv.length >= 2) return {obj: t.priv[0] >> 3, freq: ((t.priv[0] & 7) << 1) | (t.priv[1] >> 7), chan: (t.priv[1] >> 3) & 15};
    const fi = FREQS.indexOf(Math.round(t.freq || 48000));
    return {obj: /HE|SBR/.test(t.codec) ? 5 : 2, freq: fi < 0 ? 3 : fi, chan: t.chan || 2};
  }
  // the frames of one block (lacing: none / Xiph / fixed / EBML)
  function blockFrames(d, s, e) {
    const tn = vint(d, s, false); if (!tn) return null;
    let p = s + tn.len;
    const rel = ((d[p] << 8) | d[p + 1]) << 16 >> 16, flags = d[p + 2];
    p += 3;
    const lace = (flags >> 1) & 3, frames = [];
    if (!lace) frames.push(d.subarray(p, e));
    else {
      const n = d[p++] + 1, sizes = [];
      if (lace === 1) { for (let i = 0; i < n - 1; i++) { let sz = 0, b; do { b = d[p++]; sz += b; } while (b === 255 && p < e); sizes.push(sz); } }
      else if (lace === 3) {
        const f = vint(d, p, false); if (!f) return null; p += f.len; sizes.push(f.v);
        for (let i = 1; i < n - 1; i++) { const x = vint(d, p, false); if (!x) return null; p += x.len; const half = Math.pow(2, 7 * x.len - 1) - 1; sizes.push(sizes[i - 1] + x.v - half); }
      } else { const each = Math.floor((e - p) / n); for (let i = 0; i < n - 1; i++) sizes.push(each); }
      let used = 0; for (const z of sizes) used += z;
      sizes.push(e - p - used);
      for (const z of sizes) { if (z < 0 || p + z > e) return null; frames.push(d.subarray(p, p + z)); p += z; }
    }
    return {track: tn.v, rel, frames};
  }
  // every audio block of the clusters inside buf (buf starts at file offset base): resync on the cluster id
  function clusterBlocks(buf, track, scale) {
    const out = [];
    for (let p = 0; p + 4 < buf.length; p++) {
      if (buf[p] !== 0x1f || buf[p + 1] !== 0x43 || buf[p + 2] !== 0xb6 || buf[p + 3] !== 0x75) continue;
      const sz = vint(buf, p + 4, false); if (!sz) break;
      const ds = p + 4 + sz.len, de = sz.unknown ? buf.length : Math.min(buf.length, ds + sz.v);
      let tc = null;
      for (const c of ebml(buf, ds, de)) {
        if (c.id === EB.TC) tc = uint(buf, c.s, c.e);
        else if (tc != null && (c.id === EB.SBLOCK || c.id === EB.GROUP)) {
          const bl = c.id === EB.SBLOCK ? c : (ebml(buf, c.s, c.e).find((x) => x.id === EB.BLOCK));
          if (!bl || bl.cut) continue;
          const b = blockFrames(buf, bl.s, bl.e);
          if (b && b.track === track) out.push({t: (tc + b.rel) * scale / 1e9, frames: b.frames});
        }
      }
      if (de <= p + 4) break;
      p = (sz.unknown ? ds : de) - 1;
    }
    return out;
  }
  // Ogg pages for Opus (RFC 7845): OpusHead, OpusTags, then the packets with 48 kHz granule positions
  let CRC = null;
  function oggCrc(b) {
    if (!CRC) { CRC = new Uint32Array(256); for (let i = 0; i < 256; i++) { let r = i << 24; for (let k = 0; k < 8; k++) r = (r & 0x80000000) ? ((r << 1) ^ 0x04c11db7) : (r << 1); CRC[i] = r >>> 0; } }
    let c = 0;
    for (let i = 0; i < b.length; i++) c = ((c << 8) ^ CRC[((c >>> 24) ^ b[i]) & 255]) >>> 0;
    return c >>> 0;
  }
  function oggPage(packets, granule, seq, type) {
    const lace = [];
    for (const pk of packets) { let n = pk.length; while (n >= 255) { lace.push(255); n -= 255; } lace.push(n); }
    let body = 0; for (const pk of packets) body += pk.length;
    const pg = new Uint8Array(27 + lace.length + body), dv = new DataView(pg.buffer);
    pg.set([0x4f, 0x67, 0x67, 0x53, 0, type]);
    dv.setUint32(6, granule % 4294967296, true); dv.setUint32(10, Math.floor(granule / 4294967296), true);
    dv.setUint32(14, 0x544e4f41, true); dv.setUint32(18, seq, true);
    pg[26] = lace.length; pg.set(lace, 27);
    let p = 27 + lace.length; for (const pk of packets) { pg.set(pk, p); p += pk.length; }
    dv.setUint32(22, oggCrc(pg), true);
    return pg;
  }
  // the samples (48 kHz) of an Opus packet (TOC byte, RFC 6716 3.1)
  function opusSamples(pk) {
    if (!pk.length) return 0;
    const c = pk[0] >> 3, fs = c < 12 ? [480, 960, 1920, 2880][c & 3] : c < 16 ? [480, 960][c & 1] : [120, 240, 480, 960][c & 3];
    const k = pk[0] & 3, n = k === 0 ? 1 : k === 3 ? (pk[1] & 63) : 2;
    return fs * n;
  }
  function opusOgg(head, frames) {
    const tags = new Uint8Array(8 + 4 + 8 + 4); tags.set([79, 112, 117, 115, 84, 97, 103, 115, 8, 0, 0, 0, 84, 101, 108, 101, 78, 111, 118, 97, 0, 0, 0, 0]);
    let hd = head && head.length >= 19 && str(head, 0, 8) === 'OpusHead' ? head : null;
    if (!hd) { hd = new Uint8Array(19); hd.set([79, 112, 117, 115, 72, 101, 97, 100, 1, 2, 0x38, 1, 0x80, 0xbb, 0, 0, 0, 0, 0]); }
    const pages = [oggPage([hd], 0, 0, 2), oggPage([tags], 0, 1, 0)];
    let g = 0, seq = 2, cur = [], curLen = 0;
    for (let i = 0; i < frames.length; i++) {
      cur.push(frames[i]); curLen += frames[i].length; g += opusSamples(frames[i]);
      if (cur.length >= 50 || curLen > 30000 || i === frames.length - 1) { pages.push(oggPage(cur, g, seq++, i === frames.length - 1 ? 4 : 0)); cur = []; curLen = 0; }
    }
    return concat(pages);
  }
  function mkvPack(t, blocks) {
    const kind = mkvKind(t.codec), frames = [];
    for (const b of blocks) for (const f of b.frames) frames.push(f);
    if (kind === 'aac') { const a = aacConf(t), parts = []; for (const f of frames) parts.push(adtsHeader(f.length, a.obj, a.freq, a.chan), f); return {mime: 'audio/aac', bytes: concat(parts)}; }
    if (kind === 'opus') return {mime: 'audio/ogg', bytes: opusOgg(t.priv, frames)};
    if (kind === 'mp3') return {mime: 'audio/mpeg', bytes: concat(frames)};
    if (kind === 'flac') return {mime: 'audio/flac', bytes: concat([t.priv || new Uint8Array(0)].concat(frames))};
    return {mime: '', bytes: null};
  }
  const MKV_HEAD = 262144, MKV_WIN = 4194304;
  async function mkvReader(ctx, deps, head, total) {
    const f = deps.fetch || G.fetch, url = ctx.src;
    let d = head.buf;
    const top = ebml(d, 0, d.length), seg = top.find((x) => x.id === EB.SEG);
    if (!seg) return {how: 'none', why: 'format'};
    const segData = seg.s;
    const kids = ebml(d, seg.s, Math.min(seg.e, d.length));
    let info = kids.find((x) => x.id === EB.INFO && !x.cut), tracksEl = kids.find((x) => x.id === EB.TRACKS && !x.cut);
    const seeks = {};
    const sh = kids.find((x) => x.id === EB.SEEKHEAD && !x.cut);
    if (sh) for (const s of ebml(d, sh.s, sh.e)) {
      if (s.id !== EB.SEEK) continue;
      const id = kid(d, s, EB.SEEKID), pos = kid(d, s, EB.SEEKPOS);
      if (id && pos) seeks[uint(d, id.s, id.e)] = segData + uint(d, pos.s, pos.e);
    }
    // an element by the SeekHead: its header (16 bytes) then its body
    const fetchEl = async (want) => {
      const at = seeks[want];
      if (at == null) return null;
      const h = (await getBuf(url, {range: [at, at + 15], fetch: f})).buf;
      const id = vint(h, 0, true), sz = id && vint(h, id.len, false);
      if (!id || !sz || id.v !== want || sz.unknown || sz.v > 8388608) return null;
      const body = (await getBuf(url, {range: [at, at + id.len + sz.len + sz.v - 1], fetch: f})).buf;
      return {d: body, el: {id: want, s: id.len + sz.len, e: Math.min(body.length, id.len + sz.len + sz.v)}};
    };
    let infoD = d, tracksD = d;
    if (!info) { const g = await fetchEl(EB.INFO); if (g) { infoD = g.d; info = g.el; } }
    if (!tracksEl) { const g = await fetchEl(EB.TRACKS); if (g) { tracksD = g.d; tracksEl = g.el; } }
    if (!tracksEl) return {how: 'none', why: 'format'};
    let scale = 1000000, duration = 0;
    if (info) for (const c of ebml(infoD, info.s, info.e)) { if (c.id === EB.SCALE) scale = uint(infoD, c.s, c.e) || scale; else if (c.id === EB.DUR) duration = flt(infoD, c.s, c.e); }
    duration = duration * scale / 1e9;
    const pick = pickAudio(mkvTracks(tracksD, tracksEl));
    if (!pick.t) return {how: 'none', why: pick.why, codec: pick.codec || ''};
    const t = pick.t;
    // the cue points: [{t (s), pos (file offset)}], sorted, one per distinct position
    let cues = [];
    try {
      let cEl = kids.find((x) => x.id === EB.CUES && !x.cut), cD = d;
      if (!cEl) { const g = await fetchEl(EB.CUES); if (g) { cD = g.d; cEl = g.el; } }
      if (cEl) {
        for (const cp of ebml(cD, cEl.s, cEl.e)) {
          if (cp.id !== EB.CUEPT) continue;
          const ct = kid(cD, cp, EB.CUETIME), tp = kid(cD, cp, EB.CUEPOS), cl = tp && kid(cD, tp, EB.CUECLU);
          if (ct && cl) cues.push({t: uint(cD, ct.s, ct.e) * scale / 1e9, pos: segData + uint(cD, cl.s, cl.e)});
        }
        cues.sort((a, b) => a.t - b.t);
        cues = cues.filter((c, i) => !i || c.pos !== cues[i - 1].pos);
      }
    } catch (e) { cues = []; }
    const firstCluster = (kids.find((x) => x.id === EB.CLUSTER) || {}).h || 0;
    const rangeOf = (from, to) => {
      if (cues.length) {
        let a = 0;
        for (let i = 0; i < cues.length; i++) if (cues[i].t <= from) a = i;
        let b = cues.findIndex((c) => c.t > to + 1);
        const s = cues[a].pos, e = b < 0 ? (total || s + MKV_WIN) : cues[b].pos;
        return [s, Math.min(e, s + MKV_WIN * 4)];
      }
      // no cues: by the average byte rate (a little earlier), then the blocks' own times decide
      if (!total || !duration) return [firstCluster || 0, (firstCluster || 0) + MKV_WIN];
      const rate = total / duration, s = Math.max(firstCluster, Math.floor(from * rate) - 524288);
      return [s, Math.min(total, Math.ceil(to * rate) + 524288)];
    };
    return {
      how: 'mkv', live: false, duration, edge: () => duration, codec: t.codec,
      async read(from, to, signal) {
        const rg = rangeOf(from, to);
        if (!(rg[1] > rg[0])) return null;
        const blocks = [];
        // in windows of 4 MB (the relay cap too)
        for (let s = rg[0]; s < rg[1]; s += MKV_WIN) {
          // read a little past the window so a cluster on the seam is whole
          const e = Math.min(rg[1], s + MKV_WIN) - 1 + (s + MKV_WIN < rg[1] ? 262144 : 0);
          const {buf} = await getBuf(url, {range: [s, e], signal, fetch: f});
          for (const b of clusterBlocks(buf, t.num, scale)) if (!blocks.length || b.t > blocks[blocks.length - 1].t) blocks.push(b);
          if (blocks.length && blocks[blocks.length - 1].t >= to) break;
        }
        const want = blocks.filter((b) => b.t >= from - 0.05 && b.t < to);
        if (!want.length) return null;
        const last = want[want.length - 1];
        let pk;
        if (t.dec) {                                         // 11.5.0: decoded on the device -> WAV
          const frames = [];
          for (const b of want) for (const fr of b.frames) frames.push(fr);
          pk = await decodePack(t.dec, frames, {rate: Math.round(t.freq || 48000), chan: t.chan || 2, bits: t.bits || 16,
            be: /BIG/.test(t.codec), float: /FLOAT/.test(t.codec), priv: t.priv});
        } else pk = mkvPack(t, want);
        return Object.assign(pk, {start: want[0].t, dur: Math.max(0.02, last.t + 0.02 - want[0].t)});
      },
      close() {}
    };
  }

  // ------------------------------------------------------------ 8.0.1 (owner rule 03/12): ONE reader chain for every
  // playback URL, whatever the source (catalog, My sources of any type, torrents/P2P, Telegram, IPTV/live, YouTube,
  // Dailymotion, and any type added later). It is driven ONLY by ctx.src / ctx.kind / ctx.mime - never by where the
  // row came from - so a new source type uses it with no change here:
  //   1 direct read (the host itself, CORS)
  //   2 blocked, debrid host: (a) the owner's PC subtitle server as a ranged fetch proxy, only when its /health answers
  //     within 800 ms (the home IP: no account-sharing risk); (b) else the helper Worker relay in RD-safe mode
  //   2' blocked, any other host: the helper Worker relay (/arelay)
  //   3 the app shells' native reader (self.TNNative.mediaRange / self.TNMediaRelay.range), feature-checked, skipped
  //     when absent (also the only way for an http link inside an https page)
  //   4 the text path (subengine.js textInstead), 5 Gemini by URL for a public YouTube clip (here: reader how 'yt'),
  //   6 the background retry (subengine.js soundGuard)
  // WHY Real-Debrid is no longer refused by the relay (7.1.4 rule "never a debrid host", design_rd.md: an RD link read
  // from a shared Cloudflare IP looks like account sharing): the owner decided 03/12 that AI subtitles must work for
  // RD too, the best way with full function. So the risk is kept small instead of avoided: the home PC first; the
  // Worker only reads small audio ranges (<= 2 MB a request), one request at a time page-wide, one RD URL per
  // short-lived token (20 min), never the whole file (a per-title byte cap, also enforced by the Worker), and only
  // what the scheduler asks for ahead (governor: 1 slot for debrid).
  const DEBRID = /(^|\.)(real-debrid\.com|rdeb\.io|alldebrid\.(com|fr)|debrid-link\.(com|fr)|premiumize\.me|torbox\.app|tb-cdn\.st|offcloud\.com|easydebrid\.com|debrider\.app)$/i;
  const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase(); } catch (e) { return ''; } };
  const isDebrid = (u) => DEBRID.test(hostOf(u));
  const RD = {MAX: 2097152, CAP: 1073741824, SHARE: 0.6, TTL: 20 * 60 * 1000};   // a title: <= 1 GB and <= 60% of the file
  // the relay takes any public https host now (debrid in RD-safe mode); Telegram parts are the page's own stream
  const relayable = (u) => { const h = hostOf(u); return !!h && /^https:/i.test(u) && !/\/tgstream\//.test(u); };
  const rangeOf = (init) => {
    const hd = (init && init.headers) || {};
    const v = typeof hd.get === 'function' ? hd.get('range') : (hd.Range || hd.range);
    const m = /bytes=(\d+)-(\d*)/.exec(String(v || ''));
    return m ? [Number(m[1]), m[2] === '' ? -1 : Number(m[2])] : null;
  };
  const withRange = (init, a, b) => Object.assign({}, init || {}, {headers: Object.assign({}, (init && init.headers) || {}, {Range: 'bytes=' + a + '-' + b})});
  function mkResp(bytes, a, total) {
    const cr = 'bytes ' + a + '-' + (a + bytes.length - 1) + '/' + (total || '*');
    if (G.Response) { try { return new G.Response(bytes, {status: 206, headers: {'content-range': cr}}); } catch (e) { /* the plain one */ } }
    return {ok: true, status: 206, headers: {get: (k) => (String(k).toLowerCase() === 'content-range' ? cr : null)},
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      text: async () => new TextDecoder().decode(bytes)};
  }
  // one request at a time per lane ('rd' is page-wide: never two parallel requests to a debrid host)
  const lanes = {};
  const serial = (lane, fn) => { const p = (lanes[lane] || Promise.resolve()).then(fn, fn); lanes[lane] = p.then(() => null, () => null); return p; };
  const spent = {}, sizes = {};   // 9.4.2: bytes used and file size per title, kept between calls (cap before piece 1)
  // a fetch that splits any Range into pieces of at most o.max, read one after another on lane o.lane, counting the
  // bytes of o.key against o.cap (RD-safe mode). A request with no Range asks the first piece only.
  function chunked(f, o) {
    return async (u, init) => {
      const rg = rangeOf(init) || [0, o.max - 1];
      const a = rg[0], b = rg[1] < 0 ? a + o.max - 1 : rg[1];
      const parts = [];
      let total = (o.cap && sizes[o.key]) || 0;
      for (let s = a; s <= b;) {
        if (total && s >= total) break;
        const e = Math.min(b, s + o.max - 1, total ? total - 1 : Infinity);   // a known size: count only real bytes
        if (o.cap) {
          const cap = total ? Math.min(o.cap, Math.floor(total * RD.SHARE)) : o.cap;
          if ((spent[o.key] || 0) + (e - s + 1) > cap) throw Object.assign(new Error('rdcap'), {why: 'rdcap'});
        }
        const r = await serial(o.lane, () => f(u, withRange(init, s, e)));
        if (r.status !== 206) { if (!parts.length) return r; break; }
        const buf = new Uint8Array(await r.arrayBuffer());
        if (o.cap) spent[o.key] = (spent[o.key] || 0) + buf.length;
        try { const cr = r.headers.get('content-range'); if (cr) total = Number(String(cr).split('/')[1]) || total; } catch (x) { /* no total */ }
        if (o.cap && total) sizes[o.key] = total;
        parts.push(buf);
        // 9.4.2: a short piece (the hop caps lower than o.max) continues from where it stopped instead of ending
        if (!buf.length || (init && init.signal && init.signal.aborted)) break;
        s += buf.length;
        if (total && s >= total) break;
      }
      return mkResp(concat(parts), a, total);
    };
  }
  function relayFetch(f, relay) {
    return async (u, init) => {
      if (!relayable(u)) throw Object.assign(new Error('norelay'), {why: 'norelay'});
      const ru = await relay(u);
      if (!ru) throw Object.assign(new Error('norelay'), {why: 'norelay'});
      // 9.4.2: the Worker answers only Range requests (416 otherwise): a playlist / head read asks the first 4 MB
      return f(ru, rangeOf(init) ? init : withRange(init, 0, 4194303));
    };
  }

  // the page's default relay: the helper Worker of the settings (TN.settings.helper()). One token per host (3 h); a
  // debrid URL gets its own token locked to that one URL (20 min) and replaces the previous debrid token.
  const relayTok = {};
  function helperBase() {
    let base = '';
    try { const T = G.TN; base = T && T.settings && T.settings.helper ? String(T.settings.helper() || '') : ''; } catch (e) { base = ''; }
    return /^https:\/\//i.test(base) && !/\.invalid(\/|$)/.test(base) ? base.replace(/\/+$/, '') : '';
  }
  function defaultRelay() {
    const base = helperBase();
    if (!base || !G.fetch) return null;
    return async (u) => {
      if (!relayable(u)) return null;
      const deb = isDebrid(u), k = deb ? 'rd:' + u : hostOf(u);
      let t = relayTok[k];
      if (!t || t.exp < Date.now()) {
        if (deb) for (const x of Object.keys(relayTok)) if (x.indexOf('rd:') === 0) delete relayTok[x];   // one RD URL at a time
        // 11.13.0: 10 s at most (a helper that did not answer held the sound read - and the AI subtitles - for ever)
        const ac = typeof AbortController === 'function' ? new AbortController() : null, tm = setTimeout(() => { if (ac) ac.abort(); }, 10000);
        try {
          const r = await G.fetch(base + '/arelay/reg', {method: 'POST', credentials: 'omit', headers: {'content-type': 'application/json'}, body: JSON.stringify({u}), signal: ac ? ac.signal : undefined});
          const j = r.ok ? await r.json() : null;
          if (!j || !/^[0-9a-f]{32}$/.test(String(j.tok || ''))) return null;
          t = relayTok[k] = {tok: j.tok, exp: Date.now() + (deb ? RD.TTL - 60000 : 3 * 3600 * 1000)};
        } catch (e) { return null; } finally { clearTimeout(tm); }
      }
      return base + '/arelay/' + t.tok + '?u=' + encodeURIComponent(u);
    };
  }

  // the owner's PC subtitle server as a ranged fetch proxy: GET <srv>/range?u=<url> with Range + x-tn-token. Used only
  // when <srv>/health answers within 800 ms (the whole lookup is capped at 800 ms, never awaited longer). The address:
  // deps.pc (tests) / ctx.pcServer() / the one the viewer typed (TNSubs, subs_server_url) / the helper's /ai record
  // (where the PC's tunnel says it is). Kept 10 min when found, 1 min when not.
  let pcMemo = null;
  const pcOk = (u) => /^https:\/\//i.test(u) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(u);
  async function pcBase(ctx, deps) {
    if (deps.pc !== undefined) return deps.pc;
    if (pcMemo && pcMemo.until > Date.now()) return pcMemo.v;
    const f = G.fetch;
    if (!f) return null;
    let timer = null;
    const look = (async () => {
      let srv = null;
      try { if (typeof ctx.pcServer === 'function') srv = await ctx.pcServer(); } catch (e) { srv = null; }
      if (!srv) { try { const S = G.TNSubs && G.TNSubs._internal; const u = S && S.srvUrl ? S.srvUrl() : ''; if (u) srv = {url: u, token: ''}; } catch (e) { srv = null; } }
      if (!srv) {
        const base = helperBase();
        if (base) { try { const r = await f(base + '/ai', {credentials: 'omit', cache: 'no-store'}); const j = r.ok ? await r.json() : null; if (j && j.url) srv = {url: String(j.url), token: String(j.token || '')}; } catch (e) { srv = null; } }
      }
      if (typeof srv === 'string') srv = {url: srv, token: ''};
      if (!srv || !pcOk(String(srv.url || ''))) return null;
      const url = String(srv.url).replace(/\/+$/, '');
      const h = await f(url + '/health', {credentials: 'omit', cache: 'no-store'});
      return h && h.ok ? {url, token: String(srv.token || '')} : null;
    })().catch(() => null);
    const v = await Promise.race([look, new Promise((res) => { timer = setTimeout(() => res(null), 800); })]);
    if (timer) clearTimeout(timer);
    pcMemo = {v, until: Date.now() + (v ? 600000 : 60000)};
    return v;
  }
  const pcFetch = (f, pc) => (u, init) => f(pc.url + '/range?u=' + encodeURIComponent(u),
    {credentials: 'omit', cache: 'no-store', signal: init && init.signal, headers: Object.assign({}, (init && init.headers) || {}, pc.token ? {'x-tn-token': pc.token} : {})});

  // the app shells' native media-range reader (Android MediaRelay / iOS-Mac HelperRelay): fn({url, start, end, headers})
  // -> bytes. Feature-checked; null in a plain browser.
  function nativeRange() {
    const N = G.TNNative, R = G.TNMediaRelay;
    if (N && typeof N.mediaRange === 'function') return (o) => N.mediaRange(o);
    if (R && typeof R.range === 'function') return (o) => R.range(o);
    return null;
  }
  const nativeFetch = (fn, hd) => async (u, init) => {
    const rg = rangeOf(init) || [0, 1048575];
    const got = await fn({url: String(u), start: rg[0], end: rg[1], headers: Object.assign({}, hd || {})});   // 9.4.8: a Stremio stream's proxyHeaders
    const x = nativeBody(got);
    if (x.status && x.status !== 206 && !(x.status === 200 && rg[0] === 0)) throw Object.assign(new Error('native ' + x.status), {status: x.status});
    return mkResp(x.bytes, rg[0], x.total);
  };
  // 11.1.x: the shells answer in two shapes - iOS bridge.js: Uint8Array; Android shell.js: {status, headers, body: ArrayBuffer}.
  // The Android object used to become an empty Uint8Array here, so every native read in the Android app gave 0 bytes.
  function nativeBody(r) {
    let status = 0, total = 0, b = r;
    if (r && !(r instanceof Uint8Array) && !(r instanceof ArrayBuffer) && !ArrayBuffer.isView(r) && typeof r === 'object') {
      status = Number(r.status) || 0;
      const h = r.headers || {};
      const cr = String(h['content-range'] || h['Content-Range'] || '');
      const m = /\/(\d+)\s*$/.exec(cr);
      if (m) total = Number(m[1]);
      b = r.body !== undefined ? r.body : (r.bytes !== undefined ? r.bytes : r.data);
    }
    const bytes = b instanceof Uint8Array ? b : ArrayBuffer.isView(b) ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength) : new Uint8Array(b || 0);
    return {bytes, status, total};
  }

  // a public YouTube clip: Gemini reads it by its address (fileUri) - no bytes pass through the page
  function ytWatch(u) {
    const s = String(u || '');
    let m = /^https?:\/\/(?:www\.|m\.|music\.)?youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/)([\w-]{11})/i.exec(s);
    if (!m) m = /^https?:\/\/youtu\.be\/([\w-]{11})/i.exec(s);
    return m ? 'https://www.youtube.com/watch?v=' + m[1] : '';
  }
  const ytReader = (u) => ({how: 'yt', live: false, duration: 0, via: 'yt', edge: () => 0, close() {},
    read: async (a, b) => ({fileUri: u, from: a, to: b, clipLen: b - a, start: a, mime: 'video/*'})});

  // which steps the chain would try for this context (no network) - for the registry check and the AI log
  function plan(ctx, env) {
    ctx = ctx || {}; env = env || {};
    const src = String(ctx.src || '');
    if (ytWatch(src) || ytWatch(ctx.ytUrl)) return ['yt'];
    const out = [];
    if (ctx.kind === 'embed') return ['text', 'retry'];
    const mixed = /^http:/i.test(src) && G.location && /^https:/i.test(String(G.location.protocol));
    if (!mixed) out.push('direct');
    if (!mixed && isDebrid(src)) out.push('pc', 'rdrelay');
    else if (!mixed && relayable(src)) out.push('relay');
    if (env.native || nativeRange()) out.push('native');
    return out.concat(['text', 'retry']);
  }

  async function open(ctx, deps) {
    deps = Object.assign({}, deps || {});
    ctx = ctx || {};
    if (!deps.relay && !deps.fetch && ctx.relay !== false) deps.relay = typeof ctx.relay === 'function' ? ctx.relay : defaultRelay();
    const src = String(ctx.src || '');
    // 9.4.4: a Telegram stream is read through tgplay's AI way (cache first, lowest priority, one request, floods
    // waited out quietly) in 2 MB contiguous reads, never through the SW beside the <video>
    if (!deps.fetch && /\/tgstream\//.test(src) && typeof G.TNTgAiFetch === 'function') deps.fetch = chunked(G.TNTgAiFetch, {max: 2097152, lane: 'tgai'});
    const yt = ytWatch(src) || ytWatch(ctx.ytUrl);
    if (yt) return ytReader(yt);
    if (ctx.kind === 'embed') return {how: 'none', why: 'embed'};
    if (!src) return {how: 'none', why: 'nosrc'};
    const isHls = ctx.kind === 'hls' || ctx.kind === 'live' || /mpegurl/i.test(String(ctx.mime || '')) || /\.m3u8(\?|$)/i.test(src);
    const once = async (d) => {
      try { return isHls ? await hlsReader(ctx, d) : await mp4Reader(ctx, d); }
      catch (e) { return {how: 'none', why: e && e.status ? 'http' : 'cors', status: (e && e.status) || 0}; }
    };
    const f = deps.fetch || G.fetch;
    const native = deps.native !== undefined ? deps.native : nativeRange();
    const tried = [];
    const viaNative = async (miss) => {
      if (typeof native !== 'function') return Object.assign(miss, {tried});
      tried.push('native');
      const r = await once(Object.assign({}, deps, {fetch: chunked(nativeFetch(native, ctx.headers), {max: 1048576, lane: 'native'})}));
      return r.how !== 'none' ? Object.assign(r, {via: 'native'}) : Object.assign(miss, {tried});
    };
    if (/^http:/i.test(src) && G.location && /^https:/i.test(String(G.location.protocol))) return viaNative({how: 'none', why: 'mixed'});
    tried.push('direct');
    const first = await once(deps);
    if (first.how !== 'none') return Object.assign(first, {via: 'direct'});
    if (first.why !== 'cors') return viaNative(first);
    // 11.1.x: inside the apps the native reader goes first - there 127.0.0.1:8765 is the phone itself (no PC server)
    // and the iOS page origin (the app's local server) is refused by the helper Worker, so pc / rdrelay only cost time
    if (typeof native === 'function') {
      tried.push('native');
      const rn = await once(Object.assign({}, deps, {fetch: chunked(nativeFetch(native, ctx.headers), {max: 1048576, lane: 'native'})}));
      if (rn.how !== 'none') return Object.assign(rn, {via: 'native'});
      first.native = rn.why;
    }
    if (isDebrid(src)) {
      const pc = await pcBase(ctx, deps);
      if (pc && pc.url) {
        tried.push('pc');
        const r = await once(Object.assign({}, deps, {fetch: chunked(pcFetch(f, pc), {max: 2097152, lane: 'pc'})}));
        if (r.how !== 'none') return Object.assign(r, {via: 'pc'});
      }
      if (typeof deps.relay === 'function') {
        tried.push('rdrelay');
        const key = String(ctx.title || src.split('?')[0]);
        const r = await once(Object.assign({}, deps, {fetch: chunked(relayFetch(f, deps.relay), {max: RD.MAX, cap: RD.CAP, key, lane: 'rd'})}));
        if (r.how !== 'none') return Object.assign(r, {via: 'relay', safe: 'rd'});
      }
      first.relay = 'debrid';
      if (typeof native === 'function') return Object.assign(first, {tried, relay: '', why: first.native === 'http' ? 'http' : 'appread'});
    } else if (relayable(src) && typeof deps.relay === 'function') {
      tried.push('relay');
      const r = await once(Object.assign({}, deps, {fetch: chunked(relayFetch(f, deps.relay), {max: 4194304, lane: 'relay'})}));
      if (r.how !== 'none') return Object.assign(r, {via: 'relay'});
      first.relay = r.why;
    }
    if (typeof native === 'function') return Object.assign(first, {tried, why: first.native === 'http' ? 'http' : first.why === 'cors' ? 'appread' : first.why});
    return viaNative(first);
  }
  // the code map for the player (he/en/ru): why -> {code, text, act}. act: 'text' (subtitles can still be translated),
  // 'app' (the Kodi app / PC server reads it), 'wait' (retrying by itself), 'none'
  const WHY = {
    cors: {act: 'wait', he: 'השרת של הסרטון חוסם קריאה של הקול מהדפדפן. מנסה דרך מסלול עוקף…', en: 'The video server blocks reading its sound from the browser. Trying a bypass…', ru: 'Сервер видео не даёт браузеру читать звук. Пробую обходной путь…'},
    debrid: {act: 'text', he: 'קול של קישור Real-Debrid לא נקרא כרגע (שרת הכתוביות במחשב לא עונה והממסר הבטוח נכשל). משתמש בכתוביות טקסט אם יש, ומנסה שוב ברקע.', en: 'The sound of this Real-Debrid link cannot be read right now (the PC subtitle server does not answer and the safe relay failed). Using text subtitles if any, retrying in the background.', ru: 'Звук этой ссылки Real-Debrid сейчас не читается (сервер субтитров на ПК не отвечает, безопасный ретранслятор не сработал). Беру текстовые субтитры, если есть, и повторяю в фоне.'},
    http: {act: 'wait', he: 'שרת הסרטון החזיר שגיאה (אולי הקישור פג). מנסה שוב…', en: 'The video server answered with an error (the link may have expired). Retrying…', ru: 'Сервер видео ответил ошибкой (ссылка могла устареть). Повторяю…'},
    norange: {act: 'app', he: 'השרת של הסרטון לא תומך בקריאה חלקית - אפשר לתרגם רק באפליקציה.', en: 'The video server does not allow partial reads - only the app can do it.', ru: 'Сервер видео не поддерживает частичное чтение - только в приложении.'},
    mixed: {act: 'app', he: 'קישור http לא מוצפן לא נקרא מתוך אתר https. נסו מקור אחר או את האפליקציה.', en: 'An unencrypted http link cannot be read from an https site. Try another source or the app.', ru: 'Незашифрованную http-ссылку нельзя читать с https-сайта. Другой источник или приложение.'},
    codec: {act: 'text', he: 'המכשיר הזה לא הצליח לפענח את פורמט הקול של הקובץ (למשל DTS או TrueHD). מתרגם מכתוביות טקסט אם יש; באפליקציה של אנדרואיד או אייפון רוב הפורמטים מפוענחים.', en: 'This device could not decode the file’s sound format (for example DTS or TrueHD). Translating text subtitles if any; the Android and iPhone apps decode most formats.', ru: 'Это устройство не смогло декодировать формат звука файла (например, DTS или TrueHD). Перевожу текстовые субтитры, если есть; приложения для Android и iPhone декодируют большинство форматов.'},
    encrypted: {act: 'text', he: 'הזרם מוצפן - הקול לא נקרא. מתרגם מכתוביות טקסט אם יש.', en: 'The stream is encrypted - its sound cannot be read. Translating text subtitles if any.', ru: 'Поток зашифрован - звук не читается. Перевожу текстовые субтитры, если есть.'},
    nomoov: {act: 'app', he: 'מבנה הקובץ לא מוכר לקורא בדפדפן. נסו את האפליקציה.', en: 'The file layout is not readable in the browser. Try the app.', ru: 'Структура файла не читается в браузере. Попробуйте приложение.'},
    format: {act: 'app', he: 'מבנה הקובץ לא מוכר לקורא בדפדפן. נסו את האפליקציה.', en: 'The file layout is not readable in the browser. Try the app.', ru: 'Структура файла не читается в браузере. Попробуйте приложение.'},
    noaudio: {act: 'none', he: 'אין לסרטון הזה פס קול.', en: 'This video has no sound track.', ru: 'У этого видео нет звуковой дорожки.'},
    empty: {act: 'wait', he: 'רשימת ההשמעה ריקה כרגע. מנסה שוב…', en: 'The playlist is empty right now. Retrying…', ru: 'Плейлист сейчас пуст. Повторяю…'},
    embed: {act: 'text', he: 'בנגן מוטמע אפשר לתרגם רק מכתוביות שיש לסרטון.', en: 'In an embedded player only the video’s own captions can be translated.', ru: 'Во встроенном плеере переводятся только субтитры самого видео.'},
    appread: {act: 'text', he: 'האפליקציה לא הצליחה לקרוא את הקול של הקישור הזה (השרת סירב או שהקישור פג). מתרגם מכתוביות טקסט אם יש; אחרת - נסו מקור אחר או לפתוח את הקישור מחדש.', en: 'The app could not read the sound of this link (the server refused or the link expired). Translating text subtitles if any; else try another source or reopen the link.', ru: 'Приложение не смогло прочитать звук этой ссылки (сервер отказал или ссылка устарела). Перевожу текстовые субтитры, если есть; иначе другой источник или откройте ссылку заново.'},
    nosrc: {act: 'wait', he: 'הסרטון עוד לא נטען. ממתין…', en: 'The video has not loaded yet. Waiting…', ru: 'Видео ещё не загружено. Жду…'},
  };
  // ------------------------------------------------------------ 8.0.2 (4יג): chapters read from the file itself
  // MKV: the Chapters element (EditionEntry > ChapterAtom > ChapterTimeStart/End + ChapterDisplay > ChapString), found
  //   in the first bytes or through the SeekHead (one more Range read). MP4: the Nero 'chpl' box in moov/udta, else the
  //   QuickTime chapter text track (tref 'chap' -> a text trak whose samples are a 2-byte length + the title).
  // Only Range reads (head, moov, the chapter record): no stream extraction, nothing kept. -> [{start, end?, title}]
  const CH = {SEG: 0x18538067, SEEKHEAD: 0x114D9B74, SEEK: 0x4DBB, SEEKID: 0x53AB, SEEKPOS: 0x53AC, CHAPTERS: 0x1043A770,
    EDITION: 0x45B9, ATOM: 0xB6, TSTART: 0x91, TEND: 0x92, HIDDEN: 0x98, DISPLAY: 0x80, STRING: 0x85, CLUSTER: 0x1F43B675};
  const utf8 = (d, s, e) => { try { return new TextDecoder('utf-8').decode(d.subarray(s, e)).replace(/\0+$/, ''); } catch (x) { return str(d, s, e); } };
  // the bytes of a Chapters element -> chapters (the first edition that has visible atoms)
  function mkvChapterList(d, s, e) {
    for (const ed of ebml(d, s, e).filter((x) => x.id === CH.EDITION)) {
      const out = [];
      for (const at of ebml(d, ed.s, ed.e).filter((x) => x.id === CH.ATOM)) {
        const kids = ebml(d, at.s, at.e);
        const g = (id) => kids.find((x) => x.id === id);
        const ts = g(CH.TSTART), te = g(CH.TEND), hid = g(CH.HIDDEN), disp = g(CH.DISPLAY);
        if (!ts || (hid && uint(d, hid.s, hid.e))) continue;
        const nm = disp && kid(d, disp, CH.STRING);
        const c = {start: uint(d, ts.s, ts.e) / 1e9, title: nm ? utf8(d, nm.s, nm.e) : ''};
        if (te) c.end = uint(d, te.s, te.e) / 1e9;
        out.push(c);
      }
      if (out.length) return out;
    }
    return [];
  }
  // the head of an MKV -> {list} when Chapters is inside it, {at, size} when the SeekHead points elsewhere, null
  function mkvChapterPlace(d) {
    const top = ebml(d, 0, d.length);
    const seg = top.find((x) => x.id === CH.SEG);
    if (!seg) return null;
    let at = -1;
    for (const el of ebml(d, seg.s, seg.e)) {
      if (el.id === CH.CHAPTERS) { if (!el.cut) return {list: mkvChapterList(d, el.s, el.e)}; return {at: el.h, size: el.e - el.h + (el.size - (el.e - el.s)) + 16}; }
      if (el.id === CH.SEEKHEAD && !el.cut) {
        for (const sk of ebml(d, el.s, el.e).filter((x) => x.id === CH.SEEK)) {
          const id = kid(d, sk, CH.SEEKID), pos = kid(d, sk, CH.SEEKPOS);
          if (id && pos && uint(d, id.s, id.e) === CH.CHAPTERS) at = seg.s + uint(d, pos.s, pos.e);
        }
      }
      if (el.id === CH.CLUSTER) break;
    }
    return at >= 0 ? {at, size: 0} : {list: []};
  }
  // a moov box's bytes (d, box at 0) -> chapters from 'chpl' or the chapter text track; text samples need reads:
  // returns {list} or {text: [{off, size, t, d}], ts}
  function mp4ChapterPlace(d) {
    const moov = boxes(d, 0, d.length).find((b) => b.type === 'moov');
    if (!moov) return null;
    const udta = child(d, moov, 'udta'), chpl = udta && child(d, udta, 'chpl');
    if (chpl) {
      const v = d[chpl.s];
      let p = chpl.s + 4 + (v === 1 ? 4 : 0);
      const n = d[p++], out = [];
      for (let i = 0; i < n && p + 9 <= chpl.e; i++) {
        const t = u32(d, p) * 4294967296 + u32(d, p + 4), len = d[p + 8];
        out.push({start: t / 1e7, title: utf8(d, p + 9, Math.min(chpl.e, p + 9 + len))});
        p += 9 + len;
      }
      if (out.length) return {list: out};
    }
    const traks = boxes(d, moov.s, moov.e).filter((b) => b.type === 'trak');
    const tid = (tk) => { const h = child(d, tk, 'tkhd'); return h ? u32(d, h.s + (d[h.s] === 1 ? 20 : 12)) : 0; };
    let want = [];
    for (const tk of traks) {
      const tref = child(d, tk, 'tref'), chap = tref && child(d, tref, 'chap');
      if (chap) for (let p = chap.s; p + 4 <= chap.e; p += 4) want.push(u32(d, p));
    }
    for (const tk of traks) {
      if (!want.includes(tid(tk))) continue;
      const mdia = child(d, tk, 'mdia'), mdhd = mdia && child(d, mdia, 'mdhd'), minf = mdia && child(d, mdia, 'minf');
      const stbl = minf && child(d, minf, 'stbl');
      if (!mdhd || !stbl) continue;
      const ts = (d[mdhd.s] === 1 ? u32(d, mdhd.s + 20) : u32(d, mdhd.s + 12)) || 1;
      const stts = child(d, stbl, 'stts'), stsz = child(d, stbl, 'stsz'), stsc = child(d, stbl, 'stsc');
      const stco = child(d, stbl, 'stco'), co64 = child(d, stbl, 'co64');
      if (!stts || !stsz || !stsc || (!stco && !co64)) continue;
      const fixed = u32(d, stsz.s + 4), cnt = Math.min(u32(d, stsz.s + 8), 500), sizes = [];
      for (let i = 0; i < cnt; i++) sizes.push(fixed || u32(d, stsz.s + 12 + i * 4));
      const chunks = [];
      if (stco) { const n = u32(d, stco.s + 4); for (let i = 0; i < n; i++) chunks.push(u32(d, stco.s + 8 + i * 4)); }
      else { const n = u32(d, co64.s + 4); for (let i = 0; i < n; i++) chunks.push(u32(d, co64.s + 8 + i * 8) * 4294967296 + u32(d, co64.s + 12 + i * 8)); }
      const sc = []; { const n = u32(d, stsc.s + 4); for (let i = 0; i < n; i++) sc.push([u32(d, stsc.s + 8 + i * 12), u32(d, stsc.s + 12 + i * 12)]); }
      const deltas = []; { const n = u32(d, stts.s + 4); for (let i = 0; i < n && deltas.length < cnt; i++) { const c = u32(d, stts.s + 8 + i * 8), dl = u32(d, stts.s + 12 + i * 8); for (let k = 0; k < c && deltas.length < cnt; k++) deltas.push(dl); } }
      const text = [];
      let si = 0, t = 0;
      for (let ci = 0; ci < chunks.length && si < cnt; ci++) {
        let per = 0;
        for (const [first, n] of sc) { if (first - 1 <= ci) per = n; else break; }
        let off = chunks[ci];
        for (let k = 0; k < per && si < cnt; k++, si++) { text.push({off, size: sizes[si], t: t / ts, d: (deltas[si] || 0) / ts}); off += sizes[si]; t += deltas[si] || 0; }
      }
      if (text.length) return {text, ts};
    }
    return {list: []};
  }
  // read the chapters of a file. ctx {src, kind?, mime?}; deps {fetch?, head? (bytes, default 256 KB)}. Same paths as
  // the sound reader where they cost nothing extra: direct (Telegram /tgstream is same-origin), the relay for a public
  // https host, the native range reader; a debrid link only directly (its relay budget is kept for the sound).
  async function chapters(ctx, deps) {
    ctx = ctx || {}; deps = deps || {};
    const src = String(ctx.src || '');
    if (!src || ytWatch(src) || ctx.kind === 'embed' || ctx.kind === 'hls' || ctx.kind === 'live' || /\.m3u8(\?|$)/i.test(src)) return [];
    const HEAD = deps.head || 262144, f0 = deps.fetch || (/\/tgstream\//.test(src) && typeof G.TNTgAiFetch === 'function' ? G.TNTgAiFetch : G.fetch);   // 9.4.4
    const ways = [];
    const mixed = /^http:/i.test(src) && G.location && /^https:/i.test(String(G.location.protocol));
    if (f0 && !mixed) ways.push(f0);
    if (f0 && !mixed && !deps.fetch && !isDebrid(src) && relayable(src)) { const rl = defaultRelay(); if (rl) ways.push(relayFetch(f0, rl)); }
    const nat = deps.native !== undefined ? deps.native : nativeRange();
    if (typeof nat === 'function') ways.push(nativeFetch(nat));
    for (const f of ways) {
      try {
        const out = await chaptersVia(src, f, HEAD);
        if (out) return out;
      } catch (e) { /* the next way */ }
    }
    return [];
  }
  async function chaptersVia(src, f, HEAD) {
    let total = 0;
    const read = async (a, b) => {
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const r = await f(src, {credentials: 'omit', headers: {Range: 'bytes=' + a + '-' + b}, signal: ctl ? ctl.signal : undefined});
      if (!r || (r.status !== 206 && !(r.status === 200 && a === 0))) { if (ctl) ctl.abort(); throw new Error('range ' + (r && r.status)); }
      try { const cr = r.headers.get('content-range'); if (cr) total = Number(String(cr).split('/')[1]) || total; } catch (x) { /* none */ }
      const buf = new Uint8Array(await r.arrayBuffer());
      return buf.length > b - a + 1 ? buf.subarray(0, b - a + 1) : buf;
    };
    const head = await read(0, HEAD - 1);
    if (head.length < 12) return [];
    if (head[0] === 0x1A && head[1] === 0x45 && head[2] === 0xDF && head[3] === 0xA3) {
      const pl = mkvChapterPlace(head);
      if (!pl) return [];
      if (pl.list) return pl.list;
      let d = await read(pl.at, pl.at + Math.max(65535, Math.min(pl.size || 0, 4194304)));
      let el = ebml(d, 0, d.length)[0];
      if (el && el.cut && el.size > 0 && el.size < 4194304) { d = await read(pl.at, pl.at + (el.s - el.h) + el.size - 1); el = ebml(d, 0, d.length)[0]; }
      return el && el.id === CH.CHAPTERS ? mkvChapterList(d, el.s, el.e) : [];
    }
    if (typ(head, 4) !== 'ftyp') return null;      // not a file we know: another way will not help either
    // walk the top boxes to moov (header reads only past the head)
    let p = 0, moov = null;
    for (let i = 0; i < 64; i++) {
      let h = p + 16 <= head.length ? head.subarray(p, p + 16) : null;
      if (!h) { if (total && p >= total) break; h = await read(p, p + 15); }
      if (h.length < 8) break;
      let size = u32(h, 0), hs = 8;
      const ty = typ(h, 4);
      if (size === 1 && h.length >= 16) { size = u32(h, 8) * 4294967296 + u32(h, 12); hs = 16; }
      if (size === 0 && total) size = total - p;
      if (size < hs) break;
      if (ty === 'moov') {
        if (size > 33554432) return [];
        moov = p + size <= head.length ? head.subarray(p, p + size) : await read(p, p + size - 1);
        break;
      }
      p += size;
    }
    if (!moov) return [];
    const pl = mp4ChapterPlace(moov);
    if (!pl) return [];
    if (pl.list) return pl.list;
    const a = Math.min.apply(null, pl.text.map((x) => x.off)), b = Math.max.apply(null, pl.text.map((x) => x.off + x.size));
    if (b - a > 1048576) return [];
    const d = await read(a, b - 1);
    return pl.text.map((x) => {
      const o = x.off - a, n = o + 2 <= d.length ? (d[o] << 8) | d[o + 1] : 0;
      return {start: x.t, end: x.t + x.d, title: utf8(d, o + 2, Math.min(d.length, o + 2 + n))};
    });
  }

  // why -> {code, act, text} in the UI language (he default)
  function explain(why, lang) {
    const w = WHY[why] || WHY.format;
    return {code: WHY[why] ? why : 'format', act: w.act, text: w[lang] || w.en};
  }

  const AF = {voiceSegs, open, plan, _chunked: chunked, explain, WHY, relayable, isDebrid, ytWatch, RD, mkvTracks, clusterBlocks, blockFrames, opusOgg, oggCrc, opusSamples, ebml, governor, pack, tsAudio, packedAudio, adtsFrames, adtsHeader, speechSegs, silenceCut, align, wav, decodeMono, concat, b64,
    parseM3u8, mp4Index, coalesce, chapters, mkvChapterList, mkvChapterPlace, mp4ChapterPlace};
  AF._dec = {decodePack, ac3Frames, dtsFrames, order: DEC_ORDER, pcmMono, down16, mkvDec, mp4Dec, way: decWay};
  G.TNAudioFetch = AF;
  if (typeof module !== 'undefined' && module.exports) module.exports = AF;
})(typeof self !== 'undefined' ? self : globalThis);
