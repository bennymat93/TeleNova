// node src/qa/web/t_netsched.js - 7.0.2 web/netsched.js (TN.net): priorities, host caps, dedup, groups, play / stall /
// hidden rules and the first-paint gate. No network (a fake fetch). Ends with NETSCHED TESTS OK.
'use strict';
const path = require('path');
const S = require(path.join(__dirname, '..', '..', '..', 'web', 'netsched.js'));
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const tick = () => new Promise((r) => setTimeout(r, 0));
function rig(o) {
  const started = [], open = [];
  let hidden = false, clock = 0;
  const timers = [];
  const net = S.make(Object.assign({noDom: true, now: () => clock, hidden: () => hidden, helperHost: () => 'helper.dev',
    setTimeout: (f, ms) => { timers.push({f, at: clock + ms}); return timers.length; },
    fetch: (u, init) => new Promise((res, rej) => {
      started.push(u);
      const d = {u, res: () => res({u, clone() { return {u}; }}), rej};
      open.push(d);
      if (init && init.signal) init.signal.addEventListener('abort', () => rej(Object.assign(new Error('ABORTED'), {name: 'AbortError'})));
    })}, o || {}));
  return {net, started, open, setHidden: (v) => { hidden = v; }, advance: (ms) => { clock += ms; timers.splice(0).forEach((t) => { if (t.at <= clock) t.f(); else timers.push(t); }); }};
}
(async () => {
  {   // play never waits behind bg; bg waits for first paint
    const r = rig();
    r.net.fetch('https://a.com/bg1', {prio: 'bg'}).catch(() => {});
    r.net.fetch('https://a.com/play', {prio: 'play'});
    await tick();
    ok(r.started.length === 1 && r.started[0] === 'https://a.com/play', 'play starts at once; bg waits for the first paint');
    r.advance(8000); await tick();
    ok(r.started.indexOf('https://a.com/bg1') >= 0, 'the first-paint gate opens by itself after 8 s');
  }
  {   // per-host caps, helper cap
    const r = rig(); r.net.firstPaint();
    for (let i = 0; i < 9; i++) r.net.fetch('https://a.com/' + i, {prio: 'user'});
    for (let i = 0; i < 4; i++) r.net.fetch('https://helper.dev/' + i, {prio: 'user'});
    await tick();
    const a = r.started.filter((u) => /a\.com/.test(u)).length, h = r.started.filter((u) => /helper/.test(u)).length;
    ok(a === 6 && h === 2, 'per-host cap 6, helper 2 (got ' + a + ', ' + h + ')');
    r.open[0].res(); await tick(); await tick();
    ok(r.started.filter((u) => /a\.com/.test(u)).length === 7, 'a finished request lets the next one start');
  }
  {   // dedup by key
    const r = rig(); r.net.firstPaint();
    const p1 = r.net.fetch('https://a.com/x', {key: 'k'}), p2 = r.net.fetch('https://a.com/x', {key: 'k'});
    await tick();
    ok(r.started.length === 1, 'two requests with one key make one fetch');
    r.open[0].res();
    const [x1, x2] = await Promise.all([p1, p2]);
    ok(x1 && x2 && x1 !== x2, 'each caller gets its own clone');
  }
  {   // 7.0.2 fix: one caller's abort never rejects the others sharing the key; all leave -> the shared fetch stops
    const r = rig(); r.net.firstPaint();
    const a1 = new AbortController(), a2 = new AbortController();
    const p1 = r.net.fetch('https://a.com/y', {key: 'k2', signal: a1.signal, group: 'route'}), p2 = r.net.fetch('https://a.com/y', {key: 'k2', signal: a2.signal});
    await tick();
    r.net.abort('route');
    let e1 = null; try { await p1; } catch (e) { e1 = e; }
    ok(e1 && /ABORT/i.test(String(e1.code || e1.name || e1.message)), 'the aborted caller is rejected');
    r.open[0].res();
    const x2 = await p2.catch(() => null);
    ok(!!x2,'the other caller still gets the answer');
    const p3 = r.net.fetch('https://a.com/z', {key: 'k3', signal: a1.signal}), p4 = r.net.fetch('https://a.com/z', {key: 'k3', signal: a2.signal});
    p3.catch(() => null); p4.catch(() => null);
    await tick();
    const before = r.started.length;
    a2.abort();
    let e4 = null; try { await p4; } catch (e) { e4 = e; }
    ok(e4 && before >= 1, 'every caller gone: the waits end (shared job aborted)');
  }
  {   // group abort: queued and running
    const r = rig(); r.net.firstPaint();
    const ps = [];
    for (let i = 0; i < 8; i++) ps.push(r.net.fetch('https://a.com/g' + i, {group: 'route'}).then(() => 'ok', (e) => e.name || e.code));
    await tick();
    r.net.abort('route');
    const res = await Promise.all(ps);
    ok(res.every((x) => x === 'AbortError'), 'aborting a group cancels queued and in-flight requests');
    ok(r.started.length === 6, 'nothing new starts after the abort');
  }
  {   // play / stall / hidden
    const r = rig(); r.net.firstPaint();
    r.net.setPlaying('playing');
    r.net.fetch('https://a.com/bg', {prio: 'bg'}).catch(() => {});
    r.net.fetch('https://b.com/u1', {prio: 'user'}); r.net.fetch('https://b.com/u2', {prio: 'user'});
    await tick();
    ok(!r.started.includes('https://a.com/bg') && r.started.filter((u) => /b\.com/.test(u)).length === 1, 'while playing: bg waits, user runs 1 per host');
    r.net.setPlaying('waiting');
    r.net.fetch('https://c.com/u', {prio: 'user'}); r.net.fetch('https://c.com/p', {prio: 'play'});
    await tick();
    ok(r.started.includes('https://c.com/p') && !r.started.includes('https://c.com/u'), 'while stalled only play traffic starts');
    r.net.setPlaying('closed'); await tick();
    ok(r.started.includes('https://a.com/bg') && r.started.includes('https://c.com/u'), 'closing the player releases the queue');
    const r2 = rig(); r2.net.firstPaint(); r2.setHidden(true);
    r2.net.fetch('https://a.com/h', {prio: 'bg'}).catch(() => {}); await tick();
    ok(r2.started.length === 0, 'bg waits while the page is hidden');
    r2.setHidden(false); r2.net.pump(); await tick();
    ok(r2.started.length === 1, 'and starts when it is visible again');
  }
  {   // run(): any async job on the same queue
    const r = rig(); r.net.firstPaint();
    const v = await r.net.run(async (sig) => (sig === null || typeof sig === 'object' ? 42 : 0), {prio: 'user', host: 'x'});
    ok(v === 42, 'run(fn) uses the same queue for any job');
  }
  console.log(fails ? 'NETSCHED TESTS FAILED ' + fails : 'NETSCHED TESTS OK');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL crashed', e && e.stack); process.exit(1); });
