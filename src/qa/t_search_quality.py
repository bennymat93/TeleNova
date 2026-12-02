# -*- coding: utf-8 -*-
"""6.7.2: result quality and add-on placeholder videos on Kodi (telescope sources.py / realdebrid.py):
quality_reasons() / Finder.only_good() ("only good links"), realdebrid.placeholder_why(), and RealDebrid._resolve()
treating an add-on's stand-in video as a failure that is remembered. No network: a fake HTTP session.
Run: python t_search_quality.py"""
import os
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'agentC', 'test_bots_shim'))
sys.path.insert(0, os.path.join(HERE, 'agentC'))
import test_bots  # noqa: E402,F401  (Kodi stubs)
from resources.lib import sources, realdebrid  # noqa: E402

MB = 1048576


class Resp(object):
    def __init__(self, status, headers=None, url=None):
        self.status_code, self.headers, self.url = status, headers or {}, url

    def close(self):
        pass


class FakeHttp(object):
    def __init__(self, get, head=None):
        self._get, self._head, self.calls = get, head, []

    def get(self, url, **kw):
        self.calls.append(('GET', kw.get('allow_redirects')))
        return self._get

    def head(self, url, **kw):
        self.calls.append(('HEAD', url))
        if self._head is None:
            raise IOError('no answer')
        return self._head


def rd_with(http):
    d = tempfile.mkdtemp()
    rd = realdebrid.RealDebrid.__new__(realdebrid.RealDebrid)
    rd.s = {'rd_dead_file': os.path.join(d, 'dead.json')}
    rd.log = lambda *a: None
    rd.timeout = 5
    rd.http = http
    rd._dead = None
    return rd


class Placeholder(unittest.TestCase):
    def test_paths(self):
        pw = realdebrid.placeholder_why
        self.assertEqual(pw('https://addon.example/r/1', 'https://addon.example/videos/failed_infringement_v2.mp4'), 'placeholder')
        self.assertEqual(pw('https://addon.example/r/1', 'https://addon.example/videos/a.mp4'), 'placeholder')
        self.assertEqual(pw('https://addon.example/r/1', 'https://cdn.rdeb.io/d/x/Film.mkv', 2000 * MB, 2100 * MB), '')
        self.assertEqual(pw('https://addon.example/r/1', 'https://cdn.rdeb.io/d/x/videos/a.mp4'), '')
        self.assertEqual(pw('https://addon.example/r/1', 'https://cdn.rdeb.io/d/x/a.mkv', 3 * MB, 1500 * MB), 'tiny')
        self.assertEqual(pw('not a url'), '')
        # no redirect: a direct add-on link under /video/ is not a stand-in just because the host matches itself
        self.assertEqual(pw('https://addon.example/video/Film.2020.mp4', None, 1400 * MB, 1500 * MB), '')
        self.assertEqual(pw('https://addon.example/video/Film.2020.mp4', 'https://addon.example/video/Film.2020.mp4'), '')
        self.assertEqual(pw('https://addon.example/video/downloading_v2.mp4'), 'placeholder')

    def test_resolve_direct_200_video_path_is_fine(self):
        u = 'https://addon.example/video/Film.2020.mp4'
        http = FakeHttp(Resp(200, {'Content-Length': str(1400 * MB)}, u))
        rd = rd_with(http)
        cand = {'url': u, 'size': 1500 * MB}
        self.assertEqual(rd.resolve(cand), u)
        self.assertFalse(rd.is_dead(rd.link_key(cand)))

    def test_resolve_redirect_to_placeholder_fails_and_is_remembered(self):
        http = FakeHttp(Resp(302, {'Location': 'https://addon.example/videos/downloading_v2.mp4'}))
        rd = rd_with(http)
        cand = {'url': 'https://addon.example/resolve/realdebrid/abc/1', 'size': 1500 * MB}
        with self.assertRaises(realdebrid.RDError) as e:
            rd.resolve(cand)
        self.assertIn('placeholder', str(e.exception))
        self.assertTrue(rd.is_dead(rd.link_key(cand)), 'remembered')
        self.assertEqual(rd.alive([cand]), [])
        self.assertEqual(realdebrid.RealDebrid.dead_for('placeholder video (add-on)'), 3 * 86400)

    def test_resolve_good_redirect(self):
        http = FakeHttp(Resp(302, {'Location': 'https://cdn.rdeb.io/d/x/Film.mkv'}),
                        Resp(200, {'Content-Length': str(1400 * MB)}, 'https://cdn.rdeb.io/d/x/Film.mkv'))
        rd = rd_with(http)
        self.assertEqual(rd.resolve({'url': 'https://addon.example/r/2', 'size': 1500 * MB}), 'https://cdn.rdeb.io/d/x/Film.mkv')

    def test_resolve_tiny_file(self):
        http = FakeHttp(Resp(302, {'Location': 'https://cdn.rdeb.io/d/x/Film.mkv'}),
                        Resp(200, {'Content-Length': str(2 * MB)}))
        with self.assertRaises(realdebrid.RDError):
            rd_with(http).resolve({'url': 'https://addon.example/r/3', 'size': 1500 * MB})

    def test_head_without_answer_is_fine(self):
        http = FakeHttp(Resp(302, {'Location': 'https://cdn.rdeb.io/d/x/Film.mkv'}), None)
        self.assertTrue(rd_with(http).resolve({'url': 'https://addon.example/r/4', 'size': 900 * MB}))


class Reasons(unittest.TestCase):
    mv = {'kind': 'movie', 'year': 1999}
    ep = {'kind': 'episode', 'season': 1, 'episode': 3}

    def rdc(self, f, **kw):
        c = {'backend': 'rd', 'file': f, 'caption': f + u'\n\U0001f464 40', 'url': 'https://x/1', 'rd_cached': True}
        c.update(kw)
        return c

    def test_reasons(self):
        q = sources.quality_reasons
        self.assertEqual(q(self.rdc('The.Matrix.1999.1080p.mkv'), self.mv), [])
        self.assertEqual(q(self.rdc('The.Matrix.1999.Trailer.mp4'), self.mv), ['trailer'])
        self.assertEqual(q(self.rdc('The.Matrix.1999.sample.mkv'), self.mv), ['sample'])
        self.assertEqual(q(self.rdc('The.Matrix.Resurrections.2021.mkv'), self.mv), ['year'])
        self.assertEqual(q(self.rdc('M.1999.mkv', caption=u'M\n\U0001f464 1', url=None, rd_cached=None,
                                    rd={'hash': 'a', 'idx': 0}), self.mv), ['seeds', 'notcached'])
        self.assertEqual(q(self.rdc('M.1999.mkv'), self.mv, rd_on=False), ['needrd'])
        self.assertEqual(q(self.rdc('Lost.S01E03.mkv'), self.ep), [])
        self.assertEqual(q(self.rdc('Lost.S01E04.mkv'), self.ep), ['episode'])
        self.assertEqual(q(self.rdc('Lost.S01.Complete.720p'), self.ep), ['pack'])
        self.assertEqual(q(self.rdc('Lost.S01.Complete.720p', rd={'hash': 'a', 'idx': 4}), self.ep), [])
        self.assertEqual(q({'backend': 'tg', 'file': 'Lost.S01E09.mkv'}, self.ep), [], 'Telegram rows: matcher.py decides')

    def test_only_good(self):
        f = sources.Finder.__new__(sources.Finder)
        f.s, f.rd, f.log = {}, None, lambda *a: None

        class J(object):
            stats = None
        j = J()
        good = {'backend': 'tg', 'file': 'Film.1999.mkv'}
        bad = {'backend': 'tg', 'file': 'Film.1999.trailer.mp4'}
        self.assertEqual(f.only_good([good, bad], self.mv, j), [good])
        self.assertEqual(j.stats['hidden'], {'trailer': 1})
        self.assertEqual(f.only_good([bad], self.mv, J()), [bad], 'never an empty list')
        f.s = {'only_good': False}
        self.assertEqual(f.only_good([good, bad], self.mv, J()), [good, bad])


if __name__ == '__main__':
    unittest.main()
