'use strict';
// node src/qa/web/t_tg_aiflood.js - 9.4.4: the AI sound reader on a Telegram stream during FLOOD_WAIT
//   1. an AI read that draws FLOOD_WAIT tells the viewer nothing (no 'flood' note -> nothing over the video), waits
//      the flood out quietly and then returns the right bytes
//   2. parts already read for playback come from the cache (no Telegram request); a part the video needs goes first
//   3. at most one AI request in flight
//   4. the wait text: singular / few / plural; tg.js waitText(1) is not '1 seconds'
//   5. audiofetch reads a /tgstream/ address through tgplay's AI way (never the plain fetch beside the <video>)
//   6. player.js: a flood during playback is not written to the status line over the video
const fs = require('fs'), path = require('path'), vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log('FAIL', m); } }
const later = (ms) => new Promise((r) => setTimeout(r, ms || 0));

function load(TG, GramJS) {
  let swListener = null;
  const providers = {};
  const TN = {i18n: {add: () => {}}, t: (k, ...a) => k + (a.length ? ':' + a.join(',') : ''), get: (k, d) => d, put: () => {},
    registerProvider: (name, impl) => { providers[name] = impl; }, tg: async () => TG};
  const box = {TN, TG, GramJS, console, setTimeout, clearTimeout, URL, Blob, Uint8Array, Promise, Date, Math, Symbol, AbortController,
    navigator: {userAgent: 'Mozilla/5.0 Chrome/120', serviceWorker: {controller: {}, addEventListener: (type, fn) => { if (type === 'message') swListener = fn; }}},
    isSecureContext: true, location: {href: 'https://site.example/web/#/x'}, crypto: require('crypto').webcrypto,
    document: {createElement: () => ({canPlayType: () => 'probably'}), querySelectorAll: () => []}};
  box.self = box; box.window = box;
  vm.runInNewContext(fs.readFileSync(path.join(WEB, 'tgplay.js'), 'utf8'), box, {filename: 'tgplay.js'});
  const ask = (msg) => new Promise((res) => swListener({data: msg, ports: [{postMessage: (m) => res(m)}]}));
  return {tp: providers.tgplay, ask, box};
}
function telegram() {
  const log = {parts: [], running: 0, maxAi: 0, floods: 0, floodNext: 0};
  const SIZE = 8 * 512 * 1024;
  const big = (v) => ({v, multiply: (x) => big(v * x), add: (x) => big(v + x), toString: () => String(v)});
  const doc = {className: 'Document', id: 'd1', accessHash: 'h', fileReference: 'r', dcId: 2, size: big(SIZE), mimeType: 'video/mp4',
    attributes: [{className: 'DocumentAttributeFilename', fileName: 'Kukhnya S01E07.mp4'}]};
  const client = {
    getMessages: async (peer, q) => [{id: q.ids, peerId: peer, media: {document: doc}}],
    iterDownload: (q) => {
      const part = Math.floor(q.offset.v / q.requestSize);
      let done = false;
      const it = {
        [Symbol.asyncIterator]() { return it; },
        next() {
          if (done) return Promise.resolve({done: true});
          if (log.floodNext > 0) { log.floodNext--; log.floods++; return Promise.reject(Object.assign(new Error('A wait of 1 seconds is required'), {errorMessage: 'FLOOD_WAIT', seconds: 1})); }
          log.parts.push(part); log.running++;
          return new Promise((res) => setTimeout(() => { done = true; log.running--; const b = new Uint8Array(q.requestSize); b[0] = part + 1; res({done: false, value: b}); }, 20));
        },
        return() { done = true; return Promise.resolve({done: true}); },
      };
      return it;
    },
  };
  return {TG: {client: async () => client, touch() {}, health: async () => true}, log, SIZE,
    GramJS: {Api: {InputDocumentFileLocation: function (x) { Object.assign(this, x); }}}};
}

(async () => {
  const PART = 512 * 1024;
  // ------------------------------------------------------------ 1-3
  {
    const tg = telegram();
    const {tp, ask} = load(tg.TG, tg.GramJS);
    const notes = [];
    const h = await tp.open({peer: '@chan', msg: 7}, {onEvent: (ev) => notes.push(ev)});
    // playback reads part 0 (and its read-ahead)
    const r0 = await ask({tgplay: 'read', key: h.key, start: 0, end: PART - 1, rid: 'a'});
    ok(r0.ok, 'playback part 0 read');
    await later(150);
    const before = tg.log.parts.length;
    // 2. part 0 again for the AI: from the cache, no Telegram request
    const c = await tp.aiRead(h.url, 0, 1000);
    ok(c.bytes.length === 1001 && c.bytes[0] === 1, 'AI read of a cached part: right bytes');
    ok(tg.log.parts.length === before, 'AI read of a cached part asks Telegram nothing');
    // 1. a flood on the AI's part: quiet, waited out, then the bytes
    tg.log.floodNext = 1;
    const t0 = Date.now();
    const ai = tp.aiRead(h.url, 6 * PART, 7 * PART - 1);
    const ai2 = tp.aiRead(h.url, 7 * PART, 8 * PART - 1);   // 3. queued behind the first
    await later(60);
    ok(tg.log.floods === 1, 'the AI read drew a FLOOD_WAIT');
    ok(!notes.some((e) => e.type === 'flood' || e.type === 'error'), 'no flood / error note reaches the player (nothing over the video)');
    const r = await ai;
    ok(Date.now() - t0 >= 900, 'the AI waited the flood out (' + (Date.now() - t0) + ' ms)');
    ok(r.bytes.length === PART && r.bytes[0] === 7, 'after the wait the AI got the right part');
    const r2 = await ai2;
    ok(r2.bytes[0] === 8, 'the queued AI read followed');
    ok(!notes.some((e) => e.type === 'flood'), 'still no flood note after the AI resumed');
    // playback during an AI wait: the video's part is read first, the AI after it
    tg.log.floodNext = 0;
    const order0 = tg.log.parts.length;
    const pv = ask({tgplay: 'read', key: h.key, start: 3 * PART, end: 4 * PART - 1, rid: 'b'});
    const aiLate = tp.aiRead(h.url, 5 * PART + 10, 5 * PART + 20);
    const rv = await pv; await aiLate;
    ok(rv.ok, 'playback read during AI activity answered');
    const seq = tg.log.parts.slice(order0);
    ok(seq.indexOf(3) >= 0 && (seq.indexOf(5) < 0 || seq.indexOf(3) < seq.indexOf(5)), 'the video\'s part was asked before the AI\'s (' + seq + ')');
    // a playback flood is still told (the start screen may show it) with correct grammar
    // 11.10.0: the app's native player reading at / past the end gets no bytes (was a RangeError -> a failed read)
    let past = null;
    try { past = await tp.bridgeRead(h.key, tg.SIZE, tg.SIZE + 1000); } catch (e) { past = e; }
    ok(past instanceof Uint8Array && past.length === 0, '11.10.0: bridgeRead past the end -> 0 bytes, not an error (' + (past && past.message) + ')');
    const tail = await tp.bridgeRead(h.key, tg.SIZE - 10, tg.SIZE + 1000);
    ok(tail.length === 10, '11.10.0: bridgeRead across the end -> the last bytes only');
    tg.log.floodNext = 1;
    tp.close(h.url);
  }
  // ------------------------------------------------------------ 4. grammar
  {
    const tg = telegram();
    const {tp} = load(tg.TG, tg.GramJS);
    ok(tp.floodText(1) === 'tgplay_flood_one', 'one second -> the singular text');
    ok(tp.floodText(3) === 'tgplay_flood_few:3', '3 -> few');
    ok(tp.floodText(12) === 'tgplay_flood:12', '12 -> plural');
    ok(tp.floodText(22) === 'tgplay_flood_few:22', '22 -> few');
    ok(tp.floodText(21) === 'tgplay_flood_n1:21' && tp.floodText(51) === 'tgplay_flood_n1:51' && tp.floodText(11) === 'tgplay_flood:11', '11.10.0: 21 / 51 -> the ru one-form (21 секунду), 11 -> plural');
    const src = fs.readFileSync(path.join(WEB, 'tgplay.js'), 'utf8');
    ok(/tgplay_flood_one: 'טלגרם מבקש להמתין שנייה אחת'/.test(src), 'he singular text');
    ok(/tgplay_flood_one: 'Telegram просит подождать 1 секунду'/.test(src), 'ru singular text');
    const tgs = fs.readFileSync(path.join(WEB, 'tg.js'), 'utf8');
    ok(/tge_w_sec1: 'שנייה אחת'/.test(tgs) && /if \(s === 1\) return tx\('tge_w_sec1'\)/.test(tgs), 'tg.js waitText(1) singular');
  }
  // ------------------------------------------------------------ 5. audiofetch takes tgplay's AI way for /tgstream/
  {
    const calls = [], plain = [];
    const box = {console, setTimeout, clearTimeout, Uint8Array, Promise, Date, Math, TextDecoder, ArrayBuffer,
      TNTgAiFetch: async (u, init) => { calls.push(init && init.headers && init.headers.Range); return {ok: false, status: 502, headers: {get: () => null}, arrayBuffer: async () => new ArrayBuffer(0)}; },
      fetch: async () => { plain.push(1); throw new Error('plain fetch used'); }, location: {protocol: 'https:'}};
    box.self = box;
    vm.runInNewContext(fs.readFileSync(path.join(WEB, 'audiofetch.js'), 'utf8'), box, {filename: 'audiofetch.js'});
    const AF = box.TNAudioFetch;
    await AF.open({src: 'https://site.example/web/tgstream/abcdef0123456789', kind: 'file'}, {native: null});
    ok(calls.length > 0, 'the sound reader asked tgplay\'s AI way');
    ok(plain.length === 0, 'the plain fetch (SW, beside the video) was not used');
    ok(calls.every((x) => { const m = /bytes=(\d+)-(\d+)/.exec(String(x)); return m && Number(m[2]) - Number(m[1]) < 2097152; }), 'contiguous reads of at most 2 MB');
  }
  // ------------------------------------------------------------ 6. player.js: no flood text over a playing video
  {
    const pl = fs.readFileSync(path.join(WEB, 'player.js'), 'utf8');
    ok(/ev\.type === 'flood' && s\.tgRead > 0\) \{ if \(status\.textContent === ev\.text\) say\(''\); \}/.test(pl), 'player: a flood during playback is not shown over the video');
  }
  console.log(fails ? 'FAILED ' + fails + '/' + n : 'OK ' + n + ' checks');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('CRASH', e && e.stack || e); process.exit(1); });
