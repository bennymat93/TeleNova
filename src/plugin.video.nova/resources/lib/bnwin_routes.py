# -*- coding: utf-8 -*-
"""V10 K1: the route table of the BN windows (PLAN section 7, row K1).

A BN window is opened by its own route, never only from Home:

    plugin://plugin.video.nova/?a=bn&w=home
    plugin://plugin.video.nova/?a=bn&w=title&m=movie|tv&id=<tmdb>[&q=<name year>]
    plugin://plugin.video.nova/?a=bn&w=ladder&m=movie|episode&id=<tmdb>&q=<name>[&s=&e=&alt=]
    plugin://plugin.video.nova/?a=bn&w=search[&q=<text>]          K2
    plugin://plugin.video.nova/?a=bn&w=strip                      K2: switch source, over the playing video

so a Kodi favourite, a keymap key or a skin button can open any of them (RunPlugin, PlayMedia or
ActivateWindow(Videos,<url>,return)). Every other plugin:// URL of the add-on is untouched: default.py hands only
a=bn here (one hook line), so old favourites, Fentastic widgets, the keymap and Back keep resolving as before.

When a bn route does NOT open a window (the fallback, = the screens of 9.4.9):
  * the setting ui_v10 is off (the default) - the rollback of PLAN K1;
  * the call is a directory listing that is not the Videos window (a skin widget on Home asks for rows): it gets
    the rows of the old screen;
  * a required parameter is missing or not a number.
Fallbacks: home -> the root menu; search -> the search of all sources; strip -> the same links in Kodi's own list; title of a series -> its seasons; title of a movie / ladder -> the existing link
list (a=play, the resolver's entry point, unchanged).

decide() is pure (unit tests); dispatch() / open_route() run inside Kodi."""
try:
    from urllib.parse import urlencode
except ImportError:                     # pragma: no cover (Python 2 is not supported by the add-on)
    from urllib import urlencode

BASE = 'plugin://plugin.video.nova/'
SETTING = 'ui_v10'

# route -> window XML base name, window module (resources.lib.<mod>), required params, fallback screen of 9.4.9
ROUTES = {
    'home': {'xml': 'bn_home', 'mod': 'bnwin_home', 'need': (), 'fallback': 'root'},
    'title': {'xml': 'bn_title', 'mod': 'bnwin_title', 'need': ('m', 'id'), 'fallback': 'title'},
    'ladder': {'xml': 'bn_ladder', 'mod': 'bnwin_ladder', 'need': ('m', 'id'), 'fallback': 'play'},
    'search': {'xml': 'bn_search', 'mod': 'bnwin_search', 'need': (), 'fallback': 'search'},         # K2
    'strip': {'xml': 'bn_strip', 'mod': 'bnwin_strip', 'need': (), 'fallback': 'strip'},             # K2, over the video
}
MEDIA = {'movie', 'tv', 'episode'}

# The routes of 9.4.9 that stay directory listings / actions in V10.0 (documentation of the table; they never
# reach this module - the hook in default.py is "a == 'bn'" only).
STAYS = {
    'listing': ('', 'media_root', 'list', 'seasons', 'episodes', 'genres', 'langs', 'years', 'search', 'hub_search',
                'history', 'favs', 'watchlist', 'tv_root', 'radio_root', 'cat_root', 'asleep', 'src_menu', 'sys_menu',
                'bk_menu', 'help'),
    'action': ('play', 'tv_play', 'fav_add', 'fav_rm', 'theme_pick', 'help_topic', 'skip_now', 'next_episode'),
}


def url(route, **params):
    q = [('a', 'bn'), ('w', route)] + sorted((k, v) for k, v in params.items() if v not in (None, ''))
    return BASE + '?' + urlencode(q)


def _num(v):
    return str(v or '').isdigit()


def valid(route, p):
    r = ROUTES.get(route)
    if not r:
        return False
    for k in r['need']:
        if not p.get(k):
            return False
    if 'id' in r['need'] and not _num(p.get('id')):
        return False
    if 'm' in r['need'] and p.get('m') not in MEDIA:
        return False
    if route == 'ladder' and p.get('m') == 'episode' and not (_num(p.get('s')) and _num(p.get('e'))):
        return False
    return True


def decide(p, handle, enabled, media_window):
    """p = the URL parameters (a=bn already removed by default.py, or still in), handle = the plugin handle (-1 for
    RunPlugin / a window), enabled = setting ui_v10, media_window = the Videos window is the active one.
    -> ('window', route, args) | ('fallback', screen, args)"""
    p = dict(p or {})
    p.pop('a', None)
    route = p.pop('w', '') or 'home'
    if not valid(route, p):
        return ('fallback', 'root', {})
    if not enabled:
        return ('fallback', ROUTES[route]['fallback'], p)
    if handle is not None and int(handle) >= 0 and not media_window:
        return ('fallback', ROUTES[route]['fallback'], p)       # a widget asks for rows: old rows
    return ('window', route, p)


# ------------------------------------------------------------------ inside Kodi
def enabled():
    """the BN windows: the setting, and always in the BN Stream app (its own skin is built around them)"""
    try:
        import xbmc
        if xbmc.getSkinDir() == 'skin.bnstream':
            return True
    except Exception:
        pass
    try:
        import xbmcaddon
        return xbmcaddon.Addon('plugin.video.nova').getSetting(SETTING) == 'true'
    except Exception:
        return False


def _fallback(screen, args, g):
    """the 9.4.9 screen, through default.py's own functions (g = its globals)"""
    if screen == 'root':
        return g['root']()
    if screen == 'search':
        import xbmc
        if g.get('HANDLE', -1) < 0:     # RunPlugin has no rows of its own: the old screen is opened
            return xbmc.executebuiltin('ActivateWindow(Videos,%s?%s,return)' % (BASE, urlencode({'a': 'hub_search', 'q': args.get('q') or ''})))
        if not args.get('q') and not xbmc.getCondVisibility('Window.IsActive(videos)'):
            return g['root']()          # a widget: never a keyboard over the home screen
        return g['hub_search'](args.get('q') or '')
    if screen == 'strip':
        if g.get('HANDLE', -1) >= 0:    # a widget: no rows and never a list over the home screen
            import xbmcplugin
            return xbmcplugin.endOfDirectory(g['HANDLE'], succeeded=False, updateListing=False, cacheToDisc=False)
        from . import linkrun
        return linkrun.plain_list()
    m, tid = args.get('m'), args.get('id')
    if screen == 'title' and m == 'tv':
        return g['seasons'](tid)
    q = args.get('q') or ''
    if not q:
        q = _query_of(m, tid, g)
    kw = {'m': 'movie' if m == 'movie' else 'episode', 'id': tid, 'q': q}
    if m != 'movie':
        if not (_num(args.get('s')) and _num(args.get('e'))):
            return g['seasons'](tid)
        kw.update(s=int(args['s']), e=int(args['e']))
    if args.get('alt'):
        kw['alt'] = args['alt']
    handle = g.get('HANDLE', -1)
    if handle >= 0:                     # play is an action, not a folder (default.py ACTIONS)
        import xbmcplugin
        xbmcplugin.endOfDirectory(handle, succeeded=False, updateListing=False, cacheToDisc=False)
    return g['play'](**kw)


def _query_of(m, tid, g):
    try:
        if m == 'movie':
            d = g['tmdb']('/movie/%s' % tid)
            return ('%s %s' % (d.get('title') or '', (d.get('release_date') or '')[:4])).strip()
        return g['tmdb']('/tv/%s' % tid).get('name') or ''
    except Exception:
        return ''


def dispatch(handle, p, g):
    """the one call of default.py's router for a=bn"""
    import xbmc
    media = handle < 0 or xbmc.getCondVisibility('Window.IsActive(videos)')
    kind, name, args = decide(p, handle, enabled(), media)
    if kind == 'fallback':
        return _fallback(name, args, g)
    if handle >= 0:                     # K0 F: endOfDirectory(False) first, then the window (proven, 322 ms)
        import xbmcplugin
        xbmcplugin.endOfDirectory(handle, succeeded=False, updateListing=False, cacheToDisc=False)
    return open_route(name, args)


def open_route(route, args=None):
    """opens the BN window of a route (modal; Back closes it and returns to whatever opened it). The title window
    opens the ladder through this same function, so every window has exactly one way in."""
    import importlib
    r = ROUTES[route]
    mod = importlib.import_module('resources.lib.' + r['mod'])
    return mod.open_window(r['xml'], route, dict(args or {}))
