# -*- coding: utf-8 -*-
"""Binary add-ons for THIS device (1.4.3).

Root cause of "YouTube does not play on iPhone / iPad": the build zip (wizard / link install) carries the Windows
builds of inputstream.adaptive and pvr.iptvsimple (<platform>windows-x86_64</platform>). Kodi on iOS / tvOS / macOS /
Linux does not load them; the service only installed an add-on when its folder was missing - it was not, so nothing
happened, and plugin.video.youtube (MPEG-DASH through inputstream.adaptive) could not play.

ensure(): a binary add-on whose <platform> does not fit this device is removed and installed again from the official
Kodi repository (Android, macOS, Windows builds) - or, on iOS / tvOS / Linux where Kodi ships these add-ons
built in, simply removed so Kodi's own copy is used again (the Windows copy in the user folder overrode it). If inputstream.adaptive is still not
available, nothing can replace it: YouTube's plain streams no longer play (tested 01/10/2026).
platform_fits() is plain Python for tests.
"""
import os
import re
import shutil

BINARY = ('inputstream.adaptive', 'pvr.iptvsimple')


def platform_fits(tags, plat, arch=''):
    """tags: the add-on's <platform> value ('windows-x86_64', 'android-aarch64 android-armv7', 'all', ...);
    plat: windows / android / ios / tvos / osx / linux"""
    tags = (tags or 'all').lower().split()
    for t in tags:
        if t == 'all' or t == plat:
            return True
        if plat == 'windowsstore':            # Xbox / Microsoft Store: desktop DLLs do not load there
            if t.startswith('windowsstore'):
                return True
            continue
        # Android: the platform decides, not the CPU - the x86_64 emulator runs ARM builds, and a 32-bit app on a
        # 64-bit box reports aarch64; an arm64 build was "replaced" on the 1.4.4 emulator test for nothing
        if t.startswith(plat + '-') and (not arch or arch in t or plat in ('ios', 'tvos', 'android')):
            return True
    return False


def major_differs(version, kodi):
    """binary add-ons carry the major version of the Kodi they are built for (21.x for Kodi 21) since Kodi 19"""
    m = re.match(r'(\d+)\.', version or '')
    return bool(m and kodi >= 19 and int(m.group(1)) >= 19 and int(m.group(1)) != kodi)


def process_arch(plat, machine, bits, pyver):
    """the CPU type of the Kodi process; on Windows not the machine's: a 32-bit Kodi runs on 64-bit Windows"""
    m = (machine or '').lower()
    if plat in ('windows', 'windowsstore'):
        return 'arm64' if 'arm64' in pyver.lower() else 'x86_64' if bits == 64 else 'i686'
    return 'aarch64' if m in ('arm64', 'aarch64') else 'armv7' if m.startswith('arm') else 'x86_64' if '64' in m else ''


def drop_old_keep(temp, data_dir):
    """wizards before V10 left a second copy of the accounts in temp/nova_keep; removed when the live data is there"""
    keep = os.path.join(temp, 'nova_keep')
    if not os.path.isdir(keep):
        return
    for a in os.listdir(keep):
        src, live = os.path.join(keep, a), os.path.join(data_dir, a)
        if os.path.isdir(src) and os.path.isdir(live) and set(os.listdir(src)) <= set(os.listdir(live)):
            shutil.rmtree(src, ignore_errors=True)
    if not os.listdir(keep):
        os.rmdir(keep)


def current_platform():
    import platform as _p
    import struct
    import sys
    import xbmc
    for name, cond in (('windowsstore', 'UWP'), ('windows', 'Windows'), ('android', 'Android'), ('tvos', 'TVOS'), ('ios', 'IOS'),
                       ('osx', 'OSX'), ('linux', 'Linux')):
        if xbmc.getCondVisibility('System.Platform.' + cond):
            return name, process_arch(name, _p.machine(), struct.calcsize('P') * 8, sys.version)
    return 'other', ''


def _platform_tag(addon_dir):
    try:
        text = open(os.path.join(addon_dir, 'addon.xml'), encoding='utf-8', errors='ignore').read()
    except OSError:
        return None
    m = re.search(r'<platform>([^<]*)</platform>', text)
    return m.group(1).strip() if m else 'all'


def _version(addon_dir):
    try:
        text = open(os.path.join(addon_dir, 'addon.xml'), encoding='utf-8', errors='ignore').read()
    except OSError:
        return ''
    m = re.search(r'<addon\b[^>]*?\sversion="([^"]+)"', text)
    return m.group(1) if m else ''


def _rpc(method, **params):
    import json
    import xbmc
    return json.loads(xbmc.executeJSONRPC(json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': method, 'params': params})))


def ensure(log):
    import xbmc
    import xbmcvfs
    from .common import load, save
    from .iptv import install_addon
    try:
        drop_old_keep(xbmcvfs.translatePath('special://temp/'), xbmcvfs.translatePath('special://profile/addon_data/'))
    except OSError as e:
        log('old wizard copy: %s' % e)
    m = re.match(r'\s*(\d+)', xbmc.getInfoLabel('System.BuildVersion') or '')
    kodi = int(m.group(1)) if m else 0
    plat, arch = current_platform()
    home = xbmcvfs.translatePath('special://home/addons')
    for aid in BINARY:
        d = os.path.join(home, aid)
        tag = _platform_tag(d)
        wrong = tag is not None and not platform_fits(tag, plat, arch)
        ver = _version(d)
        if not wrong and tag not in (None, 'all') and major_differs(ver, kodi):
            # V10: built for another Kodi version; one try per pair, in case the repository has no newer build yet
            st, pair = load('firstrun.json', {}), '%s %s on %d' % (aid, ver, kodi)
            if pair not in st.get('binfix', []):
                st['binfix'] = (st.get('binfix', []) + [pair])[-10:]
                save('firstrun.json', st)
                wrong = True
        if wrong:
            log('%s: build for "%s" on this %s device - replacing it from the Kodi repository' % (aid, tag, plat))
            shutil.rmtree(d, ignore_errors=True)
            xbmc.executebuiltin('UpdateLocalAddons')
            xbmc.sleep(3000)
        builtin = os.path.isdir(os.path.join(xbmcvfs.translatePath('special://xbmc/addons'), aid))
        if builtin:
            # iOS / tvOS (and Linux distro packages) ship it inside Kodi itself - the repository has no build for
            # them; the Windows copy in the user folder had overridden it. Make sure the built-in one is on.
            _rpc('Addons.SetAddonEnabled', addonid=aid, enabled=True)
        elif wrong or not xbmc.getCondVisibility('System.HasAddon(%s)' % aid):
            log('installing %s for %s: %s' % (aid, plat, install_addon(aid)))
    youtube_mode(log)


def youtube_mode(log):
    """YouTube (2026) plays only through inputstream.adaptive - tested: its plain streams fail ("Error creating
    demuxer"), so there is no fallback; make sure YouTube uses it, and say so in the log when it is missing"""
    import xbmc
    import xbmcaddon
    if not xbmc.getCondVisibility('System.HasAddon(plugin.video.youtube)'):
        return
    if not xbmc.getCondVisibility('System.AddonIsEnabled(inputstream.adaptive)'):
        log('YouTube cannot play: inputstream.adaptive is not available on this device', xbmc.LOGWARNING)
        return
    yt = xbmcaddon.Addon('plugin.video.youtube')
    if yt.getSetting('kodion.video.quality.isa') != 'true' or yt.getSetting('kodion.mpd.videos') != 'true':
        yt.setSetting('kodion.video.quality.isa', 'true')
        yt.setSetting('kodion.mpd.videos', 'true')
        log('YouTube: MPEG-DASH via inputstream.adaptive restored')
    # iPhone / iPad / Apple TV: Kodi decodes only H.264 in hardware there (VideoToolbox); YouTube's default VP9 / AV1
    # streams are decoded in software and stall or fail to start - ask YouTube for H.264 + AAC only (1.4.10)
    if current_platform()[0] in ('ios', 'tvos'):
        apple = ['avc1', 'mp4a', 'ac-3', 'ec-3', 'vtt', 'filter', 'prefer_dub', 'prefer_auto_dub']
        st = yt.getSettings()                    # a list[string] setting (Kodi 20+)
        if list(st.getStringList('kodion.mpd.stream.features')) != apple:
            st.setStringList('kodion.mpd.stream.features', apple)
            log('YouTube on Apple: H.264 streams only')
