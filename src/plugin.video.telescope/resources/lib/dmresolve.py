# -*- coding: utf-8 -*-
"""11.1.x: Dailymotion without the third-party add-on and without ads (docs/DAILYMOTION.md).

The public player metadata (https://www.dailymotion.com/player/metadata/video/<id>, the same address yt-dlp and the
official Kodi add-on read; no key, no login) lists qualities.auto = one HLS master on cdndirector.dailymotion.com.
That master answers only a request that looks like Dailymotion's own player (Referer / Origin www.dailymotion.com and
a browser User-Agent), and even then now and then says 403 E005: the master is fetched here (with one fresh metadata
retry), and Kodi gets ONE variant playlist on *.dmcdn.net, which needs no headers. Ads are added only by
Dailymotion's web player (IMA), never in the stream, so playing the stream ourselves has none.
Nothing is defeated: a video with protected_delivery / a password / geo block is reported, not worked around.
Python 3.8; network through urllib only (testable with a fake `get`)."""
import json
import re
import time
import zlib

try:                                    # Python 3
    from urllib.request import Request, urlopen
    from urllib.parse import urljoin, urlencode
except ImportError:                     # pragma: no cover
    Request = urlopen = urljoin = urlencode = None

ID_RX = re.compile(r'^[a-z0-9]{5,12}$', re.I)
META = 'https://www.dailymotion.com/player/metadata/video/%s?app=com.dailymotion.neon'
UA = ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) '
      'Chrome/131.0.0.0 Safari/537.36')
MASTER_HEADERS = {'User-Agent': UA, 'Referer': 'https://www.dailymotion.com/', 'Origin': 'https://www.dailymotion.com',
                  'Accept': '*/*', 'Accept-Language': 'en-US,en;q=0.9'}
# E005 also judges the request's shape (checked live 2026-12-14: urllib with only the three headers above = 0/3,
# with Accept + Accept-Encoding + Connection like a browser / requests = 3/3)
WIRE = {'Accept-Encoding': 'gzip, deflate', 'Connection': 'keep-alive'}
TTL = 600                               # the signed master lives longer; 10 min is safe and saves the round trip
_cache = {}                             # id -> (time, result)


class DMError(Exception):
    def __init__(self, reason, text=''):
        Exception.__init__(self, reason)
        self.reason = reason
        self.text = text


def valid_id(vid):
    return bool(ID_RX.match(str(vid or '')))


def parse_meta(j):
    """metadata JSON -> {'hls', 'title', 'duration', 'live'}; raises DMError(reason) when it cannot play"""
    if not isinstance(j, dict):
        raise DMError('bad_answer')
    err = j.get('error')
    if err:
        code = str(err.get('code') or '')
        # DM007 = geo block (yt-dlp's extractor); 404 = no such video (checked live 2026-12-14); else denied
        reason = {'DM007': 'geo', '404': 'gone'}.get(code, 'denied')
        raise DMError(reason, str(err.get('title') or err.get('message') or err.get('raw_message') or ''))
    if j.get('is_password_protected'):
        raise DMError('password')
    if j.get('protected_delivery'):
        raise DMError('protected')       # DRM-style delivery: not played (never defeated)
    hls = ''
    for m in ((j.get('qualities') or {}).get('auto') or []):
        if isinstance(m, dict) and 'mpegurl' in str(m.get('type') or '').lower() and str(m.get('url') or '').startswith('https://'):
            hls = m['url']
            break
    if not hls:
        raise DMError('no_stream')
    return {'hls': hls, 'title': str(j.get('title') or ''), 'duration': int(j.get('duration') or 0),
            'live': str(j.get('stream_type') or '') == 'live' or bool(j.get('mode') == 'live')}


def parse_master(text, base):
    """master playlist -> [{'url', 'bw', 'h', 'name'}], highest first (relative addresses resolved)"""
    out, info = [], None
    for line in str(text or '').splitlines():
        line = line.strip()
        if line.startswith('#EXT-X-STREAM-INF:'):
            a = line[18:]
            bw = re.search(r'(?:^|,)BANDWIDTH=(\d+)', a)
            res = re.search(r'RESOLUTION=\d+x(\d+)', a)
            nm = re.search(r'NAME="([^"]*)"', a)
            info = {'bw': int(bw.group(1)) if bw else 0, 'h': int(res.group(1)) if res else 0, 'name': nm.group(1) if nm else ''}
        elif line and not line.startswith('#') and info is not None:
            info['url'] = urljoin(base, line.split('#', 1)[0])
            out.append(info)
            info = None
    out.sort(key=lambda v: (v['h'], v['bw']), reverse=True)
    return out


def pick(variants, max_h=1080):
    """the best variant not above max_h (else the lowest)"""
    if not variants:
        return None
    for v in variants:
        if not max_h or v['h'] <= max_h:
            return v
    return variants[-1]


def _get(url, headers, timeout):
    h = dict(WIRE)
    h.update(headers)
    r = urlopen(Request(url, headers=h), timeout=timeout)
    body = r.read()
    if (r.headers.get('Content-Encoding') or '').lower() == 'gzip':
        body = zlib.decompress(body, 16 + zlib.MAX_WBITS)
    elif (r.headers.get('Content-Encoding') or '').lower() == 'deflate':
        body = zlib.decompress(body)
    return r.getcode(), body.decode('utf-8', 'replace')


def resolve(vid, get=None, max_h=1080, now=None, timeout=8):
    """id -> {'url' (variant on dmcdn, no headers), 'master', 'variants', 'title', 'duration', 'live'};
    raises DMError. get(url, headers, timeout) -> (status, text) (urllib by default; a fake in the tests)."""
    if not valid_id(vid):
        raise DMError('bad_id')
    get = get or _get
    t = time.time() if now is None else now
    hit = _cache.get(vid)
    if hit and t - hit[0] < TTL:
        return hit[1]
    last = 'master_403'
    for _ in range(2):                  # E005 comes and goes: a second, fresh metadata + master
        try:
            st, body = get(META % vid, {'User-Agent': UA, 'Accept': 'application/json, */*'}, timeout)
        except Exception as e:          # HTTPError carries the JSON error too
            st, body = getattr(e, 'code', 0), _body_of(e)
            if not st:                  # 11.13.0: no answer at all (offline / DNS / timeout) was reported as 'no_stream'
                last = 'net'
                continue
        try:
            meta = parse_meta(json.loads(body))
        except ValueError:
            raise DMError('bad_answer')
        try:
            st, text = get(meta['hls'], MASTER_HEADERS, timeout)
        except Exception as e:
            st, text = getattr(e, 'code', 0), ''
        if st == 200 and '#EXTM3U' in text:
            variants = parse_master(text, meta['hls'])
            v = pick(variants, max_h)
            res = dict(meta, master=meta['hls'], variants=variants, url=v['url'] if v else meta['hls'])
            _cache[vid] = (t, res)
            return res
        last = 'master_%s' % (st or 'net')
    raise DMError(last)


# 11.13.0: the viewer saw the bare reason ('no_stream', 'master_403') in the notification - now a sentence
TEXT = {
    'geo': (u'הסרטון חסום במדינה שלך', 'This video is blocked in your country', u'Видео заблокировано в вашей стране'),
    'gone': (u'הסרטון כבר לא קיים', 'This video no longer exists', u'Этого видео больше нет'),
    'denied': (u'Dailymotion לא מאפשר לנגן את הסרטון', 'Dailymotion does not allow this video to play',
               u'Dailymotion не разрешает воспроизвести это видео'),
    'password': (u'הסרטון נעול בסיסמה', 'This video is locked with a password', u'Видео защищено паролем'),
    'protected': (u'הסרטון מוגן ולא מתנגן כאן', 'This video is protected and does not play here',
                  u'Видео защищено и здесь не воспроизводится'),
    'no_stream': (u'אין לסרטון הזה זרם לניגון', 'This video has no stream to play', u'У этого видео нет потока для просмотра'),
    'bad_id': (u'הקישור לסרטון לא תקין', 'The video link is not valid', u'Ссылка на видео неверна'),
    'bad_answer': (u'Dailymotion ענה תשובה לא קריאה', 'Dailymotion sent an unreadable answer', u'Dailymotion прислал непонятный ответ'),
    'net': (u'אין חיבור ל-Dailymotion', 'No connection to Dailymotion', u'Нет связи с Dailymotion'),
    'master': (u'Dailymotion לא מסר את הזרם כרגע - נסה שוב בעוד רגע', 'Dailymotion did not hand out the stream just now - try again in a moment',
               u'Dailymotion сейчас не выдал поток - попробуйте через минуту'),
}


def text(reason, lang='en'):
    """11.13.0: a DMError reason -> one sentence in he / en / ru ('master_403' and the like share one)"""
    r = str(reason or '')
    row = TEXT.get('master' if r.startswith('master_') else r) or TEXT['no_stream']
    return row[{'he': 0, 'ru': 2}.get(lang, 1)]


def _body_of(e):
    try:
        return e.read().decode('utf-8', 'replace')
    except Exception:
        return '{}'


def kodi_master(res):
    """the master with its headers in Kodi's 'url|headers' form (adaptive with inputstream.adaptive)"""
    return res['master'] + '|' + urlencode(MASTER_HEADERS)
