'use strict';
// 11.6.0: web/tmem.js - the translation memory (store of translated lines; level 1 = assemble from the store, level 2 =
// the AI only for what is missing). Normalisation, placeholders (numbers / names), exact reuse, fuzzy -> a hint only,
// gender and name safety, eviction, the real-time plan, the bilingual harvest, the off switch, and end to end through
// ai.js translateLines with a stubbed model: the lines the store can give never reach the API.
// Node only, no network, no keys.   node src/qa/web/t_tmem.js
const assert = require('assert');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
globalThis.self = globalThis;
globalThis.__tnNoIdb = true;
globalThis.fetch = async () => { throw new Error('no network in this test'); };

const U = require(path.join(WEB, 'aiusage.js'));
const TMEM = require(path.join(WEB, 'tmem.js'));
const C = TMEM.core;
let n = 0;
const ok = (c, what) => { n++; assert.ok(c, what); };
const eq = (a, b, what) => { n++; assert.deepStrictEqual(a, b, what); };
let CFG = {};
const cfg = (k) => (CFG[k] == null ? '' : String(CFG[k]));
const cfgSet = (k, v) => { CFG[k] = v; };
const mk = (o) => TMEM.create(Object.assign({idb: false, rand: () => 1, cfg, cfgSet}, o || {}));

(async () => {
  // ---------------------------------------------------------------- 1. normalisation and placeholders
  {
    eq(C.prep('<i>Hello,  WORLD!</i>', 'en').key, 'hello world !', 'tags, case, spaces, the "!" kept');
    eq(C.prep('Hello world.', 'en').key, C.prep('hello   world', 'en').key, 'a final dot and spaces do not matter');
    ok(C.prep('Really?', 'en').key !== C.prep('Really.', 'en').key, 'a question is not a statement');
    eq(C.prep('-Get in the car. -No way.', 'en').key, '- get in the car - no way', 'dialogue dashes are kept as tokens');
    const p = C.prep('I told Walter that 5 times!', 'en');
    eq([p.key, p.names, p.nums], ['i told {n} that {d} times !', ['Walter'], ['5']], 'a name and a number become slots');
    eq(C.prep('Walter is here.', 'en').key, 'walter is here', 'a capital at the start is a word ...');
    eq(C.prep('Walter is here.', 'en', (w) => w === 'Walter').key, '{n} is here', '... or a name when the glossary knows it');
    eq(C.prep('שָׁלוֹם', 'he').key, 'שלום', 'niqqud removed');
    eq(C.prep('I am tired.', 'en').flags, '1', 'speaker dependent');
    eq(C.prep('You are late.', 'en').flags, '2', 'listener dependent');
    eq(C.prep('Get in the car.', 'en').flags, 'i', 'an imperative');
    eq(C.prep('Thank you.', 'en').flags, '', 'a neutral phrase');
    eq(C.prep('Hola amigo', 'es').flags, 'u', 'not English: unknown dependence');
    const sl = C.slotOf(C.prep('The bus leaves at 5.', 'en'), 'האוטובוס יוצא ב-5.', null);
    eq(sl.t, 'האוטובוס יוצא ב-{D1}.', 'a number in the translation becomes {D1}');
    eq(C.render(sl, C.prep('The bus leaves at 7.', 'en'), null, false), 'האוטובוס יוצא ב-7.', 'rendered with the new number');
    eq(C.retag('<i>Hello</i>', 'שלום'), '<i>שלום</i>', 'the tags around the whole line come back');
    ok(C.sim('אני עייף', 'אני עייף מאוד') > 0.6 && C.sim('אני עייף', 'לך הביתה') === 0, 'translation similarity');
  }

  // ---------------------------------------------------------------- 2. exact reuse, confidence, fuzzy -> hint
  {
    CFG = {};
    const s = mk();
    await s.ready();
    await s.learn([{s: 'The bus leaves at 5.', t: 'האוטובוס יוצא ב-5.', src: 'en', dst: 'he', ti: 'title-A', level: 1}]);
    let p = await s.prepare(['The bus leaves at 9.'], 'he', {src: 'en', titleId: 'title-B'});
    ok(!p.direct.size && p.hint[0] === 'האוטובוס יוצא ב-9.', 'one AI sighting: a hint only (quality first) ' + JSON.stringify(p.hint));
    await s.learn([{s: 'The bus leaves at 6.', t: 'האוטובוס יוצא ב-6.', src: 'en', dst: 'he', ti: 'title-C', level: 1}]);
    p = await s.prepare(['The bus leaves at 9.'], 'he', {src: 'en', titleId: 'title-D'});
    eq(p.direct.get(0) && p.direct.get(0).text, 'האוטובוס יוצא ב-9.', 'the same translation in two titles: reused, the number filled in');
    await s.learn([{s: 'The train to the city leaves from the north station.', t: 'הרכבת לעיר יוצאת מהתחנה הצפונית.', src: 'en', dst: 'he', level: 2, kind: 'hu'}]);
    p = await s.prepare(['The train to the city leaves from the north station.', 'The train to the city leaves from the south station.'], 'he', {src: 'en'});
    ok(p.direct.has(0), 'a checked human subtitle line: reused at once');
    ok(!p.direct.has(1) && p.hint[1] === 'הרכבת לעיר יוצאת מהתחנה הצפונית.' && p.hintScore[1] >= 0.75, 'a near line: never pasted, a hint for the AI');
    p = await s.prepare(['Something completely different here.'], 'he', {src: 'en'});
    ok(!p.direct.size && !p.hint[0], 'nothing alike: nothing');
    eq((await s.prepare(['The train to the city leaves from the north station.'], 'ru', {src: 'en'})).direct.size, 0, 'another language pair: nothing');
    // split: a line made of two stored sentences
    await s.learn([{s: 'The bus is late.', t: 'האוטובוס מאחר.', src: 'en', dst: 'he', level: 2, kind: 'hu'}]);
    p = await s.prepare(['The bus is late. The train to the city leaves from the north station.'], 'he', {src: 'en'});
    ok(p.direct.get(0) && p.direct.get(0).kind === 'split' && p.direct.get(0).text === 'האוטובוס מאחר. הרכבת לעיר יוצאת מהתחנה הצפונית.', 'a line assembled from its stored sentences');
    // short lines need two sightings
    await s.learn([{s: 'Yes.', t: 'כן.', src: 'en', dst: 'he', level: 2, kind: 'hu', ti: 'x1'}]);
    ok(!(await s.prepare(['Yes.'], 'he', {src: 'en'})).direct.size, 'a one-word line seen once: not reused');
    await s.learn([{s: 'Yes!', t: 'כן!', src: 'en', dst: 'he', level: 2, kind: 'hu', ti: 'x2'}]);
    ok(!(await s.prepare(['Yes.'], 'he', {src: 'en'})).direct.size, '"Yes!" is not "Yes."');
    await s.learn([{s: 'yes', t: 'כן.', src: 'en', dst: 'he', level: 2, kind: 'hu', ti: 'x3'}]);
    ok((await s.prepare(['Yes.'], 'he', {src: 'en'})).direct.size === 1, 'seen in two titles: reused');
    eq(await s.learn([{s: 'Okay', t: 'Okay', src: 'en', dst: 'he', level: 2}]), 0, 'an echo of the source is no translation');
    ok(s.stats().entries >= 5, 'entries counted');
  }

  // ---------------------------------------------------------------- 3. gender and name safety
  {
    CFG = {};
    const s = mk();
    await s.learn([{s: 'I am tired.', t: 'אני עייף.', src: 'en', dst: 'he', level: 2, kind: 'hu', sg: 'm'}]);
    let p = await s.prepare(['I am tired.', 'I am tired.', 'I am tired.'], 'he', {src: 'en', tags: [{sg: 'm'}, {sg: 'f'}, {}]});
    ok(p.direct.has(0), 'a man speaks: the man\'s translation');
    ok(!p.direct.has(1) && p.hint[1] === 'אני עייף.', 'a woman speaks: to the AI, the stored line only as a hint');
    ok(!p.direct.has(2), 'speaker unknown (text subtitles): never reused directly');
    eq((await s.prepare(['I am tired.'], 'en', {src: 'en'})).direct.size, 0, 'another pair, nothing stored');
    // the same translation for both speakers: learned to be safe for any speaker
    await s.learn([{s: 'I did it.', t: 'עשיתי את זה.', src: 'en', dst: 'he', level: 2, kind: 'hu', sg: 'm'},
      {s: 'I did it.', t: 'עשיתי את זה.', src: 'en', dst: 'he', level: 2, kind: 'hu', sg: 'f'}]);
    ok((await s.prepare(['I did it.'], 'he', {src: 'en'})).direct.size === 1, 'speaker-invariant (Hebrew past tense): reused without tags');
    await s.learn([{s: 'You are late.', t: 'את מאחרת.', src: 'en', dst: 'he', level: 2, kind: 'hu', sg: 'm', ag: 'f'}]);
    p = await s.prepare(['You are late.', 'You are late.'], 'he', {src: 'en', tags: [{ag: 'f'}, {ag: 'm'}]});
    ok(p.direct.has(0) && !p.direct.has(1), 'the listener\'s gender decides');
    ok((await s.prepare(['Get in the car.'], 'he', {src: 'en'})).direct.size === 0, 'never seen: nothing');
    await s.learn([{s: 'Get in the car.', t: 'תיכנס לאוטו.', src: 'en', dst: 'he', level: 2, kind: 'hu', ag: 'm'}]);
    ok((await s.prepare(['Get in the car.'], 'he', {src: 'en'})).direct.size === 0, 'an imperative without the listener: not reused');
    // names: the slot is filled only with a name of the same gender (the verbs agree with it)
    const ctx = {key: 'bb', gloss: {Walter: 'וולטר', Skyler: 'סקיילר', Hank: 'האנק'},
      meta: {cast: [{character: 'Walter White', gender: 2}, {character: 'Skyler White', gender: 1}, {character: 'Hank Schrader', gender: 2}]}};
    await s.learn([{s: 'Walter went home.', t: 'וולטר הלך הביתה.', src: 'en', dst: 'he', level: 2, kind: 'hu', ti: 'bb'}], {context: ctx});
    p = await s.prepare(['Walter went home.', 'Hank went home.', 'Skyler went home.', 'Marie went home.'], 'he', {src: 'en', context: ctx, titleId: 'bb'});
    eq(p.direct.get(0) && p.direct.get(0).text, 'וולטר הלך הביתה.', 'the same name');
    eq(p.direct.get(1) && p.direct.get(1).text, 'האנק הלך הביתה.', 'another man: {N1} -> his name');
    ok(!p.direct.has(2) && p.hint[2] === 'סקיילר הלך הביתה.', 'a woman: never pasted (הלך / הלכה), a hint to fix');
    ok(!p.direct.has(3), 'an unknown name: not reused');
    // the glossary travels between titles: a name spelled in one title is offered to the next
    p = await s.prepare(['Walter, wait.'], 'he', {src: 'en', context: {key: 'bb2', gloss: {}}});
    ok(/Walter = וולטר/.test(p.note), 'names from earlier titles go into the prompt: ' + p.note);
  }

  // ---------------------------------------------------------------- 4. eviction
  {
    let clock = 1e12;
    const s = mk({maxEntries: 50, now: () => clock});
    await s.learn([{s: 'The old lighthouse keeper never sleeps.', t: 'שומר המגדלור הזקן אף פעם לא ישן.', src: 'en', dst: 'he', level: 3, kind: 'hu', ti: 'a'}]);
    for (let i = 0; i < 90; i++) {
      clock += 3000;
      await s.learn([{s: 'Random line number ' + 'abcdefghijklmnopqrstuvwxyz'[i % 26] + ' ' + 'zyxwvutsrqponmlkjihgfedcba'[(i / 26) | 0] + ' here', t: 'שורה ' + i, src: 'en', dst: 'he', level: 1}]);
    }
    ok(s.stats().entries <= 50, 'at most maxEntries: ' + s.stats().entries);
    ok((await s.prepare(['The old lighthouse keeper never sleeps.'], 'he', {src: 'en'})).direct.size === 1, 'the strong entry survives the eviction');
    const b = mk({maxBytes: 4000, now: () => (clock += 3000)});
    for (let i = 0; i < 60; i++) await b.learn([{s: 'Line ' + 'abcdefghij'[i % 10] + ' ' + 'klmnopqrst'[(i / 10) | 0] + ' is long enough', t: 'שורה ארוכה מספיק', src: 'en', dst: 'he', level: 1}]);
    ok(b.stats().bytes <= 4000, 'bytes bounded: ' + b.stats().bytes);
  }

  // ---------------------------------------------------------------- 5. the plan learns from what happens
  {
    CFG = {};
    const s = mk({rand: () => 0});
    const known = [];
    for (let i = 0; i < 12; i++) known.push(['The ' + ['red', 'blue', 'green', 'black', 'white', 'grey'][i % 6] + ' box is on the ' + ['table', 'floor'][(i / 6) | 0] + '.', 'הקופסה ' + i + ' על השולחן.']);
    await s.learn(known.map(([a, b]) => ({s: a, t: b, src: 'en', dst: 'he', level: 2, kind: 'hu'})));
    const p0 = s.plan();
    let probes = 0, last = null;
    for (let r = 0; r < 12; r++) {
      const lines = known.map((x) => x[0]).concat(['A new line ' + r + ' nobody has seen.']);
      const p = await s.prepare(lines, 'he', {src: 'en'});
      ok(p.probe.size <= 1, 'at most 10% of a batch is a probe');
      if (r === 0) ok(p.probe.size === 1 && p.hint[Array.from(p.probe)[0]] === 'הקופסה 0 על השולחן.', 'a probe goes to the AI with the stored line as its hint');
      probes += p.probe.size;
      const out = lines.map((x, i) => (p.direct.has(i) ? null : 'משהו אחר לגמרי ' + i));
      s.done(p, out, {learn: false});
      last = p;
    }
    ok(probes >= 8, 'probes ran: ' + probes);
    ok(last.direct.size === 0, 'the AI rewrote every probe: the store is no longer trusted for direct reuse');
    const f = mk({rand: () => 0});
    await f.learn(known.map(([x, y]) => ({s: x, t: y, src: 'en', dst: 'he', level: 2, kind: 'hu'})));
    const pf = await f.prepare(known.map((x) => x[0]), 'he', {src: 'en'});
    ok(pf.direct.size === 12 && pf.probe.size === 0, 'no probe when the whole batch comes from the store (no call just to check)');
    const p1 = s.plan();
    ok(p1.trust.exact < p0.trust.exact && p1.directMin > p0.directMin, 'probes that disagree: less trust, a higher bar ' + JSON.stringify([p1.trust, p1.directMin]));
    ok(p1.probeRate > p0.probeRate, 'and more checking: ' + p1.probeRate);
    // hints the AI ignores raise the fuzzy threshold
    const h = mk();
    await h.learn([{s: 'The train to the city leaves from the north station.', t: 'הרכבת לעיר יוצאת מהתחנה הצפונית.', src: 'en', dst: 'he', level: 2, kind: 'hu'}]);
    for (let r = 0; r < 20; r++) {
      const p = await h.prepare(['The train to the city leaves from the south station.'], 'he', {src: 'en'});
      ok(!!p.hint[0], 'a hint');
      h.done(p, ['משהו שונה לגמרי'], {learn: false});
    }
    ok(h.plan().fuzzyMin > p0.fuzzyMin, 'hints not taken: the near-match bar goes up ' + h.plan().fuzzyMin);
    // a reused line that a better pass replaced is a correction
    const c = mk();
    await c.learn([{s: 'The coffee is cold again.', t: 'הקפה קר שוב.', src: 'en', dst: 'he', level: 2, kind: 'hu'}]);
    const pc = await c.prepare(['The coffee is cold again.'], 'he', {src: 'en'});
    ok(pc.direct.size === 1, 'served from the store');
    await c.learn([{s: 'The coffee is cold again.', t: 'שוב הקפה התקרר לגמרי.', src: 'en', dst: 'he', level: 3}]);
    ok(c.plan().n.corr === 1 && c.plan().directMin > p0.directMin, 'a correction lowers the trust');
  }

  // ---------------------------------------------------------------- 6. the bilingual harvest (ready Hebrew subtitles)
  {
    const SRT = require(path.join(WEB, 'srt.js'));
    ok(globalThis.TNSrt === SRT, 'srt.js in the page');
    const en = [], he = [];
    const W = ['door', 'window', 'garden', 'kitchen', 'street', 'river', 'forest', 'market', 'school', 'bridge'];
    const H = ['הדלת', 'החלון', 'הגינה', 'המטבח', 'הרחוב', 'הנהר', 'היער', 'השוק', 'בית הספר', 'הגשר'];
    for (let i = 0; i < 30; i++) {
      en.push({start: i * 4, end: i * 4 + 2.5, text: 'We walked to the ' + W[i % 10] + ' number ' + (i + 1) + '.'});
      he.push({start: i * 4 + 2, end: i * 4 + 4.5, text: 'הלכנו אל ' + H[i % 10] + ' מספר ' + (i + 1) + '.'});
    }
    const a = C.align(he, en, {dst: 'he'});
    ok(a.offset === 2 && a.quality > 0.9 && a.pairs.length === 30, 'aligned by time with the offset found ' + JSON.stringify([a.offset, a.quality, a.pairs.length]));
    const s = mk();
    const r = await s.harvest(he, en, {src: 'en', dst: 'he', ti: 'h1'});
    ok(r.pairs === 30, 'learned from the pairs: ' + JSON.stringify(r));
    let p = await s.prepare(['We walked to the bridge number 99.'], 'he', {src: 'en', titleId: 'h1'});
    eq(p.direct.get(0) && p.direct.get(0).text, 'הלכנו אל הגשר מספר 99.', 'a harvested line reused in its title, its number filled in');
    p = await s.prepare(['We walked to the bridge number 99.'], 'he', {src: 'en', titleId: 'other'});
    ok(!p.direct.size && p.hint[0] === 'הלכנו אל הגשר מספר 99.', '"we" in another title (who is "we"?): a hint only');
    const bad = he.map((c) => Object.assign({}, c, {text: 'We walked there in English again'}));
    const r2 = await mk().harvest(bad, en, {src: 'en', dst: 'he', ti: 'h2'});
    ok(r2.rejected && !r2.pairs, 'a subtitle the check rejects teaches nothing');
    const shuffled = he.map((c, i) => Object.assign({}, c, {start: (i * 37) % 120, end: (i * 37) % 120 + 0.4}));
    eq((await mk().harvest(shuffled, en, {src: 'en', dst: 'he'})).pairs, 0, 'times that do not line up: nothing');
    // harvestFrom: only a free English source of the list, once per title, later
    const h = mk();
    let fetched = 0;
    const list = [{lang: 'en', source: 'opensubs', fetchVtt: async () => { fetched += 100; return ''; }},
      {lang: 'en', source: 'yify', fetchVtt: async () => { fetched++; return SRT.toVtt(en); }}];
    ok(h.harvestFrom({cues: he, lang: 'he', list, titleId: 'tt1', delayMs: 0}), 'started');
    ok(!h.harvestFrom({cues: he, lang: 'he', list, titleId: 'tt1', delayMs: 0}), 'once per title');
    await new Promise((res) => setTimeout(res, 50));
    eq(fetched, 1, 'only the free source was read (no paid download quota)');
    ok(h.stats().entries === 10, '30 pairs harvested in the background = 10 entries (the numbers are slots): ' + h.stats().entries);
  }

  // ---------------------------------------------------------------- 7. texts, the off switch, clear, the usage meter
  {
    const keys = (o) => Object.keys(o).sort().join(',');
    ok(keys(TMEM.TX.he) === keys(TMEM.TX.en) && keys(TMEM.TX.en) === keys(TMEM.TX.ru), 'he / en / ru: the same keys');
    ok(['he', 'en', 'ru'].every((l) => Object.keys(TMEM.TX[l]).every((k) => String(TMEM.TX[l][k]).trim())), 'no empty text');
    CFG = {tm_on: '0'};
    const s = mk();
    eq(await s.learn([{s: 'The coffee is cold again.', t: 'הקפה קר שוב.', src: 'en', dst: 'he', level: 2, kind: 'hu'}]), 0, 'off: nothing is learned');
    ok(!(await s.prepare(['The coffee is cold again.'], 'he', {src: 'en'})).direct.size, 'off: nothing is reused');
    CFG = {};
    await s.learn([{s: 'The coffee is cold again.', t: 'הקפה קר שוב.', src: 'en', dst: 'he', level: 2, kind: 'hu'}]);
    ok(s.stats().entries === 1, 'on again');
    await s.clear();
    ok(s.stats().entries === 0 && !(await s.prepare(['The coffee is cold again.'], 'he', {src: 'en'})).direct.size, 'cleared');
    U.tm({direct: 3, hint: 1, api: 2, probe: 0, saved: 50});
    const m = U.tmMonth();
    ok(m.direct >= 3 && m.api >= 2 && m.saved >= 50 && U.summary().tm.direct === m.direct, 'the month\'s numbers in the AI usage');
  }

  // ---------------------------------------------------------------- 8. end to end: ai.js translateLines over the store
  {
    CFG = {};
    const AI = require(path.join(WEB, 'ai.js'));
    const store = mk();
    // tmem.js is not a start-up script: the first translation loads it through TN.loadScript
    delete globalThis.TNTMem;
    const loaded = [];
    globalThis.TN = {loadScript: async (f) => { loaded.push(f); globalThis.TNTMem = store; }, settings: {get: () => ''}};
    const calls = [];
    AI.text = async (o) => {
      const body = String(o.user).split('\nLines:\n')[1] || '';
      const lines = body.split('\n').filter(Boolean);
      calls.push({lines, hints: lines.filter((l) => / \{TM: /.test(l)).length, user: o.user});
      const text = lines.map((l) => { const i = l.indexOf('|'); return l.slice(0, i) + '|' + l.slice(i + 1).replace(/\s*\{TM:[^}]*\}$/, '').replace(/^((?:\u27e6\d+\u27e7)*)/, '$1ת: '); }).join('\n');
      if (o.onText) o.onText(text + '\n');                     // as a streaming answer
      return {text, provider: 'gemini', model: 'stub'};
    };
    const KNOWN = ['The shop opens at nine.', 'The rain stopped an hour ago.', 'The dog is in the garden.', 'The soup is too hot.', 'The phone rang twice.',
      'The car would not start.', 'The lights went out.', 'The door was already open.', 'The letter arrived on Monday.', 'The cake is in the oven.'];
    const NEW = ['The river was cold.', 'The roof needs fixing.', 'The bridge is closed.', 'The train left early.', 'The bread is fresh.',
      'The house was empty.', 'The road is wet.', 'The music was loud.', 'The tea is ready.', 'The film starts soon.'];
    await store.learn(KNOWN.map((s, i) => ({s, t: 'קיים ' + i, src: 'en', dst: 'he', level: 2, kind: 'hu', ti: 'old'})));
    const lines = [];
    for (let i = 0; i < 10; i++) lines.push(KNOWN[i], '<i>' + NEW[i] + '</i>');
    const seen = [];
    let prov = null;
    const run = async (ti) => { calls.length = 0; seen.length = 0; return AI.translateLines(lines, 'he', {src: 'en', titleId: ti, onLine: (i) => seen.push(i), onProvider: (p, m, f) => { prov = [p, m, f]; }}); };
    let out = await run('title-1');
    eq(loaded, ['tmem.js'], 'the first translation loaded tmem.js (once)');
    delete globalThis.TN;
    const sentLines = calls.reduce((a, c) => a + c.lines.length, 0);
    eq(sentLines, 10, 'run 1: only the 10 missing lines went to the API (20 asked)');
    ok(calls.every((c) => c.lines.every((l) => !/^\d+\|The (shop|rain|dog|soup|phone|car|lights|door|letter|cake)/.test(l))), 'no stored line was sent');
    eq(out[0], 'קיים 0', 'a stored line in its place');
    eq(out[1], '<i>ת: The river was cold.</i>', 'an AI line in its place, its tags back');
    eq(seen.length, 20, 'every line reached onLine (the store\'s at once)');
    eq(prov && prov[0], 'gemini', 'the provider of the AI part is reported');
    await new Promise((res) => setTimeout(res, 10));
    const u1 = store.stats().session;
    // run 2, another title: the AI lines of run 1 were seen once -> sent again, with the earlier translation as a hint
    out = await run('title-2');
    eq(calls.reduce((a, c) => a + c.lines.length, 0), 10, 'run 2: the 10 lines learned once from the AI go again ...');
    eq(calls.reduce((a, c) => a + c.hints, 0), 10, '... each with its hint');
    ok(/TRANSLATION MEMORY/.test(calls[0].user), 'the hint rules are in the prompt');
    await new Promise((res) => setTimeout(res, 10));
    // run 3: the same AI translation in two titles -> trusted; nothing goes to the API
    out = await run('title-3');
    eq(calls.length, 0, 'run 3: every line from the store, no API call');
    eq(prov && prov[0], 'tm', 'the provider is the memory');
    eq(out[1], '<i>ת: The river was cold.</i>', 'the stored AI line, tags restored');
    const st = store.stats().session;
    ok(st.direct === 10 + 10 + 20 && st.api === 10 + 10 && u1.api === 10, 'counted: ' + JSON.stringify(st));
    ok(st.saved > 0, 'tokens saved estimated: ' + st.saved);
    // the switch off: everything goes to the API, as before
    CFG = {tm_on: '0'};
    await run('title-4');
    eq(calls.reduce((a, c) => a + c.lines.length, 0), 20, 'off: all 20 lines go to the API');
    CFG = {};
    console.log('TMEM REUSE: run 1 ' + (20 - 10) + '/20 from the store, run 2 10/20 (+10 hinted), run 3 20/20; session ' + JSON.stringify({direct: st.direct, api: st.api, saved: st.saved}));
  }

  console.log('TMEM OK ' + n);
})().catch((e) => { console.error(e && e.stack || e); process.exit(1); });
