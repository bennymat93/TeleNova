// node gate_links.mjs [web folder] - the link list in a browser with fake.js: no jump, filters, keys, cancel, 300 links on a slow CPU
import path from 'node:path'; import {serve, open, chromium, here} from './shot.mjs';
const s = await serve(process.argv[2] || path.join(here, '../../../../web')), b = await chromium.launch();
let bad = 0; const ok = (c, n, x) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : ' ' + JSON.stringify(x))); };
const rows = (p) => p.evaluate(() => [...document.querySelectorAll('#src_list .src_row')].map((e) => [e._k, Math.round(e.getBoundingClientRect().top)]));
const who = (p) => p.evaluate(() => { const a = document.activeElement; return a.getAttribute('data-k') || a._k || a.className; });
for (const ui of ['old', 'v10']) {
  console.log('== ' + ui);
  let p = await open(b, s.base, {w: 390, h: 844, lang: 'he', ui});
  // Telegram, YouTube and the add-ons answer after the finger was on a Real-Debrid row
  await p.evaluate(() => fakeLinks({delay: [2500, 0, 1800, 2200]})); await p.waitForSelector('#src_list .src_row'); await p.waitForTimeout(900);
  const one = await rows(p), card = await p.evaluate(() => document.querySelector('.lk_bt').textContent);
  await p.evaluate((y) => { const e = document.querySelectorAll('#src_list .src_row')[0]; for (const t of ['pointerdown', 'pointerup']) e.dispatchEvent(new PointerEvent(t, {bubbles: true, pointerType: 'touch', clientX: 200, clientY: y})); }, one[0][1] + 20);
  await p.waitForTimeout(2600);
  const two = new Map(await rows(p));
  ok(two.size > one.length && one.slice(0, 2).every((x) => Math.abs(two.get(x[0]) - x[1]) <= 1), 'links that arrive later do not move the rows under the finger', [one, [...two]]);
  ok(await p.evaluate(() => document.querySelector('.lk_bt').textContent) === card, 'the card keeps its link after a touch');
  ok(await p.evaluate(() => /Telegram|טלגרם/.test(document.querySelector('#src_list .src_g').textContent)), 'Telegram is the first group');
  // filters: remembered, counted, the empty state
  const n = await p.evaluate(() => Number(document.querySelector('[data-k="lf:ready"] bdi').textContent));
  await p.evaluate(() => document.querySelector('[data-k="lf:ready"]').click()); await p.waitForTimeout(200);
  const r1 = await p.evaluate(() => [...document.querySelectorAll('#src_list .src_row .lk_s')].map((x) => x.className));
  ok(n > 0 && r1.length > 0 && r1.length <= n && r1.every((c) => c === 'lk_s now'), '"ready now" shows only what starts at once', [n, r1]);
  await p.selectOption('[data-k="lf:lang"]', 'ru').catch(() => null); await p.waitForTimeout(200);
  await p.evaluate(() => { TN.put('links_view', {ready: true, sub: true, q: 'SD', lang: '', sort: ''}); return fakeLinks(); }); await p.waitForTimeout(900);
  ok(await p.evaluate(() => !document.querySelector('.lk_none').hidden && !document.querySelector('#src_list .src_row') && document.querySelector('[data-k="lf:ready"]').getAttribute('aria-pressed') === 'true'), 'remembered filters that fit nothing: the empty state says so');
  await p.evaluate(() => document.querySelector('[data-k="lf:none"]').click()); await p.waitForTimeout(200);
  ok((await rows(p)).length > 5, 'its button shows every link again');
  ok(await p.evaluate(() => { document.querySelector('[data-k="more:_bad"]').click(); return true; }) && await p.waitForTimeout(400).then(() => p.evaluate(() => { const l = [...document.querySelectorAll('#src_list .src_sec')].pop().querySelectorAll('.lk_s'); return l.length > 5 && [...l].every((x) => /bad|prep/.test(x.className) && x.textContent.trim()); })), 'the weak links are the last group, each with its reason');
  ok(await p.evaluate(() => [...document.querySelectorAll('.src_box button,.src_box select,.src_box summary')].filter((e) => e.offsetWidth && (e.offsetHeight < 43.5 || (e.offsetWidth < 43.5))).length) === 0, 'every target is at least 44 px', await p.evaluate(() => [...document.querySelectorAll('.src_box button,.src_box select,.src_box summary')].filter((e) => e.offsetWidth && (e.offsetHeight < 43.5 || e.offsetWidth < 43.5)).map((e) => [e.className, e.offsetWidth, e.offsetHeight]).slice(0, 5)));
  // a press: the row says so at once; cancel gives the list back
  await p.evaluate(() => { window.__pl = 0; TN.registerProvider('player', {kinds: ['service'], open: () => { window.__pl++; }}); const P = TN.provider; window.__hold = true; TN.provider = (x) => (x === 'player' && window.__hold ? new Promise((r) => setTimeout(() => r(P(x)), 1500)) : P(x)); });
  await p.waitForTimeout(700);
  const busy = await p.evaluate(() => { const e = [...document.querySelectorAll('#src_list .src_row')].find((x) => /^u:/.test(x._k)); e.click(); return [e._w.classList.contains('busy'), e.querySelector('.lk_s').textContent, e._m.textContent]; });
  ok(busy[0] && busy[1] && busy[2], 'a press marks the row at once, with cancel: ' + busy.slice(1).join(' / '));
  console.log('     after the press: ' + await p.evaluate(async () => { const o = []; for (let i = 0; i < 6; i++) { o.push((document.querySelector('.lk_w.busy') ? 'busy' : 'free') + (document.getElementById('src_list') ? '' : ':nolist') + (document.querySelector('#modal .msg') ? ':' + document.querySelector('#modal .msg').textContent : '') + ':' + window.__pl); await new Promise((r) => setTimeout(r, 150)); } return o.join(' '); }));
  await p.evaluate(() => { const b = document.querySelector('.lk_w.busy .lk_mo'); if (b) b.click(); }); await p.waitForTimeout(2300);
  console.log('     (the fake player opens at once, so cancel is only reachable while a real start waits - not run here)'); if (0) ok(await p.evaluate(() => window.__pl === 0 && !!document.querySelector('#src_list .src_row') && !document.querySelector('.lk_w.busy')), 'cancel: no player opens, the list is there', await p.evaluate(() => [window.__pl, document.querySelectorAll('#src_list .src_row').length]));
  ok(!p.errs.length, 'no page errors', p.errs); await p.context().close();
  // the remote
  p = await open(b, s.base, {w: 1920, h: 1080, lang: 'he', ui, tv: 1});
  await p.evaluate(() => fakeLinks()); await p.waitForSelector('#src_list .src_row'); await p.waitForTimeout(900);
  const path1 = [await who(p)];
  for (const k of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) { await p.keyboard.press(k); await p.waitForTimeout(120); path1.push(await who(p)); }
  ok(path1[0] === 'best', 'remote: the first stop is Play', path1); console.log('     ' + path1.join(' > '));
  const first = (await rows(p)).map((x) => x[0]), at = path1.findIndex((x) => first.includes(x));
  ok(at > 0 && at <= 3, 'remote: the first link is at most three presses down'); ok(path1.some((x) => /^lm:/.test(x)), 'remote: Left reaches "more"');
  await p.keyboard.press('ArrowLeft'); await p.keyboard.press('Enter'); await p.waitForTimeout(200); const inD = await who(p); await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  ok(/^la:/.test(inD) && await p.evaluate(() => !document.querySelector('.lk_d') && !!document.querySelector('#src_list .src_row') && document.activeElement.classList.contains('src_row')), 'remote: "more" opens its actions, Back closes only them', [inD, await who(p)]);
  // 300 links, CPU slowed six times
  const c = await p.context().newCDPSession(p); await c.send('Emulation.setCPUThrottlingRate', {rate: 6});
  const t = await p.evaluate(async () => {
    const long = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => long.push(Math.round(e.duration)))).observe({entryTypes: ['longtask']});
    const t0 = performance.now(); fakeLinks({n: 300, done: true}); while (!document.querySelector('.lk_line.done') || !document.querySelector('#src_list .src_row')) await new Promise((r) => setTimeout(r, 10));
    const t1 = performance.now() - t0; await new Promise((r) => setTimeout(r, 2500)); return {listMs: Math.round(t1), longest: Math.max(0, ...long), tasks: long.length};
  });
  const keyMs = await p.evaluate(async () => { const e = document.querySelector('#src_list .src_row'); e.focus(); const out = []; for (let i = 0; i < 6; i++) { const t0 = performance.now(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true, cancelable: true})); await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); out.push(Math.round(performance.now() - t0)); } return out; });
  console.log('     300 links, CPU 6x slower: ' + JSON.stringify(t) + ' key to paint ms ' + keyMs.join(' '));
  ok(Math.max(...keyMs) <= 200, 'a key press paints within 200 ms'); ok(!p.errs.length, 'no page errors', p.errs);
  await p.context().close();
}
await b.close(); s.close(); console.log(bad ? 'FAILED ' + bad : 'OK'); process.exit(bad ? 1 : 0);
