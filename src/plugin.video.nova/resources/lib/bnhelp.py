# -*- coding: utf-8 -*-
"""v8: the Kodi twin of window.TNHelp - a "?" entry in each BN menu / dialog opens xbmcgui.Dialog().textviewer with
the help topic. The text is read at runtime from the web help file (web/data/help/<lang>.json, the same topic ids as
TNHelp.button('<topic>')) when it is present on the device, else a short built-in text.

Accepted file shapes: {"<id>": {"title": .., "body"|"text": ..}}, {"<id>": "text"} or
{"topics": [{"id": .., "title": .., "body"|"text"|"html": ..}]}. HTML tags are stripped for the text viewer."""
import io
import json
import os
import re

TOPICS = ('player', 'skip-intro', 'themes', 'settings', 'sources', 'subtitles', 'search', 'episodes', 'info', 'home', 'catalog')

# 11.12.0: the catalogue texts name the settings category as settings.xml shows it (#30101 in strings.po: he
# 'הקטלוג העולמי', ru 'Мировой каталог'; they said 'מאגר תוכן גלובלי' / 'Глобальный каталог', names no screen has)
BUILTIN = {
    'he': {
        'catalog': ('הקטלוג הפתוח ונתוני המערכת', 'הקטלוג הפתוח: מאות אלפי סרטים וסדרות ממקורות פתוחים (Wikidata, TVmaze, '
                    'anime-offline-database, Internet Archive) לפי סוג, ז׳אנר, מדינה, שפה, עשור ושנה, וחיפוש בעברית, אנגלית '
                    'ורוסית. כותר עם מזהה TMDB נפתח כרגיל; אחר - תקציר ואז החיפוש הרגיל.\n\n'
                    'הגדרות > "הקטלוג העולמי": כבוי = התפריט והמספרים נעלמים והאפליקציה עובדת כמו קודם (TMDB/Cinemeta). '
                    'מתחתיו מתג לכל חלק (Wikidata, TVmaze, אנימה, Internet Archive, ספירות TMDB). ההגדרות מסונכרנות בין המכשירים.\n\n'
                    'נתוני המערכת (הגדרות ומערכת): מספרים מדויקים - רק של החלקים הפעילים - ועוד ערוצים, רדיו, מקורות ותוספים '
                    'בקודי הזה. כשחלק כבוי, הספירות של הקטלוג מחושבות מחדש או מוסתרות - לעולם לא ניחוש.'),
        'player': ('הנגן', 'שמאל/ימין לאורך השורה, OK לבחירה, למעלה לסגירה. AI פותח את חלון הכתוביות החכמות. '
                           '"דלג על הפתיח" מופיע רק בזמן הפתיח.'),
        'skip-intro': ('דילוג על הפתיח', 'הזמנים נלקחים מפרקי הקובץ (Intro/Opening) או ממה שדילגת ידנית בפרק קודם '
                                        'של אותה עונה. דילוג אוטומטי - בהגדרות (כבוי כברירת מחדל).'),
        'themes': ('ערכות נושא', 'בחירת ערכת צבעים לממשק. "לילה נובה" היא ברירת המחדל, "קלאסי" הוא המראה הקודם. '
                                 'הבחירה מסונכרנת בין המכשירים.'),
    },
    'en': {
        'catalog': ('Open catalogue and System data', 'The open catalogue: hundreds of thousands of films and series from open '
                    'sources (Wikidata, TVmaze, anime-offline-database, Internet Archive) by type, genre, country, language, '
                    'decade and year, with search in Hebrew, English and Russian. A title with a TMDB id opens as usual; '
                    'otherwise a plot, then the normal search.\n\n'
                    'Settings > "Global catalogue": off = the menu and its numbers go away and the app works as before '
                    '(TMDB/Cinemeta). Under it, one switch per part (Wikidata, TVmaze, anime, Internet Archive, TMDB counts). '
                    'These settings sync between devices.\n\n'
                    'System data (Settings and system): exact numbers of the active parts only, plus the channels, radio, '
                    'sources and add-ons on this Kodi. With a part off, catalogue counts are recounted or hidden - never guessed.'),
        'player': ('Player', 'Left/Right along the row, OK to choose, Up to close. AI opens the smart subtitles panel. '
                             '"Skip intro" shows only during the intro.'),
        'skip-intro': ('Skip intro', 'Times come from the file chapters (Intro/Opening) or from what you skipped by hand '
                                     'in an earlier episode of the season. Auto-skip is in settings (off by default).'),
        'themes': ('Themes', 'Pick the colour theme. "Nova Night" is the default, "Classic" is the previous look. '
                             'Synced across devices.'),
    },
    'ru': {
        'catalog': ('Открытый каталог и данные системы', 'Открытый каталог: сотни тысяч фильмов и сериалов из открытых '
                    'источников (Wikidata, TVmaze, anime-offline-database, Internet Archive) по типу, жанру, стране, языку, '
                    'десятилетию и году, поиск на иврите, английском и русском. Название с id TMDB открывается как обычно; '
                    'иначе - описание, затем обычный поиск.\n\n'
                    'Настройки > «Мировой каталог»: выкл. = меню и числа исчезают, приложение работает как раньше '
                    '(TMDB/Cinemeta). Под ним переключатель для каждой части (Wikidata, TVmaze, аниме, Internet Archive, '
                    'счётчики TMDB). Настройки синхронизируются между устройствами.\n\n'
                    'Данные системы (Настройки и система): точные числа только активных частей, а также каналы, радио, '
                    'источники и дополнения на этом Kodi. Если часть выключена, числа каталога пересчитываются или скрыты.'),
        'player': ('Плеер', 'Влево/вправо по ряду, OK - выбор, вверх - закрыть. AI открывает панель умных субтитров. '
                            '"Пропустить заставку" видна только во время заставки.'),
        'skip-intro': ('Пропуск заставки', 'Время берётся из глав файла (Intro/Opening) или из ручного пропуска в '
                                           'прошлой серии сезона. Автопропуск - в настройках (выключен).'),
        'themes': ('Темы', '"Ночь Нова" - по умолчанию, "Классика" - прежний вид. Синхронизируется между устройствами.'),
    },
}


def _strip(t):
    t = re.sub(r'<\s*(br|/p|/li|/h\d)\s*/?>', '\n', t or '', flags=re.I)
    t = re.sub(r'<li[^>]*>', '- ', t, flags=re.I)
    t = re.sub(r'<[^>]+>', '', t)
    t = t.replace('&nbsp;', ' ').replace('&amp;', '&').replace('&lt;', '<').replace('&gt;', '>').replace('&quot;', '"')
    return re.sub(r'\n{3,}', '\n\n', t).strip()


def candidates(addon_path, lang):
    root = os.path.normpath(addon_path)
    rel = os.path.join('data', 'help', '%s.json' % lang)
    return [os.path.join(root, 'resources', 'help', 'web', '%s.json' % lang),
            os.path.join(root, 'resources', 'web', rel), os.path.join(root, 'web', rel),
            os.path.join(os.path.dirname(root), 'web', rel),
            os.path.join(os.path.dirname(os.path.dirname(root)), 'web', rel)]


ALIASES = {'skip-intro': 'player.skipintro', 'sources': 'links', 'subtitles': 'subs', 'episodes': 'title',
           'info': 'title'}
HEAD = {'he': ('שלבים', 'אפשרויות', 'טיפים', 'מגבלות', 'פתרון בעיות'),
        'en': ('Steps', 'Options', 'Tips', 'Limits', 'Troubleshooting'),
        'ru': ('Шаги', 'Параметры', 'Советы', 'Ограничения', 'Если не работает')}


def _pairs(v):
    out = []
    for x in v or []:
        if isinstance(x, (list, tuple)) and x:
            out.append('- %s: %s' % (x[0], x[1] if len(x) > 1 else ''))
        elif x:
            out.append('- %s' % x)
    return out


def _structured(v, lang):
    """the web TNHelp topic shape {title, summary, steps, options, tips, limits, trouble, kodi} -> text"""
    h = HEAD.get(lang) or HEAD['en']
    parts = [_strip(v.get('summary') or '')]
    if v.get('kodi'):
        parts.append(_strip(v['kodi']))
    steps = ['%d. %s' % (i + 1, _strip(x)) for i, x in enumerate(v.get('steps') or []) if x]
    for name, lines in ((h[0], steps), (h[1], _pairs(v.get('options'))), (h[2], _pairs(v.get('tips'))),
                        (h[3], _pairs(v.get('limits'))), (h[4], _pairs(v.get('trouble')))):
        if lines:
            parts.append('[B]%s[/B]' % name + chr(10) + chr(10).join(_strip(l) for l in lines))
    return (chr(10) * 2).join(p for p in parts if p)


def _topic_text(v, lang):
    if any(k in v for k in ('summary', 'steps', 'options')):
        return _structured(v, lang)
    return _strip(v.get('body') or v.get('text') or v.get('html') or '')


def parse(data, topic, lang='he'):
    """(title, text) of one topic from a parsed help file, or None"""
    if isinstance(data, dict) and isinstance(data.get('topics'), dict):
        t = data['topics']
        key = topic if topic in t else ALIASES.get(topic)
        v = t.get(key) if key else None
        if isinstance(v, dict):
            return (v.get('title') or topic, _topic_text(v, lang))
        return None
    if isinstance(data, dict) and isinstance(data.get('topics'), list):
        for t in data['topics']:
            if isinstance(t, dict) and t.get('id') == topic:
                return (t.get('title') or topic, _topic_text(t, lang))
        return None
    if isinstance(data, dict) and topic in data:
        v = data[topic]
        if isinstance(v, dict):
            return (v.get('title') or topic, _topic_text(v, lang))
        return (topic, _strip(str(v)))
    return None


def find(topic, addon_path, lang='he'):
    # 11.12.0: the next language is English, then Hebrew (as the web help's pick()): an English / Russian viewer whose
    # file lacks the topic was shown the Hebrew text before the English one
    for lg in [x for i, x in enumerate((lang, 'en', 'he')) if x not in (lang, 'en', 'he')[:i]]:
        for p in candidates(addon_path, lg):
            if os.path.isfile(p):
                try:
                    with io.open(p, encoding='utf-8') as f:
                        r = parse(json.load(f), topic, lg)
                except (IOError, OSError, ValueError):
                    r = None
                if r and r[1]:
                    return r
    b = BUILTIN.get(lang) or BUILTIN['en']
    if topic in b:
        return b[topic]
    return (topic, '')


def show(topic, addon_path, lang='he'):
    import xbmcgui
    title, text = find(topic, addon_path, lang)
    xbmcgui.Dialog().textviewer(title, text or '-')
