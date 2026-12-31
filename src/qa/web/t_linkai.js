'use strict';
// node t_linkai.js - 11.18.1 the AI identity check of links (web/linkai.js) and how the list uses it
const fs = require('fs'), path = require('path'), W = path.join(__dirname, '../../../web/');
const mem = {}; global.localStorage = {getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }};
const A = require(W + 'linkai.js'), S = require(W + 'sources.js');
let n = 0, bad = 0;
const ok = (c, name) => { n++; if (!c) { bad++; console.log('FAIL ' + name); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name + ': ' + JSON.stringify(a));
const q = {title: 'The Matrix', year: 1999, runtime: 136, alts: ['מטריקס']};
const pr = A.prompt(q, [{name: 'Matrix.1999.1080p.mkv', dur: '', size: '8.1 GB'}, {name: 'The Matrix Resurrections 2021', dur: '', size: ''}]);
ok(/The Matrix, 1999, about 136 min/.test(pr.user) && /1\. Matrix\.1999\.1080p\.mkv \[8\.1 GB\]/.test(pr.user) && /2\. The Matrix Resurrections 2021/.test(pr.user), 'the question names the title, year, length and every file');
ok(/remake or a namesake from another year is NOT it/.test(pr.system) && /JSON only/.test(pr.system), 'the rules: same year, whole work, JSON');
ok(/season 2 episode 3/.test(A.prompt({title: 'Fauda', type: 'tv', season: 2, episode: 3}, [{name: 'x'}]).user), 'a series: season and episode asked');
eq(A.parse('{"r":[{"i":1,"same":true,"conf":0.95},{"i":2,"same":false,"conf":0.97},{"i":3,"same":true,"conf":0.6}]}', 4), [true, false, null, null], 'only sure answers count');
eq(A.parse('```json\n{"r":[{"i":2,"same":true,"conf":0.9}]}\n```', 2), [null, true], 'an answer inside a code block');
eq(A.parse('no json', 2), [null, null], 'no JSON: no verdict');
eq(A.parse('{"r":[{"i":9,"same":true,"conf":1},{"i":1,"same":"yes","conf":1}]}', 2), [null, null], 'a wrong number or value is dropped');
// kept verdicts
const r1 = {label: 'Matrix.1999.1080p.mkv', size: 5}, r2 = {label: 'Other film', size: 1};
mem.bn_linkai = JSON.stringify({[A.rowId(q, r1)]: [true, Date.now()], [A.rowId(q, r2)]: [false, Date.now() - 40 * 864e5]});
A._reset(); A.mark([r1, r2], q);
eq([r1.ai, r2.ai], [true, undefined], 'a kept verdict is used, an old one (over 30 days) is not');
// no key: nothing asked
global.TNAI = {keys: () => ({any: false})};
ok(A.ask([{label: 'x'}], q, () => {}) === false, 'no AI key: no call');
// one batch, the answer marks the rows and redraws
(async () => {
  let calls = 0, redraw = 0;
  global.TNAI = {keys: () => ({any: true}), text: async (o) => { calls++; return {text: JSON.stringify({r: [{i: 1, same: true, conf: 0.9}, {i: 2, same: false, conf: 0.9}]})}; }};
  A._reset(); delete mem.bn_linkai;
  const a = {label: 'Matrix 1999 HebSub'}, b = {label: 'Matrix Reloaded 2003'}, c = {label: 'sure one', sure: true};
  ok(A.ask([a, b, c], q, () => redraw++) === true, 'rows without a verdict are asked');
  A.ask([a, b, c], q, () => redraw++);
  await new Promise((res) => setTimeout(res, 900));
  eq([calls, redraw, a.ai, b.ai, c.ai], [1, 1, true, false, undefined], 'one call for the search, the verdicts on the rows, one redraw');
  ok(JSON.parse(mem.bn_linkai || '{}')[A.rowId(q, a)][0] === true, 'the verdict is kept on this device');
  ok(A.ask([{label: 'Matrix 1999 HebSub'}], q, () => {}) === false, 'a kept link is never asked again');
  // sureOf follows the verdict
  eq([S.sureOf({group: 'yt', label: 'Matrix', why: [], ai: true}, q), S.sureOf({group: 'addon', label: 'The.Matrix.1999', why: [], ai: false}, q), S.sureOf({group: 'yt', label: 'Matrix', why: ['offtopic'], ai: true}, q)],
    [true, false, false], 'sureOf: the AI verdict counts, a reason in the name still wins');
  const src = fs.readFileSync(W + 'sources.js', 'utf8'), app = fs.readFileSync(W + 'app.js', 'utf8'), sw = fs.readFileSync(W + 'sw.js', 'utf8'), ll = fs.readFileSync(W + 'linklist.js', 'utf8');
  ok(/G\.TNLinkAI\.mark\(out\.groups\[g\], out\.req\)/.test(src) && /G\.TNLinkAI\.ask\(\[\]\.concat\(\.\.\.ar\.groups\.map\(\(g\) => g\.rows\)\), out\.req, later\)/.test(src), 'the sheet: kept verdicts before arranging, the AI asked after');
  ok(/if \(go\.length\) tester\.add\(go, rowKey\)/.test(src) && /n >= 2 \|\| go\.length >= 8/.test(src), 'the hopeful links are checked at once, 2 a source, 8 at a time');
  ok(/loadModule\('linkai'\)/.test(app) && /linkai: \{pages: \[\], kinds: \[\]\}/.test(app) && /'linkai\.js'/.test(sw), 'loaded with the sources, kept offline');
  ok(/fa = sn && Array\.isArray\(sn\.alang\)/.test(ll), 'the file\'s own sound tracks win over the name');
  const L = require(W + 'linklist.js');
  const f = L.facts({status: 'tg', probe: {ok: true, sniff: {alang: ['en'], he: true, subs: true}}, lang: '', alang: {codes: ['ru'], how: 'guess'}});
  eq([f.langs, f.guess, f.sub], [['en'], false, 'he'], 'a tested file: its sound and Hebrew subtitle tracks decide');
  console.log((bad ? 'FAILED ' + bad + ' of ' : 't_linkai OK (') + n + (bad ? '' : ' checks)'));
  process.exit(bad ? 1 : 0);
})();
