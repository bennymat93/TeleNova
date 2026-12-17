# -*- coding: utf-8 -*-
"""Trailers (11.2, twin of web/trailer.js): TMDb videos first (YouTube, Trailer before Teaser, official first,
the viewer's language before English), else a YouTube search "<title> <year> trailer" (yt.search_videos, no key).
Played through the YouTube add-on (it plays without ads or keys). pick / pick_yt / query are pure (tests)."""
import re

_ID = re.compile(r'^[A-Za-z0-9_-]{11}$')
_RANK = {'Trailer': 0, 'Teaser': 1, 'Clip': 3, 'Featurette': 4}
_WORD = re.compile(u'trailer|teaser|טריילר|טיזר|трейлер|тизер', re.I | re.U)
TEXT = {'he': (u'טריילר', u'לא נמצא טריילר לכותר הזה'), 'en': ('Trailer', 'No trailer found for this title'),
        'ru': (u'Трейлер', u'Трейлер для этого названия не найден')}


def label(lang, i=0):
    return (TEXT.get(lang) or TEXT['en'])[i]


def pick(videos, lang='en'):
    ok = [v for v in (videos or []) if v and v.get('site') == 'YouTube' and _ID.match(str(v.get('key') or '')) and v.get('type') in _RANK]
    lr = lambda v: 0 if v.get('iso_639_1') == lang else 1 if v.get('iso_639_1') == 'en' else 2
    ok.sort(key=lambda v: (_RANK[v['type']], 0 if v.get('official') else 1, lr(v)))
    return ok[0]['key'] if ok else ''


def _norm(s):
    return re.sub(r'[\W_]+', ' ', (s or '').lower(), flags=re.U).strip()


def pick_yt(items, title):
    want = [w for w in _norm(title).split(' ') if len(w) > 1]
    for v in items or []:
        if not v or not _ID.match(str(v.get('id') or '')) or v.get('short') or not _WORD.search(v.get('title') or ''):
            continue
        secs = v.get('secs') or 0
        if secs and not 20 <= secs <= 360:
            continue
        n = ' %s ' % _norm(v.get('title'))
        if all((' %s ' % w) in n for w in want):
            return v['id']
    return ''


def query(title, year='', season=None):
    return ('%s %s trailer' % (title, ('season %s' % season) if season is not None else year)).replace('  ', ' ').strip()


def find(kind, tmdb_id, title, year='', lang='en', season=None):
    from resources.lib import common
    if tmdb_id:
        try:
            path = '/%s/%s%s/videos' % ('tv' if kind in ('tv', 'series') else 'movie', tmdb_id,
                                         '/season/%s' % season if season is not None and kind in ('tv', 'series') else '')
            k = pick((common.tmdb(path, include_video_language='%s,en,null' % lang) or {}).get('results'), lang)
            if k:
                return k
        except Exception:                       # no key / no answer: the search below
            pass
    if not title:
        return ''
    try:
        from resources.lib import yt
        k = pick_yt(yt.search_videos(query(title, year, season)), title)
    except Exception:
        return ''
    # 11.11.0: the web twin's 11.8.0 fallback - a Hebrew / Russian title rarely names the film the way the YouTube
    # trailers do (their titles are mostly the original name): the original title from TMDb is searched next
    if not k and tmdb_id:
        try:
            d = common.tmdb('/%s/%s' % ('tv' if kind in ('tv', 'series') else 'movie', tmdb_id)) or {}
            orig = (d.get('original_title') or d.get('original_name') or '').strip()
            if orig and _norm(orig) != _norm(title):
                k = pick_yt(yt.search_videos(query(orig, year, season)), orig)
        except Exception:
            pass
    return k


def play(kind, tmdb_id, title, year=''):
    import xbmc
    import xbmcgui
    from resources.lib.common import ui_lang
    lang = ui_lang()
    key = find(kind, tmdb_id, title, year, lang)
    if not key:
        xbmcgui.Dialog().notification(label(lang), label(lang, 1), xbmcgui.NOTIFICATION_INFO, 3000)
        return
    from resources.lib.yt import PLAY
    xbmc.executebuiltin('PlayMedia(%s)' % (PLAY % key))
