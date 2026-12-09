# -*- coding: utf-8 -*-
"""python src/qa/t_mysources.py - V7.1 My sources (Kodi nova) pure core with mocks only, no Kodi, no network.
Shares the detection cases and the counting-model vectors with web (src/qa/web/mysources/*.json) and, when Node is present,
compares migration ids / sanitize output with web/mysources.js byte for byte."""
import io
import json
import os
import shutil
import subprocess
import sys
import threading
import time

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, os.path.join(ROOT, 'src', 'plugin.video.nova', 'resources', 'lib'))
import mysources as M  # noqa: E402

FIX = os.path.join(HERE, 'web', 'mysources')
n = [0]


def ok(name):
    n[0] += 1
    print('ok %d %s' % (n[0], name))


# detection: same cases as web
for inp, want in json.load(open(os.path.join(FIX, 'detect_cases.json'), encoding='utf-8')):
    got = M.detect_input(inp).get('type')
    assert got == want, '%r -> %r (want %r)' % (inp, got, want)
x = M.detect_input('https://iptv.example.test/get.php?username=FAKEUSER&password=FAKEPASS')
assert x['url'] == 'https://iptv.example.test' and x['pass'] == 'FAKEPASS'
assert 'FAKEPASS' not in json.dumps(M.make_entry(x))
assert M.strip_secrets('https://u:p@h.test/a?token=SECRET&x=1') == 'https://h.test/a?x=1'
assert 'SECRET' not in M.redact('https://u:p@h.test/get.php?username=FAKE&password=SECRET')
ok('detection (shared cases) + secrets stripped')

# the counting model: the same answers as web/srcstat.js (vectors written by t_srcstat.js --write)
V = json.load(open(os.path.join(FIX, 'srcstat_vectors.json'), encoding='utf-8'))
S, X = M.srcstat, M.srcscan
for a, want, est in V['cells']:
    c = S.cell(*a)
    assert c == want and S.valid(c) and S.estimate(c) == est, (a, c, S.estimate(c))
many = [{'i': i, 'kind': 'live' if i < 900 else 'movie' if i < 990 else 'series', 'group': 'g%d' % (i % 7)} for i in range(1000)]
for (size, num, seed), want in V['pick']:
    assert [x['i'] for x in S.pick(many[-size:], num, seed)] == want, (size, num, seed)
for a, want in V['names']:
    assert S.title_key(a) == want, (a, S.title_key(a), want)
for a, want in V['grade']:
    assert S.grade(a, True) == (want and (want['state'], want['why'])), (a, S.grade(a, True))
for a, want in V['verdict']:
    assert S.verdict(a) == want, a
for st, sc, views in V['stats']:
    assert not sc or S.score(st) == sc, (st, S.score(st), sc)
    for lang, want in zip(('he', 'en', 'ru'), views):
        assert S.view(st, lang) == want, (lang, S.view(st, lang), want)
assert S.overall([{'on': True, 'name': 's%d' % i, 'check': x[0]} for i, x in enumerate(V['stats'])]) == V['overall']
ok('counting model, score, words and totals = web (shared vectors)')

# parse
rows = M.parse_m3u('#EXTM3U\n#EXTINF:-1 group-title="News",Ch 1\nhttps://a.test/1.m3u8\n#EXTINF:-1 tvg-type="movie",Film\nhttps://a.test/movie/1.mkv\n'
                   '#EXTINF:-1,Show S01E02\nhttps://a.test/series/2.mkv\n#EXTINF:-1 group-title="Radio",FM\nhttps://a.test/fm.mp3\n')
assert [r['kind'] for r in rows] == ['live', 'movie', 'series', 'radio'], rows
its, subs = M.parse_dir('<a href="../">..</a><a href="Movie.2020.1080p.mkv">Movie.2020.1080p.mkv</a><a href="sub/">sub/</a>', 'https://d.test/m/')
assert len(its) == 1 and subs == ['https://d.test/m/sub/']
ok('parsers')

# a list: 100 of 250 tested, timeouts asked twice, <= 6 at once, exact totals
items = [{'name': 'Ch %d' % i, 'url': 'https://a.test/%d' % i, 'kind': 'live' if i % 2 else 'movie', 'group': 'G%d' % (i % 5)} for i in range(250)]
lock = threading.Lock()
seen, busy = {}, [0, 0]


def probe(url):
    with lock:
        seen[url] = seen.get(url, 0) + 1
        busy[0] += 1
        busy[1] = max(busy)
        i = int(url.split('/')[-1])
    time.sleep(0.001)
    with lock:
        busy[0] -= 1
    return {'status': 404} if i % 5 == 0 else {'timeout': True} if i % 5 == 1 and seen[url] == 1 else {'status': 206}


src = {'id': 'l', 'type': 'list', 'url': 'file:x', 'rows': items}
c = M.deep_check(src, None, probe=probe, gap=0, per=6)
p = c['per']
assert p['movie'][0] == 125 and p['live'][0] == 125 and len(seen) == 100 and c['n'] == 100 and 1 < busy[1] <= 6, (p, len(seen), busy)
assert c['broken'] == len([1 for u in seen if int(u.split('/')[-1]) % 5 == 0]) == len(c['bad']) and max(seen.values()) == 2, c
assert all(S.valid(x) for x in S.cells_of(c).values())
ok('list: exact totals, 100 tested, one retry, <= 6 at once')
clock = [0.0]


def slow(url):
    with lock:
        clock[0] += 5
    return {'status': 200}


c = M.deep_check(src, None, probe=slow, clock=lambda: clock[0], gap=0)
assert c['partial'] == 'time' and 0 < c['valid'] < 100 and c['score'] <= 84, c
ok('time budget -> partial')

# a Stremio add-on: the fixed 40 titles; a debrid link or a magnet is never fetched; 429 is obeyed
H40 = '0123456789abcdef0123456789abcdef01234567'
asked, probed = [], []


def addon(streams, man=None, fail=None):
    def f(u, headers=None):
        asked.append(u)
        if u.endswith('/manifest.json'):
            return json.dumps(dict({'name': 'My Addon', 'types': ['movie', 'series'], 'resources': ['stream'], 'catalogs': []}, **(man or {})))
        if fail:
            fail(len(asked))
        return json.dumps({'streams': streams(u)})
    return f


src = M.make_entry(M.detect_input('https://addon.test/manifest.json'))
c = M.deep_check(src, addon(lambda u: [{'name': '[RD+] x', 'title': 'A 1080p', 'url': 'https://addon.test/resolve/realdebrid/K/%s/a' % H40}, {'title': 'B', 'infoHash': H40}]),
                 probe=lambda u: probed.append(u) or {'status': 206}, gap=0)
cov = S.coverage(c['map'])
assert len([u for u in asked if '/stream/' in u]) == 40 and not probed and not [u for u in asked if 'resolve' in u]
assert (cov['ready'], cov['works'], c['valid'], c['score'] <= 84) == (40, 0, 0, True) and S.level(c['score']) < 3, c
tele = os.path.join(ROOT, 'src', 'plugin.video.telescope', 'resources', 'lib')
c = M.deep_check(src, addon(lambda u: [{'title': 'Toy.Story.1995.1080p.Hebrew.Dubbed.mkv', 'url': 'https://cdn.test/a.mkv'}] if '/movie/' in u else []),
                 probe=lambda u: {'status': 206}, gap=0, matcher=M._Matcher(tele))
assert S.coverage(c['map'])['per']['movie']['works'] == 20 and c['lang']['he'] == 20 and 0 < c['wrong'][0] < c['wrong'][1], c
assert 'weak for series' in S.view(c, 'en')['verdict'] and M.rule_classify(src, c)['content'] == 'movie'


class Busy(IOError):
    code = 429
    headers = {'Retry-After': '9'}


def busy_once(k):
    if k == 5:
        raise Busy()


naps = []
asked[:] = []
c = M.deep_check(src, addon(lambda u: [], fail=busy_once), probe=probe, gap=0, clock=lambda: sum(naps), sleep=lambda x: naps.append(x))
assert c['partial'] == '' and S.coverage(c['map'])['answered'] == 40 and sum(naps) >= 9 and c['score'] == 0, (c, sum(naps))
ok('add-on: 40 fixed titles, ready kept apart, languages, wrong titles, 429 obeyed')
assert M.deep_check(M.make_entry({'type': 'm3u', 'url': 'https://gone.test/x.m3u'}), addon(None, fail=lambda k: {}[1]))['err'] == 'fetch'
assert M.deep_check(M.make_entry({'type': 'jellyfin', 'url': 'https://jf.test'}), None)['err'] == 'need_token'


def jelly(u, headers=None):
    assert headers == {'X-Emby-Token': 'TOK'}
    t = u.split('Types=')[1].split('&')[0]
    return json.dumps({'TotalRecordCount': {'Movie': 900, 'Episode': 5000, 'Series': 70}.get(t, 0), 'Items': [{'Id': 'i%d' % i, 'Name': 'N', 'Height': 1080, 'DateCreated': '2026-01-01T00:00:00Z'} for i in range(40 if t in ('Movie', 'Episode') else 0)]})


c = M.deep_check({'id': 'j', 'type': 'jellyfin', 'url': 'https://jf.test'}, jelly, token={'token': 'TOK'}, probe=lambda u: {'status': 206 if u.endswith('|X-Emby-Token=TOK') else 401}, gap=0)
assert c['per'] == {'movie': [900, 40, 0, 0], 'series': [5000, 40, 0, 0]} and c['uniq'] == {'series': 70, 'episode': 5000} and 'TOK' not in json.dumps(c), c
c = M.deep_check({'id': 'g', 'type': 'xmltv', 'url': 'https://g.test/x'}, lambda u: '<tv><channel id="a"/><channel id="b"/><programme stop="20991204000000 +0200" channel="a"/></tv>')
assert c['mode'] == 'guide' and c['guide'] == [1, 2], c
ok('errors never raise; media server totals; guide')
for x in (c, {'at': 1, 'score': 84, 'byKind': {}}, None):       # the Kodi card and details: any check opens
    assert M._summary({'check': x}) and M.details({'id': 'q', 'check': x}, [])
assert M._totals([{'id': 'q', 'on': True, 'check': x[0]} for x in V['stats']])
g = {'v': 2, 'at': 5, 'err': '', 'score': 80}
assert X.keep(g, {'v': 2, 'at': 9, 'err': 'fetch', 'score': None})['score'] == 80 and X.keep(g, {'v': 2, 'at': 9, 'err': '', 'score': 60})['was']['score'] == 80
ok('Kodi card text; a failed check keeps the good one')

# registry
e1 = M.make_entry({'type': 'm3u', 'url': 'https://l.test/a.m3u'}, eid='e1')
e2 = M.make_entry({'type': 'rss', 'url': 'https://p.test/f.rss'}, eid='e2')
lst = M.upsert(M.upsert([], e1), e2)
lst = M.move(lst, 'e2', -1)
assert [(x['id'], x['prio']) for x in lst] == [('e2', 0), ('e1', 1)]
lst = M.toggle(lst, 'e1')
assert [x for x in lst if x['id'] == 'e1'][0]['on'] is False
lst2, tombs = M.remove(lst, 'e2', {}, now=lambda: 0.077)
assert tombs == {'e2': 77} and len(lst2) == 1
clean = M.sanitize([None, 5, {'id': 'bad id!', 'type': 'm3u', 'url': 'x'}, {'id': 'ok2', 'type': 'm3u', 'url': 'https://u:p@l.test/a.m3u?token=S', 'content': 'weird'}, {'id': 'ok2', 'type': 'm3u', 'url': 'dup'}])
assert len(clean) == 1 and clean[0]['url'] == 'https://l.test/a.m3u' and clean[0]['content'] == 'mixed'
assert M.sanitize('garbage') == []
ok('registry ops + sanitize')

stores = {'stremio_servers': ['https://addon.test/manifest.json', 'https://addon.test'], 'iptv': [{'name': 'L', 'url': 'https://l.test/a.m3u'}, {'name': 'X', 'url': 'https://x.test/get.php?username=FAKE&password=FAKEPW'}],
          'radio': [{'name': 'R', 'url': 'https://r.test/s.mp3'}], 'pinned_chats': [{'username': 'chan1', 'title': 'Chan'}]}
mg = M.migrate([], stores)
assert [x['type'] for x in mg] == ['stremio', 'm3u', 'xtream', 'radio', 'tg'], [x['type'] for x in mg]
assert 'FAKEPW' not in json.dumps(mg) and len(M.migrate(mg, stores)) == len(mg)
ok('migration once, no password copied')

# parity with web: same ids for the same sources, same sanitize JSON
node = shutil.which('node')
if node:
    js = ("const M=require(%s);const mg=M.migrate([],{sources_addons:['https://addon.test'],iptv_own:[{name:'L',url:'https://l.test/a.m3u'}],radio_own:[{name:'R',url:'https://r.test/s.mp3'}],tg_pins:[{id:'1',username:'chan1',title:'Chan'}]});"
          "process.stdout.write(JSON.stringify({ids:mg.map(x=>x.id),san:M.sanitize([{id:'k1',type:'m3u',url:'https://l.test/a.m3u',name:'L',on:true,prio:0,added:5,content:'live'}])}))") % json.dumps(os.path.join(ROOT, 'web', 'mysources.js'))
    out = json.loads(subprocess.check_output([node, '-e', js]).decode('utf-8'))
    py_ids = [x['id'] for x in M.migrate([], {'stremio_servers': ['https://addon.test'], 'iptv': [{'name': 'L', 'url': 'https://l.test/a.m3u'}], 'radio': [{'name': 'R', 'url': 'https://r.test/s.mp3'}], 'pinned_chats': [{'username': 'chan1', 'title': 'Chan'}]})]
    assert py_ids == out['ids'], (py_ids, out['ids'])
    py_san = M.sanitize([{'id': 'k1', 'type': 'm3u', 'url': 'https://l.test/a.m3u', 'name': 'L', 'on': True, 'prio': 0, 'added': 5, 'content': 'live'}])
    assert json.dumps(py_san, sort_keys=True, separators=(',', ':')) == json.dumps(out['san'], sort_keys=True, separators=(',', ':')), (py_san, out['san'])
    ok('parity with web/mysources.js (ids + row JSON)')
else:
    print('skip parity (no node)')

# 7.0.3 fixes: Kodi's real iptv.json shape + EPG + TeleScope's "@a,@b" pins migrate; write-through to the stores
mg = M.migrate([], {'iptv': [{'name': 'L', 'url': 'https://l.test/a.m3u'}], 'epg': ['https://e.test/g.xml'],
                    'pinned_chats': ['@chanone', '-100123', 'chantwo']})
assert sorted(x['type'] for x in mg) == ['m3u', 'tg', 'tg', 'xmltv'], mg
assert set(x['url'] for x in mg if x['type'] == 'tg') == {'https://t.me/chanone', 'https://t.me/chantwo'}
iptv0 = {'m3u': [{'name': 'X', 'url': 'https://x.test/get.php?username=FAKEU&password=FAKEP&type=m3u_plus'}], 'epg': [], 'free': {'a': True}}
xs = {'id': 'k2', 'type': 'xtream', 'url': 'https://x.test', 'name': 'X'}
i1, r1, p1, st = M.facade_apply(xs, False, iptv0, {}, [])
assert i1['m3u'] == [] and st and 'FAKEP' in st[0]['url']
i2, _, _, st2 = M.facade_apply(xs, True, i1, {}, [], None, st)
assert i2['m3u'] == iptv0['m3u'] and st2 == []
i3, r3, p3, _ = M.facade_apply({'id': 'a', 'type': 'm3u', 'url': 'https://n.test/b.m3u', 'name': 'N'}, True, {}, {}, ['@x1234'])
assert i3['m3u'] == [{'name': 'N', 'url': 'https://n.test/b.m3u'}]
_, _, p4, _ = M.facade_apply({'id': 'b', 'type': 'tg', 'url': 'https://t.me/chanone'}, True, {}, {}, ['@x1234'])
assert p4 == ['@x1234', '@chanone']
_, _, p5, _ = M.facade_apply({'id': 'b', 'type': 'tg', 'url': 'https://t.me/chanone'}, False, {}, {}, p4)
assert p5 == ['@x1234']
_, r6, _, _ = M.facade_apply({'id': 'c', 'type': 'radio', 'url': 'https://r.test/s.mp3', 'name': 'R'}, True, {}, {'own': []}, [])
assert r6['own'] == [{'url': 'https://r.test/s.mp3', 'name': 'R'}]
i7, _, _, st7 = M.facade_apply({'id': 'd', 'type': 'xmltv', 'url': 'https://e.test/g.xml'}, False, {'epg': ['https://e.test/g.xml']}, {}, [])
assert i7['epg'] == [] and st7 == ['https://e.test/g.xml']
ok('migrate real iptv.json/epg/pins + facade write-through (m3u/xtream/xmltv/tg/radio)')

assert M.match_index([{'n': 'Big Movie 1080p', 'k': 'movie'}, {'n': 'Radio', 'k': 'radio'}], 'big movie', 'movie')[0]['n'] == 'Big Movie 1080p'
assert M.content_matches('mixed', 'movie') and not M.content_matches('live', 'movie')
ok('search index + content matching')
print('MYSOURCES PY OK (%d)' % n[0])
