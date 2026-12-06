# -*- coding: utf-8 -*-
"""V7.0 (design D2-Kodi, addendum M/Q/W): the on-device AI subtitle engine for Kodi (the twin of web
TNSubEngine). Pure Python 3.8 - no Kodi import at module level, so qa/t_aieng.py runs it with mock providers.

PUBLIC API
    class Engine(deps=None)
        .start(ctx)          ctx = {'clock': f()->secs, 'src': url, 'kind': 'file'|'hls'|'live'|'embed',
                                    'lang': {'src': 'auto'|code, 'dst': 'he'}, 'titleId': str, 'duration': secs,
                                    'hold': {'maxMs': 15000}, 'cues': [{'s','e','text'}] (text path: no ASR),
                                    'audio': f(t0, t1) -> {'data','mime','t0'} (raises aiaudio.Unsupported),
                                    'paused': f() -> bool, 'quality': 'fast'|'balanced'|'best'}
        .stop()
        .state() -> {'phase': 'idle'|'preparing'|'on'|'refining'|'error'|'stopped', 'pct', 'lead', 'ready',
                     'model', 'lib_share', 'err', 'log': [last recoveries], 'covered': secs, 'eta'}
        .on(evt, fn)         evt in EVENTS: 'state' (state dict), 'progress' (state dict), 'cue' (list of new /
                             replaced cues), 'recover' ({'what', 'action', 'who'})
        .cues() -> [{'s','e','text','src','level','spk','sg','to','tg'}]   sorted, final text per cue
        .srt() -> str
        .ready() -> bool     the pre-roll start test (D4)
    deps (all optional, tests pass mocks):
        'asr':        [Provider]          the ear (Gemini models x keys)
        'draft':      [Provider]          fastest tier of BOTH providers - hedged, first valid wins
        'quality':    [Provider]          Claude Sonnet first, Gemini flash alternate
        'polish':     [Provider]          Claude Opus/Sonnet, idle time only, changed lines only
        'free':       Provider | None     last resort (mtrans free engines), level 0
        'lib':        ailib.Library | None
        'cache':      CueCache | None
        'wait':       f(secs) -> aborted  defaults to common.monitor().waitForAbort (design A7: ONE Monitor)
        'perf_path':  json file for the learned per-model latency / reliability
    class Provider(name, model, fn, keyring=None, kind='tr')
        fn(key, model, lines|audio, ...) does the call; raises an exception with .retry_after / .fatal for 429 / bad key
    class CueCache(root)    per-title cue cache (TNAiCache twin): load(title, dst) / save(title, dst, cues)
    validate(src_lines, out, dst) -> '' | reason        the guardian's output check
Levels: 0 free MT, 1 draft, 2 quality, 3 polish; library exact hits keep their stored level.
"""
import io
import json
import os
import re
import threading
import time

EVENTS = ('state', 'progress', 'cue', 'recover')
FIRST_UNIT = 25.0
UNIT = 135.0
OVERLAP = 3.0
K_START = 4
K_MAX = 8
HOLD_CAP = 15.0
FROZEN_BEFORE, FROZEN_AFTER = 1.0, 30.0      # [p - 1, p + 30] is never rewritten
_HEB = re.compile(u'[֐-׿]')
_CYR = re.compile(u'[Ѐ-ӿ]')
_LAT = re.compile(r'[A-Za-z]')


def validate(src, out, dst):
    """'' when the batch is acceptable, else the reason (guardian: malformed output)"""
    if not isinstance(out, list) or len(out) != len(src):
        return 'line count'
    filled = [o for o in out if (o or '').strip()]
    if len(filled) < max(1, int(len(src) * 0.7)):
        return 'missing lines'
    same = sum(1 for a, b in zip(src, out) if (a or '').strip() and (a or '').strip() == (b or '').strip())
    if len(src) >= 3 and same >= len(src) * 0.6:
        return 'output = input'
    rx = {'he': _HEB, 'iw': _HEB, 'ru': _CYR}.get(dst)
    if rx is not None:
        bad = sum(1 for o in filled if _LAT.search(o) and not rx.search(o))
        if bad > len(filled) * 0.3:
            return 'not the target language'
    return ''


def _ordered(cues):
    return all(cues[i]['s'] <= cues[i + 1]['s'] + 0.01 for i in range(len(cues) - 1))


class Provider(object):
    def __init__(self, name, model, fn, keyring=None, kind='tr'):
        self.name, self.model, self.fn, self.keyring, self.kind = name, model, fn, keyring, kind

    @property
    def id(self):
        return '%s:%s' % (self.name, self.model)


class CueCache(object):
    def __init__(self, root):
        self.root = root

    def _p(self, title, dst):
        return os.path.join(self.root, '%s.%s.json' % (re.sub(r'[^\w.-]', '_', str(title))[:80], dst))

    def load(self, title, dst):
        """-> (cues, done ranges [[a, b]])"""
        if not title:
            return [], []
        try:
            with io.open(self._p(title, dst), encoding='utf-8') as f:
                d = json.load(f)
            if isinstance(d, list):
                return d, []
            return list(d.get('cues') or []), [tuple(x) for x in d.get('done') or []]
        except (IOError, OSError, ValueError, AttributeError, TypeError):
            return [], []

    def save(self, title, dst, cues, done=None):
        if not title or not cues:
            return
        try:
            os.makedirs(self.root, exist_ok=True)
            p = self._p(title, dst)
            with io.open(p + '.tmp', 'w', encoding='utf-8') as f:
                f.write(json.dumps({'cues': cues, 'done': [list(x) for x in done or []]}, ensure_ascii=False))
            os.replace(p + '.tmp', p)
        except (IOError, OSError):
            pass


class _Perf(object):
    """learned latency (last 20 samples) and failures per provider:model; persisted"""

    def __init__(self, path=''):
        self.path = path
        self.d = {}
        if path:
            try:
                with io.open(path, encoding='utf-8') as f:
                    self.d = json.load(f)
            except (IOError, OSError, ValueError):
                self.d = {}

    def add(self, pid, secs, ok):
        r = self.d.setdefault(pid, {'lat': [], 'ok': 0, 'bad': 0})
        if ok:
            r['lat'] = (r['lat'] + [round(secs, 2)])[-20:]
            r['ok'] += 1
        else:
            r['bad'] += 1

    def p95(self, pid, default=12.0):
        lat = sorted((self.d.get(pid) or {}).get('lat') or [])
        if len(lat) < 3:
            return default
        return lat[min(len(lat) - 1, int(len(lat) * 0.95))]

    def score(self, pid):
        r = self.d.get(pid) or {}
        tot = r.get('ok', 0) + r.get('bad', 0)
        rel = (r.get('ok', 0) + 1.0) / (tot + 2.0)
        return self.p95(pid) / rel

    def save(self):
        if not self.path:
            return
        try:
            os.makedirs(os.path.dirname(self.path), exist_ok=True)
            with io.open(self.path, 'w', encoding='utf-8') as f:
                f.write(json.dumps(self.d))
        except (IOError, OSError):
            pass


def _default_wait():
    try:
        from resources.lib.common import monitor        # design A7: the one xbmc.Monitor of this process
        mon = monitor()
        return mon.waitForAbort
    except Exception:
        return lambda s: (time.sleep(s), False)[1]


class Engine(object):
    def __init__(self, deps=None):
        d = deps or {}
        self.asr_p = list(d.get('asr') or [])
        self.draft_p = list(d.get('draft') or [])
        self.quality_p = list(d.get('quality') or [])
        self.polish_p = list(d.get('polish') or [])
        self.free_p = d.get('free')
        self.lib = d.get('lib')
        self.cache = d.get('cache')
        self.wait = d.get('wait') or _default_wait()
        self.perf = _Perf(d.get('perf_path') or '')
        self._park = {}                 # provider id -> until (model-level cool-down)
        self._subs = dict((e, []) for e in EVENTS)
        self._lock = threading.RLock()
        self._reset()

    # ------------------------------------------------------------------ public
    def on(self, evt, fn):
        if evt in self._subs and callable(fn):
            self._subs[evt].append(fn)

    def start(self, ctx):
        self.stop()
        self._reset()
        self.ctx = dict(ctx or {})
        self.clock = self.ctx.get('clock') or (lambda: 0.0)
        lang = self.ctx.get('lang') or {}
        self.src_lang, self.dst = lang.get('src') or 'auto', lang.get('dst') or 'he'
        self.title = str(self.ctx.get('titleId') or '')
        self.duration = float(self.ctx.get('duration') or 0)
        self.p0 = float(self.clock() or 0)
        self.quality = self.ctx.get('quality') or 'balanced'
        self.live = self.ctx.get('kind') == 'live'
        self._run = True
        self._phase('preparing')
        if self.cache is not None:
            old, done = self.cache.load(self.title, self.dst)
            if old:
                self._merge(old, 0, 1e9, keep_better=not done)
                self._done.extend(done)
                self._log('cache', 'loaded %d cues' % len(old), 'cache')
        self._units = self._plan()
        for _ in range(self.k):
            self._spawn()
        threading.Thread(target=self._guardian, name='aieng-guard', daemon=True).start()
        return self.state()

    def stop(self):
        was = getattr(self, '_run', False)
        self._run = False
        if was:
            self._cancel.set()
            self._save_cache()
            self.perf.save()
            self._phase('stopped')

    def state(self):
        with self._lock:
            p = self._pos()
            lead = max(0.0, self.covered_to(p) - p)
            total = self._target_secs()
            done = min(total, max(0.0, self.covered_to(self.p0) - self.p0)) if total else 0
            lib_tot = self.n_lib + self.n_model
            return {'phase': self.phase, 'pct': int(100 * done / total) if total else 0, 'lead': int(lead),
                    'ready': self.ready(), 'model': self.model_now, 'covered': int(self.covered_to(p)),
                    'lib_share': int(100 * self.n_lib / lib_tot) if lib_tot else 0, 'err': self.err,
                    'log': list(self.log[-6:]), 'eta': int(max(0.0, self.need_lead() - lead)), 'k': self.k}

    def cues(self):
        with self._lock:
            return [dict(c) for c in sorted(self._cues.values(), key=lambda c: c['s'])]

    def srt(self):
        def ts(t):
            ms = int(round(max(0.0, t) * 1000))
            return '%02d:%02d:%02d,%03d' % (ms // 3600000, ms // 60000 % 60, ms // 1000 % 60, ms % 1000)
        out = []
        for i, c in enumerate(c for c in self.cues() if c.get('text')):
            out.append('%d\n%s --> %s\n%s\n' % (i + 1, ts(c['s']), ts(c['e']), c['text']))
        return '\n'.join(out)

    def need_lead(self):
        p95 = self._unit_p95()
        return max(45.0, p95 + 15.0) if not self.live else max(8.0, min(15.0, p95))

    def ready(self):
        """D4 start test: covered to min(p0 + 1200, duration), or enough lead with the next units in flight"""
        p = self._pos()
        end = min(p + 1200, self.duration) if self.duration else p + 1200
        cov = self.covered_to(p)
        if cov >= end - 1:
            return True
        return cov - p >= self.need_lead() and self._inflight_ahead(cov)

    def covered_to(self, p):
        """end of the contiguous translated stretch that starts at p"""
        t = p
        for a, b in sorted(self._done):
            if a <= t + 0.5 < b or (a <= t + OVERLAP and b > t):
                t = max(t, b)
        return t

    # ------------------------------------------------------------------ internals
    def _reset(self):
        self.ctx, self._run = {}, False
        self._cancel = threading.Event()
        self._cues = {}                 # key (round(s,1)) -> cue
        self._done = []                 # translated unit cores [(a, b)]
        self._units = []
        self._taken = set()
        self.k = K_START
        self._threads = 0
        self.phase, self.err, self.model_now = 'idle', '', ''
        self.log = []
        self.n_lib = self.n_model = 0
        self._last_429 = time.time()
        self._last_cover = (0.0, 0.0)
        self.clock = lambda: 0.0
        self.p0, self.duration, self.title = 0.0, 0.0, ''
        self.src_lang, self.dst, self.quality, self.live = 'auto', 'he', 'balanced', False

    def _pos(self):
        try:
            return float(self.clock() or 0)
        except Exception:
            return self.p0

    def _target_secs(self):
        if self.duration:
            return max(1.0, min(1200.0, self.duration - self.p0))
        return 1200.0

    def _emit(self, evt, data):
        for fn in list(self._subs.get(evt) or []):
            try:
                fn(data)
            except Exception:
                pass

    def _phase(self, ph, err=''):
        self.phase = ph
        if err:
            self.err = err
        elif ph == 'on':
            self.err = ''
        self._emit('state', self.state() if self.ctx is not None else {'phase': ph})

    def _log(self, what, action, who=''):
        rec = {'what': what, 'action': action, 'who': who, 't': int(time.time())}
        self.log = (self.log + [rec])[-30:]
        self._emit('recover', rec)

    def _plan(self):
        """unit list from the start point: one short first unit, then 135 s units with a 3 s overlap"""
        units, t = [(self.p0, self.p0 + FIRST_UNIT)], self.p0 + FIRST_UNIT
        end = self.duration or (self.p0 + 4 * 3600)
        while t < end:
            units.append((t, min(end, t + UNIT)))
            t += UNIT
        return units

    def _inflight_ahead(self, cov):
        return any(a <= cov + OVERLAP < b for (a, b) in self._taken) or cov >= (self.duration or 1e12) - 1

    def _unit_p95(self):
        ids = [p.id for p in (self.asr_p[:1] + self.draft_p[:1])]
        return sum(self.perf.p95(i, 10.0) for i in ids) if ids else 20.0

    def _next_unit(self):
        with self._lock:
            p = self._pos()
            free = [u for u in self._units if u not in self._taken and u[1] > p - 1
                    and not any(a <= u[0] + OVERLAP and b >= u[1] - 0.5 for a, b in self._done)]
            if not free:
                return None
            u = min(free, key=lambda u: (u[0] < p - 1, abs(u[0] - p) if u[0] >= p - 1 else 1e9))
            self._taken.add(u)
            return u

    def _spawn(self):
        with self._lock:
            if self._threads >= self.k:
                return
            self._threads += 1
        threading.Thread(target=self._worker, name='aieng-unit', daemon=True).start()

    def _worker(self):
        try:
            while self._run and not self._cancel.is_set():
                if self._threads > self.k:
                    return
                u = self._next_unit()
                if u is None:
                    if self._polish_once():
                        continue
                    if self.wait(1.0):
                        return
                    if not self._next_pending():
                        return
                    continue
                ok = False
                try:
                    ok = self._do_unit(u)
                except Exception as e:
                    self._log('unit %d-%d' % u, 'error: %s' % str(e)[:80])
                with self._lock:
                    self._taken.discard(u)
                    if ok:
                        self._done.append(u)
                if not ok and self._run and self.wait(2.0):
                    return
                self._progress()
        finally:
            with self._lock:
                self._threads -= 1

    def _next_pending(self):
        p = self._pos()
        return any(u[1] > p for u in self._units if u not in self._done) or self._polish_due()

    def _progress(self):
        st = self.state()
        if self.phase == 'preparing' and st['ready']:
            self._phase('on')
        self._emit('progress', st)

    # ---------------------------------------------------------- one unit: ear -> library -> draft -> quality
    def _do_unit(self, u):
        a, b = u
        if self.ctx.get('cues') is not None:
            src = [dict(c) for c in self.ctx['cues'] if a <= c['s'] < b]
        else:
            src = self._asr(a, max(a + 1, b + (OVERLAP if b < (self.duration or 1e12) else 0)))
            if src is None:
                return False
            core_a, core_b = a, b
            src = [c for c in src if core_a <= (c['s'] + c['e']) / 2.0 < core_b + (OVERLAP if u == self._units[-1] else 0)]
        if not src:
            return True
        lines = [c['text'] for c in src]
        out, lvl = [''] * len(lines), [0] * len(lines)
        # library first: lines already known are not sent (exact + same gender/register context only)
        hints = {}
        if self.lib is not None:
            for i, c in enumerate(src):
                for h in self.lib.lookup([c['text']], self._lctx(c)):
                    if h['exact']:
                        out[i], lvl[i] = h['text'], max(1, int(h.get('level') or 1))
                    else:
                        hints[i] = h['text']
        todo = [i for i in range(len(lines)) if not out[i]]
        self.n_lib += len(lines) - len(todo)
        self.n_model += len(todo)
        if todo:
            tl = [self._tagged(src[i]) for i in todo]
            ctx = self._ctx_block(dict((j, hints[i]) for j, i in enumerate(todo) if i in hints))
            lead = self.covered_to(self._pos()) - self._pos()
            fast_only = self.live or self.quality == 'fast' or lead < self.need_lead()
            res, level = self._translate(tl, [c['text'] for c in (src[i] for i in todo)], ctx, fast_only)
            for j, i in enumerate(todo):
                out[i], lvl[i] = res[j], level
            self._learn([src[i] for i in todo], res, level)
        new = []
        for c, o, l in zip(src, out, lvl):
            cue = {'s': c['s'], 'e': c['e'], 'src': c['text'], 'text': o or '', 'level': l,
                   'spk': c.get('spk', ''), 'sg': c.get('sg', ''), 'to': c.get('to', ''), 'tg': c.get('tg', '')}
            new.append(cue)
        self._merge(new, a, b)
        return True

    def _lctx(self, c):
        return {'src': self.src_lang, 'dst': self.dst, 'spk': c.get('sg', ''), 'to': c.get('tg', ''), 'reg': ''}

    def _tagged(self, c):
        """N|[A:f->B:m] text - gender as input, output stays N|text (D1)"""
        if c.get('sg') or c.get('tg'):
            return '[%s:%s->%s:%s] %s' % (c.get('spk') or '?', c.get('sg') or '?', c.get('to') or '?',
                                         c.get('tg') or '?', c['text'])
        return c['text']

    def _ctx_block(self, hints):
        blk = []
        if hints:
            blk.append('Translation memory hints (confirm or correct; never copy a hint whose gender differs):')
            for j, h in sorted(hints.items()):
                blk.append('%d~ %s' % (j + 1, h))
        blk.append('A tag [Speaker:g->Addressee:g] before a line gives speaker and addressee gender (m/f/p); '
                   'use it for Hebrew verb and pronoun agreement and do not output the tag.')
        return '\n'.join(blk)

    def _learn(self, src, out, level):
        if self.lib is None or level < 1:
            return
        ents = [{'src': self.src_lang, 'dst': self.dst, 'text': c['text'], 'out': o, 'spk': c.get('sg', ''),
                 'to': c.get('tg', ''), 'reg': '', 'title': self.title, 'level': level}
                for c, o in zip(src, out) if o]
        try:
            self.lib.put(ents)
        except Exception:
            pass

    def _merge(self, new, a, b, keep_better=False):
        changed = []
        with self._lock:
            p = self._pos()
            for c in new:
                k = round(c['s'], 1)
                old = self._cues.get(k)
                if old and old.get('level', 0) > c.get('level', 0):
                    continue
                if old and old.get('text') and (p - FROZEN_BEFORE <= c['s'] <= p + FROZEN_AFTER) and self._run:
                    continue                                    # never rewrite a line about to be read
                self._cues[k] = c
                changed.append(c)
            if keep_better and new:
                self._done.append((min(c['s'] for c in new), max(c['e'] for c in new)))
        if changed:
            self._emit('cue', changed)

    # ---------------------------------------------------------- calls with rotation, parking, hedging
    def _usable(self, provs):
        now = time.time()
        # 9.4.2: parks are per role - a bad draft translation must not silence the ear (and the other way)
        res = [p for p in provs if self._park.get(self._pk(p), 0) <= now and
               (p.keyring is None or p.keyring.free(p.model) > 0)]
        return sorted(res, key=lambda p: self.perf.score(p.id))          # stable: equal scores keep the order

    def _call(self, prov, *args):
        """one call on one provider with key rotation inside it -> result; raises the last error"""
        last = None
        tries = max(1, len(prov.keyring.keys) if prov.keyring else 1)
        for _ in range(tries):
            key = prov.keyring.take(prov.model) if prov.keyring else None
            if prov.keyring and key is None:
                break
            t0 = time.time()
            try:
                self.model_now = prov.id
                r = prov.fn(key, prov.model, *args)
                self.perf.add(prov.id, time.time() - t0, True)
                if prov.keyring:
                    prov.keyring.ok(key)
                return r
            except Exception as e:
                last = e
                self.perf.add(prov.id, time.time() - t0, False)
                ra = getattr(e, 'retry_after', None)
                if getattr(e, 'fatal', False) and prov.keyring:
                    prov.keyring.bad(key)
                    self._log('bad key', 'key removed', prov.name)
                    continue
                if ra is not None and prov.keyring:          # 429 / quota: park this key, take the next
                    prov.keyring.park(key, ra, prov.model)
                    self._on_429()
                    self._log('quota', 'next key (%ds rest)' % int(ra), prov.id)
                    continue
                raise
        raise last or RuntimeError('no usable key')

    def _on_429(self):
        with self._lock:
            self._last_429 = time.time()
            self.k = max(1, self.k // 2)

    def _asr(self, a, b):
        fn = self.ctx.get('audio')
        if not fn:
            return None
        try:
            audio = fn(a, b)
        except Exception as e:
            self._log('audio', 'not readable: %s' % str(e)[:60])
            self.err = 'audio'
            return None
        for prov in self._usable(self.asr_p) or []:
            try:
                cues = self._call(prov, audio['data'], audio.get('mime') or 'audio/aac',
                                  float(audio.get('t0', a)), '' if self.src_lang == 'auto' else self.src_lang)
                if cues and not _ordered(cues):
                    cues.sort(key=lambda c: c['s'])
                    self._log('asr', 'timestamps reordered', prov.id)
                if self.err in ('asr_quota', 'audio'):      # 9.4.2: the ear is back - drop the stale error
                    self.err = ''
                return cues
            except Exception as e:
                self._park_model(prov, e)
        self.err = 'asr_quota'                  # ASR has no free equivalent: the honest message
        self._log('asr', 'every Gemini key/model is resting', 'gemini')
        return None

    @staticmethod
    def _pk(prov):
        return '%s|%s' % (getattr(prov, 'kind', 'tr'), prov.id)

    def _park_model(self, prov, e, secs=None):
        ra = getattr(e, 'retry_after', None)
        self._park[self._pk(prov)] = time.time() + (secs or ra or 30.0)
        self._log('error', 'parked %ds: %s' % (int(secs or ra or 30), str(e)[:60]), prov.id)

    def _hedge(self, provs, lines, raw, ctx):
        """first valid answer of the given providers wins; the rest are cancelled (their result ignored)"""
        provs = provs[:2]
        if not provs:
            return None, None
        if len(provs) == 1:
            return self._one(provs[0], lines, raw, ctx), provs[0]
        box, done = {}, threading.Event()
        timeout = max(8.0, 2 * max(self.perf.p95(p.id) for p in provs))

        def run(p):
            r = self._one(p, lines, raw, ctx)
            if r is not None and 'r' not in box:
                box['r'], box['p'] = r, p
                done.set()
            box.setdefault('n', []).append(p)
            if len(box['n']) == len(provs):
                done.set()
        for p in provs:
            threading.Thread(target=run, args=(p,), daemon=True).start()
        done.wait(timeout)
        if 'r' not in box:
            self._log('slow', 'hedge timed out after %ds' % int(timeout), ','.join(p.id for p in provs))
        return box.get('r'), box.get('p')

    def _one(self, prov, lines, raw, ctx):
        try:
            r = self._call(prov, lines, self.src_lang, self.dst, ctx)
        except Exception as e:
            self._park_model(prov, e)
            return None
        why = validate(raw, r, self.dst)
        if why:
            self._log('invalid', 'discarded (%s), redo elsewhere' % why, prov.id)
            self._park_model(prov, RuntimeError(why), 20.0)
            return None
        return r

    def _translate(self, lines, raw, ctx, fast_only):
        """-> (lines, level). draft (hedged both providers) -> quality -> free MT -> source text"""
        order = []
        if not fast_only and self.quality_p:
            order.append(('q', 2))
        order.append(('d', 1))
        for tier, level in order:
            provs = self._usable(self.quality_p if tier == 'q' else self.draft_p)
            if tier == 'd':
                # both providers' fastest models, hedged: one per provider
                seen, pick = set(), []
                for p in provs:
                    if p.name not in seen:
                        seen.add(p.name)
                        pick.append(p)
                r, _ = self._hedge(pick, lines, raw, ctx)
                if r is None and len(provs) > len(pick):
                    r, _ = self._hedge([p for p in provs if p not in pick], lines, raw, ctx)
            else:
                r = None
                for p in provs:
                    r = self._one(p, lines, raw, ctx)
                    if r is not None:
                        break
            if r is not None:
                return r, level
        if self.free_p is not None:                 # quota everywhere: subtitles never stop (lower level)
            try:
                r = self.free_p.fn(None, self.free_p.model, raw, self.src_lang, self.dst, '')
                if isinstance(r, list) and len(r) == len(raw):
                    self._log('quota', 'free machine translation (level 0)', 'free')
                    return r, 0
            except Exception as e:
                self._log('free', 'failed: %s' % str(e)[:60], 'free')
        self.err = 'translate'
        return [''] * len(raw), 0

    # ---------------------------------------------------------- idle polish / upgrade of low levels
    def _polish_due(self):
        return bool(self._upgrade_batch(peek=True))

    def _upgrade_batch(self, peek=False):
        paused = False
        try:
            paused = bool(self.ctx.get('paused') and self.ctx['paused']())
        except Exception:
            paused = False
        p = self._pos()
        want = 3 if (paused and self.polish_p) else 2
        if self.live or self.quality == 'fast':
            want = 1
        provs = self.polish_p if want == 3 else (self.quality_p if want == 2 else self.draft_p)
        if not self._usable(provs):
            return []
        with self._lock:
            lead = self.covered_to(p) - p
            if lead < self.need_lead() and not paused:
                return []
            cand = [c for c in sorted(self._cues.values(), key=lambda c: c['s'])
                    if c.get('level', 0) < want and not (p - FROZEN_BEFORE <= c['s'] <= p + FROZEN_AFTER)
                    and c['s'] > p and c.get('src')]
        return (cand[:30], want, provs) if cand else []

    def _polish_once(self):
        job = self._upgrade_batch()
        if not job:
            return False
        cand, want, provs = job
        if self.phase == 'on':
            self._phase('refining')
        raw = [c['src'] for c in cand]
        tl = [self._tagged(c) for c in cand]
        ctx = self._ctx_block({})
        r = None
        for prov in self._usable(provs):
            r = self._one(prov, tl, raw, ctx)
            if r is not None:
                break
        if r is None:
            return False
        upd = []
        for c, o in zip(cand, r):
            if o:
                n = dict(c)
                n['text'], n['level'] = o, want
                upd.append(n)
        self._merge(upd, 0, 0)
        self._learn([{'text': c['src'], 'sg': c.get('sg'), 'tg': c.get('tg')} for c in cand], r, want)
        if self.phase == 'refining':
            self._phase('on')
        return True

    # ---------------------------------------------------------- guardian (W)
    def _guardian(self):
        last_save = time.time()
        while self._run and not self.wait(2.0):
            p = self._pos()
            cov = self.covered_to(p)
            lead = cov - p
            prev_cov, prev_t = self._last_cover
            self._last_cover = (cov, time.time())
            with self._lock:
                # AIMD: +1 per 20 s without a 429
                if time.time() - self._last_429 > 20 and self.k < K_MAX:
                    self.k += 1
                    self._last_429 = time.time()
            if lead < self.need_lead() and self.phase in ('on', 'refining') and self._units:
                if self.k < K_MAX:
                    self.k += 1
                    self._log('lead', 'lead %ds shrinking: more workers, fast tier' % int(lead))
            # threads that died (exception, abort) are replaced
            while self._run and self._threads < self.k and self._next_pending():
                self._spawn()
            if not self._usable(self.draft_p) and not self._usable(self.quality_p) and self.free_p is None:
                if self.phase != 'error':
                    self._phase('error', 'no provider')
            elif self.phase == 'error':
                self._phase('on' if self.ready() else 'preparing')
            if time.time() - last_save > 60:
                self._save_cache()
                self.perf.save()
                last_save = time.time()

    def _merged_done(self):
        out = []
        for a, b in sorted(self._done):
            if out and a <= out[-1][1] + OVERLAP:
                out[-1] = (out[-1][0], max(out[-1][1], b))
            else:
                out.append((a, b))
        return out

    def _save_cache(self):
        if self.cache is not None and self.title:
            try:
                self.cache.save(self.title, self.dst, [c for c in self.cues() if c.get('text')],
                                self._merged_done())
            except Exception:
                pass

    def restart(self):
        """last resort (W): full restart without losing work - cues kept in the cache and the library"""
        ctx = dict(self.ctx)
        self._save_cache()
        self._log('engine', 'full restart')
        ctx['clock'] = self.clock
        self.start(ctx)
