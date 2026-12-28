# -*- coding: utf-8 -*-
"""TVmaze (CC BY-SA 4.0) show index, <= 2 requests/s, plus an incremental episode-count backlog."""
import os
import time

from util import get_json, log, dump, load

API = 'https://api.tvmaze.com'
LANG = {'English': 'en', 'Hebrew': 'he', 'Russian': 'ru', 'Japanese': 'ja', 'Korean': 'ko', 'Chinese': 'zh', 'Spanish': 'es',
        'French': 'fr', 'German': 'de', 'Italian': 'it', 'Portuguese': 'pt', 'Turkish': 'tr', 'Arabic': 'ar', 'Hindi': 'hi',
        'Dutch': 'nl', 'Swedish': 'sv', 'Norwegian': 'no', 'Danish': 'da', 'Finnish': 'fi', 'Polish': 'pl', 'Thai': 'th',
        'Ukrainian': 'uk', 'Czech': 'cs', 'Greek': 'el', 'Hungarian': 'hu', 'Romanian': 'ro', 'Indonesian': 'id',
        'Tagalog': 'tl', 'Vietnamese': 'vi', 'Persian': 'fa', 'Malay': 'ms', 'Tamil': 'ta', 'Telugu': 'te', 'Bengali': 'bn',
        'Icelandic': 'is', 'Croatian': 'hr', 'Serbian': 'sr', 'Bulgarian': 'bg', 'Slovak': 'sk', 'Slovenian': 'sl',
        'Lithuanian': 'lt', 'Latvian': 'lv', 'Estonian': 'et', 'Georgian': 'ka', 'Armenian': 'hy', 'Kazakh': 'kk',
        'Welsh': 'cy', 'Irish': 'ga', 'Catalan': 'ca', 'Basque': 'eu', 'Galician': 'gl', 'Urdu': 'ur', 'Marathi': 'mr',
        'Malayalam': 'ml', 'Kannada': 'kn', 'Punjabi': 'pa', 'Afrikaans': 'af', 'Mongolian': 'mn', 'Albanian': 'sq'}
GAP = 0.5   # 2 req/s, half of TVmaze's 20 per 10 s


def _row(s):
    net = s.get('network') or s.get('webChannel') or {}
    country = ((net.get('country') or {}).get('code') or '').upper()
    prem = s.get('premiered') or ''
    img = (s.get('image') or {}).get('medium') or ''
    ext = s.get('externals') or {}
    return {'id': s['id'], 'name': s.get('name') or '', 'lang': LANG.get(s.get('language') or '', ''),
            'year': int(prem[:4]) if prem[:4].isdigit() else 0, 'genres': s.get('genres') or [], 'country': country,
            'weight': s.get('weight') or 0, 'imdb': ext.get('imdb') or '', 'img': img.replace('https://static.tvmaze.com', ''),
            'anime': s.get('type') == 'Animation' and country == 'JP'}


def shows(cache_dir, max_pages=1000, fetch=get_json):
    """All shows from /shows?page=N until 404; page files cached so reruns are cheap."""
    os.makedirs(cache_dir, exist_ok=True)
    cached = sorted(f for f in os.listdir(cache_dir) if f.startswith('tvm_'))
    for f in cached[-2:]:                        # the newest pages still grow: always re-read them
        os.remove(os.path.join(cache_dir, f))
    out = []
    for p in range(max_pages):
        path = os.path.join(cache_dir, 'tvm_%03d.json' % p)
        page = load(path)
        if page is None:
            data = fetch('%s/shows?page=%d' % (API, p), ok404=True)
            time.sleep(GAP)
            if data is None:
                break
            page = [_row(s) for s in data]       # a page covers 250 ids; deleted shows make it shorter
            dump(page, path)
        out.extend(page)
    log('tvmaze: %d shows' % len(out))
    return out


def episodes(state, show_ids, budget, fetch=get_json, since_week=True, deadline=None, cursor=None, save=None):
    """Updates state {id: count} for changed shows plus a backlog of at most `budget` shows. Returns state.
    deadline: stop there (the backlog of 90,000 shows takes many runs). cursor: {'ts': time of the last changed show
    counted}, so the next run goes on from it and does not count the same week again. save(state): called every 500
    shows, so a stopped run keeps its work."""
    changed = []
    if since_week:
        try:
            upd = fetch(API + '/updates/shows?since=week') or {}
            last = (cursor or {}).get('ts') or 0
            changed = sorted((int(v or 0), int(k)) for k, v in upd.items() if int(k) in show_ids and int(v or 0) > last)
            time.sleep(GAP)
        except Exception as e:   # noqa
            log('tvmaze updates failed: %s' % e)
    have = set(int(k) for k in state)
    ts = {i: t for t, i in changed}
    todo = [i for _, i in changed] + [i for i in sorted(show_ids) if i not in have]
    seen = set()
    n = 0
    for i in todo:
        if i in seen:
            continue
        if n >= budget or (deadline and time.time() > deadline):
            break
        seen.add(i)
        try:
            eps = fetch('%s/shows/%d/episodes' % (API, i), ok404=True)
        except Exception as e:   # noqa
            log('  eps %d failed: %s' % (i, e))
            continue
        state[str(i)] = len(eps or [])
        if cursor is not None and i in ts:
            cursor['ts'] = max(cursor.get('ts') or 0, ts[i])
        n += 1
        if save and n % 500 == 0:
            save(state)
        time.sleep(GAP)
    log('tvmaze episodes: %d shows counted this run, %d in state' % (n, len(state)))
    return state
