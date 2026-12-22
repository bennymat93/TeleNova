// TeleNova phone remote: a small QR code encoder (byte mode, error correction L or M, versions 1-20), no network.
// Used by the TV's Settings > Phone remote screen (pairing QR) and by the controller page. ES2019.
// API: TNQR.matrix(text, {ecl:'M', mask:-1}) -> {size, mask, version, dark(x, y)}; TNQR.svg(text, opts) -> '<svg ...>'
(function (root) {
  'use strict';
  // index = version (1..20); value -1 at 0
  var ECC_PER_BLOCK = {
    L: [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28],
    M: [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26]
  };
  var NUM_BLOCKS = {
    L: [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8],
    M: [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16]
  };
  var FORMAT_ECL = {L: 1, M: 0};
  var MAX_VER = 20;

  function utf8(s) {
    var out = [], i, c;
    s = String(s);
    for (i = 0; i < s.length; i++) {
      c = s.charCodeAt(i);
      if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length) { c = 0x10000 + ((c - 0xD800) << 10) + (s.charCodeAt(++i) - 0xDC00); }
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 63));
      else if (c < 0x10000) out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      else out.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return out;
  }
  function rawModules(ver) {
    var r = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      var n = Math.floor(ver / 7) + 2;
      r -= (25 * n - 10) * n - 55;
      if (ver >= 7) r -= 36;
    }
    return r;
  }
  function dataCodewords(ver, ecl) { return Math.floor(rawModules(ver) / 8) - ECC_PER_BLOCK[ecl][ver] * NUM_BLOCKS[ecl][ver]; }
  function alignPos(ver) {
    if (ver === 1) return [];
    var n = Math.floor(ver / 7) + 2, step = Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2, res = [6], pos;
    for (pos = ver * 4 + 10; res.length < n; pos -= step) res.splice(1, 0, pos);
    return res;
  }
  function gmul(x, y) {
    var z = 0, i;
    for (i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; }
    return z & 255;
  }
  function rsDivisor(deg) {
    var res = [], i, j, rt = 1;
    for (i = 0; i < deg; i++) res.push(0);
    res[deg - 1] = 1;
    for (i = 0; i < deg; i++) {
      for (j = 0; j < res.length; j++) { res[j] = gmul(res[j], rt); if (j + 1 < res.length) res[j] ^= res[j + 1]; }
      rt = gmul(rt, 2);
    }
    return res;
  }
  function rsRemainder(data, div) {
    var res = div.map(function () { return 0; });
    data.forEach(function (b) {
      var f = b ^ res.shift();
      res.push(0);
      div.forEach(function (c, i) { res[i] ^= gmul(c, f); });
    });
    return res;
  }
  function encodeData(bytes, ver, ecl) {
    var bits = [], cap = dataCodewords(ver, ecl) * 8, i, out = [];
    function put(v, n) { for (var k = n - 1; k >= 0; k--) bits.push((v >>> k) & 1); }
    put(4, 4);
    put(bytes.length, ver <= 9 ? 8 : 16);
    bytes.forEach(function (b) { put(b, 8); });
    put(0, Math.min(4, cap - bits.length));
    put(0, (8 - bits.length % 8) % 8);
    for (i = 0; bits.length < cap; i++) put(i % 2 ? 0x11 : 0xEC, 8);
    for (i = 0; i < bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8).join(''), 2));
    return out;
  }
  function interleave(data, ver, ecl) {
    var nb = NUM_BLOCKS[ecl][ver], el = ECC_PER_BLOCK[ecl][ver], raw = Math.floor(rawModules(ver) / 8);
    var nShort = nb - raw % nb, shortLen = Math.floor(raw / nb), div = rsDivisor(el), blocks = [], k = 0, i, j, res = [];
    for (i = 0; i < nb; i++) {
      var dat = data.slice(k, k + shortLen - el + (i < nShort ? 0 : 1));
      k += dat.length;
      var ecc = rsRemainder(dat, div);
      if (i < nShort) dat.push(0);
      blocks.push(dat.concat(ecc));
    }
    for (i = 0; i < blocks[0].length; i++) {
      for (j = 0; j < blocks.length; j++) { if (i !== shortLen - el || j >= nShort) res.push(blocks[j][i]); }
    }
    return res;
  }
  function maskHit(m, x, y) {
    switch (m) {
      case 0: return (x + y) % 2 === 0;
      case 1: return y % 2 === 0;
      case 2: return x % 3 === 0;
      case 3: return (x + y) % 3 === 0;
      case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
      case 5: return x * y % 2 + x * y % 3 === 0;
      case 6: return (x * y % 2 + x * y % 3) % 2 === 0;
      default: return ((x + y) % 2 + x * y % 3) % 2 === 0;
    }
  }
  function build(codewords, ver, ecl, mask) {
    var size = ver * 4 + 17, mod = [], fn = [], x, y, i, j;
    for (y = 0; y < size; y++) { mod.push([]); fn.push([]); for (x = 0; x < size; x++) { mod[y].push(false); fn[y].push(false); } }
    function set(px, py, d) { mod[py][px] = d; fn[py][px] = true; }
    for (i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    [[3, 3], [size - 4, 3], [3, size - 4]].forEach(function (c) {
      for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
        var d = Math.max(Math.abs(dx), Math.abs(dy)), xx = c[0] + dx, yy = c[1] + dy;
        if (xx >= 0 && xx < size && yy >= 0 && yy < size) set(xx, yy, d !== 2 && d !== 4);
      }
    });
    var ap = alignPos(ver), n = ap.length;
    for (i = 0; i < n; i++) for (j = 0; j < n; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) continue;
      for (var ay = -2; ay <= 2; ay++) for (var ax = -2; ax <= 2; ax++) set(ap[i] + ax, ap[j] + ay, Math.max(Math.abs(ax), Math.abs(ay)) !== 1);
    }
    function drawFormat(m) {
      var data = (FORMAT_ECL[ecl] << 3) | m, rem = data, k, bits, b;
      for (k = 0; k < 10; k++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      bits = ((data << 10) | rem) ^ 0x5412;
      b = function (q) { return ((bits >>> q) & 1) !== 0; };
      for (k = 0; k <= 5; k++) set(8, k, b(k));
      set(8, 7, b(6)); set(8, 8, b(7)); set(7, 8, b(8));
      for (k = 9; k < 15; k++) set(14 - k, 8, b(k));
      for (k = 0; k < 8; k++) set(size - 1 - k, 8, b(k));
      for (k = 8; k < 15; k++) set(8, size - 15 + k, b(k));
      set(8, size - 8, true);
    }
    drawFormat(0);
    if (ver >= 7) {
      var rem = ver, k;
      for (k = 0; k < 12; k++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
      var vb = (ver << 12) | rem;
      for (k = 0; k < 18; k++) {
        var bit = ((vb >>> k) & 1) !== 0, a = size - 11 + k % 3, bb = Math.floor(k / 3);
        set(a, bb, bit); set(bb, a, bit);
      }
    }
    // the data, in the zig-zag order
    var idx = 0, right, vert;
    for (right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (vert = 0; vert < size; vert++) for (j = 0; j < 2; j++) {
        x = right - j;
        y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
        if (!fn[y][x] && idx < codewords.length * 8) { mod[y][x] = ((codewords[idx >>> 3] >>> (7 - (idx & 7))) & 1) !== 0; idx++; }
      }
    }
    function applyMask(m) { for (var yy = 0; yy < size; yy++) for (var xx = 0; xx < size; xx++) if (!fn[yy][xx] && maskHit(m, xx, yy)) mod[yy][xx] = !mod[yy][xx]; }
    if (mask < 0) {
      var best = 0, bestP = Infinity;
      for (var m = 0; m < 8; m++) {
        applyMask(m); drawFormat(m);
        var p = penalty(mod, size);
        if (p < bestP) { bestP = p; best = m; }
        applyMask(m);
      }
      mask = best;
    }
    applyMask(mask);
    drawFormat(mask);
    return {size: size, mask: mask, version: ver, modules: mod, dark: function (px, py) { return mod[py][px]; }};
  }
  function penalty(mod, size) {
    var p = 0, x, y, run, dark = 0;
    function lineAt(i, horiz) { var a = []; for (var k = 0; k < size; k++) a.push(horiz ? mod[i][k] : mod[k][i]); return a; }
    var pat1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0], pat2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    for (var h = 0; h < 2; h++) {
      for (y = 0; y < size; y++) {
        var line = lineAt(y, h === 0);
        run = 1;
        for (x = 1; x <= size; x++) {
          if (x < size && line[x] === line[x - 1]) run++;
          else { if (run >= 5) p += 3 + run - 5; run = 1; }
        }
        for (x = 0; x + 11 <= size; x++) {
          var m1 = true, m2 = true;
          for (var k = 0; k < 11; k++) { var v = line[x + k] ? 1 : 0; if (v !== pat1[k]) m1 = false; if (v !== pat2[k]) m2 = false; }
          if (m1) p += 40;
          if (m2) p += 40;
        }
      }
    }
    for (y = 0; y < size - 1; y++) for (x = 0; x < size - 1; x++) {
      var c = mod[y][x];
      if (c === mod[y][x + 1] && c === mod[y + 1][x] && c === mod[y + 1][x + 1]) p += 3;
    }
    for (y = 0; y < size; y++) for (x = 0; x < size; x++) if (mod[y][x]) dark++;
    var total = size * size;
    p += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
    return p;
  }
  function matrix(text, opts) {
    opts = opts || {};
    var ecl = opts.ecl === 'L' ? 'L' : 'M', bytes = utf8(text), ver;
    for (ver = 1; ver <= MAX_VER; ver++) {
      var need = 4 + (ver <= 9 ? 8 : 16) + bytes.length * 8;
      if (need <= dataCodewords(ver, ecl) * 8) break;
    }
    if (ver > MAX_VER) throw new Error('qr: text too long');
    var mask = typeof opts.mask === 'number' ? opts.mask : -1;
    return build(interleave(encodeData(bytes, ver, ecl), ver, ecl), ver, ecl, mask);
  }
  function svg(text, opts) {
    opts = opts || {};
    var q = matrix(text, opts), quiet = 4, n = q.size + quiet * 2, d = '', x, y;
    for (y = 0; y < q.size; y++) for (x = 0; x < q.size; x++) if (q.modules[y][x]) d += 'M' + (x + quiet) + ' ' + (y + quiet) + 'h1v1h-1z';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + n + ' ' + n + '" shape-rendering="crispEdges" role="img"' +
      (opts.label ? ' aria-label="' + String(opts.label).replace(/[<>&"]/g, '') + '"' : '') +
      '><rect width="' + n + '" height="' + n + '" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
  }
  var api = {matrix: matrix, svg: svg, utf8: utf8};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TNQR = api;
})(typeof self !== 'undefined' ? self : this);
