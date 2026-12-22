# -*- coding: utf-8 -*-
"""V10 K1: the pure part of the BN windows (no Kodi import, so the unit tests run on any PC).

Right-to-left text, the order of a rail, the choice of window XML file, the link ladder (rank, columns, filter chips),
the next episode, and the "peek" line of a card. The Kodi side is bnwin_base / bnwin_home / bnwin_title /
bnwin_ladder; the route table is bnwin_routes."""
import re

RLM = u'‏'                 # K0 E: a line that starts with a Latin letter or a digit is laid out LTR without it
FSI, PDI = u'⁨', u'⁩'
_LATIN_FIRST = re.compile(u'^[\\s\\(\\[\\-]*[A-Za-z0-9À-ɏЀ-ӿ]')


def rlm(text, rtl=True):
    """K0 rule for K1: every label whose text can start with a Latin letter or a digit gets U+200F in front
    (right-to-left interface only; a Hebrew-first line is already right)"""
    text = text or u''
    if not rtl or not text or text.startswith(RLM) or not _LATIN_FIRST.match(text):
        return text
    return RLM + text


def isolate(part):
    """a file name / code inside a Hebrew sentence: U+2068 .. U+2069 (K0 E 243, 247)"""
    return u'%s%s%s' % (FSI, part, PDI) if part else u''


def rail_order(items, rtl):
    """K0 E: Kodi never mirrors a horizontal list. Right-to-left: the items are fed reversed and the focus starts
    on the last slot (the right end), so item 1 sits at the right and the rail grows to the left.
    -> (items in feed order, index to select first)"""
    items = list(items)
    if not rtl or not items:
        return items, 0
    return items[::-1], len(items) - 1


def logical_index(pos, n, rtl):
    """the position Kodi reports (getSelectedPosition) -> the index in the original item order"""
    if pos < 0 or n <= 0:
        return -1
    return (n - 1 - pos) if rtl else pos


def feed_index(idx, n, rtl):
    """the index in the original item order -> the position to select in the list Kodi holds"""
    if idx < 0 or n <= 0:
        return 0
    idx = min(idx, n - 1)
    return (n - 1 - idx) if rtl else idx


# 18/12 the BN shells (owner: "a shell like the web's by default, and 5 more unique BN Stream shells in different
# styles and layouts"). nova = the web-like look of before (its file names have no shell part); each other shell has
# its own palette and its own home layout (bnwin_build SHELLS). setting 'bn_shell' = the index in this tuple.
SHELLS = ('nova', 'cinema', 'side', 'glass', 'bigtv', 'tiles')
SHELL_NAMES = {'nova': (u'נובה (כמו באתר)', u'Nova (like the web)', u'Нова (как на сайте)'),
               'cinema': (u'קולנוע', u'Cinema', u'Кинозал'),
               'side': (u'תפריט צד', u'Side menu', u'Боковое меню'),
               'glass': (u'זכוכית', u'Glass', u'Стекло'),
               'bigtv': (u'מסך גדול', u'Big screen', u'Большой экран'),
               'tiles': (u'אריחים', u'Tiles', u'Плитки')}
SHELL_NOTES = {'nova': (u'תפריט למעלה, כרטיס המשך צפייה ושורות פוסטרים', u'Top menu, a resume card and poster rows',
                        u'Меню сверху, карточка «продолжить» и ряды постеров'),
               'cinema': (u'תמונת רקע גדולה של מה שבמיקוד, תקציר ושורה אחת בכל פעם',
                          u'A large backdrop of the title in focus, its plot and one row at a time',
                          u'Большой фон выбранного, описание и один ряд за раз'),
               'side': (u'תפריט אנכי בצד ותוכן לידו', u'A vertical menu at the side, content beside it',
                        u'Вертикальное меню сбоку, содержимое рядом'),
               'glass': (u'לוחות שקופים מעל תמונת הרקע', u'See-through panels over the backdrop',
                         u'Прозрачные панели поверх фона'),
               'bigtv': (u'כרטיסים רחבים וטקסט גדול לצפייה מרחוק', u'Wide cards and big text for viewing from afar',
                         u'Широкие карточки и крупный текст для просмотра издалека'),
               'tiles': (u'אריחים שטוחים וצפופים, הרבה תוכן במסך אחד', u'Flat, dense tiles: more on one screen',
                         u'Плоские плотные плитки: больше на одном экране')}
# how the home menu sits: 'top' (a horizontal row above the content) or 'side' (a vertical column at the inline start)
SHELL_MENU = {'side': 'side'}
# shells whose resume rows (list 210) run across, not down: right-to-left they are fed reversed like a rail
SHELL_ROWS_ACROSS = ('cinema', 'glass')


def shell_id(value):
    """the setting value (an index, a shell id, or nothing) -> a known shell id (nova when unknown)"""
    v = (value or '').strip() if isinstance(value, str) else value
    if v in SHELLS:
        return v
    try:
        i = int(v)
    except (TypeError, ValueError):
        return SHELLS[0]
    return SHELLS[i] if 0 <= i < len(SHELLS) else SHELLS[0]


def xml_name(base, rtl, bn_fonts, shell='nova'):
    """which generated file of a window (bnwin_build writes four per window and shell): right-to-left is the authored
    layout, _ltr its mirror; _sf names the skin's own fonts for a skin whose Font.xml has no bn_* entries (K0 A);
    a shell other than nova adds _<shell> after the window name"""
    part = '' if shell_id(shell) == SHELLS[0] else '_' + shell_id(shell)
    return '%s%s%s%s.xml' % (base, part, '' if rtl else '_ltr', '' if bn_fonts else '_sf')


def has_bn_fonts(font_xml_text):
    """True when a skin Font.xml (its text) defines the BN fonts in every fontset (the skinpatch font step)"""
    if not font_xml_text:
        return False
    sets = font_xml_text.count('<fontset')
    return sets > 0 and font_xml_text.count('<name>bn_body</name>') >= sets


# ------------------------------------------------------------------ the ladder (one ranked list, fixed columns)
_Q = [('2160', re.compile(r'(?i)(2160p|\b4k\b|\buhd\b)')), ('1080', re.compile(r'(?i)1080[pi]?')),
      ('720', re.compile(r'(?i)720p?')), ('480', re.compile(r'(?i)(480p?|576p?|\bsd\b|dvdrip)'))]
_SIZE = re.compile(r'(?i)(\d+(?:[.,]\d+)?)\s*(gb|mb|ג"?ב|מ"?ב)')
_HEB = re.compile(u'[֐-׿]')
_HEB_AUDIO = re.compile(u'(?i)(מדובב|dub|hebdub|דובינג)')
# 11.15: + the Telegram engine's own label words in English / Russian ("Hebrew subs", "Ивр. субтитры", its strings.po
# #30093): an English / Russian Kodi never saw the Hebrew subtitles of a Telegram row (only the Hebrew word matched)
_HEB_SUBS = re.compile(u'(?i)(תרגום|hebsub|מתורגם|heb[ ._-]?sub|hebrew[ ._-]?subs?\\b|ивр\\.? субтитры)')

QUALITY_RANK = {'2160': 4, '1080': 3, '720': 2, '480': 1, '': 0}
# 11.14.0 (owner: "a link with built-in Hebrew subtitles AND medium-or-better quality and speed is the best one"): the
# web's rule (sources.js heCardOk). Medium picture = 720p or more (a quality the name does not give is not known to be
# medium); speed: this list measures none, and the web then counted a speed not measured as medium (no longer since
# 11.14.1), so speed holds no row back here. "Built in" = the name says the file is translated (_HEB_SUBS), not when it says "no subtitles" (_HEB_NOSUB).
_HEB_NOSUB = re.compile(u'(?i)(ללא (?:תרגום|כתוביות)|בלי (?:תרגום|כתוביות)|לא מתורגם|\\bno[ ._-]?subs?\\b)')
BEST_HE_Q = 2
# 11.14.1 (owner: "If there are subtitles then the quality condition is medium and up ... if there are, medium quality
# is enough; if not, high quality only."): a row WITHOUT Hebrew subtitles inside takes the mark at 1080p or more (high);
# with them 720p is enough (as above). Kodi reads no file header and measures no rate for this list, so it decides on
# what is known only: the quality and the subtitles the name / plot states (a quality the name does not give never
# qualifies; subtitles the name does not state count as none, so such a row needs 1080p). Speed still holds no row back
# here (nothing measured; the web now checks it before its card). Hebrew-subtitle rows first, as on the web card.
BEST_HIGH_Q = 3


def he_subs_in(text):
    """11.14.0: the name / plot says Hebrew subtitles are inside the file (and not "no subtitles")"""
    text = text or u''
    return bool(_HEB_SUBS.search(text)) and not _HEB_NOSUB.search(text)


def best_ok(r):
    """11.14.1: the row may take the "best" mark: ready / checking, and 720p or more with Hebrew subtitles inside or
    1080p or more without them"""
    q = QUALITY_RANK.get(r.get('quality') or '', 0)
    return r.get('state') in ('ready', 'checking') and q >= (BEST_HE_Q if r.get('hesub') else BEST_HIGH_Q)


def best_index(rows):
    """11.14.0: which ranked row gets the "best" mark: the first ready / checking row with Hebrew subtitles inside and
    720p or more; 11.14.1: else the first ready / checking row of 1080p or more (best_ok); none -> the first row when it
    is ready / checking (as before); 11.14.4: else, as the web's best card, the first row that has not failed (a link
    nothing checked yet included); else -1"""
    for want_he in (True, False):
        for i, r in enumerate(rows):
            if bool(r.get('hesub')) == want_he and best_ok(r):
                return i
    if rows and rows[0]['state'] in ('ready', 'checking'):
        return 0
    return next((i for i, r in enumerate(rows) if r.get('state') != 'failed'
                 and (r.get('item') or {}).get('filetype') != 'directory'), -1)
# readiness (rule 4: shape + word, never colour only): mark texture and word key of each state
READY = {'ready': ('bn_rd_dot.png', 'rd_ready'), 'checking': ('bn_rd_arc.png', 'rd_checking'),
         'unknown': ('bn_rd_square.png', 'rd_unknown'), 'failed': ('bn_rd_slash.png', 'rd_failed')}


def quality_of(text):
    for q, rx in _Q:
        if rx.search(text or ''):
            return q
    return ''


def size_of(text):
    """-> size in MB (0 when the text names none)"""
    m = _SIZE.search(text or '')
    if not m:
        return 0
    n = float(m.group(1).replace(',', '.'))
    unit = m.group(2).lower()
    return int(round(n * 1024)) if unit.startswith(('g', u'ג')) else int(round(n))


def size_text(mb):
    if mb <= 0:
        return u''
    return (u'%.1f GB' % (mb / 1024.0)) if mb >= 1024 else (u'%d MB' % mb)


def audio_of(text):
    """'dub' (Hebrew audio), 'subs' (Hebrew subtitles named), '' (nothing said)"""
    text = text or ''
    if _HEB_AUDIO.search(text):
        return 'dub'
    if _HEB_SUBS.search(text):
        return 'subs'
    return ''


def ladder_rows(groups, hide=()):
    """groups = [(source_id, source_name, [item dict, ...]), ...] in the providers' fixed order (Telegram first)
    -> one ranked list of row dicts. Rank: a tested Telegram row before an untested one, then quality, Hebrew
    audio, size; the order between sources stays the providers' order for equal rows (stable sort).
    11.15: hide = the sources (row kinds) the viewer switched off (web "Choose several sources", sources_hidden); the
    same release found twice is folded into its better copy (merge_same: "+N sources"), as web/linklist.js does"""
    rows, n = [], 0
    hide = set(_norm(k) for k in hide or ())
    for gi, (sid, sname, items) in enumerate(groups or []):
        for it in items or []:
            if not isinstance(it, dict) or not it.get('file'):
                continue
            label = it.get('label') or ''
            text = u'%s %s' % (label, it.get('plot') or '')
            tested = it.get('tested', True)
            if it.get('blocked'):
                state = 'failed'
            elif sid == 'telescope':
                state = 'ready' if tested else 'checking'
            else:
                state = 'unknown'
            kind = ladder_kind(sid, it)
            if _norm(kind) in hide:
                continue
            q = quality_of(text)
            name, chat = name_parts(sid, it)
            au = audio_of(text)
            rows.append({'n': n, 'src': sid, 'src_name': sname, 'label': label, 'file': it['file'], 'item': it, 'kind': kind,
                         'quality': q, 'size': size_of(text), 'audio': au, 'state': state,
                         'group': gi, 'reason': '', 'hesub': he_subs_in(text),      # 11.14.0: hesub (best_index)
                         # 11.15: what the web row shows besides (linklist.js html): the file name, where it was found,
                         # HDR / Dolby Vision, the sound languages, the length
                         'name': name, 'from': chat, 'hdr': hdr_of(name + u' ' + label), 'langs': langs_of(label, au == 'dub'),
                         'dur': clock(it.get('runtime')) if _num(it.get('runtime')) > 0 else u'', 'also': [], 'alts': []})
            n += 1
    order = {'ready': 0, 'checking': 1, 'unknown': 2, 'failed': 3}
    rows.sort(key=lambda r: (order[r['state']], r['group'], -QUALITY_RANK[r['quality']],
                             0 if r['audio'] == 'dub' else 1, -r['size'], r['n']))
    rows = merge_same(rows)                 # 11.15: ranked first, then folded, so the copy that plays best stays (web)
    top = best_index(rows)                  # 11.14.0 / 11.14.1 (owner): Hebrew subtitles + 720p, else 1080p, take the best mark
    for i, r in enumerate(rows):
        r['rank'] = i + 1
        r['best'] = i == top
    return rows


# ------------------------------------------------------------------ 11.15: the row's words, as web/linklist.js draws them
def _num(v):
    try:
        return float(v or 0)
    except (TypeError, ValueError):
        return 0.0


def clock(sec):
    """seconds -> 'h:mm:ss' / 'm:ss' (web sources.js clock)"""
    s = max(0, int(_num(sec)))
    h, m = s // 3600, (s // 60) % 60
    return (u'%d:%02d' % (h, m) if h else u'%d' % m) + u':%02d' % (s % 60)


def name_parts(sid, it):
    """-> (file name, where it was found). A row of the Telegram engine carries the file name and the chat in its plot
    (router.hub: 'file\nchat'); any other source has only its label"""
    if sid == 'telescope':
        lines = [x.strip() for x in (it.get('plot') or '').split('\n')]
        return (lines[0] if lines and lines[0] else (it.get('label') or '').split(' | ')[0]), (lines[1] if len(lines) > 1 else u'')
    return it.get('label') or u'', u''


_HDR_DV = re.compile(r'(?i)\b(dv|dovi|dolby.?vision)\b')
_HDR = re.compile(r'(?i)\bhdr')


def hdr_of(text):
    """the small word under the quality (linklist.js html): 'Dolby' (Dolby Vision), 'HDR' or ''"""
    return 'Dolby' if _HDR_DV.search(text or '') else 'HDR' if _HDR.search(text or '') else ''


# the Telegram engine writes the sound languages into its label: '♪ English + Hebrew ✓' (router._audio_tag; ✓ = read
# from the file itself); none known = its "language unknown" word
_AUDIO_TAG = re.compile(u'\u266a\\s*([^|]*)')
_LANG_UNKNOWN = (u'שפה לא ידועה', u'language unknown', u'язык неизвестен')


def langs_of(label, dub=False):
    """-> the sound languages as words to show (the engine's own words), '@he' for Hebrew sound a name states (dubbed),
    [] = not known (web: "Language unknown")"""
    m = _AUDIO_TAG.search(label or '')
    if m:
        words = [w.strip() for w in m.group(1).replace(u'\u2713', u'').split(u' + ') if w.strip()]
        return [] if not words or words[0].lower() in _LANG_UNKNOWN else words
    return ['@he'] if dub else []


# web sources.js tags(): the picture source, codec and HDR of a release name (merge_same compares them)
_T_SRC = [(r'\b(cam|camrip|hdcam|ts|telesync|hdts|tc|telecine)\b', 'CAM'), (r'\b(remux)\b', 'REMUX'),
          (r'\b(blu-?ray|bdrip|brrip)\b', 'BluRay'), (r'\b(web-?dl|webrip|web)\b', 'WEB'), (r'\b(hdtv|pdtv)\b', 'HDTV'),
          (r'\b(dvdrip|dvd)\b', 'DVD')]
_T_CODEC = [(r'\b(hevc|[hx]\.?265)\b', 'HEVC'), (r'\b(av1)\b', 'AV1'), (r'\b([hx]\.?264|avc)\b', 'H.264'),
            (r'\b(xvid|divx)\b', 'XviD'), (r'\b(vp9)\b', 'VP9')]
_T_HDR = [(r'\b(dv|dovi|dolby[ .]?vision)\b', 'DV'), (r'\b(hdr10\+?|hdr)\b', 'HDR')]


def tags(text):
    def pick(lst):
        for rx, v in lst:
            if re.search(rx, text or '', re.I):
                return v
        return ''
    return {'src': pick(_T_SRC), 'codec': pick(_T_CODEC), 'hdr': pick(_T_HDR)}


def merge_same(rows):
    """web linklist.js mergeSame: the same file under another name - equal quality and size. A size that came as text
    ("5.63 GB", every size this list has) is rounded, so there the picture source, codec, HDR and sound languages must
    be equal too (sizes within 0.12 %). The first (better ranked) copy stays; the others become its alternates (a
    failed start goes on to them) and are counted in also (the "+N sources" chip)"""
    by, out = {}, []

    def kind(r):
        t = tags(r.get('name') or r.get('label') or '')
        return (t['src'], t['codec'], t['hdr'])

    def al(r):
        return u','.join(sorted(r.get('langs') or []))
    for r in rows:
        s, q = int(r.get('size') or 0), r.get('quality') or ''
        lst = by.setdefault(q, []) if q and s > 0 else None
        hit = None
        for o in lst or []:
            if abs(o['size'] - s) <= 0.0012 * s and kind(o) == kind(r) and al(o) == al(r):
                hit = o
                break
        if hit is None:
            if lst is not None:
                lst.append(r)
            out.append(r)
            continue
        hit['also'] = hit.get('also', []) + [r.get('from') or r.get('src_name') or ''] + list(r.get('also') or [])
        hit['alts'] = hit.get('alts', []) + [r] + list(r.get('alts') or [])
    return out


_EXT = re.compile(r'(?i)\.(mkv|mp4|avi|m4v|ts|m2ts|webm|mov|wmv)$')
_TECH = re.compile(u'[\\s(\\[]*(?:\\b(?:2160p?|1440p|1080[pi]?|720p|576p|480p|360p|4k|uhd|fhd|hd(?:rip|tv|cam|ts|r\\d*)?|'
                   u'blu-?ray|b[dr]rip|web(?:-?dl|rip)?|dvd(?:rip|scr)?|remux|x26[45]|h ?26[45]|hevc|avc|av1|xvid|divx|aac|ac3|dts|'
                   u'10bit|multi|dual|proper|repack|remastered|extended|uncut|cam(?:rip)?|telesync|hebsubs?|hebdub|heb|rus|eng|'
                   u'subs?|v\\d)\\b|תרגום|כתוביות|מדובב|לצפייה|дубляж|субтитры).*$', re.I)


def short_name(label):
    """web linklist.js shortName: a raw file name -> one short line a person reads (the film and its year, without
    addresses, channel names and tags)"""
    full = _EXT.sub('', label or '')
    full = re.sub(r'(?i)\[?\b(?:https?://|www\.)[^\]\s]+\]?', ' ', full)
    full = re.sub(r'(^|[\s_.(\[])@[A-Za-z0-9_.]+', r'\1', full)
    full = re.sub(r'\s+', ' ', re.sub(r'[._]+', ' ', full)).strip()
    ym = re.search(r'(?:^|[\s(\[])(?:19|20)\d\d(?=$|[\s)\]])', full)
    at = ym.end() if ym else 0
    s = full[:at] + _TECH.sub('', full[at:], count=1)
    s = re.sub(r'[(\[]((?:19|20)\d\d)[)\]]?', r'\1', s, count=1)
    s = re.sub(u'^[\\s\\-–|:\\])]+', '', re.sub(u'[\\s\\-–|:(\\[]+$', '', s)).strip()
    return (s if len(s) >= 2 else full)[:80]


def lang_line(langs, word):
    """web langs(): up to three languages joined by ' + ', '+N' for the rest; word(x) names '@he' and the like"""
    names = [word(x) for x in langs[:3]]
    return u' + '.join(names) + (u' +%d' % (len(langs) - 3) if len(langs) > 3 else u'')


def search_line(names, n, done, t):
    """web linklist.js search(): the search in one line. names = the sources still searching, n = links found,
    t(key, *args) = the strings (ll_found / ll_in / ll_in0 / ll_etc)"""
    x = []
    for nm in names or []:
        if nm and nm not in x:
            x.append(nm)
    of = t('ll_etc', u', '.join(x[:2]), len(x) - 2) if len(x) > 2 else u', '.join(x)
    if done or not of:
        return t('ll_found', n) if n else u''
    return t('ll_in', n, of) if n else t('ll_in0', of)


def resume_point(history, key):
    """web sources.js resumeOf: the resume point (seconds) of one title / episode, from the synced history entry
    (syncdoc.with_progress: h['progress'] = {'t', 'd'}); only after 30 s and before 95 % -> 0 = none"""
    for h in history or []:
        if isinstance(h, dict) and h.get('key') == key:
            p = h.get('progress')
            if not isinstance(p, dict) or isinstance(p.get('t'), bool):
                return 0
            t, d = _num(p.get('t')), _num(p.get('d'))
            return int(t) if t > 30 and (not d or t < d * 0.95) else 0
    return 0


def auto_pick(rows, done):
    """web sources.js startAuto's choice (setting sources_auto): the best row qualifies early once it was tested good
    (a "ready" Telegram row that passes best_ok, the Hebrew-subtitles rule); otherwise the best row when the search
    ended. Nothing ranks a row "top" here, so the web's early "top" link has no twin. -> the row or None"""
    best = next((r for r in rows or [] if r.get('best')), None)
    if best is None or best.get('state') == 'failed':
        return None
    if best.get('state') == 'ready' and best_ok(best):
        return best
    return best if done else None


def ladder_kind(sid, it):
    """11.2: the list group of one row (the same rule as providers.kind_of): Telegram, Real-Debrid, ..., and a torrent
    that no debrid service holds is "torrent" whichever source found it"""
    f = (it or {}).get('file') or ''
    src = ((it or {}).get('src') or ('rd' if 'mode=playrd' in f else 'tg')) if sid == 'telescope' else (sid or '')
    if src not in ('rd', 'torbox') and (f.startswith('magnet:') or 'plugin.video.elementum' in f):
        return 'torrent'
    return src


def _srcgroups():
    try:
        from . import srcgroups
    except ImportError:                     # (the unit test loads this file alone)
        import srcgroups
    return srcgroups


def _norm(kind):
    return _srcgroups().norm(kind)


def ladder_view(rows, opened=(), top=None):
    """11.2: the ranked rows by group - Telegram, Real-Debrid, YouTube, torrents, the rest (srcgroups) - the 2 best of
    each, then a "More <source> links (N)" entry; an opened group ends with "show fewer".
    -> [(what, kind, row | count)] (srcgroups.view); inside a group the ranking order stays"""
    try:
        from . import srcgroups
    except ImportError:                     # (the unit test loads this file alone)
        import srcgroups
    return srcgroups.view(rows, lambda r: r.get('kind') or r.get('src'), opened, top or srcgroups.TOP)


CHIPS = ('all', '2160', '1080', '720', 'dub')


def chip_counts(rows):
    out = []
    for c in CHIPS:
        out.append((c, len(filter_rows(rows, c))))
    return [(c, k) for c, k in out if c == 'all' or k]


def filter_rows(rows, chip):
    if chip in (None, '', 'all'):
        return list(rows)
    if chip == 'dub':
        return [r for r in rows if r['audio'] == 'dub']
    return [r for r in rows if r['quality'] == chip]


def mark_failed(rows, file, reason):
    """K0 G4: a candidate that stopped before AV start stays in the list, marked, with its reason (I5).
    11.15: marked "tried" (web "Tried, did not work"), and the best mark goes to the next best row (web: a dead link
    never holds the card)"""
    hit = False
    for r in rows:
        if r['file'] == file:
            r['state'], r['reason'], r['best'], r['tried'] = 'failed', reason, False, True
            hit = True
    if hit:
        top = best_index(rows)
        for i, r in enumerate(rows):
            r['best'] = i == top and r['state'] != 'failed'
    return rows


# ------------------------------------------------------------------ title page helpers
def next_episode(history, tv_id, seasons):
    """resume / next for a series from the add-on's history (keys 'tv:<id>:<s>:<e>', newest first).
    seasons = [(season_number, episode_count), ...]. -> (season, episode, 'resume' | 'next' | 'first')"""
    prefix = 'tv:%s:' % tv_id
    seasons = sorted((int(s), int(c)) for s, c in seasons if int(s) > 0 and int(c) > 0)
    for h in history or []:
        key = (h or {}).get('key') or ''
        if not key.startswith(prefix):
            continue
        try:
            s, e = [int(x) for x in key[len(prefix):].split(':')[:2]]
        except ValueError:
            continue
        if (h.get('pct') or 0) and float(h.get('pct')) < 90:
            return s, e, 'resume'
        count = dict(seasons).get(s, 0)
        if e < count:
            return s, e + 1, 'next'
        later = [x for x, _c in seasons if x > s]
        if later:
            return later[0], 1, 'next'
        return s, e, 'resume'
    if seasons:
        return seasons[0][0], 1, 'first'
    return 1, 1, 'first'


def se_code(s, e):
    return u'S%02dE%02d' % (int(s), int(e))


def facts(item, lang='he'):
    """year, rating, genres of a card (no plot): the line under the big title of the cinema / glass shells"""
    bits = []
    year = (item.get('release_date') or item.get('first_air_date') or '')[:4]
    if year:
        bits.append(year)
    if item.get('vote_average'):
        bits.append(u'★ %.1f' % float(item['vote_average']))
    if item.get('genres_text'):
        bits.append(item['genres_text'])
    return rlm(u' · '.join(bits), lang == 'he')


def peek(item, lang='he'):
    """the one text line under a rail that describes the focused card (I11): year, rating, genres, the plot's start"""
    line = facts(item, 'en')
    ov = (item.get('overview') or '').strip().replace('\n', ' ')
    if ov:
        line = (line + u' · ' if line else u'') + (ov[:110] + (u'…' if len(ov) > 110 else u''))
    return rlm(line, lang == 'he')


# K0 G5: every wait in window code is a waitForAbort poll; these are the bare forms the test greps for
BARE_WAITS = (re.compile(r'\btime\.sleep\('), re.compile(r'\.wait\(\s*\d*\.?\d*\s*\)'), re.compile(r'\bxbmc\.sleep\('))


def bare_waits(source):
    """-> [(line number, text)] of bare waits in a window module's source"""
    out = []
    for i, line in enumerate((source or '').splitlines(), 1):
        code = line.split('#', 1)[0]
        if any(rx.search(code) for rx in BARE_WAITS):
            out.append((i, line.strip()))
    return out
