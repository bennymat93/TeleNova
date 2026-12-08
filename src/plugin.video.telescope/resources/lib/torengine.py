# -*- coding: utf-8 -*-
"""7.2 (4יב): the torrent engines the USER installed - nothing is bundled.

Order (setting torrent_engine = auto): Torrest (its local HTTP API -> an http://127.0.0.1 url that can be range-
checked and that the AI subtitles read) > TorrServer (the user's url) > Elementum (plugin hand-off: no check, no
range check, AI subtitles only once Kodi plays an http url).

The API paths below follow the engines' public docs and are NOT verified against a live engine here:
  Torrest     POST /add/magnet?uri=..&ignore_duplicate=true, GET /torrents/<h>/files, GET /torrents/<h>/status,
              GET /torrents/<h>/files/<i>/serve, GET /torrents/<h>/remove?delete=true ; port = its 'port' setting
  TorrServer  GET /echo, GET /stream?link=<magnet>&index=<i+1>&stat, GET /stream/<name>?link=<h>&index=<i+1>&play,
              POST /torrents {"action": "rem", "hash": h}
  Elementum   plugin://plugin.video.elementum/play?uri=<magnet>

Kodi is reached only through the injected has_addon / addon_setting callables, so this file is unit-tested
(qa/t_torrent.py) with fakes. Python 3.8."""
import json
import os
import threading
import time

try:
    from urllib.parse import quote
    import urllib.request as _ur
except ImportError:                                  # pragma: no cover
    from urllib import quote                          # noqa
    import urllib2 as _ur                             # noqa

from . import torrent

TORREST_ID = 'plugin.video.torrest'
ELEMENTUM_ID = 'plugin.video.elementum'
TORREST_PORT = 61235                                 # its default (not verified); its own setting wins


class EngineError(Exception):
    pass


# 7.2 fix: torrents this add-on opened for PLAYBACK ({hash: time}), kept in a small file in the profile so the
# service's list check (another process) never removes one that is playing, and the next play can apply
# torrent_keep=delete to the ones played before. Set by the callers (router / sources); None = in memory only.
STATE = None
_MEM = {}


def played():
    if not STATE:
        return dict(_MEM)
    try:
        with open(STATE, 'r') as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except Exception:
        return {}


def _save(d):
    if not STATE:
        _MEM.clear()
        _MEM.update(d)
        return
    try:
        tmp = STATE + '.tmp'
        with open(tmp, 'w') as f:
            json.dump(d, f)
        os.replace(tmp, STATE)
    except Exception:
        pass


def mark_played(h):
    d = played()
    d[h.lower()] = int(time.time())
    _save(d)


def is_played(h):
    return (h or '').lower() in played()


def cleanup(eng, keep='delete', current=None, later=False):
    """torrent_keep: 'delete' -> the torrents played before (not `current`) are removed from the engine with their
    data; 'keep' -> left as they are. -> the hashes removed.
    later (V10 P8): the engine is told in a thread - the press does not wait for it."""
    d = played()
    cur = (current or '').lower()
    if keep != 'delete' or eng is None:
        return []

    def tell(hashes):
        for x in hashes:
            try:
                eng.drop(x)
            except Exception:
                pass
    gone = [h for h in d if h != cur]
    if not later:
        tell(gone)
    _save(dict((h, v) for h, v in d.items() if h == cur))
    if later and gone:
        threading.Thread(target=tell, args=(gone,)).start()
    return gone


def chosen_idx(row):
    """the file the check verified (row['p2p']['idx']), else the stream's fileIdx, else None"""
    p = (row or {}).get('p2p') or {}
    if p.get('idx') is not None:
        try:
            return int(p['idx'])
        except (TypeError, ValueError):
            pass
    return ((row or {}).get('torrent') or {}).get('idx')


def http_json(method, url, body=None, timeout=5):
    data = json.dumps(body).encode('utf-8') if body is not None else None
    req = _ur.Request(url, data=data, method=method, headers={'User-Agent': 'TeleNova', 'Content-Type': 'application/json'})
    r = _ur.urlopen(req, timeout=timeout)
    try:
        raw = r.read()
    finally:
        r.close()
    try:
        return json.loads(raw.decode('utf-8') or 'null')
    except ValueError:
        return raw.decode('utf-8', 'replace')


# V10 P8 (flag p2p): TorrServer swarms of verified rows stay connected for a while after the check, so the press finds
# them warm: {hash: timer}. Not on Torrest: a torrent left in it by a Kodi that closed would stay there for good.
KEEP_S = 120
_KEPT = {}


def keep_swarm(eng, h):
    def bye():
        _KEPT.pop(h, None)
        if not is_played(h):
            eng.drop(h)
    old = _KEPT.pop(h, None)
    if old is not None:
        old.cancel()
    t = _KEPT[h] = threading.Timer(KEEP_S, bye)
    t.daemon = True
    t.start()


def forget(h):
    d = played()
    if d.pop((h or '').lower(), None) is not None:
        _save(d)


def press_check(eng, row, want=None):
    """V10 P8: a row pressed before it was checked: metadata within 8 s and a connected peer, else EngineError(why).
    Few seeds or another size do not stop the viewer's own choice. -> the row to open"""
    if eng.name == 'elementum' or torrent.verified(row):
        return row
    h = row['torrent']['hash']
    had = is_played(h) or eng.has(h)
    mark_played(h)                       # the check itself leaves the torrent for the player
    t0 = time.time()
    v = eng.check(row, want, deadline=torrent.META_V10_S)
    if v.get('why') == 'no_peers' and time.time() - t0 < 0.5:      # metadata the engine already had: its peers connect now
        time.sleep(1.5)
        v = eng.check(row, want, deadline=torrent.META_V10_S)
    if v.get('state') != 'verified' and v.get('why') not in ('seeds', 'size_mismatch', 'pieces_missing'):
        if not had:
            forget(h)
            eng.drop(h)
        raise EngineError(v.get('why') or 'engine_error')
    return dict(row, p2p=v)


class Torrest(object):
    name = 'torrest'

    def __init__(self, base, http=http_json):
        self.base, self.http = base.rstrip('/'), http

    def alive(self):
        try:
            self.http('GET', self.base + '/status', timeout=2)
            return True
        except Exception:
            return False

    def has(self, h):
        """is this torrent already in the engine (the user's own, or one playing)?"""
        try:
            st = self.http('GET', '%s/torrents/%s/status' % (self.base, h), timeout=2)
            return bool(st) and not (isinstance(st, dict) and st.get('error'))
        except Exception:
            return False

    def _add(self, row):
        mag = torrent.magnet(row['torrent'])
        self.http('POST', '%s/add/magnet?uri=%s&ignore_duplicate=true' % (self.base, quote(mag, safe='')), timeout=5)
        return row['torrent']['hash']

    def _files(self, h, deadline, sleep=time.sleep, clock=time.time):
        end = clock() + deadline
        while True:
            try:
                files = self.http('GET', '%s/torrents/%s/files' % (self.base, h), timeout=3)
            except Exception:
                files = None
            if files or clock() >= end:
                return files
            sleep(0.5)

    def check(self, row, want=None, deadline=torrent.META_S, sleep=time.sleep, clock=time.time):
        h = row['torrent']['hash']
        mine = is_played(h) or self.has(h)      # the user's own / a playing torrent: looked at, never removed
        if not mine:
            self._add(row)
        try:
            files = self._files(h, deadline, sleep, clock)
            if not files:
                return torrent.rejected('no_metadata')
            st = self.http('GET', '%s/torrents/%s/status' % (self.base, h), timeout=3) or {}
            meta = {'files': [{'name': f.get('name') or f.get('path') or '', 'size': f.get('length') or f.get('size') or 0}
                              for f in files if isinstance(f, dict)],
                    'peers': st.get('peers') or st.get('total_peers') or 0,
                    'seeds': st.get('seeders') or st.get('seeds') or st.get('total_seeders') or 0, 'pieces': None}
            return torrent.verdict(meta, row, want)
        finally:
            if not mine and not is_played(h):       # re-read: a play may have started meanwhile
                self.drop(h)            # the check downloads nothing and keeps nothing

    def open(self, row, want=None, sleep=time.sleep, clock=time.time):
        h = row['torrent']['hash']
        mark_played(h)                  # before the add: a late list check never removes it
        self._add(row)
        idx = chosen_idx(row)
        if idx is None:
            files = self._files(h, torrent.META_S, sleep, clock) or []
            idx, f = torrent.pick_file([{'name': x.get('name') or x.get('path'), 'size': x.get('length') or x.get('size')}
                                        for x in files if isinstance(x, dict)], row, want)
            if idx is None:
                raise EngineError(f)
        return '%s/torrents/%s/files/%d/serve' % (self.base, h, idx)

    def drop(self, h):
        try:
            self.http('GET', '%s/torrents/%s/remove?delete=true' % (self.base, h), timeout=3)
        except Exception:
            pass

    def apply(self, cfg):
        """torrent_up_kbps -> Torrest's upload_rate_limit (bytes/s; GET /settings/get + POST /settings/set, from its
        public API, NOT verified on a live engine). Its cache is its own add-on setting: not changed here."""
        try:
            sets = self.http('GET', self.base + '/settings/get', timeout=3)
            if not isinstance(sets, dict):
                return False
            old, sets = sets, dict(sets, upload_rate_limit=int(cfg.get('torrent_up_kbps') or 0) * 1000 // 8)
            if sets == old:
                return True
            self.http('POST', self.base + '/settings/set', sets, timeout=3)
            return True
        except Exception:
            return False


class TorrServer(object):
    name = 'torrserver'

    def __init__(self, base, http=http_json):
        self.base, self.http = base.rstrip('/'), http

    def alive(self):
        try:
            self.http('GET', self.base + '/echo', timeout=2)
            return True
        except Exception:
            return False

    def has(self, h):
        try:
            st = self.http('POST', self.base + '/torrents', {'action': 'get', 'hash': h}, timeout=2)
            return isinstance(st, dict) and bool(st.get('hash'))
        except Exception:
            return False

    def check(self, row, want=None, deadline=torrent.META_S, **_):
        mag = quote(torrent.magnet(row['torrent']), safe='')
        idx = row['torrent'].get('idx')
        h = row['torrent']['hash']
        mine = h in _KEPT or is_played(h) or self.has(h)
        out = None
        try:
            st = self.http('GET', '%s/stream?link=%s&index=%d&stat' % (self.base, mag, (idx or 0) + 1),
                           timeout=deadline) or {}
            files = st.get('file_stats') or []
            meta = {'files': [{'name': f.get('path') or '', 'size': f.get('length') or 0} for f in files if isinstance(f, dict)],
                    'peers': st.get('active_peers') or st.get('total_peers') or 0,
                    'seeds': st.get('connected_seeders') or 0, 'pieces': None}
            out = torrent.verdict(meta, row, want)
            return out
        except Exception as e:
            return torrent.rejected('no_metadata', err=str(e)[:60])
        finally:
            if not mine and not is_played(h):
                if out and out.get('state') == 'verified' and torrent.v10():
                    keep_swarm(self, h)
                else:
                    self.drop(h)

    def open(self, row, want=None):
        t = row['torrent']
        mark_played(t['hash'])
        idx = chosen_idx(row) or 0
        name = quote((row.get('file') or 'video.mkv').split('/')[-1], safe='')
        return '%s/stream/%s?link=%s&index=%d&play' % (self.base, name, t['hash'], idx + 1)

    def drop(self, h):
        try:
            self.http('POST', self.base + '/torrents', {'action': 'rem', 'hash': h}, timeout=3)
        except Exception:
            pass

    def apply(self, cfg):
        """torrent_up_kbps / torrent_cache_mb -> TorrServer's own settings (UploadRateLimit in KB/s, CacheSize in
        bytes; field names from its public API, NOT verified on a live server). -> True when sent."""
        try:
            sets = self.http('POST', self.base + '/settings', {'action': 'get'}, timeout=3)
            if not isinstance(sets, dict):
                return False
            old, sets = sets, dict(sets, UploadRateLimit=int(cfg.get('torrent_up_kbps') or 0) // 8,
                             CacheSize=int(cfg.get('torrent_cache_mb') or 0) * 1024 * 1024)
            if sets == old:             # V10 P8: a 'set' restarts the server's torrents: only when something changed
                return True
            self.http('POST', self.base + '/settings', {'action': 'set', 'sets': sets}, timeout=3)
            return True
        except Exception:
            return False


class Elementum(object):
    name = 'elementum'

    def alive(self):
        return True

    def check(self, row, want=None, **_):
        return torrent.pending('p2p_unchecked')        # a hand-off has no check: shown, never auto-played

    def open(self, row, want=None):
        return 'plugin://%s/play?uri=%s' % (ELEMENTUM_ID, quote(torrent.magnet(row['torrent']), safe=''))

    def drop(self, h):
        pass

    def apply(self, cfg):
        return False                # Elementum keeps its own settings


def detect(pref, has_addon, addon_setting=None, server_url='', http=http_json):
    """-> the engine object to use, or None. pref: torrent_engine; has_addon(id) -> bool
    (System.HasAddon); addon_setting(id, key) -> str."""
    pref = pref if pref in torrent.ENGINES else 'auto'

    def torrest():
        if not has_addon(TORREST_ID):
            return None
        port = TORREST_PORT
        try:
            port = int((addon_setting and addon_setting(TORREST_ID, 'port')) or TORREST_PORT)
        except (TypeError, ValueError):
            pass
        e = Torrest('http://127.0.0.1:%d' % port, http)
        return e if e.alive() else None

    def torrserver():
        if not torrent.valid_server(server_url):
            return None
        e = TorrServer(server_url, http)
        return e if e.alive() else None

    def elementum():
        return Elementum() if has_addon(ELEMENTUM_ID) else None
    order = {'torrest': [torrest], 'torrserver': [torrserver], 'elementum': [elementum]}.get(
        pref, [torrest, torrserver, elementum])
    for f in order:
        try:
            e = f()
        except Exception:
            e = None
        if e:
            return e
    return None


def check_rows(rows, eng, cfg, vpn=None, want=None, top=torrent.CHECK_TOP, total=torrent.TOTAL_S, clock=time.time):
    """sets row['p2p'] on every torrent row: the gate first (no swarm is touched before it), then at most `top`
    rows are checked, one swarm at a time, within `total` seconds; the rest are 'p2p_unchecked'."""
    tors = [r for r in rows or [] if r.get('backend') == 'torrent']
    why = torrent.gate(cfg, eng.name if eng else None, vpn)
    if why:
        for r in tors:
            r['p2p'] = torrent.pending(why)
        return 0
    if torrent.v10():                   # V10 P8: the (at most 3) swarms side by side, 8 s each
        def one(r):
            try:
                v = eng.check(r, want, deadline=torrent.META_V10_S)
            except Exception as e:
                v = torrent.rejected('engine_error', err=str(e)[:60])
            r['p2p'] = dict(v, eng=eng.name, at=int(time.time()))
        for r in tors[top:]:
            r['p2p'] = torrent.pending('p2p_unchecked')
        ts = [threading.Thread(target=one, args=(r,), daemon=True) for r in tors[:top]]
        for t in ts:
            t.start()
        for t in ts:
            t.join(total)
        return len(ts)
    end, n = clock() + total, 0
    for r in tors:
        if n >= top or clock() >= end:
            r['p2p'] = torrent.pending('p2p_unchecked')
            continue
        n += 1
        try:
            r['p2p'] = eng.check(r, want, deadline=max(1, min(torrent.META_S, end - clock())))
        except Exception as e:
            r['p2p'] = torrent.rejected('engine_error', err=str(e)[:60])
        r['p2p']['eng'] = eng.name
        r['p2p']['at'] = int(time.time())
    return n


def vpn_present():
    """local heuristic: a tunnel-looking interface. None when this Python cannot list interfaces."""
    try:
        import socket
        return torrent.vpn_from_ifaces([n for _, n in socket.if_nameindex()])
    except Exception:
        return None
