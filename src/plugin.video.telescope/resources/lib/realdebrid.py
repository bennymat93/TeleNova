# -*- coding: utf-8 -*-
"""3.3.4: Real-Debrid as a source.

Real-Debrid does not search: it turns a torrent it already holds ("cached") into a fast direct HTTPS link. So:
  sources   - Torrentio (the Stremio torrent index) by IMDb id. With the user's key Torrentio also reports which
              torrents RD has cached ("[RD+]"); only those are listed - they start at once. Without sending the key
              (setting) every torrent is listed and the cache is checked when it is played.
            - the user's own RD cloud (torrents already in the account), matched by name.
  checks    - lighter than for Telegram (RD is reliable): no download test while searching. At play time the link
              is resolved; one that fails is skipped and the next source is tried (router.play).
  login     - RD's device flow for open-source apps (client id X245A4XAIBGVM): the user types a short code at
              real-debrid.com/device. A token pasted into the settings works too.
No Kodi module is imported here (tested outside Kodi). `store(key, value)` persists credentials.
"""
import re
import threading
import time

import requests

API = 'https://api.real-debrid.com/rest/1.0'
OAUTH = 'https://api.real-debrid.com/oauth/v2'
CLIENT = 'X245A4XAIBGVM'               # RD's client id for open-source apps (documented at api.real-debrid.com)
TORRENTIO = 'https://torrentio.strem.fun'
from .parser import VIDEO_EXT_RX as VIDEO         # 6.7.5: the engine's one list of video extensions
from . import linkcore                            # V10 P1: the shared file matcher (twin of web/linkcore.js)
TRACKERS = ('udp://tracker.opentrackr.org:1337/announce', 'udp://open.stealth.si:80/announce',
            'udp://tracker.torrent.eu.org:451/announce')


# 6.7.2: some Stremio add-ons answer a dead or not-ready debrid link with a short video of their own ("File was
# removed from debrid service due to copyright infringement", "Torrent is being downloaded..."): a redirect to
# /videos/*.mp4 on the add-on's host, a few MB. Such a link is a failure, not a film (the same rule as web/sources.js).
DEBRID_HOST = re.compile(r'(^|\.)(real-debrid\.com|rdeb\.io|rdb\.so|alldebrid\.com|debrid\.it|premiumize\.me|torbox\.app|'
                         r'tb-cdn\.st|debrid-link\.(fr|com)|offcloud\.com|easydebrid\.com)$', re.I)
PH_WORDS = re.compile(r'(infring|copyright|dmca|removed|being[_-]?downloaded|downloading|caching|not[_-]?cached|failed|'
                      r'error|unavailable|not[_-]?found|expired|limit|placeholder|no[_-]?results?|wait)', re.I)
MB = 1048576


def _host_path(url):
    try:
        from urllib.parse import urlsplit, unquote
        u = urlsplit(url or '')
        return (u.hostname or '').lower(), unquote(u.path or '').lower()
    except ValueError:
        return '', ''


def placeholder_why(asked, final=None, size=0, want=0):
    """'' (fine / not known) | 'placeholder' | 'tiny'. asked = the add-on's link, final = where it led, size = the
    real bytes (0 = unknown), want = the size the list promised (0 = unknown)"""
    host, path = _host_path(final or asked)
    org, _ = _host_path(asked)
    if not host:
        return ''
    debrid = bool(DEBRID_HOST.search(host))
    # 6.7.2: "led back to the add-on's own host" only counts for a real redirect (final given and != asked);
    # with no redirect host == org always, which wrongly flagged a direct .../video/<film>.mp4 link
    redirected = bool(final) and final != asked
    if not debrid and re.search(r'/videos?/[^/]+\.(mp4|mkv|webm|m4v)$', path) and (
            PH_WORDS.search(path) or (redirected and org == host)):
        return 'placeholder'
    if not debrid and re.search(r'(infring|copyright|dmca|being[_-]?downloaded)', path):
        return 'placeholder'
    size, want = int(size or 0), int(want or 0)
    if 0 < size < 25 * MB and (want > 200 * MB or (not debrid and final and host != org and size < 8 * MB)):
        return 'tiny'
    return ''



def run_bounded(calls, per_call=3.0):
    """7.0.3 (Python 3.8): each call in its own daemon thread, answers through a Queue; a call that has not answered
    within per_call seconds is given up (its thread ends by itself, never joined - no executor that Kodi waits for
    on exit, no cancel_futures which is 3.9+). -> [(True, value) | (False, 'timeout' | error text)] in call order."""
    import threading
    try:
        import queue
    except ImportError:                 # pragma: no cover
        import Queue as queue
    q = queue.Queue()

    def one(i, fn):
        try:
            q.put((i, True, fn()))
        except Exception as exc:
            q.put((i, False, '%s: %s' % (type(exc).__name__, str(exc)[:80])))
    for i, fn in enumerate(calls):
        threading.Thread(target=one, args=(i, fn), name='rd-call-%d' % i, daemon=True).start()
    out = [(False, 'timeout')] * len(calls)
    end = time.time() + max(0.05, float(per_call))
    got = 0
    while got < len(calls):
        left = end - time.time()
        if left <= 0:
            break
        try:
            i, ok, val = q.get(timeout=left)
        except queue.Empty:
            break
        out[i] = (ok, val)
        got += 1
    return out


def hash_of(cand):
    """the torrent hash of a candidate (key mode: from doc_id 'rd:<hash>:<idx>' or the Torrentio url; hash mode:
    rd.hash) - '' when there is none"""
    rd = cand.get('rd') if isinstance(cand.get('rd'), dict) else {}
    h = rd.get('hash') or ''
    if not h:
        m = re.match(r'^rd:([a-fA-F0-9]{40}):', str(cand.get('doc_id') or ''))
        h = m.group(1) if m else ''
    if not h:
        found = re.findall(r'/([a-fA-F0-9]{40})(?=/|$)', str(cand.get('url') or ''))
        h = found[0] if len(found) == 1 else ''
    return h.lower()

class RDError(Exception):
    rd_code = None                              # V10 P3: RD's error_code and the HTTP status, when RD answered
    status = None


def _rd_err(text, code, status):
    exc = RDError(text)
    exc.rd_code, exc.status = code, status
    return exc


def _size(text):
    m = re.search(r'(\d+(?:[.,]\d+)?)\s*(TB|GB|MB)', text or '', re.I)
    if not m:
        return 0
    return int(float(m.group(1).replace(',', '.')) * {'TB': 1024 ** 4, 'GB': 1024 ** 3, 'MB': 1024 ** 2}[m.group(2).upper()])


class RealDebrid(object):
    def __init__(self, settings, store, log, timeout=12):
        self.s = settings
        self.store = store                      # store(key, value): writes an add-on setting
        self.log = log
        self.timeout = timeout
        self.http = requests.Session()
        self.http.headers['User-Agent'] = 'Kodi TeleNova'
        self._user = (0, None)
        # V10 P3: the request budget of this device (the service holds one instance) and the pause after a 429
        self._bucket = {'at': 0, 'used': 0}
        self._pause_until, self._pause_step = 0, 0
        self._blk = threading.Lock()
        self._tok_exp = 0                       # when the token ends (known after a login / refresh of this run)
        self._tok_lock = threading.Lock()

    # ------------------------------------------------------------------ V10 P3: flag `rdcore`, budget, pause, refresh
    def _core_on(self):
        """the state machine of linkcore resolves hash rows, every request is counted, a 429 stops RD for a while. Needs
        the flag `match`; the setting link_v10_rdcore ('true' / 'false') overrides the linkspec flag"""
        try:
            ov = self.s.get('link_v10_rdcore')
        except Exception:
            ov = None
        return bool(linkcore.flag('rdcore', None if ov in ('', None) else ov)) and self._match_on()

    def _budget(self, prio='press', delete=False):
        """before a request: RDError (nothing is sent) while RD is paused or this minute's budget is used up. A delete
        is counted but never refused: cleanup always goes out"""
        if not self._core_on():
            return
        now = time.time() * 1000
        with self._blk:
            # RD start: the pause after a 429 is for background checks; a press is always sent
            ok = (delete or prio == 'press' or now >= self._pause_until) and linkcore.bucket_take(self._bucket, now, prio)
        if not ok and not delete:
            raise _rd_err('rd rate: too_many_requests', 34, 429)

    def _rate_hit(self, status, code=None):
        """RD answered 429 / code 34: no request for ratePauseMs (doubled when the one after a pause is refused again)"""
        if not (status == 429 or code == 34) or not self._core_on():
            return
        c, now = linkcore.SPEC['rd'], time.time() * 1000
        with self._blk:
            if now < self._pause_until:
                return                          # a delete or a parallel request during the pause
            again = self._pause_until and now - self._pause_until < c['ratePauseMs']
            self._pause_step = self._pause_step + 1 if again else 0
            self._pause_until = now + min(c['ratePauseMs'] * 2 ** self._pause_step, c['ratePauseMaxMs'])

    def _fresh(self):
        """a token that ends within refreshAheadMs is renewed before the request, once at a time"""
        if not self._tok_exp or not self._core_on():
            return
        ahead = linkcore.SPEC['rd']['refreshAheadMs'] / 1000.0
        if time.time() < self._tok_exp - ahead:
            return
        with self._tok_lock:
            if self._tok_exp and time.time() >= self._tok_exp - ahead and not self._refresh():
                self._tok_exp = 0               # not renewed: the 401 path decides

    def _token_life(self, data):
        try:
            left = int(data.get('expires_in') or 0)
        except (TypeError, ValueError):
            left = 0
        self._tok_exp = time.time() + left if left > 600 else 0

    # ------------------------------------------------------------------ account
    @property
    def token(self):
        return (self.s.get('rd_token') or '').strip()

    @property
    def enabled(self):
        return bool(self.s.get('rd_enabled', True) and self.token)

    def _refresh(self):
        cid, sec, ref = self.s.get('rd_client_id'), self.s.get('rd_client_secret'), self.s.get('rd_refresh')
        if not (cid and sec and ref):
            return False
        try:
            r = self.http.post(OAUTH + '/token', data={'client_id': cid, 'client_secret': sec, 'code': ref,
                                                        'grant_type': 'http://oauth.net/grant_type/device/1.0'},
                               timeout=self.timeout)
            data = r.json()
        except Exception as exc:
            self.log('rd: token refresh failed: %s' % exc)
            return False
        if not data.get('access_token'):
            return False
        self._save(token=data['access_token'], refresh=data.get('refresh_token') or ref)
        self._token_life(data)
        return True

    def _save(self, **kw):
        for k, v in kw.items():
            key = {'token': 'rd_token', 'refresh': 'rd_refresh', 'client_id': 'rd_client_id',
                   'client_secret': 'rd_client_secret'}[k]
            self.s[key] = v
            try:
                self.store(key, v)
            except Exception as exc:
                self.log('rd: saving %s failed: %s' % (key, exc))

    def api(self, method, path, data=None, retry=True, prio='press'):
        if not self.token:
            raise RDError('not_logged_in')
        self._fresh()
        self._budget(prio, method == 'DELETE')
        try:
            # 9.4.2: one RD API call gets API_S (a hung call no longer holds the next-link move for 12 s)
            r = self.http.request(method, API + path, data=data, timeout=min(self.timeout, self.API_S),
                                  headers={'Authorization': 'Bearer ' + self.token})
        except requests.RequestException as exc:
            # RD start: a lost answer on a press is asked once more, quietly (one hung call cost the whole link)
            if prio == 'press' and retry != 'again' and method != 'DELETE':
                time.sleep(0.25)
                return self.api(method, path, data, 'again', prio)
            raise RDError('network: %s' % exc)
        if r.status_code == 401 and retry is True and self._refresh():
            return self.api(method, path, data, False, prio)
        # RD start: a 5xx / 429 on a press: once more after a short wait (Retry-After, at most 2.5 s)
        if (r.status_code == 429 or r.status_code >= 500) and prio == 'press' and retry != 'again' and method != 'DELETE':
            try:
                ra = float((getattr(r, 'headers', None) or {}).get('Retry-After') or 0)
            except (TypeError, ValueError):
                ra = 0
            time.sleep(min(2.5, max(1.2, ra)) if r.status_code == 429 else 0.25)
            return self.api(method, path, data, 'again', prio)
        body = {}
        if r.status_code >= 400:
            try:
                body = r.json() or {}
                if not isinstance(body, dict):
                    body = {}
            except ValueError:
                body = {}
        # 7.0.2 (design_rd B8): RD's own error_code first - a 403 "infringing" (35) or "virus" (28) is a verdict on
        # the link, not on the account, and must reach dead_for so the link is remembered (not 'not_premium')
        code = body.get('error_code')
        self._rate_hit(r.status_code, code)
        if code in (35, 28):
            raise _rd_err('rd %s: %s' % ('infringing' if code == 35 else 'file_not_allowed', body.get('error') or code), code, r.status_code)
        if code == 24:                          # 7 (unknown_ressource) is a missing id, not a verdict on the file
            raise _rd_err('rd unavailable_file: %s' % (body.get('error') or code), code, r.status_code)
        if r.status_code in (401, 403):
            raise _rd_err('bad_token' if r.status_code == 401 else 'not_premium', code, r.status_code)
        if r.status_code >= 400:
            msg = body.get('error') or r.status_code
            raise _rd_err('rd %s: %s' % (path.split('/')[1] if '/' in path else path, msg), code, r.status_code)
        if r.status_code == 204 or not r.content:
            return {}
        try:
            return r.json()
        except ValueError:
            raise RDError('bad answer')

    def user(self, fresh=False):
        """-> {'username', 'premium' (bool), 'days' left} (cached 10 minutes)"""
        ts, val = self._user
        if not fresh and val and time.time() - ts < 600:
            return val
        u = self.api('GET', '/user')
        days = int((u.get('premium') or 0) // 86400)
        val = {'username': u.get('username') or '', 'premium': u.get('type') == 'premium', 'days': days,
               'expiration': u.get('expiration') or ''}
        self._user = (time.time(), val)
        return val

    def device_start(self):
        r = self.http.get(OAUTH + '/device/code', params={'client_id': CLIENT, 'new_credentials': 'yes'},
                          timeout=self.timeout).json()
        if not r.get('device_code'):
            raise RDError('device login not available')
        return {'device_code': r['device_code'], 'user_code': r['user_code'], 'interval': int(r.get('interval') or 5),
                'expires_in': int(r.get('expires_in') or 600), 'url': r.get('verification_url') or 'https://real-debrid.com/device'}

    def device_poll(self, device_code):
        """True once the user has approved (credentials + token stored), False while still waiting."""
        cred = self.http.get(OAUTH + '/device/credentials', params={'client_id': CLIENT, 'code': device_code},
                             timeout=self.timeout).json()
        if not cred.get('client_secret'):
            return False
        tok = self.http.post(OAUTH + '/token', data={'client_id': cred['client_id'], 'client_secret': cred['client_secret'],
                                                     'code': device_code,
                                                     'grant_type': 'http://oauth.net/grant_type/device/1.0'},
                             timeout=self.timeout).json()
        if not tok.get('access_token'):
            raise RDError('token refused')
        self._save(client_id=cred['client_id'], client_secret=cred['client_secret'], token=tok['access_token'],
                   refresh=tok.get('refresh_token') or '')
        self._token_life(tok)
        self._user = (0, None)
        self._resolved = {}                     # 11.11.0: a new login (maybe another account) starts with no old addresses
        return True

    def logout(self):
        self._save(token='', refresh='', client_id='', client_secret='')
        self._tok_exp, self._owned_ids = 0, {}      # V10 P3: the list belongs to that login
        self._user = (0, None)
        # 11.11.0: addresses resolved with that login (5 min) are not handed out after the sign-out (a row of a list
        # still open, or a new login to another account, played the old account's address without a request)
        self._resolved = {}
        return True

    # ------------------------------------------------------------------ sources
    def _cand(self, i, fname, size, text, url=None, ref=None, cached=None, doc=None, title='Real-Debrid'):
        if not VIDEO.search(fname or ''):
            fname = (fname or 'video') + '.mkv'
        return {'chat_id': 0, 'msg_id': i, 'file': fname, 'size': int(size or 0), 'mime': 'video/x-matroska',
                'duration': 0, 'width': 0, 'height': 0, 'caption': text or '', 'chat_title': title, 'date': 0,
                'doc_id': doc or ('rd:%s' % (url or ref)), 'is_video_attr': True, 'backend': 'rd', 'url': url,
                'rd': ref, 'rd_cached': cached, 'chat_kind': 'rd'}

    def torrentio(self, kind, imdb, season=None, episode=None):
        """Torrents for an IMDb id. With the key: only those RD has cached, each with a ready RD link."""
        if not imdb:
            return []
        sid = '%s:%s:%s' % (imdb, int(season), int(episode)) if kind == 'episode' else imdb
        skind = 'series' if kind == 'episode' else 'movie'
        with_key = bool(self.s.get('rd_torrentio_key', True))
        base = (self.s.get('rd_torrentio') or TORRENTIO).rstrip('/')
        opts = ('realdebrid=%s' % self.token) if with_key else ''
        url = '%s/%s%sstream/%s/%s.json' % (base, opts, '/' if opts else '', skind, sid)
        try:
            data = self.http.get(url, timeout=self.timeout).json()
        except Exception as exc:
            self.log('rd: torrent index failed: %s' % type(exc).__name__)          # never the URL: it holds the key
            return []
        out, maybe = [], []
        for i, st in enumerate(data.get('streams') or []):
            name, title = st.get('name') or '', st.get('title') or st.get('description') or ''
            hints = st.get('behaviorHints') or {}
            fname = hints.get('filename') or title.split('\n')[0]
            size = hints.get('videoSize') or _size(title)
            if with_key:
                if '[RD+]' not in name or not (st.get('url') or '').startswith('http'):
                    # not cached at RD as far as the index knows: it would have to be downloaded first.
                    # 4.0.4: with StremThru switched on these are asked about once more, below
                    if st.get('infoHash'):
                        maybe.append((i, st.get('infoHash'), st.get('fileIdx'), fname, size, title))
                    continue
                out.append(self._cand(i, fname, size, title, url=st['url'], cached=True,
                                      doc='rd:%s:%s' % (st.get('infoHash') or st['url'], st.get('fileIdx'))))
            else:
                ih = st.get('infoHash')
                if not ih:
                    continue
                ref = {'hash': ih, 'idx': st.get('fileIdx'), 'name': fname}
                out.append(self._cand(i, fname, size, title, ref=ref, cached=None, doc='rd:%s:%s' % (ih, st.get('fileIdx'))))
        st_srv = getattr(self, 'st', None)
        if st_srv is not None and st_srv.enabled:
            try:
                if with_key and maybe:
                    known = st_srv.check([m[1] for m in maybe[:100]], sid=sid)
                    have = set(c['doc_id'] for c in out)
                    for i, ih, idx, fname, size, title in maybe[:100]:
                        doc = 'rd:%s:%s' % (ih, idx)
                        if (known.get(ih.lower()) or {}).get('cached') and doc not in have:
                            have.add(doc)
                            out.append(self._cand(i, fname, size, title, ref={'hash': ih, 'idx': idx, 'name': fname},
                                                  cached=True, doc=doc))
                elif not with_key and out:
                    known = st_srv.check([c['rd']['hash'] for c in out[:100]], sid=sid)
                    for c in out:
                        if (known.get(c['rd']['hash'].lower()) or {}).get('cached'):
                            c['rd_cached'] = True
            except Exception as exc:
                self.log('rd: stremthru check failed: %s' % type(exc).__name__)
        cap = int(self.s.get('rd_max', 40))
        return out[:cap * 2]

    def cloud(self, limit=100):
        """The account's own finished torrents (one candidate each; the file is chosen at play time)."""
        try:
            items = self.api('GET', '/torrents?limit=%d' % int(limit)) or []
        except RDError as exc:
            self.log('rd: cloud failed: %s' % exc)
            return []
        out = []
        for i, t in enumerate(items):
            if t.get('status') != 'downloaded' or not t.get('links'):
                continue
            out.append(self._cand(10000 + i, t.get('filename') or '', t.get('bytes'), t.get('filename') or '',
                                  ref={'torrent': t.get('id')}, cached=True, doc='rdc:%s' % t.get('id'),
                                  title='Real-Debrid Cloud'))
        return out

    def streams(self, kind, imdb, season=None, episode=None):
        out = []
        if self.s.get('rd_torrentio_on', True):
            out += self.torrentio(kind, imdb, season, episode)
        out = self.alive(out)
        self.tag_owned(out)
        return self.precheck(out)            # 7.1.1: top-3 pre-verify (no download is ever started)

    # ------------------------------------------------------------------ 7.0.3: background RD look (no downloads)
    # Verification is never inside streams(): a daemon thread reads the account's OWN torrent list (one GET, 3 s)
    # and the next listing marks rows whose torrent is already downloaded there ("ready on RD"). Nothing is added to
    # the account here - no addMagnet, no add-on /resolve url (the 7.0.2 boundary).
    OWNED_TTL, CALL_S = 600, 3.0

    def tag_owned(self, cands):
        own = getattr(self, '_owned', None)
        if not own or own[0] < time.time():
            self._owned_refresh()
        hashes = own[1] if own else set()
        for c in cands:
            h = hash_of(c)
            if h and h in hashes:
                c['rd_owned'] = True
        return cands

    def _owned_refresh(self):
        if getattr(self, '_owned_busy', False) or not self.token:
            return None

        def fetch():
            self._budget('bg')
            r = self.http.request('GET', API + '/torrents?limit=200&filter=downloaded', timeout=self.CALL_S,
                                  headers={'Authorization': 'Bearer ' + self.token})
            self._rate_hit(r.status_code)
            items = r.json() if r.status_code == 200 else []
            self._owned_ids = dict((str(t.get('hash') or '').lower(), str(t['id'])) for t in items or []     # V10 P3
                                   if isinstance(t, dict) and t.get('status') == 'downloaded' and t.get('id'))
            return set(str(t.get('hash') or '').lower() for t in items or [] if isinstance(t, dict)
                       and t.get('status') == 'downloaded')

        def job():
            try:
                ok, val = run_bounded([fetch], self.CALL_S)[0]
                if ok:
                    self._owned = (time.time() + self.OWNED_TTL, val)
            finally:
                self._owned_busy = False
        import threading
        self._owned_busy = True
        th = threading.Thread(target=job, name='rd-owned', daemon=True)
        th.start()
        return th

    # ------------------------------------------------------------------ 7.1.1: top-3 pre-verify (owner decision 03/12)
    # Only the first PRE_TOP rows of a list, in a daemon thread, 3 s per call: addMagnet -> look at the torrent
    # (at most 1.5 s of magnet_conversion) -> DELETE at once, always (also on cancel / error / timeout). selectFiles
    # is NEVER called here - that is what starts a download of an uncached file. So the verdict is only:
    #   'removed' (RD refuses the file: infringing / virus), 'gone' (magnet_error / dead), 'meta' (RD knew the
    #   torrent's files at once - likely ready), 'slow' (no answer - stays "checking" until a click).
    # A gap of PRE_GAP s between two adds and at most PRE_PER_MIN adds a minute; an RD "too many" / rate answer
    # stops the checks for 5 min, an account answer for the session. Verdicts live in memory only (PRE_TTL).
    PRE_TOP, PRE_GAP, PRE_PER_MIN, PRE_CONV = 3, 1.0, 12, 1.5
    PRE_TTL = {'removed': 6 * 3600, 'gone': 6 * 3600, 'meta': 1800, 'ready': 1800, 'slow': 600}
    PRE_HIDE = ('removed', 'gone')

    def _pre_state(self):
        st = self.__dict__.get('_pre')
        if st is None:
            st = self.__dict__.setdefault('_pre', {'memo': {}, 'busy': set(), 'adds': [], 'last': 0.0,
                                                   'stop_until': 0.0, 'off': False, 'ids': set(),
                                                   'cancel': threading.Event(), 'lock': threading.Lock()})
        return st

    def pre_verdict(self, h):
        hit = self._pre_state()['memo'].get((h or '').lower())
        if hit and hit[0] > time.time():
            return hit[1]
        return ''

    def _pre_put(self, h, verdict):
        st = self._pre_state()
        ttl = self.PRE_TTL.get(verdict)
        if not ttl:
            return
        st['memo'][h] = (time.time() + ttl, verdict)
        if len(st['memo']) > 300:
            for k in sorted(st['memo'], key=lambda k: st['memo'][k][0])[:len(st['memo']) - 300]:
                st['memo'].pop(k, None)

    def precheck(self, cands, start=True):
        """apply known verdicts to the rows (a refused / gone torrent is left out; 'meta' is tagged rd_pre) and
        start the background check of the top rows that have none yet. -> the rows that stay"""
        if not self.s.get('rd_precheck', True):
            return cands
        out = []
        for c in cands:
            v = self.pre_verdict(hash_of(c))
            if v in self.PRE_HIDE:
                continue
            if v in ('meta', 'ready'):
                c['rd_pre'] = v
            out.append(c)
        if not start or not self.token:
            return out
        st = self._pre_state()
        if st['off'] or st['stop_until'] > time.time():
            return out
        todo = []
        for c in out[:self.PRE_TOP]:
            h = hash_of(c)
            if not h or c.get('rd_owned') or self.pre_verdict(h) or h in st['busy']:
                continue
            todo.append(h)
        if todo:
            with st['lock']:
                st['busy'].update(todo)
            st['cancel'].clear()
            threading.Thread(target=self._pre_job, args=(todo,), name='rd-precheck', daemon=True).start()
        return out

    def precheck_cancel(self):
        """the list was left / a row is being played: no new adds; a torrent already added is still deleted"""
        self._pre_state()['cancel'].set()

    def _pre_call(self, method, path, data=None):
        """one RD call, CALL_S seconds -> (http status, json body or {}); raises on network trouble"""
        try:
            self._budget('pre', method == 'DELETE')
        except RDError:                                   # nothing was sent: no verdict, no 5 minute stop
            raise requests.RequestException('budget')
        r = self.http.request(method, API + path, data=data, timeout=self.CALL_S,
                              headers={'Authorization': 'Bearer ' + self.token})
        try:
            body = r.json() if r.content else {}
        except ValueError:
            body = {}
        self._rate_hit(r.status_code, body.get('error_code') if isinstance(body, dict) else None)
        return r.status_code, (body if isinstance(body, (dict, list)) else {})

    def _pre_gate(self):
        """rate limit: wait for the gap; False when the minute's budget is spent or the checks were stopped"""
        st = self._pre_state()
        now = time.time()
        st['adds'] = [t for t in st['adds'] if t > now - 60]
        if st['off'] or st['stop_until'] > now or len(st['adds']) >= self.PRE_PER_MIN or st['cancel'].is_set():
            return False
        wait = st['last'] + self.PRE_GAP - now
        if wait > 0:
            if st['cancel'].wait(wait):
                return False
        st['last'] = time.time()
        st['adds'].append(st['last'])
        return True

    def _pre_job(self, hashes):
        st = self._pre_state()
        try:
            for h in hashes:
                if not self._pre_gate():
                    break
                try:
                    v = self._pre_one(h)
                except Exception as exc:
                    self.log('rd: precheck error %s' % type(exc).__name__)
                    v = ''
                if v:
                    self._pre_put(h, v)
        finally:
            with st['lock']:
                st['busy'].difference_update(hashes)

    def _pre_one(self, h):
        st = self._pre_state()
        magnet = 'magnet:?xt=urn:btih:%s&%s' % (h, '&'.join('tr=' + t for t in TRACKERS))
        try:
            code, body = self._pre_call('POST', '/torrents/addMagnet', {'magnet': magnet})
        except requests.RequestException:
            return ''                                     # temp - nothing known (see HANDOFF: a timed-out add)
        ec = body.get('error_code') if isinstance(body, dict) else None
        if code >= 400 or ec:
            if ec in (35, 28):
                return 'removed'
            if ec in (24, 29, 30):
                return 'gone'
            if ec in (21, 34) or code == 429:             # too many active downloads / too many requests
                st['stop_until'] = time.time() + 300
                return ''
            if ec in (8, 9, 14, 22, 23) or code in (401, 403):
                st['off'] = True                          # account problem: no more checks this session
                self.log('rd: precheck stopped - account answer')
                return ''
            return ''
        tid = body.get('id') if isinstance(body, dict) else None
        if not tid:
            return ''
        st['ids'].add(tid)
        verdict = 'slow'
        try:
            end = time.time() + self.PRE_CONV
            info = {}
            while True:
                code, info = self._pre_call('GET', '/torrents/info/%s' % tid)
                status = info.get('status') if isinstance(info, dict) else ''
                if status != 'magnet_conversion' or time.time() >= end:
                    break
                time.sleep(0.3)
            if status in ('magnet_error', 'error', 'dead'):
                verdict = 'gone'
            elif status == 'virus':
                verdict = 'removed'
            elif status == 'downloaded':
                verdict = 'ready'
            elif status == 'waiting_files_selection' and any(VIDEO.search(f.get('path') or '')
                                                              for f in info.get('files') or [] if isinstance(f, dict)):
                verdict = 'meta'
        except Exception:
            pass
        finally:                                          # never left in the account - not even on cancel / error
            for attempt in (0, 1):
                try:
                    code, _ = self._pre_call('DELETE', '/torrents/delete/%s' % tid)
                    if code < 400 or code == 404:
                        st['ids'].discard(tid)
                        break
                except Exception:
                    pass
        return verdict

    # ------------------------------------------------------------------ play
    @staticmethod
    def _pick(files, want):
        """files: [(id, path, bytes)] -> the file for the wanted episode, else the biggest video"""
        vids = [f for f in files if VIDEO.search(f[1] or '')] or files
        if want and want.get('episode') is not None:
            s, e = int(want.get('season') or 1), int(want['episode'])
            rx = re.compile(r'(?:s0*%d[ ._-]*e0*%d(?!\d))|(?:\b0*%dx0*%d(?!\d))' % (s, e, s, e), re.I)
            hit = [f for f in vids if rx.search(f[1] or '')]
            if hit:
                return max(hit, key=lambda f: f[2])
        return max(vids, key=lambda f: f[2]) if vids else None

    def _match_on(self):
        """V10 P1: the linkspec flag `match`; the setting link_v10_match ('true' / 'false') overrides it"""
        try:
            ov = self.s.get('link_v10_match')
        except Exception:
            ov = None
        return linkcore.flag('match', None if ov in ('', None) else ov)

    @staticmethod
    def _match(files, want, hint=None):
        """V10 P1: files [(id, path, bytes)] -> the file linkcore.match_file chooses (the wanted episode; never
        'the biggest' for an episode request). RDError 'pack_no_match' / 'file_mismatch' - a failure of this
        request, not of the link (dead_for gives 0: the pack stays listed for its other episodes)"""
        m = linkcore.match_file([{'id': f[0], 'path': f[1], 'bytes': f[2]} for f in files], want, hint)
        if m.get('error'):
            raise RDError('%s: %s' % (m['error'], 'this episode is not in the torrent' if m['error'] == 'pack_no_match'
                                      else 'the file of this row is another episode'))
        return files[m['index']]

    def unrestrict(self, link):
        r = self.api('POST', '/unrestrict/link', {'link': link})
        url = r.get('download')
        if not url:
            raise RDError('no link')
        return url

    # ------------------------------------------------------------------ 4.0.5: links that cannot be played
    # Real-Debrid refuses some files it holds ("infringing_file") and an index sometimes lists a torrent that is not
    # there any more. Such a link failed at play time and was offered again in the next search. It is remembered:
    # a refusal for 30 days, "not there" for 6 hours.
    DEAD_REFUSED, DEAD_GONE, DEAD_PLACEHOLDER = 30 * 86400, 6 * 3600, 3 * 86400

    def _dead_load(self):
        if getattr(self, '_dead', None) is None:
            import json
            self._dead = {}
            path = self.s.get('rd_dead_file')
            try:
                if path:
                    with open(path, encoding='utf-8') as fh:
                        data = json.load(fh)
                    if isinstance(data, dict):
                        now = time.time()
                        self._dead = dict((k, v) for k, v in data.items()
                                          if isinstance(v, list) and len(v) == 2 and v[0] > now)
            except (OSError, ValueError):
                pass
        return self._dead

    def mark_dead(self, key, reason, seconds):
        import json
        dead = self._dead_load()
        dead[str(key)] =[int(time.time() + seconds), str(reason)[:60]]
        if len(dead) > 2000:                     # the oldest go first
            for k in sorted(dead, key=lambda k: dead[k][0])[:len(dead) - 2000]:
                dead.pop(k, None)
        path = self.s.get('rd_dead_file')
        if path:
            try:
                with open(path + '.tmp', 'w', encoding='utf-8') as fh:
                    json.dump(dead, fh)
                import os
                os.replace(path + '.tmp', path)
            except OSError as exc:
                self.log('rd: dead list not saved: %s' % type(exc).__name__)

    @staticmethod
    def link_key(cand):
        """One short name for a link, the same in the list and at play time. A hash, because a Torrentio link
        carries the account's key and must never be written to a file."""
        import hashlib
        ref = cand.get('rd') or {}
        raw = cand.get('url') or ('h:%s:%s' % (str(ref.get('hash')).lower(), ref.get('idx')) if ref.get('hash')
                                  else 't:%s' % ref.get('torrent') if ref.get('torrent') else '')
        return hashlib.sha1(raw.encode('utf-8')).hexdigest()[:20] if raw else ''

    def is_dead(self, key):
        v = self._dead_load().get(str(key))
        return bool(key and v and v[0] > time.time())

    def alive(self, cands):
        dead = self._dead_load()
        if not dead:
            return cands
        out = [c for c in cands if not self.is_dead(self.link_key(c))]
        if len(out) != len(cands):
            self.log('rd: %d link(s) left out - refused or gone when last played' % (len(cands) - len(out)))
        return out

    @staticmethod
    def dead_for(message):
        """how long a failure keeps a link out of the lists: seconds, or 0 for a failure that says nothing about
        the link itself (network, login, premium)"""
        m = (message or '').lower()
        if 'infring' in m or 'virus' in m or 'file_not_allowed' in m:
            return RealDebrid.DEAD_REFUSED
        if 'placeholder' in m:                    # 6.7.2: the add-on's stand-in video, remembered 3 days
            return RealDebrid.DEAD_PLACEHOLDER
        if any(x in m for x in ('not cached', 'no video in torrent', 'empty torrent', 'link refused', 'magnet_error',
                                'no link', 'unavailable_file', 'hoster_unavailable')):
            return RealDebrid.DEAD_GONE
        return 0

    # 6.7.5 (D6): a link that was resolved a moment ago is not resolved again - pressing the same row twice, or a
    # hub that lists and then plays, cost a full round of requests each time. Kept in memory only, 5 minutes.
    RESOLVED_TTL, RESOLVED_MAX = 300, 64
    API_S = 5.0
    NOT_CACHED_S = 3.5                       # RD start: 1.5 s called ready torrents 'not cached' (RD can take 2-3 s)
    POLL = (0.15, 0.15, 0.2, 0.3, 0.5)        # seconds between two looks at a torrent; the last one repeats

    def _resolved_key(self, cand, want):
        key = self.link_key(cand)
        if not key:
            return ''
        want = want or {}
        film = '|%s' % want.get('year') if linkcore.is_film(want) else ''     # two films of one collection
        return '%s|%s|%s%s' % (key, want.get('season'), want.get('episode'), film)

    def _resolved_get(self, key):
        hit = self.__dict__.setdefault('_resolved', {}).get(key) if key else None
        if hit and hit[0] > time.time():
            return hit[1]
        if hit:
            self._resolved.pop(key, None)
        return None

    def _resolved_put(self, key, url, ttl=None):
        if not key or not url:
            return
        box = self.__dict__.setdefault('_resolved', {})
        box[key] = (time.time() + (ttl or self.RESOLVED_TTL), url)
        if len(box) > self.RESOLVED_MAX:
            for k in sorted(box, key=lambda k: box[k][0])[:len(box) - self.RESOLVED_MAX]:
                box.pop(k, None)

    def forget(self, cand):
        """the player could not play what resolve() gave for this link: the next press resolves it anew"""
        key = self.link_key(cand or {})
        box = self.__dict__.setdefault('_resolved', {})
        gone = [k for k in list(box) if key and k.split('|', 1)[0] == key]
        self.__dict__.setdefault('_owned_ids', {}).pop(hash_of(cand or {}), None)      # V10 P3: not served from there again
        for k in gone:
            box.pop(k, None)
        if key and self._j_on():                # V10 P2: the torrent behind that address is deleted now
            for tid, row in list(self._j_load().items()):
                if row.get('key') == key and row.get('st') not in self.J_KEEP:
                    self._j_drop(tid)
        return bool(gone)

    # ------------------------------------------------------------------ V10 P2: the journal (twin of web/rd.js makeJournal)
    # The torrents THIS device added to Real-Debrid: {id: {hash, key, st, ts, until}}; st: added (a press works on it) |
    # in_use (it plays) | ready (kept after use, at most readyCap) | kept_by_user | borrowed (never deleted). Only ids
    # of this journal are ever deleted. Kept in rd_journal_file (JSON, like rd_dead_file); in memory without one.
    # Flag `journal` of linkspec; the setting link_v10_journal ('true' / 'false') overrides it.
    J_KEEP = ('kept_by_user', 'borrowed')

    def _j_on(self):
        try:
            ov = self.s.get('link_v10_journal')
        except Exception:
            ov = None
        return linkcore.flag('journal', None if ov in ('', None) else ov)

    def _j_cfg(self, name, default):
        try:
            return float((linkcore.SPEC.get('journal') or {}).get(name, default))
        except Exception:
            return float(default)

    def _j_load(self):
        if getattr(self, '_journal', None) is None:
            import json
            self._journal = {}
            self.__dict__.setdefault('_jlock', threading.Lock())
            path = self.s.get('rd_journal_file')
            try:
                if path:
                    with open(path, encoding='utf-8') as fh:
                        data = json.load(fh)
                    if isinstance(data, dict):
                        self._journal = dict((str(k), v) for k, v in data.items() if isinstance(v, dict))
            except (OSError, ValueError):
                pass
        return self._journal

    def _j_save(self):
        path = self.s.get('rd_journal_file')
        if not path:
            return
        import json
        import os
        try:
            with open(path + '.tmp', 'w', encoding='utf-8') as fh:
                json.dump(self._j_load(), fh)
            os.replace(path + '.tmp', path)
        except OSError as exc:
            self.log('rd: journal not saved: %s' % type(exc).__name__)

    def _j_write(self, fn):
        j = self._j_load()
        with self._jlock:
            fn(j)
            self._j_save()

    def _j_add(self, tid, h, key):
        """written right after RD's answer to addMagnet, before anything else is asked"""
        t = time.time()
        row = {'hash': str(h or '').lower(), 'key': key or '', 'st': 'added', 'ts': t, 'until': t + self._j_cfg('addedMin', 15) * 60}

        def fn(j):
            j[str(tid)] = row
            j.pop('p:' + row['hash'], None)
        self._j_write(fn)

    def _add(self, magnet, h, **kw):
        """addMagnet with a journal row 'p:<hash>' while no answer came: a torrent Real-Debrid accepted although the
        answer was lost (the 5 s limit, a crash) is found by its hash in the sweep"""
        jon, pid = self._j_on(), 'p:' + str(h or '').lower()
        if jon:
            t = time.time()
            self._j_write(lambda j: j.__setitem__(pid, {'hash': pid[2:], 'st': 'pend', 'ts': t, 'until': t + 60}))
        try:
            return self.api('POST', '/torrents/addMagnet', {'magnet': magnet}, **kw)
        except RDError as exc:
            if jon and not str(exc).startswith('network'):      # an answer: nothing was added
                self._j_write(lambda j: j.pop(pid, None))
            raise

    def _j_lost(self, pid):
        """the row of an add without an answer: entries of that hash that nobody chose a file of, and that are not in
        the journal, are ours -> how many were deleted"""
        n = 0
        try:
            items = self.api('GET', '/torrents?limit=500') or []
        except Exception:
            return 0                                             # asked again at the next sweep
        for t in items:
            tid = str(t.get('id') or '')
            if str(t.get('hash') or '').lower() == pid[2:] and t.get('status') in ('waiting_files_selection', 'magnet_conversion') \
                    and tid and tid not in self._j_load():
                try:
                    self.api('DELETE', '/torrents/delete/%s' % tid)
                    n += 1
                except Exception:
                    return n
        self._j_write(lambda j: j.pop(pid, None))
        return n

    def _j_use(self, tid):
        """the press got its address: it plays; the one that played before is kept as ready (readyMin), the oldest
        ready ones beyond readyCap are deleted"""
        tid, t, extra = str(tid), time.time(), []

        def fn(j):
            for k, r in j.items():
                if k != tid and r.get('st') == 'in_use':
                    r['st'], r['until'] = 'ready', min(r.get('until') or 0, t + self._j_cfg('readyMin', 30) * 60)
            if tid in j:
                j[tid].update(st='in_use', ts=t, until=t + self._j_cfg('inUseMin', 240) * 60)
            ready = sorted([k for k in j if j[k].get('st') == 'ready'], key=lambda k: -(j[k].get('ts') or 0))
            extra.extend(ready[int(self._j_cfg('readyCap', 6)):])
        self._j_write(fn)
        for k in extra:
            self._j_drop(k)

    def _j_ready(self, tid):
        """V10 P5: resolved ahead of a press: kept readyMin, at most readyCap of them (the oldest are deleted)"""
        tid, t, extra = str(tid), time.time(), []

        def fn(j):
            if tid in j:
                j[tid].update(st='ready', ts=t, until=t + self._j_cfg('readyMin', 30) * 60)
            ready = sorted([k for k in j if j[k].get('st') == 'ready'], key=lambda k: -(j[k].get('ts') or 0))
            extra.extend(ready[int(self._j_cfg('readyCap', 6)):])
        self._j_write(fn)
        for k in extra:
            self._j_drop(k)

    def _j_drop(self, tid):
        """delete one id of the journal; 404 / unknown = already gone = done. A failed delete stays (until 0) for the
        next sweep. -> True when it is gone"""
        tid = str(tid)
        try:
            self.api('DELETE', '/torrents/delete/%s' % tid)
            ok = True
        except RDError as exc:
            ok = bool(re.search(r'unknown_ressource|unavailable_file|rd delete: 404|\b404\b', str(exc)))
        except Exception:
            ok = False

        def fn(j):
            if ok:
                j.pop(tid, None)
            elif tid in j and j[tid].get('st') not in self.J_KEEP:
                j[tid]['until'] = 0
        self._j_write(fn)
        return ok

    def sweep(self, ahead=0):
        """every id past its time (never kept_by_user). Each is read again first: one that is gone, or is now another
        torrent, is only forgotten; a borrowed one is only forgotten. ahead (s): as if that much later. -> deleted"""
        if not (self._j_on() and self.token):
            return 0
        t, n = time.time() + (ahead or 0), 0
        for tid, row in list(self._j_load().items()):
            if row.get('st') == 'kept_by_user' or (row.get('until') or 0) > t:
                continue
            if row.get('st') == 'pend':
                n += self._j_lost(tid)
                continue
            if row.get('st') == 'borrowed':
                self._j_write(lambda j: j.pop(tid, None))
                continue
            try:
                info = self.api('GET', '/torrents/info/%s' % tid)
            except RDError as exc:
                if re.search(r'unknown_ressource|unavailable_file|404', str(exc)):
                    self._j_write(lambda j: j.pop(tid, None))
                    continue
                info = {}
            if row.get('hash') and info.get('hash') and str(info['hash']).lower() != row['hash']:
                self._j_write(lambda j: j.pop(tid, None))
                continue
            if self._j_drop(tid):
                n += 1
        return n

    def journal_ids(self):
        return [k for k in self._j_load() if not k.startswith('p:')] if self._j_on() else []

    def cancel(self):
        """V10 P2 (rd_cancel): the plugin gave up on the press (its timeout, or another row was picked). A resolve
        that started before now stops at its next step and deletes what it added"""
        self._cancel_at = time.time()
        return True

    def _cancelled(self, started):
        if getattr(self, '_cancel_at', 0) >= started:
            raise RDError('aborted')

    @staticmethod
    def download_host(url):
        """True when the address is already a file at a debrid service (not the add-on's own host)"""
        return bool(DEBRID_HOST.search(_host_path(url)[0]))

    def _pause(self, n):
        time.sleep(self.POLL[min(n, len(self.POLL) - 1)])

    def resolve(self, cand, want=None, wait=8.0):
        """A candidate -> a direct HTTPS link Kodi can play. Raises RDError (the caller tries the next source)."""
        rkey = self._resolved_key(cand, want)
        run = self.__dict__.get('_prep')
        if run and not run['ev'].is_set():      # V10 P5: this row is being resolved ahead: its answer; another row: it stops
            if run['key'] == rkey:
                run['ev'].wait(6)
            run['stop'] = True
        known = self._resolved_get(rkey)
        if known:
            key = self.link_key(cand)
            for tid, row in list(self._j_load().items()) if self._j_on() else []:
                if key and row.get('key') == key and row.get('st') == 'ready' and row.get('pre') == rkey:
                    self._j_use(tid)            # V10 P5: kept ahead, now it plays
            self.log('rd: link resolved less than %d min ago - used again' % (self.RESOLVED_TTL // 60))
            return known
        try:
            url = self._resolve(cand, want, wait)
            self._resolved_put(rkey, url)
            return url
        except RDError as exc:
            keep, key = self.dead_for(str(exc)), self.link_key(cand)
            if keep and key:
                self.mark_dead(key, str(exc), keep)
                self.log('rd: link remembered as unplayable for %d h: %s' % (keep // 3600, str(exc)[:40]))
            raise

    def _tiny(self, url, loc, cand, headers=None, limit=4):
        """6.7.2: the file the link leads to is a few MB where a film was promised (a stand-in video). Asked with
        one HEAD (4 s); no answer = not known = fine."""
        try:
            if headers is None:
                h = self.http.head(loc, allow_redirects=True, timeout=limit)
                headers, loc = h.headers, getattr(h, 'url', None) or loc
            size = int((headers or {}).get('Content-Length') or 0)
        except Exception:
            return False
        return bool(placeholder_why(url, loc, size, cand.get('size') or 0))

    # ------------------------------------------------------------------ V10 P5: the top row resolved ahead of the press
    PREP_TTL = 600

    def _prep_on(self):
        """the linkspec flag `preresolve` (setting link_v10_preresolve). Needs rdcore (the budget) and the journal"""
        ov = self.s.get('link_v10_preresolve')
        return bool(linkcore.flag('preresolve', None if ov in ('', None) else ov)) and self._core_on() and self._j_on() \
            and bool(self.s.get('rd_precheck', True))

    def prepare(self, cand, want=None, race=False):
        """resolve a row before it is pressed (the engine calls it with the first row of a finished list). A torrent is
        added, and one file of it chosen, only for a row the index calls cached; any other row is answered from the
        account alone (choosing a file of an uncached torrent starts a download). -> True when it is ready"""
        h, rkey = hash_of(cand or {}), self._resolved_key(cand or {}, want)
        if not (h and rkey and self.token and ((self._core_on() and self._j_on()) if race else self._prep_on())):
            return False
        if self._resolved_get(rkey):
            return True
        if not (cand.get('rd_cached') or self._have(h)):
            return False
        idx = (cand.get('rd') or {}).get('idx')
        if idx is None and cand.get('url'):
            m = re.search(h + r'/(?:[^/]*/)*?(\d+)(?:/|$)', cand['url'], re.I)
            idx = int(m.group(1)) if m else None
        old = self.__dict__.get('_prep')
        if old:
            old['stop'] = True
        run = self._prep = {'key': rkey, 'stop': False, 'ev': threading.Event()}
        try:
            magnet = 'magnet:?xt=urn:btih:%s&%s' % (h, '&'.join('tr=' + t for t in TRACKERS))
            url = self._resolve_core({'rd': {'hash': h, 'idx': idx}}, want, magnet, ahead=run, key=self.link_key(cand),
                                     no_add=not cand.get('rd_cached'))
            self._resolved_put(rkey, url, self.PREP_TTL)
            return True
        except Exception as exc:                          # says nothing to the viewer: the press asks by itself
            self.log('rd: not prepared: %s' % type(exc).__name__)
            return False
        finally:
            run['ev'].set()

    # ------------------------------------------------------------------ V10 P3: a hash row through linkcore.rd_drive
    def _have(self, h):
        """a finished torrent of this hash: one this device keeps (journal), else one of the account's list (at most
        OWNED_TTL old; borrowed: used, never deleted) -> its id or ''"""
        h, t = str(h or '').lower(), time.time()
        if self._j_on():
            mine = [(r.get('ts') or 0, k) for k, r in list(self._j_load().items())
                    if r.get('hash') == h and r.get('st') in ('in_use', 'ready') and (r.get('until') or 0) > t]
            if mine:
                return max(mine)[1]
        own = getattr(self, '_owned', None)
        return getattr(self, '_owned_ids', {}).get(h, '') if own and own[0] > t else ''

    def second(self, cand, want=None):
        """V10 P6 (flag `race`): the next link of a press whose link gives no byte; prepare()'s rules, not its flag.
        -> {'ready': bool, 'mine': this call resolved it}"""
        had = bool(self._resolved_get(self._resolved_key(cand or {}, want)))
        ok = had or self.prepare(cand, want, race=True)
        return {'ready': bool(ok), 'mine': bool(ok and not had)}

    def _resolve_core(self, cand, want, magnet, ahead=None, key='', no_add=False):
        ref = cand.get('rd') or {}
        started, jon, mine = time.time(), self._j_on(), ['']
        prio = 'pre' if ahead else 'press'

        def call(a):
            io['last'] = None                             # only the request that ended the run explains it
            if a['do'] == 'add':
                return self._add(magnet, ref['hash'], prio=prio)
            if a['do'] == 'info':
                return self.api('GET', '/torrents/info/%s' % a['id'], prio=prio)
            if a['do'] == 'select':
                return self.api('POST', '/torrents/selectFiles/%s' % a['id'], {'files': a['files']}, prio=prio)
            return self.api('POST', '/unrestrict/link', {'link': a['link']}, prio=prio)

        def on_add(tid):
            mine[0] = tid
            if jon:
                self._j_add(tid, ref['hash'], key or self.link_key(cand))

        def err_code(exc):
            st, rc = getattr(exc, 'status', None), getattr(exc, 'rd_code', None)
            return linkcore.rd_error(rc, st) if st or rc else 'error'
        io = {'call': call, 'sleep': lambda ms: time.sleep(ms / 1000.0), 'now': lambda: int(time.time() * 1000),
              'on_add': on_add, 'err_code': err_code, 'aborted': lambda: getattr(self, '_cancel_at', 0) >= started or bool(ahead and ahead['stop'])}
        played = False
        try:
            have = self._have(ref['hash'])
            act = linkcore.rd_drive(io, {'hash': ref['hash'], 'have': {'id': have} if have else None, 'want': want or {},
                                         'hint': {'fileIdx': ref.get('idx')}, 'noAdd': bool(no_add)})
            if act['do'] == 'done':
                if io['aborted']():
                    raise RDError('aborted')
                played = True
                if ahead and mine[0]:                     # (a kept or borrowed torrent stays what it is)
                    self._j_write(lambda j: j.get(mine[0], {}).update(pre=ahead['key']))
                    self._j_ready(mine[0])
                elif not ahead and jon and act['id'] in self._j_load():
                    self._j_use(act['id'])
                return act['url']
            if act['error'] != 'aborted' and isinstance(io.get('last'), RDError):
                raise io['last']                          # RD's own words: dead_for and the messages know them
            e, why = act['error'], act.get('why') or ''
            raise RDError('no video in torrent' if why == 'no_video'
                          else 'pack_no_match: this episode is not in the torrent' if e == 'pack_no_match'
                          else 'file_mismatch: the file of this row is another episode' if e == 'file_mismatch'
                          else 'no link' if why == 'no_link' else 'empty torrent' if why == 'nofile'
                          else 'not cached at Real-Debrid' if e in ('rd_notcached', 'rd_dead', 'timeout')
                          else 'add failed' if why == 'add' else e)
        finally:
            if mine[0] and not played:                    # every exit that does not play deletes what it added
                try:
                    if jon:
                        self._j_drop(mine[0])
                    else:
                        self.api('DELETE', '/torrents/delete/%s' % mine[0])
                except Exception:
                    pass

    def _resolve(self, cand, want=None, wait=8.0):
        ref = cand.get('rd') or {}
        url = cand.get('url')
        if url:                                           # Torrentio link: it redirects to the RD download link
            r = None
            for n in (0, 1):                                  # RD start: one more try after no answer / 429 / 5xx
                try:
                    r = self.http.get(url, allow_redirects=False, timeout=min(self.timeout, 8), stream=True)
                    r.close()
                except requests.RequestException as exc:
                    if n:
                        raise RDError('network: %s' % type(exc).__name__)
                    time.sleep(0.3)
                    continue
                if n or not (r.status_code == 429 or r.status_code >= 500):
                    break
                time.sleep(1.0)
            loc = r.headers.get('Location') or ''
            # 6.7.2: a redirect to the add-on's own stand-in video is a failure (the caller tries the next link)
            if loc.startswith('http') and placeholder_why(url, loc):
                low = loc.lower()
                # 10.0.5: a stand-in about the ACCOUNT (limit, block, refused token) or "still downloading" is not a dead link:
                # no 3-day mark (the web twin: rdv.js PH_NAMES)
                if re.search(r'(limits?_exceeded|blocked_access|failed_access|ip_not_allowed|access_denied)', low):
                    raise RDError('network: account stand-in (%s)' % ('limit' if 'limit' in low else 'access'))
                if re.search(r'(being[_-]?downloaded|downloading|caching|not[_-]?cached)', low) and 'infring' not in low:
                    raise RDError('not cached (add-on stand-in)')
                raise RDError('placeholder video (%s)' % ('infringing' if 'infring' in low else 'add-on'))
            if r.status_code in (301, 302, 303, 307, 308) and loc.startswith('http') and 'failed' not in loc.lower():
                # 6.7.5 (D6): the size question (one HEAD). At a debrid service's own file its only use is "a few MB
                # where the list promised a film" - so with no promised size it is not asked at all, and with one
                # it gets 1.5 s instead of 4 (no answer = not known = fine, as before)
                at_debrid = self.download_host(loc)
                if at_debrid and int(cand.get('size') or 0) <= 200 * MB:
                    return loc
                if self._tiny(url, loc, cand, limit=1.5 if at_debrid else 4):
                    raise RDError('placeholder video (tiny file)')
                return loc
            if 'infring' in loc.lower():
                raise RDError('infringing_file')
            if r.status_code in (200, 206):
                if self._tiny(url, None, cand, r.headers):
                    raise RDError('placeholder video (tiny file)')
                return url
            if r.status_code == 429 or r.status_code >= 500:     # 6.1.7: busy for a moment - not a dead link
                raise RDError('network: http %d' % r.status_code)
            raise RDError('link refused (%s)' % r.status_code)
        if ref.get('torrent'):                            # a torrent of the account
            info = self.api('GET', '/torrents/info/%s' % ref['torrent'])
            files = [(f['id'], f.get('path'), f.get('bytes') or 0) for f in info.get('files') or [] if f.get('selected')]
            links = info.get('links') or []
            if self._match_on() and any(VIDEO.search(f[1] or '') for f in files):
                # a torrent of the account opened without an episode plays its main file, as before
                chosen = self._match(files, want if linkcore.is_episode(want) or linkcore.is_film(want) else {'type': 'movie'})
            else:
                chosen = self._pick(files, want)
            if not chosen or not links:
                raise RDError('empty torrent')
            pos = [f[0] for f in files].index(chosen[0]) if len(links) == len(files) else 0
            return self.unrestrict(links[min(pos, len(links) - 1)])
        if ref.get('hash'):                               # an index entry without the key: add, select, check cache
            magnet = 'magnet:?xt=urn:btih:%s&%s' % (ref['hash'], '&'.join('tr=' + t for t in TRACKERS))
            if self._core_on():
                return self._resolve_core(cand, want, magnet)
            started, jon = time.time(), self._j_on()      # V10 P2: the journal and rd_cancel
            tid = self._add(magnet, ref['hash']).get('id')
            if not tid:
                raise RDError('add failed')
            if jon:
                self._j_add(tid, ref['hash'], self.link_key(cand))
            info = {}
            played = False
            try:
                if jon:
                    self._cancelled(started)
                info = self.api('GET', '/torrents/info/%s' % tid)
                end = time.time() + 4
                n = 0
                while info.get('status') == 'magnet_conversion' and time.time() < end:
                    self._pause(n)                # 6.7.5: 0.3 s (was 0.5)
                    n += 1
                    if jon:
                        self._cancelled(started)
                    info = self.api('GET', '/torrents/info/%s' % tid)
                files = [(f['id'], f.get('path'), f.get('bytes') or 0) for f in info.get('files') or []]
                idx = ref.get('idx')
                chosen = None
                if self._match_on() and any(VIDEO.search(f[1] or '') for f in files):
                    chosen = self._match(files, want, {'fileIdx': idx})
                elif idx is not None and 0 <= int(idx) < len(files):
                    chosen = files[int(idx)]
                chosen = chosen or self._pick(files, want)
                if not chosen:
                    raise RDError('no video in torrent')
                self.api('POST', '/torrents/selectFiles/%s' % tid, {'files': str(chosen[0])})
                sel_t = time.time()
                end = time.time() + wait
                n = 0
                while True:
                    if jon:
                        self._cancelled(started)
                    info = self.api('GET', '/torrents/info/%s' % tid)
                    if info.get('status') == 'downloaded' and info.get('links'):
                        url = self.unrestrict(info['links'][0])
                        if jon:
                            self._cancelled(started)
                            played = True
                            self._j_use(tid)
                        return url
                    if info.get('status') in ('error', 'magnet_error', 'virus', 'dead') or time.time() > end:
                        raise RDError('not cached at Real-Debrid')
                    # 9.4.2: a cached torrent turns 'downloaded' at once; queued/downloading means a real download -
                    # fail fast so the next link starts (the torrent is deleted below), as Telegram parts do
                    if info.get('status') in ('queued', 'downloading', 'compressing', 'uploading') and                             time.time() > sel_t + self.NOT_CACHED_S:
                        raise RDError('not cached at Real-Debrid')
                    self._pause(n)                # 6.7.5: a cached torrent is ready within a second - 0.3 s (was 0.7)
                    n += 1
            except Exception:
                if jon:                           # V10 P2: every exit that does not play deletes what it added
                    if not played:
                        self._j_drop(tid)
                    raise
                try:                              # nothing half-added stays in the account
                    if not (info.get('status') == 'downloaded'):
                        self.api('DELETE', '/torrents/delete/%s' % tid)
                except Exception:
                    pass
                raise
        raise RDError('nothing to play')
