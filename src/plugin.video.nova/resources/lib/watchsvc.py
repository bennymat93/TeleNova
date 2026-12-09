# -*- coding: utf-8 -*-
"""6.7.0: "everything in one place" - where a title can be watched, all of it legal.

Three classes of row:
  play - free official streams that play here: the broadcasters' own free live channels (the existing PVR
         channels), YouTube full-length videos from VERIFIED official channels (through plugin.video.youtube,
         only when it is installed), Internet Archive items whose licence is Public Domain / Creative Commons.
  app  - a link that opens the title / service in its official app or web site (paid services, Plex / Pluto / Tubi
         only when TMDB lists them for Israel, the broadcasters' free web VOD, Partner TV+ / yes / HOT / Cellcom).
  info - text only.
Never: DRM, private APIs (Pluto boot, Partner / yes / HOT / mako internals), geo proxies, unofficial uploads,
passwords. Provider data comes from TMDB's public /watch/providers (data by JustWatch) - the attribution is shown
wherever it is used. Fields that are null or marked verified:false in watch_services.json are never used.

The top half is pure (no Kodi) and is tested in qa/t_watchsvc.py, t_illineup.py, t_autosync_keys.py."""
import json
import os
import re
import time

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, '..', 'data', 'watch_services.json')
REGION = 'IL'
MAX_CALLS = 5                     # TMDB provider calls per search, at most
CACHE_TTL = 24 * 3600             # provider answers kept 24 h per id
FREE_DEFAULT = 'official_live,yt_official,archive'
SYNC_KEYS = ('paid_on', 'free_on', 'paid_hint', 'watchlist_x')     # the 4 synced twins (web cfg <-> Kodi settings)
CLASS_RANK = {'play': 0, 'app': 1, 'info': 2}
PLAY_RANK = {'live': 0, 'yt': 1, 'archive': 2}
ATTRIBUTION = 'JustWatch / TMDB'

TEXT = {
    'where': ('איפה לצפות', 'Where to watch', 'Где смотреть'),
    'il_lineup': ('ערוצי ישראל (כמו ב-Partner TV+)', 'Israeli channels (as on Partner TV+)', 'Израильские каналы (как в Partner TV+)'),
    'catchup': ('צפייה חוזרת - אתרי השדרנים', 'Catch-up - the broadcasters\' sites', 'Повторы - сайты вещателей'),
    'w_bcsite': ('באתר השדרן', 'On the broadcaster\'s site', 'На сайте вещателя'),
    'w_yt': ('ביוטיוב הרשמי', 'On the official YouTube', 'На официальном YouTube'),
    'w_partner': ('באפליקציית Partner TV+', 'In the Partner TV+ app', 'В приложении Partner TV+'),
    'w_watchlist': ('הרשימה שלי בכל השירותים', 'My list across services', 'Мой список во всех сервисах'),
    'w_wl_add': ('הוספה לרשימה שלי', 'Add to my list', 'Добавить в мой список'),
    'w_wl_rm': ('הסרה מהרשימה שלי', 'Remove from my list', 'Убрать из моего списка'),
    'w_avail_new': ('חדש: זמין עכשיו ב-%s', 'New: now on %s', 'Новое: теперь в %s'),
    'w_not_il': ('לא רשום לישראל', 'Not listed for Israel', 'Не указано для Израиля'),
    # 6.7.5: nothing leaves Kodi - a paid / app-only service is an information row, not a launcher
    'w_app': ('זמין ב-%s', 'Available on %s', 'Доступно в %s'),
    'w_info': ('%s מתנגן רק באפליקציה או באתר הרשמיים שלו, לא כאן. אפשר לסרוק בטלפון:',
               '%s plays only in its own official app or site, not here. Scan with a phone:',
               '%s воспроизводится только в своём приложении или на сайте, не здесь. Код для телефона:'),
    'w_info_site': ('%s זמין באתר הרשמי שלו בלבד, לא כאן. אפשר לסרוק בטלפון:',
                    '%s is on its own official site only, not here. Scan with a phone:',
                    '%s - только на своём официальном сайте, не здесь. Код для телефона:'),
    'w_info_none': ('זמין ב-%s – באפליקציה הרשמית של השירות בלבד (לא ב-Kodi).',
                    'Available on %s - only in the official app of the service (not in Kodi).',
                    'Доступно в %s - только в официальном приложении сервиса (не в Kodi).'),
    'w_archive': ('Internet Archive (נחלת הכלל / CC)', 'Internet Archive (public domain / CC)', 'Internet Archive (общественное достояние / CC)'),
    'w_attr': ('נתוני זמינות: JustWatch דרך TMDB', 'Availability data: JustWatch via TMDB', 'Данные о доступности: JustWatch через TMDB'),
    'w_nokey': ('צריך מפתח TMDb כדי לדעת איפה הכותר זמין', 'A TMDb key is needed to know where the title is available',
                'Нужен ключ TMDb, чтобы узнать, где доступен фильм'),
    'w_empty': ('אין כאן כלום עדיין', 'Nothing here yet', 'Пока ничего нет'),
    'w_noopen': ('אין קישור רשמי לפתיחה במכשיר הזה', 'No official link to open on this device',
                 'Нет официальной ссылки для этого устройства'),
    'w_app_only': ('אפליקציה בלבד', 'App only', 'Только приложение'),
}
_LANG = {'he': 0, 'en': 1, 'ru': 2}


def s(key, lang=None):
    if lang is None:
        try:
            from .common import ui_lang
            lang = ui_lang()
        except Exception:
            lang = 'en'
    row = TEXT.get(key)
    return row[_LANG.get(lang, 1)] if row else key


# ------------------------------------------------------------------ data
def load_services(path=DATA):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


# the Israeli line-up names the channels of web/channels_il.json by key; Kodi's PVR knows them by label
LINEUP_NAMES = {
    'kan11': ('Kan 11', 'כאן 11'), 'keshet12': ('Keshet 12', 'קשת 12', 'Channel 12'),
    'reshet13': ('Channel 13 (Israel)', 'Reshet 13', 'רשת 13', 'Channel 13'), 'now14': ('Now 14', 'עכשיו 14', 'Channel 14'),
    'kanedu': ('Kan Educational', 'כאן חינוכית'), 'ch24': ('Channel 24 (Israel)', 'Channel 24', 'ערוץ 24'),
    'makan33': ('Makan 33', 'מכאן 33'), 'knesset': ('Knesset Channel', 'ערוץ הכנסת', 'כנסת 99'),
    'ch9': ('Channel 9 (Israel)', 'Channel 9', 'ערוץ 9'), 'i24he': ('i24NEWS Hebrew', 'i24 עברית'),
}


def verified(entry):
    """an entry (or a {value, verified} field) confirmed from the official store page / the broadcaster's site"""
    return bool(isinstance(entry, dict) and entry.get('verified') is True)


def field(entry, name):
    """a value of an entry, or None. A {"pkg"/"id"/"url"/..., "verified"} field is used only when verified:true;
    a plain value (the service's own home page) is used as it is."""
    if not isinstance(entry, dict):
        return None
    v = entry.get(name)
    if isinstance(v, dict):
        if v.get('verified') is not True:
            return None
        v = v.get('pkg') or v.get('id') or v.get('url')
    return v or None


def web_url(entry, title=''):
    """the search page when a verified template exists, otherwise the service's home page (https only)"""
    tpl = field(entry, 'search') if isinstance(entry, dict) and isinstance(entry.get('search'), dict) else None
    if tpl and title and '%s' in tpl:
        from urllib.parse import quote
        u = tpl.replace('%s', quote(title))
    else:
        u = field(entry, 'web')
    return u if isinstance(u, str) and u.startswith('https://') else None


# ------------------------------------------------------------------ settings
def csv(value):
    return [x.strip() for x in (value or '').split(',') if x.strip()]


def parse_hint(value):
    """paid_hint "netflix:tv;prime:phone" -> {'netflix': 'tv', 'prime': 'phone'} (one string, web and Kodi alike)"""
    out = {}
    for part in (value or '').split(';'):
        if ':' in part:
            k, v = part.split(':', 1)
            if k.strip():
                out[k.strip()] = v.strip()
    return out


def format_hint(d):
    return ';'.join('%s:%s' % (k, d[k]) for k in sorted(d))


def wl_load(value):
    try:
        v = json.loads(value or '[]')
        return [x for x in v if isinstance(x, dict) and x.get('id')]
    except ValueError:
        return []


def wl_add(value, kind, tmdb_id, title):
    items = [x for x in wl_load(value) if not (str(x['id']) == str(tmdb_id) and x.get('kind') == kind)]
    items.insert(0, {'kind': kind, 'id': str(tmdb_id), 'title': title, 'added': int(time.time())})
    return json.dumps(items[:300], ensure_ascii=False, separators=(',', ':'))


def wl_remove(value, kind, tmdb_id):
    items = [x for x in wl_load(value) if not (str(x['id']) == str(tmdb_id) and x.get('kind') == kind)]
    return json.dumps(items, ensure_ascii=False, separators=(',', ':'))


# ------------------------------------------------------------------ TMDB providers
def norm(name):
    return re.sub(r'[^a-z0-9]', '', (name or '').lower().replace('+', 'plus'))


def providers_il(answer, region=REGION):
    """a TMDB /watch/providers answer -> [{'id', 'name', 'type'}] for the region (flatrate / free / ads / rent / buy)"""
    r = ((answer or {}).get('results') or {}).get(region) or {}
    out, seen = [], set()
    for typ in ('flatrate', 'free', 'ads', 'rent', 'buy'):
        for p in r.get(typ) or []:
            pid = p.get('provider_id')
            if pid in seen:
                continue
            seen.add(pid)
            out.append({'id': pid, 'name': p.get('provider_name', ''), 'type': typ})
    return out


def match_service(provider, services):
    """the watch_services entry of a TMDB provider: by its id when the id was filled from the live read, by name
    otherwise"""
    for group in ('paid', 'free_app'):
        for e in services.get(group) or []:
            if e.get('tmdb') is not None and e.get('tmdb') == provider.get('id'):
                return group, e
    n = norm(provider.get('name'))
    for group in ('paid', 'free_app'):
        for e in services.get(group) or []:
            if n and n in [norm(x) for x in [e.get('name')] + list(e.get('names') or [])]:
                return group, e
    return None, None


def app_rows(provs, services, paid_on, free_on, hint=None, title=''):
    """APP rows for the providers TMDB lists for Israel. A paid service shows only when switched on (paid_on);
    Plex / Pluto / Tubi only when switched on in free_on AND listed for IL. Nothing unverified is used."""
    hint = hint or {}
    rows, seen = [], set()
    for p in provs:
        group, e = match_service(p, services)
        if not e or e['key'] in seen:
            continue
        if group == 'paid' and e['key'] not in paid_on:
            continue
        if group == 'free_app' and e['key'] not in free_on:
            continue
        url = web_url(e, title)
        if not url:
            continue
        seen.add(e['key'])
        rows.append({'badge': 'app', 'key': e['key'], 'name': e['name'], 'url': url, 'type': p.get('type'),
                     'hint': hint.get(e['key'], ''), 'kind': 'app'})
    return rows


def wanted(paid_on, free_on, has_key):
    """TMDB is asked only with a key and only when something that needs provider data is switched on"""
    return bool(has_key and (paid_on or any(k in ('plex', 'tubi', 'pluto') for k in free_on)))


class ProviderCache(object):
    """24 h per (kind, id); fetch(kind, id) is called for at most MAX_CALLS ids per batch, in parallel"""

    def __init__(self, path=None, now=time.time):
        self.path, self.now = path, now
        self.data = {}
        if path and os.path.exists(path):
            try:
                with open(path, encoding='utf-8') as f:
                    self.data = json.load(f)
            except (ValueError, OSError):
                self.data = {}

    def get(self, kind, tid):
        v = self.data.get('%s:%s' % (kind, tid))
        return v['p'] if v and self.now() - v['t'] < CACHE_TTL else None

    def prev(self, kind, tid):
        v = self.data.get('%s:%s' % (kind, tid))
        return v['p'] if v else None

    def put(self, kind, tid, provs):
        self.data['%s:%s' % (kind, tid)] = {'t': self.now(), 'p': provs}

    def save(self):
        if self.path:
            try:
                with open(self.path, 'w', encoding='utf-8') as f:
                    json.dump(self.data, f, separators=(',', ':'))
            except OSError:
                pass

    def batch(self, items, fetch):
        """items [(kind, id)] -> {(kind, id): providers}; network only for the first MAX_CALLS that miss"""
        from concurrent.futures import ThreadPoolExecutor
        out, miss = {}, []
        for kind, tid in items:
            got = self.get(kind, tid)
            if got is not None:
                out[(kind, tid)] = got
            elif len(miss) < MAX_CALLS:
                miss.append((kind, tid))
        if miss:
            with ThreadPoolExecutor(max_workers=MAX_CALLS) as ex:
                res = list(ex.map(lambda kt: _safe(fetch, kt), miss))
            for kt, provs in zip(miss, res):
                if provs is not None:
                    self.put(kt[0], kt[1], provs)
                    out[kt] = provs
        return out


def _safe(fetch, kt):
    try:
        return fetch(kt[0], kt[1])
    except Exception:
        return None


def newly_available(before, after, services, paid_on, free_on):
    """names of enabled services a title gained since the last read (the local "now on X" pill)"""
    if before is None:
        return []
    old = set(p.get('id') for p in before)
    gained = [p for p in after if p.get('id') not in old]
    return [r['name'] for r in app_rows(gained, services, paid_on, free_on)]


# ------------------------------------------------------------------ ranking
def rank_key(row):
    """play (live, YouTube, Archive) -> app -> info. A row without a badge is a legacy source: it counts as play and,
    the sort being stable, keeps its place"""
    badge = row.get('badge') or 'play'
    return CLASS_RANK.get(badge, 0), PLAY_RANK.get(row.get('play_kind'), 0) if badge == 'play' else 0


def sort_rows(rows):
    return sorted(rows, key=rank_key)


# ------------------------------------------------------------------ opening an app
def android_command(entry, tv=False):
    """StartAndroidActivity only with a VERIFIED package; None otherwise (then the web page / QR is used)"""
    pkg = field(entry, 'androidtv' if tv else 'android') or (field(entry, 'android') if tv else None)
    if not pkg or not re.match(r'^[A-Za-z][\w]*(\.[A-Za-z][\w]*)+$', pkg):
        return None
    return 'StartAndroidActivity(%s)' % pkg


# ------------------------------------------------------------------ Archive / YouTube / Israeli line-up
def yt_channels(services):
    return [e for e in services.get('yt_official') or [] if yt_url(e)]


def yt_url(entry):
    cid = entry.get('channel') if verified(entry) else None
    if not cid or not re.match(r'^UC[\w-]{20,24}$', cid):
        return None
    return 'plugin://plugin.video.youtube/channel/%s/' % cid


def lineup_match(pvr_channels, services):
    """PVR channels (the existing free official streams) that belong to the Israeli line-up, in line-up order:
    [(lineup entry, channel)]. Nothing is fetched from Partner."""
    by = {}
    for c in pvr_channels:
        by.setdefault(norm(c.get('label')), c)
    out = []
    for e in services.get('il_lineup') or []:
        for n in LINEUP_NAMES.get(e.get('ch'), ()):
            c = by.get(norm(n))
            if c:
                out.append((e, c))
                break
    return out


def bc_of(services, ch):
    """the broadcaster whose free web VOD carries the channel `ch`"""
    for e in services.get('bc_vod') or []:
        if ch in (e.get('channels') or ()):
            return e
    return None


# ================================================================== Kodi
def _settings():
    from .common import ADDON
    g = ADDON.getSetting
    return (csv(g('paid_on')), csv(g('free_on') or FREE_DEFAULT), parse_hint(g('paid_hint')),
            _has_tmdb())


def _has_tmdb():
    """a key, a token or the legacy token - the same test tmdb() itself uses"""
    try:
        from .common import _tmdb_auth
        q, headers = _tmdb_auth()
        return bool(q or headers)
    except Exception:
        return False


def _cache():
    from .common import _path
    return ProviderCache(_path('watch_providers.json'))


def _fetch(kind, tid):
    from .common import tmdb
    return providers_il(tmdb('/%s/%s/watch/providers' % ('movie' if kind == 'movie' else 'tv', tid)))


def has_youtube():
    # 6.7.5: listed only when it can really play here - the add-on switched on AND inputstream.adaptive (YouTube
    # plays through nothing else); a row nothing on this device can play is not shown
    import xbmc
    return bool(xbmc.getCondVisibility('System.HasAddon(plugin.video.youtube) + System.AddonIsEnabled(plugin.video.youtube)'
                                       ' + System.AddonIsEnabled(inputstream.adaptive)'))


def _item(handle, label, target, folder=False, plot='', ic='DefaultFolder.png', ctx=None, playable=False):
    import xbmcgui
    import xbmcplugin
    li = xbmcgui.ListItem(label)
    li.setArt({'icon': ic, 'thumb': ic})
    if plot:
        from .kodi19 import vtag
        vtag(li).setPlot(plot)
    if playable:
        li.setProperty('IsPlayable', 'true')
    if ctx:
        li.addContextMenuItems(ctx)
    xbmcplugin.addDirectoryItem(handle, target, li, folder)


def info_text(group, name, has_page, lang=None):
    """the line of the information window of a service row (pure)"""
    if not has_page:
        return s('w_info_none', lang) % name
    return s('w_info_site' if group == 'bc_vod' else 'w_info', lang) % name


def open_app(group, key, title=''):
    """6.7.5 (owner rule: nothing is played outside the app): a service row is INFORMATION. It used to start the
    service's Android app or the device's browser; now it only says where the title is available and shows the
    official address as text and as a code for a phone. No app is started and no browser is opened.
    (android_command() stays as a tested pure function; nothing calls it any more.)"""
    services = load_services()
    entry = next((e for e in services.get(group) or [] if e.get('key') == key), None)
    if not entry:
        return _nothing()
    name = entry.get('name') or 'TeleNova'
    u = web_url(entry, title)
    if u:
        from . import weblink
        weblink.show(u, name, launch=False, note=info_text(group, name, True))
    else:
        import xbmcgui
        xbmcgui.Dialog().ok(name, info_text(group, name, False))


def _nothing(name=''):
    """no verified package and no web page: say so instead of doing nothing"""
    import xbmcgui
    xbmcgui.Dialog().notification(name or 'TeleNova', s('w_noopen'), xbmcgui.NOTIFICATION_INFO, 4000)


def where(handle, url, kind, tid, title):
    """the "where to watch" screen of one title: PLAY rows first, then APP, then the attribution"""
    import xbmcplugin
    from . import ia
    paid_on, free_on, hint, has_key = _settings()
    services = load_services()
    rows = []
    if 'archive' in free_on and kind == 'movie' and title:
        for it in ia.search_licensed(title, rows=10)[:5]:
            rows.append({'badge': 'play', 'play_kind': 'archive', 'label': '%s  [%s]' % (it['title'], s('w_archive')),
                         'target': 'plugin://plugin.video.nova/?' + _q(a='ia_item', id=it['id'], title=it['title']), 'folder': True})
    if 'yt_official' in free_on and has_youtube():
        for e in yt_channels(services):
            u = yt_url(e)
            if u:
                rows.append({'badge': 'play', 'play_kind': 'yt', 'label': '%s: %s' % (s('w_yt'), e['name']), 'target': u, 'folder': True})
    attr = False
    if not has_key:
        rows.append({'badge': 'info', 'label': s('w_nokey'), 'target': url(a='noop')})
    elif wanted(paid_on, free_on, has_key):
        cache = _cache()
        before = cache.prev(kind, tid)
        got = cache.batch([(kind, tid)], _fetch).get((kind, tid))
        cache.save()
        if got is not None:
            attr = True
            apps = app_rows(got, services, paid_on, free_on, hint, title)
            for name in newly_available(before, got, services, paid_on, free_on):
                rows.append({'badge': 'info', 'label': '[COLOR gold]%s[/COLOR]' % (s('w_avail_new') % name), 'target': url(a='noop')})
            for r in apps:
                rows.append({'badge': 'app', 'label': s('w_app') % r['name'] + ('  (%s)' % r['hint'] if r['hint'] else ''),
                             'target': url(a='w_open', g='paid' if any(e['key'] == r['key'] for e in services['paid']) else 'free_app',
                                           k=r['key'], t=title)})
            if not apps:
                rows.append({'badge': 'info', 'label': s('w_not_il'), 'target': url(a='noop')})
    wl = wl_load(_get('watchlist_x'))
    on = any(str(x['id']) == str(tid) and x.get('kind') == kind for x in wl)
    rows.append({'badge': 'info', 'label': s('w_wl_rm' if on else 'w_wl_add'),
                 'target': url(a='wl_rm' if on else 'wl_add', kind=kind, id=tid, title=title)})
    if attr:
        rows.append({'badge': 'info', 'label': '[I]%s[/I]' % s('w_attr'), 'target': url(a='noop')})
    for r in sort_rows(rows):
        _item(handle, r['label'], r['target'], folder=r.get('folder', False))
    xbmcplugin.endOfDirectory(handle, cacheToDisc=False)


def _q(**kw):
    from urllib.parse import urlencode
    return urlencode(kw)


def _get(key):
    from .common import ADDON
    return ADDON.getSetting(key)


def watchlist(handle, url):
    import xbmcplugin
    items = wl_load(_get('watchlist_x'))
    if not items:
        _item(handle, s('w_empty'), url(a='noop'))
    for x in items:
        ctx = [(s('w_wl_rm'), 'RunPlugin(%s)' % url(a='wl_rm', kind=x.get('kind', 'movie'), id=x['id'], title=x.get('title', '')))]
        _item(handle, x.get('title') or x['id'], url(a='w_where', kind=x.get('kind', 'movie'), id=x['id'], title=x.get('title', '')),
              folder=True, ctx=ctx)
    xbmcplugin.endOfDirectory(handle, cacheToDisc=False)


def wl_change(add, kind, tid, title=''):
    import xbmc
    from .common import ADDON
    v = ADDON.getSetting('watchlist_x')
    ADDON.setSetting('watchlist_x', wl_add(v, kind, tid, title) if add else wl_remove(v, kind, tid))
    xbmc.executebuiltin('Container.Refresh')


def il_lineup(handle, url, pvr_channels):
    """the "Israeli channels (as on Partner TV+)" category: the free official streams that already exist as PVR
    channels, then APP-only rows for the pay-TV apps"""
    import xbmcplugin
    services = load_services()
    for e, c in lineup_match(pvr_channels, services):
        bc = bc_of(services, e.get('ch'))
        ctx = [(s('w_bcsite'), 'RunPlugin(%s)' % url(a='w_open', g='bc_vod', k=bc['key']))] if bc and web_url(bc) else None
        _item(handle, c.get('label'), url(a='tv_play', id=c['channelid']), ic=c.get('thumbnail') or 'DefaultTVShows.png', ctx=ctx)
    for e in services.get('il_app_only') or []:
        if web_url(e):
            _item(handle, '%s  [%s]' % (e['name'], s('w_app_only')), url(a='w_open', g='il_app_only', k=e['key']),
                  ic='DefaultAddonService.png')
    xbmcplugin.endOfDirectory(handle, cacheToDisc=False)


def catchup(handle, url):
    """catch-up: one row per broadcaster (its own free web VOD); context: official YouTube, the site, Partner TV+"""
    import xbmcplugin
    services = load_services()
    yt = dict((e['key'], e) for e in yt_channels(services))
    partner = next((e for e in services.get('il_app_only') or [] if e.get('key') == 'partner'), None)
    show_yt = has_youtube()
    for e in services.get('bc_vod') or []:
        if not web_url(e):
            continue
        ctx = [(s('w_bcsite'), 'RunPlugin(%s)' % url(a='w_open', g='bc_vod', k=e['key']))]
        y = yt.get(e['key'])
        if show_yt and y and yt_url(y):
            ctx.insert(0, (s('w_yt'), 'Container.Update(%s)' % yt_url(y)))
        if partner and web_url(partner):
            ctx.append((s('w_partner'), 'RunPlugin(%s)' % url(a='w_open', g='il_app_only', k='partner')))
        name = e['name']
        _item(handle, '%s  %s' % (name, s('w_bcsite')), url(a='w_open', g='bc_vod', k=e['key']), ctx=ctx)
    xbmcplugin.endOfDirectory(handle, cacheToDisc=False)
