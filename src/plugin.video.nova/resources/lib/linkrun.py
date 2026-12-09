# -*- coding: utf-8 -*-
"""V10 K2: one press = one "run": the list the viewer pressed in, the row that plays, the title and the position.

Three users of the same run (kept in a Home-window property: memory only, never a file - it holds play addresses):
  * linkspec flag `novatile` (P7, the main entry): a Telegram / Real-Debrid row is resolved here and handed to the
    player directly (one interpreter less per RD press), the engine's search is not cancelled by the press, a link
    that does not start is followed by the next good one;
  * linkspec flag `midfail`: a film that breaks in the middle (error, an end far from the end, a long stall) goes on
    from the same second with a fresh address of the same Real-Debrid link, else with the next good link;
  * the player strip (bnwin_strip, setting ui_v10) and the row "switch source" of the player menu.
Both flags are off in linkspec.json; the engine's hidden settings link_v10_novatile / link_v10_midfail win.
A run is followed by the service (follow()); every candidate answers a 2-byte request before Kodi gets it (K0 G3: a
dead http address costs Kodi 51 s). Each link once, forward only, CAP starts per press, MID_CAP moves per film.

Watch, next_row, parse_rd are pure (qa/t_linkrun.py)."""
import json
import time
from urllib.parse import parse_qsl

PROP = 'BN.Run'
CAP = 5                 # links tried for one press (nextlink.CAP)
MID_CAP = 3             # moves to another address after the picture was up
LATE = 15.0             # no picture for this long: the next link takes over, when it answers
STALL = 20.0            # loading without a break for this long in mid-film: the same rule
GRACE = 2.0             # after a stop before the picture: Kodi's "playback failed" box = the link failed, no box = the viewer
KEEP_ROWS = 40
TELE = 'plugin://plugin.video.telescope/'

TEXT = {
    'next': (u'הקישור לא עובד - עובר לקישור %d', u'This link does not work - trying link %d', u'Ссылка не работает - пробую ссылку %d'),
    'mid': (u'הקישור נפל - ממשיך מאותו מקום', u'The link broke - going on from the same place',
            u'Ссылка оборвалась - продолжаю с того же места'),
    'gave_up': (u'אין עוד קישור שעובד', u'No other working link', u'Больше нет рабочих ссылок'),
    'switch': (u'החלפת מקור', u'Switch source', u'Сменить источник'),
    'now': (u'מתנגן עכשיו', u'playing now', u'играет сейчас'),
    'none': (u'אין קישורים נוספים לסרטון הזה', u'No other links are known for this video', u'Других ссылок для этого видео нет'),
    'dead': (u'הקישור לא עונה', u'This link does not answer', u'Ссылка не отвечает'),
}


# ------------------------------------------------------------------ pure
def base(path):
    """an address without Kodi's |headers"""
    return (path or '').split('|', 1)[0]


def parse_rd(path):
    """the engine's playrd row -> ({url, rd, file}, {season, episode}); None for anything else"""
    if not (path or '').startswith(TELE):
        return None
    q = dict(parse_qsl(path.partition('?')[2]))
    if q.get('mode') != 'playrd':
        return None
    try:
        s = json.loads(q.get('s') or '{}')
        want = {k: int(q[k]) if q.get(k) else None for k in ('season', 'episode')}
    except ValueError:
        return None
    if not isinstance(s, dict) or not (s.get('url') or s.get('rd')):
        return None
    return {'url': s.get('url'), 'rd': s.get('rd'), 'file': s.get('file')}, want


def can_auto(row):
    """rows that may be started without a press: the engine's own (matched by TMDb id), not refused on this device"""
    f = row.get('file') or ''
    return bool(row.get('src') == 'telescope' and not row.get('blocked') and row.get('filetype') != 'directory' and
                (f.startswith(('http://', 'https://')) or parse_rd(f)))


def pack(row):
    """an item dict of a source -> what a run keeps of it"""
    return {k: row.get(k) for k in ('file', 'label', 'plot', 'art', 'thumbnail', 'src', 'src_name', 'blocked', 'filetype', 'tested')
            if row.get(k) not in (None, '', {})}


def make(rows, at, meta, now=None):
    """rows = [item dict with src / src_name]; a long list keeps the part around the pressed row"""
    lo = max(0, at - KEEP_ROWS // 4) if len(rows) > KEEP_ROWS else 0
    now = time.time() if now is None else now
    return {'id': '%.3f' % now, 'ts': now, 'rows': [pack(r) for r in rows[lo:lo + KEEP_ROWS]], 'at': at - lo, 'meta': dict(meta or {}),
            'url': '', 'used': [], 'bad': [], 'fresh': 0, 'mid': 0, 'pos': 0, 'busy': 0}


def next_row(run):
    """-> the index of the next row to try by itself, or -1"""
    if len(run['used']) >= CAP + MID_CAP:
        return -1
    for i in range(run['at'] + 1, len(run['rows'])):
        if i not in run['used'] and i not in run['bad'] and can_auto(run['rows'][i]):
            return i
    return -1


class Watch(object):
    """what became of the address Kodi got. feed() once per look -> '' | 'start' (did not start) | 'late' | 'mid' (broke
    in the film) | 'stall' | 'done' (the viewer stopped it, it ended, something else plays). events = [(name, value)]"""

    def __init__(self, now, busy=False, pos=0):
        self.t0, self.busy = now, busy          # busy = another video was playing: its stop comes first
        self.av, self.stop_at, self.pos, self.total = False, None, float(pos or 0), 0.0
        self.cache_at, self.asked = None, None

    def feed(self, now, events=(), playing='', t=0, total=0, caching=False, paused=False, box=False):
        """playing = 'ours' | 'other' | '' """
        for name, val in events:
            if name == 'av' and playing == 'ours':
                self.av, self.stop_at, self.busy = True, None, False
            elif name == 'started':
                self.stop_at, self.busy = None, False
            elif name == 'seek' and self.av:
                self.pos, self.cache_at = float(val or 0), None
            elif name == 'error':
                if self.av:
                    return 'mid'
                return 'start'
            elif name in ('stopped', 'ended'):
                if self.av:
                    far = self.total and self.total - self.pos > max(60.0, self.total * 0.05)
                    return 'mid' if name == 'ended' and far and playing != 'other' else 'done'
                if self.busy:
                    self.busy = False
                else:
                    self.stop_at = now
        if not self.av:
            if self.stop_at is not None:
                if box:
                    return 'start'
                return 'done' if now - self.stop_at > GRACE else ''
            if playing == 'ours' and t > 0 and not caching:         # the start was heard by nobody (a busy thread)
                self.av = True
            elif now - self.t0 > LATE and (self.asked is None or now - self.asked > LATE):
                self.asked = now
                return 'late'
            return ''
        if playing == 'other':
            return 'done'
        if playing == 'ours':
            if t > 0 and not caching:
                self.pos = float(t)
            self.total = float(total or self.total)
            if caching and not paused:
                self.cache_at = self.cache_at or now
                if now - self.cache_at >= STALL:
                    self.cache_at = now
                    return 'stall'
            else:
                self.cache_at = None
        return ''


# ------------------------------------------------------------------ Kodi side
def _home():
    import xbmcgui
    return xbmcgui.Window(10000)


def text(key, *args):
    from .common import ui_lang
    t = TEXT[key][{'he': 0, 'en': 1, 'ru': 2}.get(ui_lang(), 1)]
    return t % args if args else t


def note(key, *args):
    import xbmcgui
    xbmcgui.Dialog().notification('BN Stream', text(key, *args), xbmcgui.NOTIFICATION_INFO, 3500, False)


_SPEC = {}


def on(name):
    """a flag of the engine's linkspec; its hidden setting link_v10_<name> wins (same rule as router._race_on)"""
    try:
        import os
        import xbmcaddon
        a = xbmcaddon.Addon('plugin.video.telescope')
        v = a.getSetting('link_v10_' + name)
        if v:
            return v.lower() in ('true', '1')
        if not _SPEC:
            import xbmcvfs
            with open(os.path.join(xbmcvfs.translatePath(a.getAddonInfo('path')), 'resources', 'lib', 'linkspec.json'),
                      encoding='utf-8') as f:
                _SPEC.update(json.load(f).get('flags') or {})
        return _SPEC.get(name) is True
    except Exception:
        return False


def ui_on():
    from . import bnwin_routes
    return bnwin_routes.enabled()


def direct():
    """is a pressed row of the engine played through a run?"""
    return on('novatile') or on('midfail')


def load():
    try:
        r = json.loads(_home().getProperty(PROP) or '{}')
        return r if r.get('rows') else None
    except ValueError:
        return None


def save(run):
    _home().setProperty(PROP, json.dumps(run))


def probe(url, timeout=8):
    """the address answers a request for its first 2 bytes (405 / 501 = a server without ranges, not a dead file)"""
    import urllib.error
    import urllib.request
    u, _, heads = (url or '').partition('|')
    if not u.startswith(('http://', 'https://')):
        return False
    h = {'User-Agent': 'Mozilla/5.0'}
    h.update(dict(parse_qsl(heads)))
    h['Range'] = 'bytes=0-1'
    try:
        r = urllib.request.urlopen(urllib.request.Request(u, headers=h), timeout=timeout)
        try:
            return bool(r.read(1))
        finally:
            r.close()
    except urllib.error.HTTPError as e:
        return e.code in (405, 501)
    except Exception:
        return False


def resolve(row, has_next=True):
    """-> the address Kodi plays, or '' (Real-Debrid refused / the engine is away)"""
    from . import providers
    f = row.get('file') or ''
    rd = parse_rd(f)
    if not rd:
        if not has_next and '://127.0.0.1' in f and '/stream/' in f and '?' not in f:
            f += '?wait=1'          # nothing to fall back to: the engine's 4 s start limit is off (stream.py)
        return f
    t0 = time.time()
    r = providers.telegram_rpc('rd_resolve', timeout=10, cand=rd[0], want=rd[1])
    if not r and time.time() - t0 > 9:
        providers.telegram_rpc('rd_cancel', timeout=3)          # V10 P2: what the press added is deleted
    return (r or {}).get('url') or ''


def forget(row):
    """Real-Debrid: a dead address is not served again"""
    rd = parse_rd(row.get('file'))
    if rd:
        from . import providers
        providers.telegram_rpc('rd_forget', timeout=3, cand=rd[0])


def warm(rows):
    """P7: the first Telegram row is made ready while the viewer still looks at the list"""
    import threading
    from . import providers
    for r in rows:
        p = (r.get('file') or '').partition('/stream/')[2].split('/')
        if len(p) > 2 and r.get('tested') is not False:
            try:
                kw = {'chat': int(p[0]), 'msg': int(p[1])}
            except ValueError:
                return
            t = threading.Thread(target=providers.telegram_rpc, args=('warm', 3), kwargs=kw)
            t.daemon = True
            t.start()
            return


def _launch(run, i, url, pos=0):
    from . import providers
    import xbmc
    run['busy'] = 1 if xbmc.getCondVisibility('Player.HasMedia') else 0
    run.update(at=i, url=url, ts=time.time(), pos=pos, id='%.3f' % time.time())
    if i not in run['used']:
        run['used'].append(i)
    save(run)                       # before the start: the service is already listening
    return providers.play_item(dict(run['rows'][i], file=url), dict(run['meta'], resume=pos))


def go(run, i, pos=0, forced=False, timeout=8, say='next', still=None):
    """starts row i, or the first one after it that answers. forced = the viewer pressed it. -> True when started"""
    n = 0
    while i >= 0 and n < CAP:
        row = run['rows'][i]
        n += 1
        run['at'] = i
        more = next_row(run) >= 0
        url = resolve(row, more)
        # a pressed local Telegram file is not asked first (the engine has its own start limit)
        ok = bool(url) and ((forced and n == 1 and '://127.0.0.1' in url) or probe(url, timeout))
        if still and not still():   # the viewer pressed Stop or started something else meanwhile
            return False
        if ok:
            if say and (n > 1 or not forced):
                note(say, *((i + 1,) if say == 'next' else ()))
            return _launch(run, i, url, pos)
        if url:
            forget(row)
        if i not in run['bad']:
            run['bad'].append(i)
        i = next_row(run)
    return False


def press(rows, at, meta, pos=0, play=True):
    """the press in a list (providers._pick, the BN ladder). Remembers the run for the strip; plays the row when a
    flag is on and it is a row of the engine. -> True when the start was handled here (also when every link failed)"""
    run = make(rows, at, meta)
    if play and direct() and can_auto(run['rows'][run['at']]):
        return start(run, run['at'], pos)
    if ui_on():
        save(run)
    else:
        _home().clearProperty(PROP)
    return False


def start(run, i, pos=0):
    import xbmcgui
    from . import providers
    bar = xbmcgui.DialogProgressBG()
    bar.create('BN Stream', run['meta'].get('title') or run['rows'][i].get('label') or '')
    keep = run['at']
    try:
        ok = go(run, i, pos, forced=True) if on('novatile') else _one(run, i, pos)
    finally:
        bar.close()
    if ok:
        providers._perf('resolved', 'nova link=%d' % (run['at'] + 1))
    else:
        run['at'] = keep
        note('gave_up' if on('novatile') else 'dead')
    return True


def _one(run, i, pos):
    """without the flag novatile: only the pressed link"""
    run['at'] = i
    url = resolve(run['rows'][i], False)
    return bool(url) and _launch(run, i, url, pos)


def switch(i, still=None):
    """the strip / the player menu: row i from the current second; the film goes on when the row does not answer"""
    import xbmc
    run = load()
    if not run or not 0 <= i < len(run['rows']):
        return False
    row = run['rows'][i]
    if i == run['at'] and i not in run['bad']:
        return True
    from .player_menus import _pl
    try:
        pos = _pl().getTime() if _pl().isPlayingVideo() else 0
    except RuntimeError:
        pos = 0
    if row.get('blocked'):
        from . import providers
        providers.why(row['blocked'])
        return False
    if not can_auto(row):           # another add-on's link: Kodi opens it, no position to hand over
        run.update(at=i, url='', id='%.3f' % time.time())
        save(run)
        xbmc.executebuiltin(('ActivateWindow(Videos,%s,return)' if row.get('filetype') == 'directory' else 'PlayMedia(%s)')
                            % row['file'])
        return True
    url = resolve(row, next_row(dict(run, at=i)) >= 0)
    ok = bool(url) and probe(url)
    if still and not still():       # the viewer closed the strip while the link was asked
        return False
    try:                            # the film went on meanwhile
        pos = _pl().getTime() if pos and _pl().isPlayingVideo() else pos
    except RuntimeError:
        pass
    if not ok:
        if url:
            forget(row)
        if i not in run['bad']:
            run['bad'].append(i)
        save(run)
        note('dead')
        return False
    run['bad'] = [b for b in run['bad'] if b != i]
    run['fresh'] = run['mid'] = 0
    return _launch(run, i, url, pos)


def plain_list():
    """"switch source" without the BN windows: the same rows in Kodi's own list"""
    import xbmcgui
    run = load()
    if not run:
        return note('none')
    labels = []
    for i, r in enumerate(run['rows']):
        tail = text('now') if i == run['at'] else text('dead') if i in run['bad'] else r.get('src_name') or ''
        labels.append(u'%s  [COLOR grey]· %s[/COLOR]' % (r.get('label') or '', tail))
    i = xbmcgui.Dialog().select(text('switch'), labels, preselect=run['at'])
    if i >= 0:
        switch(i)


def plays_run(run=None):
    """is the video on screen the one of the kept run?"""
    run = run or load()
    if not run:
        return False
    from .player_menus import _pl
    try:
        if not run['url']:          # started by Kodi itself: the title number tells, when the video carries one
            import xbmc
            from .kodi19 import uid
            if xbmc.getCondVisibility('VideoPlayer.Content(livetv)') or not _pl().isPlayingVideo():
                return False
            return str(uid(_pl().getVideoInfoTag()) or run['meta'].get('tmdb') or '') == str(run['meta'].get('tmdb') or '')
        return base(_pl().getPlayingFile()) == base(run['url'])
    except RuntimeError:
        return False


# ------------------------------------------------------------------ the service's side
def recover(run, what, pos, still):
    """after Watch said what: -> True when another address was started"""
    from . import providers
    soft = what in ('late', 'stall')
    if what in ('mid', 'stall'):
        if not on('midfail') or run['mid'] >= MID_CAP:
            return False
        run['mid'] += 1
        row = run['rows'][run['at']]
        if parse_rd(row.get('file')) and run['fresh'] != run['at'] + 1:      # an expired address: the same link, asked anew
            run['fresh'] = run['at'] + 1
            forget(row)
            url = resolve(row)
            if url and probe(url, 4 if soft else 8) and still():
                note('mid')
                return _launch(run, run['at'], url, pos)
    elif not on('novatile') or len(run['used']) >= CAP:
        return False
    at = run['at']
    i = next_row(run)
    if i >= 0 and go(run, i, pos, timeout=4 if soft else 8, say='mid' if what in ('mid', 'stall') else 'next', still=still):
        providers._perf('resolved', 'failover %s' % what)
        return True
    run['at'] = at
    if not soft and still():
        note('gave_up')
    return False


def follow(monitor, log):
    """a thread of the hub service. The Player is made in this thread and its events arrive while the thread sits in
    waitForAbort (K0 G). With both flags off nothing is created and the flags are looked at twice a minute."""
    while not direct():
        if monitor.waitForAbort(30):
            return
    import xbmc
    cond = xbmc.getCondVisibility
    events = []

    class Ear(xbmc.Player):
        def onPlayBackStarted(self):
            events.append(('started', 0))

        def onAVStarted(self):
            events.append(('av', 0))

        def onPlayBackSeek(self, t, offset):
            events.append(('seek', t / 1000.0))

        def onPlayBackError(self):
            events.append(('error', 0))

        def onPlayBackStopped(self):
            events.append(('stopped', 0))

        def onPlayBackEnded(self):
            events.append(('ended', 0))

    ear = Ear()                     # lives as long as the service (a Player freed during an event crashed Kodi)
    seen, run, w = '', None, None
    while not monitor.waitForAbort(0.5 if w else 1):
        try:
            cur = load()
            if cur and cur['id'] != seen:
                seen, run = cur['id'], cur
                w = Watch(cur['ts'], bool(cur['busy']), cur['pos']) if cur['url'] else None
            if not w:
                del events[:]
                continue
            got, events[:] = list(events), []
            playing, t, total = '', 0, 0
            if ear.isPlaying():
                try:
                    playing = 'ours' if base(ear.getPlayingFile()) == base(run['url']) else 'other'
                    t, total = ear.getTime(), ear.getTotalTime()
                except RuntimeError:
                    pass
            if playing == 'other' and not w.av:
                playing = ''        # the video before is still being closed
            what = w.feed(time.time(), got, playing, t, total, cond('Player.Caching'), cond('Player.Paused'),
                          cond('Window.IsActive(okdialog)'))
            if not what:
                continue
            if what == 'done':
                w = None
                continue
            log('link run: %s at %d s (link %d)' % (what, w.pos, run['at'] + 1))
            soft = what in ('late', 'stall')
            if what == 'start' or what == 'mid':
                _close_box(cond, monitor)

            def still():
                now = load()
                if not now or now['id'] != seen:
                    return False                            # a newer press
                if soft:
                    return not any(n in ('stopped', 'ended', 'error') for n, _v in events)
                return not any(n in ('started', 'av') for n, _v in events)
            if not recover(run, what, w.pos, still) and not soft:
                w = None
        except Exception as e:
            log('link run: %s' % type(e).__name__)          # never the text: it can hold an address
            w = None


def _close_box(cond, monitor):
    """Kodi's own "playback failed" box is taken away before the next start"""
    import xbmc
    for _ in range(8):
        if cond('Window.IsActive(okdialog)'):
            xbmc.executebuiltin('Dialog.Close(okdialog,true)')
            return
        if monitor.waitForAbort(0.1):
            return
