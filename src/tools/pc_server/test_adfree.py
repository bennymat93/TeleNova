"""python -m pytest src/tools/pc_server/test_adfree.py - 11.11.0: the ad-free relay asks the stream hosts for unpacked
bytes, so the Content-Length / Content-Range it passes on match the bytes it sends."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import adfree  # noqa: E402


class Encoding(unittest.TestCase):
    def test_identity_for_every_host(self):
        for u in ('https://rr1---sn-x.googlevideo.com/videoplayback?x=1', 'https://cdndirector.dailymotion.com/cdn/manifest/video/x.m3u8',
                  'https://proxy-01.dmcdn.net/sec/x.ts'):
            self.assertEqual(adfree.up_headers(u).get('Accept-Encoding'), 'identity', u)

    def test_relay_sends_identity(self):
        seen = {}

        class R(object):
            status_code, url, headers = 200, 'https://proxy-01.dmcdn.net/sec/x.ts', {'Content-Type': 'video/mp2t', 'Content-Length': '3'}

            def iter_content(self, n):
                return iter([b'abc'])

            def close(self):
                pass

        class H(object):
            def __init__(self):
                self.headers, self.sent, self.out = {}, {}, []
                self.wfile = self

            def write(self, b):
                self.out.append(b)

            def send_response(self, c):
                self.code = c

            def send_header(self, k, v):
                self.sent[k] = v

            def end_headers(self):
                pass

            def _cors(self):
                pass

            def _send(self, c, b):
                self.code = c

        def get(u, headers=None, **kw):
            seen.update(headers or {})
            return R()
        saved = adfree.requests.get
        adfree.requests.get = get
        try:
            u = 'https://proxy-01.dmcdn.net/sec/x.ts'
            h = H()
            adfree._relay(h, {'u': [u], 'k': [adfree.sign(u)]})
        finally:
            adfree.requests.get = saved
        self.assertEqual(seen.get('Accept-Encoding'), 'identity')
        self.assertEqual((h.code, b''.join(h.out)), (200, b'abc'))


if __name__ == '__main__':
    unittest.main(verbosity=2)
