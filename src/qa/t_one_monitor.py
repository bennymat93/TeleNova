# -*- coding: utf-8 -*-
"""11.8.0: plugin.video.nova keeps ONE xbmc.Monitor per process (common.monitor()). A Monitor created for one call and
freed while Kodi delivered a notification crashed Kodi; pairui.cancelled() made a new one at every poll.
Also: no xbmc.sleep wait loop in livesubs (it ran on through Kodi's exit).   python t_one_monitor.py"""
import io
import os
import re
import sys

LIB = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'plugin.video.nova', 'resources', 'lib')
# common.py owns the Monitor; listfocus.py is byte-identical with TeleScope's copy (its fallback runs there);
# subspatch.py writes text into another add-on's files
ALLOWED = {'common.py', 'listfocus.py', 'subspatch.py'}
bad = []
for f in sorted(os.listdir(LIB)):
    if f.endswith('.py') and f not in ALLOWED:
        with io.open(os.path.join(LIB, f), encoding='utf-8') as h:
            for n, line in enumerate(h, 1):
                if re.search(r'xbmc\.Monitor\(\)', line.split('#')[0]):
                    bad.append('%s:%d' % (f, n))
with io.open(os.path.join(LIB, 'livesubs.py'), encoding='utf-8') as h:
    if 'xbmc.sleep(' in h.read():
        bad.append('livesubs.py: xbmc.sleep')
with io.open(os.path.join(LIB, 'providers.py'), encoding='utf-8') as h:
    if 'listfocus.update_keep(path, key, mon=monitor()' not in h.read():
        bad.append('providers.py: listfocus.update_keep without the shared Monitor')
if bad:
    print('FAIL one Monitor per process: ' + ', '.join(bad))
    sys.exit(1)
print('t_one_monitor: OK')
