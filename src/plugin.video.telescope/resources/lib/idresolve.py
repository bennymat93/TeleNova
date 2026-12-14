# -*- coding: utf-8 -*-
"""11.0.2: ids for the id-based sources (Real-Debrid / Torrentio, Stremio add-ons) when the request has no IMDb id.
Order: TMDb external_ids (only with a key), Cinemeta search by name + year + type (no key), then the open catalogue
plugin.video.nova reads (catindex). Answers are cached. Also the web/sources.js addonCaps / addonIds rules: an add-on
is asked by every id kind its manifest accepts (IMDb, tmdb:, kitsu:), only for the types it serves; My sources rows
from plugin.video.nova mysources.title_links. No Kodi import at module level (src/qa/t_idresolve.py). Python 3.8."""
import json
import re
import unicodedata

CINEMETA = 'https://v3-cinemeta.strem.io'
TTL_HIT, TTL_MISS = 30 * 86400, 86400


def norm(s):
    s = unicodedata.normalize('NFKD', str(s or '')).lower()
    s = ''.join(ch for ch in s if not unicodedata.combining(ch))
    return re.sub(r'[^\w]+', ' ', s, flags=re.U).strip()


def cinemeta_pick(metas, name, year=None):
    """web cinemetaPick: the IMDb id of the exact name (and year when known), else ''"""
    want = norm(name)
    for m in metas if isinstance(metas, list) else []:
        mid = str((m or {}).get('imdb_id') or (m or {}).get('id') or '')
        if not re.match(r'^tt\d+$', mid) or norm(m.get('name')) != want:
            continue
        if year and m.get('releaseInfo') and str(m['releaseInfo'])[:4] != str(year)[:4]:
            continue
        return mid
    return ''


def catindex_pick(recs, name, year=None, kind='movie'):
    """catindex search rows -> IMDb id (ids[2]) of the exact name, right type and year"""
    want = norm(name)
    tv = kind in ('episode', 'tv', 'series')
    for r in recs or []:
        ids = r.get('ids') or []
        imdb = str(ids[2]) if len(ids) > 2 and ids[2] else ''
        if not re.match(r'^tt\d+$', imdb):
            continue
        rtype = r.get('type')
        if rtype in (1, 'movie') and tv or rtype in (2, 3, 'series', 'anime') and not tv:
            continue
        if not any(norm(n) == want for n in (r.get('names') or {}).values() if n) and norm(r.get('name')) != want:
            continue
        ry = r.get('year')
        if year and ry and abs(int(ry) - int(str(year)[:4])) > 1:
            continue
        return imdb
    return ''


def _nova_module(name):
    """a module of plugin.video.nova's lib folder, loaded under a package of its own (the _Matcher bridge pattern of
    nova mysources.py, the other way round). None outside Kodi / when nova is not installed."""
    try:
        import importlib
        import os
        import sys
        import types
        import xbmcvfs
        folder = os.path.join(xbmcvfs.translatePath('special://home/addons/plugin.video.nova'), 'resources', 'lib')
        if not os.path.isdir(folder):
            return None
        if 'tn_nova' not in sys.modules:
            m = types.ModuleType('tn_nova')
            m.__path__ = [folder]
            sys.modules['tn_nova'] = m
        return importlib.import_module('tn_nova.' + name)
    except Exception:
        return None


def _catindex_search(name):
    ci = _nova_module('catindex')
    if ci is None:
        return []
    return ci.kodi_index().search(name, limit=20)


def resolve(kind, title, year=None, alts=(), tmdb=None, meta=None, cache=None, get_json=None, cat_search=None, log=None):
    """-> IMDb id or ''. get_json(url) -> parsed answer (tests: a fake); cat_search(name) -> catindex rows."""
    log = log or (lambda m: None)
    tv = kind in ('episode', 'tv', 'series')
    names = []
    for n in [title] + list(alts or []):
        if n and n not in names:
            names.append(n)
    ck = 'idres:%s:%s:%s:%s' % ('tv' if tv else 'movie', tmdb or '', '|'.join(norm(n) for n in names), year or '')
    if cache is not None:
        hit = cache.get(ck)
        if hit is not None:
            return hit
    imdb, how = '', ''
    if tmdb and str(tmdb).isdigit() and meta is not None and getattr(meta, 'has_tmdb', False):
        try:
            d = meta.tmdb('/%s/%s/external_ids' % ('tv' if tv else 'movie', tmdb)) or {}
            imdb, how = d.get('imdb_id') or '', 'tmdb'
        except Exception as exc:
            log('idresolve tmdb: %s' % type(exc).__name__)
    if not imdb and names:
        if get_json is None:
            import requests

            def get_json(u):
                return requests.get(u, timeout=6, headers={'User-Agent': 'Kodi TeleScope'}).json()
        from urllib.parse import quote
        for n in names[:3]:
            try:
                url = '%s/catalog/%s/top/search=%s.json' % (CINEMETA, 'series' if tv else 'movie', quote(n, safe=''))
                imdb = cinemeta_pick((get_json(url) or {}).get('metas'), n, year)
            except Exception as exc:
                log('idresolve cinemeta: %s' % type(exc).__name__)
            if imdb:
                how = 'cinemeta'
                break
    if not imdb and names:
        for n in names[:3]:
            try:
                imdb = catindex_pick((cat_search or _catindex_search)(n), n, year, kind)
            except Exception as exc:
                log('idresolve catindex: %s' % type(exc).__name__)
            if imdb:
                how = 'catindex'
                break
    log('idresolve %s %s -> %s (%s)' % (kind, names[:1], imdb or 'none', how or '-'))
    if cache is not None:
        cache.set(ck, imdb, TTL_HIT if imdb else TTL_MISS)
    return imdb


# ---------------------------------------------------------------- Stremio add-ons (web addonCaps / addonIds)
def addon_caps(man, kind):
    """-> (ok, why, prefixes). No manifest: ask as before (IMDb ids)."""
    want = 'series' if kind in ('episode', 'tv', 'series') else 'movie'
    if not isinstance(man, dict) or not isinstance(man.get('resources'), list):
        return True, '', None
    r = None
    for x in man['resources']:
        if x == 'stream':
            r = {}
            break
        if isinstance(x, dict) and x.get('name') == 'stream':
            r = x
            break
    if r is None:
        return False, 'no_stream', None
    types = r.get('types') if isinstance(r.get('types'), list) else man.get('types') if isinstance(man.get('types'), list) else None
    if types and want not in types:
        return False, 'no_type', None
    pre = r.get('idPrefixes') if isinstance(r.get('idPrefixes'), list) else \
        man.get('idPrefixes') if isinstance(man.get('idPrefixes'), list) else None
    pre = [str(p) for p in pre or [] if p]
    return True, '', pre or None


def addon_ids(kind, imdb=None, season=None, episode=None, tmdb=None, kitsu=None, abs_ep=None, prefixes=None):
    """the ids an add-on is asked by, in order: IMDb, tmdb:, kitsu: - only the kinds its idPrefixes accept
    (no idPrefixes: IMDb alone, as Stremio itself does)"""
    tv = kind in ('episode', 'tv', 'series')
    se = ':%s:%s' % (int(season or 1), int(episode)) if tv and episode not in (None, '') else ''
    out = []
    if imdb:
        out.append(str(imdb) + se)
    if tmdb and str(tmdb).isdigit():
        out.append('tmdb:%s%s' % (tmdb, se))
    if kitsu and str(kitsu).isdigit():
        out.append('kitsu:%s%s' % (kitsu, (':%s' % (abs_ep or episode)) if tv else ''))

    def fits(i):
        return any(i.startswith(p) for p in prefixes) if prefixes else bool(re.match(r'^tt\d', i))
    seen, res = set(), []
    for i in out:
        if fits(i) and i not in seen:
            seen.add(i)
            res.append(i)
    return res


# ---------------------------------------------------------------- My sources (nova mysources.title_links)
def mysrc_cands(rows):
    """nova mysources rows -> TeleScope candidates (the stremio-row shape; backend 'mysrc')"""
    out = []
    for i, r in enumerate(rows or []):
        link = str((r or {}).get('file') or '')
        if not link.startswith('http'):
            continue
        fname = str(r.get('label') or 'video')
        if not re.search(r'\.[a-z0-9]{2,4}$', fname, re.I):
            fname += '.mkv'
        src = str(r.get('source') or 'My sources')
        out.append({'chat_id': 0, 'msg_id': 20000 + i, 'file': fname, 'size': int(r.get('size') or 0),
                    'mime': 'video/x-matroska', 'duration': 0, 'width': 0, 'height': 0,
                    'caption': '\n'.join(x for x in (str(r.get('label') or ''), str(r.get('plot') or '')) if x),
                    'chat_title': src, 'date': 0, 'doc_id': 'ms:%s' % link, 'is_video_attr': True,
                    'backend': 'mysrc', 'url': link, 'trusted_id': True})
    return out


def rpc_rows(files):
    """Files.GetDirectory answer of nova ?a=mysrc_links -> (rows, skipped)"""
    rows, skipped = [], []
    for f in files or []:
        if f.get('label') == '__skipped__':
            try:
                skipped = json.loads(f.get('plot') or '[]')
            except ValueError:
                pass
            continue
        rows.append({'label': f.get('label'), 'file': f.get('file'), 'source': f.get('plot')})
    return rows, skipped


def _rpc_title_links(q):
    """nova's own process answers (its profile, its tokens): the existing hub bridge - a plugin read as a directory.
    nova's code is never imported here (its absolute 'resources.lib' imports would pick TeleScope's modules)."""
    import xbmc
    from urllib.parse import urlencode
    if not xbmc.getCondVisibility('System.HasAddon(plugin.video.nova)'):
        raise LookupError('no_nova')
    p = dict((k, v) for k, v in (('type', q.get('type')), ('title', q.get('title')), ('alts', '|'.join(q.get('alts') or [])),
                                 ('year', q.get('year')), ('season', q.get('season')), ('episode', q.get('episode')))
             if v not in (None, ''))
    path = 'plugin://plugin.video.nova/?a=mysrc_links&' + urlencode(p)
    r = json.loads(xbmc.executeJSONRPC(json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': 'Files.GetDirectory',
                                                   'params': {'directory': path, 'media': 'video',
                                                              'properties': ['plot']}})))
    return rpc_rows((r.get('result') or {}).get('files'))


def mysrc_find(t, title_links=None, log=None):
    """My sources for a target -> (cands, skipped)"""
    log = log or (lambda m: None)
    if title_links is None:
        title_links = _rpc_title_links
    tv = t.get('kind') == 'episode'
    aliases = [a for a in t.get('aliases') or [] if a and a != t.get('title')]
    q = {'type': 'tv' if tv else 'movie', 'title': t.get('title') or (aliases[0] if aliases else ''),
         'alts': aliases[:8], 'year': t.get('year'), 'season': t.get('season') if tv else None,
         'episode': t.get('episode') if tv else None}
    try:
        rows, skipped = title_links(q)
    except LookupError:
        return [], [{'from': 'My sources', 'why': 'no_nova'}]
    except Exception as exc:
        log('my sources: %s' % type(exc).__name__)
        return [], [{'from': 'My sources', 'why': 'error'}]
    if skipped:
        log('my sources skipped: %s' % json.dumps(skipped, ensure_ascii=False)[:600])
    return mysrc_cands(rows), skipped or []
