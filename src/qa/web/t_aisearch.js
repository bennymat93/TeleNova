'use strict';
// node src/qa/web/t_aisearch.js - V7.1 (4ז): web/aisearch.js (TNFind) with the real web/ai.js, a mocked fetch for
// Gemini / Claude and a mocked TMDb / Cinemeta. Fake keys only; no network. Covers: link parsing, classify, scoring,
// TMDb checking (no made-up title is ever shown), fault injection, cache TTL, every mode's pipeline.
const path = require('path');
const fs = require('fs');
const assert = require('assert');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
Object.defineProperty(globalThis, 'navigator', {value: {onLine: true, userAgent: 'node'}, configurable: true, writable: true});
const AI = require(path.join(WEB, 'ai.js'));
const F = require(path.join(WEB, 'aisearch.js'));
let n = 0;
const ok = (name) => { n++; console.log('ok', n, name); };
const FAKE_C = 'sk-ant-FAKE-test-key-000000000000', FAKE_G = 'FAKE_gemini_key_000000000000000000';
let CFG = {};
AI._cfg = (k) => CFG[k] || '';
AI._backoff = [1, 2];
AI._sleep = () => Promise.resolve();
const parked = [];
const realPark = AI.park;
AI.park = function (m, r, ms) { parked.push([m, r]); return realPark.call(AI, m, r, ms); };
const calls = [];
let handler = null;
globalThis.fetch = async (url, o) => { calls.push({url: String(url), o}); return handler(String(url), o, calls.length); };
const J = (body, status) => new Response(JSON.stringify(body), {status: status || 200, headers: {'content-type': 'application/json'}});
const claudeOk = (obj, stop) => J({type: 'message', role: 'assistant', content: [{type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj)}], stop_reason: stop || 'end_turn', usage: {input_tokens: 1, output_tokens: 1}});
const geminiOk = (obj) => J({candidates: [{content: {parts: [{text: typeof obj === 'string' ? obj : JSON.stringify(obj)}]}, finishReason: 'STOP'}]});
const isClaude = (u) => u.startsWith('https://api.anthropic.com/');
const isGemini = (u) => u.includes('generativelanguage.googleapis.com');
const cand = (title, year, extra) => Object.assign({title, original_title: '', year, type: 'movie', season: null, episode: null, evidence: 'e', conf: 0.9}, extra || {});

// ---- TMDb / Cinemeta mock
const MARTIAN = {id: 286217, title: 'The Martian', original_title: 'The Martian', release_date: '2015-09-30', vote_count: 21000, poster_path: '/m.jpg'};
const NARNIA = {id: 411, title: 'נרניה: האריה, המכשפה וארון הבגדים', original_title: 'The Chronicles of Narnia: The Lion, the Witch and the Wardrobe', release_date: '2005-12-07', vote_count: 11000};
const HACHI = {id: 28178, title: "Hachi: A Dog's Tale", original_title: "Hachi: A Dog's Tale", release_date: '2009-06-08', vote_count: 5000};
const BREAKING = {id: 1396, name: 'Breaking Bad', original_name: 'Breaking Bad', first_air_date: '2008-01-20', vote_count: 15000};
const T2 = {id: 280, title: 'Terminator 2: Judgment Day', original_title: 'Terminator 2: Judgment Day', release_date: '1991-07-03', vote_count: 12000};
const TERM = {id: 218, title: 'The Terminator', original_title: 'The Terminator', release_date: '1984-10-26', vote_count: 12000};
const DB = [MARTIAN, NARNIA, HACHI, T2, TERM];
const tmdbCalls = [];
let tmdbMode = 'ok', tmdbHold = null, tmdb429 = 0;
const T = {
  lang: () => 'he', hasTmdbKey: () => tmdbMode !== 'nokey', tmdbImg: (p) => 'https://image.tmdb.org/t/p/w342' + p,
  openTitle: (m, id) => { T.opened = [m, id]; }, go: (h) => { T.went = h; },
  settings: {helper: () => 'https://helper.example'},
  async tmdb(p, params) {
    tmdbCalls.push([p, params]);
    if (tmdbHold) await tmdbHold;
    if (tmdbMode === 'nokey') { const e = new Error('no tmdb'); e.code = 'need-key'; throw e; }
    if (tmdbMode === '401') { const e = new Error('TMDb 401'); e.status = 401; e.code = 'need-key'; throw e; }
    if (tmdb429 > 0) { tmdb429--; const e = new Error('TMDb 429'); e.status = 429; throw e; }
    const q = F.norm((params && params.query) || '');
    if (p === '/search/movie') return {results: DB.filter((r) => q && (F.norm(r.title).includes(q.split(' ')[0]) || F.norm(r.original_title).includes(q.split(' ').slice(0, 2).join(' '))))};
    if (p === '/search/tv') return {results: /breaking/.test(q) ? [BREAKING] : []};
    if (p === '/search/multi') return {results: DB.filter((r) => q && F.norm(r.original_title).split(' ').some((w) => w.length > 3 && q.includes(w))).map((r) => Object.assign({media_type: 'movie'}, r))};
    if (p === '/search/person') return {results: /gadot|גדות/.test(q) ? [{id: 90633, name: 'Gal Gadot', profile_path: '/g.jpg'}, {id: 5, name: 'Gal Other'}] : []};
    if (p === '/person/90633/combined_credits') return {cast: [
      {id: 297762, media_type: 'movie', title: 'Wonder Woman', release_date: '2017-05-30', popularity: 50, vote_count: 18000, character: 'Diana'},
      {id: 13, media_type: 'movie', title: 'Small Part', release_date: '2010', popularity: 2, vote_count: 10},
      {id: 297762, media_type: 'movie', title: 'Wonder Woman', release_date: '2017-05-30', popularity: 50, vote_count: 18000}],
      crew: [{id: 77, media_type: 'movie', title: 'Directed', job: 'Director', release_date: '2024'}]};
    if (p === '/tv/1396/season/1') return {episodes: [{episode_number: 1, name: 'Pilot', overview: 'A chemistry teacher learns he has cancer'}, {episode_number: 6, name: 'Crazy Handful', overview: 'Walt walks into the office of Tuco and blows it up with fulminated mercury crystals'}]};
    if (/^\/movie\/286217\/(recommendations|similar)$/.test(p)) return {results: [{id: 1, title: 'Gravity', release_date: '2013'}, {id: 2, title: 'Interstellar', release_date: '2014'}, {id: 286217, title: 'The Martian'}]};
    if (p === '/genre/movie/list') return {genres: [{id: 35, name: 'Comedy'}, {id: 10751, name: 'Family'}, {id: 27, name: 'Horror'}]};
    if (p === '/discover/movie') return {results: [{id: 9, title: 'Paddington', release_date: '2014'}]};
    return {results: []};
  },
};
const cine = {cineSearch: async (m, q) => (/martian/i.test(q) ? [{id: 'tt3659388', imdb: 'tt3659388', cine: true, title: 'The Martian', release_date: '2015', poster: 'p'},
  {id: 'tt0000001', imdb: 'tt0000001', cine: true, title: 'The Martian', release_date: '1990'}] : [])};
const store = new Map();
let clock = 1e12;
F._env = {TN: T, AI, cat: cine, sleep: () => Promise.resolve(), now: () => clock,
  cache: {getBlob: async (k) => store.get(k) || null, putBlob: async (k, v) => { store.set(k, v); }}};
const reset = (cfg) => { CFG = cfg; calls.length = 0; parked.length = 0; tmdbCalls.length = 0; tmdbMode = 'ok'; tmdbHold = null; tmdb429 = 0; AI.reset(); store.clear(); navigator.onLine = true; };
const BOTH = {gemini_key: FAKE_G, claude_key: FAKE_C};
const codeOf = async (p) => { try { await p; return 'resolved'; } catch (e) { return e.code || String(e); } };

(async () => {
  // ---- links
  const L = [
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube', 'dQw4w9WgXcQ'], ['https://youtu.be/dQw4w9WgXcQ?si=abc', 'youtube', 'dQw4w9WgXcQ'],
    ['https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=10', 'youtube', 'dQw4w9WgXcQ'], ['https://music.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/shorts/abcdefghijk', 'youtube', 'abcdefghijk'], ['https://youtube.com/shorts/abcdefghijk?feature=share', 'youtube', 'abcdefghijk'],
    ['https://www.youtube.com/embed/dQw4w9WgXcQ', 'youtube', 'dQw4w9WgXcQ'], ['https://www.youtube.com/live/dQw4w9WgXcQ', 'youtube', 'dQw4w9WgXcQ'],
    ['youtube.com/watch?v=dQw4w9WgXcQ', 'youtube', 'dQw4w9WgXcQ'],
    ['https://www.tiktok.com/@some.user/video/7234567890123456789', 'tiktok', '7234567890123456789'], ['https://vm.tiktok.com/ZMabcdEF/', 'tiktok', 'ZMabcdEF'],
    ['https://vt.tiktok.com/ZSabcdEF/', 'tiktok', 'ZSabcdEF'], ['https://m.tiktok.com/v/7234567890123456789.html', 'tiktok', '7234567890123456789'],
    ['https://www.tiktok.com/t/ZTabcde/', 'tiktok', 'ZTabcde'],
    ['https://www.instagram.com/reel/Cabc_123-x/', 'instagram', 'Cabc_123-x'], ['https://instagram.com/reels/Cabc123/', 'instagram', 'Cabc123'],
    ['https://www.instagram.com/p/Bxyz987/?igsh=1', 'instagram', 'Bxyz987'], ['https://www.instagram.com/tv/Bxyz987/', 'instagram', 'Bxyz987'],
    ['https://www.instagram.com/someone/reel/Cq1/', 'instagram', 'Cq1'],
    ['https://fb.watch/abcDEF12/', 'facebook', 'abcDEF12'], ['https://www.facebook.com/watch/?v=123456789', 'facebook', '123456789'],
    ['https://www.facebook.com/somepage/videos/987654321/', 'facebook', '987654321'], ['https://m.facebook.com/reel/1122334455', 'facebook', '1122334455'],
    ['https://www.facebook.com/share/v/1AbCdEf/', 'facebook', '1AbCdEf'],
    ['https://x.com/someone/status/1790000000000000000', 'x', '1790000000000000000'], ['https://twitter.com/a_b/status/123456?s=20', 'x', '123456'],
    ['https://mobile.twitter.com/a/status/42', 'x', '42'],
    ['https://vimeo.com/76979871', 'vimeo', '76979871'], ['https://player.vimeo.com/video/76979871?h=1', 'vimeo', '76979871'],
    ['https://www.dailymotion.com/video/x8abcd', 'dailymotion', 'x8abcd'], ['https://dai.ly/x8abcd', 'dailymotion', 'x8abcd'],
    ['https://cdn.example.com/a/clip.mp4?x=1', 'file', ''], ['https://example.com/song.mp3', 'file', ''],
  ];
  for (const [u, net, id] of L) { const r = F.parseClipLink(u); assert.ok(r, u); assert.strictEqual(r.net, net, u); assert.strictEqual(r.id, id, u); assert.ok(/^https:\/\//.test(r.canon), u); }
  for (const u of ['', 'hello world', 'https://www.youtube.com/', 'https://www.youtube.com/watch?v=short', 'https://example.com/page', 'ftp://x/y.mp4',
    'https://www.instagram.com/someone/', 'https://x.com/someone', 'javascript:alert(1)', 'https://www.facebook.com/profile.php?id=1']) assert.strictEqual(F.parseClipLink(u), null, u);
  assert.strictEqual(F.parseClipLink('https://youtu.be/dQw4w9WgXcQ').canon, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.strictEqual(F.parseClipLink('https://www.youtube.com/shorts/abcdefghijk').canon, 'https://www.youtube.com/watch?v=abcdefghijk');
  ok('parseClipLink: ' + L.length + ' links + 10 junk');

  // ---- classify / norm / sim / score
  assert.strictEqual(F.classify('https://vm.tiktok.com/ZMabcdEF/').mode, 'clip');
  assert.strictEqual(F.classify('"I\'ll be back"').mode, 'quote');
  assert.strictEqual(F.classify('a man stranded on mars grows potatoes').mode, 'desc');
  assert.strictEqual(F.classify('אסטרונאוט נתקע על מאדים ומגדל תפוחי אדמה').mode, 'desc');
  assert.strictEqual(F.classify('matrix').mode, 'text');
  assert.strictEqual(F.classify('https://example.com/x').mode, 'text');
  assert.strictEqual(F.norm('  Shalom-עוֹלָם  ׳Test׳ '), 'shalom עולם test');
  assert.strictEqual(F.norm('Галь Гадот'), 'галь гадот', 'Cyrillic letters kept (hub.js range bug not copied)');
  assert.strictEqual(F.sim(['The Martian'], ['the martian']), 1);
  assert.ok(F.sim(['Martian'], ['The Martian']) > 0.5);
  assert.ok(F.sim(['Titanic'], ['Avatar']) < 0.2);
  assert.ok(!F.numsAgree(['The Martian 2'], ['The Martian']));
  assert.ok(F.numsAgree(['Blade Runner 2049'], ['Blade Runner 2049']) && F.numsAgree(['Alien (1979)'], ['Alien']));
  const s1 = F.score(cand('The Martian', 2015, {conf: 1}), MARTIAN, {agree: true});
  assert.ok(Math.abs(s1 - (0.40 + 0.15 + 0.25 + 0.10 * Math.min(1, Math.log10(21001) / 4) + 0.10)) < 1e-9);
  const s2 = F.score(cand('The Martian', 2016, {conf: 0.5}), MARTIAN, {single: true});
  assert.ok(Math.abs(s2 - (0.40 + 0.15 * 0.6 + 0.25 * 0.5 + 0.10 * Math.min(1, Math.log10(21001) / 4)) / 0.9) < 1e-9);
  assert.ok(F.score(cand('The Martian', null), MARTIAN, {single: true}) > F.score(cand('The Martian', 1990), MARTIAN, {single: true}));
  ok('classify / norm / sim / score math (agree weight shared out with one model)');

  // ---- verify: year +-1, hallucinated sequel dropped, Hebrew title, Cinemeta path
  reset(BOTH);
  let v = await F.verify([cand('The Martian', 2016), cand('The Martian 2', 2019), cand('Totally Made Up Film', 2001)], {models: 1});
  assert.deepStrictEqual(v.map((x) => x.id), [286217]);
  assert.strictEqual(v[0].src, 'tmdb'); assert.strictEqual(v[0].year, 2015); assert.ok(/m\.jpg$/.test(v[0].poster));
  v = await F.verify([cand('Martian', 2009)], {models: 1});
  assert.strictEqual(v.length, 0, 'a year 6 off and not an exact title -> no');
  v = await F.verify([cand('נרניה: האריה, המכשפה וארון הבגדים', 2005, {original_title: 'The Chronicles of Narnia: The Lion, the Witch and the Wardrobe'})], {models: 1});
  assert.deepStrictEqual(v.map((x) => x.id), [411]);
  tmdbMode = 'nokey';
  v = await F.verify([cand('The Martian', 2015)], {models: 1});
  assert.deepStrictEqual(v.map((x) => [x.id, x.src]), [['tt3659388', 'cinemeta']]);
  tmdbMode = '401';
  v = await F.verify([cand('The Martian', 2015)], {models: 1});
  assert.deepStrictEqual(v.map((x) => x.src), ['cinemeta'], 'TMDb 401 -> Cinemeta checking');
  tmdbMode = 'ok'; tmdb429 = 1;
  v = await F.verify([cand('The Martian', 2015)], {models: 1});
  assert.deepStrictEqual(v.map((x) => x.id), [286217], 'TMDb 429 -> one retry');
  v = await F.verify([Object.assign(cand('The Martian', 2015), {by: ['gemini']}), Object.assign(cand('The Martian', 2015), {by: ['claude']})], {models: 2});
  assert.strictEqual(v.length, 1); assert.deepStrictEqual(v[0].by.sort(), ['claude', 'gemini']);
  ok('verify: year +-1, "The Martian 2" dropped, Hebrew titles, no key / 401 -> Cinemeta, 429 retried, duplicates merged');

  // ---- validate (shape only) and the desc pipeline: a TMDb miss never parks a model
  assert.ok(F.validate('```json\n{"candidates":[{"title":"X"}]}\n```'));
  assert.ok(!F.validate('{"candidates":[{"title":""}]}') && !F.validate('nope') && !F.validate('{"x":1}'));
  reset(BOTH);
  const HALL = {candidates: [cand('The Martian 2', 2019, {conf: 0.95}), cand('The Martian', 2015, {conf: 0.9, evidence: 'Mars, potatoes'})], clarify: []};
  handler = (u) => (isGemini(u) ? geminiOk(HALL) : claudeOk(HALL));
  let r = await F.run({mode: 'desc', q: 'a man stranded on Mars grows potatoes'});
  assert.deepStrictEqual(r.items.map((x) => x.id), [286217]);
  assert.strictEqual(r.items[0].why, 'Mars, potatoes');
  assert.strictEqual(parked.length, 0, 'no model parked for a TMDb miss');
  assert.ok(r.used.provider === 'gemini' || r.used.provider === 'claude');
  r.items[0].open(); assert.deepStrictEqual(T.opened, ['movie', 286217]);
  const g = calls.find((c) => isGemini(c.url));
  const gb = JSON.parse(g.o.body);
  assert.ok(gb.systemInstruction.parts[0].text.includes('Never invent a title'));
  assert.strictEqual(gb.generationConfig.responseMimeType, 'application/json');
  assert.ok(gb.generationConfig.responseSchema.properties.candidates);
  assert.ok(gb.contents[0].parts[0].text.includes('Answer language for evidence: Hebrew'));
  ok('desc: hallucination filtered, model never parked, schema + rules sent');

  // ---- cache: hit, then expired after 7 days
  const before = calls.length;
  r = await F.run({mode: 'desc', q: 'a man stranded on Mars grows potatoes'});
  assert.strictEqual(r.cached, true); assert.strictEqual(calls.length, before); assert.strictEqual(typeof r.items[0].open, 'function');
  clock += 8 * 24 * 3600 * 1000;
  r = await F.run({mode: 'desc', q: 'a man stranded on Mars grows potatoes'});
  assert.strictEqual(r.cached, false); assert.ok(calls.length > before);
  assert.ok(!JSON.stringify(Array.from(store.values())).includes(FAKE_G), 'no key in the cache');
  ok('cache: results kept 7 days, then asked again; no key stored');

  // ---- fault injection: every case ends in items or a known code, nothing escapes run()
  const FAULTS = {
    '429': (u) => (isGemini(u) ? J({error: {code: 429, status: 'RESOURCE_EXHAUSTED', message: 'quota'}}, 429) : J({type: 'error', error: {type: 'rate_limit_error', message: 'r'}}, 429)),
    '500': (u) => (isGemini(u) ? J({error: {code: 500, message: 'x'}}, 500) : J({type: 'error', error: {type: 'api_error', message: 'x'}}, 500)),
    'schema400': (u) => (isGemini(u) ? J({error: {code: 400, status: 'INVALID_ARGUMENT', message: 'Invalid JSON payload received. Unknown name "responseSchema"'}}, 400) : claudeOk(HALL)),
    'badjson': (u) => (isGemini(u) ? geminiOk('not json at all') : claudeOk('{"candidates": [')),
    'refusal': (u) => (isGemini(u) ? geminiOk(HALL) : claudeOk('', 'refusal')),
    'max_tokens': (u) => (isGemini(u) ? geminiOk(HALL) : claudeOk('{"candidates":[{"title":"The Mar', 'max_tokens')),
    'neterr': () => { throw new TypeError('fetch failed'); },
  };
  for (const [name, h] of Object.entries(FAULTS)) {
    reset(BOTH);
    handler = h;
    let res = null, code = '';
    try { res = await F.run({mode: 'desc', q: 'The Martian stranded astronaut potatoes mars'}); } catch (e) { code = e.code; }
    assert.ok(res ? res.items.length > 0 : /^(none|offline|nokey)$/.test(code), name + ' -> ' + code);
    if (res) assert.ok(res.items.every((x) => DB.some((d) => d.id === x.id)), name + ': only real titles');
  }
  ok('fault injection: 429 / 500 / schema 400 / invalid JSON / refusal / max_tokens / network -> results or a clear code');
  // offline, abort mid-verify, no key
  reset(BOTH); navigator.onLine = false;
  assert.strictEqual(await codeOf(F.run({mode: 'desc', q: 'anything at all here please'})), 'offline');
  reset(BOTH);
  handler = (u) => (isGemini(u) ? geminiOk(HALL) : claudeOk(HALL));
  let release;
  tmdbHold = new Promise((res) => { release = res; });
  const ctl = new AbortController();
  const pr = codeOf(F.run({mode: 'desc', q: 'stranded astronaut grows potatoes on mars', signal: ctl.signal}));
  setTimeout(() => { ctl.abort(); release(); }, 30);
  assert.strictEqual(await pr, 'aborted');
  reset({});
  r = await F.run({mode: 'desc', q: 'the martian'});
  assert.strictEqual(r.note, 'ais_note_nokey'); assert.deepStrictEqual(r.items.map((x) => x.id), [286217]);
  assert.strictEqual(calls.length, 0, 'no AI call without a key');
  reset({});
  assert.strictEqual(await codeOf(F.run({mode: 'image', id: F.stash({size: 3})})), 'nokey');
  assert.strictEqual(await codeOf(F.run({mode: 'image', id: 'gone'})), 'lost');
  assert.strictEqual(await codeOf(F.run({mode: 'clip', q: 'not a link'})), 'link_bad');
  assert.strictEqual(await codeOf(F.run({mode: 'desc', q: ''})), 'none');
  ok('offline / abort mid-verify / no key (text fallback) / lost file / bad link / empty');

  // ---- quote
  reset(BOTH);
  handler = (u) => (isGemini(u) ? geminiOk({candidates: [cand('The Terminator', 1984)]}) : claudeOk({candidates: [cand('The Terminator', 1984)]}));
  r = await F.run({mode: 'quote', q: "I'll be back"});
  assert.strictEqual(r.items[0].id, 218);
  assert.ok(JSON.parse(calls[0].o.body).contents ? JSON.parse(calls[0].o.body).contents[0].parts[0].text.includes('line of dialogue') : true);
  ok('quote mode');

  // ---- strong: both models, merged, agreement raises the score
  reset(BOTH);
  handler = (u) => (isGemini(u) ? geminiOk({candidates: [cand('The Martian', 2015, {conf: 0.6})]}) : claudeOk({candidates: [cand('The Martian', 2015, {conf: 0.6})]}));
  r = await F.run({mode: 'desc', q: 'mars potatoes botanist alone stranded', strong: true});
  assert.ok(calls.some((c) => isGemini(c.url)) && calls.some((c) => isClaude(c.url)));
  assert.deepStrictEqual(r.items[0].by.sort(), ['claude', 'gemini']);
  assert.ok(r.items[0].score > 0.85);
  ok('strong: both providers asked, the shared title scores higher');

  // ---- image: Gemini gets inline JPEG; Claude only once ai.js carries o.content (HOOKS.md), detected
  reset(BOTH);
  F._env.Img = {image: async () => ({jpeg: {b64: 'QUJD', bytes: 3, w: 1, h: 1}, preview: 'data:', kind: 'png'}), video: async () => ({frames: ['RjE=', 'RjI='], wav: 'V0FW'}), audio: async () => ({wav: 'V0FW', secs: 3})};
  handler = (u) => (isGemini(u) ? geminiOk({candidates: [cand('Breaking Bad', 2008, {type: 'tv', season: 1, evidence: 'Walt blows up the office of Tuco with mercury crystals'})]}) : claudeOk(HALL));
  r = await F.run({mode: 'image', id: F.stash({size: 10, name: 'x.png'})});
  assert.strictEqual(r.items[0].id, 1396); assert.strictEqual(r.items[0].media, 'tv');
  assert.strictEqual(r.items[0].episode, 6, 'the season episodes re-ranked by the scene');
  const ib = JSON.parse(calls.find((c) => isGemini(c.url)).o.body);
  assert.deepStrictEqual(ib.contents[0].parts[0], {inline_data: {mime_type: 'image/jpeg', data: 'QUJD'}});
  assert.ok(ib.systemInstruction && ib.contents[0].parts[1].text.includes('Never identify or name a real person from their face'));
  assert.ok(!calls.some((c) => isClaude(c.url)), 'Claude skipped: claudeBody has no o.content yet');
  // with the ai.js hook applied, Claude gets an image block
  const origBody = AI.claudeBody;
  AI.claudeBody = function (o) { const b = origBody(o); if (o.content) b.messages[0].content = o.content; return b; };
  reset({claude_key: FAKE_C});
  handler = () => claudeOk({candidates: [cand('The Martian', 2015)]});
  r = await F.run({mode: 'image', id: F.stash({size: 11})});
  const cb = JSON.parse(calls.find((c) => isClaude(c.url)).o.body);
  assert.strictEqual(cb.messages[0].content[0].type, 'image'); assert.strictEqual(cb.model, 'claude-sonnet-5-5');
  AI.claudeBody = origBody;
  ok('image: inline JPEG to Gemini, episode re-rank, Claude vision only with the ai.js hook');

  // ---- audio: Gemini only
  reset({claude_key: FAKE_C});
  assert.strictEqual(await codeOf(F.run({mode: 'audio', id: F.stash({size: 5})})), 'nogem');
  reset(BOTH);
  handler = (u) => (isGemini(u) ? geminiOk({candidates: [cand('The Terminator', 1984)]}) : claudeOk(HALL));
  r = await F.run({mode: 'audio', id: F.stash({size: 6})});
  assert.strictEqual(r.items[0].id, 218); assert.strictEqual(r.note, 'ais_note_gem');
  assert.ok(!calls.some((c) => isClaude(c.url)));
  assert.strictEqual(JSON.parse(calls[0].o.body).contents[0].parts[0].inline_data.mime_type, 'audio/wav');
  ok('audio: Gemini only, WAV inline');

  // ---- clip file: frames + WAV to Gemini
  reset({gemini_key: FAKE_G});
  handler = () => geminiOk({candidates: [cand('The Martian', 2015)]});
  r = await F.run({mode: 'clip', id: F.stash({size: 7})});
  const vp = JSON.parse(calls[0].o.body).contents[0].parts;
  assert.deepStrictEqual(vp.slice(0, 3).map((p) => p.inline_data.mime_type), ['image/jpeg', 'image/jpeg', 'audio/wav']);
  ok('clip file: frames and sound');

  // ---- clip links: YouTube via file_data, TikTok via oEmbed caption, Instagram without the owner route
  reset({gemini_key: FAKE_G});
  const hcalls = [];
  F._env.helper = {fetch: async (u) => {
    hcalls.push(u);
    if (u.includes('youtube.com/oembed')) return J({title: 'Official trailer'});
    if (u.includes('tiktok.com/oembed')) return J({title: 'when he grows potatoes on mars #fyp #movie', thumbnail_url: 'https://p16.tiktokcdn.com/t.jpg'});
    if (u.includes('/oembed/meta')) return J({error: 'not_set'}, 404);
    return J({}, 404);
  }};
  handler = () => geminiOk({candidates: [cand('The Martian', 2015)]});
  r = await F.run({mode: 'clip', q: 'https://youtube.com/shorts/abcdefghijk'});
  const yb = JSON.parse(calls[0].o.body).contents[0].parts;
  assert.deepStrictEqual(yb[0], {file_data: {file_uri: 'https://www.youtube.com/watch?v=abcdefghijk', mime_type: 'video/*'}});
  assert.ok(yb[1].text.includes('Official trailer'));
  assert.strictEqual(r.items[0].id, 286217);
  reset({gemini_key: FAKE_G});
  r = await F.run({mode: 'clip', q: 'https://vm.tiktok.com/ZMabcdEF/'});
  const tb = JSON.parse(calls[0].o.body).contents[0].parts[0].text;
  assert.ok(tb.includes('grows potatoes on mars') && !tb.includes('#fyp'));
  assert.ok(hcalls.some((u) => u.startsWith('https://www.tiktok.com/oembed?url=')));
  reset({gemini_key: FAKE_G});
  assert.strictEqual(await codeOf(F.run({mode: 'clip', q: 'https://www.instagram.com/reel/Cabc123/'})), 'link_private');
  assert.ok(hcalls.some((u) => u.startsWith('https://helper.example/oembed/meta?url=')));
  assert.ok(!hcalls.some((u) => /graph\.facebook|instagram\.com\/api|i\.instagram/.test(u)), 'no private social APIs');
  F._env.helper = null;
  ok('clip links: YouTube file_data + oEmbed title, TikTok caption (hashtags stripped), Instagram -> upload path');

  // ---- actor
  reset({});
  r = await F.run({mode: 'actor', q: 'גל גדות'});
  assert.strictEqual(r.person.id, 90633);
  assert.deepStrictEqual(r.items.map((x) => x.id), [297762, 13, 77], 'deduplicated, ranked by popularity x log(votes), crew after');
  assert.strictEqual(r.chips[0].pid, 5);
  tmdbMode = 'nokey';
  assert.strictEqual(await codeOf(F.run({mode: 'actor', q: 'Gal Gadot'})), 'notmdb');
  reset(BOTH);
  handler = (u) => (isGemini(u) ? geminiOk({name: 'Gal Gadot'}) : claudeOk({name: 'Gal Gadot'}));
  r = await F.run({mode: 'actor', q: 'Галь Гадот'});
  assert.strictEqual(r.person.id, 90633, 'spelling fixed by the AI once');
  ok('actor: credits, people chips, no TMDb -> notmdb, AI spelling fix');

  // ---- similar / mood
  reset({});
  r = await F.run({mode: 'similar', q: 'The Martian'});
  assert.deepStrictEqual(r.items.map((x) => x.id), [1, 2]); assert.strictEqual(r.base.id, 286217);
  const m = F.clampMood({type: 'movie', with_genres: ['Comedy', 'family', 'Unknown'], without_genres: ['Horror'], runtime_lte: 120, year_gte: 'x', vote_average_gte: 99, original_language: 'en'},
    [{id: 35, name: 'Comedy'}, {id: 10751, name: 'Family'}, {id: 27, name: 'Horror'}]);
  assert.deepStrictEqual(m.params, {sort_by: 'popularity.desc', 'vote_count.gte': 50, with_genres: '35,10751', without_genres: '27', 'with_runtime.lte': 120, with_original_language: 'en'});
  reset(BOTH);
  handler = (u) => (isGemini(u) ? geminiOk({type: 'movie', with_genres: ['Comedy', 'Family'], runtime_lte: 120}) : claudeOk({type: 'movie', with_genres: ['Comedy']}));
  r = await F.run({mode: 'mood', q: 'a light family comedy, under two hours'});
  assert.strictEqual(r.items[0].id, 9);
  assert.ok(tmdbCalls.some(([p, q]) => p === '/discover/movie' && /35/.test(q.with_genres)));
  reset({});
  r = await F.run({mode: 'mood', q: 'comedy please'});
  assert.strictEqual(r.note, 'ais_note_mood'); assert.ok(r.chips.some((c) => c.kind === 'genre'));
  ok('similar (recommendations + similar, base dropped) / mood (filters clamped, key-less genre chips)');

  // ---- availability, box lists, stash LRU, prompts block is strict JSON
  reset({});
  assert.deepStrictEqual(F.available('image', {any: false}), {ok: false, why: 'nokey'});
  assert.deepStrictEqual(F.available('audio', {any: true, gemini: ''}), {ok: false, why: 'nogem'});
  assert.ok(F.available('desc', {any: false}).ok);
  assert.deepStrictEqual(F.modesFor('youtube'), ['text', 'desc']);
  assert.strictEqual(F.modesFor('top').length, 10); assert.ok(F.modesFor('catalog').includes('text'));
  const ids = [1, 2, 3, 4].map((i) => F.stash({size: i}));
  assert.strictEqual(F.unstash(ids[0]), null); assert.strictEqual(F.unstash(ids[3]).size, 4);
  const src = fs.readFileSync(path.join(WEB, 'aisearch.js'), 'utf8');
  const block = /\/\/ PROMPTS-BEGIN[^\n]*\n\s*const PROMPTS = ([\s\S]*?);\r?\n\s*\/\/ PROMPTS-END/.exec(src);
  assert.deepStrictEqual(JSON.parse(block[1]), F.PROMPTS);
  assert.ok(/never identify or name a real person from their face/i.test(F.PROMPTS.image));
  assert.ok(!/(\?\.|\?\?|#[a-z_]+\s*[=(;])/.test(src.replace(/'[^'\n]*'|"[^"\n]*"|`[^`]*`|\/\/[^\n]*/g, '')), 'ES2019: no ?. ?? or #private');
  ok('availability / boxes / stash LRU / prompts are strict JSON / ES2019');

  console.log('all ' + n + ' passed');
})().catch((e) => { console.error('FAIL', e && e.stack || e); process.exit(1); });
