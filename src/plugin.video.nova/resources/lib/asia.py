# -*- coding: utf-8 -*-
"""9.0.x (4טז): Asian series rows. TMDb discover by origin country -> seasons -> episodes (the normal TMDb screens)
-> play through the normal source search. With no TMDb answer (no key / no network to TMDb) a key-less fallback:
the curated list resources/data/asia_series.json (same file as web/data/asia_series.json) + Cinemeta for the
seasons and the episodes with their synopsis. Pure functions on top (tested by src/qa/t_asia_kodi.py)."""
import json
import os

# (code, he, en, ru, TMDb origin countries, key-less list key)
COUNTRIES = (
    ('kr', 'סדרות קוריאניות', 'Korean dramas', 'Корейские дорамы', 'KR', 'kr'),
    ('cn', 'סדרות סיניות', 'Chinese dramas', 'Китайские дорамы', 'CN|TW|HK', 'cn'),
    ('jp', 'סדרות יפניות', 'Japanese dramas', 'Японские дорамы', 'JP', 'jp'),
    ('th', 'סדרות תאילנדיות', 'Thai dramas', 'Тайские дорамы', 'TH', ''),
    ('anime', 'אנימה', 'Anime', 'Аниме', 'JP', 'anime'),
)
CINEMETA = 'https://v3-cinemeta.strem.io/meta/series/%s.json'


def country(code):
    for c in COUNTRIES:
        if c[0] == code:
            return c
    return None


def label(code, lang):
    c = country(code)
    if not c:
        return code
    return {'he': c[1], 'ru': c[3]}.get(lang, c[2])


def discover_params(code):
    """the TMDb /discover/tv filters of a row (anime = Japanese animation; dramas leave animation out)"""
    c = country(code)
    if not c:
        return {}
    p = {'with_origin_country': c[4], 'sort_by': 'popularity.desc', 'vote_count.gte': 5}
    if code == 'anime':
        p['with_genres'] = 16
    else:
        p['without_genres'] = '16,10762,10764,10767'    # animation, kids, reality, talk: not "dramas"
    return p


def load_list(path=None):
    if not path:
        path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'data', 'asia_series.json')
    try:
        with open(path, encoding='utf-8') as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def keyless_rows(data, code):
    """[{id: 'tt..', name, year}] of a row from the curated list (only IMDb ids Cinemeta knows)"""
    c = country(code)
    if not c or not c[5]:
        return []
    out = []
    for it in (data or {}).get(c[5]) or []:
        if isinstance(it, dict) and str(it.get('id', '')).startswith('tt') and it.get('name'):
            out.append({'id': it['id'], 'name': it['name'], 'year': str(it.get('year') or '')})
    return out


def meta_seasons(meta):
    """sorted season numbers (> 0) of a Cinemeta meta"""
    s = set()
    for v in (meta or {}).get('videos') or []:
        try:
            n = int(v.get('season'))
        except (TypeError, ValueError):
            continue
        if n > 0:
            s.add(n)
    return sorted(s)


def meta_episodes(meta, season):
    """[{s, e, name, plot, aired, thumb}] of one season, in order, one row per episode number"""
    seen = {}
    for v in (meta or {}).get('videos') or []:
        try:
            s, e = int(v.get('season')), int(v.get('episode') if v.get('episode') is not None else v.get('number'))
        except (TypeError, ValueError):
            continue
        if s != int(season) or e <= 0 or e in seen:
            continue
        seen[e] = {'s': s, 'e': e, 'name': v.get('name') or v.get('title') or '',
                   'plot': v.get('overview') or v.get('description') or '',
                   'aired': (v.get('released') or v.get('firstAired') or '')[:10], 'thumb': v.get('thumbnail') or ''}
    return [seen[k] for k in sorted(seen)]


def fetch_meta(imdb, get):
    """get(url) -> parsed JSON; {} on any failure"""
    try:
        d = get(CINEMETA % imdb)
        return d.get('meta') or {} if isinstance(d, dict) else {}
    except Exception:
        return {}
