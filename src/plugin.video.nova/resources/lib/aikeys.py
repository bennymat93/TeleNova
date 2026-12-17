# -*- coding: utf-8 -*-
"""V7.0 (addendum Q): several API keys per provider and their rotation (the Kodi twin of web TNAiKeys).

PUBLIC API
    split(text) -> [key, ...]                        one settings field may hold several keys (comma / newline)
    from_settings(get) -> {'gemini': [...], 'claude': [...]}
        get(id) -> str reads the add-on settings: gemini_key + gemini_keys, claude_key + claude_keys
    kid(key) -> str                                  8-char fingerprint: the ONLY form of a key logs/state ever see
    class KeyRing(keys, now=time.time)
        .take(model='') -> key or None               the next key not parked for this model (round robin)
        .park(key, secs, model='')                   429/quota: this key (for this model, or all models) rests
        .bad(key)                                    401/403: removed for the rest of the process
        .ok(key)                                     a success clears a short park
        .free(model='') -> int                       keys usable now
        .wait(model='') -> float                     seconds until the first parked key returns (0 = one is free)
        .state() -> [{'kid', 'parked_for', 'bad'}]   never the key itself
Keys are never written to the translation library, the cue cache or any log.
"""
import hashlib
import re
import threading
import time


def split(text):
    out = []
    for k in re.split(r'[\s,;]+', text or ''):
        k = k.strip()
        if k and k not in out:
            out.append(k)
    return out


def from_settings(get):
    res = {}
    for prov in ('gemini', 'claude'):
        keys = []
        for sid in (prov + '_key', prov + '_keys'):
            try:
                v = get(sid) or ''
            except Exception:
                v = ''
            for k in split(v):
                if k not in keys:
                    keys.append(k)
        res[prov] = keys
    return res


def kid(key):
    return hashlib.sha256((key or '').encode('utf-8')).hexdigest()[:8]


class KeyRing(object):
    def __init__(self, keys, now=None):
        self.keys = [k for k in (keys or []) if k]
        self.now = now or time.time
        self._park = {}          # (kid, model or '*') -> until
        self._bad = set()
        self._i = {}   # 11.13.0: one round-robin place per model (ASR and translation on one ring kept landing on one key)
        self._lock = threading.Lock()

    def _parked(self, k, model, t):
        i = kid(k)
        return max(self._park.get((i, '*'), 0), self._park.get((i, model or '*'), 0)) - t

    def take(self, model=''):
        with self._lock:
            t = self.now()
            n = len(self.keys)
            m = model or '*'
            i = self._i.get(m, 0)
            for j in range(n):
                k = self.keys[(i + j) % n]
                if kid(k) in self._bad or self._parked(k, model, t) > 0:
                    continue
                self._i[m] = (i + j + 1) % n
                return k
            return None

    def park(self, key, secs, model=''):
        with self._lock:
            self._park[(kid(key), model or '*')] = self.now() + max(1.0, float(secs or 30))

    def bad(self, key):
        with self._lock:
            self._bad.add(kid(key))

    def ok(self, key):
        with self._lock:
            i = kid(key)
            for p in list(self._park):
                if p[0] == i and self._park[p] - self.now() < 5:
                    del self._park[p]

    def free(self, model=''):
        t = self.now()
        return sum(1 for k in self.keys if kid(k) not in self._bad and self._parked(k, model, t) <= 0)

    def wait(self, model=''):
        t = self.now()
        rest = [self._parked(k, model, t) for k in self.keys if kid(k) not in self._bad]
        if not rest:
            return float('inf')
        return max(0.0, min(rest))

    def state(self):
        t = self.now()
        return [{'kid': kid(k), 'parked_for': max(0, int(self._parked(k, '', t))), 'bad': kid(k) in self._bad}
                for k in self.keys]
