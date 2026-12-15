# -*- coding: utf-8 -*-
"""11.0.2 (parity with web/tgsearch.js): what a Telegram search may meet besides a video file, and why a chat was not
read. Pure functions - no Telethon, no Kodi - so the tests run anywhere.

links(text, urls)       -> rows for the links a message holds: magnet -> torrent row (info-hash), a direct video file
                           address -> link row, a YouTube / Dailymotion / archive.org page -> link row
skip_reason(exc)        -> no_access / not_found / flood_N / error
Budget                  -> the 45 s time budget of one search, short flood waits retried, the reasons kept
"""
import re
import time

try:
    from urllib.parse import unquote, parse_qs, urlparse
except ImportError:                                   # pragma: no cover
    from urllib import unquote                        # noqa
    from urlparse import parse_qs, urlparse           # noqa

BUDGET = 45.0            # s for one search (web: TG_BUDGET_MS)
FORUM_CHATS, FORUM_TOPICS, FORUM_Q = 3, 8, 2   # 11.1.x (web: forum_chats / forum_topics / forum_q): forums with hits, topics each, queries each
SHORT_FLOOD = 12         # s: a flood wait up to this is waited out and the request asked again; a longer one skips
MAX_NAMES = 8            # names of one title that are searched (web: S.max_aliases)
MAX_QUERIES = 16         # queries of one title (web: S.max_queries)

URL_RX = re.compile(r'(?:magnet:\?[^\s<>"\']+|https?://[^\s<>"\']+)', re.I)
VIDEO_URL_RX = re.compile(r'\.(?:mp4|mkv|avi|m4v|mov|webm|ts|m3u8)(?:[?#]|$)', re.I)
HASH_RX = re.compile(r'xt=urn:btih:([0-9a-f]{40}|[a-z2-7]{32})', re.I)
YT_RX = re.compile(r'(?:youtube\.com/(?:watch\?(?:.*&)?v=|shorts/|embed/|live/)|youtu\.be/)([\w-]{11})', re.I)
DM_RX = re.compile(r'(?:dailymotion\.com/video/|dai\.ly/)([a-z0-9]+)', re.I)
AO_RX = re.compile(r'archive\.org/(?:details|download)/([^/?#\s]+)', re.I)


def _b32hex(h):
    """a base32 info-hash -> the 40-character hex form"""
    import base64
    try:
        return base64.b32decode(h.upper()).hex() if len(h) == 32 else h.lower()
    except Exception:
        return ''


def urls_of(text, urls=()):
    """every address of a message: its text and the hidden addresses of its entities, in order, once"""
    out = []
    for u in list(URL_RX.findall(text or '')) + [u for u in urls or () if u]:
        u = u.rstrip('.,);]>')
        if u not in out:
            out.append(u)
    return out


def _name_of(u, text):
    first = (text or '').strip().split('\n')[0][:120]
    tail = unquote(urlparse(u).path.rsplit('/', 1)[-1]) if u.startswith('http') else ''
    return tail if VIDEO_URL_RX.search(tail or '') else (first or tail or u[:80])


def links(text, urls=(), chat_id=0, msg_id=0, chat_title='', date=0):
    """the playable rows a message holds as links (never raises)"""
    rows = []
    try:
        for i, u in enumerate(urls_of(text, urls)):
            base = {'chat_id': chat_id, 'msg_id': msg_id, 'size': 0, 'duration': 0, 'width': 0, 'height': 0,
                    'caption': text or '', 'chat_title': chat_title, 'date': date, 'is_video_attr': True, 'link_of': i}
            if u.lower().startswith('magnet:'):
                m = HASH_RX.search(u)
                h = _b32hex(m.group(1)) if m else ''
                if not h:
                    continue
                dn = parse_qs(u.split('?', 1)[1]).get('dn', [''])[0]
                tr = parse_qs(u.split('?', 1)[1]).get('tr', [])
                name = dn or _name_of(u, text)
                if not re.search(r'\.[a-z0-9]{2,4}$', name):
                    name += '.mkv'
                rows.append(dict(base, file=name, mime='video/x-matroska', backend='torrent', url=None,
                                 doc_id='bt:%s:None' % h, torrent={'hash': h, 'idx': None, 'name': dn or name, 'trackers': tr[:20]},
                                 p2p={'state': 'pending', 'why': 'p2p_off'}, link='magnet'))
                continue
            y = YT_RX.search(u)
            if y:
                rows.append(dict(base, file=_name_of(u, text), mime='video/mp4', backend='link', link='youtube',
                                 url='plugin://plugin.video.youtube/play/?video_id=%s' % y.group(1), doc_id='yt:' + y.group(1)))
                continue
            d = DM_RX.search(u)
            if d:
                rows.append(dict(base, file=_name_of(u, text), mime='video/mp4', backend='link', link='dailymotion',
                                 url='plugin://plugin.video.telescope/?mode=playdm&id=%s' % d.group(1),   # 11.1.x: own resolver (dmresolve.py), no ads
                                 doc_id='dm:' + d.group(1)))
                continue
            a = AO_RX.search(u)
            if a and not VIDEO_URL_RX.search(u):
                rows.append(dict(base, file=_name_of(u, text), mime='video/mp4', backend='link', link='archive',
                                 url=u, doc_id='ao:' + a.group(1)))
                continue
            if u.lower().startswith('http') and VIDEO_URL_RX.search(urlparse(u).path + '?'):
                rows.append(dict(base, file=_name_of(u, text), mime='video/mp4', backend='link', link='direct',
                                 url=u, doc_id='url:' + u))
    except Exception:
        pass
    return rows


def skip_reason(exc):
    """why a chat could not be read, in the words the web build uses"""
    name = type(exc).__name__
    sec = getattr(exc, 'seconds', None)
    if 'Flood' in name or (sec and 'Wait' in name):
        return 'flood_%d' % int(sec or 0)
    if name in ('ChannelPrivateError', 'ChatAdminRequiredError', 'ChatForbiddenError', 'UserBannedInChannelError',
                'ChannelBannedError', 'ChatRestrictedError', 'InviteHashExpiredError'):
        return 'no_access'
    if name in ('UsernameNotOccupiedError', 'UsernameInvalidError', 'PeerIdInvalidError', 'ChannelInvalidError',
                'ChatIdInvalidError') or (name == 'ValueError' and 'entity' in str(exc).lower()):
        return 'not_found'
    return 'error'


class Budget(object):
    """the time budget of one search and the chats it could not read (with the reason)"""

    def __init__(self, seconds=BUDGET, clock=time.time):
        self.clock = clock
        self.until = clock() + seconds
        self.skipped = {}
        self.forums = {}         # 11.1.x: forum id -> state of its topic search, shared by every query of this search

    def left(self):
        return self.until - self.clock()

    def over(self):
        return self.left() <= 0

    def skip(self, where, why):
        self.skipped.setdefault(str(where), why)

    def counts(self):
        out = {}
        for why in self.skipped.values():
            k = 'flood' if why.startswith('flood_') else why
            out[k] = out.get(k, 0) + 1
        return out

    def text(self):
        """'3 skipped: no_access 2, flood 1' - for the list status and the log ('' when nothing was skipped)"""
        c = self.counts()
        if not c:
            return ''
        return '%d skipped: %s' % (len(self.skipped), ', '.join('%s %d' % (k, c[k]) for k in sorted(c)))


def dedup_forwards(rows):
    """forwarded copies of one file (same document id, or same name + size) are one row; the others are its mirrors"""
    out, by, seen = [], {}, set()
    for r in rows:
        mk = (r.get('chat_id'), r.get('msg_id'), r.get('link_of'))
        if mk in seen:
            continue
        seen.add(mk)
        k = r.get('doc_id') or ((r.get('file'), r.get('size')) if r.get('size') else None)
        if k is not None and k in by:
            by[k].setdefault('mirrors', []).append([r.get('chat_id'), r.get('msg_id')])
            continue
        if k is not None:
            by[k] = r
        out.append(r)
    return out


def extra_forms(target, names):
    """web/tgsearch.js extraForms: the spellings the plan does not make"""
    out = []
    ns = [n for n in names or [] if n][:MAX_NAMES]
    if target.get('kind') == 'episode':
        try:
            se, e = int(target['season']), int(target['episode'])
        except (TypeError, ValueError, KeyError):
            return out
        if se < 0 or e < 0:
            return out
        for n in ns:
            if any(u'\u0590' <= ch <= u'\u05ff' for ch in n):
                out += [u'%s \u05e2\u05d5\u05e0\u05d4 %d \u05e4\u05e8\u05e7 %d' % (n, se, e), u'%s \u05e2\u05d5\u05e0\u05d4 %d' % (n, se)]
            elif any(u'\u0400' <= ch <= u'\u04ff' for ch in n):
                out += [u'%s \u0441\u0435\u0437\u043e\u043d %d \u0441\u0435\u0440\u0438\u044f %d' % (n, se, e),
                        u'%s %d \u0441\u0435\u0437\u043e\u043d' % (n, se)]
            else:
                out += ['%s %dx%02d' % (n, se, e), '%s Season %d Episode %d' % (n, se, e), '%s S%02d' % (n, se)]
    elif target.get('year'):
        out += ['%s %s' % (n, target['year']) for n in ns[:4]]
    return out


def merge_queries(planned, extra, most):
    """web/tgsearch.js mergeQueries"""
    out, seen = [], set()
    for q in list(planned) + list(extra):
        k = (q or '').lower().strip()
        if k and k not in seen:
            seen.add(k)
            out.append(q)
    return out[:most]
