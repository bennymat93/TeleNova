# -*- coding: utf-8 -*-
"""6.7.1: the pieces Claude and Gemini share - translator rules (airules), error classifier + park table (aierr),
title context / glossary (aictx) - in nova, telescope and web/ai.js; the Claude translate path built on them;
mtrans keeping Claude on a 429; telescope gemini.py (thinking, 429 RetryInfo / PerDay, bad key);
accounts.gemini_check (key in the header). Fake keys and fake HTTP only - no network, no real key."""
import ast, importlib.util, io, json, os, re, subprocess, sys, tempfile
from urllib.error import HTTPError

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
NLIB = os.path.join(HERE, '..', 'plugin.video.nova', 'resources', 'lib')
TLIB = os.path.join(HERE, '..', 'plugin.video.telescope', 'resources', 'lib')
sys.path.insert(0, NLIB)
bad = []
FAKE = 'sk-ant-test-' + 'y' * 30
GFAKE = 'FAKE-gemini-' + 'z' * 24


def check(cond, what):
    if not cond:
        bad.append(what)


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    m = importlib.util.module_from_spec(spec)
    sys.modules[name] = m
    spec.loader.exec_module(m)
    return m


R = load('airules', os.path.join(NLIB, 'airules.py'))
E = load('aierr', os.path.join(NLIB, 'aierr.py'))
X = load('aictx', os.path.join(NLIB, 'aictx.py'))
C = load('claude', os.path.join(NLIB, 'claude.py'))
M = load('mtrans', os.path.join(NLIB, 'mtrans.py'))

# ---- 1. twins: identical files in both add-ons, the same rules text in web/ai.js
for f in ('airules.py', 'aierr.py', 'aictx.py', 'claude.py'):
    check(open(os.path.join(NLIB, f), 'rb').read() == open(os.path.join(TLIB, f), 'rb').read(), 'twin %s differs' % f)
node = 'node'
js = ("const AI=require(process.argv[1]);process.stdout.write(JSON.stringify({r:AI.TRANSLATOR_RULES,v:AI.PROMPT_VER}))")
try:
    out = subprocess.run([node, '-e', js, os.path.join(ROOT, 'web', 'ai.js')], stdout=subprocess.PIPE, timeout=60).stdout
    w = json.loads(out.decode('utf-8'))
    check(w['r'] == R.RULES and w['v'] == R.PROMPT_VER, 'web/ai.js TRANSLATOR_RULES / PROMPT_VER equal airules.py')
except Exception as e:
    bad.append('node twin check failed: %s' % e)
for f in ('ai_models.json',):
    j = json.load(io.open(os.path.join(ROOT, 'web', 'data', f), encoding='utf-8'))
    check(j['claude']['models'] == list(C.MODELS), 'ai_models.json claude models == claude.MODELS')

# ---- 1b. V7.0 prompts: web/data/ai_prompts.json == web/ai.js PROMPTS (hash), and the Kodi ear (aigem.py) asks for the
# same cue fields as the web ear, so cues from either side go into one library/cache with the same tags.
import hashlib
try:
    PJ = json.load(io.open(os.path.join(ROOT, 'web', 'data', 'ai_prompts.json'), encoding='utf-8'))
    check(bool(PJ.get('ver')), 'ai_prompts.json has ver')
    canon = lambda o: hashlib.sha256(json.dumps(o, sort_keys=True, ensure_ascii=False).encode('utf-8')).hexdigest()
    jsp = ("const AI=require(process.argv[1]);const P=(typeof AI.PROMPTS==='function'?AI.PROMPTS():AI.PROMPTS)||{};process.stdout.write(JSON.stringify(P))")
    out = subprocess.run([node, '-e', jsp, os.path.join(ROOT, 'web', 'ai.js')], stdout=subprocess.PIPE, timeout=60).stdout
    WP = json.loads(out.decode('utf-8') or '{}')
    if WP:
        a = dict((k, v) for k, v in PJ.items() if k != '_doc')
        b = dict((k, v) for k, v in WP.items() if k != '_doc')
        check(canon(a) == canon(b), 'prompt hash: ai_prompts.json == ai.js PROMPTS')
    sys.path.insert(0, NLIB)
    import aigem
    kodi = set(aigem.ASR_SCHEMA['items']['properties'])
    web = set(PJ['asr_schema']['properties']['cues']['items']['properties'])
    check(kodi <= web and {'s', 'e', 'spk', 'sg', 'to', 'tg', 'text', 'c'} <= kodi, 'Kodi ear cue fields %s within web %s' % (sorted(kodi), sorted(web)))
    check(set(aigem.ASR_SCHEMA['items']['required']) == set(PJ['asr_schema']['properties']['cues']['items']['required']), 'ear required fields equal')
except Exception as e:
    bad.append('prompt twin check failed: %s' % e)

# ---- 2. the rules: static, long enough to be cached, and with the format
asc = sum(1 for ch in R.RULES if ord(ch) < 128)
est = asc / 4.0 + (len(R.RULES) - asc) * 0.6   # conservative: Sonnet/Opus cache needs >= ~4096 tokens
check(est >= 4200, 'rules token estimate %d' % est)
check('N|translation' in R.RULES and u'¶' in R.RULES and 'Israeli' in R.RULES, 'rules hold format and register')

# ---- 3. tags and line breaks survive
s, t = R.strip_tags(u'{\\an8}<i>Hello there</i>')
check(t == ['{\\an8}', '<i>', '</i>'] and '<i>' not in s, 'tags taken out: %r %r' % (s, t))
check(R.restore_tags(u'⟦1⟧⟦2⟧שלום⟦3⟧', t) == u'{\\an8}<i>שלום</i>', 'tags back')
check(R.restore_tags(u'שלום', t) == u'{\\an8}<i>שלום</i>', 'dropped marks re-added around the line')
check(R.parse_numbered(R.numbered(['-Hi.\n-Bye.']).replace('|', '|', 1), 1) == ['-Hi.\n-Bye.'], 'two-speaker line round trip')

# ---- 4. aierr
check(E.classify('claude', 400, {'error': {'type': 'invalid_request_error',
      'message': 'Your credit balance is too low to access the Anthropic API.'}})[0] == 'billing', 'billing 400')
check(E.classify('claude', 404, {'error': {'type': 'not_found_error', 'message': 'model'}})[0] == 'model', '404 model')
check(E.classify('gemini', 400, {'error': {'message': 'API key not valid. Please pass a valid API key.'}})[0] == 'badkey', 'gemini bad key')
code, wait = E.classify('gemini', 429, {'error': {'message': 'quota', 'details': [{'@type': 'RetryInfo', 'retryDelay': '37s'}]}})
check(code == 'quota_min' and wait == 37, '429 retryDelay 37s: %r %r' % (code, wait))
code, wait = E.classify('gemini', 429, {'error': {'message': 'q', 'details': [
    {'violations': [{'quotaId': 'GenerateRequestsPerDayPerProjectPerModel-FreeTier'}]}]}}, now=1764662400)
check(code == 'quota_day' and 60 <= wait <= 86400, 'PerDay -> until midnight PT: %r' % wait)
check(E.classify('gemini', 400, {'error': {'message': 'thinking level is not supported'}})[0] == 'thinking_rejected', 'thinking 400')
check(E.finish('gemini', 'PROHIBITED_CONTENT') == 'refusal' and E.finish('gemini', 'STOP', 'BLOCKLIST') == 'refusal'
      and E.finish('gemini', 'MAX_TOKENS') == 'maxtokens', 'finish reasons')
clock = [1000.0]
P = E.Park(lambda: clock[0])
P.park('m1', 'quota_min', 37)
P.park('m2', 'model')
check(P.parked('m1') == 'quota_min' and P.parked('m2') == 'model', 'parked')
clock[0] += 38
check(P.parked('m1') == '' and P.parked('m2') == 'model', 'park expires, a 404 stays')

# ---- 5. context: in the user message, never in the system block
tmp = tempfile.mkdtemp()
# 11.13.0: a one-word line is a name only when it is in the cast or capitalised mid-line (as web/aictx.js 6.7.1)
ctx = X.Context({'title': 'Show Q', 'year': 2008, 'cast': [{'character': 'Skyler', 'gender': 1},
                                                           {'character': 'Walter White', 'gender': 2}]},
                gloss_path=X.gloss_file(tmp, 'tv-1396'))
ctx.add(['Walter!', 'How are you?', 'Exactly.', 'Great!'], [u'וולטר!', u'מה שלומך?', u'בדיוק.', u'מעולה!'])
b = ctx.block()
check('Show Q' in b and 'Skyler (woman)' in b and u'Walter = וולטר' in b and 'How are you?' in b,
      'context block: %s' % b)
check(X.Context(gloss_path=X.gloss_file(tmp, 'tv-1396')).gloss.get('Walter') == u'וולטר', 'glossary saved per series')
check('Exactly' not in ctx.gloss and 'Great' not in ctx.gloss, '11.13.0: Exactly / Great not learned as names: %r' % ctx.gloss)
c2 = X.Context({'title': 'Show R', 'cast': [{'character': 'Skyler'}]})
c2.add(['Hank!', 'Marie?'], [u'האנק!', u'מארי?'])
check(c2.gloss == {}, '11.13.0: a one-word line not in the cast and never mid-line is not learned: %r' % c2.gloss)
c2.add(['I told Hank that already.', 'Hank!'], [u'כבר אמרתי להאנק.', u'האנק!'])
check(c2.gloss.get('Hank') == u'האנק', '11.13.0: a name seen capitalised mid-line is learned: %r' % c2.gloss)
c2.add(['Okay, Marie is here.', 'Marie?'], [u'בסדר, מארי פה.', u'מארי?'])
check(c2.gloss.get('Marie') == u'מארי', '11.13.0: mid-line after a comma counts: %r' % c2.gloss)


class Resp(object):
    def __init__(self, obj):
        self.raw = json.dumps(obj).encode('utf-8')

    def read(self):
        return self.raw

    def close(self):
        pass


class Fake(object):
    def __init__(self, *replies):
        self.replies, self.reqs = list(replies), []

    def __call__(self, req, timeout=None):
        body = json.loads(req.data.decode('utf-8'))
        self.reqs.append(body)
        r = self.replies.pop(0) if self.replies else ok('')
        if callable(r):
            r = r(body)
        if isinstance(r, tuple):
            status, kind, msg = r
            err = json.dumps({'type': 'error', 'error': {'type': kind, 'message': msg}}).encode('utf-8')
            raise HTTPError(req.full_url, status, kind, {}, io.BytesIO(err))
        return Resp(r)


def ok(text, stop='end_turn', usage=None):
    return {'type': 'message', 'content': [{'type': 'text', 'text': text}], 'stop_reason': stop,
            'usage': usage or {'input_tokens': 10, 'output_tokens': 5, 'cache_read_input_tokens': 4000}}


def lines_of(body):
    return [l for l in body['messages'][0]['content'].split('Lines:\n', 1)[1].split('\n')]


def echo(body):
    return ok('\n'.join('%s|HE %s' % tuple(l.split('|', 1)) for l in lines_of(body)))


def client(fake, model=''):
    C._BAD_KEYS.clear()
    C._DEAD_MODELS.clear()
    return C.Claude(FAKE, model, urlopen=fake, sleep=lambda s: None)


f = Fake(echo, echo)
c = client(f, 'claude-opus-5-5')
seen = []
C.USAGE.append(lambda p, m, u: seen.append((p, m, u)))
ctx = X.Context({'title': 'Some Show'})
out = c.translate(['<i>Hello</i>', 'Bye'], 'en', 'iw', context=ctx)
check(out == ['HE <i>Hello</i>', 'HE Bye'], 'tags restored after Claude: %r' % out)
b0 = f.reqs[0]
check(b0['model'] == 'claude-haiku-5-5' and b0['output_config'] == {'effort': 'low'}, 'first (urgent) batch: Haiku, effort low')
check('Some Show' not in b0['system'][0]['text'] and 'Some Show' in b0['messages'][0]['content'], 'title only in the user message')
check(not set(b0) & {'temperature', 'top_p', 'top_k', 'thinking'}, 'no sampling params')
c.translate(['Again'], 'en', 'iw', context=ctx)
check(f.reqs[1]['model'] == 'claude-opus-5-5' and 'Hello => ' in f.reqs[1]['messages'][0]['content'],
      'then the chosen model, with the recent pairs as context')
check(seen and seen[0][2]['cache_read'] == 4000, 'usage recorded: %r' % seen[:1])
f = Fake(echo)
client(f, 'auto').translate(['x'], 'en', 'iw', whole=True)
check(f.reqs[0]['model'] == 'claude-sonnet-5-5' and f.reqs[0]['output_config'] == {'effort': 'medium'}, 'auto whole file: Sonnet, medium')
# billing: a bad key, no second call
f = Fake((400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API.'))
c = client(f)
try:
    c.translate(['a'])
    check(False, 'billing must raise')
except C.BadKey as e:
    check(e.kind == 'billing' and not c.enabled and len(f.reqs) == 1, 'billing 400 -> BadKey, key off')
# 404: the model is skipped afterwards
f = Fake((404, 'not_found_error', 'model: claude-opus-5-5'), echo)
c = client(f, 'claude-opus-5-5')
c._urgent = False
try:
    c.translate(['a'])
except C.BadRequest:
    pass
c.translate(['b'])
check(f.reqs[1]['model'] != 'claude-opus-5-5', 'a 404 model is not asked again: %s' % f.reqs[1]['model'])
# refusal: split once, only the refused line gets ''
def refuse_bad(body):
    ls = lines_of(body)
    if any('kill' in l for l in ls):
        return ok('', stop='refusal')
    return echo(body)
f = Fake(*([refuse_bad] * 6))
out = client(f).translate(['a', 'b', 'kill', 'd'], 'en', 'iw')
check(out == ['HE a', 'HE b', '', 'HE d'] and len(f.reqs) <= 5, 'refusal: split, only the refused line empty: %r (%d)' % (out, len(f.reqs)))

# ---- 6. mtrans: a 429 does not take Claude out of the job, a bad key does
calls = []
M.ENGINES[:] = [('google', lambda ls, s, d: [u'ג ' + l for l in ls])]
f = Fake((429, 'rate_limit_error', 'slow down'), lambda b: ok('\n'.join(u'%s|ע %s' % tuple(l.split('|', 1)) for l in lines_of(b))))
cl = client(f)
st = {}
M.MAX_LINES = 1
M.translate(['one', 'two'], 'en', 'iw', st, claude=cl)
check(st.get('claude') == 1 and st.get('google') == 1, '429 costs one batch only: %r' % st)
check(M.use_claude(FAKE, provider='auto', have_gemini=True) is None and M.use_claude(FAKE, provider='claude') is not None,
      'ai_provider: auto with a Gemini key -> Gemini first')
M.use_claude('')

# ---- 7. telescope gemini.py
spec = importlib.util.spec_from_file_location('tlib', os.path.join(TLIB, '__init__.py'), submodule_search_locations=[TLIB])
tlib = importlib.util.module_from_spec(spec)
sys.modules['tlib'] = tlib
spec.loader.exec_module(tlib)
G = importlib.import_module('tlib.gemini')
check(G.thinking_config('gemini-3.5-flash-lite') is None and G.thinking_config('gemini-3.8-flash') == {'thinkingLevel': 'low'}
      and G.thinking_config('gemini-2.5-flash') == {'thinkingBudget': 0}, 'thinking by family')


class R2(object):
    def __init__(self, status, obj, headers=None):
        self.status_code, self._o, self.headers = status, obj, headers or {}
        self.text = json.dumps(obj)

    def json(self):
        return self._o


class Sess(object):
    def __init__(self, *rs):
        self.rs, self.posts, self.headers = list(rs), [], {}

    def post(self, url, json=None, timeout=None):
        self.posts.append((url, json))
        return self.rs.pop(0)


gok = R2(200, {'candidates': [{'content': {'parts': [{'text': 'x', 'thought': True}, {'text': '{"ok": true}'}]},
                                'finishReason': 'STOP'}], 'usageMetadata': {'promptTokenCount': 3}})
G._BAD.clear()
g = G.Gemini(GFAKE, 'gemini-3.8-flash')
g.session = Sess(R2(429, {'error': {'message': 'q', 'details': [{'retryDelay': '37s'}]}}), gok)
check(g.generate('p') == {'ok': True} and len(g.session.posts) == 2, '429 -> next model, thought parts skipped')
check(36 <= G._BAD['gemini-3.8-flash'] - __import__('time').time() <= 38, '429 parks for retryDelay')
check(g.session.posts[0][1]['generationConfig'].get('thinkingConfig') == {'thinkingLevel': 'low'}
      and 'thinkingConfig' not in g.session.posts[1][1]['generationConfig'], 'thinkingConfig per model')
G._BAD.clear()
g = G.Gemini(GFAKE + '2', 'gemini-3.8-flash')
g.session = Sess(R2(400, {'error': {'message': 'API key not valid'}}), gok)
try:
    g.generate('p')
    check(False, 'bad key must raise')
except G.GeminiError as e:
    check(len(g.session.posts) == 1 and GFAKE not in str(e), 'bad key stops after one call')
G._BAD.clear()
g = G.Gemini(GFAKE + '3', 'gemini-3.8-flash')
g.session = Sess(R2(400, {'error': {'message': 'thinking_level is not supported for this model'}}), gok)
check(g.generate('p') == {'ok': True} and 'thinkingConfig' not in g.session.posts[1][1]['generationConfig'],
      'a thinking 400 is retried without thinkingConfig')
g = G.Gemini(GFAKE + '4', 'gemini-3.8-flash')
g.session = Sess(R2(200, {'candidates': [{'finishReason': 'PROHIBITED_CONTENT'}]}))
try:
    g.generate('p')
    check(False, 'blocked must raise')
except G.GeminiError as e:
    check('refusal' in str(e), 'finishReason PROHIBITED_CONTENT -> refusal')

# ---- 8. accounts.gemini_check: key in the header, never in the address
src = io.open(os.path.join(NLIB, 'accounts.py'), encoding='utf-8').read()
fn = [n for n in ast.parse(src).body if isinstance(n, ast.FunctionDef) and n.name == 'gemini_check'][0]
ns = {'requests': None}
exec(compile(ast.Module(body=[fn], type_ignores=[]), 'accounts.py', 'exec'), ns)
got = []


def fget(url, params=None, headers=None, timeout=None):
    got.append((url, params, headers))
    return R2(403, {'error': {'message': 'blocked key ' + GFAKE}})


res = ns['gemini_check'](GFAKE, get=fget)
check(got[0][2] == {'x-goog-api-key': GFAKE} and GFAKE not in got[0][0] and 'key' not in (got[0][1] or {}), 'key in the header')
check(res[0] is False and GFAKE not in res[1] and '403' in res[1], 'clear message, key scrubbed: %r' % (res,))
check(ns['gemini_check']('AQ.fake-new-style', get=lambda *a, **k: R2(200, {}))[0] is True, 'no AIza prefix required')
# 11.8.0: without get= the module's own requests is used - it is not imported at the top of accounts.py
import types  # noqa: E402
_fake_rq = types.ModuleType('requests')
_fake_rq.get = lambda *a, **k: R2(200, {})
_had_rq = sys.modules.get('requests')
sys.modules['requests'] = _fake_rq
try:
    ns2 = {}
    exec(compile(ast.Module(body=[fn], type_ignores=[]), 'accounts.py', 'exec'), ns2)
    check(ns2['gemini_check']('AQ.fake')[0] is True, 'gemini_check without get= imports requests itself')
finally:
    if _had_rq is not None:
        sys.modules['requests'] = _had_rq
    else:
        del sys.modules['requests']


# ---- 6.7.2: the shared PC translation cache in mtrans (fake HTTP): asked before the AI, filled after a full AI run
class _FakeReq(object):
    def __init__(self):
        self.store, self.log = {}, []

    def get(self, url, timeout=None):
        self.log.append(('GET', url))
        k = url.rsplit('/', 1)[1]
        return R2(200, {'lines': self.store[k]}) if k in self.store else R2(404, {'error': 'miss'})

    def put(self, url, json=None, timeout=None):
        self.log.append(('PUT', url))
        self.store[url.rsplit('/', 1)[1]] = json['lines']
        return R2(200, {'ok': True})


class _FakeClaude(object):
    enabled = True
    n = 0

    def translate(self, lines, src, dst, context=None):
        _FakeClaude.n += 1
        return [u'שלום ' + str(i) for i, _ in enumerate(lines)]


fr, old_req = _FakeReq(), M.requests
M.requests = fr
try:
    M.use_shared_cache('http://pc:8765/')
    k = M.cache_key(['one', 'two'], 'iw')
    check(re.match(r'^[0-9a-f]{32}-iw-' + re.escape(R.PROMPT_VER) + '$', k), 'cache key shape %s' % k)
    a = M.translate(['one', 'two'], 'en', 'iw', {}, claude=_FakeClaude())
    n1 = _FakeClaude.n
    check(n1 >= 1 and fr.log[0][0] == 'GET' and fr.log[-1][0] == 'PUT', 'miss -> AI -> stored')
    st = {}
    b = M.translate(['one', 'two'], 'en', 'iw', st, claude=_FakeClaude())
    check(b == a and _FakeClaude.n == n1 and st.get('cache') == 2, 'second time from the shared cache, no AI call')
finally:
    M.requests = old_req
    M.use_shared_cache('')

print('t_ai_shared: %s' % ('OK' if not bad else 'FAILED'))
for b in bad:
    print('  -', b)
sys.exit(1 if bad else 0)
