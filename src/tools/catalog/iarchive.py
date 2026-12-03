# -*- coding: utf-8 -*-
"""Internet Archive public-domain / CC films via the official scrape API (cursor paging)."""
import os
import re
import time
import urllib.parse

from util import get_json, log, dump, load

SCRAPE = 'https://archive.org/services/search/v1/scrape'
# same family filter as web/app.js ADULT and the add-on's ia.py
ADULT = ('(naturis* OR nudis* OR nude OR nudity OR erot* OR porn* OR sex OR sexy OR xxx OR adult OR softcore OR hentai OR '
         u'эрот* OR порн* OR секс* OR '
         u'нудис* OR עירום OR ארוט*)')
OPEN = re.compile(r'^https?://(www\.)?creativecommons\.org/(publicdomain/(zero|mark)/|licenses/)', re.I)
COLLECTIONS = ['feature_films', 'classic_tv', 'silent_films', 'film_noir', 'sci-fihorror', 'comedy_films', 'short_films',
               'animationandcartoons', 'Film_Noir', 'cartoons']


def _one(v):
    return (v[0] if isinstance(v, list) and v else v) or ''


def fetch(cache_dir, max_items=200000, fetch=get_json):
    os.makedirs(cache_dir, exist_ok=True)
    path = os.path.join(cache_dir, 'ia.json')
    rows = load(path)
    if rows is not None:
        return rows
    col = ' OR '.join('collection:%s' % c for c in COLLECTIONS)
    q = '(%s) AND mediatype:movies AND licenseurl:* AND NOT subject:%s AND NOT title:%s' % (col, ADULT, ADULT)
    rows, cursor, seen = [], None, set()
    while len(rows) < max_items:
        p = {'q': q, 'fields': 'identifier,title,year,downloads,licenseurl,language,collection', 'count': 10000}
        if cursor:
            p['cursor'] = cursor
        d = fetch(SCRAPE + '?' + urllib.parse.urlencode(p))
        for it in d.get('items') or []:
            lic = _one(it.get('licenseurl'))
            ident = it.get('identifier')
            if not ident or ident in seen or not OPEN.match(str(lic).strip()):
                continue
            seen.add(ident)
            y = str(_one(it.get('year')))[:4]
            rows.append({'id': ident, 'title': str(_one(it.get('title')))[:300], 'year': int(y) if y.isdigit() else 0,
                         'downloads': int(it.get('downloads') or 0), 'lic': lic})
        cursor = d.get('cursor')
        time.sleep(1)
        if not cursor:
            break
    dump(rows, path)
    log('archive: %d open-licence films' % len(rows))
    return rows
