# -*- coding: utf-8 -*-
"""6.7.1: the search pipeline on Kodi (telescope sources.py / router.py): title normalisation, the query forms
(year for films, SxxEyy / 1x02 / the Hebrew "עונה X פרק Y"), the link-test cache (6 h ok / 20 min fail), the rows
published before the link test (Job.partial) without touching the candidates, router lists them early.
No network: a fake cache, no Telegram. Run: python t_search_pipeline.py"""
import ast
import io
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'agentC', 'test_bots_shim'))
sys.path.insert(0, os.path.join(HERE, 'agentC'))
import test_bots  # noqa: E402,F401  (Kodi stubs)
from resources.lib import sources  # noqa: E402

TLIB = os.path.join(HERE, '..', 'plugin.video.telescope', 'resources', 'lib')
Finder = sources.Finder


def text(name):
    with io.open(os.path.join(TLIB, name), encoding='utf-8') as fh:
        return fh.read()


class FakeCache(object):
    def __init__(self):
        self.d, self.ttl, self.now = {}, {}, 1000.0

    def get(self, k, default=None):
        if k in self.d and self.now < self.ttl[k]:
            return self.d[k]
        return default

    def set(self, k, v, ttl=None):
        self.d[k] = v
        self.ttl[k] = self.now + (ttl or 10 ** 9)


def finder(**s):
    f = Finder.__new__(Finder)
    f.s = dict({'max_aliases': 4, 'max_queries': 6, 'max_results': 25}, **s)
    f.cache = FakeCache()
    f.log = lambda *a: None
    f.tg = None
    return f


class Pipeline(unittest.TestCase):
    def test_norm_title(self):
        self.assertEqual(sources.norm_title('  The Matrix: Reloaded! '), 'the matrix reloaded')
        self.assertEqual(sources.norm_title(u'שָׁלוֹם  עולם'), u'שלום עולם')
        self.assertEqual(sources.norm_title(u'Amélie'), 'amelie')
        self.assertEqual(sources.norm_title(u'צ׳ק פוינט'), u'צק פוינט')
        self.assertEqual(sources.norm_title(None), '')

    def test_movie_queries_have_the_year_after_the_names(self):
        q = finder().plan_queries({'kind': 'movie', 'aliases': ['The Matrix', u'מטריקס'], 'year': 1999})
        self.assertEqual(q[:2], ['The Matrix', u'מטריקס'])
        self.assertIn('The Matrix 1999', q)

    def test_episode_queries_hebrew_forms(self):
        q = finder().plan_queries({'kind': 'episode', 'aliases': [u'הבורר', 'The Arbitrator'], 'season': 2, 'episode': 3})
        self.assertIn(u'הבורר פרק 3', q)
        self.assertIn('The Arbitrator S02E03', q)
        self.assertTrue(len(q) >= 6)
        many = finder(max_queries=20).plan_queries({'kind': 'episode', 'aliases': [u'הבורר'], 'season': 2, 'episode': 3})
        self.assertIn(u'הבורר עונה 2 פרק 3', many)
        self.assertIn(u'הבורר ע2 פ3', many)

    def test_link_key(self):
        self.assertEqual(sources.link_key({'url': 'http://a/b.mp4'}), 'lt:u:http://a/b.mp4')
        self.assertEqual(sources.link_key({'chat_id': -100, 'msg_id': 7}), 'lt:tg:-100:7')
        self.assertEqual(sources.link_key({}), '')

    def test_link_cache_ttls(self):
        c = FakeCache()
        ok = {'url': 'http://a', 'probe': 'ok', 'speed': 5, 'smooth': True, 'file': 'x', 'score': 3}
        bad = {'chat_id': 1, 'msg_id': 2, 'probe': 'error'}
        sources.link_cache_put(c, ok)
        sources.link_cache_put(c, bad)
        sources.link_cache_put(c, {'url': 'http://u', 'probe': 'untested'})
        self.assertEqual(sources.link_cache_get(c, {'url': 'http://a'}), {'probe': 'ok', 'speed': 5, 'smooth': True})
        self.assertEqual(sources.link_cache_get(c, {'chat_id': 1, 'msg_id': 2})['probe'], 'error')
        self.assertIsNone(sources.link_cache_get(c, {'url': 'http://u'}), 'an untested link is not kept')
        c.now += 21 * 60
        self.assertIsNone(sources.link_cache_get(c, {'chat_id': 1, 'msg_id': 2}), 'a failure is forgotten after 20 min')
        self.assertIsNotNone(sources.link_cache_get(c, {'url': 'http://a'}))
        c.now += 6 * 3600
        self.assertIsNone(sources.link_cache_get(c, {'url': 'http://a'}), 'a working link is re-tested after 6 h')
        self.assertEqual(sources.LINK_OK_TTL, 21600)
        self.assertEqual(sources.LINK_FAIL_TTL, 1200)

    def test_probe_uses_the_cache(self):
        f = finder(probe_all=True)
        a = {'url': 'http://a', 'file': 'a.mp4', 'score': 10, 'backend': 'servers'}
        b = {'chat_id': 5, 'msg_id': 6, 'file': 'b.mkv', 'score': 20}
        sources.link_cache_put(f.cache, dict(a, probe='ok', speed=2.0, smooth=True))
        sources.link_cache_put(f.cache, dict(b, probe='error'))
        job = sources.Job()
        job.cancel = False
        f._second_reads = lambda ok, *a, **k: ok        # (no network)
        f._pool = None                                  # a submit would fail: nothing may be submitted
        out = f.probe([dict(a), dict(b)], job)
        # 7.0.3 (no silent drops): an old cached 'error' is listed untested, after the tested row
        self.assertEqual([c.get('probe') for c in out], ['ok', 'untested'])
        self.assertEqual(job.stats['checks']['cached'], 2)
        self.assertEqual(job.stats['checks']['dead'], 1)

    def test_partial_rows_leave_the_candidates_alone(self):
        f = finder()
        f._public = staticmethod(lambda c: dict(c)).__func__
        n = 'Movie.2020.1080p.WEB-DL.x264-GRP.mkv'
        a = {'backend': 'tg', 'file': n, 'size': 4 * 1024 ** 3, 'score': 70, 'chat_id': 1, 'msg_id': 1, 'also': ['x']}
        b = {'backend': 'tg', 'file': n, 'size': 4 * 1024 ** 3, 'score': 60, 'chat_id': 2, 'msg_id': 2}
        rows = f.partial_rows([a, b])
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['probe'], 'untested')
        self.assertEqual(a['also'], ['x'], 'the candidate list is untouched')
        self.assertNotIn('mirrors', a)
        self.assertNotIn('probe', a)

    def test_job_partial_only_while_running(self):
        j = sources.Job()
        j.partial = [{'file': 'a'}]
        self.assertEqual(j.as_dict()['partial'], [{'file': 'a'}])
        j.done = True
        self.assertIsNone(j.as_dict()['partial'])

    def test_router_lists_early_and_refreshes(self):
        src = text('router.py')
        ast.parse(src, feature_version=(3, 8))
        self.assertIn("def _wait_job(job_id, title, early=False):", src)
        self.assertIn("files = _wait_job(job, q, early=bool(p.get('q')))", src)
        self.assertIn("xbmc.executebuiltin('Container.Refresh')", src)
        ast.parse(text('sources.py'), feature_version=(3, 8))


if __name__ == '__main__':
    unittest.main(verbosity=1)
