# -*- coding: utf-8 -*-
"""V10 DRIVES, the Kodi side: the shared vectors, fake drives, and a real local stream (nothing goes to the network).
    python src/qa/t_drives.py"""
import filecmp
import http.server
import importlib
import io
import json
import os
import sys
import threading
import types
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
LIB = os.path.join(HERE, '..', 'plugin.video.telescope', 'resources', 'lib')
pkg = types.ModuleType('tlib')
pkg.__path__ = [LIB]
sys.modules['tlib'] = pkg
sys.path.insert(0, os.path.join(HERE, 'drives'))
D = importlib.import_module('tlib.drives')
N = importlib.import_module('tlib.drivenet')
bad, count = [], [0]


def ok(c, what):
    count[0] += 1
    if not c:
        bad.append(what)
        print('FAIL', what)


with io.open(os.path.join(HERE, 'drives', 'vectors.json'), encoding='utf-8') as f:
    V = json.load(f)
import gen  # noqa: E402
now = json.loads(json.dumps(gen.main()))
for k in V:
    ok(now[k] == V[k], 'vectors: ' + k)
ok(filecmp.cmp(os.path.join(LIB, 'drives.py'), os.path.join(HERE, '..', 'plugin.video.nova', 'resources', 'lib', 'drives.py'), False), 'drives.py is the same in both add-ons')


class R(object):
    def __init__(self, status, body=b'', **h):
        self.status_code, self.headers = status, dict((k.replace('_', '-'), v) for k, v in h.items())
        self.content = body if isinstance(body, bytes) else json.dumps(body).encode('utf-8')
        self.text = self.content.decode('utf-8', 'replace')

    def json(self):
        return json.loads(self.text)

    def iter_content(self, n):
        return iter([self.content])

    def close(self):
        pass


class Http(object):
    def __init__(self):
        self.calls, self.on = [], None

    def request(self, method, url, headers=None, **kw):
        self.calls.append((method, url, headers))
        return self.on(url, headers)


H, have = Http(), {}
drv = N.Drives(lambda: have, http=H, public=lambda host: 'home' not in host)


def why(ref, want=None):
    try:
        return drv.open(ref, want)
    except N.DriveError as e:
        return e.code


DB = 'https://www.dropbox.com/s/abcdef123456/a.mp4'
H.on = lambda u, h: R(206, b'ab', Content_Type='video/mp4', Content_Range='bytes 0-1/1000')
g = why(DB)
ok(g['size'] == 1000 and g['seek'], '206: size and seek')
H.on = lambda u, h: R(200, b'ab', Content_Type='video/mp4', Content_Length='77')
g = why(DB)
ok(g['size'] == 77 and not g['seek'], '200 without Range: plays, no seek')
H.on = lambda u, h: R(200, b'<html>', Content_Type='text/html')
ok(why(DB) == 'not_video', 'a page instead of a film')
for to in ('https://evil.example/x', 'https://127.0.0.1/x', 'http://www.dropbox.com/x', 'https://home.dropbox.com/x'):
    H.calls = []
    H.on = lambda u, h, to=to: R(302, Location=to)
    ok(why(DB) == 'foreign' and len(H.calls) == 1, 'redirect not followed: ' + to)

G, have['gkey'] = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345', 'SECRETKEY'
DIR = 'application/vnd.google-apps.folder'
H.on = lambda u, h: R(403, {'error': {'errors': [{'reason': 'downloadQuotaExceeded'}]}})
ok(why('https://drive.google.com/file/d/%s/view' % G) == 'quota', 'quota')
H.calls = []


def google(u, h):
    if 'alt=media' in u:
        return R(206, b'ab', Content_Type='video/mp4', Content_Range='bytes 0-1/9')
    if '/files?' not in u:
        return R(200, {'id': G, 'name': 'Show', 'mimeType': DIR} if G in u else {'id': 'E2' + 'x' * 12, 'name': 'Show S01E02.mkv', 'mimeType': 'video/x'})
    return R(200, {'files': [{'id': 'E10' + 'x' * 12, 'name': 'Show S01E10.mkv', 'mimeType': 'video/x'}, {'id': 'E2' + 'x' * 12, 'name': 'Show S01E02.mkv', 'mimeType': 'video/x'},
                             {'id': 'L' * 14, 'name': 'loop', 'mimeType': 'x', 'shortcutDetails': {'targetId': G, 'targetMimeType': DIR}}]})


H.on = google
F = 'https://drive.google.com/drive/folders/' + G
ok([x['name'] for x in drv.list(drv.parse(F), True)] == ['Show S01E02.mkv', 'Show S01E10.mkv'], 'folder in episode order, a looping shortcut ends')
ok(why(F, {'season': 1, 'episode': 2})['name'] == 'Show S01E02.mkv' and why(F, {'season': 1, 'episode': 3}) == 'noepisode', 'the exact episode or nothing')
ok(all('SECRETKEY' not in u for _, u, _ in H.calls), 'the key is never in an address')
H.calls = []
H.on = lambda u, h: R(200, {'nextPageToken': 'x', 'files': [{'id': 'F%03d%s%d' % (len(H.calls), 'x' * 9, i), 'name': '%d.mkv' % i, 'mimeType': 'video/x'} for i in range(200)]})
ok(len(drv.list(drv.parse(F), True)) == 1000 and len(H.calls) <= 30, 'an endless folder stops at 1000')

# a message: text + hidden link + button = three rows
E = types.SimpleNamespace
PD = 'https://pixeldrain.com/u/AbCdEf1%d'
msg = E(message='Great Film 2021\n1080p ' + PD % 1 + '\n720p here', entities=[E(offset=52, length=4, url=PD % 2)], chat=None, chat_id=-1005, id=7, date=None,
        reply_markup=E(rows=[E(buttons=[E(text='480p', url=PD % 3), E(text='x', data=b'1')])]))
rows = drv.of_message(msg)
ok(len(rows) == 3 and len(set(r['msg_id'] for r in rows)) == 3 and all(r['chat_id'] == 0 and r['from_msg'] == 7 and 'pixeldrain' not in r['url'] for r in rows), 'one message, three rows')

# the background check: a dead link is told, a drive that says "too much" is left alone
H.calls, seen = [], []
H.on = lambda u, h: R(404, {'value': 'not_found'}) if len(H.calls) == 1 else R(429, {})
drv.watch(rows, lambda c, i, e: seen.append(e), gap=0)
ok(seen == ['gone'] and len(H.calls) == 2, 'paced check: gone, then quiet (%s, %d)' % (seen, len(H.calls)))

# a real local stream: the key goes to the drive only, a seek is passed on
FILM = bytes(bytearray(range(256))) * 40


def film(u, h):
    a, _, b = h['Range'][6:].partition('-')
    a, b = int(a), int(b or len(FILM) - 1)
    return R(206, FILM[a:b + 1], Content_Type='video/mp4', Content_Length=str(b + 1 - a), Content_Range='bytes %d-%d/%d' % (a, b, len(FILM)))


class S(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        drv.serve(self, False)

    def _json(self, code, j):
        self.send_response(code)
        self.end_headers()

    def log_message(self, *a):
        pass


H.on = film
srv = http.server.HTTPServer(('127.0.0.1', 0), S)
threading.Thread(target=srv.serve_forever, daemon=True).start()
base = 'http://127.0.0.1:%d/drive/' % srv.server_port
t = drv.ticket({'url': 'https://www.googleapis.com/drive/v3/files/x?alt=media', 'head': {'x-goog-api-key': 'SECRETKEY'}, 'drive': 'gdrive'})
r = urllib.request.urlopen(urllib.request.Request(base + t + '/a.mp4', headers={'Range': 'bytes=5000-5099'}))
ok(r.status == 206 and r.read() == FILM[5000:5100] and r.headers['Content-Range'].endswith('/10240') and 'SECRETKEY' not in str(r.headers), 'seek through the local stream')
try:
    urllib.request.urlopen(base + '0' * 32 + '/a.mp4')
    ok(False, 'a wrong ticket')
except urllib.error.HTTPError as e:
    ok(e.code == 403, 'a wrong ticket is refused')
srv.shutdown()
print('t_drives: %d checks, %d failures' % (count[0], len(bad)))
sys.exit(1 if bad else 0)
