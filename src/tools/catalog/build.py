# -*- coding: utf-8 -*-
"""Open-catalogue builder CLI (Python 3.8).

  python build.py --full   --out dist/v1 --cache .cache        weekly full build
  python build.py --light  --out dist/v1 --cache .cache        daily: TMDB counts + TVmaze updates/episodes, reuse the rest
  python build.py --sample --out dist/v1 --cache .cache        one year of Wikidata + 2 TVmaze pages + small slices (live)
  python build.py --fixture --out <dir>                        offline synthetic fixture for tests (no network)

9.4.3: the live catalogue sits in the TeleNova repo itself (catalog/v1, GitHub Pages). With --site the build keeps the
title order already published (new titles at the end; --rerank re-ranks everything) and rewrites only changed files:
  python build.py --light --site --out catalog/v1 --cache .cache
"""
import argparse
import datetime
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import animedb  # noqa: E402
import iarchive  # noqa: E402
import merge  # noqa: E402
import pack  # noqa: E402
import tmdb_exports  # noqa: E402
import tvmaze  # noqa: E402
import wikidata  # noqa: E402
from util import dump, load, log, get_json  # noqa: E402

SITE = os.path.join(HERE, 'site')
LIVE = 'https://bennymat93.github.io/TeleNova/catalog/v1/'


def _now():
    return datetime.datetime.utcnow().replace(microsecond=0).isoformat() + 'Z'


def fixture_inputs():
    """Deterministic synthetic inputs: ~1000 titles, Hebrew/Russian names, niqqud, finals, yo, an adult item to drop."""
    wd, tvm, anime, ia = [], [], [], []
    seeds = [(u'המטריקס', 'The Matrix', u'Матрица', 1999, 'Q83495', 603, 'tt0133093'),
             (u'שָׁלוֹם', 'Shalom', u'Ёлки', 2010, 'Q900001', 0, ''),
             (u'מלך האריות', 'The Lion King', u'Король Лев', 1994, 'Q36479', 8587, 'tt0110357')]
    for he, en, ru, y, q, tm, im in seeds:
        wd.append({'q': q, 'kind': 'm', 'year': y, 'he': he, 'en': en, 'ru': ru, 'o': en, 'genres': ['science fiction film', 'action film'],
                   'countries': ['US'], 'lang': 'en', 'tmdb': str(tm or ''), 'imdb': im, 'tvmaze': '', 'anilist': '',
                   'sitelinks': 200, 'hewiki': he, 'anime': False, 'animated': False, 'doc': False, 'short': False})
    gl = ['drama film', 'comedy film', 'horror film', 'documentary film', 'war film', 'romance film', 'crime film', 'western film']
    cs = ['US', 'IL', 'RU', 'FR', 'JP', 'GB', 'DE', 'IN']
    ls = ['en', 'he', 'ru', 'fr', 'ja', 'en', 'de', 'hi']
    for i in range(700):
        k = i % 8
        wd.append({'q': 'Q%d' % (1000 + i), 'kind': 'm' if i % 3 else 's', 'year': 1920 + (i * 7) % 105,
                   'he': (u'סרט %d' % i) if k in (1, 3) else '', 'en': 'Title %d %s' % (i, gl[k].split()[0]),
                   'ru': (u'Фильм %d' % i) if k in (2, 5) else '', 'o': '', 'genres': [gl[k]],
                   'countries': [cs[k]] + (['FR'] if i % 11 == 0 and cs[k] != 'FR' else []), 'lang': ls[k],
                   'tmdb': str(10000 + i) if i % 2 else '', 'imdb': 'tt%07d' % (500000 + i) if i % 4 == 0 else '',
                   'tvmaze': str(i) if i % 3 == 0 and i % 6 == 0 else '', 'anilist': '', 'sitelinks': i % 97,
                   'hewiki': '', 'anime': False, 'animated': False, 'doc': k == 3, 'short': False})
    wd.append({'q': 'Q999999', 'kind': 'm', 'year': 2000, 'he': '', 'en': 'Adult thing', 'ru': '', 'o': '',
               'genres': ['pornographic film'], 'countries': [], 'lang': '', 'tmdb': '', 'imdb': '', 'tvmaze': '', 'anilist': '',
               'sitelinks': 1, 'hewiki': '', 'anime': False, 'animated': False, 'doc': False, 'short': False})
    for i in range(0, 300):
        tvm.append({'id': i, 'name': 'Show %d' % i, 'lang': 'en', 'year': 1990 + i % 35, 'genres': ['Drama', 'Comedy'][i % 2:],
                    'country': 'US', 'weight': i % 100, 'imdb': '', 'img': '/uploads/images/medium_portrait/%d.jpg' % i, 'anime': False})
    for i in range(150):
        anime.append({'title': 'Anime %d' % i, 'syn': [u'Аниме %d' % i], 'type': 'TV', 'year': 2000 + i % 25,
                      'tags': ['action'] if i % 2 else ['romance'], 'anilist': 20000 + i, 'mal': 0, 'kitsu': 0,
                      'pic': 'https://cdn.example.org/a/%d.jpg' % i, 'score': i % 10, 'nsrc': 3})
    anime.append({'title': 'Bad', 'syn': [], 'type': 'OVA', 'year': 2001, 'tags': ['hentai'], 'anilist': 29999, 'mal': 0,
                  'kitsu': 0, 'pic': '', 'score': 1, 'nsrc': 1})
    for i in range(60):
        ia.append({'id': 'pd_film_%d' % i, 'title': 'Public Domain Film %d' % i, 'year': 1925 + i, 'downloads': i * 13,
                   'lic': 'http://creativecommons.org/publicdomain/mark/1.0/'})
    tmdb = {'date': '2026-12-01', 'adultExcluded': True, 'movie': 1100123, 'tv': 201456, 'person': 4000000,
            'collection': 7000, 'network': 6000, 'company': 200000, 'keyword': 70000}
    return wd, tvm, anime, ia, tmdb


def _src(date, n, lic):
    return {'date': date, 'items': n, 'licence': lic}


def main(argv=None):
    ap = argparse.ArgumentParser()
    m = ap.add_mutually_exclusive_group(required=True)
    m.add_argument('--full', action='store_true')
    m.add_argument('--light', action='store_true')
    m.add_argument('--sample', action='store_true')
    m.add_argument('--fixture', action='store_true')
    ap.add_argument('--out', required=True)
    ap.add_argument('--cache', default=os.path.join(HERE, '.cache'))
    ap.add_argument('--build-time', default='')
    ap.add_argument('--years', default='', help='e.g. 1990-2026 (default: 1870..this year)')
    ap.add_argument('--eps-budget', type=int, default=20000)
    ap.add_argument('--part-size', type=int, default=pack.PART)
    ap.add_argument('--no-tmdb', action='store_true')
    ap.add_argument('--site', action='store_true', help='9.4.3: catalog/v1 layout - frozen order, hashes, changed files only')
    ap.add_argument('--rerank', action='store_true', help='with --site: re-rank every title (rewrites nearly every file)')
    ap.add_argument('--no-state', action='store_true', help='with --site: keep the committed state/ snapshot as it is')
    ap.add_argument('--wd-minutes', type=float, default=210, help='Wikidata time budget; unfinished ranges wait for the next run')
    ap.add_argument('--eps-minutes', type=float, default=60, help='TVmaze episode counts: time budget, the rest waits for the next run')
    ap.add_argument('--max-age', type=float, default=5, help='--full: cached source data older than this many days is read again')
    a = ap.parse_args(argv)
    build = a.build_time or _now()
    day = build[:10]
    t0 = time.time()
    if a.fixture:
        wd, tvm, anime, ia, tmdb = fixture_inputs()
        titles, st = merge.merge(wd, tvm, anime, ia)
        eps = {str(i): 10 + i for i in range(0, 300, 2)}
        srcs = {'wikidata': _src(day, len(wd), 'CC0-1.0'), 'tvmaze': _src(day, len(tvm), 'CC-BY-SA-4.0'),
                'animedb': _src(day, len(anime), 'ODbL-1.0'), 'archive': _src(day, len(ia), 'per-item')}
        man, size = pack.pack(titles, a.out, build, tmdb, srcs, eps, SITE, part_size=a.part_size)
        log('fixture: %d titles, %d bytes, %s' % (man['total'], size, st))
        return man
    this_year = datetime.datetime.utcnow().year
    if a.years:
        y0, y1 = [int(x) for x in a.years.split('-')]
    else:
        y0, y1 = (2020, 2020) if a.sample else (1870, this_year)
    years = range(y0, y1 + 1)
    os.makedirs(a.cache, exist_ok=True)
    if a.light:
        wd = load(os.path.join(a.cache, 'wd_all.json'), [])
        anime = load(os.path.join(a.cache, 'anime_all.json'), [])
        ia = load(os.path.join(a.cache, 'ia_all.json'), [])
        if not wd:
            log('light build: no cached Wikidata - run --full first')
            return 2
        tvm = tvmaze.shows(os.path.join(a.cache, 'tvm'))
    else:
        missing = []
        wd = wikidata.run(os.path.join(a.cache, 'wd'), years, pause=1.0, deadline=t0 + a.wd_minutes * 60,
                          max_age=a.max_age, missing=missing)
        if missing and a.site:
            # publishing now would drop every title of these years; the chunks read so far wait in the cache
            log('not finished: %d Wikidata ranges are left, nothing is published - the next run goes on from here' % len(missing))
            return 3
        dump(wd, os.path.join(a.cache, 'wd_all.json'))
        tvm = tvmaze.shows(os.path.join(a.cache, 'tvm'), max_pages=2 if a.sample else 1000)
        for old in (os.path.join(a.cache, 'anime', 'animedb.json'), os.path.join(a.cache, 'ia', 'ia.json')):
            if os.path.exists(old) and time.time() - os.path.getmtime(old) > a.max_age * 86400:
                os.remove(old)
        anime = animedb.fetch(os.path.join(a.cache, 'anime'))
        if a.sample:
            anime = anime[:3000]
        dump(anime, os.path.join(a.cache, 'anime_all.json'))
        ia = iarchive.fetch(os.path.join(a.cache, 'ia'), max_items=2000 if a.sample else 200000)
        dump(ia, os.path.join(a.cache, 'ia_all.json'))
    eps = load(os.path.join(a.cache, 'tvmaze_eps.json'))
    if eps is None:
        eps = get_json(LIVE + 'state/tvmaze_eps.json', ok404=True) if not a.sample else {}
        eps = eps or {}
    epath, cpath = os.path.join(a.cache, 'tvmaze_eps.json'), os.path.join(a.cache, 'tvmaze_cursor.json')
    cursor = load(cpath, {})
    eps = tvmaze.episodes(eps, set(s['id'] for s in tvm), 50 if a.sample else a.eps_budget,
                          deadline=time.time() + a.eps_minutes * 60, cursor=cursor, save=lambda st: dump(st, epath))
    dump(eps, epath)
    dump(cursor, cpath)
    tmdb = None if a.no_tmdb else tmdb_exports.run()
    titles, st = merge.merge(wd, tvm, anime, ia)
    srcs = {'wikidata': _src(day, len(set(r['q'] for r in wd)), 'CC0-1.0'), 'tvmaze': _src(day, len(tvm), 'CC-BY-SA-4.0'),
            'animedb': _src(day, len(anime), 'ODbL-1.0'), 'archive': _src(day, len(ia), 'per-item')}
    if a.site:
        keys, old = ([], None) if a.rerank else pack.prev_order(a.out)
        if keys:
            if len(titles) < len(keys) * 0.9:
                log('refused: %d titles, %d are published - a source came back almost empty' % (len(titles), len(keys)))
                return 4
            titles, start = pack.freeze(titles, keys)
            order, ps = old.get('order') or day, old.get('partSize') or a.part_size
        else:
            start, order, ps = len(titles), day, a.part_size
        man, size = pack.pack(titles, a.out, build, tmdb, srcs, None if a.no_state else eps, SITE, part_size=ps, site=True,
                              order=order, append_from=start, keep=('state/tvmaze_eps.json', 'size.json'))
        log('site: %s' % man.get('_report'))
        rep = man.pop('_report', None)
        if rep:
            dump(rep, os.path.join(a.cache, 'last_report.json'))
        log('built %d titles in %.0f s, %.1f MB, dropped %s' % (man['total'], time.time() - t0, size / 1048576.0, st))
        return man
    man, size = pack.pack(titles, a.out, build, tmdb, srcs, eps, SITE, part_size=a.part_size)
    log('built %d titles (%s) in %.0f s, %.1f MB, dropped %s' % (man['total'], man['counts']['open'], time.time() - t0, size / 1048576.0, st))
    return man


if __name__ == '__main__':
    r = main()
    sys.exit(r if isinstance(r, int) else 0)
