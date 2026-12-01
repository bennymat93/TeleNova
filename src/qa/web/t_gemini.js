'use strict';
// node src/qa/web/t_gemini.js - 6.7.1: the shared AI pieces of web/ai.js (classifier, park table, Gemini request /
// reply rules, tags, context, auto model, usage meter). Mocked fetch, fake keys only; no network.
const path = require('path');
const assert = require('assert');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
globalThis.localStorage = (() => { const m = {}; return {getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }}; })();
const U = require(path.join(WEB, 'aiusage.js'));
const X = require(path.join(WEB, 'aictx.js'));
const AI = require(path.join(WEB, 'ai.js'));
let n = 0;
const ok = (name) => { n++; console.log('ok', n, name); };
const FAKE_C = 'sk-ant-FAKE-test-key-111111111111', FAKE_G = 'AQ.FAKE_new_style_gemini_key_00000';
let CFG = {};
AI._cfg = (k) => CFG[k] || '';
AI._backoff = [1, 2];
AI._sleep = () => Promise.resolve();
const calls = [];
let handler = null;
globalThis.fetch = async (url, o) => { calls.push({url: String(url), o, body: o && o.body ? JSON.parse(o.body) : null}); return handler(String(url), o, calls.length); };
const J = (body, status, headers) => new Response(JSON.stringify(body), {status: status || 200, headers: Object.assign({'content-type': 'application/json'}, headers || {})});
const gOk = (text, extra) => J(Object.assign({candidates: [{content: {parts: [{text: 'PLAN', thought: true}, {text}]}, finishReason: 'STOP'}],
  usageMetadata: {promptTokenCount: 100, candidatesTokenCount: 20, thoughtsTokenCount: 5}}, extra || {}));
const gErr = (status, message, details) => J({error: {code: status, message, status: 'X', details: details || []}}, status);
const model = (u) => decodeURIComponent(u.split('/models/')[1].split(':')[0]);
const userText = (c) => (c.body.contents ? c.body.contents[0].parts[0].text : c.body.messages[0].content);
const echoG = (c, pre) => userText(c).split('Lines:\n')[1].split('\n').map((l) => l.replace('|', '|' + pre)).join('\n');
const reset = (cfg) => { CFG = cfg; calls.length = 0; AI.reset(); };

(async () => {
  // ---- classifier (twin of aierr.py)
  assert.strictEqual(AI.classify('claude', 400, {error: {message: 'Your credit balance is too low to access the Anthropic API.'}}).code, 'billing');
  assert.strictEqual(AI.classify('claude', 404, {error: {type: 'not_found_error', message: 'model'}}).code, 'model');
  assert.strictEqual(AI.classify('gemini', 400, {error: {message: 'API key not valid. Please pass a valid API key.'}}).code, 'badkey');
  assert.deepStrictEqual(AI.classify('gemini', 429, {error: {message: 'q', details: [{retryDelay: '37s'}]}}), {code: 'rate', wait: 37000});
  const day = AI.classify('gemini', 429, {error: {message: 'q', details: [{violations: [{quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier'}]}]}});
  assert.ok(day.code === 'quota_day' && day.wait >= 60000 && day.wait <= 86400000);
  assert.strictEqual(AI.classify('gemini', 400, {error: {message: 'Thinking level is not supported'}}).code, 'thinking_rejected');
  assert.strictEqual(AI.classify('gemini', 400, {error: {message: 'Invalid JSON payload: responseSchema'}}).code, 'schema_rejected');
  assert.strictEqual(AI.finish('gemini', 'PROHIBITED_CONTENT'), 'refusal');
  assert.strictEqual(AI.finish('gemini', 'STOP', 'BLOCKLIST'), 'refusal');
  // midnight PT: 2026-12-02 07:00 UTC = 23:00 PST -> one hour
  assert.strictEqual(AI.untilMidnightPT(Date.UTC(2026, 11, 2, 7)), 3600000);
  assert.strictEqual(AI.untilMidnightPT(Date.UTC(2026, 6, 2, 6)), 3600000, 'PDT in July');
  ok('classifier: billing, 404 model, bad Gemini key, RetryInfo 37 s, PerDay until midnight PT, thinking / schema 400, finish reasons');

  // ---- Gemini request: thinking by family, temperature, key in header, thought parts skipped, no AIza check
  reset({gemini_key: FAKE_G, gemini_model: 'gemini-3.8-flash'});
  handler = (u) => gOk('1|שלום');
  assert.deepStrictEqual(await AI.translateLines(['Hello'], 'he'), ['שלום']);
  const g0 = calls[0];
  assert.strictEqual(model(g0.url), 'gemini-3.8-flash');
  assert.deepStrictEqual(g0.body.generationConfig.thinkingConfig, {thinkingLevel: 'low'});
  assert.strictEqual(g0.body.generationConfig.temperature, 0.2);
  assert.strictEqual(g0.o.headers['x-goog-api-key'], FAKE_G);
  assert.ok(!g0.url.includes(FAKE_G));
  assert.strictEqual(g0.body.systemInstruction.parts[0].text, AI.TRANSLATOR_RULES);
  assert.strictEqual(AI.geminiThinking('gemini-3.5-flash-lite'), null);
  assert.deepStrictEqual(AI.geminiThinking('gemini-2.5-flash'), {thinkingBudget: 0});
  ok('Gemini request: shared rules in systemInstruction, thinking by family, temperature 0.2, key in the header, thoughts skipped');

  // ---- 429 RetryInfo -> that model parked, the next model asked
  reset({gemini_key: FAKE_G});
  handler = (u, o, k) => (k === 1 ? gErr(429, 'quota', [{retryDelay: '37s'}]) : gOk('1|x'));
  await AI.translateLines(['a'], 'he');
  const first = model(calls[0].url), second = model(calls[1].url);
  assert.notStrictEqual(first, second);
  assert.strictEqual(AI.parked(first), 'rate');
  const p = AI.status().park[first].until - Date.now();
  assert.ok(p > 35000 && p <= 37000, 'parked ' + p);
  calls.length = 0;
  await AI.translateLines(['b'], 'he');
  assert.notStrictEqual(model(calls[0].url), first, 'a parked model is skipped');
  ok('429 with retryDelay 37s parks that model 37 s and the next model answers');

  // ---- bad key stops after one call; 404 marks the model dead; thinking 400 retried without thinkingConfig
  reset({gemini_key: FAKE_G});
  handler = () => gErr(400, 'API key not valid. Please pass a valid API key.');
  await assert.rejects(AI.text({system: 's', user: 'u'}), (e) => e.code === 'badkey' && !e.message.includes(FAKE_G));
  assert.strictEqual(calls.length, 1);
  reset({gemini_key: FAKE_G, gemini_model: 'gemini-9-gone'});
  handler = (u) => (model(u) === 'gemini-9-gone' ? gErr(404, 'models/gemini-9-gone is not found') : gOk('ok'));
  await AI.text({system: 's', user: 'u'});
  assert.strictEqual(AI.parked('gemini-9-gone'), 'model');
  calls.length = 0;
  await AI.text({system: 's', user: 'u'});
  assert.ok(calls.every((c) => model(c.url) !== 'gemini-9-gone'));
  reset({gemini_key: FAKE_G, gemini_model: 'gemini-3.8-flash'});
  handler = (u, o, k) => (k === 1 ? gErr(400, 'thinking_level is not supported for this model') : gOk('fine'));
  assert.strictEqual((await AI.text({system: 's', user: 'u'})).text, 'fine');
  assert.ok(calls[0].body.generationConfig.thinkingConfig && !calls[1].body.generationConfig.thinkingConfig && model(calls[1].url) === 'gemini-3.8-flash');
  ok('bad key: one call, stop; 404: model dead for the session; thinking 400: same model again without thinkingConfig');

  // ---- block / finishReason -> refusal -> Claude
  reset({gemini_key: FAKE_G, claude_key: FAKE_C});
  handler = (u, o) => (u.includes('anthropic') ? J({content: [{type: 'text', text: '1|C'}], stop_reason: 'end_turn', model: 'claude-haiku-5-5'})
    : J({candidates: [], promptFeedback: {blockReason: 'PROHIBITED_CONTENT'}}));
  let prov = '';
  assert.deepStrictEqual(await AI.translateLines(['a'], 'he', {onProvider: (p) => { prov = p; }}), ['C']);
  assert.strictEqual(prov, 'claude');
  ok('promptFeedback.blockReason -> refusal -> Claude takes the line');

  // ---- auto model, urgent, whole file
  reset({claude_key: FAKE_C});
  handler = (u, o) => J({content: [{type: 'text', text: echoG(calls[calls.length - 1], 'C:')}], stop_reason: 'end_turn'});
  assert.strictEqual(AI.claudeModel(), 'auto', 'nothing saved -> auto');
  await AI.translateLines(['a'], 'he');
  assert.strictEqual(calls[0].body.model, 'claude-haiku-5-5');
  await AI.translateLines(['a'], 'he', {whole: true});
  assert.strictEqual(calls[1].body.model, 'claude-sonnet-5-5');
  assert.deepStrictEqual(calls[1].body.output_config, {effort: 'medium'});
  reset({claude_key: FAKE_C, claude_model: 'claude-opus-5-5'});
  await AI.translateLines(['a'], 'he', {urgent: true});
  await AI.translateLines(['a'], 'he');
  assert.deepStrictEqual(calls.map((c) => c.body.model), ['claude-haiku-5-5', 'claude-opus-5-5'], 'explicit model kept; urgent -> Haiku');
  ok('claude_model auto: Haiku live, Sonnet + effort medium whole file; an explicit Opus kept except urgent batches');

  // ---- billing 400 -> bad key, no second call
  reset({claude_key: FAKE_C});
  handler = () => J({type: 'error', error: {type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.'}}, 400);
  await assert.rejects(AI.text({system: 's', user: 'u'}), (e) => e.code === 'billing');
  assert.strictEqual(AI.status().bad.claude, 'billing');
  assert.strictEqual(calls.length, 1);
  ok('400 credit balance too low -> billing, the key set aside');

  // ---- tags and context
  reset({claude_key: FAKE_C});
  handler = (u, o) => J({content: [{type: 'text', text: echoG(calls[calls.length - 1], 'ת ')}], stop_reason: 'end_turn'});
  const ctx = new X.Context({title: 'Show Q', year: 2008, cast: [{character: 'Skyler', gender: 1}]}, 'tv-1396');
  const out = await AI.translateLines(['{\\an8}<i>Walter!</i>', '-Hi.\n-Bye.'], 'he', {context: ctx});
  assert.deepStrictEqual(out, ['ת {\\an8}<i>Walter!</i>', 'ת -Hi.\n-Bye.']);
  const msg = calls[0].body.messages[0].content;
  assert.ok(msg.includes('CONTEXT - do not translate') && msg.includes('Skyler (woman)') && !calls[0].body.system[0].text.includes('Show Q'));
  assert.ok(!msg.includes('<i>') && msg.includes('⟦'), 'tags travel as marks');
  await AI.translateLines(['Next'], 'he', {context: ctx});
  assert.ok(calls[1].body.messages[0].content.includes('Recent lines'), 'recent pairs in the next batch');
  ctx.learn('Walter', 'וולטר');
  assert.strictEqual(new X.Context({}, 'tv-1396').gloss.Walter, 'וולטר', 'glossary kept per series');
  ok('tags out and back (incl. {\\an8} and two speakers); title / cast / recent pairs in the user message only; glossary saved');

  // ---- usage meter
  reset({claude_key: FAKE_C, claude_model: 'claude-haiku-5-5'});
  U.reset();
  handler = () => J({content: [{type: 'text', text: '1|x'}], stop_reason: 'end_turn', usage: {input_tokens: 1000, output_tokens: 1000, cache_read_input_tokens: 1000000, cache_creation_input_tokens: 0}});
  await AI.translateLines(['a'], 'he');
  const s = U.summary();
  assert.strictEqual(s.tokens, 1002000);
  assert.ok(Math.abs(s.usd - (1000 * 1 + 1000000 * 0.1 + 1000 * 5) / 1e6) < 1e-9, 'usd ' + s.usd);
  assert.ok(s.cacheHit > 0.99);
  ok('usage meter: tokens, cache hit and an estimated cost per month');

  // ---- model list file matches the built-in lists
  const j = require(path.join(WEB, 'data', 'ai_models.json'));
  assert.deepStrictEqual(j.claude.models, AI.CLAUDE_MODELS);
  assert.strictEqual(j.claude.fast, AI.CLAUDE_FAST);
  assert.strictEqual(j.claude.whole, AI.CLAUDE_WHOLE);
  ok('data/ai_models.json agrees with ai.js');

  console.log('all ' + n + ' passed');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
