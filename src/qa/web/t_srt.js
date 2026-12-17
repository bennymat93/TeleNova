'use strict';
// node src/qa/web/t_srt.js [fixtureDir]  - offline tests for web/srt.js + web/subs.js (WP-6), with mocked network.
// fixtureDir (optional) may hold real downloads: f.bin (Wizdom zip), y.zip (YIFY zip), y.html (YIFY movie page).
const path = require('path');
const fs = require('fs');
const assert = require('assert');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const T = require(path.join(WEB, 'srt.js'));
globalThis.TNSrt = T;
const S = require(path.join(WEB, 'subs.js'));
const FIX = process.argv[2];
let n = 0;
const ok = (name) => { n++; console.log('ok', n, name); };

(async () => {
  // ---- parse / vtt / srt / shift
  const srt = '1\r\n00:00:01,500 --> 00:00:03,000\r\n{\\an8}<font color="red">Hello</font> & <i>you</i>\r\n\r\n' +
    '2\n00:01:02,05 --> 00:01:04,000\nLine A\nLine B\n\n3\n00:00:00,000 --> 00:00:00,500\n\n';
  const cues = T.parse(srt);
  assert.strictEqual(cues.length, 2);
  assert.strictEqual(cues[0].text, 'Hello &amp; <i>you</i>');
  assert.strictEqual(cues[1].start, 62.05);
  ok('parse srt (tags, ASS overrides, empty cue, 2-digit ms)');
  const vtt = T.toVtt(srt);
  assert.ok(vtt.startsWith('WEBVTT\n\n00:00:01.500 --> 00:00:03.000\n'));
  assert.deepStrictEqual(T.parse(vtt).map((c) => c.start), [1.5, 62.05]);
  ok('toVtt round trip');
  // 11.6.0: no blank line between cues -> every timing line is its own cue; entities are not escaped twice
  assert.deepStrictEqual(T.parse('1\n00:00:01,000 --> 00:00:02,000\nHello\n2\n00:00:03,000 --> 00:00:04,000\nWorld\n\n3\n00:00:05,000 --> 00:00:06,000\n42\n')
    .map((c) => [c.start, c.text]), [[1, 'Hello'], [3, 'World'], [5, '42']]);
  assert.strictEqual(T.cleanText('Tom &amp; Jerry &quot;hi&quot; &#39;x&#39; &#x5D0; a<b'), 'Tom &amp; Jerry "hi" \'x\' \u05d0 a&lt;b');
  ok('11.6.0: cues without blank lines, entities decoded once');
  assert.ok(T.toSrt(cues).includes('00:01:02,050 --> 00:01:04,000'));
  ok('toSrt');
  const sh = T.shift(cues, -2);
  assert.strictEqual(sh[0].start, 0); assert.strictEqual(sh[1].start, 60.05);
  ok('shift clamps at 0');

  // ---- decode
  const heb = new TextDecoder().decode(new Uint8Array([0xd7, 0xa9, 0xd7, 0x9c, 0xd7, 0x95, 0xd7, 0x9d]));
  const cp1255 = new Uint8Array([0xf9, 0xec, 0xe5, 0xed, 0x20, 0x31]);   // "שלום 1"
  assert.strictEqual(T.decode(cp1255, 'he'), heb + ' 1');
  assert.strictEqual(T.decode(new Uint8Array([0xef, 0xbb, 0xbf, 0x41]), 'he'), 'A');
  assert.strictEqual(T.decode(new Uint8Array([0xef, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]), 'ru'), 'привет');
  ok('decode BOM / windows-1255 / windows-1251');

  // ---- releaseScore
  assert.ok(T.releaseScore('The.Matrix.1999.1080p.BluRay.x264-HiDt', 'The.Matrix.1999.1080p.BluRay.DTS.x264-HiDt') > 0.7);
  assert.ok(T.releaseScore('The.Matrix.1999.1080p.BluRay.x264-HiDt', 'Matrix.1999.DVDrip.XviD') < 0.5);
  ok('releaseScore');

  // ---- zip: a stored entry built here, plus the real downloads when given
  const body = new TextEncoder().encode('1\n00:00:01,000 --> 00:00:02,000\nhi\n');
  const name = new TextEncoder().encode('a.srt');
  const crc = 0;
  const lh = new Uint8Array(30 + name.length); const dl = new DataView(lh.buffer);
  dl.setUint32(0, 0x04034b50, true); dl.setUint16(8, 0, true); dl.setUint32(18, body.length, true); dl.setUint32(22, body.length, true);
  dl.setUint16(26, name.length, true); lh.set(name, 30);
  const cd = new Uint8Array(46 + name.length); const dc = new DataView(cd.buffer);
  dc.setUint32(0, 0x02014b50, true); dc.setUint16(10, 0, true); dc.setUint32(16, crc, true); dc.setUint32(20, body.length, true);
  dc.setUint32(24, body.length, true); dc.setUint16(28, name.length, true); dc.setUint32(42, 0, true); cd.set(name, 46);
  const eo = new Uint8Array(22); const de = new DataView(eo.buffer);
  de.setUint32(0, 0x06054b50, true); de.setUint16(8, 1, true); de.setUint16(10, 1, true); de.setUint32(12, cd.length, true);
  de.setUint32(16, lh.length + body.length, true);
  const zip = new Uint8Array([...lh, ...body, ...cd, ...eo]);
  assert.ok(T.isZip(zip));
  const ents = await T.unzip(zip);
  assert.strictEqual(T.pickFile(ents).name, 'a.srt');
  assert.strictEqual(T.decode(T.pickFile(ents).bytes), '1\n00:00:01,000 --> 00:00:02,000\nhi\n');
  ok('unzip stored entry');
  let wizBytes = null;
  if (FIX && fs.existsSync(path.join(FIX, 'f.bin'))) {
    wizBytes = fs.readFileSync(path.join(FIX, 'f.bin'));
    const v = await S._internal.toVttText(wizBytes, 'he');
    const c = T.parse(v);
    assert.ok(c.length > 500 && /[א-ת]/.test(c[10].text), 'hebrew cues');
    ok('real Wizdom zip -> ' + c.length + ' Hebrew cues');
  }
  if (FIX && fs.existsSync(path.join(FIX, 'y.zip'))) {
    const v = await S._internal.toVttText(fs.readFileSync(path.join(FIX, 'y.zip')), 'he');
    assert.ok(T.parse(v).length > 300);
    ok('real YIFY deflate zip -> ' + T.parse(v).length + ' cues');
  }
  if (FIX && fs.existsSync(path.join(FIX, 'y.html'))) {
    const rows = S._internal.parseYify(fs.readFileSync(path.join(FIX, 'y.html'), 'utf8'));
    const he = rows.filter((r) => r.lang === 'he');
    assert.ok(rows.length > 50 && he.length >= 1 && he[0].page.startsWith('/subtitles/'));
    ok('parseYify: ' + rows.length + ' rows, ' + he.length + ' Hebrew');
  }

  // ---- Ktuvit password encoding == ktuvitauth.encode_password (values printed by the Python code)
  assert.strictEqual(Buffer.from(S._internal.ktIv('ab-1c@face.co')).toString('hex'), 'ffff0cface0000000000000000000000');
  assert.strictEqual(await S._internal.ktEncode('ab-1c@face.co', 'pässw0rd!'), 'W2Bbpo4keN1IvMWWdm6PAHOIHpJWPaVrA/o9vbyC+fU=');
  assert.strictEqual(await S._internal.ktEncode('x0x1-2ef@d.com', 'pässw0rd!'), 'T9DqlHFP+2RtOG+sgJMdOkeNoDV0o9jD5V1Zqpj2a2M=');
  assert.strictEqual(await S._internal.ktEncode('Test.User@Mail.com', 'pässw0rd!'), 'Jl4UPuonWKGPGgdRz4vz7nqVh70ZpHhhnRKSlUwpEJc=');
  ok('Ktuvit encode_password matches Python');
  const kt = S._internal.parseKtuvitRows('<table><tr><td><div style="float: right; font-weight: bold;">The.Matrix.1999.BluRay<br />x</div></td>' +
    '<td><a data-subtitle-id="ABC123">dl</a></td></tr><tr><td>no id</td></tr></table>');
  assert.deepStrictEqual(kt, [{id: 'ABC123', name: 'The.Matrix.1999.BluRay'}]);
  ok('parseKtuvitRows');

  // ---- Wizdom + aggregate with a mocked network
  const calls = [];
  const searchJson = FIX && fs.existsSync(path.join(FIX, 's.json')) ? fs.readFileSync(path.join(FIX, 's.json'), 'utf8')
    : JSON.stringify([{id: 1, versioname: 'Matrix.1999.DVDrip'}, {id: 2, versioname: 'The.Matrix.1999.1080p.BluRay.x264-HiDt'}]);
  S._fetch = async (url, opts) => {
    calls.push(url);
    if (/wizdom\.xyz\/api\/search/.test(url)) return new Response(searchJson);
    if (/wizdom\.xyz\/api\/files\/sub\//.test(url)) return new Response(wizBytes || zip);
    if (/yifysubtitles/.test(url)) return new Response('', {status: 403});
    throw new Error('unexpected ' + url);
  };
  const errors = {};
  const list = await S.find({type: 'movie', imdb: 'tt0133093', title: 'The Matrix', release: 'The.Matrix.1999.1080p.BluRay.x264-HiDt', lang: 'he'}, {errors});
  assert.ok(list.length >= 2 && list.every((x) => x.lang === 'he' && x.source === 'wizdom'));
  assert.ok(/1080p/.test(list[0].label), 'best release first: ' + list[0].label);
  assert.ok(errors.yify && !errors.wizdom);
  assert.ok(calls[0].includes('action=by_id') && calls[0].includes('imdb=tt0133093'));
  const v = await list[0].fetchVtt();
  assert.ok(v.startsWith('WEBVTT'));
  await list[0].fetchVtt();
  assert.strictEqual(calls.filter((u) => /files\/sub/.test(u)).length, 1, 'download cached');
  ok('Wizdom find + fetchVtt (mocked), YIFY error reported, OpenSubtitles/Ktuvit/AI skipped without keys');

  // ---- 11.5: the keyless OpenSubtitles source (Stremio's public v3 add-on): series id, languages kept, files read
  const osCalls = [];
  S._fetch = async (url) => {
    osCalls.push(url);
    if (/opensubtitles-v3\.strem\.io\/subtitles\/series\/tt0944947:2:3\.json$/.test(url)) {
      return new Response(JSON.stringify({subtitles: [
        {url: 'https://subs5.strem.io/a.srt', lang: 'heb'}, {url: 'https://subs5.strem.io/b.srt', lang: 'eng'},
        {url: 'https://subs5.strem.io/c.srt', lang: 'fre'}, {url: 'http://x.example/d.srt', lang: 'eng'}]}));
    }
    if (/subs5\.strem\.io\/a\.srt$/.test(url)) return new Response(srt);
    return new Response('', {status: 404});
  };
  const osf = await S._internal.SOURCES.osfree.find({type: 'tv', imdb: 'tt0944947', season: 2, episode: 3, lang: 'he'});
  assert.deepStrictEqual(osf.map((x) => x.lang), ['he', 'en'], 'french and plain http dropped: ' + osf.map((x) => x.lang));
  assert.ok(osf.every((x) => x.source === 'osfree'));
  assert.ok((await osf[0].fetchVtt()).startsWith('WEBVTT'));
  S._fetch = async () => new Response('', {status: 503});
  await assert.rejects(S._internal.SOURCES.osfree.find({type: 'movie', imdb: 'tt0133093', lang: 'he'}), /503/);
  ok('OpenSubtitles free (no key): series id, wanted languages only, https only, fetchVtt, errors surface');

  // ---- Gemini translation with a mocked fetch (no key -> clear error)
  await assert.rejects(S.translate(srt, 'he'), /Gemini|subs_need_key/);
  ok('translate without a key fails with a clear message');
  const AI = require(path.join(WEB, 'ai.js'));
  AI._cfg = (k) => ({gemini_key: 'TESTKEY'})[k] || '';
  const realFetch = globalThis.fetch;
  let seen = null;
  globalThis.fetch = async (url, o) => {
    seen = {url, key: o.headers['x-goog-api-key']};
    const user = JSON.parse(o.body).contents[0].parts[0].text;
    return new Response(JSON.stringify({candidates: [{content: {parts: [{text: user.split('\n').map((l) => l.replace('|', '|HE:')).join('\n')}]}}]}));
  };
  const tv = await S.translate(srt, 'he');
  globalThis.fetch = realFetch;
  assert.ok(!seen.url.includes('TESTKEY') && seen.key === 'TESTKEY', 'key only in a header');
  assert.deepStrictEqual(T.parse(tv).map((c) => c.text), ['HE:Hello &amp; <i>you</i>', 'HE:Line A\nLine B']);
  ok('AI translation (Gemini, mocked) -> VTT, key in header only, numbered lines, line breaks kept');

  // ---- 6.7 real-time scheduler (S._liveCore): first batch from the playback position, 180 s window, seek, cache
  {
    const cues = [];
    for (let i = 0; i < 400; i++) cues.push({start: i * 4, end: i * 4 + 3, text: 'L' + i});
    let pos = 600;                                    // playback at 10:00 -> cue 150
    const sent = [], added = {};
    const waits = [];
    const core = S._liveCore({cues, now: () => pos, add: (i, x) => { added[i] = x; },
      translate: (lines, f) => { sent.push({lines, fast: f.fast}); return new Promise((r) => waits.push(() => r(lines.map((l) => 'T' + l)))); }});
    core.tick();
    await new Promise((r) => setTimeout(r, 0));
    assert.strictEqual(sent.length, 2, 'two batches in flight from the start');
    assert.ok(!sent[1].fast && sent[1].lines.length === 30 && sent[1].lines[0] === 'L166', 'the second: the rest of the 3-minute window, the chosen model');
    assert.strictEqual(sent[0].lines[0], 'L150', 'the first batch starts at the playback position');
    assert.ok(sent[0].fast && sent[0].lines.length <= 20 && sent[0].lines.length === 16, 'first batch: small (the next 60 s), fast model');
    waits.shift()();
    await core.firstDone;
    await new Promise((r) => setTimeout(r, 0));
    assert.strictEqual(added[150], 'TL150');
    assert.strictEqual(core.busy, 1, 'the window is all asked for: nothing more until playback moves');
    assert.ok(sent.slice(1).every((b) => b.lines.length <= 40 && !b.fast), 'then batches of 40, the chosen model');
    while (waits.length) { waits.shift()(); await new Promise((r) => setTimeout(r, 0)); }
    const maxI = Math.max(...Object.keys(added).map(Number));
    assert.ok(cues[maxI].start <= pos + 180 && !added[Math.floor((pos + 181) / 4) + 1], 'stops when 3 minutes ahead are ready: ' + maxI);
    const before = sent.length;
    pos = 60; core.seek();                            // seek back: from the new position
    await new Promise((r) => setTimeout(r, 0));
    assert.strictEqual(sent[before].lines[0], 'L15', 'a seek re-prioritises from the new position');
    while (waits.length) { waits.shift()(); await new Promise((r) => setTimeout(r, 0)); }
    const all = [].concat(...sent.map((b) => b.lines));
    assert.strictEqual(new Set(all).size, all.length, 'no line is sent twice');
    // the device cache: lines already done are not sent again
    const sent2 = [];
    const core2 = S._liveCore({cues, now: () => 600, done: core.done, translate: (lines) => { sent2.push(lines); return Promise.resolve(lines); }});
    core2.tick();
    await core2.firstDone;
    await new Promise((r) => setTimeout(r, 0));
    assert.ok(![].concat(...sent2).some((l) => Number(l.slice(1)) < 196 && Number(l.slice(1)) >= 150), 'cached lines are not sent again');
    ok('real-time scheduler: playback position first, 180 s window, seek, cache');
    // a slow first batch: the fast model for prefetch while the lead is short
    let tnow = 0, pos3 = 0;
    const sent3 = [];
    const core3 = S._liveCore({cues, now: () => pos3, clock: () => tnow, translate: (lines, f) => { sent3.push(f.fast); tnow += 7000; return Promise.resolve(lines); }});
    core3.tick();
    await core3.firstDone;
    await new Promise((r) => setTimeout(r, 0));
    const k = sent3.length;
    pos3 = 170; core3.tick();                         // playback moves on: the lead is short
    await new Promise((r) => setTimeout(r, 0));
    assert.ok(sent3.length > k && sent3[k] === true, 'a first batch slower than 6 s -> the fast model for prefetch: ' + sent3);
    ok('real-time: slow first batch switches prefetch to the fast model');
    // 6.7.1: a seek while batches are still in flight -> a small urgent fast batch at once (one over the limit)
    let pos4 = 0;
    const sent4 = [], waits4 = [];
    const core4 = S._liveCore({cues, busy: 1, now: () => pos4, translate: (lines, f) => { sent4.push({lines, fast: f.fast, first: f.first}); return new Promise((r) => waits4.push(() => r(lines))); }});
    core4.tick();
    await new Promise((r) => setTimeout(r, 0));
    waits4.shift()();
    await core4.firstDone;
    await new Promise((r) => setTimeout(r, 0));
    assert.strictEqual(core4.busy, 1, 'the busy limit is reached');
    const b4 = sent4.length;
    pos4 = 1200; core4.seek();
    await new Promise((r) => setTimeout(r, 0));
    assert.ok(sent4.length === b4 + 1, 'one urgent batch at once, despite the busy limit');
    assert.ok(sent4[b4].fast && sent4[b4].first && sent4[b4].lines[0] === 'L300' && sent4[b4].lines.length <= 20, 'small fast urgent batch at the new position');
    while (waits4.length) { waits4.shift()(); await new Promise((r) => setTimeout(r, 0)); }
    ok('real-time: a seek during in-flight batches gets the urgent fast batch');
  }

  // ---- 6.7.3: the scheduler reports its state (the player's status line): done / total / lead, errors, cache, seek
  {
    const cues = Array.from({length: 300}, (_, i) => ({start: i * 4, end: i * 4 + 3, text: 'L' + i}));
    const tick = () => new Promise((r) => setTimeout(r, 0));
    let pos = 0;
    const states = [], waits = [];
    const core = S._liveCore({cues, now: () => pos, onState: (x) => states.push(x),
      translate: (lines) => new Promise((r) => waits.push(() => r(lines)))});
    core.tick();
    await tick();
    assert.strictEqual(states.length, 0, 'nothing to report before a batch returned');
    waits.shift()();
    await core.firstDone; await tick();
    const s1 = states[states.length - 1];
    assert.ok(s1.ok && s1.first && s1.done === 16 && s1.total === 300 && s1.lead > 60 && s1.lead <= 64, 'after the first batch: 16/300, the lead in seconds: ' + JSON.stringify(s1));
    waits.shift()(); await tick();
    const s2 = states[states.length - 1];
    assert.ok(s2.done === 46 && s2.lead > 180 && core.progress().done === 46 && core.lead() === s2.lead, 'after the second: 46 lines, the 3-minute window ready');
    pos = 800; core.seek(); await tick();
    const s3 = states.find((x) => x.seek);
    assert.ok(s3 && s3.lead <= 0 && s3.done === 46, 'a seek to lines not translated yet: the lead is gone (catching up)');
    while (waits.length) { waits.shift()(); await tick(); }
    assert.ok(states[states.length - 1].lead > 60 && states[states.length - 1].done > 46, 'and it rises again when the urgent batch is back');
    ok('real-time: onState reports done / total / lead after every batch and on a seek');
    // a passing refusal (rate) is reported and the run goes on; a refused key ends it (firstDone false)
    const st2 = [];
    let n2 = 0;
    const core2 = S._liveCore({cues, now: () => 0, onState: (x) => st2.push(x), onError: () => {},
      translate: (lines) => (++n2 === 1 ? Promise.reject(Object.assign(new Error('429'), {code: 'rate', retryAfter: 30000})) : Promise.resolve(lines))});
    core2.tick();
    assert.strictEqual(await core2.firstDone, true, 'a rate refusal does not end the run');
    await tick();
    const e2 = st2.find((x) => x.err);
    assert.ok(e2 && e2.err.code === 'rate' && e2.err.retryAfter === 30000 && e2.hard === false && st2[st2.length - 1].done > 0, 'the error is reported with its wait, later batches continue');
    // 6.7.4: a batch that fails at once (offline) is asked again after a pause, not in a loop without one (the page
    // froze: the loop ran in microtasks); a success ends the pause, a seek tries once at once
    {
      let n5 = 0, pos5 = 0;
      const core5 = S._liveCore({cues, now: () => pos5, onError: () => {}, retryMs: () => 60,
        translate: (lines) => (++n5 <= 6 ? Promise.reject(Object.assign(new Error('offline'), {code: 'network'})) : Promise.resolve(lines))});
      core5.tick();
      await new Promise((r) => setTimeout(r, 25));
      assert.ok(n5 === 2, 'two batches in flight failed and nothing was asked again yet: ' + n5);
      core5.tick(); core5.tick();
      await tick();
      assert.ok(n5 === 2, 'timeupdate does not break the pause: ' + n5);
      core5.seek();
      await tick();
      assert.ok(n5 > 2 && n5 <= 4, 'a seek tries once more at once: ' + n5);
      assert.strictEqual(await core5.firstDone, true, 'the run goes on by itself after the pauses');
      assert.ok(n5 >= 7 && n5 <= 12, 'a handful of calls, not thousands: ' + n5);
      core5.stop();
      let n6 = 0;
      const core6 = S._liveCore({cues, now: () => 0, onError: () => {}, translate: () => { n6++; return Promise.reject(Object.assign(new Error('offline'), {code: 'network'})); }});
      core6.tick();
      await new Promise((r) => setTimeout(r, 150));
      assert.ok(n6 === 2, 'the default pause starts at 1 s: ' + n6);
      core6.stop();
      assert.strictEqual(await core6.firstDone, false);
    }
    for (const code of ['nokey', 'badkey', 'billing']) {
      const st3 = [];
      const core3 = S._liveCore({cues, now: () => 0, onState: (x) => st3.push(x), translate: () => Promise.reject(Object.assign(new Error(code), {code}))});
      core3.tick();
      assert.strictEqual(await core3.firstDone, false, code + ': nothing came, the run is over');
      await tick();
      assert.ok(st3.some((x) => x.err && x.err.code === code && x.hard === true) && core3.stopped && core3.stats.calls.length <= 2, code + ' is reported as final and is not asked again');
    }
    // everything on the device already: reported as cached, nothing sent
    const all = {};
    cues.forEach((c, i) => { all[i] = 'T' + i; });
    const st4 = [];
    let n4 = 0;
    const core4 = S._liveCore({cues, done: all, now: () => 0, onState: (x) => st4.push(x), translate: (l) => { n4++; return Promise.resolve(l); }});
    core4.tick();
    assert.strictEqual(await core4.firstDone, true);
    assert.ok(n4 === 0 && st4.length === 1 && st4[0].cached === true && st4[0].done === 300 && st4[0].lead === Infinity, 'all cached: one report, zero calls');
    ok('real-time: rate goes on, a refused key ends the run, a full cache is said as cached');
  }

  // ---- 6.7.2: seek aborts batches outside the window, the first batch streams lines, adaptive fast model
  {
    const cues = Array.from({length: 600}, (_, i) => ({start: i * 4, end: i * 4 + 3, text: 'L' + i}));
    let pos = 0, t = 0;
    const sent = [], added = {}, sigs = [];
    const core = S._liveCore({cues, now: () => pos, clock: () => t, busy: 2,
      add: (i, x, rep) => { added[i] = (added[i] || []).concat([x + (rep ? '*' : '')]); },
      translate: (lines, f) => {
        sent.push({lines, fast: f.fast, first: f.first});
        sigs.push(f.signal);
        if (f.first) { f.onLine(0, 'S0'); return Promise.resolve(lines.map((x, k) => (k === 0 ? 'S0' : 'T' + x))); }
        return new Promise((res, rej) => { f.signal.addEventListener('abort', () => rej(new Error('aborted'))); t += 40 * 2000; setTimeout(() => res(lines.map((x) => 'T' + x)), 5); });
      }});
    core.tick();
    await core.firstDone;
    assert.deepStrictEqual(added[0], ['S0'], 'a streamed line is shown once and not added again');
    await new Promise((r) => setTimeout(r, 0));
    const inflight = sigs.filter((x) => x && !x.aborted).length;
    assert.ok(inflight >= 1, 'normal batches in flight');
    pos = 1800; core.seek();                    // far away: the old batches are outside the new window
    assert.ok(core.stats.aborted >= 1, 'batches outside the window aborted');
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(sent.some((b) => b.first && b.lines[0] === 'L450'), 'the urgent batch at the new position');
    await new Promise((r) => setTimeout(r, 30));
    if (core.msPerLine > 0) {
      const last = sent[sent.length - 1];
      assert.ok(last.fast, 'measured 2 s per line against a short lead -> the fast model');
    }
    core.stop();
    ok('real-time 6.7.2: seek aborts out-of-window batches, streamed first lines, adaptive fast model');
  }

  console.log(`all ${n} passed`);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
