# -*- coding: utf-8 -*-
"""6.7.1: free Telegram search where every matched link fails the test: the empty answer is cached (short TTL),
so the router's refresh after the early list does not start a new search (and a new refresh) forever.
No network. Run: python t_free_refresh.py"""
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'agentC', 'test_bots_shim'))
sys.path.insert(0, os.path.join(HERE, 'agentC'))
import test_bots  # noqa: E402,F401  (Kodi stubs)
from resources.lib import sources  # noqa: E402


class FakeCache(object):
    def __init__(self):
        self.d = {}

    def get(self, k, default=None):
        return self.d.get(k, default)

    def set(self, k, v, ttl=None):
        self.d[k] = v
        self.ttls = getattr(self, 'ttls', {})
        self.ttls[k] = ttl


ROW = {'file': 'Some.Show.S01E02.1080p.mkv', 'caption': '', 'chat_title': 'c', 'size': 900 * 1024 * 1024,
       'chat_id': 1, 'msg_id': 2}


def make(found, dead):
    f = sources.Finder.__new__(sources.Finder)
    f.cache, f.s, f.tg, f.rd = FakeCache(), {'probe': True}, None, None
    f.searches = [0]

    class Bridge(object):
        def search(self, q, limit):
            return []
    f.bridge = Bridge()
    f.bridge_ok = lambda: True
    f.log = lambda *a: None

    class Pool(object):
        def submit(self, fn, *a):
            return None
    f._pool = Pool()

    def collect(futs, bot_futs, job, is_good):
        f.searches[0] += 1
        return ([dict(ROW)] if found else []), 1, 1, 0.1
    f._collect = collect
    f._bots_report = lambda job: ([], None)
    f.device_fit = lambda rows: (rows, 0)
    f.probe = lambda rows, job: [] if dead else rows
    f.order_groups = lambda rows, n: rows
    f._public = lambda c: {'file': c['file']}
    f.link_rate = lambda: {}
    return f


_J = sources.Job


class T(unittest.TestCase):
    def test_all_dead_cached_empty(self):
        f = make(found=True, dead=True)
        j = _J()
        self.assertEqual(f.find_free({'query': 'Some Show S01E02'}, j), [])
        self.assertTrue(j.partial)                       # the router lists these early and then refreshes
        self.assertEqual(f.cache.d.get('free:some show s01e02'), [])
        self.assertTrue(0 < f.cache.ttls['free:some show s01e02'] <= 600)
        j2 = _J()                                         # the refreshed call: no new search, no early list
        self.assertEqual(f.find_free({'query': 'Some Show S01E02'}, j2), [])
        self.assertIsNone(j2.partial)
        self.assertEqual(f.searches[0], 1)

    def test_no_match_not_cached(self):
        f = make(found=False, dead=False)
        self.assertEqual(f.find_free({'query': 'Nothing'}, _J()), [])
        self.assertNotIn('free:nothing', f.cache.d)

    def test_live_rows_cached(self):
        f = make(found=True, dead=False)
        self.assertTrue(f.find_free({'query': 'Some Show S01E02'}, _J()))
        self.assertTrue(f.cache.d.get('free:some show s01e02'))


if __name__ == '__main__':
    unittest.main()
