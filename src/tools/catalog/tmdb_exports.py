# -*- coding: utf-8 -*-
"""Counts lines in TMDB's public daily ID exports (no key). Keeps ONLY numbers and the date - no IDs, no names
(TMDB terms: no republishing of cached TMDB data sets)."""
import datetime
import gzip
import io
import json
import urllib.error
import urllib.request

from util import UA, log

BASE = 'https://files.tmdb.org/p/exports/%s_ids_%s.json.gz'
KINDS = {'movie': 'movie', 'tv': 'tv_series', 'person': 'person', 'collection': 'collection', 'network': 'tv_network',
         'company': 'production_company', 'keyword': 'keyword'}


def count_stream(fobj):
    """Lines in a gzipped JSON-lines stream whose 'adult' is not true."""
    n = 0
    with gzip.GzipFile(fileobj=fobj) as g:
        for line in io.TextIOWrapper(g, encoding='utf-8'):
            line = line.strip()
            if not line:
                continue
            if '"adult":true' in line.replace(' ', ''):
                try:
                    if json.loads(line).get('adult') is True:
                        continue
                except ValueError:
                    pass
            n += 1
    return n


def _open(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=300)


def run(today=None, opener=_open):
    """Tries today, then the two days before (exports appear ~08:00 UTC). Returns the manifest 'tmdb' block."""
    today = today or datetime.datetime.utcnow().date()
    for back in range(3):
        d = today - datetime.timedelta(days=back)
        stamp = d.strftime('%m_%d_%Y')
        try:
            out = {'date': d.isoformat(), 'adultExcluded': True}
            for key, name in sorted(KINDS.items()):
                r = opener(BASE % (name, stamp))
                try:
                    out[key] = count_stream(r)
                finally:
                    r.close()
                log('tmdb export %s %s: %d' % (stamp, key, out[key]))
            return out
        except urllib.error.HTTPError as e:
            if e.code not in (403, 404):
                raise
            log('tmdb export %s not there yet (%s)' % (stamp, e.code))
    return None
