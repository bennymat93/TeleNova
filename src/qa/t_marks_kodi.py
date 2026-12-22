# -*- coding: utf-8 -*-
"""11.15: Continue watching on Kodi (resources/lib/marks.py) - the twin of web/marks.js and of the sync's per-video
merge (web/websync.js marksMerge / marksCopy / mkAhead). Three parts:
  1. the rules of src/qa/web/t_marks.js, in Python (the lock for the next playback only, the stops, the 15-minute
     pause, the end credits, History -> the Drive outbox, caps);
  2. the same inputs through the web's own code (node) and through marks.py: identical results (random states, every
     pure function and the controller's event sequence);
  3. the Kodi wiring: the sync bridge (autosync.cycle puts / takes "web" bn_marks), the player (service.py events +
     the Mark button of the BN player), the home rail 685, the ladder's start place, ?a=continue, Drive, transfer.
Run: python src/qa/t_marks_kodi.py"""
import ast
import io
import json
import os
import random
import re
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.normpath(os.path.join(HERE, '..'))
NOVA = os.path.join(SRC, 'plugin.video.nova')
LIB = os.path.join(NOVA, 'resources', 'lib')
WEB = os.path.normpath(os.path.join(SRC, '..', 'web'))
sys.path.insert(0, LIB)
import marks as M  # noqa: E402

fails, n = [], [0]


def check(name, got, want):
    n[0] += 1
    if got != want:
        fails.append('%s: got %r want %r' % (name, got, want))


def ok(name, cond):
    check(name, bool(cond), True)


def rd(*p):
    return io.open(os.path.join(*p), encoding='utf-8').read()


# ---------------------------------------------------------------- 1. the rules (t_marks.js)
check('credits film', M.credits_at(7200, []), 6840)
check('credits episode', M.credits_at(1320, []), 1140)
check('credits short', M.credits_at(300, []), 240)
check('credits segment', M.credits_at(7200, [{'kind': 'credits', 'start': 6600, 'end': 7200}]), 6600)
check('credits first half', M.credits_at(7200, [{'kind': 'credits', 'start': 600}, {'kind': 'intro', 'start': 6000}]), 6840)
ok('ended = finished', M.finished(100, 0, [], True))
ok('inside credits', not M.finished(6000, 7200, [], False) and M.finished(6900, 7200, [], False))
ok('no duration', not M.finished(500, 0, [], False))


class Rig(object):
    def __init__(self):
        self.st, self.now, self.timers, self.tid = M.blank(), 1000000, [], 0
        self.c = M.Controller(_E(self))

    def read(self):
        return json.loads(json.dumps(self.st))

    def write(self, x):
        self.st = json.loads(json.dumps(x))

    def set_timer(self, fn, secs):
        self.tid += 1
        self.timers.append({'id': self.tid, 'at': self.now + secs * 1000, 'f': fn})
        return self.tid

    def cancel(self, tid):
        self.timers = [x for x in self.timers if x['id'] != tid]

    def tick(self, ms):
        self.now += ms
        due = [x for x in self.timers if x['at'] <= self.now]
        self.timers = [x for x in self.timers if x['at'] > self.now]
        for x in due:
            x['f']()



class _E(object):        # the env the controller sees (now() is a method)
    def __init__(self, r):
        self.r = r

    def read(self):
        return self.r.read()

    def write(self, x):
        self.r.write(x)

    def now(self):
        return self.r.now

    def set_timer(self, f, s):
        return self.r.set_timer(f, s)

    def cancel(self, t):
        self.r.cancel(t)


def rig():
    return Rig()


def info(**o):
    d = {'sid': 1, 'key': 'tv:1399:1:2', 'pos': 0, 'dur': 3600, 'ended': False, 'paused': False, 'started': True, 'segs': [],
         'title': 'Show', 'sub': 'S01E02', 'poster': 'https://x/p.jpg',
         'history': {'key': 'tv:1399:1:2', 'label': 'Show · 1x02', 'thumb': 'https://x/p.jpg'},
         'meta': {'type': 'tv', 'id': '1399', 'season': 1, 'episode': 2, 'title': 'Show', 'release': 'Show.S01E02.1080p',
                  'show': {'big': 'object'}}}
    d.update(o)
    return d


K = 'tv:1399:1:2'
R = rig()
R.c.event('close', info(pos=600))
check('unmarked not tracked', list(R.st['items']), [])
check('nothing to start at', R.c.event('start', info()), None)
check('mark time', R.c.event('mark', info(pos=754.4)), {'t': 754, 'credits': False})
it = R.st['items'][K]
check('item', [it['lock'], it['title'], it['sub'], it['meta']['season'], it['meta'].get('show')], [754, 'Show', 'S01E02', 1, None])
check('history mark', [[x['t'], x['why']] for x in R.st['hist'][K]['stops']], [[754, 'mark']])
R.c.event('close', info(pos=755))
check('same place one stop', len(R.st['hist'][K]['stops']), 1)
check('start at lock', R.c.event('start', info(sid=2)), {'t': 755, 'd': 3600})
R.c.event('playing', info(sid=2, pos=755))
check('lock consumed', R.st['items'][K]['lock'], None)
check('third playback', R.c.event('start', info(sid=3)), None)
R.c.event('pause', info(sid=2, pos=1000, paused=True))
R.tick(14 * 60 * 1000)
R.c.event('play', info(sid=2, pos=1000))
R.tick(5 * 60 * 1000)
check('short pause', len(R.st['hist'][K]['stops']), 1)
cur = info(sid=2, pos=1200, paused=True)
R.c.event('pause', cur, lambda: cur)
R.tick(15 * 60 * 1000 - 1)
check('not before 15:00', len(R.st['hist'][K]['stops']), 1)
R.tick(1)
check('15 min stop', [[x['t'], x['why']] for x in R.st['hist'][K]['stops']], [[754, 'mark'], [1200, 'pause']])
check('lock moved', R.st['items'][K]['lock'], 1200)
check('timer once', len(R.timers), 0)
R.c.event('playing', info(sid=2, pos=1200))
check('same playback keeps lock', R.st['items'][K]['lock'], 1200)
R.c.event('close', info(sid=4, pos=0, started=False))
check('never started', R.st['items'][K]['lock'], 1200)
R.c.event('close', info(sid=2, pos=2500))
check('close stop', [R.st['items'][K]['lock'], len(R.st['hist'][K]['stops'])], [2500, 3])
R.c.event('close', info(sid=5, pos=3500))
ok('credits: out', K not in R.st['items'])
h = R.st['out'][K]
ok('outbox', K not in R.st['hist'] and h['done'] > 0 and h['stops'][-1]['why'] == 'end' and len(h['stops']) == 4)
check('mark gone', R.c.event('start', info(sid=6)), None)
R = rig()
R.c.event('mark', info(pos=100))
R.c.event('pause', info(pos=3599, paused=True), lambda: info(pos=3599, paused=True, ended=True))
R.c.event('ended', info(pos=3600, ended=True))
ok('ended: out, no timer', K not in R.st['items'] and not R.timers)
R.c.event('mark', info(pos=100))
R.c.event('pause', info(sid=1, pos=200, paused=True), lambda: info(sid=9, pos=200, paused=True))
R.tick(15 * 60 * 1000)
check('pause belongs to its playback', len([x for x in R.st['hist'][K]['stops'] if x['why'] == 'pause']), 0)
pend = M.pend_of(K, 321, 3600, R.now)
check('history row', R.c.event('start', info(sid=11), pend=pend), {'t': 321, 'd': 3600})
R.tick(11 * 60 * 1000)
check('history row 10 min', R.c.event('start', info(sid=13), pend=pend) == {'t': 321, 'd': 3600}, False)
check('mark in credits', R.c.event('mark', info(pos=3500)), {'t': 3500, 'credits': True})
s2 = M.remove(R.read(), K)
ok('remove keeps history', K not in s2['items'] and K in s2['hist'])
# 11.14.0: a newer resume point wins over the lock
R = rig()
R.c.event('mark', info(pos=500))
check('older resume: lock', R.c.event('start', info(sid=2, resume={'t': 900, 'd': 3600, 'at': R.now - 1})), {'t': 500, 'd': 3600})
check('newer resume wins', R.c.event('start', info(sid=2, resume={'t': 900, 'd': 3600, 'at': R.now + 1})), None)
check('place_of newer', M.place_of(R.st['items'][K], {'t': 900, 'd': 3600, 'at': R.now + 1}), {'t': 900, 'd': 3600})
check('place_of lock', M.place_of(R.st['items'][K], None), {'t': 500, 'd': 3600})
check('resume_ok', [M.resume_ok({'t': 20}), M.resume_ok({'t': 3500, 'd': 3600}), bool(M.resume_ok({'t': 40, 'd': 3600}))], [None, None, True])
# caps
st = M.blank()
for i in range(205):
    st = M.add_stop(st, info(key='movie:%d' % i, pos=100), 'mark', 1000 + i)
check('205 kept', len(st['hist']), 205)
for i in range(100):
    st = M.finish(st, 'movie:%d' % i, 3000 + i)
check('tombstones', len(st['gone']), 100)
check('outbox', [len(st['hist']), len(st['out'])], [105, 100])
for i in range(204):
    st = M.add_stop(st, info(key='movie:204', pos=200 + i * 10), 'close', 5000 + i)
check('50 stops', len(st['hist']['movie:204']['stops']), 50)
check('norm broken', M.norm(None), M.blank())
check('norm shapes', M.norm({'items': [], 'hist': 'x'}), M.blank())
st = M.archived(st, [{'key': 'movie:3', 'done': 3003}])
ok('archived', 'movie:3' not in st['out'] and st['sent']['movie:3'] == 3003)
check('clock', [M.clock(754), M.clock(3725), M.clock(0)], ['12:34', '1:02:05', '0:00'])
check('reopen tv', M.reopen_args({'key': 'tv:1399:1:2', 'meta': {'title': 'Show'}}),
      {'m': 'episode', 'id': '1399', 's': '1', 'e': '2', 'q': 'Show'})
check('reopen movie', M.reopen_args({'key': 'movie:603', 'meta': {'title': 'The Matrix', 'year': 1999}}),
      {'m': 'movie', 'id': '603', 'q': 'The Matrix 1999'})
check('reopen other', M.reopen_args({'key': 'movie:Some file'}), None)
# texts: the web's own words (marks.js / app.js)
mjs = rd(WEB, 'marks.js')
for k, row in M.TEXTS.items():
    if k in ('m_continue', 'home_marked'):
        continue
    for lang, txt in zip(('he', 'en', 'ru'), row):
        blk = mjs[mjs.index('    %s: {mk_btn' % lang):]
        blk = blk[:blk.index('},')]
        m = re.search(r"\b%s: '((?:[^'\\]|\\.)*)'" % k, blk)
        ok('text %s.%s as the web' % (lang, k), m and m.group(1).replace("\\'", "'") == txt)
ajs = rd(WEB, 'app.js')
for lang, txt in zip(('he', 'en', 'ru'), M.TEXTS['home_marked']):
    ok('home_marked %s' % lang, ("home_marked: '%s'" % txt) in ajs)

# ---------------------------------------------------------------- 2. the web's own code, the same inputs
NODE = shutil.which('node')
JS = r"""
const path = require('path'), WEB = process.argv[1];
const M = require(path.join(WEB, 'marks.js')), SD = require(path.join(WEB, 'syncdoc.js')), WS = require(path.join(WEB, 'websync.js')).make(SD);
let s = ''; process.stdin.on('data', (d) => { s += d; }).on('end', () => {
  const cases = JSON.parse(s), out = [];
  for (const c of cases) {
    const a = c.a;
    let r;
    try {
      switch (c.fn) {
        case 'merge': r = WS.marksMerge(a[0], a[1], a[2] ? new Set(a[2]) : null, a[3]); break;
        case 'copy': r = WS.marksCopy(a[0], a[1]); if (r === undefined) r = null; break;
        case 'ahead': r = WS.mkAhead(a[0], a[1]); break;
        case 'add': r = M.addStop(M.norm(a[0]), a[1], a[2], a[3]); break;
        case 'finish': r = M.finish(M.norm(a[0]), a[1], a[2]); break;
        case 'remove': r = M.remove(M.norm(a[0]), a[1], a[2]); break;
        case 'archived': r = M.archived(M.norm(a[0]), a[1]); break;
        case 'outbox': r = M.outbox(M.norm(a[0])); break;
        case 'credits': r = M.creditsAt(a[0], a[1]); break;
        case 'items': r = M.items(M.norm(a[0])).map((x) => x.key); break;
        case 'past': r = M.past(M.norm(a[0])).map((x) => x.key); break;
        case 'events': {
          let st = M.blank(), now = a[0], timers = [], tid = 0;
          const env = {read: () => JSON.parse(JSON.stringify(st)), write: (x) => { st = JSON.parse(JSON.stringify(x)); }, now: () => now,
            setTimeout: (f, ms) => { tid++; timers.push({id: tid, at: now + ms, f}); return tid; }, clearTimeout: (id) => { timers = timers.filter((x) => x.id !== id); }};
          const ctl = M.make(env), res = [];
          for (const [ev, inf, adv, liveInf] of a[1]) {
            if (adv) { now += adv; const due = timers.filter((x) => x.at <= now); timers = timers.filter((x) => x.at > now); due.forEach((x) => x.f()); }
            if (ev) res.push(ctl.event(ev, inf, liveInf ? () => liveInf : undefined));
          }
          r = {st, res};
          break;
        }
        default: r = 'unknown';
      }
    } catch (e) { r = 'ERR ' + e.message; }
    out.push(r === undefined ? null : r);
  }
  process.stdout.write(JSON.stringify(out));
});
"""


def py_case(c):
    a = c['a']
    f = c['fn']
    if f == 'merge':
        return M.merge(a[0], a[1], set(a[2]) if a[2] else None, a[3])
    if f == 'copy':
        return M.copy_of(a[0], a[1])
    if f == 'ahead':
        return M.ahead(a[0], a[1])
    if f == 'add':
        return M.add_stop(M.norm(a[0]), a[1], a[2], a[3])
    if f == 'finish':
        return M.finish(M.norm(a[0]), a[1], a[2])
    if f == 'remove':
        return M.remove(M.norm(a[0]), a[1], a[2])
    if f == 'archived':
        return M.archived(M.norm(a[0]), a[1])
    if f == 'outbox':
        return M.outbox(M.norm(a[0]))
    if f == 'credits':
        return M.credits_at(a[0], a[1])
    if f == 'items':
        return [x['key'] for x in M.items(M.norm(a[0]))]
    if f == 'past':
        return [x['key'] for x in M.past(M.norm(a[0]))]
    if f == 'events':
        r = rig()
        r.now = a[0]
        res = []
        for ev, inf, adv, live in a[1]:
            if adv:
                r.tick(adv)
            if ev:
                res.append(r.c.event(ev, inf, (lambda x=live: x) if live else None))
        return {'st': r.st, 'res': res}
    return 'unknown'


def rnd_state(rng, keys, t0):
    st = M.blank()
    for k in keys:
        for j in range(rng.randint(0, 4)):
            inf = info(key=k, pos=rng.choice([0, 5, 31, 754.4, 1200, 2999.5, 3500]), dur=rng.choice([0, 1320, 3600, 7200]),
                       title=k.upper(), sub=rng.choice(['', 'S01E02', '2019']))
            st = M.add_stop(st, inf, rng.choice(['mark', 'close', 'pause', 'odd']), t0 + rng.randint(0, 5000))
        r = rng.random()
        if r < 0.2:
            st = M.finish(st, k, t0 + rng.randint(0, 6000))
        elif r < 0.35:
            st = M.remove(st, k, t0 + rng.randint(0, 6000))
        elif r < 0.45 and k in st['items']:
            st['items'][k]['lock'] = None
            st['items'][k]['ch'] = t0 + rng.randint(0, 7000)
    if rng.random() < 0.3 and st['out']:
        k = rng.choice(sorted(st['out']))
        st = M.archived(st, [{'key': k, 'done': st['out'][k]['done']}])
    return st


cases = []
rng = random.Random(1115)
for i in range(400):
    keys = rng.sample(['movie:%d' % j for j in range(8)] + ['tv:1:1:%d' % j for j in range(6)], rng.randint(1, 9))
    x, y = rnd_state(rng, keys, 1000000), rnd_state(rng, rng.sample(keys, max(1, len(keys) // 2)) + ['movie:99'], 1002000)
    ux, uy = {'v': 1, 'u': {'u1': x, 'u2': rnd_state(rng, keys[:2], 1000000)}}, {'v': 1, 'u': {'u1': y, 'u3': rnd_state(rng, keys[:1], 999000)}}
    cases.append({'fn': 'merge', 'a': [ux, uy, ['u2'] if i % 7 == 0 else None, 1003000 + rng.choice([0, 200 * 86400000])]})
    cases.append({'fn': 'ahead', 'a': [ux, uy]})
    cases.append({'fn': 'ahead', 'a': [M.merge(ux, uy, None, 1003000), uy]})
    cases.append({'fn': 'copy', 'a': [ux, rng.choice([300, 1500, 4000, 60000])]})
    cases.append({'fn': 'outbox', 'a': [x]})
    cases.append({'fn': 'items', 'a': [x]})
    cases.append({'fn': 'past', 'a': [x]})
    k = rng.choice(keys)
    cases.append({'fn': 'add', 'a': [x, info(key=k, pos=rng.choice([0, 1, 2.5, 754.4, -3, 'x']), dur=rng.choice([0, 3600, 1320.6])),
                                     rng.choice(['mark', 'close', 'pause', 'zzz']), 1004000]})
    cases.append({'fn': 'finish', 'a': [x, k, 1004500]})
    cases.append({'fn': 'remove', 'a': [x, k, 1004600]})
    cases.append({'fn': 'archived', 'a': [x, [{'key': kk, 'done': (x['out'].get(kk) or {}).get('done', 0) + rng.choice([-1, 0, 1])} for kk in keys]]})
    cases.append({'fn': 'credits', 'a': [rng.choice([0, 300, 1320, 7200]), [{'kind': rng.choice(['credits', 'intro']), 'start': rng.choice([100, 700, 1200, 6600, 8000])}]]})
    evs = []
    sid = 1
    for _ in range(rng.randint(3, 14)):
        ev = rng.choice(['start', 'playing', 'play', 'pause', 'ended', 'close', 'mark', 'mark', 'close'])
        if rng.random() < 0.2:
            sid += 1
        inf = info(key=k, sid=sid, pos=rng.choice([0, 100, 754.4, 1200, 3500, 3599]), paused=ev == 'pause',
                   started=rng.random() > 0.1, ended=ev == 'ended')
        live = info(key=k, sid=sid if rng.random() > 0.2 else sid + 9, pos=1300, paused=rng.random() > 0.2) if ev == 'pause' else None
        evs.append([ev, inf, rng.choice([0, 0, 60000, 15 * 60 * 1000, 16 * 60 * 1000]), live])
    cases.append({'fn': 'events', 'a': [1005000, evs]})
# a big copy (the cap steps)
big = M.blank()
for i in range(300):
    big = M.add_stop(big, info(key='movie:%d' % i, pos=100 + i, title='T' * 60), 'mark', 2000000 + i)
    if i % 3 == 0:
        big = M.finish(big, 'movie:%d' % i, 2001000 + i)
cases.append({'fn': 'copy', 'a': [{'v': 1, 'u': {'u1': big}}, None]})
cases.append({'fn': 'copy', 'a': [{'v': 1, 'u': {'u1': big}}, 5000]})


def canon(v):
    return json.dumps(v, sort_keys=True, ensure_ascii=False, separators=(',', ':'))


def floats_eq(a, b):
    """JSON from node has no 5.0 / 5 difference; compare after normalising whole floats"""
    def nrm(v):
        if isinstance(v, float) and v == int(v):
            return int(v)
        if isinstance(v, dict):
            return dict((k, nrm(x)) for k, x in v.items())
        if isinstance(v, list):
            return [nrm(x) for x in v]
        return v
    return canon(nrm(a)) == canon(nrm(b))


if NODE:
    p = subprocess.run([NODE, '-e', JS, WEB], input=json.dumps(cases).encode('utf-8'), stdout=subprocess.PIPE,
                       stderr=subprocess.PIPE, timeout=300)
    if p.returncode:
        fails.append('node: %s' % p.stderr.decode('utf-8', 'replace')[-500:])
        web = []
    else:
        web = json.loads(p.stdout.decode('utf-8'))
    for i, (c, w) in enumerate(zip(cases, web)):
        mine = py_case(json.loads(json.dumps(c)))
        n[0] += 1
        if not floats_eq(mine, w):
            fails.append('web parity %d %s: python %s / web %s' % (i, c['fn'], canon(mine)[:300], canon(w)[:300]))
            if len(fails) > 12:
                break
    ok('every case compared', len(web) == len(cases))
else:
    print('SKIP: node not found - the web parity part did not run')

# ---------------------------------------------------------------- 3. the Kodi wiring
import importlib  # noqa: E402
sys.path.insert(0, NOVA)
A = importlib.import_module('resources.lib.autosync')
M2 = importlib.import_module('resources.lib.marks')

for f in ('marks.py', 'markkodi.py', 'autosync.py', 'transfer.py', 'bnwin_home.py', 'bnwin_ladder.py', 'gdrive_ui.py'):
    ast.parse(rd(LIB, f), feature_version=(3, 8))
for f in ('service.py', 'default.py'):
    ast.parse(rd(NOVA, f), feature_version=(3, 8))
ok('marks.py has no Kodi import', not re.search(r'^\s*import xbmc|^\s*from xbmc', rd(LIB, 'marks.py'), re.M))


class Host(object):
    """autosync's fake device with marks (t_autosync.py style)"""

    def __init__(self, marks):
        self.meta, self.doc, self.mk, self.ver = {}, None, marks, 0

    def load_meta(self):
        return json.loads(json.dumps(self.meta))

    def save_meta(self, m):
        self.meta = json.loads(json.dumps(m))

    def cloud_mark(self):
        return 'd:%d' % self.ver if self.doc is not None else ''

    def users(self):
        return [{'id': 'u1', 'name': '', 'created': 1, 'renamed': 0, 'deleted': 0}]

    def set_users(self, lst):
        return False

    def user_data(self, uid):
        return {'history': [], 'favourites': [], 'removed': [], 'searches': [], 'marks': {}}

    def put_user_data(self, uid, d):
        return False

    def settings(self, aid):
        return {'tmdb_key': 'x'} if aid == 'plugin.video.nova' else None

    def set_setting(self, aid, k, v):
        return True

    def file(self, name):
        return None

    def put_file(self, name, obj):
        pass

    def marks_get(self):
        return json.loads(json.dumps(self.mk))

    def marks_merge(self, inc, deleted, now_ms):
        new = M.merge(self.mk, inc, deleted, now_ms)
        if canon(new) == canon(self.mk):
            return False
        self.mk = new
        return True


class Cloud(object):
    def __init__(self):
        self.doc, self.ver = None, 0


def bind(h, cloud):
    h.cloud_mark = lambda: ('d:%d' % cloud.ver) if cloud.doc is not None else ''
    h.cloud_get = lambda: json.loads(json.dumps(cloud.doc))

    def put(d):
        cloud.doc, cloud.ver = json.loads(json.dumps(d)), cloud.ver + 1
        return 'd:%d:%d' % (cloud.ver, 1700000000)
    h.cloud_put = put
    return h


cloud = Cloud()
mk1 = {'v': 1, 'u': {'u1': M.add_stop(M.blank(), info(key='movie:603', pos=754, title='Matrix'), 'mark', 1700000000000)}}
k1 = bind(Host(mk1), cloud)
o = A.cycle(k1, now=1700000100)
web_pair = ((cloud.doc or {}).get('settings') or {}).get('web', {}).get('bn_marks')
ok('kodi founds the doc with its marks in "web"', o.get('pushed') and isinstance(web_pair, list) and 'movie:603' in web_pair[0]['u']['u1']['items'])
# a browser removes it (tombstone) and adds another video, stamped later
wv = json.loads(json.dumps(web_pair[0]))
wv['u']['u1'] = M.remove(M.norm(wv['u']['u1']), 'movie:603', 1700000200000)
wv['u']['u1'] = M.add_stop(wv['u']['u1'], info(key='tv:1399:1:2', pos=300, title='Show'), 'mark', 1700000200000)
cloud.doc['settings']['web']['bn_marks'] = [wv, 1700000200]
cloud.ver += 1
o = A.cycle(k1, now=1700000300)
ok('the browser\'s removal and new mark reach Kodi', 'movie:603' not in k1.mk['u']['u1']['items'] and 'tv:1399:1:2' in k1.mk['u']['u1']['items'])
ok('Kodi has nothing newer: the account\'s value stays', cloud.doc['settings']['web']['bn_marks'][1] == 1700000200)
# Kodi marks a stop: it goes up, stamped after the account's
st = M.add_stop(M.norm(k1.mk['u']['u1']), info(key='tv:1399:1:2', pos=900, title='Show'), 'close', 1700000400000)
k1.mk = M.put_user(k1.mk, 'u1', st)
o = A.cycle(k1, now=1700000400)
pair = cloud.doc['settings']['web']['bn_marks']
ok('a Kodi stop goes up', o.get('pushed') and pair[1] > 1700000200 and pair[0]['u']['u1']['items']['tv:1399:1:2']['lock'] == 900)
# a second Kodi joins: takes the marks
k2 = bind(Host({'v': 1, 'u': {}}), cloud)
A.cycle(k2, now=1700000500)
ok('a second device takes them', k2.mk['u']['u1']['items'].get('tv:1399:1:2', {}).get('lock') == 900)
o = A.cycle(k2, now=1700000600)
ok('and sends nothing back (no ping-pong)', not o.get('pushed'))
o = A.cycle(k1, now=1700000700)
ok('the first device rests too', not o.get('pushed'))
# a device without marks support (an older fake host) leaves the web section untouched
class OldHost(Host):
    marks_get = None
    marks_merge = None


old2 = bind(OldHost({'v': 1, 'u': {}}), cloud)
old2.marks_get = None
o = A.cycle(old2, now=1700000800)
ok('a host without marks passes them through', cloud.doc['settings']['web']['bn_marks'][1] == pair[1])
ok('lists switched off: no marks', "mk_on = cats['lists'] and callable(getattr(host, 'marks_get', None))" in rd(LIB, 'autosync.py'))

svc, osd = rd(NOVA, 'service.py'), rd(NOVA, 'resources', 'skin', 'Includes_VideoOsdBN.xml')
for ev in ('close', 'ended', 'pause', 'play', 'playing', 'mark'):
    ok('service tells marks: %s' % ev, ("self.mk_event('%s'" % ev) in svc)
ok('stopped / ended are two callbacks now', 'def onPlayBackEnded(self):' in svc and 'onPlayBackEnded = onPlayBackStopped' not in svc)
ok('close told before finish()', svc.index("self.mk_event('close')") < svc.index('self.finish()', svc.index("self.mk_event('close')")))
ok('Mark button notifies the service', 'NotifyAll(plugin.video.nova,mark_now)' in osd and "method.endswith('mark_now')" in svc)
ok('Mark button only for a video with a place', 'Window(Home).Property(BN.MarkOk)' in osd and 'MARK_OK' in svc)
ok('the BN skin carries the same OSD', rd(SRC, 'skin.bnstream', 'xml', 'Includes_VideoOsdBN.xml') == osd)
ok('Mark: he / en / ru', all(x in osd for x in (u'>סימון<', '>Mark<', u'>Отметка<')))
ok('bookmark icon shipped', os.path.exists(os.path.join(NOVA, 'resources', 'skin', 'icons', 'bookmark_fo.png')))
ids = re.findall(r'value="(\d+)"/><param name="x"', osd)
ok('OSD ids unique', len(ids) == len(set(ids)))
home, lad = rd(LIB, 'bnwin_home.py'), rd(LIB, 'bnwin_ladder.py')
ok('home: rail 685 first', 'RAIL_IDS = (MARKED, 690' in home and 'MARKED = 685' in home)
ok('home: Continue opens ?a=continue', "('m_continue', N + '?a=continue')" in home)
ok('ladder: the start place of marks', 'markkodi.start_place(key, hist)' in lad)
out = os.path.join(NOVA, 'resources', 'skins', 'Default', '1080i')
for f in sorted(os.listdir(out)):
    if f.startswith('bn_home'):
        x = rd(out, f)
        ok('%s has rail 685' % f, 'id="685"' in x and 'Window.Property(rail685)' in x and 'ListItem.Property(pct)' in x)
dft = rd(NOVA, 'default.py')
ok('routes', "'continue': lambda" in dft and "'continue_do'" in dft and "'continue_do'}" in dft)
ok('drive archive from the Drive sync', 'markkodi.archive(d' in rd(LIB, 'gdrive_ui.py'))
ok('transfer merges a browser\'s bn_marks', "get('bn_marks')" in rd(LIB, 'transfer.py'))

# markkodi.py with Kodi stand-ins: the start place of the link list, a History row's play-from, the Drive archive
import tempfile  # noqa: E402
import types  # noqa: E402
TMP = tempfile.mkdtemp(prefix='tn_marks_')
for name in ('xbmc', 'xbmcaddon', 'xbmcgui', 'xbmcplugin', 'xbmcvfs'):
    sys.modules.setdefault(name, types.ModuleType(name))
_x = sys.modules['xbmc']
_x.LOGINFO, _x.LOGWARNING, _x.LOGERROR, _x.LOGDEBUG, _x.ISO_639_1 = 1, 2, 3, 0, 0
_x.log = lambda *a, **k: None
_x.getLanguage = lambda *a, **k: 'he'
_x.getInfoLabel = lambda *a: ''
_x.getCondVisibility = lambda *a: False
_x.executebuiltin = lambda *a: RAN.append(a[0])
_x.Monitor = type('Monitor', (), {'abortRequested': lambda s: False, 'waitForAbort': lambda s, t=0: False})
RAN, PROPS = [], {}
sys.modules['xbmcgui'].Window = type('W', (), {'__init__': lambda s, i=0: None, 'setProperty': lambda s, k, v: PROPS.__setitem__(k, v),
                                             'getProperty': lambda s, k: PROPS.get(k, ''), 'clearProperty': lambda s, k: PROPS.pop(k, None)})
sys.modules['xbmcaddon'].Addon = lambda *a: types.SimpleNamespace(
    getAddonInfo=lambda k: {'profile': TMP, 'path': NOVA}.get(k, ''), getSetting=lambda k: '', setSetting=lambda k, v: None)
sys.modules['xbmcvfs'].translatePath = lambda p: TMP + '/' if p.startswith('special://temp') else p
try:
    KK = importlib.import_module('resources.lib.markkodi')
    MM = importlib.import_module('resources.lib.marks')
    import time as _time
    now = int(_time.time() * 1000)
    st = MM.add_stop(MM.blank(), info(key='movie:1', pos=600, title='A'), 'mark', now - 5000)
    st = MM.add_stop(st, info(key='movie:2', pos=100, title='B'), 'mark', now - 5000)
    st = MM.finish(st, 'movie:2', now - 4000)
    with open(os.path.join(TMP, 'bn_marks.json'), 'w') as f:
        json.dump({'v': 1, 'u': {'u1': st}}, f)
    hist = [{'key': 'movie:1', 'ts': (now - 9000) / 1000.0, 'progress': {'t': 900, 'd': 3600}}]
    check('start: the lock (older resume point)', KK.start_place('movie:1', hist), 600)
    hist[0]['ts'] = (now + 9000) / 1000.0
    check('start: a newer resume point wins', KK.start_place('movie:1', hist), 900)
    check('start: no mark, the resume point', KK.start_place('movie:9', [{'key': 'movie:9', 'ts': 1, 'progress': {'t': 400, 'd': 3600}}]), 400)
    KK.pend_set('movie:1', 321, 3600)
    check('start: a History row', KK.start_place('movie:1', hist), 321)
    KK.pend_clear('movie:1')
    KK.open_rec({'key': 'tv:1399:1:2', 'meta': {'title': 'Show'}}, 77)
    ok('reopen: the BN link list of the episode', RAN and 'a=bn' in RAN[-1] and 'w=ladder' in RAN[-1] and 's=1' in RAN[-1] and 'e=2' in RAN[-1])
    check('reopen: the play-from waits', (KK.pend_get() or {}).get('t'), 77)

    class Drive(object):
        files = {}

        def list(self, folder, name=None):
            return [{'id': 'f1'}] if 'f1' in self.files else []

        def download(self, fid, local):
            with open(local, 'w') as f:
                f.write(self.files[fid])

        def upload(self, local, folder, name, mime, replace=False):
            with open(local) as f:
                self.files['f1'] = f.read()
            self.up = (folder, name)
    d = Drive()
    d.files['f1'] = json.dumps({'v': 1, 'entries': [{'key': 'movie:7', 'last': 5, 'done': 5}]})
    check('drive: the finished viewing is archived', KK.archive(d, lambda u: 'dir_' + u), 1)
    doc = json.loads(d.files['f1'])
    check('drive: the user\'s continue-history.json, merged with what was there', (d.up, sorted(e['key'] for e in doc['entries'])),
          (('dir_u1', 'continue-history.json'), ['movie:2', 'movie:7']))
    with open(os.path.join(TMP, 'bn_marks.json')) as f:
        left = json.load(f)['u']['u1']
    ok('drive: out of the outbox, remembered in sent', left['out'] == {} and left['sent'].get('movie:2'))
    check('drive: nothing more to send', KK.archive(d, lambda u: 'dir_' + u), 0)
finally:
    shutil.rmtree(TMP, ignore_errors=True)

if fails:
    print('\n'.join(fails[:20]))
    print('t_marks_kodi: %d checks, %d failed' % (n[0], len(fails)))
    sys.exit(1)
print('t_marks_kodi OK (%d checks)' % n[0])
