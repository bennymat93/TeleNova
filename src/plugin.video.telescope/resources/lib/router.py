# -*- coding: utf-8 -*-
"""Plugin entry point: menus, catalogs, login UI, source selection and playback."""
import json
import os
import re
import sys
import threading
import time

try:
    from urllib.parse import urlencode, parse_qsl, quote
except ImportError:  # pragma: no cover
    from urllib import urlencode, quote
    from urlparse import parse_qsl

import xbmc
import xbmcaddon
import xbmcgui
import xbmcplugin

from . import common, rpc
from .common import lang as L
from .cache import Cache
from .meta import Meta

HANDLE = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].lstrip('-').isdigit() else -1
BASE = sys.argv[0] if sys.argv else 'plugin://%s/' % common.ADDON_ID

LAST_STATS = {}
STAGES = {'metadata': 30071, 'ai_aliases': 30072, 'telegram_search': 30073, 'matching': 30074,
          'ai_verify': 30075, 'probe': 30076, 'done': 30077, 'cached': 30082}


def Lf(string_id, *args):
    """Localized string with safe %-formatting (a translation missing the placeholder never crashes)."""
    text = L(string_id)
    try:
        return text % args
    except (TypeError, ValueError):
        return '%s %s' % (text, ' '.join(str(a) for a in args))


def url(**kw):
    return BASE + '?' + urlencode(dict((k, v if not isinstance(v, (dict, list)) else json.dumps(v))
                                       for k, v in kw.items() if v is not None))


_meta = None


def meta():
    global _meta
    if _meta is None:
        key = common.setting('tmdb_key')
        if not key:
            for aid, k in (('plugin.video.nova', 'tmdb_key'), ('plugin.video.nova', 'tmdb_token'),     # 3.3.5
                           ('plugin.video.pov', 'tmdb_read_token')):
                try:
                    import xbmc
                    import xbmcaddon
                    if not xbmc.getCondVisibility('System.HasAddon(%s)' % aid):
                        continue
                    key = xbmcaddon.Addon(aid).getSetting(k)
                except Exception:
                    key = ''
                if key:
                    break
        _meta = Meta(key, common.tmdb_language(), Cache(common.CACHE_DB),
                     common.setting_bool('adult'), common.log)
    return _meta


# ------------------------------------------------------------------ directory helpers
_GOLD_ROW = re.compile(r'^\s*\[COLOR gold\](?:\[B\])?(.*?)(?:\[/B\])?\[/COLOR\]\s*$', re.S)


def add_dir(label, query, icon=None, fanart=None, plot='', folder=True, context=None, info=None, playable=False):
    li = common.make_listitem(label)
    m = _GOLD_ROW.match(label or '')    # 6.5.1: an all-gold row carries its plain text for the gold focus bar
    if m and '[COLOR' not in m.group(1):
        li.setProperty('bn_plain', m.group(1).strip())
    common.set_art(li, icon, fanart)
    if info or plot:
        data = dict(info or {})
        data.setdefault('plot', plot)
        data.setdefault('title', label)
        common.set_video_info(li, data)
    if playable:
        li.setProperty('IsPlayable', 'true')
    if context:
        li.addContextMenuItems(context)
    xbmcplugin.addDirectoryItem(HANDLE, url(**query), li, isFolder=folder)


def end(content=None, cache=True, title=''):
    if content:
        xbmcplugin.setContent(HANDLE, content)
    if title:               # 6.5.1: the menu's name in the top bar
        import re
        xbmcplugin.setPluginCategory(HANDLE, re.sub(r'\[/?[A-Z]+[^\]]*\]', '', title).strip())
    xbmcplugin.endOfDirectory(HANDLE, cacheToDisc=cache)


# ------------------------------------------------------------------ menus
def root(_):
    add_dir(L(30000), {'mode': 'search_menu'})
    add_dir(L(30001), {'mode': 'movies'})
    add_dir(L(30002), {'mode': 'tvshows'})
    add_dir(L(30003), {'mode': 'hebrew'})
    add_dir(L(30004), {'mode': 'russian'})
    add_dir(L(30005), {'mode': 'kids'})
    add_dir(L(30009), {'mode': 'chiko'})
    add_dir(L(30006), {'mode': 'telegram'})
    add_dir(L(30007), {'mode': 'account'})
    add_dir(L(30008), {'mode': 'settings'}, folder=False)
    end(cache=False, title=common.ADDON.getAddonInfo('name'))
    first_run_check()


def first_run_check():
    if common.setting('api_id') and common.setting('api_hash'):
        return
    if xbmc.getCondVisibility('System.HasAddon(plugin.video.telemedia)'):
        return
    if common.setting_bool('wizard_shown'):
        return
    common.set_setting('wizard_shown', 'true')
    common.notify(L(30063), time=8000)       # never a blocking dialog: hubs read this folder in the background


def movies(_):
    for cat, sid in (('trending', 30010), ('popular', 30011), ('top_rated', 30012), ('now_playing', 30013),
                     ('upcoming', 30014)):
        add_dir(L(sid), {'mode': 'list', 'kind': 'movie', 'cat': cat})
    add_dir(L(30015), {'mode': 'genres', 'kind': 'movie'})
    add_dir(L(30016), {'mode': 'years', 'kind': 'movie'})
    end(title=L(30001))


def tvshows(_):
    for cat, sid in (('trending', 30010), ('popular', 30011), ('top_rated', 30012), ('on_the_air', 30018),
                     ('airing_today', 30017)):
        add_dir(L(sid), {'mode': 'list', 'kind': 'tv', 'cat': cat})
    add_dir(L(30015), {'mode': 'genres', 'kind': 'tv'})
    add_dir(L(30016), {'mode': 'years', 'kind': 'tv'})
    add_dir(L(30024), {'mode': 'list', 'kind': 'tv', 'cat': 'discover', 'f': {'with_original_language': 'tr'}})
    add_dir(L(30025), {'mode': 'list', 'kind': 'tv', 'cat': 'discover', 'f': {'with_original_language': 'ko'}})
    end(title=L(30002))


def hebrew(_):
    add_dir(L(30019), {'mode': 'list', 'kind': 'movie', 'cat': 'discover',
                       'f': {'with_original_language': 'he', 'min_votes': 1}})
    add_dir(L(30020), {'mode': 'list', 'kind': 'tv', 'cat': 'discover',
                       'f': {'with_original_language': 'he', 'min_votes': 1}})
    add_dir(L(30019) + ' - ' + L(30012), {'mode': 'list', 'kind': 'movie', 'cat': 'discover',
                                           'f': {'with_original_language': 'he', 'sort_by': 'vote_average.desc',
                                                 'min_votes': 20}})
    add_dir(L(30020) + ' - ' + L(30012), {'mode': 'list', 'kind': 'tv', 'cat': 'discover',
                                           'f': {'with_original_language': 'he', 'sort_by': 'vote_average.desc',
                                                 'min_votes': 10}})
    add_dir(L(30026) + ' (' + L(30094) + ')', {'mode': 'list', 'kind': 'movie', 'cat': 'discover',
                                                'f': {'with_genres': '16', 'with_origin_country': 'IL|US',
                                                      'sort_by': 'popularity.desc'}})
    end(title=L(30003))


def russian(_):
    add_dir(L(30021), {'mode': 'list', 'kind': 'movie', 'cat': 'discover',
                       'f': {'with_original_language': 'ru', 'min_votes': 5}})
    add_dir(L(30022), {'mode': 'list', 'kind': 'tv', 'cat': 'discover',
                       'f': {'with_original_language': 'ru', 'min_votes': 2}})
    add_dir(L(30021) + ' - ' + L(30012), {'mode': 'list', 'kind': 'movie', 'cat': 'discover',
                                           'f': {'with_original_language': 'ru', 'sort_by': 'vote_average.desc',
                                                 'min_votes': 100}})
    add_dir(L(30022) + ' - ' + L(30012), {'mode': 'list', 'kind': 'tv', 'cat': 'discover',
                                           'f': {'with_original_language': 'ru', 'sort_by': 'vote_average.desc',
                                                 'min_votes': 30}})
    add_dir(L(30023), {'mode': 'list', 'kind': 'movie', 'cat': 'discover',
                       'f': {'with_original_language': 'ru', 'max_year': 1991, 'sort_by': 'vote_count.desc'}})
    add_dir(L(30026), {'mode': 'list', 'kind': 'movie', 'cat': 'discover',
                       'f': {'with_original_language': 'ru', 'with_genres': '16'}})
    end(title=L(30004))


def kids(_):
    add_dir(L(30001), {'mode': 'list', 'kind': 'movie', 'cat': 'discover', 'f': {'with_genres': '10751'}})
    add_dir(L(30026), {'mode': 'list', 'kind': 'movie', 'cat': 'discover', 'f': {'with_genres': '16'}})
    add_dir(L(30002), {'mode': 'list', 'kind': 'tv', 'cat': 'discover', 'f': {'with_genres': '10762'}})
    end(title=L(30005))


def genres(p):
    kind = p['kind']
    for g in meta().genres(kind):
        f = {'with_genres': str(g['id'])} if meta().has_tmdb else {'genre_name': g['name']}
        add_dir(g['name'], {'mode': 'list', 'kind': kind, 'cat': 'discover', 'f': f})
    end()


def years(p):
    this = time.localtime().tm_year
    for y in range(this, 1929, -1):
        add_dir(str(y), {'mode': 'list', 'kind': p['kind'], 'cat': 'discover', 'f': {'year': y}})
    end()


# ------------------------------------------------------------------ catalog items
def _item_info(it):
    return {'title': it['title'], 'originaltitle': it.get('original_title'), 'year': it.get('year'),
            'plot': it.get('plot'), 'rating': it.get('rating'), 'votes': it.get('votes'),
            'premiered': it.get('premiered'), 'mediatype': 'movie' if it['type'] == 'movie' else 'tvshow',
            'tmdb': it.get('tmdb'), 'imdbnumber': it.get('imdb')}


def _ident(it):
    return {'tmdb': it.get('tmdb')} if it.get('tmdb') else {'imdb': it.get('imdb')}


def show_items(items, kind):
    for it in items:
        label = it['title'] + (' (%s)' % it['year'] if it.get('year') else '')
        if kind == 'movie':
            q = dict(mode='play', type='movie', title=it['title'], year=it.get('year'), **_ident(it))
            ctx = [(L(30080), 'PlayMedia(%s)' % url(select=1, **q)),
                   (L(30081), 'PlayMedia(%s)' % url(refresh=1, select=1, **q))]
            add_dir(label, q, it.get('poster'), it.get('fanart'), folder=False, playable=True,
                    info=_item_info(it), context=ctx)
        else:
            q = dict(mode='seasons', title=it['title'], year=it.get('year'), **_ident(it))
            add_dir(label, q, it.get('poster'), it.get('fanart'), info=_item_info(it))


def list_(p):
    kind, cat, page = p['kind'], p.get('cat', 'popular'), int(p.get('page', 1))
    f = json.loads(p.get('f') or '{}')
    items, pages = meta().listing(kind, cat, page, **f)
    show_items(items, kind)
    if page < pages:
        q = dict(p)
        q['page'] = page + 1
        add_dir('%s (%d)' % (L(30027), page + 1), q)
    end('movies' if kind == 'movie' else 'tvshows')


def seasons(p):
    ident = p.get('tmdb') or 'imdb:%s' % p.get('imdb')
    d = meta().details('tv', ident)
    if not d:
        return end()
    for s in d.get('seasons', []):
        if s['season'] == 0 and not s.get('episodes'):
            continue
        label = L(30029) if s['season'] == 0 else (s.get('name') or Lf(30028, s['season']))
        add_dir(label, dict(mode='episodes', season=s['season'], title=d['title'], year=d.get('year'),
                            **_ident(d)), s.get('poster') or d.get('poster'), d.get('fanart'),
                info={'title': label, 'tvshowtitle': d['title'], 'season': s['season'], 'mediatype': 'season',
                      'plot': d.get('plot')})
    end('seasons')


def episodes(p):
    ident = p.get('tmdb') or 'imdb:%s' % p.get('imdb')
    season = int(p['season'])
    d = meta().details('tv', ident) or {}
    eps = meta().season(d.get('tmdb'), season) if d.get('tmdb') else (d.get('_episodes') or {}).get(season, [])
    today = time.strftime('%Y-%m-%d')
    for e in eps:
        aired = not e.get('premiered') or e['premiered'] <= today
        label = '%dx%02d. %s' % (season, e['episode'], e.get('title') or '')
        if not aired:
            label = '[COLOR gray]%s (%s)[/COLOR]' % (label, e['premiered'])
        q = dict(mode='play', type='tv', title=d.get('title') or p.get('title'), year=d.get('year') or p.get('year'),
                 season=season, episode=e['episode'], ert=e.get('runtime') or d.get('runtime') or 0, **_ident(d or p))
        ctx = [(L(30080), 'PlayMedia(%s)' % url(select=1, **q)),
               (L(30081), 'PlayMedia(%s)' % url(refresh=1, select=1, **q))]
        add_dir(label, q, e.get('thumb') or d.get('poster'), d.get('fanart'), folder=False, playable=True,
                context=ctx, info={'title': e.get('title'), 'tvshowtitle': d.get('title'), 'season': season,
                                   'episode': e['episode'], 'plot': e.get('plot'), 'premiered': e.get('premiered'),
                                   'mediatype': 'episode', 'rating': e.get('rating'),
                                   'duration': (e.get('runtime') or 0) * 60})
    end('episodes')


# ------------------------------------------------------------------ search
def search_menu(_):
    add_dir(L(30030), {'mode': 'search', 'kind': 'movie'})
    add_dir(L(30031), {'mode': 'search', 'kind': 'tv'})
    add_dir(L(30032), {'mode': 'ai_search'})
    add_dir(L(30033), {'mode': 'tg_search'})
    from . import driveui
    driveui.menu(add_dir)
    end(cache=False, title=L(30000))


def _ask(heading=30034, default=''):
    # 4.0.7: a search box - the hub's suggestions (history, catalogue titles) show on the keyboard, and the text
    # that was searched joins the hub's search history
    win = xbmcgui.Window(10000)
    win.setProperty('bn.search', '1')
    try:
        text = xbmcgui.Dialog().input(L(heading), default).strip()
    finally:
        win.clearProperty('bn.search')
    if len(text) >= 2 and xbmc.getCondVisibility('System.HasAddon(plugin.video.nova)'):
        xbmc.executebuiltin('RunPlugin(plugin://plugin.video.nova/?a=sh_add&q=%s)' % quote(text, safe=''))
    return text


def search(p):
    q = p.get('q') or _ask()
    if not q:
        return end()
    items, _ = meta().search(p['kind'], q)
    show_items(items, p['kind'])
    end('movies' if p['kind'] == 'movie' else 'tvshows', cache=False)


def ai_search(p):
    text = p.get('q') or _ask(30032)
    if not text:
        return end()
    try:
        found = rpc.call('ai_search', text=text, timeout=60)
    except rpc.RPCError as exc:
        common.notify(str(exc))
        return end()
    for f in found:
        kind = f['type']
        items, _ = meta().search(kind, f['title'], year=f.get('year'))
        if not items and f.get('year'):
            items, _ = meta().search(kind, f['title'])
        if items:
            show_items(items[:1], kind)
    end('movies', cache=False)


def tg_search(p):
    """3.3.3: runs as a job in the service - every chat (bot chats and pinned public channels too) is searched,
    the content bots are asked, one row per file, best fit first, every listed link tested."""
    q = p.get('q') or _ask(30033)
    if not q:
        return end()
    try:
        job = rpc.call('find_start', target={'type': 'free', 'query': q, 'refresh': bool(p.get('refresh'))})
        # 6.7.1: the matched files are listed as soon as they are known; the link test goes on in the service and
        # the list is refreshed (with the test results, from the service's cache) when it finishes
        files = _wait_job(job, q, early=bool(p.get('q')))
    except rpc.RPCError as exc:
        return _rpc_fail(exc)
    if files is None:
        return end()
    _bot_join_row(LAST_STATS)
    show_files(files, group={'to': 'tg_search', 'q': q, 'x': p.get('x')})       # 6.7.6: 3 best of each source
    if not files:
        common.notify(L(30078))
    end('videos', cache=False)
    if LAST_EARLY == job:
        _refresh_when_done(job)


def _refresh_when_done(job_id, limit=90):
    """6.7.1: after a list shown before its link test: waits (in this plugin call, after the list is on screen)
    for the job, then refreshes the list when it is still the one on screen.
    6.7.3: the refresh keeps the focused row (listfocus.py) - it used to jump back to the top of the list."""
    path = xbmc.getInfoLabel('Container.FolderPath')
    mon = xbmc.Monitor()
    end_at = time.time() + limit
    while time.time() < end_at and not mon.abortRequested():
        try:
            st = rpc.call('find_status', job=job_id, timeout=10)
        except rpc.RPCError:
            return
        if st.get('done'):
            if not st.get('error') and xbmc.getInfoLabel('Container.FolderPath') == path:
                from . import listfocus
                listfocus.refresh_keep(mon)
            return
        if mon.waitForAbort(1):
            return


# ------------------------------------------------------------------ result rows (3.3.3)
QCOL = {2160: 'FFFFC107', 1080: 'FF4FC3F7', 720: 'FF81C784'}
TICK = u'✓'
DOT = u' · '


def _q_tag(q):
    q = int(q or 0)
    if not q:
        return '[COLOR FF9E9E9E][B]SD?[/B][/COLOR]'
    name = '4K' if q >= 2160 else '%dp' % q
    return '[COLOR %s][B]%s[/B][/COLOR]' % (QCOL.get(q, 'FFBDBDBD'), name)


AUDIO_WORD = {'en': (u'אנגלית', 'English', u'английский'), 'he': (u'עברית', 'Hebrew', u'иврит'), 'ru': (u'רוסית', 'Russian', u'русский'),
              'multi': (u'כמה שפות', 'several languages', u'несколько языков'), '': (u'שפה לא ידועה', 'language unknown', u'язык неизвестен')}


def _audio_tag(s):
    """the language of the sound of a link; a tick = read from the file itself, not from its name"""
    from . import parser, tnprogress
    codes, sure = parser.audio_of(s)
    i = {'he': 0, 'ru': 2}.get(tnprogress.lang(), 1)
    words = [AUDIO_WORD[c][i] if c in AUDIO_WORD else c.upper() for c in (codes[:4] or [''])]
    return u'♪ ' + u' + '.join(words) + (u' ' + TICK if sure else u'')


def _lang_tags(s):
    langs = set(s.get('langs') or [])
    tags = [_audio_tag(s)]
    if 'he_sub' in langs:
        tags.append(L(30093) + (' ' + TICK if s.get('he_sub_inside') else ''))
    elif s.get('he_sub_synced'):          # 4.0.5: a Hebrew subtitle for this very release exists (Wizdom)
        tags.append(L(30093) + ' Wizdom')
    if 'ru_sub' in langs:
        tags.append(L(30096))
    return tags


def _kind_tag(s):
    if s.get('backend') == 'telemedia':
        return 'TM'
    if s.get('backend') == 'stremio':
        return 'SRV'
    if s.get('backend') == 'torrent':
        return 'P2P'
    if s.get('backend') == 'rd':
        return '[COLOR gold]RD[/COLOR]'
    if s.get('backend') == 'drive':
        return s.get('src') or 'Drive'
    return {'bot': L(30117), 'channel': L(30118), 'group': L(30119)}.get(s.get('chat_kind') or '', '')


def _status_tag(s):
    heavy = '  [COLOR orange]%s[/COLOR]' % L(30992) if s.get('heavy') else ''      # 7.0.3: kept, not dropped
    if s.get('backend') == 'torrent':        # 7.2: verified / pending / rejected, always with the reason
        p = s.get('p2p') or {}
        if p.get('state') == 'verified':
            return '[COLOR lime]%s %s %s[/COLOR]%s' % (TICK, L(31000), Lf(31017, max(p.get('seeds') or 0, p.get('peers') or 0)), heavy)
        col = 'orange' if p.get('state') == 'rejected' else 'gray'
        return '[COLOR %s]%s[/COLOR]%s' % (col, p2p_text(p.get('why') or 'p2p_unchecked'), heavy)
    if s.get('backend') == 'rd':              # 3.3.4: cached at Real-Debrid - checked when played
        if s.get('rd_owned'):                 # 7.0.3: already downloaded in the account (no download started)
            return '[COLOR gold]%s %s[/COLOR]%s' % (TICK, L(30997), heavy)
        if s.get('rd_pre') in ('meta', 'ready'):   # 7.1.1: pre-verified (added, looked at, deleted at once)
            return '[COLOR gold]%s %s[/COLOR]%s' % (TICK, L(30998), heavy)
        return '[COLOR gold]%s %s[/COLOR]%s' % (TICK, L(30171), heavy)
    if str(s.get('probe_err') or '').startswith('drive_'):
        from . import drives
        return '[COLOR orange]%s[/COLOR]' % drives.text(s['probe_err'], common.ui_language())
    if s.get('probe') == 'ok':
        col = 'lime' if s.get('smooth', True) else 'orange'
        sp = (s.get('speed') or 0) / 1048576.0
        return '[COLOR %s]%s %s%s[/COLOR]%s' % (col, TICK, L(30091), (' %.1f MB/s' % sp) if sp >= 0.05 else '', heavy)
    return '[COLOR gray]%s[/COLOR]%s' % (L(30092), heavy)


def _where(s):
    kind = _kind_tag(s)
    chat = s.get('chat_title') or ''
    if kind and chat:
        return '%s: %s' % (kind, chat)
    return chat or kind


def _enrich(c):
    """A raw file row (chat browsing) gets the fields a tested search row has - read from its name."""
    if 'quality' in c and 'probe' in c:
        return c
    from .parser import parse as parse_name
    pr = parse_name(c.get('file') or '', c.get('caption') or '', c.get('chat_title') or '')
    c = dict(c)
    c.setdefault('quality', pr.get('quality') or 0)
    c.setdefault('codec', pr.get('codec'))
    c.setdefault('hdr', pr.get('hdr'))
    c.setdefault('langs', pr.get('langs'))
    c.setdefault('season', pr.get('season'))
    c.setdefault('episode', pr.get('episode'))
    c.setdefault('year', pr.get('year'))
    c.setdefault('title', pr.get('title') or '')
    c['_raw'] = True
    return c


def _file_plot(c):
    lines = [c.get('file') or '']
    where = _where(c)
    if where:
        lines.append(where)
    if c.get('date'):
        lines.append(time.strftime('%d/%m/%Y', time.localtime(int(c['date']))))
    m = c.get('media') or {}
    tech = []
    if m.get('width') and m.get('height'):
        tech.append('%dx%d' % (m['width'], m['height']))
    if m.get('video') or c.get('codec'):
        tech.append(str(m.get('video') or c.get('codec')))
    if m.get('audio'):
        tech.append('%s: %s' % (L(30148), ', '.join(m['audio'])))
    if m.get('subs'):
        tech.append('%s: %s' % (L(30149), ', '.join(m['subs'])))
    if tech:
        lines.append(DOT.join(tech))
    if c.get('match'):
        lines.append('%s %d%%' % (L(30133), c['match']))
    try:                                     # 5.0: the recommendation and what it is made of
        from . import recommend
        lines.extend(recommend.details(c, _ui_lang()))
    except Exception:
        pass
    if c.get('caption'):
        lines.append('')
        lines.append(c['caption'])
    return '\n'.join(lines)


def _file_label(c):
    name = c.get('title') or ''
    if name and c.get('episode') is not None and c.get('season') is not None:
        name = '%s S%02dE%02d' % (name, int(c['season']), int(c['episode']))
    elif name and c.get('year'):
        name = '%s (%s)' % (name, c['year'])
    if not name:
        name = c.get('file') or (c.get('caption') or '')[:60]
    bits = [common.human_size(c.get('size'))]
    if c.get('duration'):
        bits.append(common.human_duration(c['duration']))
    if c.get('codec'):
        bits.append(str(c['codec']))
    if c.get('hdr'):
        bits.append('HDR')
    label = '%s  %s  [COLOR gray]%s[/COLOR]' % (_q_tag(c.get('quality')), name, DOT.join(b for b in bits if b))
    tags = _lang_tags(c)
    if tags:
        label += '  [COLOR cyan]%s[/COLOR]' % ' / '.join(tags)
    if not c.get('_raw'):
        label += '  ' + _status_tag(c)
    where = _where(c)
    if where:
        label += '  [COLOR FF8D99AE]%s[/COLOR]' % where
    return label


# ------------------------------------------------------------------ telegram browsing
def _grp_url(to, q, opened, kind, what):
    """the address of a "show N more" / "show fewer" row; opened = the open groups after the press"""
    from . import srcgroups
    return url(mode='grp', to=to, q=q, x=srcgroups.dump(opened), k=kind, was=what)


def grp(p):
    """6.7.6: a "show N more from <source>" / "show fewer" row was pressed: the same list again with that group
    opened / closed, the focus kept (listfocus.update_keep)."""
    from . import listfocus, srcgroups
    to = p.get('to') if p.get('to') in ('tg_search',) else 'tg_search'
    opened = srcgroups.parse(p.get('x'))
    key = ''
    if p.get('was') == 'less':          # closed: the focus goes to the group's "show N more" row
        key = _grp_url(to, p.get('q') or '', srcgroups.toggle(opened, p.get('k')), p.get('k'), 'more')
    listfocus.update_keep(url(mode=to, q=p.get('q') or '', x=srcgroups.dump(opened) or None), key)


def show_files(files, group=None):
    """group = {'to': mode, 'q': text, 'x': open groups} (6.7.6, a search list): the rows by source in the fixed
    order, 3 best of each, the rest behind a "show N more from <source>" row. None: every row as it comes."""
    seen, rows = set(), []
    for c in files:
        key = (c.get('chat_id'), c.get('msg_id'), c.get('url'))
        if key in seen:
            continue
        seen.add(key)
        rows.append(c)
    entries = [('row', '', c) for c in rows]
    if group:
        from . import recommend, srcgroups
        opened = srcgroups.parse(group.get('x'))
        entries = srcgroups.view(rows, recommend.kind, opened)
    for what, kind, c in entries:
        if what != 'row':
            add_dir('[COLOR %s][B]%s[/B][/COLOR]' % (GROUP_COLOR, _group_text(what, kind, c)),
                    {'mode': 'grp', 'to': group['to'], 'q': group['q'],
                     'x': srcgroups.dump(srcgroups.toggle(opened, kind)), 'k': kind, 'was': what},
                    icon='DefaultFolder.png', folder=False)
            continue
        c = _enrich(c)
        name = c.get('file') or c.get('caption', '')[:60]
        q = ({'mode': 'playurl', 'u': c['url'], 'name': c.get('file', '')} if c.get('url') else
             {'mode': 'playtg', 'chat': c['chat_id'], 'msg': c['msg_id'], 'name': c.get('file', '')})
        is_dir = 'mode=drivefolder' in (c.get('url') or '')      # V10 DRIVES
        if c.get('backend') == 'drive':
            q = {'mode': 'drivefolder' if is_dir else 'drive', 'id': c['url'].split('id=')[-1], 'name': c.get('file', '')}
        add_dir(_file_label(c), q, folder=is_dir, playable=not is_dir,
                info={'title': name, 'plot': _file_plot(c), 'duration': c.get('duration') or 0,
                      'mediatype': 'video'})


def telegram(_):
    add_dir(L(30040), {'mode': 'dialogs'})
    add_dir(L(30110), {'mode': 'bots'})
    add_dir(L(30041), {'mode': 'discover'})
    add_dir(L(30042), {'mode': 'join'}, folder=False)
    add_dir(L(30033), {'mode': 'tg_search'})
    end(cache=False, title=L(30006))


def _chat_label(c, state=''):
    kind = c.get('kind') or ('channel' if c.get('channel') else 'group')
    col = {'bot': 'FFFFB74D', 'channel': 'FF4FC3F7', 'group': 'FF81C784'}.get(kind, 'gray')
    tag = {'bot': L(30117), 'channel': L(30118), 'group': L(30119)}.get(kind, '')
    label = '[COLOR %s]%s[/COLOR]  %s' % (col, tag, c.get('title') or c.get('username') or '')
    if c.get('verified'):
        label += ' ' + TICK
    extra = []
    if c.get('username'):
        extra.append('@%s' % c['username'])
    if c.get('members'):
        n = int(c['members'])
        extra.append('%.1fM' % (n / 1e6) if n >= 1000000 else ('%dK' % (n // 1000) if n >= 1000 else str(n)))
    if extra:
        label += '  [COLOR gray]%s[/COLOR]' % DOT.join(extra)
    if c.get('joined'):
        label += '  [COLOR lime]%s[/COLOR]' % L(30120)
    if state:
        label += '  ' + state
    return label


def _bot_ctx(ref, title='', username='', bot_id=None, rest=False):
    q = dict(bot=ref, title=title, username=username or '', id=bot_id)
    wake = [(L(32145), 'RunPlugin(%s)' % url(mode='bot_wake', bot=username or bot_id or ref))] if rest else []
    return wake + [(L(30111), 'Container.Update(%s)' % url(mode='bot_ask', bot=ref)),
            (L(30114), 'RunPlugin(%s)' % url(mode='bot_mark', on=1, **q)),
            (L(30115), 'RunPlugin(%s)' % url(mode='bot_mark', on=0, **q)),
            (L(30116), 'RunPlugin(%s)' % url(mode='bot_mark', **q))]


POOL = {'archive': (32140, 'lime'), 'rest': (32141, 'orange'), 'unused': (32142, 'gray'), 'guard': (32143, 'gray'), 'unsure': (32155, 'gray'), 'main': (32146, 'FF4FC3F7'),
        'mainbot': (32147, 'gray'), 'off': (32148, 'gray'), 'on': (30130, 'lime'), 'auto': (30131, 'FF4FC3F7')}


def _pool_text(state, last=0, got=0, new=False):
    """V10 POOL: 'added by itself', in the search or why not, last asked and the last result"""
    sid, col = POOL.get(state or 'mainbot', POOL['mainbot'])
    text = ('[COLOR gold]%s[/COLOR]  ' % L(32144) if new else '') + '[COLOR %s]%s[/COLOR]' % (col, L(sid))
    if last:
        import time
        text += '  [COLOR gray]%s[/COLOR]' % Lf(32151, time.strftime('%d/%m %H:%M', time.localtime(last)), got or 0)
    return text


def dialogs(_):
    try:
        chats = rpc.call('pool_list', timeout=200)
    except rpc.RPCError as exc:
        return _rpc_fail(exc)
    for c in chats:
        ctx = [(L(30043), 'Container.Update(%s)' % url(mode='chat', chat=c['id'], search=1))]
        q = {'mode': 'chat', 'chat': c['id']}
        if c.get('kind') == 'bot':
            q['bot'] = c.get('username') or c['id']
            ctx += _bot_ctx(c.get('username') or c['id'], c.get('title'), c.get('username'), c['id'], c.get('pool') == 'rest')
        else:
            off = c.get('pool') == 'off'
            ctx.append((L(32150 if off else 32149), 'RunPlugin(%s)' % url(mode='bot_mark', bot=c['id'], id=c['id'], username=c.get('username') or '',
                                                                          pool=1, **({} if off else {'on': 0}))))
        ctx.append((L(30044), 'RunPlugin(%s)' % url(mode='leave', chat=c['id'])))
        add_dir(_chat_label(c, _pool_text(c.get('pool'), c.get('last'), c.get('got'), c.get('new'))), q, context=ctx)
    end(cache=False)


def chat(p):
    query = None
    if p.get('search'):
        query = _ask()
        if not query:
            return end()
    ref = p['chat']
    try:
        res = rpc.call('chat_videos', chat_id=ref, offset=int(p.get('offset', 0)), query=query)
    except rpc.RPCError as exc:
        return _rpc_fail(exc)
    if not p.get('offset') and not query:
        if p.get('bot'):
            add_dir('[COLOR FFFFB74D]%s[/COLOR]' % L(30111), {'mode': 'bot_ask', 'bot': p['bot']})
        add_dir(L(30043), {'mode': 'chat', 'chat': ref, 'search': 1})
    show_files(res['items'])
    if res.get('next'):
        add_dir(L(30047), {'mode': 'chat', 'chat': ref, 'offset': res['next'], 'bot': p.get('bot')})
    end('videos', cache=False)


# ------------------------------------------------------------------ bots (3.3.3)
def bots(p):
    try:
        rows = rpc.call('bot_list', refresh=bool(p.get('refresh')), timeout=150)
    except rpc.RPCError as exc:
        return _rpc_fail(exc)
    import time
    for b in rows:
        ref = b.get('username') or b.get('id')
        st = b.get('stats') or {}
        state = _pool_text(b.get('state'), st.get('last'), st.get('got'), b.get('state') == 'archive' and time.time() - (b.get('since') or 0) < 14 * 86400)
        if st.get('asked'):
            state += '  [COLOR gray]%s[/COLOR]' % Lf(30146, st.get('asked', 0), st.get('files', 0))
        row = dict(b, kind='bot')
        ctx = _bot_ctx(ref, b.get('title'), b.get('username'), b.get('id'), b.get('state') == 'rest')
        if b.get('id'):
            add_dir(_chat_label(row, state), {'mode': 'chat', 'chat': b['id'], 'bot': ref}, context=ctx)
        else:
            add_dir(_chat_label(row, state), {'mode': 'bot_ask', 'bot': ref}, context=ctx)
    if not rows:
        add_dir('[COLOR orange]%s[/COLOR]' % L(30139), {'mode': 'discover', 'preset': 0})
    add_dir(L(30147), {'mode': 'discover', 'preset': 0})
    add_dir(L(30138), {'mode': 'bots', 'refresh': 1})
    end(cache=False)


def bot_mark(p):
    on = None if p.get('on') in (None, '') else p.get('on') == '1'
    try:
        rpc.call('bot_mark', bot=p.get('bot'), on=on, title=p.get('title') or '', username=p.get('username') or '',
                 id=int(p['id']) if (p.get('id') or '').lstrip('-').isdigit() else None)
        common.notify(L((32148 if on is False else 32150) if p.get('pool') else 30130 if on else (30132 if on is False else 30131)))
        xbmc.executebuiltin('Container.Refresh')
    except rpc.RPCError as exc:
        common.notify(str(exc)[:150])


def bot_wake(p):
    try:
        rpc.call('bot_wake', bot=p.get('bot'))
        xbmc.executebuiltin('Container.Refresh')
    except rpc.RPCError as exc:
        common.notify(str(exc)[:150])


def _bot_join_row(stats):
    links = (stats or {}).get('bot_join') or []
    if links:
        add_dir('[COLOR orange]%s[/COLOR]' % Lf(30124, ', '.join(x.split('/')[-1] for x in links[:3])),
                {'mode': 'join', 'link': ','.join(links[:3])}, folder=False)


def bot_ask(p, _again=False):
    bot = p.get('bot') or _ask(30045)
    if not bot:
        return end()
    q = p.get('q') or _ask(30111)
    if not q:
        return end()
    dlg = xbmcgui.DialogProgress()
    dlg.create(common.ADDON_NAME, '%s\n%s' % (L(30121), q))
    try:
        res = rpc.call('bot_ask', bot=bot, query=q, timeout=75)
    except rpc.RPCError as exc:
        dlg.close()
        return _rpc_fail(exc)
    dlg.close()
    files = res.get('files') or []
    if not files and res.get('join') and not _again:
        names = ', '.join(x.split('/')[-1] for x in res['join'][:3])
        if xbmcgui.Dialog().yesno(common.ADDON_NAME, Lf(30125, names)):
            for link in res['join'][:3]:
                try:
                    rpc.call('join', link=link)
                except rpc.RPCError as exc:
                    common.notify(str(exc)[:150])
            return bot_ask(dict(p, bot=bot, q=q), True)
    if not files:
        why = L(30123) if res.get('answered') else L(30122)
        note = (res.get('notes') or [''])[0]
        xbmcgui.Dialog().ok(common.ADDON_NAME, '%s\n%s' % (why, note or res.get('error') or ''))
    show_files(files)
    end('videos', cache=False)


DISCOVER_PRESETS = (
    (30140, ['movies bot', 'filter bot', u'סרטים בוט', 'series bot',
             u'фильмы бот']),
    (30141, [u'סרטים', u'סדרות',
             u'סרטים וסדרות',
             u'תרגום מובנה', u'מדובב']),
    (30142, [u'фильмы', u'сериалы',
             u'кино', u'новинки кино']),
    (30143, ['movies', 'series', 'tv shows', 'movies hd', 'cinema']),
    (30144, [u'סרטי ילדים', u'מדובבים',
             u'мультфильмы', 'cartoons', 'kids movies']),
)


def discover(p):
    """3.3.3: a menu (text search, Telegram's "similar channels", ready topic searches); results hold channels,
    groups AND bots, ranked, with what the account already has marked. A public channel opens without joining."""
    if not (p.get('q') or p.get('ask') or p.get('similar') or p.get('preset') is not None):
        add_dir(L(30113), {'mode': 'discover', 'ask': 1})
        add_dir(L(30112), {'mode': 'discover', 'similar': 1})
        for i, (sid, _) in enumerate(DISCOVER_PRESETS):
            add_dir(L(sid), {'mode': 'discover', 'preset': i})
        return end(cache=False)
    try:
        if p.get('similar'):
            rows = rpc.call('similar', chats=[p['chats']] if p.get('chats') else None, timeout=120)
        else:
            if p.get('preset') is not None:
                queries = DISCOVER_PRESETS[max(0, min(len(DISCOVER_PRESETS) - 1, int(p['preset'])))][1]
            else:
                q = p.get('q') or _ask(30041)
                if not q:
                    return end()
                queries = [q] + ([q + ' bot'] if 'bot' not in q.lower() else [])
            rows = rpc.call('discover', query=queries, timeout=90)
    except (rpc.RPCError, ValueError) as exc:
        return _rpc_fail(exc)
    for c in rows:
        ref = c.get('username') or (c['id'] if c.get('joined') else None)
        if not ref:
            continue                             # a private chat that was not joined cannot be opened
        if c.get('kind') == 'bot':
            ctx = _bot_ctx(ref, c.get('title'), c.get('username'), None)
            add_dir(_chat_label(c), {'mode': 'bot_ask', 'bot': ref}, context=ctx)
        else:
            ctx = [(L(30129), 'RunPlugin(%s)' % url(mode='join', link=ref)),
                   (L(30126), 'RunPlugin(%s)' % url(mode='pin', chat=ref)),
                   (L(30043), 'Container.Update(%s)' % url(mode='chat', chat=ref, search=1)),
                   (L(30112), 'Container.Update(%s)' % url(mode='discover', similar=1, chats=ref))]
            add_dir(_chat_label(c), {'mode': 'chat', 'chat': ref}, context=ctx)
    if not rows:
        common.notify(L(30078))
    end(cache=False)


def pin(p):
    """Adds a public channel to the chats that every search looks into - without joining it."""
    ref = (p.get('chat') or '').strip()
    if not ref:
        return
    cur = [x.strip() for x in common.setting('pinned_chats', '').split(',') if x.strip()]
    if ref.lstrip('@').lower() not in [x.lstrip('@').lower() for x in cur]:
        cur.append(ref if ref.lstrip('-').isdigit() else '@' + ref.lstrip('@'))
        common.set_setting('pinned_chats', ','.join(cur))
    common.notify(L(30127))


def join(p):
    link = p.get('link') or _ask(30045)
    if not link:
        return
    ok = 0
    for one in [x for x in link.split(',') if x.strip()]:
        try:
            rpc.call('join', link=one.strip())
            ok += 1
        except rpc.RPCError as exc:
            common.notify(str(exc))
    if ok:
        common.notify(L(30046))


def leave(p):
    if xbmcgui.Dialog().yesno(common.ADDON_NAME, L(30044) + '?'):
        try:
            rpc.call('leave', chat_id=int(p['chat']))
            xbmc.executebuiltin('Container.Refresh')
        except rpc.RPCError as exc:
            common.notify(str(exc))


# ------------------------------------------------------------------ Chiko Media
def chiko(p):
    try:
        res = rpc.call('chiko_chats', refresh=bool(p.get('refresh')), timeout=90)
    except rpc.RPCError as exc:
        return _rpc_fail(exc)
    found = False
    for backend in ('tg', 'telemedia'):
        for c in res.get(backend) or []:
            found = True
            tag = '' if backend == 'tg' else ' [COLOR gray](Telemedia)[/COLOR]'
            ctx = [(L(30043), 'Container.Update(%s)' % url(mode='chiko_chat', backend=backend, chat=c['id'], search=1))]
            add_dir(c['title'] + tag, {'mode': 'chiko_chat', 'backend': backend, 'chat': c['id']}, context=ctx)
    if not found:
        add_dir('[COLOR orange]%s[/COLOR]' % L(30098), {'mode': 'join'}, folder=False)
    add_dir(L(30042), {'mode': 'join'}, folder=False)
    add_dir(L(30099), {'mode': 'chiko', 'refresh': 1})
    end(cache=False, title=L(30009))


def chiko_chat(p):
    query = None
    if p.get('search'):
        query = _ask()
        if not query:
            return end()
    try:
        res = rpc.call('chiko_browse', backend=p.get('backend'), chat_id=int(p['chat']),
                       offset=int(p.get('offset', 0)), query=query)
    except rpc.RPCError as exc:
        return _rpc_fail(exc)
    show_files(res['items'])
    if res.get('next'):
        add_dir(L(30047), {'mode': 'chiko_chat', 'backend': p.get('backend'), 'chat': p['chat'], 'offset': res['next']})
    end('videos', cache=False)


def playdm(p):
    """11.1.x: a Dailymotion video in Kodi's own player, no ads, no third-party add-on (dmresolve.py)"""
    from . import dmresolve
    try:
        res = dmresolve.resolve(p.get('id') or '')
    except dmresolve.DMError as e:
        # 11.13.0: a sentence in the viewer's language, not the bare reason code ('no_stream', 'master_403')
        common.log('playdm: %s %s' % (e.reason, common.scrub(e.text)[:120]))
        common.notify('Dailymotion: %s' % dmresolve.text(e.reason, common.ui_language()))
        _resolve_fail()
        return
    # one variant playlist on dmcdn (best <= 1080p, fetched already, needs no headers): Kodi's own HLS plays it.
    # (The master needs Dailymotion-like headers and is refused now and then (E005), so it is not handed on.)
    li = common.make_listitem(p.get('name') or res.get('title') or 'Dailymotion', path=res['url'])
    li.setMimeType('application/vnd.apple.mpegurl')
    li.setContentLookup(False)
    xbmcplugin.setResolvedUrl(HANDLE, True, li)


def playurl(p):
    li = common.make_listitem(p.get('name') or 'Telegram', path=p['u'])
    li.setContentLookup(False)
    xbmcplugin.setResolvedUrl(HANDLE, True, li)


# ------------------------------------------------------------------ account
def account(_):
    """4.0.7: one clear screen - where the account stands on top, then what can be done, in groups"""
    try:
        st = rpc.call('status', timeout=30)
    except rpc.RPCError as exc:
        st = {'error': str(exc)}

    def head(text):
        add_dir('[COLOR gold][B]%s[/B][/COLOR]' % text, {'mode': 'noop'}, folder=False)
    err = str(st.get('error') or '')
    if st.get('authorized') and st.get('me'):
        add_dir(u'[COLOR limegreen]\u25cf %s[/COLOR]' % Lf(30060, st['me']['name']), {'mode': 'status'}, folder=False,
                plot=LT('acc_ok'))
        add_dir('    ' + L(30052), {'mode': 'logout'}, folder=False, plot=LT('acc_logout'))
    elif 'not_configured' in err:
        add_dir(u'[COLOR red]\u25cf %s[/COLOR]' % LT('acc_noapi'), {'mode': 'settings'}, folder=False, plot=L(30062))
    else:
        add_dir(u'[COLOR orange]\u25d0 %s[/COLOR]' % LT('acc_off'), {'mode': 'status'}, folder=False, plot=LT('acc_how'))
        head(LT('acc_choose'))
        add_dir('    1. ' + LT('acc_phone'), {'mode': 'login', 'how': 'phone'}, folder=False, plot=LT('acc_phone_plot'))
        add_dir('    2. ' + LT('acc_qr'), {'mode': 'login', 'how': 'qr'}, folder=False, plot=LT('acc_qr_plot'))
    head('Real-Debrid')
    try:
        rd = rpc.call('rd_status', timeout=20)
    except rpc.RPCError:
        rd = {}
    if rd.get('logged_in') and rd.get('username'):
        add_dir(u'    [COLOR limegreen]●[/COLOR] %s' % Lf(30173, rd['username'], rd.get('days', 0)),
                {'mode': 'rd_status'}, folder=False)
        add_dir('    ' + L(30174), {'mode': 'rd_logout'}, folder=False)
    elif rd.get('logged_in'):
        add_dir(u'    [COLOR red]● %s[/COLOR]' % common.scrub(rd.get('error') or '')[:60],
                {'mode': 'rd_login'}, folder=False)
    else:
        add_dir(u'    [COLOR orange]◐[/COLOR] ' + L(30175), {'mode': 'rd_login'}, folder=False)
    head('TorBox')                                                            # V10: the viewer's own key
    if _tb_key():
        add_dir(u'    [COLOR %s]●[/COLOR] TorBox' % ('limegreen' if common.setting_bool('tb_enabled') else 'orange'), {'mode': 'tb_status'}, folder=False)
        add_dir('    ' + _tb_text('out'), {'mode': 'tb_logout'}, folder=False)
    else:
        add_dir(u'    [COLOR orange]◐[/COLOR] ' + _tb_text('none'), {'mode': 'tb_login'}, folder=False)
    head(LT('acc_backup'))
    add_dir('    ' + L(30150), {'mode': 'config_export'}, folder=False)       # 3.3.4
    add_dir('    ' + L(30151), {'mode': 'config_import'}, folder=False)
    if xbmc.getCondVisibility('System.HasAddon(plugin.video.nova)'):  # 4.0.4: the hub's one screen for every service
        add_dir('    ' + L(30177), {'mode': 'hub_go', 'to': 'accounts'}, folder=False)
        add_dir('    ' + L(30178), {'mode': 'hub_go', 'to': 'backup'}, folder=False)
    head(LT('acc_tools'))
    add_dir('    ' + L(30053), {'mode': 'status'}, folder=False)
    add_dir('    ' + L(30054), {'mode': 'ai_test'}, folder=False)
    add_dir('    ' + L(30055), {'mode': 'clear_cache'}, folder=False)
    add_dir('    ' + L(30056), {'mode': 'reinstall'}, folder=False)
    end(cache=False, title=L(30007))


# ------------------------------------------------------------------ Real-Debrid login (3.3.4)
def rd_login(_):
    """RD's device login: the viewer opens real-debrid.com/device on any phone / computer and types the code."""
    try:
        d = rpc.call('rd_device_start', timeout=30)
    except rpc.RPCError as exc:
        xbmcgui.Dialog().ok('Real-Debrid', common.scrub(exc)[:200])
        return
    dlg = xbmcgui.DialogProgress()
    dlg.create('Real-Debrid', Lf(30176, d['url'], d['user_code']))
    end = time.time() + min(int(d.get('expires_in') or 600), 900)
    ok = False
    mon = xbmc.Monitor()
    try:
        while time.time() < end and not dlg.iscanceled():
            left = int(end - time.time())
            dlg.update(int(100 - 100.0 * left / max(1, d.get('expires_in') or 600)), Lf(30176, d['url'], d['user_code']))
            # 11.8.0: was xbmc.sleep - with the engine gone (Kodi closing) every poll failed quietly and this loop
            # went on for up to 15 minutes after Kodi asked the add-on to stop
            if mon.waitForAbort(max(2, int(d.get('interval') or 5))):
                break
            try:
                if rpc.call('rd_device_poll', device_code=d['device_code'], timeout=30).get('ok'):
                    ok = True
                    break
            except rpc.RPCError as exc:
                common.log('rd login poll: %s' % exc)
    finally:
        dlg.close()
    if ok:
        # 11.11.0: the sign-in is already stored; a failed account question (engine busy, network) ended the route with
        # a script-error notice and the menu was never refreshed. Now it is logged, and the menu refreshes either way
        try:
            st = rpc.call('rd_status', fresh=1, timeout=20)
            if st.get('error'):
                xbmcgui.Dialog().ok('Real-Debrid', common.scrub(st['error'])[:200])
            else:
                xbmcgui.Dialog().ok('Real-Debrid', Lf(30173, st.get('username', ''), st.get('days', 0)))
        except rpc.RPCError as exc:
            common.log('rd login: status after sign-in: %s' % common.scrub(exc)[:80])
        xbmc.executebuiltin('Container.Refresh')


def rd_logout(_):
    if xbmcgui.Dialog().yesno('Real-Debrid', L(30174) + '?'):
        rpc.call('rd_logout')
        xbmc.executebuiltin('Container.Refresh')


def rd_status(_):
    st = rpc.call('rd_status', fresh=1, timeout=20)
    if st.get('error'):
        xbmcgui.Dialog().ok('Real-Debrid', common.scrub(st['error'])[:200])
    else:
        xbmcgui.Dialog().ok('Real-Debrid', Lf(30173, st.get('username', ''), st.get('days', 0)))


# ------------------------------------------------------------------ TorBox (V10 TORBOX, torbox.py)
def _tb_text(code):
    from . import torbox
    return torbox.text(code, common.ui_language())


def _tb_key():
    return (common.setting('tb_token') or '').strip()


def _tb(key=None):
    from . import torbox
    return torbox.TorBox(key or _tb_key(), os.path.join(common.PROFILE, 'torbox_state.json'), log=common.log)


def _tb_show(key=None):
    """asks TorBox who this key belongs to -> '' or the error code; the answer is shown"""
    from . import torbox
    try:
        u = _tb(key).user()
    except torbox.TBError as exc:
        xbmcgui.Dialog().ok('TorBox', torbox.text(exc.code, common.ui_language()))
        return exc.code
    xbmcgui.Dialog().ok('TorBox', _tb_text('until') % (u['name'], u['until']))
    return ''


def tb_login(_):
    key = (xbmcgui.Dialog().input(_tb_text('key'), option=xbmcgui.ALPHANUM_HIDE_INPUT) or '').strip()
    if key and _tb_show(key) != 'tb_auth':
        common.set_setting('tb_token', key)
        common.set_setting('tb_enabled', 'true')
        xbmc.executebuiltin('Container.Refresh')


def tb_logout(_):
    if xbmcgui.Dialog().yesno('TorBox', _tb_text('out') + '?'):
        _tb().sweep(10 ** 12)                   # what this device added goes while the key is still here
        common.set_setting('tb_token', '')
        common.set_setting('tb_enabled', 'false')
        xbmc.executebuiltin('Container.Refresh')


def tb_status(_):
    _tb_show()


# ------------------------------------------------------------------ configuration file (3.3.4)
def _vfs_write(path, data):
    import xbmcvfs
    fh = xbmcvfs.File(path, 'w')
    try:
        ok = fh.write(bytearray(data))
    finally:
        fh.close()
    if not ok or not xbmcvfs.exists(path):
        raise IOError('write failed')
    st = xbmcvfs.Stat(path)
    if st.st_size() != len(data):
        raise IOError('written %d of %d bytes' % (st.st_size(), len(data)))


def _vfs_read(path):
    import xbmcvfs
    fh = xbmcvfs.File(path)
    try:
        return bytes(fh.readBytes())
    finally:
        fh.close()


def config_export(_):
    import base64
    dlg = xbmcgui.Dialog()
    # the file holds the Telegram login: the owner is told so, and offered a password, before anything is written
    if not dlg.yesno(common.ADDON_NAME, L(30152), nolabel=L(30153), yeslabel=L(30154)):
        return
    password = ''
    if dlg.yesno(common.ADDON_NAME, L(30155)):
        password = dlg.input(L(30156), option=xbmcgui.ALPHANUM_HIDE_INPUT)
        if not password:
            return
        if dlg.input(L(30157), option=xbmcgui.ALPHANUM_HIDE_INPUT) != password:
            dlg.ok(common.ADDON_NAME, L(30158))
            return
    folder = dlg.browse(3, L(30159), 'files')
    if not folder:
        return
    try:
        res = rpc.call('config_export', password=password, timeout=60)
        path = folder.rstrip('/\\') + ('\\' if '\\' in folder and '/' not in folder else '/') + res['name']
        _vfs_write(path, base64.b64decode(res['data']))
    except (rpc.RPCError, IOError, OSError) as exc:
        dlg.ok(common.ADDON_NAME, '%s\n%s' % (L(30160), common.scrub(exc)[:200]))
        return
    dlg.ok(common.ADDON_NAME, '%s\n%s\n%s' % (L(30161), path, L(30179)))        # 4.2: never the Telegram login (BUG-010)


def aio_save(_):
    """5.2: All in one, saved from this Kodi (merged with what the site / an app saved there)"""
    dlg = xbmcgui.Dialog()
    name = dlg.input(L(30962))
    pw = name and dlg.input(L(30963), option=xbmcgui.ALPHANUM_HIDE_INPUT)
    if not name or not pw:
        return
    if dlg.input(L(30963), option=xbmcgui.ALPHANUM_HIDE_INPUT) != pw:
        dlg.ok(L(30961), L(30158))
        return
    try:
        rpc.call('aio_save', name=name, password=pw, timeout=180)
    except rpc.RPCError as exc:
        msg = str(exc)
        dlg.ok(L(30961), L(30966) if 'aio_busy' in msg else L(30967) if 'aio_short' in msg else L(30968))
        return
    dlg.ok(L(30961), L(30970))


def aio(_):
    """5.1: All in one - one user name and password bring every account and key of the household (web/aio.js)"""
    if HANDLE >= 0:     # opened as a folder from TeleNova's menu: Kodi stays on that screen (no "error getting" folder)
        xbmcplugin.endOfDirectory(HANDLE, succeeded=False, updateListing=False, cacheToDisc=False)
    dlg = xbmcgui.Dialog()
    name = dlg.input(L(30962))
    if not name:
        return
    password = dlg.input(L(30963), option=xbmcgui.ALPHANUM_HIDE_INPUT)
    if not password:
        return
    bg = xbmcgui.DialogProgressBG()
    bg.create(L(30961), L(30964))
    try:
        rpc.call('aio_connect', name=name, password=password, timeout=180)
    except rpc.RPCError as exc:
        msg = str(exc)
        text = L(30965) if ('aio_none' in msg or 'wrong_password' in msg) else L(30966) if 'aio_busy' in msg else \
            L(30967) if 'aio_short' in msg else L(30968)
        bg.close()
        dlg.ok(L(30961), text)
        return
    bg.close()
    # Telegram: the login screen with its QR code - a device of the household that is open approves it by itself
    dlg.ok(L(30961), L(30969))
    xbmc.executebuiltin('RunPlugin(plugin://plugin.video.telescope/?mode=login&how=qr)')


def config_import(_):
    import base64
    from . import configio
    dlg = xbmcgui.Dialog()
    path = dlg.browse(1, L(30151), 'files', configio.EXT)
    if not path:
        return
    try:
        blob = _vfs_read(path)
        head = configio.header(blob)[0]
    except Exception:
        dlg.ok(common.ADDON_NAME, L(30164))
        return
    password = ''
    if head.get('encrypted'):
        password = dlg.input(L(30156), option=xbmcgui.ALPHANUM_HIDE_INPUT)
        if not password:
            return
    when = time.strftime('%d/%m/%Y %H:%M', time.localtime(int(head.get('created') or 0)))
    if not dlg.yesno(common.ADDON_NAME, Lf(30165, when)):
        return
    try:
        res = rpc.call('config_import', data=base64.b64encode(blob).decode('ascii'), password=password, timeout=120)
    except rpc.RPCError as exc:
        msg = str(exc)
        text = L(30166) if 'wrong_password' in msg else (L(30164) if ('damaged' in msg or 'not_a_config' in msg
                                                                      or 'unsupported' in msg) else msg[:200])
        dlg.ok(common.ADDON_NAME, text)
        return
    if res.get('authorized') and res.get('me'):
        dlg.ok(common.ADDON_NAME, '%s\n%s' % (L(30167), Lf(30060, res['me'].get('name') or '')))
    else:
        dlg.ok(common.ADDON_NAME, '%s\n%s' % (L(30167), L(30168)))
    xbmc.executebuiltin('Container.Refresh')


def hub_go(p):
    """4.0.4: the hub's services screen / setup backup, reachable from the engine's own account screen"""
    if p.get('to') == 'backup':
        xbmc.executebuiltin('RunPlugin(plugin://plugin.video.nova/?a=svc&do=backup)')
    else:
        xbmc.executebuiltin('ActivateWindow(Videos,plugin://plugin.video.nova/?a=accounts,return)')


def _rpc_text(exc):
    """6.5.1: an engine failure in the viewer's words, or '' for one that has no fixed text. "Still starting" and
    "no answer in time" used to be shown as "the service is not running, restart Kodi"."""
    msg = str(exc)
    if 'not_configured' in msg or 'no_backend' in msg:
        return L(30062)
    if 'service_starting' in msg:
        return LT('starting')
    if 'service_down' in msg:
        return L(30064)
    if msg == 'timeout' or msg.startswith('TimeoutError'):
        return LT('rpc_timeout')
    return ''


def _rpc_fail(exc):
    msg = str(exc)
    text = _rpc_text(exc)
    if text:
        xbmcgui.Dialog().ok(common.ADDON_NAME, text)
    elif 'authoriz' in msg.lower() or 'AuthKey' in msg:
        xbmcgui.Dialog().ok(common.ADDON_NAME, L(30063))
    else:
        common.notify(msg[:200])
    end()


class QRWindow(xbmcgui.WindowDialog):
    """4.2.9: the login QR is drawn on this device (qr.py). It used to be a picture from an outside QR service, which
    received the login token itself."""
    _seq = [0]

    def __init__(self, qr_url):
        super(QRWindow, self).__init__()
        import os
        from . import qr
        QRWindow._seq[0] += 1
        # a new name for each token: Kodi keeps a picture it has shown under its path
        self.img = os.path.join(common.PROFILE, 'login_qr_%d_%d.png' % (int(time.time()), QRWindow._seq[0]))
        try:
            qr.write_png(qr.encode(qr_url, 'M'), self.img, scale=10, border=4)
        except Exception as exc:
            common.log('login QR: %s' % type(exc).__name__)
        self.addControl(xbmcgui.ControlImage(390, 100, 500, 500, self.img))
        self.addControl(xbmcgui.ControlLabel(140, 605, 1000, 50, L(30061), alignment=2))
        self.closed = False
        # touch and mouse have no Back key
        self.btn = xbmcgui.ControlButton(540, 660, 200, 48, xbmc.getLocalizedString(15067) or 'Close', alignment=6)
        self.addControl(self.btn)
        self.setFocus(self.btn)

    def onControl(self, control):
        if control == self.btn:
            self.closed = True
            self.close()

    def close(self):
        super(QRWindow, self).close()
        try:
            import os
            os.remove(self.img)                     # the picture holds a login token: it is not kept
        except Exception:
            pass

    def onAction(self, action):
        if action.getId() in (9, 10, 92, 216, 247, 257, 275, 61467, 61448):
            self.closed = True
            self.close()


QR_LOGIN_WAIT = 180


def _qr_login():
    """6.5.1: the QR login always ends in ONE definite state, said to the viewer: logged in, the two-step
    password, a refusal with its reason, "the code expired", or closed by the viewer. The window and the picture
    with the login token never stay behind, and the engine is told when the login was given up.
    -> True (logged in) | False"""
    win = None
    cancel = False                      # the engine still holds a login that nobody waits for
    try:
        res = rpc.call('qr_start') or {}
        if not res.get('url'):
            _login_error(res if res.get('error') else {'error': 'network'})
            return False
        cancel = True
        win = QRWindow(res['url'])
        win.show()
        state, r = 'expired', {}
        deadline = time.time() + QR_LOGIN_WAIT
        while time.time() < deadline:
            if win.closed:
                state = 'closed'
                break
            r = rpc.call('qr_wait', timeout=30) or {}
            if r.get('ok'):
                state = 'ok'
                break
            if r.get('password'):
                state = 'password'
                break
            if r.get('url'):
                win.close()
                win = QRWindow(r['url'])
                win.show()
            elif r.get('error') == 'network':
                # a passing network drop: the engine keeps the QR login (tgclient._qr_settle),
                # so keep waiting until the deadline instead of giving it up
                pause = time.time() + 2
                while time.time() < min(pause, deadline) and not win.closed:
                    time.sleep(0.2)
            elif r.get('error'):
                state = 'error'
                break
        if win.closed and state == 'expired':
            state = 'closed'
        win.close()
        win = None
        if state in ('ok', 'password'):
            cancel = False              # the engine has finished its QR login by itself
        if state == 'ok':
            return True
        if state == 'password':
            return _password(r.get('hint') or '')
        if state == 'error':
            _login_error(r)
        elif state == 'expired':
            xbmcgui.Dialog().ok(common.ADDON_NAME, LT('qr_expired'))
        return False
    except rpc.RPCError:
        cancel = False                  # the engine does not answer: nothing to tell it
        raise
    finally:
        if win is not None:
            win.close()
        if cancel:
            try:
                rpc.call('qr_cancel', timeout=10)
            except rpc.RPCError:
                pass


def login(p):
    try:
        ok = _qr_login() if p.get('how') == 'qr' else _phone_login()
        if ok:
            try:
                st = rpc.call('status', timeout=30) or {}
            except rpc.RPCError:
                st = {}                 # logged in all the same: the name is only for the greeting
            common.notify(Lf(30060, ((st.get('me')) or {}).get('name') or ''))
            xbmc.executebuiltin('Container.Refresh')
    except rpc.RPCError as exc:
        xbmcgui.Dialog().ok(common.ADDON_NAME, _rpc_text(exc) or str(exc)[:300])


# 4.0.6: the login by phone, one clear step after another (resources/lib/tgauth.py explains why)
LOGIN_TEXT = {
    'phone': (u'מספר הטלפון של חשבון הטלגרם (למשל 0541234567 או ‎+972541234567)',
              'The phone number of the Telegram account (e.g. +972541234567)',
              u'Номер телефона аккаунта Telegram (например +972541234567)'),
    'phone_invalid': (u'המספר לא תקין. הקלידו את המספר המלא, למשל 0541234567.', 'That is not a valid number. Type the whole number, e.g. +972541234567.',
                      u'Неверный номер. Введите номер полностью, например +972541234567.'),
    'phone_banned': (u'טלגרם חסם את המספר הזה.', 'Telegram has banned this number.', u'Telegram заблокировал этот номер.'),
    'phone_unknown': (u'אין חשבון טלגרם עם המספר הזה.', 'There is no Telegram account with this number.', u'Аккаунта Telegram с этим номером нет.'),
    'api_invalid': (u'ה-API ID / API hash בהגדרות ההרחבה לא תקינים.', 'The API ID / API hash in the add-on settings are not valid.',
                    u'API ID / API hash в настройках дополнения неверны.'),
    'flood': (u'טלגרם חסם זמנית בקשות קוד למספר הזה (יותר מדי ניסיונות).\nאפשר לנסות שוב בעוד %s.\nכניסה עם קוד QR לא מושפעת מהחסימה.',
              'Telegram has temporarily blocked code requests for this number (too many attempts).\nTry again in %s.\nThe QR code login is not affected.',
              u'Telegram временно заблокировал запросы кода для этого номера (слишком много попыток).\nПовторите через %s.\nВход по QR-коду не затронут.'),
    'network': (u'אין תשובה מטלגרם. בדקו את החיבור לאינטרנט ונסו שוב.', 'No answer from Telegram. Check the internet connection and try again.',
                u'Нет ответа от Telegram. Проверьте интернет и повторите.'),
    'other': (u'טלגרם דחה את הבקשה (%s).', 'Telegram refused the request (%s).', u'Telegram отклонил запрос (%s).'),
    'via_app': (u'שלב 2 מתוך 3: הקוד נשלח לאפליקציית טלגרם במכשיר אחר שלך.\nפתחו את טלגרם בטלפון - ההודעה מגיעה מהצ\'אט "Telegram".',
                'Step 2 of 3: the code was sent to the Telegram app on your other device.\nOpen Telegram on the phone - the message is in the chat "Telegram".',
                u'Шаг 2 из 3: код отправлен в приложение Telegram на другом устройстве.\nОткройте Telegram - сообщение в чате «Telegram».'),
    'via_sms': (u'שלב 2 מתוך 3: הקוד נשלח בהודעת SMS למספר %s.', 'Step 2 of 3: the code was sent by SMS to %s.', u'Шаг 2 из 3: код отправлен по SMS на %s.'),
    'via_call': (u'שלב 2 מתוך 3: הקוד יימסר בשיחת טלפון למספר %s.', 'Step 2 of 3: the code comes in a phone call to %s.', u'Шаг 2 из 3: код придёт звонком на %s.'),
    'via_email': (u'שלב 2 מתוך 3: הקוד נשלח לכתובת האימייל של החשבון.', 'Step 2 of 3: the code was sent to the account\'s e-mail.', u'Шаг 2 из 3: код отправлен на e-mail аккаунта.'),
    'via_other': (u'שלב 2 מתוך 3: טלגרם שלח קוד כניסה.', 'Step 2 of 3: Telegram sent a login code.', u'Шаг 2 из 3: Telegram отправил код.'),
    'same_code': (u'(הקוד שנשלח קודם עדיין בתוקף - לא נשלח קוד חדש)', '(the code sent before is still valid - no new code was sent)',
                  u'(прежний код ещё действует - новый не отправлен)'),
    'code': (u'קוד הכניסה מטלגרם', 'The login code from Telegram', u'Код входа из Telegram'),
    'code_invalid': (u'הקוד שגוי. הקלידו אותו שוב - אותו קוד עדיין בתוקף.', 'Wrong code. Type it again - the same code is still valid.',
                     u'Неверный код. Введите снова - тот же код ещё действует.'),
    'code_expired': (u'תוקף הקוד פג. יישלח קוד חדש.', 'The code has expired. A new one will be sent.', u'Срок кода истёк. Будет отправлен новый.'),
    'no_code': (u'לא הוקלד קוד. מה לעשות?', 'No code was typed. What now?', u'Код не введён. Что дальше?'),
    'retype': (u'להקליד את הקוד', 'Type the code', u'Ввести код'),
    'resend': (u'לשלוח את הקוד בדרך אחרת (SMS / שיחה)', 'Send the code another way (SMS / call)', u'Отправить код иначе (SMS / звонок)'),
    'cancel': (u'ביטול', 'Cancel', u'Отмена'),
    'too_early': (u'אפשר לבקש דרך אחרת רק בעוד %s.', 'Another way can be asked for only in %s.', u'Другой способ можно запросить через %s.'),
    'no_more_ways': (u'טלגרם לא מציע דרך אחרת לקוד הזה.', 'Telegram offers no other way for this code.', u'Telegram не предлагает другого способа.'),
    'password': (u'שלב 3 מתוך 3: סיסמת האימות הדו-שלבי של טלגרם', 'Step 3 of 3: the Telegram two-step verification password',
                 u'Шаг 3 из 3: пароль двухэтапной проверки Telegram'),
    'hint': (u'רמז: %s', 'Hint: %s', u'Подсказка: %s'),
    'password_invalid': (u'הסיסמה שגויה. נסו שוב.', 'Wrong password. Try again.', u'Неверный пароль. Повторите.'),
    'acc_ok': (u'החשבון מחובר. הקישורים מגיעים מהערוצים, הקבוצות והבוטים של החשבון הזה.', 'The account is connected. Links come from the channels, groups and bots of this account.', u'Аккаунт подключён. Ссылки берутся из его каналов, групп и ботов.'),
    'acc_logout': (u'מנתק את המכשיר הזה מהחשבון. שאר המכשירים שלך לא מושפעים.', 'Disconnects this device from the account. Your other devices are not affected.', u'Отключает это устройство от аккаунта. Другие устройства не затронуты.'),
    'acc_noapi': (u'חסרים API ID / API hash - לחצו לפתיחת ההגדרות', 'API ID / API hash are missing - press to open the settings', u'Нет API ID / API hash - нажмите, чтобы открыть настройки'),
    'acc_off': (u'לא מחובר לטלגרם', 'Not connected to Telegram', u'Telegram не подключён'),
    'acc_how': (u'בחרו אחת משתי דרכי ההתחברות שלמטה. מתחברים פעם אחת בלבד.', 'Choose one of the two ways below. You log in once only.', u'Выберите один из двух способов ниже. Вход выполняется один раз.'),
    'acc_choose': (u'התחברות - בחרו דרך אחת', 'Log in - choose one way', u'Вход - выберите способ'),
    'acc_phone': (u'מספר טלפון  \u2190  קוד מאפליקציית טלגרם  \u2190  אימות דו-שלבי', 'Phone number  >  code from the Telegram app  >  two-step verification', u'Номер телефона  >  код из Telegram  >  двухэтапная проверка'),
    'acc_phone_plot': (u'שלב 1: מקלידים את מספר הטלפון.\nשלב 2: טלגרם שולח קוד לאפליקציה במכשיר אחר שלכם (או ב-SMS) - מקלידים אותו כאן. טעיתם? מקלידים שוב, אותו קוד נשאר בתוקף.\nשלב 3: אם לחשבון יש סיסמת אימות דו-שלבי - מקלידים אותה.', 'Step 1: type the phone number.\nStep 2: Telegram sends a code to the app on your other device (or by SMS) - type it here. A mistake? Type it again, the same code stays valid.\nStep 3: if the account has a two-step verification password - type it.', u'Шаг 1: введите номер телефона.\nШаг 2: Telegram отправит код в приложение на другом устройстве (или по SMS) - введите его. Ошиблись? Введите снова, код остаётся действительным.\nШаг 3: если у аккаунта есть пароль двухэтапной проверки - введите его.'),
    'acc_qr': (u'קוד QR - סורקים מהטלפון (הכי מהיר, בלי הקלדה)', 'QR code - scan it with the phone (fastest, no typing)', u'QR-код - сканируйте телефоном (быстрее всего)'),
    'acc_qr_plot': (u'על המסך יופיע קוד QR. בטלפון: טלגרם \u2190 הגדרות \u2190 מכשירים \u2190 קישור מכשיר, וסורקים. אם לחשבון יש סיסמת אימות דו-שלבי תתבקשו להקליד אותה.', 'A QR code appears on the screen. On the phone: Telegram > Settings > Devices > Link Desktop Device, and scan it. If the account has a two-step verification password you will be asked for it.', u'На экране появится QR-код. В телефоне: Telegram > Настройки > Устройства > Подключить устройство. Если есть пароль двухэтапной проверки, его нужно будет ввести.'),
    'acc_backup': (u'הגדרות וגיבוי', 'Settings and backup', u'Настройки и копии'),
    'acc_tools': (u'כלים', 'Tools', u'Инструменты'),
    'tries': (u'יותר מדי ניסיונות. התחילו את הכניסה מחדש.', 'Too many tries. Start the login again.', u'Слишком много попыток. Начните вход заново.'),
    # 6.5.1: every ending of connect / login has its own words
    'starting': (u'מנוע הטלגרם עדיין עולה. נסו שוב בעוד רגע.', 'The Telegram engine is still starting. Try again in a moment.',
                 u'Модуль Telegram ещё запускается. Повторите через минуту.'),
    'rpc_timeout': (u'טלגרם לא ענה בזמן. בדקו את החיבור לאינטרנט ונסו שוב.', 'Telegram did not answer in time. Check the internet connection and try again.',
                    u'Telegram не ответил вовремя. Проверьте интернет и повторите.'),
    'qr_expired': (u'הקוד לא נסרק בזמן ופג תוקפו. בחרו שוב "כניסה עם קוד QR" כדי לקבל קוד חדש.',
                   'The code was not scanned in time and has expired. Choose the QR login again for a new code.',
                   u'Код не был отсканирован вовремя и истёк. Выберите вход по QR-коду ещё раз.'),
}


def LT(key):
    return LOGIN_TEXT[key][{'he': 0, 'ru': 2}.get(common.ui_language(), 1)]


def _login_error(res):
    """the engine's refusal in the viewer's words"""
    from . import tgauth
    err = res.get('error') or 'other'
    if err == 'flood':
        text = LT('flood') % tgauth.wait_text(res.get('wait'), common.ui_language())
    elif err == 'too_early':
        text = LT('too_early') % tgauth.wait_text(res.get('wait'), common.ui_language())
    elif err in LOGIN_TEXT and '%s' not in LT(err):
        text = LT(err)
    else:
        text = LT('other') % (res.get('detail') or err)
    xbmcgui.Dialog().ok(common.ADDON_NAME, text)


def _mask_phone(number):
    return number[:4] + u'•' * max(0, len(number) - 6) + number[-2:] if len(number) > 6 else number


def _phone_login():
    """number -> code (typed again as often as needed, never asked for twice) -> two-step password"""
    from . import tgauth
    dlg = xbmcgui.Dialog()
    phone = dlg.input(LT('phone'), common.setting('phone'), type=xbmcgui.INPUT_ALPHANUM)
    if not phone:
        return False
    number = tgauth.normalize_phone(phone)
    if not number:
        dlg.ok(common.ADDON_NAME, LT('phone_invalid'))
        return False
    common.set_setting('phone', number)
    sent = rpc.call('send_code', phone=number, timeout=60)
    if not sent.get('sent'):
        _login_error(sent)
        return False
    for _ in range(3):                     # a code that expired is asked for again, at most twice
        where = LT('via_' + (sent.get('via') or 'other'))
        if '%s' in where:
            where = where % _mask_phone(number)
        if sent.get('reused'):
            where += '\n' + LT('same_code')
        dlg.ok(common.ADDON_NAME, where)
        res = _type_code(dlg)
        if res is None:
            return False
        if res.get('ok'):
            return True
        if res.get('password'):
            return _password(res.get('hint') or '')
        if res.get('resent'):
            sent = res['resent']
            continue
        if res.get('error') == 'code_expired':
            dlg.ok(common.ADDON_NAME, LT('code_expired'))
            sent = rpc.call('send_code', phone=number, again=True, timeout=60)
            if not sent.get('sent'):
                _login_error(sent)
                return False
            continue
        _login_error(res)
        return False
    dlg.ok(common.ADDON_NAME, LT('tries'))
    return False


def _type_code(dlg):
    """-> the engine's answer to a typed code; {'resent': info} when another delivery was asked for; None = cancelled"""
    for _ in range(6):
        code = dlg.input(LT('code'), type=xbmcgui.INPUT_NUMERIC)
        if not code:
            pick = dlg.select(LT('no_code'), [LT('retype'), LT('resend'), LT('cancel')])
            if pick == 0:
                continue
            if pick == 1:
                again = rpc.call('resend_code', timeout=60)
                if again.get('sent'):
                    return {'resent': again}
                _login_error(again)
                continue
            return None
        res = rpc.call('sign_in', code=code, timeout=60)
        if res.get('error') == 'code_invalid':
            dlg.ok(common.ADDON_NAME, LT('code_invalid'))
            continue
        return res
    return {'error': 'other', 'detail': 'too many tries'}


def _password(hint=''):
    dlg = xbmcgui.Dialog()
    for _ in range(5):
        head = LT('password') + (('  -  ' + LT('hint') % hint) if hint else '')
        pw = dlg.input(head, option=xbmcgui.ALPHANUM_HIDE_INPUT)
        if not pw:
            return False
        res = rpc.call('sign_in_password', password=pw, timeout=60)
        if res.get('ok'):
            return True
        if res.get('error') == 'password_invalid':
            hint = res.get('hint') or hint
            dlg.ok(common.ADDON_NAME, LT('password_invalid'))
            continue
        _login_error(res)
        return False
    dlg.ok(common.ADDON_NAME, LT('tries'))
    return False


def logout(_):
    if xbmcgui.Dialog().yesno(common.ADDON_NAME, L(30052) + '?'):
        try:
            rpc.call('logout')
        except rpc.RPCError as exc:         # 6.5.1: was a Kodi script error (Telegram unreachable, engine restarting)
            xbmcgui.Dialog().ok(common.ADDON_NAME, _rpc_text(exc) or LT('other') % str(exc)[:120])
            xbmc.executebuiltin('Container.Refresh')
            return
        common.notify(L(30066))
        xbmc.executebuiltin('Container.Refresh')


def status(_):
    try:
        st = rpc.call('status', timeout=30)
    except rpc.RPCError as exc:
        st = {'error': str(exc)}
    lines = ['%s %s' % (common.ADDON_NAME, common.ADDON_VERSION), 'Kodi %d' % common.KODI_MAJOR]
    for k in ('connected', 'authorized', 'telemedia_bridge', 'stremio_servers', 'deps', 'crypto', 'ai', 'tmdb', 'error'):
        if k in st:
            lines.append('%s: %s' % (k, st[k]))
    if st.get('me'):
        lines.append('user: %s (@%s) premium=%s' % (st['me']['name'], st['me'].get('username'), st['me'].get('premium')))
    if st.get('versions'):
        lines.append('modules: %s' % ', '.join('%s %s' % kv for kv in st['versions'].items()))
    if st.get('stream'):
        s = st['stream']
        lines.append('stream: %.1f MB/s avg, cache %d MB, hits %d / miss %d' % (
            s['speed'] / 1048576.0, s['cached_mb'], s['hits'], s['miss']))
    if _cover_text(st.get('cover')):
        lines.append(_cover_text(st.get('cover')))
    pool = st.get('pool') or {}
    if pool:
        lines.append(Lf(32152, pool.get('archived', 0), pool.get('rest', 0), pool.get('off', 0)))
        if pool.get('day'):
            lines.append(L(32153))
    xbmcgui.Dialog().textviewer(common.ADDON_NAME, '\n'.join(lines))


def _cover_text(c):
    """'Telegram sources asked: N of M, K skipped (no access a, error b)' or ''"""
    if not c or not c.get('total'):
        return ''
    why = c.get('why') or {}
    text = Lf(32138, c.get('asked', 0), c['total'], c.get('skipped', 0), why.get('no_access', 0), why.get('error', 0))
    return text + ('\n' + Lf(32154, c['bots_left']) if c.get('bots_left') else '')


def ai_test(_):
    try:
        r = rpc.call('ai_test', timeout=90)
        rows = r.get('providers') or {}
        if not rows:                       # 6.7: every provider with a key is tested, Gemini and Claude
            text = 'FAILED: %s' % (r.get('error') or 'no key')
        else:
            text = '\n'.join('%s: %s - %s' % ({'gemini': 'Gemini', 'claude': 'Claude'}.get(k, k),
                                                'OK' if v.get('ok') else 'FAILED', v.get('detail') or '')
                               for k, v in rows.items())
        xbmcgui.Dialog().ok('AI', text)
    except rpc.RPCError as exc:
        xbmcgui.Dialog().ok('AI', 'FAILED: %s' % exc)


def clear_cache(_):
    rpc.call('clear_cache')
    common.notify(L(30065))


def reinstall(_):
    dlg = xbmcgui.DialogProgressBG()
    dlg.create(common.ADDON_NAME, L(30900))
    try:
        rpc.call('reinstall_deps', timeout=300)
        common.notify(L(30065))
    except rpc.RPCError as exc:
        xbmcgui.Dialog().ok(common.ADDON_NAME, str(exc))
    finally:
        dlg.close()


# ------------------------------------------------------------------ playback
def _ui_lang():
    try:
        return (xbmc.getLanguage(xbmc.ISO_639_1) or 'en').lower()
    except Exception:
        return 'en'


def _merged_on():
    from . import rankv10
    return rankv10.on(common.setting('link_v10_rank_v10', ''))


def _one_kind(s):
    return 'all'


def _rec_badge(s):
    try:
        if s.get('rk') and _merged_on():         # V10 P10: why the row stands here (the number is of the old order)
            from . import linkcore
            lang = _ui_lang()[:2]
            return DOT.join('[B]%s[/B]' % x for x in linkcore.why_text(s['rk'], 'he' if lang == 'iw' else lang))
        from . import recommend
        return recommend.badge(s, _ui_lang())
    except Exception:
        return ''


def _source_label(s):
    """First line of a source row: what you get (quality, picture, languages), how big, and whether the link was
    tested. 3.3.3: colour by quality, real data read from the file marked with a tick."""
    parts = []
    rec = _rec_badge(s)                      # 5.0: how much this link is recommended, 0-100 %, first in the row
    if rec:
        parts.append(rec)
    if s.get('chiko'):
        parts.append('[COLOR gold]%s[/COLOR]' % L(30009))
    parts.append(_q_tag(s.get('quality')))
    tech = [str(x) for x in [s.get('codec'), 'HDR' if s.get('hdr') else '', (s.get('source') or '').upper()] if x]
    if tech:
        parts.append(' '.join(tech))
    tags = _lang_tags(s)
    if tags:
        parts.append('[COLOR cyan]%s[/COLOR]' % ' / '.join(tags))
    parts.append(common.human_size(s.get('size')))
    if s.get('duration'):
        parts.append(common.human_duration(s['duration']))
    parts.append(_status_tag(s))
    if s.get('loose'):
        parts.append('[COLOR orange]%s ?[/COLOR]' % L(30133))
    elif s.get('match') and s.get('rec') is None:      # the recommendation already counts the match
        parts.append('[COLOR FF8D99AE]%s %d%%[/COLOR]' % (L(30133), s['match']))
    if s.get('ai') and s['ai'].get('match'):
        parts.append('[COLOR violet]%s %d%%[/COLOR]' % (L(30097), int(s['ai'].get('confidence', 0) * 100)))
    return DOT.join(parts)


def _source_line2(s):
    """Second line: where it comes from (bot / channel / group and its name), then the file name."""
    where = _where(s)
    if s.get('via_bot') and s.get('chat_kind') != 'bot':
        where = '%s @%s' % (L(30137), s['via_bot'])
    if s.get('backend') == 'rd':
        where = s.get('chat_title') or 'Real-Debrid'
    return DOT.join(x for x in [_notgood_tag(s), where, s.get('file') or ''] if x)


def _checks_text(stats):
    ch = (stats or {}).get('checks') or {}
    if not ch.get('tested'):
        return ''
    return Lf(30136, ch.get('tested', 0), ch.get('ok', 0), ch.get('dead', 0) + ch.get('wrong', 0))


LAST_EARLY = None


def _prec(stage, extra=''):
    """V10: a fact for the timing record only (tnperfrec.py - off by default); no log line"""
    try:
        from . import tnperfrec
        tnperfrec.note(stage, extra)
    except Exception:
        pass


def _perf(stage, extra=''):
    """6.7.5: one [TN-PERF] line in the Kodi log (tnperf.py); never in the way of what it measures"""
    try:
        from . import tnperf
        tnperf.mark(stage, extra)
    except Exception:
        pass


def _warm(s):
    """6.7.5 (D3): asks the engine to fetch the first and last chunks of a Telegram row now (answers at once,
    costs nothing when asked twice). Direct links and Real-Debrid rows have nothing to warm."""
    try:
        if not s or s.get('url') or s.get('backend') not in (None, 'tg') or s.get('chat_id') is None:
            return False
        rpc.call('warm', chat=s['chat_id'], msg=s['msg_id'], timeout=3)
        return True
    except Exception:
        return False


def _tested_rows(job_id, early):
    """6.7.5 (D1): the list was shown before the link test. When the test has finished by the time a row is
    pressed, its results are used for the chain (nextlink.merge_tested); otherwise the early rows as they are."""
    try:
        st = rpc.call('find_status', job=job_id, timeout=5)
    except Exception:
        return early
    if not st.get('done') or st.get('error'):
        return early
    from . import nextlink
    return nextlink.merge_tested(early, st.get('result') or [])


def _wait_job(job_id, title, early=False):
    """early: 6.7.1 - return the matched rows as soon as the service publishes them (before the link test);
    LAST_EARLY then names the job, which goes on testing."""
    global LAST_STATS, LAST_EARLY
    LAST_EARLY = None
    dlg = xbmcgui.DialogProgress()
    dlg.create(common.ADDON_NAME, '%s\n%s' % (L(30070), title))
    try:
        while True:
            st = rpc.call('find_status', job=job_id, timeout=30)
            dlg.update(int(st.get('progress') or 0), '%s\n%s' % (title, L(STAGES.get(st.get('stage'), 30070))))
            if early and not st.get('done') and st.get('partial'):
                LAST_STATS = st.get('stats') or {}
                LAST_EARLY = job_id
                _perf('list_partial', 'rows=%d' % len(st['partial']))
                return st['partial']
            if st.get('done'):
                if st.get('error'):
                    raise rpc.RPCError(st['error'])
                LAST_STATS = st.get('stats') or {}
                _perf('list_full', 'rows=%d' % len(st.get('result') or []))
                return st.get('result') or []
            if dlg.iscanceled():
                rpc.call('find_cancel', job=job_id)
                return None
            xbmc.sleep(100)         # 6.7.5 (D9): was 200 - the list opens up to 0.1 s sooner
    finally:
        dlg.close()


def play(p):
    target = {'type': p.get('type'), 'title': p.get('title'), 'year': int(p['year']) if p.get('year') else None,
              'tmdb': p.get('tmdb'), 'imdb': p.get('imdb'), 'refresh': bool(p.get('refresh'))}
    if p.get('_all'):
        target['all'] = True        # 6.7.3: "show hidden (N)" was pressed - the list without "only good links"
    title = target['title'] or ''
    _perf('click', 'play')
    autoplay = common.setting_bool('autoplay', False) and not p.get('select')
    if p.get('type') == 'tv':
        target.update(season=int(p['season']), episode=int(p['episode']), episode_runtime=int(p.get('ert') or 0))
        title = '%s S%02dE%02d' % (title, target['season'], target['episode'])
    try:
        job = rpc.call('find_start', target=target)
        # 6.7.5 (D1): the picker opens with the matched rows as soon as the engine has them - the link test goes
        # on behind it (the rows say "not tested"; a link that fails is followed by the next one, _play_chain).
        # Auto-play still waits for the test: it needs a tested first row.
        sources = _wait_job(job, title, early=not autoplay)
    except rpc.RPCError as exc:
        _rpc_fail_play(exc)
        return
    early_job = job if LAST_EARLY == job else None
    if sources is None:
        return _resolve_fail()
    if not sources:
        st = LAST_STATS
        links = st.get('bot_join') or []
        if links and not p.get('_joined'):
            # 3.3.3: a bot has the title but wants a channel joined first - one question instead of a dead end
            names = ', '.join(x.split('/')[-1] for x in links[:3])
            if xbmcgui.Dialog().yesno(common.ADDON_NAME, Lf(30125, names)):
                for link in links[:3]:
                    try:
                        rpc.call('join', link=link)
                    except rpc.RPCError as exc:
                        common.notify(str(exc)[:150])
                return play(dict(p, refresh='1', _joined='1'))
        why = L(30100) if not st.get('raw') else Lf(30101, st.get('raw', 0))
        asked = ', '.join(b['bot'] for b in st.get('bots') or [])
        if asked:
            why += '\n%s: %s' % (L(30110), asked)
        if _cover_text(st.get('cover')):
            why += '\n' + _cover_text(st.get('cover'))
        xbmcgui.Dialog().ok(common.ADDON_NAME, '%s\n%s\n%s' % (L(30078), title, why))
        return _resolve_fail()
    from . import recommend, srcgroups
    everything = sources
    # V10 P10 (flag rank_v10): the service ranked every source together - one list, not one per source
    merged = _merged_on() and any(s.get('rk') for s in everything)
    by, top = (_one_kind, 8) if merged else (recommend.kind, srcgroups.TOP)
    # 6.7.6: Telegram, Real-Debrid, then the other sources - and the chain of "next links" walks in that order
    sources = srcgroups.ordered(recommend.only(everything, _hidden_kinds()), by)
    _warm(next((s for s in sources if s.get('backend') in (None, 'tg') and not s.get('url')), None))
    # auto-play is decided by the best-ranked row (before the regrouping), as before 6.7.6
    ranked = recommend.only(everything, _hidden_kinds())
    best = ranked[0] if ranked else None
    choice = next((i for i, s in enumerate(sources) if s is best), 0)
    if not autoplay or best is None or best.get('probe') != 'ok':
        opened = srcgroups.parse(p.get('_x'))        # the groups the viewer opened ("show N more from ...")
        pre = -1
        while True:
            sources = srcgroups.ordered(recommend.only(everything, _hidden_kinds()), by)
            kinds = recommend.kinds(everything)
            items = []
            if len(kinds) > 1:          # 6.1.3: the first row filters the list by source
                li = common.make_listitem('[COLOR gold]%s[/COLOR]' % Lf(30971, _kinds_text(kinds, _hidden_kinds())), L(30972))
                li.setArt({'icon': 'DefaultAddonsSearch.png', 'thumb': 'DefaultAddonsSearch.png'})
                items.append(li)
            base = len(items)
            # 6.7.6: the 3 best links of each source; the rest of a source behind its own clear row
            entries = srcgroups.view(sources, by, opened, top)
            for what, kind, val in entries:
                if what == 'row':
                    li = common.make_listitem(_source_label(val), _source_line2(val))
                    li.setArt({'icon': common.ICON, 'thumb': common.ICON})
                else:
                    li = _group_item(what, kind, val)
                items.append(li)
            # 6.7.3: the rows "only good links" left out are one press away, with the reasons they were left out
            hid_n, hid_why = (0, []) if p.get('_all') else recommend.hidden_info(LAST_STATS)
            hid_at = -1
            if hid_n:
                li = common.make_listitem('[COLOR FF9AA3B2]%s[/COLOR]' % Lf(30976, hid_n), _hidden_text(hid_why))
                li.setArt({'icon': 'DefaultAddonsSearch.png', 'thumb': 'DefaultAddonsSearch.png'})
                hid_at = len(items)
                items.append(li)
            head = '%s - %d %s' % (L(30079), len(sources), L(30083))
            checks = _checks_text(LAST_STATS)
            if checks:
                head += DOT + checks
            choice = xbmcgui.Dialog().select(head, items, preselect=pre, useDetails=True)
            if choice < 0:
                return _resolve_fail()
            if choice == hid_at:
                return play(dict(p, _all='1', select='1', _x=srcgroups.dump(opened)))
            if len(kinds) > 1 and choice == 0:
                _choose_kinds(kinds)
                pre = 0
                continue
            what, kind, val = entries[choice - base]
            if what != 'row':               # "show N more from ..." / "show fewer": the same list, the group toggled
                opened = srcgroups.toggle(opened, kind)
                at = srcgroups.focus_at(srcgroups.view(sources, by, opened, top), kind, top)
                pre = base + at if at >= 0 else -1
                continue
            choice = next(i for i, s in enumerate(sources) if s is val)
            break
    from . import linkcore
    want = linkcore.want_from(target, p.get('type') == 'movie')

    def item(path):
        li = common.make_listitem(title, path=path)
        info = {'title': p.get('title'), 'year': target.get('year'),
                'mediatype': 'movie' if p.get('type') == 'movie' else 'episode'}
        if p.get('type') == 'tv':
            info.update(tvshowtitle=p.get('title'), season=target['season'], episode=target['episode'])
        common.set_video_info(li, info)
        li.setContentLookup(False)
        return li
    _perf('picked', 'row=%d of %d' % (choice + 1, len(sources)))
    if 0 <= choice < len(sources):
        _warm(sources[choice])
    if early_job:
        sources = _tested_rows(early_job, sources)
    _play_chain(sources, choice, want, item)


class _StartWatch(xbmc.Player):
    """what became of the link that was handed to Kodi: 'ok' (picture / sound started), 'error' (Kodi could not
    play it), 'stopped' (it ended or the viewer stopped it before it started), '' (nothing known yet)"""

    def __init__(self):
        xbmc.Player.__init__(self)
        self.state = ''

    def onAVStarted(self):
        self.state = 'ok'
        _perf('av_started')

    def onPlayBackError(self):
        self.state = 'error'
        _prec('pb_error', 'player')

    def onPlayBackStopped(self):
        self.state = self.state or 'stopped'

    def onPlayBackEnded(self):
        self.state = self.state or 'stopped'


RD_PLAY_TIMEOUT = 10    # 7.0.1: rd_resolve at Play (was 40)
PLAY_START_WAIT = 4     # 7.0.1: seconds Play waits for an engine still starting before the next link
START_WAIT = 12         # 7.0.3 (K1): was 45 - the local server now fails a start in 4 s, this is the last net
RANGE_CHECK_S = 2       # 7.0.3 (K1): a remote link answers a Range 0-1 request within this, or it is not judged


def range_check(url, timeout=RANGE_CHECK_S, opener=None):
    """7.0.3 (fast start K1): a remote (RD / direct) address is asked for bytes 0-1 before Kodi gets it.
    -> 'ok' | 'slow' (no answer in time: kept, a slow start is not a dead link) | 'dead: <why>' (HTTP 4xx/5xx or
    refused). Local / plugin addresses and Kodi '|header' suffixes are handled; nothing is downloaded."""
    try:
        u = (url or '').split('|', 1)[0]
        if not u.startswith(('http://', 'https://')) or '://127.0.0.1' in u or '://localhost' in u:
            return 'ok'
        import socket
        import urllib.error
        import urllib.request
        req = urllib.request.Request(u, headers={'Range': 'bytes=0-1', 'User-Agent': 'Mozilla/5.0'})
        try:
            r = (opener or urllib.request.urlopen)(req, timeout=timeout)
            try:
                code = getattr(r, 'status', None) or r.getcode()
            finally:
                r.close()
        except urllib.error.HTTPError as exc:
            code = exc.code
        except (socket.timeout, TimeoutError):
            return 'slow'
        except urllib.error.URLError as exc:
            if isinstance(getattr(exc, 'reason', None), (socket.timeout, TimeoutError)):
                return 'slow'
            return 'dead: %s' % str(getattr(exc, 'reason', exc))[:40]
        if code in (405, 501):          # a server that refuses ranges / HEAD-like probes is not a dead file
            return 'ok'
        return 'dead: HTTP %d' % code if code >= 400 else 'ok'
    except Exception:
        return 'ok'                     # the check itself failed: the link is not judged


# V10 P6 (linkspec flag `race`, setting link_v10_race): a slow link is no longer waited for before Kodi gets it
RACE_LOOK_S = 0.8       # a refusal (404 ...) within this is still caught before Kodi shows an error of its own
RACE_FB_S = 4           # no byte for this long after the address, and the next link answered: it takes over


def _race_on():
    try:
        from . import linkcore
        ov = common.setting('link_v10_race', '')
        return bool(linkcore.flag('race', None if ov in ('', None) else ov))
    except Exception:
        return False


def _same_torrent(a, b):
    from .realdebrid import hash_of
    h = hash_of(a or {})
    return bool(h) and h == hash_of(b or {})


class _Race(object):
    """the first byte of the link that was handed to Kodi, asked beside Kodi; while there is none the next link of the
    chain is opened (an RD row only when its index calls it cached - rd_second) and asked for a byte too"""

    def __init__(self, url):
        self.t0, self.v, self.nxt, self.mine, self.over = time.time(), '', '', None, False
        self.ev, self.lock = threading.Event(), threading.Lock()
        self._go(self._first, url)

    @staticmethod
    def _go(fn, *a):
        t = threading.Thread(target=fn, args=a)
        t.daemon = True
        t.start()

    def _first(self, url):
        self.v = range_check(url, RACE_FB_S)
        self.ev.set()

    def second(self, row, want):
        self._go(self._second, row, want)

    def _second(self, row, want):
        try:
            b, url = row.get('backend'), row.get('url')
            if b in ('torrent', 'drive'):
                return
            if b == 'rd':
                cand = {'url': url, 'rd': row.get('rd'), 'file': row.get('file'), 'rd_cached': row.get('rd_cached')}
                r = rpc.call('rd_second', cand=cand, want=want or {}, timeout=RD_PLAY_TIMEOUT)
                if not r.get('ready'):
                    return
                with self.lock:
                    self.mine = cand if r.get('mine') else None
                    over = self.over
                if over:
                    return self._drop()
                self.nxt = 'ok'
            else:
                self.nxt = range_check(url, RACE_FB_S) if url else 'ok'     # a Telegram file: the local server
        except Exception:
            pass

    def late(self):
        """no byte for RACE_FB_S and the next link is there"""
        return self.nxt == 'ok' and time.time() - self.t0 >= RACE_FB_S and self.v in ('', 'slow')

    def end(self, won=False):
        if won:                         # the chain goes on with the next link: nothing that was opened for it is dropped
            return
        with self.lock:
            self.over = True
        self._drop()

    def _drop(self):
        with self.lock:
            cand, self.mine = self.mine, None
        if cand:                        # the pressed link plays (or the viewer left): what was added for this one goes
            try:
                rpc.call('rd_forget', cand=cand, timeout=3)
            except Exception:
                pass


STOP_GRACE = 3          # seconds a "stopped" waits for an "error" / "playing" that belongs to the same start
STOP_GRACE_BUSY = 15    # the same when another video was playing: its stop is reported before the new link's fate


def _play_chain(rows, at, want, item, watch_cls=None):
    """6.7.4: rows[at] is played; a link that fails - Real-Debrid refuses it, the add-on answers with its stand-in
    video (realdebrid.placeholder_why), Kodi reports a playback error - is followed by the next good row
    (nextlink.py: at most 5 links for one press, each once, always forward in the list, so it cannot loop).
    A notification says which link of how many is tried. A link the viewer stopped himself is never replaced."""
    from . import nextlink
    order = nextlink.chain(rows, at)
    race_on, box = _race_on() and len(order) > 1, {}

    def open_row(s):
        box.pop('race', None)
        if s.get('backend') == 'drive':         # V10 DRIVES
            from . import driveui
            u = driveui.resolve(s.get('url'), want)
        elif s.get('backend') == 'torrent':       # 7.2 (4יב): Real-Debrid first, then the device's own engine
            u = _torrent_route(s, want)
        elif s.get('backend') != 'rd':
            u = rpc.row_url(s)
        else:
            u = _debrid(s, want, _rd_resolve)
        # 7.0.3 (K1): only worth 2 s when there is a next link to walk to; 7.2: only an http url (never plugin://)
        if RANGE_CHECK_S and len(order) > 1 and (u or '').startswith(('http://', 'https://')):
            if race_on:
                box['race'] = _Race(u)
                box['race'].ev.wait(RACE_LOOK_S)
                v = box['race'].v or 'slow'
            else:
                v = range_check(u, RANGE_CHECK_S)
            if v.startswith('dead'):
                if s.get('backend') == 'rd':    # V10 P2: not kept for the next press; its torrent is deleted (journal)
                    try:
                        rpc.call('rd_forget', cand={'url': s.get('url'), 'rd': s.get('rd')}, timeout=3)
                    except Exception:
                        pass
                raise rpc.RPCError(v)
        return u

    def note(n, total, exc):
        why = common.scrub(exc)[:60]
        common.log('play: link failed (%s) - trying link %d of %d' % (why, n, total))
        common.notify('%s%s' % (Lf(30987, n, total), (' - ' + why) if why else ''))

    def gave_up(failed):
        why = common.scrub(failed[-1])[:60] if failed else ''
        _prec('gave_up', 'all_links_failed')
        if len(order) > 1:
            common.notify('%s%s' % (Lf(30988, len(order)), (' - ' + why) if why else ''))
        elif why:
            common.notify(why)

    try:
        path, pos, failed = nextlink.walk(rows, order, open_row, note, errors=(rpc.RPCError, KeyError, TypeError))
    except P2PRefused as e:         # the viewer said No to P2P: the press ends, no other link is started
        common.notify(str(e))
        return _resolve_fail()
    if not path:
        gave_up(failed)
        return _resolve_fail()
    _perf('resolved', 'link=%d of %d' % (pos + 1, len(order)))
    _prec('src', rows[order[pos]].get('backend') or '')
    watch = None
    if pos + 1 < len(order):
        try:
            watch = (watch_cls or _StartWatch)()         # made before Kodi gets the link: no event is missed
        except Exception:
            watch = None
    grace = STOP_GRACE
    if watch is not None:
        try:
            if watch.isPlaying():
                grace = STOP_GRACE_BUSY
        except Exception:
            pass
    xbmcplugin.setResolvedUrl(HANDLE, True, item(path))
    if watch is None:
        return
    mon = xbmc.Monitor()
    while True:
        end_at = time.time() + START_WAIT
        stop_at, slow = None, False
        race = box.get('race') if pos + 1 < len(order) else None
        if race and not race.v and not _same_torrent(rows[order[pos]], rows[order[pos + 1]]):
            race.second(rows[order[pos + 1]], want)
        while time.time() < end_at:
            state = watch.state
            if state in ('ok', 'error'):
                break
            if state:               # 'stopped' may be the video before, or the tail of the link that just failed:
                if stop_at is None:         # it only counts when no error / start follows it shortly
                    stop_at = time.time() + grace
                elif time.time() >= stop_at:
                    break
            if race and not state and race.late():
                slow = True
                break
            if mon.waitForAbort(0.25):
                if race:
                    race.end()
                return
        if race:
            race.end(won=slow or watch.state == 'error')
        if watch.state != 'error' and not slow:
            return                  # it plays, the viewer stopped it, or nothing is known: nothing is replaced
        if pos + 1 >= len(order):
            return gave_up([L(30989)])      # the last link of the chain failed inside Kodi too
        grace = STOP_GRACE
        bad_row = rows[order[pos]]
        if bad_row.get('backend') == 'rd' and not slow:      # 6.7.5: its resolved address is not kept for the next press
            try:
                rpc.call('rd_forget', cand={'url': bad_row.get('url'), 'rd': bad_row.get('rd')}, timeout=5)
            except Exception:
                pass
        note(pos + 2, len(order), '' if slow else L(30989))
        try:
            path, pos, failed = nextlink.walk(rows, order, open_row, note, start=pos + 1,
                                              errors=(rpc.RPCError, KeyError, TypeError))
        except P2PRefused as e:
            return common.notify(str(e))
        if not path:
            return gave_up(failed)
        watch.state = ''
        watch.play(path, item(path))


# 7.2 (4יב): the P2P states of a torrent row (same keys as web/torrent.js)
P2P_WHY = {'p2p_off': 31001, 'p2p_notice': 31002, 'vpn_needed': 31003, 'engine_missing': 31004, 'checking': 31005,
           'p2p_unchecked': 31006, 'no_metadata': 31007, 'no_peers': 31008, 'seeds': 30980, 'file_mismatch': 31010,
           'size_mismatch': 31011, 'pack': 30986, 'pieces_missing': 31012, 'engine_error': 31013}


def p2p_text(why):
    return L(P2P_WHY[why]) if why in P2P_WHY else (why or '')


def _p2p_cfg():
    from . import torrent
    cfg = {}
    for k, v in torrent.DEFAULTS.items():
        if isinstance(v, bool):
            cfg[k] = common.setting_bool(k, v)
        elif isinstance(v, int):
            cfg[k] = common.setting_int(k, v)
        else:
            cfg[k] = (common.setting(k, v) or '').strip()
    return cfg


class P2PRefused(Exception):
    """the viewer answered No to the P2P enable / IP notice: ends the press, is NOT a failed link"""


def _rd_connected():
    return common.setting_bool('rd_enabled', True) and bool((common.setting('rd_token') or '').strip())


def _tb_on():
    return common.setting_bool('tb_enabled') and bool(_tb_key())


def _debrid(s, want, rd=None):
    """V10 TORBOX: one debrid row -> an address, from the account that has it. rd(s, want) = the Real-Debrid way (None =
    not connected). TorBox off, or a row without a hash = rd alone, as before"""
    from . import realdebrid, torbox
    h = realdebrid.hash_of(s)
    if rd and not (h and _tb_on()):
        return rd(s, want)
    tb, ref = _tb(), s.get('rd') if isinstance(s.get('rd'), dict) else {}
    name = '' if s.get('torrent') else s.get('file') or ''
    try:
        if rd is None:
            url, by = tb.resolve(h, ref.get('idx'), name, want), 'tb'
        else:
            url, by = torbox.both(tb, h, ref.get('idx'), name, want, lambda: rd(s, want), rd_known=bool(s.get('rd_cached') or s.get('rd_owned')))
    except torbox.TBError as exc:
        raise rpc.RPCError(torbox.text(exc.code, common.ui_language()))
    common.log('play: address from %s' % by)
    threading.Thread(target=tb.sweep).start()           # not waited for; no request when nothing is past its time
    return url


def _torrent_route(s, want=None, rd_on=None, rd=None, p2p=None):
    """7.2 fix: a torrent row is played (1) through Real-Debrid when it is connected - nothing reaches the swarm
    from this device - and (2) only when RD cannot, through the device's P2P engine (enable + notice asked there)."""
    if rd_on if rd_on is not None else _rd_connected():
        t = s.get('torrent') or {}
        try:
            return _debrid(dict(s, backend='rd', url=None, rd={'hash': t.get('hash'), 'idx': t.get('idx')}), want, rd or _rd_resolve)
        except Exception as e:
            common.log('play: torrent row - Real-Debrid could not play it (%s), P2P next' % common.scrub(e)[:60])
    elif _tb_on():
        t = s.get('torrent') or {}
        try:
            return _debrid(dict(s, url=None, rd={'hash': t.get('hash'), 'idx': t.get('idx')}), want)
        except Exception as e:
            common.log('play: torrent row - TorBox could not play it (%s), P2P next' % common.scrub(e)[:60])
    return (p2p or _torrent_open)(s, want)


def _torrent_open(s, want=None, dialog=None, detect=None, vpn=None):
    """7.2: a torrent row -> the url Kodi plays. The device enable and the one-time IP notice are asked here,
    on the viewer's own press (the chain walks only into verified rows, whose gate is already open).
    Raises rpc.RPCError with the honest reason."""
    from . import torrent, torengine
    dialog = dialog or xbmcgui.Dialog()
    cfg = _p2p_cfg()
    if not cfg['torrent_p2p']:
        if not dialog.yesno(common.ADDON_NAME, L(31014)):
            raise P2PRefused(p2p_text('p2p_off'))
        common.set_setting('torrent_p2p', 'true')
        cfg['torrent_p2p'] = True
    if not cfg['torrent_notice_ok']:
        if not dialog.yesno(common.ADDON_NAME, L(31015), yeslabel=L(31016)):
            raise P2PRefused(p2p_text('p2p_notice'))
        cfg['torrent_notice_ok'] = str(int(time.time()))
        common.set_setting('torrent_notice_ok', cfg['torrent_notice_ok'])
    found = vpn if vpn is not None else (torengine.vpn_present() if cfg['torrent_vpn_required'] else None)
    if detect is None and common.setting_bool('torrent_fast'):      # V10 TORBOX: a faster start of the same engines
        from . import p2pfast
        detect = p2pfast.detect
    eng = (detect or torengine.detect)(cfg['torrent_engine'], lambda i: bool(xbmc.getCondVisibility('System.HasAddon(%s)' % i)),
                                       lambda i, k: xbmcaddon.Addon(i).getSetting(k), cfg['torrserver_url'])
    why = torrent.gate(cfg, eng.name if eng else None, found)
    if why:
        raise rpc.RPCError(p2p_text(why))
    try:
        torengine.STATE = torengine.STATE or os.path.join(common.PROFILE, 'torrent_played.json')
    except Exception:
        pass
    try:                            # the torrent_* settings: keep/delete the ones played before, upload cap, cache
        torrent.V10 = common.setting('link_v10_p2p', '') if torrent.V10 is None else torrent.V10
        torengine.cleanup(eng, cfg.get('torrent_keep') or 'delete', current=(s.get('torrent') or {}).get('hash'), later=torrent.v10())
        getattr(eng, 'apply', lambda c: False)(cfg)
    except Exception:
        pass
    try:
        if torrent.v10():
            s = torengine.press_check(eng, s, want)
        return eng.open(s, want)
    except torengine.EngineError as e:
        raise rpc.RPCError(p2p_text(str(e)))
    except Exception as e:
        raise rpc.RPCError('%s: %s' % (p2p_text('engine_error'), common.scrub(e)[:40]))


HIDDEN_WHY = {'needrd': 30978, 'notcached': 30979, 'seeds': 30980, 'trailer': 30981, 'sample': 30982, 'junk': 30983,
                 'year': 30984, 'episode': 30985, 'pack': 30986,
                 'mismatch': 30995, 'badfmt': 30996}            # 7.0.3: the link test's hides
HIDDEN_WHY.update((k, v) for k, v in P2P_WHY.items() if k not in HIDDEN_WHY)    # 7.2: rejected torrent rows


def _hidden_text(pairs):
    """the second line of the "show hidden (N)" row: why the rows were left out, with how many each"""
    return DOT.join('%s %d' % (L(HIDDEN_WHY[k]) if k in HIDDEN_WHY else k, n) for k, n in pairs)


def _notgood_tag(s):
    """a row of the unfiltered list that "only good links" would hide says why, in orange"""
    why = [w for w in (s.get('notgood') or []) if isinstance(w, str)]
    if not why:
        return ''
    return '[COLOR orange]%s[/COLOR]' % ', '.join(L(HIDDEN_WHY[k]) if k in HIDDEN_WHY else k for k in why)


def _src_kind(s):
    from . import recommend
    return recommend.kind(s)


GROUP_COLOR = 'FF4FC3F7'    # 6.7.6: the "show N more" rows - one clear colour, apart from the gold service rows


def _group_text(what, kind, n):
    from . import srcgroups
    name = _kind_name(kind) if kind in ('tg', 'rd', 'stremio') else srcgroups.name(kind)
    if kind == 'all':                        # V10 P10: the merged list
        name = L(30973)
    if what == 'more':
        return '+  %s' % Lf(30990, n, name)
    return '-  %s' % Lf(30991, name)


def _group_item(what, kind, n):
    """6.7.6: the row that opens / closes the rest of one source's links"""
    li = common.make_listitem('[COLOR %s][B]%s[/B][/COLOR]' % (GROUP_COLOR, _group_text(what, kind, n)))
    li.setArt({'icon': 'DefaultFolder.png', 'thumb': 'DefaultFolder.png'})
    return li


def _hidden_kinds():
    return [x for x in (common.setting('src_hidden', '') or '').split(',') if x]


def _kind_name(k):
    from . import recommend
    return recommend.KIND_NAME.get(k) or k.capitalize()


def _kinds_text(kinds, hidden):
    shown = [_kind_name(k) for k, _ in kinds if k not in hidden]
    return L(30973) if len(shown) == len(kinds) or not shown else ', '.join(shown)


def _choose_kinds(kinds):
    """6.1.3: which sources to list (kept for the next searches too); none chosen = all of them"""
    hidden = _hidden_kinds()
    names = ['%s (%d)' % (_kind_name(k), n) for k, n in kinds]
    pre = [i for i, (k, _) in enumerate(kinds) if k not in hidden]
    got = xbmcgui.Dialog().multiselect(L(30974), names, preselect=pre)
    if got is None:
        return
    keep = set(kinds[i][0] for i in got)
    others = [k for k in hidden if k not in [x for x, _ in kinds]]     # hidden sources not in this list stay hidden
    new = others + ([] if not keep else [k for k, _ in kinds if k not in keep])
    common.set_setting('src_hidden', ','.join(new))


def _rd_resolve(s, want=None):
    cand = {'url': s.get('url'), 'rd': s.get('rd'), 'file': s.get('file')}
    dlg = xbmcgui.DialogProgressBG()
    dlg.create('Real-Debrid', s.get('file') or '')
    try:
        # 7.0.1 (fast start K3/K7): 10 s, and 4 s for an engine still starting - the chain walks on instead
        return rpc.call('rd_resolve', cand=cand, want=want or {}, timeout=RD_PLAY_TIMEOUT,
                        start_wait=PLAY_START_WAIT)['url']
    except rpc.RPCError as exc:
        if str(exc) == 'timeout':           # V10 P2: the service stops that press and deletes what it added
            try:
                rpc.call('rd_cancel', timeout=3)
            except Exception:
                pass
        raise
    finally:
        dlg.close()


def _job_rows(job_id):
    """the finished list a hub row came from (the service keeps a search for an hour); [] when it is gone"""
    if not job_id:
        return []
    try:
        st = rpc.call('find_status', job=job_id, timeout=10)
    except rpc.RPCError:
        return []
    return (st.get('result') or []) if st.get('done') else []


def playrd(p):
    """Real-Debrid item of the embedding listing: resolved when it is played.
    6.7.4: the row knows the search it came from (job) - when its link fails, the next good rows of that list are
    tried (_play_chain); without the list it is this one link, as before."""
    try:
        s = json.loads(p.get('s') or '{}')
        want = {'season': int(p['season']) if p.get('season') else None,
                'episode': int(p['episode']) if p.get('episode') else None}
    except (ValueError, KeyError) as exc:
        common.notify('%s - %s' % (L(30172), common.scrub(exc)[:80]))
        return _resolve_fail()
    s = dict(s, backend='rd')
    _perf('click', 'playrd')
    from . import nextlink
    rows = _job_rows(p.get('job'))
    at = nextlink.find(rows, s)
    if at < 0:
        rows, at = [s], 0

    def item(path):
        li = common.make_listitem(p.get('name') or 'Real-Debrid', path=path)
        li.setContentLookup(False)
        return li
    _play_chain(rows, at, want, item)


def _rpc_fail_play(exc):
    msg = str(exc)
    text = _rpc_text(exc)
    if text:
        xbmcgui.Dialog().ok(common.ADDON_NAME, text)
    elif 'not_authorized' in msg:              # 3.3: logged out - "join channels" was the wrong advice
        xbmcgui.Dialog().ok(common.ADDON_NAME, L(30063))
    else:
        xbmcgui.Dialog().ok(common.ADDON_NAME, msg[:300])
    _resolve_fail()


def _resolve_fail():
    if HANDLE >= 0:
        xbmcplugin.setResolvedUrl(HANDLE, False, common.make_listitem(''))


def playtg(p):
    _perf('click', 'playtg')
    try:
        li = common.make_listitem(p.get('name') or 'Telegram',
                                  path=rpc.stream_url(int(p['chat']), int(p['msg']), p.get('name')))
    except rpc.RPCError as exc:
        return _rpc_fail_play(exc)
    li.setContentLookup(False)
    _perf('resolved', 'telegram')
    xbmcplugin.setResolvedUrl(HANDLE, True, li)


def settings(_):
    common.ADDON.openSettings()


# ------------------------------------------------------------------ embedding API (NovaTV hub / other add-ons)
def _plain_label(s, title):
    q = s.get('quality') or 0
    bits = [title, '%dp' % q if q else '', common.human_size(s.get('size'))]
    langs = set(s.get('langs') or [])
    bits.append(_audio_tag(s))
    if langs & {'he_sub'}:
        bits.append(L(30093))
    if s.get('chiko'):
        bits.append(L(30009))
    if s.get('chat_kind') == 'bot':
        bits.append(L(30117))
    if s.get('loose'):
        bits.append('?')
    elif s.get('probe') == 'ok':
        bits.append(u'\u2713')
    return ' | '.join(b for b in bits if b)


def _hub_notice(text, target):
    li = common.make_listitem('[COLOR orange]%s[/COLOR]' % text, path=target)
    li.setArt({'icon': 'DefaultIconWarning.png', 'thumb': 'DefaultIconWarning.png'})
    xbmcplugin.addDirectoryItem(HANDLE, target, li, isFolder=True)


HUB_JOB, HUB_PARTIAL = 'TeleScope.hub.job', 'TeleScope.hub.partial'


def _hub_state(job, partial):
    """6.7.5: what the hub listing in progress is, for the add-on that reads it: the search job (for the RPC
    find_cancel) and whether the rows it got are the untested early ones ('1'), the tested list ('0') or not
    there yet ('')."""
    try:
        win = xbmcgui.Window(10000)
        win.setProperty(HUB_JOB, str(job or ''))
        win.setProperty(HUB_PARTIAL, partial)
    except Exception:
        pass


def hub(p):
    """Non-interactive listing for hubs that read this add-on as a directory (Files.GetDirectory):
    ?mode=hub&q=<free text>                       -> Telegram files for the text (episode text is matched exactly)
    ?mode=hub&type=movie|tv&tmdb=..[&season&episode][&title][&year]  -> verified sources for that exact title
    6.7.5: &partial=1 with a title -> the matched rows before the link test (plot ends with the line "tested=0",
    item property tested=0); the job keeps testing, Home-window properties TeleScope.hub.job / .partial say which
    No dialogs are opened; an unavailable service simply yields an empty folder."""
    from .parser import parse as parse_name, find_se, title_part
    from . import matcher
    fast = {'search_timeout': 5, 'probe_timeout': 4, 'probe_count': 6, 'ai_verify': False, 'ai_aliases': False,
            'bot_request': False, 'probe_all': False,     # 3.3.3: a 10-second listing cannot wait for a bot
            'ai_alias_wait': 0, 'deep_timeout': 2.5}      # 3.3.5: ... nor for the AI; a short look inside the chats
    target, title = None, ''
    if p.get('tmdb') or p.get('imdb') or (p.get('type') in ('movie', 'tv') and p.get('title')):
        # 11.0.2: without a TMDb id the title, year and other names (&alts=a|b) are enough
        target = {'type': p.get('type') or 'movie', 'tmdb': p.get('tmdb') or None, 'imdb': p.get('imdb') or None,
                  'title': p.get('title') or '', 'year': int(p['year']) if (p.get('year') or '').isdigit() else None}
        alts = [a for a in (p.get('alts') or '').split('|') if a.strip()]
        if alts:
            target['aliases'] = alts
        if target['type'] == 'tv':
            target.update(season=int(p.get('season') or 1), episode=int(p.get('episode') or 1))
        if p.get('fast'):
            target['opts'] = fast
        title = target['title']
    else:
        q = (p.get('q') or '').strip()
        if not q:
            return end(cache=False)
        s_, e_, _ = find_se(q)
        if e_ is not None and s_ is not None:
            title = title_part(q) or q
            target = {'type': 'tv', 'title': title, 'season': s_, 'episode': e_, 'opts': fast}
    try:
        if target:
            if target['type'] == 'tv':
                title = '%s S%02dE%02d' % (title, target['season'], target['episode'])
            job = rpc.call('find_start', target=target, timeout=20)
            deadline = time.time() + (10.5 if target.get('opts') else 75)
            res = []
            # 6.7.5 (D1 / S7): partial=1 - the matched rows are returned as soon as the engine has them, before
            # the link test; the job goes on testing (it is NOT cancelled) and a later call without partial=1
            # gets the tested list from the engine's cache. The caller learns which it got, and the job to cancel
            # (RPC find_cancel) when it stops waiting, from the Home window: TeleScope.hub.job / .partial.
            want_partial = p.get('partial') in ('1', 'true')
            untested = False
            _hub_state(job, '')
            while time.time() < deadline:
                st = rpc.call('find_status', job=job, timeout=15)
                if st.get('done'):
                    res = st.get('result') or []
                    break
                if want_partial and st.get('partial'):
                    res, untested = st['partial'], True
                    break
                xbmc.sleep(100 if want_partial else 300)
            else:
                rpc.call('find_cancel', job=job, timeout=10)
            _hub_state(job, '1' if untested else '0')
            try:                         # 11.0.2: the Telegram chats not read, and why (list status / log)
                why = (st.get('stats') or {}).get('tg_skipped_text') or ''
                xbmcgui.Window(10000).setProperty('TeleScope.hub.skipped', why)
                if why:
                    xbmc.log('[TeleScope] hub: telegram %s' % why, xbmc.LOGINFO)
            except Exception:
                pass
            warmed = False
            for s in res:
                tested = '0' if (untested or s.get('probe') in (None, 'untested')) and s.get('backend') != 'rd' else '1'
                if not warmed and not untested:
                    warmed = _warm(s)       # (D3) the first Telegram row of a tested list
                if s.get('backend') == 'rd':
                    path = url(mode='playrd', s={'url': s.get('url'), 'rd': s.get('rd'), 'file': s.get('file')},
                               name=s.get('file') or '', season=target.get('season'), episode=target.get('episode'),
                               job=job)       # 6.7.4: a failed link is followed by the next row of this list
                elif s.get('backend') == 'drive':       # V10 DRIVES: a folder row plays the wanted episode out of it
                    path = url(mode='drive', id=s['url'].split('id=')[-1], name=s.get('file') or '',
                               season=target.get('season'), episode=target.get('episode'))
                else:
                    path = rpc.row_url(s)
                label = _plain_label(s, title or s.get('file') or '')
                li = common.make_listitem(label, path=path)
                li.setProperty('IsPlayable', 'true')
                li.setProperty('tested', tested)
                common.set_art(li)
                plot = '%s\n%s' % (s.get('file') or '', s.get('chat_title') or '')
                src = _src_kind(s)
                if src != 'tg':             # 6.7.6: the hub groups the rows by source (nova hubwait.split_source)
                    plot += '\nsrc=%s' % src
                    li.setProperty('src', src)
                if untested or tested == '0':
                    plot += '\ntested=0'     # the mark a reader of the directory (Files.GetDirectory) can see
                common.set_video_info(li, {'title': label, 'plot': plot,
                                           'duration': s.get('duration') or 0, 'mediatype': 'video'})
                xbmcplugin.addDirectoryItem(HANDLE, path, li, isFolder=False)
        else:
            import re
            q = p['q'].strip()
            ym = re.search(r'\s*\(?((?:19|20)\d{2})\)?$', q)
            want_year = int(ym.group(1)) if ym and len(q) > 6 else None
            if want_year:
                q = q[:ym.start()].strip()
            # 4.2.1: a device whose Telegram is not logged in (or whose login Telegram ended) used to return an
            # empty folder - the viewer saw search results without Telegram and no reason. Now one row says so.
            try:
                st = rpc.call('status', timeout=10)
            except Exception:
                st = {}
            if st.get('authorized') is False and st.get('connected') and not st.get('telemedia_bridge'):   # absent = still starting
                _hub_notice(L(30180), url(mode='login'))
                return end('videos', cache=False)
            try:
                files = rpc.call('raw_search', query=q, limit=60, timeout=20)
            except Exception as exc:
                common.log('hub: raw_search: %s' % exc)
                _hub_notice(Lf(30181, str(exc)[:60]), url(mode='status'))
                return end('videos', cache=False)
            seen, rows = set(), []
            for c in files:
                key = (c['chat_id'], c['msg_id'])
                if key in seen or ((c.get('size') or 0) < 40 * 1024 * 1024 and c.get('backend') != 'drive') or 'mode=drivefolder' in (c.get('url') or ''):
                    continue
                seen.add(key)
                pr = parse_name(c.get('file') or '', c.get('caption') or '')
                if pr.get('is_trailer') or pr.get('is_archive'):
                    continue
                if matcher.caption_trailer(pr, c.get('size') or 0, c.get('duration') or 0):
                    continue
                if want_year and pr.get('year') and abs(pr['year'] - want_year) > 1:
                    continue
                sc, _ = matcher.best_title_score(pr.get('titles') or [], [q])
                if matcher.contains_alias((c.get('file') or '') + ' ' + (c.get('caption') or ''), [q]):
                    sc = max(sc, 0.85)
                if sc < 0.6:
                    continue
                rows.append((sc, pr.get('quality') or 0, c, pr))
            rows.sort(key=lambda r: (-r[0], -r[1]))
            for sc, _, c, pr in rows[:30]:
                name = pr.get('titles') and pr['titles'][-1] or c.get('file')
                if pr.get('episode') is not None and pr.get('season') is not None:
                    name = '%s S%02dE%02d' % (name, pr['season'], pr['episode'])
                elif pr.get('year'):
                    name = '%s (%s)' % (name, pr['year'])
                label = ' | '.join(x for x in [name, '%dp' % pr['quality'] if pr.get('quality') else '',
                                                common.human_size(c.get('size'))] if x)
                path = c.get('url') or rpc.stream_url(c['chat_id'], c['msg_id'], c.get('file'))
                li = common.make_listitem(label, path=path)
                li.setProperty('IsPlayable', 'true')
                common.set_art(li)
                common.set_video_info(li, {'title': label, 'plot': '%s\n%s' % (c.get('file') or '', c.get('chat_title') or ''),
                                           'duration': c.get('duration') or 0, 'mediatype': 'video'})
                xbmcplugin.addDirectoryItem(HANDLE, path, li, isFolder=False)
    except Exception as exc:
        common.log('hub: %s' % exc)
    end('videos', cache=False)


def _drive(p):
    from . import driveui
    return getattr(driveui, p['mode'])(p)


MODES = {
    None: root, 'movies': movies, 'tvshows': tvshows, 'hebrew': hebrew, 'russian': russian, 'kids': kids,
    'genres': genres, 'years': years, 'list': list_, 'seasons': seasons, 'episodes': episodes,
    'search_menu': search_menu, 'search': search, 'ai_search': ai_search, 'tg_search': tg_search,
    'telegram': telegram, 'dialogs': dialogs, 'chat': chat, 'discover': discover, 'join': join, 'leave': leave,
    'account': account, 'login': login, 'logout': logout, 'status': status, 'ai_test': ai_test,
    'clear_cache': clear_cache, 'reinstall': reinstall, 'play': play, 'playtg': playtg, 'settings': settings,
    'chiko': chiko, 'chiko_chat': chiko_chat, 'playurl': playurl, 'playdm': playdm, 'hub': hub,
    'drive': _drive, 'drivefolder': _drive, 'drive_paste': _drive, 'drive_ms': _drive,
    'bots': bots, 'bot_ask': bot_ask, 'bot_mark': bot_mark, 'bot_wake': bot_wake, 'pin': pin,
    'config_export': config_export, 'config_import': config_import, 'hub_go': hub_go, 'aio': aio, 'aio_save': aio_save,
    'noop': lambda p: None,            # a heading row
    'grp': grp, 'rd_login': rd_login, 'rd_logout': rd_logout, 'rd_status': rd_status, 'tb_login': tb_login, 'tb_logout': tb_logout, 'tb_status': tb_status, 'playrd': playrd,
}


def run(argv=None):
    global HANDLE, BASE
    argv = argv or sys.argv
    BASE = argv[0]
    HANDLE = int(argv[1]) if len(argv) > 1 and argv[1].lstrip('-').isdigit() else -1
    params = dict(parse_qsl(argv[2][1:])) if len(argv) > 2 and argv[2] else {}
    mode = params.get('mode')
    common.log('route %s %s' % (mode, params))
    func = MODES.get(mode, root)
    try:
        func(params)
    except Exception as exc:
        import traceback
        common.log_error(traceback.format_exc())                    # log_error removes API keys (common.scrub)
        common.notify('%s: %s' % (type(exc).__name__, common.scrub(exc)[:150]))
        # 3.3: Kodi waits (busy spinner until its timeout) for a directory / a resolved item that never comes
        try:
            if mode in ('play', 'playtg', 'playurl', 'playrd', 'drive', 'playdm'):
                _resolve_fail()
            elif HANDLE >= 0:
                xbmcplugin.endOfDirectory(HANDLE, succeeded=False)
        except Exception:
            pass
