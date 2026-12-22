# -*- coding: utf-8 -*-
"""Continue watching on Kodi: the twin of the web's marks.js (TNMarks) and of the sync's per-video merge of bn_marks
(websync.js marksMerge / marksCopy / mkAhead). Owner's ask, 16-17/12; the web is the reference, line by line.

  * Mark (the BN player's bookmark button, NotifyAll(plugin.video.nova,mark_now) -> service.py) marks the video now: a
    stop at the current time, and the video joins Continue watching. From then on it is TRACKED: every later stop moves
    the lock to that stop.
  * A stop: the player is closed before the end credits (and did not close by itself at the end), or playback stays
    paused for exactly 15 minutes (a timer that starts at the pause, is cancelled by play, fires once). Mark is a stop too.
  * The lock = where the NEXT playback starts (from Continue watching or from the normal page: the BN ladder's start
    place). Used once: when that playback really starts (onAVStarted) it is consumed; the next stop sets a new one.
  * The end: the player closes once the end credits started, or the video ended -> out of Continue watching, the mark
    cleared; its History (every stop + a "finished" line) moves to the outbox (out) for Google Drive and leaves History.
  * End credits: the credits segment the player knows (chapters / learned skips) when it lies in the second half;
    else the app's "watched" rule (under 3 minutes left or 95 % in), never earlier than 80 %.

Storage: bn_marks.json in the add-on profile, the web's own shape {v: 1, u: {<user id>: {items, hist, gone, out, sent}}}
(the user ids are the sync's). It travels in the account's sync document, section "web", key bn_marks - the very
value the browsers and the app write (autosync.bridge_marks). Times: ms (at, ch, added, first, last, done, gone, sent);
places: whole seconds (t, d, lock). Pure: no Kodi import (src/qa/t_marks_kodi.py)."""
import json
import math
import time

KEY_FILE = 'bn_marks.json'
PEND_PROP = 'bn_marks_pend'          # Window(home) property: a History row's "play from here" (one start, 10 minutes)
PAUSE_S = 15 * 60
PAUSE_MS, PEND_MS = PAUSE_S * 1000, 10 * 60 * 1000
MAX_HIST, HIST_CHARS, MAX_STOPS, SAME, MAX_GONE = 5000, 1200000, 50, 2, 300
MAX_OUT, OUT_CHARS, MAX_SENT = 1000, 400000, 300
WHY = ('mark', 'close', 'pause')
# websync.js: the copy that travels
MAXJ = 65536
MK_CAP, MK_STOPS, MK_GONE_MS, MK_GONE_N = MAXJ - 2048, 50, 120 * 86400000, 300
MK_STEPS = ((200, 12, 10 ** 9), (120, 6, 10 ** 9), (80, 3, 10 ** 9), (60, 1, 10 ** 9), (30, 1, 10 ** 9), (10, 1, 10 ** 9),
            (0, 0, 10 ** 9), (0, 0, 60), (0, 0, 25), (0, 0, 10))


# ---------------------------------------------------------------- plain logic (marks.js)
def num(x):
    """JS num(): a positive finite number, else 0"""
    if isinstance(x, bool):
        x = 1 if x else 0
    try:
        v = float(x)
    except (TypeError, ValueError):
        return 0
    if not (v > 0) or math.isinf(v) or math.isnan(v):
        return 0
    return int(v) if v == int(v) else v


def _rnd(x):
    """JS Math.round"""
    return int(math.floor(float(x) + 0.5))


def is_dict(x):
    return isinstance(x, dict)


def _jlen(v):
    return len(json.dumps(v, ensure_ascii=False, separators=(',', ':')))


def _nz(x):
    """Number(x) || 0 (a negative stays)"""
    try:
        v = float(x)
    except (TypeError, ValueError):
        return 0
    if math.isnan(v) or math.isinf(v):
        return 0
    return int(v) if v == int(v) else v


def credits_at(dur, segs):
    """the second at which the end credits start"""
    d = num(dur)
    if not d:
        return 0
    c = sorted([g for g in (segs if isinstance(segs, list) else [])
                if is_dict(g) and g.get('kind') == 'credits' and num(g.get('start')) >= d * 0.5 and num(g.get('start')) < d],
               key=lambda g: g.get('start'))
    if c:
        return _nz(c[0].get('start'))
    return max(d * 0.8, min(d - 180, d * 0.95))


def finished(pos, dur, segs, ended):
    """the viewing reached its end: the video ended by itself, or it stopped inside the end credits"""
    return bool(ended) or (num(dur) > 0 and _nz(pos) >= credits_at(dur, segs))


def blank():
    return {'items': {}, 'hist': {}, 'gone': {}, 'out': {}, 'sent': {}}


def norm(st):
    o = st if is_dict(st) else {}
    return {k: (o.get(k) if is_dict(o.get(k)) else {}) for k in ('items', 'hist', 'gone', 'out', 'sent')}


def facts(info):
    """what is kept to draw and reopen a video (nothing else of the player's request)"""
    m = info.get('meta') if is_dict(info.get('meta')) else {}
    h = info.get('history') if is_dict(info.get('history')) else {}
    meta = {}
    for k in ('type', 'id', 'imdb', 'season', 'episode', 'year', 'title', 'original'):
        if m.get(k) is not None and not isinstance(m.get(k), (dict, list)):
            meta[k] = m[k]
    entry = {'key': str(info.get('key'))}
    for k in ('label', 'thumb', 'play', 'fanart'):
        if isinstance(h.get(k), str) and h.get(k):
            entry[k] = h[k]
    return {'title': str(info.get('title') or entry.get('label') or info.get('key')), 'sub': str(info.get('sub') or ''),
            'poster': str(info.get('poster') or entry.get('thumb') or ''),
            'release': m['release'][:200] if isinstance(m.get('release'), str) else '', 'meta': meta, 'entry': entry}


def trim_hist(st, chars=None):
    lim = chars or HIST_CHARS
    ks = sorted(st['hist'].keys(), key=lambda k: (st['hist'].get(k) or {}).get('last') or 0)     # oldest first
    n, size = len(ks), _jlen(st['hist'])
    for k in ks:
        if n <= MAX_HIST and size <= lim:
            break
        if st['items'].get(k):
            continue                                # still in Continue watching: stays
        size -= _jlen(st['hist'][k]) + _jlen(k) + 2
        del st['hist'][k]
        n -= 1


def tomb(st, key, now):
    if not is_dict(st.get('gone')):
        st['gone'] = {}
    st['gone'][key] = now
    ks = list(st['gone'].keys())
    if len(ks) > MAX_GONE:
        for k in sorted(ks, key=lambda k: -_nz(st['gone'][k]))[MAX_GONE:]:
            del st['gone'][k]


def add_stop(st, info, why, now):
    """a stop at info['pos']: the video is (or stays) in Continue watching, its lock moves here, History gets the stop.
    The same place as the last stop (within 2 s) is not written twice. -> st"""
    key = str(info.get('key'))
    pos = max(0, _rnd(_nz(info.get('pos'))))
    d = _rnd(num(info.get('dur')))
    f, old = facts(info), st['items'].get(key) or {}
    it = dict(old)
    it.update({'key': key, 'title': f['title'], 'sub': f['sub'], 'poster': f['poster'] or old.get('poster') or '',
               'release': f['release'] or old.get('release') or '', 'meta': f['meta'], 'entry': f['entry'], 'lock': pos,
               't': pos, 'd': d or old.get('d') or 0, 'at': now, 'ch': now, 'added': old.get('added') or now})
    st['items'][key] = it
    h = st['hist'].get(key) or {'key': key, 'stops': [], 'done': 0, 'first': now}
    h.update({'title': f['title'], 'sub': f['sub'], 'poster': f['poster'] or h.get('poster') or '', 'meta': f['meta'],
              'entry': f['entry'], 'last': now, 'done': 0})
    stops = h.get('stops') if isinstance(h.get('stops'), list) else []
    prev = stops[-1] if stops else None
    if not (prev and not prev.get('end') and abs(_nz(prev.get('t')) - pos) <= SAME):
        stops.append({'t': pos, 'd': d, 'why': why if why in WHY else 'close', 'at': now})
    h['stops'] = stops[-MAX_STOPS:]
    st['hist'][key] = h
    trim_hist(st)
    return st


def join_stops(a, b):
    seen, out = set(), []
    for x in (a if isinstance(a, list) else []) + (b if isinstance(b, list) else []):
        if not is_dict(x):
            continue
        k = (num(x.get('at')), num(x.get('t')), x.get('why') or '', 1 if x.get('end') else 0)
        if k not in seen:
            seen.add(k)
            out.append(x)
    return sorted(out, key=lambda p: num(p.get('at')))[-MAX_STOPS * 2:]


def trim_out(st, chars=None):
    lim = chars or OUT_CHARS
    ks = sorted(st['out'].keys(), key=lambda k: num((st['out'].get(k) or {}).get('done')))
    n, size = len(ks), _jlen(st['out'])
    for k in ks:
        if n <= MAX_OUT and size <= lim:
            break
        size -= _jlen(st['out'][k]) + _jlen(k) + 2
        del st['out'][k]
        n -= 1


def outbox(st):
    """every finished History entry (here, or from another device's copy) -> the outbox; one Drive already has -> gone"""
    if not is_dict(st.get('out')):
        st['out'] = {}
    if not is_dict(st.get('sent')):
        st['sent'] = {}
    for k in list(st['hist'].keys()):
        h = st['hist'][k]
        if not is_dict(h) or not (num(h.get('done')) > 0) or st['items'].get(k):
            continue
        del st['hist'][k]
        if num(st['sent'].get(k)) >= num(h.get('done')):
            continue
        o = st['out'].get(k) if is_dict(st['out'].get(k)) else None
        if not o:
            st['out'][k] = h
            continue
        base = o if num(o.get('done')) > num(h.get('done')) else h
        firsts = [x for x in (num(o.get('first')), num(h.get('first'))) if x]
        e = dict(base)
        e.update({'first': min(firsts) if firsts else base.get('first'), 'stops': join_stops(o.get('stops'), h.get('stops'))})
        st['out'][k] = e
    trim_out(st)
    return st


def archived(st, entries):
    """Drive took these entries: out of the outbox (unless the video was finished again since), remembered in sent"""
    if not is_dict(st.get('out')):
        st['out'] = {}
    if not is_dict(st.get('sent')):
        st['sent'] = {}
    for e in entries if isinstance(entries, list) else []:
        if not is_dict(e) or e.get('key') is None:
            continue
        k, d = str(e['key']), num(e.get('done'))
        if d > num(st['sent'].get(k)):
            st['sent'][k] = d
        if is_dict(st['out'].get(k)) and num(st['out'][k].get('done')) <= d:
            del st['out'][k]
    ks = list(st['sent'].keys())
    if len(ks) > MAX_SENT:
        for k in sorted(ks, key=lambda k: -num(st['sent'][k]))[MAX_SENT:]:
            del st['sent'][k]
    return st


def finish(st, key, now):
    """the end of the viewing: out of Continue watching, the mark cleared; its History goes to the outbox"""
    key = str(key)
    it = st['items'].pop(key, None)
    if it:
        tomb(st, key, _nz(now) or int(time.time() * 1000))
    h = st['hist'].get(key)
    if h:
        h['done'] = now
        h['last'] = now
        d = (it.get('d') or 0) if it else 0
        h['stops'] = ((h.get('stops') if isinstance(h.get('stops'), list) else []) +
                      [{'t': d, 'd': d, 'why': 'end', 'end': True, 'at': now}])[-MAX_STOPS:]
    return outbox(st)


def remove(st, key, now=None):
    key = str(key)
    if st['items'].get(key):
        tomb(st, key, _nz(now) or int(time.time() * 1000))
    st['items'].pop(key, None)
    return st


def restore(st, it, now=None):
    """Undo of a removal: the item back, newer than its tombstone"""
    key = str(it.get('key'))
    x = dict(it)
    x['ch'] = _nz(now) or int(time.time() * 1000)
    st['items'][key] = x
    if is_dict(st.get('gone')):
        st['gone'].pop(key, None)
    return st


def lock_of(st, key):
    it = st['items'].get(str(key))
    return {'t': it['lock'], 'd': it.get('d') or 0} if is_dict(it) and _nz(it.get('lock')) > 0 else None


def newer_stop(it, r):
    """11.14.0 (owner: "the moment playback stopped is always the strongest"): a resume point saved after the item's
    last stop wins over the lock. r = {t, d, at (ms)} or None"""
    return bool(is_dict(it) and is_dict(r) and num(r.get('t')) > 0 and num(r.get('at')) > num(it.get('at')))


def place_of(it, r=None):
    it = it if is_dict(it) else {}
    if newer_stop(it, r):
        return {'t': _rnd(num(r.get('t'))), 'd': _rnd(num(r.get('d'))) or num(it.get('d'))}
    return {'t': it['lock'] if _nz(it.get('lock')) > 0 else num(it.get('t')), 'd': num(it.get('d'))}


def resume_ok(r):
    return r if is_dict(r) and num(r.get('t')) > 30 and (not num(r.get('d')) or num(r.get('t')) < num(r.get('d')) * 0.95) else None


def items(st):
    return sorted([st['items'][k] for k in st['items'] if is_dict(st['items'][k])], key=lambda x: -(x.get('at') or 0))


def past(st):
    """History = the viewings not completed (a finished one waits in the outbox)"""
    return sorted([h for h in st['hist'].values() if is_dict(h) and not (num(h.get('done')) > 0)],
                  key=lambda h: -(h.get('last') or 0))


# ---------------------------------------------------------------- the player's events (marks.js make)
class Controller(object):
    """env: read() -> st, write(st), now() -> ms, set_timer(fn, seconds) -> handle, cancel(handle).
    One per process (service.py); 'pend' (a History row's play-from) is kept by the caller (a Window property)."""

    def __init__(self, env):
        self.env, self.timer, self.used_sid = env, None, None

    def stop_pause(self):
        if self.timer is not None:
            self.env.cancel(self.timer)
            self.timer = None

    def busy(self):
        return self.timer is not None

    def event(self, ev, info, get=None, pend=None):
        """pend: the play-from of a History row ({key, t, d, at}) for 'start'. -> 'start': {t, d} or None; 'mark':
        {t, credits}; else None"""
        if not info or not info.get('key'):
            return None
        key, now = str(info['key']), self.env.now()
        st = self.env.read()
        tracked = bool(st['items'].get(key))
        if ev == 'start':
            if is_dict(pend) and pend.get('key') == key and now - num(pend.get('at')) < PEND_MS:
                return {'t': pend.get('t') or 0, 'd': pend.get('d') or 0}
            if newer_stop(st['items'].get(key), info.get('resume')):
                return None
            return lock_of(st, key)
        if ev == 'playing':
            self.stop_pause()
            if self.used_sid == info.get('sid') and info.get('sid') is not None:
                return None
            self.used_sid = info.get('sid')
            if tracked and st['items'][key].get('lock') is not None:
                st['items'][key]['lock'] = None
                st['items'][key]['ch'] = now
                self.env.write(st)
            return None
        if ev == 'play':
            self.stop_pause()
            return None
        if ev == 'pause':
            self.stop_pause()
            if not tracked or info.get('ended') or not info.get('started'):
                return None
            sid = info.get('sid')

            def fire():
                self.timer = None
                x = get() if callable(get) else None
                if not x or str(x.get('key')) != key or x.get('sid') != sid or not x.get('paused') or x.get('ended'):
                    return
                s2 = self.env.read()
                if not s2['items'].get(key):
                    return
                self.env.write(add_stop(s2, x, 'pause', self.env.now()))
            self.timer = self.env.set_timer(fire, PAUSE_S)
            return None
        if ev == 'ended':
            self.stop_pause()
            if tracked:
                self.env.write(finish(st, key, now))
            return None
        if ev == 'close':
            self.stop_pause()
            if not tracked or not info.get('started'):
                return None
            if finished(info.get('pos'), info.get('dur'), info.get('segs'), info.get('ended')):
                st = finish(st, key, now)
            else:
                st = add_stop(st, info, 'close', now)
            self.env.write(st)
            return None
        if ev == 'mark':
            try:
                if not (float(info.get('pos')) >= 0):
                    return None
            except (TypeError, ValueError):
                return None
            fin = num(info.get('dur')) > 0 and finished(info.get('pos'), info.get('dur'), info.get('segs'), False)
            self.env.write(add_stop(st, info, 'mark', now))
            return {'t': _rnd(_nz(info.get('pos'))), 'credits': fin}
        return None


def pend_of(key, t, d, now):
    """a History row: the next playback of key starts at t (once, within 10 minutes: the link list comes first)"""
    return {'key': str(key), 't': max(0, _nz(t)), 'd': num(d), 'at': now}


# ---------------------------------------------------------------- the store of every user (bn_marks)
def all_of(raw):
    return raw if is_dict(raw) and is_dict(raw.get('u')) else {'v': 1, 'u': {}}


def user_of(raw, uid):
    return norm(all_of(raw)['u'].get(str(uid)))


def put_user(raw, uid, st):
    a = all_of(raw)
    a = {'v': a.get('v') or 1, 'u': dict(a['u'])}
    a['u'][str(uid)] = norm(st)
    return a


def waiting_all(raw):
    """finished History entries (also synced from an older device) -> out, for every user -> (raw, count waiting)"""
    a = all_of(raw)
    n = 0
    for u in list(a['u'].keys()):
        if not is_dict(a['u'][u]):
            continue
        s = norm(a['u'][u])
        if any(is_dict(s['hist'][k]) and num(s['hist'][k].get('done')) > 0 and not s['items'].get(k) for k in s['hist']):
            a['u'][u] = outbox(s)
            s = a['u'][u]
        n += len(s['out'])
    return a, n


def archive_send(e):
    """an outbox entry as the shared Drive file holds it (gdrive.js archiveMarks: label, first, last named)"""
    base = {'label': str(e.get('title') or (e.get('entry') or {}).get('label') or e.get('key')),
            'first': num(e.get('last')) or num(e.get('done')), 'last': num(e.get('done'))}
    base.update(json.loads(json.dumps(e)))
    return base


# ---------------------------------------------------------------- the sync's merge (websync.js)
def _ch(it):
    return max(num(it.get('at')), num(it.get('ch')))


def mk_stops(a, b):
    seen, out = set(), []
    for x in (a if isinstance(a, list) else []) + (b if isinstance(b, list) else []):
        if not is_dict(x):
            continue
        k = (num(x.get('at')), num(x.get('t')), x.get('why') or '', 1 if x.get('end') else 0)
        if k not in seen:
            seen.add(k)
            out.append(x)
    return sorted(out, key=lambda p: num(p.get('at')))[-MK_STOPS:]


def _d(x, k):
    v = x.get(k) if is_dict(x) else None
    return v if is_dict(v) else {}


def _keys(*ds):
    out = []
    for d in ds:
        for k in d:
            if k not in out:
                out.append(k)
    return out


def merge_user(x, y, now):
    """x: this device's, y: the account's"""
    x, y = (x if is_dict(x) else {}), (y if is_dict(y) else {})
    xi, yi, xh, yh = _d(x, 'items'), _d(y, 'items'), _d(x, 'hist'), _d(y, 'hist')
    gone = {}
    for g in (x.get('gone'), y.get('gone')):
        if is_dict(g):
            for k in g:
                if num(g[k]) > num(gone.get(k)):
                    gone[k] = num(g[k])
    hist = {}
    for k in _keys(xh, yh):
        p = xh.get(k) if is_dict(xh.get(k)) else None
        q = yh.get(k) if is_dict(yh.get(k)) else None
        if not p or not q:
            if p or q:
                hist[k] = p or q
            continue
        e = dict(q if num(q.get('last')) > num(p.get('last')) else p)
        e['stops'] = mk_stops(p.get('stops'), q.get('stops'))
        hist[k] = e
    xo, yo, sent, out = _d(x, 'out'), _d(y, 'out'), {}, {}
    for g in (x.get('sent'), y.get('sent')):
        if is_dict(g):
            for k in g:
                if num(g[k]) > num(sent.get(k)):
                    sent[k] = num(g[k])
    for k in _keys(xo, yo):
        p = xo.get(k) if is_dict(xo.get(k)) else None
        q = yo.get(k) if is_dict(yo.get(k)) else None
        if p and q:
            e = dict(q if num(q.get('done')) > num(p.get('done')) else p)
            e['stops'] = mk_stops(p.get('stops'), q.get('stops'))
        else:
            e = p or q
        if e and num(sent.get(k)) < num(e.get('done')):
            out[k] = e
    for k in list(hist.keys()):
        fin = max(num(out[k].get('done')) if is_dict(out.get(k)) else 0, num(sent.get(k)))
        if not fin:
            continue
        if num(hist[k].get('last')) <= fin:
            del hist[k]                               # that viewing ended
        else:                                         # watched again since
            e = dict(hist[k])
            e['stops'] = [s for s in (hist[k].get('stops') if isinstance(hist[k].get('stops'), list) else [])
                          if is_dict(s) and num(s.get('at')) > fin]
            hist[k] = e
    its = {}
    for k in _keys(xi, yi):
        p = xi.get(k) if is_dict(xi.get(k)) else None
        q = yi.get(k) if is_dict(yi.get(k)) else None
        it = (q if _ch(q) > _ch(p) else p) if p and q else (p or q)
        if not it:
            continue
        if num(gone.get(k)) >= _ch(it):
            continue                                  # removed / finished after its last change
        if is_dict(hist.get(k)) and num(hist[k].get('done')) >= _ch(it):
            continue
        if is_dict(out.get(k)) and num(out[k].get('done')) >= _ch(it):
            continue
        its[k] = it
    gk = sorted([k for k in gone if not (now and now - gone[k] > MK_GONE_MS)], key=lambda k: -gone[k])[:MK_GONE_N]
    sk = sorted([k for k in sent if not (now and now - sent[k] > MK_GONE_MS)], key=lambda k: -sent[k])[:MK_GONE_N]
    return {'items': its, 'hist': hist, 'gone': dict((k, gone[k]) for k in gk), 'out': out,
            'sent': dict((k, sent[k]) for k in sk)}


def merge(cur, inc, deleted=None, now=None):
    """websync.js marksMerge: per user, per video. deleted: ids of profiles deleted here (they do not come back)"""
    a = cur.get('u') if is_dict(cur) and is_dict(cur.get('u')) else {}
    b = inc.get('u') if is_dict(inc) and is_dict(inc.get('u')) else {}
    out = {'v': 1, 'u': {}}
    for uid in _keys(a, b):
        if uid in out['u'] or (deleted and uid in deleted):
            continue
        out['u'][uid] = merge_user(a.get(uid), b.get(uid), now)
    return out


def _canon(v):
    return json.dumps(v, sort_keys=True, ensure_ascii=False, separators=(',', ':'))


def _sortk(d, field):
    """newest first by field, then the key (JS: (p < q ? -1 : 1))"""
    return sorted([k for k in d if is_dict(d[k])], key=lambda k: (-num(d[k].get(field)), k))


def copy_of(v, cap=None):
    """websync.js marksCopy: the copy that travels, under cap. None = cannot be made small enough"""
    cap = cap or MK_CAP
    if not is_dict(v) or not is_dict(v.get('u')) or len(_canon(v)) <= cap:
        return v
    out = None
    for nh, ns, ni in MK_STEPS:
        out = {'v': v.get('v') or 1, 'u': {}}
        for uid in v['u']:
            x = v['u'][uid] if is_dict(v['u'][uid]) else {}
            xh, xi, xo = _d(x, 'hist'), _d(x, 'items'), _d(x, 'out')
            hist, its, ob = {}, {}, {}
            for k in _sortk(xh, 'last')[:nh]:
                e = dict(xh[k])
                e['stops'] = (xh[k].get('stops') if isinstance(xh[k].get('stops'), list) else [])[-ns:]
                hist[k] = e
            for k in _sortk(xi, 'at')[:ni]:
                its[k] = xi[k]
            for k in _sortk(xo, 'done')[:nh]:
                e = dict(xo[k])
                e['stops'] = (xo[k].get('stops') if isinstance(xo[k].get('stops'), list) else [])[-ns:]
                ob[k] = e
            out['u'][uid] = {'items': its, 'hist': hist, 'gone': _d(x, 'gone'), 'out': ob, 'sent': _d(x, 'sent')}
        if len(_canon(out)) <= cap:
            return out
    return None


def ahead(p, r):
    """websync.js mkAhead: the copy p holds something the account's copy r lacks"""
    if not is_dict(p) or not is_dict(p.get('u')):
        return False
    ru = r.get('u') if is_dict(r) and is_dict(r.get('u')) else {}
    for uid in p['u']:
        x = p['u'][uid] if is_dict(p['u'][uid]) else {}
        y = ru.get(uid) if is_dict(ru.get(uid)) else {}
        xi, yi, xh, yh = _d(x, 'items'), _d(y, 'items'), _d(x, 'hist'), _d(y, 'hist')
        xg, yg = _d(x, 'gone'), _d(y, 'gone')
        for k in xg:
            if num(xg[k]) > num(yg.get(k)):
                return True
        xs, ys, xo, yo = _d(x, 'sent'), _d(y, 'sent'), _d(x, 'out'), _d(y, 'out')
        for k in xs:
            if num(xs[k]) > num(ys.get(k)):
                return True
        yok = [k for k in yo if is_dict(yo[k])]
        min_done = min(num(yo[k].get('done')) for k in yok) if yok else 0
        for k in xo:
            if not is_dict(xo[k]):
                continue
            if is_dict(yo.get(k)):
                if num(xo[k].get('done')) > num(yo[k].get('done')):
                    return True
            elif num(xo[k].get('done')) > min_done and not (num(ys.get(k)) >= num(xo[k].get('done'))):
                return True
        yik = [k for k in yi if is_dict(yi[k])]
        min_at = min(num(yi[k].get('at')) for k in yik) if len(yik) >= 10 else 0
        for k in xi:
            if not is_dict(xi[k]):
                continue
            if is_dict(yi.get(k)):
                if _ch(xi[k]) > _ch(yi[k]):
                    return True
            elif num(xi[k].get('at')) >= min_at or k in yg:
                return True
        yhk = [k for k in yh if is_dict(yh[k])]
        min_last = min(num(yh[k].get('last')) for k in yhk) if yhk else 0
        for k in xh:
            if not is_dict(xh[k]):
                continue
            if is_dict(yh.get(k)):
                if num(xh[k].get('last')) > num(yh[k].get('last')):
                    return True
            elif num(xh[k].get('last')) > min_last:
                return True
    return False


# ---------------------------------------------------------------- texts (marks.js mk_*; app.js home_marked)
TEXTS = {
    'mk_btn': (u'סימון', u'Mark', u'Отметка'),
    'mk_done': (u'סומן ב-%s', u'Marked at %s', u'Отмечено на %s'),
    'mk_credits': (u'סומן ב-%s (כבר בכתוביות הסיום)', u'Marked at %s (the end credits already started)',
                   u'Отмечено на %s (уже идут финальные титры)'),
    'mk_hist': (u'היסטוריה', u'History', u'История'),
    'mk_hist_t': (u'היסטוריית המשך צפייה', u'Continue watching history', u'История «Продолжить просмотр»'),
    'mk_none': (u'אין כאן כלום. בזמן צפייה לחצו "סימון" בנגן, והסרט או הפרק יחכו כאן מהמקום שעצרתם.',
                u'Nothing here yet. While watching, press "Mark" in the player and the film or episode waits here from where you stopped.',
                u'Здесь пока пусто. Во время просмотра нажмите «Отметка» в плеере, и фильм или серия будут ждать здесь с места остановки.'),
    'mk_hist_none': (u'אין כרגע סרטונים שהצפייה בהם נעצרה באמצע.', u'No video has stopped part-way right now.',
                     u'Сейчас нет видео, просмотр которых остановился на середине.'),
    'mk_hist_about': (u'כאן מופיעים סרטונים שהצפייה בהם נעצרה ועוד לא הושלמה, עם כל המקומות שבהם נעצרה. סרטון שנצפה עד הסוף נשמר ב-Google Drive ונמחק מכאן.',
                      u'Videos whose viewing stopped and is not finished yet, with every place it stopped. A video watched to the end is saved to Google Drive and removed from here.',
                      u'Здесь видео, просмотр которых остановился и ещё не завершён, со всеми местами остановки. Видео, досмотренное до конца, сохраняется в Google Drive и удаляется отсюда.'),
    'mk_wait': (u'סרטונים שנצפו עד הסוף ממתינים לשמירה ב-Google Drive: %s. הם יישמרו כש-Google Drive יהיה מחובר וזמין.',
                u'Finished videos waiting to be saved to Google Drive: %s. They are saved once Google Drive is connected and reachable.',
                u'Досмотренные видео ждут сохранения в Google Drive: %s. Они сохранятся, когда Google Drive будет подключён и доступен.'),
    'mk_at': (u'ממשיך מ-%s', u'Continues from %s', u'Продолжить с %s'),
    'mk_of': (u'%1 מתוך %2', u'%1 of %2', u'%1 из %2'),
    'mk_rm': (u'הסר', u'Remove', u'Убрать'),
    'mk_removed': (u'הוסר מהמשך צפייה', u'Removed from Continue watching', u'Убрано из «Продолжить просмотр»'),
    'mk_undo': (u'בטל', u'Undo', u'Отменить'),
    'mk_stops': (u'מקומות שבהם נעצרה הצפייה', u'Where viewing stopped', u'Где просмотр остановился'),
    'mk_play_at': (u'נגן מ-%s', u'Play from %s', u'Смотреть с %s'),
    'mk_why_mark': (u'סימון', u'Marked', u'Отметка'),
    'mk_why_close': (u'הנגן נסגר', u'Player closed', u'Плеер закрыт'),
    'mk_why_pause': (u'השהיה של 15 דקות', u'Paused for 15 minutes', u'Пауза 15 минут'),
    'mk_why_end': (u'נצפה עד הסוף', u'Watched to the end', u'Досмотрено до конца'),
    'mk_in_cw': (u'בהמשך צפייה', u'In Continue watching', u'В «Продолжить просмотр»'),
    'mk_gone': (u'הסרטון הזה כבר לא בהיסטוריה. אם נצפה עד הסוף, ההיסטוריה שלו נשמרת ב-Google Drive.',
                u'This video is no longer in the history. If it was watched to the end, its history is saved to Google Drive.',
                u'Этого видео уже нет в истории. Если оно досмотрено до конца, его история сохраняется в Google Drive.'),
    'm_continue': (u'המשך צפייה', u'Continue watching', u'Продолжить просмотр'),
    'home_marked': (u'המשך צפייה שסימנתי', u'Marked to continue', u'Отмеченное для продолжения'),
}
_LANGS = ('he', 'en', 'ru')


def s(key, lang='he'):
    row = TEXTS.get(key)
    if not row:
        return key
    return row[_LANGS.index(lang)] if lang in _LANGS else row[1]


def of_text(a, b, lang='he'):
    return s('mk_of', lang).replace('%1', a).replace('%2', b)


def why_text(w, lang='he'):
    return s('mk_why_' + (w if w in ('mark', 'close', 'pause', 'end') else 'close'), lang)


def clock(sec):
    sec = max(0, int(math.floor(_nz(sec))))
    h, m = sec // 3600, (sec // 60) % 60
    return ('%d:%02d' % (h, m) if h else '%d' % m) + ':%02d' % (sec % 60)


def ltr(text):
    """a place / length pair ("12:34 / 1:40:00") kept left-to-right inside a Hebrew line (web <b dir="ltr">)"""
    return u'\u2066%s\u2069' % text


# ---------------------------------------------------------------- reopening (marks.js reopen)
def reopen_args(rec):
    """the BN link list (ladder route) of a marked video: {'m', 'id', 'q', 's', 'e'} or None (no TMDb key: the
    history entry's own route is used, web TN.openHistory)"""
    import re
    key = str(rec.get('key') or '')
    m0 = rec.get('meta') if is_dict(rec.get('meta')) else {}
    mt = re.match(r'^tv:(\d+):(\d+):(\d+)$', key)
    if mt:
        return {'m': 'episode', 'id': mt.group(1), 's': mt.group(2), 'e': mt.group(3),
                'q': str(m0.get('title') or rec.get('title') or '')}
    mm = re.match(r'^movie:(\d+)$', key)
    if mm:
        q = str(m0.get('title') or rec.get('title') or '')
        y = str(m0.get('year') or '')
        return {'m': 'movie', 'id': mm.group(1), 'q': ('%s %s' % (q, y)).strip() if y and y not in q else q}
    return None
