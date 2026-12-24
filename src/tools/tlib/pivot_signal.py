#!/usr/bin/env python3
"""Does a gendered pivot subtitle carry the Hebrew gender / number that English leaves open? (24/12/2026, research.)

No NLP library: per-language subject patterns + corpus-learned masculine/feminine pairs (the same trick for Hebrew gold).
Gold = the HUMAN Hebrew line of the same aligned sentence (OPUS OpenSubtitles multi-parallel devtest, line i of every
<id>.<lang> file is the same sentence):
  spk  speaker gender      'אני X' with X a learned m/f pair (יודע/יודעת, בטוח/בטוחה)
  adr  addressee gender    'אתה X' (m) / 'את X' with X a learned feminine form (f)
  num  addressee number    'אתה|את' + paired word -> sg ; 'אתם|אתן' -> pl
usage: python3 -I pivot_signal.py <folder> [--json out.json]
"""
import os, re, sys, json, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from corpus_reuse import he_toks, norm_en, load

LANGS = ['fr', 'es', 'it', 'pt_BR', 'ru', 'ar', 'de']
W = r"[\w\u0600-\u06ff'’-]+"
# subject cues: after the match, the next 1-3 words are checked against the learned pairs
P1 = {'fr': r"\b(?:je (?:suis|me suis|serai|serais|étais|me sens|reste)|j'(?:étais|suis)|j'suis|chuis)\b",
      'es': r"\b(?:estoy|soy|estaba|estaré|seré|me siento|me quedé|me he quedado|me he)\b",
      'it': r"\b(?:sono|ero|sarò|sarei|mi sento|mi sono)\b",
      'pt_BR': r"\b(?:estou|sou|tô|estava|fiquei|ficarei|me sinto|eu era)\b",
      'ru': r"(?<![\w])я(?![\w])",
      'ar': r"(?<![\w\u0600-\u06ff])(?:أنا|انا|لست)(?![\w\u0600-\u06ff])",
      'de': r"\bich (?:bin|war|werde)\b"}
P2 = {'fr': r"\b(?:tu (?:es|étais|seras|serais|t'es|te sens|as l'air)|t'es|es-tu|étais-tu)\b",
      'es': r"\b(?:estás|eres|estabas|eras|te ves|te sientes|estarás|serás)\b",
      'it': r"\b(?:sei|eri|sarai|saresti|ti senti|ti sei)\b",
      'pt_BR': r"\b(?:(?:você|cê|vc) (?:está|é|tá|estava|era|ficou|parece|fica)|tu (?:és|estás|tás))\b",
      'ru': r"(?<![\w])ты(?![\w])",
      'ar': r"(?<![\w\u0600-\u06ff])(?:أنت|انت|أنتِ|أنتَ|لستِ|لستَ|لست)(?![\w\u0600-\u06ff])",
      'de': r"\bdu (?:bist|warst|wirst)\b"}
SKIP = {'fr': {'ne', "n'", 'pas', 'si', 'très', 'vraiment', 'tellement', 'bien', 'plus', 'déjà', 'toujours', 'jamais', 'trop', 'un', 'peu', 'assez', 'super', 'tout', 'toute', 'aussi', 'encore', 'juste', 'complètement', 'presque', 'sûrement'},
        'es': {'no', 'muy', 'tan', 'ya', 'un', 'poco', 'bastante', 'demasiado', 'todavía', 'aún', 'también', 'siempre', 'realmente', 'así', 'más', 'tú', 'yo', 'usted'},
        'it': {'non', 'molto', 'così', 'già', 'un', 'po', "po'", 'troppo', 'ancora', 'sempre', 'davvero', 'proprio', 'tanto', 'anche', 'più', 'tu', 'io'},
        'pt_BR': {'não', 'muito', 'tão', 'já', 'meio', 'bem', 'mais', 'ainda', 'sempre', 'realmente', 'também', 'super', 'bastante', 'um', 'pouco'},
        'ru': {'не', 'же', 'так', 'очень', 'уже', 'бы', 'тоже', 'ведь', 'совсем', 'и', 'всё', 'все', 'просто', 'только', 'был', 'была', 'ещё', 'еще', 'вообще', 'сейчас', 'правда', 'всегда', 'никогда', 'то'},
        'ar': {'لا', 'لم', 'لن', 'جدا', 'جداً', 'حقا', 'حقاً', 'فقط', 'هنا', 'الآن', 'لست'},
        'de': {'nicht', 'so', 'sehr', 'ganz', 'echt', 'wirklich', 'auch', 'schon', 'noch', 'total', 'zu', 'ein', 'bisschen', 'gar', 'kein', 'keine', 'eine'}}

def fem_forms(lg, x):
    if lg == 'fr': return [x + 'e', x[:-1] + 'se' if x.endswith('x') else None, x[:-1] + 've' if x.endswith('f') else None]
    if lg in ('es', 'it', 'pt_BR'): return [x[:-1] + 'a'] if x.endswith('o') else []
    if lg == 'ru':
        f = [x + 'а']
        if x.endswith('лся'): f.append(x[:-3] + 'лась')
        if x.endswith(('ый', 'ой', 'ий')): f.append(x[:-2] + 'ая')
        return f
    if lg == 'ar': return [x + 'ة', x + 'ه']
    if lg == 'de': return [x + 'in']
    return []

SG = {'fr': r"\b(?:tu|te|toi|ton|ta|tes|t')\b", 'es': r"\b(?:tú|te|ti|contigo|usted|estás|eres|tienes|puedes|quieres|sabes|vas|haces)\b",
      'it': r"\b(?:tu|ti|te|tuo|tua|tuoi|tue|sei|hai|puoi|vuoi|devi|sai)\b", 'pt_BR': r"\b(?:você|cê|vc|te|teu|tua|contigo|tu)\b",
      'ru': r"(?<![\w])(?:ты|тебя|тебе|тобой|твой|твоя|твоё|твое|твои|твоих)(?![\w])", 'de': r"\b(?:du|dich|dir|dein\w*)\b",
      'ar': r"(?<![\w\u0600-\u06ff])(?:أنتَ|أنتِ|أنت|انت)(?![\w\u0600-\u06ff])"}
PL = {'fr': r"(?!x)x", 'es': r"\b(?:ustedes|vosotros|vosotras|os|estáis|sois|tenéis|podéis|queréis|sabéis|vais)\b",
      'it': r"\b(?:voi|vostro|vostra|vostri|vostre|siete|avete|potete|volete|dovete|sapete)\b", 'pt_BR': r"\bvocês\b",
      'ru': r"(?!x)x", 'de': r"\b(?:euch|euer|eure\w*|ihr (?:seid|habt|müsst|könnt|wollt|wisst|geht|kommt)|(?:seid|habt|könnt|wollt|wisst|müsst) ihr)\b",
      'ar': r"(?<![\w\u0600-\u06ff])(?:أنتم|أنتن|انتم|جميعكم|كلكم)(?![\w\u0600-\u06ff])"}
AMB = {'fr': r"\bvous\b", 'ru': r"(?<![\w])(?:вы|вас|вам|вами|ваш\w*)(?![\w])", 'de': r"\bSie\b", 'it': r"\bLei\b", 'es': r"\bles\b", 'pt_BR': r"(?!x)x", 'ar': r"(?!x)x"}
EN_PL = re.compile(r"\b(you guys|you all|y'all|you two|you both|both of you|all of you|you three|you people|you lot|everyone|everybody)\b", re.I)
EN_G = re.compile(r"\b(sir|ma'am|madam|mister|miss|missy|lady|girl|boy|son|man|dude|bro|buddy|sweetheart|honey)\b", re.I)

def toks(lg, s):
    s = s.lower() if lg != 'de' else s
    return re.findall(W, s.replace('’', "'"))

def after_subject(lg, s, pat):
    out = []
    low = s.replace('’', "'") if lg == 'de' else s.lower().replace('’', "'")
    for m in re.finditer(pat, low):
        nxt = re.findall(W, low[m.end():])[:4]
        out.append([w for w in nxt if w not in SKIP[lg]][:2])
    return out

def learn_pairs(texts, lg):
    c = collections.Counter()
    for s in texts:
        for pat in (P1[lg], P2[lg]):
            for ws in after_subject(lg, s, pat):
                for w in ws[:1]: c[w] += 1
    pairs = {}
    for x, n in c.items():
        if n < 3: continue
        for f in fem_forms(lg, x):
            if f and c.get(f, 0) >= 3 and f != x:
                pairs[x] = 'm'; pairs[f] = 'f'
    return pairs

def he_gold_builder(eps):
    after = collections.Counter()
    for e in eps.values():
        for he in e['he']:
            t = he_toks(he)
            for i in range(len(t) - 1):
                if t[i] == 'אני': after[t[i + 1]] += 1
    PAIR = {}
    for x, n in after.items():
        if n < 5 or x.endswith('ה'): continue
        for f in (x + 'ת', x + 'ה'):
            if after.get(f, 0) >= 5: PAIR[x] = 'm'; PAIR[f] = 'f'
    def gold(he):
        t = he_toks(he); g = {}
        for i in range(len(t) - 1):
            a, b = t[i], t[i + 1]
            if a == 'אני' and b in PAIR: g.setdefault('spk', set()).add(PAIR[b])
            if a == 'אתה' and PAIR.get(b) == 'm': g.setdefault('adr', set()).add('m')
            if a == 'את' and PAIR.get(b) == 'f': g.setdefault('adr', set()).add('f')
            if a in ('אתה', 'את') and b in PAIR: g.setdefault('num', set()).add('sg')
            if a in ('אתמ', 'אתנ'): g.setdefault('num', set()).add('pl')
        return {k: next(iter(v)) for k, v in g.items() if len(v) == 1}
    return gold, len(PAIR) // 2

def signals(lg, s, pairs):
    sig = {}
    for key, pat in (('spk', P1[lg]), ('adr', P2[lg])):
        vals = set()
        for ws in after_subject(lg, s, pat):
            for w in ws:
                if w in pairs: vals.add(pairs[w]); break
        if len(vals) == 1: sig[key] = vals.pop()
    low = s if lg == 'de' else s.lower()
    if lg == 'ar':
        if re.search(r"(?<![\w\u0600-\u06ff])[وف]?ت[\u0600-\u06ff]{2,}ين(?![\w\u0600-\u06ff])", s) or 'أنتِ' in s: sig.setdefault('adr', 'f')
    if re.search(PL[lg], low): sig['num'] = 'pl'
    elif re.search(SG[lg], low): sig['num'] = 'sg'
    elif re.search(AMB[lg], s if lg in ('de', 'it') else low): sig['num_amb'] = 1
    return sig

def main():
    d = sys.argv[1]
    js = sys.argv[sys.argv.index('--json') + 1] if '--json' in sys.argv else None
    eps = load(d)
    gold, npairs = he_gold_builder(eps)
    rows = []
    for sid, e in sorted(eps.items()):
        for i, (en, he) in enumerate(zip(e['en'], e['he'])):
            g = gold(he)
            if g: rows.append((sid, i, en, he, g))
    R = {'he_pairs_learned': npairs, 'gold_lines': len(rows), 'of_lines': sum(len(e['en']) for e in eps.values()),
         'gold_counts': dict(collections.Counter(f'{k}:{v}' for r in rows for k, v in r[4].items()))}
    # English baseline: speaker/addressee gender is never grammatical in English; count the weak lexical cues only
    gl = [r for r in rows if 'adr' in r[4]]
    R['en_adr_lexical_cue'] = round(sum(1 for r in gl if EN_G.search(r[2])) / max(1, len(gl)), 4)
    pl = [r for r in rows if r[4].get('num') == 'pl']; sg = [r for r in rows if r[4].get('num') == 'sg']
    R['en_plural_cue_when_he_pl'] = round(sum(1 for r in pl if EN_PL.search(r[2])) / max(1, len(pl)), 4)
    R['en_plural_cue_when_he_sg_false'] = round(sum(1 for r in sg if EN_PL.search(r[2])) / max(1, len(sg)), 4)
    texts = collections.defaultdict(dict)
    for lg in LANGS:
        for sid in eps:
            p = os.path.join(d, f'{sid}.{lg}')
            if os.path.exists(p): texts[lg][sid] = open(p, encoding='utf-8').read().split('\n')
    R['episodes_with_pivot'] = {lg: len(texts[lg]) for lg in LANGS}
    R['episodes'] = len(eps)
    best = collections.defaultdict(dict)   # (sid,i) -> lg -> sig
    out = {}
    for lg in LANGS:
        pairs = learn_pairs((l for v in texts[lg].values() for l in v), lg)
        st = collections.Counter(); comp = collections.Counter()
        for sid, i, en, he, g in rows:
            L = texts[lg].get(sid)
            if not L or i >= len(L): continue
            pv = L[i]; st['lines'] += 1
            comp['n'] += 1; comp['len'] += len(pv.strip()) / max(1, len(en.strip()))
            if len(pv.strip()) < 0.5 * len(en.strip()): comp['half'] += 1
            ed = set(re.findall(r'\d+', en))
            if ed: comp['dig'] += 1
            if ed and not ed <= set(re.findall(r'\d+', pv)): comp['lost'] += 1
            if not pv.strip(): comp['empty'] += 1
            sig = signals(lg, pv, pairs)
            best[(sid, i)][lg] = sig
            for k in ('spk', 'adr', 'num'):
                if k not in g: continue
                st[k] += 1; st[f'{k}_{g[k]}'] += 1
                if k == 'num' and sig.get('num_amb'): st['num_amb'] += 1; st[f'num_amb_{g[k]}'] += 1
                if k in sig:
                    st[k + '_sig'] += 1; st[f'{k}_{g[k]}_sig'] += 1
                    if sig[k] == g[k]: st[k + '_ok'] += 1; st[f'{k}_{g[k]}_ok'] += 1
        res = {'pairs_learned': len(pairs) // 2, 'gold_lines_with_pivot': st['lines']}
        for k in ('spk', 'adr', 'num'):
            if not st[k]: continue
            r = {'gold': st[k], 'signal': round(st[k + '_sig'] / st[k], 3), 'agree_when_signal': round(st[k + '_ok'] / max(1, st[k + '_sig']), 3),
                 'resolved': round(st[k + '_ok'] / st[k], 3)}
            for v in ('m', 'f', 'sg', 'pl'):
                if st[f'{k}_{v}']: r[f'resolved_{v}'] = round(st[f'{k}_{v}_ok'] / st[f'{k}_{v}'], 3)
            if k == 'num': r['ambiguous_formal_you'] = round(st['num_amb'] / st[k], 3)
            res[k] = r
        res['compounding'] = {'len_vs_en': round(comp['len'] / max(1, comp['n']), 3), 'below_half_of_en': round(comp['half'] / max(1, comp['n']), 4),
                              'lost_numbers': round(comp['lost'] / max(1, comp['dig']), 4), 'empty': round(comp['empty'] / max(1, comp['n']), 4)}
        out[lg] = res
        print(lg, json.dumps(res, ensure_ascii=False), flush=True)
    R['pivots'] = out
    # combination: any available pivot among fr/es/it/pt_BR/ru/ar, majority vote; vs Russian alone; on the episodes that have ALL of them
    comb = collections.Counter()
    for sid, i, en, he, g in rows:
        piv = best.get((sid, i), {})
        for k in ('spk', 'adr', 'num'):
            if k not in g: continue
            vs = collections.Counter(s[k] for lg, s in piv.items() if k in s and lg != 'de')
            comb[k] += 1
            if vs:
                v, n = vs.most_common(1)[0]
                if n * 2 > sum(vs.values()):
                    comb[k + '_sig'] += 1
                    if v == g[k]: comb[k + '_ok'] += 1
    R['any_pivot_majority'] = {k: {'signal': round(comb[k + '_sig'] / comb[k], 3), 'agree': round(comb[k + '_ok'] / max(1, comb[k + '_sig']), 3),
                                   'resolved': round(comb[k + '_ok'] / comb[k], 3)} for k in ('spk', 'adr', 'num') if comb[k]}
    print(json.dumps(R, ensure_ascii=False, indent=1))
    if js: open(js, 'w', encoding='utf-8').write(json.dumps(R, ensure_ascii=False, indent=1))

if __name__ == '__main__':
    main()
