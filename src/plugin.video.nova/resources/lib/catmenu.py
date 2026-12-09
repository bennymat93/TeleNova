# -*- coding: utf-8 -*-
"""V9.4 Kodi "Open catalogue" menus over catindex (browse by type / genre / country / language / decade / year,
50 rows a page with "Next", search). A title with a TMDB id opens TeleNova's existing TMDB path; otherwise the
keyless details (Wikipedia / TVmaze) and the normal search."""
import json

import xbmcgui
import xbmcplugin

from . import catindex, catnames
from .common import ui_lang
from .kodi19 import vtag

L = {
    'title': (u'קטלוג פתוח', 'Open catalogue', u'Открытый каталог'),
    'types': (u'לפי סוג', 'By type', u'По типу'),
    'genre': (u"לפי ז'אנר", 'By genre', u'По жанру'),
    'country': (u'לפי מדינה', 'By country', u'По стране'),
    'lang': (u'לפי שפה', 'By language', u'По языку'),
    'decade': (u'לפי עשור', 'By decade', u'По десятилетию'),
    'year': (u'לפי שנה', 'By year', u'По году'),
    'search': (u'חיפוש בקטלוג', 'Search the catalogue', u'Поиск по каталогу'),
    'movie': (u'סרטים', 'Movies', u'Фильмы'), 'series': (u'סדרות', 'Series', u'Сериалы'),
    'anime': (u'אנימה', 'Anime', u'Аниме'), 'pd': (u'קלאסיקות חופשיות', 'Free classics', u'Свободная классика'),
    'next': (u'הבא', 'Next', u'Далее'),
    'asof': (u'נכון ל-%s', 'As of %s', u'На %s'),
    'off': (u'הקטלוג הפתוח לא זמין כרגע (אין רשת או שהאתר עוד לא פורסם)',
            'The open catalogue is not available now (no network, or the site is not published yet)',
            u'Открытый каталог сейчас недоступен (нет сети или сайт ещё не опубликован)'),
    'master_off': (u'המאגר הגלובלי כבוי. אפשר להפעיל אותו בהגדרות: "מאגר תוכן גלובלי".',
                   'The global catalogue is off. Turn it on in settings: "Global catalogue".',
                   u'Глобальный каталог выключен. Включите его в настройках: «Глобальный каталог».'),
    'help': (u'? עזרה: הקטלוג ונתוני המערכת', '? Help: the catalogue and System data', u'? Справка: каталог и данные системы'),
    'about': (u'מאגר מטא-דאטה פתוח: Wikidata (CC0), TVmaze (CC BY-SA), anime-offline-database (ODbL), Internet Archive.',
              'Open metadata index: Wikidata (CC0), TVmaze (CC BY-SA), anime-offline-database (ODbL), Internet Archive.',
              u'Открытый индекс метаданных: Wikidata (CC0), TVmaze (CC BY-SA), anime-offline-database (ODbL), Internet Archive.'),
}


def s(k):
    return L[k][{'he': 0, 'en': 1, 'ru': 2}.get(ui_lang(), 1)]


def _fmt(n):
    return '{:,}'.format(int(n))


def _idx():
    return catindex.kodi_index()


def _n(n, idx):
    """' (n)' from the manifest only while every part is on (the numbers cover all parts); else nothing"""
    return ' (%s)' % _fmt(n) if idx.all_on() else ''


def root(handle, url, folder, end):
    if not catindex.kodi_parts():
        xbmcgui.Dialog().notification('TeleNova', s('master_off'), xbmcgui.NOTIFICATION_INFO, 5000)
        return end(cache=False, title=s('title'))
    try:
        idx = _idx()
        man = idx.manifest()
    except Exception:
        xbmcgui.Dialog().notification('TeleNova', s('off'), xbmcgui.NOTIFICATION_WARNING, 5000)
        return end(cache=False, title=s('title'))
    o = (man.get('counts') or {}).get('open') or {}
    plot = s('about') + '\n' + s('asof') % man.get('build', '')[:16].replace('T', ' ')
    folder(s('search'), url(a='cat_search'), 'DefaultAddonsSearch.png', plot=plot)
    for t, k in (('movie', 'm'), ('series', 's'), ('anime', 'a'), ('pd', 'p')):
        folder('%s%s' % (s(t), _n(o.get(k, 0), idx)), url(a='cat_list', f=json.dumps({'type': t})),
               'DefaultMovies.png' if t in ('movie', 'pd') else 'DefaultTVShows.png', plot=plot)
    for fk in ('genre', 'country', 'lang', 'decade', 'year'):
        folder(s(fk), url(a='cat_facet', k=fk), 'DefaultGenre.png', plot=plot)
    folder(s('help'), url(a='help_topic', t='catalog'), 'DefaultAddonHelper.png', plot=s('about'))
    end(cache=False, title=s('title'))


def facet(handle, url, folder, end, k):
    idx = _idx()
    man = idx.manifest()
    c = man.get('counts') or {}
    tbl = c.get({'genre': 'byGenre', 'country': 'byCountry', 'lang': 'byLang', 'decade': 'byDecade', 'year': 'byYear'}[k]) or {}
    vals = list(tbl.items())
    if k in ('decade', 'year'):
        vals.sort(key=lambda kv: -int(kv[0]) if str(kv[0]).isdigit() else 0)
    else:
        vals.sort(key=lambda kv: -kv[1])
    lang = ui_lang()
    for v, n in vals:
        folder('%s%s' % (catnames.label(k, v, lang), _n(n, idx)),   # V9.4.1: names, not codes
               url(a='cat_list', f=json.dumps({k: v})), 'DefaultFolder.png')
    end(cache=False, title=s(k))


def _row(handle, url, rec):
    img = catindex.image(rec)
    label = rec['name'] or rec['key']
    if rec['year']:
        label += ' (%d)' % rec['year']
    li = xbmcgui.ListItem(label)
    if img:
        li.setArt({'poster': img, 'thumb': img, 'icon': img})
    tag = vtag(li)
    if rec['year']:
        tag.setYear(rec['year'])
    ids = rec['ids']
    series = rec['type'] in (2, 3)
    tag.setMediaType('tvshow' if series else 'movie')
    if ids[1] and series:
        target, isdir = url(a='seasons', id=ids[1]), True
    elif ids[1]:
        target, isdir = url(a='play', m='movie', id=ids[1], q=rec['name']), False
    else:
        target, isdir = url(a='cat_item', r=rec['r']), False
    xbmcplugin.addDirectoryItem(handle, target, li, isdir)


def listing(handle, url, end, f, start=0):
    flt = json.loads(f or '{}')
    idx = _idx()
    rows, nxt = idx.page(flt, int(start or 0), catindex.PAGE, ui_lang())
    for rec in rows:
        _row(handle, url, rec)
    if nxt is not None:
        li = xbmcgui.ListItem(u'[COLOR gold]%s »[/COLOR]' % s('next'))
        li.setArt({'icon': 'DefaultFolderBack.png'})
        xbmcplugin.addDirectoryItem(handle, url(a='cat_list', f=f, start=nxt), li, True)
    xbmcplugin.setContent(handle, 'movies')
    end(cache=False, title=s('title'))


def search(handle, url, end, q=''):
    if not q:
        q = xbmcgui.Dialog().input(s('search'))
    if not q:
        return end(cache=False, title=s('search'))
    for rec in _idx().search(q, ui_lang()):
        _row(handle, url, rec)
    xbmcplugin.setContent(handle, 'movies')
    end(cache=False, title=s('search'))


def item(r):
    """a title with no TMDB id: keyless plot, then TeleNova's normal search for its name"""
    idx = _idx()
    ps = idx.manifest()['partSize']
    rec = idx.part(int(r) // ps, ui_lang())[int(r) % ps]
    d = catindex.details(rec, ui_lang())
    txt = (d['plot'] or '-') + ('\n\n[I]%s[/I]' % d['credit'] if d['credit'] else '')
    xbmcgui.Dialog().textviewer(rec['name'], txt)
    import xbmc
    from urllib.parse import urlencode
    xbmc.executebuiltin('Container.Update(plugin://plugin.video.nova/?%s)' % urlencode({'a': 'hub_search', 'q': rec['name']}))
