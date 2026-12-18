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
        # 11.14.1: the inside-address check comes first, so an outside caller gets 403 with or without ffmpeg
        # (GitHub's runner has no ffmpeg on PATH; the old expectation of 503 there was wrong)
        self.assertEqual(h.code, 403)

    def test_ff_args(self):
        a = pcmedia.ff_args('https://h/x.mkv', 'copy', 'aac', 1, 12.5)
        self.assertIn('-ss', a)
        self.assertEqual(a[a.index('-c:v') + 1], 'copy')
        self.assertEqual(a[a.index('-c:a') + 1], 'aac')
        self.assertIn('0:a:1?', a)
        self.assertNotIn('file', a[a.index('-protocol_whitelist') + 1].split(','))


class Sessions(unittest.TestCase):
    """11.8.0: one ffmpeg per HLS session even for two requests at once, and an idle session is reaped with no
    further request (a fake ffmpeg: Popen is replaced, no real process)."""
    def setUp(self):
        self.saved = (pcmedia.subprocess.Popen, pcmedia.tool, pcmedia.IDLE, pcmedia._HLS_ROOT)
        self.tmp = tempfile.mkdtemp()
        pcmedia._HLS_ROOT = self.tmp
        self.started, self.killed = [], []
        test = self

        class P(object):
            def __init__(self, cmd, cwd=None, **kw):
                time.sleep(0.2)                       # a slow start: the second request arrives meanwhile
                self.cwd, self.alive = cwd, True
                with open(os.path.join(cwd, 'index.m3u8'), 'w') as f:
                    f.write('#EXTM3U\n')
                test.started.append(self)

            def poll(self):
                return None if self.alive else 0

            def kill(self):
                self.alive = False
                test.killed.append(self)

            def wait(self, t=None):
                return 0
        pcmedia.subprocess.Popen = P
        pcmedia.tool = lambda name: '/bin/' + name

    def tearDown(self):
        pcmedia.subprocess.Popen, pcmedia.tool, pcmedia.IDLE, pcmedia._HLS_ROOT = self.saved
        with pcmedia._lock:
            pcmedia._sessions.clear()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_one_ffmpeg_for_two_requests(self):
        hs = [FakeH('/media/hls'), FakeH('/media/hls')]
        th = [threading.Thread(target=pcmedia._hls_start, args=(h, 'https://h.example/a.mkv', 'copy', 'aac', 0, 0.0)) for h in hs]
        for t in th:
            t.start()
        for t in th:
            t.join(10)
        self.assertEqual(len(self.started), 1)
        self.assertEqual([h.code for h in hs], [302, 302])
        self.assertEqual(len(pcmedia._sessions), 1)

    def test_failed_start_frees_the_waiter(self):
        # 11.8.0: ffmpeg cannot start; the second request (same address) must not wait the full 30 s
        def boom(*a, **k):
            time.sleep(0.3)
            raise OSError('no ffmpeg')
        pcmedia.subprocess.Popen = boom
        hs = [FakeH('/media/hls'), FakeH('/media/hls')]
        th = [threading.Thread(target=pcmedia._hls_start, args=(h, 'https://h.example/c.mkv', 'copy', 'aac', 0, 0.0)) for h in hs]
        t0 = time.time()
        th[0].start()
        time.sleep(0.05)
        th[1].start()
        for t in th:
            t.join(10)
        self.assertLess(time.time() - t0, 5)
        self.assertEqual([h.code for h in hs], [502, 502])
        self.assertFalse(pcmedia._sessions)

    def test_idle_session_reaped_without_requests(self):
        pcmedia.IDLE = 0.3
        # 11.13.0: a reaper thread left by an earlier test (IDLE 90: it sleeps 30 s) was reused, so this failed when
        # the tests ran in another order (python -m unittest: Round11 first). Start from no reaper.
        pcmedia._watcher['t'] = None
        h = FakeH('/media/hls')
        pcmedia._hls_start(h, 'https://h.example/b.mkv', 'copy', 'aac', 0, 0.0)
        self.assertEqual(h.code, 302)
        end = time.time() + 5
        while time.time() < end and pcmedia._sessions:
            time.sleep(0.1)
        self.assertFalse(pcmedia._sessions)
        self.assertEqual(len(self.killed), 1)


class Round11(unittest.TestCase):
    """11.11.0: a failed ffmpeg frees its place, two remux starts keep MAX_JOBS, tailnet addresses count as inside,
    the leftovers of a stopped server are cleaned"""
    def setUp(self):
        self.saved = (pcmedia.subprocess.Popen, pcmedia.tool, pcmedia.IDLE, pcmedia._HLS_ROOT, pcmedia.MAX_JOBS)
        self.tmp = tempfile.mkdtemp()
        pcmedia._HLS_ROOT = self.tmp
        pcmedia.tool = lambda name: '/bin/' + name

    def tearDown(self):
        pcmedia.subprocess.Popen, pcmedia.tool, pcmedia.IDLE, pcmedia._HLS_ROOT, pcmedia.MAX_JOBS = self.saved
        with pcmedia._lock:
            pcmedia._sessions.clear()
            pcmedia._remux[:] = []
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_dead_ffmpeg_frees_its_place(self):
        class Dead(object):                       # starts, writes nothing, ends (the source refused)
            def __init__(self, cmd, cwd=None, **kw):
                pass

            def poll(self):
                return 1

            def kill(self):
                pass

            def wait(self, t=None):
                return 1
        pcmedia.subprocess.Popen = Dead
        pcmedia.MAX_JOBS = 1
        for name in ('a', 'b'):
            h = FakeH('/media/hls')
            pcmedia._hls_start(h, 'https://h.example/%s.mkv' % name, 'copy', 'aac', 0, 0.0)
            self.assertEqual(h.code, 502)          # the second one is tried, not 429 busy
        self.assertFalse(pcmedia._sessions)
        self.assertEqual(os.listdir(self.tmp), [])

    def test_remux_keeps_max_jobs(self):
        started = []

        class Slow(object):
            def __init__(self, cmd, **kw):
                time.sleep(0.3)
                started.append(self)
                self.stdout = io.BytesIO(b'')

            def poll(self):
                return None

            def kill(self):
                pass

            def wait(self, t=None):
                return 0
        pcmedia.subprocess.Popen = Slow
        pcmedia.MAX_JOBS = 1
        hs = [FakeH('/media/remux'), FakeH('/media/remux')]
        th = [threading.Thread(target=pcmedia._stream, args=(h, 'https://h.example/r.mkv', 'copy', 'aac', 0, 0.0)) for h in hs]
        for t in th:
            t.start()
        for t in th:
            t.join(10)
        self.assertEqual(len(started), 1)
        self.assertEqual(sorted(h.code for h in hs), [200, 429])

    def test_remux_popen_error_answers(self):
        def boom(*a, **k):
            raise TypeError('ffmpeg is None')
        pcmedia.subprocess.Popen = boom
        h = FakeH('/media/remux')
        pcmedia._stream(h, 'https://h.example/r.mkv', 'copy', 'aac', 0, 0.0)
        self.assertEqual(h.code, 502)
        self.assertEqual(pcmedia._remux, [])

    def test_tailnet_is_inside(self):
        self.assertTrue(pcmedia.is_inside('http://100.101.102.103:8123/x'))
        self.assertTrue(pcmedia.is_inside('http://[::1]:8765/x'))
        self.assertFalse(pcmedia.is_inside('http://8.8.8.8/x'))

    def test_sweep_and_shutdown(self):
        old, new = os.path.join(self.tmp, 'a' * 20), os.path.join(self.tmp, 'b' * 20)
        other = os.path.join(self.tmp, 'keep')
        for d in (old, new, other):
            os.makedirs(d)
        os.utime(old, (time.time() - 7200, time.time() - 7200))
        os.utime(other, (time.time() - 7200, time.time() - 7200))
        self.assertEqual(pcmedia._sweep(self.tmp), 1)
        self.assertEqual(sorted(os.listdir(self.tmp)), ['b' * 20, 'keep'])
        killed = []

        class P(object):
            def poll(self):
                return None

            def kill(self):
                killed.append(self)

            def wait(self, t=None):
                return 0
        with pcmedia._lock:
            pcmedia._sessions['b' * 20] = {'p': P(), 'dir': new, 'seen': time.time()}
            pcmedia._remux.append(P())
        pcmedia._shutdown()
        self.assertEqual(len(killed), 2)
        self.assertFalse(pcmedia._sessions)
        self.assertFalse(os.path.isdir(new))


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
