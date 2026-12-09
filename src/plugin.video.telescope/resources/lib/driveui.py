# -*- coding: utf-8 -*-
"""V10 DRIVES: the Kodi pages of cloud drive links (the engine does the work: drivenet.py behind drive_open / drive_list)."""
import re

import xbmc
import xbmcgui
import xbmcplugin

from . import common, drives, rpc


def _t(code):
    return drives.text(code, common.ui_language())


def _why(exc):
    m = re.search(r'drive_([a-z_]+)', str(exc))
    return _t(m.group(1)) if m else common.scrub(exc)[:80]


def resolve(url, want=None):
    """a row's plugin:// address (or its number, or a pasted link) -> the address for the player; RPCError with the
    reason in the viewer's words"""
    m = re.search(r'[?&]id=([0-9a-f]{12})', url or '')
    try:
        got = rpc.call('drive_open', ref=m.group(1) if m else url, want=want or {}, timeout=60)
    except rpc.RPCError as exc:
        raise rpc.RPCError(_why(exc))
    if got.get('folder'):
        raise rpc.RPCError(_t('noepisode'))
    return got['url']


def _play(got, name=''):
    from . import router
    li = common.make_listitem(got.get('name') or name or 'Drive', path=got['url'])
    li.setContentLookup(False)
    xbmcplugin.setResolvedUrl(router.HANDLE, True, li)


def drive(p):
    """one file: played; a link that turns out to be a folder opens as a list"""
    from . import router
    want = {'season': p.get('season') or 1, 'episode': p['episode']} if str(p.get('episode') or '').isdigit() else {}
    try:
        got = rpc.call('drive_open', ref=p.get('id') or p.get('link'), want=want, timeout=60)
    except rpc.RPCError as exc:
        router._resolve_fail()
        # nothing is opened by itself: the reason, and the link to open in a browser on another device
        try:
            link = rpc.call('drive_keep', ref=p.get('id') or p.get('link'), timeout=10)['url']
        except rpc.RPCError:
            link = ''
        xbmcgui.Dialog().ok('%s' % (p.get('name') or _t('paste')), _why(exc) + (('\n' + link) if link else ''))
        return
    if got.get('folder'):
        router._resolve_fail()
        xbmc.executebuiltin('Container.Update(%s)' % router.url(mode='drivefolder', id=got['id']))
        return
    _play(got, p.get('name'))


def drivefolder(p):
    """a folder: sub-folders, then the videos in episode order (Kodi's "play next" walks on through them)"""
    from . import router
    try:
        rows = rpc.call('drive_list', ref=p.get('id') or p.get('link'), timeout=90)
    except rpc.RPCError as exc:
        rows = []
        common.notify(_why(exc))
    else:
        if not rows:
            common.notify(_t('empty'))
    for x in rows:
        q = {'mode': 'drivefolder' if x['folder'] else 'drive', 'id': x['url'].split('id=')[-1], 'name': x['name']}
        size = common.human_size(x['size']) if x.get('size') else ''
        router.add_dir(x['name'] + (('  [COLOR gray]%s[/COLOR]' % size) if size else ''), q, folder=x['folder'], playable=not x['folder'],
                       info={'title': x['name'], 'mediatype': 'video'})
    router.end('videos', cache=False, title=p.get('name') or _t('paste'))


def drive_paste(p):
    """the link stays in the engine: Kodi writes the address of every page into its log and its history"""
    from . import router
    link = (p.get('link') or xbmcgui.Dialog().input(_t('paste'))).strip()
    if not link:
        return
    if not re.match(r'(?i)^[a-z][a-z0-9+.-]*:', link):
        link = 'https://' + link
    try:
        got = rpc.call('drive_keep', ref=link, timeout=30)
    except rpc.RPCError as exc:
        xbmcgui.Dialog().ok(_t('paste'), _why(exc))
        return
    if got['folder']:
        xbmc.executebuiltin('Container.Update(%s)' % router.url(mode='drivefolder', id=got['id']))
    else:
        xbmc.executebuiltin('PlayMedia(%s)' % router.url(mode='drive', id=got['id']))


def drive_ms(_):
    """OneDrive sign-in with Microsoft's device code; there only when an application id is set (menu)"""
    d = xbmcgui.Dialog()
    try:
        st = rpc.call('drive_ms', timeout=30)
        box = xbmcgui.DialogProgress()
        box.create('OneDrive', '%s\n[B]%s[/B]' % (st['url'], st['user_code']))
        try:
            for i in range(int(st['expires'] / st['interval'])):
                xbmc.sleep(int(st['interval'] * 1000))
                if box.iscanceled():
                    return
                if rpc.call('drive_ms', code=st['code'], timeout=30).get('ok'):
                    d.notification('OneDrive', 'OK')
                    return
        finally:
            box.close()
    except rpc.RPCError as exc:
        d.ok('OneDrive', _why(exc))


def menu(add_dir):
    add_dir(_t('paste'), {'mode': 'drive_paste'}, folder=False)
    if common.setting('ms_client').strip():
        add_dir('OneDrive', {'mode': 'drive_ms'}, folder=False)
