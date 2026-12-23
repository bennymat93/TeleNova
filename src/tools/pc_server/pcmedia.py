"""15/12 (11.2.x): the PC plays what the browser cannot - MKV, AC-3 / DTS / TrueHD audio, HEVC on a browser without HEVC.

ffmpeg (found on PATH or next to this file) remuxes with stream copy; only what the browser cannot decode is re-encoded:
audio AC-3 / E-AC-3 / DTS / TrueHD / FLAC / PCM -> AAC stereo, video HEVC -> H.264 (NVENC when the GPU has it,
libx264 otherwise) only when the page says the browser lacks HEVC, and any other non H.264 video -> H.264.

Routes (h = nova_subs.Handler; mounted at /media/* by a one-line hook, and at /adfree/media/* through adfree.handle):
  GET media/sign?u=<http(s) url>&hevc=0|1&a=<audio stream index>   (server guard: home / tailnet / token)
      -> {remux: 'media/remux?...', hls: 'media/hls?...', probe: {...}, plan: {v, a}}   (paths relative to the prefix)
  GET media/remux?u&k&v&a&ai[&t]   -> fragmented MP4 stream (progressive, start offset t seconds)
  GET media/hls?u&k&v&a&ai[&t]     -> 302 to media/hls/<sid>/index.m3u8 (fMP4 HLS, event playlist, seekable)
  GET media/hls/<sid>/<file>       -> playlist / init / segments of a running session
Safety, like the adfree relay: the play routes run only for a URL this process signed (HMAC, per-process secret, the
plan v/a/ai is inside the signature); http / https only, no credentials in the URL, ffmpeg's protocol whitelist has no
file:; a request from outside never gets an address inside the home network; at most MAX_JOBS ffmpeg at a time, an idle
HLS session is killed after IDLE seconds.
"""
import atexit
import hashlib
import hmac
import ipaddress
import json
import os
import re
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import urllib.parse

SECRET = os.urandom(16)
MAX_JOBS = 3
IDLE = 90
PROTO = 'http,https,tcp,tls,crypto,hls,httpproxy'
COPY_AUDIO = ('aac', 'mp3')
COPY_VIDEO = ('h264',)
_lock = threading.Lock()
_sessions = {}           # sid -> {'p': Popen, 'dir': path, 'seen': t}
_remux = []              # running remux Popen
_enc = {}
_HLS_ROOT = os.path.join(tempfile.gettempdir(), 'tn_pcmedia')
SID = re.compile(r'^[0-9a-f]{20}$')
SEG = re.compile(r'^(index\.m3u8|init\.mp4|s\d{1,6}\.m4s)$')
# 11.11.0: no console window for ffmpeg / ffprobe when the server runs without one (pythonw / a Startup shortcut):
# every probe and every session flashed a black window on the PC (hafind.py already does this for tailscale)
NOWIN = getattr(subprocess, 'CREATE_NO_WINDOW', 0)


class Fail(Exception):
    def __init__(self, code, status=400):
        Exception.__init__(self, code)
        self.code, self.status = code, status


# ---------- tools

def tool(name):
    """ffmpeg / ffprobe: next to this file, then PATH (the WinGet link), else None"""
    here = os.path.join(os.path.dirname(os.path.abspath(__file__)), name + ('.exe' if os.name == 'nt' else ''))
    if os.path.isfile(here):
        return here
    return shutil.which(name)


def available():
    return bool(tool('ffmpeg') and tool('ffprobe'))


def encoders():
    """{'nvenc': bool, 'x264': bool}, asked once (and the NVENC answer checked with a 1-frame encode)"""
    if _enc:
        return _enc
    ff = tool('ffmpeg')
    out = ''
    try:
        out = subprocess.run([ff, '-hide_banner', '-encoders'], capture_output=True, timeout=15, creationflags=NOWIN).stdout.decode('utf-8', 'replace')   # 23/12: not the PC's code page
    except (OSError, subprocess.SubprocessError, TypeError):
        pass
    nv = 'h264_nvenc' in out
    if nv:
        try:
            nv = subprocess.run([ff, '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=s=256x144:d=0.1',
                                 '-frames:v', '1', '-c:v', 'h264_nvenc', '-f', 'null', '-'],
                                capture_output=True, timeout=30, creationflags=NOWIN).returncode == 0
        except (OSError, subprocess.SubprocessError):
            nv = False
    _enc.update(nvenc=nv, x264='libx264' in out)
    return _enc


# ---------- signing / URL safety

def _msg(u, v, a, ai):
    return '\n'.join((u, v, a, str(ai)))


def sign(u, v='copy', a='copy', ai=-1):
    return hmac.new(SECRET, _msg(u, v, a, ai).encode('utf-8'), hashlib.sha256).hexdigest()[:32]


def url_ok(u):
    try:
        p = urllib.parse.urlsplit(u)
    except ValueError:
        return False
    return p.scheme in ('http', 'https') and bool(p.hostname) and not p.username and not p.password \
        and not any(c in u for c in '\r\n\x00|')


def is_inside(u):
    """True when the host is (or resolves to) a loopback / private / link-local address"""
    host = urllib.parse.urlsplit(u).hostname or ''
    try:
        addrs = [ipaddress.ip_address(host)]
    except ValueError:
        try:
            addrs = [ipaddress.ip_address(i[4][0].split('%')[0]) for i in socket.getaddrinfo(host, None)]
        except (OSError, ValueError):
            return True
    # 11.11.0: not is_global also catches 100.64.0.0/10 - the Tailscale addresses (and *.ts.net names) of the owner's
    # other machines, which is_private does not cover, so a request from outside could sign a tailnet address
    return any(a.is_private or a.is_loopback or a.is_link_local or a.is_reserved or a.is_unspecified or not a.is_global
               for a in addrs)


# ---------- probe / plan

def parse_probe(j):
    """ffprobe -show_streams -show_format JSON -> {container, dur, video: {codec, w, h, bits}, audio: [{i, codec, ch, lang}]}"""
    st = j.get('streams') or []
    fmt = j.get('format') or {}
    out = {'container': (fmt.get('format_name') or '').split(',')[0], 'dur': 0.0, 'video': None, 'audio': []}
    try:
        out['dur'] = float(fmt.get('duration') or 0)
    except ValueError:
        pass
    for s in st:
        t = s.get('codec_type')
        if t == 'video' and not out['video'] and not (s.get('disposition') or {}).get('attached_pic'):
            pf = s.get('pix_fmt') or ''
            out['video'] = {'codec': s.get('codec_name') or '', 'w': s.get('width') or 0, 'h': s.get('height') or 0,
                            'bits': 10 if '10' in pf else 8}
        elif t == 'audio':
            out['audio'].append({'i': len(out['audio']), 'codec': s.get('codec_name') or '', 'ch': s.get('channels') or 0,
                                 'lang': (s.get('tags') or {}).get('language') or ''})
    return out


def plan(pr, hevc=False, h264_10=False):
    """what to do with each stream: v in copy | hevc (copy, hvc1 tag) | h264, a in copy | aac (pure)"""
    vc = (pr.get('video') or {}).get('codec') or ''
    bits = (pr.get('video') or {}).get('bits') or 8
    if not vc or (vc in COPY_VIDEO and (bits == 8 or h264_10)):
        v = 'copy'
    elif vc == 'hevc' and hevc:
        v = 'hevc'                              # stream copy, tagged hvc1
    else:
        v = 'h264'
    return {'v': v, 'acodecs': [x['codec'] for x in pr.get('audio') or []]}


def audio_mode(codec):
    return 'copy' if codec in COPY_AUDIO else 'aac'


def probe(u):
    fp = tool('ffprobe')
    if not fp:
        raise Fail('no ffmpeg', 503)
    try:
        r = subprocess.run([fp, '-v', 'error', '-protocol_whitelist', PROTO, '-rw_timeout', '15000000',
                            '-print_format', 'json', '-show_streams', '-show_format', u],
                           capture_output=True, timeout=40, creationflags=NOWIN)
    except subprocess.TimeoutExpired:
        raise Fail('probe timeout', 504)
    if r.returncode != 0:
        raise Fail('probe failed', 502)
    return parse_probe(json.loads(r.stdout.decode('utf-8', 'replace') or '{}'))


def ff_args(u, v, a, ai, t=0.0):
    """the ffmpeg input + codec arguments (pure, without the output part)"""
    args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-protocol_whitelist', PROTO,
            '-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5', '-rw_timeout', '20000000']
    if t > 0:
        args += ['-ss', '%.3f' % t]
    args += ['-i', u, '-map', '0:v:0?', '-map', '0:a:%d?' % max(ai, 0), '-sn', '-dn']
    if v in ('copy', 'hevc'):
        args += ['-c:v', 'copy'] + (['-tag:v', 'hvc1'] if v == 'hevc' else [])     # hvc1: Safari / Edge want it in MP4
    else:
        e = encoders()
        if e.get('nvenc'):
            args += ['-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', '21', '-b:v', '0']
        else:
            args += ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21']
        args += ['-pix_fmt', 'yuv420p', '-profile:v', 'high', '-g', '96']
    if a == 'copy':
        args += ['-c:a', 'copy']
    else:
        args += ['-c:a', 'aac', '-b:a', '192k', '-ac', '2']
    return args


# ---------- HTTP

def handle(h, prefix='/media/'):
    sp = urllib.parse.urlsplit(h.path)
    rest = sp.path[sp.path.find(prefix) + len(prefix):] if prefix in sp.path else ''
    q = urllib.parse.parse_qs(sp.query)
    one = lambda k, d='': (q.get(k) or [d])[0]
    if rest == 'sign':
        if not h._guard():
            return None
        return _sign(h, one)
    if rest in ('remux', 'hls'):
        u, v, a = one('u'), one('v', 'copy'), one('a', 'copy')
        try:
            ai = int(one('ai', '0'))
            t = max(0.0, float(one('t', '0') or 0))
        except ValueError:
            return h._send(400, {'error': 'bad'})
        if v not in ('copy', 'hevc', 'h264') or a not in ('copy', 'aac') or not url_ok(u) \
                or not hmac.compare_digest(one('k'), sign(u, v, a, ai)):
            return h._send(403, {'error': 'not allowed'})
        if not available():
            return h._send(503, {'error': 'no ffmpeg'})
        return (_stream if rest == 'remux' else _hls_start)(h, u, v, a, ai, t)
    m = re.match(r'^hls/([^/]+)/([^/]+)$', rest)
    if m:
        return _hls_file(h, m.group(1), m.group(2))
    return h._send(404, {'error': 'not found'})


def _qs(u, v, a, ai):
    return 'u=' + urllib.parse.quote(u, safe='') + '&v=' + v + '&a=' + a + '&ai=' + str(ai) + '&k=' + sign(u, v, a, ai)


def _sign(h, one):
    u = one('u')
    if not url_ok(u):
        return h._send(400, {'error': 'bad url'})
    ext = getattr(h, '_external', None)
    if ext and ext() and is_inside(u):
        return h._send(403, {'error': 'inside address'})
    if not available():
        return h._send(503, {'error': 'no ffmpeg'})
    try:
        pr = probe(u)
    except Fail as e:
        return h._send(e.status, {'error': e.code})
    pl = plan(pr, hevc=one('hevc') == '1')
    try:
        ai = min(max(int(one('a', '0')), 0), max(len(pr['audio']) - 1, 0))
    except ValueError:
        ai = 0
    a = audio_mode(pl['acodecs'][ai]) if pl['acodecs'] else 'copy'
    qs = _qs(u, pl['v'], a, ai)
    return h._send(200, {'remux': 'media/remux?' + qs, 'hls': 'media/hls?' + qs, 'probe': pr,
                         'plan': {'v': pl['v'], 'a': a, 'ai': ai}, 'nvenc': bool(pl['v'] == 'h264' and encoders().get('nvenc'))})


def _busy():
    with _lock:
        _remux[:] = [p for p in _remux if p.poll() is None]
        return len(_remux) + len(_sessions) >= MAX_JOBS


def _stream(h, u, v, a, ai, t):
    _reap()
    # 11.11.0: the busy check and taking the place are one step (two players starting at once both passed _busy() and
    # ran more than MAX_JOBS ffmpeg); a Popen that fails gives the place back and answers 502 (was an unhandled error)
    slot = _Starting()
    with _lock:
        _remux[:] = [p for p in _remux if p.poll() is None]
        if len(_remux) + len(_sessions) >= MAX_JOBS:
            slot = None
        else:
            _remux.append(slot)
    if slot is None:
        return h._send(429, {'error': 'busy'})
    cmd = [tool('ffmpeg')] + ff_args(u, v, a, ai, t) + \
        ['-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4', 'pipe:1']
    try:
        p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL, creationflags=NOWIN)
    except Exception:  # noqa: BLE001 - OSError, or TypeError when ffmpeg went away
        with _lock:
            if slot in _remux:
                _remux.remove(slot)
        return h._send(502, {'error': 'ffmpeg did not start'})
    with _lock:
        _remux[_remux.index(slot)] = p
    try:
        h.send_response(200)
        h.send_header('Content-Type', 'video/mp4')
        h.send_header('Cache-Control', 'no-store')
        h.send_header('Connection', 'close')
        h._cors()
        h.end_headers()
        while True:
            chunk = p.stdout.read(65536)
            if not chunk:
                break
            h.wfile.write(chunk)
    except OSError:
        pass                                    # the player went away
    finally:
        _kill(p)
    h.close_connection = True
    return None


def _kill(p):
    try:
        if p.poll() is None:
            p.kill()
        p.wait(5)
    except (OSError, subprocess.SubprocessError):
        pass


def _reap():
    now = time.time()
    with _lock:
        dead = [s for s, x in _sessions.items() if now - x['seen'] > IDLE and not isinstance(x['p'], _Starting)]
        gone = [_sessions.pop(s) for s in dead]
    for x in gone:
        _kill(x['p'])
        shutil.rmtree(x['dir'], ignore_errors=True)


_watcher = {'t': None}


def _watch():
    """11.8.0: idle sessions were reaped only when the NEXT media request came; after the viewer closed the player
    nothing came, so ffmpeg went on transcoding the whole title and its segments stayed in the temp folder. One
    background thread now reaps every IDLE / 3 seconds while a session exists, and ends with the last one."""
    with _lock:
        t = _watcher['t']
        if t is not None and t.is_alive():
            return
        t = threading.Thread(target=_watch_loop, name='pcmedia-reaper', daemon=True)
        _watcher['t'] = t
        t.start()


def _watch_loop():
    while True:
        time.sleep(max(1.0, IDLE / 3.0))
        _reap()
        with _lock:
            if not _sessions:
                _watcher['t'] = None
                return


class _Starting(object):
    """11.8.0: the place of a session whose ffmpeg is being started (poll() None = counts as running)"""
    def poll(self):
        return None


def _hls_start(h, u, v, a, ai, t):
    _reap()
    sid = hashlib.sha256(('%s|%.0f' % (_msg(u, v, a, ai), t)).encode('utf-8')).hexdigest()[:20]
    # 11.8.0: look-up, the busy check and taking the place are one step under the lock. Two requests for the same
    # address at once (the player's retry) each started an ffmpeg in the same folder; the second replaced the first in
    # _sessions, so the first was never killed and transcoded the whole title in the background.
    busy = False
    with _lock:
        x = _sessions.get(sid)
        mine = not x
        if mine:
            _remux[:] = [p for p in _remux if p.poll() is None]
            busy = len(_remux) + len(_sessions) >= MAX_JOBS
            if not busy:
                x = {'p': _Starting(), 'dir': os.path.join(_HLS_ROOT, sid), 'seen': time.time()}
                _sessions[sid] = x
    if busy:
        return h._send(429, {'error': 'busy'})
    if mine:
        d = x['dir']
        try:
            shutil.rmtree(d, ignore_errors=True)
            os.makedirs(d)
            cmd = [tool('ffmpeg')] + ff_args(u, v, a, ai, t) + \
                ['-f', 'hls', '-hls_time', '4', '-hls_playlist_type', 'event', '-hls_segment_type', 'fmp4',
                 '-hls_fmp4_init_filename', 'init.mp4', '-hls_segment_filename', 's%d.m4s',
                 '-hls_flags', 'independent_segments+temp_file', 'index.m3u8']
            x['p'] = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL, cwd=d,
                                      creationflags=NOWIN)
        except Exception:  # noqa: BLE001 - 11.11.0: also TypeError (ffmpeg gone): the placeholder is never reaped
            with _lock:
                _sessions.pop(sid, None)
            shutil.rmtree(d, ignore_errors=True)
            return h._send(502, {'error': 'ffmpeg did not start'})
        _watch()
    idx = os.path.join(x['dir'], 'index.m3u8')
    end = time.time() + 30
    while time.time() < end and not os.path.isfile(idx):
        # 11.8.0: a second request for a session whose start failed (the first one dropped it) stopped waiting only
        # after 30 s, because the placeholder never ends
        if x['p'].poll() is not None or _sessions.get(sid) is not x:
            break
        time.sleep(0.25)
    if not os.path.isfile(idx):
        # 11.11.0: an ffmpeg that ended without a playlist (the source refused, a bad file) left its session in the table
        # for IDLE seconds: it took one of the MAX_JOBS places (three failed titles = every play 429 'busy') and a
        # retry of the same address got this 502 at once, without a new try
        with _lock:
            dead = _sessions.get(sid) is x and x['p'].poll() is not None
            if dead:
                _sessions.pop(sid, None)
        if dead:
            _kill(x['p'])
            shutil.rmtree(x['dir'], ignore_errors=True)
        return h._send(502, {'error': 'ffmpeg did not start'})
    h.send_response(302)
    h.send_header('Location', 'hls/' + sid + '/index.m3u8')
    h.send_header('Content-Length', '0')
    h._cors()
    h.end_headers()
    return None


def _hls_file(h, sid, name):
    if not SID.match(sid) or not SEG.match(name):
        return h._send(404, {'error': 'not found'})
    with _lock:
        x = _sessions.get(sid)
        if x:
            x['seen'] = time.time()
    if not x:
        return h._send(404, {'error': 'gone'})
    path = os.path.join(x['dir'], name)
    try:
        with open(path, 'rb') as f:
            data = f.read()
    except OSError:
        # 11.11.0: not there yet, or (Windows) ffmpeg renaming the new playlist over it this very moment / the session
        # reaped meanwhile: an unhandled error here dropped the connection instead of an answer the player retries
        return h._send(404, {'error': 'not yet'})
    h.send_response(200)
    h.send_header('Content-Type', 'application/vnd.apple.mpegurl' if name.endswith('.m3u8') else 'video/mp4')
    h.send_header('Content-Length', str(len(data)))
    h.send_header('Cache-Control', 'no-store')
    h._cors()
    h.end_headers()
    h.wfile.write(data)
    return None


def _shutdown():
    """11.11.0: ffmpeg is a separate process: when the server stopped (restart by the supervisor, Ctrl+C) every running
    session went on transcoding its whole title with nobody to reap it, and its segments stayed in the temp folder"""
    with _lock:
        gone = list(_sessions.values())
        _sessions.clear()
        procs = [p for p in _remux if not isinstance(p, _Starting)]
    for x in gone:
        if not isinstance(x['p'], _Starting):
            _kill(x['p'])
        shutil.rmtree(x['dir'], ignore_errors=True)
    for p in procs:
        _kill(p)


def _sweep(root=None, age=3600, now=None):
    """11.11.0: session folders left by a server that was killed (no _shutdown) are removed when the module loads"""
    root = root or _HLS_ROOT
    now = time.time() if now is None else now
    try:
        names = os.listdir(root)
    except OSError:
        return 0
    n = 0
    for name in names:
        d = os.path.join(root, name)
        try:
            if SID.match(name) and os.path.isdir(d) and now - os.path.getmtime(d) > age:
                shutil.rmtree(d, ignore_errors=True)
                n += 1
        except OSError:
            pass
    return n


atexit.register(_shutdown)
_sweep()
