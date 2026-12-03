'use strict';
// node src/qa/web/t_imgnorm.js - V7.1 (4ז): web/imgnorm.js (TNImg) pure parts: the byte sniffer for every type of
// design_aisearch §4 (with truncated and empty files), the in-house PNM / TGA / QOI / TIFF decoders against known pixels,
// the embedded-JPEG finder for camera RAW / PSD, WAV building, and the error order of image(). Fixtures are synthetic,
// made here (no film stills). Canvas decoding is checked in the browser, not in node.
const path = require('path');
const assert = require('assert');
const M = require(path.join(__dirname, '..', '..', '..', 'web', 'imgnorm.js'));
let n = 0;
const ok = (name) => { n++; console.log('ok', n, name); };
const B = (...parts) => Uint8Array.from([].concat(...parts.map((p) => (typeof p === 'string' ? Array.from(p, (c) => c.charCodeAt(0)) : Array.from(p)))));
const pad = (u, len) => { const o = new Uint8Array(len); o.set(u); return o; };
const ftyp = (major, compat) => { const brands = [major, '\0\0\0\0'].concat(compat || []); const len = 8 + brands.length * 4; return pad(B([0, 0, 0, len], 'ftyp', brands.join('')), 64); };
// the 2x2 test picture: red, green / blue, white (+ alpha 128 on the white one where the format has alpha)
const PX = [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [255, 255, 255, 255]];
const rgba = (img) => Array.from({length: img.w * img.h}, (_, i) => Array.from(img.data.slice(i * 4, i * 4 + 4)));

(async () => {
  // ---- sniff
  const S = [
    [B([0xFF, 0xD8, 0xFF, 0xE0], 'JFIF'), 'jpeg'], [B([0x89], 'PNG\r\n\x1a\n'), 'png'], [B('GIF89a', [1, 0, 1, 0]), 'gif'],
    [B('RIFF', [0, 0, 0, 0], 'WEBPVP8 '), 'webp'], [ftyp('avif', ['mif1', 'miaf']), 'avif'], [ftyp('heic', ['mif1', 'heic']), 'heic'],
    [ftyp('mif1', ['mif1']), 'heif'], [ftyp('crx ', ['crx ']), 'raw'], [ftyp('isom', ['isom', 'mp41']), 'video'], [ftyp('M4A ', ['M4A ']), 'audio'],
    [ftyp('qt  ', []), 'video'], [pad(B('BM', [0x3A, 0, 0, 0]), 40), 'bmp'], [B([0, 0, 1, 0, 1, 0, 16, 16]), 'ico'], [B([0, 0, 2, 0, 1, 0, 16, 16]), 'cur'],
    [B('II', [42, 0, 8, 0, 0, 0]), 'tiff'], [B('MM', [0, 42, 0, 0, 0, 8]), 'tiff'], [B('II', [42, 0, 16, 0, 0, 0], 'CR', [2, 0]), 'raw'],
    [B('IIRO', [8, 0, 0, 0]), 'raw'], [B('IIU', [0, 8, 0, 0, 0]), 'raw'], [B('FUJIFILMCCD-RAW 0201'), 'raw'],
    [B([0xFF, 0x0A, 0xFA, 0x7F]), 'jxl'], [B([0, 0, 0, 0x0C], 'JXL ', [0x0D, 0x0A, 0x87, 0x0A]), 'jxl'], [B([0, 0, 0, 0x0C], 'jP  ', [0x0D, 0x0A, 0x87, 0x0A]), 'jp2'],
    [B([0xFF, 0x4F, 0xFF, 0x51]), 'jp2'], [B('8BPS', [0, 1]), 'psd'], [B('P6\n2 2\n255\n'), 'pnm'], [B('P1 1 1 0'), 'pnm'], [B('P7\nWIDTH 1\n'), 'pnm'],
    [B('qoif', [0, 0, 0, 1]), 'qoi'], [B([0x76, 0x2F, 0x31, 0x01]), 'exr'], [B('#?RADIANCE\n'), 'hdr'], [B('DDS ', [124]), 'dds'], [B('%PDF-1.7'), 'pdf'],
    [B('%!PS-Adobe-3.0 EPSF'), 'eps'], [B([0x1A, 0x45, 0xDF, 0xA3]), 'video'], [B('FLV', [1]), 'video'], [B('OggS', [0]), 'audio'], [B('ID3', [4, 0]), 'audio'],
    [B('fLaC'), 'audio'], [B('RIFF', [0, 0, 0, 0], 'WAVEfmt '), 'audio'], [B('RIFF', [0, 0, 0, 0], 'AVI LIST'), 'video'],
    [B('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'svg'], [B('﻿  <svg viewBox="0 0 1 1"/>'.replace('﻿', '')), 'svg'],
    [pad(B([0x0A, 5, 1, 8]), 200), 'pcx'], [B('hello world, not a picture'), 'unknown'], [B([]), 'unknown'], [B([0xFF, 0xD8]), 'unknown'], [B('<html><body>'), 'unknown'],
  ];
  for (const [u, kind] of S) assert.strictEqual(M.sniff(u).kind, kind, kind + ' ' + Array.from(u.slice(0, 8)));
  assert.strictEqual(M.sniff(B([0xFF, 0xD8, 0xFF])).kind, 'unknown', 'truncated below 4 bytes');
  assert.strictEqual(M.sniff(ftyp('heic')).mime, 'image/heic');
  ok('sniff: ' + S.length + ' byte signatures incl. truncated / empty / unknown');

  // ---- tiers: every §4 type has one, and D types are the ones with a message
  for (const k of ['jpeg', 'png', 'gif', 'webp', 'avif', 'bmp', 'ico', 'svg']) assert.strictEqual(M.TIER[k], 'A');
  for (const k of ['tiff', 'heic', 'heif', 'jxl']) assert.strictEqual(M.TIER[k], 'B');
  for (const k of ['pnm', 'tga', 'qoi', 'raw', 'psd']) assert.strictEqual(M.TIER[k], 'C');
  for (const k of ['exr', 'hdr', 'dds', 'pcx', 'pdf', 'unknown']) assert.strictEqual(M.TIER[k], 'D');
  ok('tiers A-D');

  // ---- PNM: P1 P2 P3 P4 P5 P6 P7, comments, 16-bit
  const want3 = PX.map((p) => p.slice(0, 3).concat(255));
  assert.deepStrictEqual(rgba(M.decodePNM(B('P3\n# c\n2 2\n255\n255 0 0  0 255 0\n0 0 255 255 255 255\n'))), want3);
  assert.deepStrictEqual(rgba(M.decodePNM(B('P6\n2 2\n255\n', [255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255]))), want3);
  assert.deepStrictEqual(rgba(M.decodePNM(B('P6 2 2 65535\n', [255, 255, 0, 0, 0, 0, 0, 0, 255, 255, 0, 0, 0, 0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255]))), want3);
  assert.deepStrictEqual(rgba(M.decodePNM(B('P5\n2 1\n255\n', [0, 200]))), [[0, 0, 0, 255], [200, 200, 200, 255]]);
  assert.deepStrictEqual(rgba(M.decodePNM(B('P2\n2 1\n15\n0 15\n'))), [[0, 0, 0, 255], [255, 255, 255, 255]]);
  assert.deepStrictEqual(rgba(M.decodePNM(B('P1\n2 1\n1 0\n'))), [[0, 0, 0, 255], [255, 255, 255, 255]]);
  assert.deepStrictEqual(rgba(M.decodePNM(B('P4\n3 1\n', [0b10100000]))), [[0, 0, 0, 255], [255, 255, 255, 255], [0, 0, 0, 255]]);
  assert.deepStrictEqual(rgba(M.decodePNM(B('P7\nWIDTH 1\nHEIGHT 1\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n', [1, 2, 3, 4]))), [[1, 2, 3, 4]]);
  assert.throws(() => M.decodePNM(B('P6\n2 2\n255\n', [1, 2])), (e) => e.code === 'bad_file');
  ok('PNM P1-P7 (comments, 16-bit, truncated -> bad_file)');

  // ---- TGA: uncompressed bottom-up, RLE top-down, gray, 32-bit
  const tgaHead = (type, bpp, desc, w, h) => B([0, 0, type, 0, 0, 0, 0, 0, 0, 0, 0, 0, w, 0, h, 0, bpp, desc]);
  // bottom-up rows: first the bottom row (blue, white), then the top (red, green); BGR order
  const t2 = B(tgaHead(2, 24, 0, 2, 2), [255, 0, 0, 255, 255, 255, 0, 0, 255, 0, 255, 0]);
  assert.strictEqual(M.sniff(t2).kind, 'tga');
  assert.deepStrictEqual(rgba(M.decodeTGA(t2)), want3);
  const t10 = B(tgaHead(10, 32, 0x28, 2, 2), [0x81, 0, 0, 255, 255], [0x01, 255, 0, 0, 255, 255, 255, 255, 128]);
  assert.deepStrictEqual(rgba(M.decodeTGA(t10)), [[255, 0, 0, 255], [255, 0, 0, 255], [0, 0, 255, 255], [255, 255, 255, 128]]);
  assert.deepStrictEqual(rgba(M.decodeTGA(B(tgaHead(3, 8, 0x20, 2, 1), [10, 20]))), [[10, 10, 10, 255], [20, 20, 20, 255]]);
  assert.throws(() => M.decodeTGA(B(tgaHead(10, 24, 0, 4, 4), [0x81, 1, 2, 3])), (e) => e.code === 'bad_file');
  ok('TGA: raw bottom-up, RLE 32-bit top-down, gray, truncated RLE');

  // ---- QOI: encoded here (RGBA / RGB / run / index / diff ops)
  const qoi = (w, h, ops) => B('qoif', [0, 0, 0, w, 0, 0, 0, h, 4, 0], ops, [0, 0, 0, 0, 0, 0, 0, 1]);
  const q = qoi(2, 2, [0xFE, 255, 0, 0, 0xFE, 0, 255, 0, 0xFF, 0, 0, 255, 255, 0xFE, 255, 255, 255]);
  assert.strictEqual(M.sniff(q).kind, 'qoi');
  assert.deepStrictEqual(rgba(M.decodeQOI(q)), PX);
  // red, then a run of 2 (=3 red), then index of red (hash), then diff +1 on red channel wraps to 0
  const q2 = rgba(M.decodeQOI(qoi(5, 1, [0xFE, 255, 0, 0, 0xC1, (((255 * 3 + 255 * 11) % 64) & 63), 0x40 | (3 << 4) | (2 << 2) | 2])));
  assert.deepStrictEqual(q2, [[255, 0, 0, 255], [255, 0, 0, 255], [255, 0, 0, 255], [255, 0, 0, 255], [0, 0, 0, 255]]);
  ok('QOI: RGB / RGBA / run / index / diff');

  // ---- TIFF: uncompressed RGB, PackBits gray, LZW (encoded here) + horizontal predictor
  function tiff(w, h, spp, comp, data, photo, pred) {
    const tags = [[256, 3, 1, w], [257, 3, 1, h], [258, 3, 1, 8], [259, 3, 1, comp], [262, 3, 1, photo == null ? (spp >= 3 ? 2 : 1) : photo],
      [273, 4, 1, 0], [277, 3, 1, spp], [279, 4, 1, data.length], [284, 3, 1, 1]].concat(pred ? [[317, 3, 1, pred]] : []);
    const ifd = 8, dataOff = ifd + 2 + tags.length * 12 + 4;
    const u = new Uint8Array(dataOff + data.length), d = new DataView(u.buffer);
    u.set(B('II', [42, 0])); d.setUint32(4, ifd, true); d.setUint16(ifd, tags.length, true);
    tags.forEach((t, i) => { const e = ifd + 2 + i * 12; d.setUint16(e, t[0], true); d.setUint16(e + 2, t[1], true); d.setUint32(e + 4, t[2], true);
      if (t[1] === 3) d.setUint16(e + 8, t[0] === 273 ? dataOff : t[3], true); else d.setUint32(e + 8, t[0] === 273 ? dataOff : t[3], true); });
    u.set(data, dataOff);
    return u;
  }
  const rgbData = [255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255];
  assert.deepStrictEqual(rgba(M.decodeTIFF(tiff(2, 2, 3, 1, rgbData))), want3);
  // PackBits: a literal run of 2 then a repeat of 2
  assert.deepStrictEqual(rgba(M.decodeTIFF(tiff(2, 2, 1, 32773, [1, 0, 50, 0xFF, 200]))), [[0, 0, 0, 255], [50, 50, 50, 255], [200, 200, 200, 255], [200, 200, 200, 255]]);
  assert.deepStrictEqual(rgba(M.decodeTIFF(tiff(2, 1, 1, 1, [0, 255], 0))), [[255, 255, 255, 255], [0, 0, 0, 255]], 'WhiteIsZero');
  function lzwEnc(bytes) {                      // TIFF LZW (MSB first, early change)
    const out = []; let acc = 0, nb = 0, bits = 9;
    const put = (c) => { acc = (acc << bits) | c; nb += bits; while (nb >= 8) { out.push((acc >> (nb - 8)) & 255); nb -= 8; } acc &= (1 << nb) - 1; };
    let dict = new Map(); const reset = () => { dict = new Map(); for (let i = 0; i < 256; i++) dict.set(String(i), i); bits = 9; };
    reset(); put(256);
    let w = '', next = 258;
    for (const b of bytes) {
      const wc = w ? w + ',' + b : String(b);
      if (dict.has(wc)) { w = wc; continue; }
      put(dict.get(w)); dict.set(wc, next++);
      if (next + 1 >= (1 << bits) && bits < 12) bits++;
      w = String(b);
    }
    if (w) put(dict.get(w));
    put(257); if (nb) out.push((acc << (8 - nb)) & 255);
    return out;
  }
  const delta = [255, 0, 0, 1, 255, 0, 0, 0, 255, 255, 255, 0];          // predictor 2: each pixel minus its left neighbour
  assert.deepStrictEqual(rgba(M.decodeTIFF(tiff(2, 2, 3, 5, lzwEnc(delta), 2, 2))), [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [255, 255, 255, 255]]);
  const long = Array.from({length: 3000}, (_, i) => (i * 7) % 13);
  assert.deepStrictEqual(Array.from(M._lzw(Uint8Array.from(lzwEnc(long)))), long, 'LZW with code-width growth');
  assert.throws(() => M.decodeTIFF(tiff(2, 2, 3, 7, rgbData)), (e) => e.code === 'fmt' && e.kind === 'tiff');
  ok('TIFF: none / PackBits / LZW + predictor, WhiteIsZero, JPEG-compressed -> fmt');

  // ---- embedded JPEG (RAW / PSD): the largest SOI..EOI
  const jpg = (fill) => B([0xFF, 0xD8, 0xFF, 0xE0, 0, 4, 0, 0, 0xFF, 0xDA, 0, 4, 0, 0], new Array(fill).fill(0x11), [0xFF, 0xD9]);
  const small = jpg(10), big = jpg(500);
  const raw = B('II', [42, 0, 8, 0, 0, 0], 'CR', [2, 0], new Array(100).fill(0), small, new Array(50).fill(7), big, new Array(20).fill(3));
  assert.strictEqual(M.sniff(raw).kind, 'raw');
  const got = M.extractJpeg(raw, 100);
  assert.strictEqual(got.length, big.length); assert.deepStrictEqual(Array.from(got.slice(-2)), [0xFF, 0xD9]);
  assert.strictEqual(M.extractJpeg(raw, 5000), null);
  assert.strictEqual(M.extractJpeg(B('8BPS', [0, 1], new Array(30).fill(0)), 10), null);
  ok('embedded JPEG: the largest preview, too small -> none');

  // ---- WAV, resample, mix
  const w = M.wav(Float32Array.from([0, 1, -1, 0.5]), 16000);
  const d = new DataView(w.buffer);
  assert.strictEqual(String.fromCharCode(...w.slice(0, 4)), 'RIFF'); assert.strictEqual(d.getUint32(24, true), 16000);
  assert.strictEqual(d.getUint16(22, true), 1); assert.strictEqual(d.getUint32(40, true), 8);
  assert.deepStrictEqual([d.getInt16(44, true), d.getInt16(46, true), d.getInt16(48, true)], [0, 32767, -32768]);
  assert.strictEqual(M.sniff(w).kind, 'audio');
  assert.strictEqual(M.resample(new Float32Array(48000), 48000, 16000).length, 16000);
  assert.strictEqual(M.resample(new Float32Array(8000), 8000, 16000).length, 16000);
  assert.deepStrictEqual(Array.from(M.mixDown([Float32Array.from([1, 0]), Float32Array.from([0, 1])])), [0.5, 0.5]);
  assert.strictEqual(M.b64(B('abc')), 'YWJj');
  ok('WAV 16 kHz mono, resample 48k / 8k, stereo mix, base64');

  // ---- image(): the error order (empty -> bad_file, size -> too_big, tier D -> fmt naming the type)
  const code = async (p) => { try { await p; return 'ok'; } catch (e) { return e.code + (e.kind ? ':' + e.kind : ''); } };
  assert.strictEqual(await code(M.image(new Uint8Array(0))), 'bad_file');
  assert.strictEqual(await code(M.image({size: 60e6})), 'too_big');
  assert.strictEqual(await code(M.image(B([0x76, 0x2F, 0x31, 0x01, 0, 0]))), 'fmt:exr');
  assert.strictEqual(await code(M.image(B('%PDF-1.4 xx'))), 'fmt:pdf');
  assert.strictEqual(await code(M.image(B('hello, this is text'))), 'fmt:unknown');
  assert.strictEqual(await code(M.audio(new Uint8Array(0))), 'bad_file');
  assert.strictEqual(await code(M.video({size: 0})), 'bad_file');
  assert.strictEqual(await code(M.video({size: 300e6})), 'too_big');
  ok('image / audio / video: empty, too big, unsupported -> clear codes, never a crash');
  console.log('all ' + n + ' passed');
})().catch((e) => { console.error('FAIL', e && e.stack || e); process.exit(1); });
