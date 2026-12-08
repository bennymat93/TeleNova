# -*- coding: utf-8 -*-
"""V10: what Kodi 19 does not have yet. On Kodi 20 and later every helper hands back Kodi's own object.

  vtag(li) / mtag(li)   the info tag of a list item; Kodi 19 has no setters there, so they go through setInfo / setCast
  Actor(...)            one cast entry for vtag(li).setCast()
  uid(tag)              the TMDB id of the video that plays (InfoTagVideo.getUniqueID is new in Kodi 20)
  has_values(...)       does a settings.xml already hold these values (Kodi 19 rewrites the file in its own way)
"""
import json
import xml.etree.ElementTree as ET

KEYS = {'setTitle': 'title', 'setOriginalTitle': 'originaltitle', 'setPlot': 'plot', 'setTagLine': 'tagline', 'setYear': 'year',
        'setMediaType': 'mediatype', 'setTvShowTitle': 'tvshowtitle', 'setSeason': 'season', 'setEpisode': 'episode',
        'setPremiered': 'premiered', 'setFirstAired': 'aired', 'setDuration': 'duration', 'setMpaa': 'mpaa', 'setGenres': 'genre',
        'setStudios': 'studio', 'setCountries': 'country', 'setDirectors': 'director', 'setComment': 'comment'}


class OldTag(object):
    """the Kodi 20 setters on a Kodi 19 list item; everything else is the real tag"""

    def __init__(self, li, tag, kind):
        self._li, self._tag, self._kind = li, tag, kind

    def __getattr__(self, name):
        if name in KEYS:
            return lambda value: self._li.setInfo(self._kind, {KEYS[name]: value})
        return getattr(self._tag, name)

    def setRating(self, rating, votes=0, type='', isdefault=False):
        self._li.setRating(type or 'default', float(rating), int(votes), bool(isdefault or not type))

    def setUniqueIDs(self, ids, default=''):
        self._li.setUniqueIDs({k: str(v) for k, v in ids.items()}, default)

    def setCast(self, actors):
        self._li.setCast(actors)


def _tag(li, tag, kind):
    return tag if hasattr(tag, 'setTitle') or hasattr(tag, 'setPlot') else OldTag(li, tag, kind)


def vtag(li):
    return _tag(li, li.getVideoInfoTag(), 'video')


def mtag(li):
    return _tag(li, li.getMusicInfoTag(), 'music')


def Actor(name, role='', order=-1, thumbnail=''):
    import xbmc
    if hasattr(xbmc, 'Actor'):
        return xbmc.Actor(name, role, order, thumbnail)
    return {'name': name, 'role': role, 'order': str(order), 'thumbnail': thumbnail}


def uid(tag, key='tmdb'):
    if hasattr(tag, 'getUniqueID'):
        return tag.getUniqueID(key)
    import xbmc
    r = json.loads(xbmc.executeJSONRPC(json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': 'Player.GetItem',
                                                   'params': {'playerid': 1, 'properties': ['uniqueid']}})))
    return (((r.get('result') or {}).get('item') or {}).get('uniqueid') or {}).get(key) or ''


def has_values(text, want):
    try:
        have = {s.get('id'): s.text or '' for s in ET.fromstring(text).iter('setting')}
    except ET.ParseError:
        return False
    return all(have.get(k) == v for k, v in want.items())
