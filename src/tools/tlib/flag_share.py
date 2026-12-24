#!/usr/bin/env python3
"""Share of English subtitle lines whose Hebrew depends on the speaker / listener (tmem.js flagsOf, ported), and the
share of cross-title library hits that tmem can serve DIRECTLY without knowing the genders (24/12/2026, research).
usage: python3 -I flag_share.py <folder>"""
import os, sys, re, json, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from corpus_reuse import load, norm_en
W1 = {"i", "i'm", 'im', "i've", "i'll", "i'd", 'me', 'my', 'mine', 'myself'}
W2 = {'you', "you're", 'youre', "you've", "you'll", "you'd", 'your', 'yours', 'yourself', 'yourselves', 'ya', "y'all", 'yall', 'u'}
WP = {'we', "we're", "we've", "we'll", "we'd", 'us', 'our', 'ours', 'ourselves', 'they', "they're", "they've", "they'll", "they'd", 'them', 'their', 'theirs', 'themselves'}
IMP = set(("go come get look listen wait stop let let's lets tell give take put leave run help hold keep stay sit stand move shut open close bring call "
    "try be have do make say see watch turn pick drop calm hurry follow check show trust forget remember think believe relax breathe enjoy eat drink sleep kill "
    "shoot fire push pull grab catch throw find answer ask read write sign touch talk speak hang send pay wake pass hand clean wash dress fix save start finish "
    "kiss marry promise swear forgive guess imagine meet join knock lock unlock mind behave hush shush cut lie get back use follow consider admit hide sing dance "
    "drive park walk jump climb duck freeze hands don't dont never shut").split())
LEAD = {'oh', 'ah', 'hey', 'okay', 'ok', 'well', 'so', 'now', 'please', 'just', 'yes', 'yeah', 'no', 'and', 'but', 'then', 'alright', 'all', 'right', 'look', 'listen', 'man', 'dude', 'guys', 'honey', 'baby', 'sir', "ma'am", 'mom', 'dad'}
NEUTRAL = {'thank you', 'thank you very much', 'thank you so much', 'thanks', 'see you', 'see you later', 'see you tomorrow', 'see you soon', 'excuse me', 'nice to meet you', 'bless you', 'god bless you', 'oh my god', 'my god', 'oh my gosh', 'thank god', 'my pleasure', 'after you'}
def flags(k):
    w = k.split()
    if ' '.join(w) in NEUTRAL: return ''
    f = set()
    for t in w:
        if t in W1: f.add('1')
        if t in W2: f.add('2')
        if t in WP: f.add('p')
    for t in w:
        if t in LEAD: continue
        if t in IMP: f.add('i')
        break
    return ''.join(sorted(f))
def main():
    eps = load(sys.argv[1])
    occ = collections.defaultdict(set)
    for e in eps.values():
        for en in e['en']:
            k = norm_en(en)
            if k: occ[k].add(e['title'])
    c = collections.Counter()
    for e in eps.values():
        for en in e['en']:
            k = norm_en(en)
            if not k: continue
            f = flags(k); dep = bool(set(f) & set('12i'))
            c['lines'] += 1; c['dep'] += dep
            if occ[k] - {e['title']}:
                c['hit'] += 1; c['hit_dep'] += dep
    R = {'lines': c['lines'], 'speaker_or_listener_dependent': round(c['dep'] / c['lines'], 4),
         'cross_title_hits': round(c['hit'] / c['lines'], 4), 'hits_that_are_dependent': round(c['hit_dep'] / c['hit'], 4),
         'hits_servable_without_gender_tags': round((c['hit'] - c['hit_dep']) / c['lines'], 4)}
    print(json.dumps(R, indent=1))
if __name__ == '__main__':
    main()
