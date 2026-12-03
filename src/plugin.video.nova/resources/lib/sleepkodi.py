# -*- coding: utf-8 -*-
"""V9.0 (4יד): the Kodi side of "Fell asleep" - the playback loop (service.py starts run() in a thread per playback),
the "Still watching?" prompt, the action, and the "Fell asleep" folder / pairing / accuracy screen (default.py).
The decisions are in sleepwatch.py (pure, unit-tested). Uses common.monitor() - never its own xbmc.Monitor."""
import json
import time

import xbmc
import xbmcgui

from resources.lib import sleepwatch as SW
from resources.lib.common import ADDON, load, log, monitor, ui_lang, update

FILE = 'sleep.json'
WIN = xbmcgui.Window(10000)
SEEK_PROP = 'BN.SleepSeek'


def L(key):
    return SW.s(key, ui_lang())


def _num(sid, default):
    try:
        return int(float(ADDON.getSetting(sid) or default))
    except ValueError:
        return default


def cfg():
    act = _num('sleep_action', 0)
    rule = _num('sleep_resume', 0)
    store = load(FILE, {})
    learn = store.get('learn') or {}
    learn_n = _num('sleep_learn', 2)
    return {'on': ADDON.getSetting('sleep_on') == 'true', 'delay_min': _num('sleep_delay', 15),
            'extra_min': SW.learned_extra(learn), 'prompt_s': max(30, min(180, _num('sleep_prompt', 90))),
            'cool_min': _num('sleep_cool', 30), 'live': ADDON.getSetting('sleep_live') == 'true',
            'learning': learn.get('sessions', 0) < learn_n, 'start_h': _num('sleep_from', 20),
            'end_h': _num('sleep_to', 6), 'naps': ADDON.getSetting('sleep_naps') == 'true',
            'ignore_until': float(store.get('ignore_until') or 0),
            'action': SW.ACTIONS[act] if 0 <= act < len(SW.ACTIONS) else 'pause',
            'rule': SW.RULES[rule] if 0 <= rule < len(SW.RULES) else 'onset', 'margin_min': _num('sleep_margin', 5),
            'saver': ADDON.getSetting('sleep_saver') != 'false', 'code': ADDON.getSetting('sleep_link')}


def fetch(code, timeout=10):
    """GET the hub's mailbox -> parsed message or None. Network trouble = None = no data = never act."""
    ch = SW.channel(code)
    if not ch:
        return None
    try:
        import urllib.request
        from resources.lib.transfer import HELPER, ORIGIN
        req = urllib.request.Request(HELPER + '/link/' + ch, headers={'Origin': ORIGIN, 'User-Agent': 'TeleNova-sleep'})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            if r.status != 200:
                return None
            return SW.parse(r.read(2048))
    except Exception:
        return None


def content_of(player):
    """the playing item as the history knows it (same key -> the ☾ mark shows in history too)"""
    from urllib.parse import urlencode
    try:
        tag = player.getVideoInfoTag()
        tmdb_id = tag.getUniqueID('tmdb') or xbmc.getInfoLabel('VideoPlayer.UniqueID(tmdb)')
        show, se, ep = tag.getTVShowTitle(), tag.getSeason(), tag.getEpisode()
        dur = player.getTotalTime()
    except (RuntimeError, AttributeError):
        return {'key': None}
    live = bool(xbmc.getCondVisibility('VideoPlayer.Content(livetv) | Player.IsInternetStream + !Player.SeekEnabled')) \
        or dur <= 0
    if show and ep > 0:
        title = tag.getTitle()
        label = '%s  S%02dE%02d  %s' % (show, se, ep, title)
        key = 'tv:%s:%s:%s' % (tmdb_id or show, se, ep)
        play = ('plugin://plugin.video.nova/?' + urlencode({'a': 'play', 'm': 'episode', 'id': tmdb_id, 's': se, 'e': ep,
                                                            'q': '%s %s' % (show, title)})) if tmdb_id else ''
    else:
        title = tag.getTitle() or xbmc.getInfoLabel('Player.Title')
        label, show, se, ep = title, '', None, None
        key = 'movie:%s' % (tmdb_id or title)
        play = ('plugin://plugin.video.nova/?' + urlencode({'a': 'play', 'm': 'movie', 'id': tmdb_id, 'q': title})) if tmdb_id else ''
    if not play:
        try:
            play = player.getPlayingFile()
        except RuntimeError:
            play = ''
    return {'key': key, 'label': label, 'title': title, 'show': show, 'season': se, 'episode': ep, 'play': play,
            'thumb': xbmc.getInfoLabel('Player.Art(thumb)'), 'live': live, 'duration': dur}


def _save_row(row, learn_outcome=None, session=False):
    def put(store):
        store = SW.add_row(store, row)
        if learn_outcome:
            store['learn'] = SW.learn_from(store.get('learn'), learn_outcome)
        if session:
            lr = dict(store.get('learn') or {})
            lr['sessions'] = lr.get('sessions', 0) + 1
            store['learn'] = lr
        return store
    try:
        update(FILE, put, {})
    except Exception as e:
        log('sleep log: %s' % e, xbmc.LOGWARNING)


def _prompt(c):
    """the mandatory "Still watching?" - a non-modal notification first, then the dialog with a timeout.
    -> (answered, ignore_tonight)"""
    t = c['prompt_s']
    what = {'stop': L('do_stop'), 'mark': L('do_mark')}.get(c['action'], L('do_pause'))
    xbmcgui.Dialog().notification(L('prompt_h'), L('awake_btn'), xbmcgui.NOTIFICATION_INFO, 5000, False)
    shown = time.time()
    dlg = xbmcgui.Dialog()
    try:
        ret = dlg.yesnocustom(L('prompt_h'), L('prompt_t') % (t, what), L('other_btn'), L('awake_btn'), L('awake_btn'),
                              autoclose=t * 1000)
    except (AttributeError, TypeError):     # Kodi 18: no yesnocustom
        ret = dlg.yesno(L('prompt_h'), L('prompt_t') % (t, what), L('awake_btn'), L('awake_btn'), autoclose=t * 1000)
    back = time.time()
    answered = SW.prompt_answered(shown, back, t, ret)
    return answered, ret == 2


def _act(player, c, content, ev):
    """the action after an unanswered prompt; returns the logged action type and the stop position"""
    try:
        pos = player.getTime()
    except RuntimeError:
        pos = ev.get('detected_pos') or 0
    kind = c['action']
    if kind in ('pause', 'pause_list'):
        if not xbmc.getCondVisibility('Player.Paused'):
            player.pause()
        done = 'paused'
    elif kind == 'stop':
        player.stop()
        done = 'stopped'
    else:
        done = 'marked'
    if done != 'marked' and c['saver']:
        xbmc.executebuiltin('ActivateScreensaver')
    when = time.strftime('%H:%M', time.localtime(ev.get('onset_clock') or time.time()))
    xbmcgui.Dialog().notification(L('title'), L('done_h'), xbmcgui.NOTIFICATION_INFO, 10000, False)
    if done != 'marked':
        # the owner's "clear popup that says why": it waits on screen until he wakes and presses OK
        msg = L('done_t') % (when, content.get('label') or '')

        def show():
            xbmcgui.Dialog().ok(L('done_h'), msg)
            if kind == 'pause_list':
                xbmc.executebuiltin('ActivateWindow(Videos,plugin://plugin.video.nova/?a=asleep,return)')
        import threading
        threading.Thread(target=show, daemon=True).start()
    return done, pos


def run(player, gen_ok):
    """one playback: gen_ok() is False once another playback started. Polls only while playing and on."""
    _resume_seek(player)
    c = cfg()
    mon = monitor()
    started = time.time()
    content = content_of(player)
    key = content.get('key')
    has_mark = bool(key) and SW.marked(load(FILE, {}), key) is not None
    if not (c['on'] and c['code']):
        # off / not linked: no polling at all; only follow the position when this item carries a ☾ mark
        last = 0.0
        while has_mark and gen_ok() and not mon.waitForAbort(5):
            try:
                if not player.isPlayingVideo():
                    break
                last = player.getTime()
            except RuntimeError:
                break
        if has_mark:
            _clear_marks(key, last)
        return
    w = SW.Watch(c)
    learning_seen = False
    last_poll = 0.0
    msg = None
    last_pos = 0.0
    while gen_ok() and not mon.abortRequested():
        try:
            playing = player.isPlayingVideo()
            pos = player.getTime() if playing else None
        except RuntimeError:
            playing, pos = False, None
        if not playing:
            break
        now = time.time()
        msg = None
        paused = xbmc.getCondVisibility('Player.Paused')
        if not paused and now - last_poll >= SW.POLL_S:
            last_poll = now
            msg = fetch(c['code'])
        obs = {'playing': True, 'paused': paused, 'key': content.get('key'),
               'pos': pos, 'live': content.get('live'), 'idle_s': xbmc.getGlobalIdleTime(),
               'session_s': now - started, 'modal': xbmc.getCondVisibility('System.HasModalDialog')}
        out = w.step(now, obs, msg)
        if out:
            kind, ev = out
            log('sleep: %s %s' % (kind, (ev or {}).get('cancel', '')))
            if kind == 'learning':
                if not learning_seen:
                    learning_seen = True
                    _save_row(SW.make_row(ev, content, 'learning', now, c), 'learning', session=True)
            elif kind == 'detected':
                xbmcgui.Dialog().notification(L('title'), L('detected_n') % max(0, int((ev['prompt_at'] - now) / 60)),
                                              xbmcgui.NOTIFICATION_INFO, 3000, False)
            elif kind == 'cancel' and ev:
                _save_row(SW.make_row(ev, content, 'none', now, c), 'cancelled')
            elif kind == 'prompt':
                answered, ignore = _prompt(c)
                if ignore:
                    # "someone else is watching": in force for this playback too, not only from the store
                    w.cfg['ignore_until'] = _ignore_tonight(time.time())
                # the prompt blocked up to prompt_s: read the hub again so the decision uses data from now
                w.link.feed(fetch(c['code']), time.time())
                last_poll = time.time()
                now2 = time.time()
                # re-check the playback itself: same generation, still video, still the same item
                same = gen_ok()
                try:
                    same = same and player.isPlayingVideo() and content_of(player).get('key') == key
                except RuntimeError:
                    same = False
                obs2 = dict(obs, playing=bool(same), paused=xbmc.getCondVisibility('Player.Paused'),
                            idle_s=xbmc.getGlobalIdleTime())
                res, ev2 = w.prompt_done(now2, answered, obs2)
                if res == 'act' and not same:
                    res = 'cancel'
                    if ev2 is not None:
                        ev2 = dict(ev2, cancel=ev2.get('cancel') or 'item_changed')
                if res == 'awake':
                    _save_row(SW.make_row(ev2, content, 'none', now2, c), 'awake')
                elif res == 'act':
                    done, stop = _act(player, c, content, ev2)
                    _save_row(SW.make_row(ev2, content, done, time.time(), c, stop_pos=stop), 'asleep', session=True)
                elif ev2:
                    _save_row(SW.make_row(ev2, content, 'none', now2, c), 'cancelled')
        if pos is not None:
            last_pos = pos
        if mon.waitForAbort(1):
            break
    if has_mark:
        _clear_marks(key, last_pos)
    if learning_seen is False and time.time() - started >= 30 * 60 and c['learning']:
        _save_learning_session()


def _save_learning_session():
    def put(store):
        lr = dict(store.get('learn') or {})
        lr['sessions'] = lr.get('sessions', 0) + 1
        store['learn'] = lr
        return store
    try:
        update(FILE, put, {})
    except Exception:
        pass


def _ignore_tonight(now):
    """until the next rollover hour (06:00); pressed in daytime (naps) only until 20:00 today, so the coming
    night is not ignored -> the until time"""
    lt = time.localtime(now)
    until = time.mktime((lt.tm_year, lt.tm_mon, lt.tm_mday, 6, 0, 0, 0, 0, -1))
    if until <= now:
        until += 86400
    if 6 <= lt.tm_hour < 20:
        # daytime press: only this sitting (until 20:00 today at most)
        until = min(until, time.mktime((lt.tm_year, lt.tm_mon, lt.tm_mday, 20, 0, 0, 0, 0, -1)))

    def put(store):
        store['ignore_until'] = until
        return store
    try:
        update(FILE, put, {})
    except Exception as e:
        log('sleep ignore: %s' % e, xbmc.LOGWARNING)
    return until


def _clear_marks(key, pos):
    if SW.clear_if_past(load(FILE, {}), key, pos or 0, time.time()):
        def put(st):
            SW.clear_if_past(st, key, pos or 0, time.time())
            return st
        update(FILE, put, {})


def _resume_seek(player):
    """a play from the "Fell asleep" folder: seek to the chosen position once the video runs"""
    raw = WIN.getProperty(SEEK_PROP)
    if not raw:
        return
    WIN.clearProperty(SEEK_PROP)
    try:
        d = json.loads(raw)
        if time.time() - d.get('at', 0) > 600:
            return
        pos = float(d.get('pos', 0))
        if pos > 1:
            for _ in range(20):
                if player.isPlayingVideo() and player.getTotalTime() > 0:
                    break
                if monitor().waitForAbort(0.5):
                    return
            want = d.get('key')
            got = content_of(player).get('key')
            if not want or got != want:
                # another item started (the intended play failed / was cancelled): never seek it
                log('sleep seek: skipped, item %s is not %s' % (got, want))
                return
            player.seekTime(pos)
    except Exception as e:
        log('sleep seek: %s' % e, xbmc.LOGWARNING)


# ------------------------------------------------------------------ default.py screens
def folder_rows(handle, url):
    import xbmcplugin
    store = load(FILE, {})
    c = cfg()
    li = xbmcgui.ListItem('[B]%s[/B]' % L('stats'))
    xbmcplugin.addDirectoryItem(handle, url(a='sleep_stats'), li, False)
    li = xbmcgui.ListItem(L('pair') + (' [COLOR grey](%s)[/COLOR]' % c['code'] if c['code'] else ''))
    xbmcplugin.addDirectoryItem(handle, url(a='sleep_pair'), li, False)
    if not c['on']:
        xbmcplugin.addDirectoryItem(handle, url(a='sleep_settings'), xbmcgui.ListItem('[COLOR orange]%s[/COLOR]' % L('off_note')), False)
    rows = SW.marks(store)
    if not rows:
        xbmcplugin.addDirectoryItem(handle, url(a='noop'), xbmcgui.ListItem(L('empty')), False)
    for r in rows:
        ct = r.get('content') or {}
        onset = (r.get('onset_est') or {})
        clock = time.strftime('%H:%M', time.localtime(onset.get('clock') or r.get('ts') or 0))
        res = (r.get('resume') or {}).get('default_pos', 0)
        lab = SW.MOON + ' ' + L('row_t') % (ct.get('label') or ct.get('key') or '?', clock,
                                             SW.fmt_pos((r.get('action') or {}).get('pos')), SW.fmt_pos(res))
        li = xbmcgui.ListItem('[COLOR grey]%s[/COLOR]  %s' % (r.get('night', ''), lab))
        li.setArt({'thumb': ct.get('thumb') or ''})
        li.getVideoInfoTag().setPlot('%s\n%s: %s%%' % (lab, 'conf', int(100 * (r.get('conf') or 0))))
        rid = r['id']
        li.addContextMenuItems([(L(k), 'RunPlugin(%s)' % url(a='sleep_do', id=rid, do=k))
                                for k in ('from_stop', 'from_start', 'fb_asleep', 'fb_awake', 'unmark', 'delete')])
        xbmcplugin.addDirectoryItem(handle, url(a='sleep_do', id=rid, do='from_sleep'), li, False)
    xbmcplugin.addDirectoryItem(handle, url(a='sleep_wipe'), xbmcgui.ListItem('[COLOR red]%s[/COLOR]' % L('delete_all')), False)
    xbmcplugin.setPluginCategory(handle, L('title'))
    xbmcplugin.endOfDirectory(handle, cacheToDisc=False)


def stats():
    a = SW.accuracy(load(FILE, {}))
    a['prec'] = ('%d%%' % round(100 * a['precision'])) if a['precision'] is not None else '-'
    xbmcgui.Dialog().textviewer(L('stats'), L('stats_t') % a)


def pair():
    d = xbmcgui.Dialog()
    pick = d.select(L('pair'), [L('pair_enter'), L('pair_show'), L('pair_off')])
    if pick == 0:
        code = d.input(L('pair_enter'))
        if not code:
            return
        if not SW.channel(code):
            d.notification(L('title'), L('pair_bad'))
            return
        ADDON.setSetting('sleep_link', SW.norm_code(code))
    elif pick == 1:
        code = SW.new_code()
        ADDON.setSetting('sleep_link', SW.norm_code(code))
        d.ok(L('pair'), L('pair_code') % code)
    elif pick == 2:
        ADDON.setSetting('sleep_link', '')
        return
    else:
        return
    ok = fetch(ADDON.getSetting('sleep_link')) is not None
    d.notification(L('title'), L('pair_ok') if ok else L('pair_wait'), xbmcgui.NOTIFICATION_INFO, 5000)


def do(rid, what):
    store = load(FILE, {})
    row = next((r for r in store.get('rows', []) if r.get('id') == rid), None)
    if not row:
        return
    if what in ('from_sleep', 'from_stop', 'from_start'):
        ct = row.get('content') or {}
        pos = {'from_sleep': (row.get('resume') or {}).get('default_pos', 0),
               'from_stop': (row.get('action') or {}).get('pos', 0), 'from_start': 0}[what]
        target = ct.get('play')
        if what == 'from_sleep' and (row.get('onset_est') or {}).get('key') not in (None, ct.get('key')):
            pos = (row.get('resume') or {}).get('default_pos', 0)
        if not target:
            return
        WIN.setProperty(SEEK_PROP, json.dumps({'pos': pos, 'at': time.time(), 'key': ct.get('key')}))
        xbmc.executebuiltin('PlayMedia(%s)' % target)
        return
    value = {'fb_awake': 'awake', 'fb_asleep': 'asleep', 'unmark': 'unmark', 'delete': 'delete'}.get(what)
    if not value:
        return

    def put(st):
        SW.set_feedback(st, rid, value, time.time())
        if value == 'awake':
            st['learn'] = SW.learn_from(st.get('learn'), 'feedback_awake')
        return st
    update(FILE, put, {})
    xbmc.executebuiltin('Container.Refresh')


def wipe():
    if xbmcgui.Dialog().yesno(L('delete_all'), L('delete_q')):
        update(FILE, lambda st: {}, {})
        xbmc.executebuiltin('Container.Refresh')


def mark_prefix(key):
    """'☾ ' when the item has a live "fell asleep" mark (history list)"""
    try:
        return SW.MOON + ' ' if key and SW.marked(load(FILE, {}), key) else ''
    except Exception:
        return ''
