# -*- coding: utf-8 -*-
"""Continue watching inside Kodi (the logic is marks.py, the web's marks.js twin):
  * the store (bn_marks.json, every user's marks; the active user from users.py) and the controller of the player
    (service.py: start / playing / play / pause / ended / close / mark);
  * the start place of the BN link list (web player.js: markEv(s, 'start') || resumeOf(key));
  * the screens of ?a=continue: Continue watching, its History, the stops of one video (web #/continue, #/continue/
    history, #/continue/history/<key>), Remove with Undo;
  * Google Drive: the finished viewings of the outbox -> BN Stream/Sync/<user>/continue-history.json (gdrive.js
    archiveMarks), from the Drive sync.
Window(home) properties: bn_marks_rev (changed at every write: an open BN home redraws its rail), bn_marks_pend
(a History row's play-from), BN.MarkOk (the player's Mark button is shown)."""
import json
import threading
import time

import xbmc
import xbmcgui

from . import marks as MK
from .common import PROFILE, load, update, log, monitor

HOME = xbmcgui.Window(10000)
REV = 'bn_marks_rev'
MARK_OK = 'BN.MarkOk'


def lang():
    try:
        from .common import ui_lang
        return ui_lang()
    except Exception:
        return 'he'


def s(key, *a):
    t = MK.s(key, lang())
    return t % a if a else t


def bidi(text):
    """a Hebrew line that opens with a Latin letter or a digit (S01E02, 12:34) reads right-to-left (bnwin_core.rlm)"""
    try:
        from .bnwin_core import rlm
        return rlm(text, lang() == 'he')
    except Exception:
        return text


def now_ms():
    return int(time.time() * 1000)


def uid():
    try:
        from . import users
        return users.store_current(PROFILE)
    except Exception:
        return 'u1'


# ---------------------------------------------------------------- the store
def read_all():
    return MK.all_of(load(MK.KEY_FILE, None))


def read():
    return MK.user_of(read_all(), uid())


def _bump():
    HOME.setProperty(REV, str(time.time()))


def write(st):
    u = uid()
    update(MK.KEY_FILE, lambda cur: MK.put_user(cur, u, st), {'v': 1, 'u': {}})
    _bump()


def change(fn):
    """read-change-write of the active user's marks under the file lock: fn(st) -> st"""
    u = uid()
    update(MK.KEY_FILE, lambda cur: MK.put_user(cur, u, fn(MK.user_of(cur, u))), {'v': 1, 'u': {}})
    _bump()


class _Env(object):
    def read(self):
        return read()

    def write(self, st):
        write(st)

    def now(self):
        return now_ms()

    def set_timer(self, fn, seconds):
        tok = {'off': False}

        def run():
            end = time.time() + seconds
            while not tok['off']:
                left = end - time.time()
                if left <= 0:
                    break
                if monitor().waitForAbort(min(1.0, left)):
                    return
            if not tok['off']:
                try:
                    fn()
                except Exception as e:
                    log('continue watching: pause stop: %s' % e, xbmc.LOGWARNING)
        threading.Thread(target=run, daemon=True).start()
        return tok

    def cancel(self, tok):
        tok['off'] = True


_CTL = None


def controller():
    global _CTL
    if _CTL is None:
        _CTL = MK.Controller(_Env())
    return _CTL


# ---------------------------------------------------------------- a History row's "play from here"
def pend_get():
    try:
        p = json.loads(HOME.getProperty(MK.PEND_PROP) or 'null')
    except ValueError:
        p = None
    return p if isinstance(p, dict) else None


def pend_set(key, t, d):
    HOME.setProperty(MK.PEND_PROP, json.dumps(MK.pend_of(key, t, d, now_ms())))


def pend_clear(key=None):
    p = pend_get()
    if p and (key is None or p.get('key') == key):
        HOME.clearProperty(MK.PEND_PROP)


def resume_of(history, key):
    """the synced resume point of key as marks.js gets it ({t, d, at ms}; None = none, under 30 s, or watched)"""
    for h in history or []:
        if isinstance(h, dict) and h.get('key') == key:
            p = h.get('progress')
            if not isinstance(p, dict) or isinstance(p.get('t'), bool):
                return None
            ts = h.get('ts')
            at = int(MK.num(ts) * 1000) if MK.num(ts) else 0
            return MK.resume_ok({'t': MK.num(p.get('t')), 'd': MK.num(p.get('d')), 'at': at})
    return None


def start_place(key, history):
    """web player.js: markEv(s, 'start') || resumeOf(key) -> seconds (0 = from the beginning)"""
    r = resume_of(history, key)
    try:
        got = controller().event('start', {'key': key, 'resume': r}, pend=pend_get())
    except Exception as e:
        log('continue watching: start: %s' % e, xbmc.LOGWARNING)
        got = None
    if got and MK.num(got.get('t')) > 0:
        return int(MK.num(got['t']))
    return int(MK.num(r['t'])) if r else 0


# ---------------------------------------------------------------- the screens (?a=continue)
BASE = 'plugin://plugin.video.nova/'


def _url(**kw):
    from urllib.parse import urlencode
    return BASE + '?' + urlencode(kw)


def _poster(rec):
    return rec.get('poster') or (rec.get('entry') or {}).get('thumb') or ''


def open_rec(rec, at=None):
    """marks.js reopen: the BN link list of the title (it starts at the lock / at the History row's place)"""
    key = str(rec.get('key') or '')
    if at is not None:
        pend_set(key, at, rec.get('d'))
    a = MK.reopen_args(rec)
    if a:
        xbmc.executebuiltin('RunPlugin(%s)' % _url(a='bn', w='ladder', **a))
        return
    play = (rec.get('entry') or {}).get('play') or ''
    if play.startswith(BASE):
        xbmc.executebuiltin('RunPlugin(%s)' % play)
    elif play:
        xbmc.executebuiltin('PlayMedia(%s)' % play)


def _note(text, ms=3000):
    xbmcgui.Dialog().notification('BN Stream', text, xbmcgui.NOTIFICATION_INFO, ms)


def _shown(it):
    """marks.js shown(): the card shows the newer of the lock and the synced resume point"""
    return MK.place_of(it, resume_of(load('history.json', []), it.get('key')))


def listing(handle):
    import xbmcplugin
    xbmcplugin.setPluginCategory(handle, s('m_continue'))
    xbmcplugin.setContent(handle, 'videos')
    st = read()
    h = xbmcgui.ListItem(u'[B]%s[/B]' % s('mk_hist'))
    h.setArt({'icon': 'DefaultFolder.png'})
    xbmcplugin.addDirectoryItem(handle, _url(a='continue', v='history'), h, isFolder=True)
    its = MK.items(st)
    if not its:
        li = xbmcgui.ListItem(s('mk_none'))
        li.setProperty('IsPlayable', 'false')
        xbmcplugin.addDirectoryItem(handle, _url(a='noop'), li, isFolder=False)
    for it in its:
        pl = _shown(it)
        sub = bidi(u' · '.join(x for x in (it.get('sub') or '', MK.of_text(MK.clock(pl['t']), MK.clock(pl['d']) if pl['d'] else '?', lang())) if x))
        li = xbmcgui.ListItem(it.get('title') or it.get('key'), sub)
        p = _poster(it)
        li.setArt({'thumb': p, 'poster': p, 'fanart': (it.get('entry') or {}).get('fanart') or ''})
        from .kodi19 import vtag
        tag = vtag(li)
        tag.setTitle(it.get('title') or '')
        tag.setPlot(u'%s\n%s' % (sub, bidi(s('mk_at', MK.clock(pl['t'])))))
        li.addContextMenuItems([(s('mk_rm'), 'RunPlugin(%s)' % _url(a='continue_do', do='rm', k=it.get('key')))])
        xbmcplugin.addDirectoryItem(handle, _url(a='continue_do', do='open', k=it.get('key')), li, isFolder=False)
    xbmcplugin.endOfDirectory(handle, cacheToDisc=False)


def history(handle):
    import xbmcplugin
    xbmcplugin.setPluginCategory(handle, s('mk_hist_t'))
    xbmcplugin.setContent(handle, 'videos')
    st = read()
    n_out = len(st['out'])
    if n_out:
        li = xbmcgui.ListItem(s('mk_wait', n_out))
        xbmcplugin.addDirectoryItem(handle, _url(a='gd_menu'), li, isFolder=True)
    lst = MK.past(st)
    if not lst:
        li = xbmcgui.ListItem(s('mk_hist_none'))
        xbmcplugin.addDirectoryItem(handle, _url(a='continue'), li, isFolder=True)
    else:
        li = xbmcgui.ListItem(s('mk_hist_about'))
        from .kodi19 import vtag
        vtag(li).setPlot(s('mk_hist_about'))
        xbmcplugin.addDirectoryItem(handle, _url(a='noop'), li, isFolder=False)
    from datetime import datetime
    for h in lst:
        stops = [x for x in (h.get('stops') or []) if isinstance(x, dict) and not x.get('end')]
        last = stops[-1] if stops else None
        state = s('mk_why_end') if h.get('done') else (s('mk_in_cw') if st['items'].get(h.get('key')) else '')
        when = datetime.fromtimestamp(MK.num(h.get('last')) / 1000.0).strftime('%d/%m/%Y %H:%M') if h.get('last') else ''
        sub = bidi(u' · '.join(x for x in (h.get('sub') or '', MK.clock(last['t']) if last else '', state, when) if x))
        li = xbmcgui.ListItem(h.get('title') or h.get('key'), sub)
        from .kodi19 import vtag
        vtag(li).setPlot(sub)
        p = _poster(h)
        li.setArt({'thumb': p, 'poster': p})
        xbmcplugin.addDirectoryItem(handle, _url(a='continue', v='stops', k=h.get('key')), li, isFolder=True)
    xbmcplugin.endOfDirectory(handle, cacheToDisc=False)


def stops(handle, key):
    import xbmcplugin
    from datetime import datetime
    st = read()
    h = st['hist'].get(key)
    xbmcplugin.setPluginCategory(handle, (h or {}).get('title') or s('mk_hist_t'))
    if not h:
        li = xbmcgui.ListItem(s('mk_gone'))
        xbmcplugin.addDirectoryItem(handle, _url(a='continue', v='history'), li, isFolder=True)
        xbmcplugin.endOfDirectory(handle, cacheToDisc=False)
        return
    head = bidi(u' · '.join(x for x in (h.get('sub') or '', s('mk_why_end') if h.get('done') else (s('mk_in_cw') if st['items'].get(key) else '')) if x))
    if head:
        xbmcplugin.addDirectoryItem(handle, _url(a='noop'), xbmcgui.ListItem(head), isFolder=False)
    xbmcplugin.addDirectoryItem(handle, _url(a='noop'), xbmcgui.ListItem(u'[B]%s[/B]' % s('mk_stops')), isFolder=False)
    for x in reversed([y for y in (h.get('stops') or []) if isinstance(y, dict)]):
        when = datetime.fromtimestamp(MK.num(x.get('at')) / 1000.0).strftime('%d/%m/%Y %H:%M') if x.get('at') else ''
        if x.get('end'):
            li = xbmcgui.ListItem(u'[COLOR grey]%s[/COLOR]' % MK.why_text('end', lang()), when)
            xbmcplugin.addDirectoryItem(handle, _url(a='noop'), li, isFolder=False)
            continue
        t = MK.clock(x.get('t')) + (u' / ' + MK.clock(x.get('d')) if x.get('d') else u'')
        li = xbmcgui.ListItem(bidi(u'%s  ·  %s' % (MK.ltr(t), MK.why_text(x.get('why'), lang()))), when)
        from .kodi19 import vtag
        vtag(li).setPlot(u'%s\n%s' % (bidi(s('mk_play_at', MK.clock(x.get('t')))), when))
        xbmcplugin.addDirectoryItem(handle, _url(a='continue_do', do='from', k=key, t=str(MK.num(x.get('t'))),
                                                 d=str(MK.num(x.get('d')))), li, isFolder=False)
    xbmcplugin.endOfDirectory(handle, cacheToDisc=False)


def route(handle, p):
    v = p.get('v') or ''
    if v == 'history':
        return history(handle)
    if v == 'stops':
        return stops(handle, p.get('k') or '')
    return listing(handle)


def action(p):
    do, key = p.get('do') or '', p.get('k') or ''
    st = read()
    if do == 'open':
        it = st['items'].get(key)
        if it:
            open_rec(it)
        return
    if do == 'from':
        h = st['hist'].get(key)
        if h:
            d = MK.num(p.get('d')) or MK.num((st['items'].get(key) or {}).get('d'))
            rec = dict(h)
            rec['d'] = d
            open_rec(rec, MK.num(p.get('t')))
        return
    if do == 'rm':
        back = st['items'].get(key)
        if not back:
            return
        change(lambda x: MK.remove(x, key, now_ms()))
        # the web's toast with Undo: Kodi's notification has no button, so a short question offers it (6 s, then the
        # removal stays); the list is refreshed after it (a refresh under the question closed it at once)
        title = back.get('title') or key
        if xbmcgui.Dialog().yesno(s('mk_removed'), title, nolabel=s('mk_rm'), yeslabel=s('mk_undo'), autoclose=6000):
            change(lambda x: MK.restore(x, back, now_ms()) if not x['items'].get(key) else x)
        xbmc.executebuiltin('Container.Refresh')


# ---------------------------------------------------------------- Google Drive (gdrive.js archiveMarks)
def archive(d, folder_of):
    """every user's outbox of this device -> <user folder>/continue-history.json; an entry leaves the app only after
    Drive took it. d: the Drive client, folder_of(uid) -> folder id. -> number archived"""
    from . import gdrive
    raw, n = MK.waiting_all(load(MK.KEY_FILE, None))
    if not n:
        return 0
    update(MK.KEY_FILE, lambda cur: MK.waiting_all(cur)[0], {'v': 1, 'u': {}})
    from . import users
    known = set(u.get('id') for u in users.store_users(PROFILE) if isinstance(u, dict) and not u.get('deleted'))
    done = 0
    for u in list(raw['u'].keys()):
        x = raw['u'][u]
        ents = [x['out'][k] for k in x.get('out', {}) if isinstance(x['out'][k], dict)] if isinstance(x, dict) else []
        if not ents or u not in known or not gdrive.uid_ok(u):
            continue
        folder = folder_of(u)
        old = None
        found = d.list(folder, name=gdrive.CONT_FILE)
        if found:
            import os
            import xbmcvfs
            tmp = os.path.join(xbmcvfs.translatePath('special://temp/'), 'gd_cont_%s.json' % u)
            d.download(found[0]['id'], tmp)
            try:
                with open(tmp, encoding='utf-8') as f:
                    old = json.load(f)              # a damaged file is never replaced unread (ValueError: not now)
            finally:
                os.remove(tmp)
        doc = gdrive.merge_continue(old, [MK.archive_send(e) for e in ents])
        import os
        import xbmcvfs
        tmp = os.path.join(xbmcvfs.translatePath('special://temp/'), 'gd_cont_up_%s.json' % u)
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(doc, f, ensure_ascii=False)
        try:
            d.upload(tmp, folder, gdrive.CONT_FILE, 'application/json', replace=True)
        finally:
            os.remove(tmp)

        def took(cur, u=u, ents=ents):
            a = MK.all_of(cur)
            if not isinstance(a['u'].get(u), dict):
                return a                            # the profile was deleted meanwhile
            return MK.put_user(a, u, MK.archived(MK.norm(a['u'][u]), ents))
        update(MK.KEY_FILE, took, {'v': 1, 'u': {}})
        done += len(ents)
    if done:
        _bump()
    return done
