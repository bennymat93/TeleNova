'use strict';
// node src/qa/web/t_tg_first.js - 6.7.5, Telegram playback (web/tgplay.js) with a mocked service worker and client:
//   1. first bytes first: a cold open range ('bytes=a-', open:true in the read message) is answered with part 0 alone,
//      parts 1-3 are queued behind it; a closed range and a message without the flag are 12.0: the first part at once, the rest beside it
//   2. the head map: a link test keeps the source and part 0; open() of that file asks Telegram for neither again
//   3. a starting stream owns the line: queued tests are dropped, running ones ended (the iterator's return())
//   4. info(): the type of a file sent as a document comes from its extension
//   5. prewarm / bridgeInfo / bridgeRead, the timing marks
const fs = require('fs'), path = require('path'), vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log('FAIL', m); } }
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), (m || '') + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')');
const later = (ms) => new Promise((r) => setTimeout(r, ms || 0));

function load(extra) {
  let swListener = null;
  const providers = {}, store = {}, marks = [];
  const TN = {i18n: {add: () => {}}, t: (k, ...a) => k + (a.length ? ':' + a.join(',') : ''), get: (k, d) => (k in store ? store[k] : d), put: (k, v) => { store[k] = v; },
    registerProvider: (name, impl) => { providers[name] = impl; }, tg: async () => box.TG};
  const box = Object.assign({TN, console, setTimeout, clearTimeout, URL, Blob, Uint8Array, Promise, Date, Math, Symbol, AbortController,
    navigator: {userAgent: 'Mozilla/5.0 Chrome/120', serviceWorker: {controller: {}, addEventListener: (type, fn) => { if (type === 'message') swListener = fn; }}},
    isSecureContext: true, location: {href: 'https://site.example/web/#/x'}, crypto: require('crypto').webcrypto,
    document: {createElement: () => ({canPlayType: (m) => (/mp4/.test(m) ? 'probably' : '')}), querySelectorAll: () => []},
    TNPerf: {mark: (stage, extra2) => marks.push([stage, extra2 && extra2.x])}}, extra || {});
  box.self = box; box.window = box;
  vm.runInNewContext(fs.readFileSync(path.join(WEB, 'tgplay.js'), 'utf8'), box, {filename: 'tgplay.js'});
  const ask = (msg) => new Promise((res) => swListener({data: msg, ports: [{postMessage: (m) => res(m)}]}));
  return {tp: providers.tgplay, ask, box, marks, store};
}
const byteAt = (i) => (i * 7 + (i >> 9)) & 255;
// a part source that records what was read, with a gate per part (so a test can see what is asked before it arrives)
function source(size, o) {
  const reads = [], gates = {};
  const src = {size, mime: (o && o.mime) || 'video/mp4', name: 'Film.mp4', readPart: async (i, len) => {
    reads.push(i);
    if (o && o.hold) await new Promise((r) => { gates[i] = r; });
    const from = i * len, m = Math.max(0, Math.min(len, size - from)), b = new Uint8Array(m);
    for (let k = 0; k < m; k += 4096) b[k] = byteAt(from + k);
    b[m - 1] = byteAt(from + m - 1);
    return b;
  }};
  return {src, reads, gates};
}

// a mocked Telegram: one document per message id; every download is one 512 KB part through an async iterator
function telegram(o) {
  const log = {messages: 0, parts: [], returned: 0, running: 0};
  const SIZE = (o && o.size) || 5 * 512 * 1024 + 777;
  const big = (v) => ({v, multiply: (x) => big(v * x), add: (x) => big(v + x), toString: () => String(v)});
  const docOf = (id) => ({className: 'Document', id: 'd' + id, accessHash: 'h', fileReference: 'r', dcId: 2, size: big(SIZE), mimeType: (o && o.mime) || 'video/mp4',
    attributes: [{className: 'DocumentAttributeFilename', fileName: 'Film ' + id + '.mp4'}]});
  const client = {
    getMessages: async (peer, q) => { log.messages++; return [{id: q.ids, peerId: peer, media: {document: docOf(q.ids)}}]; },
    iterDownload: (q) => {
      const part = Math.floor(q.offset.v / q.requestSize);
      let end = null, done = false;
      log.parts.push(part); log.running++;
      const it = {
        [Symbol.asyncIterator]() { return it; },
        next() {
          if (done) return Promise.resolve({done: true, value: undefined});
          return new Promise((res) => {
            end = () => { done = true; log.running--; res({done: true, value: undefined}); };
            const give = () => { if (done) return; done = true; log.running--; const len = Math.max(0, Math.min(q.requestSize, SIZE - q.offset.v)); const b = new Uint8Array(len); b[0] = part + 1; res({done: false, value: b}); };
            if (o && o.hold) o.hold.push(give); else setTimeout(give, (o && o.ms) || 1);
          });
        },
        return() { log.returned++; if (end) end(); else { done = true; log.running--; } return Promise.resolve({done: true, value: undefined}); },
      };
      return it;
    },
  };
  const TG = {client: async () => client, touch() {}, health: async () => true};
  return {TG, log, SIZE, GramJS: {Api: {InputDocumentFileLocation: function (x) { Object.assign(this, x); }}}};
}

(async () => {
  // ------------------------------------------------------------ 1. first bytes first
  {
    const {tp, ask} = load();
    const PART = tp.PART, SIZE = PART * 8 + 100;
    // a cold stream, open range from 0: only part 0 is asked from Telegram, and the answer is part 0
    let s = source(SIZE, {hold: true});
    let h = await tp.openSource(s.src, {});
    eq(h.head, undefined, 'openSource has no head (only open() of a Telegram reference has)');
    let p = ask({tgplay: 'read', key: h.key, rid: 'r1', start: 0, end: 4 * PART - 1, open: true});
    await later(5);
    eq(s.reads, [0], 'cold + open: part 0 has the line alone');
    s.gates[0]();
    let got = await p;
    ok(got.ok && got.bytes.byteLength === PART && new Uint8Array(got.bytes)[4096] === byteAt(4096), 'the answer is part 0 alone (512 KB), not the 2 MB asked');
    await later(5);
    eq(s.reads.slice().sort(), [0, 1, 2, 3], 'once part 0 is here, parts 1-3 are queued (and no further)');
    [1, 2, 3].forEach((i) => s.gates[i] && s.gates[i]());
    await later(5);
    // the stream is warm now: an open range gets the usual capped answer
    p = ask({tgplay: 'read', key: h.key, rid: 'r2', start: PART, end: 3 * PART - 1, open: true});
    await later(5); [4, 5, 6, 7, 8].forEach((i) => s.gates[i] && s.gates[i]());
    got = await p;
    eq(got.bytes.byteLength, 2 * PART, 'a warm stream answers an open range in full');
    tp.close(h.key);
    // cold + open, starting inside part 0: the rest of part 0
    s = source(SIZE); h = await tp.openSource(s.src, {});
    got = await ask({tgplay: 'read', key: h.key, start: 1000, end: 1000 + 2 * 1048576 - 1, open: true});
    ok(got.bytes.byteLength === PART - 1000 && new Uint8Array(got.bytes)[4096 - 1000] === byteAt(4096), 'cold + open from byte 1000: up to the end of part 0');
    tp.close(h.key);
    // cold + open, but the range starts past part 0 (a resume / the tail): 12.0: the first part at once, the rest beside it
    s = source(SIZE); h = await tp.openSource(s.src, {});
    got = await ask({tgplay: 'read', key: h.key, start: 2 * PART, end: 4 * PART - 1, open: true});
    eq([got.bytes.byteLength, s.reads.slice().sort()], [PART, [2, 3]], 'cold + open past part 0: answered with the first part, the rest is on its way, nothing else');
    tp.close(h.key);
    // cold + closed range (the engine asks 1 MiB + 1 and treats a short answer as a broken file): every byte
    s = source(SIZE); h = await tp.openSource(s.src, {});
    got = await ask({tgplay: 'read', key: h.key, start: 0, end: 1048576});
    eq([got.bytes.byteLength, s.reads.slice().sort()], [1048577, [0, 1, 2]], 'cold + closed range: all bytes asked');
    tp.close(h.key);
    // no flag at all (an old service worker with this page): today's answer
    s = source(SIZE); h = await tp.openSource(s.src, {});
    got = await ask({tgplay: 'read', key: h.key, start: 0, end: 2 * 1048576 - 1});
    eq([got.bytes.byteLength, s.reads.slice().sort()], [2 * 1048576, [0, 1, 2, 3]], 'no open flag: the whole capped range, as before');
    got = await ask({tgplay: 'read', key: h.key, start: 0, end: 99, open: 1});
    eq(got.bytes.byteLength, 100, 'open must be exactly true');
    tp.close(h.key);
    // a file smaller than one part
    s = source(3000); h = await tp.openSource(s.src, {});
    got = await ask({tgplay: 'read', key: h.key, start: 0, end: 2999, open: true});
    await later(5);
    eq([got.bytes.byteLength, s.reads], [3000, [0]], 'a tiny file: its one part, nothing queued after it');
    tp.closeAll();
  }

  // ------------------------------------------------------------ 2. the head map
  {
    const tg = telegram();
    const {tp, ask, marks} = load({TG: tg.TG, GramJS: tg.GramJS});
    const PART = tp.PART, ref = {peer: '-1001234', msg: 5};
    eq([tp.headKey(ref), tp.headKey({message: {id: 9, peerId: {channelId: 77}}}), tp.headKey({key: 'abc'}), tp.headKey({peer: 'x'}), tp.headKey(null)], ['-1001234:5', '77:9', '', '', ''], 'headKey');
    const pr = await tp.probe(ref);
    eq([pr.head.length, pr.size, pr.mime, pr.name, pr.head[0], tg.log.messages, tg.log.parts], [262144, tg.SIZE, 'video/mp4', 'Film 5.mp4', 1, 1, [0]], 'a test: one getMessages, part 0 once');
    ok(pr.mbit > 0 && tp.stats().heads === 1, 'the line is measured and the head is kept');
    const pr2 = await tp.probe(ref);
    eq([pr2.mbit, pr2.head.length, tg.log.messages, tg.log.parts], [0, 262144, 1, [0]], 'the same file tested again: the kept answer, Telegram is not asked');
    marks.length = 0;
    const h = await tp.open(ref, {});
    eq([tg.log.messages, tg.log.parts, h.head && h.head.length, h.size, h.mime, tp.stats().heads], [1, [0], PART, tg.SIZE, 'video/mp4', 0], 'open() after a test: no second getMessages, no second part 0, head = part 0');
    ok(/\/tgstream\/[0-9a-f]{24}$/.test(h.url) && h.tgLink === 'https://t.me/c/1234/5', 'the handle is the usual one');
    eq(marks, [['tg_source', 'reused'], ['tg_part0', 'reused']], 'timing marks of a reused source');
    const got = await ask({tgplay: 'read', key: h.key, start: 0, end: 4 * PART - 1, open: true});
    eq([got.bytes.byteLength, new Uint8Array(got.bytes)[0], tg.log.parts.filter((p) => p === 0).length], [PART, 1, 1], 'the first request is answered from the seeded part 0');
    await later(20);
    eq(tg.log.parts.slice().sort(), [0, 1, 2, 3], 'then parts 1-3 are read');
    eq(tp.status(h.key).cached, 4, 'the seeded part sits in the stream\'s own cache');
    const own = await tp.probe({key: h.key});
    eq([own.mbit, own.head[0]], [0, 1], 'probe of the open stream still reads through its cache');
    tp.close(h.key);
    // the entry was used once: the next open asks Telegram again, and has no head
    marks.length = 0;
    const h2 = await tp.open(ref, {});
    eq([tg.log.messages, h2.head, marks[0]], [2, null, ['tg_source', 'fetched']], 'an untested file: getMessages, head null');
    await ask({tgplay: 'read', key: h2.key, start: 0, end: 99, open: true});
    ok(marks.some((m) => m[0] === 'tg_part0'), 'tg_part0 is marked when part 0 arrives');
    tp.close(h2.key);
    // only the last 6 tested files are kept
    for (let i = 10; i < 18; i++) await tp.probe({peer: '-1001234', msg: i});
    eq(tp.stats().heads, 6, 'the head map holds 6 files');
    const m0 = tg.log.messages;
    await tp.probe({peer: '-1001234', msg: 10});
    eq(tg.log.messages, m0 + 1, 'the oldest one was dropped (it is fetched again)');
    // a part source handed in directly (tests) is never kept
    const raw = [];
    const pr3 = await tp.probe({readPart: async (i, sz) => { raw.push(i); return new Uint8Array(sz); }, size: PART * 2, mime: 'video/mp4'});
    ok(raw.length === 1 && pr3.mbit > 0 && tp.stats().heads === 6, 'a bare part source: read directly, not kept');
    tp.closeAll();
  }

  // ------------------------------------------------------------ 3. a starting stream owns the Telegram line
  {
    const hold = [];
    const tg = telegram({hold});
    const {tp} = load({TG: tg.TG, GramJS: tg.GramJS});
    // five tests at once: three read (read-ahead priority never takes the last slot), two wait in the queue
    const res = [];
    for (let i = 1; i <= 5; i++) tp.probe({peer: '@chan_name', msg: i}).then((r) => res.push(['ok', i]), (e) => res.push([e.code, i]));
    await later(10);
    eq([tg.log.parts.length, tg.log.running], [3, 3], 'tests read at low priority: 3 at a time, one slot stays free');
    const opening = tp.open({peer: '@chan_name', msg: 99}, {});
    let during = null;
    try { await tp.probe({peer: '@chan_name', msg: 50}); } catch (e) { during = e.code; }
    eq(during, 'TGPLAY_BUSY', 'no new test starts while a stream is opening');
    const h = await opening;
    await later(10);
    eq(res.map((r) => r[0]), ['TGPLAY_BUSY', 'TGPLAY_BUSY', 'TGPLAY_BUSY', 'TGPLAY_BUSY', 'TGPLAY_BUSY'], 'every test ends as TGPLAY_BUSY (the sheet shows "not tested", not "dead")');
    eq([tg.log.returned, tg.log.running, tg.log.parts.length], [3, 0, 3], 'running downloads were ended through the iterator; the queued two never started');
    eq(tp.stats().heads, 0, 'an ended test keeps nothing');
    let busy = null;
    try { await tp.probe({peer: '@chan_name', msg: 51}); } catch (e) { busy = e.code; }
    eq(busy, 'TGPLAY_BUSY', 'and none starts while the stream plays');
    tp.close(h.key);
    // the caller's own signal: TGPLAY_STOPPED, the download ended
    const ctl = new AbortController();
    const p = tp.probe({peer: '@chan_name', msg: 60}, {signal: ctl.signal});
    await later(10);
    const r0 = tg.log.returned;
    ctl.abort();
    let code = null;
    try { await p; } catch (e) { code = e.code; }
    eq([code, tg.log.returned - r0, tg.log.running], ['TGPLAY_STOPPED', 1, 0], 'the caller\'s signal ends the read as TGPLAY_STOPPED');
    const gone = new AbortController(); gone.abort();
    code = null;
    try { await tp.probe({peer: '@chan_name', msg: 61}, {signal: gone.signal}); } catch (e) { code = e.code; }
    eq(code, 'TGPLAY_STOPPED', 'a signal that is already aborted: nothing is asked');
    // a test that finishes normally after all this (the line is free again)
    const fine = tp.probe({peer: '@chan_name', msg: 70});
    await later(10); hold.splice(0).forEach((give) => give());
    ok((await fine).head.length === 262144, 'a later test runs normally');
    // prewarm never rejects
    const w = tp.prewarm({peer: '@chan_name', msg: 70});
    eq(await w, true, 'prewarm of a tested file: true at once');
    const h3 = await tp.open({peer: '@chan_name', msg: 70}, {});
    eq(await tp.prewarm({peer: '@chan_name', msg: 71}), false, 'prewarm while a stream plays: false, no rejection');
    // the native-shell bridge reads the same stream
    eq(tp.bridgeInfo(h3.key), {size: tg.SIZE, mime: 'video/mp4', name: 'Film 70.mp4'}, 'bridgeInfo');
    eq(tp.bridgeInfo('nope'), null, 'bridgeInfo of an unknown key');
    const bytes = await tp.bridgeRead(h3.url, 10, 109);
    eq([bytes.length, bytes instanceof Uint8Array], [100, true], 'bridgeRead: the bytes asked, from the seeded part');
    let bad = null;
    try { await tp.bridgeRead('nope', 0, 9); } catch (e) { bad = e.code; }
    eq(bad, 'TGPLAY_GONE', 'bridgeRead of an unknown key');
    tp.closeAll();
  }

  // ------------------------------------------------------------ 4. info(): the type by extension
  {
    const {tp} = load();
    const doc = (name, mime) => ({mimeType: mime, size: '1000', attributes: name ? [{className: 'DocumentAttributeFilename', fileName: name}] : []});
    const by = (name) => tp.info(doc(name, 'application/octet-stream')).mime;
    eq(['a.avi', 'a.ts', 'a.m2ts', 'a.MTS', 'a.mov', 'a.m4v', 'a.flv', 'a.wmv', 'a.mpg', 'a.ogv', 'a.3gp', 'a.mkv', 'a.webm', 'a.mp4', 'a.bin', ''].map(by),
      ['video/x-msvideo', 'video/mp2t', 'video/mp2t', 'video/mp2t', 'video/quicktime', 'video/mp4', 'video/x-flv', 'video/x-ms-wmv', 'video/mpeg', 'video/ogg', 'video/3gpp',
        'video/x-matroska', 'video/webm', 'video/mp4', 'video/mp4', 'video/mp4'], 'a document without a media type: by extension, mp4 only when unknown');
    eq(tp.info(doc('a.avi', 'video/x-matroska')), {mime: 'video/x-matroska', name: 'a.avi', size: 1000}, 'Telegram\'s own video type wins over the name');
    eq(tp.info(doc('', 'Audio/MPEG')).mime, 'audio/mpeg', 'an audio type is kept');
  }

  // ------------------------------------------------------------ 5. the source text: nothing protected, ES2019
  {
    const src = fs.readFileSync(path.join(WEB, 'tgplay.js'), 'utf8');
    ok(!/\?\.|\?\?|\bBigInt\b|\.at\(|replaceAll|#[a-z]+\s*[=(;]/.test(src.replace(/\/\/.*$/gm, '').replace(/'[^'\n]*'/g, "''")), 'tgplay.js stays ES2019 (no ?. / ?? / BigInt / .at / replaceAll)');
    ok(!/MediaKeys|requestMediaKeySystemAccess|encrypted/i.test(src), 'no protected-stream code');
    ok(/read\(d\.key, d\.start, d\.end, d\.rid, d\.open === true\)/.test(src), 'the open flag of the read message reaches read()');
  }

  console.log(fails ? 't_tg_first FAILED ' + fails + ' of ' + n : 't_tg_first OK (' + n + ' checks)');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
