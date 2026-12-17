# -*- coding: utf-8 -*-
"""V10 P1: the link core, pure (no Kodi, no network). Twin of web/linkcore.js - read its header for the interface.
Both read the same data (linkspec.json beside this file is a copy of src/shared/linkspec.json, written by
src/tools/linkspec_build.py) and must give the same answers on src/qa/v10/linkcore/vectors/*.json
(src/qa/t_linkcore.py, src/qa/web/t_linkcore.js). No numbers of its own; integer arithmetic only.

  flag(name, override=None)            a linkspec flag; override True / False (or 'true' / 'false') wins
  want_of(q)                           {'type', 'season', 'episode', ...} -> {'s', 'e', 'abs', 'date', 'year', 'res'}
  parse_name(path)                     -> {'s', 'eps', 'abs', 'date', 'years', 'res', 'video', 'junk', 'dirS'}
  match_file(files, want, hint)        -> {'fileId', 'index', 'name', 'size', 'why'} | {'error': code, 'why'?}
  is_episode(want)                     does the request name an episode
  hint_check(want, name)               '' | 'file_mismatch'
  size_ok(got, promised, caption)      P2P identity
  rd_error(code, http_status), status_error(rd_status), err_info(code)
  rank(cands, device, prefs, net)      -> [{'key', 'score', 'reasons'}] best first; dropped rows last with 'drop'
"""
import io
import json
import os
import re

with io.open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'linkspec.json'), encoding='utf-8') as _f:
    SPEC = json.load(_f)
RX = dict((k, re.compile(v, re.I | re.A)) for k, v in SPEC['rx'].items())
M, R = SPEC['match'], SPEC['rank']
ERRORS = list(SPEC['errors'].keys())
_INT = re.compile(r'^\s*([-+]?\d+)')


def _int(v):
    """as JS parseInt(v, 10): None for nothing / not a number"""
    if v is None or v == '' or isinstance(v, bool):
        return None
    if isinstance(v, int):
        return v
    if isinstance(v, float):
        return int(v) if v == v and v not in (float('inf'), float('-inf')) else None
    m = _INT.match(str(v))
    return int(m.group(1)) if m else None


def _num(v):
    """as JS Math.floor(Number(v) || 0)"""
    if isinstance(v, bool) or v is None:
        return 0
    try:
        x = float(v)
    except (TypeError, ValueError):
        return 0
    if x != x or x in (float('inf'), float('-inf')):
        return 0
    return int(x // 1)


def _first(a, b):
    return a if a is not None else b


def _grp(m):
    """11.6.0: the number of a match = its first group that matched (season / epOnly: one group per form)"""
    for g in m.groups():
        if g is not None:
            return g
    return None


def flag(name, override=None):
    if override is True or override in ('true', 1, '1'):
        return True
    if override is False or override in ('false', 0, '0'):
        return False
    return bool((SPEC.get('flags') or {}).get(name))


def want_of(q):
    q = q or {}
    movie = q.get('type') == 'movie'
    return {'movie': movie, 's': None if movie else _int(_first(q.get('s'), q.get('season'))),
            'e': None if movie else _int(_first(q.get('e'), q.get('episode'))),
            'abs': None if movie else _int(q.get('abs')),
            'date': '' if movie else str(q.get('date') or ''),
            'year': _int(q.get('year')), 'res': _int(q.get('res'))}


def _all(key, text):
    return [_int(m.group(1)) for m in RX[key].finditer(text)]


def _spread(nums):
    lo, hi = nums[0], nums[-1]
    if len(nums) >= 2 and hi > lo and hi - lo <= M['rangeMax']:
        return list(range(lo, hi + 1))
    out = []
    for n in nums:
        if n not in out:
            out.append(n)
    return out


def _seasons(text):
    """the seasons a folder / file name states, each once"""
    out = []
    for m in RX['season'].finditer(text):
        n = _int(_grp(m))                   # 11.6.0: any form's group (Hebrew / Russian)
        if n not in out:
            out.append(n)
    return out


def _dir_season(folder):
    """the season of the nearest folder that states one ("S01-S05" states none); Specials / OVA = season 0"""
    for name in reversed(folder.split('/')):
        if RX['seasonSpan'].search(name):
            continue
        s, sp = _seasons(name), RX['specialDir'].search(name) and not RX['dirMix'].search(name)
        if len(s) == 1 and not sp:
            return s[0]
        if not s and sp:
            return 0
    return None


def _eps_of(s, e, rest):
    """the episodes of 'S01E01-S01E02' / '1x01-1x02': the rest counts only inside the same season"""
    rest = rest or ''
    for m in RX['tailSeason'].finditer(rest):
        if _int(_first(m.group(1), m.group(2))) != s:
            return [e]
    return _spread([e] + [_int(x) for x in RX['num'].findall(RX['tailSeason'].sub(' ', rest))])


def _head(text):
    """what stands before the episode number, without groups and quality words: equal for copies of one episode"""
    return ' '.join(w for w in RX['word'].findall(RX['bracket'].sub(' ', text).lower()) if not RX['tag'].search(w))


def _not_ep(n):
    return n in M['absSkip'] or M['yearMin'] <= n <= M['yearMax']


def parse_name(path):
    p = str(path or '').replace('\\', '/')
    cut = p.rfind('/')
    base, folder = p[cut + 1:], (p[:cut] if cut >= 0 else '')
    stem = RX['video'].sub('', base, count=1)
    out = {'s': None, 'eps': [], 'abs': None, 'date': '', 'years': _all('year', stem), 'res': None,
           'video': bool(RX['video'].search(base)), 'junk': bool(RX['junk'].search(p)), 'dirS': None}
    out['head'] = ''
    if not out['years']:
        out['years'] = _all('year', folder[folder.rfind('/') + 1:])
    out['dirS'] = _first((_seasons(stem) or [None])[0], _dir_season(folder))    # the file name's own season wins
    epm, spm, long_ = RX['epOnly'].search(stem), RX['special'].search(stem), RX['epLong'].search(stem)
    if not epm and long_ and not _not_ep(_int(long_.group(1))):
        epm = long_
    m = RX['sxe'].search(stem)
    if m:
        out['s'] = _int(m.group(1))
        out['eps'] = _eps_of(out['s'], _int(m.group(2)), m.group(3))
    else:
        m = RX['nxn'].search(stem)
        if m:
            out['s'] = _int(m.group(1))
            out['eps'] = _eps_of(out['s'], _int(m.group(2)), m.group(3))
        elif spm and not (epm and epm.start() < spm.start()):       # 'OVA 2', 'Special 05'
            out['s'], out['dirS'], out['eps'] = 0, 0, [_int(spm.group(1))]
        elif epm:
            out['s'], out['eps'] = out['dirS'], [_int(_grp(epm))]    # 11.6.0: 'פרק 3' / '3 серия' give their group
            out['head'] = _head(folder + '/' + stem[:epm.start()])
        else:
            bare = RX['season'].sub(' ', stem)
            for m in RX['abs'].finditer(bare):
                if _not_ep(_int(m.group(1))):
                    continue
                out['abs'], out['head'] = _int(m.group(1)), _head(folder + '/' + bare[:m.start()])
                break
    m = RX['date'].search(stem)
    if m:
        out['date'] = '%s-%s-%s' % (m.group(1), m.group(2), m.group(3))
        out['abs'] = None               # a dated name: its day / month are not an episode number
    m = RX['res'].search(stem)
    if m:
        out['res'] = _int(m.group(1))
    elif RX['uhd'].search(stem):
        out['res'] = 2160
    return out


def _kind(P, W):
    """how a parsed file relates to the wanted episode: 'date' | 'episode' | 'abs' | 'absnum' (the absolute number
    inside a season folder) | 'noseason' | 'maybe' (right only if the list itself points at it) | 'other' | ''"""
    if W['date'] and P['date'] == W['date']:
        return 'date'
    if P['eps']:
        is_abs = P['s'] is None and W['abs'] is not None and W['abs'] in P['eps']
        if W['e'] is None:
            return 'abs' if is_abs else ''
        if P['s'] == W['s'] and W['e'] in P['eps']:
            return 'episode'
        if P['s'] is not None:
            return 'other'
        if W['s'] == 0:                 # a special is never a file that says no season
            return 'maybe'
        if is_abs:
            return 'abs'
        if W['e'] in P['eps']:
            return 'noseason'
        # may be an absolute number nobody told us
        return 'maybe' if W['abs'] is None and (W['s'] or 0) > 1 and P['eps'][0] > W['e'] else 'other'
    D = P['dirS']
    if D is not None and W['s'] is not None and D != W['s'] and not P['date']:
        return 'absnum' if D == 1 and P['abs'] is not None and P['abs'] == W['abs'] else 'other'
    if P['abs'] is None:
        return ''
    if W['s'] == 0 and D is None:
        return 'maybe'
    if D is not None and D == W['s'] and P['abs'] == W['e']:
        return 'abs'
    if W['abs'] is not None:
        return '' if P['abs'] != W['abs'] else 'abs' if D is None else 'absnum'
    return 'abs' if D is None and W['s'] == 1 and P['abs'] == W['e'] else ''


def _is_episode(W):
    return W['e'] is not None or W['abs'] is not None or bool(W['date'])


def want_from(target, movie):
    """what a press asks of a torrent: the episode (with its absolute number when known) or the film and its year"""
    t = target or {}
    if movie:
        return {'type': 'movie', 'season': None, 'episode': None, 'year': _int(t.get('year'))}
    return {'type': 'tv', 'season': t.get('season'), 'episode': t.get('episode'), 'abs': _int(t.get('abs'))}


def is_film(want):
    """a film whose year is known: the matcher can tell the films of a collection apart"""
    W = want_of(want)
    return W['movie'] and W['year'] is not None


def is_episode(want):
    return _is_episode(want_of(want))


def hint_check(want, name):
    W = want_of(want)
    if not _is_episode(W) or not name:
        return ''
    return 'file_mismatch' if _kind(parse_name(name), W) == 'other' else ''


def _ok(f, why):
    return {'fileId': f['id'], 'index': f['i'], 'name': f['path'], 'size': f['size'], 'why': why}


def _bigger(f):
    return (-f['size'], f['i'])


def match_file(files, want, hint=None):
    W, H = want_of(want), hint or {}
    L = []
    for i, f in enumerate(files if isinstance(files, (list, tuple)) else []):
        f = f if isinstance(f, dict) else {}
        path = str(_first(f.get('path'), _first(f.get('name'), '')))
        size = _num(_first(f.get('bytes'), _first(f.get('size'), _first(f.get('length'), 0))))
        L.append({'i': i, 'id': f['id'] if f.get('id') is not None else i, 'path': path, 'size': size, 'P': parse_name(path)})
    vids = [f for f in L if f['P']['video']]
    if not vids:
        return {'error': 'pack_no_match', 'why': 'no_video'}
    total = sum(f['size'] for f in vids)
    cand = [f for f in vids if not f['P']['junk'] and (f['size'] == 0 or f['size'] >= M['minBytes'] or total < M['smallTotalBytes'])]
    if not cand:
        cand = vids
    hinted = None
    hid, hix, hname = _int(H.get('fileId')), _int(H.get('fileIdx')), str(H.get('fileName') or '').lower()
    if hid is not None:
        hinted = next((f for f in vids if f['id'] == hid), None)
    if not hinted and hix is not None and hix >= 0:
        hinted = next((f for f in vids if f['i'] == hix), None)
    if not hinted and hname:
        hinted = next((f for f in vids if f['path'].replace('\\', '/').lower() == hname
                       or f['path'].replace('\\', '/').lower().endswith('/' + hname)), None)
    if not _is_episode(W):
        if hinted:
            return _ok(hinted, 'hint')
        if not W['movie']:                    # nobody said which episode and the pack holds several: no guess
            seen = []
            for f in cand:
                for e in f['P']['eps']:
                    k = (f['P']['s'], e)
                    if k not in seen:
                        seen.append(k)
            if len(seen) >= 2:
                return {'error': 'pack_no_match', 'why': 'ambiguous'}
        pool, why = cand, 'largest'
        if W['year'] is not None:
            y = [f for f in cand if W['year'] in f['P']['years']]
            if y:
                pool, why = y, 'movie_year'
            elif W['movie']:    # several films, none of that year (one year off is that film when only one is): no guess
                told = [f for f in cand if f['P']['years']]
                near = [f for f in told if [n for n in f['P']['years'] if abs(n - W['year']) == 1]]
                if [f for f in told if f['P']['years'] != told[0]['P']['years']]:
                    if len(near) != 1:
                        return {'error': 'pack_no_match', 'why': 'movie_year'}
                    pool, why = near, 'movie_year'
        return _ok(sorted(pool, key=_bigger)[0], why)
    hint_open = maybe = False
    if hinted:
        k = _kind(hinted['P'], W)
        if k == 'other':
            return {'error': 'file_mismatch', 'why': 'hint'}
        if k and k != 'maybe':
            return _ok(hinted, 'hint')
        hint_open, maybe = True, bool(k)
    for tier in ('date', 'episode', 'abs', 'absnum', 'noseason'):
        if maybe and tier == 'absnum':
            return _ok(hinted, 'hint')
        hits = [f for f in cand if _kind(f['P'], W) == tier]
        if hits:
            # no season said and the files are not copies of one episode ('Show - 05' and 'Show II - 05'): no guess
            loose = [f for f in hits if tier not in ('date', 'episode') and f['P']['s'] is None and f['P']['dirS'] is None]
            if [f for f in loose if f['P']['head'] != loose[0]['P']['head']]:
                return {'error': 'pack_no_match', 'why': 'ambiguous'}
            hits.sort(key=lambda f: (0 if W['res'] is not None and f['P']['res'] == W['res'] else 1,) + _bigger(f))
            return _ok(hits[0], tier)
    if hint_open and not [f for f in vids if f['P']['eps'] or f['P']['date']]:
        return _ok(hinted, 'hint_unparsed')
    if len(cand) == 1:
        return {'error': 'file_mismatch', 'why': 'single'} if _kind(cand[0]['P'], W) in ('other', 'maybe') \
            else _ok(cand[0], 'single')
    return {'error': 'pack_no_match'}


def size_ok(got, promised, caption=False):
    got, promised = _num(got), _num(promised)
    if got <= 0 or promised <= 0:
        return True
    return abs(got - promised) * 100 <= promised * (M['sizeTolCaptionPct'] if caption else M['sizeTolPct'])


# ---------------------------------------------------------------------- the one error list
def rd_error(code, http_status=None):
    return SPEC['rdCodes'].get(str(_int(code))) or SPEC['httpStatus'].get(str(_int(http_status))) or 'error'


def status_error(st):
    return '' if st == 'downloaded' else SPEC['rdStatus'].get(str(st or '')) or 'error'


def err_info(code):
    code = str(code or 'error')
    e = SPEC['errors'].get(code) or (SPEC['errors']['timeout'] if code.startswith('timeout_') else None)
    k = code if e else 'error'
    e = e or SPEC['errors']['error']
    return {'code': k, 'cls': e['cls'], 'next': e['next']}


# ---------------------------------------------------------------------- rank (pure; P10: the merged list, flag rank_v10 - notes in the JS twin)
def _rank_one(c, i, dev, prefs, net):
    reasons = []
    avail = str(c.get('avail') or 'unknown')
    row = {'key': str(_first(c.get('key'), i)), 'score': 0, 'reasons': reasons, 'i': i, 'play': 0, 'av': 0, 'fit': 0,
           'lg': min([R['audioFirst'].index(x) for x in c.get('langs') or [] if x in R['audioFirst']] or [len(R['audioFirst'])]),
           'seeds': 0, 'size': _num(c.get('size'))}

    def add(n, why):
        if n:
            reasons.append(why)
        return n

    if avail in R['availDrop']:
        row['drop'] = 'avail_' + avail
        return row
    if c.get('quality') in R['srcDrop']:
        row['drop'] = 'src_' + c['quality']
        return row
    if c.get('memory') in R['memDrop']:
        row['drop'] = 'memory_' + c['memory']
        return row
    seeds = _int(c.get('seeders'))
    swarm = c.get('src') == 'torrent' and avail in ('unknown', 'uncached')
    if swarm and seeds == 0:
        row['drop'] = 'no_seeders'
        return row
    s = 0
    bps, secs = _int(net.get('bps')), _int(_first(c.get('runtimeS'), prefs.get('runtimeS')))
    line = bps * secs if bps is not None and bps > 0 and secs is not None and secs > 0 else 0
    slow = bool(c.get('slow')) or (line > 0 and row['size'] * 8 > line)
    if avail in R['playable'] and not slow and not c.get('noplay') and not c.get('doubt'):
        row['play'] = 1
        s += add(R['playableNow'], 'playable_now')
    row['av'] = 0 if avail in R['playable'] and not row['play'] else R['avail'].get(avail, 0)
    s += add(row['av'], 'avail_' + avail)
    if c.get('doubt'):
        s += add(R['doubt'], 'doubt')
    if slow:
        s += add(R['slow'], 'slow_source')
    if c.get('sick'):
        s += add(R['sick'], 'source_sick')
    if c.get('tongue') in R['tongue']:
        s += add(R['tongue'][c['tongue']], 'tongue_' + c['tongue'])
    res, want, lad = _int(c.get('res')), _int(prefs.get('res')), R['resLadder']
    if res is not None and want is not None and res in lad and want in lad:
        d = lad.index(res) - lad.index(want)
        k = 'exact' if d == 0 else 'lower1' if d == -1 else ('higher1Weak' if dev.get('weak') else 'higher1') if d == 1 else 'other'
        row['fit'] = R['res'][k]
        s += add(row['fit'], 'res_' + k)
    video, audio, cont = dev.get('video') or {}, dev.get('audio') or {}, dev.get('containers') or {}
    if res is not None and res >= 2160 and (
            dev.get('uhd') is False or (video.get('hevc') is not True and video.get('av1') is not True)):
        s += add(R['uhdNoHw'], 'uhd_no_hw')
    if c.get('quality') in R['src']:
        s += add(R['src'][c['quality']], 'src_' + c['quality'])
    if c.get('repack'):
        s += add(R['repack'], 'repack')
    if c.get('proper'):
        s += add(R['proper'], 'proper')
    if c.get('noplay'):
        s += add(R['videoNo'], 'video_no')
    elif c.get('codec'):
        v = video.get(c['codec'])
        if v is True:
            s += add(R['codecOk'], 'codec_ok')
        elif v == 'soft':
            s += add(R['codecSoft'], 'codec_soft')
        elif v is False:
            s += add(R['videoNo'], 'video_no')
    if c.get('container') and (cont.get(c['container']) is False or cont.get(c['container']) == 'soft'):
        s += add(R['containerSoft'], 'container_soft')
    if c.get('audio') and audio.get(c['audio']) is False:
        s += add(R['audioNo'], 'audio_no')
    if [x for x in c.get('langs') or [] if x in (prefs.get('langs') or [])]:
        s += add(R['lang'], 'lang')
    if [x for x in c.get('subs') or [] if x in (prefs.get('subLangs') or [])]:
        s += add(R['subs'], 'subs')
    if swarm and seeds is not None:
        pts = 0
        for st in R['seedSteps']:
            if seeds >= st[0]:
                pts = st[1]
        row['seeds'] = seeds
        s += add(pts, 'seeders')
    if line > 0 and row['size'] * 8 * 100 > line * R['lineSharePct']:
        s += add(R['sizeOverLine'], 'size_over_line')
    if c.get('memory') == 'good':
        s += add(R['memGood'], 'memory_good')
    if c.get('upscaled'):
        s += add(R['upscaled'], 'upscaled')
    row['score'] = s
    return row


def rank(cands, device=None, prefs=None, net=None):
    rows = [_rank_one(c or {}, i, device or {}, prefs or {}, net or {}) for i, c in enumerate(cands or [])]
    rows.sort(key=lambda r: (1 if r.get('drop') else 0, -r['score'], r['lg'], -r['play'], -r['av'], -r['fit'], -r['seeds'],
                             -r['size'], r['i']))
    return [{'key': r['key'], 'score': 0, 'reasons': [], 'drop': r['drop']} if r.get('drop')
            else {'key': r['key'], 'score': r['score'], 'reasons': r['reasons']} for r in rows]


def why_text(reasons, lang='en'):
    def got(keys):
        return next((k for k in keys if k in (reasons or [])), None)
    ks = [got(R['textGood']), got(R['textBad']) or got(['memory_good'])]
    return [R['text'][k].get(lang) or R['text'][k]['en'] for k in ks if k]


# ---------------------------------------------------------------------- V10 P3: the Real-Debrid state machine (no I/O)
# Twin of web/linkcore.js rdStart / rdStep / rdRun / rdDrive / bucketTake - read its header there. A state and an
# action are plain dicts with the same keys as in JS; rd_start / rd_step return [state, action].
C = SPEC.get('rd') or {}
LINK_GONE = ('rd_dead', 'http_404', 'http_expired')


def _rd_fail(st, error, why='', extra=None):
    st['ph'] = 'end'
    a = {'do': 'fail', 'error': error, 'why': why or '', 'id': st['id'], 'del': st['mine']}
    if error == 'rd_rate':
        a['pauseMs'] = C['ratePauseMs']
    a.update(extra or {})
    return [st, a]


def _rd_add(st):
    if st['noAdd']:
        return _rd_fail(st, 'error', 'noadd')
    st.update(ph='add', id='', mine=False, via='added')
    return [st, {'do': 'add'}]


def rd_start(inp, now):
    inp = inp or {}
    st = {'ph': 'new', 'hash': str(inp.get('hash') or '').lower(), 'id': '', 'mine': False, 't0': now, 'tSel': 0, 'sel': False,
          'n': 0, 'want': inp.get('want') or {}, 'hint': inp.get('hint') or {}, 'cut': inp.get('cut') is not False,
          'maxWaitMs': _int(inp.get('maxWaitMs')) or C['maxWaitMs'], 'noAdd': bool(inp.get('noAdd')),
          'noSelect': bool(inp.get('noSelect')), 'wantUrl': inp.get('wantUrl') is not False, 'link': '', 'name': '', 'via': 'added'}
    have = inp.get('have') or {}
    if have.get('id') is not None and have.get('id') != '':
        st.update(ph='have', id=str(have['id']), via='owned')
        return [st, {'do': 'info', 'id': st['id']}]
    return _rd_add(st)


def _rd_link(st, info):
    files = info.get('files') if isinstance(info.get('files'), list) else []
    links = info.get('links') if isinstance(info.get('links'), list) else []
    sel = [f for f in files if f and f.get('selected')]
    if not links:
        return {'error': 'rd_dead', 'why': 'nofile'}
    if len(links) != len(sel):                              # an archive of several files names no file: never a guess
        return {'reselect': True} if len(sel) > 1 else {'link': str(links[0]), 'name': str(sel[0].get('path') or '') if sel else ''}
    # the row's hint (id / index) counts over ALL files of the torrent, so the choice is made there and then looked up
    h = st['hint']
    exact = h.get('fileId') is not None or h.get('fileIdx') is not None or bool(h.get('fileName')) or is_episode(st['want'])
    m = match_file(files, st['want'], h)
    if not m.get('error'):
        for k, f in enumerate(sel):
            if f is files[m['index']]:
                return {'link': str(links[k]), 'name': m['name']}
        if exact or m['why'] == 'movie_year':               # a collection where its owner chose another film
            return {'reselect': True}
    elif exact or m.get('why') == 'movie_year':
        return {'error': m['error'], 'why': m.get('why') or ''}
    m = match_file(sel, st['want'], {})                     # a film without a hint: the file its owner chose
    if m.get('error'):
        return {'error': m['error'], 'why': m.get('why') or ''}
    return {'link': str(links[m['index']]), 'name': m['name']}


def _rd_go(st, L):
    st['link'] = L['link']
    if L.get('name'):
        st['name'] = L['name']
    if not st['wantUrl']:
        st['ph'] = 'end'
        return [st, {'do': 'done', 'id': st['id'], 'link': st['link'], 'url': '', 'name': st['name'], 'file': None,
                     'via': st['via'], 'mine': st['mine']}]
    st['ph'] = 'unres'
    return [st, {'do': 'unrestrict', 'link': st['link']}]


def _rd_info(st, info, now):
    info = info if isinstance(info, dict) else {}
    s = str(info.get('status') or '')
    if s == 'downloaded':
        L = _rd_link(st, info)
        if L.get('link'):
            return _rd_go(st, L)
        if L.get('reselect'):
            return _rd_add(st) if st['ph'] == 'have' else _rd_fail(st, 'file_mismatch', 'selected')
        return _rd_fail(st, L['error'], L['why'], {'dead': True} if L['error'] == 'rd_dead' else None)
    if st['ph'] == 'have':                                  # the account's copy is not ready after all
        return _rd_add(st)
    if status_error(s) == 'rd_dead':
        return _rd_fail(st, 'rd_dead', s, {'dead': True})
    if st['noSelect']:
        return _rd_fail(st, 'error', 'pending')
    if s == 'waiting_files_selection' and not st['sel']:
        m = match_file(info.get('files'), st['want'], st['hint'])
        if m.get('error'):
            return _rd_fail(st, m['error'], m.get('why') or '')
        st.update(ph='select', name=m['name'])
        return [st, {'do': 'select', 'id': st['id'], 'files': str(m['fileId'])}]
    lim = (C['uncachedCutMs'] if st['sel'] else C['deadCutMs']) if st['cut'] else st['maxWaitMs']
    spent = now - (st['tSel'] if st['cut'] and st['sel'] else st['t0'])
    progress = _int(info.get('progress')) or 0
    if spent >= lim:
        return _rd_fail(st, 'rd_notcached' if st['cut'] else 'timeout', s, {'progress': progress, 'q': s == 'queued'})
    ms = C['pollMs'][st['n']] if st['n'] < len(C['pollMs']) else (C['pollSteadyMs'] if st['cut'] else C['waitPollMs'])
    if ms > lim - spent:
        ms = lim - spent
    st['n'] += 1
    st['ph'] = 'wait'
    return [st, {'do': 'wait', 'ms': ms, 'status': s, 'progress': progress}]


def rd_step(st, ev):
    ev = ev or {}
    if st['ph'] == 'end':
        return [st, {'do': 'fail', 'error': 'error', 'why': 'ended', 'id': st['id'], 'del': False}]
    if ev.get('abort'):
        return _rd_fail(st, 'aborted', str(ev.get('why') or ''))
    err = ev.get('err')
    if err:
        code = str(err.get('code') or rd_error(err.get('rdCode'), err.get('status')))
        if st['via'] == 'owned' and code in LINK_GONE:      # a kept torrent (or its link) that is not there any more
            return _rd_add(st)
        return _rd_fail(st, code, '', {'dead': True} if code == 'rd_removed' else None)
    ok = ev.get('ok')
    if st['ph'] == 'add':
        tid = ok.get('id') if isinstance(ok, dict) else None
        if tid is None or tid == '':
            return _rd_fail(st, 'error', 'add')
        st.update(id=str(tid), mine=True, t0=ev.get('now'), n=0, ph='info')
        return [st, {'do': 'info', 'id': st['id']}]
    if st['ph'] == 'select':
        st.update(sel=True, tSel=ev.get('now'), n=0, ph='poll')
        return [st, {'do': 'info', 'id': st['id']}]
    if st['ph'] == 'wait':
        st['ph'] = 'poll'
        return [st, {'do': 'info', 'id': st['id']}]
    if st['ph'] == 'unres':
        u = ok if isinstance(ok, dict) else {}
        url = str(u.get('download') or '')
        if not url:
            return _rd_fail(st, 'rd_dead', 'no_link')
        st['ph'] = 'end'
        return [st, {'do': 'done', 'id': st['id'], 'link': st['link'], 'url': url, 'name': st['name'],
                     'file': {'name': str(u.get('filename') or ''), 'size': _num(u.get('filesize')), 'mime': str(u.get('mimeType') or '')},
                     'via': st['via'], 'mine': st['mine']}]
    return _rd_info(st, ok, ev.get('now'))


def rd_run(inp, t0, events=None):
    r = rd_start(inp, t0)
    out = [r[1]]
    for ev in events or []:
        r = rd_step(r[0], ev)
        out.append(r[1])
    return out


def rd_drive(io, inp):
    """the requests of one run (blocking). io: call(action) -> answer (raises), sleep(ms), now() (ms), and optional
    on_add(id), on_wait(action) (False = stop), aborted(), err_code(exc) -> a code of the error list | ''.
    -> the last action (done | fail); io['last'] keeps the last exception of a call"""
    r = rd_start(inp, io['now']())
    while True:
        act = r[1]
        if act['do'] in ('done', 'fail'):
            return act
        if io.get('aborted') and io['aborted']():
            ev = {'abort': 1}
        elif act['do'] == 'wait':
            if io.get('on_wait') and io['on_wait'](act) is False:
                ev = {'abort': 1, 'why': 'closed'}
            else:
                io['sleep'](act['ms'])
                ev = {'tick': 1}
        else:
            try:
                d = io['call'](act)
                if act['do'] == 'add' and isinstance(d, dict) and d.get('id') not in (None, '') and io.get('on_add'):
                    io['on_add'](str(d['id']))
                ev = {'ok': d or {}}
            except Exception as exc:  # noqa: BLE001 - every failure of a request is an event of the machine
                io['last'] = exc
                if io.get('aborted') and io['aborted']():
                    ev = {'abort': 1}
                else:
                    ev = {'err': {'code': (io['err_code'](exc) if io.get('err_code') else '') or 'error'}}
        ev['now'] = io['now']()
        r = rd_step(r[0], ev)


def bucket_take(b, now, prio=None):
    if not (now - b['at'] < C['windowMs']):
        b['at'], b['used'] = now, 0
    pct = C['bucketPrePct'] if prio == 'pre' else C['bucketBgPct'] if prio == 'bg' else 0
    if (C['bucketPerMin'] - b['used']) * 100 <= C['bucketPerMin'] * pct:
        return False
    b['used'] += 1
    return True


def bucket_run(ops):
    b = {'at': 0, 'used': 0}
    return [bucket_take(b, o[0], o[1]) for o in ops or []]
