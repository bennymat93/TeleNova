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

TOPICS = ('player', 'skip-intro', 'themes', 'settings', 'sources', 'subtitles', 'search', 'episodes', 'info', 'home')

BUILTIN = {
    'he': {
        'player': ('הנגן', 'שמאל/ימין לאורך השורה, OK לבחירה, למעלה לסגירה. AI פותח את חלון הכתוביות החכמות. '
                           '"דלג על הפתיח" מופיע רק בזמן הפתיח.'),
        'skip-intro': ('דילוג על הפתיח', 'הזמנים נלקחים מפרקי הקובץ (Intro/Opening) או ממה שדילגת ידנית בפרק קודם '
                                        'של אותה עונה. דילוג אוטומטי - בהגדרות (כבוי כברירת מחדל).'),
        'themes': ('ערכות נושא', 'בחירת ערכת צבעים לממשק. "לילה נובה" היא ברירת המחדל, "קלאסי" הוא המראה הקודם. '
                                 'הבחירה מסונכרנת בין המכשירים.'),
    },
    'en': {
        'player': ('Player', 'Left/Right along the row, OK to choose, Up to close. AI opens the smart subtitles panel. '
                             '"Skip intro" shows only during the intro.'),
        'skip-intro': ('Skip intro', 'Times come from the file chapters (Intro/Opening) or from what you skipped by hand '
                                     'in an earlier episode of the season. Auto-skip is in settings (off by default).'),
        'themes': ('Themes', 'Pick the colour theme. "Nova Night" is the default, "Classic" is the previous look. '
                             'Synced across devices.'),
    },
    'ru': {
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
    return [os.path.join(root, 'resources', 'web', rel), os.path.join(root, 'web', rel),
            os.path.join(os.path.dirname(root), 'web', rel),
            os.path.join(os.path.dirname(os.path.dirname(root)), 'web', rel)]


def parse(data, topic):
    """(title, text) of one topic from a parsed help file, or None"""
    if isinstance(data, dict) and isinstance(data.get('topics'), list):
        for t in data['topics']:
            if isinstance(t, dict) and t.get('id') == topic:
                return (t.get('title') or topic, _strip(t.get('body') or t.get('text') or t.get('html') or ''))
        return None
    if isinstance(data, dict) and topic in data:
        v = data[topic]
        if isinstance(v, dict):
            return (v.get('title') or topic, _strip(v.get('body') or v.get('text') or v.get('html') or ''))
        return (topic, _strip(str(v)))
    return None


def find(topic, addon_path, lang='he'):
    for lg in (lang, 'he', 'en'):
        for p in candidates(addon_path, lg):
            if os.path.isfile(p):
                try:
                    with io.open(p, encoding='utf-8') as f:
                        r = parse(json.load(f), topic)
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
