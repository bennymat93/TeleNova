'use strict';
// V10 FORMS: hostile archives, texts and links: every one must end fast, with little read.   node src/qa/v10/forms/t_hostile.js [one case]
const path = require('path'), {execFileSync} = require('child_process');
require(path.join(__dirname, '..', '..', '..', '..', 'web', 'tgforms.js'));
const F = globalThis.TNForms, cat = (...a) => Uint8Array.from([].concat(...a.map((x) => [...x]))), le = (v, n) => { const r = []; for (let i = 0; i < n; i++) { r.push(v % 256); v = Math.floor(v / 256); } return r; };
// what a probe reads; a volume is a function offset -> byte or a short head followed by zeros
async function probe(sizes, at) { let reads = 0, bytes = 0; const r = await F.probe(sizes, async (v, o, n) => { reads++; bytes += n; if (bytes > 3e8) throw new Error('READS TOO MUCH'); return at(v, o, n); }, 'x'); return {r, reads, bytes}; }
const fixed = (head) => (v, o, n) => { const b = new Uint8Array(n); b.set(head.subarray(Math.min(o, head.length), Math.min(o + n, head.length))); return b; };
const num4 = (v) => [0xf0, ...le(v, 4)], seven = (h) => fixed(cat([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4], le(0, 4), le(0, 8), le(h.length, 8), le(0, 4), h));
const few = (x, why) => { if (x.bytes > 3.3e7 || x.r.entries.length || (why && !why.includes(x.r.why))) throw new Error(JSON.stringify([x.r.why, x.r.entries.length, x.reads, x.bytes])); };
const deep = async (msg, io, o) => { let t = 0; return F.extract(msg, Object.assign({now: () => t++, sleep: async () => {}, read: async (m, a, n) => new Uint8Array(n), get: async () => [], comments: async () => [], botOk: async () => true, since: async () => [], press: async () => null}, io), o); };
const T = {
  '7z digests': async () => few(await probe([1e9], seven(cat([1, 4, 6, 0], num4(4294967295), [10, 1])))),
  '7z files in a folder': async () => few(await probe([1e9], seven(cat([1, 4, 7, 11, 1, 0, 1, 1, 0, 12, 5, 0, 8, 13], num4(4294967295), [0, 0])))),
  '7z packed list as big as the film': async () => few(await probe([2e9], seven(cat([0x17, 6, 0, 1, 9], num4(1.9e9), [0, 7, 11, 1, 0, 1, 1, 0, 12, 5, 0, 0])))),
  '7z big list': async () => few(await probe([2e9], seven(Object.assign(new Uint8Array(200), {})))),
  'zip big directory': async () => { const n = 1e9, eo = cat([0x50, 0x4b, 5, 6, 0, 0, 0, 0, 1, 0, 1, 0], le(15.9e6, 4), le(0, 4), [0, 0]); few(await probe([n], (v, o, k) => { const b = new Uint8Array(k); if (!o) b.set([0x50, 0x4b, 3, 4, 0, 0, 0, 0]); for (let i = 0; i < eo.length; i++) { const p = n - eo.length + i - o; if (p >= 0 && p < k) b[p] = eo[i]; } return b; })); },
  'rar endless small headers in 300 volumes': async () => few(await probe(Array(300).fill(2e9), (v, o, k) => { const b = new Uint8Array(k); if (!o) { b.set([0x52, 0x61, 0x72, 0x21, 0x1a, 7, 0]); } const p = o ? 0 : 7; b.set(cat([0, 0, 0x75, 0, 0x80], le(11, 2), le(4e6, 4)), p); return b; })),
  'rar file bigger than its volume': async () => few(await probe([1e6], fixed(cat([0x52, 0x61, 0x72, 0x21, 0x1a, 7, 0], [0, 0, 0x74, 0, 0x80], le(37, 2), le(3e9, 4), le(3e9, 4), Array(10).fill(0), [0x30], le(5, 2), le(0, 4), [...Buffer.from('a.mkv')]))), ['incomplete', 'broken']),
  'text of brackets': async () => F.urlsIn('http://a.b/' + ')'.repeat(60000)),
  'text of base64': async () => F.urlsIn('QUFB'.repeat(16000) + ' ' + 'http://'.repeat(9000)),
  'long title': async () => { F.titleLine('-'.repeat(60000) + 'x'); F.splitOf('a' + ' part'.repeat(50) + '.mkv'); F.partOf('a'.repeat(250), 'a '.repeat(2000)); F.isGeneric('video '.repeat(4000) + 'x'); F.isGeneric('video'.repeat(60) + '!'); },
  'page of 20000 links': async () => { let pages = 0; const r = await deep({chat: 'a', id: 1, text: 'x https://telegra.ph/a'}, {page: async () => { pages++; return {text: 't', links: Array.from({length: 20000}, (x, i) => ({u: 'https://telegra.ph/p' + pages + '-' + i, s: 'Film ' + i}))}; }}, {rank: (l) => { for (let i = 0; i < 2000; i++) l.includes('zz' + i); return 0.5; }, ms: 1e9}); if (pages > 14 || r.steps.length > 14) throw new Error('pages ' + pages); },
  'pages that link to each other': async () => { let n = 0; await deep({chat: 'a', id: 1, text: 'x https://telegra.ph/a'}, {page: async () => { n++; return {text: 't', links: [{u: 'https://telegra.ph/a', s: ''}, {u: 'https://telegra.ph/b', s: ''}, {u: 'https://graph.org/a', s: ''}]}; }}, {ms: 1e9}); if (n > 3) throw new Error('pages ' + n); },
  'many bots in one post': async () => { const sent = []; await deep({chat: 'a', id: 1, text: 'Film ' + Array.from({length: 30}, (x, i) => 'https://t.me/film' + i + '_bot?start=c' + i).join(' ')}, {send: async (b, x) => { sent.push(b); return 1; }}, {ms: 1e9, botMs: 5}); if (sent.length > 2) throw new Error('bots started: ' + sent.length); },
  'addresses of the home network': async () => { for (const u of ['http://127.0.0.1005c@good.com/x.mp4', 'http://0177.0.0.1/x.mp4', 'http://１２７.0.0.1/x.mp4', 'http://127。0。0。1/x.mp4', 'http://%31%32%37.0.0.1/x.mp4', 'http://192.168.1.1/x.mp4', 'http://2130706433/x.mp4', 'http://router.home.arpa/x.mp4', 'http://a@10.0.0.1/x.mp4']) { const k = F.linkKind(u); if (k) throw new Error(u + ' ' + k.kind); } if (!F.linkKind('https://cdn.good.com/x.mp4')) throw new Error('good one refused'); },
};
if (process.argv[2]) { T[process.argv[2]]().then(() => process.exit(0), (e) => { console.log(String(e && e.message || e).slice(0, 200)); process.exit(1); }); } else {
  let bad = 0;
  for (const k of Object.keys(T)) { try { execFileSync(process.execPath, ['--max-old-space-size=600', __filename, k], {timeout: 6000, stdio: ['ignore', 'pipe', 'ignore']}); } catch (e) { bad++; console.log('FAIL', k, e.code === 'ETIMEDOUT' ? 'HANGS' : String(e.stdout || '').trim().slice(0, 160) || 'CRASH ' + e.status); } }
  console.log(`hostile: ${Object.keys(T).length} checks, ${bad} failures`); process.exit(bad ? 1 : 0);
}
