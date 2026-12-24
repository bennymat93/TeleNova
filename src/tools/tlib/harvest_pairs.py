#!/usr/bin/env python3
"""Seed / grow the shared translation library (web/tlib.js, worker/tlib.js) from HUMAN subtitles (24/12/2026, draft).

Two modes:
  pairs   a Hebrew subtitle + an English subtitle of the SAME release (SRT / VTT; e.g. what the PC server or Kodi
          downloaded): aligned by time (a constant shift and a 25 / 23.976 stretch are found first), strong 1:1 pairs only,
          -> a tlib pack (kind 'hu'). The title id is HASHED in the pack (FNV-1a, as in tmem.js / tlib.js).
          python3 -I harvest_pairs.py pairs <he.srt> <en.srt> --title tv:1399:1:1 [--out pack.json]
          python3 -I harvest_pairs.py dir <folder> [--out pack.json]   (pairs named <anything>.he.srt + <anything>.en.srt,
          an optional <anything>.title file holds the title id)
  opus    the measured "safe" seed from an aligned corpus folder (<id>.en / <id>.he line files): only lines seen in >= 2
          titles, >= 3 sightings, one Hebrew form >= 60 %, no gender / number split. RESEARCH ONLY - OpenSubtitles corpus
          text is not ours to ship in an app (owner's decision; see the write-up).
          python3 -I harvest_pairs.py opus <folder> [--out seed.json]
The key is the shared key of web/tlib.js core.key() - keep the two in step (src/qa/web/t_tlib_2412.js checks a list).
"""
import os, re, sys, json, gzip, unicodedata, collections

TAGS = re.compile(r'</?[a-z][^>]*>|\{\\[^}]*\}', re.I)
SOUND = re.compile(r'\[[^\]]*\]|\([^)]*\)|\u266a[^\u266a]*\u266a?')
NAME_ONLY = re.compile(r"^[-\s]*[A-Z][a-z]+(?:[ -][A-Z][a-z]+)?[?!.,\s]*$")
TOK = re.compile(r"[a-z0-9\u00c0-\u024f\u0400-\u04ff\u0590-\u05ff\u0600-\u06ff]+(?:'[a-z]+)?")

def key(raw):
    x = TAGS.sub(' ', str(raw or ''))
    x = SOUND.sub(' ', x)
    x = re.sub(r"[\u2018\u2019\u02bc`\u00b4]", "'", x)
    x = re.sub(r'[\u201c\u201d\u00ab\u00bb\u201e]', '"', x).replace('\u2026', '...')
    x = re.sub(r'[\u0591-\u05C7]', '', x)
    x = unicodedata.normalize('NFKC', x)
    x = ' '.join(x.split())
    m = re.search(r'''([?!.\u2026]+)["')\]\s]*$''', x)
    end = '' if not m else (' ?' if '?' in m.group(1) else (' !' if '!' in m.group(1) else ''))
    y = x.lower()
    y = re.sub(r'^\s*-+\s*', '', y)
    y = re.sub(r'\s-\s', ' ', y)
    toks = ['{d}' if re.fullmatch('[0-9]+', t) else t for t in TOK.findall(y)]
    return ' '.join(toks) + (end if toks else '')

def fnv36(s):
    h = 0x811c9dc5
    for ch in s:   # JS charCodeAt: UTF-16 code units
        for cu in (ch.encode('utf-16-le')[i:i + 2] for i in range(0, len(ch.encode('utf-16-le')), 2)):
            h ^= int.from_bytes(cu, 'little'); h = (h * 0x01000193) & 0xffffffff
    d = '0123456789abcdefghijklmnopqrstuvwxyz'; out = ''
    while True:
        out = d[h % 36] + out; h //= 36
        if not h: break
    return out

def he_ok(s, t):
    t = TAGS.sub(' ', t).strip(); s = TAGS.sub(' ', s).strip()
    if not t or len(t) > 400: return False
    he = len(re.findall(r'[\u05d0-\u05ea]', t)); lat = len(re.findall(r'[A-Za-z]', t))
    if he < 1 or lat > he: return False
    if len(s.split()) >= 3:
        r = len(t) / max(1, len(s))
        if r < 0.2 or r > 2.5: return False
    return True

def read_text(p):
    b = open(p, 'rb').read()
    for enc in ('utf-8-sig', 'cp1255', 'cp1252', 'latin-1'):
        try: return b.decode(enc)
        except UnicodeDecodeError: pass
    return b.decode('utf-8', 'replace')

TIME = re.compile(r'(\d+):(\d\d):(\d\d)[,.](\d{1,3})\s*-->\s*(\d+):(\d\d):(\d\d)[,.](\d{1,3})')
def parse_subs(p):
    txt = read_text(p).replace('\r\n', '\n').replace('\r', '\n')
    out = []
    for block in re.split(r'\n\s*\n', txt):
        lines = block.strip().split('\n')
        for i, l in enumerate(lines):
            m = TIME.search(l)
            if m:
                g = [int(x) for x in m.groups()]
                s = g[0] * 3600 + g[1] * 60 + g[2] + int(m.group(4).ljust(3, '0')) / 1000
                e = g[4] * 3600 + g[5] * 60 + g[6] + int(m.group(8).ljust(3, '0')) / 1000
                t = ' '.join(TAGS.sub('', x).strip() for x in lines[i + 1:] if x.strip())
                if t and e > s: out.append({'start': s, 'end': e, 'text': t})
                break
    return out

def est_shift(A, B):
    """(off, scale, share) of B against A by the line starts (the same method as web/tlib.js estShift)."""
    import bisect
    a = sorted(c['start'] for c in A); b = sorted(c['start'] for c in B)
    if len(a) < 10 or len(b) < 10: return 0.0, 1.0, 0.0
    def near(x):
        i = bisect.bisect_left(b, x); best = None
        for j in (i - 1, i):
            if 0 <= j < len(b) and (best is None or abs(b[j] - x) < abs(best - x)): best = b[j]
        return best
    sample = a[::max(1, len(a) // 80)]
    best = (0.0, 1.0, -1)
    for sc in (1, 25 / 23.976, 23.976 / 25, 24 / 23.976, 23.976 / 24):
        h = collections.Counter()
        for x0 in sample:
            x = x0 * sc
            for j in range(bisect.bisect_left(b, x - 60), len(b)):
                if b[j] > x + 60: break
                h[round((b[j] - x) * 5)] += 1
        for k, c in h.items():
            c3 = c + h.get(k - 1, 0) + h.get(k + 1, 0)
            if c3 > best[2]: best = (k / 5, sc, c3)
    off, scale = best[0], best[1]
    d = sorted(near(x * scale + off) - x * scale for x in a if abs(near(x * scale + off) - (x * scale + off)) <= 0.4)
    if d: off = d[len(d) // 2]
    hits = sum(1 for x in a if abs(near(x * scale + off) - (x * scale + off)) <= 0.3)
    return off, scale, hits / len(a)

def align(he, en):
    """strong 1:1 pairs: one Hebrew cue and one English cue that overlap each other by >= 60 % of both."""
    off, scale, share = est_shift(en, he)
    if share < 0.3: return [], share
    H = [{'s': (c['start'] - off) / scale, 'e': (c['end'] - off) / scale, 't': c['text']} for c in he]
    pairs = []
    for c in en:
        s, e = c['start'], c['end']
        ov = [h for h in H if min(e, h['e']) - max(s, h['s']) > 0]
        if len(ov) != 1: continue
        h = ov[0]; o = min(e, h['e']) - max(s, h['s'])
        if o < 0.6 * (e - s) or o < 0.6 * (h['e'] - h['s']): continue
        if sum(1 for x in en if min(x['end'], h['e']) - max(x['start'], h['s']) > 0) != 1: continue
        pairs.append((c['text'], h['t']))
    return pairs, share

def pack_of(items, title=''):
    ts = [fnv36(title)] if title else []
    ent = collections.OrderedDict()
    for s, t in items:
        if not he_ok(s, t): continue
        k = key(s)
        if not k: continue
        t = ' '.join(t.split())
        e = ent.setdefault(k, {'k': k, 's': s.strip()[:400], 'v': []})
        v = next((v for v in e['v'] if v['t'] == t), None)
        if v: v['n'] += 1
        else: e['v'].append({'t': t, 'src': 'hu', 'lv': 2, 'n': 1, 'ts': list(ts)})
    return {'v': 1, 'kind': 'tlib-pack', 'pair': 'en>he', 'made': '', 'entries': list(ent.values()), 'sheets': {}}

def opus_seed(folder):
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from corpus_reuse import load, norm_he, he_diff_class
    from pivot_signal import he_gold_builder
    eps = load(folder)
    gold, _ = he_gold_builder(eps)
    occ = collections.defaultdict(list)
    for sid, e in eps.items():
        for en, he in zip(e['en'], e['he']):
            k = key(en)
            if k: occ[k].append((e['title'], he.strip(), en.strip()))
    ent = []
    for k, xs in occ.items():
        titles = {x[0] for x in xs}
        if len(xs) < 3 or len(titles) < 2: continue
        vc = collections.Counter(norm_he(x[1]) for x in xs)          # vote on the normalised Hebrew (punctuation apart)
        nb, bn = vc.most_common(1)[0]
        if not nb or bn / len(xs) < 0.6: continue
        if any(he_diff_class(nb, v) in ('gender', 'number', 'gender+number') for v in vc if v != nb): continue
        raws = collections.Counter(' '.join(x[1].split()) for x in xs if norm_he(x[1]) == nb)
        best = raws.most_common(1)[0][0].lstrip('-‫‏ ').strip()
        if not he_ok(xs[0][2], best): continue
        tsb = sorted({fnv36(x[0]) for x in xs if norm_he(x[1]) == nb})[:8]
        if len(tsb) < 2: continue                                     # the chosen form itself seen in >= 2 titles
        if NAME_ONLY.match(TAGS.sub('', xs[0][2]).strip()): continue  # "Sofia?" belongs to a series sheet, not here
        v = {'t': best, 'src': 'hu', 'lv': 2, 'n': bn, 'ts': tsb}
        g = gold(best)                                                # the Hebrew itself says who speaks to whom
        if g.get('spk'): v['sg'] = g['spk']
        if g.get('adr'): v['ag'] = g['adr']
        elif g.get('num') == 'pl': v['ag'] = 'p'
        ent.append({'k': k, 's': xs[0][2][:400], 'v': [v]})
    return {'v': 1, 'kind': 'tlib-pack', 'pair': 'en>he', 'made': '', 'entries': ent, 'sheets': {}}

def main():
    a = sys.argv[1:]
    out = a[a.index('--out') + 1] if '--out' in a else None
    title = a[a.index('--title') + 1] if '--title' in a else ''
    if not a: print(__doc__); return
    if a[0] == 'pairs':
        he, en = parse_subs(a[1]), parse_subs(a[2])
        pairs, share = align(he, en)
        pk = pack_of(pairs, title)
        info = {'he_cues': len(he), 'en_cues': len(en), 'time_match': round(share, 3), 'pairs': len(pairs), 'entries': len(pk['entries'])}
    elif a[0] == 'dir':
        allp = []; info = {'files': 0, 'pairs': 0}
        for f in sorted(os.listdir(a[1])):
            if not re.search(r'\.he\.(srt|vtt)$', f): continue
            base = re.sub(r'\.he\.(srt|vtt)$', '', f)
            enf = next((os.path.join(a[1], base + '.en.' + x) for x in ('srt', 'vtt') if os.path.exists(os.path.join(a[1], base + '.en.' + x))), None)
            if not enf: continue
            tf = os.path.join(a[1], base + '.title')
            ti = open(tf, encoding='utf-8').read().strip() if os.path.exists(tf) else ''
            pairs, share = align(parse_subs(os.path.join(a[1], f)), parse_subs(enf))
            allp.append(pack_of(pairs, ti)); info['files'] += 1; info['pairs'] += len(pairs)
        pk = {'v': 1, 'kind': 'tlib-pack', 'pair': 'en>he', 'made': '', 'entries': [e for p in allp for e in p['entries']], 'sheets': {}}
        info['entries'] = len(pk['entries'])
    elif a[0] == 'opus':
        pk = opus_seed(a[1])
        raw = json.dumps(pk, ensure_ascii=False).encode()
        info = {'entries': len(pk['entries']), 'json_kb': len(raw) // 1024, 'gzip_kb': len(gzip.compress(raw)) // 1024,
                'neutral_entries': sum(1 for e in pk['entries'] if not re.search(r"\b(i|i'm|me|my|you|you're|your)\b", e['k'])),
                'tagged_entries': sum(1 for e in pk['entries'] if e['v'][0].get('sg') or e['v'][0].get('ag'))}
    elif a[0] == 'keys':          # the parity list for the JS test
        for s in a[1:]: print(json.dumps([s, key(s)], ensure_ascii=False))
        return
    else:
        print(__doc__); return
    if out: open(out, 'w', encoding='utf-8').write(json.dumps(pk, ensure_ascii=False))
    print(json.dumps(info))

if __name__ == '__main__':
    main()
