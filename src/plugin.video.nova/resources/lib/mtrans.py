# -*- coding: utf-8 -*-
"""Machine translation without AI, for subtitles that must always exist.

Several free engines, best first; every batch is checked (same number of lines, the target script present) and a
batch an engine fails on goes to the next one, so one blocked or rate-limited service never stops the result:
  1. Google (dict-chrome-ex endpoint)  - batches of lines in one request, the best quality of the free services
  2. Google (gtx endpoint)             - same quality, another endpoint (answers "Sorry" when it throttles an IP)
  3. MyMemory                          - line by line, slower, daily quota
6.7: with a Claude key (use_claude / the claude= argument) Claude goes first - AI quality, batches of numbered
lines - and the free engines above take every batch it fails on (bad key, quota, refusal, missing lines).
The last resort keeps the source line: a subtitle in the original language is better than none.

Standard library + requests only: used by NovaTV on the box AND by the PC subtitle server.
"""
import re
import time

try:
    import requests
except ImportError:          # the server imports this file with its own interpreter
    requests = None

UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36'}
HEB = re.compile(r'[֐-׿]')
MAX_CHARS = 3500             # per request
MAX_LINES = 60


def _ok(src, out, dst):
    if not isinstance(out, list) or len(out) != len(src):
        return False
    if dst in ('iw', 'he'):
        texty = [o for s, o in zip(src, out) if re.search(r'[A-Za-zЀ-ӿ]{3}', s)]
        return not texty or sum(1 for o in texty if HEB.search(o or '')) >= max(1, len(texty) * 0.6)
    return True


def google_dict(lines, src, dst):
    r = requests.post('https://clients5.google.com/translate_a/t',
                      params={'client': 'dict-chrome-ex', 'sl': src or 'auto', 'tl': dst},
                      data=[('q', l) for l in lines], headers=UA, timeout=20)
    r.raise_for_status()
    out = []
    for item in r.json():
        out.append(item[0] if isinstance(item, list) else item)
    return out


def google_gtx(lines, src, dst):
    out = []
    for l in lines:                                      # gtx has no batch form: one line per call
        r = requests.get('https://translate.googleapis.com/translate_a/single',
                         params={'client': 'gtx', 'sl': src or 'auto', 'tl': dst, 'dt': 't', 'q': l},
                         headers=UA, timeout=15)
        r.raise_for_status()
        if r.text.lstrip().startswith('<'):
            raise RuntimeError('google gtx: throttled')
        out.append(''.join(part[0] for part in r.json()[0] if part and part[0]))
    return out


def mymemory(lines, src, dst):
    out = []
    pair = '%s|%s' % ((src if src and src != 'auto' else 'en'), 'he' if dst == 'iw' else dst)
    for l in lines:
        r = requests.get('https://api.mymemory.translated.net/get', params={'q': l[:480], 'langpair': pair},
                         headers=UA, timeout=15)
        r.raise_for_status()
        j = r.json()
        if j.get('quotaFinished'):
            raise RuntimeError('mymemory: daily quota')
        out.append(j['responseData']['translatedText'])
        time.sleep(0.2)
    return out


ENGINES = [('google', google_dict), ('google-gtx', google_gtx), ('mymemory', mymemory)]
CLAUDE = [None]              # a claude.Claude set by use_claude(); None = the free engines only


def _claude_module():
    try:
        from . import claude
    except (ImportError, ValueError):        # loaded as a plain file (the PC server, the tests)
        import claude
    return claude


CONTEXT = [None]             # 6.7.1: an aictx.Context for the title being translated (names, recent lines)


def use_claude(key, model='', provider='claude', have_gemini=False):
    """6.7: Claude becomes the first engine (only when a key is given). Returns the client or None.
    6.7.1: provider (the ai_provider setting): 'gemini' never puts Claude first here, 'auto' only when there is no
    Gemini key (Gemini is the free one), 'claude' always."""
    key = (key or '').strip()
    if provider == 'gemini' or (provider == 'auto' and have_gemini):
        key = ''
    CLAUDE[0] = _claude_module().Claude(key, model) if key else None
    return CLAUDE[0]


SHARED = [None]              # 6.7.2: base address of the PC subtitle server's shared translation cache (None = off)


def use_shared_cache(base):
    """6.7.2: the PC server's /cache (http://PC:8765) - asked before any AI call, filled after one. '' = off."""
    SHARED[0] = (base or '').strip().rstrip('/') or None
    return SHARED[0]


def _prompt_ver():
    try:
        from . import airules
    except ImportError:
        import airules
    return airules.PROMPT_VER


def cache_key(lines, dst):
    """<sha256 of the normalised lines joined by \n, 32 hex>-<lang>-<PROMPT_VER>: the same key web/subs.js builds"""
    import hashlib
    h = hashlib.sha256('\n'.join(lines).encode('utf-8')).hexdigest()[:32]
    return '%s-%s-%s' % (h, (dst or 'iw').lower()[:3], _prompt_ver())


def _cache_get(key, n):
    try:
        r = requests.get('%s/cache/%s' % (SHARED[0], key), timeout=4)
        got = r.json().get('lines') if r.status_code == 200 else None
        return got if isinstance(got, list) and len(got) == n else None
    except Exception:
        return None


def _cache_put(key, lines):
    try:
        requests.put('%s/cache/%s' % (SHARED[0], key), json={'lines': lines}, timeout=4)
    except Exception:
        pass


def use_context(ctx):
    """the aictx.Context of the title (None = no context); Claude reads it and adds each finished batch"""
    CONTEXT[0] = ctx
    return ctx


def claude_engine(client):
    def claude_lines(lines, src, dst):
        if not client.enabled:
            raise RuntimeError('claude: key refused')
        return client.translate(lines, src, dst, context=CONTEXT[0])
    return claude_lines


def _fatal(name, exc):
    """6.7.1: which failures take an engine out for the rest of the job. Claude: only a refused key (a 429 waits,
    a refusal or an overload costs that one batch); the free engines: any failure, as before."""
    if name != 'claude':
        return True
    try:
        return isinstance(exc, _claude_module().BadKey)
    except Exception:
        return True


def engines(claude=None):
    c = claude or CLAUDE[0]
    return ([('claude', claude_engine(c))] if c is not None and c.enabled else []) + ENGINES


def _batches(lines):
    b, n = [], 0
    for l in lines:
        if b and (n + len(l) > MAX_CHARS or len(b) >= MAX_LINES):
            yield b
            b, n = [], 0
        b.append(l)
        n += len(l) + 1
    if b:
        yield b


def translate(lines, src='auto', dst='iw', stats=None, deadline=None, claude=None):
    """lines -> translated lines (same length). stats counts which engine did how many lines."""
    if requests is None:
        raise RuntimeError('requests is not available')
    norm = [l.replace('\n', ' ').strip() for l in lines]
    c = claude or CLAUDE[0]
    key = cache_key(norm, dst) if SHARED[0] and norm and c is not None and c.enabled else None
    if key:                                              # 6.7.2: the PC server's shared cache before any AI call
        hit = _cache_get(key, len(norm))
        if hit is not None:
            if stats is not None:
                stats['cache'] = stats.get('cache', 0) + len(hit)
            return hit
    out, dead, ai = [], set(), 0
    for batch in _batches(norm):
        res = None
        for name, fn in engines(claude):
            if name in dead or (deadline and time.time() > deadline and name not in ('google', 'claude')):
                continue
            try:
                r = fn(batch, src, dst)
                if _ok(batch, r, dst):
                    res = r
                    if stats is not None:
                        stats[name] = stats.get(name, 0) + len(batch)
                    ai += len(batch) if name == 'claude' else 0
                    break
            except Exception as exc:
                if _fatal(name, exc):
                    dead.add(name)                       # blocked / quota: skip it for the rest of this job
        if res is None:                                  # every engine failed: the original is better than nothing
            res = batch
            if stats is not None:
                stats['untranslated'] = stats.get('untranslated', 0) + len(batch)
        out.extend(res)
    if key and ai == len(norm):                          # only a full AI translation is worth sharing
        _cache_put(key, out)
    return out


# ------------------------------------------------------------------ 4.0.8: Hebrew, and only Hebrew
# An engine sometimes hands a line back untranslated (Gemini skips one, Google returns the source, the last resort
# above keeps the original on purpose). The viewer then read a subtitle that jumped between Hebrew and English /
# Russian. Every translated line is checked; a line that is not Hebrew is translated again on its own, and one that
# still is not Hebrew is left out - an AI Hebrew subtitle shows Hebrew only.
def _letters(text):
    heb = len(HEB.findall(text or ''))
    other = sum(1 for ch in (text or '') if ch.isalpha()) - heb
    return heb, max(0, other)


def is_hebrew(text):
    """True for a line a Hebrew reader reads as Hebrew: Hebrew letters, with foreign words (a brand, a name left in
    Latin) at most as many as the Hebrew ones - and for a line with no letters at all (numbers, notes, dashes)."""
    heb, other = _letters(text)
    if not heb:
        return other == 0
    return other <= heb


def hebrew_only(lines, out, src='auto', stats=None, deadline=None, again=None):
    """lines: the source lines, out: their translations -> translations where every line is Hebrew or ''.
    again(line) -> another translation of one line (default: the free engines above, one after the other)."""
    out = list(out) if isinstance(out, list) and len(out) == len(lines) else [''] * len(lines)

    def one(line):
        if deadline and time.time() > deadline:
            return ''
        # with the job's language first, then letting the engine detect it (a film switches languages; the
        # recogniser's guess for the whole film is not always right for one line)
        for lang in ([src, 'auto'] if src and src != 'auto' else ['auto']):
            for name, fn in ENGINES[:2] if lang == 'auto' and src != 'auto' else ENGINES:
                try:
                    r = fn([line], lang, 'iw')
                    if r and is_hebrew(r[0]) and HEB.search(r[0] or ''):
                        return r[0]
                except Exception:
                    continue
        return ''
    again = again or one
    fixed = dropped = 0
    for i, (s, o) in enumerate(zip(lines, out)):
        o = (o or '').strip()
        if is_hebrew(o) and (o or not (s or '').strip()):
            out[i] = o
            continue
        if is_hebrew(s) and HEB.search(s or ''):          # the source line was Hebrew already
            out[i] = s.strip()
            continue
        try:
            new = (again(s.replace('\n', ' ').strip()) or '').strip()
        except Exception:
            new = ''
        if new and is_hebrew(new) and HEB.search(new):
            out[i] = new
            fixed += 1
        else:
            out[i] = ''
            dropped += 1
    if stats is not None and (fixed or dropped):
        stats['retranslated'] = stats.get('retranslated', 0) + fixed
        stats['not_hebrew_dropped'] = stats.get('not_hebrew_dropped', 0) + dropped
    return out


# ------------------------------------------------------------------ subtitle text helpers
TS = re.compile(r'(\d+):(\d\d):(\d\d)[,.](\d{1,3})')


def _sec(t):
    h, m, s, ms = TS.match(t).groups()
    return int(h) * 3600 + int(m) * 60 + int(s) + int(ms.ljust(3, '0')) / 1000.0


def parse_srt(text):
    """SRT or WebVTT -> [{'start','end','text'}]"""
    cues = []
    for block in re.split(r'\n\s*\n', text.replace('\r', '').replace('﻿', '')):
        lines = [l for l in block.split('\n') if l.strip()]
        for i, l in enumerate(lines):
            if '-->' in l:
                a, b = [x.strip().split(' ')[0] for x in l.split('-->')]
                if TS.match(a if a.count(':') == 2 else '00:' + a) and TS.match(b if b.count(':') == 2 else '00:' + b):
                    txt = re.sub(r'<[^>]+>|\{[^}]+\}', '', ' '.join(lines[i + 1:])).strip()
                    if txt:
                        cues.append({'start': _sec(a if a.count(':') == 2 else '00:' + a),
                                     'end': _sec(b if b.count(':') == 2 else '00:' + b), 'text': txt})
                break
    return cues


def unroll(cues):
    """YouTube's automatic captions 'roll': every cue repeats the previous one and adds words, with 10 ms cues in
    between. Keep each sentence once: drop flash cues, merge a cue into the next one that continues it, and
    split the text to at most two lines of ~42 characters."""
    out = []
    for c in cues:
        if c['end'] - c['start'] < 0.2:
            continue
        t = c['text']
        if out:
            prev = out[-1]
            if t.startswith(prev['text']) or prev['text'] in t:
                prev['text'], prev['end'] = t, max(prev['end'], c['end'])
                continue
            words = prev['text'].split()
            for k in range(min(len(words), 12), 0, -1):          # the new cue starts with the old cue's tail
                tail = ' '.join(words[-k:])
                if t.startswith(tail + ' ') or t == tail:
                    t = t[len(tail):].strip()
                    break
            if not t:
                prev['end'] = max(prev['end'], c['end'])
                continue
        out.append({'start': c['start'], 'end': c['end'], 'text': t})
    for a, b in zip(out, out[1:]):                             # no overlap after merging
        a['end'] = min(a['end'], b['start'])
    return [c for c in out if c['end'] - c['start'] >= 0.3]


def ts(sec):
    ms = int(round(sec * 1000))
    return '%02d:%02d:%02d,%03d' % (ms // 3600000, ms // 60000 % 60, ms // 1000 % 60, ms % 1000)


def to_srt(cues, key='he'):
    out = []
    for n, c in enumerate(cues, 1):
        t = c.get(key) or c.get('text') or ''
        if HEB.search(t):
            t = '\n'.join('‫' + x for x in t.split('\n'))        # right-to-left on every player
        out.append('%d\n%s --> %s\n%s\n' % (n, ts(c['start']), ts(c['end']), t))
    return '\n'.join(out)


def translate_cues(cues, src='auto', stats=None, deadline=None, claude=None):
    texts = [c['text'] for c in cues]
    he = hebrew_only(texts, translate(texts, src, 'iw', stats, deadline, **({'claude': claude} if claude else {})), src, stats, deadline)
    return [dict(c, he=h) for c, h in zip(cues, he) if h]          # 4.0.8: Hebrew only - no line in another language
