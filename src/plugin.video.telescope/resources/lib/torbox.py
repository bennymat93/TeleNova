# -*- coding: utf-8 -*-
"""V10 TORBOX: TorBox as a second debrid account, and the choice between it and Real-Debrid (twin of web/torbox.js).

Official API: https://api.torbox.app/openapi.json (read 2026-12-08). Kept to here:
  - the viewer types his own API key in the settings (tb_token, hidden field); it syncs as the Real-Debrid token does
  - a torrent is added with add_only_if_cached: nothing here ever starts a download at TorBox
  - only torrents this device added (the journal file) are deleted; before an add the account's list is read, and a
    torrent that was already there is used and left alone
  - requestdl takes the key as a parameter (TorBox's API): an exception or an address of a request is never logged
Switch: tb_enabled (off by default). The state machine and the journal rules run the same vectors as the web twin
(src/qa/v10/torbox/golden.json). No Kodi module is imported here. Python 3.8."""
import json
import os
import re
import threading
import time

try:
    from urllib.parse import unquote_plus
except ImportError:                                  # pragma: no cover
    from urllib import unquote_plus                  # noqa

from . import linkcore

API = 'https://api.torbox.app/v1/api'
CFG = {'pollMs': [150, 250, 400, 700], 'pollSteadyMs': 1000, 'readyCutMs': 4000, 'perMin': 120, 'windowMs': 60000,
       'ratePauseMs': 30000, 'addedMin': 15, 'inUseMin': 240, 'readyMin': 30, 'readyCap': 6, 'lookMin': 60,
       'memH': 24, 'memCap': 300, 'filesCap': 200, 'pageCap': 1000, 'headMs': 250, 'timeoutS': 6}
MIN = 60000
ERR = {'NO_AUTH': 'tb_auth', 'BAD_TOKEN': 'tb_auth', 'AUTH_ERROR': 'tb_auth', 'PLAN_RESTRICTED_FEATURE': 'tb_plan',
       'UPGRADE_REQUIRED': 'tb_plan', 'MONTHLY_LIMIT': 'tb_limit', 'COOLDOWN_LIMIT': 'tb_limit', 'ACTIVE_LIMIT': 'tb_limit',
       'DAILY_BANDWIDTH_LIMIT_EXCEEDED': 'tb_limit', 'DOWNLOAD_LIMIT_REACHED': 'tb_limit', 'RATE_LIMIT_EXCEEDED': 'tb_rate',
       'DOWNLOAD_NOT_CACHED': 'tb_notcached', 'ITEM_NOT_FOUND': 'tb_gone', 'DUPLICATE_ITEM': 'tb_dup',
       'ITEM_NOT_ALLOWED': 'tb_removed', 'DOWNLOAD_TOO_LARGE': 'tb_removed', 'BOZO_TORRENT': 'tb_dead', 'INVALID_HASH': 'tb_dead'}
TEXT = {  # (he, en, ru)
    'tb_auth': (u'TorBox דחה את המפתח. העתיקו אותו שוב מהאתר.', 'TorBox refused the key. Copy it again from the site.', u'TorBox отклонил ключ. Скопируйте его с сайта ещё раз.'),
    'tb_plan': (u'המנוי ב-TorBox לא כולל את זה', 'Your TorBox plan does not include this', u'Ваш тариф TorBox этого не включает'),
    'tb_limit': (u'הגעתם למגבלה של חשבון TorBox', 'Your TorBox account reached its limit', u'Достигнут лимит аккаунта TorBox'),
    'tb_rate': (u'יותר מדי בקשות ל-TorBox', 'Too many requests to TorBox', u'Слишком много запросов к TorBox'),
    'tb_notcached': (u'הקובץ לא מוכן ב-TorBox', 'TorBox does not have the file ready', u'Файл не готов в TorBox'),
    'tb_gone': (u'הקובץ כבר לא נמצא ב-TorBox', 'The file is no longer at TorBox', u'Файла больше нет в TorBox'),
    'tb_removed': (u'TorBox לא מאפשר את הקובץ הזה', 'TorBox does not allow this file', u'TorBox не разрешает этот файл'),
    'pack_no_match': (u'הפרק הזה לא נמצא בחבילה', 'This episode is not in the pack', u'Этой серии нет в раздаче'),
    'file_mismatch': (u'הקישור מוביל לפרק אחר', 'The link leads to another episode', u'Ссылка ведёт на другую серию'),
    'tb_error': (u'TorBox לא ענה כראוי', 'TorBox did not answer properly', u'TorBox ответил некорректно'),
    'none': (u'TorBox: אין מפתח - לחצו כדי להקליד', 'TorBox: no key - press to type it', u'TorBox: нет ключа - нажмите, чтобы ввести'),
    'key': (u'מפתח API של TorBox (מהגדרות החשבון באתר torbox.app)', 'TorBox API key (from the account settings at torbox.app)', u'API-ключ TorBox (из настроек аккаунта на torbox.app)'),
    'out': (u'ניתוק TorBox ומחיקת המפתח', 'Sign out of TorBox and remove the key', u'Выйти из TorBox и удалить ключ'),
    'until': (u'TorBox: %s, מנוי עד %s', 'TorBox: %s, plan until %s', u'TorBox: %s, подписка до %s')}


def text(code, lang='en'):
    return TEXT.get(code, TEXT['tb_error'])[{'he': 0, 'ru': 2}.get(lang, 1)]


class TBError(Exception):
    def __init__(self, code, why=''):
        Exception.__init__(self, code)
        self.code, self.why = code, why or ''


def tb_error(word, status=None):
    w = str(word or '').upper()
    return ERR[w] if w in ERR else 'tb_auth' if status == 401 else 'tb_rate' if status == 429 else 'tb_error'


def slim(files):
    return [{'id': int(f['id']), 'name': str(f.get('name') or f.get('short_name') or ''), 'size': int(f.get('size') or 0)}
            for f in (files if isinstance(files, list) else []) if isinstance(f, dict) and f.get('id') is not None]


def _base(p):
    return str(p or '').replace('\\', '/').split('/')[-1]


def _squash(s):
    return re.sub(u'[^a-z0-9\u0080-￿]+', '', str(s).lower())


def names(url, name):
    """does the address TorBox handed out name that file (append_name=true)?"""
    want = _squash(_base(name))
    # a whole part of the address, never a piece of one ('1.mkv' is inside '11.mkv')
    return len(want) > 3 and any(_squash(unquote_plus(u)) == want for u in re.split(r'[/?&=]', str(url or '').split('#')[0]))


# ---------------------------------------------------------------------- the state machine (see web/torbox.js)
def _fail(st, error, why=''):
    st['ph'] = 'end'
    return st, {'do': 'fail', 'error': error, 'why': why or '', 'id': st['id'], 'del': st['mine']}


def _pick(st, files):
    H, hint = {}, st['hint']
    if hint.get('fileName'):
        H['fileName'] = _base(hint['fileName'])
    m = linkcore.match_file(files, st['want'], H)
    idx = hint.get('fileIdx')
    if not hint.get('fileName') and idx is not None and idx >= 0:
        k = linkcore.match_file(files, st['want'], {'fileId': idx})
        # only where the names decide nothing: TorBox numbers its files by itself
        if not k.get('error') and (m.get('error') or (m.get('why') == 'largest' and k['size'] * 10 >= m['size'] * 3)):
            m = k
    return m


def _link(st, files, guess):
    m = _pick(st, files)
    if m.get('error'):
        return _fail(st, m['error'], m.get('why'))
    st.update(file=m['fileId'], name=m['name'], size=m['size'], guess=guess,
              same=len([1 for f in files if _squash(_base(f['name'])) == _squash(_base(m['name']))]) > 1)
    if not st['id']:
        st['ph'] = 'add'
        return st, {'do': 'add'}
    st['ph'] = 'link'
    return st, {'do': 'link', 'id': st['id'], 'file': st['file'], 'name': st['name']}


def _info(st):
    st['ph'] = 'info'
    return st, {'do': 'info', 'id': st['id']}


def _go(st, look):
    look = st['look'] = look or {}
    files = look.get('files') or []
    st.update(id=str(look.get('have') or ''), mine=False, file=None)
    st['via'] = 'owned' if st['id'] else 'added'
    if st['id']:
        return _link(st, files, not look.get('kept')) if files else _info(st)
    if not look.get('cached'):
        return _fail(st, 'tb_notcached')
    if files:
        return _link(st, files, True)
    st['ph'] = 'add'
    return st, {'do': 'add'}


def tb_start(inp, now):
    st = {'ph': 'look', 'id': '', 'mine': False, 'via': 'added', 't0': now, 'n': 0, 'again': False, 'guess': False, 'file': None,
          'name': '', 'size': 0, 'look': None, 'want': inp.get('want') or {}, 'hint': inp.get('hint') or {}}
    return _go(st, inp['look']) if inp.get('look') else (st, {'do': 'look'})


def _mine(st, tid):
    """ours = not in the account before the add. '*' = the list was cut (more than one page): nothing is called ours"""
    ids = [str(x) for x in (st['look'] or {}).get('ids') or []]
    return '*' not in ids and str(tid) not in ids


def tb_step(st, ev):
    if st['ph'] == 'end':
        return st, {'do': 'fail', 'error': 'tb_error', 'why': 'ended', 'id': st['id'], 'del': False}
    if ev.get('abort'):
        return _fail(st, 'aborted')
    err = ev.get('err')
    if err:
        if st['ph'] == 'link' and st['guess'] and err == 'tb_gone' and (st['mine'] or st['again']):
            st['guess'] = False
            return _info(st)
        if not st['again'] and ((st['via'] == 'owned' and err == 'tb_gone') or (st['ph'] == 'add' and err == 'tb_dup')):
            st.update(again=True, ph='look', id='', mine=False)
            return st, {'do': 'look'}
        return _fail(st, err)
    r = ev.get('ok') or {}
    if st['ph'] == 'look':
        return _go(st, r)
    if st['ph'] == 'add':
        if r.get('id') in (None, ''):
            return _fail(st, 'tb_notcached', 'add')
        st.update(id=str(r['id']), t0=ev['now'], n=0, mine=_mine(st, r['id']))
        if st['file'] is not None:
            st['ph'] = 'link'
            return st, {'do': 'link', 'id': st['id'], 'file': st['file'], 'name': st['name']}
        return _info(st)
    if st['ph'] == 'wait':
        return _info(st)
    if st['ph'] == 'info':
        files = slim(r.get('files'))
        if r.get('ready') and files:
            return _link(st, files, False)
        spent = ev['now'] - st['t0']
        if spent >= CFG['readyCutMs']:
            return _fail(st, 'tb_notcached', str(r.get('state') or ''))
        ms = min(CFG['pollMs'][st['n']] if st['n'] < len(CFG['pollMs']) else CFG['pollSteadyMs'], CFG['readyCutMs'] - spent)
        st['n'] += 1
        st['ph'] = 'wait'
        return st, {'do': 'wait', 'ms': ms}
    url = r.get('url') or ''
    if not re.match(r'https://', url, re.I):
        return _fail(st, 'tb_dead', 'no_link')
    if st['guess'] and (st['same'] or not names(url, st['name'])):
        st['guess'] = False
        return _info(st)
    st['ph'] = 'end'
    return st, {'do': 'done', 'id': st['id'], 'url': url, 'name': _base(st['name']), 'size': st['size'], 'file': st['file'],
                'mine': st['mine'], 'via': st['via']}


def tb_run(inp, t0, events=None):
    st, act = tb_start(inp, t0)
    out = [act]
    for ev in events or []:
        st, act = tb_step(st, ev)
        out.append(act)
    return out


def tb_drive(io, inp):
    """io = {'call'(action) -> answer (raises TBError), 'sleep'(ms), 'now'() ms, 'aborted'(), 'on_add'(id, mine), 'on_files'}"""
    st, act = tb_start(inp, io['now']())
    while act['do'] not in ('done', 'fail'):
        if io['aborted']():
            ev = {'abort': 1}
        elif act['do'] == 'wait':
            io['sleep'](act['ms'])
            ev = {'tick': 1}
        else:
            try:
                d = io['call'](act) or {}
                if act['do'] == 'add' and d.get('id') not in (None, ''):
                    io['on_add'](str(d['id']), _mine(st, d['id']))
                if act['do'] == 'info' and d.get('ready'):
                    io['on_files'](slim(d.get('files')))
                ev = {'ok': d}
            except TBError as exc:
                ev = {'abort': 1} if io['aborted']() else {'err': exc.code}
        ev['now'] = io['now']()
        st, act = tb_step(st, ev)
    return act


# ---------------------------------------------------------------------- the journal (pure, changes j)
def j_add(j, tid, h, now):
    j[tid] = {'hash': h, 'st': 'added', 'ts': now, 'until': now + CFG['addedMin'] * MIN, 'files': []}


def j_mark(j, tid, st, now):
    """in_use | ready -> the ids that have to be deleted now"""
    if st == 'in_use':
        for k, r in j.items():
            if k != tid and r['st'] == 'in_use':
                r['st'], r['until'] = 'ready', min(r['until'], now + CFG['readyMin'] * MIN)
    if tid in j and not (st == 'ready' and j[tid]['st'] == 'in_use'):
        j[tid].update(st=st, ts=now, until=now + (CFG['inUseMin'] if st == 'in_use' else CFG['readyMin']) * MIN)
    return sorted([k for k in j if j[k]['st'] == 'ready'], key=lambda k: (-j[k]['ts'], k))[CFG['readyCap']:]


def j_due(j, now):
    return sorted(k for k in j if j[k]['until'] <= now)


def j_find(j, h, now):
    hit = [(j[k]['ts'], k) for k in j if j[k]['hash'] == h and j[k]['st'] != 'added' and j[k]['until'] > now]
    return max(hit)[1] if hit else ''


def _now():
    return int(time.time() * 1000)


def _par(*jobs):
    """run the jobs side by side -> their results; the first error is raised"""
    out, errs = [None] * len(jobs), []

    def run(i, fn):
        try:
            out[i] = fn()
        except Exception as exc:
            errs.append(exc)
    ts = [threading.Thread(target=run, args=(i, fn), daemon=True) for i, fn in enumerate(jobs[1:], 1)]
    for t in ts:
        t.start()
    run(0, jobs[0])
    for t in ts:
        t.join()
    if errs:
        raise errs[0]
    return out


_FILE_LOCK = threading.RLock()


class TorBox(object):
    """one account. state: a json file of this device ({journal, mem}); '' = in memory. http: a requests session"""

    def __init__(self, key, state='', http=None, log=None):
        self.key, self.state, self.log = (key or '').strip(), state, log or (lambda m: None)
        self._http, self._data = http, None
        self._looks, self._bucket, self._pause, self._stop = {}, [0, 0], 0, False
        try:                                        # each link of a press has its own object: a 429 holds for all
            p = int(self._read().get('pause') or 0)
            self._pause = p if p <= _now() + CFG['ratePauseMs'] else 0
        except (TypeError, ValueError):
            pass

    # ------------------------------------------------------------------ the small state file
    def _read(self):
        if self.state:
            try:
                with open(self.state, encoding='utf-8') as fh:
                    d = json.load(fh)
                if isinstance(d, dict) and isinstance(d.get('journal'), dict) and isinstance(d.get('mem'), dict):
                    return d
            except (OSError, ValueError):
                pass
            return {'journal': {}, 'mem': {}}
        if self._data is None:
            self._data = {'journal': {}, 'mem': {}}
        return self._data

    def _write(self, fn):
        with _FILE_LOCK:
            d = self._read()                        # read again each time: another press may have written
            out = fn(d)
            if self.state:
                try:
                    tmp = '%s.%d.tmp' % (self.state, os.getpid())
                    with open(tmp, 'w', encoding='utf-8') as fh:
                        json.dump(d, fh)
                    os.replace(tmp, self.state)
                except OSError as exc:
                    self.log('torbox: state not saved: %s' % type(exc).__name__)
            return out

    def journal(self):
        return self._read()['journal']

    # ------------------------------------------------------------------ requests
    def api(self, method, path, params=None, js=None, form=None, is_del=False):
        if not self.key:
            raise TBError('tb_auth')
        now = _now()
        if now - self._bucket[0] >= CFG['windowMs']:
            self._bucket = [now, 0]
        self._bucket[1] += 1
        if not is_del and (now < self._pause or self._bucket[1] > CFG['perMin']):
            raise TBError('tb_rate')
        if self._http is None:
            import requests
            self._http = requests.Session()         # one kept connection for the whole press
        try:
            r = self._http.request(method, API + path, params=params, json=js, timeout=CFG['timeoutS'],
                                   files=dict((k, (None, v)) for k, v in form.items()) if form else None,
                                   headers={'Authorization': 'Bearer ' + self.key})
        except Exception as exc:                    # never str(exc): the address can hold the key
            raise TBError('tb_error', type(exc).__name__)
        try:
            b = r.json()
        except ValueError:
            b = {}
        b = b if isinstance(b, dict) else {}
        if 200 <= r.status_code < 300 and b.get('success') is True:
            return b.get('data')
        code = tb_error(b.get('error'), r.status_code)
        if code == 'tb_rate':
            self._pause = now + CFG['ratePauseMs']
            self._write(lambda d: d.update(pause=self._pause))
        raise TBError(code, str(b.get('error') or ''))

    def user(self):
        u = self.api('GET', '/user/me') or {}
        return {'name': str(u.get('email') or ''), 'until': str(u.get('premium_expires_at') or '')[:10]}

    def check(self, hashes):
        """which of these hashes are cached: one request per 100, kept lookMin -> {hash: bool}"""
        now = _now()
        al = [h for h in dict.fromkeys(str(x or '').lower() for x in hashes or []) if re.match(r'^[a-f0-9]{40}$', h)]
        need = [h for h in al if h not in self._looks or now - self._looks[h]['at'] >= CFG['lookMin'] * MIN]
        for i in range(0, len(need), 100):
            part = need[i:i + 100]
            got = self.api('POST', '/torrents/checkcached', params={'format': 'object', 'list_files': 'true'}, js={'hashes': part}) or {}
            by = dict((str(v.get('hash') or k).lower(), v) for k, v in got.items() if isinstance(v, dict)) if isinstance(got, dict) else {}
            for h in part:
                self._looks[h] = {'at': now, 'cached': h in by, 'files': slim(by[h].get('files')) if h in by else []}
        return dict((h, self._looks[h]['cached']) for h in al if h in self._looks)

    def account(self):
        try:
            a = self.api('GET', '/torrents/mylist', params={'bypass_cache': 'true', 'files': 'false'})
        except TBError as exc:
            if exc.code != 'tb_gone':
                raise
            a = []
        by, ids = {}, []
        for t in a if isinstance(a, list) else []:
            if isinstance(t, dict) and t.get('id') is not None:
                ids.append(str(t['id']))
                if t.get('download_present'):
                    for h in [t.get('hash')] + list(t.get('alternative_hashes') or []):
                        if h:
                            by[str(h).lower()] = str(t['id'])
        if len(ids) >= CFG['pageCap']:
            ids.append('*')
        return {'by': by, 'ids': ids}

    def look(self, h, fresh=False):
        if not fresh:
            j = self.journal()
            tid = j_find(j, h, _now())
            if tid:
                return {'cached': True, 'have': tid, 'files': j[tid].get('files') or [], 'ids': [], 'kept': bool(j[tid].get('own'))}
        else:
            self._looks.pop(h, None)
        _, acc = _par(lambda: self.check([h]), self.account)
        lk = self._looks.get(h) or {}
        return {'cached': bool(lk.get('cached')), 'files': lk.get('files') or [], 'have': acc['by'].get(h, ''), 'ids': acc['ids']}

    # ------------------------------------------------------------------ cleanup
    def drop(self, tid):
        tid = str(tid)
        if tid not in self.journal():               # only what this device added
            return False
        try:
            self.api('POST', '/torrents/controltorrent', js={'torrent_id': int(tid), 'operation': 'delete'}, is_del=True)
            ok = True
        except TBError as exc:
            ok = exc.code == 'tb_gone'

        def fn(d):
            if ok:
                d['journal'].pop(tid, None)
            elif tid in d['journal']:
                d['journal'][tid]['until'] = 0
        self._write(fn)
        return ok

    def sweep(self, ahead_ms=0):
        return len([1 for t in j_due(self.journal(), _now() + ahead_ms) if self.drop(t)])

    def cancel(self):
        self._stop = True

    # ------------------------------------------------------------------ a hash -> an address
    def resolve(self, h, idx=None, fname='', want=None, look=None, pre=False):
        h = str(h or '').lower()
        if not re.match(r'^[a-f0-9]{40}$', h):
            raise TBError('tb_dead', 'hash')
        box = {'mine': '', 'ok': False, 'looked': False, 'files': None}

        def call(a):
            if a['do'] == 'look':
                fresh, box['looked'] = box['looked'], True
                return look if look and not fresh else self.look(h, fresh)
            if a['do'] == 'add':
                x = self.api('POST', '/torrents/createtorrent', form={'magnet': 'magnet:?xt=urn:btih:' + h, 'add_only_if_cached': 'true',
                                                                      'allow_zip': 'false', 'as_queued': 'false'})
                return {'id': (x or {}).get('torrent_id')}
            if a['do'] == 'info':
                x = self.api('GET', '/torrents/mylist', params={'bypass_cache': 'true', 'id': a['id']}) or {}
                return {'ready': bool(x.get('download_present')), 'state': x.get('download_state'), 'files': x.get('files')}
            u = self.api('GET', '/torrents/requestdl', params={'token': self.key, 'torrent_id': a['id'], 'file_id': a['file'], 'append_name': 'true'})
            return {'url': str(u or '')}

        def on_add(tid, mine):
            if mine:
                box['mine'] = tid
                self._write(lambda d: j_add(d['journal'], tid, h, _now()))
        try:
            act = tb_drive({'call': call, 'sleep': lambda ms: time.sleep(ms / 1000.0), 'now': _now, 'aborted': lambda: self._stop,
                            'on_add': on_add, 'on_files': lambda f: box.update(files=f)},
                           {'want': want, 'hint': {'fileName': fname, 'fileIdx': idx}})
            if act['do'] == 'fail' or self._stop:
                raise TBError('aborted' if self._stop else act['error'], act.get('why'))
            box['ok'] = True

            def done(d):
                r = d['journal'].get(act['id'])
                if not r:
                    return []
                fl = box['files'] or (None if r.get('files') else (self._looks.get(h) or {}).get('files'))
                if fl and len(fl) <= CFG['filesCap']:
                    r['files'], r['own'] = fl, bool(box['files'])     # own = the torrent's own list, not the cache list
                    # the next press on this torrent asks only for the link
                return j_mark(d['journal'], act['id'], 'ready' if pre else 'in_use', _now())
            old = self._write(done)
            if old:                                 # not waited for: the press has its address
                threading.Thread(target=lambda: [self.drop(x) for x in old]).start()
            return act['url']
        finally:
            if box['mine'] and not box['ok']:       # every end that does not play deletes what it added
                self.drop(box['mine'])

    # ------------------------------------------------------------------ which account had this hash last
    def known(self, h):
        m = self._read()['mem'].get(h) or {}
        return m.get('by') or '' if _now() - (m.get('t') or 0) < CFG['memH'] * 3600000 else ''

    def won(self, h, by):
        def fn(d):
            m = d['mem']
            m[h] = {'by': by, 't': _now()}
            for k in sorted(m, key=lambda k: -m[k]['t'])[CFG['memCap']:]:
                del m[k]
        self._write(fn)


def both(tb, h, idx, fname, want, rd, rd_known=False):
    """-> (address, 'tb' | 'rd'). The cached question goes to both side by side: TorBox has one that changes nothing
    (checkcached), Real-Debrid has none any more, so there it is what is known without an add (rd_known). The first
    account known to have the file is used; only ONE of them is added to at a time. rd() = the caller's own way"""
    h, box, ev = str(h or '').lower(), {}, threading.Event()

    def ask():
        try:
            box['look'] = tb.look(h)
        except Exception as exc:
            box['look'] = {}
            tb.log('torbox: not asked: %s' % getattr(exc, 'code', type(exc).__name__))
        ev.set()

    def asked():
        if 't' not in box:
            box['t'] = threading.Thread(target=ask, daemon=True)
            box['t'].start()

    def has():
        lk = box.get('look') or {}
        return bool(lk.get('cached') or lk.get('have'))
    first = tb.known(h) or ('rd' if rd_known else '')
    if not first:
        asked()
        ev.wait(CFG['headMs'] / 1000.0)
        first = 'tb' if has() else 'rd'
    err = None
    for who in (('tb', 'rd') if first == 'tb' else ('rd', 'tb')):
        if err is not None and who == 'tb':
            asked()
            ev.wait(CFG['timeoutS'])
            if not has():
                break
        try:
            url = tb.resolve(h, idx, fname, want, look=box.get('look') if has() else None) if who == 'tb' else rd()
            tb.won(h, who)
            return url, who
        except Exception as exc:
            if who == 'tb':
                tb.log('torbox: %s' % getattr(exc, 'code', type(exc).__name__))
            err = err if err is not None and who == 'tb' else exc
    raise err
