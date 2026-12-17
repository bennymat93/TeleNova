'use strict';
// 11.12.0 QA round 13 (security and privacy), web side. node src/qa/web/t_security_1112.js
// 1. remotelog.js: a digit pressed on the PIN pad (a button, not a text box) is never kept as itself
// 2. helper.js: a request whose signal was aborted before it started ends at once; the listener leaves the signal
// 3. gdrive_cb.js: the token never stays in the address; a foreign state never stores a token (same-tab flow)
// 4. index.html: the Content-Security-Policy keeps its locks (no inline script, object-src none, base-uri self)
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const WEB = path.join(__dirname, '..', '..', '..', 'web');

// ---- 1. the remote log
const R = require(path.join(WEB, 'remotelog.js'));
const mem = {}; R._env.store = {getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }};
R._reset();
const padBtn = {tagName: 'BUTTON', id: '', className: 'pinkey'}, input = {tagName: 'INPUT', type: 'text', id: 'q', className: ''};
for (const d of ['1', '7', '0']) {
  const e = R.keyEntry({key: d, code: 'Digit' + d, keyCode: 48 + Number(d), target: padBtn}, {via: 'dom', remoteNav: true, shell: 'android'});
  assert.ok(e.key === 'char' && e.code === '' && e.keyCode === 0, '1. PIN pad digit ' + d + ' hidden: ' + JSON.stringify(e));
}
let e = R.keyEntry({key: 'a', code: 'KeyA', keyCode: 65, target: null}, {via: 'dom'});
assert.ok(e.key === 'char' && e.code === '' && e.keyCode === 0, '1. a letter with no target hidden');
e = R.keyEntry({key: ' ', code: 'Space', keyCode: 32, target: padBtn}, {via: 'dom'});
assert.ok(e.key === ' ' && e.keyCode === 32, '1. Space on a button stays (play / pause diagnosis)');
e = R.keyEntry({key: ' ', code: 'Space', keyCode: 32, target: input}, {via: 'dom'});
assert.ok(e.key === 'char', '1. Space typed in a text box hidden');
for (const k of ['Enter', 'ArrowLeft', 'MediaPlayPause', 'GoBack', 'ColorF0Red', 'Unidentified']) {
  e = R.keyEntry({key: k, code: k, keyCode: 13, target: padBtn}, {via: 'dom'});
  assert.ok(e.key === k, '1. named key kept: ' + k);
}
assert.ok(!/"key":"[0-9]"/.test(R.text(R.list().concat([R.keyEntry({key: '5', code: 'Digit5', keyCode: 53, target: padBtn}, {via: 'dom'})]))), '1. no digit in the export');

// ---- 2. helper.js
(async () => {
  let seenSignal = null, listeners = 0;
  const ctx = {
    self: null, setTimeout, clearTimeout, URL, Headers: function () { this.set = () => {}; }, Response: function () {},
    AbortController,
    fetch: (u, o) => { seenSignal = o.signal; return new Promise((ok, no) => { if (o.signal.aborted) return no(Object.assign(new Error('aborted'), {name: 'AbortError'})); o.signal.addEventListener('abort', () => no(Object.assign(new Error('aborted'), {name: 'AbortError'}))); }); },
  };
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(WEB, 'helper.js'), 'utf8'), ctx);
  const H = ctx.TNHelper;
  const ac = new AbortController(); ac.abort();
  const t0 = Date.now();
  await H.fetch('https://example.org/x', {via: 'direct', signal: ac.signal, timeout: 5000}).then(() => assert.fail('2. must not answer'), (err) => {
    assert.ok(Date.now() - t0 < 1000, '2. a pre-aborted signal ends the request at once (took ' + (Date.now() - t0) + ' ms)');
    assert.ok(err && err.name === 'AbortError', '2. the abort reaches the caller');
  });
  assert.ok(seenSignal && seenSignal.aborted, '2. the request itself was aborted');
  // a long-lived signal: the per-request listener is taken off when the request ends
  const live = new AbortController(), add = live.signal.addEventListener.bind(live.signal), rem = live.signal.removeEventListener.bind(live.signal);
  live.signal.addEventListener = (n, f, o) => { if (n === 'abort') listeners++; return add(n, f, o); };
  live.signal.removeEventListener = (n, f, o) => { if (n === 'abort') listeners--; return rem(n, f, o); };
  ctx.fetch = () => Promise.resolve({status: 200, headers: {get: () => null}});
  for (let i = 0; i < 5; i++) await H.fetch('https://example.org/y', {via: 'direct', signal: live.signal});
  assert.strictEqual(listeners, 0, '2. no abort listener left on a long-lived signal');

  // ---- 3. gdrive_cb.js (same-tab flow and app flow) in a small fake page
  const run = (hash, kept) => {
    const ss = {}; if (kept) ss.tn_gd_state = kept;
    let replaced = '', state = null;
    const p = {textContent: '', appendChild() {}};
    const g = {
      location: {hash, pathname: '/TeleNova/web/gdrive_cb.html', origin: 'https://bennymat93.github.io', replace: (u) => { replaced = u; }},
      history: {replaceState: (a, b, u) => { state = u; }},
      sessionStorage: {getItem: (k) => (k in ss ? ss[k] : null), setItem: (k, v) => { ss[k] = v; }, removeItem: (k) => { delete ss[k]; }},
      document: {querySelector: () => p, createElement: () => ({style: {}, focus() {}})},
      navigator: {language: 'he'}, window: {opener: null}, URLSearchParams, JSON, Math, Number, String, Date, encodeURIComponent,
    };
    g.window = Object.assign(g.window, g);
    vm.runInNewContext(fs.readFileSync(path.join(WEB, 'gdrive_cb.js'), 'utf8'), g);
    return {ss, replaced, state};
  };
  const tok = 'ya29.FAKE_FAKE_FAKE_FAKE_FAKE';
  let r = run('#access_token=' + tok + '&state=abc123&expires_in=3599', 'abc123');
  assert.ok(r.state === '/TeleNova/web/gdrive_cb.html', '3. the fragment leaves the address at once');
  assert.ok(r.ss.tn_gd && JSON.parse(r.ss.tn_gd).token === tok && !('tn_gd_state' in r.ss), '3. the matching state keeps the token for this tab');
  assert.ok(r.replaced === './#/gdrive' && r.replaced.indexOf(tok) < 0, '3. back to the app without the token');
  r = run('#access_token=' + tok + '&state=evil&expires_in=3599', 'abc123');
  assert.ok(!r.ss.tn_gd && /err=/.test(r.replaced) && r.replaced.indexOf(tok) < 0, '3. a foreign state stores nothing');
  r = run('#error=<img src=x onerror=alert(1)>&state=abc123', 'abc123');
  assert.ok(/^\.\/#\/gdrive\/err=[a-z_]*$/i.test(r.replaced), '3. an error word is cleaned before it goes into the address: ' + r.replaced);

  // ---- 4. the CSP of index.html
  const html = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
  const csp = (/http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html) || [])[1] || '';
  const dir = (n) => ((csp.split(';').map((x) => x.trim()).find((x) => x.split(/\s+/)[0] === n) || '').split(/\s+/).slice(1));
  assert.ok(dir('script-src').indexOf("'unsafe-inline'") < 0 && dir('script-src').indexOf("'unsafe-eval'") < 0, '4. no inline / eval script');
  assert.deepStrictEqual(dir('object-src'), ["'none'"], '4. object-src none');
  assert.deepStrictEqual(dir('base-uri'), ["'self'"], '4. base-uri self');
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), '4. no inline <script> in index.html');
  assert.ok(!/\son[a-z]+\s*=/i.test(html.replace(/<!--[\s\S]*?-->/g, '')), '4. no inline event handler in index.html');
  console.log('t_security_1112 OK');
})().catch((err) => { console.error('FAIL', err && err.message); process.exit(1); });
