# -*- coding: utf-8 -*-
"""V10: timing RECORDS - the Kodi twin of the debug layer of web/perf.js. OFF by default.

On (the hidden setting perf_record of plugin.video.nova = true, or an empty file perf_record.on in that add-on's
profile folder), every press on Play becomes one JSON line in  <profile of plugin.video.nova>/perf_records.jsonl :

  {"app":"kodi","id":"k..","kind":"play","src":"rd","at":<epoch ms>,"st":[{"s":"click","t":0},{"s":"resolved","t":812,
   "x":"link=1 of 4"},{"s":"first_frame","t":2140}],"out":"playing","ms":2140}
  {"ev":"end","id":"k..","play":<ms played>,"stall":{"n":1,"ms":3000},"seek":[2000]}      (after the playback, if any)

The same shape as a web record (web/perf.js): st = stages with the milliseconds since the press, out = 'playing' |
'error' | 'closed', why = the failure reason code, src = 'tg' | 'rd' | 'torrent' | 'stremio' | 'direct'.

Where it is fed (all hooks are one guarded line):
  tnperf.mark()          every [TN-PERF] stage (click, list_*, picked, resolved, first_byte, av_started)   -> feed()
  telescope router.py    the picked row's backend ('src'), a start Kodi refused ('pb_error'), the chain gave up -> note()
  nova slowwatch.run()   once a second while something plays: buffering = a stall, Player.Seeking = a jump     -> tick()

Stalls and jumps are read once a second (Kodi has no callback for either), so their times are whole seconds.
Never written: an address, a file name, a title, a key. Notes are the short number notes the callers already make.
Off: enabled() is one cached test (the setting is read at most every 15 s) and nothing else runs.
Pure Python 3.8; imports outside Kodi (qa/t_tnperfrec.py) - configure() points it at a folder."""
import json
import os
import time

FILE = 'perf_records.jsonl'
FLAG = 'perf_record.on'
SETTING = 'perf_record'
OWNER = 'plugin.video.nova'
PROP = 'TN.perf.rec'
PROP_T0 = 'TN.perf.t0'                  # tnperf.py: the time of the press
HOME = 10000
MAX_BYTES = 1024 * 1024                 # the file is turned over (one .1 copy) past this
MAX_STAGES = 60
RECHECK = 15.0
SRC = {'rd': 'rd', 'playrd': 'rd', 'realdebrid': 'rd', 'tg': 'tg', 'telegram': 'tg', 'playtg': 'tg', 'telemedia': 'tg', 'torrent': 'torrent',
       'p2p': 'torrent', 'addon': 'stremio', 'stremio': 'stremio', 'aio': 'stremio', 'stremthru': 'stremio'}

_cfg = {'dir': None, 'on': None, 'at': 0.0, 'seen': False}
_mem = {}
_ses = {'id': '', 'last': 0.0, 'play': 0.0, 'stall_at': 0.0, 'seek_at': 0.0, 'n': 0, 'ms': 0, 'seek': []}


def configure(folder=None, on=None):
    """tests and the benchmark: where the file goes and whether the recorder is on (None = ask Kodi)"""
    _cfg['dir'], _cfg['on'], _cfg['at'] = folder, on, 0.0
    _mem.clear()
    _reset_ses('')


def _folder():
    if _cfg['dir']:
        return _cfg['dir']
    try:
        import xbmcvfs
        return xbmcvfs.translatePath('special://profile/addon_data/%s/' % OWNER)
    except Exception:
        return ''


def enabled(now=None):
    if _cfg['on'] is not None:
        return bool(_cfg['on'])
    now = time.time() if now is None else now
    if now - _cfg['at'] < RECHECK:
        return _cfg['seen']
    on = False
    try:
        import xbmcaddon
        on = xbmcaddon.Addon(OWNER).getSetting(SETTING) == 'true'
    except Exception:
        on = False
    if not on:
        try:
            d = _folder()
            on = bool(d) and os.path.exists(os.path.join(d, FLAG))
        except Exception:
            on = False
    _cfg['at'], _cfg['seen'] = now, on
    return on


def _win():
    try:
        import xbmcgui
        return xbmcgui.Window(HOME)
    except Exception:
        return None


def _get(key):
    win = _win()
    if win is None:
        return _mem.get(key, '')
    try:
        return win.getProperty(key) or ''
    except Exception:
        return ''


def _set(key, value):
    win = _win()
    if win is None:
        _mem[key] = value
        return
    try:
        win.setProperty(key, value)
    except Exception:
        pass


def _state():
    try:
        d = json.loads(_get(PROP) or '{}')
        return d if isinstance(d, dict) and d.get('id') else None
    except ValueError:
        return None


def _put(d):
    _set(PROP, json.dumps(d, separators=(',', ':')) if d else '')


def note_of(extra):
    """the caller's short note, made safe: one line, 40 characters, never an address"""
    s = ' '.join(str(extra or '').split())
    if '://' in s or 'magnet:' in s:
        return ''
    return ''.join(ch for ch in s if ch.isalnum() or ch in ' _=.-')[:40]


def _write(line):
    d = _folder()
    if not d:
        return False
    try:
        if not os.path.isdir(d):
            os.makedirs(d)
        path = os.path.join(d, FILE)
        try:
            if os.path.getsize(path) > MAX_BYTES:
                old = path + '.1'
                if os.path.exists(old):
                    os.remove(old)
                os.rename(path, old)
        except OSError:
            pass
        with open(path, 'a') as f:
            f.write(json.dumps(line, separators=(',', ':'), sort_keys=True) + '\n')
        return True
    except Exception:
        return False


def _close(st, out, why='', ms=None):
    rec = {'app': 'kodi', 'id': st['id'], 'kind': st.get('kind') or 'play', 'src': st.get('src') or 'direct', 'at': st.get('at') or 0,
           'st': st.get('st') or [], 'out': out}
    last = max([s.get('t') or 0 for s in rec['st']] or [0])
    rec['ms'] = int(ms if ms is not None else last)
    if st.get('err'):
        rec['fails'] = int(st['err'])
    if out == 'error':
        rec['why'] = (note_of(why).replace(' ', '_') or 'unknown')[:40]
    _write(rec)
    st['open'] = 0
    return rec


def _add(st, stage, ms, extra=''):
    name = ''.join(ch for ch in str(stage or '').lower() if ch.isalnum() or ch == '_')[:24]
    if not name or len(st['st']) >= MAX_STAGES or any(s['s'] == name for s in st['st']):
        return False
    e = {'s': name, 't': max(0, int(round(float(ms or 0))))}
    x = note_of(extra)
    if x:
        e['x'] = x
    st['st'].append(e)
    return True


def feed(stage, ms, extra='', now=None):
    """from tnperf.mark(): the stage that was just logged. -> the record that was written, else None"""
    try:
        if not enabled():
            return None
        now = time.time() if now is None else float(now)
        st = _state()
        if stage == 'click':
            if st and st.get('open'):               # the press before never started: an error if Kodi said so, else closed
                _close(st, 'error' if st.get('err') else 'closed', 'start_failed', (now - st.get('t0', now)) * 1000.0)
            word = note_of(extra).split(' ')[0].lower()
            st = {'id': 'k%x' % int(now * 1000), 'at': int(now * 1000), 't0': now, 'kind': word or 'play', 'src': SRC.get(word, ''),
                  'st': [{'s': 'click', 't': 0}], 'err': 0, 'open': 1, 'on': 0}
            _put(st)
            return None
        if not st or not st.get('open'):
            return None
        _add(st, stage, ms, extra)
        rec = None
        if stage == 'av_started':                   # the picture: the web record calls it first_frame
            _add(st, 'first_frame', ms)
            rec = _close(st, 'playing', ms=ms)
            st['on'] = 1
        _put(st)
        return rec
    except Exception:
        return None


def note(stage, extra='', now=None):
    """from the play chain: 'src' (the backend of the picked row), 'pb_error' (Kodi refused a start), 'gave_up'"""
    try:
        if not enabled():
            return None
        st = _state()
        if not st:
            return None
        now = time.time() if now is None else float(now)
        ms = (now - float(st.get('t0') or now)) * 1000.0
        if stage == 'src':
            word = note_of(extra).lower() or 'tg'  # a row without a backend is a Telegram file (router: backend or 'tg')
            if st.get('open'):
                st['src'] = SRC.get(word, 'direct')
                _put(st)
            return None
        if stage == 'pb_error':
            if st.get('open'):
                st['err'] = int(st.get('err') or 0) + 1
                _add(st, 'error', ms, extra or 'player')
                _put(st)
            elif st.get('on'):                      # it had started: the failure belongs to the playback
                _write({'ev': 'error', 'id': st['id'], 't': int(ms)})
            return None
        if stage == 'gave_up' and st.get('open'):
            _add(st, 'error', ms, extra or 'all_links_failed')
            rec = _close(st, 'error', extra or 'all_links_failed', ms)
            _put(st)
            return rec
        return None
    except Exception:
        return None


def _reset_ses(rid):
    _ses.update({'id': rid, 'last': 0.0, 'play': 0.0, 'stall_at': 0.0, 'seek_at': 0.0, 'n': 0, 'ms': 0, 'seek': []})


def _flush(now):
    s = _ses
    if not s['id']:
        return None
    if s['stall_at']:
        s['n'] += 1
        s['ms'] += int(round((now - s['stall_at']) * 1000))
    line = {'ev': 'end', 'id': s['id'], 'play': int(round(s['play'] * 1000)), 'stall': {'n': s['n'], 'ms': s['ms']}, 'seek': list(s['seek'][:50])}
    _write(line)
    _reset_ses('')
    return line


def tick(now, cond):
    """from slowwatch.run(), once a second: cond = xbmc.getCondVisibility. -> the 'end' line when a playback is over"""
    try:
        if not enabled(now):
            return None
        st = _state()
        rid = st['id'] if st and st.get('on') else ''
        has = bool(cond('Player.HasVideo'))
        s = _ses
        if s['id'] and (not has or rid != s['id']):
            line = _flush(now)
            if st and st.get('on') and st['id'] == line['id']:
                st['on'] = 0
                _put(st)
            return line
        if not has or not rid:
            return None
        if not s['id']:
            _reset_ses(rid)
            s['last'] = now
            return None
        dt = min(5.0, max(0.0, now - s['last']))
        s['last'] = now
        paused, caching, seeking = bool(cond('Player.Paused')), bool(cond('Player.Caching')), bool(cond('Player.Seeking'))
        if seeking:
            s['seek_at'] = s['seek_at'] or now
            s['stall_at'] = 0.0
        elif s['seek_at']:
            if not caching:                         # loading right after a jump is still that jump
                s['seek'].append(int(round((now - s['seek_at']) * 1000)))
                s['seek_at'] = 0.0
        elif caching and not paused:
            s['stall_at'] = s['stall_at'] or now
        else:
            if s['stall_at']:
                s['n'] += 1
                s['ms'] += int(round((now - s['stall_at']) * 1000))
                s['stall_at'] = 0.0
            if not paused:
                s['play'] += dt
        return None
    except Exception:
        return None


# ---------------------------------------------------------------------- reading the file (pure)
def load(path):
    """the records of a .jsonl file, each with the stall / seek / play of its 'end' line"""
    recs, by = [], {}
    try:
        with open(path) as f:
            lines = f.read().splitlines()
    except (IOError, OSError):
        return recs
    for ln in lines:
        try:
            d = json.loads(ln)
        except ValueError:
            continue
        if not isinstance(d, dict) or not d.get('id'):
            continue
        if d.get('ev') == 'end':
            r = by.get(d['id'])
            if r is not None:
                r['play'], r['stall'], r['seek'] = d.get('play') or 0, d.get('stall') or {'n': 0, 'ms': 0}, d.get('seek') or []
        elif isinstance(d.get('st'), list):
            by[d['id']] = d
            recs.append(d)
    return recs


def _at(rec, stage):
    for s in rec.get('st') or []:
        if s.get('s') == stage:
            return s.get('t')
    return None


def _dist(a):
    if not a:
        return {'n': 0, 'median': None, 'worst': None}
    b = sorted(a)
    m = len(b) // 2
    return {'n': len(b), 'median': b[m] if len(b) % 2 else int(round((b[m - 1] + b[m]) / 2.0)), 'worst': b[-1]}


def aggregate(recs):
    """per source type: n, ok, failRate, reasons, median / worst of resolve and first frame, stalls per hour, seek"""
    by = {}
    for r in recs or []:
        g = by.setdefault(r.get('src') or 'direct', {'n': 0, 'ok': 0, 'failed': 0, 'closed': 0, 'reasons': {}, 'r': [], 'f': [], 'k': [],
                                                    'sn': 0, 'sm': 0, 'pl': 0})
        g['n'] += 1
        out = r.get('out')
        if out == 'playing':
            g['ok'] += 1
            if _at(r, 'first_frame') is not None:
                g['f'].append(_at(r, 'first_frame'))
        elif out == 'error':
            g['failed'] += 1
            w = r.get('why') or 'unknown'
            g['reasons'][w] = g['reasons'].get(w, 0) + 1
        else:
            g['closed'] += 1
        if _at(r, 'resolved') is not None:
            g['r'].append(_at(r, 'resolved'))
        if 'play' in r:
            g['pl'] += r.get('play') or 0
            g['sn'] += (r.get('stall') or {}).get('n') or 0
            g['sm'] += (r.get('stall') or {}).get('ms') or 0
            g['k'].extend(r.get('seek') or [])
    out = {}
    for k, g in by.items():
        tried = g['ok'] + g['failed']
        out[k] = {'n': g['n'], 'ok': g['ok'], 'failed': g['failed'], 'closed': g['closed'],
                  'failRate': round(g['failed'] / float(tried), 3) if tried else None, 'reasons': g['reasons'],
                  'resolve': _dist(g['r']), 'firstFrame': _dist(g['f']), 'seek': _dist(g['k']), 'playMs': g['pl'], 'stalls': g['sn'],
                  'stallMs': g['sm'], 'stallsPerHour': round(g['sn'] * 3600000.0 / g['pl'], 2) if g['pl'] >= 60000 else None}
    return out


def export(path=None):
    """{v, app, records, aggregate} - what the web's TNPerf.exportJson() gives, from the .jsonl file"""
    recs = load(path or os.path.join(_folder(), FILE))
    return {'v': 1, 'app': 'kodi', 'at': int(time.time() * 1000), 'records': recs, 'aggregate': aggregate(recs)}
