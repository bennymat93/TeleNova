# -*- coding: utf-8 -*-
"""TeleNova V7.1 - "My sources" (HANDOFF 4ט2) for Kodi nova. Same model, detection, score formula, counts and
totals as web/mysources.js (shared vectors in src/qa/web/mysources/). The pure core imports nothing from Kodi so
src/qa/t_mysources.py runs it standalone; the screens (route()) import xbmc lazily.

Boundaries: nothing bundled or suggested, no indexers; a low score never blocks adding; tokens / Xtream passwords
live only in mysources_tokens.json (never synced, never logged, never inside a list row). Every number about a source
comes from srcstat.py (the counting model) and srcscan.py (the check). Python 3.8.
"""
import json
import re
import threading
import time

try:                                    # py3 only add-on; the urllib import is lazy-safe for tests
    from urllib.parse import unquote, urljoin, urlparse
except ImportError:                     # pragma: no cover
    unquote = urljoin = urlparse = None
try:
    from . import drives
except ImportError:                     # the unit tests load this file alone
    import drives

try:
    from . import m3ulib, srcscan, srcstat     # m3ulib: the playlist / guide reader shared with iptv.py
except ImportError:                     # t_mysources.py loads this file alone
    import m3ulib
    import srcscan
    import srcstat

TYPES = ('stremio', 'm3u', 'xtream', 'xmltv', 'tg', 'radio', 'direct', 'dir', 'rss', 'json_catalog', 'json_list',
         'list', 'jellyfin', 'emby', 'plex', 'drive')
KINDS = ('movie', 'series', 'live', 'radio', 'other')
CONTENTS = ('movie', 'series', 'live', 'radio', 'mixed')
FACADE = {'stremio': 'stremio_servers', 'm3u': 'iptv.json', 'xtream': 'iptv.json', 'xmltv': 'epg', 'tg': 'pinned_chats',
          'radio': 'radio.json'}
LOGICAL = {'stremio': 'stremio', 'm3u': 'iptv', 'xtream': 'iptv', 'xmltv': 'epg', 'tg': 'tg', 'radio': 'radio'}
NEEDS_TOKEN = {'jellyfin': 'token', 'emby': 'token', 'plex': 'token', 'xtream': 'userpass'}
LIM = {'item_s': 6.0, 'rows': 3000, 'dir_links': 300, 'dir_depth': 2}
FILE, TOKENS_FILE = 'mysources.json', 'mysources_tokens.json'
LOCAL_FILE, STASH_FILE = 'mysources_local.json', 'mysources_stash.json'   # this device only (not in autosync.FILES)
MEDIA_RX = re.compile(r'\.(mp4|mkv|avi|mov|m4v|webm|ts|m2ts|mpg|mpeg|wmv|flv|m3u8|mp3|aac|m4a|flac|ogg|opus|wav)(\?|#|$)', re.I)
AUDIO_RX = re.compile(r'\.(mp3|aac|m4a|flac|ogg|opus|wav)(\?|#|$)', re.I)
SECRET_KEYS = re.compile(r'^(username|user|password|pass|pwd|token|api_key|apikey|x-plex-token|x-emby-token)=', re.I)


def _s(v):
    return '' if v is None else str(v)


def host_of(u):
    m = re.match(r'^[a-z][a-z0-9+.-]*://([^/?#]+)', _s(u), re.I)
    return re.sub(r'^[^@]*@', '', m.group(1)).lower() if m else ''


def redact(u):
    s = _s(u)
    m = re.match(r'^([a-z][a-z0-9+.-]*)://([^/?#]+)([^?#]*)', s, re.I)
    if not m:
        return re.sub(r'[?#].*$', '', s)[:80]
    path = '/'.join('*' if re.search(r'\d{3,}|[A-Za-z0-9_-]{24,}', p) else p for p in m.group(3).split('/'))
    return m.group(1).lower() + '://' + re.sub(r'^[^@]*@', '', m.group(2)).lower() + path


def norm_url(u):
    s = re.sub(r'^stremio://', 'https://', _s(u).strip(), flags=re.I)
    return re.sub(r'/+$', '', re.sub(r'#.*$', '', s)).lower()


def addon_base(u):
    s = re.sub(r'^stremio://', 'https://', _s(u).strip(), flags=re.I)
    if not re.match(r'^https?://', s, re.I):
        return ''
    s = re.sub(r'[?#].*$', '', s)
    s = re.sub(r'/manifest\.json$', '', s, flags=re.I)
    return re.sub(r'/+$', '', s)


def strip_secrets(u):
    s = re.sub(r'^([a-z][a-z0-9+.-]*://)[^@/?#]*@', r'\1', _s(u), flags=re.I)
    m = re.match(r'^([^?#]*)(\?[^#]*)?(#.*)?$', s, re.S)
    if not m or not m.group(2):
        return s
    kept = [kv for kv in m.group(2)[1:].split('&') if kv and not SECRET_KEYS.match(kv)]
    return m.group(1) + ('?' + '&'.join(kept) if kept else '') + (m.group(3) or '')


# ---------------------------------------------------------------- detection (mirrors detectInput / detectContent)
def detect_input(raw):
    s = _s(raw).strip()
    if not s:
        return {'type': '', 'why': 'empty'}
    if re.search(r'[\n\r]', s) or re.match(r'^(#EXTM3U|#EXTINF|<\?xml|<tv[\s>]|<rss|<feed|[\[{])', s, re.I):
        d = detect_content(text=s)
        d.update({'text': s, 'pasted': True})
        return d
    m = re.match(r'^@([A-Za-z][A-Za-z0-9_]{3,31})$', s)
    if m:
        return {'type': 'tg', 'url': 'https://t.me/' + m.group(1), 'name': m.group(1), 'why': 'tg_at'}
    m = re.match(r'^(?:https?://)?(?:t\.me|telegram\.me|telegram\.dog)/(\+[A-Za-z0-9_-]+|joinchat/[A-Za-z0-9_-]+|s/[A-Za-z][A-Za-z0-9_]{3,31}|[A-Za-z][A-Za-z0-9_]{3,31})(?:/\d+)?/?$', s, re.I)
    if m:
        cid = re.sub(r'^s/', '', m.group(1))
        inv = bool(re.match(r'^\+|^joinchat', cid, re.I))
        return {'type': 'tg', 'url': 'https://t.me/' + cid, 'name': '' if inv else cid, 'invite': inv, 'why': 'tg_link'}
    d = drives.parse(s if re.match(r'^https?://', s, re.I) else 'https://' + s)      # V10 DRIVES: a cloud drive link
    if d and d['drive'] != 'rdhost' and not drives.FEED.search(d.get('name') or ''):
        if re.match(r'^https?://[^/]+/(uc|download)\?', s, re.I):          # a download address: it may be a channel list, the content decides
            return {'type': 'drive', 'url': s, 'name': drives.NAMES[d['drive']], 'why': 'drive', 'hint': True}
        return {'type': 'drive', 'url': d['url'], 'name': d.get('name') or drives.NAMES[d['drive']], 'why': 'drive'}
    if re.match(r'^stremio://', s, re.I) or re.search(r'/manifest\.json(\?.*)?$', s, re.I):
        base = addon_base(s)
        if base:
            return {'type': 'stremio', 'url': base, 'why': 'manifest'}
    if not re.match(r'^https?://', s, re.I):
        if m3ulib.STREAM.match(s):                      # rtmp / rtsp / udp: the address itself is one live channel
            return {'type': 'm3u', 'url': s, 'why': 'stream'}
        m = re.match(r'^(\d{1,3}(?:\.\d{1,3}){3}|localhost|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})(:\d+)?([/?].*)?$', s, re.I)
        if m:                                           # no scheme: a home address or a port of its own is http
            plain = re.match(r'^[\d.]+$|^localhost$', m.group(1), re.I) or (m.group(2) or ':443') not in (':443', ':8443')
            d = detect_input(('http://' if plain else 'https://') + s)
            d['fixed'] = 'http' if plain else 'https'
            return d
        return {'type': '', 'why': 'not_url'}

    def out(d):
        if re.match(r'^http://', s, re.I):
            d['mixed'] = True
        # the address alone only hints (a stream called ch11.m3u8, a list under /epg/): the content decides when it can
        # be read (add_flow)
        if d.get('type') in ('m3u', 'xmltv', 'radio', 'direct') and not AUDIO_RX.search(s) and not re.search(
                r'\.(m3u|xml|xml\.gz|mp4|mkv|avi|mov|m4v|webm|m2ts|mpg|mpeg|wmv|flv)(\?|$)', s, re.I):
            d['hint'] = True
        return d
    if m3ulib.is_portal(s):
        return {'type': '', 'url': s, 'why': 'portal'}
    m = re.match(r'^(https?://[^/?#]+)(?:/[^?#]*)?/(?:get|player_api)\.php\?([^#]*)$', s, re.I)
    if m:
        q = {}
        for kv in m.group(2).split('&'):
            if '=' in kv:
                k, v = kv.split('=', 1)
                q[k.lower()] = unquote(v.replace('+', ' '))
        if q.get('username') and q.get('password'):
            return out({'type': 'xtream', 'url': m.group(1), 'user': q['username'], 'pass': q['password'], 'why': 'xtream'})
    if re.search(r':32400(/|$)|\.plex\.direct|app\.plex\.tv', s, re.I):
        return out({'type': 'plex', 'url': re.sub(r'/web/.*$', '', re.sub(r'[?#].*$', '', s)), 'needs': 'token', 'why': 'plex'})
    if re.search(r'/emby(/|$)', s, re.I):
        return out({'type': 'emby', 'url': re.sub(r'/emby(/.*)?$', '/emby', re.sub(r'[?#].*$', '', s), flags=re.I), 'needs': 'token', 'why': 'emby'})
    if re.search(r'/web/index\.html|/System/Info/Public', s, re.I):
        return out({'type': 'jellyfin', 'url': re.sub(r'/(web/index\.html|System/Info/Public).*$', '', re.sub(r'[?#].*$', '', s), flags=re.I), 'needs': 'token', 'why': 'jellyfin'})
    if re.search(r'\.(m3u8?)(\?|$)', s, re.I) and not re.search(r'/(hls|live|playlist|index|master|chunklist)[^/]*\.m3u8', s, re.I):
        return out({'type': 'm3u', 'url': s, 'why': 'ext_m3u'})
    if re.search(r'\.xml(\.gz)?(\?|$)|xmltv|epg', s, re.I) and not re.search(r'\.m3u', s, re.I):
        return out({'type': 'xmltv', 'url': s, 'why': 'ext_xml'})
    if re.search(r'\.(rss|atom)(\?|$)|/feed/?$|/rss/?$', s, re.I):
        return out({'type': 'rss', 'url': s, 'why': 'ext_rss'})
    if AUDIO_RX.search(s) or re.search(r'/(stream|listen|live)(\.mp3|\.aac)?$|icecast|shoutcast|:8000/|:8080/stream', s, re.I):
        return out({'type': 'radio', 'url': s, 'why': 'ext_audio'})
    if MEDIA_RX.search(s):
        return out({'type': 'direct', 'url': s, 'why': 'ext_video'})
    return out({'type': '', 'url': s, 'why': 'sniff'})


def detect_content(text='', content_type='', status=0, headers=None):
    ct = _s(content_type).lower()
    h = dict((k.lower(), v) for k, v in (headers or {}).items())
    t = _s(text).lstrip('﻿')[:65536].strip()
    if status == 207:
        return {'type': 'dir', 'why': 'webdav'}
    if ct.startswith('audio/') or h.get('icy-name') or h.get('icy-br') or h.get('icy-metaint'):
        return {'type': 'radio', 'why': 'ct_audio'}
    if ct.startswith('video/'):
        return {'type': 'direct', 'why': 'ct_video'}
    if re.match(r'^#EXTM3U', t, re.I):
        if m3ulib.is_hls(t):
            return {'type': 'direct', 'why': 'hls'}
        return {'type': 'm3u', 'why': 'extm3u'}
    if m3ulib.looks_list(t):
        return {'type': 'm3u', 'why': 'extinf'}
    if re.match(r'^(<\?xml[^>]*>\s*)?(<!DOCTYPE[^>]*>\s*)?<tv[\s>]', t, re.I):
        return {'type': 'xmltv', 'why': 'tv_tag'}
    if re.search(r'<rss[\s>]', t, re.I) or re.search(r'<feed[\s>].*xmlns=["\']http://www\.w3\.org/2005/Atom', t, re.I | re.S):
        audio = bool(re.search(r'<enclosure[^>]+type=["\']audio/', t, re.I))
        return {'type': 'rss', 'podcast': audio, 'content': 'radio' if audio else 'mixed', 'why': 'rss'}
    if t[:1] in ('[', '{'):
        try:
            j = json.loads(text)
        except ValueError:
            j = None
        if isinstance(j, dict) and (isinstance(j.get('streams'), list) or isinstance(j.get('metas'), list)):
            return {'type': 'json_catalog', 'why': 'json_streams'}
        if isinstance(j, dict) and j.get('id') and isinstance(j.get('resources'), list):
            return {'type': 'stremio', 'why': 'json_manifest'}
        if isinstance(j, dict) and re.search('jellyfin', _s(j.get('ProductName')), re.I):
            return {'type': 'jellyfin', 'needs': 'token', 'why': 'jf_info'}
        arr = j if isinstance(j, list) else (j.get('items') if isinstance(j, dict) and isinstance(j.get('items'), list) else None)
        if arr and len([x for x in arr if isinstance(x, dict) and (x.get('url') or x.get('link'))]) >= min(3, len(arr)):
            return {'type': 'json_list', 'why': 'json_array'}
        return {'type': '', 'why': 'json_unknown'}
    if re.search(r'<html|<!doctype html', t, re.I):
        if re.search(r'<title>\s*Index of|<h1>\s*Index of', t, re.I):
            return {'type': 'dir', 'why': 'index_of'}
        if len(re.findall(r'<a\s[^>]*href=["\'][^"\']+\.(mp4|mkv|avi|mov|m4v|webm|ts|mp3|aac|m4a|flac|ogg)["\']', t, re.I)) > 3:
            return {'type': 'dir', 'why': 'media_links'}
        return {'type': '', 'why': 'web_page'}
    lines = [l.strip() for l in t.splitlines() if l.strip()]
    urls = [l for l in lines if re.match(r'^https?://\S+$', l, re.I)]
    if urls and len(urls) >= max(1, len(lines) * 0.6):
        return {'type': 'list', 'why': 'url_lines'}
    return {'type': '', 'why': 'unknown'}


# ---------------------------------------------------------------- parsing
def kind_of_name(name, url, hint=''):
    n = _s(name) + ' ' + _s(url)
    if hint == 'radio' or AUDIO_RX.search(_s(url)):
        return 'radio'
    if re.search(r'/series/|\bS\d{1,2}\s?E\d{1,3}\b|\b\d{1,2}x\d{2}\b|עונה|פרק\s*\d', n, re.I):
        return 'series'
    if re.search(r'/movie/|\b(19|20)\d{2}\b.*\.(mp4|mkv|avi)|\b(1080p|720p|2160p|BluRay|WEB-?DL|BRRip)\b', n, re.I):
        return 'movie'
    if re.search(r'\.(m3u8|ts)(\?|$)|/live/', _s(url), re.I):
        return 'live'
    return hint if hint in KINDS else 'other'


def _url_with_options(c):
    """#EXTVLCOPT user-agent / referrer of a listed channel join its address (url|Header=value): a row has no options"""
    url = c['url']
    if '|' in url or not url.lower().startswith('http'):
        return url
    from urllib.parse import quote
    h = {}
    for o in c['opts']:
        k, _, v = o.split(':', 1)[-1].partition('=')
        h[k.strip().lower()] = v.strip()
    add = [(n, h.get(k)) for n, k in (('User-Agent', 'http-user-agent'), ('Referer', 'http-referrer')) if h.get(k)]
    return url + ('|' + '&'.join('%s=%s' % (n, quote(v, safe='')) for n, v in add) if add else '')


def parse_m3u(text, base='', limit=None):
    """-> rows {name, url, kind, group[, logo][, attrs]}, at most LIM['rows'] of them"""
    out = []
    for c in m3ulib.parse(text, base)[1][:limit or LIM['rows']]:
        a, url = c['attrs'], _url_with_options(c)
        typ, real = a.get('tvg-type', ''), url.split('|')[0]
        if re.match(r'^movies?$', typ, re.I) or re.search(r'/movie/', real, re.I):
            kind = 'movie'
        elif re.match(r'^series$', typ, re.I) or re.search(r'/series/', real, re.I):
            kind = 'series'
        elif re.match(r'^(true|1|yes)$', a.get('radio', ''), re.I) or re.search('radio', typ + ' ' + c['group'], re.I) or AUDIO_RX.search(real):
            kind = 'radio'
        elif c['dur'] in (-1, 0):
            if re.search(r'\bS\d{1,2}\s?E\d{1,3}\b', c['name'], re.I):
                kind = 'series'
            elif re.search(r'vod|movie|סרט', c['group'], re.I):
                kind = 'movie'
            else:
                kind = 'live'
        else:
            kind = kind_of_name(c['name'], real)
        row = {'name': c['name'], 'url': url, 'kind': kind, 'group': c['group']}
        if a.get('tvg-logo'):
            row['logo'] = a['tvg-logo']
        keep = m3ulib.row_attrs(a)
        if keep:
            row['attrs'] = keep
        out.append(row)
    return out


def count_m3u(text):
    return len(m3ulib.parse(text)[1])


def parse_list(text):
    out = []
    for l in _s(text).splitlines():
        l = l.strip()
        if re.match(r'^https?://\S+$', l, re.I):
            name = unquote(l.rstrip('/').split('/')[-1]) or l
            out.append({'name': name, 'url': l, 'kind': kind_of_name(name, l), 'group': ''})
    return out[:LIM['rows']]


def parse_json_list(text):
    try:
        j = json.loads(text)
    except ValueError:
        return []
    arr = j if isinstance(j, list) else (j.get('items') or j.get('streams') or []) if isinstance(j, dict) else []
    out = []
    for x in arr[:LIM['rows']]:
        if isinstance(x, dict) and (x.get('url') or x.get('link')):
            url = _s(x.get('url') or x.get('link'))
            name = _s(x.get('name') or x.get('title') or url)
            k = x.get('kind') or x.get('type')
            out.append({'name': name, 'url': url, 'kind': k if k in KINDS else kind_of_name(name, url), 'group': _s(x.get('group') or '')})
    return out


def parse_dir(html, base):
    items, subdirs = [], []
    for m in re.finditer(r'<a\s[^>]*href=["\']([^"\'#]+)["\'][^>]*>([^<]*)<', _s(html), re.I):
        if len(items) + len(subdirs) >= LIM['dir_links']:
            break
        href = m.group(1).replace('&amp;', '&')
        if re.match(r'^(\?|\.\.?/?$|mailto:|javascript:)', href, re.I):
            continue
        url = urljoin(base, href)
        if host_of(url) != host_of(base):
            continue
        if MEDIA_RX.search(url):
            name = m.group(2).strip() or unquote(url.split('/')[-1])
            items.append({'name': name, 'url': url, 'kind': kind_of_name(name, url), 'group': ''})
        elif href.endswith('/') and url.startswith(re.sub(r'[^/]*$', '', base)) and len(url) > len(base):
            subdirs.append(url)
    return items, subdirs


def _when(text):
    """an RFC 822 or ISO date -> seconds (0 = not readable)"""
    import calendar
    from email.utils import mktime_tz, parsedate_tz
    m = re.match(r'\s*(\d{4})-(\d\d)-(\d\d)', _s(text))
    try:
        return calendar.timegm(tuple(int(x) for x in m.groups()) + (0, 0, 0)) if m else mktime_tz(parsedate_tz(text))
    except (TypeError, ValueError):
        return 0


def parse_xmltv(xml):
    """{channel id: end of its last programme (seconds, 0 = none)}"""
    import calendar
    x = _s(xml)
    out = dict((m, 0) for m in re.findall(r'<channel\s[^>]*id=["\']([^"\']+)["\']', x, re.I))
    for m in re.finditer(r'<programme\s[^>]*>', x, re.I):
        st = re.search(r'stop=["\'](\d{12})(?:\d\d)?\s*([+-]\d{4})?', m.group(0), re.I)
        ch = re.search(r'channel=["\']([^"\']+)["\']', m.group(0), re.I)
        if st and ch and ch.group(1) in out:
            d, z = st.group(1), int(st.group(2) or 0)
            try:
                t = calendar.timegm((int(d[:4]), int(d[4:6]), int(d[6:8]), int(d[8:10]), int(d[10:12]), 0))
            except ValueError:
                continue
            out[ch.group(1)] = max(out[ch.group(1)], t - (1 if z > 0 else -1) * (abs(z) // 100 * 3600 + abs(z) % 100 * 60))
    return out


def parse_rss(xml):
    out, newest = [], 0
    for m in re.finditer(r'<(item|entry)[\s>].*?</\1>', _s(xml), re.I | re.S):
        it = m.group(0)
        tm = re.search(r'<title[^>]*>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?</title>', it, re.I | re.S)
        dm = re.search(r'<(?:pubDate|published|updated)>([^<]+)<', it, re.I)
        newest = max(newest, _when(dm.group(1)) if dm else 0)
        enc = re.search(r'<enclosure[^>]+url=["\']([^"\']+)["\'][^>]*>', it, re.I)
        if not enc:
            continue
        typ = re.search(r'type=["\']([^"\']+)["\']', enc.group(0), re.I)
        title = tm.group(1).strip() if tm else ''
        url = enc.group(1).replace('&amp;', '&')
        out.append({'name': title or url, 'url': url, 'kind': 'radio' if typ and typ.group(1).lower().startswith('audio/') else kind_of_name(title, url), 'group': ''})
    return out, newest


def parse_items(typ, text, base=''):
    if typ in ('m3u', 'xtream'):
        return parse_m3u(text, base)
    if typ == 'dir':
        return parse_dir(text, base)[0]
    if typ == 'rss':
        return parse_rss(text)[0]
    if typ in ('json_list', 'json_catalog'):
        return parse_json_list(text)
    if typ == 'list':
        return parse_list(text)
    return []


# ---------------------------------------------------------------- one real test of a link
def make_probe(opener=None, timeout=None):
    """default probe for Kodi: GET Range 0-1, 6 s"""
    def probe(url):
        import socket
        import urllib.error
        import urllib.request
        url, _, extra = _s(url).partition('|')         # url|Header=value: the header goes with the request
        hdr = {'Range': 'bytes=0-1', 'User-Agent': 'Mozilla/5.0'}
        hdr.update((k, unquote(v)) for k, v in (kv.split('=', 1) for kv in extra.split('&') if '=' in kv))
        req = urllib.request.Request(url, headers=hdr)
        try:
            r = (opener or urllib.request.urlopen)(req, timeout=timeout or LIM['item_s'])
            st = getattr(r, 'status', None) or r.getcode()
            try:
                r.close()
            except Exception:
                pass
            return {'status': st}
        except urllib.error.HTTPError as e:
            return {'status': e.code, 'retryAfter': srcscan._retry_after(e)} if e.code == 429 else {'status': e.code}
        except socket.timeout:
            return {'timeout': True}
        except urllib.error.URLError as e:
            if isinstance(getattr(e, 'reason', None), socket.timeout):
                return {'timeout': True}
            return {'error': True, 'dns': isinstance(getattr(e, 'reason', None), socket.gaierror)}
        except Exception:
            return {'error': True}
    return probe


class Cut(str):
    """the first part of a text that was too long to read: totals from it are 'at least'"""


def gather(src, fetch_text, token=None):
    """-> dict(items, total[, unsupported][, xmltv][, newest][, more][, found / uniq / part: a media server's own totals]);
    Stremio add-ons: srcscan.py. fetch_text(url, headers=None) -> str"""
    t, base = src.get('type'), full_url(src, token)
    if src.get('rows'):
        return {'items': src['rows'], 'total': len(src['rows']), 'more': len(src['rows']) >= LIM['rows']}
    if t in ('radio', 'direct'):
        return {'items': [{'name': src.get('name') or base, 'url': base, 'kind': 'radio' if t == 'radio' else kind_of_name(src.get('name'), base), 'group': ''}], 'total': 1}
    if t == 'tg':
        return {'items': [], 'total': 0, 'unsupported': 'tg_line'}
    if t == 'drive':                    # V10 DRIVES: the engine lists the folder (sub-folders too), in episode order
        items = [{'name': ' '.join(x for x in ((r.get('dir') or '').replace('/', ' '), _s(r.get('name'))) if x), 'url': r['url'],
                  'kind': kind_of_name(r.get('name'), ''), 'group': r.get('dir') or ''}
                 for r in json.loads(fetch_text('drive:' + base)) if not r.get('folder')]
        return {'items': items, 'total': len(items)}
    if t in ('jellyfin', 'emby', 'plex'):
        if not (token or {}).get('token'):
            return {'items': [], 'total': 0, 'unsupported': 'need_token'}
        return _server(t, base.rstrip('/'), token['token'], fetch_text)
    if t == 'xtream':
        tok = token or {}
        if not tok.get('user') or not tok.get('pass'):
            return {'items': [], 'total': 0, 'unsupported': 'need_token'}
        from urllib.parse import quote
        text = fetch_text('%s/get.php?username=%s&password=%s&type=m3u_plus&output=ts' % (base.rstrip('/'), quote(tok['user'], safe=''), quote(tok['pass'], safe='')))
        items = parse_m3u(text, limit=1000000)
        return {'items': items, 'total': len(items), 'more': isinstance(text, Cut)}
    if t == 'xmltv':
        x = parse_xmltv(fetch_text(base))
        return {'items': [], 'total': len(x), 'xmltv': x}
    if t == 'dir':
        seen, allit, newest = set(), [], [0]

        def walk(u, depth):
            if u in seen or len(allit) >= LIM['dir_links']:
                return
            seen.add(u)
            html = _s(fetch_text(u))
            its, subs = parse_dir(html, u)
            for d in re.findall(r'\b(?:\d{4}-\d{2}-\d{2}|\d{2}-[A-Z][a-z]{2}-\d{4}) \d{2}:\d{2}\b', html):
                newest[0] = max(newest[0], _when(d if d[4] == '-' else d.replace('-', ' ') + ':00 +0000'))
            allit.extend(its[:LIM['dir_links'] - len(allit)])
            if depth < LIM['dir_depth']:
                for s in subs[:20]:
                    try:
                        walk(s, depth + 1)
                    except Exception:
                        pass
        walk(base, 0)
        return {'items': allit, 'total': len(allit), 'newest': newest[0], 'more': len(allit) >= LIM['dir_links']}
    if t == 'm3u' and m3ulib.STREAM.match(base):        # rtmp / udp: nothing to read ahead, Kodi opens it when it plays
        return {'items': [{'name': src.get('name') or base, 'url': base, 'kind': 'live', 'group': ''}], 'total': 1}
    text = fetch_text(base)
    if t == 'm3u' and m3ulib.is_hls(text):              # one live stream kept as a list of one
        return {'items': [{'name': src.get('name') or base, 'url': base, 'kind': 'live', 'group': ''}], 'total': 1}
    if t == 'rss':
        items, newest = parse_rss(text)
        return {'items': items, 'total': len(items), 'newest': newest}
    items = parse_m3u(text, base, 1000000) if t == 'm3u' else parse_items(t, text, base)
    return {'items': items, 'total': len(items), 'more': isinstance(text, Cut) or (t != 'm3u' and len(items) >= LIM['rows'])}


def _server(t, base, tok, fetch_text):
    """Jellyfin / Emby / Plex: exact totals from the server and a random part of the library to test. The key goes
    only into 'purl' (what the probe asks), never into the kept address"""
    from urllib.parse import quote
    items, found, uniq, newest = [], {}, {}, 0
    if t == 'plex':
        hdr = {'X-Plex-Token': tok, 'Accept': 'application/json'}

        def page(path):
            return json.loads(fetch_text(base + path, hdr)).get('MediaContainer') or {}
        for d in (page('/library/sections').get('Directory') or [])[:12]:
            kind = {'movie': 'movie', 'show': 'series', 'artist': 'radio'}.get(d.get('type'), 'other')
            every = '/library/sections/%s/all?X-Plex-Container-Start=0&X-Plex-Container-Size=' % d.get('key')
            if kind == 'series':
                uniq['series'] = uniq.get('series', 0) + int(page(every + '0').get('totalSize') or 0)
            mc = page(every + '40&sort=random' + {'show': '&type=4', 'artist': '&type=10'}.get(d.get('type'), ''))
            found[kind] = found.get(kind, 0) + int(mc.get('totalSize') or mc.get('size') or 0)
            for x in mc.get('Metadata') or []:
                m = (x.get('Media') or [{}])[0]
                part, v = (m.get('Part') or [{}])[0], _s(m.get('videoResolution'))
                newest = max(newest, int(x.get('addedAt') or 0))
                if part.get('key'):
                    items.append({'name': _s(x.get('title')) + (' ' + (v + 'p' if v.isdigit() else v) if v else ''), 'url': base + part['key'],
                                  'kind': kind, 'group': _s(d.get('title'))})
    else:
        hdr = {'X-Emby-Token': tok}
        for typ, kind in (('Movie', 'movie'), ('Episode', 'series'), ('Audio', 'radio')):
            j = json.loads(fetch_text('%s/Items?Recursive=true&SortBy=Random&IncludeItemTypes=%s&Limit=40&Fields=DateCreated,Height' % (base, typ), hdr))
            n = int(j.get('TotalRecordCount') or len(j.get('Items') or []))
            if n:
                found[kind] = n
            for x in j.get('Items') or []:
                h = int(x.get('Height') or 0)
                newest = max(newest, _when(x.get('DateCreated')))
                items.append({'name': _s(x.get('Name')) + (' %dp' % (2160 if h > 1080 else 1080 if h > 720 else 720 if h > 480 else 480) if h else ''),
                              'url': '%s/%s/%s/stream?static=true' % (base, 'Audio' if typ == 'Audio' else 'Videos', x.get('Id')), 'kind': kind, 'group': typ})
        if found.get('series'):
            uniq['series'] = int(json.loads(fetch_text(base + '/Items?Recursive=true&IncludeItemTypes=Series&Limit=0', hdr)).get('TotalRecordCount') or 0)
    for x in items:
        x['purl'] = x['url'] + '|' + '&'.join('%s=%s' % (k, quote(v, safe='')) for k, v in hdr.items() if k != 'Accept')
    if found.get('series'):
        uniq['episode'] = found['series']
    return {'items': items, 'total': sum(found.values()), 'found': found, 'uniq': uniq, 'newest': newest, 'part': True}


def deep_check(src, fetch_text, probe=None, token=None, **kw):
    """-> the stat of srcstat.py, never raises; kw: srcscan.scan / srcscan.Run"""
    t = src.get('type')
    if t == 'drive':                    # the drive itself just listed them; no file is touched for a check
        def probe(_u):
            return {'status': 206}
    return srcscan.scan(src, addon_base(src.get('url')) if t == 'stremio' else '', fetch_text, lambda: gather(src, fetch_text, token),
                        probe or make_probe(), facade=t in FACADE, **kw)


# ---------------------------------------------------------------- registry (same JSON as the web KEYED rows)
def default_content(t):
    return {'stremio': 'mixed', 'm3u': 'live', 'xtream': 'live', 'xmltv': 'live', 'radio': 'radio', 'tg': 'mixed', 'rss': 'mixed'}.get(t, 'mixed')


def sanitize(lst):
    if not isinstance(lst, list):
        return []
    seen, out = set(), []
    for x in lst:
        if not isinstance(x, dict) or not isinstance(x.get('id'), str) or not re.match(r'^[A-Za-z0-9_-]{1,40}$', x['id']):
            continue
        if x.get('type') not in TYPES or not (x.get('url') or x.get('rows')) or x['id'] in seen:
            continue
        seen.add(x['id'])
        y = {'id': x['id'], 'type': x['type'], 'name': _s(x.get('name'))[:120], 'url': strip_secrets(_s(x.get('url'))),
             'kinds': [k for k in (x.get('kinds') or []) if k in KINDS] if isinstance(x.get('kinds'), list) else [],
             'content': x.get('content') if x.get('content') in CONTENTS else 'mixed', 'on': x.get('on') is not False,
             'prio': int(x.get('prio') or 0), 'added': int(x.get('added') or 0),
             'check': x.get('check') if isinstance(x.get('check'), dict) else None, 'ai': x.get('ai') if isinstance(x.get('ai'), dict) else None,
             'target': x.get('target') if x.get('target') == 'self' or isinstance(x.get('target'), dict) else ({'store': LOGICAL[x['type']], 'key': _s(x.get('url'))} if x['type'] in FACADE else 'self')}
        if x.get('local'):
            y['local'] = True
        if isinstance(x.get('rows'), list):
            y['rows'] = x['rows'][:LIM['rows']]
        out.append(y)
    out.sort(key=lambda e: e['prio'])
    return out


def make_entry(det, name='', content='', now=None, eid=None, prio=0):
    t = det.get('type')
    url = strip_secrets(det.get('url') or '')
    e = {'id': eid or ('ms%x%04x' % (int((now or time.time)() * 1000), id(det) & 0xffff)), 'type': t,
         'name': _s(name or det.get('name') or host_of(url) or t)[:120], 'url': url, 'kinds': [],
         'content': content if content in CONTENTS else det.get('content') or default_content(t), 'on': True, 'prio': prio,
         'added': int((now or time.time)() * 1000), 'check': None, 'ai': None,
         'target': {'store': LOGICAL[t], 'key': url} if t in FACADE else 'self'}
    if det.get('rows'):
        e['rows'] = det['rows'][:LIM['rows']]
    return e


def token_of(det):
    if det.get('user') or det.get('pass'):
        return {'user': _s(det.get('user')), 'pass': _s(det.get('pass'))}
    if det.get('token'):
        return {'token': _s(det['token'])}
    if det.get('type') in ('m3u', 'xmltv') and strip_secrets(det.get('url')) != _s(det.get('url')):
        return {'url': _s(det['url'])}                  # the row is stored (and synced) without its key; the key stays here
    return None


def full_url(src, tok):
    """the row's address with the access key this device keeps for it"""
    u, full = _s((src or {}).get('url')), _s((tok or {}).get('url'))
    return full if full and norm_url(strip_secrets(full)) == norm_url(u) else u


def _renumber(lst):
    for i, x in enumerate(lst):
        x['prio'] = i
    return lst


def upsert(lst, e):
    lst = [dict(x) for x in lst or []]
    for i, x in enumerate(lst):
        if x['id'] == e['id']:
            lst[i] = e
            return _renumber(lst)
    lst.append(e)
    return _renumber(lst)


def remove(lst, eid, tombs=None, now=None):
    t = dict(tombs or {})
    t[eid] = int((now or time.time)() * 1000)
    return _renumber([dict(x) for x in lst or [] if x['id'] != eid]), t


def move(lst, eid, d):
    lst = [dict(x) for x in lst or []]
    idx = [i for i, x in enumerate(lst) if x['id'] == eid]
    if not idx:
        return lst
    i = idx[0]
    j = i + (-1 if d < 0 else 1)
    if 0 <= j < len(lst):
        lst[i], lst[j] = lst[j], lst[i]
    return _renumber(lst)


def toggle(lst, eid, on=None):
    out = []
    for x in lst or []:
        y = dict(x)
        if y['id'] == eid:
            y['on'] = (not y.get('on', True)) if on is None else bool(on)
        out.append(y)
    return out


def _hash(s):
    h = 2166136261
    for ch in s:
        h ^= ord(ch)
        h = (h * 16777619) & 0xffffffff
    digits = '0123456789abcdefghijklmnopqrstuvwxyz'
    out = ''
    while True:
        h, r = divmod(h, 36)
        out = digits[r] + out
        if not h:
            return out


def migrate(lst, stores):
    """the existing Kodi stores -> registry rows (check None); idempotent; same ids as web (FNV of type|url)"""
    out = [dict(x) for x in lst or []]
    have = set(x['type'] + '|' + norm_url(x['url']) for x in out)

    def add(t, url, name, extra=None):
        k = t + '|' + norm_url(url)
        if not url or k in have:
            return
        have.add(k)
        e = {'id': 'mig' + _hash(k), 'type': t, 'name': _s(name or host_of(url) or t)[:120], 'url': strip_secrets(url), 'kinds': [],
             'content': default_content(t), 'on': True, 'prio': len(out), 'added': 0, 'check': None, 'ai': None,
             'target': {'store': LOGICAL[t], 'key': strip_secrets(url)}}
        e.update(extra or {})
        out.append(e)
    for u in stores.get('stremio_servers') or []:
        b = addon_base(u)
        if b:
            add('stremio', b, host_of(b))
    for x in stores.get('iptv') or []:
        if isinstance(x, dict) and x.get('url'):
            d = detect_input(x['url']) if re.search(r'/get\.php\?', _s(x['url']), re.I) else None
            if d and d.get('type') == 'xtream':
                add('xtream', d['url'], x.get('name'), {'needsMove': True})
            else:
                add('m3u', x['url'], x.get('name'))
    for x in stores.get('radio') or []:
        if isinstance(x, dict) and x.get('url'):
            add('radio', x['url'], x.get('name'))
    for u in stores.get('epg') or []:
        if isinstance(u, str) and u.strip():
            add('xmltv', u.strip(), host_of(u.strip()))
    for x in stores.get('pinned_chats') or []:
        if isinstance(x, dict) and x.get('username'):
            add('tg', 'https://t.me/' + x['username'], x.get('title') or x['username'])
        elif isinstance(x, str) and re.match(r'^@?[A-Za-z][A-Za-z0-9_]{3,}$', x.strip()):
            n = x.strip().lstrip('@')                  # TeleScope's pinned_chats: "@name,@other,-100123" (numeric ids stay engine-only)
            add('tg', 'https://t.me/' + n, '@' + n)
    return _renumber(out)


def _pin_of(url):
    m = re.match(r'^(?:https?://)?(?:t\.me|telegram\.me)/(?:s/)?@?([A-Za-z][A-Za-z0-9_]{3,})/?$', _s(url).strip()) or \
        re.match(r'^@([A-Za-z][A-Za-z0-9_]{3,})$', _s(url).strip())
    return '@' + m.group(1) if m else ''


def _xtream(u):
    """a get.php address -> (server, user, its xmltv.php address), ('', '', '') for anything else"""
    d = detect_input(u) if re.search(r'/get\.php\?', _s(u), re.I) else {}
    if d.get('type') != 'xtream':
        return '', '', ''
    from urllib.parse import urlencode
    return d['url'], d['user'], d['url'].rstrip('/') + '/xmltv.php?' + urlencode({'username': d['user'], 'password': d['pass']})


def facade_apply(src, on, iptv, radio, pins, tok=None, stash=None, others=()):
    """pure write-through of one My sources row into the existing stores (FACADE): m3u/xtream -> iptv['m3u'],
    xmltv -> iptv['epg'], tg -> pins (["@name"]), radio -> radio['own']. Turning off removes the row and returns
    what it removed (stash) so turning on again restores it with its secrets (an Xtream/M3U url may carry them).
    An Xtream account is its server AND its user (others = the users other rows hold on the same server), and its TV
    guide comes and goes with it. A pasted / uploaded list has no address: it is kept by its name, with its rows.
    -> (iptv, radio, pins, stash)"""
    t, url = src.get('type'), _s(src.get('url'))
    iptv = dict(iptv or {})
    iptv['m3u'] = [dict(x) for x in iptv.get('m3u') or [] if isinstance(x, dict)]
    iptv['epg'] = [x for x in iptv.get('epg') or [] if isinstance(x, str)]
    radio = dict(radio or {})
    radio['own'] = [dict(x) for x in radio.get('own') or [] if isinstance(x, dict)]
    pins = [x for x in pins or [] if isinstance(x, str) and x.strip()]
    stash = list(stash or [])
    k = norm_url(strip_secrets(url))
    if t in ('m3u', 'xtream'):
        user = _s((tok or {}).get('user'))
        fileish = t == 'm3u' and (not url or url.lower().startswith('file:'))

        def same(r):
            if t == 'xtream':
                sv, us, _ = _xtream(r.get('url'))
                return bool(sv) and norm_url(sv) == norm_url(url) and (us == user if user else us not in others)
            if fileish:
                return not r.get('url') and _s(r.get('name')) == _s(src.get('name'))
            return bool(r.get('url')) and norm_url(strip_secrets(_s(r.get('url')))) == k
        gone = [r for r in iptv['m3u'] if same(r)]
        iptv['m3u'] = [r for r in iptv['m3u'] if not same(r)]
        if on:
            rows = stash or gone
            if t == 'xtream' and user and tok.get('pass') and not (rows and all(_xtream(r.get('url'))[1] == user for r in rows)):
                rows = []
            if not rows and t == 'xtream' and user and tok.get('pass'):
                from urllib.parse import urlencode
                base = url.strip().rstrip('/')
                base = base if base.lower().startswith(('http://', 'https://')) else 'http://' + base
                rows = [{'name': src.get('name') or 'Xtream', 'url': base + '/get.php?' + urlencode({'username': user, 'password': tok['pass']}) + '&type=m3u_plus&output=ts'}]
            elif fileish and src.get('rows'):
                rows = [{'name': _s(src.get('name')), 'rows': src['rows']}]
            elif not rows and t == 'm3u' and url and not fileish:
                rows = [{'name': src.get('name') or host_of(url), 'url': full_url(src, tok)}]
            rows = [dict(r) for r in rows if isinstance(r, dict) and (r.get('url') or r.get('rows'))]
            iptv['m3u'] += rows
            stash = []
        else:
            rows, stash = [], gone or stash
        if t == 'xtream':
            xml = [x for x in (_xtream(r.get('url'))[2] for r in (rows if on else gone)) if x]
            iptv['epg'] = [u for u in iptv['epg'] if u not in xml] + (xml if on else [])
    elif t == 'xmltv':
        gone = [u for u in iptv['epg'] if norm_url(strip_secrets(u)) == k]
        iptv['epg'] = [u for u in iptv['epg'] if norm_url(strip_secrets(u)) != k]
        if on:
            iptv['epg'].append((stash or gone or [full_url(src, tok)])[0])
            stash = []
        else:
            stash = gone or stash
    elif t == 'tg':
        p = _pin_of(url)
        if p:
            pins = [x for x in pins if x.lstrip('@').lower() != p[1:].lower()] + ([p] if on else [])
    elif t == 'radio':
        radio['own'] = [r for r in radio['own'] if norm_url(_s(r.get('url'))) != norm_url(url)]
        if on:
            radio['own'].append({'url': url, 'name': src.get('name') or host_of(url)})
    return iptv, radio, pins, stash


def match_index(index, q, content=''):
    words = [w for w in _s(q).lower().split() if len(w) > 1]
    if not words:
        return []
    out = []
    for x in index or []:
        n = _s(x.get('n') or x.get('name')).lower()
        k = x.get('k') or x.get('kind')
        if all(w in n for w in words) and (not content or content == 'mixed' or k in (content, 'other')):
            out.append(x)
    return out[:30]


def content_matches(src_content, want):
    return not want or want == 'mixed' or src_content == 'mixed' or src_content == want or \
        (want == 'video' and src_content in ('movie', 'series', 'mixed'))


def rule_classify(src, check):
    c = check if check and check.get('v') == 2 else {}
    if c.get('map'):
        kinds = [k for k, p in srcstat.coverage(c['map'], c.get('ks') or '')['per'].items() if p['any']]
    else:
        kinds = [k for k in KINDS if (c.get('cat') if c.get('mode') == 'cat' else c.get('per') or {}).get(k)]
    content = default_content(src.get('type'))
    if len(kinds) == 1:
        content = 'mixed' if kinds[0] == 'other' else kinds[0]
    meta = (check or {}).get('meta') or {}
    if len(meta.get('types') or []) == 1:
        content = {'movie': 'movie', 'series': 'series', 'tv': 'live', 'channel': 'live'}.get(meta['types'][0], content)
    return {'name': _s(meta.get('name') or src.get('name') or host_of(src.get('url')) or src.get('type'))[:60], 'content': content, 'cats': kinds, 'rules': True}


# ---------------------------------------------------------------- 9.4.8: one registry of where a source shows up
# (web/mysources.js SURFACES is the same table). A type not listed here - any type added later - gets SELF_SURFACES:
# it joins every search and every title's link list on its own, nothing else to register.
SURFACES = {'stremio': ('links', 'search'), 'm3u': ('live', 'search'), 'xtream': ('live', 'search'), 'xmltv': ('epg',),
            'tg': ('tg', 'links'), 'radio': ('radio',),
            'jellyfin': ('remote', 'links', 'search'), 'emby': ('remote', 'links', 'search'), 'plex': ('remote', 'links', 'search')}
SELF_SURFACES = ('index', 'links', 'search')
INDEX_FILE, INDEX_TTL = 'mysources_index.json', 12 * 3600     # this device only: names + links of the 'self' sources


def surfaces_of(t):
    return SURFACES.get(t, SELF_SURFACES)


def index_of(items):
    """gathered items -> the compact search index (same shape as the web's IndexedDB index)"""
    return [{'n': _s(x.get('name') or x.get('n')), 'u': _s(x.get('url') or x.get('u')), 'k': x.get('kind') or x.get('k') or 'other'}
            for x in items or [] if isinstance(x, dict) and (x.get('url') or x.get('u'))][:LIM['rows']]


def search_rows(lst, q, indexes, content=''):
    """the enabled 'self' sources' index hits for q -> Kodi directory rows (label / file / plot), the source name in
    'source'. indexes: {id: index}. Broken links (b) and anything that is not a direct http(s) link are left out."""
    want = content if content in KINDS else ''
    out = []
    for src in lst or []:
        if not isinstance(src, dict) or src.get('on') is False or 'index' not in surfaces_of(src.get('type')):
            continue
        if not content_matches(src.get('content'), content):
            continue
        idx = (indexes or {}).get(src.get('id')) or index_of(src.get('rows'))
        name = _s(src.get('name') or host_of(src.get('url')) or src.get('type'))
        hits = match_index(idx, q, want) if _s(q).strip() else list(idx or [])[:300]    # '' = browse the source
        for x in hits:
            u = _s(x.get('u'))
            if x.get('b') or not re.match(r'(?i)^https?://|plugin://plugin\.video\.telescope/\?mode=drive&id=[0-9a-f]{12}$', u):
                continue
            out.append({'label': _s(x.get('n')) or u, 'file': u, 'filetype': 'file', 'plot': name, 'source': name,
                        'kind': x.get('k') or 'other', 'mysrc': src.get('id')})
    return out[:300] if not _s(q).strip() else out[:60]


def remote_rows(src, items, tok):
    """Jellyfin / Emby search answer -> rows; Kodi passes the key as a request header (url|X-Emby-Token=...), so it is
    never part of a stored link"""
    base, name = _s(src.get('url')).rstrip('/'), _s(src.get('name') or host_of(src.get('url')))
    out = []
    for x in items or []:
        if not isinstance(x, dict) or not x.get('Id') or x.get('Type') not in ('Movie', 'Episode', 'Audio', 'Video', 'MusicVideo'):
            continue
        path = 'Audio' if x.get('Type') == 'Audio' else 'Videos'
        lab = _s(x.get('Name'))
        if x.get('Type') == 'Episode' and x.get('SeriesName'):
            lab = '%s S%02dE%02d %s' % (x['SeriesName'], int(x.get('ParentIndexNumber') or 0), int(x.get('IndexNumber') or 0), lab)
        out.append({'label': lab, 'file': '%s/%s/%s/stream?static=true|X-Emby-Token=%s' % (base, path, x['Id'], (tok or {}).get('token', '')),
                    'filetype': 'file', 'plot': name, 'source': name, 'kind': 'radio' if path == 'Audio' else 'movie' if x.get('Type') == 'Movie' else 'series',
                    'mysrc': src.get('id')})
    return out


# ---------------------------------------------------------------- 11.0.2: links for ONE title (films AND episodes)
# The same rules as web/mysources.js linkSearch: every name of the title (title, original, other names), an episode by
# its number (file name; Jellyfin / Emby series -> season -> episode; Plex allLeaves; Xtream get_series_info).
_NORM_RX = re.compile(u'[._\\-:,;!?\'"’()\\[\\]{}+&/\\\\|]+')


def norm_name(v):
    return re.sub(r'\s+', ' ', _NORM_RX.sub(' ', _s(v).lower())).strip()


def title_forms(q, most=6):
    q = q or {}
    out, seen = [], set()
    for n in [q.get('title'), q.get('original')] + list(q.get('alts') or []):
        k = norm_name(n)
        if k and len(k) > 1 and k not in seen:
            seen.add(k)
            out.append(_s(n).strip())
    return out[:most]


def is_tv(q):
    return bool(q) and (q.get('type') in ('tv', 'series', 'episode') or q.get('season') not in (None, ''))


_SE_RX = (re.compile(r'(?iu)(?:^|[^\w])s(\d{1,2})\s*-?\s*ep?\s*(\d{1,3})(?!\d)'), re.compile(r'(?iu)(?:^|[^\w])(\d{1,2})x(\d{2,3})(?!\w)'))
_E_RX = re.compile(u'(?iu)(?:^|[^\\w])(?:episode|ep|e|פרק|серия)\\s*#?(\\d{1,3})(?!\\w)')
_S_RX = re.compile(u'(?iu)(?:^|[^\\w])(?:season|s|עונה|сезон)\\s*(\\d{1,2})(?!\\w)')


def se_of(name):
    """what a name states -> (season or None, episode or None) (web: drives.js seOf)"""
    n = re.sub(r'[._]', ' ', _s(name))
    for rx in _SE_RX:
        m = rx.search(n)
        if m:
            return int(m.group(1)), int(m.group(2))
    m, sm = _E_RX.search(n), _S_RX.search(n)
    return (int(sm.group(1)) if sm else None), (int(m.group(1)) if m else None)


def ep_hit(name, q, folder=''):
    s, e = se_of(name)
    if s is None and folder:
        for d in reversed(_s(folder).split('/')):
            if s is None:
                s = se_of(d)[0]
    ws = 1 if q.get('season') in (None, '') else int(q['season'])
    try:
        want_e = int(q.get('episode'))
    except (TypeError, ValueError):
        return False
    return e == want_e and (ws == 1 if s is None else s == ws)


def name_hit(name, forms):
    n = ' ' + norm_name(name) + ' '
    for f in forms:
        ws = [w for w in norm_name(f).split(' ') if w]
        if ws and all((' ' + w + ' ') in n for w in ws):
            return True
    return False


def year_off(name, q):
    try:
        y = int((q or {}).get('year') or 0)
    except (TypeError, ValueError):
        y = 0
    m = re.search(r'(?:^|\D)((?:19|20)\d\d)(?!\d)', _s(name))
    return bool(y and m and abs(int(m.group(1)) - y) > 1)


def match_for(index, q, limit=60):
    """index rows {n, u, k, b?, d?} -> the rows of this title (an episode by its number); live / radio never"""
    forms, tv, out, seen = title_forms(q), is_tv(q), [], set()
    for x in index or []:
        if not isinstance(x, dict):
            continue
        u, n, k = _s(x.get('u')), _s(x.get('n')), x.get('k')
        if not u or u in seen or k in ('live', 'radio'):
            continue
        full = ' '.join(v for v in (_s(x.get('d')), n) if v)
        if not name_hit(full, forms):
            continue
        if tv and not ep_hit(n, q, x.get('d')):
            continue
        if not tv and k == 'series' and se_of(n)[1] is not None:
            continue
        seen.add(u)
        r = dict(x)
        if not tv and year_off(full, q):
            r['year_off'] = True
        out.append(r)
        if len(out) >= limit:
            break
    return out


def jf_ep(x, s, e):
    try:
        if not x.get('Id') or int(x.get('ParentIndexNumber') or -1) != s:
            return False
        i, end = int(x.get('IndexNumber') or -1), int(x.get('IndexNumberEnd') or -1)
        return i == e or (i <= e <= end)
    except (TypeError, ValueError):
        return False


def xt_episodes(info, q):
    s = 1 if q.get('season') in (None, '') else int(q['season'])
    e = int(q.get('episode'))
    eps = (info or {}).get('episodes') or {}
    lst = [x for x in eps if isinstance(x, dict) and int(x.get('season') or 0) == s] if isinstance(eps, list) else eps.get(str(s)) or []
    return [x for x in lst if isinstance(x, dict) and _s(x.get('episode_num')) == str(e)]


def plex_rows(src, metas, tok):
    """Plex metadata -> rows; the key rides as a request header (url|X-Plex-Token=...), like remote_rows"""
    base, name = _s(src.get('url')).rstrip('/'), _s(src.get('name') or host_of(src.get('url')))
    out = []
    for m in metas or []:
        try:
            part = m['Media'][0]['Part'][0]['key']
        except (KeyError, IndexError, TypeError):
            continue
        lab = _s(m.get('title'))
        if m.get('type') == 'episode':
            lab = '%s S%02dE%02d %s' % (_s(m.get('grandparentTitle')), int(m.get('parentIndex') or 0), int(m.get('index') or 0), lab)
        out.append({'label': lab, 'file': '%s%s|X-Plex-Token=%s' % (base, part, (tok or {}).get('token', '')), 'filetype': 'file', 'plot': name,
                    'source': name, 'kind': 'movie' if m.get('type') == 'movie' else 'series', 'mysrc': src.get('id')})
    return out


def _xt_row(base, kind, acct, sid, ext, label, name, src):
    return {'label': label, 'file': base + '/' + kind + acct + _s(sid) + '.' + (re.sub(r'[^A-Za-z0-9]', '', _s(ext)) or 'mp4'),
            'filetype': 'file', 'plot': name, 'source': name, 'kind': 'movie' if kind == 'movie' else 'series', 'mysrc': src.get('id')}


def links_for(q, lst, tokens, get_json, index_of_src):
    """the whole search for one title. q: {type, title, original, alts, year, season, episode}. get_json(url, headers)
    -> parsed answer; index_of_src(src) -> index rows or None (not indexed). -> (rows, skipped [{from, why}])"""
    from urllib.parse import quote
    q = q or {}
    forms, tv, rows, skipped = title_forms(q), is_tv(q), [], []
    if not forms:
        return [], [{'from': 'My sources', 'why': 'no_title'}]
    s0 = e0 = 0
    if tv:
        try:
            s0, e0 = (1 if q.get('season') in (None, '') else int(q['season'])), int(q.get('episode'))
        except (TypeError, ValueError):
            return [], [{'from': 'My sources', 'why': 'no_episode'}]
    want = 'series' if tv else 'movie'
    for src in lst or []:
        if not isinstance(src, dict) or src.get('on') is False or src.get('type') in ('stremio', 'tg', 'radio', 'xmltv'):
            continue
        name = _s(src.get('name') or host_of(src.get('url')) or src.get('type'))
        if not content_matches(src.get('content'), want):
            skipped.append({'from': name, 'why': 'content_' + _s(src.get('content') or 'other')})
            continue
        tok, base, mine, t = (tokens or {}).get(src.get('id')) or {}, _s(src.get('url')).rstrip('/'), [], src.get('type')
        try:
            if t in ('jellyfin', 'emby'):
                if not tok.get('token'):
                    skipped.append({'from': name, 'why': 'no_key'})
                    continue
                h = {'X-Emby-Token': tok['token']}
                for f in forms[:4]:
                    if not tv:
                        j = get_json(base + '/Items?searchTerm=' + quote(f) + '&IncludeItemTypes=Movie,Video,MusicVideo&Recursive=true&Fields=ProductionYear&Limit=100', h)
                        mine.extend(remote_rows(src, j.get('Items'), tok))
                        continue
                    j = get_json(base + '/Items?searchTerm=' + quote(f) + '&IncludeItemTypes=Series&Recursive=true&Limit=10', h)
                    got = []
                    for sr in [x for x in (j.get('Items') or []) if isinstance(x, dict) and x.get('Id')][:3]:
                        ej = get_json(base + '/Shows/' + quote(_s(sr['Id'])) + '/Episodes?season=%d&Fields=ParentIndexNumber,IndexNumber' % s0, h)
                        got.extend(dict(x, SeriesName=sr.get('Name'), Type='Episode') for x in (ej.get('Items') or []) if jf_ep(x, s0, e0))
                    if not got:
                        ej = get_json(base + '/Items?searchTerm=' + quote(f) + '&IncludeItemTypes=Episode&Recursive=true&Limit=100', h)
                        got = [x for x in (ej.get('Items') or []) if jf_ep(x, s0, e0)]
                    mine.extend(remote_rows(src, got, tok))
            elif t == 'plex':
                if not tok.get('token'):
                    skipped.append({'from': name, 'why': 'no_key'})
                    continue
                h = {'X-Plex-Token': tok['token'], 'Accept': 'application/json'}
                for f in forms[:4]:
                    j = get_json(base + '/hubs/search?query=' + quote(f) + '&limit=50', h)
                    for m in [m for hb in ((j.get('MediaContainer') or {}).get('Hub') or []) for m in (hb.get('Metadata') or [])]:
                        if not tv and m.get('type') == 'movie':
                            mine.extend(plex_rows(src, [m], tok))
                        elif tv and m.get('type') == 'episode' and int(m.get('parentIndex') or -1) == s0 and int(m.get('index') or -1) == e0:
                            mine.extend(plex_rows(src, [m], tok))
                        elif tv and m.get('type') == 'show' and m.get('ratingKey'):
                            lv = get_json(base + '/library/metadata/' + quote(_s(m['ratingKey'])) + '/allLeaves', h)
                            mine.extend(plex_rows(src, [dict(x, grandparentTitle=m.get('title')) for x in ((lv.get('MediaContainer') or {}).get('Metadata') or [])
                                                        if int(x.get('parentIndex') or -1) == s0 and int(x.get('index') or -1) == e0], tok))
            else:
                if t == 'xtream':
                    if not tok.get('user') or not tok.get('pass'):
                        skipped.append({'from': name, 'why': 'no_key'})
                        continue
                    api = base + '/player_api.php?username=' + quote(tok['user']) + '&password=' + quote(tok['pass']) + '&action='
                    acct = '/' + quote(tok['user']) + '/' + quote(tok['pass']) + '/'
                    if not tv:
                        for x in [v for v in (get_json(api + 'get_vod_streams', None) or []) if isinstance(v, dict) and v.get('stream_id') and name_hit(v.get('name'), forms)][:40]:
                            mine.append(_xt_row(base, 'movie', acct, x['stream_id'], x.get('container_extension'), _s(x.get('name')), name, src))
                    else:
                        for sr in [v for v in (get_json(api + 'get_series', None) or []) if isinstance(v, dict) and v.get('series_id') and name_hit(v.get('name'), forms)][:3]:
                            for x in xt_episodes(get_json(api + 'get_series_info&series_id=' + quote(_s(sr['series_id'])), None), q):
                                mine.append(_xt_row(base, 'series', acct, x.get('id'), x.get('container_extension'),
                                                    ('%s S%02dE%02d %s' % (_s(sr.get('name')), s0, e0, _s(x.get('title')))).strip(), name, src))
                idx = index_of_src(src)
                if idx is None and t != 'xtream':
                    skipped.append({'from': name, 'why': 'not_checked'})
                    continue
                for x in match_for(idx or [], q):
                    u = _s(x.get('u'))
                    if x.get('b') or not re.match(r'(?i)^https?://|plugin://', u):
                        continue
                    r = {'label': _s(x.get('n')) or u, 'file': u, 'filetype': 'file', 'plot': name, 'source': name, 'kind': want, 'mysrc': src.get('id')}
                    if x.get('year_off'):
                        r['year_off'] = True
                    mine.append(r)
        except Exception as e:
            st = getattr(e, 'code', None) or getattr(e, 'status', None)
            skipped.append({'from': name, 'why': 'auth' if st in (401, 403) else ('http_%s' % st) if isinstance(st, int) else 'error'})
            continue
        rows.extend(mine)
    seen, out = set(), []
    for r in rows:
        if r['file'] not in seen:
            seen.add(r['file'])
            out.append(r)
    return out, skipped


def facade_plan(lst, applied):
    """sync brought a list written on another device: which rows must be pushed into / pulled out of this device's
    stores (iptv.json / radio.json / pinned_chats / stremio_servers). applied = {id: [type, url, on]} of the last
    reconcile. -> ([(src, on)], new_applied). A row deleted elsewhere is taken out with on=False."""
    applied = dict(applied or {})
    todo, now = [], {}
    for src in lst or []:
        if not isinstance(src, dict) or src.get('type') not in FACADE or not src.get('id'):
            continue
        st = [src.get('type'), norm_url(src.get('url')), src.get('on') is not False]
        now[src['id']] = st
        was = applied.get(src['id'])
        if was != st:
            if was and (was[0] != st[0] or was[1] != st[1]) and was[2]:
                todo.append(({'id': src['id'], 'type': was[0], 'url': was[1], 'name': src.get('name')}, False))
            todo.append((src, st[2]))
    for eid, was in applied.items():
        if eid not in now and was and was[2]:
            todo.append(({'id': eid, 'type': was[0], 'url': was[1]}, False))
    return todo, now


# ================================================================ Kodi side (lazy imports; not unit tested)
STR = {
    'he': {'details': 'פרטים', 'by_score': 'סדר: לפי ציון', 'by_own': 'סדר: הסדר שלי', 'all': 'בדיקת הכול', 'sum': 'כל המקורות יחד', 'sum_n': '%s מקורות פעילים, %s נבדקו', 'sum_old': '%s עם בדיקה ישנה (לא נספרים)',
           'sum_set': 'כותרי הבדיקה עם קישור', 'best_movie': 'הכי טוב לסרטים', 'best_series': 'הכי טוב לסדרות', 'at': 'נבדק', 'today': 'היום', 'yday': 'אתמול', 'partial': 'תוצאה חלקית: הבדיקה לא הסתיימה',
           'found': 'נמצאו', 'works': 'עובדים', 'broken': 'שבורים', 'ready': 'מוכנים*', 'open': 'לא נבדקו', 'n_ready': '* מוכנים: כך מדווח המקור או שירות הדבריד. לא נבדקו בפועל.',
           'lang': 'שפת שמע בשם הקובץ', 'en': 'אנגלית', 'he': 'עברית', 'ru': 'רוסית', 'dup': 'כבר קיים במקור אחר', 'only': 'כותרים שיש רק כאן', 'old': 'הבדיקה נעשתה בשיטה הקודמת ולא נספרת. כדאי לבדוק שוב.',
           'p_h': 'ממה מורכב הציון', 'p_works': 'קישורים שעובדים', 'p_size': 'כמות', 'p_cover': 'כותרים עם קישור', 'p_ready': 'מוכן לניגון', 'p_quality': 'איכות', 'p_speed': 'מהירות', 'p_right': 'התאמה לכותר', 'p_fresh': 'עדכניות', 'p_unique': 'ייחודיות', 'p_none': 'לא ידוע, לא נספר',
           'title': 'מקורות שלי', 'add': 'הוספת מקור', 'input': 'קישור / @ערוץ / manifest.json', 'checking': 'בודק…', 'add_q': 'להוסיף את המקור?',
           'low': 'ציון נמוך – אפשר להוסיף בכל זאת.',
           'on': 'פעיל', 'off': 'כבוי', 'edit': 'עריכה', 'recheck': 'בדיקה חוזרת', 'up': 'למעלה', 'down': 'למטה',
           'del': 'מחיקה', 'del_q': 'למחוק את "%s"?', 'token': 'מפתח גישה', 'user': 'שם משתמש', 'pass': 'סיסמה',
           'e_type': 'לא זוהה סוג המקור',
           'e_fetch': 'לא הצלחתי לקרוא את המקור', 'file': 'בחירת קובץ', 'type': 'סוג',
           'login': 'כניסה לחשבון', 'portal': 'פורטל MAC (Stalker / MAG) לא נתמך. בקשו מהספק קישור M3U או פרטי Xtream.'},
    'en': {'details': 'Details', 'by_score': 'Order: by score', 'by_own': 'Order: my order', 'all': 'Check all', 'sum': 'All sources together', 'sum_n': '%s active sources, %s checked', 'sum_old': '%s with an old check (not counted)',
           'sum_set': 'Test titles with a link', 'best_movie': 'Best for films', 'best_series': 'Best for series', 'at': 'Checked', 'today': 'today', 'yday': 'yesterday', 'partial': 'Partial result: the check did not finish',
           'found': 'found', 'works': 'work', 'broken': 'broken', 'ready': 'ready*', 'open': 'not tested', 'n_ready': '* Ready: reported by the source or the debrid service. Not really tested.',
           'lang': 'Sound language in the file name', 'en': 'English', 'he': 'Hebrew', 'ru': 'Russian', 'dup': 'Already in another source', 'only': 'Titles found only here', 'old': 'This check was made the previous way and is not counted. Check again.',
           'p_h': 'What the score is made of', 'p_works': 'Links that work', 'p_size': 'Quantity', 'p_cover': 'Titles with a link', 'p_ready': 'Ready to play', 'p_quality': 'Quality', 'p_speed': 'Speed', 'p_right': 'Right title', 'p_fresh': 'Freshness', 'p_unique': 'Uniqueness', 'p_none': 'not known, not counted',
           'title': 'My sources', 'add': 'Add a source', 'input': 'Link / @channel / manifest.json', 'checking': 'Checking…', 'add_q': 'Add this source?',
           'low': 'Low score - you can still add it.',
           'on': 'On', 'off': 'Off', 'edit': 'Edit', 'recheck': 'Check again', 'up': 'Up', 'down': 'Down',
           'del': 'Delete', 'del_q': 'Delete "%s"?', 'token': 'Access key', 'user': 'User name', 'pass': 'Password',
           'e_type': 'Source type not recognised',
           'e_fetch': 'Could not read the source', 'file': 'Choose a file', 'type': 'Type',
           'login': 'Enter login', 'portal': 'MAC portals (Stalker / MAG) are not supported. Ask the provider for an M3U link or Xtream details.'},
    'ru': {'details': 'Подробно', 'by_score': 'Порядок: по оценке', 'by_own': 'Порядок: мой', 'all': 'Проверить все', 'sum': 'Все источники вместе', 'sum_n': 'Активных источников: %s, проверено: %s', 'sum_old': 'Со старой проверкой: %s (не учтены)',
           'sum_set': 'Тестовые названия со ссылкой', 'best_movie': 'Лучший для фильмов', 'best_series': 'Лучший для сериалов', 'at': 'Проверено', 'today': 'сегодня', 'yday': 'вчера', 'partial': 'Неполный результат: проверка не закончена',
           'found': 'найдено', 'works': 'рабочие', 'broken': 'битые', 'ready': 'готовы*', 'open': 'не проверены', 'n_ready': '* Готовы: так сообщает источник или дебрид-сервис. На деле не проверены.',
           'lang': 'Язык звука в имени файла', 'en': 'английский', 'he': 'иврит', 'ru': 'русский', 'dup': 'Уже есть в другом источнике', 'only': 'Названия только здесь', 'old': 'Проверка сделана прежним способом и не учтена. Проверьте снова.',
           'p_h': 'Из чего состоит оценка', 'p_works': 'Рабочие ссылки', 'p_size': 'Количество', 'p_cover': 'Названия со ссылкой', 'p_ready': 'Готово к просмотру', 'p_quality': 'Качество', 'p_speed': 'Скорость', 'p_right': 'То самое название', 'p_fresh': 'Свежесть', 'p_unique': 'Уникальность', 'p_none': 'неизвестно, не учтено',
           'title': 'Мои источники', 'add': 'Добавить источник', 'input': 'Ссылка / @канал / manifest.json', 'checking': 'Проверка…', 'add_q': 'Добавить источник?',
           'low': 'Низкая оценка - добавить всё равно можно.',
           'on': 'Вкл', 'off': 'Выкл', 'edit': 'Изменить', 'recheck': 'Проверить снова', 'up': 'Вверх', 'down': 'Вниз',
           'del': 'Удалить', 'del_q': 'Удалить «%s»?', 'token': 'Ключ доступа', 'user': 'Имя пользователя', 'pass': 'Пароль',
           'e_type': 'Тип источника не определён',
           'e_fetch': 'Не удалось прочитать источник', 'file': 'Выбрать файл', 'type': 'Тип',
           'login': 'Ввести логин', 'portal': 'MAC-порталы (Stalker / MAG) не поддерживаются. Попросите у провайдера ссылку M3U или данные Xtream.'},
}


def _lang():
    try:
        from resources.lib.common import ui_lang
        return ui_lang()
    except Exception:
        return 'he'


def _t(key):
    lang = _lang()
    return STR.get(lang, STR['en']).get(key) or STR['en'].get(key, key)


def load_list():
    from resources.lib import common
    lst = common.load(FILE, None)
    if isinstance(lst, dict):           # 7.0.3 M: {"items": [...]} so syncdoc KEYED can merge it (a bare list still reads)
        lst = lst.get('items') if isinstance(lst.get('items'), list) else []
    # this device's own stores come in once - also when sync wrote mysources.json before the first local open
    # (local marker file, never synced; migrate() is idempotent by type|url with the same ids as the web)
    if lst is None or not (common.load(LOCAL_FILE, {}) or {}).get('migrated'):
        base = lst or []
        lst = migrate(base, _existing_stores())
        if lst != base or lst == []:
            save_list(lst)
        common.save(LOCAL_FILE, {'migrated': 1})
    return sanitize(lst)


def save_list(lst):
    from resources.lib import common
    common.save(FILE, {'items': [dict((k, v) for k, v in x.items() if k != 'needsMove') for x in lst]})


def _tokens():
    from resources.lib import common
    v = common.load(TOKENS_FILE, {})
    return v if isinstance(v, dict) else {}


def _put_token(eid, tok):
    from resources.lib import common
    t = dict(_tokens())
    if tok:
        t[eid] = tok
    else:
        t.pop(eid, None)
    common.save(TOKENS_FILE, t)


def _existing_stores():
    from resources.lib import common
    st = {'iptv': [], 'radio': [], 'pinned_chats': [], 'stremio_servers': []}
    try:
        v = common.load('iptv.json', {})           # Kodi's iptv.json is {"m3u": [{name, url}], "epg": ["url"]} (iptv.sources())
        st['iptv'] = v if isinstance(v, list) else (v.get('m3u') or []) if isinstance(v, dict) else []
        st['epg'] = (v.get('epg') or []) if isinstance(v, dict) else []
    except Exception:
        pass
    try:
        v = common.load('radio.json', {})
        st['radio'] = v.get('own') if isinstance(v, dict) else []
    except Exception:
        pass
    try:
        import xbmcaddon
        eng = xbmcaddon.Addon('plugin.video.telescope')
        st['stremio_servers'] = [x.strip() for x in eng.getSetting('stremio_servers').replace('\n', ',').split(',') if x.strip()]
        st['pinned_chats'] = [x.strip() for x in eng.getSetting('pinned_chats').split(',') if x.strip()]
    except Exception:
        pass
    return st


def _fetch_text(url, headers=None):
    if url.startswith('drive:'):        # V10 DRIVES
        from resources.lib import cloudsync
        return json.dumps(cloudsync.engine('drive_list', ref=url[6:], deep=True))
    import urllib.request
    h = {'User-Agent': 'Mozilla/5.0'}
    h.update(headers or {})
    with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=15) as r:
        ct = r.headers.get('content-type') or ''
        raw = r.read(65536)
        if m3ulib.is_media(raw, ct):                    # the stream itself: never read to its end
            return ''
        until = time.time() + 45
        parts = [raw]
        while raw and len(parts) < 512 and time.time() < until:
            raw = r.read(65536)
            parts.append(raw)
        m = re.search(r'charset=["\']?([\w-]+)', ct, re.I)
        data = m3ulib.unpack(b''.join(parts))
        if not raw:
            return m3ulib.decode_text(data, m.group(1) if m else '')
        return Cut(m3ulib.decode_text(m3ulib.whole_lines(data), m.group(1) if m else ''))


def _when_txt(ms):
    t, n = time.localtime(ms / 1000.0), time.localtime()
    if t[:3] == n[:3]:
        return '%s %02d:%02d' % (_t('today'), t[3], t[4])
    if t[:3] == time.localtime(time.time() - 86400)[:3]:
        return '%s %02d:%02d' % (_t('yday'), t[3], t[4])
    return '%d.%d' % (t[2], t[1]) + ('' if t[0] == n[0] else '.%d' % t[0])


def _summary(src):
    """the card as text: score, one plain verdict, at most four short lines, when"""
    c = src.get('check')
    v = srcstat.view(c, _lang())
    out = ['[B]%s[/B]' % (('%s  ' % c['score'] if c.get('score') is not None else '') + v['word'])] if c and c.get('v') == 2 and not c.get('err') else []
    out += [v['verdict']] + ['%s: [B]%s[/B]' % (r['label'], r['value']) for r in v['rows']]
    if c and c.get('at'):
        out.append('%s %s' % (_t('at'), _when_txt(c['at'])) + (', ' + v['foot'] if v['foot'] else ''))
    if c and c.get('v') == 2 and c.get('partial') and not c.get('err'):
        out.append(_t('partial'))
    return '\n'.join(out)


def details(src, lst=()):
    """everything that is not on the card: the table per kind, languages, what the score is made of"""
    c, lang = src.get('check'), _lang()
    out = [_summary(src)]
    if not c or c.get('err') or srcstat.is_old(c):
        return '\n'.join(out + ([_t('old')] if srcstat.is_old(c) else []))
    out.append('')
    if c.get('mode') == 'addon':
        cov = srcstat.coverage(c.get('map'), c.get('ks') or '')
        rows = [(k, dict(p, found=p['any'])) for k, p in cov['per'].items() if p['answered']]
    else:
        cov, rows = None, list(srcstat.cells_of(c).items())
    for k, p in rows:
        out.append('%s: %s' % (srcstat.text(lang, k), ', '.join('%s %s' % (_t(x), srcstat.num(p[x])) for x in ('found', 'works', 'broken', 'ready', 'open') if p[x] or x == 'found')))
    if any(p['ready'] for k, p in rows):
        out.append(_t('n_ready'))
    if c.get('lang'):
        out.append(_t('lang') + ': ' + ', '.join('%s %s' % (_t(x), c['lang'][x]) for x in ('en', 'he', 'ru') if c['lang'].get(x)))
    if c.get('dup'):
        out.append('%s: %d%%' % (_t('dup'), srcstat.rnd(100.0 * c['dup'][0] / c['dup'][1])))
    n = srcstat.only(c, [x.get('check') for x in lst if x.get('id') != src.get('id') and x.get('on') is not False]) if cov else None
    if n is not None:
        out.append('%s: %d' % (_t('only'), n))
    sc = srcstat.score(c)
    if sc['score'] is not None:
        out += ['', '[B]%s[/B]' % _t('p_h')] + ['%s: %s' % (_t('p_' + p['k']), _t('p_none') if p['v'] is None else '%d%%' % srcstat.rnd(p['v'] * 100)) for p in sc['parts']]
    return '\n'.join(out)


def _totals(lst):
    o, lang = srcstat.overall(lst), _lang()
    out = [_t('sum_n') % (o['on'], o['checked'])]
    if o['of']:
        out.append('%s: %s' % (_t('sum_set'), srcstat.text(lang, 'of', o['union'], o['of'])))
    for k in KINDS:
        x = o['lists'].get(k)
        if x:
            n = srcstat.num(x['lo']) + ('' if x['lo'] == x['hi'] else '-' + srcstat.num(x['hi']))
            out.append('%s: %s' % (srcstat.text(lang, k), srcstat.text(lang, 'of', n, srcstat.text(lang, 'least', srcstat.num(x['found'])) if x['more'] else srcstat.num(x['found']))))
    out += ['%s: %s' % (_t('best_' + k), o['best'][k]['name']) for k in ('movie', 'series') if k in o['best'] and o['checked'] > 1]
    return out + ([_t('sum_old') % o['old']] if o['old'] else [])


def _engine_stremio(base, on):
    """facade: keep TeleScope stremio_servers in step (replaces the unchecked services.py input; HOOKS.md)"""
    try:
        import xbmcaddon
        eng = xbmcaddon.Addon('plugin.video.telescope')
        cur = [x.strip() for x in eng.getSetting('stremio_servers').replace('\n', ',').split(',') if x.strip()]
        cur = [x for x in cur if addon_base(x) != addon_base(base)] + ([base] if on else [])
        eng.setSetting('stremio_servers', ','.join(cur[:40]))
    except Exception:
        pass


def _facade(src, on, tok=None):
    """Kodi: one row -> its existing store (stremio_servers / iptv.json / pinned_chats / radio.json).
    -> False when the row could not be written (an Xtream row whose login is on another device, a failure)"""
    if src.get('type') == 'stremio':
        _engine_stremio(src['url'], on)
        return True
    if src.get('type') not in FACADE:
        return True
    from resources.lib import common
    try:
        import xbmcaddon
        eng = xbmcaddon.Addon('plugin.video.telescope')
    except Exception:
        eng = None
    try:
        iptv0 = common.load('iptv.json', {})
        radio0 = common.load('radio.json', {})
        pins0 = [x.strip() for x in (eng.getSetting('pinned_chats') if eng else '').split(',') if x.strip()]
        stashes = common.load(STASH_FILE, {})
        stashes = stashes if isinstance(stashes, dict) else {}
        iptv, radio, pins, st = facade_apply(src, on, iptv0 if isinstance(iptv0, dict) else {}, radio0 if isinstance(radio0, dict) else {},
                                             pins0, tok, stashes.get(src['id']), _other_users(src))
        done = True
        if src['type'] in ('m3u', 'xtream', 'xmltv'):
            old = iptv0 if isinstance(iptv0, dict) else {}
            new = dict(old, m3u=iptv['m3u'], epg=iptv['epg'])
            if [x for k in ('m3u', 'epg') for x in old.get(k) or [] if x not in new[k]] or \
                    [x for k in ('m3u', 'epg') for x in new[k] if x not in (old.get(k) or [])]:
                common.save('iptv.json', new)
                _iptv_changed()
            if on and src['type'] == 'xtream':
                done = any(norm_url(_xtream(x.get('url'))[0]) == norm_url(src['url']) and
                           (not (tok or {}).get('user') or _xtream(x.get('url'))[1] == tok['user']) for x in new['m3u'])
        elif src['type'] == 'radio':
            common.save('radio.json', dict(radio0 if isinstance(radio0, dict) else {}, own=radio['own']))
        elif src['type'] == 'tg' and eng and pins != pins0:
            eng.setSetting('pinned_chats', ','.join(pins))
        if st:
            stashes[src['id']] = st
        else:
            stashes.pop(src['id'], None)
        common.save(STASH_FILE, stashes)
        return done
    except Exception:
        return False


def _other_users(src):
    """the users that other My sources rows hold on the same Xtream server"""
    if src.get('type') != 'xtream':
        return ()
    from resources.lib import common
    lst, tok = common.load(FILE, {}), _tokens()
    lst = lst.get('items') if isinstance(lst, dict) else lst
    return tuple(_s((tok.get(x.get('id')) or {}).get('user')) for x in lst or [] if isinstance(x, dict) and x.get('type') == 'xtream' and
                 x.get('id') != src.get('id') and norm_url(x.get('url')) == norm_url(src.get('url')) and (tok.get(x.get('id')) or {}).get('user'))


def _iptv_changed():
    """the service refreshes the channel list once, a moment after the last change (service.iptv_due_job)"""
    try:
        import xbmcgui
        xbmcgui.Window(10000).setProperty('NovaTV.iptv_due', str(time.time()))
    except Exception:
        pass


APPLIED_FILE = 'mysources_applied.json'     # this device only: what reconcile() last wrote into the stores


def reconcile():
    """9.4.8: rows that came by sync (added / switched / deleted on the web or another Kodi) reach this device's
    stores - live TV, radio, Telegram pins, Stremio servers - exactly as a row added here. Never raises."""
    from resources.lib import common
    try:
        lst = load_list()
        todo, now = facade_plan(lst, common.load(APPLIED_FILE, {}))
        tok = _tokens()
        for src, on in todo:
            if not _facade(src, on, tok.get(src.get('id'))) and on:
                now.pop(src.get('id'), None)            # not written (no login here yet): tried again next time
        if todo or now != common.load(APPLIED_FILE, {}):
            common.save(APPLIED_FILE, now)
        return len(todo)
    except Exception:
        return 0


def _index(src, fresh=False):
    from resources.lib import common
    cache = common.load(INDEX_FILE, {})
    cache = cache if isinstance(cache, dict) else {}
    hit = cache.get(src['id']) or {}
    if not fresh and hit.get('u') == norm_url(src.get('url')) and time.time() - float(hit.get('t') or 0) < INDEX_TTL:
        return hit.get('i') or []
    try:
        idx = index_of(gather(src, _fetch_text, _tokens().get(src['id'])).get('items'))
    except Exception:
        idx = hit.get('i') or []
    bad = set(((src.get('check') or {}).get('bad')) or [])
    idx = [dict(x, b=1) if x['u'] in bad else x for x in idx]
    cache = common.load(INDEX_FILE, {})                 # read again: other sources were indexed meanwhile
    cache = cache if isinstance(cache, dict) else {}
    cache[src['id']] = {'t': time.time(), 'u': norm_url(src.get('url')), 'i': idx}
    common.save(INDEX_FILE, cache)
    return idx


def search(q, content=''):
    """9.4.8: My sources in every Kodi search (providers.run_search 'internal:mysrc'): the 'self' sources from their
    index (built on this device, kept INDEX_TTL), Jellyfin / Emby by their own search. -> Kodi rows"""
    reconcile()
    lst = [s for s in load_list() if s.get('on') is not False and content_matches(s.get('content'), content)]
    idx, rows, lock = {}, [], threading.Lock()

    def work(s):
        try:
            if 'index' in surfaces_of(s.get('type')):
                i = _index(s)
                with lock:
                    idx[s['id']] = i
            elif s.get('type') in ('jellyfin', 'emby'):
                tok = _tokens().get(s['id']) or {}
                if tok.get('token'):
                    from urllib.parse import quote
                    j = json.loads(_fetch_text(s['url'].rstrip('/') + '/Items?searchTerm=' + quote(q) + '&Recursive=true&Limit=100',
                                               {'X-Emby-Token': tok['token']}))
                    with lock:
                        rows.extend(remote_rows(s, j.get('Items'), tok))
        except Exception:
            pass
    ths = [threading.Thread(target=work, args=(s,), daemon=True) for s in lst]
    for th in ths:
        th.start()
    end = time.time() + 10
    for th in ths:
        th.join(max(0.1, end - time.time()))
    with lock:
        return search_rows(lst, q, dict(idx), content) + list(rows)


def title_links(q):
    """11.0.2: My sources for one title (films AND episodes, every name) -> (Kodi rows, skipped). q as links_for."""
    reconcile()

    def get_json(url, headers):
        t = _fetch_text(url, headers or None)
        return json.loads(t) if t else {}

    def idx(src):
        try:
            return _index(src) or None
        except Exception:
            return None
    return links_for(q, load_list(), _tokens(), get_json, idx)


def links_dir(handle, p):
    """11.0.2: title_links as a plugin directory for TeleScope (plugin://plugin.video.nova/?a=mysrc_links&type=..&title=..
    &alts=a|b&year=..&season=..&episode=..). Playable rows (label, file = the link, plot = the source); the skipped
    sources come last as one non-playable row labelled __skipped__ whose plot is their JSON."""
    import xbmcgui
    import xbmcplugin
    q = {'type': p.get('type') or 'movie', 'title': p.get('title') or '', 'alts': [x for x in (p.get('alts') or '').split('|') if x],
         'year': p.get('year') or None, 'season': p.get('season') or None, 'episode': p.get('episode') or None}
    try:
        rows, skipped = title_links(q)
    except Exception as e:
        rows, skipped = [], [{'from': 'My sources', 'why': 'error:%s' % type(e).__name__}]
    for r in rows or []:
        li = xbmcgui.ListItem(_s(r.get('label')) or 'video')
        li.setInfo('video', {'plot': _s(r.get('source') or r.get('plot'))})
        li.setProperty('IsPlayable', 'true')
        xbmcplugin.addDirectoryItem(handle, _s(r.get('file')), li, False)
    li = xbmcgui.ListItem('__skipped__')
    li.setInfo('video', {'plot': json.dumps(skipped or [], ensure_ascii=False)})
    xbmcplugin.addDirectoryItem(handle, 'plugin://plugin.video.nova/?a=noop', li, False)
    xbmcplugin.endOfDirectory(handle, cacheToDisc=False)


KEYS_FILE = 'mysources_keys.json'     # this device only: hashes of what each source holds ("already in another source")


class _Matcher(object):
    """TeleScope's own title / language rules, read from its folder (None when it is not there)"""

    def __init__(self, folder):
        import importlib
        import sys
        import types
        if 'tn_match' not in sys.modules:
            m = types.ModuleType('tn_match')
            m.__path__ = [folder]
            sys.modules['tn_match'] = m
        self.p, self.m = importlib.import_module('tn_match.parser'), importlib.import_module('tn_match.matcher')
        self.audio_names = self.p.audio_names

    def wrong(self, name, target):
        """is this file another title, episode or year?"""
        verdict, _, why = self.m.evaluate({'name': name, 'mime': 'video/mp4', 'parsed': self.p.parse(name), 'size': 0, 'duration': 0}, target)
        return verdict == 'reject' and not re.search('not a video|trailer|sample|extras|junk|too small|season pack|duration|too short', ' '.join(why).lower())


def _matcher():
    try:
        import os
        import xbmcvfs
        return _Matcher(os.path.join(xbmcvfs.translatePath('special://home/addons/plugin.video.telescope'), 'resources', 'lib'))
    except Exception:
        return None


def _run_check(src, stop=None, on_step=None, bg=False):
    """one check with this device's manners; a failed one never wipes a good one -> the check to keep"""
    import xbmc
    from resources.lib import common, profiles
    keys = common.load(KEYS_FILE, {})
    keys = keys if isinstance(keys, dict) else {}
    on = set(x['id'] for x in load_list() if x.get('on') is not False and x['id'] != src.get('id'))
    try:
        weak = 0 < int(profiles.ram_mb() or 0) < 1500
    except Exception:
        weak = False
    c = deep_check(src, _fetch_text, token=_tokens().get(src.get('id')) or src.get('_token'), stop=stop, on_step=on_step, bg=bg, weak=weak,
                   matcher=_matcher(), playing=lambda: xbmc.getCondVisibility('Player.HasMedia'), gap=0.6 if bg else 0.12, per=1 if bg else 3, conc=2 if bg else 6,
                   keys_of=lambda t: set(h for i, k in keys.items() if i in on and k.get('t') == t for h in k.get('k') or []))
    k = c.pop('_keys', None)
    if k and src.get('id'):
        keys = common.load(KEYS_FILE, {})
        common.save(KEYS_FILE, dict(keys if isinstance(keys, dict) else {}, **{src['id']: k}))
    return srcscan.keep(src.get('check'), c)


def _do_check(src):
    import xbmcgui
    dp = xbmcgui.DialogProgress()
    dp.create(_t('title'), _t('checking'))
    try:
        return _run_check(src, dp.iscanceled, lambda d, n, found: dp.update(int(100 * d / max(1, n)) if n else 0, _s(src.get('name')) + '\n' + _t('checking') + (' %d/%d' % (d, n) if n else ' %d' % found)))
    finally:
        dp.close()


def _save_check(eid, c):
    """only the check of the row as it is now: the list may have changed while the check ran"""
    save_list([dict(x, check=c) if x['id'] == eid else x for x in load_list()])


def quiet_check():
    """service.py, only while nothing plays and outside light mode: the oldest check older than 7 days -> checked or not"""
    src = srcscan.due(load_list(), time.time() * 1000, 7)
    if not src:
        return False
    c = _run_check(src, bg=True)
    if c.get('partial') != 'play' or c.get('score') is not None:
        _save_check(src['id'], c)
    return True


def sniff(det, fetch_text):
    """the content decides what the address only hinted at; the guess stays when nothing can be read. A live HLS
    stream becomes a live TV channel (a list of one), a film (#EXT-X-ENDLIST) stays a direct link"""
    det = dict(det)
    try:
        text = fetch_text(det['url'])
        c = detect_content(text=text)
    except Exception:
        return det
    if c.get('type'):
        det.update(c)
        if c.get('why') == 'hls':
            v = re.search(r'#EXT-X-STREAM-INF[^\r\n]*[\r\n]+([^#\r\n]+)', text)
            try:
                text = fetch_text(urljoin(det['url'], v.group(1).strip())) if v else text
            except Exception:
                pass
            if not re.search('#EXT-X-ENDLIST|PLAYLIST-TYPE:VOD', text):
                det.update({'type': 'm3u', 'content': 'live'})
    return det


def _file_det(path):
    import xbmcvfs
    try:
        with xbmcvfs.File(path, 'rb') as f:
            text = m3ulib.decode_text(m3ulib.unpack(bytes(f.readBytes())))
    except Exception:
        return {}
    name = re.split(r'[\\/]', path)[-1]
    det = detect_content(text=text)
    det.update({'url': 'file:' + name, 'name': re.sub(r'\.[^.]+$', '', name)})
    if det.get('type'):
        det['rows'] = parse_items(det['type'], text, '')
    return det


def add_flow(preset_type=''):
    import xbmcgui
    d = xbmcgui.Dialog()
    i = d.select(_t('add'), [_t('input'), _t('file')])
    if i < 0:
        return
    if i == 1:
        path = d.browse(1, _t('file'), 'files', '.m3u|.m3u8|.gz|.zip|.xml|.txt|.json')
        det = _file_det(path) if path else {}
        raw = path
    else:
        raw = d.input(_t('input'))
        det = detect_input(raw) if raw else {}
    if not raw:
        return
    if det.get('why') == 'portal':
        d.ok(_t('title'), _t('portal'))
        return
    if preset_type and not det.get('type'):
        det['type'] = preset_type
    if not det.get('type') or det.get('hint'):
        det = sniff(det, _fetch_text)
    if not det.get('type'):
        i = d.select(_t('type'), list(TYPES))
        if i < 0:
            return
        det['type'] = TYPES[i]
    if NEEDS_TOKEN.get(det['type']) == 'token' and not det.get('token'):
        det['token'] = d.input(_t('token'), option=xbmcgui.ALPHANUM_HIDE_INPUT) or ''
    if NEEDS_TOKEN.get(det['type']) == 'userpass' and not det.get('pass'):
        det['user'] = d.input(_t('user')) or ''
        det['pass'] = d.input(_t('pass'), option=xbmcgui.ALPHANUM_HIDE_INPUT) or ''
    if det.get('pasted'):
        det['rows'] = parse_items(det['type'], det.get('text', ''), '')
    lst = load_list()
    e = make_entry(det, prio=len(lst))
    e['_token'] = token_of(det)
    c = _do_check(e)
    e.pop('_token', None)
    e['check'] = c
    ai = rule_classify(e, c)
    e['name'], e['content'] = ai['name'] or e['name'], ai['content']
    body = _summary(e) + ('\n' + _t('low') if (c.get('score') or 0) < 30 else '') + \
        ('\n' + _t('e_' + c['err']) if c.get('err') in ('fetch', 'type') else '')
    d.textviewer(e['name'], body)
    if not d.yesno(_t('add'), _t('add_q')):       # never blocked by the score
        return
    tok = token_of(det)
    if tok:
        _put_token(e['id'], tok)
    save_list(upsert(load_list(), e))
    _facade(e, True, tok)


def _actions(s):
    """[(label, '?a=...')] of one source: its menu and its context menu"""
    def u(act, extra=''):
        return '?a=%s&id=%s%s' % (act, s['id'], extra)
    return ([(_t('login'), u('mysrc_login'))] if s['type'] == 'xtream' else []) + [
        (_t('recheck'), u('mysrc_check')), (_t('on') + '/' + _t('off'), u('mysrc_toggle')),
        (_t('up'), u('mysrc_move', '&d=-1')), (_t('down'), u('mysrc_move', '&d=1')), (_t('del'), u('mysrc_del'))]


def route(a, params):
    """default.py: a in ('mysrc', 'mysrc_add', 'mysrc_del', 'mysrc_check' (id=all / sort: the whole list), 'mysrc_menu', 'mysrc_move', 'mysrc_toggle')"""
    import sys
    import xbmc
    import xbmcgui
    import xbmcplugin
    pid = params.get('id', '')
    if a == 'mysrc_add':
        add_flow(params.get('type', ''))
        xbmc.executebuiltin('Container.Refresh')
        return
    if a == 'mysrc':
        reconcile()                     # 9.4.8: rows that came by sync reach live TV / radio / Telegram / Stremio
    lst = load_list()
    src = ([x for x in lst if x['id'] == pid] or [None])[0]
    if a == 'mysrc_open' and src:       # 9.4.8: browse a source's own contents (index), each link playable
        h = int(sys.argv[1])
        rows = search_rows([dict(src, on=True)], '', {src['id']: _index(src)}) if 'index' in surfaces_of(src.get('type')) else []
        for it in rows:
            li = xbmcgui.ListItem(it['label'])
            li.setInfo('video', {'title': it['label'], 'plot': it['plot']})
            li.setProperty('IsPlayable', 'true')
            xbmcplugin.addDirectoryItem(h, it['file'], li, False)
        xbmcplugin.endOfDirectory(h, cacheToDisc=False)
        return
    if a == 'mysrc_del' and src and xbmcgui.Dialog().yesno(_t('del'), _t('del_q') % src['name']):
        from resources.lib import common
        lst, tombs = remove(lst, pid, common.load('mysources_tombs.json', {}))
        common.save('mysources_tombs.json', tombs)
        save_list(lst)
        _facade(src, False, _tokens().get(pid))
        _put_token(pid, None)
        try:
            st = common.load(STASH_FILE, {})
            if isinstance(st, dict) and st.pop(pid, None) is not None:
                common.save(STASH_FILE, st)
        except Exception:
            pass
    elif a == 'mysrc_login' and src:    # a row that came by sync without its login
        dlg = xbmcgui.Dialog()
        user = (dlg.input(_t('user')) or '').strip()
        pw = user and dlg.input(_t('pass'), option=xbmcgui.ALPHANUM_HIDE_INPUT)
        if user and pw:
            _put_token(pid, {'user': user, 'pass': pw})
            _facade(src, src.get('on', True), _tokens().get(pid))
    elif a == 'mysrc_check' and src:
        _save_check(pid, _do_check(src))
    elif a == 'mysrc_check' and pid == 'all':
        from .common import monitor
        mon = monitor()                 # 11.8.0: the process's one Monitor (common.monitor)
        for s in [x for x in lst if x.get('on', True) and x['type'] != 'tg']:
            c = _do_check(s)
            _save_check(s['id'], c)
            if mon.abortRequested() or xbmc.getCondVisibility('Player.HasMedia') or 'stop' in (c.get('partial'), (c.get('fail') or {}).get('err')):
                break
    elif a == 'mysrc_check' and pid == 'sort':
        from resources.lib import common
        st = common.load(LOCAL_FILE, {}) or {}
        common.save(LOCAL_FILE, dict(st, by_score=not st.get('by_score')))
    elif a == 'mysrc_menu' and pid == 'sum':
        xbmcgui.Dialog().textviewer(_t('sum'), '\n'.join(_totals(lst)))
        return
    elif a == 'mysrc_menu' and src:     # one press: everything about this source
        acts = [(_t('details'), '')] + _actions(src)
        i = xbmcgui.Dialog().select(src['name'], [x[0] for x in acts])
        if i == 0:
            xbmcgui.Dialog().textviewer(src['name'], details(src, lst))
        elif i > 0:
            xbmc.executebuiltin('RunPlugin(%s%s)' % (sys.argv[0], acts[i][1]))
        return
    elif a == 'mysrc_move' and src:
        save_list(move(lst, pid, int(params.get('d', '1'))))
    elif a == 'mysrc_toggle' and src:
        save_list(toggle(lst, pid))
        _facade(src, not src.get('on', True), _tokens().get(pid))
    if a != 'mysrc':
        xbmc.executebuiltin('Container.Refresh')
        return
    h = int(sys.argv[1])
    base = sys.argv[0]
    from resources.lib import common
    by_score = bool((common.load(LOCAL_FILE, {}) or {}).get('by_score'))

    def top(label, plot, url):
        li = xbmcgui.ListItem(label)
        li.setInfo('video', {'plot': plot})
        xbmcplugin.addDirectoryItem(h, base + url, li, False)
    top('[B]+ %s[/B]' % _t('add'), '', '?a=mysrc_add')
    if lst:
        tot = _totals(lst)
        top('[B]%s[/B]  [COLOR gray]%s[/COLOR]' % (_t('sum'), tot[0]), '\n'.join(tot), '?a=mysrc_menu&id=sum')
        top(_t('all'), '\n'.join(tot), '?a=mysrc_check&id=all')
        top(_t('by_score' if by_score else 'by_own'), '', '?a=mysrc_check&id=sort')
    if by_score:
        lst = sorted(lst, key=lambda s: (not s.get('on', True), -((s.get('check') or {}).get('score') if not srcstat.is_old(s.get('check')) and (s.get('check') or {}).get('score') is not None else -1)))
    for s in lst:
        c = s.get('check') or {}
        v = srcstat.view(s.get('check'), _lang())
        mark = '' if v['level'] < 0 else '[COLOR %s][B]%s %s[/B][/COLOR]  ' % (('FFE57373', 'FFFFB74D', 'FF80CBC4', 'FF81C784')[v['level']], c['score'], v['word'])
        li = xbmcgui.ListItem('%s  %s[COLOR gray]%s[/COLOR]' % (s['name'], mark, v['verdict'] if s.get('on', True) else _t('off')))
        li.setInfo('video', {'plot': _summary(s)})
        li.addContextMenuItems([(_t('details'), 'RunPlugin(%s?a=mysrc_menu&id=%s)' % (base, s['id']))] + [(n, 'RunPlugin(%s%s)' % (base, u)) for n, u in _actions(s)])
        if 'index' in surfaces_of(s.get('type')) and s.get('on', True):     # 9.4.8: a 'self' source opens its contents
            xbmcplugin.addDirectoryItem(h, base + '?a=mysrc_open&id=' + s['id'], li, True)
            continue
        xbmcplugin.addDirectoryItem(h, base + '?a=mysrc_menu&id=' + s['id'], li, False)
    xbmcplugin.endOfDirectory(h)
