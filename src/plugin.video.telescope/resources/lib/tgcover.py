# -*- coding: utf-8 -*-
"""Every Telegram source of the account is asked (the web twin: web/tgsearch.js "coverage").

Telegram's search over all chats answers with the newest hits of the busiest chats, so a quiet or archived source may
never show up in it. After the quick answer every channel, group and bot chat of the account (main list + archive) is
searched from the inside, one request at a time in a background thread: best sources first, paced, waiting when
Telegram asks to and while a film is streamed. One search at a time: a newer one stops it, and the same search goes on
later from where it stopped (30 minutes, also after a restart). A search inside a forum covers all its topics.
Reading only: no bot is written to, except the ones the viewer switched on that did not fit into the first round.
"""
import os
import re
import threading
import time

PAGE = 100
KEEP = 1800
DIALOGS_KEEP = 180
_NO_ACCESS = re.compile(r'private|forbidden|invalid|banned|adminrequired|input entity|no user has', re.I)
_SCRIPTS = (('he', u'[֐-׿]'), ('ru', u'[Ѐ-ӿ]'), ('ko', u'[ᄀ-ᇿ가-힯]'),
            ('ja', u'[぀-ヿ]'), ('zh', u'[一-鿿]'))


def script_of(text):
    for name, rx in _SCRIPTS:
        if re.search(rx, text or ''):
            return name
    return 'la'


def wording(title, names):
    """a Korean channel is asked by the Korean name, a Hebrew one by the Hebrew name ..."""
    k = script_of(title)
    for want in (k, 'la'):
        for n in names:
            if script_of(n) == want:
                return n
    return names[0]


def _weak():
    return (os.cpu_count() or 4) <= 2


class Cover(object):
    """One sweep. add(candidates) -> number of rows that were new and fit; ask_bot(bot) -> bot answer."""

    def __init__(self, tg, cache, key, names, full=None, hits=None, good=None, pins=None, bots=None, written=None,
                 add=None, ask_bot=None, gap=None, shared=None, fresh=False, log=None):
        self.tg, self.cache, self.key, self.names = tg, cache, key, [n for n in names if n]
        self.full, self.hits, self.good, self.pins = full, hits or {}, list(good or []), list(pins or [])
        self.bots, self.written = list(bots or []), set(str(x) for x in written or [])
        self.add, self.ask_bot = add, ask_bot
        self.gap = float(gap if gap is not None else (0.9 if _weak() else 0.4))
        self.shared = shared if shared is not None else {}
        self.fresh, self.log = fresh, log or (lambda m: None)
        self.at = time.time()
        self.asked, self.skip = set(), {}
        self.total = self.silent = self.found = 0
        self.state, self.stop = 'run', ''
        self._mem = []                           # files found since the last hand-over to add()
        self._flushed = time.time()

    def status(self):
        why = {}
        for w in list(self.skip.values()):
            why[w] = why.get(w, 0) + 1
        return {'total': self.total, 'asked': len(self.asked), 'skipped': len(self.skip), 'why': why,
                'left': max(0, self.total - len(self.asked) - len(self.skip)), 'state': self.state, 'stop': self.stop,
                'bots_silent': self.silent, 'found': self.found}

    def start(self):
        threading.Thread(target=self.run, name='telescope-cover', daemon=True).start()

    def run(self):
        try:
            self._run()
        except Exception as exc:
            self.stop = self.stop or 'error'
            self.log('coverage: %r' % exc)
        try:
            self._flush()
            if self.total:
                self._save()
        except Exception as exc:
            self.log('coverage: %r' % exc)
        if self.state != 'done':
            self.state = 'stopped'
        self.log('coverage: %s' % self.status())

    # ------------------------------------------------------------------ helpers
    def _save(self):
        left = KEEP - (time.time() - self.at)
        if left > 0:
            self.cache.set('cov:' + self.key, {'at': self.at, 'asked': sorted(self.asked), 'skip': self.skip,
                                               'written': sorted(self.written)}, left)

    def _load(self):
        old = None if self.fresh else self.cache.get('cov:' + self.key)
        if isinstance(old, dict) and time.time() - (old.get('at') or 0) < KEEP:
            self.at = old['at']
            self.asked.update(old.get('asked') or [])
            self.written.update(old.get('written') or [])
            self.skip.update((k, v) for k, v in (old.get('skip') or {}).items() if v == 'no_access')

    def _dialogs(self):
        at, rows = self.shared.get('dialogs') or (0, None)
        if rows is None or time.time() - at > DIALOGS_KEEP or getattr(self.tg, 'joined_at', 0) > at:
            at = time.time()
            rows = self.tg.run(self.tg.dialogs(0), 180)          # 0 = every chat, however many
            self.shared['dialogs'] = (at, rows)
        return rows

    def _alive(self):
        loop = getattr(self.tg, 'loop', None)
        if loop is not None and not loop.is_running():
            self.stop = self.stop or 'closed'
        return not self.stop

    def _busy(self):
        recent = getattr(self.tg, '_recent', None)
        try:
            return bool(recent) and time.time() - recent[-1][0] < 4
        except (IndexError, TypeError):
            return False

    def _ready(self):
        """waits out a flood wait and a running stream; False = stopped"""
        while self._alive():
            left = self.shared.get('gate', 0) - time.time()
            if left <= 0 and not self._busy():
                self.state = 'run'
                return True
            self.state = 'wait'
            time.sleep(min(1.0, max(0.02, left)) if left > 0 else 1.0)
        return False

    def _flood(self, seconds):
        self.shared['gate'] = time.time() + max(1, int(seconds)) + 0.3
        self.gap = min(5.0, self.gap * 2)

    def _flush(self):
        items, self._mem, self._flushed = self._mem, [], time.time()
        if items and self.add:
            self.found += int(self.add(items) or 0)

    def _ask(self, ref, query):
        fut = self.tg.submit(self.tg.search_in(ref, query, PAGE, quiet=True))
        try:
            return fut.result(75)                # Telethon itself sleeps through a wait of up to 60 s
        except Exception:
            fut.cancel()
            raise

    # ------------------------------------------------------------------ the sweep
    def _run(self):
        from . import tgbots
        if self.stop or not self.names:
            self.stop = self.stop or 'no_name'
            return
        self._load()
        try:
            rows = self._dialogs()
        except Exception as exc:
            self.stop = 'list_failed'
            self.log('coverage: chat list: %r' % exc)
            return
        src, known = {}, set()
        for d in rows:
            if d.get('kind') == 'bot' and tgbots.is_system_bot(d.get('username')):
                continue
            src[str(d['id'])] = d
            known.add((d.get('username') or '').lower())
        for p in self.pins:
            k = str(p).lstrip('@')
            if k not in src and k.lower() not in known:
                src[k] = {'id': p, 'title': k, 'kind': 'channel'}
        self.total = len(src)
        self.asked &= set(src)
        self.skip = dict((k, v) for k, v in self.skip.items() if k in src)

        def silent():
            return sum(1 for d in src.values() if d.get('kind') == 'bot' and str(d['id']) not in self.written
                       and (d.get('username') or '').lower() not in self.written)
        self.silent = silent()
        for b in self.bots:
            if b['key'] in self.written or not self.ask_bot:
                continue
            if not self._ready():
                return
            res = self.ask_bot(b) or {}
            m = re.match(r'flood_wait_(\d+)', str(res.get('error') or ''))
            if m:
                self._flood(max(5, int(m.group(1))))
                break
            self.written.add(b['key'])
            self._mem.extend(res.get('files') or [])
        self.silent = silent()
        good = dict((str(k), len(self.good) - i) for i, k in enumerate(self.good))
        hits = dict((str(k), v) for k, v in self.hits.items())
        queue = sorted((k for k in src if k not in self.asked and k not in self.skip),
                       key=lambda k: -(hits.get(k, 0) * 1000 + good.get(k, 0)))
        bad = 0
        for final in (False, True):
            again, i = [], 0
            while i < len(queue):
                k = queue[i]
                if not self._ready():
                    return
                t0 = time.time()
                try:
                    q = wording(src[k].get('title'), self.names)
                    got, seen = self._ask(src[k]['id'], q)
                    if seen >= PAGE and self.full:               # more hits than one page: the exact wording too
                        time.sleep(self.gap)
                        got = got + self._ask(src[k]['id'], self.full(q))[0]
                    self.asked.add(k)
                    self._mem.extend(got)
                    bad = 0
                except Exception as exc:
                    sec = getattr(exc, 'seconds', None)
                    if sec:
                        self._flood(sec)
                        continue                 # the same source again after the wait
                    if _NO_ACCESS.search('%s %s' % (type(exc).__name__, exc)):
                        self.skip[k] = 'no_access'
                        bad = 0
                    else:
                        if final:
                            self.skip[k] = 'error'
                        else:
                            again.append(k)
                        bad += 1
                        if bad >= 8:
                            self.stop = 'offline'
                            return
                i += 1
                if i % 50 == 0:
                    self._save()
                if len(self._mem) >= 400 or (self._mem and time.time() - self._flushed > 20):
                    self._flush()
                rest = self.gap - (time.time() - t0)
                if rest > 0:
                    time.sleep(rest)
            queue = again
        self._flush()
        self.state = 'done'
