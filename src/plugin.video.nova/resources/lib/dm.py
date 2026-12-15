# -*- coding: utf-8 -*-
"""6.7.5: Dailymotion search for the hub, through Dailymotion's own public Data API (no key, family filter on).

Only the list is read here (title, picture, length, channel). Nothing is extracted from the video page: playback
is handed to the Dailymotion add-on of the official Kodi repository, so the video plays inside Kodi's player.
The source is searched only while that add-on is installed (providers.available) - a row that could not play is
never listed."""
import requests

API = 'https://api.dailymotion.com/videos'
FIELDS = 'id,title,thumbnail_large_url,duration,owner.screenname,description'
PLAY = 'plugin://plugin.video.telescope/?mode=playdm&id=%s'   # 11.1.x: TeleScope's own resolver (dmresolve.py), no ads, no third-party add-on


def player_id(value):
    """6.7.6: the owner's Dailymotion Player ID (setting dm_player_id, synced between devices; the web app builds
    the official embed address with it). A plain id, not a secret: letters and digits only, 3-16 of them
    (6.7.7: the same rule as web/embedplay.js DM_PID and web/services.js; Dailymotion player ids are short, e.g. x1ab2).
    -> the id, or '' when the text is not one (never put into an address as it is)."""
    v = str(value or '').strip()
    return v if 3 <= len(v) <= 16 and v.isascii() and v.isalnum() else ''


def _clock(secs):
    try:
        secs = int(secs or 0)
    except (TypeError, ValueError):
        return ''
    if secs <= 0:
        return ''
    h, m, s = secs // 3600, secs % 3600 // 60, secs % 60
    return '%d:%02d:%02d' % (h, m, s) if h else '%d:%02d' % (m, s)


def parse(data):
    """the API answer -> [{id, title, thumb, channel, duration, secs, plot}] (bad rows are dropped)"""
    out = []
    for v in (data or {}).get('list') or []:
        vid = v.get('id') if isinstance(v, dict) else None
        if not isinstance(vid, str) or not vid.isalnum() or not v.get('title'):
            continue
        out.append({'id': vid, 'title': str(v['title']).strip(), 'thumb': v.get('thumbnail_large_url') or '',
                    'channel': v.get('owner.screenname') or '', 'duration': _clock(v.get('duration')),
                    'secs': int(v.get('duration') or 0), 'plot': (v.get('description') or '')[:400]})
    return out


def search(q, limit=25, timeout=8):
    r = requests.get(API, params={'search': q, 'fields': FIELDS, 'limit': limit, 'sort': 'relevance',
                                  'family_filter': 'true', 'page': 1},
                     headers={'User-Agent': 'TeleNova'}, timeout=timeout)
    r.raise_for_status()
    return parse(r.json())
