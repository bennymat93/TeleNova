'use strict';
// 6.7.0: every text of web/watch.js exists in he / en / ru (same keys, none empty), every t('w_...') it asks for
// exists, and the required keys w_bcsite / w_watchlist / w_avail_new are there.   node src/qa/web/t_i18n_watch.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const src = fs.readFileSync(path.join(WEB, 'watch.js'), 'utf8');
const bad = [];
let table = null;
const TN = {i18n: {add: (t) => { table = t; }}, t: (k) => k, esc: String, settings: {get: (k, d) => d, set() {}}, addTitleAction() {}, registerPage() {}, registerProvider() {},
  get: (k, d) => d, put() {}};
vm.runInNewContext(src, {self: {TN}, window: {}, console});
if (!table) bad.push('watch.js added no texts');
else {
  const langs = Object.keys(table);
  if (langs.join() !== 'he,en,ru') bad.push('languages ' + langs);
  const want = Object.keys(table.en).sort().join('|');
  for (const l of langs) {
    if (Object.keys(table[l]).sort().join('|') !== want) bad.push(l + ': keys differ from en');
    for (const [k, v] of Object.entries(table[l])) {
      if (typeof v !== 'string' || !v.trim()) bad.push(`${l}.${k} is empty`);
      if (!k.startsWith('w_')) bad.push(`${l}.${k}: key without the module prefix w_`);
      if ((v.match(/%s/g) || []).length !== (table.en[k].match(/%s/g) || []).length) bad.push(`${l}.${k}: %s count differs`);
    }
  }
  for (const k of ['w_bcsite', 'w_watchlist', 'w_avail_new', 'w_attr']) if (!(k in table.en)) bad.push('missing ' + k);
  for (const m of src.matchAll(/\bt\('(w_[a-z0-9_]+)'/g)) if (!(m[1] in table.en)) bad.push('watch.js asks for ' + m[1] + ', which does not exist');
  if (table.he.w_il !== 'ערוצי ישראל (כמו ב-Partner TV+)') bad.push('he.w_il is not the agreed category name');
  if (/pluto/i.test(JSON.stringify(table))) bad.push('a text mentions Pluto');
}
for (const b of bad) console.log('FAIL', b);
console.log(bad.length ? `watch texts: ${bad.length} problems` : `watch texts: ${Object.keys(table.en).length} keys in he / en / ru`);
process.exit(bad.length ? 1 : 0);
