# -*- coding: utf-8 -*-
"""V10 K1: what every BN window shares (docs/v10/phase3/K0-kodi-spike.md section G is the rule book).

* open by route (bnwin_routes.open_route), XML file by language direction and by the fonts the skin has (K0 A, E);
* the window STAYS OPEN under the video (K0 G1); Back from the player lands on the same row;
* every wait is a waitForAbort poll (K0 G5) - never time.sleep / Event.wait / xbmc.sleep (t_bnwin_build.py greps);
* one Player listener per process; a start that stops before AV start = this candidate failed (K0 G4); Kodi's own
  "playback failed" OK dialog is closed by the window; a route that gives up sets the Home property BN.PlayFail;
* focus memory per route + arguments (getSelectedPosition, never the Container infolabel - empty under the video);
* strings in he / en / ru (the add-on's settings have no language files; same pattern as default._t)."""
import os
import threading
import time

import xbmc
import xbmcaddon
import xbmcgui
import xbmcvfs

from . import bnwin_core as core
from .common import monitor, ui_lang, log

ADDON_PATH = xbmcaddon.Addon('plugin.video.nova').getAddonInfo('path')
HOME = xbmcgui.Window(10000)
FAIL_PROP = 'BN.PlayFail'
ROUTE_PROP = 'BN.Route'

ACTION_BACK = (9, 10, 92, 216, 247, 257, 275, 61467, 61448)     # back, previous menu, nav back, escape ...
BACK_BUTTON = 900                                               # the on-screen Back of the title page and the ladder
ACTION_MENU = (11, 117)                                         # info, context menu

STR = {
    'back': (u'חזרה', u'Back', u'Назад'),
    'brand': (u'BN Stream', u'BN Stream', u'BN Stream'),
    'm_home': (u'בית', u'Home', u'Главная'),
    'm_movies': (u'סרטים', u'Movies', u'Фильмы'),
    'm_series': (u'סדרות', u'Series', u'Сериалы'),
    'm_favs': (u'מועדפים', u'Favourites', u'Избранное'),
    'm_continue': (u'המשך צפייה', u'Continue', u'Продолжить'),
    'm_live': (u'שידור חי', u'Live', u'Эфир'),
    'm_search': (u'חיפוש', u'Search', u'Поиск'),
    'm_more': (u'עוד', u'More', u'Ещё'),
    'resume': (u'המשך צפייה', u'Continue watching', u'Продолжить просмотр'),
    'nothing_resume': (u'עוד לא נצפה כלום - בחרו משהו מהשורות למטה', u'Nothing to continue yet - pick something below',
                       u'Пока нечего продолжать - выберите ниже'),
    'r_movies': (u'סרטים חמים השבוע', u'Trending movies', u'Популярные фильмы недели'),
    'r_series': (u'סדרות חמות השבוע', u'Trending series', u'Популярные сериалы недели'),
    'r_top': (u'הסרטים המדורגים ביותר', u'Top rated movies', u'Лучшие фильмы'),
    'minutes': (u'%d דק׳', u'%d min', u'%d мин'),
    'watched': (u'נצפה', u'Watched', u'Просмотрено'),
    'cast': (u'שחקנים: %s', u'Cast: %s', u'В ролях: %s'),
    'director': (u'במאי: %s', u'Director: %s', u'Режиссёр: %s'),
    'creators': (u'יוצרים: %s', u'Created by: %s', u'Создатели: %s'),
    'r_because': (u'בגלל שצפית ב%s', u'Because you watched %s', u'Потому что вы смотрели «%s»'),
    'home_marked': (u'המשך צפייה שסימנתי', u'Marked to continue', u'Отмеченное для продолжения'),   # 11.15: web app.js
    'r_il_movies': (u'סרטים ישראליים', u'Israeli films', u'Израильские фильмы'),
    'r_il_series': (u'סדרות ישראליות', u'Israeli series', u'Израильские сериалы'),
    'r_favs': (u'מועדפים', u'Favourites', u'Избранное'),
    'r_popular': (u'הפופולריים', u'Popular', u'Популярное'),
    'r_family': (u'לכל המשפחה', u'Family', u'Для всей семьи'),
    'play': (u'ניגון', u'Play', u'Смотреть'),
    'play_ep': (u'ניגון %s', u'Play %s', u'Смотреть %s'),
    'resume_ep': (u'המשך %s', u'Resume %s', u'Продолжить %s'),
    'next_ep': (u'הבא: %s', u'Next: %s', u'Далее: %s'),
    'links': (u'כל הקישורים', u'All links', u'Все ссылки'),
    'fav': (u'למועדפים', u'Add to favourites', u'В избранное'),
    'fav_on': (u'במועדפים ✓', u'In favourites ✓', u'В избранном ✓'),
    'trailer': (u'טריילר', u'Trailer', u'Трейлер'),
    'seasons': (u'עונות', u'Seasons', u'Сезоны'),
    'season': (u'עונה %s', u'Season %s', u'Сезон %s'),
    'more_like': (u'עוד בסגנון', u'More like this', u'Похожие'),
    'loading': (u'טוען…', u'Loading…', u'Загрузка…'),
    'searching': (u'מחפש קישורים…', u'Looking for links…', u'Ищу ссылки…'),
    'found': (u'%d קישורים', u'%d links', u'Ссылок: %d'),
    'none': (u'לא נמצא קישור לכותר הזה', u'No link found for this title', u'Ссылок для этого названия нет'),
    'c_all': (u'הכול', u'All', u'Все'),
    'c_dub': (u'מדובב', u'Hebrew audio', u'Иврит (звук)'),
    'col_rank': (u'#', u'#', u'#'),
    'col_ready': (u'מצב', u'Ready', u'Готово'),
    'col_quality': (u'איכות', u'Quality', u'Качество'),
    'col_size': (u'גודל', u'Size', u'Размер'),
    'col_audio': (u'שמע', u'Audio', u'Звук'),
    'col_source': (u'מקור', u'Source', u'Источник'),
    'col_file': (u'קובץ', u'File', u'Файл'),
    'rd_ready': (u'מוכן', u'ready', u'готово'),
    'rd_checking': (u'בבדיקה', u'checking', u'проверка'),
    'rd_unknown': (u'לא נבדק', u'not checked', u'не проверено'),
    'rd_failed': (u'נכשל', u'failed', u'не работает'),
    'a_dub': (u'מדובב', u'Hebrew', u'иврит'),
    'a_subs': (u'תרגום', u'subtitles', u'субтитры'),
    'starting': (u'מתחיל…', u'Starting…', u'Запуск…'),
    'no_start': (u'לא התחיל לנגן', u'did not start', u'не запустилось'),
    'k_search': (u'חיפוש סרט או סדרה', u'Search for a movie or a series', u'Поиск фильма или сериала'),
    'all_sources': (u'בכל המקורות', u'All sources', u'Все источники'),
    'more_ways': (u'תמונה / AI', u'Image / AI', u'Фото / ИИ'),
    'no_hits': (u'לא נמצאו כותרים - אפשר לנסות "בכל המקורות"', u'No titles found - try "All sources"',
                u'Ничего не найдено - попробуйте "Все источники"'),
    'failed_ask': (u'הקישור לא התחיל לנגן. לנסות את הבא?', u'This link did not start. Try the next one?',
                   u'Ссылка не запустилась. Попробовать следующую?'),
    'try_next': (u'הקישור הבא', u'Next link', u'Следующая'),
    'to_list': (u'חזרה לרשימה', u'Back to the list', u'К списку'),
    'best': (u'הכי טוב', u'best', u'лучшее'),
    # 11.15: the link list like the web's (web/linklist.js ll_* and sources.js src_* - the same words)
    'll_best': (u'הכי מתאים למכשיר הזה', u'Best for this device', u'Лучше всего для этого устройства'),
    'll_play': (u'נגן', u'Play', u'Смотреть'),
    'll_resume': (u'המשך מ-%s', u'Resume from %s', u'Продолжить с %s'),
    'll_look': (u'מחפש את הקישור הטוב ביותר…', u'Looking for the best link…', u'Ищем лучшую ссылку…'),
    'll_s_now': (u'מתחיל מיד', u'Starts at once', u'Начнётся сразу'),
    'll_s_check': (u'נבדק עכשיו', u'Being checked', u'Проверяется'),
    'll_sub': (u'כתוביות בעברית', u'Hebrew subtitles', u'Субтитры на иврите'),
    'll_src_n': (u'%s מקורות', u'%s sources', u'Источников: %s'),
    'll_lang_no': (u'שפה לא ידועה', u'Language unknown', u'Язык неизвестен'),
    'll_lang': (u'שפה', u'Language', u'Язык'),
    'll_found': (u'קישורים שנמצאו: %s', u'Links found: %s', u'Найдено ссылок: %s'),
    'll_in': (u'נמצאו %s · מחפש ב-%s', u'%s found · searching in %s', u'Найдено: %s · ищем в %s'),
    'll_in0': (u'מחפש ב-%s', u'Searching in %s', u'Ищем в %s'),
    'll_etc': (u'%s ועוד %s', u'%s and %s more', u'%s и ещё %s'),
    'll_playing': (u'מתנגן עכשיו', u'Playing now', u'Играет сейчас'),
    'll_last': (u'נוגן לאחרונה', u'Played last', u'Смотрели последним'),
    'll_tried': (u'נוסה ולא עבד', u'Tried, did not work', u'Не сработало'),
    'll_open': (u'פותח…', u'Opening…', u'Открываем…'),
    'll_many': (u'בחירת כמה מקורות', u'Choose several sources', u'Выбрать несколько источников'),
    'src_new': (u'חדש', u'New', u'Новое'),
    'src_skip_n': (u'מקורות שלא חיפשו (%s)', u'Sources that did not search (%s)', u'Источники, которые не искали (%s)'),
    'src_errs_n': (u'מקורות שלא ענו: %s', u'Sources that did not answer: %s', u'Источники без ответа: %s'),
    'src_err': (u'שגיאה', u'Error', u'Ошибка'),
    'src_e_slow': (u'לא ענה בזמן', u'no answer in time', u'нет ответа вовремя'),
    'src_skip_other': (u'לא רץ לכותר הזה', u'Did not run for this title', u'Не запускался для этого названия'),
    'src_skip_flood': (u'טלגרם ביקש להמתין בין חיפושים', u'Telegram asked to wait between searches',
                       u'Telegram попросил подождать между поисками'),
    'src_skip_time_budget': (u'זמן החיפוש נגמר לפני השאילתה הזו', u'Search time ran out before this query',
                             u'Время поиска закончилось до этого запроса'),
    'src_skip_no_access': (u'אין גישה לערוץ', u'No access to the chat', u'Нет доступа к чату'),
    'src_start_s': (u'מההתחלה', u'From start', u'С начала'),
    'src_auto_in': (u'מנגן את הקישור הטוב ביותר בעוד %s…', u'Playing the best link in %s…', u'Лучшая ссылка включится через %s…'),
    # Kodi only (the web has no add-on to switch off or install): why a source of this device did not search
    'src_skip_off': (u'כבוי בהגדרות המקורות', u'Switched off in the source settings', u'Выключен в настройках источников'),
    'src_skip_not_installed': (u'התוסף שלו לא מותקן או מושבת', u'Its add-on is not installed or is disabled',
                               u'Его дополнение не установлено или отключено'),
    'lang_he': (u'עברית', u'Hebrew', u'иврит'),
}


def s(key, *args):
    row = STR.get(key)
    if not row:
        return key
    text = row[{'he': 0, 'en': 1, 'ru': 2}.get(ui_lang(), 1)]
    return text % args if args else text


def is_rtl():
    return ui_lang() == 'he'


def T(text):
    """a label for the screen: U+200F in front of a Latin-first line in the right-to-left interface"""
    return core.rlm(text, is_rtl())


_FONTS = {}


def skin_has_bn_fonts():
    """K0 A: an add-on window draws only fonts of the ACTIVE skin's Font.xml. The skinpatch font step adds bn_*;
    a skin without them gets the _sf window files (the skin's own font names)."""
    skin = xbmc.getSkinDir()
    if skin in _FONTS:
        return _FONTS[skin]
    found = False
    root = xbmcvfs.translatePath('special://skin/')
    for sub in ('xml', '1080i', '720p', '16x9', '21x9'):
        p = os.path.join(root, sub, 'Font.xml')
        if os.path.exists(p):
            try:
                with open(p, encoding='utf-8', errors='ignore') as f:
                    found = core.has_bn_fonts(f.read())
            except OSError:
                found = False
            break
    _FONTS[skin] = found
    return found


def shell():
    """18/12: the BN shell picked in the settings (bn_shell, an index of core.SHELLS); a shell whose files are missing
    (an older build) falls back to nova"""
    try:
        sid = core.shell_id(xbmcaddon.Addon('plugin.video.nova').getSetting('bn_shell'))
    except Exception:
        return core.SHELLS[0]
    if sid != core.SHELLS[0] and not os.path.exists(os.path.join(ADDON_PATH, 'resources', 'skins', 'Default', '1080i',
                                                                 core.xml_name('bn_home', True, True, sid))):
        return core.SHELLS[0]
    return sid


def xml_file(base, sid=None):
    return core.xml_name(base, is_rtl(), skin_has_bn_fonts(), sid or shell())


def nap(sec):
    """the ONE wait of window code (K0 G5): Kodi keeps delivering callbacks while the thread sits in waitForAbort.
    -> True when Kodi is closing"""
    return monitor().waitForAbort(sec)


def run_bg(fn, *args):
    t = threading.Thread(target=_guard, args=(fn,) + args)
    t.daemon = True
    t.start()
    return t


def _guard(fn, *args):
    try:
        fn(*args)
    except Exception as e:                       # a worker never takes the window down
        import traceback
        log('BN window worker %s: %s\n%s' % (getattr(fn, '__name__', '?'), e, traceback.format_exc()), xbmc.LOGWARNING)


# ------------------------------------------------------------------ playback heard by the window
class Listener(xbmc.Player):
    """kept for the life of the process (a Player freed while Kodi notifies it crashed Kodi, player_menus._pl)"""

    def __init__(self):
        xbmc.Player.__init__(self)
        self.reset('')

    def reset(self, tag):
        self.tag, self.t0, self.av, self.stopped, self.started = tag, time.time(), 0.0, 0.0, 0.0

    def onPlayBackStarted(self):
        self.started = self.started or time.time()

    def onAVStarted(self):
        self.av = self.av or time.time()
        HOME.clearProperty(FAIL_PROP)

    def onPlayBackStopped(self):
        self.stopped = time.time()

    def onPlayBackEnded(self):
        self.stopped = time.time()

    def onPlayBackError(self):
        self.stopped = time.time()


_LISTENER = []


def listener():
    """K2: one per waiting thread - Kodi hands a Player's events to the thread that made it, so the listener of an
    earlier (finished) worker would hear nothing. Kept until the script ends, never freed during an event."""
    _LISTENER.append(Listener())
    return _LISTENER[-1]


def watch_start(tag, deadline=90.0, on_fail=None, on_av=None):
    """after a start was handed to Kodi: polls (waitForAbort) until AV start, a stop without AV start, the route's
    BN.PlayFail property, or the window's own deadline (K0 G4: setResolvedUrl(False) tells the window nothing).
    Runs in a worker thread. -> 'av' | 'failed' | 'gave_up' | 'timeout' | 'abort'"""
    pl = listener()
    pl.reset(tag)
    HOME.clearProperty(FAIL_PROP)
    end = time.time() + deadline
    what = 'timeout'
    while time.time() < end:
        if nap(0.25):
            return 'abort'
        if pl.av:
            what = 'av'
            break
        if pl.stopped and not pl.av:
            what = 'failed'
            break
        if HOME.getProperty(FAIL_PROP):
            what = 'gave_up'
            break
    if what in ('failed', 'gave_up'):
        close_fail_dialog()
        if on_fail:
            on_fail(what)
    elif what == 'av' and on_av:
        on_av()
    return what


def close_fail_dialog():
    """K0 G: Kodi puts up its own "playback failed" OK dialog; the window closes it before the next start"""
    for _ in range(8):
        if xbmc.getCondVisibility('Window.IsActive(okdialog)'):
            xbmc.executebuiltin('Dialog.Close(okdialog,true)')
            return True
        if nap(0.1):
            return False
    return False


def run_url(target):
    """hands a 9.4.9 route to Kodi unchanged: our own action routes (a=play ...) as RunPlugin, a playable address
    of another add-on as PlayMedia. The window stays open."""
    if not target:
        return
    if target.startswith('plugin://plugin.video.nova/'):
        xbmc.executebuiltin('RunPlugin(%s)' % target)
    else:
        xbmc.executebuiltin('PlayMedia(%s)' % target)


def open_listing(target):
    """an old directory screen (Movies, Series, Live, Search, More): the window stays below it; Back returns here"""
    xbmc.executebuiltin('ActivateWindow(Videos,%s,return)' % target)


# ------------------------------------------------------------------ the window base class
_FOCUS = {}


class _BN(object):
    """subclasses set RAILS (list ids fed right-to-left), DEFAULT_FOCUS, and implement fill() / click(control_id)"""
    RAILS = ()
    DEFAULT_FOCUS = 0

    KIND = None

    def __init__(self, *a, **kw):
        self.KIND.__init__(self)
        self.route = kw.get('route', '')
        self.args = kw.get('args') or {}
        self.rtl = is_rtl()
        self.shell = kw.get('shell') or core.SHELLS[0]       # the shell whose XML this window was opened with
        self.data = {}              # list id -> items in logical order (index = what the viewer sees as 1st, 2nd ...)
        self.ready = False
        self.closing = False
        self.reopen = False         # 18/12: closed after a skin reload, show() opens it again

    # --- life cycle
    def onInit(self):
        HOME.setProperty(ROUTE_PROP, self.route)
        self.setProperty('bn.dir', 'rtl' if self.rtl else 'ltr')
        self.setProperty('back', s('back'))
        if self.ready and self.lost_controls():
            # 18/12: Kodi reloaded the skin (an add-on update) and showed this window again with new controls. The
            # control objects this window holds are the old, freed ones (Python keeps them): touching them ended the
            # app. The window closes untouched and show() opens a fresh one in its place
            log('BN window %s: the skin was reloaded, opened again' % self.route)
            self.reopen = True
            self.closing = True
            self.close()
            return
        if not self.ready:
            self.ready = True
            self.fill()
        self.restore_focus()

    def lost_controls(self):
        """True when a list that this window filled shows no items in Kodi now (read from Kodi, not from the control
        objects, which are stale after a skin reload)"""
        for cid, items in self.data.items():
            if items:
                n = gui_items(cid)
                return n == 0
        return False

    def key(self):
        return '%s|%s' % (self.route, '&'.join('%s=%s' % kv for kv in sorted(self.args.items())))

    def remember(self):
        fid = self.getFocusId()
        mem = {'focus': self.DEFAULT_FOCUS if fid == BACK_BUTTON else fid}
        for cid in self.RAILS:
            try:
                mem[cid] = self.getControl(cid).getSelectedPosition()
            except (RuntimeError, TypeError):
                pass
        _FOCUS[self.key()] = mem

    def restore_focus(self):
        mem = _FOCUS.get(self.key())
        if not mem:
            if self.DEFAULT_FOCUS:
                self.focus(self.DEFAULT_FOCUS)
            return
        for cid, pos in mem.items():
            if cid != 'focus' and pos is not None and pos >= 0:
                try:
                    self.getControl(cid).selectItem(pos)
                except (RuntimeError, TypeError):
                    pass
        self.focus(mem.get('focus') or self.DEFAULT_FOCUS)

    def focus(self, cid):
        try:
            self.setFocusId(cid)
        except (RuntimeError, TypeError):
            pass

    def onAction(self, action):
        aid = action.getId()
        if aid in ACTION_BACK:
            self.leave()
            return
        if aid in ACTION_MENU:
            self.menu(self.getFocusId())

    def leave(self):
        self.closing = True
        self.remember()
        HOME.clearProperty(ROUTE_PROP)
        self.close()

    def onClick(self, cid):
        if cid == BACK_BUTTON:                  # touch and mouse have no Back key
            self.leave()
            return
        self.remember()
        self.click(cid)

    # --- lists fed in the reading direction
    def set_rail(self, cid, items, select_first=True, keep=False):
        """items in logical order (ListItems). Right-to-left: fed reversed, focus at the right end (K0 E).
        keep = a refill: the viewer's place (1st, 2nd ...) stays"""
        if self.closing:                            # 18/12: never into the controls of a closed window
            return
        flip = self.rtl and cid in self.RAILS
        feed, first = core.rail_order(items, flip)
        if keep and items:
            idx = self.picked(cid)[0]
            if idx > 0:
                first = core.feed_index(idx, len(items), flip)
        self.data[cid] = list(items)
        try:
            c = self.getControl(cid)
            c.reset()
            c.addItems(feed)
            if select_first and feed:
                c.selectItem(first)
        except (RuntimeError, TypeError) as e:
            log('BN window %s list %s: %s' % (self.route, cid, e), xbmc.LOGWARNING)

    def picked(self, cid):
        """-> (logical index, ListItem) of the focused item of a list"""
        try:
            c = self.getControl(cid)
            pos = c.getSelectedPosition()
        except (RuntimeError, TypeError):
            return -1, None
        items = self.data.get(cid) or []
        idx = core.logical_index(pos, len(items), self.rtl and cid in self.RAILS)
        return idx, (items[idx] if 0 <= idx < len(items) else None)

    def label(self, cid, text):
        try:
            self.getControl(cid).setLabel(T(text))
        except (RuntimeError, TypeError):
            pass

    # --- to override
    def fill(self):
        pass

    def click(self, cid):
        pass

    def menu(self, cid):
        pass


class BNWindow(_BN, xbmcgui.WindowXML):
    KIND = xbmcgui.WindowXML


_DIALOG = getattr(xbmcgui, 'WindowXMLDialog', xbmcgui.WindowXML)


class BNDialog(_BN, _DIALOG):
    """K2: over the video or over another window (strip, prompt)"""
    KIND = _DIALOG


def item(label, label2='', art=None, props=None, path=''):
    li = xbmcgui.ListItem(T(label), T(label2), path=path, offscreen=True)
    if art:
        li.setArt(art)
    for k, v in (props or {}).items():          # raw values (routes, ids); text props are passed through T() by the caller
        li.setProperty(k, v if isinstance(v, str) else str(v))
    return li


def placeholders(n, props=None):
    """the skeleton (21 section 5): same-size flat plates from the first paint; nothing shifts when data comes"""
    return [item('', props=dict(props or {}, skeleton='1')) for _ in range(n)]


def gui_items(cid):
    """the number of items Kodi shows in list cid of the active window (None when Kodi gives no number)"""
    try:
        return int(xbmc.getInfoLabel('Container(%d).NumItems' % cid))
    except (TypeError, ValueError):
        return None


def show(cls, xml_base, route, args):
    """opens a window class modally with the right XML file; returns when the viewer leaves it. A window that
    closed itself after a skin reload (reopen) is opened again, fresh"""
    quick = 0
    while True:
        t0 = time.time()
        if not _show_once(cls, xml_base, route, args):
            return
        # every reload opens it again; only a window that keeps closing at once (3 times running) stops the loop
        quick = quick + 1 if time.time() - t0 < 2 else 0
        if quick >= 3:
            log('BN window %s: closed right after opening 3 times, not opened again' % route)
            return


def _show_once(cls, xml_base, route, args):
    sid = shell()
    w = cls(xml_file(xml_base, sid), ADDON_PATH, 'Default', '1080i', route=route, args=args, shell=sid)
    again = False
    try:
        w.doModal()
        again = getattr(w, "reopen", False) and not monitor().abortRequested()
    finally:
        # 18/12: the window is gone, also when Kodi closed it itself (a skin reload after an add-on update): the
        # workers still filling it stop before they touch its controls again (the reload frees them; a worker that
        # went on filling them was the likely end of the app in the Android test, a SIGSEGV just after the reload)
        w.closing = True
        del w
    return again
