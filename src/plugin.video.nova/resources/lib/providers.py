# -*- coding: utf-8 -*-
"""NovaTV hub: every video add-on is a *provider* behind NovaTV.

Kodi only talks to NovaTV. NovaTV runs one query against all enabled providers at the
same time (TMDb/POV, Idan+, YouTube, Internet Archive, Dailymotion, Vimeo, TED, live
channels, radio ...) and shows one merged list. When POV finds no source for a title,
play_with_fallback() searches the other providers for the same title.

Only add-ons from the official Kodi repository (plus Idan+/POV that ship with the build).
Which providers are stable is decided by tools/provider_audit.py -> resources/providers_status.json.
"""
import json
import os
import re
import threading
import time
from urllib.parse import quote, quote_plus, urlencode

import xbmc
import xbmcgui
import xbmcplugin

from .common import T, ui_lang, load, save, log, ADDON_PATH, gold_item
from .kodi19 import vtag

# ------------------------------------------------------------------ registry
# id, add-on, (he, en, ru), category, search template ({q} = url-quoted query) or None = browse only
DM_API = ('https://api.dailymotion.com/videos?fields=description,duration,id,owner.username,taken_time,'
          'thumbnail_large_url,title,views_total&search={q}&sort=relevance&limit=25&family_filter=1&localization=en_EN&page=1')
PROVIDERS = [
    # 3.1: Telegram first; POV, its repository and the add-ons that gave no content were removed
    ('telescope', 'plugin.video.telescope', ('טלגרם – סרטים וסדרות (TeleScope AI, צ\'יקו מדיה)', 'Telegram – movies & series (TeleScope AI)',
                                             'Telegram – фильмы и сериалы (TeleScope AI)'), 'movies',
     'plugin://plugin.video.telescope/?mode=hub&q={q}'),     # 1.7.0: NovaTV's own Telegram engine, part of the build
    ('idanplus', 'plugin.video.idanplus', ('עידן+ – כאן, קשת, רשת, 14, 9', 'Idan+ – Israeli broadcasters', 'Idan+ – израильские каналы'), 'israel',
     'plugin://plugin.video.idanplus/?mode=4&url={q}'),
    ('youtube', 'plugin.video.youtube', ('YouTube', 'YouTube', 'YouTube'), 'video',
     'internal:yt'),        # NovaTV reads YouTube itself: the add-on needs personal API keys for lists
    ('archive', 'plugin.video.archive.org', ('Internet Archive – סרטים קלאסיים וסובייטיים', 'Internet Archive – classic & Soviet films', 'Internet Archive – классика и советское кино'), 'movies',
     'internal:ia'),        # NovaTV uses archive.org's API: the add-on's page scraper no longer plays
    # 9.4.8: every source the owner added in My sources (mysources.search): one more source of every search and of
    # every title's link list, with its own group, switch and order - exactly like the add-ons above (Dailymotion stays last)
    ('mysrc', 'plugin.video.nova', ('המקורות שלי', 'My sources', 'Мои источники'), 'video', 'internal:mysrc'),
    # 6.7.5: Dailymotion - the list comes from Dailymotion's public Data API (dm.py), the video plays inside Kodi
    # through TeleScope's own resolver (mode=playdm, dmresolve.py; 11.1.x, no ads). Off until switched on in Sources (the audit marks the add-on unstable)
    ('dailymotion', 'plugin.video.telescope', ('Dailymotion', 'Dailymotion', 'Dailymotion'), 'video',
     'internal:dm'),
]
# NovaTV's own result groups: switched on/off in the same Sources screen as the add-ons
BUILTIN = [
    ('tmdb', ('סרטים וסדרות (TMDb)', 'Movies & series (TMDb)', 'Фильмы и сериалы (TMDb)')),
    ('live_tv', ('ערוצים חיים', 'Live channels', 'Прямые каналы')),
    ('radio', ('רדיו', 'Radio', 'Радио')),
]
CATS = [('israel', ('ישראל', 'Israel', 'Израиль')), ('russian', ('ברוסית', 'Russian', 'На русском')),
        ('movies', ('סרטים וסדרות', 'Movies & series', 'Фильмы и сериалы')), ('video', ('פלטפורמות וידאו', 'Video platforms', 'Видеоплатформы')),
        ('docs', ('תעודה ולימוד', 'Documentaries & learning', 'Документальное и обучение')), ('news', ('חדשות', 'News', 'Новости')),
        ('kids', ('ילדים', 'Kids', 'Детям')), ('sport', ('ספורט', 'Sport', 'Спорт')), ('music', ('מוזיקה', 'Music', 'Музыка')),
        ('live', ('ערוצים חיים (ארה"ב)', 'Free live channels (US)', 'Прямые каналы (США)'))]

# official Russian studio channels on YouTube (free, published by the rights holders)
RUSSIAN = [
    ('UCEK3tT7DcfWGWJpNEDBdWog', ('מוספילם – סרטים סובייטיים ורוסיים', 'Mosfilm – Soviet & Russian films', 'Мосфильм – советское и российское кино')),
    ('UCC2mTjSz2Hohl3zDBTCqF1Q', ('מוספילם לילדים', 'Mosfilm for kids', 'Мосфильм – для детей')),
    ('UCHS2LM1n3f5cyL-ebgkqyLw', ('סויוזמולטפילם – סרטים מצוירים', 'Soyuzmultfilm – animation', 'Союзмультфильм')),
    ('UC8p4E9GyMy-3OdLFx0GswTQ', ('סויוזמולטפילם לפעוטות', 'Soyuzmultfilm for toddlers', 'Союзмультфильм для мам и малышей')),
    ('UC5A-Wp9ujcr5g9sYagAafEA', ('סמשריקי', 'Smeshariki', 'Смешарики')),
    ('UCfU8IgesHohe5D8XkcY99Jw', ('בלרוספילם', 'Belarusfilm', 'Беларусьфильм')),
    ('UC4tlrTXCBw6NPZ9nCA3_s9w', ('קינופויסק – טריילרים וסקירות', 'Kinopoisk – trailers & reviews', 'Кинопоиск')),
    # "Непосредственно Каха" (owner, 06/10): the creators' own channel (the web series, 6 seasons) and their
    # production company KTV (full seasons "Женитьба", "Развод"). The two feature films are paid releases
    # (Kinopoisk / START / Okko) - YouTube copies come from unrelated channels, not added
    ('UCqg_YIWVnzRbeW0KBkuIcvA', ('קאחה – הסדרה (הערוץ הרשמי)', 'Kakha – the series (official)', 'Непосредственно Каха – официальный канал')),
    ('UCYFc8A8ZxeanxfBm4dyJUNg', ('קאחה – עונות מלאות (KTV)', 'Kakha – full seasons (KTV)', 'KTV – Непосредственно Каха')),
]

STATUS_FILE = os.path.join(ADDON_PATH, 'resources', 'providers_status.json')
S = {
    'hub_search': ('חיפוש בכל המקורות', 'Search all sources', 'Поиск по всем источникам'),
    'sources': ('מקורות ותוספים', 'Sources & add-ons', 'Источники и дополнения'),
    'searching': ('מחפש בכל המקורות...', 'Searching all sources...', 'Поиск по всем источникам...'),
    'more': ('עוד תוצאות מ-%s', 'More from %s', 'Ещё из %s'),
    'none': ('לא נמצא באף מקור', 'Not found in any source', 'Ничего не найдено'),
    'no_exact': ('אין התאמה מדויקת לעונה/פרק %s', 'No exact matches for %s', 'Нет точных совпадений для %s'),
    'tg_off_hint': ('טלגרם לא מחובר במכשיר הזה, ולכן רוב המקורות לא נבדקו. להתחבר עכשיו?',
                    'Telegram is not signed in on this device, so most sources were not searched. Sign in now?',
                    'Telegram не подключён на этом устройстве, поэтому большинство источников не проверено. Подключить сейчас?'),
    'tg_connect': ('התחברות לטלגרם', 'Sign in to Telegram', 'Подключить Telegram'),
    'not_now': ('לא עכשיו', 'Not now', 'Не сейчас'),
    'pov_none': ('לא נמצאו מקורות ב-POV – מחפש בשאר המקורות', 'POV found no sources – searching all other sources',
                 'POV ничего не нашёл – ищу в остальных источниках'),
    'pick': ('נמצא במקורות נוספים', 'Found in other sources', 'Найдено в других источниках'),
    'on': ('פעיל', 'on', 'вкл'), 'off': ('כבוי', 'off', 'выкл'), 'not_inst': ('לא מותקן', 'not installed', 'не установлено'),
    'unstable': ('לא יציב כרגע', 'currently unstable', 'сейчас нестабильно'),
    'searchable': ('כלול בחיפוש', 'in search', 'в поиске'),
    'toggle': ('הפעל / כבה', 'Enable / disable', 'Вкл / выкл'), 'open': ('פתח', 'Open', 'Открыть'),
    'settings': ('הגדרות התוסף', 'Add-on settings', 'Настройки дополнения'),
    'install': ('התקן', 'Install', 'Установить'), 'install_all': ('התקן את כל המקורות היציבים', 'Install all stable sources', 'Установить все стабильные'),
    'live': ('ערוצים חיים', 'Live channels', 'Прямые каналы'), 'radio': ('רדיו', 'Radio', 'Радио'),
    'movies_series': ('סרטים וסדרות', 'Movies & series', 'Фильмы и сериалы'),
    'library': ('הספרייה המרכזית', 'Central library', 'Центральная библиотека'),
    'builtin': ('מקורות מובנים', 'Built-in sources', 'Встроенные источники'),
    'addons': ('תוספי וידאו', 'Video add-ons', 'Видеодополнения'),
    'all_on': ('הפעל הכל', 'Enable all', 'Включить все'), 'all_off': ('כבה הכל', 'Disable all', 'Выключить все'),
    'browse': ('עיון בלבד', 'browse only', 'только просмотр'),
    'tg': ('טלגרם', 'Telegram', 'Telegram'),
    'tg_src': ('מקורות טלגרם (בחירה)', 'Telegram sources (choose)', 'Источники Telegram (выбор)'),
    'tg_menu': ('טלגרם – TeleScope AI', 'Telegram – TeleScope AI', 'Telegram – TeleScope AI'),
    'tg_searching': ('מחפש בטלגרם ובודק קישורים...', 'Searching Telegram and testing links...', 'Поиск в Telegram и проверка ссылок...'),
    # 6.7.6: the 3 best links of each source; the rest of a source behind its own row
    'more_n': ('עוד קישורים מ%s (%d)', 'More %s links (%d)', 'Ещё ссылки: %s (%d)'),
    'less': ('הצג פחות מ-%s', 'Show fewer from %s', 'Свернуть: %s'),
    # 6.7.5
    'untested':('טרם נבדק', 'not tested yet', 'ещё не проверено'),
    'nv_cant': ('לא ניתן לנגן במכשיר הזה', 'Cannot play on this device', 'Не воспроизводится на этом устройстве'),
    'nv_yt_addon': ('התוסף YouTube לא מותקן או כבוי, ולכן סרטוני YouTube לא מתנגנים כאן. התקינו אותו ממסך המקורות.',
                    'The YouTube add-on is not installed or is switched off, so YouTube videos cannot play here. '
                    'Install it from the Sources screen.',
                    'Дополнение YouTube не установлено или выключено, поэтому видео YouTube здесь не воспроизводятся. '
                    'Установите его на экране источников.'),
    'nv_yt_isa': ('YouTube מתנגן רק דרך InputStream Adaptive, והרכיב הזה לא זמין במכשיר הזה.',
                  'YouTube plays only through InputStream Adaptive, and this device does not have it.',
                  'YouTube воспроизводится только через InputStream Adaptive, а на этом устройстве его нет.'),
    'nv_dm_addon': ('סרטוני Dailymotion מתנגנים דרך TeleScope (בלי פרסומות), והוא לא מותקן או כבוי כאן.',
                    'Dailymotion videos play through TeleScope (no ads), and it is not installed or is switched off here.',
                    'Видео Dailymotion воспроизводятся через TeleScope (без рекламы), а он здесь не установлен или выключен.'),
}


def _mysrc_label():                     # 7.0.3 M
    from resources.lib.common import T as _T
    return _T('my_sources')


def s(k):
    return S[k][{'he': 0, 'en': 1, 'ru': 2}[ui_lang()]]


# 11.1.x: the line in the link list that says which Telegram chats were not read and why (TeleScope.hub.skipped =
# tglinks.Budget.text(): '3 skipped: flood 1, no_access 2'). strings.po #30204-#30209 (he / en / ru), these as fallback.
SKIP_PO = (30204, ('טלגרם: %d צ\'אטים לא נקראו (%s)', 'Telegram: %d chats not read (%s)', 'Telegram: не прочитано чатов: %d (%s)'))
SKIP_WHY = {'no_access': (30205, ('אין גישה', 'no access', 'нет доступа')),
            'not_found': (30206, ('לא נמצא', 'not found', 'не найдено')),
            'flood': (30207, ('המתנת הצפה', 'flood wait', 'ожидание (flood)')),
            'time_budget': (30208, ('נגמר הזמן', 'time is up', 'время вышло')),
            'error': (30209, ('שגיאה', 'error', 'ошибка'))}


def _po(entry):
    sid, texts = entry
    try:
        from .common import ADDON
        got = ADDON.getLocalizedString(sid)
        if got:
            return got
    except Exception:
        pass
    return texts[{'he': 0, 'en': 1, 'ru': 2}[ui_lang()]]


def skipped_line(text):
    """'3 skipped: flood 1, no_access 2' -> 'Telegram: 3 chats not read (flood wait 1, no access 2)' in the UI
    language, or '' (nothing skipped / not that form)"""
    m = re.match(r'\s*(\d+) skipped: (.+)$', text or '')
    if not m or not int(m.group(1)):
        return ''
    parts = []
    for bit in m.group(2).split(','):
        k = bit.strip().rsplit(' ', 1)
        if len(k) == 2 and k[1].isdigit():
            parts.append('%s %s' % (_po(SKIP_WHY[k[0]]) if k[0] in SKIP_WHY else k[0], k[1]))
    args = (int(m.group(1)), ', '.join(parts))
    try:
        return _po(SKIP_PO) % args
    except (TypeError, ValueError):             # a translation without its two places: the built-in text
        return SKIP_PO[1][{'he': 0, 'en': 1, 'ru': 2}[ui_lang()]] % args


def name_of(p):
    return p[2][{'he': 0, 'en': 1, 'ru': 2}[ui_lang()]]


CORE = {'telescope', 'idanplus', 'youtube', 'archive', 'mysrc'}      # ship with the build; never hidden by the audit


# 3.3: read once per run - every list item asked telegram_on() -> is_on() -> both files again (providers.json and
# the 400-line providers_status.json, parsed 20-40 times for one page). forget() after anything that changes them
_MEMO = {}


def forget():
    _MEMO.clear()


def status():
    if 'status' in _MEMO:
        return _MEMO['status']
    try:
        with open(STATUS_FILE, encoding='utf-8') as f:
            st = json.load(f)
    except Exception:
        st = {}
    for pid in CORE:
        st.setdefault(pid, {})['stable'] = True
    _MEMO['status'] = st
    return st


def installed(addon_id):
    # installed AND enabled: calling a disabled add-on fails ("Unknown addon id")
    return xbmc.getCondVisibility('System.HasAddon(%s) + System.AddonIsEnabled(%s)' % (addon_id, addon_id))


def enabled_map():
    if 'enabled' not in _MEMO:
        m = load('providers.json', {})
        _MEMO['enabled'] = m if isinstance(m, dict) else {}
    return dict(_MEMO['enabled'])       # a copy: toggle() changes what it gets


def is_on(pid):
    """user switch; default on for providers the audit marked stable"""
    m = enabled_map()
    if pid in m:
        return bool(m[pid])
    st = status().get(pid)
    return st is None or st.get('stable', True)


def available(p):
    """Archive is searched and played by NovaTV itself (archive.org API): it needs no add-on"""
    return p[4] in ('internal:ia', 'internal:mysrc') or installed(p[1])


def search_targets():
    return [p for p in PROVIDERS if p[4] and is_on(p[0]) and available(p)]


def build_url(p, q):
    if p[4] == 'internal:yt':
        return 'plugin://plugin.video.nova/?' + urlencode({'a': 'yt_search', 'q': q})
    if p[4] == 'internal:dm':
        return 'plugin://plugin.video.nova/?' + urlencode({'a': 'dm_search', 'q': q})
    if p[4] == 'internal:ia':
        return 'plugin://plugin.video.nova/?' + urlencode({'a': 'ia_search', 'q': q})
    if p[4] == 'internal:mysrc':
        return ''
    return p[4].format(q=quote(q), dm=quote_plus(DM_API.format(q=quote_plus(q))))


def ia_rows(items):
    return [{'label': ('%s (%s)' % (i['title'], i['year'])) if i['year'] else i['title'],
             'file': 'plugin://plugin.video.nova/?' + urlencode({'a': 'ia_item', 'id': i['id']}), 'filetype': 'directory',
             'thumbnail': i['thumb'], 'art': {'thumb': i['thumb'], 'poster': i['thumb']}, 'plot': i['plot']} for i in items]


def _has(addon_id):
    return bool(installed(addon_id))


def guard(rows):
    """6.7.5 (owner rule: no dead click): a YouTube / Dailymotion row that cannot play on this device keeps its
    place in the list but says why - its target becomes the reason message, it is not playable, and its label
    carries the short note. Rows that can play are returned untouched."""
    from . import hubwait
    memo = {}

    def has(addon_id):
        if addon_id not in memo:
            memo[addon_id] = _has(addon_id)
        return memo[addon_id]
    for it in rows:
        why = hubwait.blocked(it.get('file') or '', has)
        if why:
            it['blocked'] = why
            it['file'] = 'plugin://plugin.video.nova/?' + urlencode({'a': 'why', 'r': why})
            it['label'] = '%s  [COLOR grey](%s)[/COLOR]' % (it['label'], s('nv_cant'))
    return rows


def why(reason):
    """the message of a row that cannot play here (never a silent click)"""
    xbmcgui.Dialog().ok('TeleNova', s(reason) if reason in S and reason.startswith('nv_') else s('nv_cant'))


def yt_rows(videos):
    from .yt import PLAY
    return guard([{'label': v['title'], 'file': PLAY % v['id'], 'filetype': 'file', 'thumbnail': v['thumb'],
                   'art': {'thumb': v['thumb'], 'icon': v['thumb']},
                   'plot': ' · '.join(x for x in (v.get('channel'), v.get('duration'), v.get('plot')) if x)}
                  for v in videos])


def dm_rows(videos):
    from .dm import PLAY
    return guard([{'label': v['title'], 'file': PLAY % v['id'], 'filetype': 'file', 'thumbnail': v['thumb'],
                   'art': {'thumb': v['thumb'], 'icon': v['thumb']},
                   'plot': ' · '.join(x for x in (v.get('channel'), v.get('duration'), v.get('plot')) if x)}
                  for v in videos])


# ------------------------------------------------------------------ JSON-RPC directory reads
def _rpc(method, **params):
    try:
        return json.loads(xbmc.executeJSONRPC(json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': method, 'params': params})))
    except Exception as e:
        return {'error': str(e)}


PROPS = ['title', 'thumbnail', 'art', 'plot', 'year', 'file', 'runtime']     # 11.15: runtime = the length a link list shows


def read_dir(path):
    r = _rpc('Files.GetDirectory', directory=path, media='video', properties=PROPS)
    return (r.get('result') or {}).get('files') or []


def _useful(items):
    """drop navigation / history / settings rows that search pages add around the results"""
    out = []
    for it in items:
        lab = re.sub(r'\[/?[A-Z]+[^\]]*\]', '', it.get('label') or '').strip()
        f = it.get('file') or ''
        if not lab or lab in ('..',) or re.search(r'(?i)(next page|nächste|history|היסטוריה|הגדרות|settings|new search|חיפוש חדש)', lab):
            continue
        if re.search(r'(?i)(search_history|/settings|action=clear|mode=History)', f):
            continue
        it['label'] = lab
        out.append(it)
    return out


# ------------------------------------------------------------------ hub search
def run_search(q, providers=None, per_timeout=12):
    """query every provider in parallel. returns [(provider, items)] in registry order"""
    providers = search_targets() if providers is None else providers
    results = {}
    gate = threading.Semaphore(5)          # each search starts a Python interpreter: spare small TV boxes

    def work(p):
        t = time.time()
        try:
            # YouTube / Archive are plain web requests in this process: they never wait for an interpreter slot
            if p[4] == 'internal:yt':
                from . import yt
                results[p[0]] = yt_rows(yt.search(q))
            elif p[4] == 'internal:ia':
                from . import ia
                results[p[0]] = ia_rows(ia.search(q))
            elif p[4] == 'internal:dm':
                from . import dm
                results[p[0]] = dm_rows(dm.search(q))
            elif p[4] == 'internal:mysrc':          # 9.4.8: My sources (their own requests, no interpreter slot)
                from . import mysources
                results[p[0]] = mysources.search(q)
            else:
                with gate:
                    results[p[0]] = _useful(read_dir(build_url(p, q)))
                if p[0] == 'telescope':         # 6.7.6: Telegram / Real-Debrid / ... rows are told apart
                    from . import hubwait
                    hubwait.split_source(results[p[0]])
        except Exception as e:
            log('hub search %s: %s' % (p[0], e), xbmc.LOGWARNING)
            results[p[0]] = []
        log('hub search %s: %d items in %.1fs' % (p[0], len(results[p[0]]), time.time() - t))

    threads = [threading.Thread(target=work, args=(p,), daemon=True) for p in providers]
    for th in threads:
        th.start()
    deadline = time.time() + per_timeout
    for th in threads:
        th.join(max(0.1, deadline - time.time()))
    done = dict(results)            # snapshot: a provider answering after the deadline is ignored, never merged later
    out = [(p, rank(done[p[0]], q)) for p in providers if done.get(p[0])]
    # 11.2 (searchiq.py, twin of web/searchiq.js): video sites -> trailers / clips / news / reviews out, full content first
    try:
        from . import searchiq
        qi = searchiq.understand(q)
        out = [(p, searchiq.refine(items, qi, video=p[4] in ('internal:yt', 'internal:dm', 'internal:ia'))[0] or items) for p, items in out]
    except Exception as e:
        log('searchiq: %s' % e, xbmc.LOGWARNING)
    return out


# 11.0.x: every source of a title's link list (owner: "every existing source, no exceptions"). The sources are
# asked with each written form of the title (the name, the other name, for an episode the S01E02 / local forms and
# the bare show name - Archive and My sources index by the show), every answer is merged per source with the
# duplicates removed, and a source that does not answer says why instead of being dropped without a word.
INTERNAL = ('internal:yt', 'internal:ia', 'internal:dm', 'internal:mysrc')


def title_queries(q, alt='', season=None, episode=None, cap=6):
    """the written forms of one title for the non-Telegram sources, most telling first"""
    from . import epmatch
    names = []
    for n in (q, alt):
        n = (n or '').strip()
        if n and n.lower() not in [x.lower() for x in names]:
            names.append(n)
    out = []
    ep = season not in (None, '') and episode not in (None, '')
    for n in names:
        if ep:
            out.append(epmatch.query_for(n, season, episode))
    if ep:
        out += ['%s S%02dE%02d' % (n, int(season), int(episode)) for n in names]
    out += names                         # Archive / My sources index by the show's name
    if ep:
        out += ['%s %dx%02d' % (n, int(season), int(episode)) for n in names]
    seen, res = set(), []
    for x in out:
        k = x.lower()
        if k not in seen:
            seen.add(k)
            res.append(x)
    return res[:cap]


def skip_reasons(providers=None):
    """{provider id: why} for every non-Telegram source that is not asked at all: 'off' (switched off in
    Sources), 'not_installed' (its add-on is missing or disabled)"""
    out = {}
    for p in (PROVIDERS if providers is None else providers):
        if p[0] == 'telescope' or not p[4]:
            continue
        if not is_on(p[0]):
            out[p[0]] = 'off'
        elif not available(p):
            out[p[0]] = 'not_installed'
    return out


def merge_found(answers, order):
    """[(provider, items)] lists of several queries -> one (provider, items) per provider in registry order, the
    same file once (first answer wins: the most telling query came first)"""
    by, seen = {}, {}
    for found in answers:
        for p, items in found or []:
            have = seen.setdefault(p[0], set())
            for it in items or []:
                k = it.get('file') or it.get('label')
                if k and k not in have:
                    have.add(k)
                    by.setdefault(p[0], []).append(it)
    return [(p, by[p[0]]) for p in order if by.get(p[0])]


def title_sources(q, alt='', season=None, episode=None, per_timeout=9, report=None, year=None, heavy_cap=3):
    """every non-Telegram source for one title / episode: [(provider, items)] exact matches only; report (a dict)
    gets {'skipped': {pid: why}, 'queries': [...]} - why = off / not_installed / timeout / error / nothing"""
    want = (int(season), int(episode)) if season not in (None, '') and episode not in (None, '') else (None, None)
    show = q if want != (None, None) else ''
    targets = [p for p in search_targets() if p[0] != 'telescope']
    skipped = skip_reasons()
    queries = title_queries(q, alt, season, episode)
    # 11.0.2: My sources are asked once by the title itself (every name, the episode by number), not by free text
    mysrc = [p for p in targets if p[4] == 'internal:mysrc']
    heavy = [p for p in targets if p[4] not in INTERNAL]
    light = [p for p in targets if p[4] in INTERNAL and p[4] != 'internal:mysrc']
    jobs = [(x, light) for x in queries]
    # an add-on source starts a Python interpreter per search: every spelling, the most telling first, up to heavy_cap
    jobs += [(x, heavy) for x in heavy_queries(queries, q, alt, season, episode, heavy_cap)] if heavy else []
    answers, state, lock = [], {}, threading.Lock()
    my = {}

    def my_work():
        try:
            from . import mysources
            info = {'type': 'tv' if want != (None, None) else 'movie', 'title': q, 'alts': [alt] if alt else [],
                    'year': year, 'season': season, 'episode': episode}
            my['r'] = mysources.title_links(info)
        except Exception as e:
            log('title sources my sources: %s' % e, xbmc.LOGWARNING)
            my['e'] = True

    def one(text, provs):
        try:
            got = run_search(text, provs, per_timeout=per_timeout)
            with lock:
                answers.append(got)
                for p in provs:
                    state.setdefault(p[0], set()).add('ok' if any(pp[0] == p[0] for pp, _i in got) else 'none')
        except Exception as e:
            log('title sources %s: %s' % (text, e), xbmc.LOGWARNING)
            with lock:
                for p in provs:
                    state.setdefault(p[0], set()).add('error')
    ths = [threading.Thread(target=one, args=j, daemon=True) for j in jobs if j[1]]
    if mysrc:
        ths.append(threading.Thread(target=my_work, daemon=True))
    for th in ths:
        th.start()
    end = time.time() + per_timeout + 2
    for th in ths:
        th.join(max(0.1, end - time.time()))
    with lock:
        merged = merge_found(list(answers), targets)
        got_any = set(p[0] for p, _i in merged)
        for p in targets:
            st = state.get(p[0])
            if p[0] in got_any:
                continue
            skipped[p[0]] = 'timeout' if not st else ('error' if st == set(['error']) else 'nothing')
    found = exact(merged, want, show)
    for p, _i in merged:                     # answered, but nothing of this very episode
        if not any(pp[0] == p[0] for pp, _x in found):
            skipped[p[0]] = 'no_exact'
    if mysrc:                                # matched by number already: not filtered again by the file name
        rows, why = (my.get('r') or ([], []))
        if rows:
            found.append((mysrc[0], list(rows)))
            skipped.pop(mysrc[0][0], None)
        else:
            skipped[mysrc[0][0]] = 'error' if my.get('e') else ('timeout' if 'r' not in my else 'nothing')
        for w in why or []:
            skipped['mysrc:' + str(w.get('from'))] = w.get('why')
    if isinstance(report, dict):
        report['skipped'], report['queries'] = skipped, queries
    log('title sources: %d queries, %s; not in the list: %s' % (
        len(queries), ', '.join('%s=%d' % (p[0], len(i)) for p, i in found) or 'nothing',
        ', '.join('%s (%s)' % kv for kv in sorted(skipped.items())) or 'none'))
    return found


def heavy_queries(queries, q, alt, season=None, episode=None, cap=3):
    """the queries an add-on source (one interpreter each) is asked: the first form of each name first, then the
    other spellings, at most cap - none silently lost below the cap"""
    lead = [epmatch_first(q, season, episode), epmatch_first(alt, season, episode)]
    first = [x for x in queries if x.lower() in lead]
    out = first + [x for x in queries if x not in first]
    return out[:max(1, int(cap or 1))]


def epmatch_first(name, season, episode):
    from . import epmatch
    if not name:
        return ''
    if season not in (None, '') and episode not in (None, ''):
        return epmatch.query_for(name, season, episode).lower()
    return name.strip().lower()


def _words(text):
    return re.findall(r'\w+', re.sub(r'\[/?[A-Z]+[^\]]*\]', '', text or '').lower())


def rank(items, q):
    """titles that contain the whole query first, then those with every query word; the source's order otherwise"""
    qw = _words(q)
    if not qw:
        return items
    phrase = ' '.join(qw)

    def score(it):
        w = _words(it.get('label'))
        return 0 if phrase in ' '.join(w) else 1 if all(x in w for x in qw) else 2
    return sorted(items, key=score)          # stable: equal scores keep the source's own relevance order


def exact(found, want, show=''):
    """keep only results of the wanted season/episode (and show, when known); providers left with nothing are dropped"""
    from . import epmatch
    if want == (None, None):
        return found
    out = []
    for p, items in found:
        items = epmatch.filter_items(want, items, show=show)
        if items:
            out.append((p, items))
    return out


def se_label(want):
    return ' '.join(x for x in ('S%02d' % want[0] if want[0] is not None else '',
                                'E%02d' % want[1] if want[1] is not None else '') if x)


def _live_matches(q):
    r = _rpc('PVR.GetChannels', channelgroupid='alltv', properties=['channelnumber', 'icon'])
    ql = q.lower()
    return [c for c in (r.get('result') or {}).get('channels', []) if ql in c['label'].lower()][:30]


def own_radio_matches(q, own=None):
    """9.4.8: the owner's own stations (radio.json 'own' - My sources radio rows land there) lead the radio group"""
    if own is None:
        try:
            own = (load('radio.json', {}) or {}).get('own') or []
        except Exception:
            own = []
    qw = _words(q)
    return [{'name': x.get('name') or x.get('url'), 'url': x['url']} for x in own
            if isinstance(x, dict) and x.get('url') and qw and all(w in _words(x.get('name') or '') for w in qw)][:10]


def _radio_matches(q):
    from .radio import _get
    own = own_radio_matches(q)
    try:                    # radio-browser down / no network: the rest of the search still shows
        r = _get('/stations/search', name=q, limit=20, order='clickcount') or []
        return own + ([x for x in r if isinstance(x, dict)] if isinstance(r, list) else [])   # an error page is not a result
    except Exception as e:
        log('hub radio: %s' % e, xbmc.LOGWARNING)
        return own

def _header(handle, text, target='plugin://plugin.video.nova/?a=noop', folder=False):
    li = gold_item(text)     # 4.2.8: the skin bolds the focused row
    li.setArt({'icon': 'DefaultAddonsSearch.png', 'thumb': 'DefaultAddonsSearch.png'})
    xbmcplugin.addDirectoryItem(handle, target, li, folder)


def _empty_row(handle):
    """3.3: a list with nothing in it says so (one row that does nothing) instead of a blank screen"""
    li = xbmcgui.ListItem(T('empty'))
    li.setArt({'icon': 'DefaultFolder.png'})
    li.setProperty('IsPlayable', 'false')
    xbmcplugin.addDirectoryItem(handle, 'plugin://plugin.video.nova/?a=noop', li, False)


def _add_foreign(handle, p, it, note=None):
    """note: the grey source note after the label; '' = none (6.7.6: the group's heading already names the source)"""
    if note is None:
        note = name_of(p).split(' – ')[0]
    name = ('%s  [COLOR grey]· %s[/COLOR]' % (it['label'], note)) if note else it['label']
    li = xbmcgui.ListItem(name)
    a = it.get('art') or {}
    if it.get('thumbnail') and 'thumb' not in a:
        a['thumb'] = it['thumbnail']
    li.setArt(a)
    tag = vtag(li)
    tag.setTitle(it['label'])
    tag.setPlot(it.get('plot') or '')
    is_dir = it.get('filetype') == 'directory'
    if not is_dir:
        li.setProperty('IsPlayable', 'false' if it.get('blocked') else 'true')
    xbmcplugin.addDirectoryItem(handle, it['file'], li, is_dir)


# ------------------------------------------------------------------ 6.7.6: links by source, 3 best of each
GROUP_COLOR = 'FF4FC3F7'        # the "show N more from ..." rows: one clear colour, apart from the gold headings
HUB_CACHE, HUB_CACHE_FOR = 'NovaTV.hub.cache', 3600


def kind_of(pair):
    """the source of one row; pair = (provider, row). The Telegram engine's listing carries Telegram files,
    Real-Debrid links and Stremio servers - each is its own source (hubwait.split_source)."""
    p, it = pair
    f = it.get('file') or ''
    if p[0] == 'telescope':
        src = it.get('src') or ('rd' if 'mode=playrd' in f else 'tg')
    else:
        src = p[0]
    # 11.2: a torrent that no debrid service holds is its own group (after YouTube), from whichever source it came
    if src not in ('rd', 'torbox') and (f.startswith('magnet:') or 'plugin.video.elementum' in f):
        return 'torrent'
    return src


TITLES = 'titles'      # 6.7.7: the TMDb title rows at the top of a search are a group of their own (3 + "show more")


def group_name(kind, p=None):
    from . import srcgroups
    if kind == TITLES:
        return s('movies_series')
    if kind == 'live_tv':
        return s('live')
    if kind == 'radio':
        return s('radio')
    if p is not None and len(p) > 2 and p[0] != 'telescope':
        return name_of(p).split(' – ')[0]
    return srcgroups.name(kind)


def group_text(what, kind, n, p=None):
    name = group_name(kind, p)
    return ('+  ' + s('more_n') % (name, n)) if what == 'more' else ('-  ' + s('less') % name)


def pairs_of(found, cap=None):
    """[(provider, row)] of [(provider, rows)]; cap = the most rows taken of a source that is not Telegram"""
    return [(p, it) for p, items in found for it in (items if cap is None or p[0] == 'telescope' else items[:cap])]


def _ctx(to, q, season=None, episode=None, m=None):
    """what a "show N more" row needs to open the same list again (always in the same order: the address of a
    row must come out the same every time, the focus is put back by it)"""
    out = [('to', to), ('q', q or '')]
    for k, v in (('s', season), ('e', episode), ('m', m)):
        if v not in (None, ''):
            out.append((k, str(v)))
    return out


def _grp_target(ctx, opened, kind, what):
    from . import srcgroups
    return 'plugin://plugin.video.nova/?' + urlencode([('a', 'grp')] + list(ctx) + [
        ('x', srcgroups.dump(opened)), ('k', kind), ('was', what)])


def grp(p):
    """a "show N more from <source>" / "show fewer" row was pressed: the same list again with that group opened /
    closed (the answers of the sources are kept for a few minutes - nothing is searched again) and the focus where
    the viewer was (listfocus.update_keep)."""
    from . import listfocus, srcgroups
    to = p.get('to') if p.get('to') in ('hub_search', 'search') else 'hub_search'
    ctx = _ctx(to, p.get('q') or '', p.get('s'), p.get('e'), p.get('m'))
    opened = srcgroups.parse(p.get('x'))
    key = ''
    if p.get('was') == 'less':              # closed: the focus goes to the group's "show N more" row
        key = _grp_target(ctx, srcgroups.toggle(opened, p.get('k')), srcgroups.norm(p.get('k')), 'more')
    path = 'plugin://plugin.video.nova/?' + urlencode([('a', to)] + ctx[1:] + [('x', srcgroups.dump(opened)), ('c', '1')])
    from .common import monitor            # 11.8.0: the process's one Monitor, not a second one in listfocus
    listfocus.update_keep(path, key, mon=monitor(), wait=30.0)     # a re-search (answers expired) may take 20 s


def _cache_get(key):
    try:
        d = json.loads(_home(HUB_CACHE) or '{}')
        if d.get('k') == key and 0 <= time.time() - float(d.get('t') or 0) < HUB_CACHE_FOR:
            d['t'] = time.time()        # 6.7.6: kept while the viewer uses the list (sliding window)
            _home(HUB_CACHE, json.dumps(d))
            return d.get('v')
    except Exception:
        pass
    return None


def _cache_put(key, value):
    try:
        text = json.dumps({'k': key, 't': time.time(), 'v': value})
        if len(text) < 2000000:
            _home(HUB_CACHE, text)
    except Exception:
        pass


def _found_pack(found):
    return [[p[0], items] for p, items in found]


def _found_unpack(packed):
    by = dict((p[0], p) for p in PROVIDERS)
    return [(by[pid], items) for pid, items in packed or [] if pid in by and items]


def _draw_pair(handle, p, it):
    if p[0] == 'live_tv':
        li = xbmcgui.ListItem('%s  %s' % (it.get('channelnumber') or '', it['label']))
        li.setArt({'icon': it.get('icon') or 'DefaultTVShows.png', 'thumb': it.get('icon') or 'DefaultTVShows.png'})
        xbmcplugin.addDirectoryItem(handle, 'plugin://plugin.video.nova/?a=tv_play&id=%d' % it['channelid'], li, False)
    elif p[0] == 'radio':
        li = xbmcgui.ListItem(it.get('name', '').strip())
        li.setArt({'thumb': it.get('favicon') or 'DefaultAudio.png', 'icon': it.get('favicon') or 'DefaultAudio.png'})
        li.setProperty('IsPlayable', 'true')
        xbmcplugin.addDirectoryItem(handle, it.get('url_resolved') or it.get('url'), li, False)
    else:
        _add_foreign(handle, p, it, note=s('untested') if it.get('tested') is False else '')


def draw_groups(handle, pairs, ctx, opened):
    """the rows by source in the fixed order (Telegram, Real-Debrid, YouTube, the others, Dailymotion last): a
    heading with the source's name and how many it has, its 3 best rows, then - when it has more - one clear row
    that opens the rest in place. -> how many rows the sources have together."""
    from . import srcgroups
    entries = srcgroups.view(pairs, kind_of, opened)
    cnt = dict(srcgroups.counts(pairs, kind_of))
    first = {}
    for pair in pairs:
        first.setdefault(srcgroups.norm(kind_of(pair)), pair[0])
    last = None
    for what, kind, val in entries:
        if kind != last:
            _header(handle, '%s (%d)' % (group_name(kind, first.get(kind)), cnt.get(kind, 0)))
            last = kind
        if what == 'row':
            _draw_pair(handle, val[0], val[1])
            continue
        li = xbmcgui.ListItem('[COLOR %s][B]%s[/B][/COLOR]' % (GROUP_COLOR, group_text(what, kind, val, first.get(kind))))
        li.setArt({'icon': 'DefaultFolder.png', 'thumb': 'DefaultFolder.png'})
        li.setProperty('IsPlayable', 'false')
        xbmcplugin.addDirectoryItem(handle, _grp_target(ctx, srcgroups.toggle(opened, kind), kind, what), li, False)
    return len(pairs)


def draw_titles(handle, titles, draw, ctx, opened, top=None):
    """6.7.7: the TMDb titles of a search under the same rule as the links: a heading, the 3 best (TMDb's own
    order), then one "show N more" row; an opened list ends with "show fewer". draw(row) adds one title.
    -> how many titles there are."""
    from . import srcgroups
    if not titles:
        return 0
    _header(handle, '%s (%d)' % (s('movies_series'), len(titles)))
    for what, _k, val in srcgroups.view(titles, lambda r: TITLES, opened, top or 3):
        if what == 'row':
            draw(val)
            continue
        li = xbmcgui.ListItem('[COLOR %s][B]%s[/B][/COLOR]' % (GROUP_COLOR, group_text(what, TITLES, val)))
        li.setArt({'icon': 'DefaultFolder.png', 'thumb': 'DefaultFolder.png'})
        li.setProperty('IsPlayable', 'false')
        xbmcplugin.addDirectoryItem(handle, _grp_target(ctx, srcgroups.toggle(opened, TITLES), TITLES, what), li, False)
    return len(titles)


def hub_results(handle, q, media_item, per_provider=3, season=None, episode=None, opened=None, cached=False):
    """one merged list: movies & series (TMDb), then the links by source - Telegram, Real-Debrid, YouTube, the other
    add-ons, live channels, radio, Dailymotion last - 3 best of each, the rest of a source one press away (6.7.6).
    An episode search (season/episode given, or written in q) lists only exact season/episode matches.
    cached: the list is drawn again after a "show N more" row - the answers kept from the search are used."""
    from .common import tmdb
    from . import epmatch
    want = epmatch.wanted(q, season, episode)
    if want != (None, None):
        return hub_episode(handle, q, want, season, episode, opened=opened, cached=cached)
    key = 'hub|%s' % q
    data = _cache_get(key) if cached else None
    if not isinstance(data, dict):
        tm = {}

        def tmdb_work():
            try:
                tm['r'] = tmdb('/search/multi', query=q).get('results', [])
            except Exception:
                tm['r'] = []

        def radio_work():
            tm['radio'] = _radio_matches(q)
        th = threading.Thread(target=tmdb_work, daemon=True)
        if is_on('tmdb'):
            th.start()
        rth = threading.Thread(target=radio_work, daemon=True)     # radio-browser runs beside the add-on searches
        if is_on('radio'):
            rth.start()
        found = run_search(q)
        if th.is_alive():
            th.join(20)
        if rth.is_alive():
            rth.join(10)
        data = {'titles': [r for r in tm.get('r', []) if r.get('media_type') in ('movie', 'tv')],
                'found': _found_pack(found),
                'radio': [x for x in (tm.get('radio') or []) if x.get('url_resolved') or x.get('url')]}
        _cache_put(key, data)
    total = 0
    titles = (data.get('titles') or [])[:20]
    ctx = _ctx('hub_search', q, season, episode)
    total += draw_titles(handle, titles, lambda r: media_item(r['media_type'], r), ctx, opened)
    pairs = pairs_of(_found_unpack(data.get('found')))
    live = _live_matches(q) if is_on('live_tv') else []
    pairs += [(('live_tv',), c) for c in live]
    pairs += [(('radio',), st) for st in data.get('radio') or []]
    total += draw_groups(handle, pairs, ctx, opened)
    if not total:
        xbmcgui.Dialog().notification('TeleNova', s('none'), xbmcgui.NOTIFICATION_INFO, 4000)
    return total


# ------------------------------------------------------------------ sources of one title (3.1: no POV)
TELESCOPE = 'plugin.video.telescope'


def telegram_on():
    # kept for a minute at most (a plugin run is shorter; a long-lived caller still sees an install / removal)
    hit = _MEMO.get('tg')
    if hit and time.time() - hit[0] < 60:
        return hit[1]
    on = bool(is_on('telescope') and installed(TELESCOPE))
    _MEMO['tg'] = (time.time(), on)
    return on


def telegram_url(mediatype, tmdb_id, season=None, episode=None, title='', mode='hub', **extra):
    """TeleScope link for one exact title (TMDb id): mode=hub lists verified sources, mode=play opens its picker"""
    q = {'mode': mode, 'type': 'movie' if mediatype == 'movie' else 'tv', 'tmdb': tmdb_id, 'title': title or ''}
    if mediatype != 'movie':
        q.update(season=season, episode=episode)
    q.update(extra)
    return 'plugin://%s/?%s' % (TELESCOPE, urlencode(q))


HUB_JOB, HUB_PARTIAL = 'TeleScope.hub.job', 'TeleScope.hub.partial'     # set by the engine's hub listing (6.7.5)


def _perf(stage, extra=''):
    """6.7.5: one [TN-PERF] line in the Kodi log (tnperf.py); never in the way of what it measures"""
    try:
        from . import tnperf
        tnperf.mark(stage, extra)
    except Exception:
        pass


def _home(name, value=None):
    try:
        win = xbmcgui.Window(10000)
        if value is None:
            return win.getProperty(name) or ''
        win.setProperty(name, value)
    except Exception:
        pass
    return ''


def _mon():
    from .common import monitor         # the process's ONE Monitor
    return monitor()


def telegram_rpc(method, timeout=4, **params):
    """one call to the Telegram engine's local service (the same door accounts.telegram_status uses); None when
    the engine is not running"""
    try:
        import requests
        import xbmcvfs
        with open(xbmcvfs.translatePath('special://profile/addon_data/%s/port.json' % TELESCOPE), encoding='utf-8') as f:
            info = json.load(f)
        r = requests.post('http://127.0.0.1:%d/rpc' % info['port'], timeout=timeout,
                          json={'method': method, 'params': params, 'secret': info.get('secret')})
        return r.json().get('result')
    except Exception as e:
        log('telegram %s: %s' % (method, type(e).__name__), xbmc.LOGDEBUG)
        return None


def telegram_cancel(only_running=True):
    """6.7.5 (D2 / S7): this add-on stopped waiting for the engine's search - tell it (RPC find_cancel), so the
    search and its link tests do not go on behind a list nobody is waiting for. only_running: a search whose
    tested list already arrived (TeleScope.hub.partial == '0') has nothing left to cancel. -> the job cancelled"""
    job = _home(HUB_JOB)
    if not job or (only_running and _home(HUB_PARTIAL) == '0'):
        return ''
    telegram_rpc('find_cancel', timeout=4, job=job)
    _home(HUB_JOB, '')
    log('telegram search %s cancelled (no longer waited for)' % job[:12])
    return job


def _split_year(title, year=''):
    """'Name (2019)' / 'Name 2019' -> ('Name', '2019')"""
    m = re.match(r'^(.*?)[\s(\[]+((?:19|20)\d\d)[)\]]?\s*$', title or '')
    if m and m.group(1).strip():
        return m.group(1).strip(), year or m.group(2)
    return (title or '').strip(), year or ''


def telegram_sources(mediatype, tmdb_id, season=None, episode=None, title='', partial=False, year='', alts=()):
    """verified Telegram sources of exactly this movie / episode (TeleScope matched and probed them): [(provider, items)]
    6.7.5: partial=True asks the engine for the matched rows as soon as it has them, before the link test
    (hub &partial=1); such rows carry it['tested'] = False.
    11.0.2: without a TMDb id the engine searches by the title, the year and the other names (alts)."""
    if not telegram_on():
        return []
    extra = {'partial': 1} if partial else {}
    if not tmdb_id:
        title, year = _split_year(title, year)
        names = []
        for a in alts or ():
            a = _split_year(a)[0]
            if a and a.lower() != title.lower() and a not in names:
                names.append(a)
        if not title and names:
            title = names.pop(0)
        if not title:
            return []
        if year:
            extra['year'] = year
        if names:
            extra['alts'] = '|'.join(names[:7])
    try:
        items = _useful(read_dir(telegram_url(mediatype, tmdb_id or '', season, episode, title, **extra)))
        from . import hubwait
        if partial:
            hubwait.split_tested(items)
        hubwait.split_source(items)             # 6.7.6: Telegram / Real-Debrid / ... rows are told apart
    except Exception as e:
        log('telegram sources: %s' % e, xbmc.LOGWARNING)
        items = []
    why = _home('TeleScope.hub.skipped')
    if why:
        log('telegram sources: %s' % why)       # 11.0.2: the chats not read, and why
    p = next((x for x in PROVIDERS if x[0] == 'telescope'), None)
    return [(p, items)] if (p and items) else []


def play_with_fallback(pov_url, query, alt_query='', timeout=240, season=None, episode=None, show='', alt_show='',
                       tmdb_id=None, mediatype='movie', title=''):
    """3.1: the links of this exact title, Telegram first (matched by TMDb id and tested by the engine), then
    the other sources - one list to pick from, the way Telemedia shows its links. (pov_url is ignored: kept so
    older callers still work.)"""
    return fallback_pick(query, alt_query, season, episode, show, alt_show,
                         tmdb_id=tmdb_id, mediatype=mediatype, title=title)


def nothing_found(text):
    """11.15: nothing was found. A new install (BN Stream on Kodi keeps its own settings) starts without the Telegram
    sign-in, and the viewer only read "no exact match" (Benny, Dec 18, on Android TV, Windows and iPhone). When
    Telegram is not signed in on this device, the message says so and offers the sign-in."""
    signed = None
    if installed(TELESCOPE):
        try:
            from . import accounts
            signed = accounts.telegram_status()[0]
        except Exception as e:
            log('telegram status: %s' % e, xbmc.LOGWARNING)
    if signed is True or not installed(TELESCOPE):
        xbmcgui.Dialog().ok('TeleNova', text)
        return
    if xbmcgui.Dialog().yesno('TeleNova', text + '\n' + s('tg_off_hint'), nolabel=s('not_now'), yeslabel=s('tg_connect')):
        xbmc.executebuiltin('ActivateWindow(Videos,plugin://plugin.video.telescope/?mode=account,return)')


def hub_episode(handle, q, want, season=None, episode=None, opened=None, cached=False):
    """episode search: every source, the text states the episode, and only exact matches are listed
    (6.7.6: by source in the fixed order, 3 best of each, the rest of a source one press away)"""
    from . import epmatch
    explicit = season not in (None, '') or episode not in (None, '')
    query = epmatch.query_for(q, season, episode) if explicit else q
    key = 'ep|%s|%s|%s' % (q, season, episode)
    packed = _cache_get(key) if cached else None
    if not isinstance(packed, list):
        packed = _found_pack(exact(run_search(query), want, show=q if explicit else ''))
        _cache_put(key, packed)
    found = _found_unpack(packed)
    if not found:
        _header(handle, s('no_exact') % se_label(want))
        return
    draw_groups(handle, pairs_of(found), _ctx('hub_search', q, season, episode), opened)


def fallback_pick(query, alt_query='', season=None, episode=None, show='', alt_show='', tmdb_id=None, mediatype='movie',
                  title='', year=''):
    """3.1: Telegram (by TMDb id) and the other sources are asked at the same time. As soon as Telegram has
    links the list opens - the other sources get a few seconds at most and never hold it up."""
    want = (int(season), int(episode)) if season not in (None, '') and episode not in (None, '') else (None, None)
    pd = xbmcgui.DialogProgressBG()
    pd.create('TeleNova', s('tg_searching') if telegram_on() else s('searching'))
    tg, other = {}, {}
    try:

        def other_work():
            try:
                # 11.0.2: every source, every written form, reasons for the missing - with or without a TMDb id
                oq, oy = _split_year(show or query if want != (None, None) else query, year)
                if not oy and want == (None, None):
                    oy = _split_year(title or '')[1]
                other['r'] = title_sources(oq, alt_show or alt_query if want != (None, None) else alt_query,
                                           season, episode, per_timeout=7, year=oy or None)
            except Exception as e:
                log('other sources: %s' % e, xbmc.LOGWARNING)
        from . import hubwait
        _perf('click', 'nova')
        _home(HUB_JOB, '')                       # the job of an earlier list is never cancelled by mistake
        _home(HUB_PARTIAL, '')
        _home('TeleScope.hub.skipped', '')       # 11.1.x: no reasons of an earlier search in this list
        tg_title = title or (show if want != (None, None) else query)
        tg_alts = [x for x in ((alt_show if want != (None, None) else alt_query) or '',) if x]
        tth = threading.Thread(target=lambda: tg.update(r=telegram_sources(mediatype, tmdb_id, season, episode, tg_title,
                                                                           partial=True, alts=tg_alts)), daemon=True)
        oth = threading.Thread(target=other_work, daemon=True)
        t0 = time.time()
        tth.start()
        oth.start()
        # 6.7.5 (D2): it was tth.join(45) - a slow or stuck Telegram search held the list for 45 seconds. Now the
        # list opens when Telegram's early (not yet tested) rows arrive or after hubwait.OPEN_AFTER seconds without
        # them; a tested Telegram row opens it at once, untested rows leave the others what is left of 6 seconds.
        gave_up = False
        while True:
            rows = [it for _p, items in (tg.get('r') or []) for it in items]
            what = hubwait.step(time.time() - t0, not tth.is_alive(), len(rows),
                                any(it.get('tested', True) for it in rows), not oth.is_alive())
            if what != 'wait':
                gave_up = what == 'giveup'
                break
            if _mon().abortRequested():
                gave_up = True
                break
            xbmc.sleep(100)
        if gave_up:
            telegram_cancel(only_running=False)   # ends the engine's listing too: its thread no longer runs on
            log('telegram: no rows in %.0fs - the list opens without it' % (time.time() - t0))
        tg_found = [] if gave_up else (tg.get('r') or [])
        found = tg_found + list(other.get('r') or [])                 # Telegram links lead the list
        n_tg = sum(len(items) for _p, items in tg_found)
        untested = any(not it.get('tested', True) for _p, items in tg_found for it in items)
        _perf('list_partial' if untested else 'list_full', 'rows=%d tg=%d' % (sum(len(i) for _p, i in found), n_tg))
    finally:
        pd.close()                               # the progress bar never stays on screen after an error
    if not found and want != (None, None):
        nothing_found(s('no_exact') % se_label(want))
        return False
    meta = {'tmdb': tmdb_id, 'mediatype': mediatype, 'title': title, 'show': show or title,
            'season': season, 'episode': episode}
    return _pick(found, exact_all=want != (None, None), meta=meta)


def play_item(it, meta=None):
    """6.7.5 (D10): a Telegram file is started by the player itself with everything known about the title - name,
    kind, season / episode, the TMDb number - and without Kodi's own look at the address first. Before, PlayMedia
    played a bare address: subtitles were searched by the file name, the history and the resume point had no
    title. -> True when it was started this way (False: the caller plays the address as before)."""
    path = it.get('file') or ''
    if not path.startswith(('http://', 'https://')):
        return False
    meta = meta or {}
    try:
        li = xbmcgui.ListItem(meta.get('title') or it.get('label') or '', path=path)
        a = dict(it.get('art') or {})
        if it.get('thumbnail') and 'thumb' not in a:
            a['thumb'] = it['thumbnail']
        if a:
            li.setArt(a)
        tag = vtag(li)
        ep = meta.get('mediatype') not in (None, '', 'movie')
        tag.setTitle(meta.get('title') or it.get('label') or '')
        tag.setPlot(it.get('plot') or '')
        tag.setMediaType('episode' if ep else 'movie')
        if ep:
            tag.setTvShowTitle(meta.get('show') or meta.get('title') or '')
            if str(meta.get('season') or '').isdigit():
                tag.setSeason(int(meta['season']))
            if str(meta.get('episode') or '').isdigit():
                tag.setEpisode(int(meta['episode']))
        if meta.get('tmdb'):
            tag.setUniqueIDs({'tmdb': str(meta['tmdb'])}, 'tmdb')
        li.setContentLookup(False)
        li.setProperty('IsPlayable', 'true')
        if meta.get('resume'):                   # V10 K2: another link of the same film goes on from the same second
            li.setProperty('StartOffset', '%.1f' % float(meta['resume']))
        from .player_menus import _pl            # the process's ONE Player
        _pl().play(path, li)
        return True
    except Exception as e:
        log('play with details: %s' % e, xbmc.LOGWARNING)
        return False


def _pick(found, exact_all=False, meta=None):
    """the list of links of one title. 6.7.6: by source in the fixed order (Telegram, Real-Debrid, YouTube, the
    others, Dailymotion last), the 3 best of each; "show N more from <source>" opens the rest in the same window
    and the selection stays where it was."""
    from . import srcgroups
    pairs = pairs_of(found, None if exact_all else 10)       # every exact match is listed
    if not pairs:
        nothing_found(s('none'))
        return False
    first = {}
    for pair in pairs:
        first.setdefault(srcgroups.norm(kind_of(pair)), pair[0])
    opened, pre = [], -1
    from . import linkrun                           # V10 K2 (flags novatile / midfail, off)
    novatile = linkrun.on('novatile')
    if novatile:
        linkrun.warm([it for p, it in pairs if p[0] == 'telescope'])
    while True:
        entries = srcgroups.view(pairs, kind_of, opened)
        labels = []
        skip = skipped_line(_home('TeleScope.hub.skipped'))
        for what, kind, val in entries:
            if what != 'row':
                labels.append('[COLOR %s][B]%s[/B][/COLOR]' % (GROUP_COLOR, group_text(what, kind, val, first.get(kind))))
                continue
            note = group_name(kind, first.get(kind))
            if val[1].get('tested') is False:       # 6.7.5: an early Telegram row - its link was not tested yet
                note = '%s · %s' % (note, s('untested'))
            labels.append('%s  [COLOR grey]· %s[/COLOR]' % (val[1]['label'], note))
        if skip:                                    # 11.1.x: the Telegram chats not read, and why - never silent
            entries = entries + [('note', None, None)]
            labels.append('[COLOR grey][I]%s[/I][/COLOR]' % skip)
        i = xbmcgui.Dialog().select(s('pick'), labels, preselect=pre)
        if i >= 0 and entries[i][0] == 'note':
            xbmcgui.Dialog().ok('TeleNova', skip)
            pre = i
            continue
        if i < 0 or entries[i][0] == 'row':
            break
        opened = srcgroups.toggle(opened, entries[i][1])
        pre = srcgroups.focus_at(srcgroups.view(pairs, kind_of, opened), entries[i][1])
    # the list is no longer waited for (a row was chosen, or the window was closed): a Telegram search that is
    # still testing links stops, and the line is free for the file that starts now
    if i < 0 or not novatile:                       # V10 P7: the failover needs the finished list
        telegram_cancel()
    if i < 0:
        return False
    p, it = entries[i][2]
    _perf('picked', 'row=%d of %d' % (i + 1, len(pairs)))
    if it.get('blocked'):                           # cannot play on this device: the reason, never a dead click
        why(it['blocked'])
        return False
    try:
        rows = [dict(x, src=q[0], src_name=name_of(q)) for q, x in pairs]
        if linkrun.press(rows, next(n for n, pair in enumerate(pairs) if pair[1] is it), meta):
            return True
    except Exception as e:
        log('link run: %s' % type(e).__name__, xbmc.LOGWARNING)
    if it.get('filetype') == 'directory':
        xbmc.executebuiltin('ActivateWindow(Videos,%s,return)' % it['file'])
    elif not (p[0] == 'telescope' and play_item(it, meta)):
        xbmc.executebuiltin('PlayMedia(%s)' % it['file'])
    return True


def library(handle, url):
    """all providers by category, plus the Russian studio channels"""
    col = {'he': 0, 'en': 1, 'ru': 2}[ui_lang()]
    st = status()
    for cat, names in CATS:
        if cat == 'russian':
            n = len(RUSSIAN) + 1
        else:
            n = len([p for p in PROVIDERS if p[3] == cat and st.get(p[0], {}).get('stable', True)])
        if n:
            li = xbmcgui.ListItem('%s  [COLOR grey](%d)[/COLOR]' % (names[col], n))
            li.setArt({'icon': 'DefaultAddonVideo.png', 'thumb': 'DefaultAddonVideo.png'})
            xbmcplugin.addDirectoryItem(handle, url(a='lib_cat', cat=cat), li, True)
    li = gold_item(s('sources'))
    li.setArt({'icon': 'DefaultAddonProgram.png'})
    xbmcplugin.addDirectoryItem(handle, url(a='sources'), li, True)
    xbmcplugin.endOfDirectory(handle, cacheToDisc=False)


def library_cat(handle, url, cat):
    col = {'he': 0, 'en': 1, 'ru': 2}[ui_lang()]
    if cat == 'russian':
        for cid, names in RUSSIAN:
            li = xbmcgui.ListItem(names[col])
            li.setArt({'icon': 'special://home/addons/plugin.video.youtube/icon.png', 'thumb': 'special://home/addons/plugin.video.youtube/icon.png'})
            xbmcplugin.addDirectoryItem(handle, url(a='yt_channel', id=cid), li, True)
        li = xbmcgui.ListItem(('ארכיון האינטרנט – סרטים סובייטיים', 'Internet Archive – Soviet films', 'Internet Archive – советские фильмы')[col])
        li.setArt({'icon': 'DefaultAddonVideo.png'})
        xbmcplugin.addDirectoryItem(handle, url(a='ia_search', q='@soviet'), li, True)
        xbmcplugin.endOfDirectory(handle, cacheToDisc=False)
        return
    st = status()
    for p in PROVIDERS:
        if p[3] != cat or not st.get(p[0], {}).get('stable', True):
            continue
        ok = available(p)
        label = name_of(p) if ok else '%s  [COLOR grey](%s)[/COLOR]' % (name_of(p), T('lib_install'))
        li = xbmcgui.ListItem(label)
        ic = 'special://home/addons/%s/icon.png' % p[1] if ok else 'DefaultAddonVideo.png'
        li.setArt({'icon': ic, 'thumb': ic})
        li.addContextMenuItems([(s('settings'), 'Addon.OpenSettings(%s)' % p[1])] if ok else [])
        xbmcplugin.addDirectoryItem(handle, url(a='lib_open', id=p[0]), li, True)
    xbmcplugin.endOfDirectory(handle, cacheToDisc=False)


def open_provider(handle, pid, q=''):
    """a provider's own menu (or a query), shown *inside* NovaTV; installs on first use"""
    p = next(x for x in PROVIDERS if x[0] == pid)
    if p[4] == 'internal:ia':          # the add-on's scraper no longer plays: NovaTV's own Archive listing
        return ia_search(handle, q)
    if p[4] == 'internal:mysrc':       # 9.4.8: My sources - a query lists their hits, else the My sources screen
        from . import mysources
        if not q:
            return mysources.route('mysrc', {})
        for it in mysources.search(q):
            _add_foreign(handle, p, it, note=it.get('source') or '')
        xbmcplugin.endOfDirectory(handle, cacheToDisc=False)
        return
    if not installed(p[1]):
        from .iptv import install_addon
        xbmcgui.Dialog().notification('TeleNova', '%s: %s' % (T('lib_install'), name_of(p)), xbmcgui.NOTIFICATION_INFO, 3000)
        if not install_addon(p[1]):
            xbmcgui.Dialog().ok('TeleNova', '%s\n%s' % (T('bk_fail'), p[1]))
            return xbmcplugin.endOfDirectory(handle, False)
    path = build_url(p, q) if q and p[4] else 'plugin://%s/' % p[1]
    items = guard(read_dir(path))
    for it in items:
        lab = it.get('label') or ''
        li = xbmcgui.ListItem(lab)
        a = it.get('art') or {}
        if it.get('thumbnail') and 'thumb' not in a:
            a['thumb'] = it['thumbnail']
        li.setArt(a)
        vtag(li).setPlot(it.get('plot') or '')
        is_dir = it.get('filetype') == 'directory'
        if not is_dir:
            li.setProperty('IsPlayable', 'false' if it.get('blocked') else 'true')
        xbmcplugin.addDirectoryItem(handle, it['file'], li, is_dir)
    if not items:
        _empty_row(handle)
    xbmcplugin.endOfDirectory(handle, cacheToDisc=False)


def list_rows(handle, rows):
    for it in rows:
        li = xbmcgui.ListItem(it['label'])
        li.setArt(it.get('art') or {})
        tag = vtag(li)
        tag.setTitle(it['label'])
        tag.setPlot(it.get('plot') or '')
        li.setProperty('IsPlayable', 'false' if it.get('blocked') else 'true')
        xbmcplugin.addDirectoryItem(handle, it['file'], li, False)


def yt_channel(handle, url, cid, token=''):
    from . import yt
    videos, nxt = yt.channel(cid, token)
    list_rows(handle, yt_rows(videos))
    if not videos and not nxt:
        _empty_row(handle)
    if nxt:
        li = xbmcgui.ListItem('%s >>' % T('next_page'))
        xbmcplugin.addDirectoryItem(handle, url(a='yt_channel', id=cid, token=nxt), li, True)
    xbmcplugin.setContent(handle, 'videos')
    xbmcplugin.endOfDirectory(handle, cacheToDisc=False)


def ia_search(handle, q):
    from . import ia
    rows = ia_rows(ia.search(q))
    for it in rows:
        li = xbmcgui.ListItem(it['label'])
        li.setArt(it['art'])
        vtag(li).setPlot(it['plot'])
        xbmcplugin.addDirectoryItem(handle, it['file'], li, True)
    if not rows:
        _empty_row(handle)
    xbmcplugin.setContent(handle, 'movies')
    xbmcplugin.endOfDirectory(handle, cacheToDisc=False)


def ia_item(handle, identifier):
    from . import ia
    thumb = 'https://archive.org/services/img/%s' % identifier
    files = ia.files(identifier)
    if not files:
        _empty_row(handle)
    for f in files:
        li = xbmcgui.ListItem(f['title'])
        li.setArt({'thumb': thumb, 'poster': thumb, 'fanart': thumb})
        tag = vtag(li)
        meta = f.get('meta') or {}
        tag.setTitle(f['title'])
        tag.setMediaType('movie')
        tag.setPlot(meta.get('plot', ''))
        if meta.get('year', '').isdigit():
            tag.setYear(int(meta['year']))
        if meta.get('genre'):
            tag.setGenres([g.strip() for g in re.split(r'[;,]', meta['genre']) if g.strip()][:3])
        tag.setTagLine(meta.get('title', '') if meta.get('title') != f['title'] else '')
        li.setProperty('IsPlayable', 'true')
        target = 'plugin://plugin.video.nova/?' + urlencode({'a': 'ia_play', 'u': f['url'], 't': f['title'], 'id': identifier})
        xbmcplugin.addDirectoryItem(handle, target, li, False)
    xbmcplugin.setContent(handle, 'videos')
    xbmcplugin.endOfDirectory(handle, cacheToDisc=False)


def ia_play(handle, u, t, identifier=''):
    """resolve an Archive film with its details, so the player knows it is a movie (subtitles, history)"""
    li = xbmcgui.ListItem(t, path=u)
    thumb = 'https://archive.org/services/img/%s' % identifier if identifier else ''
    li.setArt({'thumb': thumb, 'poster': thumb})
    tag = vtag(li)
    tag.setTitle(t)
    tag.setMediaType('movie')
    from .common import no_lookup
    no_lookup(li, u)                        # 7.0.2 (K5)
    xbmcplugin.setResolvedUrl(handle, True, li)


def dm_search(handle, q):
    from . import dm
    rows = dm_rows(dm.search(q))
    list_rows(handle, rows)
    if not rows:
        _empty_row(handle)
    xbmcplugin.setContent(handle, 'videos')
    xbmcplugin.endOfDirectory(handle, cacheToDisc=False)


def yt_search(handle, q):
    from . import yt
    rows = yt_rows(yt.search(q))
    list_rows(handle, rows)
    if not rows:
        _empty_row(handle)
    xbmcplugin.setContent(handle, 'videos')
    xbmcplugin.endOfDirectory(handle, cacheToDisc=False)


def _row(handle, url, pid, label, flags, on, icon):
    li = xbmcgui.ListItem('[COLOR %s]●[/COLOR] %s  [COLOR grey](%s)[/COLOR]' % ('limegreen' if on else 'grey', label, ', '.join(flags)))
    li.setArt({'icon': icon, 'thumb': icon})
    li.addContextMenuItems([(s('toggle'), 'RunPlugin(%s)' % url(a='prov_toggle', id=pid))])
    xbmcplugin.addDirectoryItem(handle, url(a='prov_toggle', id=pid), li, False)
    return li


def sources_screen(handle, url):
    """every source NovaTV searches: a green dot = searched, grey = ignored by every search"""
    st = status()
    li = gold_item(_mysrc_label())                                      # 7.0.3 M: first row -> My sources
    li.setArt({'icon': 'DefaultAddonService.png'})
    xbmcplugin.addDirectoryItem(handle, url(a='mysrc'), li, True)
    for key, a, icon in (('install_all', 'prov_install_all', 'DefaultAddonService.png'),
                         ('all_on', 'prov_all_on', 'DefaultAddonService.png'), ('all_off', 'prov_all_off', 'DefaultAddonService.png')):
        li = gold_item(s(key))
        li.setArt({'icon': icon})
        xbmcplugin.addDirectoryItem(handle, url(a=a), li, False)
    _header(handle, s('builtin'))
    lang = {'he': 0, 'en': 1, 'ru': 2}[ui_lang()]
    for pid, names in BUILTIN:
        _row(handle, url, pid, names[lang], [s('on') if is_on(pid) else s('off'), s('searchable')], is_on(pid), 'DefaultAddonVideo.png')
    _header(handle, s('addons'))
    for p in PROVIDERS:
        ok = available(p)
        flags = [s('on') if is_on(p[0]) else s('off')]
        if not ok:
            flags.append(s('not_inst'))
        if not st.get(p[0], {}).get('stable', True):
            flags.append(s('unstable'))
        flags.append(s('searchable') if p[4] or p[0] == 'pov' else s('browse'))   # POV: through the TMDb titles
        li = _row(handle, url, p[0], name_of(p), flags, is_on(p[0]) and ok,
                  'special://home/addons/%s/icon.png' % p[1] if ok else 'DefaultAddonVideo.png')
        if installed(p[1]):
            li.addContextMenuItems([(s('settings'), 'Addon.OpenSettings(%s)' % p[1])])
    xbmcplugin.endOfDirectory(handle, cacheToDisc=False)


def toggle(pid):
    m = enabled_map()
    m[pid] = not is_on(pid)
    save('providers.json', m)
    forget()
    p = next((x for x in PROVIDERS if x[0] == pid), None)
    if m[pid] and p and not available(p):                # switched on but missing: install it now
        from .iptv import install_addon
        install_addon(p[1], timeout=90)
        forget()


def set_all(on):
    save('providers.json', {pid: bool(on) for pid in [b[0] for b in BUILTIN] + [p[0] for p in PROVIDERS]})
    forget()


def install_all():
    from .iptv import install_addon
    st = status()
    todo = [p for p in PROVIDERS if not installed(p[1]) and st.get(p[0], {}).get('stable', True)]
    from .tnprogress import Progress
    pd = Progress('TeleNova', s('install_all'))
    for i, p in enumerate(todo):
        if pd.iscanceled():
            break
        pd.step(i + 1, len(todo), name_of(p))
        install_addon(p[1], timeout=90)
    pd.close()
    forget()
