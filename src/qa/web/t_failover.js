'use strict';
// node src/qa/web/t_failover.js - 6.7.4: the move to the next link inside the player.
//   1. sources.js linkChain: order, the cap of 5 links, no row twice, bad links noted once (with the reason), a
//      cancelled check gives the row back, the "(n/of)" numbers, rows whose check fails are skipped
//   2. sources.js playedWhy: a stand-in video recognised by its length against the runtime / the promised size
//   3. player.js keepAt: the position the next link starts at
//   4. the wiring, read from the source: the player asks o.links, sources.js hands a chain to player.open and writes
//      failures to the link-test cache
// No network, no browser. Ends with "t_failover OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const S = require(path.join(WEB, 'sources.js'));
const P = require(path.join(WEB, 'player.js'));
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

(async () => {
  // ------------------------------------------------------------ 1. linkChain
  const row = (id, more) => Object.assign({id, url: 'https://h.example/' + id + '.mp4'}, more);
  {
    const rows = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((x) => row(x));
    const bad = [], tries = [];
    const ch = S.linkChain({first: rows[0], rows: rows.slice(1), onBad: (r, why) => bad.push(r.id + ':' + why),
      resolve: async (r) => (r.id === 'c' ? {bad: 'placeholder'} : {url: r.url, size: 7})});
    eq([ch.n(), ch.of(), ch.current().id, ch.left()], [1, 5, 'a', 6], 'the link that plays is 1 of 5 (7 rows, the cap is 5)');
    const x = await ch.next('failed', {onTry: (i, of) => tries.push(i + '/' + of)});
    eq([x.row.id, x.url, x.size, x.n, x.of, tries.join()], ['b', rows[1].url, 7, 2, 5, '2/5'], 'the next row, with its source and "(2/5)"');
    eq(bad, ['a:failed'], 'the link that failed is noted with the reason');
    const y = await ch.next('failed', {onTry: (i, of) => tries.push(i + '/' + of)});
    eq([y.row.id, y.n, tries.join()], ['d', 4, '2/5,3/5,4/5'], 'a row whose check fails is skipped (it counts as a tried link)');
    eq(bad, ['a:failed', 'b:failed', 'c:placeholder'], 'the skipped row is noted with its own reason');
    const z = await ch.next('placeholder');
    eq([z.row.id, z.n, z.of], ['e', 5, 5], 'the fifth link');
    eq(await ch.next('failed'), null, 'the cap: five links in all, then nothing');
    eq(await ch.next('failed'), null, 'and it stays nothing');
    eq(bad, ['a:failed', 'b:failed', 'c:placeholder', 'd:placeholder', 'e:failed'], 'every failed link noted once, never twice');
    eq([ch.left(), [...ch.tried()].map((r) => r.id).join('')], [0, 'abcde'], 'f and g were never touched');
  }
  {
    // never a loop: a row listed twice, and the playing row listed again, are given once
    const a = row('a'), b = row('b'), c = row('c');
    const ch = S.linkChain({first: a, rows: [b, a, b, c], resolve: async (r) => ({url: r.url})});
    eq(ch.of(), 3, 'three different links');
    const got = [];
    for (let i = 0; i < 6; i++) { const x = await ch.next('failed'); got.push(x ? x.row.id : '-'); }
    eq(got.join(''), 'bc----', 'no row twice, no loop');
  }
  {
    // the links tried before this player opened count against the cap
    const rows = ['a', 'b', 'c', 'd'].map((x) => row(x));
    const ch = S.linkChain({first: rows[0], rows: rows.slice(1), used: 3, resolve: async (r) => ({url: r.url})});
    eq([ch.n(), ch.of()], [4, 5], 'the fourth link of five');
    eq((await ch.next('failed')).n, 5);
    eq(await ch.next('failed'), null, 'the cap counts the earlier tries');
  }
  {
    // cancel: the row that was being checked goes back, nothing is noted against it, the playing row stays
    const a = row('a'), b = row('b'), bad = [];
    let release = null;
    const ch = S.linkChain({first: a, rows: [b], onBad: (r, why) => bad.push(r.id + ':' + why), resolve: () => (release ? Promise.resolve({url: b.url}) : new Promise((res) => { release = () => res({url: b.url}); }))});
    const ctl = new AbortController();
    const p = ch.next('failed', {signal: ctl.signal});
    eq(await ch.next('failed'), null, 'one move at a time');
    ctl.abort(); release();
    eq(await p, null, 'a cancelled move gives nothing');
    eq([ch.current().id, ch.n(), ch.left(), bad.join()], ['a', 1, 1, 'a:failed'], 'the row is back in the queue, only the failed link is noted');
    const x = await ch.next('', {});
    eq([x.row.id, x.n], ['b', 2], 'and it can still be played by hand');
  }
  {
    // a check that throws is a bad link, not a crash; no reason = the link that plays is not blamed
    const a = row('a'), b = row('b'), c = row('c'), bad = [];
    const ch = S.linkChain({first: a, rows: [b, c], onBad: (r, why) => bad.push(r.id + ':' + why), resolve: async (r) => { if (r.id === 'b') throw new Error('x'); return {tg: {peer: 1, msg: 2}}; }});
    const x = await ch.next('');
    eq([x.row.id, x.tg, bad.join()], ['c', {peer: 1, msg: 2}, 'b:failed'], 'the thrower is skipped; the playing link is not blamed without a reason');
    ch.fail('failed'); ch.fail('failed');
    eq(bad.join(), 'b:failed,c:failed', 'fail() blames the link that plays now, once');
  }
  {
    // cancel while the check of the next row is still on its way (it never answers here): the move ends at once and
    // the row is back before anything else runs - "next link" right after Cancel must still find it
    const a = row('a'), b = row('b'), bad = [];
    const ch = S.linkChain({first: a, rows: [b], onBad: (r, why) => bad.push(r.id + ':' + why), resolve: () => new Promise(() => {})});
    const ctl = new AbortController();
    const p = ch.next('failed', {signal: ctl.signal});
    await new Promise((r) => setTimeout(r, 5));
    eq([ch.tried().has(b), ch.n()], [true, 2], 'while it is checked the row counts as tried');
    ctl.abort();
    eq(await p, null, 'the cancelled move does not wait for the check');
    eq([ch.tried().has(b), ch.n(), ch.left(), bad.join()], [false, 1, 1, 'a:failed'], 'the row is back, not tried, not blamed');
  }
  eq(S.CHAIN_MAX, 5, 'five links');

  // ------------------------------------------------------------ 2. playedWhy
  const MB = 1048576;
  eq(S.playedWhy({duration: 42, runtime: 120, want: 0, addon: true}), 'placeholder', '42 s for a 2 hour film');
  eq(S.playedWhy({duration: 42, runtime: 0, want: 4000 * MB, addon: true}), 'tiny', '42 s where 4 GB were promised');
  eq(S.playedWhy({duration: 42, runtime: 0, want: 0, addon: true}), '', 'nothing known: no verdict');
  eq(S.playedWhy({duration: 42, runtime: 120, want: 4000 * MB, addon: false}), '', 'only links that came through an add-on');
  eq(S.playedWhy({duration: 5400, runtime: 120, want: 4000 * MB, addon: true}), '', 'a film');
  eq(S.playedWhy({duration: 290, runtime: 22, want: 0, addon: true}), '', 'a short episode is not judged by a 5 minute clip (runtime under 20 minutes is not trusted)');
  eq(S.playedWhy({duration: 290, runtime: 45, want: 0, addon: true}), 'placeholder', 'under 5 minutes for a 45 minute episode');
  eq(S.playedWhy({duration: 600, runtime: 120, want: 4000 * MB, addon: true}), '', '10 minutes: not judged (a stand-in video is short)');
  eq([S.playedWhy({duration: Infinity, runtime: 120, addon: true}), S.playedWhy({duration: NaN, runtime: 120, addon: true}), S.playedWhy({duration: 0, runtime: 120, addon: true}), S.playedWhy()], ['', '', '', ''], 'live / unknown length');

  // ------------------------------------------------------------ 3. keepAt
  eq(P.keepAt({started: true, pos: 1234.5, want: 60}), 1234.5, 'the film played: the position reached');
  eq(P.keepAt({started: false, pos: 3, want: 600}), 600, 'nothing played yet: the position asked for (resume point / earlier move)');
  eq(P.keepAt({started: true, placeholder: true, pos: 12, want: 600}), 600, 'a stand-in video played: its own clock is not a position of the film');
  eq([P.keepAt({started: true, pos: 0, want: 0}), P.keepAt({started: false, pos: 9, want: -5}), P.keepAt()], [0, 0, 0], 'never negative, never NaN');

  eq([P.keepAt({started: true, pos: 0, want: 600, zero: true}), P.keepAt({started: false, pos: 0, want: 600, zero: true})], [0, 0], '"Start from beginning" stays the beginning on the next link');
  eq(P.keepAt({started: true, pos: 900, want: 600, zero: true}), 900, 'and once the film moved on, the position reached');
  // the failure may be this device's connection: nothing of the link answered
  eq([P.netDoubt({code: 2}), P.netDoubt({hls: 'network'}), P.netDoubt({code: 4, probe: {ok: false, status: 0}}), P.netDoubt({code: 2, probe: {ok: false, status: 0}})], [true, true, true, true], 'no answer at all: maybe the connection');
  eq([P.netDoubt({code: 2, probe: {ok: false, status: 404}}), P.netDoubt({code: 2, probe: {ok: false, status: 0, why: 'placeholder'}}), P.netDoubt({code: 2, probe: {ok: null}}), P.netDoubt({code: 2, probe: {ok: true}}),
    P.netDoubt({code: 4}), P.netDoubt({code: 3}), P.netDoubt()], [false, false, false, false, false, false, false], 'an answer of the link (also a bad one) is the link');
  // the subtitles that end with the link the player leaves
  eq([P.subsBound({source: 'ai_audio'}), P.subsBound({busy: true, embOn: true}), P.subsBound({embOn: true}), P.subsBound({source: 'opensubs'}), P.subsBound({source: 'subsrv'}), P.subsBound()],
    ['ai', 'ai', 'emb', '', '', ''], 'the AI that listens and the tracks of the file; an attached subtitle stays');

  // ------------------------------------------------------------ 4. the wiring
  const pj = fs.readFileSync(path.join(WEB, 'player.js'), 'utf8'), sj = fs.readFileSync(path.join(WEB, 'sources.js'), 'utf8');
  ok(/links: \{\s*next: \(why, opt\) => \(race \? chain\.next\(why, opt\)\.then\([^\n]*: chain\.next\(why, opt\)\),/.test(sj) && /judge: \(m\) =>/.test(sj) && /played: \(m\) =>/.test(sj) && /more: \(\) =>/.test(sj), 'sources.js hands o.links (next / judge / played / more) to player.open');
  ok(/const failRow = \(x, why\) => \{[\s\S]{0,3000}?\n      mem\.put\(k, false, why\); links\.put\(k, \{ok: false, status: 0\}\);/.test(sj), 'a failed link goes to the link memory and to the link-test cache');
  ok(/linkChain\(\{first: r, used: ctx\.tries \|\| 0, max: CHAIN_MAX, onBad: failRow,/.test(sj), 'the chain starts at the row that plays and counts the earlier tries');
  ok(/x\.status !== 'external' && x\.status !== 'torrent'/.test(sj), 'only links the player can start by itself are in the chain');
  ok(/let up = netUp\(\);/.test(pj) && /if \(!up\) \{ text = t\('pl_err_net'\); sub = ''; errCard\(kind, text, sub, at\); return; \}\s*(?:if \(\(k\.kind === 'dead'[^\n]*canFresh\(\)[^\n]*\s*)?if \(canSwitch\(\)\) \{/.test(pj) && /await switchLink\('failed', keep\)/.test(pj), 'player.js: a failed link moves on inside the player (not while offline)');
  ok(/netDoubt\(\{code: info\.code, hls: info\.hls, probe\}\) && o\.links && typeof o\.links\.online === 'function'/.test(pj) && /online: \(\) => netReach\(\),/.test(sj), 'a link that did not answer is blamed only when the internet is there');
  ok(/const at = pos0 > 0 \? pos0 : keepAt\(\{started: s\.started, pos: 0, want: wantAt\(\), zero: s\.zeroAsk\}\);/.test(pj), 'player.js: a link that failed before it started keeps the position it was asked for (engine, Retry)');
  ok(/subsUnbind\(\);.*\s*dropCompat\(\); dropEmbed\(\);\s*if \(s\.hls\) \{ try \{ s\.hls\.destroy\(\)/.test(pj) && /s\.aiAgain = b === 'ai';\s*s\.subsInit = false;/.test(pj), 'player.js: the subtitles of the file end with it and the next link looks for its own');
  ok(/showCard\(\{kind: 'switch', text: t\('pl_next_try'\), buttons: \[\{label: t\('pl_cancel'\), pri: true, act: cancelSwitch\}\]\}\)/.test(pj), 'player.js: the move can be cancelled');
  ok(/if \(s\.cardKind === 'switch'\) \{ cancelSwitch\(\); return; \}/.test(pj), 'player.js: Back cancels the move');
  ok(/if \(phCheck\(\)\) return;/.test(pj) && /on\(v, 'ended', \(\) => \{\s*if \(!alive\(\) \|\| s\.switching\) return;/.test(pj), 'player.js: a stand-in video never leaves a resume point or a watched mark');
  // 6.7.5: the same single way on for the new cases - a check that ran alongside (o.pre), an embedded player that gave
  // up, a link whose host the engine cannot read; the next link may be a file, a Telegram file or an embedded video
  ok(/function preBad\(why\) \{[\s\S]{0,900}?switchLink\(why, at\)\.then\(/.test(pj), 'player.js: o.pre "bad" moves on through switchLink');
  ok(/if \(kind === 'embed' && netUp\(\) && canSwitch\(\)\) \{[\s\S]{0,300}?await switchLink\('failed', keep\)/.test(pj), 'player.js: a failed embedded player moves on through switchLink');
  ok(/if \(!nx \|\| !\(nx\.url \|\| nx\.tg \|\| nx\.embed\)\)/.test(pj) && /setProbe\(nx\.probe\);/.test(pj) && /o\.embed = nx\.embed \|\| null; o\.probe = nx\.probe \|\| null; o\.pre = nx\.pre \|\| null;/.test(pj),
    'player.js: the next link brings its own kind, link test and running check');
  ok(/s\.linkGen\+\+;[^\n]*\n\s*perfMark\('switch', why\);\s*subsUnbind\(\);/.test(pj), 'player.js: a move ends the checks of the link it leaves (linkGen) before anything else');
  eq([P.keepAt({started: false, pos: 0, want: 600}), P.pickEngine({vd: {play: 'no', why: 'video'}, url: 'https://h/a.mkv', compat: true, cors: false})], [600, ['none']],
    'a link that never started keeps the position asked for; a "no" on a host without CORS has no engine (the next link)');
  // the short AI jobs of the catalogue (plots) and of the Telegram search (naming a film) ask for the fast model
  const cj = fs.readFileSync(path.join(WEB, 'catalog.js'), 'utf8'), tj = fs.readFileSync(path.join(WEB, 'tgsearch.js'), 'utf8');
  const aiCalls = (src) => src.split('\n').filter((l) => /A\.(?:text|translateLines)\(/.test(l));
  ok(aiCalls(cj).length >= 1 && aiCalls(cj).every((c) => /fast: true/.test(c)), 'catalog.js: every AI call passes fast: true');
  ok(aiCalls(tj).length >= 1 && aiCalls(tj).every((c) => /fast: true/.test(c)), 'tgsearch.js: every AI call passes fast: true');
  console.log('t_failover OK (' + n + ' checks)');
})().catch((e) => { console.error('FAIL', (e && e.stack) || e); process.exit(1); });
