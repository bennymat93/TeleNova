# -*- coding: utf-8 -*-
"""V10 step K0 test add-on (not shipped). Plugin routes:
    ?a=run                 start spike_window.py (the automated test sequence) as a script
    ?a=shot&n=<name>       Kodi's own TakeScreenshot builtin with a file name: works with NO screenshot folder set
    ?a=play&k=good|good2|bad|false[&resume=<s>]   a playable route: setResolvedUrl like the real add-ons do
    ?a=win_direct          open the WindowXML from inside the plugin call itself (the K1 route-table question)
Everything is written under special://temp/bnk0/ (events.jsonl, results.json, shots/)."""
import json
import os
import sys
import time
from urllib.parse import parse_qsl

import xbmc
import xbmcaddon
import xbmcgui
import xbmcplugin
import xbmcvfs

ADDON = xbmcaddon.Addon()
HOME = xbmcvfs.translatePath(ADDON.getAddonInfo('path'))
OUT = xbmcvfs.translatePath('special://temp/bnk0/')


def event(kind, **kw):
    kw.update(t=round(time.time(), 3), ev=kind)
    try:
        with open(os.path.join(OUT, 'events.jsonl'), 'a', encoding='utf-8') as f:
            f.write(json.dumps(kw) + '\n')
    except OSError:
        pass


def main():
    handle = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].lstrip('-').isdigit() else -1
    p = dict(parse_qsl(sys.argv[2].lstrip('?'))) if len(sys.argv) > 2 else {}
    a = p.get('a', '')
    if a == 'shot':
        name = ''.join(c for c in p.get('n', 'shot') if c.isalnum() or c in '-_')
        os.makedirs(os.path.join(OUT, 'shots'), exist_ok=True)
        xbmc.executebuiltin('TakeScreenshot(%s,sync)' % os.path.join(OUT, 'shots', name + '.png'))
        if handle >= 0:
            xbmcplugin.endOfDirectory(handle, False)
    elif a == 'run':
        if handle >= 0:
            xbmcplugin.endOfDirectory(handle, False)
        xbmc.executebuiltin('RunScript(%s)' % os.path.join(HOME, 'spike_window.py'))
    elif a == 'play':
        k = p.get('k', 'good')
        event('plugin_play', k=k, handle=handle, resume=p.get('resume', ''))
        path = {'good': os.path.join(OUT, 'clip.mp4'), 'good2': os.path.join(OUT, 'clip2.mp4'),
                'bad': 'http://127.0.0.1:9/bnk0-missing.mp4', 'badfile': os.path.join(OUT, 'missing.mp4')}.get(k, '')
        li = xbmcgui.ListItem('BN K0 clip (%s)' % k, path=path)
        tag = li.getVideoInfoTag()
        tag.setTitle('BN K0 clip (%s)' % k)
        tag.setMediaType('movie')
        if p.get('resume'):
            if p.get('how') == 'prop':
                li.setProperty('StartOffset', p['resume'])
            else:
                tag.setResumePoint(float(p['resume']), 30.0)
        if handle < 0:
            event('plugin_no_handle', k=k)
            return
        xbmcplugin.setResolvedUrl(handle, k != 'false', li)
        event('plugin_resolved', k=k, ok=(k != 'false'))
    elif a == 'win_direct':
        if handle >= 0:
            xbmcplugin.endOfDirectory(handle, False)
        t0 = time.time()

        class W(xbmcgui.WindowXML):
            def onInit(self):
                event('direct_init', ms=int((time.time() - t0) * 1000), handle=handle)
                xbmc.sleep(1500)
                self.close()
        w = W('bnk0_main.xml', HOME, 'Default', '1080i')
        w.doModal()
        del w
        event('direct_closed', ms=int((time.time() - t0) * 1000))
    elif handle >= 0:
        xbmcplugin.endOfDirectory(handle, False)


main()
