# -*- coding: utf-8 -*-
"""6.7: the Claude provider (claude.py in nova + telescope, mtrans engine, TeleScope fall-back).
Fake keys and a fake urlopen only - no network, no real key."""
import importlib.util, io, json, os, sys
from urllib.error import HTTPError

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
NLIB = os.path.join(HERE, '..', 'plugin.video.nova', 'resources', 'lib')
TLIB = os.path.join(HERE, '..', 'plugin.video.telescope', 'resources', 'lib')
sys.path.insert(0, NLIB)                       # mtrans loaded as a plain file imports `claude` from here
bad = []
FAKE = 'sk-ant-test-' + 'x' * 30              # not a real key


def check(cond, what):
    if not cond:
        bad.append(what)


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    m = importlib.util.module_from_spec(spec)
    sys.modules[name] = m
    spec.loader.exec_module(m)
    return m


C = load('claude', os.path.join(NLIB, 'claude.py'))
M = load('mtrans', os.path.join(NLIB, 'mtrans.py'))


class Resp(object):
    def __init__(self, obj):
        self.raw = json.dumps(obj).encode('utf-8')

    def read(self):
        return self.raw

    def close(self):
        pass


class Fake(object):
    """queue of replies: a dict (HTTP 200) or (status, error_type, headers)"""
    def __init__(self, *replies):
        self.replies, self.reqs = list(replies), []

    def __call__(self, req, timeout=None):
        body = json.loads(req.data.decode('utf-8'))
        self.reqs.append((req, body, timeout))
        r = self.replies.pop(0) if self.replies else ok('')
        if callable(r):
            r = r(body)
        if isinstance(r, tuple):
            status, kind, headers = r
            err = json.dumps({'type': 'error', 'error': {'type': kind, 'message': 'msg ' + FAKE}}).encode('utf-8')
            raise HTTPError(req.full_url, status, kind, headers, io.BytesIO(err))
        return Resp(r)


def ok(text, stop='end_turn', thinking=False):
    blocks = ([{'type': 'thinking', 'thinking': 'secret plan'}] if thinking else []) + [{'type': 'text', 'text': text}]
    return {'id': 'msg_1', 'type': 'message', 'role': 'assistant', 'content': blocks, 'stop_reason': stop}


def numbered(body, fmt=u'תרגום {}'):
    lines = body['messages'][0]['content'].split('\n')[1:]
    return ok('\n'.join('%s|%s' % (l.split('|', 1)[0], fmt.format(l.split('|', 1)[0])) for l in lines))


slept = []


def client(fake, key=FAKE, model=''):
    C._BAD_KEYS.clear()
    return C.Claude(key, model, urlopen=fake, sleep=slept.append)


# ---- 1. the request: exactly the documented shape
f = Fake(ok('{"ok": true}'))
c = client(f, model='claude-opus-5-5')
check(c.generate('Return {"ok": true}') == {'ok': True}, 'JSON task answered')
req, body, _ = f.reqs[0]
h = {k.lower(): v for k, v in req.header_items()}
check(req.full_url == 'https://api.anthropic.com/v1/messages' and req.get_method() == 'POST', 'POST /v1/messages')
check(h.get('x-api-key') == FAKE and h.get('anthropic-version') == '2026-10-21' and h.get('content-type') == 'application/json',
      'headers: %r' % sorted(h))
check(FAKE not in req.full_url, 'the key is never in the URL')
check(body['model'] == 'claude-opus-5-5', 'the chosen model is kept: %s' % body['model'])
check(client(Fake()).model == 'auto' and client(Fake(), model='claude-sonnet-5-5').model == 'claude-sonnet-5-5',
      '6.7.1: no saved model -> auto; a saved one is kept')
check(body['system'][0]['type'] == 'text' and body['system'][0]['cache_control'] == {'type': 'ephemeral'}, 'cached system block')
check(body['output_config'] == {'effort': 'low'} and isinstance(body['max_tokens'], int), 'effort low + max_tokens')
check(not set(body) & {'temperature', 'top_p', 'top_k', 'thinking'}, 'no sampling / thinking params: %r' % sorted(body))
check(len(body['messages']) == 1 and body['messages'][0]['role'] == 'user', 'one user message, no assistant prefill')
check(client(Fake(), model='claude-haiku-5-5').model == 'claude-haiku-5-5' and client(Fake(), model='gpt-4').model == 'claude-opus-5-5',
      'only the three model ids (and auto) are used')

# ---- 2. reply parsing
check(C.parse_reply(ok('a', thinking=True)) == ('a', 'end_turn'), 'thinking blocks skipped')
check(C.parse_reply({'content': [{'type': 'text', 'text': 'a'}, {'type': 'text', 'text': 'b'}], 'stop_reason': 'end_turn'})[0] == 'ab',
      'text blocks joined')
try:
    C.parse_reply(ok('', stop='refusal'))
    check(False, 'refusal must raise')
except C.Refusal:
    pass
check(C.parse_numbered('1|a\n3|c\nnoise\n2| b / d', 3) == ['a', 'b\nd', 'c'], 'numbered lines parsed in place')

# ---- 3. translate: numbered batch, max_tokens split, missing lines retried once
f = Fake(numbered)
c = client(f)
out = c.translate(['Hello', 'Bye', 'Yes'], 'en', 'iw')
check(out == [u'תרגום 1', u'תרגום 2', u'תרגום 3'] and 'Target language: Hebrew' in f.reqs[0][1]['messages'][0]['content'],
      'batch translated: %r' % out)
check(f.reqs[0][1]['system'][0]['text'] == C.TRANSLATE_SYSTEM, 'fixed system text (cacheable)')
f = Fake(ok(u'1|x', stop='max_tokens'), numbered)
out = client(f).translate(['a', 'b', 'c', 'd'], 'en', 'iw')
check(len(f.reqs) == 2 and out[0] == 'x' and len(out) == 4 and all(out),
      '6.7.1 max_tokens: the partial line is kept, only the rest asked again (%d calls) %r' % (len(f.reqs), out))
check(f.reqs[1][1]['messages'][0]['content'].count('|') == 3, 'the second call holds only the 3 missing lines')
f = Fake(ok(u'1|א\n3|ג'), ok(u'1|ב'))
out = client(f).translate(['a', 'b', 'c'], 'en', 'iw')
check(out == [u'א', u'ב', u'ג'] and len(f.reqs) == 2 and f.reqs[1][1]['messages'][0]['content'].endswith('1|b'),
      'a missing line is asked once more on its own: %r' % out)

# ---- 4. errors
f = Fake((401, 'authentication_error', {}))
c = client(f)
try:
    c.translate(['a'])
    check(False, '401 must raise')
except C.BadKey as e:
    check(e.status == 401 and e.code == 'badkey' and FAKE not in str(e), '401 -> badkey, key scrubbed: %s' % e)
check(not c.enabled and C.key_bad(FAKE) == 'invalid key', 'the key is marked bad')
try:
    C.Claude(FAKE, urlopen=f).call('s', 'u')
except C.BadKey:
    pass
check(len(f.reqs) == 1, 'a refused key is never sent again')
for st, kind in ((402, 'billing_error'), (403, 'permission_error')):
    try:
        client(Fake((st, kind, {}))).call('s', 'u')
        check(False, '%d must raise' % st)
    except C.BadKey:
        pass
del slept[:]
f = Fake((429, 'rate_limit_error', {'retry-after': '2'}), ok('fine'))
check(client(f).call('s', 'u')[0] == 'fine' and slept == [2.0], '429 with a short retry-after: waited %r and retried' % slept)
del slept[:]
f = Fake((429, 'rate_limit_error', {'retry-after': '60'}))
try:
    client(f).call('s', 'u')
    check(False, 'long 429 must raise')
except C.RateLimited as e:
    check(e.retry_after == 60 and not slept and len(f.reqs) == 1, '429 with a long wait: no sleeping, the caller falls back')
del slept[:]
f = Fake((529, 'overloaded_error', {}), (500, 'api_error', {}), ok('back'))
check(client(f).call('s', 'u', timeout=60)[0] == 'back' and slept == [1, 3], '500 / 529 retried with back-off 1 s, 3 s: %r' % slept)
f = Fake((529, 'overloaded_error', {}), (529, 'overloaded_error', {}), (529, 'overloaded_error', {}))
try:
    client(f).call('s', 'u', timeout=60)
    check(False, 'still overloaded must raise')
except C.Overloaded:
    check(len(f.reqs) == 3, 'gives up after the back-off')
f = Fake((400, 'invalid_request_error', {}))
try:
    client(f).call('s', 'u')
    check(False, '400 must raise')
except C.BadRequest:
    check(len(f.reqs) == 1, '400 is not retried')

# ---- 5. real time: a slow first batch moves the next ones to Haiku
t = [0.0]
C.time.time, _real = (lambda: t[0]), C.time.time


def slow(body):
    t[0] += 7
    return numbered(body)


f = Fake(numbered, slow, numbered)
c = client(f, model='claude-opus-5-5')
c.translate(['a'])
c.translate(['b'])
c.translate(['c'])
C.time.time = _real
check([r[1]['model'] for r in f.reqs] == ['claude-haiku-5-5', 'claude-opus-5-5', 'claude-haiku-5-5'],
      'first batch Haiku (urgent), then the chosen Opus; a slow Opus batch -> Haiku for prefetch: %r' % [r[1]['model'] for r in f.reqs])

# ---- 6. mtrans: Claude first, the free engines when it fails
calls = []


def fake_google(lines, src, dst):
    calls.append(len(lines))
    return [u'גוגל ' + {'Hello': u'שלום', 'World': u'עולם'}.get(l, u'משהו') for l in lines]


M.ENGINES[:] = [('google', fake_google)]
cues = [{'start': 1, 'end': 2, 'text': 'Hello'}, {'start': 3, 'end': 4, 'text': 'World'}]
stats = {}
res = M.translate_cues(cues, 'en', stats, claude=client(Fake(numbered)))
check([r['he'] for r in res] == [u'תרגום 1', u'תרגום 2'] and stats.get('claude') == 2 and not calls, 'Claude engine first: %r' % stats)
stats = {}
res = M.translate_cues(cues, 'en', stats, claude=client(Fake(ok('', stop='refusal'))))
check([r['he'] for r in res] == [u'גוגל שלום', u'גוגל עולם'] and stats.get('google') == 2, 'refusal -> the free engine: %r' % stats)
stats = {}
M.translate(['x'], 'en', 'iw', stats, claude=client(Fake((401, 'authentication_error', {}))))
check(stats.get('google') == 1, 'bad key -> the free engine')
check(M.engines() == M.ENGINES and M.use_claude('') is None, 'no key: the free engines only')
C._BAD_KEYS.clear()
check(M.use_claude(FAKE) is not None and M.engines()[0][0] == 'claude', 'use_claude puts Claude first')
M.use_claude('')

# ---- 7. TeleScope: the same file, and Gemini <-> Claude fall-back
check(open(os.path.join(NLIB, 'claude.py'), 'rb').read() == open(os.path.join(TLIB, 'claude.py'), 'rb').read(),
      'nova and telescope claude.py are identical')
spec = importlib.util.spec_from_file_location('tlib', os.path.join(TLIB, '__init__.py'), submodule_search_locations=[TLIB])
tlib = importlib.util.module_from_spec(spec)
sys.modules['tlib'] = tlib
spec.loader.exec_module(tlib)
import importlib as _il
AP = _il.import_module('tlib.aipick')
check(AP.order('auto', True, True) == ['gemini', 'claude'] and AP.order('claude', True, True) == ['claude', 'gemini'],
      'provider order with both keys')
check(AP.order('auto', False, True) == ['claude'] and AP.order('gemini', False, True) == ['claude'] and AP.order('auto', False, False) == [],
      'only the providers with a key')
check(AP.ai_pick({}) is None, 'no key, no AI')
pick = AP.ai_pick({'gemini_key': 'fake-gemini', 'claude_key': FAKE, 'claude_model': 'claude-sonnet-5-5'})
check([n for n, _ in pick.providers] == ['gemini', 'claude'] and pick.providers[1][1].model == 'claude-sonnet-5-5', 'both providers built')


class FailGemini(object):
    enabled, model = True, 'g'

    def healthy(self):
        return True

    def generate(self, *a, **k):
        raise AP.GeminiError('HTTP 429')

    def test(self):
        raise AP.GeminiError('HTTP 429')


C._BAD_KEYS.clear()
cl = AP.ClaudeAI(FAKE, '', urlopen=Fake(ok('{"items": [{"title": "Heat", "year": 1995, "type": "movie"}]}'), ok('{}')),
                 sleep=slept.append)
pick = AP.AIPick([('gemini', FailGemini()), ('claude', cl)])
check(pick.smart_search('bank robbers') == [{'title': 'Heat', 'year': 1995, 'type': 'movie'}] and pick.used == 'claude',
      'Gemini fails -> Claude answers the same task')
res = pick.test()
check(res['gemini'][0] is False and res['claude'] == (True, 'auto'), 'test reports every provider: %r' % res)

print('t_claude: %s' % ('OK' if not bad else 'FAILED'))
for b in bad:
    print('  -', b)
sys.exit(1 if bad else 0)
