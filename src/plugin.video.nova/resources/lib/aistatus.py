# -*- coding: utf-8 -*-
"""6.7.3: ONE status of the AI subtitles of the playing video, shared by the service (writer) and the BN subtitle
window / player menus (readers). Pure Python, no Kodi imports: the whole module is unit-tested (qa/t_aistatus.py).

Window(Home).Property(NovaTV.AISubs) holds pack(...) - JSON {phase, pct, provider, ready_min, stage, err, mode, bg}
(bg = made in the background while a subtitle the viewer has / chose keeps showing):
  finding      the job was handed to the server, nothing is known yet
  translating  the server works (stage says what: source / transcribe / translate ...)
  waiting      the server does not answer right now (the job continues when it is back)
  failed       hard failure: err holds the real reason; the menu row offers a retry
An empty property = nothing is running (idle / done)."""
import io
import json
import os
import re
import time

LI = {'he': 0, 'en': 1, 'ru': 2}
ACTIVE = ('finding', 'translating', 'waiting')
PHASES = ACTIVE + ('failed',)

TEXT = {
    'ai': ('כתוביות AI', 'AI subtitles', 'ИИ-субтитры'),
    'mt': ('תרגום אוטומטי', 'Automatic translation', 'Автоперевод'),
    'make': ('יצירת כתוביות AI בעברית', 'Make Hebrew AI subtitles', 'Создать ИИ-субтитры на иврите'),
    'saved': ('הפעל את כתוביות ה-AI שנוצרו', 'Turn on the AI subtitles made for this video', 'Включить созданные ИИ-субтитры'),
    'now': ('מוצגת עכשיו', 'showing now', 'сейчас'),
    'ready': ('מוכנות - לחץ להצגה', 'ready - press to show', 'готовы - нажмите, чтобы показать'),
    'finding': ('פונה לשרת ה-AI…', 'Contacting the AI server…', 'Обращаюсь к серверу ИИ…'),
    'waiting': ('שרת ה-AI לא עונה - ממתין', 'The AI server does not answer - waiting', 'Сервер ИИ не отвечает - жду'),
    'failed': ('נכשל: %s', 'failed: %s', 'ошибка: %s'),
    'retry': ('לחץ לנסות שוב', 'press to retry', 'нажмите, чтобы повторить'),
    'busy': ('בהכנה', 'In progress', 'Готовится'),
    'mins': ('%d דק׳ מוכנות', '%d min ready', 'готово %d мин'),
    'unknown': ('סיבה לא ידועה', 'unknown reason', 'причина неизвестна'),
    # the server's "stage" words (kodi-build/server/nova_subs.py)
    'st_queued': ('בתור', 'queued', 'в очереди'),
    'st_probe': ('בודק את הסרטון', 'checking the video', 'проверяю видео'),
    'st_source': ('מחפש כתובית מקור', 'looking for a source subtitle', 'ищу исходные субтитры'),
    'st_captions': ('כתוביות מהמקור', 'captions from the source', 'субтитры из источника'),
    'st_cache': ('תרגום שמור', 'saved translation', 'сохранённый перевод'),
    'st_transcribe': ('מתמלל את הדיבור', 'transcribing the speech', 'расшифровываю речь'),
    'st_translate': ('מתרגם לעברית', 'translating to Hebrew', 'перевожу на иврит'),
    'st_ahead': ('מוכן קדימה', 'ready ahead', 'готово вперёд'),
    'st_paused': ('בהמתנה לצפייה', 'paused until you watch on', 'пауза до продолжения просмотра'),
    'st_stopped': ('נעצר', 'stopped', 'остановлено'),
    'st_done': ('הושלם', 'complete', 'готово'),
}
PROVIDERS = {'claude': 'Claude', 'anthropic': 'Claude', 'gemini': 'Gemini', 'google': 'Google Translate',
             'gtx': 'Google Translate', 'mt': 'Google Translate', 'whisper': 'Whisper'}


def _li(lang):
    return lang if isinstance(lang, int) else LI.get(lang, 1)


def tx(key, lang):
    row = TEXT.get(key)
    return row[_li(lang)] if row else key


def pack(phase, pct=0, provider='', ready_min=0, stage='', err='', mode='ai', bg=False):
    """-> the property text; '' for an unknown / idle phase"""
    if phase not in PHASES:
        return ''
    try:
        pct = max(0, min(100, int(pct or 0)))
    except (TypeError, ValueError):
        pct = 0
    try:
        ready_min = max(0, int(ready_min or 0))
    except (TypeError, ValueError):
        ready_min = 0
    return json.dumps({'phase': phase, 'pct': pct, 'provider': str(provider or '')[:40], 'ready_min': ready_min,
                       'stage': str(stage or '')[:60], 'err': clean_err(err), 'mode': mode or 'ai', 'bg': bool(bg)},
                      ensure_ascii=False, sort_keys=True)


def parse(text):
    """the property -> dict, or None when nothing runs. Text of an older service (plain words) reads as 'translating'."""
    text = (text or '').strip()
    if not text:
        return None
    if text.startswith('{'):
        try:
            st = json.loads(text)
        except ValueError:
            st = None
        if isinstance(st, dict) and st.get('phase') in PHASES:
            st.setdefault('pct', 0)
            st.setdefault('provider', '')
            st.setdefault('ready_min', 0)
            st.setdefault('stage', '')
            st.setdefault('err', '')
            return st
        return None
    return {'phase': 'translating', 'pct': 0, 'provider': '', 'ready_min': 0, 'stage': '', 'err': '', 'plain': text}


def clean_err(err):
    """one readable line out of whatever the server / an exception said; never a key, a URL query or a traceback"""
    text = u'%s' % (err or '')
    text = text.strip().splitlines()[-1].strip() if text.strip() else ''
    text = re.sub(r'(https?://[^\s?]+)\?\S+', r'\1', text)                     # no query strings (tokens live there)
    text = re.sub(r'(?i)\b(key|token|api[_-]?key|authorization)\b\s*[=:]\s*\S+', r'\1=…', text)
    text = re.sub(r'\b(sk-ant-|AIza)[\w-]{8,}', u'…', text)
    return text[:140]


def stage_key(stage):
    """'translate 00:12:30' -> ('translate', '00:12:30'); an unknown word -> ('', '')"""
    parts = (stage or '').strip().split(None, 1)
    word = parts[0].lower() if parts else ''
    if 'st_' + word not in TEXT:
        return '', ''
    return word, (parts[1].strip() if len(parts) > 1 else '')


def stage_text(stage, lang):
    word, at = stage_key(stage)
    if not word:
        return ''
    return tx('st_' + word, lang) + (' %s' % at if at else '')


def provider_name(provider):
    p = (provider or '').strip()
    low = p.lower()
    for k in sorted(PROVIDERS):
        if low.startswith(k):
            return PROVIDERS[k]
    return p


def from_server(st, mode='ai'):
    """the server's job info -> pack(...) arguments (dict). state 'error' -> failed; everything else is work going on"""
    st = st or {}
    ready = 0
    try:
        ready = float(st.get('ready_until') or 0)
    except (TypeError, ValueError):
        pass
    ready_min = int(ready // 60) if 0 < ready < 1e8 else 0
    if st.get('state') == 'error':
        return {'phase': 'failed', 'pct': st.get('progress', 0), 'provider': st.get('engine', ''), 'ready_min': ready_min,
                'stage': st.get('stage', ''), 'err': st.get('error', ''), 'mode': mode}
    return {'phase': 'translating', 'pct': st.get('progress', 0), 'provider': st.get('engine', ''), 'ready_min': ready_min,
            'stage': st.get('stage', ''), 'err': '', 'mode': mode}


def text(st, lang, retry=False):
    """the status line the viewer reads (menu row, toast, skin label); '' when nothing runs"""
    if not st:
        return ''
    phase = st.get('phase')
    if phase == 'failed':
        line = tx('failed', lang) % (st.get('err') or tx('unknown', lang))
        return line + (u' · ' + tx('retry', lang) if retry else '')
    if st.get('plain'):
        return st['plain']
    if phase == 'finding':
        return tx('finding', lang)
    bits = []
    if phase == 'waiting':
        bits.append(tx('waiting', lang))
    else:
        bits.append(stage_text(st.get('stage'), lang) or tx('st_translate', lang))
    name = provider_name(st.get('provider'))
    if name:
        bits.append(name)
    bits.append('%d%%' % int(st.get('pct') or 0))
    if int(st.get('ready_min') or 0) > 0:
        bits.append(tx('mins', lang) % int(st['ready_min']))
    return u' · '.join(bits)


OWN_NAMES = ('BN AI', 'BN auto')      # the service's own track: AI, and machine translation (mode 'mt')


def is_ai_track(t):
    """a track the service itself made - in BOTH modes: 'BN AI' and 'BN auto' (machine translation, no AI)"""
    name = (t or {}).get('name') or ''
    return any(n in name for n in OWN_NAMES) or name.startswith('ai_')


def is_mt_track(t):
    return 'BN auto' in ((t or {}).get('name') or '')


def same_path(a, b):
    if not a or not b:
        return False
    return os.path.normcase(os.path.normpath(a)) == os.path.normcase(os.path.normpath(b))


def slot_path(ai_dir, filename, loaded):
    """where the next part of a job is written. Kodi keys an external subtitle by its path and does not re-read a
    path it already holds open, so there are two folders (0 / 1) and the next part ALWAYS goes to the one Kodi did
    not load last (`loaded` = NovaTV.AILoaded, kept across flows and set by whoever called setSubtitles).
    A part that only waits in the menu overwrites that same file again - nothing was loaded, nothing flips."""
    first = os.path.join(ai_dir, '0', filename)
    return os.path.join(ai_dir, '1', filename) if same_path(first, loaded) else first


def is_pending(saved, loaded):
    """the newest file of the job (NovaTV.AISrt) is not the one Kodi holds (NovaTV.AILoaded): a track that is
    listed shows an OLDER part, so the AI row must load the file instead of switching to that track"""
    return bool(saved) and not same_path(saved, loaded)


def may_restore(switched, left, showing_index, ai_index, enabled, showing_name=''):
    """a hard failure puts the previous subtitle back ONLY while the AI track is still what is on screen:
    never after the viewer picked another subtitle / switched subtitles off meanwhile (his choice stays)."""
    if not switched or left or not enabled or showing_index is None:
        return False
    return (ai_index is not None and showing_index == ai_index) or is_ai_track({'name': showing_name})


def human_choice(win, playing, shows_path, show):
    """the viewer picked a human subtitle / none - in ANY menu (BN subtitle window, the player's Subtitles menu):
    the parts of a running AI job wait in the BN subtitle window instead of taking the screen back, and the show is
    no longer an "AI subtitles" show. win = Window(10000) (or a fake)."""
    win.clearProperty('NovaTV.AIPick')
    win.setProperty('NovaTV.AIForgot', playing or '')
    try:
        return forget(shows_path, show)
    except Exception:
        return False


def ai_row(ts, enabled, st, saved, lang, ai_index=None, pending=False):
    """THE single AI row of the BN subtitle window -> (label, action, marked).
    ts = [{index, name, current}], st = parse(property), saved = an AI file of this video exists on disk,
    ai_index = the track the service loaded last (two tracks can carry the same name for a moment).
    pending = the newest file (saved) was never loaded into Kodi - the listed AI track is an older part.
    action: ('ai', None) start / retry, ('track', index) show the AI track, ('load', None) load the saved file,
            ('noop', None) nothing to do but watch the status."""
    ai = [t for t in (ts or []) if is_ai_track(t)]
    cur = next((t for t in ai if t.get('current')), None)
    best = cur or next((t for t in ai if t.get('index') == ai_index), None) or (ai[-1] if ai else None)
    on_now = bool(cur) and bool(enabled)
    phase = (st or {}).get('phase')
    head = u'[COLOR FFE8BE5A][B]AI[/B][/COLOR]'
    what = tx('mt' if (best and is_mt_track(best)) or (st or {}).get('mode') == 'mt' else 'ai', lang)
    pending = bool(pending and saved)
    if phase == 'failed':
        return (u'%s  ·  [COLOR FFFF6B6B]%s[/COLOR]' % (head, text(st, lang, retry=True)), ('ai', None), False)
    if phase in ACTIVE:
        # the viewer asked for AI: the mark moves here at once, before the first line. Made in the background (a
        # Hebrew subtitle from elsewhere is showing): the status only, the mark stays on what really shows.
        marked = on_now or not st.get('bg')
        label = (u'[COLOR limegreen]●[/COLOR] %s  ·  %s' if marked else u'%s  ·  %s') % (head, text(st, lang))
        if pending and not on_now:
            return (label, ('load', None), marked)      # the listed track is an older part: load the newest file
        if best and not on_now:
            return (label, ('track', best['index']), marked)
        if saved and not best:
            return (label, ('load', None), marked)
        return (label, ('noop', None), marked)
    if pending and ai:
        # the job ended / went on while its parts waited in this window: the complete file was never loaded
        return ((u'[COLOR limegreen]●[/COLOR] %s  ·  %s  ·  %s' if on_now else u'%s  ·  %s  ·  %s')
                % (head, what, tx('ready', lang)), ('load', None), on_now)
    if on_now:
        return (u'[COLOR limegreen]●[/COLOR] %s  ·  %s   [COLOR grey](%s)[/COLOR]' % (head, what, tx('now', lang)),
                ('ai', None), True)
    if best:
        return (u'%s  ·  %s  ·  %s' % (head, what, tx('ready', lang)), ('track', best['index']), False)
    if saved:
        return (u'%s  ·  [B]%s[/B]' % (head, tx('saved', lang)), ('load', None), False)
    return (u'%s  ·  [COLOR FFE8BE5A][B]%s[/B][/COLOR]' % (head, tx('make', lang)), ('ai', None), False)


def build(ts, enabled, st, saved, lang, track_label, words, ai_index=None, pending=False, ai_first=False):
    """every row of the BN subtitle window -> (rows, acts, preselect).
    track_label(t, enabled) draws a normal track; words = {'none','off','on','search','delay'} already translated.
    The AI tracks are folded into the one AI row, which is preselected whenever AI is what the viewer has / asked for;
    otherwise the showing track is. ai_first (11.14.0: AI is the preferred subtitle source):
    the AI row opens the list, above the tracks."""
    ts = ts or []
    rows, acts, pre = [], [], None
    plain = [t for t in ts if not is_ai_track(t)]
    label, act, marked = ai_row(ts, enabled, st, saved, lang, ai_index, pending)
    busy = marked and (st or {}).get('phase') in ACTIVE
    for t in plain:
        # while AI is being made the mark is on the AI row alone - the old track keeps showing until the first lines
        rows.append(track_label(t, enabled and not busy))
        acts.append(('track', t['index']))
        if t.get('current') and enabled and not marked:
            pre = len(rows) - 1
    if not ts:
        rows.append(u'[COLOR grey]%s[/COLOR]' % words['none'])
        acts.append(('noop', None))
    rows.append(label)
    acts.append(act)
    ai_at = len(rows) - 1
    if marked or (st or {}).get('phase') == 'failed':
        pre = ai_at
    if ts:
        rows.append(words['off'] if enabled else words['on'])
        acts.append(('toggle', None))
    rows.append(words['search'])
    acts.append(('search', None))
    if ts:
        rows.append(words['delay'])
        acts.append(('delay', None))
    if ai_first and ai_at:              # 11.14.0: the preferred source is listed first
        rows.insert(0, rows.pop(ai_at))
        acts.insert(0, acts.pop(ai_at))
        if pre is not None:
            pre = 0 if pre == ai_at else (pre + 1 if pre < ai_at else pre)
        ai_at = 0
    return rows, acts, (pre if pre is not None else 0), ai_at


# ------------------------------------------------------------------ 11.14.0: the preferred subtitle source
# setting subs_pref_source of plugin.video.nova (settings > Subtitles): Automatic / Human (downloaded) / AI /
# Machine translation. It was shown and read by nothing (owner: wire it up). The preferred source is tried first at
# the start of a video and listed first in the subtitle menus. A Hebrew track inside the video still ends the search
# (it is the video's own subtitle), and a subtitle the viewer picks by hand always wins.
PREF = ('auto', 'human', 'ai', 'mt')


def pref_source(value):
    """the stored enum ('0'..'3', '' = never set) -> 'auto' | 'human' | 'ai' | 'mt'"""
    try:
        i = int(str(value if value is not None else '').strip() or 0)
    except ValueError:
        return 'auto'
    return PREF[i] if 0 <= i < len(PREF) else 'auto'


def waits_for_human(pref):
    """the automatic start gives human (downloaded) subtitles their seconds (ai_wait) before AI, and a human subtitle
    that showed first keeps the screen - unless AI / machine translation is the preferred source"""
    return pref not in ('ai', 'mt')


def start_mode(pref, pressed='', forced=False):
    """the mode of the subtitle server's job: a press in the menus says it ('ai' / 'mt'); an automatic start makes
    machine translation when that is the preferred source, else AI"""
    if pressed:
        return pressed
    return 'mt' if (pref == 'mt' and not forced) else 'ai'


def stored_order(pref):
    """the groups of stored subtitle files in the picker: dl = downloaded (human), auto = machine translation, ai"""
    return {'ai': ('ai', 'dl', 'auto'), 'mt': ('auto', 'dl', 'ai')}.get(pref, ('dl', 'auto', 'ai'))


def ai_listed_first(pref):
    """AI is the preferred source: the AI row opens the BN subtitle window and the AI entry comes before "download"
    in the Subtitles menu (machine translation is what that "download" entry falls back to: it stays first)"""
    return pref == 'ai'


# ------------------------------------------------------------------ the service's decisions (pure, unit-tested)
def auto_stays_forced(ai_possible, server_up):
    """a remembered show ("AI for this show") starts AI by itself ONLY when AI can really be made right now:
    the video is readable by the server and the server answers (server_up = callable, asked only when needed).
    False -> the flow drops to the normal order (embedded Hebrew, burned-in check, human subtitles) and says nothing."""
    if not ai_possible:
        return False
    try:
        return bool(server_up())
    except Exception:
        return False


def keeps_choice(forced, other, chosen, left, picked):
    """True = a new AI part is NOT put on screen: it waits in the BN subtitle window.
    picked = the viewer pressed the AI row (his last word: AI) -> every new part is loaded;
    left   = the viewer picked a human subtitle / switched subtitles off after AI started -> kept, pressed or not;
    other / chosen = Hebrew from another source showed first / a subtitle was chosen by hand (automatic flow only)."""
    if picked:
        return False
    if left:
        return True
    return bool(not forced and (other or chosen))


def may_remember(forced, auto, mode, done, left, show):
    """"AI for this show" is written once per video, for a press (not a remembered start, not machine translation),
    and never after the viewer went back to a human subtitle / none on this very video"""
    return bool(forced and not auto and mode != 'mt' and not done and not left and show_key(show))


def menu_row(st, lang):
    """the status row of the player's Subtitles menu -> (kind, text) or None when nothing is to be said.
    kind 'busy' = work going on (text carries the "in progress" prefix); 'failed' = the reason + "press to retry"."""
    if not st:
        return None
    if st.get('phase') == 'failed':
        return ('failed', text(st, lang, retry=True))
    if st.get('phase') in ACTIVE:
        return ('busy', u'%s: %s' % (tx('busy', lang), text(st, lang)))
    return None


def redraw_due(sig_changed, row_changed, age, every=5.0):
    """the BN subtitle window is a Kodi select dialog: it keeps its OWN copy of the rows, so a changed text reaches
    the screen only by closing and drawing the list again. Rows / actions changed -> at once; only the live AI
    status changed -> at most once per `every` seconds (the service polls the server every 5 s)."""
    return bool(sig_changed or (row_changed and age >= every))


# ------------------------------------------------------------------ "AI for this show": remembered per series
KEEP = 200


def show_key(title):
    return re.sub(r'\s+', ' ', (title or '').strip().lower())[:120]


def _read(path):
    try:
        with io.open(path, encoding='utf-8') as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except (OSError, IOError, ValueError):
        return {}


def _write(path, data):
    folder = os.path.dirname(path)
    if folder and not os.path.isdir(folder):
        os.makedirs(folder)
    tmp = path + '.tmp'
    with io.open(tmp, 'w', encoding='utf-8') as f:
        f.write(json.dumps(data, ensure_ascii=False))
    try:
        os.replace(tmp, path)
    except OSError:
        if os.path.exists(path):
            os.remove(path)
        os.rename(tmp, path)


def remembered(path, title):
    key = show_key(title)
    return bool(key) and key in _read(path)


def remember(path, title, now=None):
    """the viewer asked for AI on an episode of this show: the next episodes start with AI by themselves"""
    key = show_key(title)
    if not key:
        return False
    data = _read(path)
    data[key] = {'at': int(now if now is not None else time.time())}
    if len(data) > KEEP:
        for old in sorted(data, key=lambda k: (data[k] or {}).get('at', 0))[:len(data) - KEEP]:
            del data[old]
    _write(path, data)
    return True


def forget(path, title):
    """the viewer picked another subtitle / switched subtitles off: the show goes back to the normal order"""
    key = show_key(title)
    data = _read(path)
    if not key or key not in data:
        return False
    del data[key]
    _write(path, data)
    return True
