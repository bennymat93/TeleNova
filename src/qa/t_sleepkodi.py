# -*- coding: utf-8 -*-
""""Fell asleep" on Kodi - resources/lib/sleepkodi.py driven end to end with fakes for xbmc / xbmcgui / common
(no Kodi, no network, no disk, a fake clock): the four earlier fixes (a fresh read of the hub's box after the
question, the same-item check before acting, BN.SleepSeek only for the same key, "ignore tonight" in force at
once), monotonic timing (a wall clock that jumps while the question is open), the volume lowered during the
question and restored exactly in every way out, and the automatic next episode held while drowsy or beyond.
Run: python t_sleepkodi.py   (ends with SLEEPKODI OK)"""
import copy
import io
import json
import os
import sys
import time
import types

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.normpath(os.path.join(HERE, '..', 'plugin.video.nova'))
sys.path.insert(0, NOVA)

bad = []


def check(ok, what):
    print(('ok   ' if ok else 'FAIL ') + what)
    if not ok:
        bad.append(what)


NIGHT = time.mktime((2026, 12, 3, 23, 0, 0, 0, 0, -1))


BASE = {'sleep_on': 'true', 'sleep_link': 'ABCDE-FGHJK', 'sleep_delay': '1', 'sleep_learn': '0', 'sleep_prompt': '90'}


class World(object):
    """everything the fakes read and write"""

    def __init__(self):
        self.reset()

    def reset(self, **kw):
        self.mono, self.wall = 50.0, NIGHT          # a box 50 s after boot, 23:00
        self.volume, self.muted, self.vol_calls = 60, False, []
        self.paused, self.playing, self.modal, self.idle = False, True, False, 5000
        self.show, self.season, self.episode, self.tmdb, self.pos, self.dur = 'Show', 1, 1, '77', 0.0, 3000.0
        self.props, self.builtins, self.notes, self.oks, self.logs = {}, [], [], [], []
        self.store, self.settings = None, dict(BASE)
        self.hub, self.seq, self.fetches = (lambda w: 'asleep'), 0, []
        self.prompt = None          # fn(world, kind) -> ret; advances the clock itself
        self.prompts, self.calls, self.abort, self.end_at, self.gen = [], [], False, None, True
        self.tick = None
        for k, v in kw.items():
            setattr(self, k, v)

    def advance(self, sec, wall=None):
        self.mono += sec
        self.wall += sec if wall is None else wall
        if self.playing and not self.paused:
            self.pos += sec
        self.idle += sec
        if self.end_at is not None and self.mono >= self.end_at:
            self.playing = False
        if self.tick:
            self.tick(self)

    def key(self):
        return 'tv:%s:%s:%s' % (self.tmdb, self.season, self.episode)

    def rows(self):
        return (self.store or {}).get('rows', [])


W = World()

# ------------------------------------------------------------------ fake Kodi modules
xbmc = types.ModuleType('xbmc')
xbmc.LOGINFO, xbmc.LOGWARNING, xbmc.ISO_639_1 = 1, 2, 0
xbmc.log = lambda m, level=1: W.logs.append(m)
xbmc.getInfoLabel = lambda s: ''
xbmc.getGlobalIdleTime = lambda: int(W.idle)
xbmc.executebuiltin = lambda s: W.builtins.append(s)


def _cond(c):
    if c == 'Player.Paused':
        return W.paused
    if c == 'System.HasModalDialog':
        return W.modal
    return False


def _jsonrpc(raw):
    q = json.loads(raw)
    if q['method'] == 'Application.GetProperties':
        return json.dumps({'id': 1, 'result': {'volume': W.volume, 'muted': W.muted}})
    if q['method'] == 'Application.SetVolume':
        W.volume = q['params']['volume']
        W.vol_calls.append(W.volume)
        return json.dumps({'id': 1, 'result': W.volume})
    return json.dumps({'id': 1, 'error': {}})


xbmc.getCondVisibility = _cond
xbmc.executeJSONRPC = _jsonrpc

xbmcgui = types.ModuleType('xbmcgui')
xbmcgui.NOTIFICATION_INFO = 'info'


class Window(object):
    def __init__(self, wid=0):
        pass

    def getProperty(self, k):
        return W.props.get(k, '')

    def setProperty(self, k, v):
        W.props[k] = v

    def clearProperty(self, k):
        W.props.pop(k, None)


class Dialog(object):
    def notification(self, h, m='', icon='', t=0, sound=True):
        W.notes.append(h)

    def yesnocustom(self, h, m, custom, no, yes, autoclose=0):
        W.prompts.append({'kind': 'yesnocustom', 'vol': W.volume, 'autoclose': autoclose, 'text': m})
        return W.prompt(W, 'yesnocustom')

    def yesno(self, h, m, no='', yes='', autoclose=0):
        W.prompts.append({'kind': 'yesno', 'vol': W.volume, 'autoclose': autoclose, 'text': m})
        return W.prompt(W, 'yesno')

    def ok(self, h, m):
        W.oks.append((h, m))


xbmcgui.Window, xbmcgui.Dialog = Window, Dialog
sys.modules['xbmc'], sys.modules['xbmcgui'] = xbmc, xbmcgui

common = types.ModuleType('resources.lib.common')


class Addon(object):
    def getSetting(self, k):
        return W.settings.get(k, '')

    def setSetting(self, k, v):
        W.settings[k] = v


class Mon(object):
    def waitForAbort(self, n=0):
        W.advance(n)
        return W.abort

    def abortRequested(self):
        return W.abort


def _load(name, default):
    return copy.deepcopy(W.store) if W.store is not None else default


def _update(name, fn, default):
    data = copy.deepcopy(W.store) if W.store is not None else copy.deepcopy(default)
    out = fn(data)
    W.store = data if out is None else out
    return W.store


_MON = Mon()
common.ADDON, common.load, common.update = Addon(), _load, _update
common.log = lambda m, level=1: W.logs.append(m)
common.monitor = lambda: _MON
common.ui_lang = lambda: 'en'
sys.modules['resources.lib.common'] = common

from resources.lib import sleepkodi as K      # noqa: E402
from resources.lib import sleepwatch as SW    # noqa: E402

K._mono = lambda: W.mono
K._wall = lambda: W.wall


def _fetch(code, timeout=10):
    W.seq += 1
    st = W.hub(W)
    W.fetches.append((W.mono, st))
    if st is None:
        return None
    return {'v': 1, 'seq': W.seq, 'state': st, 'conf': 0.8, 'tier': 'A', 'onset_age_s': 300, 'detect_age_s': 60,
            'hb': W.seq}


K.fetch = _fetch


class Tag(object):
    def getUniqueID(self, k):
        return W.tmdb

    def getTVShowTitle(self):
        return W.show

    def getSeason(self):
        return W.season

    def getEpisode(self):
        return W.episode

    def getTitle(self):
        return 'Title %s' % W.episode


class Player(object):
    def isPlayingVideo(self):
        return W.playing

    def getTime(self):
        if not W.playing:
            raise RuntimeError('not playing')
        return W.pos

    def getTotalTime(self):
        return W.dur

    def getVideoInfoTag(self):
        return Tag()

    def getPlayingFile(self):
        return 'http://x/video.mkv'

    def pause(self):
        W.calls.append('pause')
        W.paused = not W.paused

    def stop(self):
        W.calls.append('stop')
        W.playing = False

    def seekTime(self, p):
        W.calls.append(('seek', p))
        W.pos = p


P = Player()


def timeout(w, kind):
    w.advance(90)
    return -1


def settle():
    """the "why" popups are shown from a short thread"""
    for _ in range(100):
        if W.oks:
            return
        time.sleep(0.01)


def play(limit=1500, carry=False, **kw):
    """one playback of at most `limit` simulated seconds"""
    if not carry:
        K._CARRY.update(link=None, seen=0.0, cool_until=0.0, key=None)
    for k, v in kw.items():
        setattr(W, k, v)
    W.end_at = W.mono + limit
    W.playing = True
    K.run(P, lambda: W.gen)


def last_row():
    return W.rows()[0] if W.rows() else {}


# ------------------------------------------------------------------ 1. the whole path on a monotonic clock
W.reset(prompt=timeout)
play()
check(W.calls == ['pause'] and W.paused, 'asleep + unanswered question -> paused once')
check(len(W.prompts) == 1 and W.prompts[0]['autoclose'] == 90000, 'the question was shown once, 90 s')
r = last_row()
check(r.get('mark') and r['action']['type'] == 'paused' and r['prompt']['result'] == 'unanswered', 'row: paused, marked')
check(abs(r['action']['clock'] - W.wall) < 2000 and r['night'] == '2026-12-03', 'row clocks are times of day, not uptime')
check(abs(r['onset_est']['clock'] - (NIGHT + 600 - 300)) < 60, 'onset clock = wall time minus the hub age')
settle()
check(len(W.oks) == 1 and 'Show' in W.oks[0][1], 'the popup that says why')
check('ActivateScreensaver' in W.builtins, 'screensaver after the pause')

# the wall clock jumps FORWARD an hour while the question is open, the viewer answers after 10 s: awake
W.reset()
W.prompt = lambda w, kind: (w.advance(10, wall=3610), -1)[1]
play()
check(W.calls == [] and last_row().get('prompt', {}).get('result') == 'answered',
      'wall clock +1 h during the question, closed after 10 s -> answered, no pause (wall time would say timeout)')

# the wall clock jumps BACK an hour while the question times out: still a timeout
W.reset()
W.prompt = lambda w, kind: (w.advance(90, wall=-3510), -1)[1]
play(settings=dict(BASE, sleep_naps='true'))
check(W.calls == ['pause'], 'wall clock -1 h during the question, real timeout -> still paused')

# the box gets the network time in the middle of the playback (wall +6 years): nothing is faked
W.reset(prompt=timeout, wall=NIGHT - 6 * 365 * 86400)
W.tick = lambda w: setattr(w, 'wall', NIGHT + w.mono) if 300 < w.mono < 302 else None
play()
check(W.calls == ['pause'] and len(W.prompts) == 1 and W.fetches[1][0] - W.fetches[0][0] == SW.POLL_S,
      'wall clock set during playback: polling, session and the question keep their real timing')
W.tick = None

# an early answer
W.reset()
W.prompt = lambda w, kind: (w.advance(12), 1)[1]
play()
check(W.calls == [] and last_row()['prompt']['result'] == 'answered' and not last_row().get('mark'),
      '"I am awake" -> no pause, logged as answered')
check(len(W.prompts) == 1, 'cooldown: no second question in the same playback')

# ------------------------------------------------------------------ 2. fix: fresh read of the box after the question
W.reset()


def wakes(w, kind):
    w.hub = lambda w2: 'awake'          # the hub changes its mind while the question is open
    w.advance(90)
    return -1


W.prompt = wakes
play()
after = [f for f in W.fetches if f[1] == 'awake']
check(W.calls == [] and after and last_row().get('cancel') == 'hub_awake',
      'fix 1: the box is read again after the question - an "awake" from now cancels (no pause)')
W.reset()


def silent(w, kind):
    w.hub = lambda w2: None             # the hub disappears
    w.advance(120)
    return -1


W.prompt = silent
play()
check(W.calls == [] and last_row().get('cancel') == 'no_data', 'fix 1: no fresh data after the question -> no pause')

# ------------------------------------------------------------------ 3. fix: same item before acting
W.reset()


def next_ep(w, kind):
    w.advance(90)
    w.episode = 2                       # another episode plays by now
    return -1


W.prompt = next_ep
play()
check(W.calls == [] and last_row().get('cancel') in ('item_changed', 'not_playing') and not last_row().get('mark'),
      'fix 2: another item plays after the question -> it is never paused')
W.reset()


def new_gen(w, kind):
    w.advance(90)
    w.gen = False                       # a new playback (generation) took over
    return -1


W.prompt = new_gen
play()
check(W.calls == [] and not any(x.get('mark') for x in W.rows()), 'fix 2: a new playback generation -> no action')
W.reset()


def stopped(w, kind):
    w.advance(90)
    w.playing = False
    return -1


W.prompt = stopped
play()
check(W.calls == [] and W.volume == 60 and W.vol_calls == [18, 60],
      'playback stopped during the question -> no action, volume back')

# ------------------------------------------------------------------ 4. fix: BN.SleepSeek only for the same key
def seek_case(d, **kw):
    W.reset(**kw)
    W.settings['sleep_on'] = 'false'
    W.props[K.SEEK_PROP] = json.dumps(d)
    play(limit=3)
    return [c for c in W.calls if isinstance(c, tuple)]


check(seek_case({'pos': 432.0, 'mono': 40.0, 'key': 'tv:77:1:1'}) == [('seek', 432.0)], 'fix 3: same key -> seeks')
check(K.SEEK_PROP not in W.props, 'the request is used once')
check(seek_case({'pos': 432.0, 'mono': 40.0, 'key': 'tv:77:1:9'}) == [] and K.SEEK_PROP not in W.props,
      'fix 3: another item started -> never seeks it')
check(seek_case({'pos': 432.0, 'mono': 40.0}) == [], 'fix 3: a request without a key -> no seek')
check(seek_case({'pos': 432.0, 'mono': 40.0, 'key': 'tv:77:1:1'}, mono=40.0 + 601) == [], 'a request older than 10 min -> no seek')
check(seek_case({'pos': 432.0, 'mono': 40.0, 'at': NIGHT, 'key': 'tv:77:1:1'}, wall=NIGHT + 86400) == [('seek', 432.0)],
      'request age is monotonic: a wall clock jump does not expire it')
check(seek_case({'pos': 432.0, 'at': NIGHT - 30, 'key': 'tv:77:1:1'}) == [('seek', 432.0)] and
      seek_case({'pos': 432.0, 'at': NIGHT - 700, 'key': 'tv:77:1:1'}) == [], 'old-format request (wall "at") still works')
W.reset()
W.store = {'rows': [{'id': 'r1', 'content': {'key': 'tv:77:1:1', 'play': 'plugin://p'}, 'resume': {'default_pos': 99},
                     'action': {'pos': 500}, 'onset_est': {'key': 'tv:77:1:1'}}]}
K.do('r1', 'from_sleep')
d = json.loads(W.props[K.SEEK_PROP])
check(d['key'] == 'tv:77:1:1' and d['pos'] == 99 and d['mono'] == W.mono and W.builtins == ['PlayMedia(plugin://p)'],
      'do(): the request carries the key, the position and the monotonic time')

# ------------------------------------------------------------------ 5. fix: "ignore tonight" at once
W.reset()
W.prompt = lambda w, kind: (w.advance(8), 2)[1]
play(limit=6000)
check(W.calls == [] and len(W.prompts) == 1 and (W.store or {}).get('ignore_until', 0) > W.wall - 6000,
      'fix 4: "someone else is watching" -> saved, no pause, no second question in this playback (100 min)')
W.reset()
until = K._ignore_tonight(NIGHT)
check(time.localtime(until).tm_hour == 6 and 0 < until - NIGHT < 86400, 'ignore tonight: until 06:00')
day = time.mktime((2026, 12, 3, 14, 0, 0, 0, 0, -1))
check(time.localtime(K._ignore_tonight(day)).tm_hour == 20 and K._ignore_tonight(day) - day == 6 * 3600,
      'pressed in daytime: only until 20:00 today')

# ------------------------------------------------------------------ 6. the volume during the question
W.reset(prompt=timeout)
play()
check(W.prompts[0]['vol'] == 18 and W.volume == 60 and W.vol_calls == [18, 60], 'timeout: 60 -> 18 during the question -> 60')
check('duck' not in (W.store or {}), 'no leftover note after the restore')
W.reset()
W.prompt = lambda w, kind: (w.advance(5), 1)[1]
play()
check(W.prompts[0]['vol'] == 18 and W.volume == 60, 'answered: volume back')
W.reset()


def vol_key(w, kind):
    w.volume = 25                       # the viewer pressed volume up while the question was open
    w.advance(5)
    return -1


W.prompt = vol_key
play()
check(W.volume == 60, 'a volume key during the question: the volume from before the question comes back')
W.reset()


def boom(w, kind):
    w.advance(3)
    raise RuntimeError('dialog failed')


W.prompt = boom
try:
    play()
    raised = False
except RuntimeError:
    raised = True
check(raised and W.volume == 60 and W.calls == [] and 'duck' not in (W.store or {}),
      'exception in the dialog: volume back, nothing paused')
W.reset()


def kodi18(w, kind):
    if kind == 'yesnocustom':
        raise AttributeError('no yesnocustom')
    w.advance(90)
    return False


W.prompt = kodi18
play()
check([p['kind'] for p in W.prompts] == ['yesnocustom', 'yesno'] and W.prompts[1]['vol'] == 18 and W.volume == 60 and
      W.calls == ['pause'], 'Kodi 18 fallback dialog: ducked, restored, timeout acts')
W.reset(prompt=timeout, muted=True)
play()
check(W.vol_calls == [] and W.calls == ['pause'], 'muted: the volume is not touched')
W.reset(prompt=timeout)
play(settings=dict(BASE, sleep_duck='100'))
check(W.vol_calls == [] and W.calls == ['pause'], 'sleep_duck = 100: unchanged')
W.reset(prompt=timeout, volume=0)
play()
check(W.vol_calls == [], 'volume 0: nothing to lower')
W.reset(prompt=timeout, volume=77)
play(settings=dict(BASE, sleep_duck='0'))
check(W.prompts[0]['vol'] == 0 and W.volume == 77, 'sleep_duck = 0: silent during the question, 77 after')
# a Kodi that died with the question open
W.reset(volume=18)
W.store = {'duck': {'from': 60, 'to': 18}}
play(limit=3)
check(W.volume == 60 and 'duck' not in W.store, 'leftover: still at the lowered value -> restored at the next playback')
W.reset(volume=25)
W.store = {'duck': {'from': 60, 'to': 18}}
play(limit=3)
check(W.volume == 25 and 'duck' not in W.store, 'leftover: the viewer changed the volume since -> left alone')
W.reset(volume=18)
W.store = {'duck': {'from': 60, 'to': 18}}
play(limit=3, settings=dict(BASE, sleep_on='false'))
check(W.volume == 60, 'leftover is restored even when the feature was switched off meanwhile')
# review fix: a question that is still open in THIS run is not a leftover. The playlist moved on while the previous
# item's thread sits in the question: the next item's run() must not put the full volume back over a sleeper.
W.reset(volume=60)
check(K._DUCK_LIVE['n'] == 0, 'no question counted as open after all the ways out above')
tok = K._duck({'duck_pct': 30})
check(tok == {'from': 60, 'to': 18} and W.volume == 18 and (W.store or {}).get('duck') == tok, 'question open: lowered, note written')
K._unduck_leftover(W.store)                      # what the next playlist item's thread does at its start
check(W.volume == 18 and 'duck' in (W.store or {}), 'next item starts while the question is open: the volume stays lowered (was: back to 60)')
K._unduck(tok)
check(W.volume == 60 and 'duck' not in (W.store or {}) and K._DUCK_LIVE['n'] == 0, 'the question closes: restored once, nothing counted as open')
W.reset(volume=18)
W.store = {'duck': {'from': 60, 'to': 18}}
K._unduck_leftover(W.store)
check(W.volume == 60 and 'duck' not in W.store, '... and a real leftover (no open question) is still restored')

# ------------------------------------------------------------------ 7. the automatic next episode
def two(hub2=None, idle2=None, gap=4, first=40, **kw):
    """episode 1 plays `first` s and ends by itself; episode 2 starts `gap` s later. -> calls of episode 2"""
    W.reset(hub=lambda w: 'drowsy')
    play(limit=first)
    W.advance(gap)
    W.calls, W.notes, W.oks, W.episode, W.pos, W.paused = [], [], [], 2, 0.0, False
    if hub2:
        W.hub = hub2
    if idle2 is not None:
        W.idle = idle2
    play(limit=20, carry=True, **kw)
    return list(W.calls)


check(two() == ['pause'] and W.paused, 'drowsy + nobody touched the remote: the next episode is held (paused)')
settle()
check(W.oks and 'S01E02' in W.oks[0][1] and W.notes, 'held: notification + a popup that names the episode')
check(not W.rows(), 'holding the next episode writes no sleep event')
for st in ('probably_asleep', 'detected', 'asleep'):
    W.reset()
    check(two(hub2=lambda w: st) == ['pause'], 'held when the hub says %s' % st)
check(two(idle2=3) == [], 'the viewer chose the episode (input after the previous one ended) -> plays')
check(two(idle2=90) == [], 'input less than 2 minutes ago -> plays')
check(two(hub2=lambda w: 'awake') == [], 'the fresh read at the start says awake -> plays')
check(two(hub2=lambda w: None, gap=100) == [], 'hub silent for more than 90 s -> plays')
check(two(gap=400) == [], 'a new sitting (more than 3 minutes later) -> plays')
check(two(settings=dict(BASE, sleep_next='false')) == [], 'sleep_next off -> plays')
check(two(settings=dict(BASE, sleep_action='2')) == ['stop'], 'action "stop": the next episode is stopped')
check(two(settings=dict(BASE, sleep_learn='5')) == [], 'learning mode -> plays')
check(two(wall=time.mktime((2026, 12, 3, 14, 0, 0, 0, 0, -1))) == [], 'outside the active hours -> plays')
W.reset(hub=lambda w: 'drowsy')
play(limit=20)
check(W.calls == [], 'the first playback of the evening is never held')
# "I am awake" in episode 1, episode 2 follows by itself inside the cooldown
W.reset()
W.prompt = lambda w, kind: (w.advance(5), 1)[1]
play(limit=800)
W.advance(4)
W.calls, W.episode, W.pos, W.idle = [], 2, 0.0, 5000
play(limit=20, carry=True)
check(W.calls == [], 'answered "I am awake" a moment ago (cooldown) -> the next episode plays')
# the item changes during the fresh read at the start
W.reset(hub=lambda w: 'drowsy')
play(limit=40)
W.advance(4)
W.calls, W.episode, W.pos = [], 2, 0.0
W.hub = lambda w: (setattr(w, 'episode', 3), 'drowsy')[1]
play(limit=20, carry=True)
check(W.calls == [], 'another item started while the box was read -> it is not paused')
# a stale loop of the previous playback must not overwrite the carry of the new one
W.reset(hub=lambda w: 'drowsy')
play(limit=30)
seen = K._CARRY['seen']
W.gen = False
play(limit=30, carry=True)
check(K._CARRY['seen'] == seen, 'a loop that lost its generation does not refresh the carry')

# ------------------------------------------------------------------ 7b. 9.5 marks sync: the account's marks on this box
W.reset()
FOREIGN = {'gone': {}, 'm': {'tv:9:1:1': {'type': 'paused', 'at': 5000, 'pos': 300, 'stop': 400, 'd': 1800, 'id': 'w1', 't': 'Other Show S01E01'},
                             'u:0123456789abcdef': {'type': 'marked', 'at': 4000, 'pos': 50, 't': 'A link'}}}
W.store = {'rows': [], 'sync': copy.deepcopy(FOREIGN)}
W.settings = dict(BASE, sleep_on='true')
check(K.mark_prefix('tv:9:1:1') == '', 'marks sync off: the account\'s mark is not shown')
K.do('x:tv:9:1:1', 'from_sleep')
check(W.builtins == [] and K.SEEK_PROP not in W.props, 'marks sync off: nothing plays from it')
W.settings = dict(BASE, sleep_on='true', sleep_sync='true')
check(K.mark_prefix('tv:9:1:1') != '' and K.mark_prefix('tv:9:1:2') == '', 'marks sync on: the history shows the mark of another device')
K.do('x:tv:9:1:1', 'from_sleep')
check(len(W.builtins) == 1 and W.builtins[0].startswith('PlayMedia(plugin://plugin.video.nova/?a=play&m=episode&id=9&s=1&e=1'), 'a foreign mark plays the episode through the add-on')
sk = json.loads(W.props.get(K.SEEK_PROP) or '{}')
check(sk.get('pos') == 300 and sk.get('key') == 'tv:9:1:1', '... and seeks to the mark, for that item only')
W.builtins, W.props = [], {}
K.do('x:tv:9:1:1', 'from_start')
check(json.loads(W.props.get(K.SEEK_PROP) or '{}').get('pos') == 0, 'from the start')
W.builtins, W.props = [], {}
K.do('x:u:0123456789abcdef', 'from_sleep')
check(W.builtins == [] and K.SEEK_PROP not in W.props, 'a plain link of another device cannot be played here (its address never travels)')
K.do('x:tv:9:1:1', 'unmark')
check('tv:9:1:1' not in W.store['sync']['m'] and 'u:0123456789abcdef' in W.store['sync']['m'] and W.builtins[-1] == 'Container.Refresh', 'remove the mark: only that one, the list refreshes')
check(K.mark_prefix('tv:9:1:1') == '', '... and the ☾ is gone')
W.settings = dict(BASE, sleep_on='false', sleep_sync='true')
check(K.mark_prefix('u:0123456789abcdef') == '', 'sleep watch off: the account\'s marks are not shown')

# ------------------------------------------------------------------ 8. source rules
src = open(os.path.join(NOVA, 'resources', 'lib', 'sleepkodi.py'), encoding='utf-8').read()
code = '\n'.join(ln.split('#')[0] for ln in src.split('\n') if 'time.time() (_wall)' not in ln and '(time.monotonic(),' not in ln)
check(code.count('time.time()') == 1 and code.count('time.monotonic()') == 1,
      'sleepkodi reads the clocks only through _wall() / _mono()')
check('finally:' in src and '_unduck(tok)' in src, 'the volume restore is in a finally')

print('\n%s' % ('SLEEPKODI OK' if not bad else 'SLEEPKODI FAILED: %d' % len(bad)))
sys.exit(1 if bad else 0)
