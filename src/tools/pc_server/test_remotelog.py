"""python src/tools/pc_server/test_remotelog.py - the /remotelog upload route (remotelog.py) on a fake handler."""
import io
import json
import os
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import remotelog  # noqa: E402


class FakeH(object):
    def __init__(self, body):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.headers = {'Content-Length': str(len(data))}
        self.rfile = io.BytesIO(data)
        self.code = self.out = None

    def _send(self, code, body, ctype='application/json'):
        self.code, self.out = code, body


class RemoteLogTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def test_saves_file(self):
        h = FakeH({'text': '{"type":"key","code":19}\n', 'device': 'Shield TV/../x', 'app': '11.4.4'})
        remotelog.handle(h, self.dir)
        self.assertEqual(h.code, 200)
        name = h.out['file']
        self.assertNotIn('/', name)
        self.assertTrue(name.startswith('remote_') and 'Shield_TV' in name)
        with open(os.path.join(self.dir, name), encoding='utf-8') as f:
            body = f.read()
        self.assertIn('"code":19', body)
        self.assertIn('app: 11.4.4', body)

    def test_rejects(self):
        for body in ({'text': ''}, {'x': 1}, b'not json', b'[1]'):
            h = FakeH(body)
            remotelog.handle(h, self.dir)
            self.assertEqual(h.code, 400, body)
        h = FakeH({'text': 'x'})
        h.headers['Content-Length'] = str(remotelog.MAX_BYTES + 1)
        remotelog.handle(h, self.dir)
        self.assertEqual(h.code, 413)

    def test_keeps_newest(self):
        for i in range(remotelog.KEEP + 5):
            remotelog.save('x', 'd', folder=self.dir, now=1700000000 + i)
        self.assertEqual(len(os.listdir(self.dir)), remotelog.KEEP)
        n1 = remotelog.save('a', 'same', folder=self.dir, now=1800000000)
        n2 = remotelog.save('b', 'same', folder=self.dir, now=1800000000)
        self.assertNotEqual(n1, n2)


if __name__ == '__main__':
    unittest.main()
