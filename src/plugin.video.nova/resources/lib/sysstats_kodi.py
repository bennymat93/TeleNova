# -*- coding: utf-8 -*-
"""V9.4 Kodi "System data": exact counts, each opening a folder grouped by category (twin of web sysstats.js).
Catalogue rows are snapshot numbers from the open-catalogue manifest ("as of <build>"); the rest is counted
live on this Kodi when the menu opens. A number that cannot be read shows "—" with the reason, never a guess.
The collectors are plain functions over their inputs so the unit test runs without Kodi."""
import re

TN_ADDONS = ('plugin.video.nova', 'plugin.video.telescope', 'plugin.program.novawizard', 'repository.telenova',
             'resource.uisounds.nova')

L = {
    'title': (u'נתוני המערכת', 'System data', u'Данные системы'),
    'cat': (u'קטלוג', 'Catalogue', u'Каталог'), 'live': (u'בקודי הזה', 'On this Kodi', u'На этом Kodi'),
    'tmdb_movie': (u'סרטים ב-TMDB', 'TMDB movies', u'Фильмы в TMDB'),
    'tmdb_tv': (u'סדרות ב-TMDB', 'TMDB series', u'Сериалы в TMDB'),
    'tmdb_person': (u'אנשים ב-TMDB', 'TMDB people', u'Люди в TMDB'),
    'tmdb_collection': (u'אוספים ב-TMDB', 'TMDB collections', u'Коллекции в TMDB'),
    'open_m': (u'סרטים באינדקס הפתוח', 'Open-index movies', u'Фильмы в открытом индексе'),
    'open_s': (u'סדרות באינדקס הפתוח', 'Open-index series', u'Сериалы в открытом индексе'),
    'open_a': (u'אנימה', 'Anime', u'Аниме'),
    'open_p': (u'קלאסיקות חופשיות', 'Free classics', u'Свободная классика'),
    'with_he': (u'עם שם בעברית', 'With a Hebrew name', u'С названием на иврите'),
    'with_ru': (u'עם שם ברוסית', 'With a Russian name', u'С названием на русском'),
    'with_img': (u'עם פוסטר', 'With a poster', u'С постером'),
    'episodes': (u'פרקים (TVmaze)', 'Episodes (TVmaze)', u'Эпизоды (TVmaze)'),
    'channels': (u'ערוצים חיים', 'Live channels', u'Прямые каналы'),
    'radio': (u'תחנות רדיו שלי', 'My radio stations', u'Мои радиостанции'),
    'mysrc': (u'מקורות שלי', 'My sources', u'Мои источники'),
    'providers': (u'ספקי חיפוש', 'Search providers', u'Поставщики поиска'),
    'tn_addons': (u'תוספי BN Stream', 'BN Stream add-ons', u'Дополнения BN Stream'),
    'ext_addons': (u'תוספים מותקנים', 'Installed add-ons', u'Установленные дополнения'),
    'partial': (u'חלקי %d%%', 'partial %d%%', u'частично %d%%'),
    'asof': (u'נכון ל-%s', 'as of %s', u'на %s'),
    'na': (u'לא זמין', 'not available', u'недоступно'),
    'src_wikidata': (u'כותרים מ-Wikidata', 'Titles from Wikidata', u'Названия из Wikidata'),
    'src_tvmaze': (u'כותרים מ-TVmaze', 'Titles from TVmaze', u'Названия из TVmaze'),
    'src_animedb': (u'כותרי אנימה (anime-offline-database)', 'Anime titles (anime-offline-database)',
                    u'Аниме (anime-offline-database)'),
    'src_archive': (u'כותרים מ-Internet Archive', 'Titles from Internet Archive', u'Названия из Internet Archive'),
    'cat_off': (u'המאגר הגלובלי כבוי (הגדרות)', 'Global catalogue is off (settings)', u'Глобальный каталог выключен (настройки)'),
    'credits': (u'קרדיטים ורישיונות', 'Credits and licences', u'Авторы и лицензии'),
    'none': (u'ללא קטגוריה', 'Uncategorised', u'Без категории'),
}
CREDITS = (
    u'TMDB – This product uses the TMDB API but is not endorsed or certified by TMDB.\n'
    u'  (he) מוצר זה משתמש ב-API של TMDB אך אינו מאושר או מוסמך על ידי TMDB.\n'
    u'  (ru) Этот продукт использует TMDB API, но не одобрен и не сертифицирован TMDB.\n'
    u'Wikidata – CC0 1.0 (wikidata.org)\n'
    u'Wikipedia – CC BY-SA 4.0 (credited with every excerpt)\n'
    u'TVmaze – CC BY-SA 4.0 (tvmaze.com)\n'
    u'anime-offline-database – ODbL 1.0; AniList, Kitsu, MyAnimeList\n'
    u'Internet Archive – licence of each item on its page (archive.org)\n'
    u'iptv-org, radio-browser.info, Stremio Cinemeta / metahub\n'
    u'The open catalogue holds no TMDB content.')


def s(k, lang='en'):
    return L[k][{'he': 0, 'en': 1, 'ru': 2}.get(lang, 1)]


def fmt(n):
    return '{:,}'.format(int(n))


# ------------------------------------------------------------------ collectors (pure)
def channels_from_m3u(text):
    """[(group, name)] of the merged playlist TeleNova serves to the PVR"""
    out = []
    for line in (text or '').split('\n'):
        if line.startswith('#EXTINF'):
            g = re.search(r'group-title="([^";]*)[^"]*"(?:,(.*))?', line)       # the name may hold commas
            out.append((g.group(1) if g else '', ((g and g.group(2)) or line.rsplit(',', 1)[-1]).strip()))
    return out


def group(pairs):
    """[(cat, name)] -> [(cat, [names])] sorted by size"""
    d = {}
    for c, n in pairs:
        d.setdefault(c, []).append(n)
    return sorted(d.items(), key=lambda kv: (-len(kv[1]), kv[0]))


SRC_KEYS = ('wikidata', 'tvmaze', 'animedb', 'archive')


def catalogue_rows(man, parts=None):
    """[(id, n, note)] from the manifest; [] when there is none or the global catalogue is off.
    V9.4.1 (4יז): parts = the active parts (catindex.PARTS; None = all). TMDB rows only with 'tmdb'; the merged open
    numbers only while every index part is on (they cover all parts); otherwise one exact row per active source."""
    if not man:
        return []
    if parts is None:
        parts = set(SRC_KEYS + ('tmdb',))
    if not parts:
        return []
    o = (man.get('counts') or {}).get('open') or {}
    t = man.get('tmdb') or {}
    rows = []
    if 'tmdb' in parts:
        for k in ('movie', 'tv', 'person', 'collection'):
            if k in t:
                rows.append(('tmdb_' + k, t[k], t.get('date', '')))
    b = man.get('build', '')[:16].replace('T', ' ')
    if not all(k in parts for k in SRC_KEYS):
        src = man.get('sources') or {}
        for k in SRC_KEYS:
            if k in parts and k in src:
                rows.append(('src_' + k, (src[k] or {}).get('items', 0), (src[k] or {}).get('date', '') or b))
        return rows
    for k in ('m', 's', 'a', 'p'):
        rows.append(('open_' + k, o.get(k, 0), b))
    for k, src in (('with_he', 'withHe'), ('with_ru', 'withRu'), ('with_img', 'withImg')):
        rows.append((k, o.get(src, 0), b))
    cov = o.get('episodesCoverage', 1.0)
    rows.append(('episodes', o.get('episodes', 0), 'partial:%d' % int(cov * 100) if cov < 1 else b))
    return rows


def live_rows(m3u_text, radio_own, mysrc, providers, builtin, addons):
    """{id: [(cat, [names])]} - each count is the sum of its lists (exact by construction)"""
    return {
        'channels': group(channels_from_m3u(m3u_text)),
        'radio': group([(r.get('country') or '', r.get('name') or r.get('url')) for r in radio_own]),
        'mysrc': group([(i.get('kind') or i.get('type') or '', i.get('name') or i.get('url') or '') for i in mysrc]),
        'providers': group([(p[3], p[2][1]) for p in providers] + [('telenova', b[1][1]) for b in builtin]),
        'tn_addons': group([('telenova', '%s %s' % (a['addonid'], a.get('version', ''))) for a in addons
                            if a['addonid'] in TN_ADDONS]),
        'ext_addons': group([(a.get('type', ''), '%s %s' % (a.get('name') or a['addonid'], a.get('version', '')))
                             for a in addons if a['addonid'] not in TN_ADDONS]),
    }


def total(cats):
    return sum(len(v) for _, v in cats)


# ------------------------------------------------------------------ Kodi glue
def _gather():
    import json
    import os
    import xbmc
    from . import radio, providers, iptv
    try:
        with open(iptv.MERGED_M3U, 'rb') as f:
            m3u = f.read().decode('utf-8', 'ignore')
    except Exception:
        m3u = ''
    try:
        from . import mysources
        ms = mysources.load_list()
    except Exception:
        ms = []
    try:
        r = json.loads(xbmc.executeJSONRPC(json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': 'Addons.GetAddons',
                                                       'params': {'properties': ['name', 'version']}})))
        addons = (r.get('result') or {}).get('addons') or []
    except Exception:
        addons = []
    return live_rows(m3u, radio.own_stations(), ms, providers.PROVIDERS, providers.BUILTIN, addons)


def _man():
    try:
        from . import catindex
        return catindex.kodi_index().manifest()
    except Exception:
        return None


def _parts():
    try:
        from . import catindex
        return catindex.kodi_parts()
    except Exception:
        return None


def menu(handle, url, folder, end, lang):
    parts = _parts()
    man = _man() if parts != set() else None
    if parts == set():
        folder(s('cat_off', lang), url(a='help_topic', t='catalog'), 'DefaultMovies.png')
    elif man:
        for k, n, note in catalogue_rows(man, parts):
            if note.startswith('partial:'):
                note = s('partial', lang) % int(note[8:])
            elif note:
                note = s('asof', lang) % note
            folder(u'%s: [B]%s[/B]  [COLOR grey]%s[/COLOR]' % (s(k, lang), fmt(n), note),
                   url(a='cat_root'), 'DefaultMovies.png', plot=s('cat', lang))
    else:
        folder(u'%s: — (%s)' % (s('cat', lang), s('na', lang)), url(a='cat_root'), 'DefaultMovies.png')
    for k, cats in sorted(_gather().items(), key=lambda kv: list(L).index(kv[0])):
        folder(u'%s: [B]%s[/B]' % (s(k, lang), fmt(total(cats))), url(a='stats', k=k), 'DefaultAddonProgram.png',
               plot=s('live', lang))
    folder(s('credits', lang), url(a='stats_credits'), 'DefaultAddonHelper.png')
    end(cache=False, title=s('title', lang))


def cats(handle, url, folder, end, lang, k, cat=None):
    import xbmcgui
    import xbmcplugin
    data = _gather().get(k, [])
    if cat is None:
        for c, items in data:
            folder(u'%s (%s)' % (c or s('none', lang), fmt(len(items))), url(a='stats', k=k, c=c or '-'), 'DefaultFolder.png')
    else:
        for c, items in data:
            if (c or '-') == cat:
                for n in items:
                    xbmcplugin.addDirectoryItem(handle, url(a='noop'), xbmcgui.ListItem(n), False)
    end(cache=False, title=s(k, lang))


def credits(lang):
    import xbmcgui
    xbmcgui.Dialog().textviewer(s('credits', lang), CREDITS)
