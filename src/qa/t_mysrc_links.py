# -*- coding: utf-8 -*-
"""python src/qa/t_mysrc_links.py - 11.0.2 Kodi My sources links for ONE title (films AND episodes), mocks only:
every name, episode by number, Jellyfin series->season->episode, Plex allLeaves, Xtream VOD / get_series_info,
skipped reasons (no key, content, not checked, http error)."""
import io
import os
import sys

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'plugin.video.nova', 'resources', 'lib'))
import mysources as M  # noqa: E402

n = [0]


def ok(name):
    n[0] += 1
    print('ok', n[0], name)


q = {'type': 'tv', 'title': 'The Office', 'alts': [u'המשרד'], 'season': 2, 'episode': 3}
assert M.title_forms({'title': 'The Office', 'original': 'the office', 'alts': [u'המשרד', '']}) == ['The Office', u'המשרד']
assert M.ep_hit('The.Office.S02E03.720p.mkv', q) and M.ep_hit('the office 2x03.mp4', q)
assert not M.ep_hit('The.Office.S02E13.mkv', q) and not M.ep_hit('The.Office.S01E03.mkv', q)
assert M.ep_hit('Episode 3.mkv', q, 'The Office/Season 2') and not M.ep_hit('Episode 3.mkv', q)
assert M.ep_hit(u'המשרד עונה 2 פרק 3', q)
assert M.name_hit(u'המשרד עונה 2 פרק 3', ['The Office', u'המשרד']) and not M.name_hit('Officer.Down', ['The Office'])
ok('forms, episode numbers, whole words')

idx = [{'n': 'The Office S02E03', 'u': 'https://a.test/1.mkv', 'k': 'series'}, {'n': 'The Office S02E04', 'u': 'https://a.test/2.mkv', 'k': 'series'},
       {'n': 'The Office live', 'u': 'https://a.test/l.m3u8', 'k': 'live'}]
assert [x['u'] for x in M.match_for(idx, q)] == ['https://a.test/1.mkv']
film = {'type': 'movie', 'title': 'Heat', 'year': 1995}
r = M.match_for([{'n': 'Heat (1995)', 'u': 'https://a/h', 'k': 'movie'}, {'n': 'Heat (2013)', 'u': 'https://a/h2', 'k': 'movie'}], film)
assert [bool(x.get('year_off')) for x in r] == [False, True]
ok('index match: episodes, year mark, live out')


class HTTPErr(Exception):
    code = 404


def get_json(url, h):
    assert 'api_key=' not in url and 'X-Plex-Token=' not in url
    if 'jf.test/Items?searchTerm=' in url and 'IncludeItemTypes=Series' in url:
        return {'Items': [{'Id': 'S1', 'Name': 'The Office'}]}
    if 'jf.test/Shows/S1/Episodes?season=2' in url:
        return {'Items': [{'Id': 'E3', 'Name': 'Olympics', 'ParentIndexNumber': 2, 'IndexNumber': 3}, {'Id': 'E4', 'ParentIndexNumber': 2, 'IndexNumber': 4}]}
    if 'jf.test/Items?searchTerm=' in url and 'IncludeItemTypes=Movie' in url:
        return {'Items': [{'Id': 'M1', 'Name': 'Heat', 'Type': 'Movie'}]}
    if 'px.test/hubs/search' in url:
        return {'MediaContainer': {'Hub': [{'Metadata': [{'type': 'show', 'ratingKey': '77', 'title': 'The Office'}]}]}}
    if 'px.test/library/metadata/77/allLeaves' in url:
        return {'MediaContainer': {'Metadata': [{'type': 'episode', 'parentIndex': 2, 'index': 3, 'title': 'O', 'Media': [{'Part': [{'key': '/p/9.mkv'}]}]}]}}
    if 'xt.test/player_api.php' in url and url.endswith('get_series'):
        return [{'series_id': 5, 'name': 'The Office (US)'}]
    if 'get_series_info&series_id=5' in url:
        return {'episodes': {'2': [{'id': '901', 'episode_num': 3, 'container_extension': 'mkv'}]}}
    if url.endswith('get_vod_streams'):
        return [{'stream_id': 11, 'name': 'Heat (1995)', 'container_extension': 'mp4'}]
    raise HTTPErr('404')


lst = [{'id': 'j', 'type': 'jellyfin', 'name': 'JF', 'url': 'https://jf.test', 'content': 'mixed'},
       {'id': 'p', 'type': 'plex', 'name': 'PX', 'url': 'https://px.test', 'content': 'mixed'},
       {'id': 'x', 'type': 'xtream', 'name': 'XT', 'url': 'http://xt.test', 'content': 'mixed'},
       {'id': 'd', 'type': 'dir', 'name': 'DIR', 'url': 'https://d.test/', 'content': 'mixed'},
       {'id': 'nk', 'type': 'emby', 'name': 'NOKEY', 'url': 'https://e.test', 'content': 'mixed'},
       {'id': 'lv', 'type': 'm3u', 'name': 'LIVE', 'url': 'https://l.test/a.m3u', 'content': 'live'},
       {'id': 'nc', 'type': 'rss', 'name': 'NEW', 'url': 'https://r.test/f', 'content': 'mixed'},
       {'id': 'bad', 'type': 'emby', 'name': 'BAD', 'url': 'https://bad.test', 'content': 'mixed'},
       {'id': 'st', 'type': 'stremio', 'name': 'ST', 'url': 'https://s.test', 'content': 'mixed'}]
tok = {'j': {'token': 'JK'}, 'p': {'token': 'PK'}, 'x': {'user': 'u1', 'pass': 'p1'}, 'bad': {'token': 'B'}}
rows, sk = M.links_for(q, lst, tok, get_json, lambda s: idx if s['id'] == 'd' else None)
files = [r['file'] for r in rows]
assert 'https://jf.test/Videos/E3/stream?static=true|X-Emby-Token=JK' in files, files
assert 'https://px.test/p/9.mkv|X-Plex-Token=PK' in files
assert 'http://xt.test/series/u1/p1/901.mkv' in files
assert 'https://a.test/1.mkv' in files and len(rows) == 4, files
assert dict((x['from'], x['why']) for x in sk) == {'NOKEY': 'no_key', 'LIVE': 'content_live', 'NEW': 'not_checked', 'BAD': 'http_404'}, sk
ok('episode: Jellyfin, Plex, Xtream, dir; skipped reasons')

rows, sk = M.links_for(film, lst[:3], tok, get_json, lambda s: None)
assert sorted(r['file'] for r in rows) == ['http://xt.test/movie/u1/p1/11.mp4', 'https://jf.test/Videos/M1/stream?static=true|X-Emby-Token=JK'], rows
assert M.links_for({'type': 'tv', 'title': 'Xyz'}, lst, tok, get_json, lambda s: None)[1] == [{'from': 'My sources', 'why': 'no_episode'}]
ok('film: Jellyfin movies, Xtream VOD; no episode number reported')
print('t_mysrc_links.py: all %d passed' % n[0])
