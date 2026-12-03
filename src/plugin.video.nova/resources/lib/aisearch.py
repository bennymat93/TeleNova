# -*- coding: utf-8 -*-
"""V7.1 (4ז): AI search on Kodi - the twin of web/aisearch.js (Python 3.8).

Types: text (the old search), desc, actor, image, clip (link), quote, similar, mood (no sound / mic on Kodi).
Every title the AI names is checked against TMDb: a title that does not exist is never listed.
Pure helpers (no Kodi needed, tested by src/qa/t_aisearch.py against the JS): parse_clip_link, norm, sim, nums_agree,
score, pick_hit, verify(cands, tmdb_fn, scope), parse_json, validate, clamp_mood, caption_of, prompt(mode, q, lang).
Kodi parts: pick_mode(heading), run(handle, mode, q, media_item), route(handle, p, media_item).
Hard rules: public oEmbed only (no private social APIs), never a face identification, keys never logged.
"""
import json
import math
import re
import unicodedata

try:
    from urllib.parse import urlparse, parse_qs, quote
except ImportError:                                   # pragma: no cover
    from urlparse import urlparse, parse_qs          # noqa
    from urllib import quote                         # noqa

MODES = ['text', 'desc', 'actor', 'image', 'clip', 'quote', 'similar', 'mood']
PROMPT_VER = 'find1'
SHOW_MIN, HI = 0.35, 0.7
BROWSE_MASK = '.jpg|.jpeg|.png|.webp|.heic|.heif|.gif|.bmp|.tif|.tiff|.avif|.jxl|.ico|.dng|.cr2|.nef|.arw|.psd'
MAX_FILE = 20 * 1024 * 1024
# a copy of web/data/ai_models.json (t_aisearch.py checks they agree)
MODELS = {
    'gemini_live': ['gemini-flash-lite-latest', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-latest', 'gemini-3.8-flash'],
    'gemini_quality': ['gemini-flash-latest', 'gemini-3.8-flash', 'gemini-flash-lite-latest', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'],
    'claude_fast': 'claude-haiku-5-5', 'claude_whole': 'claude-sonnet-5-5',
}
# PROMPTS-BEGIN (byte-identical to web/aisearch.js)
PROMPTS = {
    "rules": "You identify real, released films and TV series. Never invent a title: return fewer candidates, or none, rather than guess. Answer with JSON only, no prose and no code fences, in exactly this shape: {\"candidates\":[{\"title\":\"\",\"original_title\":\"\",\"year\":null,\"type\":\"movie\",\"season\":null,\"episode\":null,\"evidence\":\"\",\"conf\":0.5}],\"clarify\":[]}. type is movie or tv. year is the first release year or null. conf is 0 to 1. evidence is one short line in the answer language. At most 10 candidates, best first. clarify holds up to 3 short follow-up questions when the input is too vague.",
    "desc": "The user describes a film or series from memory (plot, scene, characters, place, era). Name the titles it most likely is.",
    "quote": "The user gives a line of dialogue, maybe misremembered or translated. Name the film or series where this line is said.",
    "image": "The image is a still, a screenshot, a poster or a photo of a screen. Identify the film or series from visible context only: on-screen text, titles, logos, captions, set, costume, props and the scene. Never identify or name a real person from their face, and do not name any person who is visible. If it is a series and the scene suggests it, add season and episode.",
    "clip": "The input is a short video clip (frames, sound, or a link) and any caption that came with it. Identify the film or series it is taken from, using visible text, logos, the scene, dialogue and music. Never identify or name a real person from their face.",
    "audio": "The audio is dialogue, a theme tune, a song or someone humming. Identify the film or series it comes from.",
    "actor": "Write the most likely English spelling of this actor's or actress's name as used on TMDb. Answer with JSON only: {\"name\":\"\"}.",
    "mood": "Turn the user's wish into discover filters. Answer with JSON only: {\"type\":\"movie\",\"with_genres\":[],\"without_genres\":[],\"runtime_lte\":null,\"year_gte\":null,\"year_lte\":null,\"vote_average_gte\":null,\"original_language\":null}. Genres are English TMDb genre names. type is movie or tv. original_language is an ISO 639-1 code or null."
}
# PROMPTS-END
LANG_NAME = {'he': 'Hebrew', 'en': 'English', 'ru': 'Russian'}

S = {
    'mode': ('סוג חיפוש', 'Search type', 'Тип поиска'),
    'm_text': ('טקסט', 'Text', 'Текст'),
    'm_desc': ('תיאור חופשי', 'Describe it', 'Описание'),
    'm_actor': ('שחקן / שחקנית', 'Actor / actress', 'Актёр / актриса'),
    'm_image': ('תמונה', 'Image', 'Изображение'),
    'm_clip': ('קישור לקטע וידאו', 'Clip link', 'Ссылка на клип'),
    'm_quote': ('ציטוט', 'Quote', 'Цитата'),
    'm_similar': ('דומה ל...', 'Similar to…', 'Похожее на…'),
    'm_mood': ("מצב רוח / ז'אנר", 'Mood / genre', 'Настроение / жанр'),
    'ph_desc': ('תארו את הסרט או הסדרה', 'Describe the film or series', 'Опишите фильм или сериал'),
    'ph_actor': ('שם השחקן או השחקנית', "Actor's or actress's name", 'Имя актёра или актрисы'),
    'ph_quote': ('משפט שנאמר בסרט או בסדרה', 'A line said in the film or series', 'Фраза из фильма или сериала'),
    'ph_clip': ('קישור (TikTok, YouTube, X, Vimeo...)', 'A link (TikTok, YouTube, X, Vimeo…)', 'Ссылка (TikTok, YouTube, X, Vimeo…)'),
    'ph_similar': ('שם של סרט או סדרה שאהבתם', 'A film or series you liked', 'Фильм или сериал, который вам понравился'),
    'ph_mood': ('למשל: קומדיה קלילה למשפחה', 'e.g. a light family comedy', 'например: лёгкая семейная комедия'),
    'pick_image': ('בחרו תמונה', 'Choose a picture', 'Выберите изображение'),
    'working': ('מזהה...', 'Identifying…', 'Определяем…'),
    'checking': ('בודק מול מאגר הסרטים...', 'Checking against the film database…', 'Сверяем с базой фильмов…'),
    'none': ('לא נמצאה התאמה בטוחה. נסו להוסיף עוד פרט (שנה, שחקן, מקום).', 'No confident match. Add one more detail (year, actor, place).',
             'Нет уверенного совпадения. Добавьте ещё одну деталь (год, актёр, место).'),
    'need_key': ('חיפוש זה צריך מפתח AI ‏(Gemini או Claude) – הגדרות > AI', 'This search needs an AI key (Gemini or Claude) – Settings > AI',
                 'Для этого поиска нужен ключ ИИ (Gemini или Claude) – Настройки > ИИ'),
    'need_gem': ('תמונות וקטעי וידאו מזוהים כאן רק עם מפתח Gemini', 'Pictures and clips need a Gemini key here', 'Здесь для изображений и клипов нужен ключ Gemini'),
    'need_tmdb': ('חיפוש זה צריך מפתח TMDb (הגדרות)', 'This search needs a TMDb key (Settings)', 'Для этого поиска нужен ключ TMDb (Настройки)'),
    'too_big': ('הקובץ גדול מדי (עד 20 MB)', 'The file is too large (up to 20 MB)', 'Файл слишком большой (до 20 МБ)'),
    'bad_file': ('הקובץ ריק או פגום. נסו קובץ אחר.', 'The file is empty or damaged. Try another one.', 'Файл пустой или повреждён. Попробуйте другой.'),
    'fmt_no': ('את הסוג הזה (%s) אי אפשר לפתוח כאן. נסו באתר או באפליקציה, או צילום מסך.', "This type (%s) can't be opened here. Try the site or the app, or a screenshot.",
               'Этот тип (%s) здесь не открывается. Попробуйте сайт или приложение, или снимок экрана.'),
    'link_bad': ('זה לא נראה כמו קישור לסרטון', "That doesn't look like a video link", 'Это не похоже на ссылку на видео'),
    'link_private': ('אי אפשר לקרוא את הסרטון (פרטי או חסום). נסו צילום מסך.', "The video can't be read (private or blocked). Try a screenshot.",
                     'Видео недоступно (закрыто или заблокировано). Попробуйте снимок экрана.'),
    'credits': ('הסרטים והסדרות של %s', 'Films and series with %s', 'Фильмы и сериалы с %s'),
}


def s(k, lang=None):
    if lang is None:
        try:
            from .common import ui_lang
            lang = ui_lang()
        except Exception:
            lang = 'he'
    return S[k][{'he': 0, 'en': 1, 'ru': 2}.get(lang, 1)]


# ------------------------------------------------------------ text helpers (web/aisearch.js words / norm / sim)
_MARKS = re.compile('[̀-֑ͯ-ׇ\'׳״’]')
_WORD = re.compile(r'[^\W_]+', re.UNICODE)


def words(x):
    t = _MARKS.sub('', unicodedata.normalize('NFKD', str(x or ''))).lower()
    return _WORD.findall(t)


def norm(x):
    return ' '.join(words(x))


def _grams(x):
    t = ' ' + norm(x) + ' '
    if not t.strip():
        return set()
    g = set(t[i:i + 3] for i in range(len(t) - 2))
    return g or {t}


def _sim1(a, b):
    na, nb = norm(a), norm(b)
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    A, B = _grams(a), _grams(b)
    inter = len(A & B)
    return inter / float(len(A) + len(B) - inter or 1)


def sim(c_names, h_names):
    best = 0.0
    for a in [x for x in c_names if x]:
        for b in [x for x in h_names if x]:
            best = max(best, _sim1(a, b))
    return best


def _nums(x):
    return ','.join(w for w in words(x) if w.isdigit() and not re.match(r'^(19|20)\d\d$', w))


def nums_agree(c_names, h_names):
    return any(_nums(c) == _nums(h) for h in h_names if h for c in c_names if c)


def year_of(r):
    m = re.match(r'(\d{4})', str(r.get('release_date') or r.get('first_air_date') or r.get('year') or ''))
    y = int(m.group(1)) if m else 0
    return y if y > 1800 else None


def name_of(r):
    return r.get('title') or r.get('name') or ''


def orig_of(r):
    return r.get('original_title') or r.get('original_name') or ''


def score(c, hit, single=False, agree=False):
    sm = sim([c.get('title'), c.get('original_title')], [name_of(hit), orig_of(hit)])
    hy = year_of(hit)
    cy = c.get('year')
    d = abs(cy - hy) if cy and hy else None
    yr = (1.0 if d == 0 else 0.6 if d == 1 else 0.0) if cy else 0.5
    conf = max(0.0, min(1.0, float(c.get('conf') or 0)))
    pop = min(1.0, math.log10(float(hit.get('vote_count') or 0) + 1) / 4)
    if single:
        return (0.40 * sm + 0.15 * yr + 0.25 * conf + 0.10 * pop) / 0.9
    return 0.40 * sm + 0.15 * yr + 0.25 * conf + 0.10 * pop + 0.10 * (1 if agree else 0)


def pick_hit(c, rows):
    best, bs = None, 0.0
    cn = [x for x in (c.get('title'), c.get('original_title')) if x]
    for r in (rows or [])[:8]:
        names = [x for x in (name_of(r), orig_of(r)) if x]
        sm = sim(cn, names)
        if sm < 0.5 or not nums_agree(cn, names):
            continue
        hy, cy = year_of(r), c.get('year')
        if cy and hy and abs(cy - hy) > 2 and sm < 0.95:
            continue
        v = sm + (0.2 if cy and hy and abs(cy - hy) <= 1 else 0) + min(0.1, float(r.get('vote_count') or 0) / 1e5)
        if v > bs:
            bs, best = v, r
    return best


def clean_cands(lst, by=''):
    out = []
    for c in (lst or [])[:12]:
        if not isinstance(c, dict):
            continue
        t = str(c.get('title') or '').strip()
        if not t:
            continue
        try:
            y = int(c.get('year')) if c.get('year') not in (None, '') else None
        except (TypeError, ValueError):
            y = None
        out.append({'title': t, 'original_title': str(c.get('original_title') or '').strip(), 'year': y if y and y > 1880 else None,
                    'type': 'tv' if c.get('type') == 'tv' else 'movie', 'season': c.get('season') if isinstance(c.get('season'), int) else None,
                    'evidence': str(c.get('evidence') or '')[:200], 'conf': max(0.0, min(1.0, float(c.get('conf') or 0))), 'by': [by]})
    return out


def verify(cands, tmdb_fn, scope='all', models=1):
    """-> verified rows [{media, id, title, year, score, band, why, hit}] sorted; tmdb_fn(path, **params) -> dict"""
    out = {}
    for c in cands:
        t = scope if scope in ('movie', 'tv') else c.get('type', 'movie')
        yk = 'first_air_date_year' if t == 'tv' else 'year'
        tries = []
        if c.get('year'):
            tries.append((c['title'], {yk: c['year']}))
        tries.append((c['title'], {}))
        if c.get('original_title') and norm(c['original_title']) != norm(c['title']):
            tries.append((c['original_title'], {}))
        hit = None
        for q, extra in tries:
            try:
                params = dict(extra)
                params['query'] = q
                d = tmdb_fn('/search/' + t, **params) or {}
            except Exception:
                d = {}
            hit = pick_hit(c, d.get('results') or [])
            if hit:
                break
        if not hit:
            continue
        key = '%s:%s' % (t, hit['id'])
        prev = out.get(key)
        by = set(c.get('by') or []) | set(prev['by'] if prev else [])
        sc = score(c, hit, single=models < 2, agree=len(by) > 1)
        if prev and prev['score'] >= sc:
            prev['by'] = sorted(by)
            continue
        out[key] = {'media': t, 'id': hit['id'], 'title': name_of(hit) or c['title'], 'year': year_of(hit), 'score': round(sc, 3),
                    'band': 'hi' if sc >= HI else 'mid', 'why': c.get('evidence') or '', 'by': sorted(by), 'hit': hit}
    return sorted(out.values(), key=lambda x: -x['score'])


def parse_json(text):
    t = str(text or '').strip()
    t = re.sub(r'^```(?:json)?\s*', '', t, flags=re.I)
    t = re.sub(r'```\s*$', '', t).strip()
    a, b = t.find('{'), t.rfind('}')
    if a < 0 or b <= a:
        return None
    try:
        return json.loads(t[a:b + 1])
    except ValueError:
        return None


def validate(text):
    j = parse_json(text)
    if not isinstance(j, dict) or not isinstance(j.get('candidates'), list) or len(j['candidates']) > 12:
        return None
    if not all(isinstance(c, dict) and isinstance(c.get('title'), str) and c['title'].strip() for c in j['candidates']):
        return None
    return j


def prompt(mode, q, lang='he'):
    """the user message (web: F.userText)"""
    return PROMPTS[mode] + '\n\nAnswer language for evidence: ' + LANG_NAME.get(lang, 'English') + '\n\nInput:\n' + str(q or '')[:2000]


def clamp_mood(j, genres):
    j = j or {}
    t = 'tv' if j.get('type') == 'tv' else 'movie'

    def by_name(n):
        x = norm(n)
        for g in genres:
            if norm(g['name']) == x:
                return g['id']
        for g in genres:
            if len(x) > 3 and x in norm(g['name']):
                return g['id']
        return None

    def ids(a):
        out = []
        for v in (a if isinstance(a, list) else []):
            gid = (v if any(g['id'] == v for g in genres) else None) if isinstance(v, int) else by_name(v)
            if gid is not None and gid not in out:
                out.append(gid)
        return out

    def num(v, lo, hi):
        try:
            f = float(v)
        except (TypeError, ValueError):
            return None
        return round(f, 1) if lo <= f <= hi else None
    p = {'sort_by': 'popularity.desc', 'vote_count.gte': 50}
    wg = ids(j.get('with_genres'))
    xg = [x for x in ids(j.get('without_genres')) if x not in wg]
    if wg:
        p['with_genres'] = ','.join(str(x) for x in wg)
    if xg:
        p['without_genres'] = ','.join(str(x) for x in xg)
    rl = num(j.get('runtime_lte'), 20, 400)
    if rl:
        p['with_runtime.lte'] = int(rl) if rl == int(rl) else rl
    yk = 'first_air_date' if t == 'tv' else 'primary_release_date'
    yg, yl = num(j.get('year_gte'), 1900, 2100), num(j.get('year_lte'), 1900, 2100)
    if yg:
        p[yk + '.gte'] = '%d-01-01' % int(yg)
    if yl:
        p[yk + '.lte'] = '%d-12-31' % int(yl)
    va = num(j.get('vote_average_gte'), 0, 10)
    if va:
        p['vote_average.gte'] = va
    ol = j.get('original_language')
    if isinstance(ol, str) and re.match(r'^[a-z]{2}$', ol):
        p['with_original_language'] = ol
    return t, p


# ------------------------------------------------------------ links (same forms as the JS)
_MEDIA_EXT = re.compile(r'\.(mp4|m4v|mov|webm|mkv|avi|mpe?g|3gp|ogv|mp3|m4a|aac|ogg|opus|wav|flac)$', re.I)


def parse_clip_link(url):
    x = str(url or '').strip()
    if not x:
        return None
    if not re.match(r'^https?://', x, re.I):
        if re.match(r'^(www\.|m\.|vm\.|vt\.)?[a-z0-9-]+(\.[a-z0-9-]+)+/', x, re.I):
            x = 'https://' + x
        else:
            return None
    try:
        u = urlparse(x)
    except ValueError:
        return None
    if u.scheme not in ('http', 'https') or not u.hostname:
        return None
    h = re.sub(r'^(www\.|m\.|mobile\.)', '', u.hostname.lower())
    p = u.path or '/'
    qs = parse_qs(u.query)

    def yt(i):
        return {'net': 'youtube', 'id': i, 'canon': 'https://www.youtube.com/watch?v=' + i} if i and re.match(r'^[\w-]{11}$', i) else None
    if h in ('youtube.com', 'music.youtube.com', 'youtube-nocookie.com'):
        if p == '/watch':
            return yt((qs.get('v') or [''])[0])
        m = re.match(r'^/(shorts|embed|live|v)/([\w-]{11})', p)
        return yt(m.group(2)) if m else None
    if h == 'youtu.be':
        return yt(p[1:12])
    if h in ('tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'):
        m = re.match(r'^/@[^/]+/(video|photo)/(\d+)', p)
        if m:
            return {'net': 'tiktok', 'id': m.group(2), 'canon': 'https://www.tiktok.com' + m.group(0)}
        m = re.match(r'^/v/(\d+)', p)
        if m:
            return {'net': 'tiktok', 'id': m.group(1), 'canon': 'https://www.tiktok.com/video/' + m.group(1)}
        m = re.match(r'^/([\w-]{5,})/?$', p)
        if h != 'tiktok.com' and m:
            return {'net': 'tiktok', 'id': m.group(1), 'canon': 'https://%s/%s/' % (h, m.group(1))}
        m = re.match(r'^/t/([\w-]{5,})', p)
        if m:
            return {'net': 'tiktok', 'id': m.group(1), 'canon': 'https://www.tiktok.com/t/%s/' % m.group(1)}
        return None
    if h == 'instagram.com':
        m = re.match(r'^/(?:[\w.]+/)?(reels?|p|tv)/([\w-]+)', p)
        if m:
            kind = 'reel' if m.group(1) == 'reels' else m.group(1)
            return {'net': 'instagram', 'id': m.group(2), 'canon': 'https://www.instagram.com/%s/%s/' % (kind, m.group(2))}
        return None
    if h in ('facebook.com', 'fb.watch', 'fb.com'):
        m = re.match(r'^/([\w-]+)', p)
        if h == 'fb.watch' and m:
            return {'net': 'facebook', 'id': m.group(1), 'canon': 'https://fb.watch/%s/' % m.group(1)}
        if p in ('/watch', '/watch/'):
            v = (qs.get('v') or [''])[0]
            return {'net': 'facebook', 'id': v, 'canon': 'https://www.facebook.com/watch/?v=' + v} if v else None
        m = re.match(r'^/(?:[\w.-]+/)?(videos|reel)/(?:[\w.-]+/)?(\d+)', p)
        if m:
            return {'net': 'facebook', 'id': m.group(2), 'canon': 'https://www.facebook.com' + m.group(0) + '/'}
        m = re.match(r'^/share/[vr]/([\w-]+)', p)
        if m:
            return {'net': 'facebook', 'id': m.group(1), 'canon': 'https://www.facebook.com' + m.group(0) + '/'}
        return None
    if h in ('x.com', 'twitter.com'):
        m = re.match(r'^/(\w+)/status(?:es)?/(\d+)', p)
        return {'net': 'x', 'id': m.group(2), 'canon': 'https://twitter.com/%s/status/%s' % (m.group(1), m.group(2))} if m else None
    if h in ('vimeo.com', 'player.vimeo.com'):
        m = re.match(r'^/(?:video/|channels/[\w-]+/|groups/[\w-]+/videos/)?(\d{5,})', p)
        return {'net': 'vimeo', 'id': m.group(1), 'canon': 'https://vimeo.com/' + m.group(1)} if m else None
    if h in ('dailymotion.com', 'dai.ly'):
        m = re.match(r'^/([a-z0-9]+)', p, re.I)
        if h == 'dai.ly' and m:
            return {'net': 'dailymotion', 'id': m.group(1), 'canon': 'https://www.dailymotion.com/video/' + m.group(1)}
        m = re.match(r'^/(?:embed/)?video/([a-z0-9]+)', p, re.I)
        return {'net': 'dailymotion', 'id': m.group(1), 'canon': 'https://www.dailymotion.com/video/' + m.group(1)} if m else None
    if _MEDIA_EXT.search(p):
        return {'net': 'file', 'id': '', 'canon': x}
    return None


OEMBED = {
    'youtube': 'https://www.youtube.com/oembed?format=json&url=',
    'tiktok': 'https://www.tiktok.com/oembed?url=',
    'x': 'https://publish.twitter.com/oembed?omit_script=1&url=',
    'vimeo': 'https://vimeo.com/api/oembed.json?url=',
}


def caption_of(j, net=''):
    if not j:
        return ''
    html = re.sub(r'<a [^>]*>(pic\.twitter\.com|https?:)[^<]*</a>', ' ', str(j.get('html') or ''), flags=re.I)
    html = re.sub(r'&[a-z#0-9]+;', ' ', re.sub(r'<[^>]+>', ' ', html), flags=re.I)
    txt = ' \n'.join(x for x in [j.get('title'), html if net == 'x' else '', j.get('description')] if x)
    txt = re.sub(r'#[^\W]+', ' ', txt, flags=re.UNICODE)
    txt = re.sub(r'https?://\S+', ' ', txt)
    return re.sub(r'\s+', ' ', txt).strip()[:600]


# ------------------------------------------------------------ AI calls (wrapped: any failure -> no candidates)
def _keys():
    try:
        from . import aikeys
        from .common import ADDON
        return aikeys.from_settings(ADDON.getSetting) or {}
    except Exception:
        return {}


def _lang():
    try:
        from .common import ui_lang
        return ui_lang()
    except Exception:
        return 'he'


def gemini_body(mode, q, parts=None, lang='he'):
    user = prompt(mode, q, lang)
    return {'systemInstruction': {'parts': [{'text': PROMPTS['rules']}]},
            'contents': [{'role': 'user', 'parts': (parts or []) + [{'text': user}]}],
            'generationConfig': {'maxOutputTokens': 1500, 'temperature': 0.2, 'responseMimeType': 'application/json'}}


def ask(mode, q, parts=None, keys=None, gemini_cls=None, claude_cls=None, quality=False):
    """-> (candidates, provider). Gemini first (images / links need it), Claude for text types as the fallback."""
    keys = _keys() if keys is None else keys
    lang = _lang()
    gem = list(keys.get('gemini') or [])
    if gem:
        if gemini_cls is None:
            from .aigem import Gemini as gemini_cls
        for model in (MODELS['gemini_quality'] if (quality or parts) else MODELS['gemini_live'])[:3]:
            try:
                j = validate(gemini_cls(gem[0], model, timeout=60 if parts else 25)._post(gemini_body(mode, q, parts, lang)))
            except Exception:
                j = None
            if j:
                return clean_cands(j['candidates'], 'gemini'), 'gemini'
    cl = list(keys.get('claude') or [])
    if cl and not parts:
        if claude_cls is None:
            from .claude import Claude as claude_cls
        try:
            text, _stop = claude_cls(cl[0]).call(PROMPTS['rules'], prompt(mode, q, lang), max_tokens=1500,
                                                  model=MODELS['claude_whole'] if quality else MODELS['claude_fast'])
            j = validate(text)
            if j:
                return clean_cands(j['candidates'], 'claude'), 'claude'
        except Exception:
            pass
    return [], ''


# ------------------------------------------------------------ Kodi
def pick_mode(heading=None):
    import xbmcgui
    labels = [s('m_' + m) for m in MODES]
    i = xbmcgui.Dialog().select(heading or s('mode'), labels, preselect=0)
    return MODES[i] if i >= 0 else ''


def _notify(text):
    try:
        import xbmcgui
        xbmcgui.Dialog().notification('TeleNova', text, xbmcgui.NOTIFICATION_INFO, 5000)
    except Exception:
        pass


def _ask_text(mode):
    import xbmcgui
    return xbmcgui.Dialog().input(s('ph_' + mode) if ('ph_' + mode) in S else s('mode')) or ''


def read_image(path):
    """-> (mime, bytes) | raises ValueError(code)"""
    import xbmcvfs
    f = xbmcvfs.File(path)
    try:
        size = f.size()
        if size and size > MAX_FILE:
            raise ValueError('too_big')
        data = bytes(f.readBytes())
    finally:
        f.close()
    if not data:
        raise ValueError('bad_file')
    if len(data) > MAX_FILE:
        raise ValueError('too_big')
    from . import imgconv
    return imgconv.for_gemini(data)


def _oembed(link):
    try:
        from .common import _session
        if link['net'] in OEMBED:
            r = _session().get(OEMBED[link['net']] + quote(link['canon'], safe=''), timeout=(4, 10))
            return caption_of(r.json(), link['net']) if r.ok else ''
        if link['net'] == 'dailymotion':
            r = _session().get('https://api.dailymotion.com/video/%s?fields=title,description' % quote(link['id']), timeout=(4, 10))
            return caption_of(r.json()) if r.ok else ''
    except Exception:
        return ''
    return ''


def _err(code, extra=''):
    if code.startswith('fmt'):
        _notify(s('fmt_no') % (code.split(':', 1)[1].upper() if ':' in code else '?'))
    else:
        _notify(s(code) if code in S else s('none'))


def find(mode, q='', path='', keys=None, tmdb_fn=None):
    """-> (rows, extra) or raises ValueError(code). Pure enough for the tests (Kodi only for the image file)."""
    if tmdb_fn is None:
        from .common import tmdb as tmdb_fn
    keys = _keys() if keys is None else keys
    has_ai = bool(keys.get('gemini') or keys.get('claude'))
    if mode == 'actor':
        try:
            people = (tmdb_fn('/search/person', query=q) or {}).get('results') or []
        except Exception:
            raise ValueError('need_tmdb')
        if not people:
            return [], {}
        p = people[0]
        cr = tmdb_fn('/person/%s/combined_credits' % p['id']) or {}
        seen, rows = set(), []
        cast = sorted([r for r in cr.get('cast') or [] if r.get('media_type') in ('movie', 'tv')],
                      key=lambda r: -float(r.get('popularity') or 0) * math.log(float(r.get('vote_count') or 0) + 1))
        for r in cast:
            k = (r['media_type'], r['id'])
            if k not in seen:
                seen.add(k)
                rows.append({'media': r['media_type'], 'id': r['id'], 'title': name_of(r), 'year': year_of(r), 'score': 1.0, 'band': 'hi', 'why': '', 'hit': r})
        return rows, {'person': p.get('name') or q}
    if mode == 'similar':
        d = tmdb_fn('/search/multi', query=q) or {}
        base = next((r for r in d.get('results') or [] if r.get('media_type') in ('movie', 'tv')), None)
        if not base:
            return [], {}
        rows, seen = [], {base['id']}
        for k in ('recommendations', 'similar'):
            for r in (tmdb_fn('/%s/%s/%s' % (base['media_type'], base['id'], k)) or {}).get('results') or []:
                if r['id'] not in seen:
                    seen.add(r['id'])
                    rows.append({'media': base['media_type'], 'id': r['id'], 'title': name_of(r), 'year': year_of(r), 'score': 0.8, 'band': 'hi', 'why': '', 'hit': r})
        return rows, {'base': name_of(base)}
    if mode == 'mood':
        t, params = 'movie', None
        if has_ai:
            g = keys.get('gemini') or []
            try:
                if g:
                    from .aigem import Gemini
                    body = {'systemInstruction': {'parts': [{'text': PROMPTS['mood']}]}, 'contents': [{'role': 'user', 'parts': [{'text': q}]}],
                            'generationConfig': {'maxOutputTokens': 400, 'temperature': 0.2, 'responseMimeType': 'application/json'}}
                    j = parse_json(Gemini(g[0], MODELS['gemini_live'][0], timeout=25)._post(body))
                else:
                    from .claude import Claude
                    j = parse_json(Claude(keys['claude'][0]).call(PROMPTS['mood'], q, max_tokens=400, model=MODELS['claude_fast'])[0])
                t = 'tv' if (j or {}).get('type') == 'tv' else 'movie'
                genres = (tmdb_fn('/genre/%s/list' % t, language='en-US') or {}).get('genres') or []
                t, params = clamp_mood(j, genres)
            except Exception:
                params = None
        if params is None:
            genres = (tmdb_fn('/genre/movie/list', language='en-US') or {}).get('genres') or []
            w = set(words(q))
            t, params = clamp_mood({'with_genres': [g['name'] for g in genres if set(words(g['name'])) & w]}, genres)
        d = tmdb_fn('/discover/' + t, **params) or {}
        return [{'media': t, 'id': r['id'], 'title': name_of(r), 'year': year_of(r), 'score': 0.8, 'band': 'hi', 'why': '', 'hit': r}
                for r in d.get('results') or []], {}
    parts = None
    text = q
    if mode == 'image':
        if not keys.get('gemini'):
            raise ValueError('need_gem')
        mime, data = read_image(path)
        import base64
        parts = [{'inline_data': {'mime_type': mime, 'data': base64.b64encode(data).decode('ascii')}}]
    elif mode == 'clip':
        link = parse_clip_link(q)
        if not link:
            raise ValueError('link_bad')
        cap = _oembed(link)
        if link['net'] == 'youtube' and keys.get('gemini'):
            parts = [{'file_data': {'file_uri': link['canon'], 'mime_type': 'video/*'}}]
            text = 'Title: ' + cap if cap else q
        elif cap:
            mode, text = 'desc', cap
        else:
            raise ValueError('link_private')
    if not has_ai:
        raise ValueError('need_key')
    cands, _prov = ask(mode, text, parts, keys)
    rows = [r for r in verify(cands, tmdb_fn) if r['score'] >= SHOW_MIN]
    if not rows and not parts:
        cands, _prov = ask(mode, text, parts, keys, quality=True)
        rows = [r for r in verify(cands, tmdb_fn) if r['score'] >= SHOW_MIN]
    return rows, {}


def run(handle, mode, q='', media_item=None, path=''):
    import xbmcplugin
    try:
        if mode == 'image' and not path:
            import xbmcgui
            path = xbmcgui.Dialog().browse(1, s('pick_image'), 'files', BROWSE_MASK)
            if not path:
                return xbmcplugin.endOfDirectory(handle, succeeded=False)
        elif mode != 'image' and not q:
            q = _ask_text(mode)
            if not q:
                return xbmcplugin.endOfDirectory(handle, succeeded=False)
        rows, extra = find(mode, q, path)
    except ValueError as e:
        _err(str(e))
        return xbmcplugin.endOfDirectory(handle, succeeded=False)
    except Exception as e:                            # never a crash: the message, then an empty list
        try:
            from .common import log
            log('aisearch: %s' % type(e).__name__)
        except Exception:
            pass
        _err('none')
        return xbmcplugin.endOfDirectory(handle, succeeded=False)
    if not rows:
        _err('none')
        return xbmcplugin.endOfDirectory(handle, succeeded=False)
    xbmcplugin.setPluginCategory(handle, s('credits') % extra['person'] if extra.get('person') else (q or s('m_' + mode)))
    for r in rows[:60]:
        if media_item:
            media_item(r['media'], r['hit'])
    xbmcplugin.setContent(handle, 'movies')
    xbmcplugin.endOfDirectory(handle, cacheToDisc=False)


def route(handle, p, media_item):
    """default.py: 'ais': lambda: aisearch.route(HANDLE, p, media_item)"""
    mode = p.get('m') or pick_mode()
    if not mode:
        import xbmcplugin
        return xbmcplugin.endOfDirectory(handle, succeeded=False)
    return run(handle, mode, p.get('q', ''), media_item, p.get('path', ''))
