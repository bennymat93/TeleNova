# -*- coding: utf-8 -*-
"""Shared helpers for the open-catalogue builder (Python 3.8). No keys, generic User-Agent, polite back-off."""
import gzip
import http.client as http_client   # (http is this module's own function)
import io
import json
import os
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

UA = 'open-catalog-builder/1.0 (+https://github.com/bennymat93/TeleNova)'
_FINALS = {u'ך': u'כ', u'ם': u'מ', u'ן': u'נ', u'ף': u'פ', u'ץ': u'צ'}


def log(*a):
    print(*a, file=sys.stderr)
    sys.stderr.flush()


def norm(s):
    """SCHEMA.md normalisation: NFKD, drop marks, lower, Hebrew finals, yo->ye, non-alnum -> space."""
    s = unicodedata.normalize('NFKD', s or u'')
    out = []
    for ch in s:
        if unicodedata.category(ch).startswith('M'):
            continue
        ch = ch.lower()
        ch = _FINALS.get(ch, ch)
        if ch == u'ё':
            ch = u'е'
        out.append(ch if ch.isalnum() else u' ')
    return u''.join(out)


def tokens(s):
    return [t for t in norm(s).split() if len(t) >= 2]


def http(url, data=None, headers=None, timeout=90, tries=6, ok404=False):
    """GET/POST with exponential back-off on 429/5xx/network errors. Returns bytes, or None on 404 when ok404."""
    h = {'User-Agent': UA, 'Accept-Encoding': 'gzip'}
    h.update(headers or {})
    delay = 2.0
    for i in range(tries):
        try:
            req = urllib.request.Request(url, data=data, headers=h)
            with urllib.request.urlopen(req, timeout=timeout) as r:
                body = r.read()
                if r.headers.get('Content-Encoding') == 'gzip':
                    body = gzip.decompress(body)
                return body
        except urllib.error.HTTPError as e:
            if e.code == 404 and ok404:
                return None
            if e.code not in (429, 500, 502, 503, 504) or i == tries - 1:
                raise
            ra = e.headers.get('Retry-After') if e.headers else None
            wait = float(ra) if ra and ra.isdigit() else delay
            log('  http %s -> retry in %.0fs' % (e.code, wait))
            time.sleep(wait)
        except (urllib.error.URLError, OSError, http_client.HTTPException, EOFError) as e:   # an answer cut in the middle too
            if i == tries - 1:
                raise
            log('  net error %s -> retry in %.0fs' % (e, delay))
            time.sleep(delay)
        delay = min(delay * 2, 120)


def get_json(url, **kw):
    b = http(url, **kw)
    return None if b is None else json.loads(b.decode('utf-8'))


def dump(obj, path):
    tmp = path + '.tmp'                  # a run stopped in the middle of a write leaves the old file whole
    with io.open(tmp, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, separators=(',', ':'), sort_keys=True)
    os.replace(tmp, path)


def load(path, default=None):
    try:
        with io.open(path, encoding='utf-8') as f:
            return json.load(f)
    except (IOError, OSError, ValueError):
        return default
