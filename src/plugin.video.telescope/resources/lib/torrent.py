# -*- coding: utf-8 -*-
"""7.2 (4יב): torrent rows from the owner's OWN sources (his Stremio add-ons / servers, My sources).

TeleNova adds no torrent indexer of its own. A stream that carries an infoHash or a magnet: link is kept as a row
(backend 'torrent') and played through Real-Debrid when that route exists, else through an engine the user
installed himself (torengine.py: Torrest / TorrServer / Elementum). Nothing here is bundled, nothing is downloaded
here.

Every P2P check (metadata, peer count, pieces) contacts the swarm and so exposes the IP: it is P2P activity and
runs only after the device enable (torrent_p2p), the one-time notice (torrent_notice_ok) and, when asked for, a VPN
(torrent_vpn_required). Before that the row is 'pending' with a reason - shown, never auto-played, never dropped.

Pure Python 3.8, no Kodi imports (qa/t_torrent.py). The same state / reason strings as web/torrent.js."""
import base64
import binascii
import re

from . import linkcore              # V10 P1: the shared file matcher (pure, no Kodi imports)

try:
    from urllib.parse import parse_qs, quote, urlsplit
except ImportError:                                  # pragma: no cover
    from urlparse import parse_qs, urlsplit           # noqa
    from urllib import quote                          # noqa

P2P_MIN_PEERS = 3
CHECK_TOP = 3            # at most 3 swarms looked at per list, never more at once
META_S = 10              # metadata deadline per swarm
TOTAL_S = 15             # the whole check
META_V10_S = 8           # V10 P8 (flag p2p): metadata deadline
JOIN_V10_S = 2           # ... how long the finished list waits for the swarm checks
V10 = None               # None = the linkspec flag `p2p`; True / False / 'true' set by a harness or the caller's setting
SIZE_TOL = 0.03          # a file is the advertised one within +-3% (exact size: behaviorHints.videoSize)
SIZE_TOL_TEXT = 0.25     # a size read from the caption text is rounded ('1.4 GB'), maybe the pack's: loose

PENDING = ('p2p_off', 'p2p_notice', 'vpn_needed', 'engine_missing', 'checking', 'p2p_unchecked')
REJECTED = ('no_metadata', 'no_peers', 'seeds', 'file_mismatch', 'size_mismatch', 'pack', 'pieces_missing',
            'no_browser_peers', 'engine_error')
NO_REMEMBER = ('no_browser_peers', 'engine_missing')      # about this device, not the link

# the device settings (same ids on web); per device, never synced
DEFAULTS = {'torrent_p2p': False, 'torrent_engine': 'auto', 'torrserver_url': '', 'torrent_up_kbps': 150,
            'torrent_keep': 'delete', 'torrent_cache_mb': 2048, 'torrent_vpn_required': False,
            'torrent_notice_ok': ''}
ENGINES = ('auto', 'torrest', 'torrserver', 'elementum')

_HEX = re.compile(r'^[0-9a-fA-F]{40}$')
_B32 = re.compile(r'^[A-Za-z2-7]{32}$')
_SE = re.compile(r'\bs(\d{1,2})[ ._-]?e(\d{1,3})\b|\b(\d{1,2})x(\d{2,3})\b', re.I)
_VIDEO = re.compile(r'\.(mkv|mp4|m4v|avi|ts|m2ts|mov|wmv|webm|mpg|mpeg)$', re.I)


def v10():
    return bool(linkcore.flag('p2p', None if V10 in ('', None) else V10))


def norm_hash(h):
    """40 hex / 32 base32 -> 40 lowercase hex, else ''"""
    h = (h or '').strip()
    if _HEX.match(h):
        return h.lower()
    if _B32.match(h):
        try:
            return binascii.hexlify(base64.b32decode(h.upper())).decode('ascii').lower()
        except (binascii.Error, ValueError, TypeError):
            return ''
    return ''


def parse_magnet(s):
    """'magnet:?xt=urn:btih:<hash>&dn=..&tr=..' -> {'hash', 'dn', 'tr': [...]} or None"""
    s = (s or '').strip()
    if not s.lower().startswith('magnet:?'):
        return None
    q = parse_qs(s[8:], keep_blank_values=False)
    h = ''
    for xt in q.get('xt') or []:
        if xt.lower().startswith('urn:btih:'):
            h = norm_hash(xt[9:])
            if h:
                break
    if not h:
        return None
    return {'hash': h, 'dn': (q.get('dn') or [''])[0], 'tr': [t for t in q.get('tr') or [] if t]}


def magnet(t):
    """{'hash', 'name', 'trackers'} -> a magnet link"""
    out = 'magnet:?xt=urn:btih:%s' % t['hash']
    if t.get('name'):
        out += '&dn=%s' % quote(t['name'], safe='')
    for tr in (t.get('trackers') or [])[:20]:
        out += '&tr=%s' % quote(tr, safe='')
    return out


def from_stream(st, host='', i=0):
    """a Stremio stream with infoHash (or a magnet: url) -> a torrent row, else None.
    Its link key is 'h:<hash>:<fileIdx>', the same as web rowKey and nextlink.key."""
    st = st or {}
    link = st.get('url') or ''
    m = parse_magnet(link) if link.lower().startswith('magnet:') else None
    h = norm_hash(st.get('infoHash') or '') or (m or {}).get('hash', '')
    if not h:
        return None
    idx = st.get('fileIdx')
    try:
        idx = int(idx) if idx is not None else None
    except (TypeError, ValueError):
        idx = None
    trackers = [x[8:] for x in st.get('sources') or [] if isinstance(x, str) and x.startswith('tracker:')]
    trackers += (m or {}).get('tr') or []
    hints = st.get('behaviorHints') or {}
    text = '\n'.join(x for x in [st.get('title') or '', st.get('description') or '', st.get('name') or ''] if x)
    fname = hints.get('filename') or (st.get('title') or st.get('name') or (m or {}).get('dn') or 'video').split('\n')[0]
    size = hints.get('videoSize') or 0
    exact = bool(size)
    if not size:
        mm = re.search(r'(\d+(?:\.\d+)?)\s*(GB|MB)', text, re.I)
        if mm:
            size = float(mm.group(1)) * (1024 ** 3 if mm.group(2).upper() == 'GB' else 1024 ** 2)
    if not re.search(r'\.[a-z0-9]{2,4}$', fname):
        fname += '.mkv'
    tor = {'hash': h, 'idx': idx, 'name': (m or {}).get('dn') or fname, 'trackers': trackers[:20]}
    return {
        'chat_id': 0, 'msg_id': i, 'file': fname, 'size': int(size), 'mime': 'video/x-matroska',
        'duration': 0, 'width': 0, 'height': 0, 'caption': text, 'chat_title': host, 'date': 0,
        'doc_id': 'bt:%s:%s' % (h, idx), 'is_video_attr': True, 'backend': 'torrent', 'url': None,
        'trusted_id': True, 'torrent': tor, 'size_exact': exact, 'p2p': pending('p2p_off'), 'src': host,
    }


def pending(why):
    return {'state': 'pending', 'why': why}


def rejected(why, **kw):
    d = {'state': 'rejected', 'why': why}
    d.update(kw)
    return d


def gate(cfg, engine=None, vpn=None):
    """may this device touch a swarm now? -> None (yes) or the pending reason.
    cfg: the torrent_* settings; engine: the detected engine name or None; vpn: True / False / None (unknown)."""
    cfg = cfg or {}
    if not cfg.get('torrent_p2p'):
        return 'p2p_off'
    if not cfg.get('torrent_notice_ok'):
        return 'p2p_notice'
    if cfg.get('torrent_vpn_required') and vpn is not True:
        return 'vpn_needed'
    if not engine:
        return 'engine_missing'
    return None


def _ep(name):
    m = _SE.search(name or '')
    return (int(m.group(1) or m.group(3)), int(m.group(2) or m.group(4))) if m else None


MATCH_FLAG = None        # V10 P1: None = the linkspec flag `match`; True / False set by a harness or the service


def pick_file(files, row, want=None):
    """the file of the torrent that is the row: its fileIdx, else the episode wanted, else the biggest video.
    -> (index, file) or (None, why)"""
    files = [f for f in files or [] if isinstance(f, dict)]
    if not files:
        return None, 'no_metadata'
    tor = (row or {}).get('torrent') or {}
    idx = tor.get('idx')
    if linkcore.flag('match', MATCH_FLAG) and (linkcore.is_episode(want) or (idx is None and linkcore.is_film(want))):
        # V10 P1: the wanted episode through the shared matcher; the row's index counts only when it is that episode
        if idx is not None and not 0 <= idx < len(files):
            return None, 'file_mismatch'
        m = linkcore.match_file(files, want, {'fileIdx': idx})
        if m.get('error'):
            return None, 'pack' if m['error'] == 'pack_no_match' else 'file_mismatch'
        return m['index'], files[m['index']]
    if idx is not None:
        if 0 <= idx < len(files):
            return idx, files[idx]
        return None, 'file_mismatch'
    want = want or {}
    vids = [(i, f) for i, f in enumerate(files) if _VIDEO.search(f.get('name') or '')]
    if want.get('season') is not None and want.get('episode') is not None:
        se = (int(want['season']), int(want['episode']))
        hit = [(i, f) for i, f in vids if _ep(f.get('name')) == se]
        if not hit:
            return None, 'pack'
        return max(hit, key=lambda x: x[1].get('size') or 0)
    if not vids:
        return None, 'file_mismatch'
    return max(vids, key=lambda x: x[1].get('size') or 0)


def verdict(meta, row, want=None, min_peers=P2P_MIN_PEERS):
    """what the engine saw of the swarm -> row['p2p'].
    meta: {'error'?, 'files': [{'name', 'size'}], 'peers', 'seeds', 'pieces' (0..1 of the first minutes, or None)}"""
    meta = meta or {}
    if meta.get('error'):
        return rejected('engine_error', err=str(meta['error'])[:60])
    if not meta.get('files'):
        return rejected('no_metadata')
    peers, seeds = int(meta.get('peers') or 0), int(meta.get('seeds') or 0)
    i, f = pick_file(meta['files'], row, want)
    if i is None:
        return rejected(f)
    out = {'peers': peers, 'seeds': seeds, 'file': f.get('name') or '', 'size': int(f.get('size') or 0), 'idx': i}
    adv = int((row or {}).get('size') or 0)
    exact = (row or {}).get('size_exact') is not False      # old rows without the flag: as before
    pack_text = not exact and want and want.get('episode') is not None    # a caption size of a pack: not the file's
    if adv and out['size'] and not pack_text and abs(out['size'] - adv) > adv * (SIZE_TOL if exact else SIZE_TOL_TEXT):
        return rejected('size_mismatch', **out)
    if want and want.get('episode') is not None:
        se = _ep(out['file'])
        if se and se != (int(want['season']), int(want['episode'])):
            return rejected('file_mismatch', **out)
    if peers + seeds <= 0:
        return rejected('no_peers', **out)
    if max(seeds, peers) < min_peers:
        return rejected('seeds', **out)
    pc = meta.get('pieces')
    if pc is not None and float(pc) < 0.999:
        return rejected('pieces_missing', **out)
    out.update(state='verified', why='ok')
    return out


def state(row):
    return ((row or {}).get('p2p') or {}).get('state') or ''


def verified(row):
    return (row or {}).get('backend') == 'torrent' and state(row) == 'verified'


def auto_ok(row):
    """may the chain / auto-play move to this row by itself? A torrent row only when its P2P route is verified
    (a torrent through RD alone would start an RD download - never without a click)."""
    if (row or {}).get('backend') != 'torrent':
        return True
    return verified(row)


def route_of(row):
    """'p2p' | 'rd' | '' - stored with each link-memory entry; a P2P failure never marks the RD route bad"""
    b = (row or {}).get('backend')
    if b == 'torrent':
        return 'p2p'
    if b == 'rd':
        return 'rd'
    return ''


def remember(why):
    return why not in NO_REMEMBER


def reasons(row):
    """the rejected reason of a torrent row as a quality reason ([] when shown)"""
    p = (row or {}).get('p2p') or {}
    return [p['why']] if p.get('state') == 'rejected' and p.get('why') else []


STATUS_RANK = {'cached': 0, 'direct': 1, 'p2p': 2, 'rd': 3, 'external': 4, 'torrent': 5, 'torrent_bad': 6}


def status_of(row):
    row = row or {}
    if row.get('backend') == 'torrent':
        s = state(row)
        return 'p2p' if s == 'verified' else 'torrent_bad' if s == 'rejected' else 'torrent'
    if row.get('backend') == 'rd':
        return 'cached' if row.get('rd_cached') or row.get('probe') == 'rd' else 'rd'
    return 'direct'


def rank(row):
    return STATUS_RANK[status_of(row)]


def valid_server(url):
    """torrserver_url: http(s) with a host"""
    try:
        u = urlsplit((url or '').strip())
    except ValueError:
        return False
    return u.scheme in ('http', 'https') and bool(u.hostname)


VPN_NAMES = re.compile(r'^(tun\d*|tap\d*|wg\d*|utun\d*|ipsec\d*)$|^ppp|nordlynx|proton|mullvad|vpn|wireguard', re.I)


def vpn_from_ifaces(names):
    """heuristic (the user is told so): an interface that looks like a VPN tunnel -> True, else False.
    Local only - no third-party service is asked."""
    return any(VPN_NAMES.search(n or '') for n in names or [])
