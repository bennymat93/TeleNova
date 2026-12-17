# -*- coding: utf-8 -*-
"""YouTube plays through a small local HTTP server (setting kodion.http.port, default 50152).

Windows reserves port ranges for Hyper-V / WSL (netsh int ipv4 show excludedportrange protocol=tcp), often
49700-50800: then the port cannot be opened ("WinError 10013") and no YouTube video plays. Pick a usable port.
"""
import socket

import xbmc
import xbmcaddon

from .common import log, load, save

YT = 'plugin.video.youtube'
CANDIDATES = (51152, 51252, 52152, 53152, 54152, 55152, 56152)


def usable(port):
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        s.bind(('127.0.0.1', int(port)))
        return True
    except OSError as e:
        # in use by YouTube itself is fine; blocked by Windows (10013 / EACCES) is not
        return getattr(e, 'winerror', None) == 10048 or e.errno in (98, 48)
    finally:
        s.close()


def _yt():
    """YouTube's add-on, or None. Asking xbmcaddon for an add-on that isn't installed writes an EXCEPTION line to
    Kodi's log even when the error is caught, so look first (a fresh BN Stream app has no YouTube)."""
    if not xbmc.getCondVisibility('System.AddonIsEnabled(%s)' % YT):
        return None
    try:
        return xbmcaddon.Addon(YT)
    except Exception:
        return None


def ensure_subtitles():
    """YouTube subtitles in Kodi's language with auto-translation fallback - only when still 'none' (0),
    a choice the owner made in YouTube's settings is kept"""
    addon = _yt()
    if addon is None:
        return False
    # 3.3: once per box - "none" (0) is also what a viewer who wants no subtitles chooses, and it was changed
    # back at every start
    st = load('firstrun.json', {})
    if st.get('yt_subs_once'):
        return False
    st['yt_subs_once'] = '1'
    save('firstrun.json', st)
    if (addon.getSetting('kodion.subtitle.languages.num') or '0') == '0':
        addon.setSetting('kodion.subtitle.languages.num', '2')
        log('YouTube subtitles: preferred language with auto-translation')
        return True
    return False


def check(fix=True):
    """(ok, detail). With fix=True a blocked port is replaced by a usable one."""
    addon = _yt()
    if addon is None:
        return None, 'not installed'
    port = addon.getSetting('kodion.http.port') or '50152'
    if usable(port):
        return True, 'port %s' % port
    if not fix:
        return False, 'port %s blocked by Windows' % port
    for p in CANDIDATES:
        if usable(p):
            addon.setSetting('kodion.http.port', str(p))
            log('YouTube port %s is blocked by Windows - moved to %d' % (port, p))
            return True, 'port %s blocked -> %d' % (port, p)
    return False, 'no usable port found'
