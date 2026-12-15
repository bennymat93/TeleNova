# -*- coding: utf-8 -*-
"""6.7.5: the small decisions of a start, kept apart from Kodi so they can be tested (qa/t_nova675.py).

  step()          when the list of links opens (D2): Telegram's early rows, the other sources, the limits
  split_tested()  which rows of the Telegram engine's listing are not link-tested yet (hub &partial=1)
  split_source()  which source (Telegram / Real-Debrid / ...) each row of that listing comes from (6.7.6)
  kodi_major()    Kodi's main version from System.BuildVersion
  adaptive()      what a clear HLS / DASH address needs to play through inputstream.adaptive (D11)
  m3u_props()     the same, as #KODIPROP lines of the TV playlist
  probe_delay()   how long the read of the embedded subtitles waits on a local Telegram stream (D7)
  Ahead           link checks one candidate ahead (D8)
  remember() / remembered()   the last source of a channel that worked, for five minutes (D8)
  embed_of()      a YouTube / Dailymotion address -> (kind, id)
  blocked()       why a row cannot play on this device ('' = it can) (owner rule: no dead click)

No DRM anywhere: adaptive() never sets a licence property, and an address that needs one is not handled here."""
import re
import threading
import time

OPEN_AFTER = 14.0       # seconds: Telegram has not answered - the list opens without it (it was 45)
OTHER_WITH_TG = 6.0     # untested Telegram rows in hand: the other sources get what is left of this
OTHER_ALONE = 13.0      # no Telegram rows: the other sources get their full time
UNTESTED_MARK = 'tested=0'
GOOD_FOR = 300.0        # seconds a channel's last good source is trusted
PROBE_AFTER = 10        # seconds of playback before the subtitle check reads a local Telegram stream
PROBE_WAIT_MAX = 40.0   # ... and the longest it waits for them (a paused video must not hold the verdict for ever)


# ------------------------------------------------------------------ D2: when the list opens
def step(elapsed, tg_done, tg_rows, tg_good, other_done):
    """-> 'open' | 'wait' | 'giveup'
    tg_done: the Telegram engine answered; tg_rows: how many rows; tg_good: one of them is link-tested;
    other_done: the other sources answered.
      a tested Telegram row          -> the list opens at once (nothing else is waited for)
      untested (early) Telegram rows -> the others get what is left of OTHER_WITH_TG
      Telegram answered with nothing -> the others get OTHER_ALONE
      Telegram silent                -> after OPEN_AFTER it is given up (the caller cancels its search)"""
    if tg_done:
        if tg_rows and tg_good:
            return 'open'
        if other_done:
            return 'open'
        return 'open' if elapsed >= (OTHER_WITH_TG if tg_rows else OTHER_ALONE) else 'wait'
    return 'giveup' if elapsed >= OPEN_AFTER else 'wait'


def split_tested(items):
    """marks each row of the engine's listing: it['tested'] False when its plot ends with the line "tested=0"
    (the mark is removed from the plot). -> (items, how many are tested)"""
    good = 0
    for it in items or []:
        plot = it.get('plot') or ''
        lines = plot.split('\n')
        if lines and lines[-1].strip() == UNTESTED_MARK:
            it['plot'] = '\n'.join(lines[:-1])
            it['tested'] = False
        else:
            it['tested'] = True
            good += 1
    return items or [], good


_SRC_LINE = re.compile(r'^src=([a-z0-9_-]{1,24})$')


def split_source(items):
    """6.7.6: which source each row of the Telegram engine's listing comes from: it['src'] = 'tg' | 'rd' |
    'stremio' ... The engine writes the line "src=<name>" into the plot of a row that is not a Telegram file
    (removed from the plot here); an engine that does not write it yet is read by the address of the row."""
    for it in items or []:
        lines = (it.get('plot') or '').split('\n')
        src = ''
        for i in range(len(lines) - 1, max(-1, len(lines) - 4), -1):
            m = _SRC_LINE.match(lines[i].strip())
            if m:
                src = m.group(1)
                del lines[i]
                it['plot'] = '\n'.join(lines)
                break
        if not src:
            src = 'rd' if 'mode=playrd' in (it.get('file') or '') else 'tg'
        it['src'] = src
    return items or []


# ------------------------------------------------------------------ D11: inputstream.adaptive
def kodi_major(build):
    """'21.2 (21.2.0) Git:2025...' -> 21; 0 when it cannot be read"""
    m = re.match(r'\s*(\d+)', str(build or ''))
    return int(m.group(1)) if m else 0


def manifest_kind(url):
    base = (url or '').split('|')[0].split('?')[0].lower()
    if base.endswith('.m3u8') or '.m3u8' in (url or '').split('|')[0].lower():
        return 'hls'
    if base.endswith('.mpd'):
        return 'mpd'
    return ''


MIME = {'hls': 'application/vnd.apple.mpegurl', 'mpd': 'application/dash+xml'}


def adaptive(url, major, isa=True):
    """-> None (plays as a plain address) or {'props': {...}, 'mime': ...} for a ListItem.
    Kodi 21 and later find the manifest type themselves: inputstream.adaptive.manifest_type is not set there
    (it only wrote a "deprecated" warning). Clear streams only - no licence property is ever added."""
    kind = manifest_kind(url)
    if not kind or not isa or (url or '').startswith('plugin://'):
        return None
    props = {'inputstream': 'inputstream.adaptive'}
    if major < 21:              # also when the version could not be read: the line older Kodi needs
        props['inputstream.adaptive.manifest_type'] = kind
    return {'props': props, 'mime': MIME[kind], 'kind': kind}


def m3u_props(url, major):
    """the #KODIPROP lines of a free HLS / DASH channel in the TV playlist"""
    a = adaptive(url, major)
    if not a:
        return []
    return ['#KODIPROP:%s=%s' % (k, v) for k, v in sorted(a['props'].items(), key=lambda kv: len(kv[0]))]


# ------------------------------------------------------------------ D7: the subtitle check and a local stream
def is_local_stream(path):
    return bool(re.match(r'(?i)https?://(127\.0\.0\.1|localhost|\[::1\])[:/]', path or ''))


def probe_delay(path, played, waited=0.0):
    """seconds the subtitle check still waits before it reads the playing file: a Telegram stream served from
    this device is left alone for its first PROBE_AFTER seconds of playback (the check's reads competed with
    the player's own first reads); any other file is read at once."""
    if not is_local_stream(path) or waited >= PROBE_WAIT_MAX:
        return 0.0
    left = PROBE_AFTER - float(played or 0)
    return max(0.0, min(left, PROBE_WAIT_MAX - waited))


# ------------------------------------------------------------------ D8: live sources
class Ahead(object):
    """link checks that run one candidate ahead: asking for a candidate also starts the check of the next one,
    so a dead first source costs no second wait. check(url) -> bool, run in daemon threads."""

    def __init__(self, check, wait=7.0):
        self.check, self.wait, self.res, self.th = check, wait, {}, {}

    def start(self, url):
        if url in self.th:
            return

        def work():
            try:
                self.res[url] = bool(self.check(url))
            except Exception:
                self.res[url] = False
        t = threading.Thread(target=work)
        t.daemon = True
        self.th[url] = t
        t.start()

    def ok(self, url, nxt=None):
        self.start(url)
        if nxt:
            self.start(nxt)
        self.th[url].join(self.wait)
        return bool(self.res.get(url))


def next_checkable(cands, pos):
    """the next candidate after `pos` that is a plain address (not a plugin:// or yt: one), or None"""
    for u in cands[pos + 1:]:
        if not u.startswith(('plugin://', 'yt:')):
            return u
    return None


def remember(url, now=None):
    """-> the text kept for a channel's good source"""
    return '%d|%s' % (int(time.time() if now is None else now), url)


def remembered(text, cands, now=None):
    """the source kept by remember() when it is under GOOD_FOR seconds old and still one of the channel's
    candidates; None otherwise"""
    ts, _, url = (text or '').partition('|')
    try:
        age = (time.time() if now is None else now) - float(ts)
    except ValueError:
        return None
    return url if url and 0 <= age < GOOD_FOR and url in (cands or []) else None


# ------------------------------------------------------------------ YouTube / Dailymotion inside Kodi
_YT = re.compile(r'(?i)(?:youtube\.com/(?:watch\?(?:.*&)?v=|embed/|shorts/|live/)|youtu\.be/|'
                 r'plugin\.video\.youtube/play/\?(?:.*&)?video_id=)([0-9A-Za-z_-]{11})')
_DM = re.compile(r'(?i)(?:dailymotion\.com/(?:embed/)?video/|dai\.ly/|'
                 r'plugin\.video\.dailymotion_com/\?(?:.*&)?url=|plugin\.video\.telescope/\?(?:.*&)?mode=playdm&(?:.*&)?id=)([0-9A-Za-z]+)')
YT_ADDON, DM_ADDON, ISA = 'plugin.video.youtube', 'plugin.video.telescope', 'inputstream.adaptive'   # 11.1.x: DM plays through telescope mode=playdm
YT_PLAY = 'plugin://plugin.video.youtube/play/?video_id=%s'
DM_PLAY = 'plugin://plugin.video.telescope/?mode=playdm&id=%s'


def embed_of(url):
    """-> ('youtube'|'dailymotion', id) or None"""
    m = _YT.search(url or '')
    if m:
        return 'youtube', m.group(1)
    m = _DM.search(url or '')
    if m:
        return 'dailymotion', m.group(1)
    return None


def kodi_play_url(kind, vid):
    """the address that plays the video INSIDE Kodi's player (through the official-repository add-on)"""
    return (YT_PLAY if kind == 'youtube' else DM_PLAY) % vid


def blocked(url, has):
    """'' when this row can play on this device, else the reason key (S of providers.py): has(addon_id) -> bool.
      nv_yt_addon / nv_dm_addon   the add-on that plays it is not installed or switched off
      nv_yt_isa                   YouTube needs inputstream.adaptive and this device has none"""
    e = embed_of(url)
    if not e:
        return ''
    if e[0] == 'youtube':
        if not has(YT_ADDON):
            return 'nv_yt_addon'
        return '' if has(ISA) else 'nv_yt_isa'
    return '' if has(DM_ADDON) else 'nv_dm_addon'
