# -*- coding: utf-8 -*-
"""V10 FORMS: one extractor for every form in which a video can sit in Telegram (twin: web/tgforms.js, data:
tgforms.json; shared cases: src/qa/v10/forms/cases.json).
  classify(m, ctx)      pure: a plain message (dict) -> candidates [{kind, cost, ...}], cheapest first
  extract(m, io, o)     coroutine: walks from a message to a playable file, cheapest step first, stops at the first fit
  merge_parts(cands)    the halves of a film (whole videos) -> one row
  Forms                 the engine's Telethon session (sources.py runs it behind the sweep; setting tg_forms)
The archives are read by tgarch.py.
Limits: no captcha, ad gate, shortener, paywall or password is got round; no channel is joined; no contact is shared;
pay / confirm buttons are never pressed; only a film bot this account opened before is written to."""
import asyncio
import base64
import binascii
import io as _io
import json
import os
import re
import time

from .tgarch import Fail, probe, sniff

try:
    from urllib.parse import unquote
except ImportError:  # pragma: no cover
    from urllib import unquote

with _io.open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'tgforms.json'), encoding='utf-8') as _f:
    D = json.load(_f)


def rx(x):
    return re.compile(x, re.I)


VIDEO = set(D['video'])
ARCH = ('zip', 'rar', '7z')
MIME = {'mkv': 'video/x-matroska', 'mk3d': 'video/x-matroska', 'webm': 'video/webm', 'mp4': 'video/mp4', 'm4v': 'video/mp4',
        'mov': 'video/quicktime', 'avi': 'video/x-msvideo', 'ts': 'video/mp2t', 'm2ts': 'video/mp2t', 'mts': 'video/mp2t',
        'flv': 'video/x-flv', 'wmv': 'video/x-ms-wmv', 'asf': 'video/x-ms-wmv', 'mpg': 'video/mpeg', 'mpeg': 'video/mpeg',
        'vob': 'video/mpeg', 'ogv': 'video/ogg', '3gp': 'video/3gpp'}
BIG = 20 * 1048576
JOIN_CHAT = -7                    # the "chat" of joined files in stream addresses (tgclient.joins)
W = D['words']


def ext_of(n):
    m = re.search(r'\.([a-z0-9]{1,7})$', (n or '').strip(), re.I)
    return m.group(1).lower() if m else ''


def stem_of(n):
    return re.sub(r'\.[a-z0-9]{1,7}$', '', (n or '').strip(), flags=re.I)


# ---------------------------------------------------------------- names
HIDDEN = rx(D['hidden'])
PARTS = [dict(p, re=rx(p['rx'])) for p in D['parts']]
CAPART = rx(D['caption_part'])
COMMAND = rx(D['command'])
LAST = 1000


def hidden_ext(name):
    m = HIDDEN.search((name or '').strip())
    return m.group(1).lower() if m else ''


def split_of(name):
    s = (name or '').strip()
    for p in PARTS:
        m = p['re'].search(s)
        if not m or not m.group(1):
            continue
        n = int(m.group(p['n'])) + p.get('add', 0)
        total = int(m.group(p['total'])) if p.get('total') else 0
        e = ((m.group(p['ext']) if p.get('ext') else '') or '').lower()
        if (p.get('total') and (total < 2 or n < 1 or n > total)) or (p.get('video') and (n < 1 or (e and e not in VIDEO))):
            continue
        return {'base': m.group(1), 'n': n, 'total': total, 'style': p['style'],
                'ext': p.get('is') or e or ('' if p.get('video') else ext_of(m.group(1)))}
    return None


def _split_key(p):
    return (p['style'], re.sub(r'[ ._-]+', ' ', p['base'].lower()).strip(), p['ext'])


def _head_of(f):
    e = ext_of((f or {}).get('name'))
    if e in ('rar', 'zip') and not split_of(f['name']):
        return {'base': stem_of(f['name']), 'n': 1 if e == 'rar' else LAST, 'total': 0, 'style': e, 'ext': e, 'head': True}
    return None


def group_parts(rows, only):
    """the messages around one part -> the whole set {style, name, ext, parts, missing} or None"""
    def of(m):
        return (split_of(m['file']['name']) or _head_of(m['file'])) if m.get('file') else None
    seed = of(only)
    if not seed:
        return None
    by, total, heads = {}, 0, False
    for m in rows:
        p = of(m)
        if not p or _split_key(p) != _split_key(seed):
            continue
        was = by.get(p['n'])
        total = max(total, p['total'])
        if was is None or abs(m['id'] - only['id']) < abs(was['id'] - only['id']):
            by[p['n']] = m
        heads = heads or bool(p.get('head'))
    ns = sorted(by)
    if not ns or (seed.get('head') and len(ns) < 2):
        return None
    nums = [n for n in ns if n != LAST]
    first = 0 if ns[0] == 0 else 1
    count = total or (nums[-1] - first + 1 if nums else 0)
    missing = 1 if seed['style'] == 'zip' and not heads else 0
    missing += sum(1 for i in range(first, first + count) if i not in by)
    parts = [by[n] for n in ns]
    if len(parts) < 2:
        missing = max(1, missing)
    if seed['style'] == 'part' and (missing or any(not m['file'].get('dur') or m['file']['dur'] > 4500 for m in parts)):
        return None
    return {'style': seed['style'], 'name': seed['base'], 'ext': seed['ext'], 'parts': parts, 'missing': missing}


_LETTER = u'a-zA-Z\u0590-\u05ff\u0400-\u04ff\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af'
_HASLETTER, _TWO = re.compile(u'[%s]' % _LETTER), re.compile(u'[%s]{2}' % _LETTER)
GENERIC, EPISODE, NOTITLE, PASSWORD = rx(W['generic']), rx(W['episode']), rx(W['notitle']), rx(W['password'])


def flat(n):
    return re.sub(r'[ ._()\[\]-]+', ' ', stem_of(n)).strip()


def is_generic(name):
    s = flat(name)
    return len(s) < 2 or not _HASLETTER.search(s) or bool(GENERIC.search(s))


def only_episode(name):
    s = flat(name)
    if re.match('^[0-9]{1,3}$', s):
        return 'E' + s.zfill(2)
    m = EPISODE.search(s)
    return ('S' + m.group(1).zfill(2) if m.group(1) else '') + 'E' + m.group(2).zfill(2) if m else ''


_ADDR = re.compile(r'(?:https?://|tg://|t\.me/|www\.|magnet:)[^ ]+', re.I)
_TAGS = re.compile(u'[@#][a-zA-Z0-9_\u0590-\u05ff]+')
_SIGNS = re.compile(u'[\U0001f000-\U0001faff\u2600-\u27bf\ufe0f\u200d-\u200f\u202a-\u202e*|<>"]+')


def title_line(text):
    """the first line that can be a title (no address, no @credit, some letters)"""
    for l in (text or '').split('\n')[:12]:
        l = _SIGNS.sub(' ', _TAGS.sub(' ', _ADDR.sub(' ', l)))
        l = re.sub(r'^[ :.\-]+|[ :.\-]+$', '', re.sub(r'[ \t\r]+', ' ', l))
        if 2 <= len(l) <= 160 and _TWO.search(l) and not NOTITLE.search(l):
            return l
    return ''


def _poster(m):
    return bool(m) and not m.get('file') and bool(title_line(m.get('text')))


def naming(m, ctx=None):
    """the name a file gets: its own, or the title taken from caption / quoted message / album / poster above / topic"""
    ctx = ctx or {}
    f = m.get('file') or {}
    raw, ep = f.get('name') or '', only_episode(f.get('name'))
    ext = ext_of(raw)
    if ext not in VIDEO:
        ext = hidden_ext(raw) or next((k for k in MIME if MIME[k] == f.get('mime')), 'mp4')
    if not is_generic(raw) and not ep:
        return {'name': raw, 'from': 'name', 'text': ''}
    near = [x for x in ctx.get('near') or [] if x and x['id'] != m['id']]
    got = [title_line(m.get('text')), 'caption']
    if only_episode(got[0]):
        got[0] = ''

    def take(x, frm):
        if not got[0] and x:
            got[0], got[1] = title_line(x), frm
    if m.get('group'):
        take(next((x.get('text') for x in near if x.get('group') == m['group'] and title_line(x.get('text'))), ''), 'album')
    if m.get('reply'):
        take(next((x.get('text') for x in near if x['id'] == m['reply']), ''), 'reply')
    take(m.get('replyText'), 'reply')
    if not got[0]:
        above = [y for y in near if y['id'] < m['id'] and (not m.get('topic') or not y.get('topic') or y['topic'] == m['topic'])]
        for x in sorted(above, key=lambda y: -y['id']):
            if _poster(x):
                if not x.get('date') or abs((m.get('date') or 0) - x['date']) <= 86400:
                    take(x['text'], 'poster')
                break
            if x.get('file') and not is_generic(x['file'].get('name')) and not only_episode(x['file'].get('name')):
                break
    take(ctx.get('hint'), 'link')
    take(ctx.get('topic'), 'topic')
    if ep:
        take(ctx.get('chat_title'), 'chat')
    title = got[0]
    if not title:
        return {'name': raw or 'video_%s.%s' % (m['id'], ext), 'from': '', 'text': ''}
    add = ' ' + ep if ep and not re.search(u'(?:^|[^a-z])(?:s[0-9]{1,2} ?)?e[0-9]{1,3}(?![0-9])|פרק|серия', title, re.I) else ''
    return {'name': re.sub(' +', ' ', re.sub(r'[\\/:?]+', ' ', title)).strip() + add + '.' + ext, 'from': got[1], 'text': title}


def part_of(name, text):
    """which half of a film this whole video is: by its name ("x.part1.mkv") or its caption ("part 1")"""
    p = split_of(name)
    if p and p['style'] in ('part', 'cd', 'of') and (not p['ext'] or p['ext'] in VIDEO):
        return {'base': title_line(text) if is_generic(p['base']) else p['base'], 'n': p['n'], 'total': p['total']}
    lines = [x.strip() for x in (text or '').split('\n')]
    for l in lines[:8]:
        m = CAPART.search(l)
        if m:
            return {'base': title_line('\n'.join(CAPART.sub('', x) for x in lines)), 'n': int(m.group(1)), 'total': int(m.group(2) or 0)}
    return None


def merge_parts(cands, runtime=0, movie=True):
    """every complete set of parts becomes one row with c['sequence']. The lengths decide: together they are the film
    (runtime, minutes), each alone is not"""
    sets = {}
    for c in cands:
        d = c.get('duration') or 0
        if not 0 < d <= 4500 or c.get('sequence') or not c.get('chat_id') or c.get('url'):
            continue
        p = part_of(c.get('file'), c.get('caption'))
        if not p or not p['base'] or p['n'] < 1:
            continue
        k = (c['chat_id'], re.sub(r'[ ._()\[\]-]+', ' ', p['base'].lower()).strip())
        sets.setdefault(k, []).append((c, p))
    gone, add, want = set(), [], (runtime or 0) * 60
    for s in sets.values():
        for one in [x for x in s if x[1]['n'] == 1]:
            run = [one]
            for n in range(2, 13):
                near = [x for x in s if x[1]['n'] == n and abs(x[0]['msg_id'] - one[0]['msg_id']) <= 40]
                if not near:
                    break
                run.append(min(near, key=lambda x: abs(x[0]['msg_id'] - one[0]['msg_id'])))
            total, secs = max(x[1]['total'] for x in run), sum(x[0]['duration'] for x in run)
            if len(run) < 2 or (total and total != len(run)) or any(id(x[0]) in gone for x in run):
                continue
            if want:
                if abs(secs - want) > max(600, 0.15 * want) or any(x[0]['duration'] > 0.85 * want for x in run):
                    continue
            elif not movie or secs < 3600:
                continue
            gone.update(id(x[0]) for x in run)
            e = ext_of(one[0].get('file'))
            c = dict(one[0], file='%s.%s' % (one[1]['base'], e if e in VIDEO else 'mp4'), duration=secs, mirrors=[],
                     size=sum(x[0].get('size') or 0 for x in run), doc_id='%s+%d' % (one[0].get('doc_id'), len(run)),
                     sequence=[{'chat': x[0]['chat_id'], 'id': x[0]['msg_id'], 'dur': x[0]['duration'],
                                'file': x[0].get('file') or 'video.mp4'} for x in run])
            c.pop('parsed', None)
            add.append(c)
    return [c for c in cands if id(c) not in gone] + add if add else cands


# ---------------------------------------------------------------- links
PRIVATE = rx(D['hosts']['private'])
LINKS = [dict(l, hrx=rx(l['host']) if l.get('host') else None, prx=rx(l['path']) if l.get('path') else None) for l in D['links']]
RESERVED = rx('^(?:s|c|share|addstickers|addemoji|addtheme|proxy|socks|iv|addlist|boost|login|setlanguage|joinchat|confirmphone|'
              'invoice|giftcode|nft|m|www|a|k|z|web)$')
NAME, NUM = rx('^[a-z][a-z0-9_]{3,31}$'), re.compile('^[0-9]{1,12}$')


def _query(s):
    out = {}
    for x in (s or '').split('&'):
        k, _, v = x.partition('=')
        if x:
            out[k] = v
    return out


def tme(url):
    """a Telegram address in any spelling -> {kind: post | range | bot | join | app | story, ...} or None"""
    u = (url or '').strip()
    m = re.match(r'^tg:(?://)?([a-z]+)/?\?(.+)$', u, re.I)
    if m:
        q, act = _query(m.group(2)), m.group(1).lower()
        if act == 'privatepost' and NUM.match(q.get('channel', '')):
            parts = ['c', q['channel'], q.get('post', '')]
        elif act == 'resolve' and q.get('domain'):
            parts = [q['domain']] + ([q['post']] if q.get('post') else ['s', q['story']] if q.get('story') else [])
        else:
            return {'kind': 'join', 'url': 'https://t.me/+' + q['invite']} if act == 'join' and q.get('invite') else None
    else:
        m = re.match(r'^(?:https?://)?(?:www\.)?(?:t\.me|telegram\.me|telegram\.dog)/(.+)$', u, re.I)
        if m:
            u = m.group(1)
        else:
            d = re.match(r'^(?:https?://)?([a-z][a-z0-9_]{3,31})\.t\.me/?(.*)$', u, re.I)
            if not d or RESERVED.match(d.group(1)):
                return None
            u = d.group(1) + ('' if d.group(2)[:1] == '?' else '/') + d.group(2)
        path, _, qs = u.split('#')[0].partition('?')
        q, parts = _query(qs), path.split('/')
    parts = [x for x in parts if x]
    if not parts:
        return None
    if parts[0][0] == '+' or parts[0] == 'joinchat':
        return {'kind': 'join', 'url': 'https://t.me/' + '/'.join(parts[:2])}
    if parts[0] == 's' and len(parts) > 2:
        parts = parts[1:]
    chat, rest = parts[0], parts[1:]
    if chat == 'c':
        if not NUM.match(parts[1] if len(parts) > 1 else ''):
            return None
        chat, rest = '-100' + parts[1], parts[2:]
    elif RESERVED.match(chat) or not NAME.match(chat):
        return None
    if any(k in q for k in ('startapp', 'appname', 'startattach', 'attach')):
        return {'kind': 'app', 'bot': chat}
    if q.get('start') and re.match(r'^[a-zA-Z0-9_=.-]{1,512}$', q['start']):
        return {'kind': 'bot', 'bot': chat, 'code': q['start']}
    if len(rest) > 1 and rest[0] == 's':
        return {'kind': 'story', 'chat': chat, 'id': rest[1]}
    last = rest[-1] if rest else ''
    m = re.match('^([0-9]{1,12})-([0-9]{1,12})$', last)
    if m and int(m.group(2)) >= int(m.group(1)):
        a = int(m.group(1))
        return {'kind': 'range', 'chat': chat, 'id': a, 'to': min(int(m.group(2)), a + 99)}
    if NUM.match(last):
        o = {'kind': 'post', 'chat': chat, 'id': int(last)}
        if NUM.match(q.get('comment', '')):
            o['comment'] = int(q['comment'])
        if NUM.match(q.get('thread', '')) or (len(rest) > 1 and NUM.match(rest[0])):
            o['thread'] = int(q.get('thread') or rest[0])
        if 'single' in q:
            o['single'] = True
        return o
    if rest:
        return None if chat[0] == '-' else {'kind': 'app', 'bot': chat}
    return None if chat[0] == '-' else {'kind': 'join', 'url': 'https://t.me/' + chat}


def link_kind(url):
    url = (url or '').strip()
    if re.match(r'^magnet:\?', url, re.I):
        h = re.search(r'btih:([a-f0-9]{40}|[a-z2-7]{32})(?![a-z0-9])', url, re.I)
        return {'kind': 'magnet', 'url': url, 'hash': h.group(1).lower()} if h else None
    t = tme(url)
    if t:
        return t
    if not re.match('^https?://', url, re.I):
        if re.match('^[a-z]+:', url, re.I):
            return None
        url = 'https://' + url
    m = re.match(r'^https?://(?:[^/?#]*@)?(\[[^\]]*\]|[^/?#:]+)', url, re.I)
    h = m.group(1).lower().rstrip('.') if m else ''
    if '.' not in h or PRIVATE.match(h) or re.search(r'(?:^|\.)(?:t\.me|telegram\.(?:me|dog|org))$', h):
        return None
    if re.match(r'^https?://[^/?#]*[\\\s]', url, re.I):
        return None                               # a browser and this code would see two different hosts
    path = re.sub('^https?://[^/?#]+', '', url, flags=re.I).split('#')[0]
    name = path.split('?')[0]
    for l in LINKS:
        if (l['hrx'] and not l['hrx'].search(h)) or (l['prx'] and not l['prx'].search(path)):
            continue
        o = {'kind': l['kind'], 'url': url}
        if l['kind'] == 'telegraph':
            o['path'] = name.lstrip('/')
        elif l['kind'] == 'direct':
            o['name'] = '' if l.get('check') else name.split('/')[-1]
        elif l['kind'] in ('drive', 'gate'):
            o['host'] = h
        if l.get('check'):
            o['check'] = True
        return o
    return {'kind': 'page', 'url': url, 'host': h}


URLS = re.compile(u'(?:https?://|hxxps?://|tg://|magnet:\\?)[^\\s<>"\'`\u05f4]+|(?:^|[^a-zA-Z0-9_/@.-])'
                  u'((?:[a-z][a-z0-9_]{3,31}\\.)?(?:t\\.me|telegram\\.(?:me|dog)|telegra\\.ph|graph\\.org)/[^\\s<>"\'`]+)', re.I)
RANGE = re.compile(u'((?:https?://)?t\\.me/)(c/[0-9]+|[a-z][a-z0-9_]+)/([0-9]+)\\s*(?:-|\u2013|\u2014|to|עד|до)\\s*'
                   u'(?:https?://)?t\\.me/(c/[0-9]+|[a-z][a-z0-9_]+)/([0-9]+)', re.I)
REWRITE = [(rx(r['rx']), re.sub(r'\$([0-9])', r'\\g<\1>', r['to'])) for r in D['rewrite']]


def _tidy(u):
    u = re.sub(u'[.,;:!?*_~|\u2026\u05f3]+$', '', u[:4096])
    n = len(re.findall(r'[)\]}]', u)) - len(re.findall(r'[(\[{]', u))
    while n > 0 and u[-1:] in (')', ']', '}'):
        u, n = u[:-1], n - 1
    return re.sub('^hxxp', 'http', u, flags=re.I)


def _b64(s):
    s = s.replace('-', '+').replace('_', '/').rstrip('=')
    if len(s) % 4 == 1:
        return ''
    try:
        t = base64.b64decode(s + '==='[:(4 - len(s) % 4) % 4]).decode('latin-1')
    except (binascii.Error, ValueError):
        return ''
    return t if re.match(r'^[\x20-\x7e\r\n\t]{8,}$', t) else ''


def urls_in(text, level=0):
    """every address in a text: plain, defanged, percent-coded, base64 (twice at most), bare info hash"""
    out = []

    def put(u):
        if u and u not in out:
            out.append(u)
    text = re.sub(r'\[\.\]|\(\.\)|\[dot\]', '.', text or '', flags=re.I)
    for r, to in REWRITE:
        text = r.sub(to, text)
    text = RANGE.sub(lambda m: '%s%s/%s-%s' % (m.group(1), m.group(2), m.group(3), m.group(5))
                     if m.group(2).lower() == m.group(4).lower() and int(m.group(5)) > int(m.group(3)) else m.group(0), text)
    for m in URLS.finditer(text):
        put(_tidy(m.group(1) or m.group(0)))
    m = re.search(u'(?:hash|btih|magnet|torrent|האש|хеш)[^\\n]{0,20}?(?:^|[^a-f0-9])([a-f0-9]{40})(?![a-f0-9])', text, re.I) \
        or re.match(r'^\s*([a-f0-9]{40})\s*$', text, re.I)
    if m and not any(m.group(1).lower() in u.lower() for u in out):
        put('magnet:?xt=urn:btih:' + m.group(1).lower())
    if level < 2:
        for t in re.findall(r'[A-Za-z0-9+/_-]{20,}={0,2}', text):
            d = '' if re.match('^[a-f0-9]+$', t, re.I) else _b64(t)
            if d and re.search(r'://|magnet:|t\.me/|^[A-Za-z0-9+/=_-]{20,}$', d, re.I):
                for u in urls_in(d, level + 1):
                    put(u)
        for t in re.findall(r'https?%3a%2f%2f[^\s&<>"\']+', text, re.I):
            for u in urls_in(unquote(t), 2):
                put(u)
    return out


def links_of(m):
    """all links of a message with the words that stand on them: buttons, entities, text, preview"""
    out, seen = [], set()

    def add(url, label, via):
        url = _tidy(url or '') if len(out) < 200 else ''
        if url and url not in seen:
            seen.add(url)
            out.append({'url': url, 'label': (label or '').strip(), 'via': via})
    for b in m.get('btns') or []:
        if b['k'] == 'url':
            add(b.get('u'), b.get('t'), 'button')
        elif b['k'] == 'copy':
            for u in urls_in(b.get('u')):
                add(u, b.get('t'), 'copy')
    for e in m.get('ents') or []:
        if e['t'] == 'text_url' and e.get('u'):
            add(e['u'], e.get('s'), 'entity')
        elif e['t'] in ('code', 'pre'):
            for u in urls_in(e.get('s')):
                add(u, '', 'code')
    for u in urls_in(m.get('text')):
        add(u, '', 'text')
    for u in m.get('links') or []:
        add(u, '', 'preview')
    return out


# ---------------------------------------------------------------- a message -> candidates
COST = D['cost']


def file_kind(f):
    if not f:
        return ''
    e, mime, p, size = ext_of(f.get('name')), (f.get('mime') or '').lower(), split_of(f.get('name')), f.get('size') or 0
    if f.get('round') or re.match('^(?:image|audio)/', mime) or mime == 'application/x-tgsticker':
        return ''
    if e == 'torrent' or mime == 'application/x-bittorrent':
        return 'torrent'
    if e in ('m3u', 'm3u8') or 'mpegurl' in mime:
        return 'm3u'
    if p and ((f.get('dur') and f['dur'] <= 4500) if p['style'] == 'part'
              else p['style'] != 'raw' or size >= BIG / 4 or p['ext'] in VIDEO or p['ext'] in ARCH):
        return 'parts'
    if e in VIDEO or mime.startswith('video/') or f.get('video'):
        return 'file'
    if e not in ARCH and size >= BIG and hidden_ext(f.get('name')):
        return 'sniff'                            # "Film (2020). mp4", whatever its type says: the bytes decide
    if e in ARCH or re.match(r'^application/(?:zip|x-zip-compressed|x-rar|x-rar-compressed|vnd\.rar|x-7z-compressed)$', mime):
        return 'archive'
    return 'sniff' if size >= BIG * 2.5 and e not in ('apk', 'exe', 'msi', 'dmg', 'iso') else ''


def classify(m, ctx=None):
    out = []

    def c(kind, o):
        out.append(dict(o, kind=kind, cost=COST[kind]))
    if not m or m.get('gone'):
        return out
    if m.get('paid') or m.get('ttl'):
        c('paid' if m.get('paid') else 'once', {})
        return out
    f, k, at = m.get('file') or {}, file_kind(m.get('file')), {'chat': m.get('chat'), 'id': m['id']}
    if k:
        n = naming(m, ctx)
        o = dict(at, name=n['name'] if k == 'file' else f.get('name') or '', named=n['from'], size=f.get('size') or 0, mime=f.get('mime') or '')
        pw = PASSWORD.search(m.get('text') or '') if k == 'archive' else None
        if pw:
            o['password'] = pw.group(1)
        c(k, o)
    if k == 'file':
        return out                                # a video is here: the links under it are adverts and credits
    for l in links_of(m):
        w = link_kind(l['url'])
        if w:
            c(w['kind'], dict({'label': l['label'], 'via': l['via']}, **w))
    for b in m.get('btns') or []:
        if b['k'] == 'inline' and b.get('q'):
            c('inline', {'bot': b.get('b') or '', 'q': b['q'], 'label': b.get('t')})
    if not k and (m.get('comments') or 0) > 0:
        c('comments', at)
    if not k and m['id'] > 0 and title_line(m.get('text')):
        c('next', at)
    return sorted(out, key=lambda x: x['cost'])


def ranges(segs, off, n):
    """the byte range [off, off + n) of a joined file -> [(segment number, offset in its file, length)]"""
    out, at = [], 0
    for i, s in enumerate(segs):
        if n <= 0:
            break
        if off < at + s['len']:
            o = off - at
            k = min(n, s['len'] - o)
            out.append((i, s['off'] + o, k))
            off, n = off + k, n - k
        at += s['len']
    return out


# ---------------------------------------------------------------- bot menus
NEVER, NEXTP, GET, JOINS = rx(W['never']), rx(W['next']), rx(W['get']), rx(W['join'])
BOTCHECK, ADGATE, PAGED = rx(W['human']), rx(W['gate']), rx(W['page'])
BARE = re.compile(u'^[^a-z0-9\u0590-\u05ff\u0400-\u04ff]*([0-9]{1,3})[^a-z0-9\u0590-\u05ff\u0400-\u04ff]*$', re.I)


def numbers(label):
    s, r = label or '', {'s': None, 'e': None, 'q': 0}
    m = re.search('(?:^|[^a-z])s([0-9]{1,2})[ ._-]*e([0-9]{1,3})', s, re.I)
    if m:
        r['s'], r['e'] = int(m.group(1)), int(m.group(2))
    else:
        m = re.search(u'(?:season|עונה|сезон|(?:^|[^a-z0-9])s)[ ._-]*([0-9]{1,2})(?![0-9])', s, re.I) \
            or re.search(u'([0-9]{1,2})[ -]*(?:й|ый|ой)?[ -]*сезон', s, re.I)
        if m:
            r['s'] = int(m.group(1))
        m = re.search(u'(?:episode|פרק|серия|эпизод|(?:^|[^a-z0-9])ep?)[ ._-]*([0-9]{1,3})(?![0-9])', s, re.I) \
            or re.search(u'([0-9]{1,3})[ -]*я?[ -]*серия', s, re.I) or BARE.search(s)
        if m:
            r['e'] = int(m.group(1))
    m = re.search('(2160|1080|720|576|480|360)(?![0-9])', s)
    if m:
        r['q'] = int(m.group(1))
    elif re.search('(?:^|[^a-z0-9])(?:4k|uhd)(?![a-z0-9])', s, re.I):
        r['q'] = 2160
    return r


def button_score(label, want=None, rank=None):
    """how much a menu button is worth pressing, 0..1; None = never"""
    label, want = (label or '').strip(), want or {}
    if not label or NEVER.search(label):
        return None
    if NEXTP.search(label):
        return 0.3
    n = numbers(label)
    if want.get('episode'):
        if n['s'] is not None and n['s'] != int(want['season']):
            return None
        if n['e'] is not None and n['q'] != n['e']:
            return 0.85 if n['e'] == int(want['episode']) else None
    elif n['s'] is not None and n['e'] is not None:
        return None
    r = rank(label) if rank else 0
    if r is None:
        return None
    if r >= 0.5:
        return min(0.99, r)
    if want.get('episode') and n['s'] is not None:
        return 0.72
    if n['q']:
        return {1080: 0.66, 720: 0.65, 2160: 0.64}.get(n['q'], 0.62)
    return 0.55 if GET.search(label) else None


async def bot_walk(bot, code, io, o):
    """one conversation with one bot: /start <code>, then the menus"""
    res, sigs, done, t0 = {'msgs': [], 'why': '', 'join': [], 'pressed': 0}, {}, set(), io.now()
    started = await io.send(bot, '/start ' + code)
    quiet, acts, first = io.now(), [], True

    def act(m, b, label, least, key):
        s = button_score(label, o.get('want'), o.get('rank')) if io.press_ok(label) else None
        if s is not None and s >= least:
            acts.append({'m': m, 'b': b, 's': s, 'k': key})
    while io.now() - t0 < (o.get('bot_s') or 14):
        for m in sorted(await io.since(bot, started), key=lambda x: x['id']):
            if m.get('out') or m.get('gone'):
                continue
            sig = repr([m.get('text'), [(b.get('t'), b.get('d')) for b in m.get('btns') or []], (m.get('file') or {}).get('size')])
            if sigs.get(m['id']) == sig:
                continue
            sigs[m['id']], quiet = sig, io.now()
            acts[:] = [a for a in acts if a['m']['id'] != m['id']]
            was = next((i for i, x in enumerate(res['msgs']) if x['id'] == m['id']), -1)
            if was < 0:
                res['msgs'].append(m)
            elif m.get('file') or not res['msgs'][was].get('file'):
                res['msgs'][was] = m
            if m.get('file'):
                if o.get('good') and o['good'](m):
                    return res
                continue
            links = [dict(link_kind(l['url']) or {'kind': ''}, label=l['label']) for l in links_of(m)]
            text, btns = m.get('text') or '', m.get('btns') or []
            words = text + ' ' + ' '.join(l['label'] for l in links)
            if any(b['k'] == 'contact' for b in btns):
                res['why'] = 'contact'            # shown to the viewer, who decides
                return res
            if BOTCHECK.search(text):
                res['why'] = 'captcha'
                return res
            joins = [l['url'] for l in links if l['kind'] == 'join']
            if joins and JOINS.search(words):
                res['why'], res['join'] = 'join', sorted(set(joins), key=joins.index)
                return res
            if ADGATE.search(words) and any(l['kind'] in ('gate', 'page') for l in links):
                res['why'] = 'gate'
                return res
            paged, cbs = PAGED.search(text), [b for b in btns if b['k'] == 'cb']
            for b in cbs:
                if not (paged and BARE.search(b.get('t') or '')):
                    act(m, b, b.get('t'), 0, (m['id'], sig, b.get('d')))
            # "/12ab" in a line that names the wanted file, and a keyboard key that does: both are sent as text
            for l in [] if paged else text.split('\n'):
                x = COMMAND.search(l)
                w = re.sub('[ :>-]+$', '', l.replace(x.group(1), ' ')).strip() if x else ''
                if len(w) >= 3 and not NEXTP.search(w):
                    act(m, {'k': 'say', 't': x.group(1)}, w, 0.5, 'say' + x.group(1))
            for b in btns:
                if b['k'] == 'key':
                    act(m, {'k': 'say', 't': b['t']}, b['t'], 0.6, 'say' + b['t'])
            if not cbs and any(l['kind'] in ('post', 'range', 'bot', 'telegraph', 'direct', 'magnet', 'drive') for l in links):
                return res
        acts[:] = sorted((a for a in acts if a['k'] not in done), key=lambda a: (-a['s'], a['m']['id']))
        if acts and res['pressed'] < (o.get('clicks') or 6):
            a, ans = acts[0], {}
            done.add(a['k'])
            res['pressed'] += 1
            if a['b']['k'] == 'say':
                await io.send(bot, a['b']['t'])
            else:
                ans = await io.press(bot, a['m'], a['b']) or {}
            quiet = io.now()
            if JOINS.search(ans.get('text') or ''):
                res['why'] = 'join'
                return res
            if ans.get('url'):
                res['msgs'].append({'chat': a['m'].get('chat'), 'id': 0, 'text': ans['url']})
                return res
        elif io.now() - quiet > (1.5 if any(m.get('file') for m in res['msgs']) else 5):
            break
        await io.sleep(0.15 if first else 0.4)
        first = False
    if not res['msgs']:
        res['why'] = 'silent'
    return res


# ---------------------------------------------------------------- the walk
async def extract(start, io, o=None):
    """io: get(chat, ids), comments(chat, id, one), page(cand), read(m, off, len), bot_ok(name, press), send, since, press,
    press_ok, inline, now, sleep.   o: fits(file), rank(label), want, bots: off | known | press, steps, depth, secs
    -> {'files': [{name, size, mime, chat, id, segs | sequence, ok}], 'others', 'why', 'join', 'steps'}"""
    o = dict({'bots': 'known', 'steps': 14, 'depth': 4, 'secs': 20}, **(o or {}))
    fits, rank, want, t0 = o.get('fits') or (lambda f: True), o.get('rank'), o.get('want') or {}, io.now()
    seen, taken, queue, hit, ranks = set(), set(), [], [], {}
    res = {'files': [], 'others': [], 'why': '', 'join': [], 'steps': []}

    def key(c):
        return (c['kind'], c.get('chat') or c.get('bot') or c.get('url') or '', c.get('id') or c.get('code') or c.get('q') or '',
                c.get('to') or c.get('comment') or '')

    def push(c, depth, m, near=None):
        if key(c) not in seen and depth <= o['depth']:
            seen.add(key(c))
            queue.append((c, depth, m, near))

    def put(f):
        k = repr([(s['chat'], s['id'], s['off']) for s in f['segs']]) if f.get('segs') else (f['chat'], f['id'], bool(f.get('sequence')))
        if k not in taken:
            taken.add(k)
            f['ok'] = bool(fits(f))
            if f['ok']:
                hit.append(1)
            res['files'].append(f)

    def bad(w):
        res['why'] = res['why'] or w or ''

    def base(m, n, **x):
        f = m['file']
        mime = f.get('mime') if (f.get('mime') or '').startswith('video/') else 'video/mp4'
        return dict({'chat': m.get('chat'), 'id': m['id'], 'name': n['name'], 'title': n['text'], 'caption': m.get('text') or '',
                     'size': f.get('size') or 0, 'mime': MIME.get(ext_of(n['name'])) or mime, 'm': m}, **x)

    def hint_of(c, m):
        """the words that led here: those on the link, or the title of a post that has one link only"""
        l = title_line(c.get('label'))
        if l and not GET.search(l):
            return l
        many = [x for x in links_of(m) if (link_kind(x['url']) or {}).get('kind') in ('post', 'range', 'bot')]
        return title_line(m.get('text')) if len(many) < 2 else ''

    def look(m, depth, near=None, hint=''):
        if not m or m.get('gone'):
            bad('gone')
            return
        ctx = {'topic': m.get('topicName'), 'chat_title': m.get('chatTitle'), 'near': near, 'hint': hint}
        for c in classify(m, ctx):
            if c['kind'] == 'file':
                n = naming(m, ctx)
                if near is not None or n['from'] not in ('', 'chat', 'topic'):
                    put(base(m, n))
                else:
                    push({'kind': 'around', 'cost': 1, 'chat': m.get('chat'), 'id': m['id']}, depth, m)
            elif c['cost'] <= 5:
                push(c, depth, m, near)
            elif c['cost'] <= 7:
                if key(c) not in seen:
                    seen.add(key(c))
                    res['others'].append(dict(c, title=title_line(m.get('text'))))
            else:
                bad(c['kind'])
                if c['kind'] == 'join' and c['url'] not in res['join']:
                    res['join'].append(c['url'])

    async def get(chat, a, b):
        return [x for x in await io.get(chat, list(range(max(1, a), b + 1))) if x and not x.get('gone')]

    async def volumes(parts, name, title, m, style):
        async def rd(v, off, n):
            if io.now() - t0 > 2 * o['secs']:
                raise Fail('limit')
            return await io.read(parts[v], off, n)
        r = await probe([p['file']['size'] for p in parts], rd, VIDEO)
        x = {'title': title or '', 'caption': m.get('text') or '', 'chat': m.get('chat'), 'm': parts[0]}
        if r.get('sequence'):
            if style != 'cd' and not want.get('movie'):
                for p in parts:
                    put(base(p, naming(p, {'near': []})))
                return
            put(dict(x, name=(title or stem_of(name)) + '.' + r['ext'], size=sum(p['file']['size'] for p in parts), id=parts[0]['id'],
                     mime=MIME.get(r['ext'], 'video/mp4'),
                     sequence=[{'chat': p['chat'], 'id': p['id'], 'dur': p['file'].get('dur') or 0, 'file': p['file'].get('name') or 'video.mp4'} for p in parts]))
            return
        bad(r['why'])
        for e in r['entries']:
            nm = e['name'] or name
            if is_generic(nm) or not e['name']:
                nm = (title or (stem_of(nm) if ext_of(nm) in VIDEO else nm)) + '.' + e['ext']
            elif title and only_episode(nm):
                nm = title + ' ' + only_episode(nm) + '.' + e['ext']
            put(dict(x, name=nm, size=e['size'], mime=MIME.get(e['ext'], 'video/mp4'), id=m['id'],
                     segs=[{'chat': parts[v]['chat'], 'id': parts[v]['id'], 'off': off, 'len': n} for v, off, n in e['segs']]))

    def title_near(m, near):
        return title_line(m.get('text')) or naming(dict(m, text='', file={'name': ''}), {'near': near, 'topic': m.get('topicName')})['text']

    async def whole(g, near, m):
        for p in g['parts']:
            seen.update(key({'kind': k, 'chat': p['chat'], 'id': p['id']}) for k in ('parts', 'archive'))
        said = next((p for p in g['parts'] if title_line(p.get('text'))), m)
        name = g['name'] + ('.' + g['ext'] if g['ext'] and ext_of(g['name']) != g['ext'] else '')
        await volumes(g['parts'], name, title_near(said, near) if is_generic(g['name']) else '', m, g['style'])

    def uniq(rows):
        return list(dict((x['id'], x) for x in rows).values())

    async def step_parts(c, m, near):
        chat, i = c['chat'], c['id']
        rows, g, lo, hi = list(near or []) + [m], None, i - 20, i + 30
        low, high = lo, hi
        for turn in range(4):
            rows = uniq(rows + await get(chat, lo, hi))
            g = group_parts(rows, m)
            if not g:
                break
            ids = [x['id'] for x in g['parts']]
            if max(ids) > high - 3 or (g['missing'] and turn < 2 and split_of(m['file']['name'])['n'] < 3):
                lo, hi = high + 1, high + 80
                high = hi
            elif (min(ids) < low + 3 or g['missing']) and low > 1:
                lo, hi = low - 80, low - 1
                low = lo
            else:
                break
        if g and not g['missing']:
            await whole(g, rows, m)
            return
        f = m['file']                             # a video that plays by itself although its name says "part"
        if (ext_of(f['name']) in VIDEO or (f.get('mime') or '').startswith('video/')) and split_of(f['name'])['style'] not in ('cd', 'raw') \
                and sniff(await io.read(m, 0, min(4096, f['size']))):
            put(base(m, naming(m, {'near': rows})))
        else:
            bad('incomplete')

    async def step_archive(c, m, near):
        chat, i = c['chat'], c['id']
        if _head_of(m['file']):                   # .rar + .r00 / .zip + .z01: the head of a set?
            near = uniq(list(near or []) + await get(chat, i - 60, i + 39) + [m])
            g = group_parts(near, m)
            if g:
                if g['missing']:
                    bad('incomplete')
                else:
                    await whole(g, near, m)
                return
        if is_generic(m['file'].get('name')) and not title_line(m.get('text')) and near is None:
            near = await get(chat, i - 10, i + 5)
        if c['kind'] == 'sniff':
            e = sniff(await io.read(m, 0, 4096))
            if not e:
                bad('unknown')
                return
            if e not in ARCH:
                n = naming(m, {'near': near, 'topic': m.get('topicName')})
                h, s = hidden_ext(n['name']), n['name']
                if n['from'] != 'name':
                    s = stem_of(s)
                elif h:
                    s = re.sub('[ ._]+$', '', s[:max(0, s.lower().rindex(h) - 1)])
                elif re.match('^(?:txt|bin|dat|pdf|jpg|png|file|tmp|doc|x|unknown)$', ext_of(s)):
                    s = stem_of(s)
                put(base(m, n, name=s + '.' + e, mime=MIME.get(e, 'video/mp4')))
                return
        await volumes([m], m['file'].get('name') or '', title_near(m, near), m, '')

    async def step_bot(c, depth, m):
        # one post starts two bots at most, never with a code that signs in, pays or counts an invitation
        if o['bots'] == 'off' or not c.get('bot') or res.get('walks', 0) >= 2 or (c.get('code') and not getattr(io, 'code_ok', lambda x: True)(c['code'])) or not await io.bot_ok(c['bot'], o['bots'] == 'press'):
            bad('bot')
            return
        if c['kind'] == 'inline':
            for x in await io.inline(c['bot'], c['q']):
                look(x, depth + 1, [])
            return
        res['walks'] = res.get('walks', 0) + 1
        above = [{'id': -1, 'text': m['text']}] if title_line(m.get('text')) else []

        def good(x):
            return file_kind(x['file']) == 'file' and bool(fits(base(x, naming(x, {'near': above}))))
        r = await bot_walk(c['bot'], c['code'], io, {'want': want, 'rank': rank, 'clicks': o.get('clicks'), 'good': good,
                                                     'bot_s': min(14, max(3, o['secs'] - (io.now() - t0)))})
        bad(r['why'])
        res['join'] += [j for j in r['join'] if j not in res['join']]
        for x in r['msgs']:
            if x.get('file') or not r['why']:
                look(x if x.get('file') else dict(x, id=0), depth + 1, above)

    async def step(c, depth, m, near):
        kind, chat, i = c['kind'], c.get('chat'), c.get('id')
        if kind == 'around':
            look(m, depth, await get(chat, i - 10, i + 5))
        elif kind == 'next':                      # a poster with no file: the files are under it, up to the next poster
            rows, open_ = sorted((x for x in await get(chat, i, i + 20) if x['id'] > i), key=lambda x: x['id']), True
            for x in rows:
                if _poster(x) and not (x.get('group') and x['group'] == m.get('group')):
                    open_ = False
                if x.get('file') and ((open_ and (not m.get('topic') or x.get('topic') == m['topic'])) or x.get('reply') == i):
                    look(x, depth + 1, [m] + rows)
        elif kind == 'parts':
            await step_parts(c, m, near)
        elif kind in ('archive', 'sniff'):
            await step_archive(c, m, near)
        elif kind == 'post':
            if c.get('comment'):
                for x in await io.comments(chat, i, c['comment']):
                    look(x, depth + 1)
                return
            rows = await io.get(chat, [i] if c.get('single') else list(range(max(1, i - 9), i + 10)))
            x = next((y for y in rows if y and y['id'] == i), None)
            if not x or x.get('gone'):
                bad('gone')
                return
            live, hint = None if c.get('single') else [y for y in rows if y and not y.get('gone')], hint_of(c, m)
            look(x, depth + 1, live, hint)
            for y in live or []:
                if x.get('group') and y['id'] != i and y.get('group') == x['group']:
                    look(y, depth + 1, live, hint)
        elif kind == 'range':
            rows = await get(chat, i, c['to'])
            for x in rows:
                look(x, depth + 1, rows, hint_of(c, m))
            if not rows:
                bad('gone')
        elif kind == 'comments':
            rows = await io.comments(chat, i, 0)
            for x in rows:
                if x.get('file') or links_of(x):
                    look(x, depth + 1, [dict(m, id=0)] + rows)
        elif kind == 'telegraph':
            p = await io.page(c)
            if p:
                look({'chat': m.get('chat'), 'id': 0, 'text': p.get('text') or '',
                      'ents': [{'t': 'text_url', 's': l.get('s') or '', 'u': l['u']} for l in p.get('links') or []]}, depth + 1, [])
        elif kind in ('inline', 'bot'):
            await step_bot(c, depth, m)
    look(start, 0, o.get('near'))

    def rank_of(c):
        if not c.get('label') or not rank:
            return 0
        if c['label'] not in ranks:
            ranks[c['label']] = rank(c['label'])
        return ranks[c['label']]
    while queue and not hit and len(res['steps']) < o['steps'] and io.now() - t0 < o['secs']:
        queue.sort(key=lambda q: (q[0]['cost'], -(rank_of(q[0]) or 0)))
        q, t, flood = queue.pop(0), io.now(), False
        if rank_of(q[0]) is None:
            continue
        try:
            await step(*q)
        except Exception as exc:
            x = '%s %s' % (type(exc).__name__, exc)
            flood = bool(getattr(exc, 'seconds', None) or re.search('flood|a wait of', x, re.I))
            if flood:
                res['why'], res['seconds'] = 'flood', int(getattr(exc, 'seconds', None) or 30)
            else:
                bad('limit' if getattr(exc, 'why', '') == 'limit' else 'private' if re.search('private|forbidden|invalid|banned', x, re.I) else 'error')
        res['steps'].append((q[0]['kind'], round(io.now() - t, 2)))
        if flood:
            break
    res['files'].sort(key=lambda f: not f['ok'])
    if hit:
        res['why'] = ''
    else:
        bad('limit' if queue else 'empty')
    return res


# ================================================================ the engine's Telegram session
_ENT = {'MessageEntityCode': 'code', 'MessageEntityPre': 'pre', 'MessageEntityTextUrl': 'text_url'}
_BTN = {'KeyboardButtonUrl': 'url', 'KeyboardButtonCallback': 'cb', 'KeyboardButtonSwitchInline': 'inline', 'KeyboardButtonCopy': 'copy',
        'KeyboardButton': 'key', 'KeyboardButtonRequestPhone': 'contact'}


def doc_file(d):
    if type(d).__name__ != 'Document':
        return None
    at = dict((type(a).__name__, a) for a in getattr(d, 'attributes', None) or [])
    v, f = at.get('DocumentAttributeVideo'), at.get('DocumentAttributeFilename')
    still = 'DocumentAttributeSticker' in at or 'DocumentAttributeAnimated' in at
    return {'name': getattr(f, 'file_name', None) or '', 'mime': d.mime_type or '', 'size': int(d.size or 0), 'dur': int(getattr(v, 'duration', 0) or 0),
            'video': v is not None and not still, 'round': still or bool(getattr(v, 'round_message', False))}


def from_tg(m):
    """a Telethon message -> the plain message of the functions above; the original stays in ['raw']"""
    g = lambda o, k: getattr(o, k, None)  # noqa: E731
    text, md, r = g(m, 'message') or '', g(m, 'media'), g(m, 'reply_to')
    out = {'chat': g(m, 'chat_id'), 'id': m.id, 'date': int(m.date.timestamp()) if g(m, 'date') else 0, 'text': text, 'raw': m, 'out': bool(g(m, 'out')),
           'group': g(m, 'grouped_id'), 'photo': bool(g(md, 'photo')), 'file': doc_file(g(md, 'document')), 'ttl': g(md, 'ttl_seconds'),
           'paid': type(md).__name__ in ('MessageMediaPaidMedia', 'MessageMediaInvoice'), 'reply': g(r, 'reply_to_msg_id'), 'replyText': g(r, 'quote_text')}
    if g(r, 'forum_topic'):
        out['topic'] = g(r, 'reply_to_top_id') or out['reply']
    wp = g(md, 'webpage')
    if g(wp, 'url'):
        out['links'] = [wp.url]
    raw16 = text.encode('utf-16-le', 'surrogatepass')              # (offsets count UTF-16 units)
    out['ents'] = [{'t': _ENT[type(e).__name__], 's': raw16[e.offset * 2:(e.offset + e.length) * 2].decode('utf-16-le', 'ignore'), 'u': g(e, 'url')}
                   for e in g(m, 'entities') or [] if type(e).__name__ in _ENT]
    out['btns'] = []
    for row in g(g(m, 'reply_markup'), 'rows') or []:
        for b in row.buttons:
            out['btns'].append({'k': 'other' if g(b, 'requires_password') else _BTN.get(type(b).__name__, 'other'), 't': g(b, 'text') or '',
                                'u': g(b, 'url') or g(b, 'copy_text'), 'd': g(b, 'data'), 'q': g(b, 'query')})
    rp = g(m, 'replies')
    out['comments'] = (g(rp, 'replies') or 0) if g(rp, 'comments') else 0
    return out


def worth(m):
    """can this message (no plain video) lead to a file? A quick look without a request"""
    if getattr(m, 'out', False):
        return False
    if getattr(getattr(m, 'media', None), 'document', None) is not None:
        return True
    text = getattr(m, 'message', None) or ''
    return bool(text and (getattr(m, 'reply_markup', None) or getattr(m, 'entities', None) or getattr(getattr(m, 'media', None), 'photo', None)
                          or re.search(r't\.me/|telegra\.ph', text, re.I)))


class Forms(object):
    """the io of extract() on tgclient.TG"""
    def __init__(self, tg):
        self.tg, self.client = tg, tg.client

    now = staticmethod(time.time)
    sleep = staticmethod(asyncio.sleep)

    NAMES = {'hour': 20, 'day': 60}

    async def ref(self, chat):
        """a chat id, or a public name -> something Telethon needs no look-up for. Telegram allows few look-ups of new names
        (contacts.resolveUsername, a long wait after some 200 a day): each is asked once, 20 an hour and 60 a day at
        most, and a wait it asks for stops only these"""
        if re.match('^-?[0-9]+$', str(chat)):
            return int(chat)
        k, st = str(chat).lstrip('@').lower(), self.tg.__dict__.setdefault('form_names', {'known': {}, 'log': [], 'gate': 0})
        if k in st['known']:
            if st['known'][k] is None:
                raise Fail('gone')
            return st['known'][k]
        try:
            e = self.client.session.get_input_entity(k)               # met before: kept in the session
        except (ValueError, AttributeError):
            now = time.time()
            st['log'] = [x for x in st['log'] if now - x < 86400]
            if st['gate'] > now or len(st['log']) >= self.NAMES['day'] or sum(1 for x in st['log'] if now - x < 3600) >= self.NAMES['hour']:
                raise Fail('limit')
            st['log'].append(now)
            try:
                e = await self.client.get_entity(k)
            except Exception as exc:
                if getattr(exc, 'seconds', None):
                    st['gate'] = now + exc.seconds
                    raise Fail('limit')
                if isinstance(exc, ValueError) or re.search('username', type(exc).__name__, re.I):
                    st['known'][k] = None
                raise
        st['known'][k] = e
        return e

    async def get(self, chat, ids):
        out, peer = [], await self.ref(chat)
        for i in range(0, len(ids), 100):
            out += [from_tg(m) for m in await self.client.get_messages(peer, ids=ids[i:i + 100]) or [] if m]
        return out

    async def comments(self, chat, i, one):
        kw = {'limit': 3, 'offset_id': one + 1} if one else {'limit': 40}
        rows = await self.client.get_messages(await self.ref(chat), reply_to=i, **kw) or []
        return sorted((from_tg(m) for m in rows if m and (not one or m.id == one)), key=lambda m: m['id'])

    async def page(self, c):
        """Telegram's own copy of a Telegraph page (no outside request)"""
        from telethon.tl.functions.messages import GetWebPageRequest
        r = await self.client(GetWebPageRequest(url=c['url'], hash=0))
        return page_of(getattr(getattr(r, 'webpage', r), 'cached_page', None))

    async def read(self, m, off, n):
        out, part = b'', 65536
        while len(out) < n:
            at = off + len(out)
            b = await self.tg._read_part(m['raw'], at - at % part, part, prio=2)
            b = b[at % part:][:n - len(out)]
            if not b:
                raise Fail('broken')
            out += b
        return out

    async def bot_ok(self, name, press):
        """the rules of the bot pool (tgbots.py): a film bot that was opened before, or a press of the viewer"""
        from . import tgbots
        e = await self.client.get_entity(await self.ref(name))
        off, pace = getattr(self.tg, 'bot_off', None), tgbots.pace_of(self.tg)
        if not getattr(e, 'bot', False) or tgbots.guarded(e) or (off and off(getattr(e, 'username', None), e.id)) or pace.wait() != 0:
            return False
        last = await self.client.get_messages(e, limit=50) or []
        if tgbots.service_chat(last):
            return False
        if press and (not last or pace.started(e.id)):
            return True
        return bool((press or any(getattr(m, 'out', False) for m in last)) and tgbots.film_chat(e, [], last))

    async def send(self, bot, text):
        from . import tgbots
        pace = tgbots.pace_of(self.tg)
        if pace.wait() != 0:
            raise Fail('flood')
        e = await self.client.get_entity(await self.ref(bot))
        await self.tg.hush(e)
        pace.sent()
        try:
            return (await self.client.send_message(e, text)).id
        except Exception as exc:
            pace.error(exc)
            raise

    async def since(self, bot, i):
        rows = [m for m in await self.client.get_messages(await self.ref(bot), min_id=i, limit=40) or [] if m and m.id > i]
        for m in rows:
            if getattr(m, 'file', None) is not None:
                self.tg._remember(m)              # (a bot may delete its message after a minute)
        return [from_tg(m) for m in rows]

    async def press(self, bot, m, b):
        from telethon.tl.functions.messages import GetBotCallbackAnswerRequest
        try:
            a = await asyncio.wait_for(self.client(GetBotCallbackAnswerRequest(peer=await self.ref(bot), msg_id=m['id'], data=b['d'])), 6)
            return {'text': getattr(a, 'message', None) or '', 'url': getattr(a, 'url', None) or ''}
        except Exception as exc:
            if getattr(exc, 'seconds', None):
                raise
            return None

    @staticmethod
    def code_ok(code):
        from . import tgbots
        return tgbots.code_ok(code)

    @staticmethod
    def press_ok(label):
        from . import tgbots
        return tgbots.press_ok(label or '')

    async def inline(self, bot, q):
        return []                                 # (the search asks inline bots itself: tgbots.inline)

    def cand(self, f):
        """a found file -> a search candidate"""
        c = self.tg._to_cand(f['m']['raw'])
        if c is None:
            return None
        c.update(file=f['name'], size=f['size'], mime=f['mime'], caption='\n'.join(x for x in (f.get('title'), f.get('caption')) if x))
        if f.get('segs'):
            i = self.tg.join_add({'name': f['name'], 'size': f['size'], 'mime': f['mime'], 'segs': f['segs']})
            c.update(chat_id=JOIN_CHAT, msg_id=i, doc_id='j%d' % i, duration=0)
        if f.get('sequence'):
            c['sequence'], c['duration'] = f['sequence'], sum(x['dur'] for x in f['sequence'])
        return c


def page_of(page):
    """an instant-view page: every address and text below it, whatever the block is called"""
    if page is None:
        return None
    links, text, left = [], [], [5000]

    def words(x):
        if isinstance(x, str):
            return x
        return words(x.text) if getattr(x, 'text', None) else ''.join(words(y) for y in getattr(x, 'texts', None) or [])

    def go(x):
        left[0] -= 1
        if x is None or isinstance(x, (str, bytes, int)) or left[0] < 0:
            return
        if isinstance(x, (list, tuple)):
            for y in x:
                go(y)
            return
        if type(x).__name__ == 'TextUrl':
            links.append({'u': x.url, 's': words(x.text)})
        elif type(x).__name__ == 'TextPlain':
            text.append(x.text)
        for k in ('blocks', 'text', 'texts', 'items', 'caption', 'credit', 'title', 'rows', 'cells'):
            go(getattr(x, k, None))
    go(page)
    return {'text': '\n'.join(text), 'links': links}
