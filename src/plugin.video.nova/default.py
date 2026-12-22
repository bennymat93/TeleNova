# -*- coding: utf-8 -*-
import os
import re
import sys
from urllib.parse import parse_qsl, urlencode

import xbmc
import xbmcgui

from resources.lib.common import monitor
from resources.lib.kodi19 import Actor, vtag
import xbmcplugin

from resources.lib.common import update as _cupdate
from resources.lib.common import (T, tmdb, art, load, save, now_str, MEDIA, log, IMG, ui_lang, plain_of, gold_item)


class _Lazy(object):
    """6.7.5 (D9): a module of resources.lib that is loaded the first time one of its names is used. Every run
    of the add-on (each menu, each widget, each press) used to load all eight modules below before doing anything;
    now a run loads only what its own action touches."""

    def __init__(self, name):
        self.__dict__['_name'], self.__dict__['_mod'] = name, None

    def __getattr__(self, key):
        mod = self.__dict__['_mod']
        if mod is None:
            import importlib
            mod = self.__dict__['_mod'] = importlib.import_module('resources.lib.' + self.__dict__['_name'])
        return getattr(mod, key)


accounts, iptv, radio, backup, libraries, providers, status, sysupdate = [
    _Lazy(n) for n in ('accounts', 'iptv', 'radio', 'backup', 'libraries', 'providers', 'status', 'sysupdate')]

HANDLE = int(sys.argv[1])


def _sleepk():                                  # V9.0 4יד: "Fell asleep" (lazy)
    from resources.lib import sleepkodi
    return sleepkodi


_SLEEP_MARKS = []


def _sleep_mark(key):
    """'☾ ' before a history row that carries a live "fell asleep" mark (the file is read once per listing)"""
    if not _SLEEP_MARKS:
        try:
            from resources.lib import sleepwatch
            _SLEEP_MARKS.append(set((r.get('content') or {}).get('key') for r in sleepwatch.marks(load('sleep.json', {}))))
        except Exception:
            _SLEEP_MARKS.append(set())
    return u'☾ ' if key and key in _SLEEP_MARKS[0] else ''


def _sleep_has():
    try:
        from resources.lib.common import ADDON as _A
        return bool(_A.getSetting('sleep_on') == 'true' or _A.getSetting('sleep_link') or load('sleep.json', {}).get('rows'))
    except Exception:
        return False


def _ais():                                     # 7.0.3 A: AI search (lazy)
    from resources.lib import aisearch
    return aisearch


def _cat_on():
    try:
        from resources.lib import catindex
        return bool(catindex.kodi_parts() & set(catindex.INDEX_PARTS))
    except Exception:
        return True


def _catm():                                    # V9.4: open catalogue (lazy)
    from resources.lib import catmenu
    return catmenu


def _sst():                                     # V9.4: System data (lazy)
    from resources.lib import sysstats_kodi
    return sysstats_kodi


def _mysrc():                                   # 7.0.3 M: My sources (lazy)
    from resources.lib import mysources
    return mysources


def _ais_pick():
    """7.0.3 A (4z): the search-type picker on an empty search. None = cancelled, 'text' = the old search."""
    try:
        from resources.lib.common import ADDON
        if ADDON.getSetting('ai_search_picker') == 'false':
            return 'text'
    except Exception:
        pass
    return _ais().pick_mode(providers.s('hub_search'))
BASE = sys.argv[0]


def url(**kw):
    return BASE + '?' + urlencode(kw)


# 6.5.1: almost every menu row showed the same white folder - none of these names has a picture in resources/media.
# A picture file with the name still wins (real art can be added later); otherwise the skin's own symbol of the kind.
ICON_FALLBACK = {'movies': 'DefaultMovies.png', 'series': 'DefaultTVShows.png', 'tv': 'DefaultAddonPVRClient.png',
                 'radio': 'DefaultMusicSongs.png', 'history': 'DefaultRecentlyAddedMovies.png',
                 'favourites': 'DefaultFavourites.png', 'libraries': 'DefaultAddonRepository.png',
                 'accounts': 'DefaultAddonService.png', 'backup': 'DefaultHardDisk.png', 'genres': 'DefaultGenre.png',
                 'languages': 'DefaultCountry.png', 'years': 'DefaultYear.png', 'search': 'DefaultAddonsSearch.png',
                 'trending': 'DefaultInProgressShows.png', 'popular': 'DefaultMovieTitle.png',
                 'top': 'DefaultMusicTop100.png', 'next': 'DefaultFolderBack.png', 'kitchen': 'DefaultTVShows.png',
                 'channels': 'DefaultAddonPVRClient.png'}


def icon(name):
    for ext in ('.png', '.jpg'):
        p = os.path.join(MEDIA, name + ext)
        if os.path.exists(p):
            return p
    return ICON_FALLBACK.get(name) or ('DefaultCountry.png' if name.startswith('lang_') else 'DefaultFolder.png')


def folder(label, target, ic=None, plot='', fanart=None, context=None, plain=''):
    li = xbmcgui.ListItem(label)
    li.setArt({'icon': ic or 'DefaultFolder.png', 'thumb': ic or 'DefaultFolder.png',
               'fanart': fanart or icon('fanart')})
    vtag(li).setPlot(plot)
    plain = plain or plain_of(label)        # 6.5.1: an all-gold label stays readable on the gold focus bar
    if plain:
        li.setProperty('bn_plain', plain)
    if context:
        li.addContextMenuItems(context)
    xbmcplugin.addDirectoryItem(HANDLE, target, li, True)


BN_VIEW = 60          # BN Details view: backdrop + full info of the focused title (skin View_60_BN.xml)
BN_EPISODES = 62      # BN Episodes view (1.4.12, skin View_62_BNEpisodes.xml)


def _clean_title(title):
    import re
    return re.sub(r'\[/?[A-Z]+[^\]]*\]', '', title or '').strip()


def category(title):
    """6.5.1: the name of the menu in the top bar ("Videos > Backup") - the bar showed only the window's name"""
    title = _clean_title(title)
    if title and HANDLE >= 0:
        xbmcplugin.setPluginCategory(HANDLE, title)


def end(content='', cache=True, title=''):
    if content:
        xbmcplugin.setContent(HANDLE, content)
    category(title)
    xbmcplugin.endOfDirectory(HANDLE, cacheToDisc=cache)
    # 4.0.8: no Container.SetViewMode here any more - it switched the view AFTER the list was on the screen (one
    # design, then another). The skin picks the view by the content while the list loads (skinpatch.default_views).


def end_as(title):
    """end() for the screens of other modules (they get end as a parameter), with this menu's name"""
    return lambda content='', cache=True: end(content, cache, title)


def details(m, ids):
    """full TMDb details for a page of titles, fetched in parallel (cached 6 h by tmdb())"""
    import time
    from concurrent.futures import ThreadPoolExecutor
    out = {}
    until = time.time() + 12            # titles still waiting for a worker after 12 s are shown without details

    def one(i):
        try:
            if time.time() > until:
                return
            if m == 'movie':
                out[i] = tmdb('/movie/%s' % i, append_to_response='credits,release_dates')
            else:
                out[i] = tmdb('/tv/%s' % i, append_to_response='credits,content_ratings')
        except Exception:
            pass
    ids = list(ids)
    if ids:
        # 3.3: at most 8 requests at a time (was one thread per title, 20 at once - small boxes choked)
        with ThreadPoolExecutor(max_workers=min(8, len(ids))) as pool:
            list(pool.map(one, ids))
    return out


def apply_details(li, tag, m, d):
    """runtime, genres, tagline, cast, director, age rating, studio on the list item itself"""
    if not d:
        return
    tag.setGenres([g['name'] for g in d.get('genres', [])])
    if d.get('tagline'):
        tag.setTagLine(d['tagline'])
    rt = d.get('runtime') or (d.get('episode_run_time') or [0])[0]
    if rt:
        tag.setDuration(int(rt) * 60)
    cr = d.get('credits') or {}
    cast = []
    for c in (cr.get('cast') or [])[:8]:
        a = Actor(c.get('name', ''), c.get('character', ''), c.get('order', 0),
                  ('https://image.tmdb.org/t/p/w185' + c['profile_path']) if c.get('profile_path') else '')
        cast.append(a)
    if cast:
        tag.setCast(cast)
    directors = [c['name'] for c in cr.get('crew', []) if c.get('job') == 'Director']
    if m != 'movie':
        directors = [c['name'] for c in d.get('created_by', [])]
    if directors:
        tag.setDirectors(directors[:2])
    studios = [c['name'] for c in (d.get('production_companies') or d.get('networks') or [])][:2]
    if studios:
        tag.setStudios(studios)
    mpaa = ''
    for r in (d.get('release_dates') or {}).get('results', []):
        if r.get('iso_3166_1') in ('IL', 'US'):
            mpaa = next((x.get('certification') for x in r.get('release_dates', []) if x.get('certification')), '') or mpaa
    for r in (d.get('content_ratings') or {}).get('results', []):
        if r.get('iso_3166_1') in ('IL', 'US') and r.get('rating'):
            mpaa = r['rating']
    if mpaa:
        tag.setMpaa(mpaa)
    if m != 'movie':
        li.setProperty('TotalSeasons', str(d.get('number_of_seasons') or ''))
        li.setProperty('TotalEpisodes', str(d.get('number_of_episodes') or ''))


# ------------------------------------------------------------------ root
def root():
    # 5.1: All in one - first on a device where Telegram is not set up yet: one user name + password connect everything
    if not providers.telegram_on() or not _tg_api_set():
        aio = _t('חיבור כולל (All in one)', 'All in one', 'Всё в одном (All in one)')
        folder('[COLOR gold][B]%s[/B][/COLOR]' % aio, 'plugin://plugin.video.telescope/?mode=aio', icon('accounts'),
               plot=T('d_aio'), plain=aio)
    folder(providers.s('hub_search'), url(a='hub_search'), os.path.join(MEDIA, 'search_all.png'),   # a search-box tile
           plot=T('d_hub_search'))
    folder(T('movies'), url(a='media_root', m='movie'), icon('movies'), plot=T('d_movies'))
    folder(T('series'), url(a='media_root', m='tv'), icon('series'), plot=T('d_series'))
    folder(T('tv'), url(a='tv_root'), icon('tv'), plot=T('d_tv'))
    folder(T('radio'), url(a='radio_root'), icon('radio'), plot=T('d_radio'))
    if _cat_on():                               # V9.4.1 (4יז): master switch "Global catalogue" off = as before
        folder(_t(u'קטלוג פתוח', 'Open catalogue', u'Открытый каталог'), url(a='cat_root'), icon('genres'),   # V9.4
               plot=_t(u"מאות אלפי סרטים וסדרות לפי ז'אנר, מדינה, שפה ושנה", 'Hundreds of thousands of films and series by genre, country, language and year',
                       u'Сотни тысяч фильмов и сериалов по жанру, стране, языку и году'))
    if providers.telegram_on():                 # 1.7.0: the Telegram engine's own menus (Chiko Media, my channels, login)
        folder(providers.s('tg_menu'), 'plugin://plugin.video.telescope/',
               'special://home/addons/plugin.video.telescope/resources/icon.png', plot=T('d_tg_menu'))
    # 11.15: Continue watching (web #/continue, marks.js): the marked videos, beside the watch history as in the web's menu
    folder(_t(u'המשך צפייה', 'Continue watching', u'Продолжить просмотр'), url(a='continue'), icon('history'),
           plot=_t(u'הסרטים והפרקים שסימנתם בנגן, כל אחד מהמקום שבו נעצר.', 'The films and episodes you marked in the player, each from where it stopped.',
                   u'Фильмы и серии, отмеченные в плеере, каждый с места остановки.'))
    folder(T('history'), url(a='history'), icon('history'), plot=T('d_history'))
    if _sleep_has():                            # V9.0 4יד: "Fell asleep" (only once there is a link or a mark)
        folder(_sleepk().L('title'), url(a='asleep'), icon('history'), plot=_sleepk().L('from_sleep'))
    folder(T('favourites'), url(a='favs'), icon('favourites'), plot=T('d_favourites'))
    folder(_ws().s('w_watchlist'), url(a='watchlist'), icon('favourites'), plot=T('d_watchlist'))   # 6.7.0
    folder(_t(*SRC_TITLE), url(a='src_menu'), icon('libraries'), plot=T('d_src_menu'))
    folder('%s: %s' % (_users().s('title'), _users().current_name()), url(a='users'), 'DefaultUser.png', plot=_users().s('about'))
    folder(T('accounts'), url(a='accounts'), icon('accounts'), plot=T('d_accounts'))
    # 5.2: one entry per job - backup holds Google Drive, "settings and system" holds Kodi's settings, the device
    # type, the status page and the update report (each was its own line in the main menu)
    folder(_t(*BK_TITLE), url(a='bk_menu'), icon('backup'), plot=T('d_bk_menu'))
    folder(_t(*SYS_TITLE), url(a='sys_menu'), 'DefaultAddonProgram.png', plot=T('d_sys_menu'))
    _xfer_row()                                 # 7.0.1: Transfer & Sync, right after "settings and system"
    upd = _t('עדכון מלא של הבילד', 'Update the whole build', 'Полное обновление сборки')
    folder('[COLOR gold]%s[/COLOR]' % upd, url(a='sysreport'), 'DefaultAddonsUpdates.png',
           plot=sysupdate.s('running'), plain=upd)
    end(cache=False, title='TeleNova')


def _tg_api_set():
    try:
        import xbmcaddon
        a = xbmcaddon.Addon('plugin.video.telescope')
        return bool(a.getSetting('api_id') and a.getSetting('api_hash'))
    except Exception:
        return False


def _t(he, en, ru):
    """6.5.1: a label in the interface language (was Hebrew / English only - a Russian interface got English)"""
    return (he, en, ru)[{'he': 0, 'en': 1, 'ru': 2}[ui_lang()]]


# the names of the three menus: the row that opens the menu and the menu's own title use the same text
SRC_TITLE = ('עריכת מקורות', 'Edit sources', 'Правка источников')
BK_TITLE = ('גיבוי, שחזור ו-Google Drive', 'Backup, restore and Google Drive', 'Копии, восстановление и Google Drive')
SYS_TITLE = ('הגדרות ומערכת', 'Settings and system', 'Настройки и система')


def _xfer_row():
    """7.0.1: the gold "Transfer & Sync" row (same name on every device)"""
    from resources.lib import transfer
    folder('[COLOR gold]%s[/COLOR]' % transfer.s('title'), url(a='xfer'), icon('backup'), plot=transfer.s('about'),
           plain=transfer.s('title'))


def _owner_gate(what='export_all'):
    """7.0.1 (design_users B2): actions over every profile's lists need the owner once an owner PIN exists"""
    try:
        from resources.lib import acl, users
        root = users._root()
        return users.gate(root, what, users.store_current(root))
    except Exception as e:
        log('owner gate: %s' % type(e).__name__)
        return True


def sys_menu():
    from resources.lib import profiles
    _xfer_row()
    folder(T('kodi_settings'), url(a='kodi_settings'), 'DefaultAddonProgram.png', plot=T('d_kodi_settings'))
    folder('%s: %s' % (_t('סוג מכשיר', 'Device type', 'Тип устройства'), profiles.label(profiles.current(), ui_lang())),
           url(a='profile_pick'), 'DefaultAddonProgram.png', plot=T('d_profile_pick'))
    folder(status.s('title'), url(a='status'), 'DefaultAddonService.png', plot=T('d_status'))
    folder(_t(u'נתוני המערכת', 'System data', u'Данные системы'), url(a='stats'), 'DefaultAddonProgram.png',   # V9.4
           plot=_t(u'מספרים מדויקים: קטלוג, ערוצים, רדיו, מקורות, תוספים', 'Exact numbers: catalogue, channels, radio, sources, add-ons',
                   u'Точные числа: каталог, каналы, радио, источники, дополнения'))
    folder(sysupdate.s('title'), url(a='sysreport'), 'DefaultAddonsUpdates.png', plot=sysupdate.s('running'))
    end(cache=False, title=_t(*SYS_TITLE))


def src_menu(cat=''):
    """5.2: Edit sources - one place per kind of content, each with the editors that already exist for it"""
    tele = 'plugin://plugin.video.telescope/'
    cats = [('video', _t('סרטים וסדרות', 'Films and series', 'Фильмы и сериалы'), icon('movies'), 'd_src_video'),
            ('live', _t('טלוויזיה לייב', 'Live TV', 'Прямое ТВ'), icon('tv'), 'd_src_live'),
            ('radio', _t('רדיו ומוזיקה', 'Radio and music', 'Радио и музыка'), icon('radio'), 'd_src_radio'),
            ('tg', _t('טלגרם', 'Telegram', 'Telegram'), 'special://home/addons/plugin.video.telescope/resources/icon.png',
             'd_src_tg'),
            ('subs', _t('כתוביות', 'Subtitles', 'Субтитры'), 'DefaultSubtitles.png', 'd_src_subs')]
    if not cat:
        for key, label, ic, about in cats:
            folder(label, url(a='src_menu', cat=key), ic, plot=T(about))
        return end(cache=False, title=_t(*SRC_TITLE))
    if cat == 'video':
        folder(_t('חיפוש בכל מקורות הסרטים והסדרות', 'Search every film and series source',
                  'Поиск по всем источникам фильмов и сериалов'), url(a='hub_search'), os.path.join(MEDIA, 'search_all.png'),
               plot=T('d_hub_search'))
        folder(providers.s('library'), url(a='libs'), icon('libraries'), plot=T('d_libs'))
        folder(_t('שרתי Stremio, Real-Debrid, StremThru ומפתחות', 'Stremio servers, Real-Debrid, StremThru and keys',
                  'Серверы Stremio, Real-Debrid, StremThru и ключи'), url(a='accounts'), icon('accounts'), plot=T('d_accounts'))
        folder(_t('ערוצים ובוטים של טלגרם', 'Telegram channels and bots', 'Каналы и боты Telegram'), tele + '?mode=telegram',
               icon('accounts'), plot=T('d_tg_channels'))
    elif cat == 'live':
        li = xbmcgui.ListItem(_t('מקורות IPTV: M3U, Xtream ולוח שידורים (EPG)', 'IPTV sources: M3U, Xtream and guide (EPG)',
                                 'Источники IPTV: M3U, Xtream и программа (EPG)'))
        li.setArt({'icon': 'DefaultAddonService.png'})
        vtag(li).setPlot(T('d_src_iptv'))
        xbmcplugin.addDirectoryItem(HANDLE, url(a='src_iptv'), li, False)
        folder(T('tv'), url(a='tv_root'), icon('tv'), plot=T('d_tv'))
    elif cat == 'radio':
        folder(T('radio'), url(a='radio_root'), icon('radio'), plot=T('d_radio'))
    elif cat == 'tg':
        folder(_t('הערוצים, הקבוצות והבוטים שלי', 'My channels, groups and bots', 'Мои каналы, группы и боты'),
               tele + '?mode=telegram', icon('accounts'), plot=T('d_tg_channels'))
        folder(_t('חשבון טלגרם', 'Telegram account', 'Аккаунт Telegram'), tele + '?mode=account', icon('accounts'),
               plot=T('d_tg_account'))
    elif cat == 'subs':
        folder(_t('אתרי כתוביות, מפתחות ותרגום AI', 'Subtitle sites, keys and AI translation',
                  'Сайты субтитров, ключи и перевод ИИ'), url(a='accounts'), icon('accounts'), plot=T('d_subs_keys'))
    end(cache=False, title=next((label for key, label, _, _ in cats if key == cat), _t(*SRC_TITLE)))


def bk_menu():
    from resources.lib import cloudsync                               # 4.0.4: the setup that follows the account
    li = gold_item(cloudsync.s('title'))
    vtag(li).setPlot(cloudsync.s('explain'))
    li.setArt({'icon': 'DefaultAddonProgram.png'})
    xbmcplugin.addDirectoryItem(HANDLE, url(a='svc', do='backup'), li, False)
    li = xbmcgui.ListItem(cloudsync.s('sync_screen'))                 # 6.5.1: the sync settings screen, one press away
    vtag(li).setPlot(T('d_sync_screen'))
    li.setArt({'icon': 'DefaultAddonProgram.png'})
    xbmcplugin.addDirectoryItem(HANDLE, url(a='sync_screen'), li, False)
    for label, act, about in ((T('backup'), 'bk_do', 'd_backup'), (T('restore'), 'bk_restore', 'd_restore')):
        li = xbmcgui.ListItem(label)
        vtag(li).setPlot(T(about))
        li.setArt({'icon': 'DefaultAddonProgram.png'})
        xbmcplugin.addDirectoryItem(HANDLE, url(a=act), li, False)
    folder('Google Drive', url(a='gd_menu'), 'DefaultNetwork.png', plot=T('d_gdrive'))      # backups on Drive, restore, sync
    # 5.2: All in one, both ways, where backups are
    for label, mode, about in (
            (_t('חיבור כולל: התחברות במשתמש וסיסמה', 'All in one: connect with user name and password',
                'Всё в одном: вход по имени и паролю'), 'aio', 'd_aio_login'),
            (_t('חיבור כולל: שמירה / עדכון מהמכשיר הזה', 'All in one: save / update from this device',
                'Всё в одном: сохранить / обновить с этого устройства'), 'aio_save', 'd_aio_save')):
        li = gold_item(label)
        vtag(li).setPlot(T(about))
        li.setArt({'icon': 'DefaultAddonProgram.png'})
        xbmcplugin.addDirectoryItem(HANDLE, 'plugin://plugin.video.telescope/?mode=' + mode, li, False)
    end(cache=False, title=_t(*BK_TITLE))


def _users():
    from resources.lib import users
    return users


def _sh():
    from resources.lib import searchhist
    return searchhist


def _gd():
    from resources.lib import gdrive_ui
    return gdrive_ui


GENRES = {  # tmdb genre ids (movie, tv)
    'movie': [28, 12, 16, 35, 80, 99, 18, 10751, 14, 36, 27, 10402, 9648, 10749, 878, 53, 10752, 37],
    'tv': [10759, 16, 35, 80, 99, 18, 10751, 10762, 9648, 10763, 10764, 10765, 10766, 10767, 10768, 37],
}
LANGS = [('he', 'hebrew'), ('en', 'english'), ('ru', 'russian'), ('fr', 'french'), ('es', 'spanish'), ('ko', 'korean'),
         ('ja', 'japanese'), ('tr', 'turkish'), ('de', 'german'), ('it', 'italian'), ('hi', 'hindi')]


def media_root(m):
    folder(T('search'), url(a='search', m=m), icon('search'), plot=T('d_search'))
    folder(T('trending'), url(a='list', m=m, path='/trending/%s/week' % m), icon('trending'), plot=T('d_trending'))
    folder(T('popular'), url(a='list', m=m, path='/%s/popular' % m), icon('popular'), plot=T('d_popular'))
    folder(T('top_rated'), url(a='list', m=m, path='/%s/top_rated' % m), icon('top'), plot=T('d_top_rated'))
    # 1.6.3: the rows a viewer looks for first (the split the big services use): new, Israeli, family
    if m == 'movie':
        folder(T('now_playing'), url(a='list', m=m, path='/movie/now_playing'), icon('trending'), plot=T('d_now_playing'))
        folder(T('il_movies'), url(a='list', m=m, path='/discover/movie', with_origin_country='IL',
                                    sort_by='popularity.desc', **{'vote_count.gte': 3}), icon('languages'), plot=T('d_il_movies'))
        folder(T('family'), url(a='list', m=m, path='/discover/movie', with_genres=10751, sort_by='popularity.desc'),
               icon('genres'), plot=T('d_family'))
        folder(T('docu'), url(a='list', m=m, path='/discover/movie', with_genres=99, sort_by='popularity.desc'),
               icon('genres'), plot=T('d_docu'))
    else:
        folder(T('il_series'), url(a='list', m=m, path='/discover/tv', with_origin_country='IL',
                                    sort_by='popularity.desc', **{'vote_count.gte': 3}), icon('languages'), plot=T('d_il_series'))
        folder(T('on_air'), url(a='list', m=m, path='/tv/on_the_air'), icon('trending'), plot=T('d_on_air'))
        folder(T('asia_series'), url(a='asia'), icon('languages'), plot=T('d_asia_series'))   # 4טז
        folder(T('kids_tv'), url(a='list', m=m, path='/discover/tv', with_genres=10762, sort_by='popularity.desc'),
               icon('genres'), plot=T('d_kids_tv'))
        folder(T('docu'), url(a='list', m=m, path='/discover/tv', with_genres=99, sort_by='popularity.desc'),
               icon('genres'), plot=T('d_docu'))
    folder(T('genres'), url(a='genres', m=m), icon('genres'), plot=T('d_genres'))
    folder(T('languages'), url(a='langs', m=m), icon('languages'), plot=T('d_languages'))
    folder(T('years'), url(a='years', m=m), icon('years'), plot=T('d_years'))
    if m == 'tv':
        folder(T('kukhnya'), url(a='kukhnya'), icon('kitchen'), plot=T('d_kukhnya'))
    end(cache=False, title=T('movies') if m == 'movie' else T('series'))


def _tile(name, fallback):
    """category tile made at build time (tools/make_category_art.py): symbol / year / language on a card"""
    p = os.path.join(MEDIA, 'cats', name + '.png')
    return p if os.path.exists(p) else fallback


def genres(m):
    try:
        gl = tmdb('/genre/%s/list' % m)['genres']
    except Exception as e:                  # no internet / TMDb down: an empty row, not a traceback
        log('genres: %s' % e, xbmc.LOGWARNING)
        return end()
    for g in gl:
        folder(g['name'], url(a='list', m=m, path='/discover/%s' % m, with_genres=g['id'],
                              sort_by='popularity.desc'), _tile('genre_%d' % g['id'], icon('genres')))
    end(title=T('genres'))


def langs(m):
    for code, key in LANGS:
        folder(T(key), url(a='list', m=m, path='/discover/%s' % m, with_original_language=code,
                           sort_by='popularity.desc'), _tile('lang_' + code, icon('lang_' + code)))
    end(title=T('languages'))


def years(m):
    import datetime
    field = 'primary_release_year' if m == 'movie' else 'first_air_date_year'
    for y in range(datetime.date.today().year, 1949, -1):
        folder(str(y), url(a='list', m=m, path='/discover/%s' % m, sort_by='popularity.desc', **{field: y}),
               _tile('year_%d' % y, icon('years')))
    end(title=T('years'))


def _topics():
    from resources.lib import topics
    return topics


def _help():
    from resources.lib import helpcenter
    return helpcenter


def w_search(m, action='search'):
    """widget: one "search" tile shaped like a search field (movies / series / a learning section)"""
    tile = os.path.join(MEDIA, 'search_%s.png' % m)
    li = xbmcgui.ListItem(T('search'))
    li.setArt({'thumb': tile, 'poster': tile, 'landscape': tile, 'icon': tile})   # the full tile (no fanart: it filled the screen)
    target = url(a=action, m=m) if action == 'search' else (url(a=action) if m == 'help' else url(a=action, s=m))
    xbmcplugin.addDirectoryItem(HANDLE, target, li, True)
    end(cache=False)


def tvradio():
    """TV & Radio (main menu): Israeli channels first, every channel group, the guide, radio"""
    folder(T('israel'), url(a='tv_list', gname='Israel'), 'DefaultTVShows.png')
    folder(T('channels'), url(a='tv_root'), 'DefaultTVShows.png')
    folder(T('world'), url(a='tv_countries'), 'DefaultCountry.png')
    folder(T('radio'), url(a='radio_root'), 'DefaultMusicGenres.png')
    end(cache=False, title=T('tv'))


def _ws():
    return __import__('resources.lib.watchsvc', fromlist=['x'])


def _fav_ctx(kind, item_id, label, extra=''):
    ctx = [(T('add_fav'), 'RunPlugin(%s)' % url(a='fav_add', kind=kind, id=item_id, label=label, extra=extra))]
    if kind in ('movie', 'series'):                         # 6.7.0: where to watch (legal sources) + my list
        k = 'movie' if kind == 'movie' else 'tv'
        ctx.append((_ws().s('where'), 'Container.Update(%s)' % url(a='w_where', kind=k, id=item_id, title=label)))
        ctx.append((_ws().s('w_wl_add'), 'RunPlugin(%s)' % url(a='wl_add', kind=k, id=item_id, title=label)))
        from resources.lib import trailer as _tr                # 11.2: Trailer (TMDb videos, else a YouTube search)
        t_, y_ = label, ''
        if label.endswith(')') and label[-6:-5] == '(' and label[-5:-1].isdigit():
            t_, y_ = label[:-7], label[-5:-1]
        ctx.insert(0, (_tr.label(ui_lang()), 'RunPlugin(%s)' % url(a='trailer', kind=k, id=item_id, title=t_, y=y_)))
    return ctx


def media_item(m, it, d=None):
    title = it.get('title') or it.get('name') or ''
    year = (it.get('release_date') or it.get('first_air_date') or '')[:4]
    label = '%s (%s)' % (title, year) if year else title
    li = xbmcgui.ListItem(label)
    li.setArt(art(it))
    tag = vtag(li)
    tag.setTitle(title)
    tag.setOriginalTitle(it.get('original_title') or it.get('original_name') or '')
    tag.setPlot(it.get('overview') or '')
    tag.setRating(float(it.get('vote_average') or 0), int(it.get('vote_count') or 0), 'tmdb', True)
    if year:
        tag.setYear(int(year))
    tag.setUniqueIDs({'tmdb': str(it['id'])}, 'tmdb')
    tag.setPremiered(it.get('release_date') or it.get('first_air_date') or '')
    apply_details(li, tag, 'movie' if m == 'movie' else 'tv', d)
    ctx = _fav_ctx('movie' if m == 'movie' else 'series', it['id'], label)
    if m == 'movie':
        tag.setMediaType('movie')
        li.setProperty('IsPlayable', 'false')
        orig = it.get('original_title') or ''
        target = url(a='play', m='movie', id=it['id'], q=('%s %s' % (title, year)).strip(),
                     alt=('%s %s' % (orig, year)).strip() if orig and orig != title else '')
        # 11.14.1 (owner): "If the video does not exist anywhere yet, there is no need for a search button." A film whose
        # release day is after today: opening it says so (with its day), and the context menu has no search items
        from resources.lib import unaired
        off, rday = unaired.future(it.get('release_date'), unaired.today())
        if off:
            target = url(a='unaired', d=rday, k='movie')
        else:
            if providers.telegram_on():
                ctx.append((providers.s('tg_src'), 'PlayMedia(%s)' % providers.telegram_url('movie', it['id'], title=title,
                                                                                          mode='play', year=year, select=1)))
            ctx.append((providers.s('hub_search'), 'Container.Update(%s)' % url(a='hub_search', q=title)))
        li.addContextMenuItems(ctx)
        xbmcplugin.addDirectoryItem(HANDLE, target, li, False)
    else:
        tag.setMediaType('tvshow')
        li.addContextMenuItems(ctx)
        xbmcplugin.addDirectoryItem(HANDLE, url(a='seasons', id=it['id']), li, True)


def list_(m, path, page='1', **filters):
    if path.startswith('/discover/'):
        filters.setdefault('vote_count.gte', 15)   # hide stubs / junk entries
    data = tmdb(path, page=page, **filters)
    rows = [it for it in data.get('results', []) if it.get('media_type') not in ('person',)]
    full = {}
    for kind in ('movie', 'tv'):
        ids = [it['id'] for it in rows if (it.get('media_type') or m) == kind]
        full.update({(kind, k): v for k, v in details(kind, ids).items()})
    for it in rows:
        kind = it.get('media_type') or m
        media_item(kind, it, full.get((kind, it['id'])))
    if not rows:                        # 3.3: an empty list says so
        folder(T('empty'), url(a='noop'))
    if int(page) < min(int(data.get('total_pages', 1)), 500):
        li = xbmcgui.ListItem('%s >>' % T('next_page'))
        li.setArt({'icon': icon('next'), 'thumb': icon('next'), 'fanart': icon('fanart')})
        li.setProperty('SpecialSort', 'bottom')         # stays last whatever the viewer sorts by
        xbmcplugin.addDirectoryItem(HANDLE, url(a='list', m=m, path=path, page=int(page) + 1, **filters), li, True)
    # 3.3: the viewer can sort a title list (TMDb's own order stays the default)
    for sm in (xbmcplugin.SORT_METHOD_UNSORTED, xbmcplugin.SORT_METHOD_LABEL, xbmcplugin.SORT_METHOD_VIDEO_YEAR,
               xbmcplugin.SORT_METHOD_VIDEO_RATING):
        xbmcplugin.addSortMethod(HANDLE, sm)
    end('movies' if m == 'movie' else 'tvshows')


def hub_search(q='', s=None, e=None, x='', c=''):
    if not q:                                   # 7.0.3 A
        m = _ais_pick()
        if not m:
            return end()
        if m != 'text':
            return _ais().run(HANDLE, m, '', media_item)
    if not q:
        from resources.lib import searchhist                  # 4.0.7: history + completions while typing
        q = searchhist.ask(providers.s('hub_search'))
    if not q:
        return end()
    xbmcplugin.setPluginCategory(HANDLE, q)
    # 6.7.6: x = the groups of links the viewer opened ("show N more from ..."), c = draw from the kept answers
    providers.hub_results(HANDLE, q, media_item, season=s, episode=e, opened=x, cached=bool(c))
    end('videos', cache=False)


def play(m, id, q, alt='', s=None, e=None):
    """3.1: a title opens its list of links (Telegram first, then the other sources)"""
    if m != 'movie':
        from resources.lib import epmatch       # other sources: the text states the episode, results match it exactly
        q, alt = _names(m, id, q, alt)          # 11.9.0: the show's own names, not a stored label
        return providers.play_with_fallback('', epmatch.query_for(q, s, e), epmatch.query_for(alt, s, e) if alt else '',
                                            season=s, episode=e, show=q, alt_show=alt,
                                            tmdb_id=id, mediatype='episode', title=q)
    import re
    q, alt = _names('movie', id, q, alt)        # 11.9.0: the film's own name + year and its original name
    # 11.8.0: the year is cut only when it follows a space - a film called "1917" / "2012" without a release date
    # used to search Telegram with an empty title
    providers.play_with_fallback('', q, alt, tmdb_id=id, mediatype='movie', title=re.sub(r'\s+\(?\d{4}\)?$', '', q) or q)


def _names(m, tid, q, alt=''):
    """11.9.0: the title's own name (and its original name) for the link search. The play links that History,
    Favourites, Fell asleep and the player's Next episode keep carry "<show> <episode title>" / "<show> S01E02" /
    a movie's bare local title as q and no alt, so the sources were searched for (and matched against) a show name
    that does not exist, and never by the original name. A TMDb id gives the real names (cached): an episode gets
    the show's name, a movie its name and year. Without an id, or offline, q / alt stay as they came."""
    if not str(tid or '').isdigit():
        return q, alt
    try:
        d = tmdb(('/movie/%s' if m == 'movie' else '/tv/%s') % tid) or {}
    except Exception as e:
        log('title names: %s' % type(e).__name__)
        return q, alt
    if m == 'movie':
        name, orig, year = d.get('title') or '', d.get('original_title') or '', (d.get('release_date') or '')[:4]
    else:
        name, orig, year = d.get('name') or '', d.get('original_name') or '', ''
    if not name:
        return q, alt
    return ('%s %s' % (name, year)).strip(), alt or (('%s %s' % (orig, year)).strip() if orig and orig != name else '')


def search(m, q='', x='', c=''):
    """category search (Movies / Series): TMDb titles of that kind, then the files the Telegram engine
    (TeleScope) finds for the same text - 3.0.0"""
    import threading
    from resources.lib import epmatch
    from resources.lib import searchhist
    if not q:                                   # 7.0.3 A
        pm = _ais_pick()
        if not pm:
            return end()
        if pm != 'text':
            return _ais().run(HANDLE, pm, '', media_item)
    q = q or searchhist.ask(T('search'))
    if not q:
        return end()
    xbmcplugin.setPluginCategory(HANDLE, q)
    tg = {}

    def tg_work():
        try:
            p = next(x for x in providers.PROVIDERS if x[0] == 'telescope')
            items = providers._useful(providers.read_dir(providers.build_url(p, q)))
            __import__('resources.lib.hubwait', fromlist=['x']).split_source(items)     # 6.7.6
            # series search: files that state an episode; movie search: files that do not
            is_ep = lambda it: epmatch.parse(it.get('label') or '')[1] is not None
            tg['p'], tg['r'] = p, [it for it in items if is_ep(it) == (m == 'tv')]
        except Exception as e:
            log('category search telegram: %s' % e, xbmc.LOGWARNING)
    th = threading.Thread(target=tg_work, daemon=True)
    ckey = __import__("json").dumps(['search', m, q])
    kept = providers._cache_get(ckey) if c else None      # 6.7.6: "show N more" - the kept Telegram rows, no new search
    if kept:
        try:
            tg['p'] = next(x for x in providers.PROVIDERS if x[0] == 'telescope')
            tg['r'] = kept
        except Exception:
            kept = None
    if not kept and providers.telegram_on():
        th.start()
    try:
        rows = tmdb('/search/%s' % m, query=q).get('results', [])
    except Exception as e:
        log('category search tmdb: %s' % e, xbmc.LOGWARNING)
        rows = []
    # 6.7.7: the titles too - 3 best, the rest one press away (owner rule for every result list)
    from resources.lib import srcgroups
    shown = rows if providers.TITLES in srcgroups.parse(x) else rows[:srcgroups.TOP]
    full = details(m, [it['id'] for it in shown])
    providers.draw_titles(HANDLE, rows, lambda it: media_item(m, it, full.get(it['id'])), providers._ctx('search', q, m=m), x)
    if th.is_alive():
        th.join(14)
    if tg.get('r') and not kept:
        providers._cache_put(ckey, tg['r'][:60])
    if tg.get('r'):
        # 6.7.6: Telegram, then Real-Debrid ... - 3 best of each, the rest of a source one press away
        providers.draw_groups(HANDLE, [(tg['p'], it) for it in tg['r'][:60]], providers._ctx('search', q, m=m), x)
    if not rows and not tg.get('r'):
        xbmcgui.Dialog().notification('TeleNova', providers.s('none'), xbmcgui.NOTIFICATION_INFO, 4000)
    end('movies' if m == 'movie' else 'tvshows', cache=False)


def seasons(tv_id):
    show = tmdb('/tv/%s' % tv_id)
    for s in show.get('seasons', []):
        if s.get('season_number') == 0 and not s.get('episode_count'):
            continue
        li = xbmcgui.ListItem(s.get('name') or '%s %s' % (T('season'), s['season_number']))
        a = art(s) or {}
        if not a.get('poster'):            # 4.2.8 (display review): seasons 1-8 of a show had no picture
            a = dict(art(show), **dict((k, v) for k, v in a.items() if v))
        a.setdefault('fanart', art(show).get('fanart'))
        li.setArt(a)
        tag = vtag(li)
        tag.setPlot(s.get('overview') or show.get('overview') or '')
        try:                            # 3.3: the skin's season views read these
            tag.setMediaType('season')
            if int(s['season_number']) > 0:      # 4.2.8: season 0 showed as a raw "S0"
                tag.setSeason(int(s['season_number']))
            tag.setTvShowTitle(show.get('name') or '')
        except Exception:
            pass
        xbmcplugin.addDirectoryItem(HANDLE, url(a='episodes', id=tv_id, s=s['season_number']), li, True)
    xbmcplugin.setPluginCategory(HANDLE, show.get('name') or '')     # 4.2.8: the header read "Shows"
    end('seasons')


_GENERIC_EP = re.compile(r'^\s*(?:פרק|Episode|Ep\.?|Серия|Эпизод)\s*\d+\s*$', re.I)


def real_names(tv_id, s, season):
    """11.15: TMDb fills a missing translated episode name with "פרק 4" / "Episode 4", and the list then read
    "Episode 4 · 58 min / פרק 4" (Benny, Dec 18). Those take the English name when TMDb has one, otherwise none.
    {episode number: name}"""
    eps = season.get('episodes', [])
    generic = [e['episode_number'] for e in eps if _GENERIC_EP.match(e.get('name') or '')]
    if not generic:
        return {}
    try:
        en = {e.get('episode_number'): e.get('name') or '' for e in
              tmdb('/tv/%s/season/%s' % (tv_id, s), language='en-US').get('episodes', [])}
    except Exception as ex:
        log('episode names: %s' % ex)
        en = {}
    return {n: ('' if _GENERIC_EP.match(en.get(n) or '') else en.get(n) or '') for n in generic}


def hebrew_plots(tv_id, s, season):
    """episode descriptions TMDb has no Hebrew text for: the English ones, machine-translated once and kept
    (Hebrew interface only). {episode number: text}"""
    if ui_lang() != 'he' or all(e.get('overview') for e in season.get('episodes', [])):
        return {}
    cache = load('plots_he.json', {})
    key = '%s:%s' % (tv_id, s)
    if key in cache:
        return {int(k): v for k, v in cache[key].items()}
    try:
        en = tmdb('/tv/%s/season/%s' % (tv_id, s), language='en-US')
        todo = {e['episode_number']: e['overview'] for e in en.get('episodes', [])
                if e.get('overview') and not next((x for x in season.get('episodes', [])
                                                   if x['episode_number'] == e['episode_number'] and x.get('overview')), None)}
        src = list(todo.values())
        out = dict(zip(todo, translate_he(src))) if todo else {}
    except Exception as ex:
        log('episode plots: %s' % ex)
        return {}
    # 3.3: a text that came back unchanged was not translated (no network / the limit passed): the season is kept
    # only when every text is really Hebrew - before, the English text was stored for good as the "Hebrew" one
    if any(out[k] == t for k, t in todo.items()):
        return out
    cache[key] = {str(k): v for k, v in out.items()}
    if len(cache) > 400:
        cache = dict(list(cache.items())[-300:])
    save('plots_he.json', cache)
    return out


def translate_he(texts):
    """free Google endpoint (the same one the subtitle server falls back to), one request per text"""
    import requests
    # 3.3: the requests run side by side (one after another a season of 20 episodes took 10-15 s to open), each
    # with a short limit; a text that could not be translated in time stays in English
    from concurrent.futures import ThreadPoolExecutor

    def one(t):
        try:
            r = requests.get('https://translate.googleapis.com/translate_a/single', timeout=5,
                             params={'client': 'gtx', 'sl': 'auto', 'tl': 'iw', 'dt': 't', 'q': t})
            return ''.join(p[0] for p in r.json()[0] if p[0]) or t
        except Exception:
            return t
    if not texts:
        return []
    with ThreadPoolExecutor(max_workers=min(8, len(texts))) as pool:
        return list(pool.map(one, texts))


def episodes(tv_id, s):
    # 3.3: the show and the season in one request (TMDb puts the season under the key "season/<n>")
    show = tmdb('/tv/%s' % tv_id, append_to_response='season/%s' % s)
    season = show.get('season/%s' % s)
    if not isinstance(season, dict) or 'episodes' not in season:
        season = tmdb('/tv/%s/season/%s' % (tv_id, s))
    # 11.9.0: a malformed history row (no time, not a dict) no longer breaks the whole season's episode list
    history = {h.get('key'): h for h in load('history.json', []) if isinstance(h, dict)}
    plots = hebrew_plots(tv_id, s, season)
    names = real_names(tv_id, s, season)
    for e in season.get('episodes', []):
        if e.get('episode_number') in names:
            e['name'] = names[e['episode_number']]
    tg_on = providers.telegram_on()
    # 11.8.1: episodes that have not aired yet: a grey label by the dimming setting, "(Airs <day>)", and opening one
    # says so instead of searching (resources/lib/unaired.py, the web's rule)
    from resources.lib import unaired
    eps = season.get('episodes', [])
    td = unaired.today()
    air = unaired.marks([(e.get('episode_number'), e.get('air_date')) for e in eps], td, s, unaired.last_of(show, td))
    from resources.lib.common import ADDON as _A
    dim_on, dim_lvl = _A.getSetting('unaired_dim') != 'false', _A.getSetting('unaired_dim_lvl')
    for e, (off, aday) in zip(eps, air):
        key = 'tv:%s:%s:%s' % (tv_id, s, e['episode_number'])
        seen = history.get(key)
        label = '%dx%02d. %s' % (int(s), e['episode_number'], e.get('name') or '')
        if off:
            label = unaired.label(label, aday, ui_lang(), dim_on, dim_lvl)
        elif seen:
            label = '[COLOR limegreen]●[/COLOR] %s  [COLOR grey](%s %s)[/COLOR]' % (label, T('watched_at'), seen.get('when') or '')
        li = xbmcgui.ListItem(label)
        # the BN Stream skin's episode screen (view 56) dims a row that has not aired and shows when it airs, and
        # ticks an episode the viewer watched (TeleNova's own history, not Kodi's play count)
        if off:
            li.setProperty('bn.air', unaired.note(aday, ui_lang()))
        elif seen:
            li.setProperty('bn.watched', seen.get('when') or '1')
        a = art(e)
        # the focused episode's own picture is the screen background (the show's when it has none)
        a['fanart'] = (IMG + 'w1280' + e['still_path']) if e.get('still_path') else art(show).get('fanart', '')
        a.setdefault('poster', art(show).get('poster', ''))
        li.setArt(a)
        tag = vtag(li)
        tag.setMediaType('episode')
        tag.setTitle(e.get('name') or '')
        tag.setTvShowTitle(show.get('name') or '')
        tag.setSeason(int(s))
        tag.setEpisode(e['episode_number'])
        tag.setPlot(e.get('overview') or plots.get(e['episode_number']) or show.get('overview') or
                    {'he': 'אין עדיין תקציר לפרק הזה', 'ru': 'Описания серии пока нет'}.get(ui_lang(), 'No synopsis yet'))
        tag.setFirstAired(e.get('air_date') or '')
        if e.get('runtime'):
            tag.setDuration(int(e['runtime']) * 60)
        if e.get('vote_average'):
            tag.setRating(float(e['vote_average']), int(e.get('vote_count') or 0), 'tmdb', True)
            li.setProperty('bn.rating_pct', str(int(round(float(e['vote_average']) * 10))))   # v8 rating gem ring
        tag.setUniqueIDs({'tmdb': str(tv_id)}, 'tmdb')
        li.setProperty('IsPlayable', 'false')
        tgctx = [(providers.s('tg_src'), 'PlayMedia(%s)' % providers.telegram_url(
            'episode', tv_id, s, e['episode_number'], show.get('name') or '', mode='play', select=1,
            ert=e.get('runtime') or 0))] if tg_on else []
        if not off:                 # 11.14.1 (owner): not out yet - no search from the context menu either
            li.addContextMenuItems(tgctx + [
                                    (providers.s('hub_search'), 'Container.Update(%s)' % url(a='hub_search', q=show.get('name') or '',
                                                                                             s=s, e=e['episode_number']))])
        target = url(a='play', m='episode', id=tv_id, s=s, e=e['episode_number'], q=show.get('name') or '',
                     alt=show.get('original_name') if show.get('original_name') != show.get('name') else '')
        if off:                     # 11.8.1: no search for an episode that is not out yet (11.14.1: nor its context menu)
            target = url(a='unaired', d=aday)
        xbmcplugin.addDirectoryItem(HANDLE, target, li, False)
    end('episodes', cache=False)


# ------------------------------------------------------------------ 4טז: Asian series
def asia_root():
    from resources.lib import asia
    for c in asia.COUNTRIES:
        folder(asia.label(c[0], ui_lang()), url(a='asia_row', c=c[0]), icon('languages'), plot=T('d_asia_series'))
    end(cache=False, title=T('asia_series'))


def asia_row(code, page='1'):
    """TMDb discover by origin country; the key-less curated list + Cinemeta when TMDb does not answer"""
    from resources.lib import asia
    try:
        tmdb('/discover/tv', page=1, **asia.discover_params(code))
    except Exception as e:
        log('asia: TMDb unavailable (%s) - key-less list' % type(e).__name__)
        return asia_kl(code)
    xbmcplugin.setPluginCategory(HANDLE, asia.label(code, ui_lang()))
    return list_('tv', '/discover/tv', page=page, **asia.discover_params(code))


def _asia_get(u):
    from resources.lib.common import _session
    return _session().get(u, timeout=(4, 12)).json()


def asia_kl(code):
    from resources.lib import asia
    rows = asia.keyless_rows(asia.load_list(), code)
    for it in rows:
        lab = '%s (%s)' % (it['name'], it['year']) if it['year'] else it['name']
        folder(lab, url(a='asia_kl_s', id=it['id'], n=it['name']), plain=it['name'])
    if not rows:
        folder(T('empty'), url(a='noop'))
    end('tvshows', cache=False, title=asia.label(code, ui_lang()))


def asia_kl_seasons(imdb, name):
    from resources.lib import asia
    meta = asia.fetch_meta(imdb, _asia_get)
    for n in asia.meta_seasons(meta):
        li = xbmcgui.ListItem('%s %d' % (T('season'), n))
        if meta.get('poster'):
            li.setArt({'poster': meta['poster'], 'thumb': meta['poster'], 'fanart': meta.get('background') or ''})
        vtag(li).setPlot(meta.get('description') or '')
        xbmcplugin.addDirectoryItem(HANDLE, url(a='asia_kl_e', id=imdb, n=meta.get('name') or name, s=n), li, True)
    if not meta:
        folder(T('empty'), url(a='noop'))
    end('seasons', cache=False, title=meta.get('name') or name)


def asia_kl_episodes(imdb, name, s):
    """episodes with their synopsis; play = the normal source search with the same title-variant rules"""
    from resources.lib import asia
    meta = asia.fetch_meta(imdb, _asia_get)
    name = meta.get('name') or name
    from resources.lib import unaired           # 11.8.1: the not-aired mark, as in episodes()
    rows = asia.meta_episodes(meta, s)
    air = unaired.marks([(ep['e'], ep['aired']) for ep in rows], unaired.today())
    from resources.lib.common import ADDON as _A
    dim_on, dim_lvl = _A.getSetting('unaired_dim') != 'false', _A.getSetting('unaired_dim_lvl')
    for ep, (off, aday) in zip(rows, air):
        text = '%dx%02d. %s' % (ep['s'], ep['e'], ep['name'])
        li = xbmcgui.ListItem(unaired.label(text, aday, ui_lang(), dim_on, dim_lvl) if off else text)
        if ep['thumb'] or meta.get('poster'):
            li.setArt({'thumb': ep['thumb'] or meta.get('poster'), 'poster': meta.get('poster') or '',
                       'fanart': meta.get('background') or ''})
        tag = vtag(li)
        tag.setMediaType('episode')
        tag.setTitle(ep['name'])
        tag.setTvShowTitle(name)
        tag.setSeason(ep['s'])
        tag.setEpisode(ep['e'])
        tag.setPlot(ep['plot'] or meta.get('description') or '')
        tag.setFirstAired(ep['aired'])
        tag.setUniqueIDs({'imdb': imdb}, 'imdb')
        li.setProperty('IsPlayable', 'false')
        xbmcplugin.addDirectoryItem(HANDLE, url(a='unaired', d=aday) if off else url(a='play', m='episode', id='', s=ep['s'], e=ep['e'], q=name), li, False)
    end('episodes', cache=False, title=name)


def kukhnya():
    res = tmdb('/search/tv', query='Кухня', first_air_date_year=2012, language='ru-RU')
    hit = next((r for r in res.get('results', []) if r.get('original_language') == 'ru'), None)
    if not hit:
        xbmcgui.Dialog().notification('TeleNova', T('empty'))
        return end()
    seasons(hit['id'])


# ------------------------------------------------------------------ history / favourites
def history():
    # 11.9.0: a row without its time or name (merged from another device / an older backup) emptied the whole
    # History screen (KeyError = "bad link", no rows and no message); such a row is skipped
    items = [h for h in load('history.json', []) if isinstance(h, dict) and h.get('label')]
    if not items:
        folder(T('empty'), url(a='noop'))
    for h in items[:500]:
        when = h.get('when') or ''
        li = xbmcgui.ListItem('[COLOR grey]%s[/COLOR]  %s%s' % (when, _sleep_mark(h.get('key')), h['label']))
        li.setArt({'thumb': h.get('thumb', ''), 'fanart': h.get('fanart', '')})
        vtag(li).setPlot('%s: %s\n%s' % (T('watched_at'), when, h.get('plot', '')))
        target = h.get('play') or url(a='noop')
        if target.startswith('plugin://plugin.video.pov/'):       # entries saved before 0.1.8
            q = dict(parse_qsl(target.split('?', 1)[1]))
            target = url(a='play', m=q.get('mediatype', 'movie'), id=q.get('tmdb_id', ''), q=h['label'],
                         **({'s': q['season'], 'e': q['episode']} if q.get('season') else {}))
        li.setProperty('IsPlayable', 'false' if target.startswith(BASE) else 'true')
        xbmcplugin.addDirectoryItem(HANDLE, target, li, False)
    if items:
        li = xbmcgui.ListItem('[COLOR red]%s[/COLOR]' % T('clear'))
        xbmcplugin.addDirectoryItem(HANDLE, url(a='history_clear'), li, False)
    end(cache=False, title=T('history'))


FAV_KINDS = [('movie', 'movies'), ('series', 'series'), ('channel', 'channels'), ('radio', 'radio')]


def favs(kind=None):
    # 11.9.0: a malformed row (merged from another device / an older backup) emptied the screen ("bad link"): skipped
    data = [dict(f, label=f.get('label') or str(f['id'])) for f in load('favourites.json', [])
            if isinstance(f, dict) and f.get('kind') and f.get('id') not in (None, '')]
    if not kind:
        for k, label in FAV_KINDS:
            n = sum(1 for f in data if f['kind'] == k)
            folder('%s (%d)' % (T(label), n), url(a='favs', kind=k), icon(label))
        return end(cache=False, title=T('favourites'))
    if not any(f['kind'] == kind for f in data):        # 3.3: an empty list says so
        folder(T('empty'), url(a='noop'))
    for f in [f for f in data if f['kind'] == kind]:
        rm = [(T('rem_fav'), 'RunPlugin(%s)' % url(a='fav_rm', kind=kind, id=f['id']))]
        if kind == 'movie':
            li = xbmcgui.ListItem(f['label'])
            li.setProperty('IsPlayable', 'false')
            li.addContextMenuItems(rm)
            xbmcplugin.addDirectoryItem(HANDLE, url(a='play', m='movie', id=f['id'], q=f['label']), li, False)
        elif kind == 'series':
            folder(f['label'], url(a='seasons', id=f['id']), context=rm)
        elif kind == 'channel':
            li = xbmcgui.ListItem(f['label'])
            li.addContextMenuItems(rm)
            xbmcplugin.addDirectoryItem(HANDLE, url(a='tv_play', id=f['id']), li, False)
        else:
            li = xbmcgui.ListItem(f['label'])
            li.setProperty('IsPlayable', 'true')
            li.addContextMenuItems(rm)
            xbmcplugin.addDirectoryItem(HANDLE, f.get('extra', ''), li, False)
    end(cache=False, title=T(dict(FAV_KINDS).get(kind, 'favourites')))


def fav_add(kind, id, label, extra=''):
    def add(data):              # 7.0.2: under common.update's lock (service / sync may write at the same time)
        if not any(f['kind'] == kind and str(f['id']) == str(id) for f in data):
            data.insert(0, {'kind': kind, 'id': id, 'label': label, 'extra': extra, 'added': now_str()})
        return data
    _cupdate('favourites.json', add, [])
    xbmcgui.Dialog().notification('TeleNova', T('fav_added'), icon('favourites'), 2500)


def fav_rm(kind, id):
    _cupdate('favourites.json',
             lambda data: [f for f in data if not (f['kind'] == kind and str(f['id']) == str(id))], [])
    _gd().remember_removed(kind, id)          # stays removed on the other devices after a Google Drive sync
    refresh()


# ------------------------------------------------------------------ router
def router(p):
    a = p.pop('a', None)
    if not a:
        return root()
    if a == 'mysrc_links':  # 11.0.2: My sources for TeleScope's link list (read by Files.GetDirectory)
        return __import__('resources.lib.mysources', fromlist=['x']).links_dir(HANDLE, p)
    if a == 'bn':           # V10 K1: BN windows by route (bnwin_routes; setting ui_v10 off = the screens of 9.4.9)
        return __import__('resources.lib.bnwin_routes', fromlist=['x']).dispatch(HANDLE, p, globals())
    if a.startswith('noop') and a != 'noop' or (a == 'noop' and p.get('tmdb_id')):
        # 3.3: buttons of the skin that used to open POV ("replace source" in the player, Play / seasons in the
        # information window) arrive as ?a=noop<pov mode>&mediatype=..&tmdb_id=.. - they open the same title here
        mode, tid = a[4:], p.get('tmdb_id', '')
        if not tid.isdigit():           # no TMDb id (an IMDb number, or nothing): nothing to open
            a = 'noop'
        elif mode == 'build_season_list':
            return seasons(tid)
        elif mode == 'build_episode_list':
            return episodes(tid, p.get('season') or '1')
        elif p.get('mediatype') == 'episode' and (p.get('season') or '').isdigit() and (p.get('episode') or '').isdigit():
            show = tmdb('/tv/%s' % tid)
            return play('episode', tid, show.get('name') or p.get('query', ''), s=int(p['season']), e=int(p['episode']),
                        alt=show.get('original_name') if show.get('original_name') != show.get('name') else '')
        else:
            mv = tmdb('/movie/%s' % tid)
            year = (mv.get('release_date') or '')[:4]
            return play('movie', tid, ('%s %s' % (mv.get('title') or p.get('query', ''), year)).strip(),
                        alt=mv.get('original_title') if mv.get('original_title') != mv.get('title') else '')
    simple = {
        'media_root': lambda: media_root(p['m']),
        'genres': lambda: genres(p['m']),
        'w_search': lambda: w_search(p['m']),
        'topic_root': lambda: _topics().root(HANDLE, url, p['s'], folder, end),
        'topic_cats': lambda: _topics().categories(HANDLE, url, p['s']),
        'topic_cat': lambda: _topics().show_category(HANDLE, p['s'], p['c']),
        'topic_top': lambda: _topics().show_top(HANDLE, p['s']),
        'topic_search': lambda: _topics().show_search(HANDLE, p['s'], p.get('q', '')),
        'w_topic_search': lambda: w_search(p['s'], action='topic_search'),
        'hub_k': lambda: _topics().hub(HANDLE, url),
        'hub_k_search': lambda: _topics().show_hub_search(HANDLE, p.get('q', '')),
        'w_hub_k_search': lambda: w_search('hub', action='hub_k_search'),
        'hub_k_news': lambda: _topics().show_latest_news(HANDLE),
        'help': lambda: _help().root(HANDLE, url, folder, end),
        'help_cats': lambda: _help().cats(HANDLE, url),
        'help_guide': lambda: _help().guide(HANDLE, url, folder, end),
        'help_trouble': lambda: _help().trouble(HANDLE, url, folder, end),
        'help_search': lambda: _help().do_search(HANDLE, url, folder, end, p.get('q', '')),
        'w_help_search': lambda: w_search('help', action='help_search'),
        'help_show': lambda: _help().show(p['kind'], p['id']),
        'help_about': lambda: _help().about(),
        'help_lang': lambda: _help().toggle(),
        'profile_pick': lambda: (__import__('resources.lib.profiles', fromlist=['x']).wizard(force=True), refresh()),
        'live': lambda: __import__('resources.lib.livefail', fromlist=['x']).live(HANDLE, p.get('ch', ''), p.get('alt', '')),
        'lb_epg': lambda: __import__('resources.lib.livebar', fromlist=['x']).epg(HANDLE),
        'lb_channels': lambda: __import__('resources.lib.livebar', fromlist=['x']).channels(HANDLE),
        'lb_play': lambda: __import__('resources.lib.livebar', fromlist=['x']).play(p['id']),
        'speedtest': lambda: __import__('resources.lib.speedtest', fromlist=['x']).run_dialog(),
        'tvradio': tvradio,
        'langs': lambda: langs(p['m']),
        'years': lambda: years(p['m']),
        'search': lambda: search(p['m'], p.get('q', ''), p.get('x', ''), p.get('c', '')),
        'seasons': lambda: seasons(p['id']),
        'episodes': lambda: episodes(p['id'], p['s']),
        'kukhnya': kukhnya,
        'asia': asia_root,
        'asia_row': lambda: asia_row(p['c'], p.get('page', '1')),
        'asia_kl_s': lambda: asia_kl_seasons(p['id'], p.get('n', '')),
        'asia_kl_e': lambda: asia_kl_episodes(p['id'], p.get('n', ''), p['s']),
        'history': history,
        # 11.15: Continue watching (web #/continue: marks.js) - the marked videos, their History and stops
        'continue': lambda: __import__('resources.lib.markkodi', fromlist=['x']).route(HANDLE, p),
        'continue_do': lambda: __import__('resources.lib.markkodi', fromlist=['x']).action(p),
        'asleep': lambda: _sleepk().folder_rows(HANDLE, url),                                  # V9.0 4יד
        'sleep_stats': lambda: _sleepk().stats(),
        'sleep_pair': lambda: _sleepk().pair(),
        'sleep_do': lambda: _sleepk().do(p.get('id', ''), p.get('do', '')),
        'sleep_wipe': lambda: _sleepk().wipe(),
        'sleep_settings': lambda: xbmc.executebuiltin('Addon.OpenSettings(plugin.video.nova)'),
        'history_clear': lambda: (_cupdate('history.json', lambda d: [], []), _users().mark(_users()._root(), 'history_cleared'), refresh()),
        'users': lambda: (category(_users().s('title')), _users().menu(HANDLE, url)),                      # 4.1.0
        'pair_send': lambda: __import__('resources.lib.pairui', fromlist=['x']).send(),        # 4.2
        'pair_receive': lambda: __import__('resources.lib.pairui', fromlist=['x']).receive(),
        'user_do': lambda: _users().action(p['id']),
        'favs': lambda: favs(p.get('kind')),
        'fav_add': lambda: fav_add(**p),
        'fav_rm': lambda: fav_rm(**p),
        'accounts': lambda: (category(T('accounts')), __import__('resources.lib.services', fromlist=['x']).screen(HANDLE, url)),   # 4.0.4
        'svc': lambda: __import__('resources.lib.services', fromlist=['x']).action(p['do']),
        'acc': lambda: accounts.action(p['do']),
        'web_pair': lambda: __import__('resources.lib.webpair', fromlist=['x']).show(),           # 4.2.9
        'sync_screen': lambda: __import__('resources.lib.sync_ui', fromlist=['x']).screen(),      # 6.5.1
        'tv_root': lambda: iptv.menu(HANDLE, url, folder, end_as(T('tv'))),
        'tv_do': lambda: iptv.action(p['do']),
        'tv_il': lambda: _ws().il_lineup(HANDLE, url, iptv.pvr_channels()),                       # 6.7.0
        'tv_catchup': lambda: _ws().catchup(HANDLE, url),
        'w_where': lambda: _ws().where(HANDLE, url, p.get('kind', 'movie'), p['id'], p.get('title', '')),
        'w_open': lambda: _ws().open_app(p['g'], p['k'], p.get('t', '')),
        'watchlist': lambda: _ws().watchlist(HANDLE, url),
        'wl_add': lambda: _ws().wl_change(True, p.get('kind', 'movie'), p['id'], p.get('title', '')),
        'wl_rm': lambda: _ws().wl_change(False, p.get('kind', 'movie'), p['id']),
        'trailer': lambda: __import__('resources.lib.trailer', fromlist=['play']).play(p.get('kind', 'movie'), p.get('id', ''), p.get('title', ''), p.get('y', '')),
        'tv_list': lambda: iptv.channel_list(HANDLE, p.get('group'), p.get('gname'), p.get('w') == '1'),
        'tv_play': lambda: iptv.play_channel(p['id']),
        'tv_countries': lambda: iptv.countries_list(HANDLE, url),
        'tv_country': lambda: iptv.country_channels(HANDLE, p['cc']),
        'radio_root': lambda: radio.menu(HANDLE, url, folder, end_as(T('radio'))),
        'radio_tags': lambda: radio.tags(HANDLE, url, folder, end),
        'radio_list': lambda: radio.listing(HANDLE, url, end, **p),
        'noop': lambda: HANDLE >= 0 and xbmcplugin.endOfDirectory(HANDLE, succeeded=True, cacheToDisc=False),
        # 11.8.1: an episode that has not aired yet was opened: say so (with its day) instead of searching (11.14.1: k=movie, a film)
        'unaired': lambda: xbmcgui.Dialog().notification('BN Stream', __import__('resources.lib.unaired', fromlist=['x']).toast(p.get('d', ''), ui_lang(), p.get('k') or 'episode'),
                                                         xbmcgui.NOTIFICATION_INFO, 4000),
        'libs': lambda: (category(providers.s('library')), providers.library(HANDLE, url)),
        'lib_cat': lambda: providers.library_cat(HANDLE, url, p['cat']),
        'lib_open': lambda: providers.open_provider(HANDLE, p['id'], p.get('q', '')),
        'sources': lambda: providers.sources_screen(HANDLE, url),
        'prov_toggle': lambda: (providers.toggle(p['id']), refresh()),
        'prov_all_on': lambda: (providers.set_all(True), refresh()),
        'prov_all_off': lambda: (providers.set_all(False), refresh()),
        'prov_install_all': lambda: (providers.install_all(), refresh()),
        'ais': lambda: _ais().route(HANDLE, p, media_item),                     # 7.0.3 A
        'mysrc': lambda: _mysrc().route('mysrc', p),                              # 7.0.3 M
        'mysrc_add': lambda: _mysrc().route('mysrc_add', p),
        'mysrc_del': lambda: _mysrc().route('mysrc_del', p),
        'mysrc_check': lambda: _mysrc().route('mysrc_check', p),
        'mysrc_login': lambda: _mysrc().route('mysrc_login', p),
        'mysrc_menu': lambda: _mysrc().route('mysrc_menu', p),                    # 9.5: one source: details + actions
        'mysrc_move': lambda: _mysrc().route('mysrc_move', p),
        'mysrc_toggle': lambda: _mysrc().route('mysrc_toggle', p),
        'mysrc_open': lambda: _mysrc().route('mysrc_open', p),                    # 9.4.8: browse one source
        'hub_search': lambda: hub_search(p.get('q', ''), p.get('s'), p.get('e'), p.get('x', ''), p.get('c', '')),
        'ac': lambda: _sh().suggest(HANDLE, p.get('q', '')),             # 4.0.7: the keyboard's suggestion panel
        'ac_pick': lambda: _sh().pick(p.get('q', '')),
        'search_hist': lambda: _sh().menu(HANDLE, url),
        'sh_clear': lambda: _sh().clear(),
        'sh_add': lambda: _sh().record(p.get('q', '')),
        'sh_remove': lambda: _sh().forget(p.get('q', '')),
        'status': lambda: (category(status.s('title')), status.listing(HANDLE)),
        'sysreport': lambda: (category(sysupdate.s('title')), sysupdate.listing(HANDLE, url)),
        'sysupdate': system_update,
        'sysfix': lambda: (sysupdate.do_fix(p['id']), refresh()),
        'sysrollback': lambda: sysupdate.rollback(),
        'ai_subs_now': ai_subs_now,
        'ai_panel': ai_panel,
        'subs_menu': subs_menu,
        'live_subs': lambda: __import__('resources.lib.livesubs', fromlist=['x']).menu(),
        'live_subs_start': lambda: __import__('resources.lib.livesubs', fromlist=['x']).start(p.get('mode', 'auto')),
        'live_subs_off': lambda: __import__('resources.lib.livesubs', fromlist=['x']).off(),
        'sync_menu': lambda: _pm().sync(),
        'settings_menu': lambda: _pm().settings(),
        'kodi_settings': lambda: (category(T('kodi_settings')), __import__('resources.lib.kodisettings', fromlist=['x']).menu(HANDLE, url)),
        'kodi_go': lambda: __import__('resources.lib.kodisettings', fromlist=['x']).go(p.get('k', '')),
        'audio_menu': lambda: _pm().audio(),
        'screenshot': lambda: _pm().screenshot(),     # V10 K5
        'subs_pick': lambda: _pm().picker(),
        'next_episode': lambda: _pm().next_episode(),
        'yt_channel': lambda: providers.yt_channel(HANDLE, url, p['id'], p.get('token', '')),
        'yt_search': lambda: providers.yt_search(HANDLE, p['q']),
        'dm_search': lambda: providers.dm_search(HANDLE, p.get('q', '')),            # 6.7.5
        'grp': lambda: providers.grp(p),                                             # 6.7.6: "show N more from <source>"
        'why': lambda: providers.why(p.get('r', '')),                                # 6.7.5: a row that cannot play here says why
        'ia_search': lambda: providers.ia_search(HANDLE, p.get('q', '')),
        'ia_item': lambda: providers.ia_item(HANDLE, p['id']),
        'ia_play': lambda: providers.ia_play(HANDLE, p['u'], p.get('t', ''), p.get('id', '')),
        'play': lambda: play(**p),
        'lib_install': lambda: libraries.install(p['id']),
        'bk_menu': bk_menu,
        'sys_menu': sys_menu,
        'src_menu': lambda: src_menu(p.get('cat', '')),
        'src_iptv': lambda: __import__('resources.lib.iptv', fromlist=['x']).edit_sources(),
        'gd_menu': lambda: (category('Google Drive'), _gd().menu(HANDLE, url)),
        'gd': lambda: _gd().action(p['do']),
        'gd_browse': lambda: _gd().browse(HANDLE, url, p.get('id', '')),
        'gd_play': lambda: _gd().play(HANDLE, p['id'], p.get('name', '')),
        'bk_do': lambda: backup.backup(),
        'bk_restore': lambda: _owner_gate() and backup.restore(),
        'xfer': lambda: __import__('resources.lib.transfer', fromlist=['x']).entry(p.get('m') or 'menu'),   # 7.0.1
        'bk_auto': lambda: backup.auto_backup(every_days=0),
        'clip_paste': lambda: __import__('resources.lib.clipui', fromlist=['x']).paste_now(),
        'clip_menu': lambda: __import__('resources.lib.clipui', fromlist=['x']).history_menu(),
        'clip_copy': lambda: __import__('resources.lib.clipui', fromlist=['x']).copy_now(),
        'help_topic': lambda: help_topic(p.get('t', 'home')),                       # v8: '?' in every BN menu / dialog
        'skip_now': lambda: skip_now(),                                              # 4יג: Skip intro / Next episode
        'theme_pick': lambda: theme_pick(),                                          # v8 (4יא): colour themes
        'shell_pick': lambda: shell_pick(),                                          # 18/12: the BN shells
        # V9.4: open catalogue + System data
        'cat_root': lambda: _catm().root(HANDLE, url, folder, end),
        'cat_facet': lambda: _catm().facet(HANDLE, url, folder, end, p.get('k', 'genre')),
        'cat_list': lambda: _catm().listing(HANDLE, url, end, p.get('f', '{}'), p.get('start', 0)),
        'cat_search': lambda: _catm().search(HANDLE, url, end, p.get('q', '')),
        'cat_item': lambda: _catm().item(p.get('r', 0)),
        'stats': lambda: (_sst().cats(HANDLE, url, folder, end, ui_lang(), p['k'], p.get('c')) if p.get('k')
                          else _sst().menu(HANDLE, url, folder, end, ui_lang())),
        'stats_credits': lambda: _sst().credits(ui_lang()),
    }
    if a == 'list':
        m, path = p.pop('m'), p.pop('path')
        return list_(m, path, **p)
    if a in ACTIONS:
        # actions are not folders: close the directory request first, refresh afterwards
        if HANDLE >= 0:
            xbmcplugin.endOfDirectory(HANDLE, succeeded=False, updateListing=False, cacheToDisc=False)
        simple[a]()
        return
    simple[a]()


ACTIONS = {'xfer', 'trailer', 'w_open', 'wl_add', 'wl_rm', 'src_iptv', 'fav_add', 'fav_rm', 'history_clear', 'acc', 'svc', 'ac_pick', 'sh_clear', 'sh_remove', 'sh_add', 'user_do', 'tv_do', 'tv_play', 'lib_install', 'bk_do', 'bk_restore', 'bk_auto', 'gd', 'gd_play',
           'play', 'prov_toggle', 'prov_all_on', 'prov_all_off', 'prov_install_all', 'sysupdate', 'sysfix', 'sysrollback', 'help_show', 'help_about', 'help_lang', 'speedtest', 'profile_pick', 'lb_play', 'ai_subs_now', 'ai_panel', 'subs_menu', 'live_subs', 'live_subs_start', 'live_subs_off', 'sync_menu', 'pair_send', 'pair_receive', 'web_pair', 'sync_screen',
           'settings_menu', 'screenshot', 'audio_menu', 'subs_pick', 'next_episode', 'kodi_go', 'clip_paste', 'clip_menu', 'clip_copy',
           'help_topic', 'skip_now', 'theme_pick', 'shell_pick', 'cat_item', 'stats_credits', 'continue_do'}


def help_topic(topic):
    """v8: the '?' entry of a BN menu / dialog - the help text of that topic (web/data/help/<lang>.json when present)"""
    from resources.lib import bnhelp
    from resources.lib.common import ADDON_PATH
    bnhelp.show(topic or 'home', ADDON_PATH, ui_lang())


def skip_now():
    """4יג: the Skip intro / recap / credits / Next episode button (BN.SkipKind / BN.SkipTo set by the service)"""
    win = xbmcgui.Window(10000)
    kind, to = win.getProperty('BN.SkipKind'), win.getProperty('BN.SkipTo')
    win.setProperty('BN.SkipDone', to or '1')           # the service does not learn this seek as a manual skip
    win.clearProperty('BN.SkipKind')
    if kind == 'next':
        return _pm().next_episode()
    if to == 'chapter':                                 # the segment is a chapter of the file: to its end
        return xbmc.executebuiltin('Action(ChapterOrBigStepForward)')
    try:
        xbmc.Player().seekTime(float(to))
    except (RuntimeError, ValueError, TypeError):
        pass


def theme_pick():
    """v8 (4יא): the colour themes of BN (the same ids as the web theme picker); the choice syncs (setting 'theme')"""
    from resources.lib import bnthemes
    from resources.lib.common import ADDON
    lang = ui_lang()
    cur = bnthemes.norm(ADDON.getSetting('theme'))
    ids = bnthemes.ids()
    rows = []
    for i in ids:
        it = xbmcgui.ListItem(bnthemes.label(i, lang), '* ' if i == cur else '')
        rows.append(it)
    help_row = {'he': '? עזרה - ערכות נושא', 'ru': '? Справка - темы'}.get(lang, '? Help - themes')
    rows.append(xbmcgui.ListItem(help_row))
    k = xbmcgui.Dialog().select({'he': 'ערכת נושא', 'ru': 'Тема'}.get(lang, 'Theme'), rows,
                                preselect=ids.index(cur), useDetails=False)
    if k == len(ids):
        return help_topic('themes')
    if k < 0:
        return
    ADDON.setSetting('theme', ids[k])
    bnthemes.apply(ids[k], xbmc.executebuiltin, xbmc.executeJSONRPC,
                   reduce_motion=ADDON.getSetting('reduce_motion') == 'true')


def shell_pick():
    """18/12: the BN shells (bnwin_core.SHELLS): look and layout of the BN Stream home. The open home window sees the
    new choice the next time it comes to the front and opens again in it (bnwin_home.Home.onInit)"""
    from resources.lib import bnwin_core as bcore
    from resources.lib.common import ADDON
    lang = ui_lang()
    col = {'he': 0, 'en': 1, 'ru': 2}.get(lang, 1)
    cur = bcore.shell_id(ADDON.getSetting('bn_shell'))
    rows = []
    for sid in bcore.SHELLS:
        mark = u'\u2713 ' if sid == cur else u''
        rows.append(xbmcgui.ListItem(mark + bcore.SHELL_NAMES[sid][col], bcore.SHELL_NOTES[sid][col]))
    k = xbmcgui.Dialog().select({'he': u'מעטפת BN Stream', 'ru': u'Оболочка BN Stream'}.get(lang, 'BN Stream shell'), rows,
                                preselect=bcore.SHELLS.index(cur), useDetails=True)
    if k < 0 or bcore.SHELLS[k] == cur:
        return
    ADDON.setSetting('bn_shell', str(k))
    xbmcgui.Dialog().notification('BN Stream', {'he': u'המעטפת תתחלף כשתחזור למסך הבית',
                                               'ru': u'Оболочка сменится при возврате на главный экран'}.get(
        lang, 'The shell changes when you go back to the home screen'), xbmcgui.NOTIFICATION_INFO, 4000)


def system_update():
    rep = sysupdate.run()
    xbmcgui.Dialog().notification('BN Stream', sysupdate.summary(rep), xbmcgui.NOTIFICATION_INFO, 6000)
    if xbmc.getCondVisibility('Window.IsActive(videos)'):
        xbmc.executebuiltin('Container.Update(%s)' % url(a='sysreport'))
    else:                   # started from the home-screen button: open the report (with the Auto-Fix rows)
        xbmc.executebuiltin('ActivateWindow(Videos,%s,return)' % url(a='sysreport'))


AI_LANGS = ('he', 'en', 'ru', 'ar', 'fr', 'es', 'de', 'it', 'pt', 'tr', 'uk', 'pl', 'nl', 'ja', 'ko', 'zh', 'hi')


def ai_panel():
    """V7.0: the AI button of the player (OSD): the AI panel directly - on/off, target language, state, recoveries"""
    import json as _json
    from resources.lib import airules
    from resources.lib.common import ADDON
    win = xbmcgui.Window(10000)
    try:
        st = _json.loads(win.getProperty('NovaTV.AIEngine') or '{}')
    except ValueError:
        st = {}
    on = ADDON.getSetting('ai_mode') != 'off'
    dst = ADDON.getSetting('ai_dst_lang') or 'he'
    src = st.get('src') or 'auto'
    rows = [T('ai_on') if on else T('ai_off'),
            '%s: %s -> %s' % (T('ai_lang'), airules.lang_name(src) if src != 'auto' else 'Auto', airules.lang_name(dst)),
            '%s%% · %s · %s' % (st.get('pct', 0), st.get('phase', '-'), st.get('model', '-')),
            T('ai_now')]
    rows += [T('ai_recover') % ('%s - %s' % (r.get('what', ''), r.get('action', ''))) for r in (st.get('log') or [])[-4:]]
    i = xbmcgui.Dialog().select('AI', rows)
    if i == 0:
        ADDON.setSetting('ai_mode', 'off' if on else 'auto')
        xbmc.executebuiltin('NotifyAll(plugin.video.nova,ai_toggle)')
    elif i == 1:
        names = [airules.lang_name(c) for c in AI_LANGS]
        j = xbmcgui.Dialog().select(T('ai_lang'), names, preselect=AI_LANGS.index(dst) if dst in AI_LANGS else 0)
        if j >= 0 and AI_LANGS[j] != dst:
            ADDON.setSetting('ai_dst_lang', AI_LANGS[j])
            xbmc.executebuiltin('NotifyAll(plugin.video.nova,ai_lang)')     # restarts at the current position
    elif i == 3:
        ai_subs_now()


def ai_subs_now():
    """AI Subtitle Generation button (player / subtitle window): the service does the work"""
    if not xbmc.getCondVisibility('Player.HasVideo'):
        return xbmcgui.Dialog().notification('TeleNova', T('ai_noplay'), xbmcgui.NOTIFICATION_WARNING, 4000)
    xbmc.executebuiltin('Dialog.Close(subtitlesearch)')
    xbmc.executebuiltin('NotifyAll(plugin.video.nova,ai_now)')


def _pm():
    from resources.lib import player_menus
    return player_menus


def subs_menu():
    """the Subtitles menu (player button): generation actions, picker, appearance; on live TV (or its live-subtitle
    stream) the live-subtitle choice instead"""
    from resources.lib import livesubs
    if xbmc.getCondVisibility('PVR.IsPlayingTV') or livesubs.state().get('sid'):
        return livesubs.menu()
    _pm().subtitles()


def refresh():
    # never refresh while Kodi is still building a listing (crashes Kodi 21)
    mon = monitor()
    for _ in range(40):
        if not xbmc.getCondVisibility('Container.IsUpdating'):
            break
        mon.waitForAbort(0.1)
    xbmc.executebuiltin('Container.Refresh')


if __name__ == '__main__':
    try:
        router(dict(parse_qsl(sys.argv[2][1:])))
    except (KeyError, TypeError, ValueError, IndexError):
        # 3.3: a link without one of its parameters (an old skin button, a widget saved by another version): logged,
        # no "Error: 'm'" message on the screen, the directory is closed as failed
        # 4.2.7: also a broken number (page=abc, season=x -> ValueError) or a short list (IndexError)
        import traceback
        xbmc.log('[NovaTV] bad link %s: %s' % (sys.argv[2][:200], traceback.format_exc()), xbmc.LOGWARNING)
        if HANDLE >= 0:
            try:
                xbmcplugin.endOfDirectory(HANDLE, succeeded=False, cacheToDisc=False)
            except Exception:
                pass
    except Exception as e:
        import re
        import traceback
        xbmc.log('[NovaTV] ' + traceback.format_exc(), xbmc.LOGERROR)
        # 3.3: the message on the screen never carries an address or a key (requests errors hold the whole URL)
        msg = re.sub(r'https?://\S+', '', str(e))
        msg = re.sub(r'(api_key|key|token)=[^&\s]+', '', msg).strip()
        from resources.lib.netfix import is_net_error
        if is_net_error(e):
            # 4.2.4: no internet / the movie database unreachable: one short line, shown at most once a minute
            # (a car box showed a stack of long ConnectionError texts, one per widget)
            win = xbmcgui.Window(10000)
            import time
            if time.time() - float(win.getProperty('bn.neterr') or 0) > 60:
                win.setProperty('bn.neterr', str(time.time()))
                xbmcgui.Dialog().notification('TeleNova', {'he': u'אין חיבור למאגר הסרטים – בודק את הרשת',
                                                           'ru': u'Нет связи с базой фильмов – проверьте сеть'}.get(
                    ui_lang(), 'No connection to the movie database - check the network'), xbmcgui.NOTIFICATION_WARNING, 4000)
        else:
            xbmcgui.Dialog().notification('TeleNova', ('%s: %s %s' % (T('error'), type(e).__name__, msg[:120])).strip(),
                                          xbmcgui.NOTIFICATION_ERROR)
        try:
            xbmcplugin.endOfDirectory(HANDLE, False)
        except Exception:
            pass
    finally:
        # Kodi crashes (access violation in python3.8.dll) when a plugin script ends while its worker threads
        # (TMDb details, parallel source search) still run: let them finish first - the listing is already shown
        # V10: one limit for all of them together; Kodi gives a script 5 s once it is closing
        import threading
        import time
        from resources.lib.common import monitor as _mon
        end = time.time() + 45
        for th in threading.enumerate():
            while th is not threading.current_thread() and th.is_alive() and time.time() < end:
                th.join(0.25)
                if _mon().abortRequested():
                    end = min(end, time.time() + 4)
