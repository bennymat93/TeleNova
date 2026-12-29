# -*- coding: utf-8 -*-
"""Unit tests for the open-catalogue builder (offline). Run: python src/qa/catalog/t_catalog.py"""
import gzip
import hashlib
import io
import json
import os
import shutil
import sys
import tempfile
import unittest
import urllib.error

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
TOOLS = os.path.join(ROOT, 'src', 'tools', 'catalog')
sys.path.insert(0, TOOLS)

import build  # noqa: E402
import merge  # noqa: E402
import pack  # noqa: E402
import tmdb_exports  # noqa: E402
import weeks  # noqa: E402
import wikidata  # noqa: E402
from util import norm, tokens  # noqa: E402

FIX = os.path.join(ROOT, 'src', 'qa', 'web', 'fixtures', 'catalog', 'v1')
BT = '2026-12-01T00:00:00Z'


def tree_hash(d):
    h = hashlib.sha256()
    for root, dirs, files in sorted(os.walk(d)):
        dirs.sort()
        for f in sorted(files):
            p = os.path.join(root, f)
            h.update(os.path.relpath(p, d).replace('\\', '/').encode())
            with open(p, 'rb') as fh:
                b = fh.read()
            h.update(b if f.endswith('.bin') else b.replace(b'\r\n', b'\n'))   # git autocrlf safe
    return h.hexdigest()


class T(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        cls.a = os.path.join(cls.tmp, 'a')
        cls.b = os.path.join(cls.tmp, 'b')
        cls.man = build.main(['--fixture', '--out', cls.a, '--build-time', BT, '--part-size', '600'])
        build.main(['--fixture', '--out', cls.b, '--build-time', BT, '--part-size', '600'])

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def test_norm_vectors(self):
        for v in json.load(io.open(os.path.join(HERE, 'norm_vectors.json'), encoding='utf-8')):
            self.assertEqual(norm(v['in']), v['norm'], v['in'])
            self.assertEqual(tokens(v['in']), v['tokens'], v['in'])

    def test_deterministic(self):
        self.assertEqual(tree_hash(self.a), tree_hash(self.b))

    def test_committed_fixture_is_current(self):
        self.assertEqual(tree_hash(self.a), tree_hash(FIX), 'rebuild: build.py --fixture --out ' + FIX +
                         ' --build-time ' + BT + ' --part-size 600')

    def test_counts_equal_records(self):
        m = self.man
        recs = []
        for p in range(m['parts']):
            recs += pack.read_core(os.path.join(self.a, 'core', 'p%03d.bin' % p))
        self.assertEqual(len(recs), m['total'])
        o = m['counts']['open']
        for i, k in enumerate('msap'):
            self.assertEqual(o[k], sum(1 for r in recs if r[0] == i + 1), k)
        self.assertEqual(o['withHe'], sum(1 for r in recs if r[6] & 1))
        self.assertEqual(o['withRu'], sum(1 for r in recs if r[6] & 2))
        self.assertEqual(o['withImg'], sum(1 for r in recs if r[6] & 4))
        self.assertEqual(o['withTmdb'], sum(1 for r in recs if r[6] & 8))
        # 9.4.1: flag 64 = the series whose episodes are counted; the Episodes window lists exactly these
        self.assertEqual(o['withEps'], sum(1 for r in recs if r[6] & 64))
        g = m['dict']['genre']
        for i, code in enumerate(g):
            self.assertEqual(m['counts']['byGenre'].get(code, 0), sum(1 for r in recs if r[2] >> i & 1), code)
        c = m['dict']['country']
        for cc, n in m['counts']['byCountry'].items():
            ix = c.index(cc) + 1
            self.assertEqual(n, sum((r[3] == ix) + (r[4] == ix) for r in recs), cc)
        # facetParts: every part holding a value is listed, and none other
        ps = m['partSize']
        for cc, parts in m['facetParts']['c'].items():
            ix = c.index(cc) + 1
            real = sorted(set(j // ps for j, r in enumerate(recs) if ix in (r[3], r[4])))
            self.assertEqual(parts, real)
        names = []
        for p in range(m['parts']):
            names += json.load(io.open(os.path.join(self.a, 'names', 'he', 'p%03d.json' % p), encoding='utf-8'))
        self.assertEqual(len(names), m['total'])
        self.assertEqual(o['withHe'], sum(1 for x in names if x))

    def test_no_tmdb_content(self):
        for root, _, files in os.walk(self.a):
            for f in files:
                if f.endswith('.json') and f != 'manifest.json':
                    t = io.open(os.path.join(root, f), encoding='utf-8').read()
                    for bad in ('poster_path', '/t/p/', 'overview', 'image.tmdb.org', 'backdrop'):
                        self.assertNotIn(bad, t, f)
        mt = self.man['tmdb']
        self.assertTrue(all(isinstance(v, (int, bool)) or k == 'date' for k, v in mt.items()))

    def test_adult_excluded(self):
        allnames = ''
        for root, _, files in os.walk(os.path.join(self.a, 'names')):
            for f in files:
                allnames += io.open(os.path.join(root, f), encoding='utf-8').read()
        self.assertNotIn('Adult thing', allnames)
        self.assertNotIn('"Bad"', allnames)

    def test_struct_roundtrip(self):
        self.assertEqual(pack.REC.size, 16)
        b = pack.REC.pack(3, 129, 0x80000001, 65535, 2, 7, 63, 4, 0)
        self.assertEqual(pack.REC.unpack(b), (3, 129, 0x80000001, 65535, 2, 7, 63, 4, 0))

    def test_search_files(self):
        q = tokens(u'הַמַּטְרִיקְס')[0]   # niqqud variant
        k = pack.skey(q)
        d = json.load(io.open(os.path.join(self.a, 'search', k + '.json'), encoding='utf-8'))
        r = d['r'][d['t'].index(q)]
        ids = json.load(io.open(os.path.join(self.a, 'ids', 'p000.json'), encoding='utf-8'))
        self.assertEqual(ids[r[0]][0], 'wQ83495')
        d2 = json.load(io.open(os.path.join(self.a, 'search', pack.skey(u'матрица') + '.json'), encoding='utf-8'))
        self.assertEqual(d2['r'][d2['t'].index(u'матрица')], r)
        for f in os.listdir(os.path.join(self.a, 'search')):
            d = json.load(io.open(os.path.join(self.a, 'search', f), encoding='utf-8'))
            self.assertEqual(d['t'], sorted(d['t']))
            for lst in d['r']:
                self.assertEqual(lst, sorted(lst))
                self.assertLessEqual(len(lst), 3000)

    def test_wikidata_split_on_timeout(self):
        import re
        import urllib.parse
        calls = []

        def fake(url, data=None, **kw):
            q = urllib.parse.parse_qs(data.decode())['query'][0]
            calls.append(q)
            if 'VALUES ?item' in q:                                  # detail batch
                items = re.findall(r'wd:(Q\d+)', q.split('VALUES ?item')[1].split('}')[0])
                b = [{'item': {'value': 'http://www.wikidata.org/entity/' + x}, 'en': {'value': 'T ' + x},
                      'genres': {'value': 'drama film'}} for x in items]
                if items and items[0] == 'Q5':
                    b[0]['adult'] = {'value': 'http://www.wikidata.org/entity/Q185529'}
                return json.dumps({'results': {'bindings': b}}).encode()
            if '"2000-01-01T' in q and '"2001-01-01T' in q:        # whole year -> WDQS timeout
                raise urllib.error.HTTPError(url, 500, 'x', None, None)
            return json.dumps({'results': {'bindings': [{'item': {'value': 'http://www.wikidata.org/entity/Q%d' % len(calls)},
                                                          'date': {'value': '2000-05-01T00:00:00Z'},
                                                          'klass': {'value': 'http://www.wikidata.org/entity/Q11424'}}]}}).encode()
        rows = wikidata.fetch_range('m', '2000-01-01', '2001-01-01', fetch=fake, pause=0)
        self.assertEqual(len(rows), 12)                              # split into 12 months, one item each
        self.assertEqual(rows[0]['year'], 2000)
        titles, st = merge.merge(rows, [], [], [])
        self.assertEqual(len(titles) + st['adultDropped'], 12)

    def test_size_budget(self):
        self.assertLess(sum(os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk(self.a) for f in fs), pack.BUDGET_WARN)

    def test_tmdb_export_counter(self):
        raw = b'{"id":1,"adult":false}\n{"id":2,"adult":true}\n{"id":3}\n{"id": 4, "adult": true}\n\n'
        self.assertEqual(tmdb_exports.count_stream(io.BytesIO(gzip.compress(raw))), 2)

        def opener(url):
            if '12_03_2026' in url:
                raise urllib.error.HTTPError(url, 403, 'no', None, None)
            return io.BytesIO(gzip.compress(raw))
        import datetime
        out = tmdb_exports.run(datetime.date(2026, 12, 3), opener=opener)
        self.assertEqual(out['date'], '2026-12-02')
        self.assertEqual(out['movie'], 2)
        self.assertEqual(set(out), {'date', 'adultExcluded', 'movie', 'tv', 'person', 'collection', 'network', 'company', 'keyword'})

    def test_site_mode(self):
        """9.4.3: catalog/v1 layout - nested search, hashes, frozen order, only changed files rewritten"""
        wd, tvm, anime, ia, tmdb = build.fixture_inputs()
        titles, _ = merge.merge(wd, tvm, anime, ia)
        out = os.path.join(self.tmp, 'site')
        m1, _ = pack.pack(titles, out, BT, tmdb, {}, {}, None, part_size=300, site=True, order='2026-12-01', append_from=len(titles))
        self.assertEqual(m1['search']['nest'], 1)
        self.assertEqual(m1['order'], '2026-12-01')
        self.assertEqual(len(m1['files']), m1['parts'] * 6)
        for rel, h in m1['files'].items():
            self.assertEqual(pack.fhash(os.path.join(out, *rel.split('/'))), h)
        sfiles = [os.path.relpath(os.path.join(r, f), out).replace(os.sep, '/') for r, _, fs in os.walk(os.path.join(out, 'search')) for f in fs]
        self.assertTrue(sfiles)
        for rel in sfiles:
            self.assertRegex(rel, r'^search/[0-9a-f]{4}/[0-9a-f]{4}/([0-9a-f]{4}|_)\.json$')
        # same input again: nothing but the manifest's build time changes
        m2, _ = pack.pack(titles, out, '2026-12-02T00:00:00Z', tmdb, {}, {}, None, part_size=300, site=True, order='2026-12-01')
        self.assertEqual(m2['_report']['changed'], 1)
        self.assertEqual(m2['_report']['removed'], 0)
        # a new title and a vanished one: the order stays, the new title is appended
        keys, old = pack.prev_order(out)
        self.assertEqual(keys, [t['key'] for t in titles])
        gone = titles[5]['key']
        new = dict(titles[0], key='wQ123456789', pop=999.0)
        later = [new] + [t for t in titles if t['key'] != gone]
        fz, start = pack.freeze(later, keys)
        self.assertEqual((start, len(fz)), (len(titles), len(titles)))
        self.assertEqual(fz[5]['key'], 'wQ123456789')          # the new title takes the vanished row
        self.assertEqual([t['key'] for t in fz[:5]] + [t['key'] for t in fz[6:]], keys[:5] + keys[6:])
        fz2, s2 = pack.freeze([t for t in titles if t['key'] != gone], keys)   # nothing new: the last row moves up
        self.assertEqual((len(fz2), s2, fz2[5]['key']), (len(titles) - 1, len(titles) - 1, keys[-1]))
        m3, _ = pack.pack(fz, out, BT, tmdb, {}, {}, None, part_size=300, site=True, order=old['order'], append_from=start)
        self.assertLess(m3['_report']['changed'], sum(len(f) for _, _, f in os.walk(out)) // 2)
        self.assertEqual(m3['appendFrom'], start)
        # keep: a file the build does not write survives
        with open(os.path.join(out, 'size.json'), 'w') as f:
            f.write('{}')
        pack.pack(fz, out, BT, tmdb, {}, None, None, part_size=300, site=True, keep=('size.json', 'state/tvmaze_eps.json'))
        self.assertTrue(os.path.exists(os.path.join(out, 'size.json')))
        self.assertTrue(os.path.exists(os.path.join(out, 'state', 'tvmaze_eps.json')))

    def test_resume_1228(self):
        """28/12: a stopped build goes on from its cache, old chunks are read again, a cut answer is a retry."""
        import http.client
        import time
        import tvmaze
        import util
        import wikidata
        d = tempfile.mkdtemp(prefix='t_catres_')
        real, real_props = wikidata.fetch_range, wikidata.check_props
        calls, answer = [], {'n': 10}

        def fake(kind, a, b, fetch=None, pause=1.0, depth=0):
            calls.append((kind, a))
            return [{'q': 'Q%d' % i} for i in range(answer['n'])]
        wikidata.fetch_range, wikidata.check_props = fake, lambda f=None: 'P8600'
        try:
            miss = []
            rows = wikidata.run(d, range(2020, 2022), deadline=time.time() - 1, missing=miss)
            self.assertEqual((rows, len(miss), calls), ([], 4, []))       # no time: nothing read, all reported
            miss = []
            self.assertEqual(len(wikidata.run(d, range(2020, 2022), missing=miss)), 40)
            self.assertEqual((len(calls), miss), (4, []))
            wikidata.run(d, range(2020, 2022), max_age=5)                 # fresh chunks: nothing is read again
            self.assertEqual(len(calls), 4)
            p = os.path.join(d, 'wd_m_2020_2020.json')
            os.utime(p, (1, 1))
            answer['n'] = 3                                               # an answer with holes: the old chunk stays
            self.assertEqual(len(wikidata.run(d, range(2020, 2022), max_age=5)), 40)
            answer['n'] = 12
            self.assertEqual(len(wikidata.run(d, range(2020, 2022), max_age=5)), 42)
            self.assertEqual(calls[-1], ('m', '2020-01-01'))
            os.utime(p, (1, 1))
            n = len(calls)                                                # no time: the old chunk is used
            self.assertEqual(len(wikidata.run(d, range(2020, 2022), max_age=5, deadline=time.time() - 1)), 42)
            self.assertEqual(len(calls), n)
        finally:
            wikidata.fetch_range, wikidata.check_props = real, real_props

        def cut(*a, **k):
            raise http.client.IncompleteRead(b'')
        self.assertRaises(wikidata.Timeout, wikidata.sparql, 'x', cut)
        tries = []

        class Resp(object):
            headers = {}

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def read(self):
                tries.append(1)
                if len(tries) == 1:
                    raise http.client.IncompleteRead(b'')
                return b'ok'
        ro, rs = util.urllib.request.urlopen, util.time.sleep
        util.urllib.request.urlopen, util.time.sleep = (lambda *a, **k: Resp()), (lambda s: None)
        try:
            self.assertEqual(util.http('http://x/'), b'ok')
            # episode counts: a deadline stops the backlog, the cursor skips the shows already counted this week
            asked = []

            def api(url, ok404=False):
                if 'updates' in url:
                    return {'1': 100, '2': 200, '9': 300}
                asked.append(int(url.split('/')[-2]))
                return [1, 2]
            cur = {}
            st = tvmaze.episodes({'1': 5}, {1, 2, 3}, 2, fetch=api, cursor=cur)
            self.assertEqual((asked, cur, st), ([1, 2], {'ts': 200}, {'1': 2, '2': 2}))
            tvmaze.episodes(st, {1, 2, 3}, 9, fetch=api, cursor=cur)
            self.assertEqual(asked, [1, 2, 3])
            self.assertEqual(tvmaze.episodes({}, {1, 2}, 9, fetch=api, deadline=time.time() - 1), {})
        finally:
            util.urllib.request.urlopen, util.time.sleep = ro, rs
            shutil.rmtree(d, True)

    def test_weeks_since_the_published_build(self):
        day, t0 = 86400, 1796083200   # 2026-12-01T00:00:00Z
        for d, w in ((0, 1), (1, 1), (7, 1), (7.5, 2), (23, 4), (-3, 1)):
            self.assertEqual(weeks.weeks({'build': BT}, t0 + d * day), w, d)
        for bad in ({}, None, [], {'build': 5}, {'build': 'x'}):
            self.assertEqual(weeks.weeks(bad), 1)

    def test_py38_syntax(self):
        import ast
        for f in os.listdir(TOOLS):
            if f.endswith('.py'):
                src = io.open(os.path.join(TOOLS, f), encoding='utf-8').read()
                ast.parse(src, f, feature_version=(3, 8))
                self.assertNotIn(':=', src.replace("':='", ''), f)


if __name__ == '__main__':
    unittest.main(verbosity=1)
