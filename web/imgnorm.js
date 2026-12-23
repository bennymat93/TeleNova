'use strict';
// TeleNova web, V7.1 (HANDOFF 4ז): self.TNImg - any picture, clip or sound the viewer gives the AI search becomes what
// the AI providers take: a JPEG (long edge 1568, quality 0.85), a few video frames, a 16 kHz mono WAV.
// The type is sniffed from the bytes (the name and MIME type are ignored). Tiers (design_aisearch §4):
//   A  the browser decodes it (JPEG, PNG/APNG, GIF, WebP, AVIF, BMP, ICO/CUR, SVG; TIFF/HEIC/JXL/JP2 in Safari)
//   B  in-house TIFF decoder (baseline: none / PackBits / LZW, 8-bit gray, RGB, RGBA) and optional vendored decoders
//      (web/vendor/heic.js -> self.TNHeic.decode(u8) -> {w,h,data}; web/vendor/jxl.js -> self.TNJxl.decode) loaded on
//      demand when present; HEIC/HEIF with no decoder goes raw to Gemini only
//   C  in-house PNM (P1-P7), TGA, QOI decoders; camera RAW / PSD / EPS: the largest embedded JPEG preview
//   D  EXR, HDR, DDS, PCX, PDF, JP2 outside Safari, unknown: a clear error (code fmt, .kind names it)
// Contract: sniff(u8), image(file, o), video(file, o), audio(file, o); pure decoders and WAV helpers exported for tests.
// Browser-only parts (canvas, createImageBitmap, <video>, AudioContext) are guarded; node runs the pure parts. ES2019.
(function (G, factory) {
  const M = factory(G);
  if (typeof module === 'object' && module.exports) module.exports = M;
  G.TNImg = M;
})(typeof self !== 'undefined' ? self : globalThis, function (G) {
  const M = {};
  const LIMIT_IMG = 50e6, LIMIT_VID = 200e6, LIMIT_AUD = 100e6, RAW_VID = 14e6, RAW_AUD = 10e6, RAW_IMG = 14e6, DECODE_AUD = 25e6, CANVAS_MAX = 16e6;
  // 7.0.3: raw uploads stay <= 14 MB (base64 +1/3 stays under Gemini's 20 MB inline request); audio decodes <= 25 MB of bytes
  M.LIMITS = {image: LIMIT_IMG, video: LIMIT_VID, audio: LIMIT_AUD, raw: RAW_VID, rawImage: RAW_IMG, decodeAudio: DECODE_AUD};
  function err(code, extra) { const e = new Error('img: ' + code); e.code = code; return Object.assign(e, extra || {}); }
  const at = (u, i, s) => { for (let k = 0; k < s.length; k++) if (u[i + k] !== s.charCodeAt(k)) return false; return true; };
  const MIME = {jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', heic: 'image/heic', heif: 'image/heif',
    bmp: 'image/bmp', ico: 'image/x-icon', cur: 'image/x-icon', tiff: 'image/tiff', jxl: 'image/jxl', svg: 'image/svg+xml', jp2: 'image/jp2',
    psd: 'image/vnd.adobe.photoshop', raw: 'image/x-raw', pnm: 'image/x-portable-anymap', tga: 'image/x-tga', qoi: 'image/qoi', exr: 'image/x-exr',
    hdr: 'image/vnd.radiance', dds: 'image/vnd-ms.dds', pcx: 'image/x-pcx', pdf: 'application/pdf', eps: 'application/postscript', unknown: 'application/octet-stream'};
  M.MIME = MIME;
  // ------------------------------------------------------------ sniff
  M.sniff = function (u) {
    u = u || new Uint8Array(0);
    const r = (kind, mime) => ({kind, mime: mime || MIME[kind] || 'application/octet-stream'});
    if (u.length < 4) return r('unknown');
    if (u[0] === 0xFF && u[1] === 0xD8 && u[2] === 0xFF) return r('jpeg');
    if (u[0] === 0x89 && at(u, 1, 'PNG')) return r('png');
    if (at(u, 0, 'GIF8')) return r('gif');
    if (at(u, 0, 'RIFF') && u.length >= 12) {
      if (at(u, 8, 'WEBP')) return r('webp');
      if (at(u, 8, 'AVI ')) return r('video', 'video/x-msvideo');
      if (at(u, 8, 'WAVE')) return r('audio', 'audio/wav');
    }
    if (u.length >= 12 && at(u, 4, 'ftyp')) {
      const size = Math.min(u.length, ((u[0] << 24) | (u[1] << 16) | (u[2] << 8) | u[3]) >>> 0 || 32);
      const brands = [];
      for (let i = 8; i + 4 <= Math.min(size, 64); i += 4) if (i !== 12) brands.push(String.fromCharCode(u[i], u[i + 1], u[i + 2], u[i + 3]));
      const has = (b) => brands.includes(b);
      if (has('avif') || has('avis')) return r('avif');
      if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis'].some(has)) return r('heic');
      if (has('mif1') || has('msf1')) return r('heif');
      if (has('crx ')) return r('raw', 'image/x-canon-cr3');
      if (has('M4A ') || has('M4B ')) return r('audio', 'audio/mp4');
      if (has('qt  ')) return r('video', 'video/quicktime');
      if (brands.some((b) => /^3g/.test(b))) return r('video', 'video/3gpp');
      return r('video', 'video/mp4');
    }
    if (u[0] === 0x42 && u[1] === 0x4D && u.length > 26) return r('bmp');
    if (u[0] === 0 && u[1] === 0 && (u[2] === 1 || u[2] === 2) && u[3] === 0 && u.length > 6 && u[4] > 0 && u[5] === 0) return r(u[2] === 1 ? 'ico' : 'cur');
    if ((at(u, 0, 'II') && u[2] === 42 && u[3] === 0) || (at(u, 0, 'MM') && u[2] === 0 && u[3] === 42)) {
      if (u.length > 10 && at(u, 8, 'CR')) return r('raw', 'image/x-canon-cr2');
      return r('tiff');
    }
    if (at(u, 0, 'IIRO') || at(u, 0, 'IIRS') || (at(u, 0, 'IIU') && u[3] === 0)) return r('raw');
    if (at(u, 0, 'FUJIFILMCCD-RAW')) return r('raw', 'image/x-fuji-raf');
    if (u[0] === 0xFF && u[1] === 0x0A) return r('jxl');
    if (u.length >= 12 && u[0] === 0 && u[1] === 0 && u[2] === 0 && u[3] === 0x0C) {
      if (at(u, 4, 'JXL ')) return r('jxl');
      if (at(u, 4, 'jP  ')) return r('jp2');
    }
    if (u[0] === 0xFF && u[1] === 0x4F && u[2] === 0xFF && u[3] === 0x51) return r('jp2');
    if (at(u, 0, '8BPS')) return r('psd');
    if (u[0] === 0x50 && u[1] >= 0x31 && u[1] <= 0x37 && (u[2] === 0x0A || u[2] === 0x0D || u[2] === 0x20 || u[2] === 0x09)) return r('pnm');
    if (at(u, 0, 'qoif')) return r('qoi');
    if (u[0] === 0x76 && u[1] === 0x2F && u[2] === 0x31 && u[3] === 0x01) return r('exr');
    if (at(u, 0, '#?RADIANCE') || at(u, 0, '#?RGBE')) return r('hdr');
    if (at(u, 0, 'DDS ')) return r('dds');
    if (at(u, 0, '%PDF')) return r('pdf');
    if (at(u, 0, '%!PS') || (u[0] === 0xC5 && u[1] === 0xD0 && u[2] === 0xD3 && u[3] === 0xC6)) return r('eps');
    if (u[0] === 0x1A && u[1] === 0x45 && u[2] === 0xDF && u[3] === 0xA3) return r('video', 'video/webm');
    if (at(u, 0, 'FLV')) return r('video', 'video/x-flv');
    if (u[0] === 0 && u[1] === 0 && u[2] === 1 && (u[3] === 0xBA || u[3] === 0xB3)) return r('video', 'video/mpeg');
    if (u[0] === 0x30 && u[1] === 0x26 && u[2] === 0xB2 && u[3] === 0x75) return r('video', 'video/x-ms-wmv');
    if (at(u, 0, 'OggS')) return r('audio', 'audio/ogg');
    if (at(u, 0, 'fLaC')) return r('audio', 'audio/flac');
    if (at(u, 0, 'ID3') || (u[0] === 0xFF && (u[1] & 0xE0) === 0xE0 && (u[1] & 0x06) !== 0)) return r('audio', (u[1] & 0x06) === 0 ? 'audio/aac' : 'audio/mpeg');
    if (u[0] === 0xFF && (u[1] & 0xF6) === 0xF0) return r('audio', 'audio/aac');
    if (u[0] === 0x0A && u[1] <= 5 && u[2] === 1 && u.length > 128) return r('pcx');
    // SVG: text that has an <svg element near the start
    const head = String.fromCharCode.apply(null, Array.from(u.subarray(0, Math.min(u.length, 1024)))).replace(/^﻿|^ï»¿/, '').trimStart();
    if ((/^<\?xml|^<svg|^<!DOCTYPE svg|^<!--/i.test(head)) && /<svg[\s>]/i.test(head)) return r('svg');
    // TGA: no magic; the header fields must be plausible (or the TRUEVISION footer is there)
    if (u.length > 18) {
      const ft = u.length > 26 && at(u, u.length - 18, 'TRUEVISION-XFILE');
      const t = u[2], cm = u[1], bpp = u[16], w = u[12] | (u[13] << 8), h = u[14] | (u[15] << 8);
      if (ft || ([1, 2, 3, 9, 10, 11].includes(t) && cm <= 1 && [8, 15, 16, 24, 32].includes(bpp) && w > 0 && h > 0 && w < 20000 && h < 20000 &&
          (cm === 1) === (t === 1 || t === 9))) return r('tga');
    }
    return r('unknown');
  };
  M.TIER = {jpeg: 'A', png: 'A', gif: 'A', webp: 'A', avif: 'A', bmp: 'A', ico: 'A', cur: 'A', svg: 'A', tiff: 'B', heic: 'B', heif: 'B', jxl: 'B',
    pnm: 'C', tga: 'C', qoi: 'C', raw: 'C', psd: 'C', eps: 'C', jp2: 'D', exr: 'D', hdr: 'D', dds: 'D', pcx: 'D', pdf: 'D', unknown: 'D'};

  // ------------------------------------------------------------ tier C: pure decoders -> {w, h, data: RGBA Uint8ClampedArray}
  function px(w, h) { if (!(w > 0 && h > 0) || w * h > 120e6) throw err('bad_file'); return new Uint8ClampedArray(w * h * 4); }
  M.decodePNM = function (u) {
    let i = 0;
    const tok = () => {
      for (;;) {
        while (i < u.length && /\s/.test(String.fromCharCode(u[i]))) i++;
        if (u[i] === 0x23) { while (i < u.length && u[i] !== 0x0A) i++; continue; }
        break;
      }
      let s = '';
      while (i < u.length && !/\s/.test(String.fromCharCode(u[i]))) s += String.fromCharCode(u[i++]);
      return s;
    };
    const magic = tok(), t = magic[1];
    let w, h, maxv = 1, ch = 1;
    if (t === '7') {
      const hd = {};
      for (let k = tok(); k && k !== 'ENDHDR'; k = tok()) hd[k] = k === 'TUPLTYPE' ? tok() : Number(tok());
      w = hd.WIDTH; h = hd.HEIGHT; maxv = hd.MAXVAL || 255; ch = hd.DEPTH || 1;
    } else {
      w = Number(tok()); h = Number(tok());
      if (t !== '1' && t !== '4') maxv = Number(tok());
      ch = t === '3' || t === '6' ? 3 : 1;
    }
    const out = px(w, h);
    i++;                                              // the single whitespace after the header
    const n = w * h;
    const wide = maxv > 255;
    const put = (p, v) => { const k = p * 4; if (ch >= 3) { out[k] = v[0]; out[k + 1] = v[1]; out[k + 2] = v[2]; } else out[k] = out[k + 1] = out[k + 2] = v[0]; out[k + 3] = ch === 4 || ch === 2 ? v[ch - 1] : 255; };
    const sc = (v) => Math.round(v * 255 / maxv);
    if (t === '1' || t === '2' || t === '3') {
      i--;
      for (let p = 0; p < n; p++) {
        const v = [];
        for (let c = 0; c < ch; c++) { let s; if (t === '1') { while (i < u.length && (u[i] < 0x30 || u[i] > 0x31)) i++; s = String.fromCharCode(u[i++]); } else s = tok(); v.push(t === '1' ? (s === '1' ? 0 : 255) : sc(Number(s))); }
        put(p, v);
      }
    } else if (t === '4') {
      const row = Math.ceil(w / 8);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const b = u[i + y * row + (x >> 3)] >> (7 - (x & 7)) & 1; put(y * w + x, [b ? 0 : 255]); }
    } else {
      const bpc = wide ? 2 : 1;
      if (i + n * ch * bpc > u.length) throw err('bad_file');
      for (let p = 0; p < n; p++) {
        const v = [];
        for (let c = 0; c < ch; c++) { const k = i + (p * ch + c) * bpc; v.push(sc(wide ? (u[k] << 8) | u[k + 1] : u[k])); }
        put(p, v);
      }
    }
    return {w, h, data: out};
  };
  M.decodeTGA = function (u) {
    const idl = u[0], cmt = u[1], t = u[2], cmLen = u[5] | (u[6] << 8), cmBits = u[7];
    const w = u[12] | (u[13] << 8), h = u[14] | (u[15] << 8), bpp = u[16], desc = u[17];
    const out = px(w, h);
    let i = 18 + idl;
    const cmBytes = cmt ? Math.ceil(cmBits / 8) : 0;
    const cmap = u.subarray(i, i + cmLen * cmBytes);
    i += cmLen * cmBytes;
    const bytes = Math.ceil(bpp / 8);
    const rgba = (s, k) => {
      if (t === 1 || t === 9) { const idx = bytes === 2 ? s[k] | (s[k + 1] << 8) : s[k]; return col(cmap, idx * cmBytes, cmBytes); }
      if (t === 3 || t === 11) return [s[k], s[k], s[k], bytes === 2 ? s[k + 1] : 255];
      return col(s, k, bytes);
    };
    const col = (s, k, b) => {
      if (b === 2) { const v = s[k] | (s[k + 1] << 8); return [((v >> 10) & 31) * 255 / 31 | 0, ((v >> 5) & 31) * 255 / 31 | 0, (v & 31) * 255 / 31 | 0, 255]; }
      return [s[k + 2], s[k + 1], s[k], b === 4 ? s[k + 3] : 255];
    };
    const n = w * h, pix = [];
    if (t === 1 || t === 2 || t === 3) {
      if (i + n * bytes > u.length) throw err('bad_file');
      for (let p = 0; p < n; p++) pix.push(rgba(u, i + p * bytes));
    } else if (t === 9 || t === 10 || t === 11) {
      while (pix.length < n && i < u.length) {
        const c = u[i++], cnt = (c & 127) + 1;
        if (c & 128) { const v = rgba(u, i); i += bytes; for (let k = 0; k < cnt; k++) pix.push(v); }
        else { for (let k = 0; k < cnt; k++) { pix.push(rgba(u, i)); i += bytes; } }
      }
      if (pix.length < n) throw err('bad_file');
    } else throw err('fmt', {kind: 'tga'});
    const top = (desc & 0x20) !== 0, right = (desc & 0x10) !== 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = pix[y * w + x], ty = top ? y : h - 1 - y, tx = right ? w - 1 - x : x, k = (ty * w + tx) * 4;
      out[k] = v[0]; out[k + 1] = v[1]; out[k + 2] = v[2]; out[k + 3] = v[3];
    }
    return {w, h, data: out};
  };
  M.decodeQOI = function (u) {
    if (!at(u, 0, 'qoif') || u.length < 22) throw err('bad_file');
    const w = ((u[4] << 24) | (u[5] << 16) | (u[6] << 8) | u[7]) >>> 0, h = ((u[8] << 24) | (u[9] << 16) | (u[10] << 8) | u[11]) >>> 0;
    const out = px(w, h), idx = new Uint8Array(256);
    let r = 0, g = 0, b = 0, a = 255, i = 14, run = 0;
    const n = w * h * 4, end = u.length - 8;
    for (let p = 0; p < n; p += 4) {
      if (run > 0) run--;
      else if (i < end) {
        const b1 = u[i++];
        if (b1 === 0xFE) { r = u[i++]; g = u[i++]; b = u[i++]; }
        else if (b1 === 0xFF) { r = u[i++]; g = u[i++]; b = u[i++]; a = u[i++]; }
        else if ((b1 & 0xC0) === 0x00) { const k = b1 * 4; r = idx[k]; g = idx[k + 1]; b = idx[k + 2]; a = idx[k + 3]; }
        else if ((b1 & 0xC0) === 0x40) { r = (r + ((b1 >> 4) & 3) - 2) & 255; g = (g + ((b1 >> 2) & 3) - 2) & 255; b = (b + (b1 & 3) - 2) & 255; }
        else if ((b1 & 0xC0) === 0x80) { const b2 = u[i++], vg = (b1 & 63) - 32; r = (r + vg - 8 + ((b2 >> 4) & 15)) & 255; g = (g + vg) & 255; b = (b + vg - 8 + (b2 & 15)) & 255; }
        else run = b1 & 63;
        const k = ((r * 3 + g * 5 + b * 7 + a * 11) % 64) * 4;
        idx[k] = r; idx[k + 1] = g; idx[k + 2] = b; idx[k + 3] = a;
      }
      out[p] = r; out[p + 1] = g; out[p + 2] = b; out[p + 3] = a;
    }
    return {w, h, data: out};
  };
  // baseline TIFF: the first image; compression 1 (none), 5 (LZW), 32773 (PackBits); 8-bit gray / RGB / RGBA, chunky
  M.decodeTIFF = function (u) {
    const le = u[0] === 0x49;
    const u16 = (o) => (le ? u[o] | (u[o + 1] << 8) : (u[o] << 8) | u[o + 1]);
    const u32 = (o) => (le ? (u[o] | (u[o + 1] << 8) | (u[o + 2] << 16) | (u[o + 3] << 24)) >>> 0 : ((u[o] << 24) | (u[o + 1] << 16) | (u[o + 2] << 8) | u[o + 3]) >>> 0);
    const ifd = u32(4);
    if (ifd + 2 > u.length) throw err('bad_file');
    const n = u16(ifd), tag = {};
    for (let k = 0; k < n; k++) {
      const e = ifd + 2 + k * 12, id = u16(e), ty = u16(e + 2), cnt = u32(e + 4);
      const sz = ty === 3 ? 2 : ty === 4 ? 4 : 1;
      const off = cnt * sz > 4 ? u32(e + 8) : e + 8;
      const vals = [];
      for (let j = 0; j < Math.min(cnt, 100000); j++) vals.push(sz === 2 ? u16(off + j * 2) : sz === 4 ? u32(off + j * 4) : u[off + j]);
      tag[id] = vals;
    }
    const w = (tag[256] || [])[0], h = (tag[257] || [])[0], bps = (tag[258] || [8])[0], comp = (tag[259] || [1])[0];
    const photo = (tag[262] || [1])[0], spp = (tag[277] || [1])[0], planar = (tag[284] || [1])[0], pred = (tag[317] || [1])[0];
    if (!w || !h || bps !== 8 || planar !== 1 || ![1, 5, 32773].includes(comp) || ![0, 1, 2].includes(photo)) throw err('fmt', {kind: 'tiff'});
    const offs = tag[273] || [], lens = tag[279] || [];
    const parts = [];
    let total = 0;
    for (let s = 0; s < offs.length; s++) {
      const raw = u.subarray(offs[s], offs[s] + (lens[s] || 0));
      const d = comp === 1 ? raw : comp === 32773 ? unpackBits(raw) : lzw(raw);
      parts.push(d); total += d.length;
    }
    const buf = new Uint8Array(total);
    let o = 0;
    parts.forEach((p) => { buf.set(p, o); o += p.length; });
    if (pred === 2) for (let y = 0; y < h; y++) for (let x = 1; x < w; x++) for (let c = 0; c < spp; c++) { const k = (y * w + x) * spp + c; buf[k] = (buf[k] + buf[k - spp]) & 255; }
    if (buf.length < w * h * spp) throw err('bad_file');
    const out = px(w, h);
    for (let p = 0; p < w * h; p++) {
      const k = p * spp, q = p * 4;
      if (spp >= 3) { out[q] = buf[k]; out[q + 1] = buf[k + 1]; out[q + 2] = buf[k + 2]; out[q + 3] = spp >= 4 ? buf[k + 3] : 255; }
      else { const v = photo === 0 ? 255 - buf[k] : buf[k]; out[q] = out[q + 1] = out[q + 2] = v; out[q + 3] = spp === 2 ? buf[k + 1] : 255; }
    }
    return {w, h, data: out};
  };
  function unpackBits(s) {
    const out = [];
    for (let i = 0; i < s.length;) {
      const n = (s[i++] << 24) >> 24;
      if (n >= 0) { for (let k = 0; k <= n && i < s.length; k++) out.push(s[i++]); }
      else if (n !== -128) { const v = s[i++]; for (let k = 0; k < 1 - n; k++) out.push(v); }
    }
    return Uint8Array.from(out);
  }
  function lzw(s) {
    const out = [];
    let dict = [], bits = 9, pos = 0, prev = null;
    const reset = () => { dict = []; for (let i = 0; i < 256; i++) dict.push([i]); dict.push(null, null); bits = 9; };
    const read = () => { let v = 0; for (let k = 0; k < bits; k++) { const B = s[(pos >> 3)]; if (B === undefined) return 257; v = (v << 1) | ((B >> (7 - (pos & 7))) & 1); pos++; } return v; };
    reset();
    for (;;) {
      const c = read();
      if (c === 257) break;
      if (c === 256) { reset(); prev = null; continue; }
      let e;
      if (c < dict.length && dict[c]) e = dict[c];
      else if (prev) e = prev.concat([prev[0]]);
      else break;
      for (const b of e) out.push(b);
      if (prev) dict.push(prev.concat([e[0]]));
      prev = e;
      if (dict.length + 2 >= (1 << bits) && bits < 12) bits++;            // TIFF "early change"
    }
    return Uint8Array.from(out);
  }
  M._lzw = lzw;
  M._unpackBits = unpackBits;
  // camera RAW / PSD / EPS: the largest embedded JPEG (SOI .. EOI), at least minBytes long
  M.extractJpeg = function (u, minBytes) {
    const min = minBytes == null ? 20000 : minBytes;
    let best = null;
    for (let i = 0; i + 3 < u.length; i++) {
      if (u[i] !== 0xFF || u[i + 1] !== 0xD8 || u[i + 2] !== 0xFF) continue;
      // walk the segments to the start of scan, then look for EOI
      let j = i + 2, ok = false;
      while (j + 4 < u.length && u[j] === 0xFF) {
        const mk = u[j + 1];
        if (mk === 0xD8 || (mk >= 0xD0 && mk <= 0xD7) || mk === 0x01) { j += 2; continue; }
        const len = (u[j + 2] << 8) | u[j + 3];
        if (mk === 0xDA) { ok = true; j += 2 + len; break; }
        j += 2 + len;
      }
      if (!ok) continue;
      let k = j;
      while (k + 1 < u.length && !(u[k] === 0xFF && u[k + 1] === 0xD9)) k++;
      if (k + 1 >= u.length) continue;
      const len = k + 2 - i;
      if (len >= min && (!best || len > best[1] - best[0])) best = [i, k + 2];
      i = k + 1;
    }
    return best ? u.subarray(best[0], best[1]) : null;
  };

  // ------------------------------------------------------------ base64 and WAV
  M.b64 = function (u) {
    if (typeof Buffer !== 'undefined' && !G.btoa) return Buffer.from(u).toString('base64');
    let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(u.subarray(i, i + 0x8000)));
    return G.btoa ? G.btoa(s) : Buffer.from(u).toString('base64');
  };
  M.mixDown = function (chans) {
    if (!chans.length) return new Float32Array(0);
    if (chans.length === 1) return chans[0];
    const n = chans[0].length, out = new Float32Array(n);
    for (let i = 0; i < n; i++) { let s = 0; for (const c of chans) s += c[i]; out[i] = s / chans.length; }
    return out;
  };
  M.resample = function (x, from, to) {
    if (from === to) return x;
    const n = Math.max(1, Math.floor(x.length * to / from)), out = new Float32Array(n), r = from / to;
    for (let i = 0; i < n; i++) {
      const p = i * r, k = Math.floor(p), f = p - k;
      if (r > 1) { let s = 0, c = 0; const e = Math.min(x.length, Math.floor(p + r)); for (let j = k; j < e; j++) { s += x[j]; c++; } out[i] = c ? s / c : 0; }
      else out[i] = (x[k] || 0) * (1 - f) + (x[k + 1] || x[k] || 0) * f;
    }
    return out;
  };
  M.wav = function (x, rate) {
    const n = x.length, b = new Uint8Array(44 + n * 2), d = new DataView(b.buffer);
    const s = (o, t) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
    s(0, 'RIFF'); d.setUint32(4, 36 + n * 2, true); s(8, 'WAVE'); s(12, 'fmt ');
    d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, rate, true);
    d.setUint32(28, rate * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); s(36, 'data'); d.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, x[i])); d.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7FFF, true); }
    return b;
  };

  // ------------------------------------------------------------ browser decode
  const timeout = (p, ms, code) => new Promise((res, rej) => { const t = setTimeout(() => rej(err(code || 'bad_file')), ms); p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); }); });
  async function bytesOf(file) {
    if (file instanceof Uint8Array) return file;
    if (file && typeof file.arrayBuffer === 'function') return new Uint8Array(await file.arrayBuffer());
    if (G.FileReader && file) return new Promise((res, rej) => { const r = new G.FileReader(); r.onload = () => res(new Uint8Array(r.result)); r.onerror = () => rej(err('bad_file')); r.readAsArrayBuffer(file); });
    throw err('bad_file');
  }
  function canvas(w, h) {
    // 23/12: an OffscreenCanvas whose 2d context is missing (WebKit has the 2d one only since Safari / iOS 16.4) gave
    // draw() a null context and a TypeError; the page's own canvas is used then
    if (G.OffscreenCanvas) { try { const o = new G.OffscreenCanvas(w, h); if (o.getContext('2d')) return o; } catch (e) { /* below */ } }
    const c = G.document.createElement('canvas'); c.width = w; c.height = h; return c;
  }
  async function toJpeg(c, q) {
    let blob;
    if (c.convertToBlob) blob = await c.convertToBlob({type: 'image/jpeg', quality: q});
    else blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', q));
    if (!blob) throw err('bad_file');
    return bytesOf(blob);
  }
  const fit = (w, h, edge) => { const s = Math.min(1, edge / Math.max(w, h)); return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))]; };
  async function draw(src, w, h, o) {
    const [W, H] = fit(w, h, o.maxEdge);
    const c = canvas(W, H), x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);             // transparent PNG / GIF / SVG: on white, not black
    x.drawImage(src, 0, 0, W, H);
    const j = await toJpeg(c, o.quality);
    return {b64: M.b64(j), bytes: j.length, w: W, h: H};
  }
  // 7.0.3: a canvas above the browser's area limit has no 2d context: big decoded pixels are shrunk first (nearest sample)
  M.shrinkPixels = function (p, maxArea) {
    if (p.w * p.h <= maxArea) return p;
    const s = Math.sqrt(maxArea / (p.w * p.h)), W = Math.max(1, Math.floor(p.w * s)), H = Math.max(1, Math.floor(p.h * s));
    const d = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      const sy = Math.min(p.h - 1, Math.floor(y / s)) * p.w;
      for (let x = 0; x < W; x++) { const i = (sy + Math.min(p.w - 1, Math.floor(x / s))) * 4, j = (y * W + x) * 4; d[j] = p.data[i]; d[j + 1] = p.data[i + 1]; d[j + 2] = p.data[i + 2]; d[j + 3] = p.data[i + 3]; }
    }
    return {w: W, h: H, data: d};
  };
  async function fromPixels(p0, o) {
    const p = M.shrinkPixels(p0, Math.min(CANVAS_MAX, 4 * o.maxEdge * o.maxEdge));
    const c = canvas(p.w, p.h), x = c && c.getContext ? c.getContext('2d') : null;
    if (!x) throw err('nodecode');
    x.putImageData(new G.ImageData(p.data, p.w, p.h), 0, 0);
    return draw(c, p.w, p.h, o);
  }
  async function viaBitmap(blob, o) {
    if (!G.createImageBitmap) throw err('fmt');
    let bm;
    try { bm = await G.createImageBitmap(blob, {imageOrientation: 'from-image'}); } catch (e) { bm = null; }
    if (bm && bm.width * bm.height > 40e6) { try { bm.close(); } catch (e) { /* */ } bm = await G.createImageBitmap(blob, {imageOrientation: 'from-image', resizeWidth: o.maxEdge, resizeQuality: 'high'}); }
    if (!bm) throw err('fmt');
    try { return await draw(bm, bm.width, bm.height, o); } finally { try { bm.close(); } catch (e) { /* */ } }
  }
  function dataUrl(u, mime) { return 'data:' + mime + ';base64,' + M.b64(u); }
  async function viaImg(u, mime, o) {
    // the CSP has no blob: in img-src; a data: URL of an <img> runs no script and loads nothing (SVG too)
    if (!G.Image) throw err('fmt');
    const im = new G.Image();
    await new Promise((res, rej) => { im.onload = res; im.onerror = () => rej(err('fmt')); im.src = dataUrl(u, mime); });
    const w = im.naturalWidth || 1024, h = im.naturalHeight || 1024;
    return draw(im, w, h, o);
  }
  async function middleFrame(u, mime, o) {
    if (!G.ImageDecoder) return null;
    let d = null, f = null;
    try {
      d = new G.ImageDecoder({data: u, type: mime});
      await d.tracks.ready;
      const n = d.tracks.selectedTrack ? d.tracks.selectedTrack.frameCount : 1;
      if (n < 3) return null;
      f = (await d.decode({frameIndex: Math.floor(n / 2)})).image;
      return await draw(f, f.displayWidth, f.displayHeight, o);
    } catch (e) { return null; } finally {
      // 11.12.0: the frame and the decoder are closed on a failed draw too (they held the decoded pixels until GC)
      try { if (f) f.close(); } catch (e) { /* */ }
      try { if (d) d.close(); } catch (e) { /* */ }
    }
  }
  async function codes(b64) {
    if (!G.BarcodeDetector || !G.createImageBitmap) return [];
    try {
      const bm = await G.createImageBitmap(new G.Blob([Uint8Array.from(G.atob(b64), (c) => c.charCodeAt(0))], {type: 'image/jpeg'}));
      const got = await new G.BarcodeDetector().detect(bm);
      return got.map((x) => String(x.rawValue || '')).filter(Boolean).slice(0, 3);
    } catch (e) { return []; }
  }
  // optional vendored decoders (web/vendor/heic.js -> self.TNHeic, web/vendor/jxl.js -> self.TNJxl): a failed load is
  // retried on the next file, never remembered as failed
  async function vendor(kind) {
    const name = kind === 'jxl' ? 'TNJxl' : 'TNHeic';
    if (G[name]) return G[name];
    const T = G.TN;
    if (!T || !T.loadScript) return null;
    try { await T.loadScript('vendor/' + (kind === 'jxl' ? 'jxl' : 'heic') + '.js'); } catch (e) { return null; }
    return G[name] || null;
  }
  M.image = async function (file, o) {
    o = Object.assign({maxEdge: 1568, quality: 0.85, maxIn: LIMIT_IMG}, o || {});
    const size = file ? (file.size != null ? file.size : file.length) : 0;
    if (!size) throw err('bad_file');
    if (size > o.maxIn) throw err('too_big', {limit: o.maxIn});
    const u = await bytesOf(file);
    const s = M.sniff(u);
    const out = {kind: s.kind};
    const blob = () => new G.Blob([u], {type: s.mime});
    const work = async () => {
      if (s.kind === 'svg') return viaImg(u, 'image/svg+xml', o);
      if (s.kind === 'pnm') return fromPixels(M.decodePNM(u), o);
      if (s.kind === 'tga') return fromPixels(M.decodeTGA(u), o);
      if (s.kind === 'qoi') return fromPixels(M.decodeQOI(u), o);
      if (s.kind === 'raw' || s.kind === 'psd' || s.kind === 'eps') {
        const j = M.extractJpeg(u);
        if (!j) throw err('fmt', {kind: s.kind});
        return viaBitmap(new G.Blob([j], {type: 'image/jpeg'}), o).catch(() => viaImg(j, 'image/jpeg', o));
      }
      if (M.TIER[s.kind] === 'D' && s.kind !== 'jp2') throw err('fmt', {kind: s.kind});
      if (s.kind === 'video' || s.kind === 'audio') throw err('fmt', {kind: s.kind});
      try { return await viaBitmap(blob(), o); } catch (e) { /* the next tier */ }
      try { return await viaImg(u, s.mime, o); } catch (e) { /* the next tier */ }
      if (s.kind === 'tiff') {
        try { return await fromPixels(M.decodeTIFF(u), o); } catch (e) { const j = M.extractJpeg(u, 4000); if (j) return viaImg(j, 'image/jpeg', o); throw err('fmt', {kind: 'tiff'}); }
      }
      if (s.kind === 'heic' || s.kind === 'heif' || s.kind === 'jxl') {
        const V = await vendor(s.kind);
        if (V && V.decode) { try { return await fromPixels(await V.decode(u), o); } catch (e) { /* raw below */ } }
        if (s.kind !== 'jxl' && u.length <= RAW_IMG) return null;                  // Gemini reads HEIC / HEIF itself
      }
      throw err('fmt', {kind: s.kind});
    };
    let j;   // 7.0.3: a slow or failed decode says "cannot open here", never "no match"
    try { j = await timeout(work(), 15000, 'nodecode'); } catch (e) { throw e && e.code ? e : err('nodecode'); }
    if (j) {
      out.jpeg = j;
      out.preview = 'data:image/jpeg;base64,' + j.b64;
      if (j.bytes > 1.5e6) { try { const small = await M.image(Uint8Array.from(G.atob(j.b64), (c) => c.charCodeAt(0)), {maxEdge: 512, quality: 0.7}); out.preview = small.preview; } catch (e) { /* keep */ } }
      if (['gif', 'png', 'webp', 'avif'].includes(s.kind)) { const m = await middleFrame(u, s.mime, o); if (m) out.extra = [m]; }
      out.codes = await codes(j.b64);
    } else {
      out.raw = {b64: M.b64(u), mime: s.kind === 'heif' ? 'image/heif' : 'image/heic'};
      out.preview = '';
    }
    return out;
  };
  // a clip: about six frames (768 px) and the first 60 s of sound as a WAV; undecodable and small -> raw for Gemini
  M.video = async function (file, o) {
    o = Object.assign({frames: 6, edge: 768, maxAudioSec: 60}, o || {});
    const size = file ? file.size || 0 : 0;
    if (!size) throw err('bad_file');
    if (size > LIMIT_VID) throw err('too_big', {limit: LIMIT_VID});
    const head = await bytesOf(file.slice ? file.slice(0, 64) : file);
    const s = M.sniff(head);
    if (s.kind !== 'video' && s.kind !== 'unknown' && s.kind !== 'audio') {
      if (M.TIER[s.kind]) { const im = await M.image(file); return {frames: im.jpeg ? [im.jpeg.b64] : [], raw: im.raw, secs: 0, still: true, preview: im.preview}; }
    }
    if (s.kind === 'audio') { const a = await M.audio(file); return {frames: [], wav: a.wav, raw: a.raw, secs: a.secs}; }
    const out = {frames: [], secs: 0};
    try { Object.assign(out, await frames(file, o)); } catch (e) { /* undecodable here */ }
    if (size <= DECODE_AUD) { try { const a = await M.audio(file, {maxSec: o.maxAudioSec}); out.wav = a.wav; } catch (e) { /* no sound track */ } }
    if (!out.frames.length) {
      if (size > RAW_VID) throw err('fmt', {kind: 'video'});
      out.raw = {b64: M.b64(await bytesOf(file)), mime: s.mime === 'application/octet-stream' ? 'video/mp4' : s.mime};
    }
    return out;
  };
  async function frames(file, o) {
    if (!G.document || !G.URL || !G.URL.createObjectURL) throw err('fmt');
    const v = G.document.createElement('video');
    v.muted = true; v.preload = 'auto'; v.playsInline = true;
    const url = G.URL.createObjectURL(file);
    try {
      v.src = url;
      await timeout(new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(err('fmt')); }), 15000);
      const d = Number.isFinite(v.duration) ? v.duration : 0;
      const out = [];
      for (let i = 0; i < o.frames; i++) {
        const t = d ? d * (i + 0.5) / o.frames : 0;
        await timeout(new Promise((res) => { v.onseeked = res; v.currentTime = t; if (!d) res(); }), 8000).catch(() => null);
        const f = await draw(v, v.videoWidth || 640, v.videoHeight || 360, {maxEdge: o.edge, quality: 0.8});
        out.push(f.b64);
        if (!d) break;
      }
      return {frames: out, secs: d, preview: out[0] ? 'data:image/jpeg;base64,' + out[0] : ''};
    } finally {
      try { G.URL.revokeObjectURL(url); } catch (e) { /* */ }
      // 11.12.0: the <video> lets go of its decoder now, not at some later garbage collection (Android TV sticks have
      // one or two hardware decoders: a held one could make the next film fail to start)
      try { v.onloadeddata = v.onerror = v.onseeked = null; v.removeAttribute('src'); v.load(); } catch (e) { /* */ }
    }
  }
  M.audio = async function (file, o) {
    o = Object.assign({maxSec: 60}, o || {});
    const size = file ? file.size || file.length || 0 : 0;
    if (!size) throw err('bad_file');
    if (size > LIMIT_AUD) throw err('too_big', {limit: LIMIT_AUD});
    const u = await bytesOf(file);
    const AC = G.OfflineAudioContext || G.webkitOfflineAudioContext || G.AudioContext || G.webkitAudioContext;
    let ctx = null;
    try {
      if (!AC) throw err('fmt');
      ctx = AC === G.OfflineAudioContext || AC === G.webkitOfflineAudioContext ? new AC(1, 16000, 16000) : new AC();
      const src = u.length > DECODE_AUD ? u.subarray(0, DECODE_AUD) : u;   // never the whole long track in PCM
      const buf = await timeout(new Promise((res, rej) => { const p = ctx.decodeAudioData(src.slice().buffer, res, rej); if (p && p.then) p.then(res, rej); }), 15000);
      const ch = [];
      const cut = Math.min(buf.length, Math.floor(o.maxSec * buf.sampleRate));
      for (let c = 0; c < buf.numberOfChannels; c++) ch.push(buf.getChannelData(c).subarray(0, cut));
      const x = M.resample(M.mixDown(ch), buf.sampleRate, 16000);
      return {wav: M.b64(M.wav(x, 16000)), secs: Math.round(cut / buf.sampleRate)};
    } catch (e) {
      if (u.length > RAW_AUD) throw err('fmt', {kind: 'audio'});
      const s = M.sniff(u);
      return {raw: {b64: M.b64(u), mime: s.kind === 'audio' ? s.mime : 'audio/mpeg'}, secs: 0};
    } finally {
      // 11.12.0: closed after a failed or timed-out decode too (a live AudioContext stayed open for the page's life;
      // old Chromium allows only a handful at once, and the player's sound needs one)
      try { if (ctx && ctx.close) { const p = ctx.close(); if (p && p.catch) p.catch(() => {}); } } catch (e) { /* */ }
    }
  };
  return M;
});
