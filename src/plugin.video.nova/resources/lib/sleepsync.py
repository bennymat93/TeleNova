# -*- coding: utf-8 -*-
"""9.5: the "fell asleep here" marks of this box and the account's shared document (syncdoc.py, keyed list 'sleep').

Only the marks travel: where in which title (the history key), when, the title's label and the kind of mark
(syncdoc.sleep_item). Never the log rows, the hub's states, confidence or anything of the body. It is the viewer's
choice: nothing is sent and nothing is taken unless the sleep watch AND the setting "sleep_sync" are on (state()).

sleep.json gains one part: 'sync': {'m': {key: mark}, 'gone': {key: time}, 'del': {key: time}} - the account's
marks that are not this box's own, what was removed elsewhere (autosync.cycle writes both through apply()), and the
removals the viewer asked for HERE that the account has not answered yet (drop(), wiped()). The rows stay as they are.

Pure Python, no Kodi imports; tested in qa/t_sleepsync.py."""
import re
import time

try:
    from . import syncdoc
except ImportError:                              # loaded on its own (the tests)
    import syncdoc

FILE = 'sleep.json'
PREFIX = 'x:'                                    # the id of a list row that is the account's mark, not a row of this box
TXT = {'other': {'he': u'ממכשיר אחר', 'en': u'from another device', 'ru': u'с другого устройства'},
       'no_play': {'he': u'אי אפשר לנגן את זה מכאן - פתח את הכותר מהספרייה', 'en': u'Cannot be played from here - open the title from the library',
                   'ru': u'Отсюда не воспроизвести - откройте из библиотеки'}}


def s(key, lang):
    row = TXT.get(key) or {}
    return row.get(lang) or row.get('en') or key


def _num(v):
    try:
        return float(v or 0)
    except (TypeError, ValueError):
        return 0.0


def own(store):
    """this box's live marks, one per content key (the latest row): {key: mark in the document's form}"""
    out = {}
    for r in (store or {}).get('rows', []) or []:
        if not isinstance(r, dict) or not r.get('mark') or r.get('deleted') or r.get('feedback') == 'awake':
            continue
        ct = r.get('content') or {}
        key = ct.get('key')
        if not syncdoc.sleep_key(key) or key in out:
            continue
        act, onset = r.get('action') or {}, r.get('onset_est') or {}
        it = syncdoc.sleep_item({
            'id': r.get('id'), 'at': int(_num(act.get('clock') or r.get('ts')) * 1000),
            'pos': int(_num((r.get('resume') or {}).get('default_pos'))),
            'onset': int(_num(onset.get('pos'))) if onset.get('pos') is not None and onset.get('key') in (None, key) else None,
            'stop': int(_num(act.get('pos'))) if act.get('pos') is not None else None,
            'd': int(_num(ct.get('duration'))), 't': ct.get('label') or ct.get('title') or '',
            'type': 'marked' if act.get('type') == 'marked' else 'paused'})
        if it:
            out[key] = it
    return out


def state(store, on):
    """what autosync.cycle reads: None = the viewer did not switch the marks sync on"""
    if not on:
        return None
    store = store if isinstance(store, dict) else {}
    return {'own': own(store), 'sync': store.get('sync') if isinstance(store.get('sync'), dict) else None}


def live(store):
    """every mark this box shows: its own and the account's, the newer event per key"""
    store = store if isinstance(store, dict) else {}
    return syncdoc.sleep_live(own(store), store.get('sync'))


def foreign(store):
    """the account's marks shown here that are not rows of this box: [(key, mark)], newest first"""
    mine = own(store)
    out = [(k, it) for k, it in live(store).items() if k not in mine or mine[k]['id'] != it['id']]
    return sorted(out, key=lambda p: (-p[1]['at'], p[0]))


def apply(store, sync, now):
    """the account's side after a merge -> the store. A mark removed elsewhere is unmarked here (the row stays in
    the log, as with "remove the mark")"""
    store = dict(store or {})
    gone = sync.get('gone') if isinstance(sync, dict) and isinstance(sync.get('gone'), dict) else {}
    for r in store.get('rows', []) or []:
        if not isinstance(r, dict) or not r.get('mark'):
            continue
        key = (r.get('content') or {}).get('key')
        at = int(_num((r.get('action') or {}).get('clock') or r.get('ts')))
        if key in gone and syncdoc.stamp(gone[key]) >= at:
            r['mark'], r['ts'] = False, now
    new = {'gone': dict(gone), 'm': dict(sync.get('m') or {}) if isinstance(sync, dict) and isinstance(sync.get('m'), dict) else {}}
    # a removal asked for here meanwhile (drop / wiped) stays until the account answers it
    pend = dict((store.get('sync') or {}).get('del') or {}) if isinstance(store.get('sync'), dict) else {}
    if isinstance(sync, dict) and isinstance(sync.get('del'), dict):
        pend.update(sync['del'])
    new['del'] = syncdoc.sleep_del_left(pend, new, own(store))
    store['sync'] = new
    return store


def drop(store, key, now=None):
    """the viewer removed the account's mark here: the next sync round removes it everywhere. True when it was there.
    The removal is kept as a request (sync['del'][key] = second): an older mark of this box for the same title would
    otherwise be sent in its place, lose to the account's newer one and bring it back. That older row is unmarked."""
    sync = store.get('sync') if isinstance(store, dict) else None
    if isinstance(sync, dict) and isinstance(sync.get('m'), dict) and key in sync['m']:
        now = time.time() if now is None else now
        del sync['m'][key]
        if not isinstance(sync.get('del'), dict):
            sync['del'] = {}
        sync['del'][key] = int(now)
        for r in store.get('rows', []) or []:
            if isinstance(r, dict) and r.get('mark') and (r.get('content') or {}).get('key') == key:
                r['mark'], r['ts'] = False, now
        return True
    return False


def wiped(store, now=None):
    """"Delete all": what is left of the store. Nothing - except, when the marks sync was in use, the request to remove
    this box's own marks from the account ({'sync': {'del': {key: second}}}, no 'm' = a first look for the next
    round). Without it they would return here as "from another device" and stay on every other device. The marks
    of the other devices are not this box's to remove."""
    if not isinstance(store, dict) or not isinstance(store.get('sync'), dict):
        return {}
    now = int(time.time() if now is None else now)
    mine, shown = own(store), live(store)
    pend = syncdoc.sleep_del_left(store['sync'].get('del'), {})
    for k, it in mine.items():
        if k in shown and shown[k]['id'] == it['id']:
            pend[k] = now
    return {'sync': {'del': pend}} if pend else {}


def play_url(key, mark):
    """the add-on's own play address of a catalogue title, '' for anything else (a plain link is never stored)"""
    from urllib.parse import urlencode
    q = (mark or {}).get('t') or ''
    m = re.match(r'^tv:(\d+):(\d+):(\d+)$', key or '')
    if m:
        return 'plugin://plugin.video.nova/?' + urlencode({'a': 'play', 'm': 'episode', 'id': m.group(1), 's': m.group(2), 'e': m.group(3), 'q': q})
    m = re.match(r'^movie:(\d+)$', key or '')
    if m:
        return 'plugin://plugin.video.nova/?' + urlencode({'a': 'play', 'm': 'movie', 'id': m.group(1), 'q': q})
    return ''
