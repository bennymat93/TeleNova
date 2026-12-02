'use strict';
// The scenarios of "node t_player_dom.js viewfix": the real web/sources.js + player.js + subs.js in a browser, TN
// mocked, nothing leaves 127.0.0.1. Fixes after 6.7.3:
//   S1 the sticky heading keeps the episode code when a long title is cut
//   S2 focusing a button of the sticky head does not scroll the list
//   S3 "show hidden" pressed under the list: the focus goes to a row on the screen (the first that joined)
//   S4 a new order from the sticky head while scrolled: the new list is seen from its top
//   S5 the "sources that did not answer" summary keeps the focus when another source fails
//   P1 next-episode AI memory: subtitles stay off when the viewer turned them off during the automatic AI start
//   P2 ... and a start that really failed still falls through to the usual automatic subtitle
// Reports "ok N name" / "FAIL N name" to POST /result.
(async function () {
  const lines = [];
  let n = 0;
  const ok = (c, name) => { lines.push((c ? 'ok ' : 'FAIL ') + (++n) + ' ' + name); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < (ms || 6000)) { try { const v = fn(); if (v) return v; } catch (e) { /* not yet */ } await sleep(40); } return null; };
  const realFetch = window.fetch.bind(window);
  const report = () => realFetch('/result', {method: 'POST', body: lines.join('\n')});
  addEventListener('error', (e) => lines.push('FAIL uncaught: ' + e.message + ' @' + String(e.filename).split('/').pop() + ':' + e.lineno));
  addEventListener('unhandledrejection', (e) => lines.push('FAIL unhandled rejection: ' + String((e.reason && e.reason.stack) || e.reason).slice(0, 300)));
  setTimeout(() => { lines.push('FAIL the scenarios did not finish in 100 s'); report(); }, 100000);
  window.fetch = async (input, opts) => {            // no request leaves this machine
    const url = String(input && input.url ? input.url : input);
    if (!/^https?:\/\//i.test(url) || url.startsWith(location.origin)) return realFetch(input, opts);
    return new Response('{}', {status: 200, headers: {'Content-Type': 'application/json'}});
  };

  const texts = {}, store = {}, cfg = {sources_autotest: false}, providers = {}, listeners = {};
  const emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d));
  const sheet = document.getElementById('sheet'), modalEl = document.getElementById('modal');
  const TN = {
    i18n: {add(t) { Object.assign(texts, t.en); }},
    t(k, ...a) { let s = texts[k] || k; a.forEach((x) => { s = s.replace('%s', x); }); return s; },
    esc: (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])),
    lang: () => 'en', rtl: () => false, version: 'test',
    get: (k, d) => (k in store ? JSON.parse(JSON.stringify(store[k])) : d), put: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); }, drop: (k) => { delete store[k]; },
    settings: {get: (k, d) => (k in cfg ? cfg[k] : d), set(k, v) { cfg[k] = v; emit('settings', k); }, synced: () => ({}), helper: () => ''},
    registerProvider(name, impl) { impl.name = name; impl.kinds = [].concat(impl.kinds || []); providers[name] = impl; },
    provider: async (name) => providers[name] || null,
    providers: async (kind) => Object.values(providers).filter((p) => (p.kinds || []).includes(kind)),
    providerOn: () => true, setProviderOn() {},
    on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); }, emit,
    loadScript: (src) => new Promise((res, rej) => { const s = document.createElement('script'); s.src = /^\//.test(src) ? src : '/web/' + src; s.onload = res; s.onerror = () => rej(new Error('load ' + src)); document.head.append(s); }),
    load: async () => {}, httpsOnly: (u) => u, stopRadio() {}, noteHistory() {}, store: {history: () => []},
    button(cls, text, on) { const b = document.createElement('button'); b.className = cls; b.textContent = text; b.onclick = on; return b; },
    modal(html) { sheet.innerHTML = html; modalEl.hidden = false; }, closeModal() { sheet.innerHTML = ''; modalEl.hidden = true; },
    go() {}, here: () => ({key: 'x', arg: '', rest: []}), view: () => document.body, link: () => '#/x',
    hasTmdbKey: () => false, tmdb: async () => ({}), tmdbImg: () => '', archive: async () => [], openTitle() {}, openArchive() {},
    addTitleAction() {}, addHistoryHandler() {},
  };
  self.TN = TN;
  try {
    for (const f of ['srt.js', 'subs.js', 'player.js', 'sources.js']) await TN.loadScript(f);
  } catch (e) { lines.push('FAIL scripts: ' + e.message); return report(); }
  const SRC = providers.sources, PL = providers.player, S = providers.subs;
  ok(SRC && PL && S, 'sources.js, player.js and subs.js load and register');

  const rows = () => Array.from(sheet.querySelectorAll('.src_row'));
  const byK = (k) => sheet.querySelector('[data-k="' + k + '"]');
  const band = () => { const r = sheet.getBoundingClientRect(), h = sheet.querySelector('.src_head'); return [r.top + (h ? h.offsetHeight : 0), r.bottom]; };
  const onScreen = (el) => { if (!el) return false; const r = el.getBoundingClientRect(), b = band(); return r.height > 0 && r.top < b[1] && r.bottom > b[0]; };

  try {
    // ---------------------------------------------------------------- the links sheet
    const TITLE = 'The Lord of the Rings: The Rings of Power', DOT = 'The.Lord.of.the.Rings.The.Rings.of.Power.S02E05';
    const two = (i) => String(i).padStart(2, '0');
    let failLate = null;
    providers.tgsearch = {kinds: ['search', 'source'], name: 'tgsearch', label: 'Telegram', async sources() {
      const out = [];
      for (let i = 0; i < 30; i++) out.push({label: DOT + '.1080p.WEB-DL.H264.AAC-GRP' + two(i) + '.mkv', quality: 1080, lang: '', size: 2e9 + i * 1e7, tg: {chat_id: -1001, msg_id: 100 + i}});
      for (let i = 0; i < 12; i++) out.push({label: DOT + '.HDCAM.x264-CAM' + two(i) + '.mkv', quality: 720, lang: '', size: 9e8 + i * 1e7, tg: {chat_id: -1001, msg_id: 200 + i}});
      return out;
    }};
    providers.bad1 = {kinds: ['source'], name: 'bad1', label: 'Bad one', async sources() { throw new Error('down'); }};
    providers.bad2 = {kinds: ['source'], name: 'bad2', label: 'Bad two', sources: () => new Promise((res, rej) => { failLate = () => rej(new Error('late')); })};
    const req = {type: 'tv', id: 84773, title: TITLE, year: '2022', imdb: 'tt7631058', season: 2, episode: 5, poster: ''};
    const picking = SRC.pick(req, {noAuto: true});
    ok(await until(() => rows().length >= 30 && sheet.querySelector('.src_errbox summary') && failLate, 8000), 'S: 30 rows on the screen, one source failed, one still searching (' + rows().length + ' rows)');

    // S1: the heading
    const h = sheet.querySelector('#src_h'), ht = h.querySelector('.src_ht'), hc = h.querySelector('.src_hc');
    ok(ht && hc && h.textContent === TITLE + ' · S02E05' && h.title === h.textContent, 'S1: the heading says the title and the episode (' + h.textContent + ')');
    const hr = h.getBoundingClientRect(), cr = hc ? hc.getBoundingClientRect() : null;
    ok(cr && cr.width > 20 && cr.left >= hr.left - 1 && cr.right <= hr.right + 1 && ht.scrollWidth > ht.clientWidth && hr.height < 40,
      'S1: on a 360 px sheet the long title is cut, the episode code is whole and inside the one-line heading');

    // S5 (while the search still runs): the summary of the failed sources keeps the focus when another source fails
    sheet.scrollTop = sheet.scrollHeight;
    await sleep(120);
    const sum = sheet.querySelector('.src_errbox summary');
    sum.focus({preventScroll: true});
    const top5 = sheet.scrollTop;
    failLate();
    await picking;
    ok(await until(() => /2/.test((sheet.querySelector('.src_errbox summary') || {}).textContent || '')), 'S5: the second failure is counted');
    const sum2 = sheet.querySelector('.src_errbox summary');
    ok(sum2 !== sum && document.activeElement === sum2 && onScreen(sum2), 'S5: the focus is on the new summary, on the screen (was thrown to the first row): ' + (document.activeElement && (document.activeElement.className || document.activeElement.tagName)));
    ok(Math.abs(sheet.scrollTop - top5) < 80 && sheet.scrollTop > 200, 'S5: the view stayed at the bottom (' + top5 + ' -> ' + sheet.scrollTop + ')');

    // S2: the sticky head's buttons do not scroll the list when they take the focus
    sheet.scrollTop = Math.round(sheet.scrollHeight / 2);
    await sleep(120);
    const at2 = sheet.scrollTop, seen2 = [];
    for (const k of ['best', 'test', 'order', 'best', 'order']) {
      const b = byK(k);
      if (!b) continue;
      b.focus({preventScroll: true}); b.scrollIntoView({block: 'nearest'});        // what app.js focusEl does in key / TV mode
      seen2.push(sheet.scrollTop);
    }
    byK('order').blur(); byK('order').focus();                                    // (Tab)
    seen2.push(sheet.scrollTop);
    ok(at2 > 300 && seen2.length >= 3 && seen2.every((x) => Math.abs(x - at2) < 2), 'S2: focusing Best / Test / Order in the sticky head leaves the list where it is (' + at2 + ' -> ' + seen2.join(', ') + ')');
    const rowMid = rows().find(onScreen);
    rowMid.focus({preventScroll: true}); rowMid.scrollIntoView({block: 'nearest'});
    ok(rowMid.getBoundingClientRect().top >= band()[0] - 1, 'S2: a row that takes the focus still clears the sticky head');

    // S3: "show hidden" under the list
    sheet.scrollTop = sheet.scrollHeight;
    await sleep(120);
    const hid2 = byK('hid2');
    ok(hid2 && onScreen(hid2) && rows().length === 30, 'S3: the expander under the list is on the screen (30 good rows)');
    const before3 = new Set(rows().map((r) => r._k)), top3 = sheet.scrollTop;
    hid2.focus({preventScroll: true});
    hid2.click();
    ok(await until(() => rows().length === 42), 'S3: the 12 hidden rows joined');
    await sleep(150);
    const a3 = document.activeElement;
    ok(a3 && a3.classList.contains('src_row') && !before3.has(a3._k) && onScreen(a3), 'S3: the focus is on a row that joined, on the screen (was the replaced button far below): ' + (a3 && (a3._k || a3.textContent).slice(0, 60)));
    ok(a3 === rows().find((r) => !before3.has(r._k)), 'S3: ... the first of them');
    ok(Math.abs(sheet.scrollTop - top3) < 40, 'S3: the view did not move (' + top3 + ' -> ' + sheet.scrollTop + ')');
    // and back: "only good links" keeps a visible focus too
    sheet.scrollTop = sheet.scrollHeight;
    await sleep(120);
    byK('hid2').focus({preventScroll: true});
    byK('hid2').click();
    ok(await until(() => rows().length === 30), 'S3: "only good links" takes them away again');
    await sleep(150);
    ok(sheet.contains(document.activeElement) && document.activeElement !== document.body && onScreen(document.activeElement), 'S3: and the focus is still on something the viewer sees');

    // S4: a new order from the sticky head, deep in the list
    sheet.scrollTop = Math.round(sheet.scrollHeight * 0.6);
    await sleep(120);
    const at4 = sheet.scrollTop, ord = byK('order');
    ord.focus({preventScroll: true});
    ord.click();
    await sleep(400);                                   // (the rest of a long list is filled a moment later)
    ok(at4 > 300 && sheet.scrollTop === 0, 'S4: the re-sorted list is shown from its top (' + at4 + ' -> ' + sheet.scrollTop + ')');
    ok(document.activeElement && document.activeElement.getAttribute('data-k') === 'order' && cfg.sources_order === 'src', 'S4: the focus stays on the order button');
    await sleep(300);
    ok(sheet.scrollTop === 0 && rows().length === 30, 'S4: and stays there while the rest of the list is built');
    TN.closeModal();
    delete providers.tgsearch; delete providers.bad1; delete providers.bad2;

    // ---------------------------------------------------------------- the player: AI remembered for a series
    function wav(seconds) {
      const rate = 8000, len = rate * seconds, b = new Uint8Array(44 + len), d = new DataView(b.buffer);
      const put = (o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
      put(0, 'RIFF'); d.setUint32(4, 36 + len, true); put(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
      d.setUint32(24, rate, true); d.setUint32(28, rate, true); d.setUint16(32, 1, true); d.setUint16(34, 8, true); put(36, 'data'); d.setUint32(40, len, true);
      b.fill(128, 44);
      return b;
    }
    const media = URL.createObjectURL(new Blob([wav(120)], {type: 'audio/wav'}));
    const key = (k) => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', {key: k, bubbles: true, cancelable: true}));
    const human = {label: 'En sub', lang: 'en', source: 'wizdom', score: 1, fetchVtt: async () => 'WEBVTT\n\n00:00:01.000 --> 00:01:00.000\nhello\n'};
    const run = async (ep, turnOff) => {
      let fail = null, asked = 0;
      const srv = {label: 'BN AI', lang: 'en', source: 'subsrv', score: 1, fetchVtt: () => new Promise((res, rej) => { asked++; fail = () => rej(new Error('server gave up')); })};
      S.find = async () => [srv, human];
      store.subs_ai_series = {'555': {lang: 'en', at: Date.now()}};
      const hd = await PL.open({url: media, mime: 'audio/wav', title: 'Show', resumeKey: 'tv:555:1:' + ep, meta: {type: 'tv', id: 555, imdb: 'tt0000555', title: 'Show', season: 1, episode: ep}});
      const started = await until(() => asked === 1 && fail, 6000);
      let offOk = true;
      if (turnOff) {
        key('s');
        const panel = document.querySelector('.pl-root .pl-panel');
        const off = await until(() => Array.from(panel.querySelectorAll('.pl-prow')).find((b) => /No subtitles/.test(b.textContent)));
        if (off) off.click(); else offOk = false;
        await sleep(100);
      }
      if (fail) fail();
      await sleep(900);
      return {hd, started, offOk};
    };
    const p1 = await run(2, true);
    ok(p1.started && p1.offOk, 'P1: the next episode of a remembered series starts the AI by itself; the viewer presses "No subtitles" meanwhile');
    ok(!S.current(p1.hd.video) && Array.from(p1.hd.video.textTracks).every((t) => t.mode !== 'showing'), 'P1: subtitles stay off after the cancelled start returns (no subtitle comes back by itself)');
    ok(!(store.subs_ai_series || {})['555'], 'P1: and the series memory is cleared');
    p1.hd.close(); await sleep(300);
    const p2 = await run(3, false);
    ok(p2.started && await until(() => S.current(p2.hd.video) && S.current(p2.hd.video).label === 'En sub', 5000), 'P2: an automatic AI start that really failed still falls through to the usual automatic subtitle');
    p2.hd.close(); await sleep(200);
  } catch (e) {
    lines.push('FAIL exception: ' + String((e && e.stack) || e).slice(0, 500));
  }
  report();
})();
