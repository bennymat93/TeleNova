'use strict';
// node src/qa/web/t_ai.js  - 6.7: web/ai.js (Gemini + Claude, each the other's fallback) with a mocked fetch.
// Fake keys only; no network.
const path = require('path');
const assert = require('assert');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const AI = require(path.join(WEB, 'ai.js'));
let n = 0;
const ok = (name) => { n++; console.log('ok', n, name); };
const FAKE_C = 'sk-ant-FAKE-test-key-000000000000', FAKE_G = 'FAKE_gemini_key_000000000000000000';
let CFG = {};
AI._cfg = (k) => CFG[k] || '';
AI._backoff = [1, 2];
const slept = [];
AI._sleep = (ms) => { slept.push(ms); return Promise.resolve(); };
const calls = [];
let handler = null;
globalThis.fetch = async (url, o) => { calls.push({url: String(url), o}); return handler(String(url), o, calls.length); };
const J = (body, status, headers) => new Response(JSON.stringify(body), {status: status || 200, headers: Object.assign({'content-type': 'application/json'}, headers || {})});
const claudeOk = (text, extra) => J(Object.assign({type: 'message', role: 'assistant', content: [{type: 'thinking', thinking: 'SECRET THOUGHT'}, {type: 'text', text}], stop_reason: 'end_turn'}, extra || {}));
const claudeErr = (status, type, headers) => J({type: 'error', error: {type, message: type + ' happened'}}, status, headers);
const geminiOk = (text) => J({candidates: [{content: {parts: [{text}]}, finishReason: 'STOP'}]});
const isClaude = (u) => u.startsWith('https://api.anthropic.com/v1/messages');
const echo = (o, pre) => JSON.parse(o.body).messages[0].content.split('\n').map((l) => l.replace('|', '|' + pre)).join('\n');
const gecho = (o, pre) => JSON.parse(o.body).contents[0].parts[0].text.split('\n').map((l) => l.replace('|', '|' + pre)).join('\n');
const reset = (cfg) => { CFG = cfg; calls.length = 0; slept.length = 0; AI.reset(); };

(async () => {
  // ---- request shape
  reset({claude_key: FAKE_C, claude_model: 'claude-opus-5-5'});
  handler = (u, o) => claudeOk(echo(o, 'HE:'));
  const out = await AI.translateLines(['Hello', 'Two\nlines'], 'he');
  assert.deepStrictEqual(out, ['HE:Hello', 'HE:Two\nlines']);
  const c = calls[0];
  assert.strictEqual(c.url, 'https://api.anthropic.com/v1/messages');
  assert.strictEqual(c.o.method, 'POST');
  assert.strictEqual(c.o.credentials, 'omit');
  const h = c.o.headers;
  assert.strictEqual(h['x-api-key'], FAKE_C);
  assert.strictEqual(h['anthropic-version'], '2026-10-21');
  assert.strictEqual(h['anthropic-dangerous-direct-browser-access'], 'true');
  assert.strictEqual(h['content-type'], 'application/json');
  assert.ok(!c.url.includes(FAKE_C), 'the key never in the address');
  const body = JSON.parse(c.o.body);
  assert.strictEqual(body.model, 'claude-opus-5-5', 'the chosen model is kept');
  assert.ok(body.max_tokens > 0);
  assert.ok(!('temperature' in body) && !('top_p' in body) && !('top_k' in body) && !('thinking' in body), 'no sampling or thinking parameters');
  assert.deepStrictEqual(body.output_config, {effort: 'low'});
  assert.ok(Array.isArray(body.system) && body.system.length === 1 && body.system[0].type === 'text' && /subtitle/.test(body.system[0].text));
  assert.deepStrictEqual(body.system[0].cache_control, {type: 'ephemeral'});
  assert.strictEqual(body.messages.length, 1, 'no assistant prefill');
  assert.strictEqual(body.messages[0].role, 'user');
  assert.strictEqual(body.messages[0].content, 'Target language: Hebrew\nLines:\n1|Hello\n2|Two ¶ lines');
  ok('Claude request: headers (incl. direct browser access), cached system block, effort low, no temperature / thinking / prefill');

  // ---- models
  for (const [m, want] of [['claude-haiku-5-5', 'claude-haiku-5-5'], ['claude-sonnet-5-5', 'claude-sonnet-5-5'], ['claude-3-old', 'claude-opus-5-5']]) {
    reset({claude_key: FAKE_C, claude_model: m});
    await AI.translateLines(['x'], 'he');
    assert.strictEqual(JSON.parse(calls[0].o.body).model, want);
  }
  reset({claude_key: FAKE_C});
  await AI.translateLines(['x'], 'he', {fast: true});
  assert.strictEqual(JSON.parse(calls[0].o.body).model, 'claude-haiku-5-5', 'fast -> Haiku');
  ok('model setting: only the three ids, unknown -> Opus, fast -> Haiku');

  // ---- parsing: text blocks joined, thinking skipped
  assert.strictEqual(AI.claudeText({content: [{type: 'thinking', thinking: 'no'}, {type: 'text', text: 'a'}, {type: 'redacted_thinking', data: 'x'}, {type: 'text', text: 'b'}]}), 'ab');
  reset({claude_key: FAKE_C});
  handler = () => claudeOk('1|שלום');
  assert.deepStrictEqual(await AI.translateLines(['Hello'], 'he'), ['שלום']);
  ok('reply: the text blocks joined, thinking blocks skipped');

  // ---- refusal -> the other provider
  reset({claude_key: FAKE_C, gemini_key: FAKE_G, ai_provider: 'claude'});
  handler = (u, o) => (isClaude(u) ? claudeOk('', {stop_reason: 'refusal', content: []}) : geminiOk(gecho(o, 'G:')));
  let prov = '';
  assert.deepStrictEqual(await AI.translateLines(['a', 'b'], 'he', {onProvider: (p) => { prov = p; }}), ['G:a', 'G:b']);
  assert.ok(isClaude(calls[0].url) && prov === 'gemini');
  assert.strictEqual(calls.filter((x) => !isClaude(x.url)).length, 2, 'refused batch split (6.7.1): each refused line to Gemini');
  ok('stop_reason refusal -> the batch is split, the refused lines go to Gemini');

  // ---- max_tokens -> split in two and retried
  reset({claude_key: FAKE_C});
  handler = (u, o) => {
    if (calls.length === 1) return claudeOk('1|T:a', {stop_reason: 'max_tokens'});
    return claudeOk(echo(o, 'T:'));
  };
  const four = await AI.translateLines(['a', 'b', 'c', 'd'], 'he');
  assert.deepStrictEqual(four, ['T:a', 'T:b', 'T:c', 'T:d']);
  assert.strictEqual(calls.length, 2, 'one cut answer, then only the missing lines');
  assert.ok(/Lines:\n1\|b\n2\|c\n3\|d$/.test(JSON.parse(calls[1].o.body).messages[0].content));
  ok('stop_reason max_tokens -> the lines that came back are kept, only the rest is asked again (6.7.1)');

  // ---- 401: bad key, said clearly, never called again; Gemini takes over
  reset({claude_key: FAKE_C, gemini_key: FAKE_G, ai_provider: 'claude'});
  handler = (u, o) => (isClaude(u) ? claudeErr(401, 'authentication_error') : geminiOk(gecho(o, 'G:')));
  assert.deepStrictEqual(await AI.translateLines(['a'], 'he'), ['G:a']);
  assert.strictEqual(AI.status().bad.claude, 'badkey');
  const before = calls.filter((x) => isClaude(x.url)).length;
  await AI.translateLines(['b'], 'he');
  assert.strictEqual(calls.filter((x) => isClaude(x.url)).length, before, 'a refused key is not used again this session');
  assert.deepStrictEqual(AI.order('text'), ['gemini']);
  globalThis.TN = {lang: () => 'en'};
  assert.ok(/Claude: the key was refused/.test(AI.explain({code: 'badkey', provider: 'claude'})));
  delete globalThis.TN;
  ok('401 authentication_error -> bad key (clear message), skipped from then on, Gemini used');

  // ---- 401 with Claude only: a clear error, no gtx pretending
  reset({claude_key: FAKE_C});
  handler = () => claudeErr(401, 'authentication_error');
  await assert.rejects(AI.text({system: 's', user: 'u'}), (e) => e.code === 'badkey' && e.provider === 'claude' && !e.message.includes(FAKE_C));
  ok('401 with only a Claude key -> error code badkey, the key not in the message');

  // ---- 402 / 403 also mark the key
  for (const [st, ty, code] of [[402, 'billing_error', 'billing'], [403, 'permission_error', 'denied']]) {
    reset({claude_key: FAKE_C, gemini_key: FAKE_G, ai_provider: 'claude'});
    handler = (u, o) => (isClaude(u) ? claudeErr(st, ty) : geminiOk(gecho(o, 'G:')));
    await AI.translateLines(['a'], 'he');
    assert.strictEqual(AI.status().bad.claude, code);
  }
  ok('402 billing / 403 permission -> that key is set aside with its reason');

  // ---- 429: retry-after kept, the other provider used meanwhile
  reset({claude_key: FAKE_C, gemini_key: FAKE_G, ai_provider: 'claude'});
  handler = (u, o) => (isClaude(u) ? claudeErr(429, 'rate_limit_error', {'retry-after': '42'}) : geminiOk(gecho(o, 'G:')));
  const t0 = Date.now();
  assert.deepStrictEqual(await AI.translateLines(['a'], 'he'), ['G:a']);
  const until = AI.status().paused.claude;
  assert.ok(until >= t0 + 42000 && until < t0 + 44000, 'retry-after honoured: ' + (until - t0));
  assert.deepStrictEqual(AI.order('text'), ['gemini', 'claude'], 'while paused Claude goes last');
  calls.length = 0;
  await AI.translateLines(['b'], 'he');
  assert.ok(!isClaude(calls[0].url), 'the next batch goes to Gemini first');
  ok('429 rate_limit_error -> retry-after honoured, Gemini used meanwhile');

  // ---- 429 with Claude only: waits it out (no sleep longer than the header), then succeeds
  reset({claude_key: FAKE_C});
  let k429 = 0;
  handler = (u, o) => (k429++ === 0 ? claudeErr(429, 'rate_limit_error', {'retry-after': '5'}) : claudeOk(echo(o, 'C:')));
  await AI.text({system: 's', user: '1|a'}).catch(() => null);
  const r429 = await AI.text({system: 's', user: '1|a'});
  assert.strictEqual(r429.provider, 'claude');
  assert.ok(slept.some((ms) => ms > 3000 && ms <= 5000), 'waited for retry-after: ' + slept);
  ok('429 with only Claude -> waits for retry-after, then goes on');
  // 11.6.0: the same wait ends at once when the caller aborts (a seek / another link), and no call goes out
  reset({claude_key: FAKE_C});
  k429 = 0;
  handler = (u, o) => (k429++ === 0 ? claudeErr(429, 'rate_limit_error', {'retry-after': '30'}) : claudeOk(echo(o, 'C:')));
  await AI.text({system: 's', user: '1|a'}).catch(() => null);
  const keepSleep = AI._sleep;
  AI._sleep = () => new Promise(() => {});                      // a wait that never ends by itself
  const ctl = new AbortController(), nBefore = calls.length;
  const waiting = AI.text({system: 's', user: '1|a', signal: ctl.signal});
  setTimeout(() => ctl.abort(), 5);
  const ab = await Promise.race([waiting.then(() => 'done', (e) => e.code), new Promise((r) => setTimeout(() => r('hung'), 500))]);
  AI._sleep = keepSleep;
  assert.strictEqual(ab, 'aborted', 'an aborted wait ends at once: ' + ab);
  assert.strictEqual(calls.length, nBefore, 'no call after the abort');
  ok('11.6.0: the wait on a paused provider ends at the abort');

  // ---- 529 / 500: backoff, then success
  reset({claude_key: FAKE_C});
  let k529 = 0;
  handler = (u, o) => (k529++ < 2 ? claudeErr(k529 === 1 ? 529 : 500, k529 === 1 ? 'overloaded_error' : 'api_error') : claudeOk(echo(o, 'C:')));
  assert.deepStrictEqual(await AI.translateLines(['a'], 'he'), ['C:a']);
  assert.deepStrictEqual(slept, [1, 2], 'two backoff waits');
  ok('529 overloaded / 500 api_error -> retried with backoff');

  // ---- 529 that stays -> Gemini, and back to Claude when it recovers
  reset({claude_key: FAKE_C, gemini_key: FAKE_G, ai_provider: 'claude'});
  let down = true;
  handler = (u, o) => (isClaude(u) ? (down ? claudeErr(529, 'overloaded_error') : claudeOk(echo(o, 'C:'))) : geminiOk(gecho(o, 'G:')));
  assert.deepStrictEqual(await AI.translateLines(['a'], 'he'), ['G:a']);
  assert.strictEqual(calls.filter((x) => isClaude(x.url)).length, 3, 'three tries on Claude');
  down = false;
  assert.deepStrictEqual(await AI.translateLines(['b'], 'he'), ['C:b'], 'back to Claude (not marked bad)');
  ok('a lasting 529 falls back to Gemini, and the next batch is back on Claude');

  // ---- 400: not retried
  reset({claude_key: FAKE_C});
  handler = () => claudeErr(400, 'invalid_request_error');
  await assert.rejects(AI.text({system: 's', user: 'u'}), (e) => e.code === 'invalid');
  assert.strictEqual(calls.length, 1, '400 is not retried');
  ok('400 invalid_request_error -> no retry');

  // ---- Gemini fails -> Claude (and Gemini request shape: key in a header)
  reset({claude_key: FAKE_C, gemini_key: FAKE_G});
  handler = (u, o) => (isClaude(u) ? claudeOk(echo(o, 'C:')) : J({error: {code: 500, message: 'x', status: 'INTERNAL'}}, 500));
  assert.deepStrictEqual(await AI.translateLines(['a'], 'he'), ['C:a']);
  const g = calls.find((x) => !isClaude(x.url));
  assert.ok(g.o.headers['x-goog-api-key'] === FAKE_G && !g.url.includes(FAKE_G));
  ok('auto: Gemini first; Gemini down -> Claude');

  // ---- order
  reset({}); assert.deepStrictEqual(AI.order('text'), []);
  reset({claude_key: FAKE_C}); assert.deepStrictEqual(AI.order('text'), ['claude']); assert.deepStrictEqual(AI.order('audio'), [], 'Claude cannot hear');
  reset({gemini_key: FAKE_G}); assert.deepStrictEqual(AI.order('text'), ['gemini']);
  reset({gemini_key: FAKE_G, claude_key: FAKE_C}); assert.deepStrictEqual(AI.order('text'), ['gemini', 'claude'], 'auto: Gemini first'); assert.deepStrictEqual(AI.order('audio'), ['gemini']);
  reset({gemini_key: FAKE_G, claude_key: FAKE_C, ai_provider: 'claude'}); assert.deepStrictEqual(AI.order('text'), ['claude', 'gemini']);
  reset({gemini_key: FAKE_G, claude_key: FAKE_C, ai_provider: 'gemini'}); assert.deepStrictEqual(AI.order('text'), ['gemini', 'claude']);
  reset({});
  await assert.rejects(AI.text({user: 'x'}), (e) => e.code === 'nokey');
  ok('order: auto / gemini / claude; audio is Gemini only; no key -> nokey');

  // ---- missing lines: asked again once, then gtx, then the original
  reset({claude_key: FAKE_C});
  let kk = 0;
  handler = (u, o) => {
    if (u.startsWith('https://translate.googleapis.com/')) return J([[['GTX', 'x']]]);
    kk++;
    if (kk === 1) return claudeOk('1|A\n3|C');                // line 2 missing
    return claudeOk('');                                      // still missing
  };
  assert.deepStrictEqual(await AI.translateLines(['a', 'b', 'c'], 'he'), ['A', 'GTX', 'C']);
  assert.strictEqual(kk, 2, 'one more AI round for the missing line');
  ok('missing line numbers: one retry of just those lines, then gtx');

  // ---- every AI refuses: the batch still comes back (gtx / original), the error reported
  reset({claude_key: FAKE_C});
  handler = (u) => (u.startsWith('https://translate.googleapis.com/') ? J({}, 500) : claudeErr(400, 'invalid_request_error'));
  let seenErr = null;
  assert.deepStrictEqual(await AI.translateLines(['a', 'b'], 'he', {onError: (e) => { seenErr = e; }}), ['a', 'b']);
  assert.strictEqual(seenErr.code, 'invalid');
  ok('when every provider fails: original lines (playback goes on), the error reported');

  // ================================================================ V7.0 (mock providers only)
  // ---- route: M per stage
  reset({claude_key: FAKE_C, gemini_key: FAKE_G});
  const r1 = AI.route('draft');
  assert.ok(r1[0].provider === 'gemini' && /lite/.test(r1[0].model) && r1[1].provider === 'claude' && r1[1].model === 'claude-haiku-5-5');
  assert.deepStrictEqual(r1[1].thinking, {type: 'disabled'});
  assert.strictEqual(AI.route('quality')[0].model, 'claude-sonnet-5-5');
  assert.strictEqual(AI.route('polish')[0].model, 'claude-opus-5-5');
  assert.ok(AI.route('ear').every((x) => x.provider === 'gemini'));
  assert.ok(AI.route('check', {producer: 'gemini'}).every((x) => x.provider === 'claude'));
  assert.ok(AI.route('check', {producer: 'claude'}).every((x) => x.provider === 'gemini'));
  reset({gemini_key: FAKE_G});
  assert.ok(AI.route('quality').length && AI.route('quality').every((x) => x.provider === 'gemini'), 'one provider: same structure on its models');
  reset({claude_key: FAKE_C, gemini_key: FAKE_G});
  const hb = AI.claudeBody({model: 'claude-haiku-5-5', effort: 'low', thinking: {type: 'disabled'}});
  assert.ok(!('temperature' in hb) && hb.thinking.type === 'disabled' && hb.output_config.effort === 'low');
  ok('V7 route: ear Gemini, draft = both fastest, quality Sonnet, polish Opus, check = the other provider; Haiku thinking off, no temperature');

  // ---- hedged draft: both start at once, the first valid answer wins, the other is aborted
  reset({claude_key: FAKE_C, gemini_key: FAKE_G});
  let aborted = 0;
  handler = (u, o) => new Promise((res) => {
    const t = setTimeout(() => res(isClaude(u) ? claudeOk(echo(o, 'C:')) : geminiOk(gecho(o, 'G:'))), isClaude(u) ? 5 : 60);
    o.signal.addEventListener('abort', () => { clearTimeout(t); aborted++; res(J({}, 499)); });
  });
  const tr = await AI.translateRole(['Hello there', 'Good night'], 'en', 'draft', {});
  assert.deepStrictEqual(tr.lines, ['C:Hello there', 'C:Good night']);
  assert.strictEqual(tr.provider, 'claude'); assert.strictEqual(tr.level, 1);
  assert.strictEqual(calls.length, 2); assert.ok(aborted >= 1, 'the slower one aborted');
  ok('V7 hedged draft: both providers in parallel, first valid wins, loser cancelled');

  // ---- W: invalid output (echo / missing lines) -> discarded, parked, the next model
  reset({claude_key: FAKE_C, gemini_key: FAKE_G});
  handler = (u, o) => (isClaude(u) ? claudeOk(echo(o, '')) : geminiOk(gecho(o, 'G:')));    // Claude echoes the input
  const atts = [];
  const tr2 = await AI.translateRole(['I love you', 'Where were you', 'Call me now'], 'en', 'quality', {onAttempt: (a) => atts.push(a)});
  assert.ok(tr2.provider === 'gemini' && tr2.lines[0] === 'G:I love you');
  assert.ok(atts.some((a) => a.code === 'invalid' && a.provider === 'claude') && AI.parked('claude-sonnet-5-5') === 'invalid');
  assert.deepStrictEqual(AI.validateLines(['Hello there', 'x'], ['שלום', null], 'he').bad, [1]);
  assert.strictEqual(AI.validateLines(['Hello there friend', 'How are you', 'Fine thanks'], ['Hello there friend', 'How are you', 'Fine thanks'], 'he').ok, false);
  ok('V7 guardian: an echoed / wrong-language answer is invalid, parked, redone on another model');

  // ---- Q: key rotation through TNAiKeys (ids only; the key never in an error)
  reset({});
  const KL = {gemini: [{id: 'g1', key: 'FAKE_G_ONE'}, {id: 'g2', key: 'FAKE_G_TWO'}], claude: [{id: 'c1', key: 'sk-ant-FAKE-1'}, {id: 'c2', key: 'sk-ant-FAKE-2'}]};
  const parkedK = {};
  globalThis.TNAiKeys = {has: (p) => KL[p].length > 0, next: (p) => KL[p].find((k) => !parkedK[k.id]) || null, park: (p, id) => { parkedK[id] = 1; }, good() {}};
  handler = (u, o) => {
    const k = o.headers['x-goog-api-key'] || o.headers['x-api-key'];
    if (k === 'FAKE_G_ONE' || k === 'sk-ant-FAKE-1') return isClaude(u) ? claudeErr(429, 'rate_limit_error', {'retry-after': '20'}) : J({error: {code: 429, message: 'quota', status: 'RESOURCE_EXHAUSTED'}}, 429);
    return isClaude(u) ? claudeOk(echo(o, 'C2:')) : geminiOk(gecho(o, 'G2:'));
  };
  const gq = await AI.callModel({provider: 'gemini', model: 'gemini-flash-latest'}, {user: '1|a'});
  assert.ok(/G2:/.test(gq.text) && parkedK.g1 && !AI.parked('gemini-flash-latest'), 'gemini: next key, model not parked');
  const cq = await AI.callModel({provider: 'claude', model: 'claude-sonnet-5-5'}, {user: '1|a'});
  assert.ok(/C2:/.test(cq.text) && parkedK.c1);
  assert.ok(AI.keys().any);
  delete globalThis.TNAiKeys;
  ok('V7 rotation: a 429 on one key moves to the next key of the same provider (Gemini and Claude)');

  // ---- Q: last resort - Chrome Translator API when available, else gtx; level 0
  reset({});
  globalThis.Translator = {availability: async () => 'available', create: async () => ({translate: async (t) => 'T:' + t})};
  AI._translator = null;
  const fr = await AI.translateRole(['Hello'], 'he', 'draft', {src: 'en'});
  assert.ok(fr.level === 0 && fr.provider === 'chrome' && fr.lines[0] === 'T:Hello');
  globalThis.Translator = {availability: async () => 'downloadable', create: async () => { throw new Error('needs a tap'); }};
  AI._translator = null;
  handler = (u) => J([[['GTX', 'Hello']]]);
  const fr2 = await AI.freeTranslate(['Hello'], 'he', {src: 'en'});
  assert.ok(fr2.provider === 'gtx' && fr2.lines[0] === 'GTX');
  delete globalThis.Translator;
  ok('V7 free fallback: Chrome Translator (only when already available), else gtx, level 0');

  // ---- the ear: schema, combined call, parse with tags; out-of-order times = invalid
  reset({gemini_key: FAKE_G});
  let earBody = null;
  handler = (u, o) => { earBody = JSON.parse(o.body); return geminiOk(JSON.stringify({lang: 'en', cues: [{s: 1, e: 2.5, spk: 'A', sg: 'm', to: 'B', tg: 'f', text: 'Hi Anna', c: 0.9, t: 'היי אנה'}]})); };
  const ea = await AI.asr({mime: 'audio/aac', bytes: new Uint8Array([1, 2, 3]), dur: 25}, {combined: true, lang: 'he'});
  assert.ok(ea.cues.length === 1 && ea.cues[0].sg === 'm' && ea.cues[0].tg === 'f' && ea.cues[0].t === 'היי אנה' && ea.lang === 'en');
  assert.ok(earBody.generationConfig.responseSchema && earBody.contents[0].parts[0].inline_data.mime_type === 'audio/aac' && /Hebrew/.test(earBody.contents[0].parts[1].text));
  assert.strictEqual(AI.parseAsr(JSON.stringify({cues: [{s: 20, e: 21, text: 'a'}, {s: 2, e: 3, text: 'b'}]}), 30), null);
  const yt = await AI.asr({fileUri: 'https://www.youtube.com/watch?v=FAKE', from: 30, to: 60, dur: 30}, {});
  assert.ok(earBody.contents[0].parts[0].file_data.file_uri.includes('youtube.com') && earBody.contents[0].parts[0].video_metadata.start_offset === '30s' && yt.cues.length === 1);
  ok('V7 ear: Gemini schema {s,e,spk,sg,to,tg,text,c}, combined translate, public YouTube URL by offsets, disorder rejected');

  console.log(`all ${n} passed`);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
