# -*- coding: utf-8 -*-
"""6.7.1: the PC subtitle server (C:\\Users\\benny\\kodi-build\\server\\nova_subs.py) on the shared AI pieces.
Imports the server by path (skipped when it is not on this PC), with the repo's airules / aierr / mtrans.
Fake keys and fake HTTP only - nothing is sent anywhere, the server is not started."""
import importlib.util, io, json, os, sys
from urllib.error import HTTPError

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
NLIB = os.path.join(HERE, '..', 'plugin.video.nova', 'resources', 'lib')
SRV = os.environ.get('NOVA_SUBS', r'C:\Users\benny\kodi-build\server\nova_subs.py')
if not os.path.exists(SRV):
    print('t_nova_subs_claude: SKIPPED (no server file)')
    sys.exit(0)
sys.path.insert(0, NLIB)
bad = []
KEY = 'sk-ant-test-' + 'q' * 30
GKEY = 'FAKE-gem-' + 'w' * 24


def check(c, what):
    if not c:
        bad.append(what)


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    m = importlib.util.module_from_spec(spec)
    sys.modules[name] = m
    spec.loader.exec_module(m)
    return m


for n in ('airules', 'aierr', 'mtrans'):
    load(n, os.path.join(NLIB, n + '.py'))
S = load('nova_subs_t', SRV)
S.log = lambda *a: None
check(S.airules is not None and S.aierr is not None, 'server uses the shared rules')


class Resp(object):
    def __init__(self, obj):
        self.raw = json.dumps(obj).encode('utf-8')

    def read(self):
        return self.raw

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


sent = []


def fake_urlopen(replies):
    def op(req, timeout=None):
        body = json.loads(req.data.decode('utf-8'))
        sent.append((body, timeout))
        r = replies.pop(0)
        if callable(r):
            r = r(body)
        if isinstance(r, tuple):
            st, msg = r
            raise HTTPError(req.full_url, st, 'x', {}, io.BytesIO(json.dumps({'error': {'message': msg}}).encode('utf-8')))
        return Resp(r)
    return op


def lines_of(body):
    return body['messages'][0]['content'].split('Lines:\n', 1)[1].split('\n')


def reply(text, stop='end_turn'):
    return {'content': [{'type': 'text', 'text': text}], 'stop_reason': stop}


ctx = {'title': 'Show Q', 'pairs': [['Hi', u'\u05d4\u05d9\u05d9']], 'live': True, 'urgent': True}
# a N| reply with one line missing -> exactly one retry of that line; the first chunk on Haiku; short timeout
S.urllib.request.urlopen = fake_urlopen([reply(u'1|\u05d0\n3|\u05d2'), reply(u'1|\u05d1')])
out = S.claude_translate(['a', 'b', 'c'], 'en', KEY, ctx, 'claude-opus-5-5')
check(out == [u'\u05d0', u'\u05d1', u'\u05d2'] and len(sent) == 2 and lines_of(sent[1][0]) == ['1|b'], 'one retry of the missing line: %r' % out)
check(sent[0][0]['model'] == 'claude-haiku-5-5' and sent[0][1] == 30, 'urgent live chunk: Haiku, 30 s')
check('Show Q' not in sent[0][0]['system'][0]['text'] and 'Show Q' in sent[0][0]['messages'][0]['content'], 'title in the user message only')
check(sent[0][0]['system'][0]['text'] == S.airules.RULES, 'the shared rules')
del sent[:]
ctx['urgent'] = False
S.urllib.request.urlopen = fake_urlopen([lambda b: reply('\n'.join(u'%s|\u05ea' % l.split('|')[0] for l in lines_of(b)))])
S.claude_translate(['x'], 'en', KEY, ctx, 'claude-opus-5-5')
check(sent[0][0]['model'] == 'claude-opus-5-5', 'an explicit model is kept after the first chunk')
del sent[:]
S.urllib.request.urlopen = fake_urlopen([(400, 'Your credit balance is too low to access the Anthropic API.')])
try:
    S.claude_translate(['x'], 'en', KEY, ctx, 'auto')
    check(False, 'billing must raise')
except S.ClaudeError as e:
    check('bad key' in str(e) and KEY not in str(e), 'billing 400 -> bad key: %s' % e)


# Gemini: 429 parks that model, the next one answers; thought parts skipped; N| parsed
class R(object):
    def __init__(self, st, obj):
        self.status_code, self._o, self.headers = st, obj, {}

    def json(self):
        return self._o


posts = []
replies = [R(429, {'error': {'message': 'q', 'details': [{'retryDelay': '40s'}]}}),
           R(200, {'candidates': [{'content': {'parts': [{'text': 'x', 'thought': True}, {'text': u'1|\u05e9'}]}, 'finishReason': 'STOP'}]})]


def fpost(url, headers=None, timeout=None, json=None):
    posts.append((url, headers, timeout, json))
    return replies.pop(0)


S.requests.post = fpost
S._GEMINI_PARK.clear()
S._GEMINI_DEAD.clear()
out = S.gemini_translate(['hello'], 'en', GKEY, ctx)
check(out == [u'\u05e9'] and len(posts) == 2, 'gemini 429 -> next model: %r' % out)
check(S._GEMINI_PARK.get(S.GEMINI_MODELS[0], 0) > 0 and all(GKEY not in p[0] for p in posts) and posts[0][2] == 30,
      'parked, key in the header only, 30 s live timeout')
check(posts[0][3]['systemInstruction']['parts'][0]['text'] == S.airules.RULES, 'gemini systemInstruction = shared rules')


# ---- 6.7.2: the shared translation cache (/cache) and the second translation worker
import tempfile as _tf
S.TCACHE_DIR = _tf.mkdtemp()
K = 'a' * 32 + '-iw-672.1'
check(S.tcache_get(K) is None, 'cache miss')
check(S.tcache_put(K, {'lines': [u'x', u'y']}) and S.tcache_get(K)['lines'] == [u'x', u'y'], 'cache put / get')
check(not S.tcache_put('../evil-iw-1', {'lines': ['x']}) and S.tcache_get('../evil-iw-1') is None, 'bad key refused')
check(not S.tcache_put(K, {'lines': [1]}), 'only strings')
check('ThreadPoolExecutor(2)' in open(SRV, encoding='utf-8').read(), 'two translation workers')

print('t_nova_subs_claude: %s' % ('OK' if not bad else 'FAILED'))
for b in bad:
    print('  -', b)
sys.exit(1 if bad else 0)
