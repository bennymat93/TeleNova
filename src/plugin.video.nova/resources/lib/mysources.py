# -*- coding: utf-8 -*-
"""TeleNova V7.1 - "My sources" (HANDOFF 4ט2) for Kodi nova. Same model, detection, score formula, counts and
totals as web/mysources.js (shared vectors in src/qa/web/mysources/). The pure core imports nothing from Kodi so
src/qa/t_mysources.py runs it standalone; the screens (route()) import xbmc lazily.

Boundaries: nothing bundled or suggested, no indexers; a low score never blocks adding; tokens / Xtream passwords
live only in mysources_tokens.json (never synced, never logged, never inside a list row). Kodi has no CORS, so
'unknown' here means only an opaque/odd answer; a timeout is 'broken'. Python 3.8.
"""
import json
import math
import re
import threading
import time

try:                                    # py3 only add-on; the urllib import is lazy-safe for tests
    from urllib.parse import unquote, urljoin, urlparse
except ImportError:                     # pragma: no cover
    unquote = urljoin = urlparse = None

try:
    from . import m3ulib                # the playlist / guide reader shared with iptv.py
except ImportError:                     # t_mysources.py loads this file alone
    import m3ulib

TYPES = ('stremio', 'm3u', 'xtream', 'xmltv', 'tg', 'radio', 'direct', 'dir', 'rss', 'json_catalog', 'json_list',
         'list', 'jellyfin', 'emby', 'plex')
KINDS = ('movie', 'series', 'live', 'radio', 'other')
CONTENTS = ('movie', 'series', 'live', 'radio', 'mixed')
FACADE = {'stremio': 'stremio_servers', 'm3u': 'iptv.json', 'xtream': 'iptv.json', 'xmltv': 'epg', 'tg': 'pinned_chats',
          'radio': 'radio.json'}
LOGICAL = {'stremio': 'stremio', 'm3u': 'iptv', 'xtream': 'iptv', 'xmltv': 'epg', 'tg': 'tg', 'radio': 'radio'}
NEEDS_TOKEN = {'jellyfin': 'token', 'emby': 'token', 'plex': 'token', 'xtream': 'userpass'}
LIM = {'sample': 100, 'conc': 6, 'item_s': 6.0, 'budget_s': 90.0, 'rows': 3000, 'dir_links': 300, 'dir_depth': 2,
       'catalogs': 3, 'metas': 10, 'streams_per_title': 3}
FILE, TOKENS_FILE = 'mysources.json', 'mysources_tokens.json'
LOCAL_FILE, STASH_FILE = 'mysources_local.json', 'mysources_stash.json'   # this device only (not in autosync.FILES)
MEDIA_RX = re.compile(r'\.(mp4|mkv|avi|mov|m4v|webm|ts|m2ts|mpg|mpeg|wmv|flv|m3u8|mp3|aac|m4a|flac|ogg|opus|wav)(\?|#|$)', re.I)
AUDIO_RX = re.compile(r'\.(mp3|aac|m4a|flac|ogg|opus|wav)(\?|#|$)', re.I)
SECRET_KEYS = re.compile(r'^(username|user|password|pass|pwd|token|api_key|apikey|x-plex-token|x-emby-token)=', re.I)


def _s(v):
    return '' if v is None else str(v)


def _clamp01(x):
    try:
        x = float(x)
    except (TypeError, ValueError):
        return 0.0
    if x != x or x < 0:
        return 0.0
    return 1.0 if x > 1 else x


def js_round(x):
    """Math.round of JS (half up), so web and Kodi give the same score"""
    return int(math.floor(x + 0.5))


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


def parse_rss(xml):
    out, newest = [], 0
    for m in re.finditer(r'<(item|entry)[\s>].*?</\1>', _s(xml), re.I | re.S):
        it = m.group(0)
        tm = re.search(r'<title[^>]*>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?</title>', it, re.I | re.S)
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


# ---------------------------------------------------------------- sampling, verdicts, score
def sample(items, n=None):
    n = n or LIM['sample']
    items = list(items or [])
    if len(items) <= n:
        return items
    groups = {}
    order = []
    for it in items:
        g = _s(it.get('group') or it.get('kind'))
        if g not in groups:
            groups[g] = []
            order.append(g)
        groups[g].append(it)
    per = int(math.ceil(float(n) / len(groups)))
    lists = []
    for g in order:
        l = groups[g]
        step = max(1, len(l) // per)
        lists.append([x for i, x in enumerate(l) if i % step == 0])
    out, i = [], 0
    while len(out) < n:
        anyone = False
        for l in lists:
            if i < len(l):
                out.append(l[i])
                anyone = True
                if len(out) >= n:
                    break
        if not anyone:
            break
        i += 1
    return out


def verdict_of(r):
    if not r:
        return 'unknown'
    if r.get('timeout'):
        return 'broken'
    if r.get('opaque'):
        return 'unknown'
    if r.get('error'):
        return 'broken' if r.get('dns') else 'unknown'
    if r.get('placeholder'):
        return 'broken'
    s = int(r.get('status') or 0)
    if s in (200, 206):
        return 'valid'
    if 400 <= s < 600:
        return 'broken'
    return 'unknown'


def score_of(p):
    p = p or {}
    valid, broken, unknown = float(p.get('valid') or 0), float(p.get('broken') or 0), float(p.get('unknown') or 0)
    age = p.get('ageDays')
    parts = {
        'validShare': _clamp01(valid / max(1.0, valid + broken)),
        'quantity': _clamp01(math.log10(1 + float(p.get('total_est') or 0)) / 4),
        'quality': 0.5 if p.get('quality') is None else _clamp01(p['quality']),
        'speed': 0.5 if p.get('mbit') is None else _clamp01(float(p['mbit']) / 5),
        'fresh': 0.3 if age is None else (1.0 if age < 30 else 0.6 if age < 365 else 0.3),
        'unique': 1.0 if p.get('dupShare') is None else _clamp01(1 - float(p['dupShare'])),
    }
    W = (('validShare', 0.40), ('quantity', 0.15), ('quality', 0.15), ('speed', 0.10), ('fresh', 0.10), ('unique', 0.10))
    s = 0.0
    for k, w in W:
        s += w * parts[k]
    checked, allc = valid + broken, valid + broken + unknown
    conf = 'low' if checked < 10 or (allc and unknown / allc > 0.5) else 'ok'
    return {'score': js_round(100 * s), 'conf': conf, 'parts': parts,
            'why': [{'k': k, 'w': w, 'v': js_round(parts[k] * 100) / 100.0} for k, w in W]}


def _empty_by_kind():
    return dict((k, {'valid': 0, 'total': 0}) for k in KINDS)


_BT_HEX = re.compile(r'^[0-9a-fA-F]{40}$')


def _bt_hash(h):
    h = _s(h).strip()
    return h.lower() if _BT_HEX.match(h) else ''


def _bt_magnet(st):
    """a Stremio stream with infoHash -> magnet link (fileIdx stays with the Stremio server that plays it)"""
    from urllib.parse import quote
    out = 'magnet:?xt=urn:btih:' + _bt_hash(st.get('infoHash'))
    dn = (st.get('behaviorHints') or {}).get('filename') or ''
    if dn:
        out += '&dn=' + quote(_s(dn), safe='')
    for x in (st.get('sources') or [])[:10]:
        if isinstance(x, str) and x.startswith('tracker:'):
            out += '&tr=' + quote(x[8:], safe='')
    return out


def is_torrent(url):
    return _s(url).lower().startswith('magnet:')


def check_items(items, probe, total=None, budget_s=None, conc=None, clock=None, stop=None, on_step=None):
    """probe(url) -> dict; runs at most `conc` at once, stops at the time budget (partial).
    7.2: torrent (magnet) rows are never probed and never counted broken - res['torrent'] = how many there are
    (they play through Real-Debrid or a torrent engine)."""
    tor = len([1 for it in items if is_torrent(it.get('url'))])
    if tor:
        items = [it for it in items if not is_torrent(it.get('url'))]
    res = _check_items(items, probe, total, budget_s, conc, clock, stop, on_step)
    if tor:
        res['torrent'] = tor
    return res


def _check_items(items, probe, total=None, budget_s=None, conc=None, clock=None, stop=None, on_step=None):
    clock = clock or time.time
    t0, budget = clock(), budget_s or LIM['budget_s']
    picks = sample(items)
    res = {'n': len(picks), 'valid': 0, 'broken': 0, 'unknown': 0, 'sampled': len(picks), 'total_est': total or len(items),
           'partial': False, 'byKind': _empty_by_kind()}
    skinds = _empty_by_kind()
    lock = threading.Lock()
    queue = list(enumerate(picks))
    done = [0]
    active = [0, 0]

    def worker():
        while True:
            with lock:
                if not queue or (stop and stop()) or clock() - t0 > budget:
                    return
                _, it = queue.pop(0)
                active[0] += 1
                active[1] = max(active[1], active[0])
            try:
                v = verdict_of(probe(it['url']))
            except Exception:
                v = 'unknown'
            with lock:
                active[0] -= 1
                res[v] += 1
                k = it.get('kind') if it.get('kind') in KINDS else 'other'
                skinds[k]['total'] += 1
                if v == 'valid':
                    skinds[k]['valid'] += 1
                done[0] += 1
            if on_step:
                try:
                    on_step(done[0], len(picks))
                except Exception:
                    pass
    threads = [threading.Thread(target=worker, daemon=True) for _ in range(min(conc or LIM['conc'], len(picks)))]
    for th in threads:
        th.start()
    for th in threads:
        th.join()
    res['maxActive'] = active[1]
    res['partial'] = done[0] < len(picks)
    allk = _empty_by_kind()
    for it in items:
        allk[it.get('kind') if it.get('kind') in KINDS else 'other']['total'] += 1
    scale = float(res['total_est']) / len(items) if items else 1.0
    for k in KINDS:
        tot = js_round(allk[k]['total'] * scale)
        sk = skinds[k]
        res['byKind'][k] = {'total': tot, 'valid': js_round(tot * float(sk['valid']) / sk['total']) if sk['total'] else 0}
    return res


def make_probe(opener=None, timeout=None):
    """default probe for Kodi: GET Range 0-1, 6 s; any timeout = broken"""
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
            return {'status': e.code}
        except socket.timeout:
            return {'timeout': True}
        except urllib.error.URLError as e:
            if isinstance(getattr(e, 'reason', None), socket.timeout):
                return {'timeout': True}
            return {'error': True, 'dns': isinstance(getattr(e, 'reason', None), socket.gaierror)}
        except Exception:
            return {'error': True}
    return probe


def gather(src, fetch_text, token=None):
    """-> dict(items, total[, meta][, unsupported]); fetch_text(url, headers=None) -> str"""
    t, base = src.get('type'), full_url(src, token)
    if src.get('rows'):
        return {'items': src['rows'], 'total': len(src['rows'])}
    if t == 'stremio':
        b = addon_base(base)
        man = json.loads(fetch_text(b + '/manifest.json'))
        res_names = [r if isinstance(r, str) else (r or {}).get('name') for r in man.get('resources') or []]
        cats = [c for c in man.get('catalogs') or [] if c.get('type') and c.get('id')]
        meta = {'name': _s(man.get('name')), 'types': man.get('types') or [],
                'search': any(any((e or {}).get('name') == 'search' for e in c.get('extra') or []) or 'search' in (c.get('extraSupported') or []) for c in cats)}
        titles, count = [], 0
        for c in cats[:LIM['catalogs']]:
            try:
                metas = json.loads(fetch_text('%s/catalog/%s/%s.json' % (b, c['type'], c['id']))).get('metas') or []
            except Exception:
                continue
            count += len(metas)
            titles += [(m.get('type') or c['type'], _s(m.get('id')), _s(m.get('name'))) for m in metas if m.get('id')]
        items = []
        if 'stream' in res_names:
            for typ, tid, name in [x for x in titles if x[1].startswith('tt')][:LIM['metas']]:
                try:
                    streams = json.loads(fetch_text('%s/stream/%s/%s.json' % (b, typ, tid))).get('streams') or []
                except Exception:
                    continue
                # 7.2 (4יב): infoHash streams are kept too (as a magnet: link, marked torrent) - never dropped
                for s in [s for s in streams if s.get('url') or _bt_hash(s.get('infoHash'))][:LIM['streams_per_title']]:
                    it = {'name': _s(s.get('title') or s.get('name') or name), 'url': s.get('url') or _bt_magnet(s),
                          'kind': {'movie': 'movie', 'series': 'series', 'tv': 'live'}.get(typ, 'other'), 'group': tid}
                    if is_torrent(it['url']):
                        it['torrent'] = True
                    items.append(it)
        return {'items': items, 'total': max(count, len(items)), 'meta': meta}
    if t in ('radio', 'direct'):
        return {'items': [{'name': src.get('name') or base, 'url': base, 'kind': 'radio' if t == 'radio' else kind_of_name(src.get('name'), base), 'group': ''}], 'total': 1}
    if t == 'tg':
        return {'items': [], 'total': 0, 'unsupported': 'tg_line'}
    if t in ('jellyfin', 'emby', 'plex'):
        if not (token or {}).get('token'):
            return {'items': [], 'total': 0, 'unsupported': 'need_token'}
        if t == 'plex':
            return {'items': [], 'total': 0, 'unsupported': 'plex_kodi'}   # Kodi: use the Plex add-on; counted on web
        hdr = {'X-Emby-Token': token['token']}
        j = json.loads(fetch_text(base.rstrip('/') + '/Items?Recursive=true&IncludeItemTypes=Movie,Series,Episode,Audio&Limit=100', hdr))
        items = [{'name': _s(x.get('Name')), 'url': '%s/%s/%s/stream?static=true' % (base.rstrip('/'), 'Audio' if x.get('Type') == 'Audio' else 'Videos', x.get('Id')),
                  'kind': {'Movie': 'movie', 'Audio': 'radio'}.get(x.get('Type'), 'series'), 'group': _s(x.get('Type'))} for x in j.get('Items') or []]
        return {'items': items, 'total': int(j.get('TotalRecordCount') or len(items))}
    if t == 'xtream':
        tok = token or {}
        if not tok.get('user') or not tok.get('pass'):
            return {'items': [], 'total': 0, 'unsupported': 'need_token'}
        from urllib.parse import quote
        text = fetch_text('%s/get.php?username=%s&password=%s&type=m3u_plus&output=ts' % (base.rstrip('/'), quote(tok['user'], safe=''), quote(tok['pass'], safe='')))
        return {'items': parse_m3u(text), 'total': count_m3u(text)}
    if t == 'xmltv':
        x = _s(fetch_text(base))
        ch = len(re.findall(r'<channel\s[^>]*id=', x, re.I))
        return {'items': [], 'total': ch, 'xmltv': ch}
    if t == 'dir':
        seen, allit = set(), []

        def walk(u, depth):
            if u in seen or len(allit) >= LIM['dir_links']:
                return
            seen.add(u)
            its, subs = parse_dir(fetch_text(u), u)
            allit.extend(its[:LIM['dir_links'] - len(allit)])
            if depth < LIM['dir_depth']:
                for s in subs[:20]:
                    try:
                        walk(s, depth + 1)
                    except Exception:
                        pass
        walk(base, 0)
        return {'items': allit, 'total': len(allit)}
    if t == 'm3u' and m3ulib.STREAM.match(base):        # rtmp / udp: nothing to read ahead, Kodi opens it when it plays
        return {'items': [{'name': src.get('name') or base, 'url': base, 'kind': 'live', 'group': ''}], 'total': 1}
    text = fetch_text(base)
    if t == 'm3u' and m3ulib.is_hls(text):              # one live stream kept as a list of one
        return {'items': [{'name': src.get('name') or base, 'url': base, 'kind': 'live', 'group': ''}], 'total': 1}
    items = parse_items(t, text, base)
    return {'items': items, 'total': count_m3u(text) if t == 'm3u' else len(items)}


def deep_check(src, fetch_text, probe=None, token=None, existing=None, clock=None, on_step=None, stop=None):
    clock = clock or time.time
    check = {'at': int(clock() * 1000), 'score': 0, 'n': 0, 'valid': 0, 'broken': 0, 'unknown': 0, 'byKind': _empty_by_kind(),
             'sampled': 0, 'total_est': 0, 'conf': 'low', 'why': score_of({})['why'], 'partial': False, 'err': ''}
    try:
        g = gather(src, fetch_text, token)
    except Exception:
        check['err'] = 'fetch'
        return check
    if g.get('unsupported'):
        check['err'] = g['unsupported']
        return check
    items = g.get('items') or []
    check['total_est'] = g.get('total') or len(items)
    if g.get('meta'):
        check['meta'] = g['meta']
    if 'xmltv' in g:
        check['byKind']['other'] = {'valid': g['xmltv'], 'total': g['xmltv']}
        check['valid'] = g['xmltv']
        check.update(dict((k, v) for k, v in score_of({'valid': 10 if g['xmltv'] else 0, 'broken': 0 if g['xmltv'] else 10, 'total_est': g['xmltv']}).items() if k in ('score', 'conf', 'why')))
        return check
    r = check_items(items, probe or make_probe(), total=check['total_est'], clock=clock, stop=stop, on_step=on_step)
    for k in ('n', 'valid', 'broken', 'unknown', 'sampled', 'byKind', 'partial'):
        check[k] = r[k]
    if r.get('torrent'):
        check['torrent'] = r['torrent']              # 7.2: counted apart, never "broken"
    keys = existing or set()
    dup = (len([1 for it in items if norm_url(it['url']) in keys]) / float(len(items))) if items and keys else 0
    named = [it for it in items if re.search(r'\b(2160p|4k|uhd|1080p|720p|480p|360p|sd)\b', it['name'], re.I)]
    quality = (len([1 for it in named if re.search(r'\b(2160p|4k|uhd|1080p|720p)\b', it['name'], re.I)]) / float(len(named))) if named else None
    sc = score_of({'valid': r['valid'], 'broken': r['broken'], 'unknown': r['unknown'], 'total_est': check['total_est'], 'quality': quality, 'dupShare': dup})
    check.update({'score': sc['score'], 'conf': sc['conf'], 'why': sc['why']})
    return check


# ---------------------------------------------------------------- counts + totals (4ט2 addendum)
def counts_of(src):
    bk = ((src or {}).get('check') or {}).get('byKind') or {}
    return dict((k, {'valid': max(0, int((bk.get(k) or {}).get('valid') or 0)), 'total': max(0, int((bk.get(k) or {}).get('total') or 0))}) for k in KINDS)


def totals(lst):
    per = _empty_by_kind()
    unchecked = 0
    for s in lst or []:
        if not s or s.get('on') is False:
            continue
        if not s.get('check'):
            unchecked += 1
            continue
        c = counts_of(s)
        for k in KINDS:
            per[k]['valid'] += c[k]['valid']
            per[k]['total'] += c[k]['total']
    allc = {'valid': sum(per[k]['valid'] for k in KINDS), 'total': sum(per[k]['total'] for k in KINDS)}
    return {'per': per, 'all': allc, 'unchecked': unchecked}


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
    bk = (check or {}).get('byKind') or {}
    kinds = [k for k in KINDS if (bk.get(k) or {}).get('total')]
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
            if x.get('b') or not re.match(r'(?i)^https?://', u):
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
    'he': {'title': 'מקורות שלי', 'add': 'הוספת מקור', 'input': 'קישור / @ערוץ / manifest.json', 'checking': 'בודק…', 'add_q': 'להוסיף את המקור?',
           'torrent_n': '%s קישורי טורנט (ניגון דרך RD או מנוע טורנטים)', 'valid_of': '%s תקינים מתוך %s', 'score': 'ציון %s', 'score_est': 'ציון משוער %s', 'low': 'ציון נמוך – אפשר להוסיף בכל זאת.',
           'not_checked': 'לא נבדק', 'on': 'פעיל', 'off': 'כבוי', 'edit': 'עריכה', 'recheck': 'בדיקה חוזרת', 'up': 'למעלה', 'down': 'למטה',
           'del': 'מחיקה', 'del_q': 'למחוק את "%s"?', 'totals': 'סה"כ', 'grand': 'סה"כ כללי', 'token': 'מפתח גישה', 'user': 'שם משתמש', 'pass': 'סיסמה',
           'k_movie': 'סרטים', 'k_series': 'סדרות/פרקים', 'k_live': 'ערוצי לייב', 'k_radio': 'רדיו', 'k_other': 'אחר', 'e_type': 'לא זוהה סוג המקור',
           'e_fetch': 'לא הצלחתי לקרוא את המקור', 'file': 'בחירת קובץ', 'type': 'סוג',
           'first': 'קיימים %s, מוצגים %s הראשונים', 'login': 'כניסה לחשבון', 'portal': 'פורטל MAC (Stalker / MAG) לא נתמך. בקשו מהספק קישור M3U או פרטי Xtream.'},
    'en': {'title': 'My sources', 'add': 'Add a source', 'input': 'Link / @channel / manifest.json', 'checking': 'Checking…', 'add_q': 'Add this source?',
           'torrent_n': '%s torrent links (play with RD or a torrent engine)', 'valid_of': '%s valid of %s', 'score': 'Score %s', 'score_est': 'Estimated score %s', 'low': 'Low score - you can still add it.',
           'not_checked': 'Not checked', 'on': 'On', 'off': 'Off', 'edit': 'Edit', 'recheck': 'Check again', 'up': 'Up', 'down': 'Down',
           'del': 'Delete', 'del_q': 'Delete "%s"?', 'totals': 'Total', 'grand': 'Grand total', 'token': 'Access key', 'user': 'User name', 'pass': 'Password',
           'k_movie': 'Movies', 'k_series': 'Series/episodes', 'k_live': 'Live channels', 'k_radio': 'Radio', 'k_other': 'Other', 'e_type': 'Source type not recognised',
           'e_fetch': 'Could not read the source', 'file': 'Choose a file', 'type': 'Type',
           'first': '%s in the list, the first %s are shown here', 'login': 'Enter login', 'portal': 'MAC portals (Stalker / MAG) are not supported. Ask the provider for an M3U link or Xtream details.'},
    'ru': {'title': 'Мои источники', 'add': 'Добавить источник', 'input': 'Ссылка / @канал / manifest.json', 'checking': 'Проверка…', 'add_q': 'Добавить источник?',
           'torrent_n': '%s торрент-ссылок (через RD или торрент-движок)', 'valid_of': '%s рабочих из %s', 'score': 'Оценка %s', 'score_est': 'Примерная оценка %s', 'low': 'Низкая оценка - добавить всё равно можно.',
           'not_checked': 'Не проверено', 'on': 'Вкл', 'off': 'Выкл', 'edit': 'Изменить', 'recheck': 'Проверить снова', 'up': 'Вверх', 'down': 'Вниз',
           'del': 'Удалить', 'del_q': 'Удалить «%s»?', 'totals': 'Итого', 'grand': 'Всего', 'token': 'Ключ доступа', 'user': 'Имя пользователя', 'pass': 'Пароль',
           'k_movie': 'Фильмы', 'k_series': 'Сериалы/серии', 'k_live': 'ТВ-каналы', 'k_radio': 'Радио', 'k_other': 'Другое', 'e_type': 'Тип источника не определён',
           'e_fetch': 'Не удалось прочитать источник', 'file': 'Выбрать файл', 'type': 'Тип',
           'first': 'Всего %s, здесь показаны первые %s', 'login': 'Ввести логин', 'portal': 'MAC-порталы (Stalker / MAG) не поддерживаются. Попросите у провайдера ссылку M3U или данные Xtream.'},
}


def _t(key):
    try:
        from resources.lib.common import ui_lang
        lang = ui_lang()
    except Exception:
        lang = 'he'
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
    common.save(FILE, {'items': [dict((k, v) for k, v in x.items() if k not in ('needsMove',)) for x in lst]})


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
        return m3ulib.decode_text(m3ulib.unpack(b''.join(parts)), m.group(1) if m else '')


def _summary(src):
    c = src.get('check')
    if not c:
        return _t('not_checked')
    cs = counts_of(src)
    parts = [(_t('score_est') if c.get('conf') == 'low' else _t('score')) % c.get('score', 0), _t('valid_of') % (c.get('valid', 0), c.get('n', 0))]
    parts += ['%s: %s' % (_t('k_' + k), _t('valid_of') % (cs[k]['valid'], cs[k]['total'])) for k in KINDS if cs[k]['total']]
    if c.get('torrent'):
        parts.append(_t('torrent_n') % c['torrent'])
    if src.get('type') in ('m3u', 'xtream') and int(c.get('total_est') or 0) > LIM['rows']:
        parts.append(_t('first') % (c['total_est'], LIM['rows']))
    return ' · '.join(parts)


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
                    j = json.loads(_fetch_text(s['url'].rstrip('/') + '/Items?searchTerm=' + quote(q) + '&Recursive=true&Limit=30',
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


def _do_check(src):
    import xbmcgui
    dp = xbmcgui.DialogProgress()
    dp.create(_t('title'), _t('checking'))
    try:
        keys = set(norm_url(x['url']) for x in load_list() if x['id'] != src.get('id'))
        return deep_check(src, _fetch_text, token=_tokens().get(src.get('id')) or src.get('_token'), existing=keys,
                          on_step=lambda d, n: dp.update(int(100 * d / max(1, n)), _t('checking') + ' %d/%d' % (d, n)), stop=dp.iscanceled)
    finally:
        dp.close()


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
    body = _summary(e) + ('\n' + _t('low') if c.get('score', 0) < 30 or not c.get('valid') else '') + \
        ('\n' + _t('e_' + c['err']) if c.get('err') in ('fetch', 'type') else '')
    d.textviewer(e['name'], body)
    if not d.yesno(_t('add'), _t('add_q')):       # never blocked by the score
        return
    tok = token_of(det)
    if tok:
        _put_token(e['id'], tok)
    save_list(upsert(load_list(), e))
    _facade(e, True, tok)


def route(a, params):
    """default.py: a in ('mysrc', 'mysrc_add', 'mysrc_del', 'mysrc_check', 'mysrc_move', 'mysrc_toggle')"""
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
        src['check'] = _do_check(src)
        save_list(upsert(lst, src))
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
    li = xbmcgui.ListItem('[B]+ %s[/B]' % _t('add'))
    xbmcplugin.addDirectoryItem(h, base + '?a=mysrc_add', li, False)
    for s in lst:
        label = '%s  [COLOR gray]%s · %s[/COLOR]' % (s['name'], s['type'], _t('on') if s.get('on', True) else _t('off'))
        li = xbmcgui.ListItem(label)
        li.setInfo('video', {'plot': _summary(s)})
        u = lambda act, extra='': 'RunPlugin(%s?a=%s&id=%s%s)' % (base, act, s['id'], extra)
        login = [(_t('login'), u('mysrc_login'))] if s['type'] == 'xtream' else []
        li.addContextMenuItems(login + [(_t('recheck'), u('mysrc_check')), (_t('on') + '/' + _t('off'), u('mysrc_toggle')),
                                (_t('up'), u('mysrc_move', '&d=-1')), (_t('down'), u('mysrc_move', '&d=1')), (_t('del'), u('mysrc_del'))])
        if 'index' in surfaces_of(s.get('type')) and s.get('on', True):     # 9.4.8: a 'self' source opens its contents
            xbmcplugin.addDirectoryItem(h, base + '?a=mysrc_open&id=' + s['id'], li, True)
            continue
        xbmcplugin.addDirectoryItem(h, base + '?a=mysrc_check&id=' + s['id'], li, False)
    tot = totals(lst)
    lines = ['%s: %s' % (_t('k_' + k), _t('valid_of') % (tot['per'][k]['valid'], tot['per'][k]['total'])) for k in KINDS]
    li = xbmcgui.ListItem('[B]%s: %s[/B]' % (_t('grand'), _t('valid_of') % (tot['all']['valid'], tot['all']['total'])))
    li.setInfo('video', {'plot': '\n'.join(lines)})
    xbmcplugin.addDirectoryItem(h, base + '?a=mysrc', li, False)
    xbmcplugin.endOfDirectory(h)
