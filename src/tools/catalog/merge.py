# -*- coding: utf-8 -*-
"""Merges Wikidata + TVmaze + anime-offline-database + Internet Archive into one deterministic, ranked title list."""
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
GM = json.load(open(os.path.join(HERE, 'genre_map.json'), encoding='utf-8'))
CODES = GM['codes']
HEB = re.compile(u'[֐-׿]')
CYR = re.compile(u'[Ѐ-ӿ]')
LAT = re.compile(u'^[\\x00-\\u024f\\s]+$')
ANIME_ADULT = ('hentai', 'erotica', 'ecchi')


def wd_genres(labels, flags):
    out = set()
    for lab in labels:
        lab = lab.lower()
        if 'pornograph' in lab or 'erotic' in lab:
            return None                       # adult: dropped
        for kw, code in GM['keywords']:
            if kw in lab:
                out.add(code)
                break
    for f, code in (('animated', 'animation'), ('doc', 'documentary'), ('short', 'short'), ('anime', 'anime')):
        if flags.get(f):
            out.add(code)
    if 'anime' in out:
        out.add('animation')
    return out


def _pct(items, sig):
    """key -> percentile in [0,1] (1 = most popular) by signal; ties share the lower percentile."""
    vals = sorted(set(sig(x) for x in items))
    if len(vals) < 2:
        return {id(x): 0.0 for x in items}
    pos = {v: i / float(len(vals) - 1) for i, v in enumerate(vals)}
    return {id(x): pos[sig(x)] for x in items}


def _new(key, typ):
    return {'key': key, 'type': typ, 'year': 0, 'genres': set(), 'countries': [], 'lang': '', 'he': '', 'en': '', 'ru': '',
            'o': '', 'tmdb': 0, 'imdb': '', 'tvmaze': 0, 'anilist': 0, 'ia': '', 'hewiki': '', 'imgKind': 0, 'imgPath': '',
            'pop': 0.0, 'src': set()}


def _int(s):
    try:
        return int(s)
    except (TypeError, ValueError):
        return 0


def merge(wd, tvm, anime, ia):
    stats = {'adultDropped': 0, 'nameless': 0}
    by = {}
    # 1. Wikidata (dedupe chunks: an item can sit in several years / classes)
    for r in wd:
        g = wd_genres(r['genres'], r)
        if g is None:
            stats['adultDropped'] += 1
            continue
        t = by.get('w' + r['q'])
        if t is None:
            t = by['w' + r['q']] = _new('w' + r['q'], 1 if r['kind'] == 'm' else 2)
            t['src'].add('wikidata')
        if r['kind'] == 's' and r.get('anime'):
            t['type'] = 3
        if r['year'] and (not t['year'] or r['year'] < t['year']):
            t['year'] = r['year']
        t['genres'] |= g
        for c in r['countries']:
            if c not in t['countries'] and re.match(r'^[A-Z]{2}$', c):
                t['countries'].append(c)
        for f in ('he', 'en', 'ru', 'o', 'lang', 'imdb', 'hewiki'):
            t[f] = t[f] or r.get(f, '')
        t['tmdb'] = t['tmdb'] or _int(r['tmdb'])
        t['tvmaze'] = t['tvmaze'] or _int(r['tvmaze'])
        t['anilist'] = t['anilist'] or _int(r['anilist'])
        t['_sl'] = max(t.get('_sl', 0), r['sitelinks'])
    wds = list(by.values())
    pw = _pct(wds, lambda x: x.get('_sl', 0))
    for t in wds:
        t['pop'] = pw[id(t)]
    idx_tvm = {t['tvmaze']: t for t in wds if t['tvmaze']}
    idx_imdb = {}
    for t in sorted(wds, key=lambda x: x['key']):
        if t['imdb']:
            idx_imdb.setdefault(t['imdb'], t)
    idx_al = {t['anilist']: t for t in wds if t['anilist']}
    # 2. TVmaze
    pt = _pct(tvm, lambda x: x['weight'])
    for s in tvm:
        t = idx_tvm.get(s['id']) or (idx_imdb.get(s['imdb']) if s['imdb'] else None)
        if t is None or t['type'] == 1:
            t = by.setdefault('t%d' % s['id'], _new('t%d' % s['id'], 3 if s['anime'] else 2))
            t['en'] = t['en'] or s['name']
            t['imdb'] = t['imdb'] or s['imdb']
        t['src'].add('tvmaze')
        t['tvmaze'] = s['id']
        t['year'] = t['year'] or s['year']
        t['lang'] = t['lang'] or s['lang']
        if s['country'] and s['country'] not in t['countries']:
            t['countries'].append(s['country'])
        if not t['genres']:
            t['genres'] = set(GM['tvmaze'][g] for g in s['genres'] if g in GM['tvmaze'])
        if s['img']:
            t['imgKind'], t['imgPath'] = 2, s['img']
        t['pop'] = max(t['pop'], pt[id(s)])
    # 3. anime-offline-database
    pa = _pct(anime, lambda x: (x['score'], x['nsrc']))
    for a in anime:
        if any(x in a['tags'] for x in ANIME_ADULT):
            stats['adultDropped'] += 1
            continue
        t = idx_al.get(a['anilist']) if a['anilist'] else None
        if t is None:
            key = 'n%d' % a['anilist'] if a['anilist'] else ('nm%d' % a['mal'] if a['mal'] else ('nk%d' % a['kitsu'] if a['kitsu'] else ''))
            if not key:
                continue
            t = by.setdefault(key, _new(key, 3))
            t['o'] = t['o'] or a['title']
            for syn in a['syn']:
                if not t['he'] and HEB.search(syn):
                    t['he'] = syn
                elif not t['ru'] and CYR.search(syn):
                    t['ru'] = syn
            t['year'] = t['year'] or a['year']
            t['lang'] = t['lang'] or 'ja'
            if not t['countries']:
                t['countries'] = ['JP']
        t['src'].add('animedb')
        t['type'] = 3
        t['anilist'] = t['anilist'] or a['anilist']
        g = set(GM['animedb'][x] for x in a['tags'] if x in GM['animedb'])
        t['genres'] |= g | {'anime', 'animation'}
        if a['pic'] and t['imgKind'] in (0, 1):
            t['imgKind'], t['imgPath'] = 3, a['pic']
        t['pop'] = max(t['pop'], pa[id(a)])
    # 4. Internet Archive open-licence films
    pi = _pct(ia, lambda x: x['downloads'])
    for it in ia:
        t = by.setdefault('i' + it['id'], _new('i' + it['id'], 4))
        t['src'].add('archive')
        t['ia'] = it['id']
        t['en'] = t['en'] or it['title']
        t['year'] = t['year'] or it['year']
        t['imgKind'] = 4
        t['pop'] = max(t['pop'], pi[id(it)])
    out = []
    for t in by.values():
        if not (t['he'] or t['en'] or t['ru'] or t['o']):
            stats['nameless'] += 1
            continue
        if t['imgKind'] == 0 and t['imdb']:
            t['imgKind'] = 1
        if not (1870 < t['year'] < 2126):
            t['year'] = 0
        t['countries'] = t['countries'][:2]
        out.append(t)
    out.sort(key=lambda x: (-round(x['pop'], 9), x['key']))
    return out, stats
