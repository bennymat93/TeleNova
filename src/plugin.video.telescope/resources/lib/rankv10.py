# -*- coding: utf-8 -*-
"""V10 P10 (linkspec flag `rank_v10`, setting link_v10_rank_v10): one merged list over every source, ordered by
linkcore.rank - the same function and weights as the web (web/sources.js rankRows). This file only turns a public
source row (sources.Finder._public) into what rank() reads. No Kodi imports."""
from . import linkcore, parser

TOP = 8                 # rows of the merged list before "show N more"
CODEC = {'avc': 'h264', 'hevc': 'hevc', 'av1': 'av1'}
FIRST = ('en', 'he', 'ru')


def on(override=None):
    try:
        return bool(linkcore.flag('rank_v10', None if override in ('', None) else override))
    except Exception:
        return False


def device(caps):
    """mediaflags.device_caps -> the device profile. Static: Kodi decodes every format, what a TV box has no chip for
    only in software. The viewer's own av1_support setting wins."""
    caps = caps or {}
    av1 = caps.get('av1')
    if av1 is None:
        av1 = 'soft' if caps.get('platform') in ('android', 'linux') else True
    return {'video': {'h264': True, 'hevc': True, 'av1': av1}}


def _int(v):
    try:
        return int(str(v or 0).lower().replace('p', '') or 0)
    except ValueError:
        return 0


def cand(c, i, runtime=0):
    b, probe = (c.get('backend') or 'tg').lower(), c.get('probe') or 'untested'
    b = 'tg' if b == 'telemedia' else b
    if c.get('dropped') or probe in ('error', 'dead', 'mismatch', 'bad-container'):
        avail = 'dead'
    elif b == 'torrent':
        avail = 'swarm' if (c.get('p2p') or {}).get('state') == 'verified' else 'uncached'
    elif probe == 'ok':
        avail = 'ready'
    elif b == 'tg':
        avail = 'held'
    elif b == 'rd':
        avail = 'owned' if c.get('rd_owned') else 'cached' if c.get('rd_pre') == 'ready' else \
            'hint' if c.get('rd_cached') or probe == 'rd' else 'uncached'
    else:
        avail = 'unknown'
    secs, size, speed = int(c.get('duration') or runtime or 0), int(c.get('size') or 0), c.get('speed') or 0
    langs = [str(x).lower() for x in c.get('langs') or []]
    audio = parser.audio_of(c)[0]           # the same answer as the row's badge
    subs = sorted(set(x[:2] for x in langs if x.endswith('_sub')))
    if c.get('he_audio_inside') and 'he' not in audio:
        audio.append('he')
    if (c.get('he_sub_inside') or c.get('he_sub_synced')) and 'he' not in subs:
        subs.append('he')
    name = (c.get('file') or '').lower()
    q = c.get('source') or ''
    if q == 'bluray' and 'remux' in name:
        q = 'remux'
    elif q == 'web':
        q = 'webrip' if 'webrip' in name.replace('-', '') else 'webdl'
    return {'key': str(i), 'src': 'torrent' if b == 'torrent' else b, 'avail': avail, 'res': _int(c.get('quality')), 'quality': q,
            'codec': CODEC.get(str(c.get('codec') or '').lower(), ''), 'size': size, 'runtimeS': secs or None,
            'seeders': (c.get('p2p') or {}).get('seeds') or None, 'langs': audio, 'subs': subs,
            'tongue': 'first' if [x for x in audio if x in FIRST or x == 'multi'] else 'other' if audio else '',
            'slow': bool(c.get('heavy') or c.get('smooth') is False or (secs and size and speed and speed * secs < size)),
            'noplay': bool(c.get('device_warn')), 'doubt': bool(c.get('loose') or 0 < (c.get('match') or 0) < 60),
            'repack': 'repack' in name, 'proper': 'proper' in name, 'upscaled': 'upscale' in name}


def merge(rows, link=0, runtime=0, caps=None, lang='he'):
    """rows best first, each with 'rk' = the reasons (linkcore.why_text gives their words). link: bytes per second; lang: the
    interface language, for subtitles only (sound: en, he, ru, whatever the interface - owner 08/12)"""
    prefs = {'res': 1080, 'subLangs': [lang], 'runtimeS': int(runtime or 0) or None}
    got = linkcore.rank([cand(c, i, runtime) for i, c in enumerate(rows)], device(caps), prefs, {'bps': int((link or 0) * 8)})
    out = []
    for g in got:
        c = rows[int(g['key'])]
        c['rk'] = [g['drop']] if g.get('drop') else g['reasons']
        out.append(c)
    return out
