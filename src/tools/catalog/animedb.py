# -*- coding: utf-8 -*-
"""anime-offline-database (ODbL 1.0) from its latest GitHub release."""
import json
import os
import re

from util import http, get_json, log

REL = 'https://api.github.com/repos/manami-project/anime-offline-database/releases/latest'


def fetch(cache_dir):
    os.makedirs(cache_dir, exist_ok=True)
    path = os.path.join(cache_dir, 'animedb.json')
    if not os.path.exists(path):
        rel = get_json(REL, headers={'Accept': 'application/vnd.github+json'})
        assets = rel.get('assets') or []
        pick = [a for a in assets if a['name'] == 'anime-offline-database-minified.json']   # the others are dead-entry lists
        if not pick:
            raise RuntimeError('animedb: no JSON asset in release %s' % rel.get('tag_name'))
        with open(path, 'wb') as f:
            f.write(http(pick[0]['browser_download_url'], timeout=300))
    with open(path, 'rb') as f:
        data = json.loads(f.read().decode('utf-8'))
    rows = []
    for a in data.get('data') or []:
        ids = {}
        for u in a.get('sources') or []:
            m = re.search(r'(anilist\.co/anime|myanimelist\.net/anime|kitsu\.(?:io|app)/anime)/(\d+)', u)
            if m:
                ids[m.group(1).split('.')[0]] = int(m.group(2))
        tags = [t.lower() for t in a.get('tags') or []]
        if 'hentai' in tags or 'erotica' in tags or 'ecchi' in tags:
            continue
        season = a.get('animeSeason') or {}
        score = a.get('score') or {}
        pic = a.get('picture') or ''
        rows.append({'title': a.get('title') or '', 'syn': a.get('synonyms') or [], 'type': a.get('type') or '',
                     'year': season.get('year') or 0, 'tags': tags, 'anilist': ids.get('anilist', 0),
                     'mal': ids.get('myanimelist', 0), 'kitsu': ids.get('kitsu', 0), 'pic': pic,
                     'score': score.get('arithmeticMean') or 0, 'nsrc': len(a.get('sources') or [])})
    log('animedb: %d titles' % len(rows))
    return rows
