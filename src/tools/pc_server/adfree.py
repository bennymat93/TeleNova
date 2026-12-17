# -*- coding: utf-8 -*-
"""Ad-free YouTube / Dailymotion for the desktop website, through the owner's PC subtitle server (nova_subs.py, port 8765).

Canonical copy lives in the repo (src/tools/pc_server/adfree.py); the running server loads the copy next to
nova_subs.py (C:\\Users\\<user>\\kodi-build\\server\\adfree.py). nova_subs.py do_GET hands every /adfree/... path here:

  GET /adfree/yt/<11-char id>   -> {"url": "adfree/relay?u=..&k=..", "direct", "mime", "title", "duration", "live", "via"}
  GET /adfree/dm/<id>           -> same shape (Dailymotion)
  GET /adfree/relay?u=<url>&k=<sig>  -> the bytes of <url> (Range passed through); an HLS playlist comes back with
                                        every address rewritten to this relay (relative, so it works through a tunnel)
Errors: {"error": <code>} with 400 bad_id | 404 no_stream | 403 login / protected / geo / gone | 502 net.

Why: the stream addresses (googlevideo.com /ip/..., dmcdn.net) are locked to the IP that asked and send no CORS for our
page, so a desktop browser (hls.js) cannot read them. The PC asks from its own IP and relays the bytes. The streams carry
no ads (ads are added only by YouTube's / Dailymotion's own players). Resolve: yt-dlp when installed, else the innertube
IOS client (unciphered hlsManifestUrl, no key), Dailymotion's public metadata. Only a URL this process signed is relayed
(HMAC, secret per process), and only to the stream hosts: never an open proxy. Resolve routes need the server's guard
(home network / tailnet / token); the relay is protected by the signature (hls.js cannot add the token header).
Python 3.8+.
"""
import hashlib
import hmac
import json
import os
import re
import threading
import time
import urllib.parse

import requests

SECRET = os.urandom(16)
YT_ID = re.compile(r'^[A-Za-z0-9_-]{11}$')
DM_ID = re.compile(r'^[a-z0-9]{5,12}$', re.I)
RELAY_HOSTS = re.compile(r'(^|\.)(googlevideo\.com|dmcdn\.net|dailymotion\.com|dmcdn\.com)$', re.I)
YT_PLAYER = 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false'
YT_CLIENT = {'clientName': 'IOS', 'clientVersion': '20.10.4', 'deviceMake': 'Apple', 'deviceModel': 'iPhone16,2',
             'osName': 'iPhone', 'osVersion': '18.3.2.22D82', 'hl': 'en', 'gl': 'US'}
YT_UA = 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)'
BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
DM_META = 'https://www.dailymotion.com/player/metadata/video/'
TTL = 20 * 60
_cache = {}
_lock = threading.Lock()


class Fail(Exception):
    def __init__(self, code, status=400):
        Exception.__init__(self, code)
        self.code, self.status = code, status


def sign(u):
    return hmac.new(SECRET, u.encode('utf-8'), hashlib.sha256).hexdigest()[:32]


def relay_path(u):
    """relative to /adfree/ (a playlist served from /adfree/relay resolves it to the same relay)"""
    return 'relay?u=' + urllib.parse.quote(u, safe='') + '&k=' + sign(u)


def host_ok(u):
    try:
        p = urllib.parse.urlsplit(u)
    except ValueError:
        return False
    return p.scheme == 'https' and not p.username and not p.password and bool(RELAY_HOSTS.search(p.hostname or ''))


_URI_ATTR = re.compile(r'URI="([^"]+)"')


def rewrite_m3u8(text, base):
    """every address of an HLS playlist (lines and URI="..." attributes) -> this relay"""
    out = []
    for line in text.splitlines():
        s = line.strip()
        if s and not s.startswith('#'):
            line = relay_path(urllib.parse.urljoin(base, s))
        elif s.startswith('#') and 'URI="' in s:
            line = _URI_ATTR.sub(lambda m: 'URI="' + relay_path(urllib.parse.urljoin(base, m.group(1))) + '"', line)
        out.append(line)
    return '\n'.join(out) + '\n'


# ---------- resolve

def yt_parse(j):
    ps = (j or {}).get('playabilityStatus') or {}
    st = str(ps.get('status') or '')
    if st and st != 'OK':
        raise Fail('login' if st in ('LOGIN_REQUIRED', 'AGE_CHECK_REQUIRED') else 'unplayable', 403)
    sd = j.get('streamingData') or {}
    if sd.get('drmFamilies') or sd.get('licenseInfos'):
        raise Fail('protected', 403)
    hls = str(sd.get('hlsManifestUrl') or '')
    vd = j.get('videoDetails') or {}
    meta = {'title': str(vd.get('title') or ''), 'duration': int(vd.get('lengthSeconds') or 0), 'live': bool(vd.get('isLive'))}
    if hls.startswith('https://manifest.googlevideo.com/'):
        return dict(meta, direct=hls, mime='application/vnd.apple.mpegurl')
    # no HLS master for this video: the progressive mp4 (itag 18 / 22: picture + sound in one file) when given
    for f in sd.get('formats') or []:
        if f.get('itag') in (22, 18) and str(f.get('url') or '').startswith('https://') and not f.get('drmFamilies'):
            return dict(meta, direct=str(f['url']), mime='video/mp4')
    raise Fail('no_stream', 404)


def _yt_dlp(vid):
    try:
        import yt_dlp  # noqa: optional
    except ImportError:
        return None
    opts = {'quiet': True, 'no_warnings': True, 'skip_download': True, 'noplaylist': True,
            'format': 'best[protocol^=m3u8][vcodec!=none][acodec!=none]/best[ext=mp4][vcodec!=none][acodec!=none]'}
    try:
        with yt_dlp.YoutubeDL(opts) as y:
            i = y.extract_info('https://www.youtube.com/watch?v=' + vid, download=False)
    except Exception:
        return None
    u = str(i.get('manifest_url') if str(i.get('protocol', '')).startswith('m3u8') and i.get('manifest_url') else i.get('url') or '')
    if not u.startswith('https://'):
        return None
    return {'title': str(i.get('title') or ''), 'duration': int(i.get('duration') or 0), 'live': bool(i.get('is_live')),
            'direct': u, 'mime': 'application/vnd.apple.mpegurl' if '.m3u8' in u or 'manifest' in u else 'video/mp4', 'via': 'yt-dlp'}


def yt_resolve(vid, http=requests):
    if not YT_ID.match(vid or ''):
        raise Fail('bad_id')
    got = _yt_dlp(vid) if http is requests else None
    if got:
        return got
    body = {'context': {'client': YT_CLIENT}, 'videoId': vid, 'contentCheckOk': True, 'racyCheckOk': True}
    try:
        r = http.post(YT_PLAYER, json=body, timeout=12, headers={'User-Agent': YT_UA, 'X-YouTube-Client-Name': '5',
                                                                    'X-YouTube-Client-Version': YT_CLIENT['clientVersion']})
        j = r.json()
    except Exception:
        raise Fail('net', 502)
    return dict(yt_parse(j), via='innertube')


def dm_parse(j):
    if not isinstance(j, dict):
        raise Fail('bad_answer', 502)
    e = j.get('error')
    if e:
        code = str(e.get('code') or '') if isinstance(e, dict) else ''
        raise Fail({'DM007': 'geo', 'DM008': 'geo', 'DM010': 'gone', 'DM002': 'gone'}.get(code, 'unplayable'), 403)
    q = (j.get('qualities') or {}).get('auto') or []
    u = str((q[0] or {}).get('url') or '') if q else ''
    if not u.startswith('https://'):
        raise Fail('no_stream', 404)
    return {'title': str(j.get('title') or ''), 'duration': int(j.get('duration') or 0), 'live': bool(j.get('mode') == 'live'),
            'direct': u, 'mime': 'application/vnd.apple.mpegurl', 'via': 'dm-meta'}


def dm_resolve(vid, http=requests):
    if not DM_ID.match(vid or ''):
        raise Fail('bad_id')
    try:
        j = http.get(DM_META + vid, timeout=12, headers={'User-Agent': BROWSER_UA, 'Referer': 'https://www.dailymotion.com/'}).json()
    except Exception:
        raise Fail('net', 502)
    return dm_parse(j)


def resolve(kind, vid, http=requests):
    key = kind + ':' + vid
    with _lock:
        hit = _cache.get(key)
        if hit and time.time() - hit[0] < TTL:
            return hit[1]
    res = (yt_resolve if kind == 'yt' else dm_resolve)(vid, http)
    res = dict(res, url='adfree/' + relay_path(res['direct']))
    with _lock:
        now = time.time()
        # 11.8.0: every video ever asked stayed in memory for the life of the server; ended entries now go
        for k in [k for k, v in _cache.items() if now - v[0] >= TTL]:
            del _cache[k]
        _cache[key] = (now, res)
    return res


def up_headers(u):
    # 11.11.0: identity: requests asks for gzip by default and iter_content() hands on the UNPACKED bytes, while the
    # upstream Content-Length / Content-Range (of the packed bytes) were passed to the player: a wrong length
    h = {'User-Agent': BROWSER_UA, 'Accept-Encoding': 'identity'}
    host = (urllib.parse.urlsplit(u).hostname or '').lower()
    if host.endswith('googlevideo.com'):
        h['User-Agent'] = YT_UA
    elif host.endswith('dailymotion.com'):
        h.update({'Referer': 'https://www.dailymotion.com/', 'Origin': 'https://www.dailymotion.com', 'Accept': '*/*'})
    return h


# ---------- HTTP (h = nova_subs.Handler)

def handle(h):
    sp = urllib.parse.urlsplit(h.path)
    p = sp.path.strip('/').split('/')
    if p == ['adfree', 'relay']:
        return _relay(h, urllib.parse.parse_qs(sp.query))
    if len(p) >= 2 and p[1] == 'media':       # 15/12: PC remux / HLS (pcmedia.py guards its own sign route)
        import pcmedia
        return pcmedia.handle(h, '/adfree/media/')
    if not h._guard():
        return None
    if len(p) == 3 and p[1] in ('yt', 'dm'):
        try:
            return h._send(200, resolve(p[1], p[2]))
        except Fail as e:
            return h._send(e.status, {'error': e.code})
    return h._send(404, {'error': 'not found'})


def _relay(h, q):
    u = (q.get('u') or [''])[0]
    k = (q.get('k') or [''])[0]
    if not u or not hmac.compare_digest(k, sign(u)) or not host_ok(u):
        return h._send(403, {'error': 'not allowed'})
    hd = up_headers(u)
    rg = h.headers.get('Range')
    if rg and re.match(r'^bytes=\d*-\d*$', rg.strip()):
        hd['Range'] = rg.strip()
    tries = 2 if 'cdndirector.dailymotion.com' in u else 1      # its master refuses now and then: one fresh retry
    r = None
    for _ in range(tries):
        if r is not None:
            r.close()                           # 11.8.0: a refused first answer (stream=True) kept its connection open
        try:
            r = requests.get(u, headers=hd, timeout=20, stream=True, allow_redirects=True)
        except requests.RequestException:
            r = None
            continue
        if r.status_code < 400:
            break
    if r is None:
        return h._send(502, {'error': 'net'})
    try:
        ctype = r.headers.get('Content-Type') or 'application/octet-stream'
        if r.status_code < 400 and ('mpegurl' in ctype.lower() or '.m3u8' in urllib.parse.urlsplit(r.url).path):
            data = rewrite_m3u8(r.content.decode('utf-8', 'replace'), r.url).encode('utf-8')
            h.send_response(200)
            h.send_header('Content-Type', 'application/vnd.apple.mpegurl')
            h.send_header('Content-Length', str(len(data)))
            h.send_header('Cache-Control', 'no-store')
            h._cors()
            h.end_headers()
            return h.wfile.write(data)
        h.send_response(r.status_code)
        for name in ('Content-Type', 'Content-Length', 'Content-Range', 'Accept-Ranges'):
            if r.headers.get(name):
                h.send_header(name, r.headers[name])
        h.send_header('Cache-Control', 'no-store')
        h._cors()
        h.end_headers()
        for chunk in r.iter_content(65536):
            h.wfile.write(chunk)
    except (requests.RequestException, OSError):
        return None
    finally:
        r.close()
    return None


def _self_test():
    print(json.dumps(resolve('yt', 'dQw4w9WgXcQ'), indent=1)[:400])


if __name__ == '__main__':
    _self_test()
