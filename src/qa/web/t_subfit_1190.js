'use strict';
// node src/qa/web/t_subfit_1190.js - 11.19.0 (owner, 31/12): the subtitle order of every playback. A Hebrew subtitle found in
// the sources is checked by the AI against what the video says: right -> corrected while it plays, of another film -> the
// next one, none -> the AI makes it. Part 1 subfit.js, part 2 a file without an id (subs.js), part 3 the language the AI
// translates from, part 4 the real player functions, cut out and run with mocks. No network, no DOM.
const assert = require('assert'), fs = require('fs'), path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const F = require(path.join(WEB, 'subfit.js'));
const flush = async (k) => { for (let i = 0; i < (k || 60); i++) await new Promise((r) => setImmediate(r)); };
const cue = (s, text, e) => ({s, e: e || s + 2, text});
const talk = (from, k, w) => Array.from({length: k}, (_, i) => cue(from + i * 4, (w || 'אני הולך הביתה עכשיו') + ' ' + i));

(async () => {
  // ---- 1. the stretch, the verdict, the corrections
  const cs = [cue(5, 'כן'), cue(60, 'לא')].concat(talk(120, 12), talk(400, 12));
  eq([F.window(cs, 0).a, F.window(cs, 0).b], [118, 163], 'the first stretch with enough talk');
  eq(F.window(cs, 0, {skip: [{a: 118, b: 163}]}).a > 163, true, 'the next one after it');
  eq(F.window([cue(1, 'א')], 0), null, 'no talk: nothing to compare');
  const H = talk(120, 8, 'I am going home now'), L = talk(110, 10);
  const pairs = [[1, 1], [2, 2], [4, 4], [6, 6]];
  eq(F.verdict({fit: 'yes', pairs}, H, L), {fit: 'yes', off: 10, n: 4}, 'pairs that agree on one shift: right');
  eq(F.verdict({fit: 'yes', pairs: []}, H, L).fit, 'unsure', 'a bare yes proves nothing');
  eq(F.verdict({fit: 'yes', pairs: [[1, 9], [2, 1], [8, 2]]}, H, L).fit, 'unsure', 'pairs that say different shifts: in doubt');
  eq(F.verdict({fit: 'no', pairs: []}, H, L).fit, 'no', 'enough talk and nothing the same: not of this video');
  eq(F.verdict({fit: 'no', pairs: []}, H.slice(0, 3), L).fit, 'unsure', 'too little heard: never thrown away');
  eq(F.verdict({fit: 'no', pairs}, H, L).fit, 'yes', 'a no against its own pairs');
  eq(F.verdict(null, H, L).fit, 'unsure', 'no answer');
  eq(F.parse('```json\n{"fit":"no","pairs":[]}\n```').fit, 'no', 'the JSON inside a fence');
  ok(F.okFix('אני הולחת הביתה', 'אני הולכת הביתה', 'he'), 'a spelling mistake');
  ok(!F.okFix('אני הולכת הביתה', 'מחר נצא כולנו לטיול ארוך', 'he'), 'another sentence is refused');
  ok(!F.okFix('יש לי 3 אחים', 'יש לי 4 אחים', 'he'), 'a number never changes');
  ok(!F.okFix('<i>שלום לך</i>', 'שלום לכם', 'he'), 'the tags stay');
  ok(F.okFix('Good morning', 'בוקר טוב', 'he') && !F.okFix('שלום לכולם', 'hello all', 'he'), 'a line left in English is translated, never the other way');
  eq(F.parseFix('2|שורה ¶ שנייה\nblah\n9|x', 3), {1: 'שורה\nשנייה'}, 'only the numbered lines');
  { const list = Array.from({length: 60}, (_, i) => ({startTime: 10 + i * 5, endTime: 12 + i * 5, text: 'אני הולחת הביתה ' + i})), asked = [];
    let now = 0, tick = null, live = true;
    const P = F.proof({cues: () => list, clock: () => now, alive: () => live, playing: () => true, lang: 'he'}, {every: (fn) => { tick = fn; return () => { tick = null; }; },
      ai: {text: async (o) => { asked.push(o.user); now = 10.5; return {text: '1|אני הולכת הביתה 0\n2|אני הולכת הביתה 1\n3|משהו אחר לגמרי שלא נאמר'}; }}});
    await P.step();
    eq([list[0].text, list[1].text, list[2].text], ['אני הולחת הביתה 0', 'אני הולכת הביתה 1', 'אני הולחת הביתה 2'], 'corrected ahead; the line on screen and a rewritten one stay');
    await P.step();
    eq(asked.length, 1, 'nothing more to do yet: the lines after the first 40 wait until they are near');
    now = 150; await P.step(); eq(asked.length, 2, 'the next lines when the viewer comes near'); ok(!/ 1\n/.test(asked[1].split('Lines:')[1]), 'no line is sent twice');
    live = false; await P.step(); eq(tick, null, 'another subtitle: it stops'); }
  { let k = 0; const P = F.proof({cues: () => [{startTime: 20, endTime: 22, text: 'שלום'}], clock: () => 0, lang: 'he'}, {every: () => () => {}, ai: {text: async () => { k++; throw new Error('quota'); }}});
    for (let i = 0; i < 6; i++) await P.step(); eq(k, 3, 'an outage: three tries and it leaves the subtitle as it is'); }

  // ---- 2. a file without an id
  const S = require(path.join(WEB, 'subs.js'));
  eq(S.nameParts('The.Show.2019.S02E05.1080p.WEB-DL.mkv'), {type: 'tv', title: 'The Show', year: '2019', season: 2, episode: 5}, 'an episode');
  eq(S.nameParts('Heat (1995) 1080p BluRay.mkv'), {type: 'movie', title: 'Heat', year: '1995'}, 'a film');
  eq(S.nameParts('2012.2009.1080p.mkv'), {type: 'movie', title: '2012', year: '2009'}, 'a film named like a year');
  eq(S.nameParts('holiday video.mp4'), null, 'a private video: nothing is searched');
  const urls = [];
  S._fetch = async (u) => { urls.push(u); return {ok: true, json: async () => ({metas: [{id: 'tt9', name: 'Heat Wave', releaseInfo: '1995'}, {id: 'tt0113277', name: 'Heat', releaseInfo: '1995'}]})}; };
  const q = await S.ident({release: 'Heat (1995) 1080p BluRay.mkv', title: 'x'});
  eq([q.imdb, q.type, q.title], ['tt0113277', 'movie', 'Heat'], 'only the exact name');
  await S.ident({release: 'Heat (1995) 720p.mkv'}); eq(urls.length, 1, 'asked once');
  eq((await S.ident({release: 'Heat (1950) x.mkv'})).imdb, undefined, 'another year: no guess');
  eq((await S.ident({imdb: 'tt5', title: 'Heat (1995)'})).imdb, 'tt5', 'an id is kept');
  { S._fetch = async () => ({ok: true, json: async () => ({subtitles: [{lang: 'spa', url: 'https://a/1'}, {lang: 'spa', url: 'https://a/2'}, {lang: 'spa', url: 'https://a/3'}, {lang: 'fre', url: 'https://a/4'}]})});
    const l = await S._internal.SOURCES.osfree.find({type: 'movie', imdb: 'tt1', lang: 'he'}); eq(l.map((x) => x.lang), ['es', 'es', 'fr'], 'no Hebrew or English: the other languages, two of each'); }
  eq(S.pickAuto([{lang: 'he', source: 'wizdom', bad: true}, {lang: 'he', source: 'ktuvit'}], 'he').length, 1, 'one found wrong is not picked again');

  // ---- 3. the language to translate from
  const P = require(path.join(WEB, 'player.js')), E = P.srcEase;
  ok(E({}, 'en', '') > E({score: 1}, 'fr', ''), 'English when the spoken language is not known');
  ok(E({}, 'es', 'es') > E({score: 1}, 'en', 'es') - 0.6 && E({}, 'es', 'es') > E({}, 'en', 'es'), 'the spoken European language before English');
  ok(E({}, 'en', 'ja') > E({}, 'ja', 'ja'), 'English before a far language');
  ok(E({score: 0.9}, 'en', '') > E({score: 0.1}, 'en', ''), 'the release that matches first');
  ok(P.fileTitle('Show.S01E02.mkv', '') && P.fileTitle('', 'Heat (1995)') && !P.fileTitle('video.mp4', 'my trip'), 'which files are searched by name');

  // ---- 4. the player
  const src = fs.readFileSync(path.join(WEB, 'player.js'), 'utf8');
  const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert.ok(i > 0 && j > i, a); return src.slice(i, j); };
  const code = cut("    const FIT_KEY = 'subs_fit';", '    async function pickSub(x, auto) {') + '\nreturn {subVerify, subFixOnly, fitMark, subStop};';
  const he = (label, good) => ({label, lang: 'he', source: 'wizdom', vtt: (good ? 'G' : 'B') + label, good});
  function world(o2) {
    const W = {log: [], picks: [], eng: 0, free: 0, proofs: 0, judged: [], store: o2.store || {}, cur: null, ear: 0, sync: null, dec: ''};
    const s = W.s = {live: false, embed: null, key: 'movie:1', extra: [], found: o2.found, pickSeq: 0, subSel: {kind: 'off'}, cleanup: [], autoSync: {stop() {}, done: Promise.resolve(null)},
      soundOf: async (a) => (o2.noSound ? null : {bytes: new Uint8Array(1), start: a})};
    const Fm = Object.assign({}, F, {canJudge: () => o2.noKey !== true, ear: async () => { W.ear++; return {cues: talk(2, 8, 'I am going home now')}; }, window: (c, at, x) => (x.skip.length < 3 ? {a: 100 * x.skip.length, b: 100 * x.skip.length + 45} : null),
      judge: async (x) => { W.judged.push(x.cues[0].text); if (o2.judgeFail) throw new Error('quota'); return o2.unsure ? {fit: 'unsure', off: 0, n: 0} : x.cues[0].text[0] === 'G' ? {fit: 'yes', off: o2.off || 0, n: 5} : {fit: 'no', off: 0, n: 0}; },
      proof: () => { W.proofs++; return {stop() { W.proofs--; }}; }});
    const put = (x) => { W.cur = x; s.subSel = {kind: 'found', ref: x}; };
    const S2 = {current: () => (W.cur ? {ref: W.cur, offset: 0} : null), syncPhase: () => 'unsure', setSync: (v, y) => { W.sync = y; }, find: async () => o2.late || []};
    const stub = {s, o: {title: 'Film'}, v: {currentTime: 5, paused: false, readyState: 4}, S: S2, G: {TNSubFit: Fm, TNAI: {keys: () => (o2.noKey ? {} : {gemini: 'x'})}}, TN: {get: (k, d) => W.store[k] || d, put: (k, x) => { W.store[k] = x; }, loadAi: async () => null, loadScript: async () => null},
      alive: () => true, isAiEntry: (x) => x.source === 'subs_ai', normL: (x) => x, aiDst: () => 'he', aiCfg: () => o2.mode || '', total: () => 3600, cueNow: () => 5, aiLog: (x) => W.log.push(x), t: (k) => k, flash: (x) => W.log.push(x), hasId: () => true, subQuery: () => ({}),
      vttCues: (x) => Array.from({length: 8}, (_, i) => ({start: 100 + i * 4, end: 102 + i * 4, text: x})), subImprove() {}, aiWanted: () => true, aiKeys: () => o2.noEngine !== true, ENG: () => (o2.noEngine ? null : {}), engStart: () => { W.eng++; W.cur = null; s.subSel = {kind: 'ai'}; return true; }, subsDecide: (d, w) => { W.dec = d + ' ' + w; }, paintAiB() {},
      aiTextSwitch: async () => { W.text = true; }, freeAuto: async () => { W.free++; return false; }, showingTrack: () => null,
      pickSub: async (x) => { W.picks.push(x.label); s.pickSeq++; put(x); W.api.subVerify(x); }, AbortController};
    W.api = new Function(...Object.keys(stub), code)(...Object.values(stub));     // eslint-disable-line no-new-func
    W.put = put;
    return W;
  }
  { const a = he('a', true), W = world({found: [a], off: 6.2}); W.put(a); await W.api.subVerify(a); await flush();
    eq([W.picks.length, W.eng, W.proofs, a.fit], [0, 0, 1, 'yes'], 'right: it stays and the corrections begin'); eq(W.sync && W.sync.offset, 6.2, 'the words say the shift the sync could not');
    const W2 = world({found: [a], store: W.store}); W2.put(a); await W2.api.subVerify(a); eq([W2.ear, W2.proofs], [0, 1], 'the same film again: not heard a second time'); }
  { const a = he('a', false), b = he('b', false), c = he('c', true), W = world({found: [a, b, c]}); W.put(a); await W.api.subVerify(a); await flush();
    eq([W.picks, W.eng, W.ear, a.bad, b.bad, W.proofs], [['c'], 0, 1, true, true, 1], 'of another film: the next one that fits, compared with the same words');
    const again = [he('a', false), he('c', true)]; W.api.fitMark(again); eq([again[0].bad, again[1].bad], [true, undefined], 'the next playback: not taken again'); }
  { const a = he('a', false), W = world({found: [a, {label: 'e', lang: 'en', vtt: 'G'}]}); W.put(a); await W.api.subVerify(a); await flush();
    eq([W.eng, W.dec, W.text, W.proofs], [1, 'ai nofit', true, 0], 'none fits: the AI makes it, from another language when there is one'); }
  { const a = he('a', false), W = world({found: [a], noEngine: true}); W.put(a); await W.api.subVerify(a); await flush();
    eq([W.free, W.cur, W.log.indexOf('pl_fit_doubt') >= 0], [1, a, true], 'nothing better can be made: it stays, and the viewer is told'); }
  { const a = he('a', false), W = world({found: [a], unsure: true}); W.put(a); await W.api.subVerify(a); eq([W.judged.length, W.picks.length, W.eng, W.proofs], [3, 0, 0, 1], 'in doubt in three places: nothing is replaced'); }
  { const a = he('a', false), W = world({found: [a], judgeFail: true}); W.put(a); await W.api.subVerify(a); eq([W.eng, a.bad], [0, undefined], 'the AI does not answer: nothing is replaced'); }
  { const a = he('a', false), W = world({found: [a], noKey: true}); W.put(a); await W.api.subVerify(a); eq([W.ear, W.eng, W.proofs], [0, 0, 0], 'no key: nothing is heard or sent'); }
  { const a = he('a', false), W = world({found: [a], mode: 'off'}); W.put(a); await W.api.subVerify(a); eq([W.ear, W.proofs], [0, 0], 'AI switched off: none of it'); }
  { const a = he('a', false), W = world({found: [a]}); W.put(a); await W.api.subFixOnly(a); eq([W.ear, W.eng, W.proofs], [0, 0, 1], 'the viewer\'s own pick is never replaced, only corrected'); }
  { const a = he('a', false), b = he('b', true), W = world({found: [a, b]}); W.put(a); const p = W.api.subVerify(a); W.s.pickSeq++; W.put(he('mine', true)); await p; await flush();
    eq([W.picks.length, W.eng], [0, 0], 'the viewer chose another one meanwhile: hands off'); }
  { const a = {label: 'Hebrew', lang: 'he', embedded: true}, W = world({found: []}); W.put(a); await W.api.subVerify(a); eq([W.ear, W.proofs], [0, 0], 'built-in Hebrew: the mechanism stops there'); }
  console.log('t_subfit_1190 OK (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
