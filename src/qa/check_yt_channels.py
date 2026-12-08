# -*- coding: utf-8 -*-
"""Live check of YouTube channels for the topic lists (resources/topics/*.json). Network, no Kodi, no key, no login.

    python qa/check_yt_channels.py --find FILE      one search per line -> candidate channels (V = verified by YouTube)
    python qa/check_yt_channels.py --about FILE     one UC id / @handle per line -> title, description, links
    python qa/check_yt_channels.py --audit FILE     one UC id per line -> the newest videos as the app reads them
    python qa/check_yt_channels.py --topic asian    audit every channel of a topic section
    ... --pages N (default 3)   --min SECONDS (default 1200)   --json OUT

The audit prints, per channel: videos read, how many are full length (--min), the age of the newest one, and for
three full-length samples: embedding allowed (oEmbed), playable from here, countries that are blocked, caption languages.
"""
import importlib.util
import io
import json
import os
import re
import sys
from concurrent.futures import ThreadPoolExecutor

import requests

HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.join(HERE, '..', 'plugin.video.nova', 'resources')
UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
      'Accept-Language': 'en', 'Cookie': 'SOCS=CAI'}
_spec = importlib.util.spec_from_file_location('nova_yt', os.path.join(NOVA, 'lib', 'yt.py'))
yt = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(yt)


def find(q):
    out = []
    for c in list(yt._walk(yt._post('search', {'query': q, 'params': 'EgIQAg=='}, hl='en'), 'channelRenderer'))[:3]:
        mark = 'V' if 'VERIFIED' in json.dumps(c.get('ownerBadges', [])) else '-'
        out.append('%s %s %s | %s | %s' % (mark, c['channelId'], yt._text(c.get('title')),
                                           yt._text(c.get('subscriberCountText')), yt._text(c.get('videoCountText'))))
    return out


def about(ref):
    html = requests.get('https://www.youtube.com/%s/about' % (ref if ref.startswith('@') else 'channel/' + ref),
                        headers=UA, timeout=20).text
    m = re.search(r'ytInitialData = (\{.*?\});</script>', html, re.S)
    data = json.loads(m.group(1)) if m else {}
    meta = next(yt._walk(data, 'channelMetadataRenderer'), {})
    full = next(yt._walk(data, 'aboutChannelViewModel'), {})
    links = [yt._text(x.get('link')) for x in yt._walk(full, 'channelExternalLinkViewModel')]
    return {'id': meta.get('externalId', ''), 'title': meta.get('title', ''), 'country': full.get('country', ''),
            'subs': full.get('subscriberCountText', ''), 'videos': full.get('videoCountText', ''),
            'links': links, 'about': ' '.join((meta.get('description') or '').split())[:260]}


def sample(vid):
    """one video: {embed, play, blocked_il, subs}"""
    page = 'https://www.youtube.com/watch?v=' + vid
    emb = requests.get('https://www.youtube.com/oembed', params={'url': page, 'format': 'json'}, headers=UA, timeout=20).status_code
    html = requests.get(page, headers=UA, timeout=20).text
    m = re.search(r'ytInitialPlayerResponse\s*=\s*(\{.+?\});(?:var|</script>)', html, re.S)
    p = json.loads(m.group(1)) if m else {}
    st = p.get('playabilityStatus') or {}
    countries = next(yt._walk(p.get('microformat') or {}, 'availableCountries'), None)
    caps = [t.get('languageCode', '') + ('(auto)' if t.get('kind') == 'asr' else '') for t in next(yt._walk(p, 'captionTracks'), [])]
    return {'id': vid, 'embed': emb == 200 and bool(st.get('playableInEmbed', True)), 'play': st.get('status', 'no answer'),
            'why': st.get('reason', ''), 'il': countries is not None and 'IL' in countries, 'subs': caps}


def audit(cid, pages=3, min_seconds=1200):
    videos, token = [], ''
    for _ in range(pages):
        data = yt._post('browse', {'continuation': token} if token else {'browseId': cid, 'params': yt.VIDEOS_TAB}, hl='en')
        videos += yt._items(data)
        token = yt._continuation(data)
        if not token:
            break
    full = [v for v in videos if v['secs'] >= min_seconds]
    pick = [full[i] for i in sorted({0, len(full) // 2, len(full) - 1})] if full else []
    return {'id': cid, 'videos': len(videos), 'full': len(full), 'newest': videos[0]['age'] if videos else '',
            'newest_full': full[0]['age'] if full else '', 'titles': [v['title'][:90] + ' [' + v['duration'] + ']' for v in pick],
            'samples': [sample(v['id']) for v in pick]}


def line(r):
    if 'error' in r:
        return '%s ERROR %s' % (r['id'], r['error'])
    good = [s for s in r['samples'] if s['embed'] and s['play'] == 'OK' and s['il']]
    subs = [s['subs'] for s in r['samples']]
    fix = sorted({c for s in subs for c in s if '(auto)' not in c})
    why = sorted({'%s %s embed=%s il=%s' % (s['play'], s['why'], s['embed'], s['il']) for s in r['samples'] if s not in good})
    return '%s full %d/%d newest %s (full: %s) ok %d/%d subs[%s] %s\n    %s' % (
        r['id'] + ' ' + r.get('name', ''), r['full'], r['videos'], r['newest'], r['newest_full'], len(good), len(r['samples']),
        ' '.join(c for c in fix if c.split('-')[0] in ('en', 'iw', 'he', 'ru', 'ko', 'zh')), '; '.join(why), ' // '.join(r['titles']))


def main(argv):
    def arg(name, default=None):
        return argv[argv.index(name) + 1] if name in argv else default

    def safe(fn):
        def run(x):
            try:
                return fn(x)
            except Exception as e:
                return {'id': x, 'error': repr(e)[:160]}
        return run
    names, mode = {}, next((m for m in ('--find', '--about', '--audit', '--topic') if m in argv), None)
    if not mode:
        print(__doc__)
        return 2
    if mode == '--topic':
        with io.open(os.path.join(NOVA, 'topics', arg(mode) + '.json'), encoding='utf-8') as f:
            cfg = json.load(f)
        names = {c['id']: c['name'] for cat in [cfg] + cfg['categories'] for c in cat.get('channels', [])}
        items = list(names)
    else:
        with io.open(arg(mode), encoding='utf-8') as f:
            items = [l.split('#')[0].strip() for l in f if l.split('#')[0].strip()]
    pages, least = int(arg('--pages', 3)), int(arg('--min', 1200))
    fn = {'--find': find, '--about': about}.get(mode) or (lambda c: audit(c, pages, least))
    out = []
    with ThreadPoolExecutor(4) as ex:
        for x, r in zip(items, ex.map(safe(fn), items)):
            out.append(r)
            if mode == '--find':
                print('## ' + x + '\n' + ('\n'.join(r) if isinstance(r, list) else str(r)))
            elif mode == '--about':
                print(json.dumps(r, ensure_ascii=False))
            else:
                r['name'] = names.get(x, '')
                print(line(r))
            sys.stdout.flush()
    if arg('--json'):
        with io.open(arg('--json'), 'w', encoding='utf-8') as f:
            json.dump(out, f, ensure_ascii=False, indent=1)
    return 0


if __name__ == '__main__':
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
    sys.exit(main(sys.argv))
