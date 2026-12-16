# -*- coding: utf-8 -*-
"""Remote log upload (docs/REMOTE_LOG.md) on the owner's PC subtitle server (nova_subs.py, port 8765).

Canonical copy lives in the repo (src/tools/pc_server/remotelog.py); the running server loads the copy next to
nova_subs.py (C:\\Users\\<user>\\kodi-build\\server\\remotelog.py). Hook in nova_subs.py do_POST, after the guard:

    if self.path.split('?')[0].rstrip('/') == '/remotelog':     # 11.4.4: remote log upload (remotelog.py)
        import remotelog
        return remotelog.handle(self)

  POST /remotelog   body JSON {"text": "<the merged log>", "device": "<short label>", "app": "<version>"}
                    -> {"ok": true, "file": "remote_20261216_101500_shield.txt"}; 400 bad / empty, 413 too big
Files go to <server folder>/remotelogs/, newest KEEP kept. The server's guard (home network / tailnet / token) applies.
The log holds key codes, device names and page element tags only (never typed text: the page drops it).
Python 3.8+.
"""
import json
import os
import re
import time

MAX_BYTES = 3 * 1024 * 1024
KEEP = 60
DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'remotelogs')


def _label(s):
    s = re.sub(r'[^A-Za-z0-9_.-]+', '_', str(s or ''))[:40].strip('_.')
    return s or 'device'


def save(text, device='', app='', folder=None, now=None):
    """-> the file name written (pure enough for tests: folder / now injectable)."""
    folder = folder or DIR
    os.makedirs(folder, exist_ok=True)
    stamp = time.strftime('%Y%m%d_%H%M%S', time.localtime(now if now is not None else time.time()))
    name = 'remote_%s_%s.txt' % (stamp, _label(device))
    path = os.path.join(folder, name)
    n = 1
    while os.path.exists(path):
        n += 1
        name = 'remote_%s_%s_%d.txt' % (stamp, _label(device), n)
        path = os.path.join(folder, name)
    head = '# BN Stream remote log | device: %s | app: %s | received: %s\n' % (
        str(device)[:80], str(app)[:40], time.strftime('%Y-%m-%d %H:%M:%S'))
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write(head + text)
    files = sorted(x for x in os.listdir(folder) if x.startswith('remote_') and x.endswith('.txt'))
    for old in files[:-KEEP]:
        try:
            os.remove(os.path.join(folder, old))
        except OSError:
            pass
    return name


def handle(h, folder=None):
    """h = nova_subs.Handler (guard already passed in do_POST)."""
    try:
        size = int(h.headers.get('Content-Length', 0) or 0)
    except ValueError:
        size = 0
    if size <= 0:
        return h._send(400, {'error': 'empty'})
    if size > MAX_BYTES:
        return h._send(413, {'error': 'too big'})
    try:
        body = json.loads(h.rfile.read(size).decode('utf-8', 'replace') or '{}')
    except ValueError:
        return h._send(400, {'error': 'bad json'})
    if not isinstance(body, dict) or not isinstance(body.get('text'), str) or not body['text'].strip():
        return h._send(400, {'error': 'text required'})
    name = save(body['text'], body.get('device', ''), body.get('app', ''), folder)
    return h._send(200, {'ok': True, 'file': name})
