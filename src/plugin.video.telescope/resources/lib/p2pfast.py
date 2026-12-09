# -*- coding: utf-8 -*-
"""V10 TORBOX (speed): the torrent engines of torengine.py with a faster start. Setting torrent_fast, off by default.

  - the engines are looked for side by side (a Torrest that is installed but not running cost up to 2 s before
    TorrServer was even asked); the order of preference stays
  - Torrest: the file list is asked every 100 ms at first (was 500 ms)
  - TorrServer: the play address carries the trackers the row has (it carried the hash alone, so a torrent the server had
    already dropped was searched for again through DHT only)
  - a magnet without any tracker gets the three public ones the Real-Debrid path already uses
The consent does not change: the caller asks for the enable and the IP notice, and torrent.gate() still decides before a
swarm is touched. Which pieces come first (head, then tail) and the read-ahead are the engines' own work on the player's
range requests. Elementum is a hand-off: only the trackers apply to it. Python 3.8, no Kodi imports."""
import threading
import time

try:
    from urllib.parse import quote
except ImportError:                                  # pragma: no cover
    from urllib import quote                          # noqa

from . import torengine, torrent

TRACKERS = ('udp://tracker.opentrackr.org:1337/announce', 'udp://open.stealth.si:80/announce',
            'udp://tracker.torrent.eu.org:451/announce')
POLL_S = (0.1, 0.1, 0.1, 0.2, 0.2, 0.3)


def with_trackers(row):
    t = (row or {}).get('torrent') or {}
    return row if t.get('trackers') else dict(row, torrent=dict(t, trackers=list(TRACKERS)))


class Torrest(torengine.Torrest):
    def _add(self, row):
        return torengine.Torrest._add(self, with_trackers(row))

    def _files(self, h, deadline, sleep=time.sleep, clock=time.time):
        end, n = clock() + deadline, 0
        while True:
            try:
                files = self.http('GET', '%s/torrents/%s/files' % (self.base, h), timeout=3)
            except Exception:
                files = None
            if files or clock() >= end:
                return files
            sleep(POLL_S[n] if n < len(POLL_S) else 0.5)
            n += 1


class TorrServer(torengine.TorrServer):
    def check(self, row, want=None, **kw):
        return torengine.TorrServer.check(self, with_trackers(row), want, **kw)

    def open(self, row, want=None):
        url = torengine.TorrServer.open(self, row, want)
        h = row['torrent']['hash']
        return url.replace('?link=%s&' % h, '?link=%s&' % quote(torrent.magnet(with_trackers(row)['torrent']), safe=''), 1)


class Elementum(torengine.Elementum):
    def open(self, row, want=None):
        return torengine.Elementum.open(self, with_trackers(row), want)


FAST = {'torrest': Torrest, 'torrserver': TorrServer, 'elementum': Elementum}


def detect(pref, has_addon, addon_setting=None, server_url='', http=torengine.http_json):
    """torengine.detect, the engines asked side by side; the first of the order that answers, without waiting for the
    ones after it"""
    order = [pref] if pref in torengine.torrent.ENGINES and pref != 'auto' else ['torrest', 'torrserver', 'elementum']
    # has_addon / addon_setting are Kodi calls: asked here, in the caller's thread
    have = dict((i, bool(has_addon(i))) for i in (torengine.TORREST_ID, torengine.ELEMENTUM_ID))
    port = ''
    if have[torengine.TORREST_ID] and addon_setting:
        try:
            port = addon_setting(torengine.TORREST_ID, 'port')
        except Exception:
            port = ''
    box = {}

    def ask(name):
        try:
            box[name] = torengine.detect(name, have.get, lambda i, k: port, server_url, http)
        except Exception:
            box[name] = None
    ts = [(n, threading.Thread(target=ask, args=(n,), daemon=True)) for n in order]
    for _, t in ts:
        t.start()
    for n, t in ts:
        t.join(4)
        e = box.get(n)
        if e is not None:
            e.__class__ = FAST[e.name]               # the same object with the faster methods
            return e
    return None
