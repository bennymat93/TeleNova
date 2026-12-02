'use strict';
// node src/qa/web/t_web_fixes.js - 6.7.2 review fixes (no network, mocked fetch):
// preflight outcomes (unknown is never "known to play"), the AI budget message in he/en/ru, and
// translateLines telling the caller whether the AI gave every line (the shared-cache guard in subs.js).
const path = require('path');
const assert = require('assert');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const S = require(path.join(WEB, 'sources.js'));
let n = 0;
const ok = (m) => { n++; console.log('ok', n, m); };

(async () => {
  const P = S.preflightOutcome;
  assert.deepStrictEqual(P(404, ''), {bad: 'failed'});
  assert.deepStrictEqual(P(451, ''), {bad: 'failed'});
  assert.deepStrictEqual(P(206, ''), {good: true});
  assert.deepStrictEqual(P(200, ''), {good: true});
  assert.deepStrictEqual(P(206, 'placeholder'), {bad: 'placeholder'});
  for (const st of [0, 301, 403, 429, 500, 503]) assert.deepStrictEqual(P(st, ''), {}, 'unknown for ' + st);
  ok('preflightOutcome: bad / good / unknown (403, 5xx, no status are neither)');

  const AI = require(path.join(WEB, 'ai.js'));
  for (const [L, re] of [['he', /תקציב/], ['en', /budget/], ['ru', /бюджета/]]) {
    globalThis.TN = {lang: () => L};
    const m = AI.explain({provider: 'claude', code: 'budget', message: 'AI: the monthly budget cap was reached'});
    assert.ok(re.test(m), L + ': ' + m);
    if (L !== 'en') assert.ok(!/monthly budget cap/.test(m));
    assert.ok(!/^%s|%s/.test(AI.explain({provider: 'claude', code: 'max_tokens'})));
  }
  delete globalThis.TN;
  ok('AI.explain: budget and max_tokens in he / en / ru');

  AI._cfg = (k) => ({gemini_key: 'TESTKEY'})[k] || '';
  const real = globalThis.fetch;
  let flags = [];
  globalThis.fetch = async (url, o) => {
    const user = JSON.parse(o.body).contents[0].parts[0].text;
    return new Response(JSON.stringify({candidates: [{content: {parts: [{text: user.split('\n').filter((l) => /^\d+\|/.test(l)).map((l) => l.replace('|', '|HE:')).join('\n')}]}}]}));
  };
  await AI.translateLines(['Hello', 'World'], 'he', {onProvider: (p, m, full) => flags.push([p, full])});
  assert.strictEqual(flags.length, 1); assert.strictEqual(flags[0][1], true, JSON.stringify(flags));
  flags = [];
  globalThis.fetch = async () => { throw new TypeError('network down'); };
  const out = await AI.translateLines(['Hello', 'World'], 'he', {onProvider: (p, m, full) => flags.push([p, full])});
  globalThis.fetch = real;
  assert.deepStrictEqual(out, ['Hello', 'World']);
  assert.strictEqual(flags.length, 1); assert.strictEqual(flags[0][1], false, JSON.stringify(flags));
  ok('translateLines: full=true only when the AI gave every line, false on the gtx / original fallback');
  console.log('t_web_fixes: %d ok', n);
})().catch((e) => { console.error(e); process.exit(1); });
