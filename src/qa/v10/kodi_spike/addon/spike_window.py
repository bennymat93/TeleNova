# -*- coding: utf-8 -*-
"""V10 step K0: the automated sequence behind bnk0_main.xml. Started by default.py (?a=run) with RunScript.
Writes special://temp/bnk0/results.json + events.jsonl + shots/*.png. Plays only its own generated clip."""
import json
import os
import threading
import time

import xbmc
import xbmcgui
import xbmcvfs

HOME = os.path.dirname(os.path.abspath(__file__))
OUT = xbmcvfs.translatePath('special://temp/bnk0/')
PLUG = 'plugin://plugin.video.bnk0spike/'
IDS = [238, 100, 200, 201, 202, 203, 211, 212, 213, 214, 215, 216, 217, 218, 219, 221, 222, 223, 225, 226, 227,
       231, 232, 233, 234, 235, 236, 237, 241, 242, 243, 244, 245, 246, 247, 500, 510, 520, 530]
R = {'steps': {}, 'controls': {}, 'errors': []}
S = {'win': None, 'done': False, 'reopen': threading.Event(), 'restore': None, 't_modal': 0.0, 'opens': []}
MON = xbmc.Monitor()


def event(kind, **kw):
    kw.update(t=round(time.time(), 3), ev=kind)
    with open(os.path.join(OUT, 'events.jsonl'), 'a', encoding='utf-8') as f:
        f.write(json.dumps(kw) + '\n')
    return kw['t']


def nap(sec):
    MON.waitForAbort(sec)


def wait(evt, timeout):
    """run1 finding: a thread parked in threading.Event.wait() gets NO player callbacks (they arrive only while a
    thread of the script is inside a Kodi call such as Monitor.waitForAbort), so poll through nap()"""
    end = time.time() + timeout
    while not evt.is_set() and time.time() < end and not MON.abortRequested():
        nap(0.05)
    return evt.is_set()


def settle(sec=12):
    end = time.time() + sec
    while time.time() < end and (xbmc.getCondVisibility('Window.IsVisible(busydialog) | Window.IsVisible(busydialognocancel)')
                                 or xbmc.getCondVisibility('Player.HasMedia')):
        nap(0.2)


def shot(name):
    os.makedirs(os.path.join(OUT, 'shots'), exist_ok=True)
    p = os.path.join(OUT, 'shots', name + '.png')
    t0 = time.time()
    xbmc.executebuiltin('TakeScreenshot(%s,sync)' % p, True)
    for _ in range(40):
        if os.path.exists(p) and os.path.getsize(p) > 0:
            break
        nap(0.25)
    R['steps'].setdefault('shots', {})[name] = {'ok': os.path.exists(p), 'ms': int((time.time() - t0) * 1000)}


def fps():
    try:
        return float(xbmc.getInfoLabel('System.FPS'))
    except ValueError:
        return -1.0


class Player(xbmc.Player):
    def __init__(self):
        xbmc.Player.__init__(self)
        self.ev = []
        self.av = threading.Event()
        self.end = threading.Event()

    def arm(self):
        self.ev = []
        self.av.clear()
        self.end.clear()
        self.t0 = time.time()

    def note(self, name):
        self.ev.append((name, int((time.time() - self.t0) * 1000)))
        event('player_' + name)

    def onPlayBackStarted(self):
        self.note('onPlayBackStarted')

    def onAVStarted(self):
        self.note('onAVStarted')
        self.av.set()

    def onPlayBackStopped(self):
        self.note('onPlayBackStopped')
        self.end.set()

    def onPlayBackEnded(self):
        self.note('onPlayBackEnded')
        self.end.set()

    def onPlayBackError(self):
        self.note('onPlayBackError')
        self.end.set()


class Win(xbmcgui.WindowXML):
    def onInit(self):
        t = time.time()
        first = not getattr(self, 'filled', False)
        self.setProperty('bn.col', 'FFE6B450')
        if first:
            self.filled = True
            t1 = time.time()
            items = []
            for i in range(200):
                li = xbmcgui.ListItem(u'כותר %d' % (i + 1))
                li.setArt({'poster': 'bnk0_poster%d.png' % (i % 8)})
                li.setProperty('peek', u'peek %d - 1080p מוכן' % (i + 1))
                items.append(li)
            rail = self.getControl(500)
            rail.addItems(items)
            fill_ms = int((time.time() - t1) * 1000)
            try:
                self.getControl(520).setPercent(62)
            except Exception as e:                       # noqa: BLE001 - a spike: record, do not die
                R['errors'].append('progress: %r' % (e,))
        else:
            fill_ms = 0
        if S['restore']:
            cid, pos = S['restore']
            try:
                self.getControl(cid).selectItem(pos)
                self.setFocusId(cid)
            except Exception as e:                       # noqa: BLE001
                R['errors'].append('restore: %r' % (e,))
        S['opens'].append({'doModal_to_onInit_ms': int((t - S['t_modal']) * 1000), 'fill_200_items_ms': fill_ms,
                           'onInit_total_ms': int((time.time() - t) * 1000)})
        self.inited = True

    def onAction(self, action):
        if action.getId() in (10, 92):
            S['done'] = True
            self.close()


def wait_win():
    for _ in range(100):
        w = S['win']
        if w is not None and getattr(w, 'inited', False):
            return w
        nap(0.1)
    raise RuntimeError('window never initialised')


def facts(win):
    for cid in IDS:
        try:
            c = win.getControl(cid)
            d = {'type': type(c).__name__, 'x': c.getX(), 'y': c.getY(), 'w': c.getWidth(), 'h': c.getHeight()}
            if hasattr(c, 'getLabel'):
                try:
                    d['label'] = c.getLabel()
                except Exception:                        # noqa: BLE001
                    pass
            R['controls'][str(cid)] = d
        except Exception as e:                           # noqa: BLE001
            R['controls'][str(cid)] = {'missing': repr(e)}
    R['steps']['infolabels'] = dict((k, xbmc.getInfoLabel(k)) for k in (
        'System.BuildVersion', 'System.ScreenResolution', 'Skin.Name', 'System.Language', 'Skin.Font',
        'System.AddonVersion(plugin.video.nova)', 'System.AddonVersion(skin.fentastic)',
        'Window.Property(bn.col)', 'Container(500).NumItems', 'Container(500).ListItem.Property(peek)',
        'System.RenderVendor', 'System.Memory(used)'))


def focus_cost(win):
    out = {'fps_idle': []}
    for _ in range(3):
        nap(1.0)
        out['fps_idle'].append(fps())
    win.setFocusId(500)
    for name, gap, n in (('moves_100ms', 0.10, 60), ('moves_30ms', 0.03, 150)):
        samples, t0 = [], time.time()
        for i in range(n):
            xbmc.executebuiltin('Action(Right)')
            nap(gap)
            if i % 10 == 9:
                samples.append(fps())
            if name == 'moves_100ms' and i == 30:
                shot('02-rail-mid-move')
        out[name] = {'n': n, 'wall_ms': int((time.time() - t0) * 1000), 'fps': samples,
                     'pos_after': xbmc.getInfoLabel('Container(500).CurrentItem')}
    nap(0.6)
    out['peek_after'] = xbmc.getInfoLabel('Container(500).ListItem.Property(peek)')
    R['steps']['focus_cost'] = out
    shot('03-rail-focused')


def dialogs():
    seen = [d for d in ('okdialog', 'yesnodialog', 'busydialog', 'busydialognocancel', 'notification', 'selectdialog',
                        'progressdialog', 'contextmenu')
            if xbmc.getCondVisibility('Window.IsVisible(%s)' % d)]
    for d in seen:
        if d in ('okdialog', 'yesnodialog', 'selectdialog', 'contextmenu'):
            xbmc.executebuiltin('Dialog.Close(%s,true)' % d)
    return seen


def state():
    return {'window_id': xbmcgui.getCurrentWindowId(), 'dialog_id': xbmcgui.getCurrentWindowDialogId(),
            'fullscreenvideo': bool(xbmc.getCondVisibility('Window.IsVisible(fullscreenvideo)')),
            'player_has_video': bool(xbmc.getCondVisibility('Player.HasVideo')),
            'dialogs': dialogs()}


def play_case(pl, name, start, close_window=False, expect_av=True, timeout=25):
    """start() begins playback; records the callbacks, the position, what is on screen"""
    r = {}
    pl.arm()
    event('case_' + name)
    start()
    got = wait(pl.av, timeout) if expect_av else False
    if not expect_av:
        r['end_heard'] = wait(pl.end, timeout)
        r['end_after_ms'] = int((time.time() - pl.t0) * 1000)
        nap(1.0)
    r['av_started'] = bool(got)
    r['state_at_av'] = state()
    if got:
        nap(1.0)
        try:
            r['time_1s_after_av'] = round(pl.getTime(), 2)
            r['playing_file'] = os.path.basename(pl.getPlayingFile())
        except RuntimeError as e:
            r['time_err'] = repr(e)
        shot('p-%s-a-playing' % name)
        if close_window:
            w = S['win']
            S['restore'] = (500, w.getControl(500).getSelectedPosition())   # the infolabel is empty under the video
            r['focus_saved'] = list(S['restore'])
            w.close()
            nap(1.5)
            r['state_after_close'] = state()
            shot('p-%s-b-window-closed' % name)
        nap(1.5)
        pl.end.clear()
        pl.stop()
        r['stopped'] = wait(pl.end, 10)
        nap(0.8)
        if close_window:
            had = len(S['opens'])
            S['reopen'].set()
            for _ in range(80):
                if len(S['opens']) > had:
                    break
                nap(0.1)
            nap(1.2)
            r['focus_after_reopen'] = {'focus_id': S['win'].getFocusId() if S['win'] else None,
                                       'item': xbmc.getInfoLabel('Container(500).CurrentItem')}
            r['reopen'] = S['opens'][-1]
            shot('p-%s-c-reopened' % name)
    r['callbacks_ms'] = list(pl.ev)
    r['state_end'] = state()
    try:
        r['rail_pos_end'] = S['win'].getControl(500).getSelectedPosition()
        r['focus_id_end'] = S['win'].getFocusId()
    except Exception as e:                               # noqa: BLE001
        r['rail_pos_end'] = repr(e)
    settle()
    R['steps']['play_' + name] = r
    return r


def sequence():
    pl = Player()
    try:
        win = wait_win()
        nap(1.2)
        facts(win)
        shot('01-static')
        nap(0.6)
        shot('01b-static-0.6s-later')
        save()
        focus_cost(win)
        save()
        # 2. same, resume by the StartOffset property, window stays open
        play_case(pl, 'playmedia_startoffset',
                  lambda: xbmc.executebuiltin('PlayMedia(%s?a=play&k=good2&resume=9&how=prop)' % PLUG))
        save()
        # 1. PlayMedia of a plugin:// route that answers with setResolvedUrl, resume by InfoTag; window closes at
        #    onAVStarted and reopens with the same focus on stop
        play_case(pl, 'playmedia_resolved', lambda: xbmc.executebuiltin('PlayMedia(%s?a=play&k=good&resume=7)' % PLUG),
                  close_window=True)
        save()
        # 3. xbmc.Player().play(url, listitem) straight from the window script (the play_item way of 6.7.5)
        def direct():
            li = xbmcgui.ListItem('BN K0 direct', path=os.path.join(OUT, 'clip.mp4'))
            tag = li.getVideoInfoTag()
            tag.setTitle('BN K0 direct')
            tag.setMediaType('movie')
            li.setProperty('StartOffset', '11')
            pl.play(os.path.join(OUT, 'clip.mp4'), li)
        play_case(pl, 'player_play_direct', direct)
        save()
        # 4. Player().play(plugin://...) (resolve through the plugin, started by the Player object)
        play_case(pl, 'player_play_plugin', lambda: pl.play(PLUG + '?a=play&k=good&resume=5'))
        save()
        # 5. failover: a dead address is resolved first; the window's own player hears the failure and starts the next
        play_case(pl, 'failover_badfile_first', lambda: xbmc.executebuiltin('PlayMedia(%s?a=play&k=badfile)' % PLUG),
                  expect_av=False, timeout=30)
        play_case(pl, 'failover_next', lambda: xbmc.executebuiltin('PlayMedia(%s?a=play&k=good)' % PLUG))
        save()
        # 5b. a dead http address (connection refused): how long until the window hears about it
        play_case(pl, 'failover_badhttp', lambda: xbmc.executebuiltin('PlayMedia(%s?a=play&k=bad)' % PLUG),
                  expect_av=False, timeout=90)
        save()
        # 6. setResolvedUrl(handle, False): what does a window hear?
        play_case(pl, 'resolved_false', lambda: xbmc.executebuiltin('PlayMedia(%s?a=play&k=false)' % PLUG),
                  expect_av=False, timeout=10)
        save()
        S['restore'] = None
        R['steps']['final_state'] = state()
        shot('09-end')
    except Exception as e:                               # noqa: BLE001
        import traceback
        R['errors'].append(traceback.format_exc())
        xbmc.log('BNK0 spike failed: %r' % (e,), xbmc.LOGERROR)
    finally:
        try:
            if pl.isPlaying():
                pl.stop()
        except RuntimeError:
            pass
        R['opens'] = S['opens']
        save(final=True)
        S['done'] = True
        S['reopen'].set()
        try:
            if S['win'] is not None:
                S['win'].close()
        except Exception:                                # noqa: BLE001
            pass


def save(final=False):
    R['finished'] = final
    tmp = os.path.join(OUT, 'results.tmp')
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(R, f, indent=1, ensure_ascii=False)
    dst = os.path.join(OUT, 'results.json')
    if os.path.exists(dst):
        os.remove(dst)
    os.rename(tmp, dst)


def main():
    os.makedirs(OUT, exist_ok=True)
    event('script_start')
    threading.Thread(target=sequence, daemon=True).start()
    while not S['done'] and not MON.abortRequested():
        w = Win('bnk0_main.xml', HOME, 'Default', '1080i')
        S['t_modal'] = time.time()
        S['win'] = w
        w.doModal()
        event('modal_returned')
        if S['done']:
            break
        S['reopen'].clear()
        while not S['reopen'].wait(0.2):
            if MON.abortRequested() or S['done']:
                break
        del w
    for _ in range(50):                                   # let the sequence thread write the final file
        if R.get('finished'):
            break
        nap(0.1)
    event('script_end')


main()
