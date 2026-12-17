# -*- coding: utf-8 -*-
"""Source-finding pipeline (runs in the service).

 1. metadata + aliases (TMDB translations/alternative titles + optional Gemini expansion)
 2. query plan (per language / episode notation) -> parallel Telegram searches
 3. parse every hit, de-duplicate (same document forwarded to many chats)
 4. strict rule-based matching (matcher.evaluate)
 5. Gemini verification of the ambiguous ('maybe') hits (and optionally of all hits)
 6. live probe of the best candidates: first MiB downloaded, container magic checked,
    throughput measured against the file's bitrate -> broken / wrong / too-slow links dropped
 7. ranking (match confidence, quality, language preference, measured speed)
"""
import os
import re
import time
import uuid
import threading
from concurrent.futures import ThreadPoolExecutor, wait as fut_wait, FIRST_COMPLETED

import requests

from . import matcher, parser, drives
from .parser import parse, normalize, VIDEO_EXT_RX

MAGIC = (
    (b'\x1a\x45\xdf\xa3', 'mkv/webm'),
    (b'\x00\x00\x01\xba', 'mpeg-ps'),
    (b'\x30\x26\xb2\x75', 'wmv'),
    (b'FLV', 'flv'),
)
BAD_MAGIC = (b'Rar!', b'PK\x03\x04', b'7z\xbc\xaf', b'%PDF', b'MZ')


# 6.7.5: containers that hold sound only - a film row whose file is one of these is not the film
AUDIO_ONLY = ('mp3', 'flac', 'aac', 'wav')
_TEXT_START = (b'<!doc', b'<html', b'<?xml', b'<head', b'<body', b'{"', b'{\n', b'#extm3u')


def _ts_sync(data, step, shift):
    """offset of the first MPEG-TS sync byte that repeats three times `step` bytes apart, or -1.
    step 188 = plain transport stream; step 192 with shift 4 = M2TS (a 4-byte timecode before every packet)."""
    top = min(step, len(data) - shift - 2 * step)
    for k in range(max(0, top)):
        at = k + shift
        if data[at:at + 1] == b'\x47' and data[at + step:at + step + 1] == b'\x47' and \
                data[at + 2 * step:at + 2 * step + 1] == b'\x47':
            return k
    return -1


def junk(data):
    """6.7.5: True when the first bytes are certainly not a video: nothing at all, an archive / document / program,
    or a text answer (an HTML error page, JSON). Bytes that are merely unknown are NOT junk - the row stays in the
    list as untested, Kodi's player knows more containers than this table."""
    if not data or len(data) < 12:
        return True
    for sig in BAD_MAGIC:
        if data.startswith(sig):
            return True
    head = bytes(data[:64]).lstrip().lower()
    return any(head.startswith(sig) for sig in _TEXT_START)


def sniff(data):
    """The container by its first bytes, or None (junk() says whether None means "not a video" or "not known").
    6.7.5: the same table as web/sources.js sniff v2, plus MXF: QuickTime, fragmented MP4, M2TS, a transport
    stream that does not start on a packet boundary, MPEG video, RealMedia, Ogg, sound-only files.
    The names of 6.7.4 are kept ('mkv/webm', 'mpeg-ps', 'mpeg-ts', 'wmv')."""
    if not data or len(data) < 12:
        return None
    for sig in BAD_MAGIC:
        if data.startswith(sig):
            return None
    if data.startswith(b'RIFF'):
        kind = bytes(data[8:12])
        return 'avi' if kind in (b'AVI ', b'AVIX') else 'wav' if kind == b'WAVE' else None
    for sig, name in MAGIC:
        if data.startswith(sig):
            return name
    box = bytes(data[4:8])
    if box == b'ftyp':
        return 'mov' if bytes(data[8:12]) == b'qt  ' else 'mp4'
    if box in (b'styp', b'moof', b'sidx'):
        return 'mp4'
    if box in (b'moov', b'mdat', b'free', b'wide', b'skip', b'pnot'):
        return 'mov'
    if data.startswith(b'\x00\x00\x01\xb3'):
        return 'mpeg-video'
    if data.startswith(b'.RMF'):
        return 'rm'
    if data.startswith(b'OggS'):
        return 'ogg'
    if data.startswith(b'\x06\x0e\x2b\x34'):
        return 'mxf'
    if data.startswith(b'fLaC'):
        return 'flac'
    if _ts_sync(data, 188, 0) >= 0:
        return 'mpeg-ts'
    if _ts_sync(data, 192, 4) >= 0:
        return 'm2ts'
    if data.startswith(b'ID3'):
        return 'mp3'
    b0, b1 = bytearray(data[:2])
    if b0 == 0xFF and (b1 & 0xF6) == 0xF0:           # ADTS: 12 sync bits, layer 00
        return 'aac'
    if b0 == 0xFF and (b1 & 0xE0) == 0xE0 and (b1 & 0x06) != 0 and (b1 & 0x18) != 0x08:
        b2 = bytearray(data[2:3])[0]                 # MPEG audio: a real bitrate and sample rate, not 0xFFFF filler
        if (b2 & 0xF0) not in (0x00, 0xF0) and (b2 & 0x0C) != 0x0C:
            return 'mp3'
    return None


def http_head_bytes(url, timeout=12, size=1048576, timed=False):
    """Fetch the first MiB of an HTTP(S) stream (link check + speed probe).
    3.3: timed=True returns (data, seconds this request took) - the caller's clock also counted the queue."""
    t0 = time.time()
    r = requests.get(url, headers={'Range': 'bytes=0-%d' % (size - 1), 'User-Agent': 'Kodi TeleScope'},
                     stream=True, timeout=timeout)
    try:
        if r.status_code not in (200, 206):
            raise IOError('HTTP %s' % r.status_code)
        buf = b''
        for chunk in r.iter_content(65536):
            buf += chunk
            if len(buf) >= size:
                break
        return (buf[:size], time.time() - t0) if timed else buf[:size]
    finally:
        r.close()


def http_range_bytes(url, start, size, timeout=6):
    """4.3: `size` bytes from byte `start` of an HTTP(S) stream -> (data, seconds, the server kept to the range).
    A server that answers 200 sends the file from its beginning: the bytes are then not the ones asked for."""
    t0 = time.time()
    r = requests.get(url, headers={'Range': 'bytes=%d-%d' % (start, start + size - 1), 'User-Agent': 'Kodi TeleScope'},
                     stream=True, timeout=timeout)
    try:
        if r.status_code not in (200, 206):
            raise IOError('HTTP %s' % r.status_code)
        if r.status_code == 200:
            return b'', time.time() - t0, False
        buf = b''
        for chunk in r.iter_content(65536):
            buf += chunk
            if len(buf) >= size:
                break
        return buf[:size], time.time() - t0, True
    finally:
        r.close()


class Job(object):
    def __init__(self):
        self.id = uuid.uuid4().hex[:12]
        self.progress = 0
        self.stage = ''
        self.done = False
        self.cancel = False
        self.result = None
        self.error = None
        self.created = time.time()
        self.stats = {}
        self.bots = []            # 3.3.3: (bot, answer) of every bot that finished
        self.partial = None       # 6.7.1: the matched rows before the link test (router lists them, then refreshes)

    def update(self, pct, stage):
        self.progress = int(pct)
        self.stage = stage

    def as_dict(self):
        return {'id': self.id, 'progress': self.progress, 'stage': self.stage, 'done': self.done,
                'error': self.error, 'result': self.result if self.done else None, 'stats': self.stats,
                'partial': self.partial if not self.done else None}


# 6.7.1: link test results kept per link - a working link 6 hours, a failed one 20 minutes (the web's link cache)
LINK_OK_TTL = 6 * 3600
LINK_FAIL_TTL = 20 * 60
LINK_KEEP = ('probe', 'container', 'speed', 'bitrate', 'smooth', 'duration', 'video', 'audio', 'hdr_type', 'dv',
             'dv_profile', 'dv_fallback', 'width', 'height', 'he_subs', 'sub_langs', 'audio_langs')


def link_key(c):
    """One stable key per link: the Telegram message or the URL."""
    if c.get('url'):
        return 'lt:u:%s' % c['url']
    if c.get('chat_id') is not None and c.get('msg_id') is not None:
        return 'lt:tg:%s:%s' % (c['chat_id'], c['msg_id'])
    return ''


def link_cache_get(cache, c):
    k = link_key(c)
    if not k or cache is None:
        return None
    try:
        return cache.get(k)
    except Exception:
        return None


def link_cache_put(cache, c):
    k = link_key(c)
    if not k or cache is None or c.get('probe') in (None, 'untested', 'rd'):
        return
    keep = dict((x, c[x]) for x in LINK_KEEP if x in c)
    try:
        cache.set(k, keep, LINK_OK_TTL if c.get('probe') == 'ok' else LINK_FAIL_TTL)
    except Exception:
        pass


def norm_title(s):
    """A title as a search compares it: lower case, no niqqud / accents / punctuation, one space."""
    import unicodedata
    s = unicodedata.normalize('NFKD', u'%s' % (s or ''))
    s = u''.join(ch for ch in s if not (u'\u0300' <= ch <= u'\u036f' or u'\u0591' <= ch <= u'\u05c7'))
    s = re.sub(u"['\"`\u05f3\u05f4\u2019]", u'', s.lower())
    return u' '.join(re.sub(u'[^0-9a-z\u05d0-\u05ea\u0400-\u04ff]+', u' ', s).split())


PROBE_BYTES = 131072          # link test sample: enough for the container signature and a speed reading
SPEED_SAMPLE_MIN = 512 * 1024  # 3.3: a smaller sample says nothing about throughput - no "slow" verdict from it


CHIKO_TAG = re.compile(u"\u05e6['\u05f3\u2019`]?\u05d9\u05e7\u05d5|chiko|chico", re.I)   # צ'יקו / ציקו


# 6.7.2: "only good links" - why a row is left out of the list (the same rules as web/sources.js judge()):
# a trailer / sample / extras, under 3 seeders, another year or episode, a season pack for an episode (Real-Debrid
# rows; Telegram rows are matched by matcher.py), a torrent Real-Debrid has not got ready, a link remembered as bad.
JUNK = ((re.compile(u'\\b(trailer|teaser|promo|first look|tv spot)\\b|טריילר|трейлер', re.I | re.U), 'trailer'),
        (re.compile(r'\bsample\b', re.I), 'sample'),
        (re.compile(r'\b(featurette|behind the scenes|making of|bloopers?|extras?|bonus|soundtrack|reaction|review|interview)\b', re.I), 'junk'))
# 10.0.3: an add-on's status message dressed as a stream (Comet "Sync debrid account library now", a debrid "Invalid
# API key", "no results") plays a short slate video, never the title: hidden like junk (same rule as web/sources.js)
STATUS_MSG = re.compile(r'(sync (?:your )?debrid|account library|library sync|account sync|debrid_sync|invalid (?:api )?(?:key|token)|'
                        r'api key (?:is )?(?:invalid|missing|expired)|unauthori[sz]ed|token expired|no (?:streams?|results?) found|'
                        r'configure (?:the )?addon|reconfigure|subscription (?:expired|required)|rate limit(?:ed)?|too many requests)', re.I)
SEEDS = re.compile(u'\U0001f464\\s*(\\d+)')
SE = re.compile(r'\bs(\d{1,2})[ ._-]?e(\d{1,3})\b|\b(\d{1,2})x(\d{2,3})\b', re.I)
PACK = re.compile(r'\b(s\d{1,2}(?![ ._-]?e\d)|season[ ._-]?\d+|complete)\b', re.I)
YEARS = re.compile(r'(?<![0-9])((?:19|20)\d\d)(?![0-9])')


def quality_reasons(c, t, rd_on=True):
    """[] = a good row; else the reasons (trailer, sample, junk, seeds, year, episode, pack, notcached, needrd)."""
    name = u'%s %s' % (c.get('file') or '', (c.get('caption') or '').split('\n')[0])
    why = []
    for rx, w in JUNK:
        if rx.search(name):
            why.append(w)
            break
    if not why and STATUS_MSG.search(u'%s %s' % (name, c.get('caption') or '')):
        why.append('junk')
    if (c.get('backend') or '') not in ('rd', 'torrent'):      # 7.2: torrent rows are judged like RD rows
        return why
    m = SEEDS.search(c.get('caption') or '')
    if m and int(m.group(1)) < 3 and not c.get('rd_cached'):
        why.append('seeds')
    fname = c.get('file') or ''
    if t.get('kind') == 'episode' and t.get('season') is not None and t.get('episode') is not None:
        m = SE.search(fname)
        if m:
            se = (int(m.group(1) or m.group(3)), int(m.group(2) or m.group(4)))
            if se != (int(t['season']), int(t['episode'])):
                why.append('episode')
        elif PACK.search(fname) and ((c.get('rd') or c.get('torrent') or {}).get('idx') is None):
            why.append('pack')
    elif t.get('year'):
        # 11.9.0: a year that is part of the title ("1917", "Blade Runner 2049", "Wonder Woman 1984") is not a release
        # year: every right file of those films was hidden as 'year' (same fix as web/sources.js judge / nameYears)
        ny = set()
        for nm in (t.get('title'), t.get('original'), t.get('original_title'), t.get('q')) + tuple(t.get('aliases') or ()) + tuple(t.get('alts') or ()):
            if nm:
                ny.update(int(y) for y in YEARS.findall(u'%s' % nm))
        ny.discard(int(t['year']))
        ys = [y for y in (int(y) for y in YEARS.findall(fname)) if y not in ny]
        if ys and not any(abs(y - int(t['year'])) <= 1 for y in ys):
            why.append('year')
    if c.get('backend') == 'torrent':     # 7.2: needrd / notcached are RD-route reasons; the P2P route has its own
        from . import torrent
        p2p = torrent.reasons(c)
        # 7.2 fix: with Real-Debrid connected the row is played through RD first (router._torrent_route), so a
        # swarm-health rejection of THIS device (peers / seeds / metadata / engine) does not hide it; a wrong file
        # (file_mismatch / size_mismatch / pack) is about the link itself and still does
        if rd_on:
            p2p = [w for w in p2p if w not in ('no_peers', 'seeds', 'no_metadata', 'engine_error', 'pieces_missing')]
        return why + p2p
    if not rd_on:
        why.append('needrd')
    elif c.get('rd_cached') is not True and not c.get('url'):
        why.append('notcached')
    return why


class Finder(object):
    _reduced = False              # 3.3: True on the clone that runs a search with per-request (reduced) options

    def __init__(self, tg, meta, ai, store, cache, settings, log, bridge=None, servers=None, rd=None):
        self.tg = tg
        self.meta = meta
        self.ai = ai
        self.store = store
        self.cache = cache
        self.s = settings
        self.log = log
        self.bridge = bridge
        self.servers = servers
        self.rd = rd                  # 3.3.4: Real-Debrid (realdebrid.RealDebrid) or None
        self.jobs = {}
        self._pool = ThreadPoolExecutor(max_workers=8)
        self._chiko = (0, {'tg': [], 'telemedia': []})
        self._bridge_ok = (0, False)
        self._cov = {'now': None, 'lock': threading.Lock()}      # the running tgcover.Cover (shared with the clones)

    # ------------------------------------------------------------------ backends
    def bridge_ok(self):
        if not self.bridge or not self.s.get('use_telemedia', True):
            return False
        ts, ok = self._bridge_ok
        if time.time() - ts > 60:
            ok = self.bridge.available()
            self._bridge_ok = (time.time(), ok)
        return ok

    def chiko_keywords(self):
        raw = self.s.get('chiko_keywords') or u"\u05e6'\u05d9\u05e7\u05d5,\u05e6\u05d9\u05e7\u05d5,chiko,chico"
        return [k.strip() for k in raw.split(',') if k.strip()]

    def _chiko_bg(self):
        try:
            self.chiko_chats(refresh=True)
        finally:
            self._chiko_busy = False

    def chiko_chats(self, refresh=False, background=False):
        """Chats (channels/groups) of Chiko Media that the user has joined, per back-end."""
        ts, val = self._chiko
        if not refresh and time.time() - ts < 6 * 3600:
            return val
        if not refresh:
            saved = self.cache.get('chiko_chats')
            if saved is not None:
                self._chiko = (time.time(), saved)
                return saved
            if background:                       # first search after install: do not wait for the dialog list
                if not getattr(self, '_chiko_busy', False):
                    self._chiko_busy = True
                    threading.Thread(target=self._chiko_bg, name='telescope-chiko', daemon=True).start()
                return val
        kws = [k.lower() for k in self.chiko_keywords()]
        res = {'tg': [], 'telemedia': []}
        if self.tg:
            try:
                for d in self.tg.run(self.tg.dialogs(0), 90):
                    if any(k in (d['title'] or '').lower() for k in kws) or CHIKO_TAG.search(d['title'] or ''):
                        res['tg'].append({'id': d['id'], 'title': d['title']})
            except Exception as exc:
                self.log('chiko dialogs failed: %s' % exc)
        if self.bridge_ok():
            try:
                res['telemedia'] = [c for c in self.bridge.find_chats(self.chiko_keywords())
                                    if any(k in (c['title'] or '').lower() for k in kws) or CHIKO_TAG.search(c['title'] or '')]
            except Exception as exc:
                self.log('chiko telemedia chats failed: %s' % exc)
        self._chiko = (time.time(), res)
        try:
            self.cache.set('chiko_chats', res, 6 * 3600)
        except Exception:
            pass
        return res

    def is_chiko(self, c, chiko):
        ids = set(x['id'] for x in chiko.get(c.get('backend') or 'tg', []))
        if c.get('chat_id') in ids:
            return True
        return bool(CHIKO_TAG.search(c.get('chat_title') or '') or CHIKO_TAG.search(c.get('caption') or ''))

    # ------------------------------------------------------------------ bots (3.3.3)
    # Which bots are asked for a title:
    #   - the bots written in the settings and the bots the user switched on in "My bots"  (always)
    #   - V10 POOL: every bot whose chat is archived and was used once (bot_archive, default on), see "the pool" below
    #   - "auto" (default off since V10: an un-archived bot is out): bots whose chat already holds a video - they have sent this account films before. A bot that
    #     never did (a bank, a game, an assistant) is never written to on the user's behalf.
    # A bot the user switched off is never asked. An auto bot that answered four requests with nothing rests a day.
    def _bots_load(self):
        path = self.s.get('bots_file')
        data = None
        if path:
            try:
                import io
                import json
                # under the lock: on Windows an open file cannot be replaced, and a failed read came back as "nothing
                # known" - the next save then wiped the choices and the PeerFlood day
                with self._bots_io:
                    with io.open(path, 'r', encoding='utf-8') as fh:
                        data = json.load(fh)
            except (IOError, OSError, ValueError):
                data = None
        else:
            data = self.cache.get('bots:cfg')
        if not isinstance(data, dict):
            data = {}
        data.setdefault('cfg', {})
        data.setdefault('stats', {})
        return data

    def _bots_save(self, data):
        path = self.s.get('bots_file')
        try:
            if path:
                import io
                import json
                import os
                with self._bots_io:
                    with io.open(path + '.tmp', 'w', encoding='utf-8') as fh:
                        fh.write(json.dumps(data, ensure_ascii=False))
                    for i in range(6):
                        try:
                            os.replace(path + '.tmp', path)
                            break
                        except OSError:          # (a virus scanner or a backup holds it for a moment)
                            if i == 5:
                                raise
                            time.sleep(0.05)
            else:
                self.cache.set('bots:cfg', data, 10 * 365 * 86400)
        except Exception as exc:
            self.log('bots: saving failed: %s' % exc)

    @staticmethod
    def _bot_key(bot):
        return str(bot).strip().lstrip('@').lower()

    # ---- the pool (V10 POOL, web twin: tgsearch.js): archived = searched. Membership is read from the account itself
    # (folder 1), so every device agrees without any sync. Kept here is only what this device saw, in the cache:
    #   pool:src {id: [since, last asked, files, error]}  since: -1 = not archived, 0 = archived when first looked, else
    #   the time it came in ("added by itself")      pool:used {bot id: [time, TG.bot_used, newest message]}
    #   pool:bots [archived bots of the last chat list] - the first round of the next search
    # What was switched off by hand (bots, channels, groups) is the synced setting 'bots_off'.
    KEEP_POOL = 400 * 86400
    _bots_io = threading.RLock()                 # one for all: the sweep of a replaced Finder may still be writing

    def is_off(self, username, chat_id=None):
        off = self.s.get('bots_off') or ()
        return bool(off) and (self._bot_key(username or '') in off or str(chat_id) in off)

    def pace(self):
        """the pace of writing to bots, kept in bots.json"""
        from . import tgbots
        if self.tg is not None and getattr(self.tg, 'bot_pace', None) is None:
            def save(d):
                with self._bots_io:
                    data = self._bots_load()
                    data['pace'] = d
                    self._bots_save(data)
            self.tg.bot_pace = tgbots.Pace(lambda: self._bots_load().get('pace'), save)
        if self.tg is not None:
            self.tg.bot_off = self.is_off
        return tgbots.pace_of(self.tg)

    def pool_see(self, rows):
        """a new chat list: what came in, what left. -> the archived bots"""
        old, now, src = self.cache.get('pool:src') or {}, int(time.time()), {}
        known = any(str(d['id']) in old for d in rows)      # (nothing known: the first look, or another account)
        for d in rows:
            k = str(d['id'])
            was = old.get(k)
            since = -1 if not d.get('archived') else (was[0] if was and was[0] >= 0 else (now if known else 0))
            src[k] = [since] + (was[1:] if was else [0, 0, ''])
        bots = [dict((x, d.get(x)) for x in ('id', 'username', 'title', 'guard', 'top', 'out')) for d in rows
                if d.get('kind') == 'bot' and d.get('archived')]
        self.cache.set('pool:src', src, self.KEEP_POOL)
        self.cache.set('pool:bots', bots, self.KEEP_POOL)
        return bots

    def pool_record(self, found):
        """found {id: (files, error)}: the last answer of each source"""
        src, now = self.cache.get('pool:src') or {}, int(time.time())
        for k, (n, err) in found.items():
            if k in src:
                src[k] = [src[k][0], now, n, err]
        self.cache.set('pool:src', src, self.KEEP_POOL)

    @staticmethod
    def pool_resting(st):
        """it never brought a file: 3 requests without any answer, or 6 answered without one = 30 days (or until woken)"""
        return bool(st) and not st.get('hits') and (st.get('silent', 0) >= 3 or st.get('asked', 0) >= 6) \
            and time.time() - st.get('last', 0) < 30 * 86400

    async def _pool_check(self, b):
        """right before an archived bot is written to by itself -> '' or why not"""
        from . import tgbots
        pace = self.pace()
        try:
            if not self.s.get('bot_request', True) or not self.s.get('bot_archive', True) or self.is_off(b.get('username'), b['id']):
                return 'not_in_pool'
            wait = pace.wait()
            if wait is None or wait > 0:
                return pace.blocked() or 'no_check'
            if b.get('guard') or not await self.tg.in_archive(b['id']):
                return 'not_in_pool'
            used, k = self.cache.get('pool:used') or {}, str(b['id'])
            u = used.get(k)
            if u and (time.time() - u[0] < 7 * 86400 if u[1] == 1 else b.get('top') and u[2] == b['top']):
                yes = u[1]
            else:
                yes = await self.tg.bot_used(b['id'])
                used[k] = [int(time.time()), int(yes), b.get('top') or 0]
                self.cache.set('pool:used', used, self.KEEP_POOL)
            return '' if yes == 1 else 'not_in_pool'
        except Exception as exc:
            sec = getattr(exc, 'seconds', None)
            self.log('bots: check: %s' % type(exc).__name__)
            return 'flood_wait_%d' % int(sec) if sec else 'no_check'

    def bot_wake(self, bot):
        """a resting bot gets its tries again"""
        with self._bots_io:
            data = self._bots_load()
            st = data['stats'].get(self._bot_key(bot))
            if st:
                st.update(asked=0, silent=0, error='')
                self._bots_save(data)
        return True

    def pool_list(self):
        """every source of the account for the sources screen: the chat + pool state, last asked, last result"""
        rows = self.tg.run(self.tg.dialogs(0), 180)
        bots = dict((str(b['id']), b) for b in self.bot_list(rows) if b.get('id'))
        src, now = self.cache.get('pool:src') or {}, time.time()
        for d in rows:
            since, last, n, err = src.get(str(d['id'])) or [-1, 0, 0, '']
            b = bots.get(str(d['id']))
            if b and b['stats'].get('last'):
                last, n, err = b['stats']['last'], b['stats'].get('got', 0), ''
            off = self.is_off(d.get('username'), d['id'])
            state = 'off' if off else ((b['state'] or 'mainbot') if b else ('guard' if d.get('kind') == 'bot' else ('archive' if d.get('archived') else 'main')))
            d.update(pool=state, last=last, got=n, err=err, new=bool(d.get('archived') and not off and since > 0 and now - since < 14 * 86400))
        return sorted(rows, key=lambda d: not d['new'])

    def pool_status(self):
        """numbers of the last chat list, no request"""
        stats = self._bots_load()['stats']
        src = self.cache.get('pool:src') or {}
        bots = self.cache.get('pool:bots') or []
        rest = sum(1 for b in bots if not b.get('guard') and self.pool_resting(stats.get(self._bot_key(b.get('username') or b['id']))))
        return {'archived': sum(1 for v in src.values() if v[0] >= 0), 'rest': rest, 'off': len(self.s.get('bots_off') or ()),
                'day': self.pace().blocked() == 'PEER_FLOOD' if self.tg else False}

    def bot_mark(self, bot, on, title='', username='', bot_id=None):
        """on: True = always ask, False = never ask, None = forget the choice (automatic again)."""
        with self._bots_io:
            return self._bot_mark(bot, on, title, username, bot_id)

    def _bot_mark(self, bot, on, title, username, bot_id):
        data = self._bots_load()
        keys = [self._bot_key(x) for x in (bot, username, bot_id) if x not in (None, '')]
        for k in keys:
            data['cfg'].pop(k, None)
        if on is not None and keys:
            main = self._bot_key(username) if username else keys[0]
            data['cfg'][main] = {'state': 'on' if on else 'off', 'title': title or '', 'username': username or '',
                                 'id': bot_id}
        save = self.s.get('save_off')
        if save and keys:                        # "off" travels to the other devices, also for a channel or a group
            was = list(self.s.get('bots_off') or ())
            off = was + [k for k, v in data['cfg'].items() if v.get('state') == 'off']       # (kept here only, before V10)
            data['cfg'] = dict((k, v) for k, v in data['cfg'].items() if v.get('state') != 'off')
            off = [k for k in dict.fromkeys(off) if k not in keys]
            if on is False:
                off.append(self._bot_key(username) if username else keys[0])
            if off != was:
                self.s['bots_off'] = off
                save(','.join(off))
        self._bots_save(data)
        return True

    def _bot_state(self, cfg, username, bot_id):
        if self.is_off(username, bot_id):
            return 'off'
        for k in (self._bot_key(username or ''), str(bot_id)):
            if k and k in cfg:
                return cfg[k].get('state') or ''
        return ''

    def _auto_bg(self):
        try:
            self.auto_bots(refresh=True)
        except Exception as exc:
            self.log('bots: scan failed: %s' % exc)
        finally:
            self._auto_busy = False

    def auto_bots(self, refresh=False, background=False):
        """Bots among the account's chats that have already sent it a video (cached for a day)."""
        from . import tgbots
        if not self.tg:
            return []
        if not refresh:
            saved = self.cache.get('bots:auto')
            if saved is not None:
                return saved
            if background:
                if not getattr(self, '_auto_busy', False):
                    self._auto_busy = True
                    threading.Thread(target=self._auto_bg, name='telescope-bots', daemon=True).start()
                return []
        bots = [d for d in self.tg.run(self.tg.dialogs(0), 90)
                if d.get('kind') == 'bot' and not d.get('guard') and not tgbots.is_system_bot(d.get('username'))]
        scan = {}
        good = set(self.tg.run(tgbots.with_videos(self.tg, [b['id'] for b in bots], state=scan), 120 + 2 * len(bots))) if bots else set()
        if scan.get('cut'):                      # Telegram asked to wait: what was known stays, and again in an hour
            good.update(b['id'] for b in self.cache.get('bots:last') or [])
        res = [{'id': b['id'], 'username': b.get('username'), 'title': b['title']} for b in bots if b['id'] in good]
        self.cache.set('bots:auto', res, 3600 if scan.get('cut') else 86400)
        self.cache.set('bots:last', res, 30 * 86400)
        self.log('bots: %d bot chats, %d of them hold videos' % (len(bots), len(res)))
        return res

    def content_bots(self, limit=None, target=None, pool=None):
        """The bots a search asks. 4.0.2, after looking at real bot chats: most bots that hold videos are not
        "type a title" bots. Many serve ONE series through a menu (their name is the series), others only send
        adverts. So with a target: a bot named after the wanted series comes first and is asked in its own words
        ("עונה 2 פרק 5"); a bot named after nothing we look for is asked only while it is new (two tries) or after
        it has brought files before; a bot that never brought anything rests for a month, not a day."""
        from . import tgbots
        if not self.tg or not self.s.get('bot_request', True):
            return []
        data = self._bots_load()
        cfg, stats = data['cfg'], data['stats']
        out, seen = [], set()

        def add(ref, title, why, bot_id=None):
            key = self._bot_key(ref)
            if not key or key in seen or (bot_id is not None and str(bot_id) in seen):
                return
            if tgbots.is_system_bot(key):
                return
            seen.add(key)
            if bot_id is not None:
                seen.add(str(bot_id))
            out.append({'ref': tgbots.ref(ref), 'title': title or str(ref), 'why': why, 'key': key})
        for name in self.s.get('bots') or []:
            if self._bot_state(cfg, name, None) != 'off':
                add(name, name, 'setting')
        for key, v in cfg.items():
            if v.get('state') == 'on' and not self.is_off(v.get('username') or key, v.get('id')):
                add(v.get('username') or v.get('id') or key, v.get('title'), 'marked', v.get('id'))
        if self.s.get('bot_auto', False):
            for b in self.auto_bots(background=True):
                if self._bot_state(cfg, b.get('username'), b['id']) == 'off':
                    continue
                add(b.get('username') or b['id'], b['title'], 'auto', b['id'])
        # every archived bot, as the last chat list showed it (each is checked again right before it is written to)
        for b in (self.cache.get('pool:bots') or [] if pool is None else pool) if self.s.get('bot_archive', False) else []:
            key = self._bot_key(b.get('username') or b['id'])
            if not b.get('guard') and not self._bot_state(cfg, b.get('username'), b['id']):
                n = len(out)
                add(b.get('username') or b['id'], b['title'], 'archive', b['id'])
                if len(out) > n:
                    out[-1].update(dict((k, b.get(k)) for k in ('id', 'username', 'top', 'out')))
                else:                            # an "auto" bot that is archived follows the rules of the pool
                    for x in out:
                        if x['key'] == key and x['why'] == 'auto':
                            x.update(dict((k, b.get(k)) for k in ('id', 'username', 'top', 'out')), why='archive')
        now = time.time()
        aliases = (target or {}).get('aliases') or []
        for b in out:
            b['series'] = bool(aliases) and self._bot_fits(b['title'], aliases)

        def resting(b):
            st = stats.get(b['key']) or {}
            b['hits'] = st.get('hits', 0)
            if b['why'] == 'archive':
                return self.pool_resting(st)
            if b['why'] != 'auto' or b['series']:
                return False
            if st.get('named'):
                return True                  # the bot of one series (it delivered when asked for it): not for others
            recent = now - st.get('last', 0) < 30 * 86400
            if st.get('hits'):
                # 4.0.5: a bot that answered once in many requests (a one-series bot that was asked by hand, a
                # bot that mostly sends adverts) cost every search its full waiting time - 11 s measured
                return st.get('asked', 0) >= 4 and st['hits'] * 4 <= st.get('asked', 0) and recent
            return st.get('asked', 0) >= 2 and recent
        out = [b for b in out if not resting(b)]
        # best first; the bot of ONE other series comes last
        out.sort(key=lambda b: (not b['series'], bool((stats.get(b['key']) or {}).get('named')), -(stats.get(b['key']) or {}).get('hits', 0)))
        return out[:int(limit or self.s.get('bot_max', 3))]

    def _first_round(self, bots):
        """asked while the viewer waits: switched-on bots and archived ones that brought files before (or are named after
        the title); the list does not wait for the rest - the background sweep asks them"""
        return [b for b in bots if b['why'] != 'archive' or b.get('hits') or b.get('series')][:int(self.s.get('bot_max', 3))]

    @staticmethod
    def _bot_fits(title, aliases):
        """the bot is named after the wanted title ("על טבעי", "FBI Most Wanted - direct viewing ...")"""
        if matcher.contains_alias(title or '', aliases):
            return True
        nt = normalize(title or '')
        return len(nt) >= 4 and any(nt == normalize(a) for a in aliases)

    def bot_list(self, rows_all=None):
        """For the "My bots" screen: every bot chat of the account + every bot the user chose, with its state."""
        from . import tgbots
        data = self._bots_load()
        cfg, stats = data['cfg'], data['stats']
        auto = set(b['id'] for b in self.auto_bots(background=True)) if self.s.get('bot_auto', False) else set()
        pool_on, used = self.s.get('bot_archive', False), self.cache.get('pool:used') or {}
        listed = set(self._bot_key(x) for x in self.s.get('bots') or [])
        rows, seen = [], set()
        if self.tg:
            if rows_all is None:
                rows_all = self.tg.run(self.tg.dialogs(0), 90)
            self.pool_see(rows_all)
            since = self.cache.get('pool:src') or {}
            for d in rows_all:
                if d.get('kind') != 'bot' or tgbots.is_system_bot(d.get('username')):
                    continue
                key = self._bot_key(d.get('username') or d['id'])
                seen.add(key)
                state = self._bot_state(cfg, d.get('username'), d['id'])
                if not state:
                    state = 'on' if key in listed else ('auto' if d['id'] in auto else '')
                    if pool_on and d.get('archived') and state != 'on':
                        u = used.get(str(d['id']))
                        state = 'guard' if d.get('guard') else 'unsure' if u and u[1] == 2 else ('unused' if u and not u[1] and not d.get('out') else (
                            'rest' if self.pool_resting(stats.get(key)) else 'archive'))
                rows.append({'id': d['id'], 'username': d.get('username'), 'title': d['title'], 'state': state,
                             'inline': d.get('inline', False), 'stats': stats.get(key) or {}, 'since': (since.get(str(d['id'])) or [0])[0]})
        for key, v in cfg.items():
            if key not in seen and v.get('state') == 'on':
                seen.add(key)
                rows.append({'id': v.get('id'), 'username': v.get('username') or key, 'title': v.get('title') or key,
                             'state': 'on', 'inline': False, 'stats': stats.get(key) or {}})
        for key in listed - seen:
            rows.append({'id': None, 'username': key, 'title': key, 'state': 'on', 'inline': False,
                         'stats': stats.get(key) or {}})
        order = {'on': 0, 'archive': 1, 'auto': 1, 'off': 3}
        rows.sort(key=lambda r: (order.get(r['state'], 2), -(r['stats'].get('hits') or 0), r['title'].lower()))
        return rows

    def _bot_note(self, results):
        """Remembers how each bot did (asked / brought files) - good bots are asked first next time."""
        if not results:
            return
        from . import tgbots
        with self._bots_io:
            data = self._bots_load()
            for key, res in results:
                if tgbots.is_limit(res.get('error')) or (res.get('reused') and not res.get('files')):
                    continue                     # nothing was asked
                if res.get('error') and not res.get('answered') and not res.get('files') and re.search(r'connect|network|timeout|OSError', res['error'], re.I):
                    continue                     # the network, not the bot
                st = data['stats'].setdefault(key, {'asked': 0, 'hits': 0, 'files': 0, 'last': 0})
                st['asked'] = st.get('asked', 0) + 1
                if res.get('files'):
                    st['hits'] = st.get('hits', 0) + 1
                    st['files'] = st.get('files', 0) + len(res['files'])
                    if res.get('series'):
                        st['named'] = True       # it is named after a title and serves that title
                err = res.get('error') or ''
                st['silent'] = 0 if res.get('answered') or res.get('files') else (
                    3 if 'Blocked' in err else st.get('silent', 0) + int(err == 'no_answer'))
                st['last'] = int(time.time())
                st['got'] = len(res.get('files') or [])
                st['error'] = err
            self._bots_save(data)

    def bot_ask(self, bot, query, timeout=None):
        """One request typed by the user in "Ask a bot": the answer as listable rows + what the bot demanded."""
        from . import tgbots
        timeout = float(timeout or self.s.get('bot_timeout', 14)) + 4
        self.pace()
        res = self.tg.run(self.tg.bot_ask(tgbots.ref(bot), [query], timeout=timeout, clicks=8,
                                          autojoin=self.s.get('bot_autojoin', False)), timeout + 20)
        key = self._bot_key((res.get('bot') or {}).get('username') or bot)
        self._bot_note([(key, res)])
        files = []
        for c in res['files']:
            c['parsed'] = parse(c['file'], c['caption'], c.get('chat_title', ''))
            c['ext'] = c['parsed']['ext']
            c['score'] = 0
            files.append(c)
        if files and self.s.get('probe', True):
            job = Job()
            files = self.probe(files, job)
            res['checks'] = job.stats.get('checks')
        return {'files': [self._public(c) for c in files], 'join': res.get('join') or [], 'notes': res.get('notes') or [],
                'answered': res.get('answered'), 'error': res.get('error'), 'bot': res.get('bot'),
                'took': res.get('took'), 'checks': res.get('checks')}

    def bot_queries(self, t, queries):
        """How a person would type the request: the plain title (with the episode for a series); a second wording
        in the other script (Hebrew / Russian next to Latin) for bots that index translated names."""
        first = queries[0] if queries else t['title']
        base = matcher.clean_query(t['aliases'][0] if t.get('aliases') else t['title']) or t['title']
        if t['kind'] == 'episode':
            first = '%s S%02dE%02d' % (base, int(t['season']), int(t['episode']))
        else:
            first = base

        def script(text):
            if any(u'֐' <= ch <= u'׿' for ch in text):
                return 'he'
            if any(u'Ѐ' <= ch <= u'ӿ' for ch in text):
                return 'ru'
            return 'la'
        out = [first]
        for q in queries:
            if script(q) != script(first):
                out.append(q)
                break
        else:
            if t['kind'] == 'episode':
                out.append(base)
            elif t.get('year'):
                out.append('%s %s' % (base, t['year']))
        return out

    def _button_rank(self, t):
        """How well a button text of a bot fits the wanted title: 0..1, or None for "a different film / episode"."""
        def rank(text):
            text = (text or '').strip()
            if not text:
                return 0.0
            p = parse(text, '', '')
            if p.get('is_trailer') or p.get('is_archive'):
                return None
            if t['kind'] == 'episode':
                if p.get('episode') is not None:
                    if p.get('episode_end'):
                        if not (p['episode'] <= int(t['episode']) <= p['episode_end']):
                            return None
                    elif int(p['episode']) != int(t['episode']):
                        return None
                if p.get('season') is not None and int(p['season']) != int(t['season']):
                    return None
                if p.get('season_hint') is not None and int(p['season_hint']) != int(t['season']):
                    return None
            else:
                if p.get('episode') is not None and p.get('season') is not None:
                    return None
                if t.get('year') and p.get('year') and abs(int(t['year']) - int(p['year'])) > 1:
                    return None
            sc, _ = matcher.best_title_score(p.get('titles') or [text], t['aliases'])
            if matcher.contains_alias(text, t['aliases']):
                sc = max(sc, 0.9)
            if t['kind'] == 'episode' and p.get('episode') is not None and sc < 0.5 and not normalize(p.get('title') or ''):
                # "S02E05 720p" under a message that names the series: the episode fits, the title is implied
                sc = 0.55
            return sc
        return rank

    def _ask_bot(self, bot, queries, rank, job):
        self.pace()

        async def go():
            pool, why, asks = bot['why'] == 'archive', '', list(queries)
            if pool:
                from . import tgcover
                why = await self._pool_check(bot)
                k = tgcover.script_of(bot['title'])              # a Hebrew bot first in Hebrew ...
                asks.sort(key=lambda q: tgcover.script_of(q) != k)
            if why:
                res = {'files': [], 'join': [], 'error': why}
            else:
                res = await self.tg.bot_ask(bot['id'] if pool else bot['ref'], asks, timeout=float(self.s.get('bot_timeout', 14)),
                                            clicks=int(self.s.get('bot_clicks', 5)), rank=rank,
                                            autojoin=self.s.get('bot_autojoin', False) and not pool, **({'pool': True} if pool else {'auto': True}))
            res['series'] = bool(bot.get('series'))
            job.bots.append((bot, res))
            if bot.get('series'):
                # the bot of this very series answered this very request: its file needs no title in its name
                # (such bots send "video.mp4" without a caption). A name that says otherwise still rejects it.
                for c in res['files']:
                    c['trusted_id'] = True
            return res['files']
        return self.tg.submit(go())

    @staticmethod
    def _written(bots, job):
        """the bots of the first round that really got a message (not the ones a limit held back)"""
        from . import tgbots
        held = set(b['key'] for b, res in list(job.bots) if tgbots.is_limit(res.get('error')))
        return [b['key'] for b in bots if b['key'] not in held]

    def _bots_report(self, job):
        """Statistics + what the plugin shows about the bots of this search."""
        rows, joins = [], []
        for bot, res in list(job.bots):
            rows.append({'bot': bot['title'], 'files': len(res['files']), 'error': res.get('error'),
                         'took': res.get('took'), 'join': res.get('join') or []})
            for link in res.get('join') or []:
                if link not in joins:
                    joins.append(link)
        try:
            self._bot_note([(bot['key'], res) for bot, res in list(job.bots)])
        except Exception as exc:
            self.log('bots: statistics failed: %s' % exc)
        if rows:
            self.log('bots: %s' % ', '.join('%s=%d%s' % (r['bot'], r['files'], (' (%s)' % r['error']) if r['error'] else '')
                                             for r in rows))
        return rows, joins

    # ------------------------------------------------------------------ jobs
    JOIN_AGE = 120          # seconds a running search may be joined by a second request for the same thing

    def start(self, target):
        # 6.7.5 (D1): a hub that listed the early rows (partial=1) asks again for the tested list while the first
        # search is still testing - the same request joins the running job instead of searching a second time
        try:
            import json
            sig = json.dumps(target, sort_keys=True, default=str)
        except (TypeError, ValueError):
            sig = None
        if sig and not (target or {}).get('refresh'):
            for j in list(self.jobs.values()):
                if getattr(j, 'sig', None) == sig and not j.done and not j.cancel \
                        and time.time() - j.created < self.JOIN_AGE:
                    return j.id
        job = Job()
        job.sig = sig
        self.jobs[job.id] = job
        for k in [k for k, j in self.jobs.items() if time.time() - j.created > 3600]:
            self.jobs.pop(k, None)
        threading.Thread(target=self._run, args=(job, target), name='telescope-find', daemon=True).start()
        return job.id

    def _run(self, job, target):
        try:
            job.result = self.find(target, job)
        except Exception as exc:
            self.log('find failed: %r' % exc)
            job.error = '%s: %s' % (type(exc).__name__, exc)
        job.progress = 100
        job.done = True
        try:                            # V10 P5 (flag preresolve): the first row of the list, when it is a Real-Debrid one
            rows = job.result.get('sources') if isinstance(job.result, dict) else job.result
            top = rows[0] if rows else None
            if top and top.get('backend') == 'rd' and not job.cancel and getattr(self, 'rd', None):
                ep = (target or {}).get('type') == 'tv'
                from . import linkcore
                self.rd.prepare(top, linkcore.want_from(target, not ep))
        except Exception as exc:
            self.log('prepare failed: %s' % type(exc).__name__)

    # ------------------------------------------------------------------ target
    def build_target(self, req, job):
        kind = 'episode' if req.get('type') == 'tv' else 'movie'
        mkind = 'tv' if kind == 'episode' else 'movie'
        ident = req.get('tmdb') or ('imdb:%s' % req['imdb'] if req.get('imdb') else None)
        if req.get('imdb') and not getattr(self.meta, 'has_tmdb', True):
            ident = 'imdb:%s' % req['imdb']          # 3.3.5: without a TMDb key a TMDb number means nothing
        try:
            details = self.meta.details(mkind, ident) if ident else None
        except Exception as exc:                     # 3.3.5: a metadata outage must not end the search
            self.log('metadata failed: %s' % exc)
            details = None
        aliases = list(req.get('aliases') or [])
        title = req.get('title') or ''
        year = req.get('year')
        runtime = 0
        total_seasons = 1
        if details:
            aliases = details.get('aliases', []) + aliases
            title = title or details['title']
            year = year or details.get('year')
            runtime = details.get('runtime') or 0
            total_seasons = details.get('total_seasons') or 1
        if not aliases or (title and not details and title not in aliases):
            aliases = [title] + aliases if title else aliases      # 11.0.2: the title first when there is no TMDb
        if kind == 'episode' and req.get('episode_runtime'):
            runtime = req['episode_runtime']
        elif kind == 'episode' and details and details.get('tmdb') and req.get('episode') is not None:
            # 4.0.5: the length of this very episode (a double-length opener, a 20-minute special) instead of the
            # series' usual one - the link test compares the file's real length with it
            try:
                eps = self.meta.season(details['tmdb'], req.get('season') or 1) or []
                rt = next((e.get('runtime') for e in eps if e.get('episode') == int(req['episode'])), 0)
                if rt:
                    runtime = rt
            except Exception as exc:
                self.log('episode runtime: %s' % type(exc).__name__)
        imdb = req.get('imdb') or (details.get('imdb') if details else None)
        wd_fut = None
        if imdb and self.s.get('he_hints', True):
            extra = self.cache.get('wd_he:%s' % imdb)
            if extra is None:
                wd_fut = self._pool.submit(self._wikidata, imdb)
            else:
                aliases += extra
        ai_fut = None
        if self.ai and self.ai.enabled and self.s.get('ai_aliases', True):
            ck = 'ai_alias:%s:%s' % (mkind, ident or title)
            extra = self.cache.get(ck)
            if extra is None:
                # 3.3.5: the question is asked in the background while Telegram is already being searched (every
                # search used to stand still for up to 6 s here - and for all of them when the model did not answer)
                ai_fut = self._pool.submit(self._ai_aliases, ck, title,
                                           details.get('original_title') if details else title, year,
                                           'TV series' if kind == 'episode' else 'movie', list(aliases))
            else:
                aliases += extra
        seen, uniq = set(), []
        for a in aliases:
            n = normalize(a)
            if n and n not in seen and len(n) >= 2:
                seen.add(n)
                uniq.append(a)
        return {'kind': kind, 'title': title, 'aliases': uniq, 'year': year, 'runtime': runtime, 'imdb': imdb,
                'season': req.get('season'), 'episode': req.get('episode'), 'total_seasons': total_seasons,
                'ident': ident, '_ai': ai_fut, '_wd': wd_fut}

    def _wikidata(self, imdb):
        """Runs in the pool. Hebrew names of the title; kept 30 days (an empty answer 3 days, a failure not at all)."""
        from . import hints
        try:
            names = hints.wikidata_he(imdb)
        except Exception as exc:
            self.log('wikidata: %s' % type(exc).__name__)
            return []
        self.cache.set('wd_he:%s' % imdb, names, (30 if names else 3) * 86400)
        return names

    def _wizdom(self, t):
        """Runs in the pool. Release names with a Hebrew subtitle for the wanted film / episode (kept 12 hours)."""
        from . import hints
        ck = 'wiz:%s:%s:%s' % (t['imdb'], t.get('season'), t.get('episode'))
        got = self.cache.get(ck)
        if got is None:
            try:
                got = hints.wizdom_versions(t['imdb'], t.get('season'), t.get('episode') if t['kind'] == 'episode' else None)
            except Exception as exc:
                self.log('wizdom: %s' % type(exc).__name__)
                return []
            self.cache.set(ck, got, 12 * 3600)
        return got

    def _ai_aliases(self, ck, title, original, year, kind, known):
        """Runs in the pool. The answer is kept for 30 days even when the search that asked did not wait for it."""
        try:
            extra = self.ai.aliases(title, original, year, kind, known, timeout=8)
            self.cache.set(ck, extra, 30 * 86400)
            return extra
        except Exception as exc:
            self.log('AI aliases failed: %s' % exc)
            return []

    # ------------------------------------------------------------------ 3.3.5: the chats that hold the files
    def library_chats(self, n=6):
        """Chats that gave accepted files in earlier searches, best first."""
        try:
            data = self.cache.get('lib:chats') or {}
            rows = sorted(data.items(), key=lambda kv: -kv[1])
            return [int(k) for k, v in rows[:n] if v >= 1]
        except Exception:
            return []

    def _learn_chats(self, accepted):
        try:
            data = dict(self.cache.get('lib:chats') or {})
            data = {k: v * 0.97 for k, v in data.items()}
            seen = {}
            for c in accepted:
                if (c.get('backend') or 'tg') == 'tg' and c.get('chat_id') and c.get('chat_kind') in ('channel', 'group', 'bot'):
                    seen[str(c['chat_id'])] = seen.get(str(c['chat_id']), 0) + 1
            for k, v in seen.items():
                data[k] = data.get(k, 0) + min(v, 20)
            data = dict(sorted(data.items(), key=lambda kv: -kv[1])[:60])
            self.cache.set('lib:chats', data, 180 * 86400)
        except Exception as exc:
            self.log('library chats: %s' % exc)

    def deep_queries(self, t, queries):
        """What is asked INSIDE a chat: for an episode the wordings that name the episode, for a movie its names."""
        if t['kind'] == 'movie':
            return queries[:3]
        marked = [q for q in queries if re.search(r'S\d+E\d+|פרק \d+|\d+ серия|ע\d+ פ\d+|\b\d+x\d+\b', q)]
        return (marked or queries)[:4]

    def _deep(self, raw, t, queries, searched, job, is_good):
        """Telegram's search over all chats returns the newest hits only: a chat that holds 200 files of a series
        gives 3 of them. The chats that showed files for this very title (and the ones that proved themselves in
        earlier searches) are therefore searched once more from the inside, where the search is complete."""
        hits = {}
        for c in raw:
            if (c.get('backend') or 'tg') != 'tg' or not c.get('chat_id') or c.get('chat_kind') not in ('channel', 'group', 'bot'):
                continue
            hits[c['chat_id']] = hits.get(c['chat_id'], 0) + 1
        ranked = [k for k, _ in sorted(hits.items(), key=lambda kv: -kv[1])]
        for k in self.library_chats():
            if k not in ranked:
                ranked.append(k)
        chats = [k for k in ranked if k not in searched][:int(self.s.get('deep_chats', 6))]
        dq = self.deep_queries(t, queries)
        if not chats or not dq:
            return []
        limit = int(self.s.get('search_limit', 100))
        futs = [self.tg.submit(self.tg.search_in(chat, q, limit)) for chat in chats for q in dq]
        t0 = time.time()
        deadline = t0 + float(self.s.get('deep_timeout', 5))
        out, pending, n = [], set(futs), 0
        while pending and time.time() < deadline and not job.cancel:
            done, pending = fut_wait(pending, timeout=0.25)
            for f in done:
                n += 1
                try:
                    out.extend(f.result())
                except Exception as exc:
                    self.log('deep search failed: %s' % exc)
            job.update(50, 'telegram_search')
        for f in pending:
            f.cancel()
        self.log('deep search: %d chats x %d queries, %d/%d answered, %d files in %.1fs' % (
            len(chats), len(dq), n, len(futs), len(out), time.time() - t0))
        job.deep = {'chats': len(chats), 'files': len(out), 'seconds': round(time.time() - t0, 1)}
        return out

    def plan_queries(self, t):
        names = []
        for a in t['aliases']:
            q = matcher.clean_query(a)
            if q and normalize(q) not in [normalize(x) for x in names]:
                names.append(q)
        names = names[:int(self.s.get('max_aliases', 4))]
        queries = []
        if t['kind'] == 'movie':
            queries = list(names)
            if t.get('year'):                    # 6.7.1: "<name> <year>" after the plain names (remakes)
                queries += ['%s %s' % (n, t['year']) for n in names[:2]]
        else:
            s, e = int(t['season']), int(t['episode'])
            later = []
            for n in names:
                queries.append(n)
                heb = any(u'֐' <= ch <= u'׿' for ch in n)
                cyr = any(u'Ѐ' <= ch <= u'ӿ' for ch in n)
                if heb:
                    queries.append(u'%s פרק %d' % (n, e))              # <name> פרק e
                    # 3.3.5: the other ways Hebrew uploads name an episode - the Latin marker after the Hebrew
                    # name, and the short "ע1 פ3". (Telegram matches whole words by their beginning, so "פרק 3"
                    # never finds a file that says "פ3" or "S01E03".)
                    later.append(u'%s S%02dE%02d' % (n, s, e))
                    later.append(u'%s ע%d פ%d' % (n, s, e))
                    later.append(u'%s עונה %d פרק %d' % (n, s, e))     # 6.7.1: the long Hebrew form
                elif cyr:
                    queries.append(u'%s %d серия' % (n, e))  # <name> e серия
                    later.append(u'%s S%02dE%02d' % (n, s, e))
                else:
                    queries.append('%s S%02dE%02d' % (n, s, e))
                    later.append('%s %dx%02d' % (n, s, e))
            queries += later
        out, seen = [], set()
        for q in queries:
            k = q.lower()
            if k not in seen:
                seen.add(k)
                out.append(q)
        return out[:max(int(self.s.get('max_queries', 6)), 8 if t['kind'] != 'movie' else 0)]

    def tg_queries(self, t):
        """11.0.2: the Telegram queries of one title = web/tgsearch.js mergeQueries(planQueries, extraForms, 16): the
        plan above over up to 8 names, then the forms uploads also use - Hebrew "עונה N פרק M" / "עונה N", Russian
        "сезон N серия M" / "N сезон", NxMM, "Season N Episode M", the season pack "Sxx" - and a film's name + year."""
        from . import tglinks
        s = dict(self.s)
        s['max_aliases'] = max(int(s.get('max_aliases', 6)), tglinks.MAX_NAMES)
        s['max_queries'] = max(int(s.get('max_queries', 6)), tglinks.MAX_QUERIES)
        import copy
        f = copy.copy(self)
        f.s = s
        planned = f.plan_queries(t)
        return tglinks.merge_queries(planned, tglinks.extra_forms(t, t['aliases']), s['max_queries'])

    # ------------------------------------------------------------------ every source is asked (tgcover.py)
    drives = None                # V10 DRIVES: drivenet.Drives, set by the service

    def _drive_watch(self, key, rows, ttl):
        """the drive rows of a list are checked in the background, one by one; the kept list `key` gets the answer:
        tested, with the real size, or last with the reason"""
        rows = [r for r in rows or [] if r.get('backend') == 'drive' and r.get('probe') != 'ok' and not r.get('probe_err')]
        if not rows or self.drives is None:
            return
        gen = self._cov['drive'] = self._cov.get('drive', 0) + 1

        def put(r):
            lst = self.cache.get(key)
            if isinstance(lst, list):
                new = [dict(x, **dict((k, r[k]) for k in ('probe', 'probe_err', 'size', 'notgood') if k in r)) if x.get('url') == r['url'] else x for x in lst]
                self.cache.set(key, [x for x in new if not x.get('probe_err')] + [x for x in new if x.get('probe_err')], ttl)

        def done(r, info, err):
            if info:
                r['probe'], r['size'] = 'ok', info.get('size') or r.get('size') or 0
            else:
                r['probe_err'], r['notgood'] = 'drive_' + err, list(r.get('notgood') or []) + ['failed']
            put(r)

        def busy():
            recent = getattr(self.tg, '_recent', None)
            return bool(recent) and time.time() - recent[-1][0] < 4

        def run():
            try:
                self.drives.watch(rows, done, gap=float(self.s.get('drive_gap', 1.2)), hold=busy,
                                  stop=lambda: self._cov.get('drive') != gen or not self.tg_loop_on())
            except Exception as exc:
                self.log('drive check: %s' % type(exc).__name__)
        threading.Thread(target=run, name='telescope-drives', daemon=True).start()

    def tg_loop_on(self):
        loop = getattr(self.tg, 'loop', None)
        return loop is None or loop.is_running()

    def cover_stop(self):
        c = self._cov.get('now')
        if c is not None:
            c.stop = c.stop or 'closed'

    def cover_status(self):
        c = self._cov.get('now')
        return c.status() if c is not None else None

    def _cover(self, key, names, full, fits, target, result, job, raw=(), pool=None, written=(), ask=None, fresh=False,
               ttl=1800):
        """Starts (or goes on with) the background sweep over every source of the account for this search. What it
        finds is tested and added to the kept list `key`. fits(c) -> True and c['score'] set. Never raises."""
        self._drive_watch(key, result, ttl)
        try:
            read = self.s.get('cover_search', True)
            if not self.s.get('bot_request', True):
                pool = ask = None
            if not (read or ask) or not hasattr(self.tg, 'search_in') or not getattr(self.tg, 'me', None):
                return
            from . import tgcover
            self.pace()                          # the kept one, before the sweep makes one without a memory
            hits = {}
            for c in list(raw) or result or []:
                if (c.get('backend') or 'tg') == 'tg' and c.get('chat_id'):
                    hits[c['chat_id']] = hits.get(c['chat_id'], 0) + 1
            rows = list(result or [])

            def add(cands):
                new = self._cover_rows(cands, rows, fits, target)
                if new:
                    from . import recommend
                    rows.extend(new)
                    secs = ((target or {}).get('runtime') or 0) * 60
                    self.cache.set(key, self._merged(recommend.rank(list(rows), getattr(self, '_link_rate', 0), secs), secs), ttl)
                    if any(r.get('backend') == 'drive' for r in new):
                        self._drive_watch(key, rows, ttl)
                return len(new)
            found = {}

            def record(k, n, err):
                found[k] = (n, err)
                if len(found) >= 50:
                    save_found()

            def save_found():
                part = dict(found)
                found.clear()
                if part:
                    self.pool_record(part)

            def bots_of(rows_all):
                save_found()
                return pool(self.pool_see(rows_all)) if pool else self.pool_see(rows_all)[:0]
            with self._cov['lock']:
                old = self._cov['now']
                if old is not None:
                    if old.key == key and not fresh and old.state in ('run', 'wait') and not old.stop:
                        if ask:
                            old.ask_bot = ask
                            old.written.update(written)
                        old.pool = bots_of if ask else old.pool
                        old.rescan = True        # what was archived or joined since the sweep began is taken in now
                        job.stats = dict(job.stats or {}, cover=old.status())
                        return
                    old.stop = old.stop or 'newer_search'
                c = tgcover.Cover(self.tg, self.cache, key, names, full=full, hits=hits, good=self.library_chats(60),
                                  pins=self._pinned(), pool=bots_of, written=written, add=add, ask_bot=ask,
                                  gap=self.s.get('cover_gap'), shared=self._cov, fresh=fresh, log=self.log,
                                  off=lambda d: self.is_off(d.get('username'), d['id']), record=record, read=read,
                                  bot_gap=self.s.get('cover_bot_gap'))
                c.ended = save_found
                if self.s.get('tg_forms'):
                    c.forms = self._forms_run(key, names, fits, target)
                self._cov['now'] = c
            if old is not None and old.key == key:
                c.total, c.asked, c.skip = old.total, set(old.asked), dict(old.skip)      # shown until the list is read
                if fresh or time.time() - old.at >= tgcover.KEEP:
                    c.total, c.asked, c.skip = 0, set(), {}
                else:
                    c.at = old.at
            job.stats = dict(job.stats or {}, cover=c.status())
            c.start()
        except Exception as exc:
            self.log('coverage: %r' % exc)

    LEADS = 12               # messages followed for one search

    def _forms_run(self, key, names, fits, target):
        """V10 FORMS: posts the search met whose file is behind a link, a comment, an archive ... and that name the title
        are followed one at a time, reading only, where the account has access. No channel is joined; a bot is written
        to only when it is a film bot this account opened before (tgforms.Forms.bot_ok)."""
        from . import tgforms
        done, walks = set(), [0]
        want = None if not target else {'season': target['season'], 'episode': target['episode']} if target['kind'] == 'episode' else {'movie': True}

        def good(f):
            c = {'chat_id': f['chat'], 'msg_id': f['id'], 'file': f['name'], 'size': f['size'], 'mime': f['mime'], 'chat_title': '', 'is_video_attr': True,
                 'caption': '\n'.join(x for x in (f.get('title'), f.get('caption')) if x),
                 'duration': sum(x['dur'] for x in f['sequence']) if f.get('sequence') else 0 if f.get('segs') else f['m']['file'].get('dur') or 0}
            c['parsed'] = parse(c['file'], c['caption'], '')
            c['ext'] = c['parsed']['ext']
            return fits(c)

        def names_it(text):
            return matcher.contains_alias(text, names) or matcher.best_title_score([text], names)[0] >= 0.9

        def run(cov, until=0):
            todo = []
            for k, raw in list(self.tg.leads.items()):
                if k in done or self.is_off(None, k[0]):
                    continue
                m = tgforms.from_tg(raw)
                text = [re.sub('[._]+', ' ', (m['file'] or {}).get('name') or '')] + m['text'].split('\n') + [b['t'] for b in m['btns']]
                if not any(x.strip() and names_it(x) for x in text):
                    continue
                cs = [c for c in tgforms.classify(m) if c['kind'] != 'next' or m['photo']]
                if cs:
                    todo.append((cs[0]['cost'], k, m))
            for _cost, k, m in sorted(todo, key=lambda x: x[0]):
                if len(done) >= self.LEADS or (until and time.time() > until) or not cov._ready():
                    return
                done.add(k)
                io = tgforms.Forms(self.tg)
                try:
                    r = self.tg.run(tgforms.extract(m, io, {
                        'fits': good, 'want': want, 'steps': 6, 'bots': 'known' if self.s.get('bot_request', True) and walks[0] < 4 else 'off',
                        'rank': self._button_rank(target) if target else lambda t: 0.9 if names_it(t) else 0}), 45)
                except Exception as exc:         # (one post that takes too long does not stop the others)
                    self.log('forms: %r' % exc)
                    continue
                walks[0] += r.get('walks', 0)
                cov._mem.extend(c for c in (io.cand(f) for f in r['files'] if f['ok']) if c)
                cov._flush()
                if r['why'] == 'flood':
                    cov._flood(r.get('seconds') or 30)
                time.sleep(cov.gap)
        return run

    def _split(self, cands, target):
        """V10 FORMS: the halves of a film are one row, played in order"""
        if not self.s.get('tg_forms') or not target:
            return cands
        from . import tgforms
        return tgforms.merge_parts(cands, target.get('runtime'), target['kind'] == 'movie')

    def _cover_rows(self, cands, have, fits, target):
        """files of the sweep -> new public rows: matched, filtered and link-tested like the rows of the search"""
        from . import hints
        known = set((r.get('chat_id'), r.get('msg_id')) for r in have)
        same = set((r.get('file'), r.get('size')) for r in have)
        out = []
        for c in self._split(cands, target):
            if (c['chat_id'], c['msg_id']) in known or (c['size'] and (c['file'], c['size']) in same) or self.is_off(c.get('chat_username'), c['chat_id'] or c.get('from_chat')):
                continue
            known.add((c['chat_id'], c['msg_id']))
            c['parsed'] = parse(c['file'], c['caption'], c.get('chat_title', ''))
            c['ext'] = c['parsed']['ext']
            if fits(c) and not (target and self.s.get('only_good', True) and quality_reasons(c, target, False)):
                out.append(c)
        if not out:
            return []
        out = hints.merge_same_files(sorted(out, key=lambda c: -c['score']))[0]
        out = self.device_fit(self.playable(out, ((target or {}).get('runtime') or 0) * 60)[0])[0]
        out = sorted(out, key=lambda c: -c['score'])[:12]
        if self.s.get('probe', True):
            out = self.probe(out, Job(), target)
        return [self._public(c) for c in out]

    def _lang_score(self, c):
        pref = self.s.get('lang_pref', 'any')
        langs = set(c['parsed']['langs'])
        ai = c.get('ai') or {}
        if ai.get('audio') == 'he':
            langs.add('he_dub')
        if ai.get('subs') == 'he':
            langs.add('he_sub')
        if ai.get('audio') == 'ru':
            langs.add('ru_audio')
        c['langs'] = sorted(langs)
        c['score'] += matcher.language_bonus(langs, pref)
        c['audio_bonus'] = parser.audio_bonus(parser.audio_of(c)[0])      # English / Hebrew / Russian sound first
        c['score'] += c['audio_bonus']
        if self.s.get('hide_cam', True) and c['parsed'].get('source') == 'cam':
            c['score'] = -1

    def _cover_find(self, t, key, job, result, raw=(), fresh=False, written=()):
        """the sweep of a title search"""
        strict, min_q = self.s.get('strict', True), int(self.s.get('min_quality', 0))
        chiko = self.chiko_chats(background=True) if self.s.get('chiko', True) else {}

        def fits(c):
            drives.fit(c, t)
            verdict, c['score'], c['why'] = matcher.evaluate(c, t, strict=strict)
            c['verdict'] = verdict
            if verdict != 'accept' and not (c.get('trusted_id') and not self._conflicts(c['parsed'], t, c)):
                return False
            c['chiko'] = self.is_chiko(c, chiko)
            if c['chiko']:
                c['score'] += float(self.s.get('chiko_boost', 15))
            self._lang_score(c)
            q = c['parsed']['quality'] or 0
            return c['score'] >= 0 and not (min_q and q and q < min_q)
        if t['kind'] == 'movie':
            full = (lambda q: '%s %s' % (q, t['year'])) if t.get('year') else None
        else:
            def full(q):
                return '%s S%02dE%02d' % (q, int(t['season']), int(t['episode']))
        queries = self.tg_queries(t)

        def words(b):
            return self._bot_words(b, t, self.bot_queries(t, queries))
        self._cover(key, [matcher.clean_query(a) for a in t['aliases']], full, fits, t, result, job, raw=raw,
                    pool=self._pool_of(t), written=written, ask=self._asker(words, self._button_rank(t)), fresh=fresh)

    @staticmethod
    def _bot_words(b, t, words):
        if b.get('series') and t['kind'] == 'episode':
            # a one-series bot does not read titles: its menu speaks of seasons and episodes
            return [u'\u05e2\u05d5\u05e0\u05d4 %d \u05e4\u05e8\u05e7 %d' % (int(t['season']), int(t['episode']))] + words[:1]
        return words

    def _pool_of(self, target):
        """the archived bots of a fresh chat list -> the bots the sweep writes to, best first"""
        def get(pool):
            stats = self._bots_load()['stats']
            best = [b for b in self.content_bots(limit=10 ** 6, target=target, pool=pool) if b['why'] != 'auto']
            # a search often reaches only a few bots: every second one is the one that waited longest (a new one first)
            wait = sorted(best, key=lambda b: (stats.get(b['key']) or {}).get('last', 0))
            return list(dict((b['key'], b) for pair in zip(best, wait) for b in pair).values())
        return get

    def _asker(self, words, rank):
        def ask(b):
            j = Job()
            wait = float(self.s.get('bot_timeout', 14)) + 20
            try:
                self._ask_bot(b, words(b), rank, j).result(wait)
            except Exception as exc:
                self.log('bot %s: %r' % (b['title'], exc))
            self._bots_report(j)
            return j.bots[0][1] if j.bots else {'error': 'no_answer', 'files': []}
        return ask

    def _not_off(self, rows):
        """without the files of chats the viewer switched off"""
        return [c for c in rows if not (c.get('chat_id') or c.get('from_chat')) or not self.is_off(c.get('chat_username'), c.get('chat_id') or c['from_chat'])]

    # ------------------------------------------------------------------ main
    def _mysrc(self, t):
        """11.0.2: My sources rows for the target (nova mysources.title_links); skips go to the log"""
        from . import idresolve
        rows, skipped = idresolve.mysrc_find(t, log=self.log)
        self._mysrc_skipped = skipped
        return rows

    def find(self, req, job):
        if req.get('opts'):                      # per-request overrides (embedded / fast searches)
            import copy
            clone = copy.copy(self)
            clone.s = dict(self.s, **req['opts'])
            clone._reduced = True
            req = dict(req)
            req.pop('opts')
            return clone.find(req, job)
        if req.get('all') and self.s.get('only_good', True):
            # 6.7.3: "show hidden (N)" - the same full search with the "only good links" filter off (not a reduced
            # search: it learns and pages like any other; it has its own cache key below)
            import copy
            clone = copy.copy(self)
            clone.s = dict(self.s, only_good=False)
            return clone.find(req, job)
        if req.get('type') == 'free':            # 3.3.3: free-text file search runs as a job too (progress, link tests)
            return self.find_free(req, job)
        logged_in = bool(self.tg and getattr(self.tg, 'me', None))
        if self.tg is not None:
            self.tg.leads_on = bool(self.s.get('tg_forms'))
        rd_on = bool(self.rd and self.rd.enabled)
        # 3.3.5: the key says which sources were available - a list made while Telegram was not connected (Real-
        # Debrid only) used to be served for half an hour after the login
        cache_key = 'src:%s:%s:%s:%s:%s' % (req.get('type'), req.get('tmdb') or req.get('imdb') or req.get('title'),
                                             req.get('season'), req.get('episode'),
                                             ('t' if logged_in else '') + ('r' if rd_on else '') + ('f' if self.s.get('tg_forms') else ''))
        # 3.3: a reduced ("fast" hub) search stores its shorter list under its own key - it used to replace the
        # full result for 30 minutes. It may still read a full result that is already there.
        # 5.0: a list made on a good line is not served on a weak one (and the other way round). No measurement
        # here - only what is already known, or a new one when the hub saw the player starve (slowwatch.py)
        slow = self.link_hint()
        if slow:
            cache_key += ':slow%d' % max(1, slow // 250000)
        if not self.s.get('only_good', True):
            cache_key += ':all'          # 6.7.3: the unfiltered list never answers for the filtered one (or back)
        store_key = cache_key + ':fast' if self._reduced else cache_key
        if not req.get('refresh'):
            used = cache_key
            hit = self.cache.get(cache_key)
            if not hit and self._reduced:
                used, hit = store_key, self.cache.get(store_key)
            if hit:
                # 6.7.3: the "show hidden (N)" row needs the counts with a cached list too
                hid = self.cache.get(used + ':hidden')
                if isinstance(hid, dict):
                    job.stats = dict(job.stats or {}, **hid)
                tgt = self.cache.get(used + ':target')
                if tgt and logged_in:            # goes on where the sweep stopped; sources joined since are asked
                    self._cover_find(tgt, used, job, hit)
                job.update(100, 'cached')
                return self._not_off(hit)
        job.update(3, 'metadata')
        t = self.build_target(req, job)
        rd_on = bool(self.rd and self.rd.enabled)
        t['tmdb'] = str(req['tmdb']) if str(req.get('tmdb') or '').isdigit() else None
        if not t.get('imdb') and (rd_on or (self.servers and self.servers.enabled)) and self.s.get('id_resolve', True):
            # 11.0.2: Torrentio / Stremio add-ons need an id - TMDb external_ids, Cinemeta, the open catalogue
            from . import idresolve
            t['imdb'] = idresolve.resolve(t['kind'], t.get('title'), t.get('year'), t.get('aliases'), t['tmdb'],
                                          self.meta, self.cache, log=self.log) or None
        queries = self.tg_queries(t)
        self.log('queries: %s' % queries)
        chats = self._pinned()
        chiko = self.chiko_chats(background=True) if self.s.get('chiko', True) else {'tg': [], 'telemedia': []}
        # 3.3.5: pinned chats, then the chats that proved themselves in earlier searches, then the "chiko" ones
        tg_chats = chats + [c for c in self.library_chats() if c not in chats]
        tg_chats += [c['id'] for c in chiko['tg'] if c['id'] not in tg_chats]
        tm_chats = [c['id'] for c in chiko['telemedia']]
        # 3.3.3: the chats of the content bots are searched by name as well - what a bot sent last week is there
        # (the others are asked by the background sweep, one by one)
        bots = self._first_round(self.content_bots(limit=10 ** 6, target=t)) if logged_in else []
        tg_chats += [b['ref'] for b in bots if b['ref'] not in tg_chats]

        job.update(15, 'telegram_search')
        raw = []
        limit = int(self.s.get('search_limit', 100))
        futs = []
        if self.tg and not self.bridge_ok() and not (self.servers and self.servers.enabled and (t.get('imdb') or t.get('tmdb'))) \
                and not rd_on and self._tg_authorized() is False:
            # 3.3: every query of a logged-out client fails quietly and the user was told to "join channels"
            raise RuntimeError('not_authorized')
        from . import tglinks
        budget = tglinks.Budget(float(self.s.get('tg_budget', tglinks.BUDGET)))    # 11.0.2: one 45 s budget
        if self.tg:
            futs += [self.tg.submit(self.tg.search(q, limit=limit, chats=tg_chats[:16] if i < 3 else None, budget=budget))
                     for i, q in enumerate(queries)]
        if self.bridge_ok():
            futs += [self._pool.submit(self.bridge.search, q, limit, tm_chats[:12] if i < 3 else None)
                     for i, q in enumerate(queries)]
        if self.servers and self.servers.enabled and (t.get('imdb') or t.get('tmdb')):
            futs.append(self._pool.submit(self.servers.streams, t['kind'], t.get('imdb'), t.get('season'), t.get('episode'),
                                          tmdb=t.get('tmdb')))
        if rd_on:                     # 3.3.4: Real-Debrid - cached torrents by IMDb id + the account's own cloud
            if t.get('imdb'):
                futs.append(self._pool.submit(self.rd.streams, t['kind'], t['imdb'], t.get('season'), t.get('episode')))
            if self.s.get('rd_cloud', True):
                futs.append(self._pool.submit(self.rd.cloud))
        if not futs:
            raise RuntimeError('no_backend')
        if self.s.get('mysrc_links', True):      # 11.0.2: My sources (plugin.video.nova) in the same list
            futs.append(self._pool.submit(self._mysrc, t))
        # 3.3.5: the AI's extra names arrive while the first queries are already running; they are waited for at
        # most 3 s (never when they are cached), and searched as soon as they are there
        ai_fut, wd_fut = t.pop('_ai', None), t.pop('_wd', None)
        # 4.0.5: which releases have a Hebrew subtitle (asked now, used when the list is ranked)
        wiz_fut = self._pool.submit(self._wizdom, t) if t.get('imdb') and self.s.get('he_hints', True) else None
        if ai_fut is not None or wd_fut is not None:
            job.update(15, 'ai_aliases')
            extra = []
            wait = float(self.s.get('ai_alias_wait', 3))
            try:
                if wd_fut is not None:               # Wikidata answers in well under a second
                    extra += wd_fut.result(timeout=min(wait, 2.0))
            except Exception:
                pass
            try:
                if ai_fut is not None:
                    extra += ai_fut.result(timeout=wait)
            except Exception:
                pass
            known = set(normalize(a) for a in t['aliases'])
            new = [a for a in extra if normalize(a) and normalize(a) not in known]
            if new:
                t['aliases'] += new
                more = [q for q in self.tg_queries(t) if q not in queries]
                if self.tg:
                    futs += [self.tg.submit(self.tg.search(q, limit=limit, budget=budget)) for q in more]
                if self.bridge_ok():
                    futs += [self._pool.submit(self.bridge.search, q, limit, None) for q in more]
                queries += more
            job.update(15, 'telegram_search')
        # 3.3.3: bots that hand out files on request are asked while the searches run
        bot_futs = set()
        if bots and self.s.get('bot_request', True):
            bq = self.bot_queries(t, queries)
            rank = self._button_rank(t)
            for b in bots:
                own = self._bot_words(b, t, bq)
                bot_futs.add(self._ask_bot(b, own, rank, job))
            futs += list(bot_futs)
            self.log('bots asked: %s -> %s' % ([b['title'] for b in bots], bq))
        strict = self.s.get('strict', True)

        def is_good(c):
            c['parsed'] = parse(c['file'], c['caption'], c.get('chat_title', ''))
            c['ext'] = c['parsed']['ext']
            return matcher.evaluate(c, t, strict=strict)[0] == 'accept'
        raw, done_n, total, took = self._collect(futs, bot_futs, job, is_good)
        self.log('search: %d/%d queries, %d files in %.1fs' % (done_n, total, len(raw), took))
        if budget.skipped:                       # 11.0.2: nothing is dropped silently - the reasons are shown
            self.log('telegram %s: %s' % (budget.text(), sorted(budget.skipped.items())[:20]))
            job.stats = dict(job.stats or {}, tg_skipped=budget.counts(), tg_skipped_text=budget.text())
        if self.tg and logged_in and not job.cancel:
            try:
                raw += self._older(raw, queries, job, is_good)      # 4.3: the pages behind the newest hits
            except Exception as exc:
                self.log('search paging: %r' % exc)
        if self.tg and logged_in and not job.cancel and self.s.get('deep_search', True):
            try:
                raw += self._deep(raw, t, queries, set(tg_chats[:8]), job, is_good)
            except Exception as exc:
                self.log('deep search: %r' % exc)
        bot_rows, bot_join = self._bots_report(job)
        raw = self._not_off(raw)
        if job.cancel:
            return []

        # ---- de-duplicate
        job.update(52, 'matching')
        by_doc, cands, seen_msg = {}, [], set()
        for c in raw:
            mk = (c['chat_id'], c['msg_id'])
            if c.get('url') and not c.get('chat_id'):
                # 3.3: server results have no chat (chat 0, message = position in that server's list): the same
                # position on a second server is another file
                mk = (c.get('backend'), c['url'])
            elif c.get('link_of') is not None:      # 11.0.2: a link in a message is a row of its own
                mk = (c['chat_id'], c['msg_id'], 'link', c['link_of'])
            if mk in seen_msg:
                continue
            seen_msg.add(mk)
            key = c.get('doc_id') or mk
            if key in by_doc:
                by_doc[key].setdefault('mirrors', []).append([c['chat_id'], c['msg_id']])
                continue
            by_doc[key] = c
            cands.append(c)
        # 4.0.9: the same file uploaded separately to several channels (another document id each time, the same
        # name and size to the byte) is one row; the other copies are kept as its mirrors
        from . import hints
        cands, folded = hints.merge_same_files(cands)
        if folded:
            self.log('%d repeated upload(s) of the same file folded into their first copy' % folded)

        cands = self._split(cands, t)
        accepted, maybe = [], []
        for c in cands:
            c['parsed'] = parse(c['file'], c['caption'], c.get('chat_title', ''))
            c['ext'] = c['parsed']['ext']
            drives.fit(c, t)
            verdict, score, why = matcher.evaluate(c, t, strict=strict)
            if c.get('trusted_id') and verdict != 'accept' and not self._conflicts(c['parsed'], t, c):
                verdict, score, why = 'accept', max(score, 45.0), why + ['matched by IMDb id on server']
            if c.get('backend') == 'rd' and not (c.get('rd') or {}).get('torrent') and verdict != 'accept' \
                    and not self._conflicts(c['parsed'], t, c):
                # 3.3.4: lighter rules for Real-Debrid - the index answered for this IMDb id (and episode)
                verdict, score, why = 'accept', max(score, 45.0), why + ['Real-Debrid index, IMDb id']
            c['chiko'] = self.is_chiko(c, chiko)
            if c['chiko'] and verdict != 'reject':
                score += float(self.s.get('chiko_boost', 15))
            c['score'], c['why'], c['verdict'] = score, why, verdict
            if verdict == 'accept':
                accepted.append(c)
            elif verdict == 'maybe':
                maybe.append(c)
        self.log('candidates: %d raw, %d unique, %d accepted, %d maybe' % (len(raw), len(cands), len(accepted), len(maybe)))
        job.stats = {'raw': len(raw), 'unique': len(cands), 'accepted': len(accepted), 'maybe': len(maybe),
                     'queries': len(queries), 'bots': bot_rows, 'bot_join': bot_join,
                     'deep': getattr(job, 'deep', None), 'paging': getattr(job, 'paging', None)}

        # ---- AI verification
        use_ai = self.ai and self.ai.enabled and self.s.get('ai_verify', True)
        if use_ai and not self.ai.healthy():
            use_ai = False            # 3.3.5: no model answers right now - the search does not wait for one
        if use_ai and (maybe or (accepted and self.s.get('ai_verify_all', False))):
            job.update(60, 'ai_verify')
            pool = sorted(maybe, key=lambda c: -c['score'])[:40]
            if self.s.get('ai_verify_all', False):
                pool += sorted(accepted, key=lambda c: -c['score'])[:30]
            try:
                verdicts = self.ai.verify(t, [self._ai_row(i, c) for i, c in enumerate(pool)], timeout=6)
                for i, c in enumerate(pool):
                    v = verdicts.get(str(i))
                    if not v:
                        continue
                    c['ai'] = v
                    if v['match'] and v['confidence'] >= 0.6:
                        c['score'] += 8 * v['confidence']
                        if c in maybe:
                            maybe.remove(c)
                            accepted.append(c)
                            c['verdict'] = 'accept'
                    elif not v['match'] and v['confidence'] >= 0.7 and c in accepted:
                        accepted.remove(c)
                        c['verdict'] = 'reject'
            except Exception as exc:
                self.log('AI verify failed: %s' % exc)
        if not strict:
            accepted += [c for c in maybe if c['score'] >= 35]
        elif not accepted and maybe:
            # 3.1: nothing passed the strict rules - list the close matches (right episode / year, title a little
            # different), marked as unverified, the way Telemedia lists every link it finds
            for c in maybe:
                c['loose'] = True
            accepted = sorted([c for c in maybe if c['score'] >= 30], key=lambda c: -c['score'])[:15]

        # ---- language preference
        for c in accepted:
            self._lang_score(c)
        accepted = [c for c in accepted if c['score'] >= 0]
        min_q = int(self.s.get('min_quality', 0))
        if min_q:
            accepted = [c for c in accepted if (c['parsed']['quality'] or 0) >= min_q or not c['parsed']['quality']]
        accepted = self.only_good(accepted, t, job)
        if wiz_fut is not None and accepted:
            try:
                self._mark_synced(accepted, wiz_fut.result(timeout=1.5))
            except Exception:
                pass                              # not there in time: asked again (from the cache) next search
        accepted.sort(key=lambda c: -c['score'])
        if not self._reduced:
            self._learn_chats(accepted)
        # 4.0.2: a file whose data rate is above what its source can deliver cannot play without stalls - it is not
        # listed at all (before the link test by the title's runtime, after it by the file's real length)
        accepted, heavy = self.playable(accepted, (t.get('runtime') or 0) * 60)
        # 4.3: what this device cannot show (Dolby Vision without an HDR10 layer on a screen without Dolby Vision)
        # is not listed - by the name before the link test, by the file's own header after it
        accepted, unfit = self.device_fit(accepted)
        accepted.sort(key=lambda c: -c['score'])

        # ---- probe
        if self.s.get('probe', True) and accepted:
            # 6.7.1: the matched rows are published before the test - the list can be shown now
            try:
                job.partial = self._merged(self.partial_rows(accepted), (t.get('runtime') or 0) * 60)
            except Exception as exc:
                self.log('partial list: %r' % exc)
            job.update(70, 'probe')
            accepted = self.probe(accepted, job, t)
        accepted, heavy2 = self.playable(accepted, (t.get('runtime') or 0) * 60)
        accepted, unfit2 = self.device_fit(accepted)
        if heavy or heavy2:
            job.stats = dict(job.stats or {}, too_heavy=heavy + heavy2)
            self.log('%d source(s) kept with a heavy badge: data rate above what the source can deliver' % max(heavy, heavy2))
        if unfit or unfit2:
            job.stats = dict(job.stats or {}, device_hidden=unfit + unfit2)
            self.log('%d source(s) left out: this device cannot show them' % (unfit + unfit2))
        accepted, crossed = self.union_dedup(accepted)    # 4.2.7: one row per release across sources
        if crossed:
            self.log('%d copy(ies) of the same release in another source folded' % crossed)
        result = [self._public(c) for c in self.order_groups(accepted)]
        # 5.0: one number per link (recommend.py) - right file, tested, smooth on this connection now, Hebrew,
        # picture - and the list in that order: the first link is the one most worth pressing
        try:
            from . import recommend
            secs = (t.get('runtime') or 0) * 60
            result = self._merged(recommend.rank(result, getattr(self, '_link_rate', 0), secs), secs)
        except Exception as exc:
            self.log('recommendation: %s' % exc)
        if result and not job.cancel:       # 6.7.5: a cancelled search has a half-tested list - never cached
            self.cache.set(store_key, result, 1800)
            st = job.stats or {}
            self.cache.set(store_key + ':hidden', {'hidden': st.get('hidden') or {}, 'hidden_n': st.get('hidden_n') or 0}, 1800)
        if logged_in and not job.cancel:
            try:
                self.cache.set(store_key + ':target', t, 3600)
            except Exception as exc:
                self.log('coverage: %r' % exc)
            self._cover_find(t, store_key, job, result, raw=raw, fresh=bool(req.get('refresh')),
                             written=self._written(bots, job))
        job.update(100, 'done')
        return result

    def rate_caps(self):
        """bytes per second a file may need: (Telegram, everything else); 0 = no limit.
        Telegram: four fifths of what the account is being served (4.5 MB/s for a non-Premium account, measured;
        less after flood waits) - about 29 Mbit/s. Others (Real-Debrid ...): the "max_mbit" setting."""
        other = int(self.s.get('max_mbit', 40) or 0) * 125000
        tg = 0
        try:
            rate = self.tg.sustained_rate() if self.tg else 0
            tg = int(rate * 0.8) if rate else 0
        except Exception:
            tg = int(4.5 * 1048576 * 0.8)
        if other and tg:
            tg = min(tg, other)
        tg, other = tg or other, other
        # 5.0: a weak connection is a limit of its own (linkspeed.py): three quarters of what the line gives now.
        # 0 = a fast line or nothing known - then only the source's own limits count, as before.
        self._link_rate = self.link_rate()
        from . import linkspeed
        return linkspeed.caps(tg, other, self._link_rate)

    def link_hint(self):
        if not self.s.get('link_probe', True):
            return 0
        try:
            from . import linkspeed
            hint = self.s.get('link_hint')
            return linkspeed.shared(self.log).hint(hint() if callable(hint) else 0)
        except Exception:
            return 0

    def link_rate(self):
        if not self.s.get('link_probe', True):
            return 0
        try:
            from . import linkspeed
            return linkspeed.shared(self.log).current()
        except Exception:
            return 0

    def playable(self, cands, runtime):
        """7.0.3 (no silent drops): rows above what the line carries are kept, last, with a "heavy" badge and a
        score penalty. -> (rows, how many are heavy)"""
        from . import linkspeed
        tg_cap, other_cap = self.rate_caps()
        keep, _n = linkspeed.fit(cands, tg_cap, other_cap, runtime, slow=bool(getattr(self, '_link_rate', 0)))
        ids = set(id(c) for c in keep)
        heavy = []
        for c in cands:
            if id(c) not in ids:
                if not c.get('heavy'):
                    c['heavy'] = True
                    c['score'] = (c.get('score') or 0) - 20
                heavy.append(c)
        return keep + heavy, len(heavy)

    # ------------------------------------------------------------------ 4.3: the device
    def _caps(self):
        caps = getattr(self, '_device_caps', None)
        if caps is None:
            from . import mediaflags
            caps = self._device_caps = mediaflags.device_caps(self.s)
        return caps

    def _fit(self, c):
        """Scores one candidate for this device (again after the header was read: only the difference is added).
        -> True when the device cannot show the file."""
        from . import mediaflags
        hide, pts, note = mediaflags.judge(c.get('parsed'), self._caps())
        c['score'] = (c.get('score') or 0) + pts - c.get('_fit_pts', 0.0)
        c['_fit_pts'] = pts
        why = [w for w in c.get('why') or [] if not (isinstance(w, str) and w.startswith('device: '))]
        if note:
            why.append('device: ' + note)
        c['why'] = why
        c['device_warn'] = note if hide else ''
        return hide

    def device_fit(self, cands):
        """-> (candidates this device can show, number left out). When NOTHING would be left the files are listed
        after all, each with its warning - a list with a warning is worth more than "nothing found"."""
        if not cands or not self.s.get('device_filter', True):
            return cands, 0
        keep, hidden = [], []
        for c in cands:
            (hidden if self._fit(c) else keep).append(c)
        if hidden and not keep:
            for c in hidden:
                c['loose'] = True
            return hidden, 0
        return keep, len(hidden)

    # ------------------------------------------------------------------ 4.3: the pages behind the newest hits
    def _older(self, raw, queries, job, is_good):
        """Telegram's search over all chats answers with the newest hits. When those hold too few files that really
        match, the next (older) pages of the first queries are read: a few pages, inside a time limit, never
        against a flood wait (tgclient.search_more keeps all three). Messages already seen are left out; the same
        document in another chat stays - the de-duplication turns it into a mirror."""
        tg = self.tg
        if self._reduced or not self.s.get('search_paging', True) or not hasattr(tg, 'search_more'):
            return []
        good = 0
        for c in raw:
            if (c.get('backend') or 'tg') != 'tg':
                continue
            try:
                good += 1 if is_good(c) else 0
            except Exception:
                pass
        if good >= int(self.s.get('paging_min_good', 8)):
            return []
        qs = [q for q in queries if tg.search_has_more(q)][:int(self.s.get('paging_queries', 3))]
        if not qs:
            return []
        pages, budget = int(self.s.get('paging_pages', 2)), float(self.s.get('paging_timeout', 4))
        t0 = time.time()
        futs = dict((tg.submit(tg.search_more(q, pages, budget)), q) for q in qs)
        out, st = [], {'queries': len(qs), 'pages': 0, 'files': 0, 'stopped': []}
        pending, deadline = set(futs), t0 + budget + 1.5
        while pending and time.time() < deadline and not job.cancel:
            done, pending = fut_wait(pending, timeout=0.25)
            for f in done:
                try:
                    res = f.result()
                except Exception as exc:
                    self.log('search paging %r: %s' % (futs[f], exc))
                    continue
                out.extend(res.get('items') or [])
                st['pages'] += int(res.get('pages') or 0)
                st['stopped'].append(res.get('stopped'))
            job.update(50, 'telegram_search')
        for f in pending:
            f.cancel()
        known = set((c.get('chat_id'), c.get('msg_id')) for c in raw)
        fresh = []
        for c in out:
            k = (c.get('chat_id'), c.get('msg_id'))
            if k not in known:
                known.add(k)
                fresh.append(c)
        st['files'], st['seconds'] = len(fresh), round(time.time() - t0, 1)
        job.paging = st
        self.log('search paging: %d queries, %d older pages, %d more files in %.1fs (%s)' % (
            len(qs), st['pages'], len(fresh), st['seconds'], ','.join(str(x) for x in st['stopped'])))
        return fresh

    def _pinned(self):
        """Pinned chats of the settings: numeric ids, and - 3.3.3 - @names / t.me links of public channels, which
        are searched without joining them."""
        from . import tgbots
        out = []
        for c in self.s.get('pinned_chats', []):
            r = tgbots.ref(c)
            if r != '' and r not in out:
                out.append(r)
        return out

    def _collect(self, futs, bot_futs, job, is_good):
        """Waits for the searches (search_timeout) and the bots (bot_timeout); stops early when enough files really
        match. -> (raw candidates, finished, total, seconds)"""
        raw, done_n, total = [], 0, len(futs)
        t0 = time.time()
        deadline = t0 + float(self.s.get('search_timeout', 12))
        bot_deadline = t0 + float(self.s.get('bot_timeout', 14)) + 1.5
        pending = set(futs)
        checked, good = 0, 0
        while pending and not job.cancel:
            now = time.time()
            bots_left = any(f in bot_futs for f in pending)
            if now >= (max(deadline, bot_deadline) if bots_left else deadline):
                break
            done, pending = fut_wait(pending, timeout=0.25)
            for f in done:
                done_n += 1
                try:
                    raw.extend(f.result())
                except Exception as exc:
                    self.log('query failed: %s' % exc)
            job.update(15 + 35 * done_n / max(1, total), 'telegram_search')
            if not pending or not done:
                continue
            for c in raw[checked:]:
                try:
                    if is_good(c):
                        good += 1
                except Exception:
                    pass
            checked = len(raw)
            elapsed = time.time() - t0
            bots_left = any(f in bot_futs for f in pending)
            if bots_left:
                # a bot is still typing: worth waiting for, unless there is already plenty to choose from
                if good >= 8 and elapsed > 3:
                    break
                if not any(f not in bot_futs for f in pending) and good >= 5 and elapsed > 8:
                    break
            elif done_n * 2 >= total and len(raw) >= 30 and elapsed > 3 and good >= 5:
                # 3.3: "plenty of files" is not enough - 30 wrong files used to cancel the Hebrew / Russian alias
                # queries that were still running. Stragglers are dropped only when 5 files really match.
                break
        for f in pending:
            f.cancel()
        return raw, done_n, total, time.time() - t0

    # ------------------------------------------------------------------ free-text search (3.3.3)
    def find_free(self, req, job):
        """"Search Telegram files directly": the text is searched in every chat (bot chats and pinned public
        channels included), the content bots are asked for it, the hits are cleaned (videos only, one row per
        file), ordered by how well the name fits, and every listed link is tested."""
        from .parser import find_se, title_part
        q = (req.get('query') or '').strip()
        if not q:
            return []
        key = 'free:%s' % q.lower()
        s_, e_, _ = find_se(q)
        name = (title_part(q) or q) if e_ is not None else q
        want = [name]

        def relevance(c):
            p = c['parsed']
            sc, _ = matcher.best_title_score(p.get('titles') or [], want)
            if matcher.contains_alias((c.get('file') or '') + ' ' + (c.get('caption') or ''), want):
                sc = max(sc, 0.85)
            return sc

        def usable(c):
            """a video of the wanted episode; c['score'] set"""
            p = c['parsed']
            if p.get('is_archive') or not matcher.is_video_file(c) or (c.get('size') or 0) < 5 * 1024 * 1024:
                return False
            if e_ is not None and p.get('episode') is not None and int(p['episode']) != int(e_):
                return False
            if s_ is not None and p.get('season') is not None and int(p['season']) != int(s_):
                return False
            rel = relevance(c)
            c['why'] = ['title %.2f' % rel]
            c['score'] = rel * 50.0 + {2160: 12, 1080: 10, 720: 6, 480: 2}.get(p.get('quality') or 0, 3)
            if p.get('is_trailer'):
                c['score'] -= 20
            c['langs'] = p.get('langs')
            c['loose'] = rel < 0.6
            return True

        def rank(text):
            p = parse(text or '', '', '')
            if e_ is not None and p.get('episode') is not None and int(p['episode']) != int(e_):
                return None
            if s_ is not None and p.get('season') is not None and int(p['season']) != int(s_):
                return None
            sc, _ = matcher.best_title_score(p.get('titles') or [text or ''], want)
            return max(sc, 0.9) if matcher.contains_alias(text or '', want) else sc

        def cover(rows, raw=(), bots=()):
            self._cover(key, [name], (lambda _q: q) if name != q else None, lambda c: usable(c) and not c['loose'],
                        None, rows, job, raw=raw, written=self._written(bots, job), fresh=bool(req.get('refresh')), ttl=900,
                        pool=self._pool_of({'aliases': [q]}), ask=self._asker(lambda b: [q], rank))
        if not req.get('refresh'):
            hit = self.cache.get(key)
            if hit is not None:                 # 6.7.1: an empty list is a (short-lived) answer too
                cover(hit)
                job.update(100, 'cached')
                return self._not_off(hit)
        job.update(10, 'telegram_search')
        limit = int(self.s.get('search_limit', 100))
        logged_in = bool(self.tg and getattr(self.tg, 'me', None))
        bots = self._first_round(self.content_bots(limit=10 ** 6, target={'aliases': [q]})) if logged_in else []
        futs, bot_futs = [], set()
        if self.tg and (logged_in or not self.bridge_ok()):
            if not logged_in and self._tg_authorized() is False:
                raise RuntimeError('not_authorized')
            chats = (self._pinned() + [b['ref'] for b in bots])[:8]
            futs.append(self.tg.submit(self.tg.search(q, limit=limit, chats=chats)))
        if self.bridge_ok():
            futs.append(self._pool.submit(self.bridge.search, q, limit))
        if self.rd and self.rd.enabled and self.s.get('rd_cloud', True):
            futs.append(self._pool.submit(self.rd.cloud))
        if not futs:
            raise RuntimeError('no_backend')

        def is_good(c):
            c['parsed'] = parse(c['file'], c['caption'], c.get('chat_title', ''))
            c['ext'] = c['parsed']['ext']
            return matcher.is_video_file(c) and relevance(c) >= 0.8

        if bots and self.s.get('bot_request', True):
            for b in bots:
                bot_futs.add(self._ask_bot(b, [q], rank, job))
            futs += list(bot_futs)
        raw, done_n, total, took = self._collect(futs, bot_futs, job, is_good)
        if self.tg and logged_in and not job.cancel:
            try:
                raw += self._older(raw, [q], job, is_good)          # 4.3: the pages behind the newest hits
            except Exception as exc:
                self.log('search paging: %r' % exc)
        bot_rows, bot_join = self._bots_report(job)
        raw = self._not_off(raw)
        if job.cancel:
            return []
        job.update(52, 'matching')
        rows, seen = [], set()
        for c in raw:
            keyc = c.get('doc_id') or (c.get('chat_id'), c.get('msg_id'), c.get('url'))
            if keyc in seen:
                continue
            seen.add(keyc)
            if 'parsed' not in c:
                c['parsed'] = parse(c['file'], c['caption'], c.get('chat_title', ''))
                c['ext'] = c['parsed']['ext']
            if usable(c):
                rows.append(c)
        rows.sort(key=lambda c: -c['score'])
        rows, unfit = self.device_fit(rows)                          # 4.3
        rows.sort(key=lambda c: -c['score'])
        job.stats = {'raw': len(raw), 'unique': len(rows), 'accepted': len(rows), 'maybe': 0, 'queries': 1,
                     'bots': bot_rows, 'bot_join': bot_join, 'paging': getattr(job, 'paging', None)}
        self.log('free search %r: %d raw, %d listed in %.1fs' % (q, len(raw), len(rows), took))
        if self.s.get('probe', True) and rows:
            try:                                # 6.7.1: listed before the link test (router), refreshed after it
                job.partial = [self._public(c) for c in self.order_groups(
                    [dict(c, probe=c.get('probe') or 'untested') for c in rows], max(40, int(self.s.get('max_results', 25))))]
            except Exception as exc:
                self.log('partial list: %r' % exc)
            job.update(70, 'probe')
            rows = self.probe(rows, job)
        rows, unfit2 = self.device_fit(rows)
        if unfit or unfit2:
            job.stats = dict(job.stats or {}, device_hidden=unfit + unfit2)
        result = [self._public(c) for c in self.order_groups(rows, max(40, int(self.s.get('max_results', 25))))]
        try:                                    # 6.1.3: the free search is ordered like the title search
            from . import recommend
            result = self._merged(recommend.rank(result, self.link_rate(), 0))
        except Exception as exc:
            self.log('recommendation: %s' % exc)
        if result and not job.cancel:       # 6.7.5: same - a cancelled search is not cached
            self.cache.set(key, result, 900)
        elif getattr(job, 'partial', None) and not job.cancel:
            # 6.7.1: rows were listed early but every link failed the test / device fit: the router refreshes the
            # list after the job, and that refreshed call must find this empty answer instead of searching again
            # (which listed the rows early again and refreshed again, forever)
            self.cache.set(key, [], 300)
        if logged_in and not job.cancel:
            cover(result, raw, bots)
        job.update(100, 'done')
        return result

    def _tg_authorized(self):
        """True / False, or None when it cannot be told right now (no connection)."""
        if getattr(self.tg, 'me', None):
            return True
        try:
            st = self.tg.run(self.tg.status(), 10)
            return bool(st.get('authorized')) if st.get('connected') else None
        except Exception:
            return None

    @staticmethod
    def _conflicts(p, t, c):
        """True when the parsed name contradicts the target (used for server results matched by id)."""
        if p.get('is_archive') or p.get('is_trailer'):
            return True
        if t['kind'] == 'episode':
            if p.get('episode') is not None and not p.get('episode_end') and int(p['episode']) != int(t['episode']):
                return True
            if p.get('episode_end') and not (p['episode'] <= int(t['episode']) <= p['episode_end']):
                return True
            if p.get('season') is not None and int(p['season']) != int(t['season']):
                return True
        else:
            if p.get('episode') is not None and p.get('season') is not None:
                return True
            if t.get('year') and p.get('year') and abs(int(t['year']) - int(p['year'])) > 1:
                return True
        return False

    @staticmethod
    def _ai_row(i, c):
        return {'id': str(i), 'file': c['file'][:180], 'caption': (c.get('caption') or '')[:300],
                'chat': (c.get('chat_title') or '')[:80], 'duration_min': round((c.get('duration') or 0) / 60.0, 1),
                'size_mb': int((c.get('size') or 0) / 1048576)}

    def probe(self, cands, job, target=None):
        """Link test. 3.3.3:
         - EVERY link that will be listed is tested (it was the first probe_count only), all at once - a test is
           one 128 KiB request, the shared pacing gate of the client keeps Telegram's limits;
         - a dead link whose file also sits in another chat (a mirror) is replaced by that copy and tested again;
         - the sample is read as a media header (mediainfo): real duration, picture size, audio / subtitle
           languages. A "movie" that is 4 minutes long is dropped, embedded Hebrew subtitles are marked as
           certain, and a file whose own title names another episode is moved down and marked."""
        from . import mediainfo, mediaflags
        shown = int(self.s.get('max_results', 25))
        n = min(len(cands), max(shown, 5), 40) if self.s.get('probe_all', True) else int(self.s.get('probe_count', 10))
        timeout = float(self.s.get('probe_timeout', 12))
        rd = [c for c in cands if c.get('backend') == 'rd']
        for c in rd:
            c['probe'] = 'rd'                     # 3.3.4: cached at Real-Debrid; checked when played
            c['score'] += 5
        tor = [c for c in cands if c.get('backend') == 'torrent']
        tor_t = self._p2p_start(tor, target)      # 7.2 (4יב): the swarm check (after the gate only) beside the tests
        drv = [c for c in cands if c.get('backend') == 'drive']      # V10 DRIVES: checked later, paced (_drive_watch)
        for c in drv:
            c['probe'] = 'untested'
        cands = [c for c in cands if c.get('backend') not in ('rd', 'torrent', 'drive')]
        head, tail = cands[:n], cands[n:]
        futs = {}
        t0 = time.time()

        def submit(c):
            if c.get('url'):
                return self._pool.submit(http_head_bytes, c['url'], timeout, 1048576, True)
            if self.tg:
                return self.tg.submit(self.tg.read_head(c['chat_id'], c['msg_id'], PROBE_BYTES, True))
            return None
        checks = {'tested': 0, 'ok': 0, 'dead': 0, 'wrong': 0, 'mirror': 0, 'untested': 0, 'cached': 0}
        ok = []
        hidden = []             # 7.0.3: mismatch / bad-container rows, listed last with c["hidden"]
        unknown = []            # 6.7.5: answered, but the container is not one this table knows
        for c in head:
            known = link_cache_get(getattr(self, 'cache', None), c)       # 6.7.1: tested lately - not again
            if known and known.get('probe'):
                c.update(known)
                checks['cached'] += 1
                if known['probe'] == 'ok':
                    ok.append(c)
                elif known['probe'] in ('mismatch', 'bad-container'):
                    checks['wrong'] += 1
                    hidden.append(c)            # 7.0.3: hidden with its reason, never silently gone
                else:                           # an old 'error' verdict: listed untested
                    c['probe'] = 'untested'
                    checks['dead'] += 1
                    unknown.append(c)
                continue
            fut = submit(c)
            if fut is not None:
                futs[fut] = (c, time.time())
        pending = set(futs)
        deadline = t0 + timeout
        pref = self.s.get('lang_pref', 'any')
        osub = getattr(self, 'osub', None)
        os_on = bool(osub and osub.enabled and self.tg and target and target.get('imdb'))
        while pending and time.time() < deadline and not job.cancel:
            done, pending = fut_wait(pending, timeout=0.5, return_when=FIRST_COMPLETED)
            for f in done:
                c, start = futs[f]
                try:
                    data, took = f.result()
                except Exception as exc:
                    mirrors = c.get('mirrors') or []
                    used = c.setdefault('_mirrors_used', 0)
                    if not c.get('url') and used < len(mirrors) and used < 2 and time.time() < deadline - 1:
                        # the same file lives in another chat: the copy is tested instead of giving the file up
                        c['_mirrors_used'] = used + 1
                        c['chat_id'], c['msg_id'] = mirrors[used][0], mirrors[used][1]
                        nf = submit(c)
                        if nf is not None:
                            futs[nf] = (c, time.time())
                            pending.add(nf)
                            checks['mirror'] += 1
                            continue
                    # 7.0.3 (link filter, no silent drops): a failed read says nothing sure about the file - the
                    # row is listed as untested (never cached as dead), with the reason kept for the details
                    c['probe'] = 'untested'
                    c['probe_err'] = str(exc)[:80]
                    checks['tested'] += 1
                    checks['dead'] += 1
                    unknown.append(c)
                    self.log('probe failed %s: %s - listed untested' % (c['file'], exc))
                    continue
                checks['tested'] += 1
                # 3.3: the time the download itself took - the clock here also counts the queue and the polling,
                # which made normal files look slow
                elapsed = max(0.05, took or (time.time() - start))
                kind = sniff(data)
                if not kind and not junk(data) and (str(c.get('mime') or '').startswith('video/')
                                                    or VIDEO_EXT_RX.search(c.get('file') or '')):
                    # 6.7.5: a video by its name / type whose first bytes this table does not know is not called
                    # a wrong file any more - it is listed as untested (Kodi's player opens far more containers)
                    c['probe'] = 'untested'
                    checks['unknown'] = checks.get('unknown', 0) + 1
                    unknown.append(c)
                    continue
                if not kind or kind in AUDIO_ONLY:
                    c['probe'] = 'bad-container'
                    checks['wrong'] += 1
                    hidden.append(c)                    # 7.0.3: hidden with its reason, not removed
                    continue
                c['container'] = kind
                # 4.3: seek index / 'moov' place / Dolby Vision record, read from the same sample
                broken = self._apply_flags(c, mediaflags.inspect(data, 0 if c.get('url') else (c.get('size') or 0)))
                if broken:
                    c['probe'] = 'bad-container'
                    checks['wrong'] += 1
                    checks['broken'] = checks.get('broken', 0) + 1
                    self.log('probe: %s hidden - %s' % (c['file'], broken))
                    hidden.append(c)
                    continue
                info = mediainfo.inspect(data)
                if info:
                    wrong = self._apply_media(c, info, target, pref)
                    if wrong:
                        c['probe'] = 'mismatch'
                        checks['wrong'] += 1
                        self.log('probe: %s hidden - %s' % (c['file'], wrong))
                        c['hidden_why'] = str(wrong)[:80]
                        hidden.append(c)
                        continue
                c['probe'] = 'ok'
                checks['ok'] += 1
                if os_on and not c.get('url') and len(data) >= 65536:
                    c['_head'] = bytes(data[:65536])
                speed = len(data) / elapsed                             # bytes/s for one request
                c['speed'] = speed
                bitrate = (c['size'] / float(c['duration'])) if c.get('duration') else 0
                c['bitrate'] = bitrate
                # parallel requests multiply the speed only when the network is the limit; with the
                # pure-python crypto fallback the CPU is, so no multiplication is assumed there
                cpu_bound = not c.get('url') and self.s.get('crypto') not in ('openssl', 'cryptg', 'telethon-libssl') \
                    and not str(self.s.get('crypto') or '').startswith('tnige')
                effective = speed * (1.3 if cpu_bound else min(int(self.s.get('parallel', 4)), 4) * 0.75)
                c['smooth'] = (not bitrate) or effective >= bitrate * 1.15
                if len(data) < SPEED_SAMPLE_MIN:
                    c['smooth'] = True           # 3.3: too small a sample for a "slow" verdict (and for hide_slow)
                c['score'] += min(10, speed / 1048576.0 * 2)
                if not c['smooth']:
                    c['score'] -= 15
                ok.append(c)
            job.update(70 + 28 * (len(futs) - len(pending)) / max(1, len(futs)), 'probe')
        late = list(unknown)
        for f in pending:
            c, _ = futs[f]
            c['probe'] = 'untested'
            late.append(c)
            f.cancel()
        for c, _ in futs.values():
            if c.get('probe') not in (None, 'untested'):
                link_cache_put(getattr(self, 'cache', None), c)
        if ok and not job.cancel:
            try:
                ok = self._second_reads(ok, job, checks, target, pref)     # 4.3: tail probe / mid-file throughput
            except Exception as exc:
                self.log('probe, second reads: %r' % exc)
        if os_on:
            ok = self._os_identify(ok, target, checks)
        if self.s.get('hide_slow', True):
            # 7.0.3: a slow row is kept with a "heavy" badge (score already -15) and goes after the smooth ones
            for c in ok:
                if not c.get('smooth', True):
                    c['heavy'] = True
            ok.sort(key=lambda c: (bool(c.get('heavy')), -c['score']))
        else:
            ok.sort(key=lambda c: -c['score'])
        if not job.cancel:
            self._warm_top(ok)
        if not ok and late:
            # 3.0.1: a slow box / slow moment must never turn real matches into "nothing found":
            # links whose test did not finish in time are listed, marked as untested
            self.log('probe: no link answered in %.0fs - listing %d untested matches' % (timeout, len(late)))
        # 3.3: tested links first, then the ones whose test did not finish, then the matches beyond the tested
        # ones - they used to be thrown away; max_results still limits the list
        ok += sorted(late, key=lambda c: -c['score'])
        for c in tail:
            c['probe'] = 'untested'
        ok += tail
        ok += sorted(rd, key=lambda c: -c['score'])
        ok += sorted(drv, key=lambda c: -c['score'])
        if tor:
            from . import torrent
            if tor_t is not None:
                # V10 P8 (flag p2p): a slow swarm does not hold the list; its row is checked at the press
                tor_t.join(torrent.JOIN_V10_S if torrent.v10() else torrent.TOTAL_S + 2)
            for c in tor:
                c['probe'] = 'torrent'
                if not c.get('p2p') or torrent.state(c) == 'checking' or c['p2p'].get('why') == 'checking':
                    c['p2p'] = torrent.pending('p2p_unchecked')
            # verified (playable now) before pending; rejected ones are hidden WITH their reason, never dropped
            ok += sorted([c for c in tor if torrent.verified(c)], key=lambda c: -c['score'])
            ok += sorted([c for c in tor if torrent.state(c) == 'pending'], key=lambda c: -c['score'])
            hidden += [c for c in tor if torrent.state(c) == 'rejected']
            checks['torrent'] = len(tor)
        # 7.0.3 (no silent drops): another film / a format that does not play is hidden WITH its reason - counted
        # into the "show hidden (N)" row (job.stats['hidden']), and listed with an orange reason in the unfiltered
        # list ("only good links" off). They used to vanish without a trace.
        if hidden:
            why = dict((job.stats or {}).get('hidden') or {})
            for c in hidden:
                r = (((c.get('p2p') or {}).get('why') or 'engine_error') if c.get('backend') == 'torrent'
                     else 'mismatch' if c.get('probe') == 'mismatch' else 'badfmt')
                c['notgood'] = list(c.get('notgood') or []) + [r]
                why[r] = why.get(r, 0) + 1
            if not self.s.get('only_good', True) or not ok:     # never "nothing found" over hidden rows
                ok += hidden                                  # listed: not counted into "show hidden (N)"
            else:
                job.stats = dict(job.stats or {}, hidden=why,
                                 hidden_n=int((job.stats or {}).get('hidden_n') or 0) + len(hidden))
        checks['hidden'] = len(hidden)
        checks['untested'] = len(late) + len(tail)
        checks['rd'] = len(rd)
        checks['seconds'] = round(time.time() - t0, 1)
        job.stats = dict(job.stats or {}, checks=checks)
        self.log('probe: %(tested)d tested in %(seconds)ss - %(ok)d ok, %(dead)d dead, %(wrong)d wrong file, '
                 '%(mirror)d mirror retries, %(untested)d untested' % checks)
        return ok

    def p2p_env(self):
        """7.2: (settings, engine or None, vpn True/False/None) of this device. Engines are looked for only when
        the device enable and the notice are there; the VPN only when it is required."""
        from . import torrent, torengine
        cfg = dict((k, self.s.get(k, v)) for k, v in torrent.DEFAULTS.items())
        if torrent.gate(cfg, 'x', True) is not None:
            return cfg, None, None
        try:
            import xbmc
            import xbmcaddon
        except ImportError:
            return cfg, None, None

        def has(i):
            return bool(xbmc.getCondVisibility('System.HasAddon(%s)' % i))

        def setting(i, k):
            return xbmcaddon.Addon(i).getSetting(k)
        try:                    # the playback marks (router): a check never removes a playing torrent
            import xbmcvfs
            torengine.STATE = torengine.STATE or os.path.join(
                xbmcvfs.translatePath(xbmcaddon.Addon().getAddonInfo('profile')), 'torrent_played.json')
        except Exception:
            pass
        eng = torengine.detect(cfg.get('torrent_engine'), has, setting, cfg.get('torrserver_url') or '')
        vpn = torengine.vpn_present() if cfg.get('torrent_vpn_required') else None
        return cfg, eng, vpn

    def _p2p_start(self, tor, target=None):
        """the P2P check of the torrent rows in a thread (None when there are none). Rows wait 'checking'."""
        if not tor:
            return None
        from . import torrent, torengine
        torrent.V10 = self.s.get('link_v10_p2p') if torrent.V10 is None else torrent.V10
        for c in tor:
            c['p2p'] = torrent.pending('checking')
        want = None
        if target and target.get('kind') == 'episode':
            want = {'season': target.get('season'), 'episode': target.get('episode')}

        def run():
            try:
                cfg, eng, vpn = self.p2p_env()
                n = torengine.check_rows(tor, eng, cfg, vpn, want)
                self.log('p2p: %d torrent row(s), %d checked (%s)' % (len(tor), n, eng.name if eng else 'no engine'))
            except Exception as e:
                self.log('p2p check failed: %s' % e)
                for c in tor:
                    c['p2p'] = torrent.pending('p2p_unchecked')
        t = threading.Thread(target=run, daemon=True)
        t.start()
        return t

    def _warm_top(self, ok, count=2):
        """6.7.5 (D3): the first MiB of the two best tested Telegram rows goes into the stream cache while the
        list is being read - the row that is pressed starts from memory. Low priority: a film that is playing
        keeps the line. Never raises."""
        store = getattr(self, 'store', None)
        if store is None or not hasattr(store, 'warm') or not self.tg:
            return 0
        done = 0
        for c in ok:
            if done >= count:
                break
            if c.get('url') or c.get('probe') != 'ok' or (c.get('backend') or 'tg') != 'tg' or c.get('chat_id') is None:
                continue
            try:
                store.warm(c['chat_id'], c['msg_id'], int(c.get('size') or 0), tail=False)
                done += 1
            except Exception as exc:
                self.log('warm: %r' % exc)
        return done

    # ------------------------------------------------------------------ 4.3: container health beyond the first bytes
    # The first sample says where the rest of the truth lies. An MP4 whose 'moov' box (the index of the whole file)
    # is not in the head names the exact place it must stand at: one small read there proves the file is whole -
    # or shows that it was cut short, and no player can open such a file. For a direct HTTP source one read from
    # the middle of the file shows whether the server really serves ranges and how fast a far place arrives. Both
    # are bounded: a few files, the best first, one time limit - a read that does not come back changes nothing.
    TAIL_MAX, TAIL_TG_MAX, MID_MAX = 6, 4, 3
    TAIL_BYTES, MID_BYTES = 262144, 2 * 1048576
    _FLAG_KEYS = ('video', 'audio', 'hdr_type', 'dv', 'dv_profile', 'dv_fallback')

    def _seek_points(self, c, pts, note):
        """The points the container's health is worth (again after a second read: only the difference is added)"""
        c['score'] = (c.get('score') or 0) + pts - c.get('_seek_pts', 0.0)
        c['_seek_pts'] = pts
        why = [w for w in c.get('why') or [] if not (isinstance(w, str) and w.startswith('container: '))]
        if note:
            why.append('container: ' + note)
        c['why'] = why

    def _apply_flags(self, c, flags):
        """Folds mediaflags.inspect() of the probe sample into the candidate: Dolby Vision / HDR / sound formats go
        into the parsed name (the header wins), the seek state into c['seek']:
        'ok' | 'slow' (Matroska without an index) | 'tail?' (MP4 index promised behind the picture data, not seen
        yet) | 'tail' (seen there) | 'none' (the server ignores ranges) | absent (not known).
        -> a reason when the file certainly cannot be opened, else None."""
        from . import mediaflags
        if not flags:
            return None
        p = c.setdefault('parsed', {})
        mediaflags.apply(p, flags)
        c['flags'] = dict((k, flags.get(k)) for k in self._FLAG_KEYS + ('container', 'cues', 'moov'))
        if flags.get('container') == 'mkv':
            if flags.get('cues') is False:
                c['seek'] = 'slow'
                self._seek_points(c, -4.0, 'no seek index - jumps are slow')
            elif flags.get('cues'):
                c['seek'] = 'ok'
        elif flags.get('container') == 'mp4':
            moov = flags.get('moov')
            if moov == 'missing':
                return "MP4 without a 'moov' box - the file was cut short"
            if moov == 'head':
                c['seek'] = 'ok'
            elif moov == 'tail' and flags.get('next') is not None:
                c['seek'] = 'tail?'
                c['_moov_at'] = int(flags['next'])
        return None

    def _read_at(self, c, at, size, seconds):
        """`size` bytes from file offset `at` of a candidate -> (data, seconds the read took, the range was kept)"""
        if c.get('url'):
            return http_range_bytes(c['url'], at, size, seconds)
        from .tgclient import CHUNK
        t0 = time.time()
        idx = int(at) // CHUNK
        data = self.tg.run(self.tg.read_chunk(c['chat_id'], c['msg_id'], idx), seconds)
        return bytes(data or b'')[int(at) - idx * CHUNK:][:size], time.time() - t0, True

    def _second_reads(self, ok, job, checks, target=None, pref='any'):
        """One more read for the few best files that need it (see above) -> the list without the broken ones."""
        from . import mediainfo, mediaflags
        if not self.s.get('probe_tail', True):
            return ok
        seconds = float(self.s.get('probe_tail_timeout', 5))
        ranked = sorted(ok, key=lambda c: -(c.get('score') or 0))
        jobs, n_tg, n_mid = [], 0, 0
        for c in ranked:
            if c.get('_moov_at') is None or len(jobs) >= self.TAIL_MAX:
                continue
            if not c.get('url'):
                if not self.tg or n_tg >= self.TAIL_TG_MAX:
                    continue
                n_tg += 1
            jobs.append((c, 'tail', c['_moov_at'], self.TAIL_BYTES))
        if self.s.get('probe_mid', True):
            busy = set(id(j[0]) for j in jobs)
            for c in ranked:
                size = int(c.get('size') or 0)
                if n_mid >= self.MID_MAX:
                    break
                if not c.get('url') or id(c) in busy or not c.get('bitrate') or size < 64 * 1048576:
                    continue
                n_mid += 1
                jobs.append((c, 'mid', (size // 2) & ~0xFFFF, self.MID_BYTES))
        if not jobs:
            return ok
        t0 = time.time()
        futs = dict((self._pool.submit(self._read_at, c, at, size, seconds), (c, what, at))
                    for c, what, at, size in jobs)
        pending, drop = set(futs), set()
        st = {'tail': 0, 'tail_ok': 0, 'tail_bad': 0, 'mid': 0, 'mid_slow': 0, 'no_range': 0, 'unanswered': 0}
        while pending and time.time() < t0 + seconds + 0.5 and not job.cancel:
            done, pending = fut_wait(pending, timeout=0.25, return_when=FIRST_COMPLETED)
            for f in done:
                c, what, at = futs[f]
                st[what] += 1
                try:
                    data, took, ranged = f.result()
                except Exception as exc:
                    st['unanswered'] += 1
                    self.log('probe (%s) %s: %s' % (what, c['file'], type(exc).__name__))
                    continue
                if not ranged:
                    # the server sends the file from its start whatever is asked for: no jump can work
                    st['no_range'] += 1
                    c['seek'] = 'none'
                    self._seek_points(c, -8.0, 'the server ignores ranges - no jumps')
                    continue
                if what == 'mid':
                    if len(data) >= SPEED_SAMPLE_MIN and took > 0:
                        c['mid_speed'] = len(data) / max(0.05, took)
                        if c['mid_speed'] < 1.5 * c['bitrate']:
                            st['mid_slow'] += 1
                            if c.get('smooth', True):
                                c['score'] -= 15
                            c['smooth'] = False
                            c.setdefault('why', []).append('slow in the middle of the file')
                    else:
                        st['unanswered'] += 1
                    continue
                flags, cut = mediaflags.mp4_tail(data, at, 0 if c.get('url') else (c.get('size') or 0))
                if flags.get('moov') == 'tail' and cut:
                    st['tail_ok'] += 1
                    c['seek'] = 'tail'
                    c.pop('_moov_at', None)
                    self._seek_points(c, -1.0, 'index at the end of the file')
                    mediaflags.apply(c['parsed'], flags)
                    c['flags'] = dict(c.get('flags') or {}, moov='tail')
                    if flags.get('known'):
                        c['flags'].update((k, flags.get(k)) for k in self._FLAG_KEYS)
                    if not (c.get('media') or {}).get('duration'):
                        info = mediainfo.inspect(cut)           # the head had no track list: here it is
                        wrong = self._apply_media(c, info, target, pref) if info and info.get('known') else None
                        if wrong:
                            drop.add(id(c))
                            c['probe'] = 'mismatch'
                            checks['wrong'] += 1
                            checks['ok'] -= 1
                            self.log('probe: %s dropped - %s' % (c['file'], wrong))
                elif flags.get('moov') == 'missing' and (data or not c.get('url')):
                    st['tail_bad'] += 1
                    drop.add(id(c))
                    c['probe'] = 'bad-container'
                    checks['wrong'] += 1
                    checks['ok'] -= 1
                    checks['broken'] = checks.get('broken', 0) + 1
                    self.log("probe: %s dropped - no 'moov' box where the file promises it (cut short)" % c['file'])
                else:
                    st['unanswered'] += 1
        for f in pending:
            st[futs[f][1]] += 1
            st['unanswered'] += 1
            f.cancel()
        st['seconds'] = round(time.time() - t0, 1)
        checks['second'] = st
        self.log('probe, second reads: %(tail)d tail (%(tail_ok)d whole, %(tail_bad)d cut short), %(mid)d middle '
                 '(%(mid_slow)d slow), %(no_range)d without ranges, %(unanswered)d unanswered in %(seconds)ss' % st)
        return [c for c in ok if id(c) not in drop]

    # 4.0.4: certain identification through the OpenSubtitles file fingerprint (off unless the viewer switched it on
    # and gave a key). The fingerprint needs the first and the last 64 KB of the file; the first is the probe's
    # sample, the last costs one more read - so only the few best files whose identity rests on their name alone
    # are asked about, with a time limit of their own.
    OS_MAX, OS_SECONDS = 4, 7.0

    def _os_identify(self, ok, target, checks):
        from . import opensubs
        from .tgclient import CHUNK
        for c in ok:
            c.setdefault('_head', None)
        picks = [c for c in sorted(ok, key=lambda c: -c['score'])
                 if c.get('_head') and not c.get('trusted_id') and (c.get('size') or 0) > 4 * CHUNK][:self.OS_MAX]
        deadline = time.time() + self.OS_SECONDS

        def one(c):
            size = int(c['size'])
            last = (size - 1) // CHUNK
            tail = self.tg.run(self.tg.read_chunk(c['chat_id'], c['msg_id'], last), self.OS_SECONDS)
            if len(tail) < 65536:
                tail = self.tg.run(self.tg.read_chunk(c['chat_id'], c['msg_id'], last - 1), self.OS_SECONDS) + tail
            return self.osub.identify(opensubs.moviehash(size, c['_head'], bytes(tail[-65536:])), size)
        futs = dict((self._pool.submit(one, c), c) for c in picks)
        drop = set()
        want_ep = target.get('kind') == 'episode' and target.get('episode') is not None
        for f, c in futs.items():
            try:
                ident = f.result(max(0.1, deadline - time.time()))
            except Exception as exc:
                self.log('opensubtitles id %s: %s' % (c['file'], type(exc).__name__))
                continue
            if not ident or not ident.get('imdb'):
                continue
            same = ident['imdb'] == target.get('imdb')
            if same and want_ep and ident.get('episode') is not None:
                same = (int(ident.get('season') or 0), int(ident['episode'])) == \
                    (int(target.get('season') or 0), int(target['episode']))
            if same:
                c['trusted_id'] = True
                c['os_match'] = True
                c['score'] += 8
                if ident.get('hebrew'):
                    c['os_hebrew'] = True
                checks['os_ok'] = checks.get('os_ok', 0) + 1
            else:
                drop.add(id(c))
                c['probe'] = 'mismatch'
                checks['wrong'] += 1
                checks['os_wrong'] = checks.get('os_wrong', 0) + 1
                self.log('opensubtitles id: %s is %s %s - dropped' % (c['file'], ident['imdb'], ident.get('title') or ''))
        for c in ok:
            c.pop('_head', None)
        return [c for c in ok if id(c) not in drop]

    def _mark_synced(self, cands, versions):
        """4.0.5: a file whose release has a Hebrew subtitle at Wizdom gets a few points (more for the very same
        release) - with the viewer's language set to Hebrew or "any" only. Never a reason to drop a file."""
        from . import hints
        if not versions or self.s.get('lang_pref', 'any') not in ('any', 'he'):
            return 0
        n = 0
        for c in cands:
            how = hints.synced(c.get('file') or '', versions)
            if how:
                n += 1
                c['he_sub_synced'] = how
                c['score'] += 5 if how == 'exact' else 3
                c.setdefault('why', []).append('hebrew subtitle in sync (%s)' % how)
        if n:
            self.log('wizdom: %d of %d sources have a synced Hebrew subtitle' % (n, len(cands)))
        return n

    def _apply_media(self, c, info, target, pref):
        """Folds what the file header says into the candidate. Returns a reason when the file is certainly not the
        wanted one (a sample, a clip), else None."""
        from . import mediainfo
        p = c['parsed']
        c['media'] = {'duration': info.get('duration') or 0, 'width': info.get('width') or 0,
                      'height': info.get('height') or 0, 'video': info.get('video') or '',
                      'audio': [x for x in info.get('audio') or [] if x][:6],
                      'subs': [x for x in info.get('subs') or [] if x][:12]}
        real = info.get('duration') or 0
        if real and not c.get('duration'):
            c['duration'] = real                 # a file sent "as a document" has no duration in Telegram
        q = mediainfo.quality_of(info.get('width'), info.get('height'))
        if q and not p.get('quality'):
            p['quality'] = q
        if info.get('video') and not p.get('codec'):
            p['codec'] = info['video']
        before = set(c.get('langs') or p.get('langs') or [])
        langs = set(before)
        if info.get('known'):
            if 'he' in info.get('subs', []):
                langs.add('he_sub')
                c['he_sub_inside'] = True
            if 'he' in info.get('audio', []):
                langs.add('he_dub')
                c['he_audio_inside'] = True
            if 'ru' in info.get('audio', []):
                langs.add('ru_audio')
            if 'ru' in info.get('subs', []):
                langs.add('ru_sub')
        if langs != before:
            c['score'] += matcher.language_bonus(langs, pref) - matcher.language_bonus(before, pref)
        c['langs'] = sorted(langs)
        if 'audio_bonus' in c:                   # the real tracks replace what the name said
            new = parser.audio_bonus(parser.audio_of(c)[0])
            c['score'] += new - c['audio_bonus']
            c['audio_bonus'] = new
        if not target or not real:
            return None
        runtime = (target.get('runtime') or 0) * 60
        if target['kind'] == 'movie':
            if runtime:
                if real < 0.6 * runtime or real > 1.7 * runtime:
                    return 'real length %d min, the film runs %d' % (real // 60, runtime // 60)
                if abs(real - runtime) > max(600, 0.15 * runtime):
                    c['score'] -= 8
                    c.setdefault('why', []).append('length differs')
            elif real < 40 * 60:
                return 'real length %d min - too short for a film' % (real // 60)
        else:
            if runtime and real < 0.4 * runtime:
                return 'real length %d min, an episode runs %d' % (real // 60, runtime // 60)
            if runtime and real > 2.6 * runtime and real > runtime + 40 * 60 and not p.get('episode_end'):
                # 4.0.5: far longer than this episode: several episodes glued together, or a film with the
                # episode's name - listed last and marked, not dropped (some uploads join two parts on purpose)
                c['score'] -= 12
                c['loose'] = True
                c.setdefault('why', []).append('length %d min, the episode runs %d' % (real // 60, runtime // 60))
            title = info.get('title') or ''
            if title:
                tp = parse(title + '.mkv', '', '')
                ep, se = tp.get('episode'), tp.get('season')
                other_ep = ep is not None and not tp.get('episode_end') and int(ep) != int(target['episode'])
                other_se = se is not None and int(se) != int(target['season'])
                if other_ep or other_se:
                    c['score'] -= 15                 # the name says one episode, the file itself another
                    c['loose'] = True
                    c.setdefault('why', []).append('inner title: %s' % title[:60])
        return None

    def _public(self, c):
        # 11.8.0: was a staticmethod that used self.drives below - every list with a Drive row ended in NameError
        p = c['parsed']
        match = 0
        for w in c.get('why') or []:
            if isinstance(w, str) and w.startswith('title '):
                try:
                    match = int(round(float(w[6:]) * 100))
                except ValueError:
                    pass
                break
        if c.get('loose'):
            match = min(match, 70)
        if c.get('backend') == 'drive' and getattr(self, 'drives', None) is not None:
            self.drives.keep(c['drive'], True)        # the row's address works after a restart too
        return {
            'chat_id': c['chat_id'], 'msg_id': c['msg_id'], 'file': c['file'], 'size': c['size'],
            'duration': c.get('duration') or 0, 'caption': (c.get('caption') or '')[:400],
            'chat_title': c.get('chat_title') or '', 'quality': p.get('quality') or (c.get('height') or 0),
            'source': p.get('source'), 'codec': p.get('codec'), 'hdr': p.get('hdr'),
            'langs': c.get('langs') or p.get('langs'), 'score': round(c['score'], 1),
            'probe': c.get('probe', 'untested'), 'speed': int(c.get('speed') or 0), 'smooth': c.get('smooth', True),
            'container': c.get('container'), 'season': p.get('season'), 'episode': p.get('episode'),
            'ai': c.get('ai'), 'why': c.get('why'), 'notgood': c.get('notgood') or [], 'mirrors': c.get('mirrors', [])[:5],
            'url': c.get('url'), 'backend': c.get('backend', 'tg'), 'chiko': c.get('chiko', False),
            'loose': c.get('loose', False), 'sequence': c.get('sequence'),
            # 3.3.3
            'chat_kind': c.get('chat_kind') or '', 'via_bot': c.get('via_bot') or '', 'date': c.get('date') or 0,
            'match': match, 'media': c.get('media'), 'he_sub_inside': bool(c.get('he_sub_inside')),
            'he_audio_inside': bool(c.get('he_audio_inside')), 'year': p.get('year'),
            'title': p.get('title') or '',
            'rd': c.get('rd'), 'rd_cached': c.get('rd_cached'),
            'torrent': c.get('torrent'), 'p2p': c.get('p2p'), 'src': c.get('src') or '',      # 7.2 (4יב)
            'rd_owned': bool(c.get('rd_owned')), 'rd_pre': c.get('rd_pre') or '', 'probe_err': c.get('probe_err') or '',     # 7.0.3
            'he_sub_synced': c.get('he_sub_synced') or '',          # 4.0.5
            'heavy': bool(c.get('heavy')),                          # 5.0: more than this connection carries now
            # 4.3: the kind of HDR, the Dolby Vision profile, sound formats, seek state, device warning
            'hdr_type': p.get('hdr_type') or '', 'dv': bool(p.get('dv')), 'dv_profile': p.get('dv_profile'),
            'dv_fallback': p.get('dv_fallback'), 'audio_fmt': list(p.get('audio_fmt') or []),
            'seek': c.get('seek') or '', 'device_warn': c.get('device_warn') or '',
        }

    GROUP = {'tg': 0, 'telemedia': 0, 'rd': 1}

    @staticmethod
    def _release_name(c):
        """4.2.7: file name without extension / punctuation, lower case ('' when too short to trust)"""
        n = VIDEO_EXT_RX.sub('', (c.get('file') or '').strip().lower())      # 6.7.5: the shared extension list
        n = re.sub(r'[^0-9a-z֐-׿]+', '', n)
        return n if len(n) >= 8 else ''

    @staticmethod
    def _plays_best(c):
        """4.2.7: lower is better - tested Telegram, Telegram, cached Real-Debrid, Real-Debrid, the rest"""
        b = c.get('backend') or 'tg'
        if b in ('tg', 'telemedia'):
            return 0 if c.get('probe') == 'ok' else 1
        if b == 'rd':
            return 2 if c.get('rd_cached') or c.get('probe') == 'rd' else 3
        return 4

    @classmethod
    def union_dedup(cls, cands, tol=0.01):
        """4.2.7: the same release found in Telegram, Real-Debrid and Stremio servers is listed once: same
        normalized name, sizes within ~1% and durations (when both are known) within 2%. The copy that plays best
        stays (its rank place is the best of the group); the others are noted in 'also'. -> (rows, folded)"""
        groups = []                          # [rows], first row = list order
        index = {}                           # name -> group numbers
        for c in cands:
            name, size = cls._release_name(c), int(c.get('size') or 0)
            hit = None
            if c.get('backend') == 'drive':      # V10 DRIVES: never a "mirror" of a Telegram file
                groups.append([c])
                continue
            if name and size > 0:
                for gi in index.get(name, []):
                    g = groups[gi][0]
                    gs, gd, d = int(g.get('size') or 0), g.get('duration') or 0, c.get('duration') or 0
                    if abs(gs - size) > tol * max(gs, size):
                        continue
                    if gd and d and abs(gd - d) > 0.02 * max(gd, d):
                        continue
                    hit = gi
                    break
            if hit is None:
                if name and size > 0:
                    index.setdefault(name, []).append(len(groups))
                groups.append([c])
            else:
                groups[hit].append(c)
        out, folded = [], 0
        for g in groups:
            if len(g) == 1:
                out.append(g[0])
                continue
            best = min(g, key=cls._plays_best)              # min keeps the earlier (better ranked) on ties
            best['score'] = max(x.get('score') or 0 for x in g)
            also = best.setdefault('also', [])
            for x in g:
                if x is best:
                    continue
                folded += 1
                also.append(x.get('backend') or 'tg')
                if (x.get('backend') or 'tg') == 'tg' and not x.get('url') and x.get('chat_id') \
                        and (best.get('backend') or 'tg') == 'tg':
                    mirrors = best.setdefault('mirrors', [])
                    m = [x['chat_id'], x['msg_id']]
                    if m not in mirrors:
                        mirrors.append(m)
            out.append(best)
        return out, folded

    def only_good(self, cands, t, job=None):
        """6.7.2: the rows quality_reasons() finds nothing against, plus the count of the others by reason in
        job.stats['hidden'] (setting only_good, on by default). When every row would go, the list stays as it was."""
        rd_on = bool(self.rd and self.rd.enabled)
        kept, why = [], {}
        for c in cands:
            r = quality_reasons(c, t, rd_on)
            # 6.7.3: its own field - c['why'] is the matcher's list ("title 0.93" = the match percent of the row)
            c['notgood'] = r
            if r:
                for w in r:
                    why[w] = why.get(w, 0) + 1
            else:
                kept.append(c)
        if not self.s.get('only_good', True):
            return cands                 # the unfiltered list: every row, the not-good ones marked with their reason
        if not kept:
            return cands
        if why and job is not None:
            job.stats = dict(job.stats or {}, hidden=why, hidden_n=len(cands) - len(kept))
            self.log('%d row(s) hidden as not good: %s' % (len(cands) - len(kept), why))
        return kept

    def _merged(self, rows, runtime=0):
        """V10 P10 (flag rank_v10): one ranked list over every source; off or on an error: the rows as they are"""
        from . import rankv10
        if not rankv10.on(self.s.get('link_v10_rank_v10')):
            return rows
        try:
            return rankv10.merge(rows, getattr(self, '_link_rate', 0), runtime, self._caps(), self.s.get('ui_lang') or 'he')
        except Exception as exc:
            self.log('merged ranking: %r' % exc)
            return rows

    def partial_rows(self, cands):
        """6.7.1: the rows as listed, before the link test, without touching the candidates themselves (union_dedup
        writes score / also / mirrors into its input)."""
        copies = []
        for c in cands:
            x = dict(c)
            for k in ('also', 'mirrors'):
                if k in x:
                    x[k] = list(x[k])
            x.setdefault('probe', 'untested')
            copies.append(x)
        return [self._public(c) for c in self.order_groups(self.union_dedup(copies)[0])]

    def order_groups(self, cands, limit=None):
        """3.3.4: Telegram first, then Real-Debrid, then every other source. Inside a group the order of the
        ranking (tested links first, best score first) is kept. Each group gets its own share of the list, so a
        long Telegram list never pushes Real-Debrid out."""
        limit = int(limit or self.s.get('max_results', 25))
        rd_max = int(self.s.get('rd_max', 15))
        groups = {0: [], 1: [], 2: []}
        for c in cands:
            groups[self.GROUP.get(c.get('backend') or 'tg', 2)].append(c)
        return groups[0][:limit] + groups[1][:rd_max] + groups[2][:max(5, limit // 2)]
