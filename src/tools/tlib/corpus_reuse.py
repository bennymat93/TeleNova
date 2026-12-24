#!/usr/bin/env python3
"""Translation-library feasibility on real subtitles (24/12/2026).

Input: a folder of aligned subtitle text files  <subId>.<lang>  (one cue/sentence per line, line i of .en aligned to
line i of .he), e.g. the OPUS OpenSubtitles2024 multi-parallel test sets (github.com/Helsinki-NLP/OpenSubtitles-devtest,
multi-linksets-all; zips are password protected, password = file stem). subId = <subtitleId>_<imdbSeries>_<S>_<E> for
episodes, <subtitleId> for films. Nothing here is shipped with the app; the numbers go to the research write-up.

usage: python3 corpus_reuse.py <folder> [--seed 7] [--json out.json] [--samples samples.tsv]
"""
import os, re, sys, json, gzip, random, collections, unicodedata

def args():
    a = sys.argv[1:]
    o = {'dir': a[0], 'seed': 7, 'json': None, 'samples': None}
    for i, x in enumerate(a):
        if x == '--seed': o['seed'] = int(a[i + 1])
        if x == '--json': o['json'] = a[i + 1]
        if x == '--samples': o['samples'] = a[i + 1]
    return o

TAG = re.compile(r'<[^>]+>|\{[^}]*\}')
SND = re.compile(r'\[[^\]]*\]|\([^)]*\)|♪[^♪]*♪?|♫[^♫]*♫?')
PUN = re.compile(r"[^\w\s']", re.U)

def norm_en(s):
    s = TAG.sub(' ', s)
    s = SND.sub(' ', s)
    s = s.replace('\u2019', "'").replace('\u2018', "'").lower()
    s = re.sub(r'^\s*-+\s*', '', s)
    s = re.sub(r'\s-\s', ' ', s)
    s = PUN.sub(' ', s)
    s = re.sub(r"(^|\s)'+|'+(\s|$)", ' ', s)
    return ' '.join(s.split())

FINAL = str.maketrans('ךםןףץ', 'כמנפצ')
def norm_he(s):
    s = TAG.sub(' ', s)
    s = ''.join(ch for ch in unicodedata.normalize('NFD', s) if not ('\u0591' <= ch <= '\u05c7'))   # niqqud / cantillation
    s = s.replace('״', '"').replace('׳', "'")
    s = re.sub(r'^\s*-+\s*', '', s)
    s = re.sub(r'[^\w\s]', ' ', s, flags=re.U)
    return ' '.join(s.split())

def he_toks(s):
    return norm_he(s).translate(FINAL).split()

def load(d):
    eps = {}
    for f in os.listdir(d):
        if not f.endswith('.en'): continue
        sid = f[:-3]
        en = open(os.path.join(d, f), encoding='utf-8').read().split('\n')
        hp = os.path.join(d, sid + '.he')
        if not os.path.exists(hp): continue
        he = open(hp, encoding='utf-8').read().split('\n')
        n = min(len(en), len(he))
        p = sid.split('_')
        title = ('tv:' + p[1]) if len(p) >= 4 else ('movie:' + p[0])
        ep = (int(p[2]), int(p[3])) if len(p) >= 4 else (0, 0)
        eps[sid] = {'title': title, 'ep': ep, 'en': en[:n], 'he': he[:n]}
    return eps

# ---- Hebrew difference classes (automatic; validated by hand on a sample in the write-up) ----
G_PAIRS = {('אתה', 'את'), ('אתמ', 'אתנ'), ('הוא', 'היא'), ('לו', 'לה'), ('שלו', 'שלה'), ('אותו', 'אותה'), ('ממנו', 'ממנה'),
           ('בוא', 'בואי'), ('תנ', 'תני'), ('לכ', 'לכי'), ('שב', 'שבי'), ('קומ', 'קומי'), ('הנה', 'הנה'), ('עליו', 'עליה'),
           ('אליו', 'אליה'), ('בו', 'בה'), ('איתו', 'איתה'), ('מר', 'גברת'), ('אדוני', 'גברתי'), ('חבר', 'חברה'), ('ילד', 'ילדה'),
           ('בחור', 'בחורה'), ('זה', 'זו'), ('זה', 'זאת'), ('אחד', 'אחת'), ('שני', 'שתי'), ('לכמ', 'לכנ'), ('שלכמ', 'שלכנ')}
N_PAIRS = {('אתה', 'אתמ'), ('את', 'אתנ'), ('את', 'אתמ'), ('אתה', 'אתנ'), ('לכ', 'לכמ'), ('לכ', 'לכנ'), ('שלכ', 'שלכמ'), ('שלכ', 'שלכנ'),
           ('אותכ', 'אתכמ'), ('הוא', 'המ'), ('היא', 'הנ'), ('בוא', 'בואו'), ('בואי', 'בואו'), ('תנ', 'תנו'), ('לכ', 'לכו'), ('איתכ', 'איתכמ'),
           ('אני', 'אנחנו'), ('לי', 'לנו'), ('שלי', 'שלנו'), ('אותי', 'אותנו')}

def tok_rel(a, b):
    """'g' gender pair, 'n' number pair, None otherwise (tokens already final-normalized)."""
    for x, y in ((a, b), (b, a)):
        if (x, y) in G_PAIRS: return 'g'
        if (x, y) in N_PAIRS: return 'n'
        if y == x + 'ת' or y == x + 'ה' or (x.endswith('ה') and y == x[:-1] + 'ת'): return 'g'     # צודק/צודקת, צריכ/צריכה
        if x.startswith('ת') and y == x + 'י' and len(x) >= 3: return 'g'                         # תעשה? תגיד/תגידי
        if x.startswith('ת') and x.endswith('ה') and y == x[:-1] + 'י': return 'g'                 # תעשה/תעשי
        if y == x + 'ימ' or y == x + 'ות' or (x.endswith('ה') and y == x[:-1] + 'ות'): return 'n'
        if y == x + 'ו' and len(x) >= 3: return 'n'                                                  # verb plural
        if x.endswith('ת') and y == x[:-1] + 'ות': return 'n'
    return None

def he_diff_class(p, q):
    a, b = he_toks(p), he_toks(q)
    if a == b: return 'same'
    if len(a) != len(b): return 'other'
    rel = set()
    for x, y in zip(a, b):
        if x == y: continue
        r = tok_rel(x, y)
        if r is None: return 'other'
        rel.add(r)
    if rel == {'g'}: return 'gender'
    if rel == {'n'}: return 'number'
    return 'gender+number'

def main():
    o = args()
    rnd = random.Random(o['seed'])
    eps = load(o['dir'])
    titles = collections.defaultdict(list)
    for sid, e in eps.items(): titles[e['title']].append(sid)
    R = {'episodes': len(eps), 'titles': len(titles), 'series': sum(1 for t in titles if t.startswith('tv:')),
         'films': sum(1 for t in titles if t.startswith('movie:'))}
    # every (normalized en) occurrence: title, sid, he
    occ = collections.defaultdict(list)
    exact = collections.defaultdict(set)
    lines_total = words_total = 0
    for sid, e in eps.items():
        for en, he in zip(e['en'], e['he']):
            k = norm_en(en)
            if not k: continue
            occ[k].append((e['title'], sid, he))
            exact[en.strip()].add(e['title'])
            lines_total += 1; words_total += len(k.split())
    R['lines'] = lines_total; R['words'] = words_total
    R['unique_norm_lines'] = len(occ)
    # frequency curve: how many distinct keys cover x% of occurrences
    cnt = sorted((len(v) for v in occ.values()), reverse=True)
    cum, curve, marks = 0, {}, [0.1, 0.2, 0.3, 0.4, 0.5]
    for i, c in enumerate(cnt):
        cum += c
        while marks and cum >= marks[0] * lines_total:
            curve[str(marks.pop(0))] = i + 1
    R['keys_covering_share'] = curve
    R['singleton_share_of_lines'] = round(sum(1 for c in cnt if c == 1) / lines_total, 4)
    R['top30'] = [(k, len(v), len({t for t, _, _ in v})) for k, v in sorted(occ.items(), key=lambda kv: -len(kv[1]))[:30]]

    # ---- leave-one-TITLE-out: library = every other title (cross-title reuse) ----
    def bucket(n): return '1-2' if n <= 2 else ('3-5' if n <= 5 else '6+')
    cross = collections.Counter(); within = collections.Counter(); both = collections.Counter()
    bylen = collections.defaultdict(collections.Counter)
    served = collections.Counter(); diffs = collections.Counter(); samples = []
    gsens_hits = 0
    for sid, e in eps.items():
        t = e['title']
        for en, he in zip(e['en'], e['he']):
            k = norm_en(en)
            if not k: continue
            nw = len(k.split()); b = bucket(nw)
            others = [x for x in occ[k] if x[0] != t]
            same_series = [x for x in occ[k] if x[0] == t and x[1] != sid] if t.startswith('tv:') else []
            ex_hit = any(tt != t for tt in exact.get(en.strip(), ()))
            cross['lines'] += 1; cross['words'] += nw
            bylen[b]['lines'] += 1
            if ex_hit: cross['exact_lines'] += 1; cross['exact_words'] += nw
            if others:
                cross['norm_lines'] += 1; cross['norm_words'] += nw; bylen[b]['hit'] += 1
                # serve the majority Hebrew among the library's occurrences of this key
                vc = collections.Counter(norm_he(x[2]) for x in others)
                best = vc.most_common(1)[0][0]
                c = he_diff_class(best, he)
                served[c] += 1
                if c != 'same' and len(samples) < 4000: samples.append((k, best, norm_he(he), c, t))
                if len(vc) > 1:
                    vs = list(vc)
                    if any(he_diff_class(vs[0], v) in ('gender', 'gender+number') for v in vs[1:]): gsens_hits += 1
            if t.startswith('tv:') and len(titles[t]) >= 3:
                within['lines'] += 1; within['words'] += nw
                if same_series: within['norm_lines'] += 1; within['words_hit'] += nw
                if same_series or others: both['norm_lines'] += 1; both['words_hit'] += nw
                both['lines'] += 1; both['words'] += nw
                if others: both['cross_only'] += 1
    R['cross_title'] = {
        'exact_line_hit': round(cross['exact_lines'] / cross['lines'], 4),
        'norm_line_hit': round(cross['norm_lines'] / cross['lines'], 4),
        'exact_word_share': round(cross['exact_words'] / cross['words'], 4),
        'norm_word_share': round(cross['norm_words'] / cross['words'], 4),
        'hit_by_len_words': {b: {'share_of_lines': round(v['lines'] / cross['lines'], 3), 'hit': round(v['hit'] / v['lines'], 3)} for b, v in sorted(bylen.items())},
    }
    R['within_series_3plus'] = {
        'lines': within['lines'],
        'same_series_line_hit': round(within['norm_lines'] / within['lines'], 4),
        'same_series_word_share': round(within['words_hit'] / within['words'], 4),
        'any_line_hit': round(both['norm_lines'] / both['lines'], 4),
        'any_word_share': round(both['words_hit'] / both['words'], 4),
    }
    # ---- 'safe' serving: only keys whose library variants agree and carry no gender / number split ----
    safe = collections.Counter()
    for sid, e in eps.items():
        t = e['title']
        for en, he in zip(e['en'], e['he']):
            k = norm_en(en)
            if not k: continue
            safe['lines'] += 1; safe['words'] += len(k.split())
            others = [x for x in occ[k] if x[0] != t]
            if len(others) < 3: continue
            vc = collections.Counter(norm_he(x[2]) for x in others)
            best, bn = vc.most_common(1)[0]
            if bn / len(others) < 0.6: continue
            if any(he_diff_class(best, v) in ('gender', 'number', 'gender+number') for v in vc if v != best): continue
            safe['hit'] += 1; safe['hit_words'] += len(k.split())
            safe[he_diff_class(best, he)] += 1
    R['safe_serving'] = {'line_hit': round(safe['hit'] / safe['lines'], 4), 'word_share': round(safe['hit_words'] / safe['words'], 4),
                         'same_as_human': round(safe['same'] / max(1, safe['hit']), 4), 'gender_or_number_diff': round((safe['gender'] + safe['number'] + safe['gender+number']) / max(1, safe['hit']), 4),
                         'other_diff': round(safe['other'] / max(1, safe['hit']), 4)}
    tot = sum(served.values())
    R['served_vs_human'] = {k: round(v / tot, 4) for k, v in served.most_common()}
    R['served_n'] = tot
    R['hits_on_gender_sensitive_keys'] = round(gsens_hits / tot, 4)

    # ---- growth curve: library from k titles, tested on 12 held-out titles ----
    tl = sorted(titles); rnd.shuffle(tl)
    test, pool = tl[:12], tl[12:]
    test_lines = [(norm_en(en)) for t in test for sid in titles[t] for en in eps[sid]['en']]
    test_lines = [k for k in test_lines if k]
    curve2 = {}
    for kk in (5, 10, 20, 40, 60, 80, len(pool)):
        lib = set()
        for t in pool[:kk]:
            for sid in titles[t]:
                for en in eps[sid]['en']:
                    k = norm_en(en)
                    if k: lib.add(k)
        h = sum(1 for k in test_lines if k in lib)
        hw = sum(len(k.split()) for k in test_lines if k in lib)
        curve2[kk] = {'lib_keys': len(lib), 'line_hit': round(h / len(test_lines), 4), 'word_share': round(hw / sum(len(k.split()) for k in test_lines), 4)}
    R['growth_curve_titles'] = curve2

    # ---- phrase reuse: word 4-grams of a title seen in other titles ----
    ng = collections.defaultdict(set)
    def grams(k, n=4):
        w = k.split(); return [' '.join(w[i:i + n]) for i in range(len(w) - n + 1)]
    for sid, e in eps.items():
        for en in e['en']:
            for g in grams(norm_en(en)): ng[g].add(e['title'])
    g_all = g_hit = 0
    long_cov = []
    for sid, e in eps.items():
        for en in e['en']:
            k = norm_en(en)
            if len(k.split()) < 6: continue
            gs = grams(k)
            if not gs: continue
            hit = sum(1 for g in gs if len(ng[g] - {e['title']}) > 0)
            g_all += len(gs); g_hit += hit
            long_cov.append(hit / len(gs))
    R['phrase_4gram_seen_elsewhere'] = round(g_hit / g_all, 4)
    R['long_lines_fully_covered_by_seen_4grams'] = round(sum(1 for x in long_cov if x == 1) / len(long_cov), 4)

    # ---- names: capitalized non-initial tokens; within series vs elsewhere ----
    CAP = re.compile(r"(?<![.!?]\s)(?<!^)\b([A-Z][a-z]{2,})\b")
    stop = set('The This That What When Where Why How Who You Your Yes Yeah Okay Well Mr Mrs Miss Dr Oh Hey God Jesus Christ Christmas English America American Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December Lord Sir Mom Dad Mum'.split())
    nm_title = collections.defaultdict(set); nm_ep = collections.defaultdict(set)
    for sid, e in eps.items():
        for en in e['en']:
            for m in CAP.findall(TAG.sub(' ', en)):
                if m not in stop: nm_ep[sid].add(m); nm_title[e['title']].add(m)
    seen_series = seen_else = total_nm = 0
    for t, sids in titles.items():
        if not t.startswith('tv:') or len(sids) < 3: continue
        order = sorted(sids, key=lambda s: eps[s]['ep'])
        prior = set()
        for s in order[1:]:
            prior |= nm_ep[order[order.index(s) - 1]]
            for m in nm_ep[s]:
                total_nm += 1
                if m in prior: seen_series += 1
                elif any(m in nm_title[t2] for t2 in titles if t2 != t): seen_else += 1
    R['names_in_later_episodes'] = {'n': total_nm, 'seen_in_earlier_eps_same_series': round(seen_series / total_nm, 4),
                                    'only_seen_in_other_titles': round(seen_else / total_nm, 4)}

    # ---- storage: one record per (key, distinct he) ----
    recs = []
    for k, v in occ.items():
        for he, c in collections.Counter(norm_he(x[2]) for x in v).items():
            recs.append({'k': k, 'h': he, 'n': c})
    raw = json.dumps(recs, ensure_ascii=False).encode()
    R['storage'] = {'records': len(recs), 'json_bytes': len(raw), 'gzip_bytes': len(gzip.compress(raw)),
                    'bytes_per_record_json': round(len(raw) / len(recs), 1), 'bytes_per_record_gzip': round(len(gzip.compress(raw)) / len(recs), 1),
                    'records_per_title': round(len(recs) / len(titles), 1), 'lines_per_episode': round(lines_total / len(eps), 1)}
    if o['samples']:
        rnd.shuffle(samples)
        with open(o['samples'], 'w', encoding='utf-8') as f:
            for s in samples: f.write('\t'.join(s) + '\n')
    out = json.dumps(R, ensure_ascii=False, indent=1)
    if o['json']: open(o['json'], 'w', encoding='utf-8').write(out)
    print(out)

if __name__ == '__main__':
    main()
