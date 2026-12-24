#!/usr/bin/env python3
"""Leave-one-title-out: what the tlib quality rule would serve DIRECTLY for each line of a title from a library built
of all the OTHER titles, and how it compares with that title's human Hebrew (24/12/2026, research).
usage: python3 -I serve_sim.py <folder>"""
import os, sys, json, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from corpus_reuse import load, norm_he, he_diff_class
from harvest_pairs import key
from flag_share import flags
eps = load(sys.argv[1])
occ = collections.defaultdict(list)            # key -> [(title, normHe)]
for sid, e in eps.items():
    for en, he in zip(e['en'], e['he']):
        k = key(en)
        if k: occ[k].append((e['title'], norm_he(he)))
c = collections.Counter()
for sid, e in eps.items():
    t = e['title']
    for en, he in zip(e['en'], e['he']):
        k = key(en)
        if not k: continue
        c['lines'] += 1; c['words'] += len(k.split())
        xs = [x for x in occ[k] if x[0] != t]
        if len(xs) < 3: continue
        vc = collections.Counter(x[1] for x in xs)
        nb, bn = vc.most_common(1)[0]
        if not nb or bn / len(xs) < 0.6 or len({x[0] for x in xs if x[1] == nb}) < 2: continue
        if any(he_diff_class(nb, v) in ('gender', 'number', 'gender+number') for v in vc if v != nb): continue
        dep = bool(set(flags(k.replace(' ?', '').replace(' !', ''))) & set('12i'))
        cl = he_diff_class(nb, norm_he(he))
        tag = 'dep' if dep else 'neutral'
        c[tag] += 1; c[tag + '_words'] += len(k.split()); c[tag + '_' + cl] += 1
R = {'lines': c['lines']}
for tag in ('neutral', 'dep'):
    n = c[tag]
    R[tag] = {'share_of_lines': round(n / c['lines'], 4), 'share_of_words': round(c[tag + '_words'] / c['words'], 4),
              'same_as_human': round(c[tag + '_same'] / max(1, n), 3), 'gender_number_diff': round((c[tag + '_gender'] + c[tag + '_number'] + c[tag + '_gender+number']) / max(1, n), 3),
              'other_diff': round(c[tag + '_other'] / max(1, n), 3)}
print(json.dumps(R, indent=1))
