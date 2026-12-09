# -*- coding: utf-8 -*-
"""Every Telegram source of the account is asked (the web twin: web/tgsearch.js "coverage").

Telegram's search over all chats answers with the newest hits of the busiest chats, so a quiet or archived source may
never show up in it. After the quick answer every channel, group and bot chat of the account (main list + archive) is
searched from the inside, one request at a time in a background thread: best sources first, paced, waiting when
Telegram asks to and while a film is streamed. One search at a time: a newer one stops it, and the same search goes on
later from where it stopped (30 minutes, also after a restart). A search inside a forum covers all its topics.
Beside the reading, in a second thread, one at a time and paced (tgbots.Pace, bot_gap), the bots are written to that
were not asked in the first round: the ones the viewer switched on and every archived one (V10 POOL: archived = in the
search pool). pool(chat list) -> those bots, best first.
"""
import os
import random
import re
import threading
import time

PAGE = 100
KEEP = 1800
DIALOGS_KEEP = 60                # what was archived, un-archived or left meanwhile counts at the next search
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

    def __init__(self, tg, cache, key, names, full=None, hits=None, good=None, pins=None, pool=None, written=None,
                 add=None, ask_bot=None, gap=None, shared=None, fresh=False, log=None, off=None, record=None, read=True,
                 bot_gap=None):
        self.tg, self.cache, self.key, self.names = tg, cache, key, [n for n in names if n]
        self.full, self.hits, self.good, self.pins = full, hits or {}, list(good or []), list(pins or [])
        self.pool, self.written = pool, set(str(x) for x in written or [])
        self.add, self.ask_bot = add, ask_bot
        self.off, self.record, self.read = off or (lambda d: False), record or (lambda *a: None), read
        self.bot_gap = float(bot_gap if bot_gap is not None else 6)
        self.queue, self.dropped = 0, set()
        self.ended = lambda: None
        self.forms = None                        # V10 FORMS: forms(self) follows the leads the search met
        self.rescan = self._read_done = False    # rescan: the same search was asked again - the chat list is read anew
        self.gap = float(gap if gap is not None else (0.9 if _weak() else 0.4))
        self.shared = shared if shared is not None else {}
        self.fresh, self.log = fresh, log or (lambda m: None)
        self.at = time.time()
        self.asked, self.skip = set(), {}
        self.total = self.silent = self.found = 0
        self.state, self.stop = 'run', ''
        self._add_lock = threading.Lock()
        self._mem = []                           # files found since the last hand-over to add()
        self._flushed = time.time()

    def status(self):
        why = {}
        for w in list(self.skip.values()):
            why[w] = why.get(w, 0) + 1
        return {'total': self.total, 'asked': len(self.asked), 'skipped': len(self.skip), 'why': why,
                'left': max(0, self.total - len(self.asked) - len(self.skip)), 'state': self.state, 'stop': self.stop,
                'bots_silent': self.silent, 'bots_left': self.queue, 'found': self.found}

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
        self.ended()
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

    def _ready(self, until=None):
        """waits out a flood wait, a running stream and the time given; False = stopped, or to be started anew"""
        shown = until is None or self._read_done
        while self._alive() and not self.rescan:
            left = max(self.shared.get('gate', 0), until or 0) - time.time()
            if left <= 0 and not self._busy():
                if shown:
                    self.state = 'run'
                return True
            if shown:
                self.state = 'wait'
            time.sleep(min(1.0, max(0.02, left)) if left > 0 else 1.0)
        return False

    def _flood(self, seconds):
        self.shared['gate'] = time.time() + max(1, int(seconds)) + 0.3
        self.gap = min(5.0, self.gap * 2)

    def _flush(self):
        with self._add_lock:                     # (the reading and the bots)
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
        while True:
            self.rescan, self._read_done = False, not self.read
            self.dropped.clear()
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
            self.total = len(src) if self.read else 0
            self.skip = dict((k, v) for k, v in self.skip.items() if k in src and v != 'off')
            self.skip.update((k, 'off') for k, d in src.items() if self.off(d))
            self.asked.intersection_update(set(src) - set(self.skip))
            todo = self.pool(rows) if self.pool and self.ask_bot else []
            self._count(src, todo)
            side = threading.Thread(target=self._bots, args=(src, todo), name='telescope-cover-bots', daemon=True)
            side.start()
            if self.read:
                try:
                    self._forms(time.time() + 8)        # (the sweep does not wait longer; the rest follows after it)
                    self._sweep(src)
                    self._forms()
                finally:
                    self._read_done = True
                    if not self.rescan and not self.stop:
                        self._flush()
            side.join()
            self._count(src, todo)
            if self.stop:
                return
            if not self.rescan:
                break
        self._flush()
        self.state = 'done'

    def _forms(self, until=0):
        if self.forms and not self.stop and not self.rescan:
            try:
                self.forms(self, until)
            except Exception as exc:
                self.log('forms: %r' % exc)

    def _count(self, src, todo):
        self.silent = sum(1 for d in src.values() if d.get('kind') == 'bot' and str(d['id']) not in self.written
                          and (d.get('username') or '').lower() not in self.written)
        self.queue = sum(1 for b in todo if b['key'] not in self.written and b['key'] not in self.dropped)

    def _bots(self, src, todo):
        from . import tgbots
        try:
            pace, last = tgbots.pace_of(self.tg), 0
            for b in todo:
                tries = 0
                while b['key'] not in self.written:
                    wait = pace.wait()
                    if wait is None:             # not today
                        return
                    last = max([last] + pace.get()['log'][-1:])          # (also the first round, and before a restart)
                    if not self._ready(max(time.time() + wait if wait else 0, last + self.bot_gap * random.uniform(1, 1.5) if last else 0)):
                        return
                    if pace.wait():
                        continue
                    res = self.ask_bot(b) or {'error': 'no_check'}
                    tries += 1
                    m = re.match(r'flood_wait_(\d+)', str(res.get('error') or ''))
                    if m and tries < 6:          # then the same bot again (pace knows the waits of a write)
                        if not pace.blocked():
                            self.shared['gate'] = time.time() + int(m.group(1)) + 0.3
                        continue
                    if tgbots.is_limit(res.get('error')):
                        self.dropped.add(b['key'])      # left the pool, or could not be checked: the next search tries again
                        self._count(src, todo)
                        break
                    last = time.time()
                    self.written.add(b['key'])
                    self._count(src, todo)
                    self._mem.extend(res.get('files') or [])
                    self._flush()
                    self._save()
        except Exception as exc:
            self.log('coverage: bots: %r' % exc)

    def _sweep(self, src):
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
                    if self.off(src[k]):         # switched off meanwhile
                        self.skip[k] = 'off'
                        i += 1
                        continue
                    got, seen = self._ask(src[k]['id'], q)
                    if seen >= PAGE and self.full:               # more hits than one page: the exact wording too
                        time.sleep(self.gap)
                        got = got + self._ask(src[k]['id'], self.full(q))[0]
                    self.asked.add(k)
                    self.record(k, len(got), '')
                    self._mem.extend(got)
                    bad = 0
                except Exception as exc:
                    sec = getattr(exc, 'seconds', None)
                    if sec:
                        self._flood(sec)
                        continue                 # the same source again after the wait
                    if _NO_ACCESS.search('%s %s' % (type(exc).__name__, exc)):
                        self.skip[k] = 'no_access'
                        self.record(k, 0, 'no_access')
                        bad = 0
                    else:
                        if final:
                            self.skip[k] = 'error'
                            self.record(k, 0, 'error')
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
