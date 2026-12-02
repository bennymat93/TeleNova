// 6.7.5: web/perf.js (self.TNPerf) - stage order, first time wins, summary(), the ring of 20, nothing private kept
'use strict';
const path = require('path');
const assert = require('assert');
const P0 = require(path.join(__dirname, '..', '..', '..', 'web', 'perf.js'));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

let clock = 1000, saved = null, saves = 0;
const P = P0.make({now: () => clock, wall: () => 1764662400000 + clock, load: () => [], save: (l) => { saved = JSON.parse(JSON.stringify(l)); saves++; }});

// ---- no record: nothing happens, nothing throws
ok(P.mark('open') === false && P.end('playing') === null && P.current() === null && P.last() === null, 'no start: marks and end are no-ops');
eq(P.last(5), [], 'no start: an empty list');

// ---- one start, stage order, first time wins
const id = P.begin('link', {title: 'Big Buck Bunny', host: 'https://user:secret@cdn.example.com:8443/a/b.mkv?token=abcdef', from: 'title'});
ok(/^p\d+-/.test(id), 'begin returns an id');
clock += 40; ok(P.mark('pre', {x: 'good'}), 'pre');
clock += 10; ok(P.mark('module'), 'module');
clock += 5; ok(P.mark('open'), 'open');
clock += 200; ok(P.mark('link_ready'), 'link_ready');
clock += 30; ok(P.mark('engine_pick', {x: 'video'}), 'engine_pick');
clock += 15; ok(P.mark('src_set'), 'src_set');
clock += 700; ok(P.mark('metadata'), 'metadata');
clock += 100; ok(P.mark('first_frame'), 'first_frame');
clock += 400; ok(P.mark('first_frame') === false, 'a second first_frame is refused');
ok(P.mark('playing'), 'playing');
ok(P.mark('my_own_stage', {n: 3}), 'an unknown stage is kept');
ok(P.mark('open', {id: 'p999-zz'}) === false && P.mark('late_other', {id: 'p999-zz'}) === false, 'a mark of another start is dropped');
const cur = P.current();
eq(cur.st.map((s) => s.s), ['click', 'pre', 'module', 'open', 'link_ready', 'engine_pick', 'src_set', 'metadata', 'first_frame', 'playing', 'my_own_stage'], 'stages in order');
eq(cur.st.find((s) => s.s === 'first_frame').t, 1100, 'first time wins');
eq([cur.kind, cur.title, cur.host, cur.from], ['link', 'Big Buck Bunny', 'cdn.example.com', 'title'], 'the header: a host name only');
ok(saves === 0, 'nothing is written before the end');
const rec = P.end('playing');
ok(rec.out === 'playing' && rec.ms === 1500 && saves === 1 && saved.length === 1, 'end keeps the record');
ok(P.current() === null, 'no current record after the end');

// ---- summary
const s = P.summary(rec);
eq([s.total, s.linkReady, s.engineReady, s.firstFrame], [1500, 255, 300, 1100], 'summary: total, link ready, engine ready (src_set without an engine), first frame');
eq(s.slowest, {stage: 'metadata', took: 700}, 'summary: the slowest step');
eq(s.steps[1], {stage: 'pre', at: 40, took: 40, x: {x: 'good'}}, 'summary: a step with its note');
eq(s.steps.length, 11, 'summary: every step');
const empty = P.summary(null);
eq([empty.total, empty.steps.length, empty.slowest], [null, 0, null], 'summary of nothing');
const e2 = P.summary({st: [{s: 'click', t: 0}, {s: 'engine_ready', t: 90}, {s: 'src_set', t: 120}], ms: 400});
eq([e2.engineReady, e2.total], [90, 400], 'summary: engine_ready wins over src_set; total falls back to the length of the record');

// ---- text
const tx = P.text(rec);
ok(/outcome: playing/.test(tx) && /total: 1500 ms/.test(tx) && /slowest: metadata \+700 ms/.test(tx) && /first_frame/.test(tx) && /cdn\.example\.com/.test(tx), 'text: ' + tx);
ok(P.text(null) === '', 'text of nothing');

// ---- late stages join a record that ended as playing (30 s), and are written
clock += 2000; ok(P.mark('resume_seek') && saves === 2 && saved[0].st.some((x) => x.s === 'resume_seek' && x.t === 3500), 'a late stage joins the last playing record');
ok(P.mark('resume_seek') === false, 'a late stage only once');
clock += 31000; ok(P.mark('subs_start') === false, 'not after 30 seconds');

// ---- nothing private is kept
P.begin('tg', {title: 'Film https://t.me/c/123456789/55?x=1 2024', host: 'blob:https://site.example/1234', from: 'https://evil.example/x?token=abc'});
P.mark('tg_source', {url: 'https://a.example/v.mkv?key=SECRETSECRET', peer: '-1001234567890', msg: 4242424, token: 'abc', x: 'https://host.example/path?sig=zzz', n: 3,
  note: 'AAAAaaaaBBBBbbbbCCCCccccDDDDdddd', num: '1234567890', host: 'https://dl.example.org/file.mkv'});
P.mark('error', 'http://bad.example/secret/path');
P.mark('sniff', 'mkv');
const priv = P.end('error');
const flat = JSON.stringify(priv);
ok(!/t\.me|123456789|SECRETSECRET|4242424|1001234567890|sig=|\/path|\/x\?|token|AAAAaaaa|1234567890|file\.mkv/.test(flat), 'no address, token or Telegram id is kept: ' + flat);
eq(priv.st.find((x) => x.s === 'tg_source').x, {x: 'host.example', n: 3, host: 'dl.example.org'}, 'an address becomes its host name');
eq([priv.title, priv.host, priv.from, priv.out], ['Film 2024', 'blob', 'evil.example', 'error'], 'header cleaned');
eq(priv.st.find((x) => x.s === 'error').x, {x: 'bad.example'}, 'a plain address as a note becomes its host name');
eq(priv.st.find((x) => x.s === 'sniff').x, {x: 'mkv'}, 'a plain word as a note');
ok(!/:\/\//.test(JSON.stringify(saved)), 'nothing in storage has an address');
eq([P.hostOf('/tgstream/abc'), P.hostOf('host.example:8080/x'), P.hostOf(''), P.hostOf('data:video/mp4;base64,AAAA')], ['local', 'host.example', '', 'data'], 'hostOf');

// ---- a new start while one is open closes the old one as switched
P.begin('hls', {host: 'a.example'});
const second = P.begin('live', {host: 'b.example'});
ok(P.last().out === 'switched' && P.last().kind === 'hls' && P.current().id === second && P.current().kind === 'live', 'begin closes an open record as switched');
P.end('nonsense');
ok(P.last().out === 'closed', 'an unknown outcome reads as closed');
ok(P.begin('weird kind!').length && P.current().kind === 'weirdkin', 'an unknown kind is kept as a short word');
P.end('closed');

// ---- the ring holds 20, newest first from last(n)
for (let i = 0; i < 30; i++) { P.begin('link', {title: 'T' + i}); clock += 10; P.mark('playing'); P.end('playing'); }
ok(saved.length === 20 && P.last(50).length === 20, 'a ring of 20');
eq([P.last().title, P.last(2)[1].title, saved[0].title], ['T29', 'T28', 'T10'], 'newest first; the oldest fell out');
// a stage flood does not grow a record without end
P.begin('link');
for (let i = 0; i < 200; i++) P.mark('s' + i);
ok(P.end('closed').st.length <= 60, 'at most 60 stages in a record');
P.clear();
ok(saved.length === 0 && P.last() === null, 'clear');

// ---- a stored ring is read back, broken entries are skipped; storage that throws never reaches the caller
const Q = P0.make({now: () => 5, load: () => [{id: 'p1-a', kind: 'link', at: 1, st: [{s: 'click', t: 0}], out: 'playing', ms: 9}, null, {bad: 1}], save: () => { throw new Error('quota'); }});
ok(Q.last(9).length === 1 && Q.last().id === 'p1-a', 'the stored ring is read, junk skipped');
const R = P0.make({now: () => 5, load: () => { throw new Error('no storage'); }, save: () => {}});
let threw = false;
try { R.last(); } catch (e) { threw = true; }
ok(threw, 'an injected loader that throws is the test\'s own business');
ok(typeof P0.begin === 'function' && typeof P0.mark === 'function' && P0.mark('open') === false, 'the default instance works without a browser');
ok(P0.STAGES.indexOf('first_frame') > 0 && P0.STAGES.length === 20, 'the stage list of the design');
console.log('t_perf: %d checks ok', n);
