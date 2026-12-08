// TTF -> WOFF2 with Node's own Brotli (no install). A build tool, run by hand when the fonts change:
//   node src/tools/woff2_pack.mjs src/design/fonts/Rubik-Regular.ttf web/fonts/Rubik-Regular.woff2 [...more pairs]
// The glyf / loca tables are stored with the "null transform" (WOFF2 section 5.1, transform version 3): the file is
// larger than a fully transformed one, but it needs no glyph re-encoder and decodes to the same tables. DSIG is dropped
// (a signature cannot survive re-packing). Every other table is copied byte for byte.
import fs from 'node:fs';
import zlib from 'node:zlib';

const KNOWN = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp',
  'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ',
  'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop',
  'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill'];

function base128(n) {
  const out = [n & 0x7f];
  while ((n >>>= 7)) out.unshift((n & 0x7f) | 0x80);
  return Buffer.from(out);
}

export function pack(ttf) {
  const n = ttf.readUInt16BE(4);
  let tables = [];
  for (let i = 0; i < n; i++) {
    const o = 12 + 16 * i, tag = ttf.toString('latin1', o, o + 4), off = ttf.readUInt32BE(o + 8), len = ttf.readUInt32BE(o + 12);
    if (tag !== 'DSIG') tables.push({tag, data: ttf.subarray(off, off + len)});
  }
  tables.sort((a, b) => (a.tag < b.tag ? -1 : 1));
  const loca = tables.find((t) => t.tag === 'loca');
  if (loca) { tables = tables.filter((t) => t !== loca); tables.splice(tables.findIndex((t) => t.tag === 'glyf') + 1, 0, loca); }
  const dir = [];
  let sfnt = 12 + 16 * tables.length;
  for (const t of tables) {
    const k = KNOWN.indexOf(t.tag), flag = (k < 0 ? 63 : k) | (t.tag === 'glyf' || t.tag === 'loca' ? 0xc0 : 0);
    dir.push(Buffer.from([flag]));
    if (k < 0) dir.push(Buffer.from(t.tag, 'latin1'));
    dir.push(base128(t.data.length));
    sfnt += (t.data.length + 3) & ~3;
  }
  const body = zlib.brotliCompressSync(Buffer.concat(tables.map((t) => t.data)), {params: {
    [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_FONT, [zlib.constants.BROTLI_PARAM_LGWIN]: 24}});
  const d = Buffer.concat(dir), head = Buffer.alloc(48);
  const total = 48 + d.length + body.length, padded = (total + 3) & ~3;
  head.write('wOF2', 0, 'latin1');
  ttf.copy(head, 4, 0, 4);                    // flavor
  head.writeUInt32BE(padded, 8);
  head.writeUInt16BE(tables.length, 12);
  head.writeUInt32BE(sfnt, 16);
  head.writeUInt32BE(body.length, 20);
  const rev = tables.find((t) => t.tag === 'head');
  if (rev) rev.data.copy(head, 24, 4, 8);     // majorVersion.minorVersion = head.fontRevision
  return Buffer.concat([head, d, body, Buffer.alloc(padded - total)]);
}

const a = process.argv.slice(2);
for (let i = 0; i + 1 < a.length; i += 2) {
  const src = fs.readFileSync(a[i]), out = pack(src);
  fs.writeFileSync(a[i + 1], out);
  console.log(a[i + 1], src.length, '->', out.length);
}
