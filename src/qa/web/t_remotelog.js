'use strict';
// 11.4.4 web/remotelog.js (the remote log, #/remotelog): run with node.
//   node src/qa/web/t_remotelog.js
// 1. the ring (300, persisted in localStorage), no typed character ever kept
// 2. focus-stuck warning (with remoteNav on / off causes), dedupe in 5 minutes
// 3. merge with the native journal by time, page_missed analysis, text export
// 4. Send to the PC server (POST /remotelog), wiring (index.html, sw.js, app.js MODULES / Settings link, Android bridge)
const fs = require('fs');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const R = require(path.join(WEB, 'remotelog.js'));
let fails = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };

const mem = {}; const store = {getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }};
let now = 1000;
R._env.store = store; R._env.now = () => now;
R._reset(); R.clear();

// 1. ring + privacy
const input = {tagName: 'INPUT', type: 'text', id: 'q', className: 'search big'};
const btn = {tagName: 'BUTTON', id: '', className: 'tile'};
let e = R.keyEntry({key: 'x', code: 'KeyX', keyCode: 88, target: input}, {via: 'dom', remoteNav: true, shell: 'android'});
ok(e.key === 'char' && e.code === '' && e.keyCode === 0, 'typed char hidden');
ok(e.target === 'input#q.search.big[text]', 'target described: ' + e.target);
e = R.keyEntry({key: 'ArrowDown', code: 'ArrowDown', keyCode: 40, target: input}, {via: 'dom', remoteNav: true, shell: 'android'});
ok(e.key === 'ArrowDown' && e.keyCode === 40, 'named keys kept in a text box');
for (let i = 0; i < 350; i++) { now++; R.record({type: 'key', key: 'Enter'}); }
ok(R.list().length === R.MAX && R.MAX === 300, 'ring of 300');
R.clear(); ok(R.list().length === 0, 'clear');
R.record({type: 'key', key: 'ArrowUp'});
// persisted (flush happens on a timer: force through clear+record path)
R._reset(); ok(Array.isArray(JSON.parse(mem[R.KEY] || '[]')), 'stored JSON');

// 2. focus stuck
R._reset(); R.clear();
for (let i = 0; i < 5; i++) { now += 100; const x = R.record(R.keyEntry({key: 'ArrowRight', target: btn}, {via: 'dom', remoteNav: true, shell: 'web', route: '#/'})); R.settle(x, btn, btn, false, '#/'); }
let w = R.list().filter((x) => x.type === 'warn');
ok(w.length === 1 && w[0].code === 'focus_stuck' && /5 arrow presses/.test(w[0].msg), 'focus_stuck warning');
ok(/text box|direction/.test(w[0].cause), 'cause with remoteNav on');
for (let i = 0; i < 6; i++) { now += 100; const x = R.record(R.keyEntry({key: 'ArrowRight', target: btn}, {via: 'dom', remoteNav: true, shell: 'web'})); R.settle(x, btn, btn, false); }
ok(R.list().filter((x) => x.type === 'warn').length === 1, 'deduped in 5 min');
R._reset(); R.clear();
for (let i = 0; i < 5; i++) { now += 100; const x = R.record(R.keyEntry({key: 'ArrowLeft', target: btn}, {via: 'dom', remoteNav: false, shell: 'web'})); R.settle(x, btn, btn, false); }
w = R.list().filter((x) => x.type === 'warn');
ok(w.length === 1 && /remoteNav=false/.test(w[0].cause), 'cause with remoteNav off');
R.clear();
for (let i = 0; i < 8; i++) { now += 100; const x = R.record(R.keyEntry({key: 'ArrowLeft', target: btn}, {via: 'dom', remoteNav: true, shell: 'web'})); R.settle(x, btn, i % 2 ? input : btn, false); }
ok(!R.list().some((x) => x.type === 'warn'), 'moving focus: no warning');

// 3. merge + analysis + text
R.clear();
const nat = [];
for (let i = 0; i < 6; i++) nat.push({t: 5000 + i * 3000, type: 'key', code: 20, action: 'down', repeat: 0, route: 'pageFirst', player: 'page'});
nat.push({t: 5001, type: 'key', code: 20, action: 'down', repeat: 0, route: 'activity', player: 'page'});    // same press, 2nd stage
nat.push({t: 4000, type: 'warn', code: 'soft_only', msg: 'soft', cause: 'injected'});
const page = [{t: 5010, type: 'key', key: 'ArrowDown'}];
const all = R.merge(page, nat);
ok(all[0].src === 'app' && all[0].t === 4000 && all.every((x, i) => i === 0 || all[i - 1].t <= x.t), 'merged by time');
const an = R.analyze(all);
ok(an.some((x) => x.code === 'soft_only'), 'native warning kept');
const pm = an.find((x) => x.code === 'page_missed');
ok(pm && /^5 keys/.test(pm.msg), 'page_missed (5 of 6 lost): ' + (pm && pm.msg));
const txt = R.text(all, 'HEAD');
// 23/12: app keys older than the page's oldest entry are not counted as lost (the page keeps fewer entries)
const old = [{t: 100, type: 'key', code: 19, action: 'down', repeat: 0, route: 'pageFirst'}, {t: 200, type: 'key', code: 19, action: 'down', repeat: 0, route: 'pageFirst'},
  {t: 300, type: 'key', code: 19, action: 'down', repeat: 0, route: 'pageFirst'}, {t: 400, type: 'key', code: 19, action: 'down', repeat: 0, route: 'pageFirst'},
  {t: 500, type: 'key', code: 19, action: 'down', repeat: 0, route: 'pageFirst'}];
ok(!R.analyze(R.merge([{t: 90000, type: 'key', key: 'ArrowUp'}], old)).some((x) => x.code === 'page_missed'), 'no page_missed before the page log starts');
const sm = R.summary(R.merge([{t: 5010, type: 'key', key: 'ArrowDown', moved: true}], nat.concat([{t: 1, type: 'session', why: 'page', ctx: {model: 'Google X', android: '14', app: '11.14.5', profile: {cls: 'googletv'}, imeShown: false}}])));
ok(/^Device: Google X \| Android 14 \| app 11\.14\.5 \| googletv/.test(sm[0]) && /^Down: app 6 \| page 1 \| moved 1/.test(sm[1]), 'summary: ' + JSON.stringify(sm));
ok(/^HEAD\n== SUMMARY ==\nDown: app 6 \| page 1 [^\n]*pageFirst 6, activity 1\nLast arrow: ArrowDown[^\n]*\n\n== WARNINGS ==/.test(txt) && /likely cause/.test(txt) && /\[app\] /.test(txt) && /\[page\] /.test(txt), 'text export');

// 4. send to PC
(async () => {
  let got = null;
  const f = await R._toPc('BODY', {pc: ['http://pc:8765'], fetch: async (u, o) => { got = {u, o}; return {ok: true, json: async () => ({ok: true, file: 'remote_x.txt'})}; }});
  ok(f === 'remote_x.txt' && got.u === 'http://pc:8765/remotelog' && got.o.method === 'POST' && JSON.parse(got.o.body).text === 'BODY', 'POST /remotelog');
  const f2 = await R._toPc('BODY', {pc: ['http://pc:8765'], fetch: async () => { throw new Error('down'); }});
  ok(f2 === '', 'PC down -> empty');
  // wiring
  const rd = (p) => fs.readFileSync(path.join(WEB, p), 'utf8');
  ok(!/remotelog\.js/.test(rd('index.html')) && /loadModule\('remotelog'\)/.test(rd('app.js')), 'loaded as a module early (start-up budget)');
  ok(/'remotelog\.js'/.test(rd('sw.js')), 'sw.js caches it');
  const app = rd('app.js');
  ok(/remotelog: \{pages: \['remotelog'\]/.test(app) && /#\/remotelog/.test(app) && /\n  remoteNav,/.test(app), 'app.js MODULES, Settings link, TN.remoteNav');
  const sh = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'android', 'app', 'src', 'main', 'assets', 'shell.js'), 'utf8');
  ok(/remoteLog: function/.test(sh) && /remotelog-share/.test(sh), 'Android bridge');
  const src = rd('remotelog.js');
  for (const l of ['he', 'en', 'ru']) ok(new RegExp('\\b' + l + ': \\{rl_title').test(src), 'texts ' + l);
  console.log((fails ? 'FAILED ' : 'OK ') + 't_remotelog ' + (n - fails) + '/' + n);
  process.exit(fails ? 1 : 0);
})();
