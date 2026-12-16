# -*- coding: utf-8 -*-
"""TeleNova 11.2: search IQ - the Kodi twin of web/searchiq.js (heuristic part).

understand(q) -> dict (show, year, season, episode, wants_junk); classify(row, qi, video, runtime) -> (junk, full);
refine(rows, qi, video) -> rows (junk dropped, full content first). Rows are Kodi list dicts ('label', 'plot').
Python 3.8, no Kodi imports (tested by src/qa/t_searchiq.py)."""
import re
import unicodedata

_N = r'(\d{1,3})'
_SE = [re.compile(r'(?:^|[^\w])s' + _N + r'[\s._-]*e' + _N + r'(?!\d)', re.I | re.U),
       re.compile(r'(?:^|\s)' + _N + r'x' + _N + r'(?!\d)', re.I),
       re.compile(r'season\s*' + _N + r'[\s,]*(?:episode|ep\.?)\s*' + _N, re.I),
       re.compile(u'עונה\\s*' + _N + u'[\\s,]*פרק\\s*' + _N),
       re.compile(_N + u'\\s*сезон[\\s,]*' + _N + u'\\s*сери', re.I | re.U)]
JUNK = [
    ('trailer', re.compile(u'\\b(?:official\\s+)?(?:trailer|teaser|promo|tv spot|first look|sneak peek)s?\\b|טריילר|טיזר|פרומו|трейлер|тизер|промо', re.I | re.U)),
    ('reaction', re.compile(u'\\breact(?:s|ion|ing)?\\b|ריאקשן|תגובה ל|реакци', re.I | re.U)),
    ('review', re.compile(u'\\breview(?:s|ed)?\\b|\\bexplained\\b|\\bbreakdown\\b|\\banalysis\\b|\\brecap\\b|ביקורת|סיכום|הסבר|обзор|рецензи|разбор|пересказ|объяснени', re.I | re.U)),
    ('news', re.compile(u'\\bnews\\b|\\binterview\\b|\\bpress (?:conference|junket)\\b|\\bbehind the scenes\\b|\\bmaking of\\b|\\bred carpet\\b|\\bbox office\\b|חדשות|ראיון|מאחורי הקלעים|новост|интервью|за кадром', re.I | re.U)),
    ('compilation', re.compile(u'\\btop\\s*\\d+\\b|\\bbest (?:moments|scenes)\\b|\\bfunniest\\b|\\bcompilation\\b|\\bmoments\\b|\\bfan ?(?:made|edit)\\b|\\bmashup\\b|\\btribute\\b|\\bamv\\b|#shorts|\\bhighlights?\\b|רגעים|הקטעים|לקט|מיטב|подборк|нарезк|лучшие момент', re.I | re.U)),
    ('clip', re.compile(u'\\bclip\\b|\\bscene\\b|\\bfeaturette\\b|\\bbloopers?\\b|\\bdeleted scenes?\\b|\\bsoundtrack\\b|\\bost\\b|\\bmusic video\\b|סצנה|קטע מ|קליפ|сцена|отрывок|клип|саундтрек', re.I | re.U)),
]
FULL = re.compile(u'\\bfull (?:movie|film|episode|series|season)\\b|\\bentire (?:movie|film)\\b|\\bcomplete series\\b|סרט מלא|פרק מלא|עונה מלאה|במלואו|фильм целиком|полный фильм|весь фильм|полностью|все серии|\\bs\\d{1,2}\\s*e\\d{1,3}\\b|\\b\\d{1,2}x\\d{1,3}\\b|פרק\\s*\\d|серия\\s*\\d|\\d\\s*серия|episode\\s*\\d', re.I | re.U)
JUNK_CHANNEL = re.compile(u'\\b(?:news|trailers?|movieclips|clips|reacts?|reaction|review|kinocheck|joblo|ign|screen ?rant|rotten tomatoes|fandango|cinemasins|looper|collider|filmselect|vanity fair|entertainment tonight|access hollywood)\\b|חדשות|ynet|mako|n12|kan news|новости|кинопоиск трейлер', re.I | re.U)
_DUR = re.compile(r'(?:^|[\s\u00b7|])(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?![\d:])')
_TAG = re.compile(r'\[/?[A-Z]+[^\]]*\]')


def _norm(s):
    s = unicodedata.normalize('NFKD', _TAG.sub('', s or ''))
    return u''.join(c for c in s if not unicodedata.combining(c)).lower().replace(u'ё', u'е')


def words(s):
    return re.findall(r'\w+', _norm(s), re.U)


_STOP = re.compile(u'^(?:the|a|an|of|from|(?:19|20)\\d{2}|ה|של)$')
_NOISE = re.compile(u'^(?:(?:19|20)\\d{2}|\\d{3,4}p|4k|uhd|hd|fhd|hdr|web|webrip|webdl|dl|bluray|brrip|dvdrip|hdrip|x26[45]|h26[45]|hevc|full|movie|film|the|a|an|subs?|subtitles?|eng|english|heb|hebrew|rus|russian|dub|dubbed|мультфильм|фильм|сериал|полный|субтитры|דוב|סרט|מלא|מתורגם|כתוביות)$')


def wants_of(q, names):
    """junk kinds the query asks for; a junk word that IS the title ("Clip", "The Trailer", a known name) does not count"""
    allw = u' ' + u' '.join(words(q)) + u' '
    w = allw
    for n in names or []:
        ph = u' ' + u' '.join(words(n)) + u' '
        if ph.strip():
            w = w.replace(ph, u' ')
    out = set()
    for k, rx in JUNK:
        if rx.search(w):
            rest = [x for x in rx.sub(u' ', allw).split() if not _STOP.match(x)]
            if rest:
                out.add(k)
    return out


def names_of(qi, names=None):
    out = []
    for n in [qi.get('show'), qi.get('original')] + list(qi.get('alt') or []) + list(names or []):
        w = u' '.join(words(n))
        if w and w not in out:
            out.append(w)
    return sorted(out, key=len, reverse=True)


def title_vs_names(title, names):
    """-> (clean, exact, hit): the title with the searched names cut out; exact = only year / quality noise left"""
    j = u' ' + u' '.join(words(title)) + u' '
    hit = False
    for n in names:
        ph = u' ' + n + u' '
        if n and ph in j:
            j = j.replace(ph, u' ')
            hit = True
    rest = [x for x in j.split() if not _NOISE.match(x)]
    return (u' '.join(rest), not rest, True) if hit else (title, False, False)


def understand(q):
    q = (q or '').strip()
    show, season, episode, year = q, None, None, None
    for rx in _SE:
        m = rx.search(show)
        if m:
            season, episode = int(m.group(1)), int(m.group(2))
            show = show.replace(m.group(0), ' ')
            break
    y = re.search(r'(?:^|[\s(\[])((?:19|20)\d{2})(?:[\s)\]]|$)', show)
    if y and show.replace(y.group(0), ' ').strip():
        year = int(y.group(1))
        show = show.replace(y.group(0), ' ')
    show = re.sub(r'[\s,._:-]+', ' ', show).strip()
    wants = wants_of(q, [])
    return {'q': q, 'show': show, 'year': year, 'season': season, 'episode': episode, 'wants_junk': wants,
            'type': 'tv' if season is not None else ''}


def secs_of(row):
    for k in ('secs', 'duration'):
        try:
            if float(row.get(k) or 0) > 0:
                return int(float(row.get(k)))
        except (TypeError, ValueError):
            pass
    m = _DUR.search(row.get('plot') or row.get('sub') or '')
    return int(m.group(1) or 0) * 3600 + int(m.group(2)) * 60 + int(m.group(3)) if m else 0


def classify(row, qi, video=True, runtime=0, names=None):
    """title-aware: the searched names are cut out before the junk words are looked for; a junk word hides a row only
    with a second signal (too short for the film / episode, or unknown length); a row that IS the title stays"""
    t = _TAG.sub('', (row.get('label') or row.get('title') or ''))
    full = bool(FULL.search(t))
    junk = ''
    if video:
        clean, exact, hit = title_vs_names(t, names_of(qi, names))
        if exact:
            return '', full
        tj = clean if hit else t
        s = secs_of(row)
        tvq = qi['season'] is not None or qi.get('episode') is not None or qi['type'] == 'tv'
        mn = runtime * 0.6 if runtime else (15 * 60 if tvq else 12 * 60)
        wmin = runtime * 0.6 if runtime else (20 * 60 if tvq else 40 * 60)
        word = ''
        for k, rx in JUNK:
            if k not in qi['wants_junk'] and rx.search(tj):
                word = k
                break
        if full and word in ('clip', 'compilation'):
            word = ''
        ch = row.get('channel') or (row.get('plot') or row.get('sub') or '').split(u'\u00b7')[0] if u'\u00b7' in (row.get('plot') or row.get('sub') or '') else row.get('channel') or ''
        chan = bool(ch and JUNK_CHANNEL.search(ch))
        if word and (not s or s < wmin or chan):
            junk = word
        if not junk and chan and not full and not qi['wants_junk'] and (not s or s < mn):
            junk = 'news'
        if not junk and s and s < mn and not qi['wants_junk']:
            junk = 'short'
    return junk, full


def rel(row, qi):
    qw = words(qi['show'])
    tw = words(row.get('label') or row.get('title') or '')
    if not qw:
        return 0.0
    tj = ' ' + ' '.join(tw) + ' '
    best = 0 if (' ' + ' '.join(qw) + ' ') in tj else 1 if all(x in tw for x in qw) else 2 if sum(x in tw for x in qw) * 2 >= len(qw) else 3
    adj = 0.0
    if qi['year']:
        ys = re.findall(r'(?:19|20)\d{2}', tj)
        if ys:
            adj += -0.3 if str(qi['year']) in ys else 0.6
    return best + adj


def refine(rows, qi, video=True, runtime=0, names=None):
    """-> (rows, hidden_count): junk out (all-junk keeps the short ones), full content and best matches first"""
    sc = []
    for i, r in enumerate(rows or []):
        junk, full = classify(r, qi, video, runtime, names)
        sc.append((rel(r, qi) - (0.5 if full else 0), i, r, junk))
    keep = [x for x in sc if not x[3]]
    if not keep:
        keep = [x for x in sc if x[3] in ('short', 'clip')]
    if video and any(x[0] < 2.5 for x in keep):
        keep = [x for x in keep if x[0] < 3.5]
    keep.sort(key=lambda x: (x[0], x[1]))
    return [x[2] for x in keep], len(sc) - len(keep)
