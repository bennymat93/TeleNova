# -*- coding: utf-8 -*-
"""dmresolve.py (telescope): Dailymotion metadata -> HLS, with recorded answers (src/qa/fixtures_dm), no network."""
import io
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'plugin.video.telescope', 'resources', 'lib'))
import dmresolve as D  # noqa: E402

FX = os.path.join(HERE, 'fixtures_dm')


def fx(name):
    return io.open(os.path.join(FX, name), encoding='utf-8').read()


class Fake(object):
    """answers in order per kind: 'meta' / 'master' -> list of (status, body)"""
    def __init__(self, meta, master):
        self.meta, self.master, self.calls = list(meta), list(master), []

    def __call__(self, url, headers, timeout):
        self.calls.append((url, dict(headers)))
        if '/player/metadata/video/' in url:
            return self.meta.pop(0)
        return self.master.pop(0)


def t_ok():
    D._cache.clear()
    f = Fake([(200, fx('meta_ok.json'))], [(200, fx('master.m3u8'))])
    r = D.resolve('x2fjogo', get=f, now=1000)
    assert r['title'] == 'Trailer trailer trailer' and r['duration'] == 153 and not r['live']
    assert 'FAKE1080' in r['url'], r['url']                       # best variant <= 1080
    assert [v['h'] for v in r['variants']] == [1080, 480, 288]
    assert '?app=com.dailymotion.neon' in f.calls[0][0]
    h = f.calls[1][1]
    assert h['Referer'] == 'https://www.dailymotion.com/' and h['Origin'] == 'https://www.dailymotion.com' and 'Chrome' in h['User-Agent']
    assert 'dmxleo' not in json.dumps(r)                          # the ad manifest is never used
    # cached: no network the second time
    r2 = D.resolve('x2fjogo', get=Fake([], []), now=1100)
    assert r2 is r
    assert D.kodi_master(r).startswith(r['master'] + '|') and 'Referer=https%3A%2F%2Fwww.dailymotion.com%2F' in D.kodi_master(r)


def t_maxh():
    v = D.parse_master(fx('master.m3u8'), 'https://x/')
    assert D.pick(v, 480)['h'] == 480 and D.pick(v, 100)['h'] == 288 and D.pick([], 480) is None


def t_retry_403():
    D._cache.clear()
    f = Fake([(200, fx('meta_ok.json')), (200, fx('meta_ok.json'))], [(403, ''), (200, fx('master.m3u8'))])
    r = D.resolve('x2fjogo', get=f, now=1)
    assert 'FAKE1080' in r['url'] and len(f.calls) == 4


def t_fail_twice():
    D._cache.clear()
    f = Fake([(200, fx('meta_ok.json'))] * 2, [(403, '')] * 2)
    try:
        D.resolve('x2fjogo', get=f, now=1)
        raise AssertionError('no error')
    except D.DMError as e:
        assert e.reason == 'master_403'


def t_errors():
    for name, why in (('meta_404.json', 'gone'), ('meta_geo.json', 'geo')):
        D._cache.clear()
        try:
            D.resolve('x2fjogo', get=Fake([(200, fx(name))], []), now=1)
            raise AssertionError(name)
        except D.DMError as e:
            assert e.reason == why, (name, e.reason)
    j = json.loads(fx('meta_ok.json'))
    j['protected_delivery'] = True
    try:
        D.parse_meta(j)
        raise AssertionError('protected')
    except D.DMError as e:
        assert e.reason == 'protected'
    for bad in ('', 'x/../y', 'a' * 40, None):
        try:
            D.resolve(bad, get=Fake([], []))
            raise AssertionError(bad)
        except D.DMError as e:
            assert e.reason == 'bad_id'


def t_tglinks_route():
    src = io.open(os.path.join(HERE, '..', 'plugin.video.telescope', 'resources', 'lib', 'tglinks.py'), encoding='utf-8').read()
    assert 'mode=playdm&id=' in src and 'dailymotion_com' not in src
    router = io.open(os.path.join(HERE, '..', 'plugin.video.telescope', 'resources', 'lib', 'router.py'), encoding='utf-8').read()
    assert "'playdm': playdm" in router


if __name__ == '__main__':
    n = 0
    for k, fn in sorted(globals().items()):
        if k.startswith('t_') and callable(fn):
            fn()
            n += 1
    print('t_dmresolve OK (%d)' % n)
