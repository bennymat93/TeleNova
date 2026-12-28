# -*- coding: utf-8 -*-
"""Wikidata (CC0) films and series via WDQS SPARQL, one query at a time, chunked by year, split by month on timeout."""
import datetime
from http.client import HTTPException
import json
import os
import time
import urllib.error
import urllib.parse

from util import http, log, dump, load

WDQS = 'https://query.wikidata.org/sparql'
FILM = ['wd:Q11424', 'wd:Q506240', 'wd:Q202866', 'wd:Q93204', 'wd:Q24862']
SERIES = ['wd:Q5398426', 'wd:Q1259759', 'wd:Q526877', 'wd:Q63952888']
PORN = 'wd:Q185529'
TVMAZE_PROP = 'P8600'   # "TVmaze series ID" (checked by check_props() at build time)

LIST = u"""SELECT ?item (MIN(?d) AS ?date) (SAMPLE(?cls) AS ?klass) WHERE {
  VALUES ?cls { %(classes)s }
  ?item wdt:P31 ?cls ; %(dateprop)s ?d .
  FILTER(?d >= "%(a)sT00:00:00Z"^^xsd:dateTime && ?d < "%(b)sT00:00:00Z"^^xsd:dateTime)
} GROUP BY ?item"""

DETAIL = u"""SELECT ?item (SAMPLE(?lhe) AS ?he) (SAMPLE(?len) AS ?en) (SAMPLE(?lru) AS ?ru) (SAMPLE(?ot) AS ?orig)
 (GROUP_CONCAT(DISTINCT ?gl;separator="|") AS ?genres) (GROUP_CONCAT(DISTINCT ?cc;separator="|") AS ?countries)
 (SAMPLE(?lc) AS ?lang) (SAMPLE(?tm) AS ?tmdbm) (SAMPLE(?tt) AS ?tmdbt) (SAMPLE(?im) AS ?imdb) (SAMPLE(?tv) AS ?tvmaze)
 (SAMPLE(?al) AS ?anilist) (SAMPLE(?sl) AS ?sitelinks) (SAMPLE(?hw) AS ?hewiki) (SAMPLE(?porn) AS ?adult)
WHERE {
  VALUES ?item { %(items)s }
  OPTIONAL { ?item wdt:P136|wdt:P31 ?porn FILTER(?porn = %(porn)s) }
  OPTIONAL { ?item rdfs:label ?lhe FILTER(LANG(?lhe) = "he") }
  OPTIONAL { ?item rdfs:label ?len FILTER(LANG(?len) = "en") }
  OPTIONAL { ?item rdfs:label ?lru FILTER(LANG(?lru) = "ru") }
  OPTIONAL { ?item wdt:P1476 ?ot }
  OPTIONAL { ?item wdt:P136 ?g . ?g rdfs:label ?gl FILTER(LANG(?gl) = "en") }
  OPTIONAL { ?item wdt:P495 ?c . ?c wdt:P297 ?cc }
  OPTIONAL { ?item wdt:P364 ?l . ?l wdt:P218 ?lc }
  OPTIONAL { ?item wdt:P4947 ?tm }
  OPTIONAL { ?item wdt:P4983 ?tt }
  OPTIONAL { ?item wdt:P345 ?im }
  OPTIONAL { ?item wdt:%(tvp)s ?tv }
  OPTIONAL { ?item wdt:P8729 ?al }
  OPTIONAL { ?item wikibase:sitelinks ?sl }
  OPTIONAL { ?hwa schema:about ?item ; schema:isPartOf <https://he.wikipedia.org/> ; schema:name ?hw }
}
GROUP BY ?item"""
BATCH = 400


class Timeout(Exception):
    pass


def sparql(query, fetch=None):
    """Run one query. Raises Timeout when WDQS gives up (so the caller can split)."""
    fetch = fetch or http
    body = urllib.parse.urlencode({'query': query, 'format': 'json'}).encode('ascii')
    try:
        raw = fetch(WDQS, data=body, headers={'Accept': 'application/sparql-results+json',
                                              'Content-Type': 'application/x-www-form-urlencoded'}, timeout=75, tries=4)
    except urllib.error.HTTPError as e:
        if e.code in (500, 502, 503, 504):
            raise Timeout(str(e.code))
        raise
    except (OSError, EOFError, HTTPException) as e:          # socket timeout, an answer cut in the middle
        raise Timeout(str(e))
    txt = raw.decode('utf-8', 'replace')
    if 'java.util.concurrent.TimeoutException' in txt or not txt.lstrip().startswith('{'):
        raise Timeout('wdqs timeout')
    return json.loads(txt)['results']['bindings']


def _v(b, k):
    x = b.get(k)
    return x['value'] if x else ''


def parse(rows, kind, listed=None):
    """rows: detail bindings; listed: {Q: (date, class)} from the list query (absent in old single-query tests)."""
    out = []
    listed = listed or {}
    for b in rows:
        q = _v(b, 'item').rsplit('/', 1)[-1]
        if not q.startswith('Q'):
            continue
        d, cls = listed.get(q, (_v(b, 'date'), _v(b, 'klass').rsplit('/', 1)[-1]))
        if _v(b, 'adult'):
            out.append({'q': q, 'kind': kind, 'adult': True, 'year': 0, 'he': '', 'en': '', 'ru': '', 'o': '',
                        'genres': ['pornographic film'], 'countries': [], 'lang': '', 'tmdb': '', 'imdb': '',
                        'tvmaze': '', 'anilist': '', 'sitelinks': 0, 'hewiki': '', 'anime': False, 'animated': False,
                        'doc': False, 'short': False})
            continue
        out.append({
            'q': q, 'kind': kind, 'year': int(d[:4]) if d[:4].isdigit() else 0,
            'he': _v(b, 'he'), 'en': _v(b, 'en'), 'ru': _v(b, 'ru'), 'o': _v(b, 'orig'),
            'genres': [g for g in _v(b, 'genres').split('|') if g],
            'countries': sorted(set(c.upper() for c in _v(b, 'countries').split('|') if c)),
            'lang': _v(b, 'lang').lower(),
            'tmdb': _v(b, 'tmdbm') if kind == 'm' else _v(b, 'tmdbt'),
            'imdb': _v(b, 'imdb'), 'tvmaze': _v(b, 'tvmaze'), 'anilist': _v(b, 'anilist'),
            'sitelinks': int(_v(b, 'sitelinks') or 0), 'hewiki': _v(b, 'hewiki'),
            'anime': cls == 'Q63952888', 'animated': cls == 'Q202866', 'doc': cls == 'Q93204', 'short': cls == 'Q24862',
        })
    return out


def _months(year):
    for m in range(1, 13):
        a = datetime.date(year, m, 1)
        b = datetime.date(year + (m == 12), 1 if m == 12 else m + 1, 1)
        yield a.isoformat(), b.isoformat()


def _halves(a, b):
    da, db = datetime.date.fromisoformat(a), datetime.date.fromisoformat(b)
    mid = da + (db - da) // 2
    return [(a, mid.isoformat()), (mid.isoformat(), b)]


def fetch_range(kind, a, b, fetch=None, pause=1.0, depth=0):
    """Rows for [a,b). Splits the range in halves (year->months->days) when WDQS times out."""
    classes = ' '.join(FILM if kind == 'm' else SERIES)
    dateprop = 'wdt:P577' if kind == 'm' else 'wdt:P577|wdt:P580'
    q = LIST % {'classes': classes, 'dateprop': dateprop, 'a': a, 'b': b}
    try:
        rows = sparql(q, fetch)
        time.sleep(pause)
        listed = {}
        for r in rows:
            k = _v(r, 'item').rsplit('/', 1)[-1]
            if k.startswith('Q'):
                listed[k] = (_v(r, 'date'), _v(r, 'klass').rsplit('/', 1)[-1])
        return details(kind, listed, fetch, pause)
    except Timeout:
        da, db = datetime.date.fromisoformat(a), datetime.date.fromisoformat(b)
        if (db - da).days <= 1 or depth > 10:
            log('  wikidata: giving up on %s %s..%s' % (kind, a, b))
            return []
        log('  wikidata: timeout %s %s..%s -> split' % (kind, a, b))
        time.sleep(pause * 5)
        parts = list(_months(da.year)) if 300 < (db - da).days <= 366 and da.month == 1 and da.day == 1 else _halves(a, b)
        out = []
        for x, y in parts:
            out.extend(fetch_range(kind, x, y, fetch, pause, depth + 1))
        return out


def details(kind, listed, fetch=None, pause=1.0, batch=None):
    """Detail rows for the listed items, BATCH at a time (halving the batch when a query times out)."""
    qs = sorted(listed, key=lambda x: int(x[1:]))
    out, i, n = [], 0, batch or BATCH
    while i < len(qs):
        chunk = qs[i:i + n]
        q = DETAIL % {'items': ' '.join('wd:' + x for x in chunk), 'porn': PORN, 'tvp': TVMAZE_PROP}
        try:
            rows = sparql(q, fetch)
        except Timeout:
            if n <= 10:
                log('  wikidata: detail batch at %s failed, skipped %d items' % (chunk[0], len(chunk)))
                i += n
                continue
            n //= 2
            time.sleep(pause * 5)
            continue
        out.extend(parse(rows, kind, listed))
        i += len(chunk)
        n = min(BATCH, n * 2) if n < BATCH else n
        time.sleep(pause)
    return out


def check_props(fetch=None):
    """Confirms the TVmaze property id by its English label; returns it (falls back to the default)."""
    try:
        rows = sparql(u'SELECT ?p WHERE { ?p a wikibase:Property ; rdfs:label "TVmaze series ID"@en }', fetch)
        if rows:
            return _v(rows[0], 'p').rsplit('/', 1)[-1]
    except Exception as e:   # noqa
        log('  wikidata: property check failed: %s' % e)
    return TVMAZE_PROP


def chunks(years):
    """List-query ranges: the WDQS cost is mostly the class scan, so sparse early years go in wide ranges."""
    ys = list(years)
    out, i = [], 0
    while i < len(ys):
        y = ys[i]
        width = 40 if y < 1930 else 10 if y < 1970 else 3 if y < 1995 else 1
        j = min(i + width, len(ys)) - 1
        out.append((y, ys[j]))
        i = j + 1
    return out


def run(cache_dir, years, kinds=('m', 's'), fetch=None, pause=1.0, deadline=None, max_age=None, missing=None):
    """Fetches each (kind, year range) once; finished chunks are kept in cache_dir so a stopped build resumes.
    max_age (days): chunks older than that are read again, the oldest first, after every missing one; when the time
    ends or the new answer is much smaller (WDQS gave up on a part), the old chunk stays.
    missing: a list that receives the ranges with no data at all - the caller must not publish such a build."""
    global TVMAZE_PROP
    TVMAZE_PROP = check_props(fetch)
    os.makedirs(cache_dir, exist_ok=True)
    order = sorted(((k, c) for k in kinds for c in chunks(years)), key=lambda x: -x[1][0])   # newest first
    got, stale = {}, []
    path = lambda kind, y0, y1: os.path.join(cache_dir, 'wd_%s_%d_%d.json' % (kind, y0, y1))
    late = lambda: deadline and time.time() > deadline

    def read(kind, y0, y1):
        rows = fetch_range(kind, '%04d-01-01' % y0, '%04d-01-01' % (y1 + 1), fetch, pause)
        log('wikidata %s %d-%d: %d' % (kind, y0, y1, len(rows)))
        return rows

    for kind, (y0, y1) in order:
        p = path(kind, y0, y1)
        rows = load(p)
        if rows is None:
            if late():
                log('wikidata %s %d-%d: time budget used, left for the next run' % (kind, y0, y1))
                if missing is not None:
                    missing.append('%s %d-%d' % (kind, y0, y1))
                continue
            rows = read(kind, y0, y1)
            dump(rows, p)
        elif max_age is not None and time.time() - os.path.getmtime(p) > max_age * 86400:
            stale.append((os.path.getmtime(p), kind, y0, y1))
        got[(kind, y0, y1)] = rows
    for _, kind, y0, y1 in sorted(stale):
        if late():
            log('wikidata: time budget used, the other old ranges are read again in the next run')
            break
        rows, old = read(kind, y0, y1), got[(kind, y0, y1)]
        if len(rows) < len(old) * 0.9:
            log('wikidata %s %d-%d: only %d of %d came back, the old ones stay' % (kind, y0, y1, len(rows), len(old)))
            continue
        dump(rows, path(kind, y0, y1))
        got[(kind, y0, y1)] = rows
    out = []
    for kind, (y0, y1) in order:
        out.extend(got.get((kind, y0, y1), []))
    return out
