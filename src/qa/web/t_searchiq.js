'use strict';
// 11.2: web/searchiq.js - query understanding, per-source expansion, junk filter + ranking (fixtures shared with
// src/qa/t_searchiq.py, the Kodi twin), AI path with a fake AI (batched, cached, bad answers ignored).
const F = require('../../../web/searchiq.js');
const FX = require('../fixtures/searchiq_rows.json');
let fails = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
F._env.store = null;

let qi = F.understand('Breaking Bad S02E03');
ok(qi.show === 'Breaking Bad' && qi.season === 2 && qi.episode === 3 && qi.type === 'tv', 'SxxEyy');
qi = F.understand('Брат 1997');
ok(qi.show === 'Брат' && qi.year === 1997 && qi.variants.includes('brat'), 'year + ru translit ' + JSON.stringify(qi.variants));
qi = F.understand('2012');
ok(qi.show === '2012' && qi.year === null, 'a year-only title stays the title');
qi = F.understand('הבורר עונה 3 פרק 4');
ok(qi.season === 3 && qi.episode === 4 && qi.show === 'הבורר', 'he SE');
qi = F.understand('Inception trailer');
ok(qi.wantsJunk.trailer === 1, 'wants trailer');
ok(F.translit('brat') === 'брат', 'lat->ru');
ok(F.secsOf({sub: 'Chan · 1:02:03'}) === 3723 && F.secsOf({secs: 50}) === 50 && F.secsOf({sub: '2024'}) === 0, 'secsOf');
const ex = F.expand(F.mergeAi(F.understand('Breking Bad s2e3'), {title: 'Breaking Bad', alt: ['Во все тяжкие', 'שובר שורות'], original: ''}), 'yt');
ok(ex[0] === 'Breking Bad s2e3' && ex.includes('Breaking Bad S02E03') && ex.some((x) => /Во все тяжкие 2 сезон 3 серия/.test(x)) && ex.some((x) => /שובר שורות עונה 2 פרק 3/.test(x)), 'expand yt ' + JSON.stringify(ex));
const ex2 = F.expand(F.mergeAi(F.understand('Brat'), {title: 'Brother', original: 'Брат', year: 1997, type: 'movie'}), 'tgsearch');
ok(ex2.includes('Брат 1997') && ex2.includes('Brother 1997'), 'expand files ' + JSON.stringify(ex2));

FX.cases.forEach((c) => {
  const q = F.understand(c.q);
  c.rows.forEach((r) => {
    const k = F.classify(Object.assign({kind: 'wide'}, r), q, {video: c.video});
    ok((k.junk || 'keep') === r.x || (r.x !== 'keep' && k.junk), c.q + ' / ' + r.title + ' -> ' + (k.junk || 'keep') + ' want ' + r.x);
  });
  const out = F.refine(c.rows.map((r) => Object.assign({kind: 'wide'}, r)), q, {video: c.video});
  if (c.first) ok(out[0] && out[0].title === c.first, c.q + ' first: ' + (out[0] && out[0].title));
  if (c.keepSome) ok(out.length > 0 && out.every((r) => r.x === 'clip'), c.q + ' keeps the short ones when all are junk');
  else ok(out.every((r) => r.x === 'keep'), c.q + ' only full content: ' + out.map((r) => r.title).join(' | '));
});
// catalogue rows (posters) are never junk-filtered
const cat = F.refine([{title: 'Trailer Park Boys', kind: ''}], F.understand('trailer park boys'), {});
ok(cat.length === 1, 'catalogue title kept');
const cat2 = F.refine([{title: 'The Trailer', kind: ''}], F.understand('anything'), {dropOff: false});
ok(cat2.length === 1, 'non-video: no junk rule');

// 11.4.x title-aware filter: own-name junk words, TMDb / alt names, two signals, hidden rows kept for the toggle
Object.keys(F.JUNK).forEach((k) => { try { new RegExp(F.JUNK[k].source, 'giu'); ok(true, k); } catch (e) { ok(false, 'u-flag ' + k); } });
ok(!F.understand('Clip').wantsJunk.clip && !F.understand('The Trailer').wantsJunk.trailer && F.understand('Dune trailer').wantsJunk.trailer, 'wantsOf: the title itself asks for nothing');
const qm = F.mergeAi(F.understand('scenes from a marriage trailer'), {title: 'Scenes from a Marriage', alt: ['Scener ur ett äktenskap']});
ok(qm.wantsJunk.trailer && !qm.wantsJunk.clip, 'mergeAi: the AI title is not a junk word ' + JSON.stringify(qm.wantsJunk));
const qs = F.understand('סצנות מחיי נישואין');
const tm = F.classify({kind: 'wide', title: 'Scenes from a Marriage 1973', sub: '2:49:00'}, qs, {tmdbTitle: 'Scenes from a Marriage'});
ok(!tm.junk, 'TMDb title (other language) is cut out');
const tm2 = F.classify({kind: 'wide', title: 'Scenes from a Marriage clip', sub: '3:00'}, qs, {names: ['Scenes from a Marriage']});
ok(tm2.junk === 'clip', 'a real clip of it is still a clip');
ok(!F.classify({kind: 'wide', title: 'Scenes - drama', sub: '1:40:00'}, F.understand('x'), {runtime: 6000}).junk, 'clip word + runtime-length = one signal: kept');
ok(F.classify({kind: 'wide', title: 'x scene', sub: ''}, F.understand('x'), {}).junk === 'clip', 'clip word + unknown length: hidden');
const hr = F.refine([{kind: 'wide', title: 'Dune 2021', sub: '2:35:00'}, {kind: 'wide', title: 'Dune trailer', sub: '2:00'}, {kind: 'wide', title: 'Dune teaser', sub: '1:00'}], F.understand('Dune'), {});
ok(hr.length === 1 && hr.hidden.n === 2 && hr.hidden.rows.length === 2, 'hidden rows kept for the toggle');

(async () => {
  let calls = 0;
  const AI = {route: () => [{provider: 'gemini', model: 'flash'}], hedge: async (c, call, validate) => {
    calls++;
    if (/normalise/.test(call.system)) return {value: validate('{"title":"Breaking Bad","original":"","alt":["Во все тяжкие"],"year":2008,"type":"tv"}'), provider: 'g'};
    return {value: validate('```json\n{"keep":[2, 9, 2]}\n```'), provider: 'g'};
  }};
  const q2 = await F.understandAi('breking bad', {AI});
  ok(q2.alt.includes('Breaking Bad') && q2.year === 2008 && q2.type === 'tv', 'understandAi merged ' + JSON.stringify(q2));
  await F.understandAi('breking bad', {AI});
  ok(calls === 1, 'understandAi cached');
  const rows = [{title: 'a trailer'}, {title: 'Breaking Bad S01E01'}, {title: 'c'}];
  const r = await F.rerankAi(rows, q2, {AI});
  ok(r.length === 1 && r[0].title === 'Breaking Bad S01E01' && r.hidden.n === 2, 'rerankAi applies keep, ignores bad numbers');
  await F.rerankAi(rows, q2, {AI});
  ok(calls === 2, 'rerankAi cached');
  const none = await F.rerankAi(rows, F.understand('x'), {AI: {route: () => []}});
  ok(none.length === 3, 'no AI key -> rows unchanged');
  ok(F.applyKeep(rows, [], 3).length === 3, 'empty keep -> heuristic order stays');
  const bad = await F.understandAi('zzz', {AI: {route: () => [{}], hedge: async () => { throw new Error('x'); }}});
  ok(bad.show === 'zzz', 'AI failure -> heuristics');
  console.log(fails ? fails + ' of ' + n + ' FAILED' : 'searchiq: all ' + n + ' passed');
  process.exit(fails ? 1 : 0);
})();
