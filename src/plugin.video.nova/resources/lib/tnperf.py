# -*- coding: utf-8 -*-
"""6.7.5: start timing in the Kodi log.

Every stage of one press is one line:   [TN-PERF] stage=<name> ms=<since the press> <extra>
The press time (t0) is kept in a property of the Home window, so the plugin run that lists the links, the plugin
run that plays one and the service that streams it all count from the same moment.

Stages: click, list_partial, list_full, picked, resolved, first_byte, av_started.
  mark('click')      starts a new press (t0 = now)
  mark(<stage>)      the FIRST time a stage is reached after the press is logged; later ones are dropped
                     (Kodi opens several connections to one film - only the first "first_byte" is the start)
  a press older than MAX_AGE is over: nothing is logged for it

No URL, file name, chat or key is ever written - a stage name, milliseconds and a short note the caller made
of numbers. fmt() is pure (tested in qa/t_tnperf.py); the Kodi modules are loaded on first use, so the module
imports outside Kodi and mark() is then a no-op that still returns the line."""
import time

PROP_T0 = 'TN.perf.t0'
PROP_SEEN = 'TN.perf.seen'
STAGES = ('click', 'list_partial', 'list_full', 'picked', 'resolved', 'first_byte', 'av_started')
MAX_AGE = 600.0         # seconds after which a press is forgotten
HOME = 10000

_mem = {}               # outside Kodi (tests): the same two values, in memory


def fmt(stage, ms, extra=''):
    """one log line; the stage is reduced to [a-z0-9_] and the note to one line of 80 characters"""
    name = ''.join(ch for ch in str(stage or '').lower() if ch.isalnum() or ch == '_')[:24] or 'stage'
    line = '[TN-PERF] stage=%s ms=%d' % (name, max(0, int(round(float(ms or 0)))))
    note = ' '.join(str(extra or '').split())[:80]
    return '%s %s' % (line, note) if note else line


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


def _log(line):
    try:
        import xbmc
        xbmc.log(line, xbmc.LOGINFO)
    except Exception:
        pass


def _rec(stage, ms, extra, now):
    """V10: the same stage into the timing record (tnperfrec.py - off by default, then one cached test)"""
    try:
        from . import tnperfrec
        tnperfrec.feed(stage, ms, extra, now)
    except Exception:
        pass


def mark(stage, extra='', now=None, log=None):
    """-> the line that was logged, or '' when nothing was (no press, an old press, a stage already seen)"""
    try:
        now = time.time() if now is None else float(now)
        if stage == 'click':
            _set(PROP_T0, '%.3f' % now)
            _set(PROP_SEEN, 'click')
            line = fmt('click', 0, extra)
            _rec('click', 0, extra, now)
        else:
            try:
                t0 = float(_get(PROP_T0) or 0)
            except ValueError:
                t0 = 0.0
            # (t0 is kept as text: a stage in the same millisecond may read it a hair "later" than now)
            if not t0 or now < t0 - 1.0 or now - t0 > MAX_AGE:
                return ''
            seen = [x for x in _get(PROP_SEEN).split(',') if x]
            if stage in seen:
                return ''
            seen.append(str(stage))
            _set(PROP_SEEN, ','.join(seen[-32:]))
            line = fmt(stage, (now - t0) * 1000.0, extra)
            _rec(stage, (now - t0) * 1000.0, extra, now)
        (log or _log)(line)
        return line
    except Exception:
        return ''
