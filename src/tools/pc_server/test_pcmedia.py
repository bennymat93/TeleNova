"""python src/tools/pc_server/test_pcmedia.py - pcmedia: pure plan / signing tests, then (when ffmpeg is on this PC)
a real run on a tiny generated MKV (HEVC + AC-3) served by a local HTTP server: sign -> remux (fMP4) and sign -> HLS."""
import functools
import http.server
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.parse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pcmedia  # noqa: E402

FIX = {'streams': [{'codec_type': 'video', 'codec_name': 'hevc', 'width': 1920, 'height': 1080, 'pix_fmt': 'yuv420p10le'},
                   {'codec_type': 'audio', 'codec_name': 'eac3', 'channels': 6, 'tags': {'language': 'eng'}},
                   {'codec_type': 'audio', 'codec_name': 'aac', 'channels': 2, 'tags': {'language': 'heb'}},
                   {'codec_type': 'subtitle', 'codec_name': 'subrip'}],
       'format': {'format_name': 'matroska,webm', 'duration': '5400.5'}}


class FakeH(object):
    def __init__(self, path, external=False):
        self.path, self.ext, self.headers = path, external, {}
        self.wfile, self.code, self.hdr, self.body = io.BytesIO(), None, {}, None

    def _guard(self):
        return True

    def _external(self):
        return self.ext

    def _cors(self):
        pass

    def send_response(self, c):
        self.code = c

    def send_header(self, k, v):
        self.hdr[k] = v

    def end_headers(self):
        pass

    def _send(self, code, body, ctype='application/json'):
        self.code, self.body = code, body


class Pure(unittest.TestCase):
    def test_probe_plan(self):
        pr = pcmedia.parse_probe(FIX)
        self.assertEqual(pr['container'], 'matroska')
        self.assertEqual(pr['video'], {'codec': 'hevc', 'w': 1920, 'h': 1080, 'bits': 10})
        self.assertEqual([a['codec'] for a in pr['audio']], ['eac3', 'aac'])
        self.assertEqual(pcmedia.plan(pr, hevc=True)['v'], 'hevc')
        self.assertEqual(pcmedia.plan(pr, hevc=False)['v'], 'h264')
        self.assertEqual(pcmedia.audio_mode('eac3'), 'aac')
        self.assertEqual(pcmedia.audio_mode('dts'), 'aac')
        self.assertEqual(pcmedia.audio_mode('aac'), 'copy')
        h264 = {'video': {'codec': 'h264', 'bits': 8}, 'audio': []}
        self.assertEqual(pcmedia.plan(h264)['v'], 'copy')

    def test_url_rules(self):
        self.assertTrue(pcmedia.url_ok('https://x.real-debrid.com/d/abc/file.mkv'))
        for bad in ('file:///c:/windows/win.ini', 'https://u:p@h/x', 'ftp://h/x', 'https://h/x\r\nX: y', 'concat:a|b'):
            self.assertFalse(pcmedia.url_ok(bad), bad)
        self.assertTrue(pcmedia.is_inside('http://127.0.0.1:8765/x'))
        self.assertTrue(pcmedia.is_inside('http://192.168.1.5/x'))
        self.assertFalse(pcmedia.is_inside('http://8.8.8.8/x'))

    def test_signature_covers_plan(self):
        u = 'https://h.example/f.mkv'
        k = pcmedia.sign(u, 'copy', 'aac', 0)
        h = FakeH('/media/remux?u=%s&v=h264&a=aac&ai=0&k=%s' % (urllib.parse.quote(u, safe=''), k))
        pcmedia.handle(h)
        self.assertEqual(h.code, 403)
        h = FakeH('/media/remux?u=%s&v=copy&a=aac&ai=0&k=bad' % urllib.parse.quote(u, safe=''))
        pcmedia.handle(h)
        self.assertEqual(h.code, 403)
        h = FakeH('/media/hls/../../etc/passwd')
        pcmedia.handle(h)
        self.assertEqual(h.code, 404)

    def test_outside_cannot_sign_inside(self):
        h = FakeH('/media/sign?u=' + urllib.parse.quote('http://192.168.1.1/a.mkv', safe=''), external=True)
        pcmedia.handle(h)
        self.assertEqual(h.code, 403 if pcmedia.available() else 503)

    def test_ff_args(self):
        a = pcmedia.ff_args('https://h/x.mkv', 'copy', 'aac', 1, 12.5)
        self.assertIn('-ss', a)
        self.assertEqual(a[a.index('-c:v') + 1], 'copy')
        self.assertEqual(a[a.index('-c:a') + 1], 'aac')
        self.assertIn('0:a:1?', a)
        self.assertNotIn('file', a[a.index('-protocol_whitelist') + 1].split(','))


@unittest.skipUnless(pcmedia.available(), 'no ffmpeg on this PC')
class Live(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = tempfile.mkdtemp()
        src = os.path.join(cls.d, 's.mkv')
        subprocess.run([pcmedia.tool('ffmpeg'), '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=24:d=6',
                        '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-c:v', 'libx265', '-x265-params', 'log-level=error',
                        '-c:a', 'ac3', '-ac', '6', src], check=True, timeout=120)
        cls.srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(
            http.server.SimpleHTTPRequestHandler, directory=cls.d))
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.url = 'http://127.0.0.1:%d/s.mkv' % cls.srv.server_address[1]

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        shutil.rmtree(cls.d, ignore_errors=True)

    def _sign(self, hevc):
        h = FakeH('/media/sign?hevc=%d&u=%s' % (hevc, urllib.parse.quote(self.url, safe='')))
        pcmedia.handle(h)
        self.assertEqual(h.code, 200, h.body)
        return h.body

    def _ffprobe(self, path):
        r = subprocess.run([pcmedia.tool('ffprobe'), '-v', 'error', '-print_format', 'json', '-show_streams', path],
                           capture_output=True, timeout=30)
        return sorted(s['codec_name'] for s in json.loads(r.stdout)['streams'])

    def test_remux_transcode(self):
        b = self._sign(0)
        self.assertEqual(b['plan'], {'v': 'h264', 'a': 'aac', 'ai': 0})
        self.assertEqual(b['probe']['video']['codec'], 'hevc')
        h = FakeH('/' + b['remux'])
        pcmedia.handle(h)
        self.assertEqual(h.code, 200)
        out = os.path.join(self.d, 'o.mp4')
        with open(out, 'wb') as f:
            f.write(h.wfile.getvalue())
        self.assertEqual(self._ffprobe(out), ['aac', 'h264'])

    def test_hls_copy_hevc(self):
        b = self._sign(1)
        self.assertEqual(b['plan']['v'], 'hevc')
        h = FakeH('/' + b['hls'])
        pcmedia.handle(h)
        self.assertEqual(h.code, 302)
        loc = h.hdr['Location']
        sid = loc.split('/')[1]
        end = time.time() + 60
        txt = ''
        while time.time() < end and '#EXT-X-ENDLIST' not in txt:
            g = FakeH('/media/' + loc)
            pcmedia.handle(g)
            txt = g.wfile.getvalue().decode('utf-8', 'replace')
            time.sleep(0.5)
        self.assertIn('#EXT-X-ENDLIST', txt)
        self.assertIn('init.mp4', txt)
        g = FakeH('/media/hls/%s/init.mp4' % sid)
        pcmedia.handle(g)
        self.assertEqual(g.code, 200)
        pcmedia.IDLE = -1
        pcmedia._reap()
        self.assertNotIn(sid, pcmedia._sessions)


if __name__ == '__main__':
    unittest.main(verbosity=2)
