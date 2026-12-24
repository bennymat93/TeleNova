// The SHIPPED pivot detector (web/tlib.js core.detect) against the Hebrew gold of the aligned corpus (24/12/2026).
// node src/tools/tlib/pivot_js_check.mjs <corpus folder> <gold.tsv>     (research only; reads local files)
import fs from 'fs'; import path from 'path'; import {createRequire} from 'module';
const require = createRequire(import.meta.url);
globalThis.__tnNoIdb = true;
const T = require(path.join(path.dirname(new URL(import.meta.url).pathname), '..', '..', '..', 'web', 'tlib.js'));
const [dir, goldF] = process.argv.slice(2);
const gold = fs.readFileSync(goldF, 'utf8').trim().split('\n').map((l) => l.split('\t'));
const LANGS = {ar: 'ar', ru: 'ru', fr: 'fr', es: 'es', it: 'it', pt_BR: 'pt', de: 'de'};
const cache = new Map();
const lineOf = (sid, lg, i) => { const k = sid + '.' + lg; if (!cache.has(k)) { cache.clear(); const p = path.join(dir, k); cache.set(k, fs.existsSync(p) ? fs.readFileSync(p, 'utf8').split('\n') : null); } const L = cache.get(k); return L ? L[i] : null; };
const out = {};
const comb = {sg: [0, 0, 0], ag: [0, 0, 0], num: [0, 0, 0]};
const per = new Map();
for (const [file, lg] of Object.entries(LANGS)) {
  const st = {}; const add = (k, a, b) => { st[k] = st[k] || [0, 0, 0]; st[k][0]++; if (b) { st[k][1]++; if (a === b) st[k][2]++; } };
  for (const [sid, i, spk, adr, num] of gold) {
    const t = lineOf(sid, file, Number(i));
    if (t == null) continue;
    const d = T.core.detect(lg, t);
    if (spk) add('sg', spk, d.sg);
    if (adr) add('ag', adr, d.ag);
    if (num) add('num', num, d.num);
    if (lg !== 'de') { const key = sid + ':' + i; const o = per.get(key) || {g: {sg: spk, ag: adr, num}, v: {sg: {}, ag: {}, num: {}}}; for (const k of ['sg', 'ag', 'num']) if (d[k]) o.v[k][d[k]] = (o.v[k][d[k]] || 0) + 1; per.set(key, o); }
  }
  out[lg] = Object.fromEntries(Object.entries(st).map(([k, [n, s, a]]) => [k, {gold: n, signal: +(s / n).toFixed(3), precision: +(a / Math.max(1, s)).toFixed(3), resolved: +(a / n).toFixed(3)}]));
  console.log(lg, JSON.stringify(out[lg]));
}
for (const o of per.values()) for (const k of ['sg', 'ag', 'num']) {
  if (!o.g[k]) continue;
  comb[k][0]++;
  const ks = Object.keys(o.v[k]).sort((a, b) => o.v[k][b] - o.v[k][a]);
  if (ks.length && (ks.length === 1 || o.v[k][ks[0]] > o.v[k][ks[1]])) { comb[k][1]++; if (ks[0] === o.g[k]) comb[k][2]++; }
}
const all = Object.fromEntries(Object.entries(comb).map(([k, [n, s, a]]) => [k, {gold: n, signal: +(s / n).toFixed(3), precision: +(a / Math.max(1, s)).toFixed(3), resolved: +(a / n).toFixed(3)}]));
console.log('majority of available pivots (no de)', JSON.stringify(all));
fs.writeFileSync(path.join(path.dirname(goldF), 'pivot_js.json'), JSON.stringify({per: out, majority: all}, null, 1));
