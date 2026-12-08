# -*- coding: utf-8 -*-
"""Playlists and guides as the world really serves them - the one reader of iptv.py and mysources.py. web/m3ulib.js
is its twin: the same cases (src/qa/web/mysources/m3u_cases.json) run on both sides. Pure: no Kodi, no network.
Python 3.8."""
import io
import json
import re
import zlib
from urllib.parse import quote, urljoin

LIMIT = 300 * 1024 * 1024                # a big Xtream m3u_plus answer (films and series too) passes 64 MB
EXTINF = re.compile(r'^#EXTINF', re.I)
OPTION = re.compile(r'^#(EXTVLCOPT|KODIPROP)\s*:', re.I)
SCHEME = re.compile(r'^[a-z][a-z0-9+.-]*://\S', re.I)
STREAM = re.compile(r'^(rtmp[a-z]*|rtsp[a-z]*|rtp|udp|mms[a-z]*|srt)://\S+$', re.I)     # an address that IS one channel
_ATTR = re.compile(r'\s*([A-Za-z][\w.-]*)\s*=\s*(?:"([^"]*)"|\'([^\']*)\'(?=[\s,]|$)|([^\s,]*))')
_HEAD = re.compile(r'([A-Za-z][\w.-]*)\s*=\s*(?:"([^"]*)"|\'([^\']*)\'|(\S+))')
_JUNK = re.compile(r'\s*[^\s,]+')
# '#EXTINF:-1,tvg-id="x",Name' - a comma after the duration with the attributes still to come
_LATE = re.compile(r'\s*(?:tvg-|group-|channel-|catchup|radio|http-)[\w-]*\s*=\s*["\']', re.I)
LEGACY = {'windows-1251': 'cp1251', 'windows-1252': 'cp1252', 'windows-1255': 'cp1255', 'cp1251': 'cp1251', 'cp1252': 'cp1252',
          'cp1255': 'cp1255', 'koi8-r': 'koi8-r', 'koi8-u': 'koi8-u', 'iso-8859-5': 'iso-8859-5', 'iso-8859-8': 'iso-8859-8',
          'iso-8859-8-i': 'iso-8859-8'}


# ---------------------------------------------------------------- bytes -> text
def unpack(raw, limit=LIMIT):
    """gzip / zip / xz by their first bytes (a list.m3u.gz served as a file); anything else comes back as it is.
    Gives at most `limit` unpacked bytes."""
    raw = bytes(raw or b'')
    if raw[:2] == b'\x1f\x8b':
        out, size = [], 0
        while raw[:2] == b'\x1f\x8b' and size < limit:       # a file may hold several gzip members
            d = zlib.decompressobj(31)
            try:
                part = d.decompress(raw, limit - size)
            except zlib.error:
                if not out:
                    raise
                break
            out.append(part)
            size += len(part)
            raw = d.unused_data
        return b''.join(out)
    if raw[:4] == b'PK\x03\x04':
        import zipfile
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            names = [n for n in z.namelist() if not n.endswith('/')]
            pick = [n for n in names if re.search(r'\.(m3u8?|xml|xmltv|txt)$', n, re.I)] or names
            if not pick:
                return b''
            with z.open(pick[0]) as f:
                return f.read(limit)
    if raw[:6] == b'\xfd7zXZ\x00':
        import lzma                                     # missing on a few Android builds: ImportError = a clear failure
        with lzma.open(io.BytesIO(raw)) as f:
            return f.read(limit)
    return raw


def whole_lines(raw):
    """the complete lines of an answer that was cut in the middle"""
    at = max(raw.rfind(b'\n'), raw.rfind(b'\r')) + 1
    if b'\0' in raw[:400] and (raw[:2] == b'\xff\xfe' or raw[1:2] == b'\0'):
        at += 1                                         # UTF-16 LE: the zero byte belongs to the line end
    return raw[:at]


def _guess(raw):
    """an 8-bit page for text that is not UTF-8: single accented letters inside Latin words = 1252; capitals and the
    last Cyrillic letters = 1251; only the 27 Hebrew letters = 1255"""
    runs = re.findall(b'[\xc0-\xff]+', raw[:400000])
    total = sum(len(x) for x in runs)
    if not total or sum(1 for x in runs if len(x) == 1) * 2 > total:
        return 'cp1252'
    cyr = sum(1 for x in runs for b in x if b < 0xe0 or b > 0xfa)
    return 'cp1251' if cyr * 20 > total else 'cp1255'


def decode_text(raw, charset=''):
    """bytes -> text: BOM, UTF-8, the encoding the XML declares, the server's charset, else 1251 / 1255 / 1252 by the
    letters. A UTF-8 file with a few broken bytes stays UTF-8."""
    raw = bytes(raw or b'')
    if raw[:3] == b'\xef\xbb\xbf':
        raw = raw[3:]
    if raw[:2] in (b'\xff\xfe', b'\xfe\xff'):
        return raw[2:].decode('utf-16-le' if raw[:1] == b'\xff' else 'utf-16-be', 'replace')
    head = raw[:400]
    if head.count(b'\0') * 4 > len(head):               # UTF-16 without a BOM
        return raw.decode('utf-16-le' if head[1:2] == b'\0' else 'utf-16-be', 'replace')
    try:
        return raw.decode('utf-8')
    except UnicodeDecodeError:
        pass
    part = raw[:400000].decode('utf-8', 'replace')
    broken = part.count(u'�')
    if broken * 10 < len(re.findall(u'[^\x00-\x7f�]', part)) or not broken:
        return raw.decode('utf-8', 'replace')
    m = re.match(br'\s*<\?xml[^>]*encoding=["\']([\w-]+)["\']', raw[:200], re.I)
    for enc in ((m.group(1).decode('ascii') if m else ''), str(charset or '')):
        if enc.lower() in LEGACY:
            return raw.decode(LEGACY[enc.lower()], 'replace')
    return raw.decode(_guess(raw), 'replace')


def is_media(raw, content_type=''):
    """the first bytes of an endless stream / a video or audio file (never a list)"""
    raw, ct = bytes(raw or b''), str(content_type or '').lower()
    if b'#EXT' in raw[:16].upper():
        return False
    if re.match(r'(video|audio)/', ct) and 'mpegurl' not in ct:
        return True
    return (raw[:1] == b'\x47' and len(raw) > 188 and raw[188:189] == b'\x47') or raw[4:8] == b'ftyp' or \
        raw[:4] in (b'\x1aE\xdf\xa3', b'OggS') or raw[:3] in (b'ID3', b'FLV')


# ---------------------------------------------------------------- text -> channels
def lines(text):
    """only real line ends: str.splitlines also cuts at U+2028 / U+0085 inside a channel name"""
    return re.split(r'\r\n|\n|\r', str(text or '').lstrip(u'﻿'))


def is_hls(text):
    """an HLS manifest (one stream), not a list of channels"""
    return bool(re.search(r'^\s*#EXT-X-(TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE)', str(text or '')[:65536].replace('\r', '\n'), re.I | re.M))


def looks_list(text):
    """a channel list, with or without its #EXTM3U line"""
    head = str(text or '').lstrip(u'﻿')[:65536].replace('\r', '\n').lstrip()
    return head[:1] == '#' and bool(re.search(r'^\s*(#EXTM3U|#EXTINF)', head, re.I | re.M)) and not is_hls(head)


def attributes(s, i=0):
    """key="v" / key='v' / key=v from position i up to the first comma outside quotes -> ({lower key: value}, where the
    name starts, -1 when there is no comma)"""
    out = {}
    while i < len(s):
        if s[i] == ',':
            if _LATE.match(s, i + 1):
                i += 1
                continue
            return out, i + 1
        m = _ATTR.match(s, i)
        if m:
            v = next(g for g in m.groups()[1:] if g is not None)
            out[m.group(1).lower()] = v.strip()
        else:
            m = _JUNK.match(s, i)
        i = m.end() if m else i + 1
    return out, -1


def extinf(line):
    """'#EXTINF:-1 tvg-id="x" group-title="A, B",Name, with a comma' -> (duration, attrs, name)"""
    m = re.match(r'#EXTINF\s*:?\s*(-?\d+)?(?:\.\d+)?', line, re.I)
    attrs, at = attributes(line, m.end())
    name = line[at:].strip() if at > 0 else ''
    return int(m.group(1)) if m.group(1) else -1, attrs, name or attrs.get('tvg-name', '')


def resolve(url, base):
    return urljoin(base, url) if re.match(r'https?://', base or '', re.I) and not SCHEME.match(url) else url


def _exthttp(url, raw):
    """#EXTHTTP:{"User-Agent": "x"} -> Kodi's url|Header=value"""
    try:
        h = json.loads(raw)
    except ValueError:
        return url
    if not isinstance(h, dict) or not url.lower().startswith('http'):
        return url
    have = url.partition('|')[2].lower()
    add = '&'.join('%s=%s' % (k, quote(str(v), safe='')) for k, v in h.items() if str(k).lower() + '=' not in have)
    return url + (('&' if '|' in url else '|') + add if add else '')


def parse(text, base=''):
    """-> (header attrs, [{name, attrs, opts, url, dur, group}]); base = the address the list came from after
    redirects (relative entries). A web page gives no channels."""
    head, out = {}, []
    if str(text or '').lstrip(u'﻿ \t\r\n')[:1] == '<':
        return head, out
    cur, opts, grp, http = None, [], '', ''
    for raw in lines(text):
        line = raw.strip()
        if not line:
            continue
        if line[0] != '#':
            if cur is None and not SCHEME.match(line):
                continue
            c = cur or {'attrs': {}, 'name': '', 'dur': -1}
            c['opts'] = opts
            c['url'] = resolve(line, base)
            if http:
                c['url'] = _exthttp(c['url'], http)
            if grp and not c['attrs'].get('group-title'):
                c['attrs']['group-title'] = grp
            c['group'] = c['attrs'].get('group-title', '')
            c['name'] = c['name'] or re.sub(r'[?#|].*$', '', line).rstrip('/').split('/')[-1] or line
            out.append(c)
            cur, opts, grp, http = None, [], '', ''
        elif EXTINF.match(line):
            if cur is not None:                         # the entry before had no address: its settings go with it
                opts, grp, http = [], '', ''
            dur, attrs, name = extinf(line)
            cur = {'attrs': attrs, 'name': name, 'dur': dur}
        elif OPTION.match(line):                        # before or after its #EXTINF: both layouts are common
            opts.append(line)
        elif line[:8].upper() == '#EXTGRP:':
            grp = line[8:].strip()
        elif line[:9].upper() == '#EXTHTTP:':
            http = line[9:].strip()
        elif line[:7].upper() == '#EXTM3U':
            for m in _HEAD.finditer(line, 7):
                head[m.group(1).lower()] = next(g for g in m.groups()[1:] if g is not None).strip()
    shared = dict((k, v) for k, v in head.items() if (k.startswith('catchup') or k == 'tvg-shift') and v)
    if shared:
        for c in out:
            for k, v in shared.items():
                c['attrs'].setdefault(k, v)
    return head, out


def guides(head, base=''):
    """the guide addresses a playlist's first line gives (url-tvg / x-tvg-url / tvg-url, comma separated)"""
    out = []
    for k in ('url-tvg', 'x-tvg-url', 'tvg-url'):
        for u in re.split(r'[,\s]+', (head or {}).get(k, '')):
            u = resolve(u, base) if u else ''
            if re.match(r'https?://\S', u, re.I) and u not in out:
                out.append(u)
    return out[:6]


def is_vod(c):
    """a film / an episode inside a channel list"""
    return bool(re.match(r'(movies?|series|vod)$', c.get('attrs', {}).get('tvg-type', ''), re.I) or
                re.search(r'://[^/]+/(movie|series)/', c.get('url', ''), re.I))


ROW_ATTRS = ('tvg-id', 'tvg-name', 'tvg-shift', 'tvg-type', 'tvg-chno', 'radio', 'catchup', 'catchup-days', 'catchup-source')


def row_attrs(attrs):
    """what a stored row (an uploaded / pasted list) keeps of a channel's attributes"""
    return dict((k, str(attrs[k])) for k in ROW_ATTRS if isinstance(attrs, dict) and attrs.get(k))


def is_portal(u):
    """a Stalker / MAG portal (http://host/c/): needs a registered box, it gives no list"""
    return bool(re.search(r'^https?://[^/]+/(stalker_portal(/.*)?|c/?)$', str(u or '').strip(), re.I))
