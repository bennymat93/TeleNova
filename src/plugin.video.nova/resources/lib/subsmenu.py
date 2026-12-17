# -*- coding: utf-8 -*-
"""BN subtitles window (player button "כתוביות BN"): every subtitle track of the playing video in one list,
the AI track marked and switchable by hand, AI generation with its live progress, off/on, search and sync.

Plain Kodi dialogs only (Dialog.select with list items): the same look on every skin and remote-friendly.
"""
import json
import os
import time

import xbmc
import xbmcgui

from . import aistatus
from .common import PROFILE, ui_lang

S = {
    'title': ('כתוביות', 'Subtitles', 'Субтитры'),
    'off': ('כבה כתוביות', 'Subtitles off', 'Выключить субтитры'),
    'on': ('הצג כתוביות', 'Show subtitles', 'Показать субтитры'),
    'now': ('מוצגת עכשיו', 'showing now', 'сейчас'),
    'ai_track': ('כתוביות AI', 'AI subtitles', 'ИИ-субтитры'),
    'ai_saved': ('הפעל את כתוביות ה-AI שנוצרו', 'Turn on the AI subtitles made for this video', 'Включить созданные ИИ-субтитры'),
    'ai_make': ('יצירת כתוביות AI בעברית', 'Make Hebrew AI subtitles', 'Создать ИИ-субтитры на иврите'),
    'ai_busy': ('כתוביות AI בהכנה: %s', 'AI subtitles in progress: %s', 'ИИ-субтитры готовятся: %s'),
    'search': ('חיפוש כתוביות (אתרים)', 'Search subtitles (sites)', 'Поиск субтитров (сайты)'),
    'delay': ('סנכרון כתוביות (הקדמה / איחור)', 'Subtitle sync (earlier / later)', 'Синхронизация субтитров'),
    'none': ('אין כתוביות בסרטון הזה', 'This video has no subtitles', 'В этом видео нет субтитров'),
    'embedded': ('בתוך הקובץ', 'in the file', 'в файле'),
    'external': ('קובץ', 'file', 'файл'),
    'noplay': ('אין סרטון מתנגן', 'Nothing is playing', 'Ничего не воспроизводится'),
}
LANG = {'heb': ('עברית', 'Hebrew', 'Иврит'), 'he': ('עברית', 'Hebrew', 'Иврит'), 'eng': ('אנגלית', 'English', 'Английский'),
        'en': ('אנגלית', 'English', 'Английский'), 'rus': ('רוסית', 'Russian', 'Русский'), 'ru': ('רוסית', 'Russian', 'Русский'),
        'ara': ('ערבית', 'Arabic', 'Арабский'), 'fre': ('צרפתית', 'French', 'Французский'), 'spa': ('ספרדית', 'Spanish', 'Испанский'),
        'ger': ('גרמנית', 'German', 'Немецкий')}


AI_SHOWS = os.path.join(PROFILE, 'ai_shows.json')      # shows the viewer wants AI subtitles for (aistatus.py)


def s(k):
    return S[k][{'he': 0, 'en': 1, 'ru': 2}[ui_lang()]]


def lang_name(code):
    row = LANG.get((code or '').lower())
    return row[{'he': 0, 'en': 1, 'ru': 2}[ui_lang()]] if row else (code or '?')


def _rpc(method, **params):
    try:
        return json.loads(xbmc.executeJSONRPC(json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': method, 'params': params})))
    except Exception:
        return {}


def tracks():
    """[{index, language, name, current}] + enabled flag, from the player itself"""
    pl = (_rpc('Player.GetActivePlayers').get('result') or [])
    pl = [p for p in pl if p.get('type') == 'video']
    if not pl:
        return None, False
    r = (_rpc('Player.GetProperties', playerid=pl[0]['playerid'],
              properties=['subtitles', 'currentsubtitle', 'subtitleenabled']).get('result') or {})
    cur = (r.get('currentsubtitle') or {}).get('index')
    out = [dict(t, current=(t.get('index') == cur)) for t in r.get('subtitles', [])]
    return out, bool(r.get('subtitleenabled'))


def label(t, enabled):
    name = t.get('name') or ''
    is_ai = aistatus.is_ai_track(t)
    what = s('ai_track') if is_ai else (s('external') if '(' in name else s('embedded'))
    text = '%s  ·  %s' % (lang_name(t.get('language')), name.split(' (')[0] or what)
    if is_ai:
        text = '[COLOR FFE8BE5A][B]AI[/B][/COLOR]  ' + text
    if t['current'] and enabled:
        text = '[COLOR limegreen]●[/COLOR] %s   [COLOR grey](%s)[/COLOR]' % (text, s('now'))
    return text


def _state(home):
    """-> (status dict or None, saved AI file or '', index of the track the service loaded last or None,
    pending = that file is newer than what Kodi loaded - the listed AI track shows an older part)"""
    st = aistatus.parse(home.getProperty('NovaTV.AISubs'))
    saved = home.getProperty('NovaTV.AISrt')
    saved = saved if saved and os.path.exists(saved) else ''
    try:
        ai_index = int(home.getProperty('NovaTV.AITrack'))
    except ValueError:
        ai_index = None
    return st, saved, ai_index, aistatus.is_pending(saved, home.getProperty('NovaTV.AILoaded'))


def _ai_first():
    """11.14.0: AI is the preferred subtitle source (setting subs_pref_source) -> the AI row opens the list"""
    try:
        from .common import ADDON
        return aistatus.ai_listed_first(aistatus.pref_source(ADDON.getSetting('subs_pref_source')))
    except Exception:
        return False


def _rows(ts, enabled, home):
    st, saved, ai_index, pending = _state(home)
    words = {'none': s('none'), 'off': s('off'), 'on': s('on'), 'search': s('search'), 'delay': s('delay')}
    rows, acts, pre, ai_at = aistatus.build(ts, enabled, st, bool(saved), ui_lang(), label, words, ai_index, pending,
                                            _ai_first())
    return rows, acts, pre, ai_at, saved


class _Watch(object):
    """the list is a modal dialog: while it is open this thread keeps the AI row alive. Kodi's select dialog holds
    its own copy of the rows (a setLabel on our ListItem never reaches the screen), so the list is closed and drawn
    again with the focus where it was: at once when the rows themselves change (AI started / failed / finished, a
    track arrived), and at most once per 5 s when only the live status (percent, stage) changed."""

    def __init__(self, home, items, ai_at, sig):
        import threading
        self.home, self.items, self.ai_at, self.sig = home, items, ai_at, sig
        self.row = items[ai_at].getLabel() if 0 <= ai_at < len(items) else ''
        self.since = time.time()
        self.redraw, self.focus = False, -1
        self.stop = threading.Event()
        self.thread = threading.Thread(target=self.run)
        self.thread.daemon = True
        self.thread.start()

    def run(self):
        while not self.stop.wait(0.4):
            try:
                ts, enabled = tracks()
                if ts is None:
                    xbmc.executebuiltin('Dialog.Close(selectdialog,true)')
                    return
                rows, acts, _pre, ai_at, _saved = _rows(ts, enabled, self.home)
                if aistatus.redraw_due(_sig(rows, acts, ai_at) != self.sig, rows[ai_at] != self.row,
                                       time.time() - self.since):
                    try:
                        self.focus = int(xbmc.getInfoLabel('Container(3).CurrentItem') or 0) - 1
                    except ValueError:
                        self.focus = -1
                    self.redraw = True
                    xbmc.executebuiltin('Dialog.Close(selectdialog,true)')
                    return
            except Exception:
                return

    def end(self):
        self.stop.set()
        self.thread.join(2)


def _sig(rows, acts, ai_at):
    """what makes the list a different list: its actions and every text but the live AI status"""
    return (tuple(acts), tuple(r for i, r in enumerate(rows) if i != ai_at),
            (aistatus.parse(xbmcgui.Window(10000).getProperty('NovaTV.AISubs')) or {}).get('phase'))


def _show_title():
    return xbmc.getInfoLabel('VideoPlayer.TVShowTitle')


def show():
    from .player_menus import _pl       # 3.3: the process's ONE Player (a Player per call crashed Kodi)
    player = _pl()
    if not player.isPlayingVideo():
        return xbmcgui.Dialog().notification('BN', s('noplay'), xbmcgui.NOTIFICATION_WARNING, 3000)
    home = xbmcgui.Window(10000)
    keep = -1                           # the row the viewer was on when the list redrew itself
    while True:
        ts, enabled = tracks()
        if ts is None:
            return
        rows, acts, pre, ai_at, saved = _rows(ts, enabled, home)
        if 0 <= keep < len(rows):
            pre = keep
        keep = -1
        items = [xbmcgui.ListItem(r) for r in rows]
        watch = _Watch(home, items, ai_at, _sig(rows, acts, ai_at))
        try:
            i = xbmcgui.Dialog().select('BN – %s' % s('title'), items, preselect=pre)
        finally:
            watch.end()
        if i < 0:
            if watch.redraw:
                keep = watch.focus
                continue
            return
        kind, val = acts[i]
        ai_pick = i == ai_at
        try:        # 3.3: the video may have closed while the list was open - the player calls then raise
            if kind == 'track':
                player.setSubtitleStream(int(val))
                player.showSubtitles(True)
                home.setProperty('NovaTV.SubsChosen', player.getPlayingFile())   # the service keeps this choice
            elif kind == 'load':
                player.setSubtitles(saved)
                player.showSubtitles(True)
                home.setProperty('NovaTV.AILoaded', saved)       # the service writes the next part to the other folder
                home.setProperty('NovaTV.SubsChosen', player.getPlayingFile())
            elif kind == 'toggle':
                player.showSubtitles(not enabled)
                if not enabled:
                    home.setProperty('NovaTV.SubsChosen', player.getPlayingFile())
        except RuntimeError:
            return
        try:
            now_file = player.getPlayingFile()
        except RuntimeError:
            return
        if ai_pick:
            # 6.7.4: a press on the AI row (start, show the track, load, or just "it is on") = the viewer wants AI:
            # the service puts every new part on screen again, also when the job runs in the background
            home.clearProperty('NovaTV.AIForgot')
            home.setProperty('NovaTV.AIPick', now_file)
        elif kind == 'track' or (kind == 'toggle' and enabled):
            # a human subtitle / no subtitles was chosen: the show is no longer an "AI subtitles" show, and the parts
            # of a running AI job wait in this window instead of taking the screen back (or re-remembering the show)
            aistatus.human_choice(home, now_file, AI_SHOWS, _show_title())
        if kind == 'ai':
            # the list stays open: the mark moves to the AI row at once and the row shows the live status
            finding = aistatus.pack('finding')
            home.setProperty('NovaTV.AISubs', finding)
            # the skin's status label reads the text twin: it must not keep the old failure while the retry starts
            home.setProperty('NovaTV.AISubsText', aistatus.text(aistatus.parse(finding), ui_lang()))
            xbmc.executebuiltin('NotifyAll(plugin.video.nova,ai_now)')
            keep = i
        elif kind == 'search':
            xbmc.executebuiltin('ActivateWindow(subtitlesearch)')
            return
        elif kind == 'delay':
            xbmc.executebuiltin('Action(SubtitleDelay)')
            return
        elif kind == 'noop':
            keep = i
        xbmc.sleep(400)            # show the list again with the new state: try another track right away
