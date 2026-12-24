'use strict';
// 24/12/2026 (11.15 draft): web/tlib.js - the shared translation library layer (OFF by default) - and worker/tlib.js
// (the D1 routes, not deployed; run here on node:sqlite through a D1-shaped adapter). Node only, no network, no keys.
//   node src/qa/web/t_tlib_2412.js
// 1 the shared key = the Python importer's key (src/tools/tlib/harvest_pairs.py), the title hash = tmem.js's
// 2 the quality rule (measured): once -> hint; 2 titles agreeing -> direct; speaker / listener lines only with their tags
// 3 store: pairs -> lookup; packs: import (bad input rejected, keys recomputed), export (tmem's good lines only), to tmem
// 4 series sheet: episode 1's names / genders reach episode 2's aictx Context
// 5 pivots: Arabic / Russian / French ... detectors, shift + 25/23.976 stretch, alignment, majority, annotate (only '?')
// 6 the engine hook: off -> never called; on -> text lines get the pivot genders before the translation call
// 7 worker/tlib.js on SQLite: token, push merge, query, variant cap, sheet merge, title file levels, bad input
// 8 the importer: a Hebrew + English subtitle of one release (shifted 1.5 s) -> a pack -> hints on a device
const assert = require('assert');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
globalThis.self = globalThis;
globalThis.__tnNoIdb = true;
const realFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error('no network in this test'); };

const TL = require(path.join(WEB, 'tlib.js'));
const C = TL.core;
let n = 0;
const ok = (c, what) => { n++; assert.ok(c, what); };
const eq = (a, b, what) => { n++; assert.deepStrictEqual(a, b, what); };
let CFG = {};
const cfg = (k) => (CFG[k] == null ? '' : String(CFG[k]));
const cfgSet = (k, v) => { CFG[k] = v; };
const mk = (o) => TL.create(Object.assign({idb: false, cfg, cfgSet}, o || {}));

(async () => {
  // ------------------------------------------------------------ 1. key / hash parity with the Python importer
  {
    const PY = [['<i>Hello,  WORLD!</i>', 'hello world !'], ['- What?!', 'what ?'], ['I told you 3 times.', 'i told you {d} times'],
      ['[door slams] Where is she?', 'where is she ?'], ['\u266a la la \u266a Okay.', 'okay'], ['\u201cDon\u2019t\u201d go\u2026', "don't go"],
      ['Ça va ? Très bien.', 'ça va très bien'], ["It's 9:30, Mr. O'Neil!", "it's {d} {d} mr o'neil !"], ['שָׁלוֹם, מה?', 'שלום מה ?']];
    for (const [s, k] of PY) eq(C.key(s), k, '1: key("' + s + '") = the importer\'s');
    eq(C.hash('tv:1399:1:1'), '5hz995', '1: title hash = harvest_pairs.fnv36 = tmem.js hash');
    eq(C.seriesOf('tv:1399:2:5'), 'tv:1399', '1: series of an episode');
    eq(C.flagsOf(C.key('Are you sure?')).indexOf('2') >= 0, true, '1: "you" -> depends on the listener');
    eq(C.flagsOf(C.key('Thank you.')), '', '1: "thank you" is neutral in Hebrew');
    ok(!C.heOk('Hello there', 'Hello there'), '1: an echo is no translation');
    ok(!C.heOk('I need to go now, really', 'כן'), '1: far too short for a long line');
    ok(C.heOk('I need to go now.', 'אני צריך ללכת עכשיו.'), '1: a normal Hebrew line');
  }
  // ------------------------------------------------------------ 2. the quality rule
  {
    const e = (k, v) => ({k, f: C.flagsOf(k), v});
    eq(C.quality(e('it s true', [{t: 'זה נכון', src: 'hu', n: 1, ts: ['a']}])).why, 'once', '2: one title -> a hint only');
    const two = C.quality(e('it s true', [{t: 'זה נכון', src: 'hu', n: 3, ts: ['a', 'b']}]));
    ok(two.direct && two.direct.t === 'זה נכון', '2: two titles agree -> direct');
    const split = C.quality(e('okay', [{t: 'בסדר', src: 'hu', n: 3, ts: ['a', 'b']}, {t: 'אוקיי', src: 'hu', n: 3, ts: ['c', 'd']}]));
    eq(split.why, 'split', '2: two forms 50/50 -> no direct');
    const dep = e(C.key('Are you sure?'), [{t: 'אתה בטוח?', src: 'hu', n: 5, ts: ['a', 'b'], ag: 'm'}, {t: 'את בטוחה?', src: 'hu', n: 4, ts: ['c', 'd'], ag: 'f'}]);
    eq(C.quality(dep, {}).direct, null, '2: "Are you sure?" without the listener -> never direct');
    eq(C.quality(dep, {ag: 'f'}).direct.t, 'את בטוחה?', '2: ... with a woman listening -> the feminine form');
    eq(C.quality(dep, {ag: 'm'}).direct.t, 'אתה בטוח?', '2: ... with a man -> the masculine form');
    eq(C.quality(e('it s true', [{t: 'זה נכון', src: 'hu', n: 3, ts: ['a', 'b'], bad: 2}])).why, 'bad', '2: corrected more than confirmed -> not used');
    const mv = C.mergeVariants([{t: 'זה נכון.', src: 'ai', n: 1, ts: ['a']}], [{t: 'זה נכון', src: 'hu', n: 2, ts: ['b']}]);
    ok(mv.length === 1 && mv[0].n === 3 && mv[0].src === 'hu' && mv[0].ts.length === 2, '2: merge: punctuation apart the same variant, counts add, human wins');
  }
  // ------------------------------------------------------------ 3. store, lookup, packs, tmem
  {
    CFG = {tlib_on: '1'};
    const L = mk();
    eq(L.addPairs([{s: "It's true.", t: 'זה נכון.', src: 'hu', ti: 'tv:1:1:1'}, {s: 'It is TRUE', t: 'xx', src: 'hu'}, {s: "It's true!", t: 'זה נכון!', src: 'hu', ti: 'tv:2:1:1'}]), 2, '3: Latin "translation" refused');
    L.addPairs([{s: "It's true.", t: 'זה נכון', src: 'pc', ti: 'tv:3:1:1'}]);
    const got = await L.lookup(["<i>It's true.</i>", "It's true!", 'Unknown line'], {});
    ok(got.length === 2 && got[0].direct && got[0].text === 'זה נכון.' && got[0].i === 0, '3: a known line from 2 titles -> direct, tags and case apart');
    ok(got[1].direct === false && got[1].why === 'once', '3: "!" is another line (seen once) -> hint');
    const pk = await L.exportPack({});
    ok(pk.kind === 'tlib-pack' && pk.entries.length === 2 && !JSON.stringify(pk).includes('tv:1:1:1'), '3: export: titles only hashed');
    const L2 = mk();
    const r = await L2.importPack(JSON.parse(JSON.stringify(pk)));
    ok(r.entries === 2 && (await L2.lookup(["It's true"], {}))[0].direct, '3: import -> the same answers on another device');
    eq((await L2.importPack({kind: 'x'})).error, 'format', '3: not a pack -> refused');
    const bad = await L2.importPack({v: 1, kind: 'tlib-pack', pair: 'en>he', entries: [{s: 'Hi', v: [{t: '<script>alert(1)</script>'}]}, {k: 'x'.repeat(500), v: [{t: 'שלום'}]}, null]});
    eq(bad.entries, 0, '3: hostile / oversized entries refused (' + bad.rejected + ')');
    const forged = await L2.importPack({v: 1, kind: 'tlib-pack', pair: 'en>he', entries: [{k: 'totally different key', s: 'Good night.', v: [{t: 'לילה טוב', src: 'hu', n: 2, ts: ['a', 'b']}]}]});
    ok(forged.entries === 1 && (await L2.lookup(['Good night'], {}))[0].text === 'לילה טוב', '3: the key is recomputed from the line (a pack cannot file a line under another key)');
    // to tmem: only what passes the rule, as human / reviewed, with its tags
    const learned = [];
    globalThis.TNTMem = {learn: async (xs) => { learned.push(...xs); return xs.length; }};
    const L3 = mk();
    const r3 = await L3.importPack({v: 1, kind: 'tlib-pack', pair: 'en>he', entries: [
      {s: 'Are you sure?', v: [{t: 'את בטוחה?', ag: 'f', src: 'hu', n: 3, ts: ['a', 'b']}, {t: 'אתה בטוח?', ag: 'm', src: 'hu', n: 3, ts: ['c', 'd']}]},
      {s: 'Not again.', v: [{t: 'לא שוב.', src: 'hu', n: 1, ts: ['a']}]}]}, {toTmem: true});
    ok(r3.toTmem === 2 && learned.every((x) => x.kind === 'hu' && x.level >= 2) && learned.some((x) => x.ag === 'f') && !learned.some((x) => x.s === 'Not again.'), '3: tmem gets the 2 tagged forms, not the line seen once');
    // export from tmem: only good lines (level >= 2 / human), numbers filled, name slots and 'bad' left out
    const ents = new Map([
      ['a', {p: 'en>he', k: 'x', s: 'I have 3 kids.', v: [{t: 'יש לי {D1} ילדים.', src: 'ai', lv: 2, ts: ['q'], c: 2, sg: 'm'}]}],
      ['b', {p: 'en>he', k: 'y', s: 'Hello, Walter.', v: [{t: 'שלום, {N1}.', src: 'ai', lv: 3, ts: ['q']}]}],
      ['c', {p: 'en>he', k: 'z', s: 'Fine.', v: [{t: 'בסדר.', src: 'ai', lv: 1, ts: ['q']}, {t: 'טוב.', src: 'hu', lv: 2, ts: ['r'], bad: 2, ok: 0}]}]]);
    globalThis.TNTMem = {_ents: ents};
    const L4 = mk();
    const p4 = await L4.exportPack({fromTmem: true});
    ok(p4.entries.length === 1 && p4.entries[0].v[0].t === 'יש לי 3 ילדים.' && p4.entries[0].v[0].sg === 'm', '3: export from tmem: only the good line, the number filled in');
    delete globalThis.TNTMem;
  }
  // ------------------------------------------------------------ 4. series sheet across episodes
  {
    CFG = {tlib_on: '1'};
    const X = require(path.join(WEB, 'aictx.js'));
    const mem = {};
    globalThis.localStorage = {getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }};
    const L = mk();
    const ep1 = new X.Context({title: 'Show', cast: [{character: 'Mara Lin', gender: 1}]}, 'tv:77:1:1');
    ep1.learn('Walter', 'וולטר'); ep1.setSheet([{spk: 'A', name: 'Jesse', g: 'm'}]);
    L.learnSheet(ep1, 'tv:77:1:1');
    const ep2 = new X.Context({title: 'Show', cast: []}, 'tv:77:1:2');
    ok(!('Walter' in ep2.gloss), '4: aictx alone: episode 2 starts with an empty glossary (its key is the episode)');
    const nAp = L.applySheet(ep2, 'tv:77:1:2');
    ok(nAp >= 3 && ep2.gloss.Walter === 'וולטר', '4: the series sheet gives episode 2 the spelling');
    const blk = ep2.block();
    ok(/Mara \(woman\)/.test(blk) && /Jesse \(man\)/.test(blk), '4: and the genders, in the model\'s context block');
    eq(L.applySheet(new X.Context({}, 'tv:99:1:1'), 'tv:99:1:1'), 0, '4: another series gets nothing');
    const m1 = L.mergeSheet('tv:77', {names: {Walter: {he: {'וולטר': 2, 'ואלטר': 1}}, '<b>': {he: {'x': 1}}}});
    ok(m1.names.Walter.he['וולטר'] === 3 && !m1.names['<b>'], '4: merge adds counts, refuses junk names');
    delete globalThis.localStorage;
  }
  // ------------------------------------------------------------ 5. pivots
  {
    const D = C.detect;
    const cases = [
      ['ar', 'ألا تقلقين من أنك أم فظيعة؟', {ag: 'f'}], ['ar', 'أنا آسفة يا ريمي', {sg: 'f'}], ['ar', 'أنا آسف.', {sg: 'm'}], ['ar', 'أنت منزعج لأن', {ag: 'm'}],
      ['ru', 'Я должна была быть здесь.', {sg: 'f'}], ['ru', 'Ты расстроен из-за Хэин.', {ag: 'm', num: 'sg'}], ['ru', 'Чтоб я умер с ней.', {sg: 'm'}],
      ['ru', 'Я тебя тоже люблю.', {num: 'sg'}],
      ['fr', 'Je suis désolée.', {sg: 'f'}], ['fr', 'Tu es sûr ?', {ag: 'm', num: 'sg'}], ['es', '¿Ustedes vienen?', {num: 'pl'}], ['es', 'Estás furioso.', {ag: 'm', num: 'sg'}],
      ['it', 'Sono stanca.', {sg: 'f'}], ['pt', 'Obrigada!', {sg: 'f'}], ['de', 'Kommt ihr mit? Ich sehe euch.', {num: 'pl'}], ['de', 'Ich bin müde.', {}],
      ['ar', 'تمرين جيد', {}]];
    for (const [lg, t, want] of cases) eq(D(lg, t), want, '5: detect ' + lg + ' "' + t + '"');
    // shift + frame-rate stretch: a pivot made for a 25 fps release, 2.5 s later
    const en = [], pv = [];
    for (let i = 0; i < 120; i++) { const s = 10 + i * 7.3 + (i % 3) * 0.9; en.push({start: s, end: s + 2.2, text: 'Line ' + i}); }
    const k = 23.976 / 25;
    en.forEach((c, i) => pv.push({start: c.start * k + 2.5, end: c.end * k + 2.5, text: i === 40 ? 'Я должна идти.' : 'Строка ' + i}));
    const sh = C.estShift(en, pv);
    ok(Math.abs(sh.scale - k) < 1e-6 && Math.abs(sh.off - 2.5) < 0.15 && sh.share > 0.9, '5: shift ' + sh.off + ' s and stretch found (' + sh.share + ' matched)');
    const al = C.cueAlign(en, pv, sh);
    eq(al[40], 'Я должна идти.', '5: line 40 aligned to its pivot line');
    const other = en.map((c, i) => ({start: 3 + i * 11.1, end: 4 + i * 11.1, text: 'x'}));
    ok(C.estShift(en, other).share < 0.3, '5: another cut does not match (no tags from it)');
    const tags = C.pivotTags(en.slice(0, 50), [{lang: 'ru', cues: pv}, {lang: 'ar', cues: pv.map((c, i) => Object.assign({}, c, {text: i === 40 ? 'أنا آسف' : 'سطر'}))}]);
    eq(tags[40], {}, '5: two pivots disagree on the speaker -> no tag');
    const tags1 = C.pivotTags(en.slice(0, 50), [{lang: 'ru', cues: pv}]);
    eq(tags1[40], {sg: 'f'}, '5: one pivot -> its tag');
    // annotate: only the unknown is filled; off -> nothing
    CFG = {tlib_on: '1'};
    const L = mk();
    ok(L.setPivot('tv:5:1:1', pv, 'ru'), '5: a Russian pivot registered');
    ok(!L.setPivot('tv:5:1:1', pv.slice(0, 5), 'ar'), '5: a pivot of 5 lines is refused');
    const lines = en.map((c) => ({s: c.start, e: c.end, src: c.text, tags: '', sg: undefined, tg: undefined}));
    lines[41].sg = 'm';
    const pvb = pv.map((c, i) => Object.assign({}, c, {text: i === 41 ? 'Я должна идти.' : 'Строка ' + i}));
    const L2 = mk(); L2.setPivot('tv:5:1:1', pvb, 'ru');
    const filled = L2.annotate(lines, 'tv:5:1:1');
    ok(filled === 0 && lines[40].sg === undefined && lines[41].sg === 'm', '5: Gemini\'s gender is never overwritten');
    const lines2 = en.map((c) => ({s: c.start, e: c.end, src: c.text, tags: ''}));
    eq(L.annotate(lines2.slice(36, 44), 'tv:5:1:1'), 0, '5: sound mode, 8 lines heard: too few to trust a shift yet');
    eq(L.annotate(lines2, 'tv:5:1:1'), 1, '5: once enough lines were heard: one line tagged');
    eq([lines2[40].sg, lines2[40].tags], ['f', 'A:f>B:?'], '5: its tag in the engine\'s format');
    const lines3 = en.map((c) => ({s: c.start, e: c.end, src: c.text, tags: ''}));
    lines3[40].tags = 'C:?>D:m'; lines3[40].tg = 'm';
    L.annotate(lines3, 'tv:5:1:1');
    eq(lines3[40].tags, 'C:f>D:m', '5: the voices\' speaker ids and listener gender kept, only the unknown filled');
    CFG = {};
    eq(L.annotate(en.map((c) => ({s: c.start, e: c.end, src: c.text})), 'tv:5:1:1'), 0, '5: switched off -> nothing');
  }
  // ------------------------------------------------------------ 6. the engine hook (real subengine + ai.js, a fake Claude)
  {
    const KEYMOD = require(path.join(WEB, 'aikeys.js'));
    let ECFG = {claude_key: 'sk-ant-FAKE-claude-key-0000000000000'};
    globalThis.TNAiKeys = KEYMOD.make((k) => ECFG[k] || '', {get: () => ({}), set: () => {}});
    const AI = require(path.join(WEB, 'ai.js'));
    globalThis.TNAI = AI; AI._cfg = (k) => ECFG[k] || ''; AI._backoff = [1, 2]; AI._sleep = () => Promise.resolve();
    const users = [];
    globalThis.fetch = async (url, o) => {
      url = String(url);
      if (url.startsWith('https://api.anthropic.com/')) {
        const b = JSON.parse(o.body), user = b.messages[0].content;
        users.push(user);
        const body = String(user).split('\nLines:\n')[1] || '';
        const text = / => /.test(user) && !body ? 'NONE' : body.split('\n').filter(Boolean).map((l) => l.slice(0, l.indexOf('|')) + '|תרגום').join('\n');
        return new Response(JSON.stringify({type: 'message', role: 'assistant', content: [{type: 'text', text}], stop_reason: 'end_turn', usage: {input_tokens: 1, output_tokens: 1}}), {status: 200, headers: {'content-type': 'application/json'}});
      }
      return new Response('{}', {status: 404});
    };
    const cache = require(path.join(WEB, 'aicache.js'));
    const ENGINE = require(path.join(WEB, 'subengine.js'));
    class Cue { constructor(s, e, t) { this.startTime = s; this.endTime = e; this.text = t; } }
    const mkVideo = () => { const tracks = []; return {currentTime: 0, paused: true, ended: false, duration: 1200, textTracks: tracks, play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; },
      addTextTrack(kind, label, lang) { const t = {kind, label, language: lang, mode: 'disabled', cues: [], addCue(c) { this.cues.push(c); }, removeCue() {}}; tracks.push(t); return t; }}; };
    const flush = async (k) => { for (let i = 0; i < (k || 15); i++) await new Promise((r) => setImmediate(r)); };
    const textCues = []; for (let i = 0, t = 2; t < 400; i++, t += 3 + (i * 7) % 5) textCues.push({start: t, end: t + 2, text: i === 3 ? 'Are you sure?' : 'Text line ' + t});
    const pvCues = textCues.map((c) => ({start: c.start + 1.2, end: c.end + 1.2, text: c.text === 'Are you sure?' ? 'Ты уверена?' : 'Строка'}));
    const go = async (tl) => {
      users.length = 0;
      const E = ENGINE.create({ai: AI, af: null, cache, tl, every: () => () => {}, VTTCue: Cue});
      await E.start({video: mkVideo(), src: 'https://x/t.mp4', kind: 'file', lang: {src: 'en', dst: 'he'}, titleId: 'tv:42:1:' + Math.random().toString(36).slice(2, 6), textCues, hold: {maxMs: 15000}});
      for (let i = 0; i < 80 && !E.state().ready; i++) { E._tick(); await flush(4); await new Promise((r) => setTimeout(r, 5)); }
      const st = E.state(); E.stop(); return st;
    };
    CFG = {};
    const off = mk(); const spy = {a: 0}; const offT = Object.assign(Object.create(off), {annotate: (...x) => { spy.a++; return off.annotate(...x); }});
    const s0 = await go(offT);
    ok(s0.ready && spy.a === 0, '6: tlib off -> the engine never calls it (and still translates)');
    ok(!users.some((u) => /\[A:\?>B:f\]/.test(u)), '6: ... and no pivot tag goes to the model');
    CFG = {tlib_on: '1'};
    const on = mk();
    const s1 = await (async () => { on.setPivot = on.setPivot; return go(Object.assign(Object.create(on), {annotate: (lines, ti, ref) => { on.setPivot(ti, pvCues, 'ru'); return on.annotate(lines, ti, ref); }}))})();
    ok(s1.ready && users.some((u) => /\[A:\?>B:f\] Are you sure\?/.test(u)), '6: tlib on + a Russian pivot -> "Are you sure?" goes to the model tagged with a woman listening');
    globalThis.fetch = async () => { throw new Error('no network in this test'); };
  }
  // ------------------------------------------------------------ 7. worker/tlib.js on SQLite
  {
    let sqlite;
    try { sqlite = require('node:sqlite'); } catch (e) { sqlite = null; }
    if (!sqlite) { console.log('skip 7: node:sqlite missing (node >= 22.5)'); }
    else {
      const W = await import(path.join(__dirname, '..', '..', '..', 'worker', 'tlib.js'));
      const raw = new sqlite.DatabaseSync(':memory:');
      const stmt = (q, args) => ({q, args: args || [], bind(...a) { return stmt(q, a); },
        async all() { return {results: raw.prepare(q).all(...this.args)}; }, async first() { return raw.prepare(q).get(...this.args) || null; },
        async run() { raw.prepare(q).run(...this.args); return {success: true}; }});
      const DB = {prepare: (q) => stmt(q), async batch(list) { const out = []; for (const s of list) out.push(await s.run()); return out; }};
      W.tlibResetForTests();
      const TOK = 'test-token-0123456789abcdef';
      const env = {TLIB_DB: DB, TLIB_TOKEN: TOK};
      const call = (p, m, b, tok) => W.tlibRoute(new Request('https://w.dev' + p, {method: m, headers: {'x-tlib-token': tok == null ? TOK : tok, 'content-type': 'application/json'}, body: b ? JSON.stringify(b) : undefined}), env, p.split('?')[0]);
      eq((await W.tlibRoute(new Request('https://w.dev/tlib/q', {method: 'POST'}), {}, '/tlib/q')).status, 404, '7: no database / secret -> off (404)');
      eq((await call('/tlib/q', 'POST', {pair: 'en>he', keys: ['x']}, 'wrong-token-0123456789abcdef')).status, 403, '7: a wrong token -> 403');
      ok(!W.tokenOk('short', 'short'), '7: a short secret is never accepted');
      const k = C.key('Are you sure?');
      let r = await call('/tlib/push', 'POST', {pair: 'en>he', entries: [{k, s: 'Are you sure?', v: [{t: 'את בטוחה?', ag: 'f', src: 'hu', n: 2, ts: ['a']}, {t: 'hello', src: 'hu'}]}]});
      eq((await r.json()).n, 1, '7: push: the Latin "translation" is not stored');
      await call('/tlib/push', 'POST', {pair: 'en>he', entries: [{k, v: [{t: 'את בטוחה?', ag: 'f', src: 'pc', n: 1, ts: ['b']}, {t: 'אתה בטוח?', ag: 'm', src: 'ai', n: 1, ts: ['c']}]}]});
      r = await call('/tlib/q', 'POST', {pair: 'en>he', keys: [k, 'nothing here']});
      const j = await r.json();
      const f = j.entries[0].v.find((v) => v.ag === 'f');
      ok(j.entries.length === 1 && f.n === 3 && f.ts.join() === 'a,b' && f.src === 'hu' && j.entries[0].s === 'Are you sure?', '7: merged: counts 2+1, titles a+b, human kept');
      // a pulled answer imported on a device -> direct for a woman listener
      CFG = {tlib_on: '1'};
      const L = mk();
      await L.importPack({v: 1, kind: 'tlib-pack', pair: 'en>he', entries: j.entries});
      eq((await L.lookup(['Are you sure?'], {tags: [{ag: 'f'}]}))[0].text, 'את בטוחה?', '7: Worker -> device -> direct with the right tag');
      const many = []; for (let i = 0; i < 9; i++) many.push({t: 'גרסה ' + i, src: 'ai', n: 1, ts: [String(i)]});
      await call('/tlib/push', 'POST', {pair: 'en>he', entries: [{k: 'busy line', v: many}]});
      const j2 = await (await call('/tlib/q', 'POST', {pair: 'en>he', keys: ['busy line']})).json();
      ok(j2.entries[0].v.length <= 6, '7: at most 6 variants a key (' + j2.entries[0].v.length + ')');
      eq((await call('/tlib/push', 'POST', {pair: 'english', entries: []})).status, 400, '7: a bad pair -> 400');
      await call('/tlib/sheet?s=tv:77', 'POST', {names: {Walter: {he: {'וולטר': 1}, g: {m: 1}}, '<x>': {he: {'א': 1}}}});
      await call('/tlib/sheet?s=tv:77', 'POST', {names: {Walter: {he: {'וולטר': 1}}}});
      const sh = (await (await call('/tlib/sheet?s=tv:77', 'GET')).json()).sheet;
      ok(sh.names.Walter.he['וולטר'] === 2 && sh.names.Walter.g.m === 1 && !sh.names['<x>'], '7: sheet merged, junk refused');
      eq((await call('/tlib/sheet?s=../etc', 'GET')).status, 400, '7: a bad series id -> 400');
      await call('/tlib/title?ti=5hz995&pair=en>he', 'PUT', {lv: 2, cues: [{s: 1, e: 2, t: 'שלום'}]});
      const lo = await (await call('/tlib/title?ti=5hz995&pair=en>he', 'PUT', {lv: 1, cues: [{s: 1, e: 2, t: 'היי'}]})).json();
      const tt = await (await call('/tlib/title?ti=5hz995&pair=en>he', 'GET')).json();
      ok(lo.ok === false && tt.lv === 2 && tt.cues[0].t === 'שלום', '7: a whole-title file: a lower level never replaces a better one');
      const st = await (await call('/tlib/stats', 'GET')).json();
      ok(st.keys === 2 && st.sheets === 1 && st.titles === 1, '7: stats');
    }
  }
  // ------------------------------------------------------------ 8. the importer (python): a Hebrew + English pair of one release -> a pack
  {
    const cp = require('child_process');
    const py = cp.spawnSync('python3', ['-I', path.join(__dirname, '..', '..', 'tools', 'tlib', 'harvest_pairs.py'), 'dir', path.join(__dirname, 'fixtures', 'tlib'),
      '--out', path.join(require('os').tmpdir(), 'tlib_fixture_pack.json')], {encoding: 'utf8'});
    if (py.status !== 0) console.log('skip 8: python3 not available (' + (py.error ? py.error.code : py.status) + ')');
    else {
      const info = JSON.parse(py.stdout.trim().split('\n').pop());
      ok(info.pairs === 25, '8: all 25 lines paired across a 1.5 s shift');
      const pk = JSON.parse(require('fs').readFileSync(path.join(require('os').tmpdir(), 'tlib_fixture_pack.json'), 'utf8'));
      CFG = {tlib_on: '1'};
      const L = mk();
      const r = await L.importPack(pk);
      ok(r.entries === 25 && JSON.stringify(pk).indexOf('tv:900') < 0, '8: imported; the title only hashed (' + pk.entries[0].v[0].ts[0] + ' = ' + C.hash('tv:900:1:1') + ')');
      eq(pk.entries[0].v[0].ts[0], C.hash('tv:900:1:1'), '8: Python hash = JS hash');
      const h = await L.lookup(['Are you sure?', 'Good night.'], {tags: [{ag: 'f'}, {}]});
      ok(h.length === 2 && h.every((x) => !x.direct), '8: one release only -> hints, never direct (seen in 1 title)');
    }
  }
  globalThis.fetch = realFetch;
  console.log('t_tlib_2412: all ' + n + ' checks passed');
})().catch((e) => { console.error('FAIL', e && e.stack || e); process.exit(1); });
