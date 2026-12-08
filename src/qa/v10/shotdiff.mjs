// BN Stream V10 - pixel diff between two capture folders (shots.mjs / shotcache.mjs layout: <vp>/<name>[.lang].png).
// No dependencies: PNG decode / encode with node:zlib (8-bit, non-interlaced: what Playwright writes).
//
//   node src/qa/v10/shotdiff.mjs --a design/v10/baseline --b design/v10/shotcache --out design/v10/shotdiff
//        [--threshold 24] [--fail 0.5] [--only 360x800,1366x768] [--all]
//
// A pixel differs when one channel (R, G, B or A) moves by more than --threshold (0-255). Per pair: changed pixels, % of
// the compared area, size change. Writes <out>/index.html (side by side: A | B | diff, changed pairs first, sorted by %),
// <out>/diff/<vp>/<name>.png (changed pixels red on a dimmed copy of B) and <out>/diff.json.
// --all also writes diff images for identical pairs. Exit 1 when a pair differs by more than --fail % (when given), or
// when a PNG cannot be read; otherwise 0.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {pathToFileURL} from 'node:url';

// ------------------------------------------------------------------ PNG
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (buf) => { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };

export function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let pos = 8, w = 0, h = 0, bd = 0, ct = 0, il = 0, pal = null, trns = null;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString('latin1', pos + 4, pos + 8), data = buf.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bd = data[8]; ct = data[9]; il = data[12]; }
    else if (type === 'PLTE') pal = data;
    else if (type === 'tRNS') trns = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
  }
  const ch = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[ct];
  if (bd !== 8 || il !== 0 || !ch) throw new Error(`unsupported PNG (bit depth ${bd}, colour type ${ct}, interlace ${il})`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * ch, out = Buffer.alloc(w * h * 4);
  let prev = Buffer.alloc(stride), p = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[p++], line = Buffer.from(raw.subarray(p, p + stride));
    p += stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? line[i - ch] : 0, b = prev[i], c = i >= ch ? prev[i - ch] : 0;
      let v = line[i];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      line[i] = v & 255;
    }
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4, s = x * ch;
      if (ct === 6) { out[o] = line[s]; out[o + 1] = line[s + 1]; out[o + 2] = line[s + 2]; out[o + 3] = line[s + 3]; }
      else if (ct === 2) { out[o] = line[s]; out[o + 1] = line[s + 1]; out[o + 2] = line[s + 2]; out[o + 3] = 255; }
      else if (ct === 0) { out[o] = out[o + 1] = out[o + 2] = line[s]; out[o + 3] = 255; }
      else if (ct === 4) { out[o] = out[o + 1] = out[o + 2] = line[s]; out[o + 3] = line[s + 1]; }
      else { const k = line[s]; out[o] = pal[k * 3]; out[o + 1] = pal[k * 3 + 1]; out[o + 2] = pal[k * 3 + 2]; out[o + 3] = trns && k < trns.length ? trns[k] : 255; }
    }
    prev = line;
  }
  return {w, h, data: out};
}

export function encodePng(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  const chunk = (type, data) => {
    const b = Buffer.alloc(12 + data.length);
    b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length);
    return b;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, {level: 6})), chunk('IEND', Buffer.alloc(0))]);
}

// compare two decoded images over the shared area; returns counts + a diff image (red = changed, rest = dimmed B)
export function diffImages(A, B, threshold = 24, wantImage = true) {
  const w = Math.min(A.w, B.w), h = Math.min(A.h, B.h);
  const img = wantImage ? Buffer.alloc(B.w * B.h * 4) : null;
  let n = 0;
  for (let y = 0; y < B.h; y++) for (let x = 0; x < B.w; x++) {
    const ob = (y * B.w + x) * 4;
    let changed = true;
    if (x < w && y < h) {
      const oa = (y * A.w + x) * 4;
      changed = Math.abs(A.data[oa] - B.data[ob]) > threshold || Math.abs(A.data[oa + 1] - B.data[ob + 1]) > threshold ||
        Math.abs(A.data[oa + 2] - B.data[ob + 2]) > threshold || Math.abs(A.data[oa + 3] - B.data[ob + 3]) > threshold;
      if (changed) n++;
    }
    if (img) {
      if (changed) { img[ob] = 255; img[ob + 1] = 0; img[ob + 2] = 40; img[ob + 3] = 255; }
      else { const g = Math.round((B.data[ob] * 0.3 + B.data[ob + 1] * 0.59 + B.data[ob + 2] * 0.11) * 0.35 + 150); img[ob] = img[ob + 1] = img[ob + 2] = g; img[ob + 3] = 255; }
    }
  }
  const area = Math.max(A.w * A.h, B.w * B.h);
  const sizeChanged = A.w !== B.w || A.h !== B.h;
  // pixels outside the shared area count as changed
  const outside = area - w * h;
  return {changed: n + outside, pct: area ? +(((n + outside) / area) * 100).toFixed(3) : 0, sizeChanged, a: A.w + 'x' + A.h, b: B.w + 'x' + B.h, img};
}

// ------------------------------------------------------------------ CLI
const isMain = !!process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const args = {};
  for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i];
    if (!a.startsWith('--')) continue;
    const k = a.slice(2), n = process.argv[i + 1];
    if (n === undefined || n.startsWith('--')) args[k] = true; else { args[k] = n; i++; }
  }
  if (!args.a || !args.b) { console.error('usage: node shotdiff.mjs --a <dir> --b <dir> [--out dir] [--threshold 24] [--fail pct]'); process.exit(2); }
  const A = path.resolve(String(args.a)), B = path.resolve(String(args.b)), OUT = path.resolve(String(args.out || 'design/v10/shotdiff'));
  const TH = Number(args.threshold || 24), ONLY = args.only ? String(args.only).split(',') : null;
  const t0 = Date.now();
  const list = (root) => {
    const o = new Set();
    const go = (d) => { for (const e of fs.readdirSync(d, {withFileTypes: true})) { const p = path.join(d, e.name); if (e.isDirectory()) { if (!/^(diff|_)/.test(e.name)) go(p); } else if (/\.png$/i.test(e.name) && !e.name.startsWith('_')) o.add(path.relative(root, p).replace(/\\/g, '/')); } };
    go(root);
    return o;
  };
  const la = list(A), lb = list(B);
  const keep = (r) => !ONLY || ONLY.includes(r.split('/')[0]);
  const both = [...la].filter((r) => lb.has(r) && keep(r)).sort();
  const onlyA = [...la].filter((r) => !lb.has(r) && keep(r)).sort(), onlyB = [...lb].filter((r) => !la.has(r) && keep(r)).sort();
  const rows = [];
  let bad = 0;
  fs.mkdirSync(path.join(OUT, 'diff'), {recursive: true});
  for (const r of both) {
    const fa = path.join(A, r), fb = path.join(B, r);
    const ba = fs.readFileSync(fa), bb = fs.readFileSync(fb);
    if (ba.equals(bb)) { rows.push({r, changed: 0, pct: 0, same: true}); continue; }
    try {
      const d = diffImages(decodePng(ba), decodePng(bb), TH, true);
      const row = {r, changed: d.changed, pct: d.pct, sizeChanged: d.sizeChanged, a: d.a, b: d.b};
      if (d.changed || args.all) {
        const fd = path.join(OUT, 'diff', r);
        fs.mkdirSync(path.dirname(fd), {recursive: true});
        const [bw, bh] = d.b.split('x').map(Number);
        fs.writeFileSync(fd, encodePng(bw, bh, d.img));
        row.diff = 'diff/' + r;
      }
      rows.push(row);
    } catch (e) { rows.push({r, error: String(e.message || e)}); bad++; }
  }
  rows.sort((x, y) => (y.error ? 1e9 : y.pct) - (x.error ? 1e9 : x.pct) || x.r.localeCompare(y.r));
  const failOver = args.fail !== undefined ? Number(args.fail) : null;
  const over = failOver === null ? [] : rows.filter((x) => x.pct > failOver);
  const changed = rows.filter((x) => x.changed > 0 || x.error);
  const relp = (f) => path.relative(OUT, f).replace(/\\/g, '/').split('/').map(encodeURIComponent).join('/');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  const html = `<!doctype html><meta charset="utf-8"><title>shotdiff ${esc(path.basename(A))} vs ${esc(path.basename(B))}</title>
<style>body{font:14px system-ui,sans-serif;margin:16px;background:#111;color:#ddd}a{color:#8cf}table{border-collapse:collapse;width:100%}
td,th{border-bottom:1px solid #333;padding:6px;vertical-align:top;text-align:left}.imgs{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px}
.imgs img{width:100%;background:#222;border:1px solid #333}.imgs div{font-size:12px;color:#999}.hi{color:#f77;font-weight:600}</style>
<h1>Screenshot diff</h1>
<p>A = <code>${esc(A)}</code><br>B = <code>${esc(B)}</code><br>threshold ${TH}/255 per channel; ${both.length} pairs, ${changed.length} differ, ${both.length - changed.length} identical;
only in A: ${onlyA.length}, only in B: ${onlyB.length}. Made ${new Date().toISOString()}.</p>
<table><tr><th>shot</th><th>changed</th><th>A | B | diff (red = changed)</th></tr>
${changed.map((x) => `<tr><td>${esc(x.r)}${x.sizeChanged ? `<br><span class="hi">size ${esc(x.a)} -> ${esc(x.b)}</span>` : ''}</td>
<td class="${failOver !== null && x.pct > failOver ? 'hi' : ''}">${x.error ? 'ERROR ' + esc(x.error) : x.pct + ' %<br>' + x.changed + ' px'}</td>
<td><div class="imgs"><div><a href="${relp(path.join(A, x.r))}"><img loading="lazy" src="${relp(path.join(A, x.r))}"></a>A</div>
<div><a href="${relp(path.join(B, x.r))}"><img loading="lazy" src="${relp(path.join(B, x.r))}"></a>B</div>
<div>${x.diff ? `<a href="${x.diff}"><img loading="lazy" src="${x.diff}"></a>diff` : ''}</div></div></td></tr>`).join('\n')}
</table>
${onlyA.length ? `<h2>Only in A (${onlyA.length})</h2><p>${onlyA.map(esc).join(', ')}</p>` : ''}
${onlyB.length ? `<h2>Only in B (${onlyB.length})</h2><p>${onlyB.map(esc).join(', ')}</p>` : ''}
<details><summary>Identical (${both.length - changed.length})</summary><p>${rows.filter((x) => !x.changed && !x.error).map((x) => esc(x.r)).join(', ')}</p></details>`;
  fs.writeFileSync(path.join(OUT, 'index.html'), html);
  fs.writeFileSync(path.join(OUT, 'diff.json'), JSON.stringify({a: A, b: B, threshold: TH, pairs: both.length, differ: changed.length, onlyA, onlyB, rows}, null, 1));
  console.log(`shotdiff: ${both.length} pairs, ${changed.length} differ (worst ${changed[0] ? changed[0].r + ' ' + changed[0].pct + ' %' : '-'}), only A ${onlyA.length}, only B ${onlyB.length}, ${Math.round((Date.now() - t0) / 100) / 10} s -> ${path.join(OUT, 'index.html')}`);
  process.exit(bad || over.length ? 1 : 0);
}
