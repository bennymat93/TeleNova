# -*- coding: utf-8 -*-
"""4יג: "Skip intro" / "Skip recap" / "Next episode" for the Kodi player (the twin of the web player's skip button).

Pure Python (no Kodi modules), used by service.py: the service asks segments() once per playback and then
state(t) every second; the OSD buttons are visible on the Home properties BN.SkipKind / BN.SkipTo (Includes_VideoOsdBN).

Where the times come from, in order:
 1. chapters of the file named Intro / Opening / Recap / Previously / Credits / Outro / End (he/en/ru names too)
 2. learned skips: when the viewer skips by hand inside the first 6 minutes, the range is remembered for the whole
    season (and the show as fallback) and offered from the next episode on.
Record shape (synced with the web, settings key "skips", JSON): {"tv:<tmdb>:s<season>": {"intro": [a, b],
 "recap": [a, b], "credits": <seconds before the end>, "n": <times confirmed>, "ts": <epoch>}} and "tv:<tmdb>"
 for the whole show. Auto-skip is a separate setting ("skip_auto", off by default)."""
import json
import re
import time

KINDS = ('recap', 'intro', 'credits')
_NAMES = {
    'intro': r'\b(?:intro|opening|op|title sequence)\b|פתיח|פתיחה|заставка|вступление|опенинг',
    'recap': r'\b(?:recap|previously)\b|סיכום|בפרקים הקודמים|ранее|в предыдущих',
    'credits': r'\b(?:credits|outro|ending|end|ed)\b|כתוביות סיום|סיום|титры|концовка',
}
LEARN_WINDOW = 360          # a manual seek forward that starts inside the first 6 minutes may be an intro skip
MIN_LEN, MAX_LEN = 15, 180  # an intro is 15 s .. 3 min
LEARN_MIN = 2              # owner rule 03/12: a learned range counts only after it repeated consistently
LEARN_TOL = 2              # ... within this many seconds at both ends
SHOW_TIME = 12              # the button stays this long after the segment starts (then only in the OSD)
# the compact button 1192 opens only over the fullscreen video, OSD closed, no other dialog (it takes the focus)
COMPACT_OK = 'Window.IsActive(fullscreenvideo) + !Window.IsActive(videoosd) + !System.HasModalDialog'


def kind_of(name):
    n = (name or '').strip().lower()
    for k in ('recap', 'intro', 'credits'):
        if re.search(_NAMES[k], n):
            return k
    return None


def from_chapters(chapters, duration):
    """chapters: [(name, start_seconds), ...] sorted -> {kind: [a, b]} (credits run to the end)"""
    out = {}
    ch = sorted([(n, float(s)) for n, s in chapters or []], key=lambda x: x[1])
    for i, (name, start) in enumerate(ch):
        k = kind_of(name)
        if not k or k in out:
            continue
        end = ch[i + 1][1] if i + 1 < len(ch) else float(duration or 0)
        if end > start:
            out[k] = [start, end]
    return out


def chapter_marks(label, duration):
    """Kodi's Player.Chapters (Kodi 20+): the chapter starts as percents "0.00,4.12,..." -> [seconds, ...] sorted.
    Anything unreadable -> []."""
    out = []
    try:
        dur = float(duration or 0)
    except (TypeError, ValueError):
        return []
    if dur <= 0:
        return []
    for p in (label or '').split(','):
        try:
            v = float(p.strip())
        except ValueError:
            continue
        if 0 <= v <= 100:
            out.append(round(dur * v / 100.0, 3))
    return sorted(set(out))


def chapter_state(name, index, marks, duration, episode=False):
    """the playing chapter (Player.ChapterName, 1-based Player.Chapter) -> (kind, seek_to) or (None, None).
    seek_to = the next chapter's start in seconds when Player.Chapters gave the marks, else 'chapter' (the service
    then uses Action(ChapterOrBigStepForward)). Credits of an episode offer 'next' and run to the end."""
    k = kind_of(name)
    if not k:
        return None, None
    if k == 'credits':
        k = 'next' if episode else 'credits'
        try:
            return k, float(duration) if duration and float(duration) > 0 else 'chapter'
        except (TypeError, ValueError):
            return k, 'chapter'
    try:
        i = int(index)
    except (TypeError, ValueError):
        i = 0
    if marks and 1 <= i < len(marks):
        return k, marks[i]
    return k, 'chapter'


def key(tmdb, season=None):
    if not tmdb:
        return ''
    return 'tv:%s' % tmdb + (':s%d' % int(season) if season not in (None, '') else '')


def load(raw):
    try:
        d = json.loads(raw or '{}')
        return d if isinstance(d, dict) else {}
    except ValueError:
        return {}


def dump(db):
    return json.dumps(db, sort_keys=True, separators=(',', ':'))


def web_key(tmdb, season=None):
    """the web player's learned-skip key (skipintro.js lkey): "<tmdb>|<season>" ("<tmdb>|" for no season)"""
    if not tmdb:
        return ''
    return '%s|%s' % (tmdb, '' if season in (None, '') else int(season))


def from_web(rec):
    """a web record {intro: {start, end, n}, at: <ms>} -> the Kodi shape {intro: [a, b], n, ts: <s>}"""
    if not isinstance(rec, dict):
        return None
    x = rec.get('intro')
    if isinstance(x, dict):
        try:
            a, b = float(x.get('start')), float(x.get('end'))
        except (TypeError, ValueError):
            return None
        if not 0 <= a < b:
            return None
        at = rec.get('at') or 0
        ts = int(at / 1000) if isinstance(at, (int, float)) and at > 1e11 else int(at or 0)
        return {'intro': [a, b], 'n': int(x.get('n') or 1), 'ts': ts}
    if isinstance(x, list):
        return rec                          # already the Kodi shape
    return None


def to_web(rec):
    """the Kodi shape -> the web record (so a web device reads what Kodi learned)"""
    v = (rec or {}).get('intro')
    if not (isinstance(v, list) and len(v) == 2):
        return None
    return {'intro': {'start': int(round(v[0])), 'end': int(round(v[1])), 'n': int(rec.get('n', 1))},
            'at': int(rec.get('ts', 0)) * 1000}


def import_web(db, webdb):
    """merges the web 'skip_db' records into the Kodi db (newer wins per Kodi key). Returns True when db changed."""
    changed = False
    for k, v in (webdb or {}).items():
        if not isinstance(k, str) or '|' not in k:
            continue
        tmdb, _, season = k.partition('|')
        if not tmdb.isdigit():              # a web fallback id (imdb 'tt...', a list id): Kodi looks up tmdb ids only
            continue
        rec = from_web(v)
        kk = key(tmdb, season if season.isdigit() else None)
        cur = db.get(kk) if isinstance(db.get(kk), dict) else {}
        if rec and kk and (not cur or int(rec.get('ts', 0)) > int(cur.get('ts', 0))):
            nrec = dict(cur)                # the web knows the intro only: recap / credits learned here stay
            nrec.update(rec)
            if nrec != cur:
                db[kk] = nrec
                changed = True
    return changed


def export_web(db, webdb=None):
    """the web 'skip_db' with the Kodi records added / updated (newer wins), as a new dict"""
    out = dict(webdb or {})
    for k, v in (db or {}).items():
        m = re.match(r'^tv:([^:]+)(?::s(\d+))?$', k)
        rec = to_web(v) if m else None
        if not rec:
            continue
        wk = web_key(m.group(1), m.group(2))
        if wk not in out or int(rec['at']) > int((out.get(wk) or {}).get('at', 0) or 0):
            out[wk] = rec
    return out


def learned(db, tmdb, season, duration):
    """{kind: [a, b]} from the season record, else the show record (Kodi keys, then web keys in the same db)"""
    rec = db.get(key(tmdb, season)) or db.get(key(tmdb)) or         from_web(db.get(web_key(tmdb, season))) or from_web(db.get(web_key(tmdb))) or {}
    out = {}
    try:                                    # owner rule 03/12: not certain until confirmed by repeats -> no button
        if int(rec.get('n', 1)) < LEARN_MIN:
            return out
    except (TypeError, ValueError):
        return out
    for k in ('intro', 'recap'):
        v = rec.get(k)
        if isinstance(v, list) and len(v) == 2 and 0 <= v[0] < v[1]:
            out[k] = [float(v[0]), float(v[1])]
    c = rec.get('credits')
    if isinstance(c, (int, float)) and 0 < c < 900 and duration and duration > c:
        out['credits'] = [float(duration) - c, float(duration)]
    return out


def segments(chapters, duration, db, tmdb, season):
    """chapters win, learned times fill the rest"""
    seg = learned(db, tmdb, season, duration)
    seg.update(from_chapters(chapters, duration))
    return seg


def state(seg, t, has_next=False):
    """what the OSD shows at second t: (kind, seek_to) or (None, None). 'next' = credits of an episode that has one."""
    for k in KINDS:
        v = seg.get(k)
        if v and v[0] <= t < v[1] - 1:
            if k == 'credits':
                return ('next', v[1]) if has_next else ('credits', v[1])
            return k, v[1]
    return None, None


def learn(db, tmdb, season, frm, to, now=None):
    """a manual forward seek frm -> to: remembered as this season's (and the show's) intro when it looks like one.
    Returns True when the record changed."""
    if not tmdb or frm is None or to is None:
        return False
    frm, to = float(frm), float(to)
    if frm > LEARN_WINDOW or not (MIN_LEN <= to - frm <= MAX_LEN):
        return False
    rng = [round(frm, 1), round(to, 1)]
    changed = False
    for k in (key(tmdb, season), key(tmdb)):
        if not k:
            continue
        rec = dict(db.get(k) or {})
        old = rec.get('intro')
        if old and abs(old[0] - rng[0]) <= LEARN_TOL and abs(old[1] - rng[1]) <= LEARN_TOL:
            rec['n'] = int(rec.get('n', 1)) + 1
        else:
            rec['intro'], rec['n'] = rng, 1
        rec['ts'] = int(now if now is not None else time.time())
        db[k] = rec
        changed = True
    return changed


def merge(mine, theirs):
    """sync: the newer record per key wins (same rule as the web)"""
    out = dict(mine or {})
    for k, v in (theirs or {}).items():
        if isinstance(k, str) and '|' in k:     # a web-format record (skipintro.js) synced into the same map
            import_web(out, {k: v})
            continue
        if isinstance(v, dict) and (k not in out or int(v.get('ts', 0)) > int(out[k].get('ts', 0))):
            out[k] = v
    return out


# ---- 9.0: community intro database layer (TheIntroDB, by TMDB id + season + episode) ----
# Verified live 03/12/2026: GET https://api.theintrodb.org/v2/media?tmdb_id=&season=&episode= (public, no key for reads;
# rate limit header x-ratelimit-limit 30 per 10 s) -> {"tmdb_id":1396,"type":"tv","season":1,"episode":2,
# "intro":[{"start_ms":314499,"end_ms":331115}],"credits":[{"start_ms":2848491,"end_ms":null}]}.
# start_ms null = from the media start, end_ms null = to the media end; a kind with no data is omitted.
INTRODB_URL = 'https://api.theintrodb.org/v2/media?tmdb_id=%s&season=%s&episode=%s'
INTRODB_CACHE = {}          # (tmdb, season, episode) -> parsed result, per process
END = 10 ** 7               # "to the media end" when the duration is not known (clamped by the caller)


def _pair(v, duration=0):
    """[a, b] from {'start':a,'end':b} / {'start_ms':..,'end_ms':..} / [a, b]; None when not a valid range.
    start_ms null -> 0 (media start); end_ms null -> duration (or END when unknown)."""
    try:
        if isinstance(v, dict):
            if 'start_ms' in v or 'end_ms' in v:
                a = 0.0 if v.get('start_ms') is None else v['start_ms'] / 1000.0
                b = (duration or END) if v.get('end_ms') is None else v['end_ms'] / 1000.0
            else:
                a = v.get('start', v.get('start_sec'))
                b = v.get('end', v.get('end_sec'))
        elif isinstance(v, (list, tuple)) and len(v) == 2:
            a, b = v
        else:
            return None
        a, b = float(a), float(b)
    except (TypeError, ValueError):
        return None
    return [a, b] if 0 <= a < b else None


def _same(v, want):
    """True when the answer does not name the field, or names exactly the wanted value"""
    if v is None or want is None:
        return True
    try:
        return int(v) == int(want)
    except (TypeError, ValueError):
        return str(v) == str(want)


def from_introdb(data, duration=0, tmdb=None, season=None, episode=None):
    """tolerant parser of a TheIntroDB answer -> {kind: [a, b]} (only ranges of plausible length).
    Owner rule 03/12: only an EXACT episode match counts - an answer that names another show / season / episode,
    a list of several candidates, or a show-level (episode-less) entry when an episode was asked gives {}."""
    out = {}
    if isinstance(data, list):
        if len(data) != 1 or not isinstance(data[0], dict):
            return out                      # several candidates (or none): not certain
        data = data[0]
    if not isinstance(data, dict):
        return out
    if isinstance(data.get('data'), (dict, list)):
        return from_introdb(data['data'], duration, tmdb, season, episode)
    if not (_same(data.get('tmdb_id', data.get('tmdb')), tmdb) and _same(data.get('season', data.get('season_number')), season)
            and _same(data.get('episode', data.get('episode_number')), episode)):
        return out
    if episode is not None and data.get('episode', data.get('episode_number', 0)) is None:
        return out
    for k, names in (('intro', ('intro', 'opening')), ('recap', ('recap',)), ('credits', ('credits', 'outro'))):
        for n in names:
            v = data.get(n)
            if isinstance(v, list) and v and isinstance(v[0], (dict, list)) and not isinstance(v[0], (int, float)):
                v = v[0]
            p = _pair(v, duration)
            if not p:
                continue
            if k != 'credits' and not (MIN_LEN <= p[1] - p[0] <= MAX_LEN):
                continue
            if k == 'credits' and duration and p[1] > duration + 5:
                continue
            out[k] = p
            break
    return out


def fetch_introdb(tmdb, season, episode, get):
    """get(url) -> parsed JSON or None (injected so tests need no network). {} on any failure.
    Results (also empty ones) are cached per episode for this process."""
    if not tmdb or not season or not episode:
        return {}
    try:
        key = (str(tmdb), int(season), int(episode))
    except (TypeError, ValueError):
        return {}
    if key in INTRODB_CACHE:
        return dict(INTRODB_CACHE[key])
    try:
        res = from_introdb(get(INTRODB_URL % key), 0, key[0], key[1], key[2])
    except Exception:
        return {}                           # network error: not cached, may retry next time
    INTRODB_CACHE[key] = res
    return dict(res)


# ---- 9.0.x: shared intro store (TeleNova helper; GET/PUT <helper>/intro/<key>, JSON {s, e, kind, conf}) ----
# Feature flag: the route may not exist yet. The first 404 turns the store off for this process (store_on()).
STORE = {'on': True}
CERTAIN = ('chapters', 'introdb', 'fingerprint', 'learned', 'youtube')   # conf values that count as certain


def store_key(tmdb, season, episode=None):
    if not tmdb or not season:
        return ''
    return 'tv-%s-s%d' % (tmdb, int(season)) + ('-e%d' % int(episode) if episode else '')


def from_store(rec, duration=0):
    """one store record -> {kind: [s, e]} only when its conf is a certain source; {} otherwise"""
    if not isinstance(rec, dict) or rec.get('conf') not in CERTAIN:
        return {}
    kind = rec.get('kind') or 'intro'
    if kind not in KINDS:
        return {}
    p = _pair([rec.get('s'), rec.get('e')])
    if not p:
        return {}
    if kind != 'credits' and not (MIN_LEN <= p[1] - p[0] <= MAX_LEN):
        return {}
    if duration and p[1] > duration + 5:
        return {}
    return {kind: p}


def to_store(kind, rng, conf):
    """the PUT body; None for anything that is not certain (never share a guess)"""
    if conf not in CERTAIN or kind not in KINDS or not _pair(rng):
        return None
    return {'s': round(float(rng[0]), 1), 'e': round(float(rng[1]), 1), 'kind': kind, 'conf': conf}


def store_get(helper, k, get, duration=0):
    """get(url) -> (status, parsed JSON). {} when off, on 404 (and then off), or on any failure"""
    if not STORE['on'] or not helper or not k:
        return {}
    try:
        status, data = get('%s/intro/%s' % (helper.rstrip('/'), k))
    except Exception:
        return {}
    if status == 404 and not (isinstance(data, dict) and data.get('miss')):
        STORE['on'] = False                 # the route is not deployed: flag off
        return {}
    if status != 200:
        return {}
    out = {}
    for rec in (data if isinstance(data, list) else [data]):
        out.update(from_store(rec, duration))
    return out


def store_put(helper, k, kind, rng, conf, put):
    """put(url, body) -> status. False when off / not certain / failed; a 404 turns the flag off"""
    body = to_store(kind, rng, conf)
    if not STORE['on'] or not helper or not k or body is None:
        return False
    try:
        status = put('%s/intro/%s' % (helper.rstrip('/'), k), body)
    except Exception:
        return False
    if status == 404:
        STORE['on'] = False
        return False
    return 200 <= int(status) < 300
