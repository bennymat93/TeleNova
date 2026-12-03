# -*- coding: utf-8 -*-
"""python src/qa/t_mysources.py - V7.1 My sources (Kodi nova) pure core with mocks only, no Kodi, no network.
Shares the detection cases and score vectors with web (src/qa/web/mysources/*.json) and, when Node is present,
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

# score vectors
for p, want, conf in json.load(open(os.path.join(FIX, 'score_vectors.json'), encoding='utf-8')):
    s = M.score_of(p)
    assert s['score'] == want and s['conf'] == conf, (p, s['score'], s['conf'])
ok('score vectors (shared)')

# parse
rows = M.parse_m3u('#EXTM3U\n#EXTINF:-1 group-title="News",Ch 1\nhttps://a.test/1.m3u8\n#EXTINF:-1 tvg-type="movie",Film\nhttps://a.test/movie/1.mkv\n'
                   '#EXTINF:-1,Show S01E02\nhttps://a.test/series/2.mkv\n#EXTINF:-1 group-title="Radio",FM\nhttps://a.test/fm.mp3\n')
assert [r['kind'] for r in rows] == ['live', 'movie', 'series', 'radio'], rows
its, subs = M.parse_dir('<a href="../">..</a><a href="Movie.2020.1080p.mkv">Movie.2020.1080p.mkv</a><a href="sub/">sub/</a>', 'https://d.test/m/')
assert len(its) == 1 and subs == ['https://d.test/m/sub/']
ok('parsers')

# check: 100 sampled of 250 -> 12 valid, opaque unknown, <= 6 at once
items = [{'name': 'Ch %d' % i, 'url': 'https://a.test/%d' % i, 'kind': 'live' if i % 2 else 'movie', 'group': 'G%d' % (i % 5)} for i in range(250)]
lock = threading.Lock()
calls = [0]


def probe(url):
    with lock:
        calls[0] += 1
        k = calls[0]
    time.sleep(0.001)
    return {'status': 206} if k <= 12 else {'status': 404} if k <= 95 else {'opaque': True}


r = M.check_items(items, probe)
assert r['n'] == 100 and calls[0] == 100 and r['valid'] == 12 and r['broken'] == 83 and r['unknown'] == 5, r
assert 1 < r['maxActive'] <= 6, r['maxActive']
assert r['byKind']['movie']['total'] + r['byKind']['live']['total'] == 250
ok('100 -> 12 valid, three states, <= 6 at once')
clock = [0.0]


def slow(url):
    with lock:
        clock[0] += 5
    return {'status': 200}


r2 = M.check_items(items, slow, clock=lambda: clock[0])
assert r2['partial'] and 0 < r2['valid'] < 100, r2['valid']
ok('90 s budget -> partial')
assert M.verdict_of({'timeout': True}) == 'broken' and M.verdict_of({'error': True}) == 'unknown' and M.verdict_of({'status': 200, 'placeholder': 'x'}) == 'broken'
ok('verdicts')

# stremio deep check with a fake fetch
F = {
    'https://addon.test/manifest.json': {'name': 'My Addon', 'types': ['movie'], 'resources': ['catalog', 'stream'], 'catalogs': [{'type': 'movie', 'id': 'top', 'extra': [{'name': 'search'}]}]},
    'https://addon.test/catalog/movie/top.json': {'metas': [{'id': 'tt0000001', 'type': 'movie', 'name': 'A'}, {'id': 'tt0000002', 'type': 'movie', 'name': 'B'}]},
    'https://addon.test/stream/movie/tt0000001.json': {'streams': [{'url': 'https://s.test/1.mkv', 'title': 'A 1080p'}, {'url': 'https://s.test/2.mkv', 'title': 'A 480p'}]},
    'https://addon.test/stream/movie/tt0000002.json': {'streams': [{'url': 'https://s.test/dead.mkv', 'title': 'B 720p'}]},
}


def fetch_text(u, headers=None):
    if u not in F:
        raise IOError('404')
    return json.dumps(F[u])


src = M.make_entry(M.detect_input('https://addon.test/manifest.json'))
c = M.deep_check(src, fetch_text, probe=lambda u: {'status': 404} if 'dead' in u else {'status': 206})
assert c['valid'] == 2 and c['broken'] == 1 and c['meta']['search'] and 0 < c['score'] <= 100, c
assert M.deep_check(M.make_entry({'type': 'm3u', 'url': 'https://gone.test/x.m3u'}), fetch_text)['err'] == 'fetch'
assert M.deep_check(M.make_entry({'type': 'jellyfin', 'url': 'https://jf.test'}), fetch_text)['err'] == 'need_token'
assert M.rule_classify(src, c)['content'] == 'movie'
ok('stremio deep check, errors never raise, rules classify')

# counts + totals
A = {'id': 'a', 'on': True, 'check': {'byKind': {'movie': {'valid': 3, 'total': 10}, 'series': {'valid': 1, 'total': 2}, 'other': {'valid': 0, 'total': 1}}}}
B = {'id': 'b', 'on': True, 'check': {'byKind': {'live': {'valid': 40, 'total': 50}}}}
C = {'id': 'c', 'on': False, 'check': {'byKind': {'live': {'valid': 999, 'total': 999}}}}
T = M.totals([A, B, C, {'id': 'd', 'on': True, 'check': None}])
assert T['per']['movie'] == {'valid': 3, 'total': 10} and T['all'] == {'valid': 44, 'total': 63} and T['unchecked'] == 1
ok('per-type counts + totals + grand total')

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
