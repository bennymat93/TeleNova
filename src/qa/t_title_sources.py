# -*- coding: utf-8 -*-
"""11.0.x: a title's Kodi link list has EVERY non-Telegram source (YouTube, Internet Archive, My sources,
Dailymotion, add-ons): asked with every written form of the title, merged without duplicates, exact episode
matches only, and a source missing from the list has a reason (off / not_installed / timeout / error / nothing /
no_exact). Offline: the sources are faked.   Run: python t_title_sources.py"""
import io
import os
import sys
import time

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.normpath(os.path.join(HERE, '..', 'plugin.video.nova'))
bad = []


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        bad.append(what)


import tn_fakekodi  # noqa: E402
tn_fakekodi.install()
sys.path.insert(0, NOVA)
from resources.lib import providers as P  # noqa: E402

# --- written forms
q = P.title_queries(u'הבורר', 'The Arbitrator', 2, 3)
check(q[0] == u'הבורר עונה 2 פרק 3', 'the local episode form first: %s' % q[0])
check('The Arbitrator S02E03' in q and u'הבורר' in q and 'The Arbitrator' in q, 'S01E02 forms and the bare names: %s' % q)
check(len(q) <= 6 and len(set(x.lower() for x in q)) == len(q), 'at most 6, no duplicates')
check(P.title_queries('Heat', 'heat') == ['Heat'], 'a film: the same name twice is one query')

# --- fake sources
calls = []
ANS = {
    'youtube': lambda t: [{'label': 'The Arbitrator official trailer', 'file': 'yt:1'}],
    'archive': lambda t: [{'label': 'The Arbitrator S02E03', 'file': 'ia:1'}, {'label': 'The Arbitrator S01E01', 'file': 'ia:2'}],
    'mysrc': lambda t: [{'label': 'The Arbitrator 2x03.mkv', 'file': 'my:1'}],
    'dailymotion': None,       # never answers
    'idanplus': lambda t: (_ for _ in ()).throw(RuntimeError('boom')),
}
P.search_targets = lambda: [p for p in P.PROVIDERS if p[0] in ('telescope', 'youtube', 'archive', 'mysrc', 'dailymotion', 'idanplus')]
P.skip_reasons = lambda providers=None: {}


def fake_run(text, provs, per_timeout=12):
    out = []
    for p in provs:
        calls.append((p[0], text))
        f = ANS.get(p[0])
        if f is None:
            continue
        try:
            items = f(text)
        except Exception:
            continue
        if items:
            out.append((p, items))
    return out


P.run_search = fake_run
from resources.lib import mysources as MS  # noqa: E402
my_q = []
MS.title_links = lambda info: (my_q.append(info) or ([{'label': 'The Arbitrator 2x03.mkv', 'file': 'my:1'}],
                                                     [{'from': 'Plex home', 'why': 'no_key'}]))
rep = {}
t0 = time.time()
found = P.title_sources('The Arbitrator', u'הבורר', 2, 3, per_timeout=2, report=rep)
ids = [p[0] for p, _i in found]
check('telescope' not in [c[0] for c in calls], 'Telegram is not asked here (it has its own engine)')
check('archive' in ids and 'mysrc' in ids, 'Archive and My sources are in the list: %s' % ids)
arch = dict((p[0], i) for p, i in found)['archive']
check([x['file'] for x in arch] == ['ia:1'], 'Archive: the exact episode once, not the other episode, no duplicates')
check(len(set(t for pid, t in calls if pid == 'archive')) == len(rep['queries']), 'Archive asked with every form')
ia = [t for pid, t in calls if pid == 'idanplus']
check(1 < len(set(ia)) <= 3 and ia[0].lower() in (u'הבורר עונה 2 פרק 3', 'the arbitrator s02e03'),
      'an add-on source (interpreter) gets several spellings, the most telling first, capped: %s' % ia)
check(my_q and my_q[0]['type'] == 'tv' and my_q[0]['season'] == 2 and my_q[0]['episode'] == 3 and my_q[0]['alts'] == [u'הבורר'],
      'My sources asked once by the title itself (title_links), not by free text: %s' % my_q)
check('mysrc' not in [c[0] for c in calls], 'My sources are not asked by text any more')
check('mysrc' not in rep['skipped'], 'My sources answered: no reason listed for it')
check(rep['skipped'].get('mysrc:Plex home') == 'no_key', 'a My sources server that was skipped says why')
check(P.heavy_queries(['a', 'b', 'c', 'd'], 'c', '', cap=2) == ['c', 'a'], 'heavy_queries: lead form first, cap kept')
sk = rep['skipped']
check(sk.get('dailymotion') == 'nothing' and sk.get('idanplus') == 'nothing', 'silent sources have a reason: %s' % sk)
check(sk.get('youtube') == 'no_exact', 'YouTube answered but not this episode -> no_exact')
check(time.time() - t0 < 5, 'within the time given')

# --- skip reasons of sources that are not asked
P.skip_reasons = P.__dict__['skip_reasons']
import importlib  # noqa: E402
P2 = importlib.reload(P)
P2.is_on = lambda pid: pid != 'dailymotion'
P2.available = lambda p: p[0] != 'idanplus'
r = P2.skip_reasons()
check(r.get('dailymotion') == 'off' and r.get('idanplus') == 'not_installed' and 'telescope' not in r, 'off / not_installed: %s' % r)

# --- merge
a = (('youtube',), [{'file': 'x'}, {'file': 'y'}])
b = (('youtube',), [{'file': 'y'}, {'file': 'z'}])
m = P2.merge_found([[a], [b]], [('youtube',)])
check([x['file'] for x in m[0][1]] == ['x', 'y', 'z'], 'merge keeps order, drops duplicates')

print('t_title_sources: %d failures' % len(bad))
sys.exit(1 if bad else 0)
