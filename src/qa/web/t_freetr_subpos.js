// 11.2: free (no AI) subtitle translation chain + subtitle position / burned-in band detection
'use strict';
const assert = require('assert');
global.localStorage = (() => { const m = {}; return {getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }}; })();
const FT = require('../../../web/freetr.js'), SP = require('../../../web/subpos.js');
const res = (status, body) => ({status, ok: status >= 200 && status < 300, json: async () => body, text: async () => String(body)});
(async () => {
  // gtx: one POST for many lines, split back on the marker
  let calls = 0;
  FT._fetch = async (u, o) => { calls++; assert(/translate_a\/single/.test(u)); const q = new URLSearchParams(o.body).get('q'); return res(200, [[[q.toUpperCase(), q]]]); };
  let r = await FT.translateLines(['hello', 'two\nlines', 'x'], 'he');
  assert.deepStrictEqual(r.lines, ['HELLO', 'TWO LINES', 'X']); assert.strictEqual(r.provider, 'gtx'); assert.strictEqual(calls, 1);
  r = await FT.translateLines(['hello', 'two\nlines', 'x'], 'he');
  assert.strictEqual(r.provider, 'cache'); assert.strictEqual(calls, 1);
  // gtx rate-limited -> MyMemory
  FT._fetch = async (u) => (/googleapis/.test(u) ? res(500, null) : /mymemory/.test(u) ? res(200, {responseData: {translatedText: 'mm:' + new URL(u).searchParams.get('q')}}) : res(500, null));
  r = await FT.translateLines(['a1', 'b1'], 'ru', {src: 'en'});
  assert.deepStrictEqual(r.lines, ['mm:a1', 'mm:b1']); assert.strictEqual(r.provider, 'mymemory');
  // 11.6.0: all fail -> an error (code free_none), not the original lines shown as if translated; nothing cached
  FT._fetch = async () => res(500, null);
  await assert.rejects(FT.translateLines(['zz'], 'he'), (e) => e.code === 'free_none');
  await assert.rejects(FT.translateVtt('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nzz\n', 'he'), (e) => e.code === 'free_none');
  r = await FT.translateLines(['', ' '], 'he');
  assert.deepStrictEqual(r.lines, ['', ' ']);
  // batches respect the size
  assert.strictEqual(FT.batches(new Array(10).fill('x'.repeat(1000)), 4500).length, 3);
  // pickSource: another language, English first
  assert.strictEqual(FT.pickSource([{lang: 'he'}, {lang: 'ru', score: 9}, {lang: 'en', score: 1}], 'he').lang, 'en');
  assert.strictEqual(FT.pickSource([{lang: 'he'}], 'he'), null);
  // VTT round trip
  FT._fetch = async (u, o) => { const q = new URLSearchParams(o.body).get('q'); return res(200, [[[q.toUpperCase(), q]]]); };
  const vtt = await FT.translateVtt('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nhi there\n', 'he');
  assert(/HI THERE/.test(vtt) && /00:00:01/.test(vtt));
  // YouTube captions: auto Russian track
  FT._fetch = async (u) => (/youtubei/.test(u) ? res(200, {captions: {playerCaptionsTracklistRenderer: {captionTracks: [{languageCode: 'ru', kind: 'asr', baseUrl: 'https://www.youtube.com/api/timedtext?v=x&lang=ru'}]}}})
    : res(200, 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nпривет\n'));
  const yc = await FT.ytCaptions('abcdefghijk', {lang: 'he'});
  assert.strictEqual(yc.lang, 'ru'); assert.strictEqual(yc.kind, 'auto');
  assert.strictEqual(await FT.ytCaptions('bad'), null);

  // position: default higher than before, presets, clamps, saved
  assert.strictEqual(SP.get().pos, 22);
  SP.set({pos: SP.PRESETS.high}); assert.strictEqual(SP.get().pos, 70);
  SP.nudge(100); assert.strictEqual(SP.get().pos, 90);
  SP.set({band: {top: 99, h: 30}}); const b0 = SP.get().band; assert(b0.top + b0.h <= 100);
  // band detection: text-like stripes in rows 80..88 of 100
  const w = 100, h = 100, g = new Uint8Array(w * h);
  for (let y = 80; y < 88; y++) for (let x = 0; x < w; x++) g[y * w + x] = (x >> 1) % 2 ? 255 : 0;
  const band = SP.detectBand(g, w, h);
  assert(band && band.top >= 76 && band.top <= 80 && band.h >= 8 && band.h <= 13, JSON.stringify(band));
  assert.strictEqual(SP.detectBand(new Uint8Array(w * h), w, h), null);
  assert.deepStrictEqual(SP.vote([null, {top: 80, h: 8}, {top: 81, h: 8}]), {top: 80, h: 9});
  // native cues move to line = 100 - pos
  const cue = {snapToLines: true, line: 'auto'};
  SP.applyCues({textTracks: [{cues: [cue]}]}, 30);
  assert.strictEqual(cue.line, 70); assert.strictEqual(cue.snapToLines, false);
  console.log('t_freetr_subpos: OK');
})().catch((e) => { console.error(e); process.exit(1); });
