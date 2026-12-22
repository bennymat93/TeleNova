# -*- coding: utf-8 -*-
"""V10 K2: the settings of plugin.video.nova in Hebrew, English and Russian.

    python src/tools/settings_lang.py           literal labels of settings.xml -> string numbers + the 3 strings.po
    python src/tools/settings_lang.py --check   exit 1 when a label is still a literal or a strings.po is stale

A new setting: write its English label in settings.xml as before, add the line (en, he, ru) at the END of ROWS
(the place in the list is the string number) and run the tool. After a merge conflict in settings.xml: take either
side and run the tool again - it is idempotent. It also keeps MOVED in their categories (K6)."""
import io
import os
import re
import sys

NOVA = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'plugin.video.nova'))
XML = os.path.join(NOVA, 'resources', 'settings.xml')
FIRST = 30100
ROWS = [
    # categories
    ('General', u'כללי', u'Общие'),
    ('Global catalogue', u'הקטלוג העולמי', u'Мировой каталог'),
    ('Appearance and player', u'מראה ונגן', u'Вид и плеер'),
    ('Sleep (fell asleep while watching)', u'שינה (נרדמתי בצפייה)', u'Сон (заснул при просмотре)'),
    ('Subtitles', u'כתוביות', u'Субтитры'),
    ('Sources', u'מקורות', u'Источники'),
    ('Live TV', u'שידור חי', u'Прямой эфир'),
    ('V10 preview', u'V10 - תצוגה מוקדמת', u'V10 - предпросмотр'),
    ('Backup and sync', u'גיבוי וסנכרון', u'Копия и синхронизация'),
    # general
    ('TMDb API key (v3, optional)', u'מפתח TMDb (v3, רשות)', u'Ключ TMDb API (v3, необязательно)'),
    ('Metadata language', u'שפת המידע על סרטים וסדרות', u'Язык описаний'),
    # 11.14.0: the product name BN Stream in the source text too (the .po already showed it; no visible change)
    ('Open BN Stream on Kodi start', u'פתיחת BN Stream עם הפעלת Kodi', u'Открывать BN Stream при запуске Kodi'),
    ('Navigation sounds', u'צלילי ניווט', u'Звуки навигации'),
    ('Light mode: no background extras (best for TV boxes)', u'מצב קל: בלי תוספות ברקע (מומלץ לסטרימרים)',
     u'Лёгкий режим: без фоновых дополнений (лучше для ТВ-приставок)'),
    ('News and weather ticker at the bottom of the home screen', u'פס חדשות ומזג אוויר בתחתית מסך הבית',
     u'Строка новостей и погоды внизу главного экрана'),
    ('Weather city', u'עיר למזג האוויר', u'Город для погоды'),
    # global catalogue
    ('Global catalogue (off = as before: TMDB / Cinemeta only)', u'הקטלוג העולמי (כבוי = כמו קודם: TMDB / Cinemeta בלבד)',
     u'Мировой каталог (выкл. = как раньше: только TMDB / Cinemeta)'),
    ('   Wikidata films and series', u'   סרטים וסדרות מ-Wikidata', u'   Фильмы и сериалы Wikidata'),
    ('   TVmaze series', u'   סדרות מ-TVmaze', u'   Сериалы TVmaze'),
    ('   Anime (anime-offline-database)', u'   אנימה (anime-offline-database)', u'   Аниме (anime-offline-database)'),
    ('   Free classics (Internet Archive)', u'   קלאסיקות חינם (Internet Archive)', u'   Бесплатная классика (Internet Archive)'),
    ('   TMDB counts in System data', u'   מספרי TMDB בנתוני המערכת', u'   Счётчики TMDB в данных системы'),
    ('Help: the catalogue and System data', u'עזרה: הקטלוג ונתוני המערכת', u'Справка: каталог и данные системы'),
    # appearance and player
    ('Theme: choose the colour theme (Nova Night, Classic and more)', u'ערכת נושא: בחירת צבעים (Nova Night, Classic ועוד)',
     u'Тема: выбор цветов (Nova Night, Classic и другие)'),
    ('Reduce animations', u'פחות אנימציות', u'Меньше анимации'),
    ('Show a Skip intro / Next episode button', u'הצגת כפתור דילוג על פתיח / הפרק הבא', u'Кнопка «Пропустить заставку» / «Следующая серия»'),
    ('Skip the intro automatically', u'דילוג אוטומטי על הפתיח', u'Пропускать заставку автоматически'),
    ('Learn intro times from my manual skips', u'ללמוד את זמני הפתיח מהדילוגים שלי', u'Запоминать заставки по моим пропускам'),
    ('Use the community intro database (TheIntroDB, exact episode only)', u'שימוש במאגר הפתיחים הקהילתי (TheIntroDB, לפרק המדויק בלבד)',
     u'Использовать общую базу заставок (TheIntroDB, только точная серия)'),
    ('Help (?) - themes and skip intro', u'עזרה (?) - ערכות נושא ודילוג על פתיח', u'Справка (?) - темы и пропуск заставки'),
    ('Resume the same video', u'המשך של אותו סרטון', u'Продолжение того же видео'),
    ('Ask (Kodi)', u'לשאול (Kodi)', u'Спросить (Kodi)'),
    ('Always', u'תמיד', u'Всегда'),
    ('Never', u'אף פעם', u'Никогда'),
    # sleep
    ('Detect falling asleep during playback (opt-in, needs a linked watch/band hub)',
     u'זיהוי הירדמות בזמן צפייה (רשות, דורש קישור לשעון / צמיד)', u'Определять засыпание при просмотре (по желанию, нужны часы / браслет)'),
    ('Link to the watch / sensor hub (code)', u'קישור לשעון / לחיישנים (קוד)', u'Связь с часами / датчиками (код)'),
    ('Hub link code', u'קוד הקישור', u'Код связи'),
    ('Wait after detection (minutes)', u'המתנה אחרי זיהוי (דקות)', u'Ждать после определения (минуты)'),
    ('"Still watching?" prompt time (seconds, always shown)', u'זמן השאלה "עדיין צופים?" (שניות, מוצגת תמיד)',
     u'Время вопроса «Ещё смотрите?» (секунды, показывается всегда)'),
    ('Then', u'ואז', u'Затем'),
    ('Pause', u'השהיה', u'Пауза'),
    ('Pause and open Fell asleep', u'השהיה ופתיחת "נרדמתי"', u'Пауза и открыть «Заснул»'),
    ('Stop', u'עצירה', u'Стоп'),
    ('Mark only', u'סימון בלבד', u'Только отметить'),
    ('Resume from', u'המשך מ-', u'Продолжать с'),
    ('Estimated sleep moment - margin', u'רגע ההירדמות המשוער פחות מרווח', u'Примерный момент засыпания минус запас'),
    ('Stop - wait - margin', u'העצירה פחות ההמתנה פחות מרווח', u'Остановка минус ожидание минус запас'),
    ('Stop point', u'נקודת העצירה', u'Место остановки'),
    ('Resume margin (minutes)', u'מרווח להמשך (דקות)', u'Запас при продолжении (минуты)'),
    ('After "I am awake", do not ask again for (minutes)', u'אחרי "אני ער" לא לשאול שוב במשך (דקות)',
     u'После «Я не сплю» не спрашивать (минуты)'),
    ('Learning mode: only log for the first N sessions', u'מצב לימוד: רק רישום ב-N הצפיות הראשונות',
     u'Обучение: первые N просмотров только запись'),
    ('Active from (hour)', u'פעיל משעה', u'Активно с (час)'),
    ('Active until (hour)', u'פעיל עד שעה', u'Активно до (час)'),
    ('Also outside these hours (naps)', u'גם מחוץ לשעות האלה (תנומות)', u'Также вне этих часов (дневной сон)'),
    ('Also for live TV', u'גם בשידור חי', u'Также для прямого эфира'),
    ('Start the screensaver after the pause', u'הפעלת שומר מסך אחרי ההשהיה', u'Включать заставку экрана после паузы'),
    ('Do not auto-play the next episode while drowsy or asleep', u'בלי פרק הבא אוטומטי בזמן נמנום או שינה',
     u'Не включать следующую серию, если дремлю или сплю'),
    ('Volume while "Still watching?" is shown (% of the current volume, 100 = unchanged)',
     u'עוצמת הקול בזמן "עדיין צופים?" (% מהעוצמה הנוכחית, 100 = ללא שינוי)',
     u'Громкость при вопросе «Ещё смотрите?» (% от текущей, 100 = без изменений)'),
    ('Sync my "fell asleep here" marks between my devices (the marks only, never body data)',
     u'סנכרון סימוני "נרדמתי כאן" בין המכשירים שלי (הסימונים בלבד, אף פעם לא נתוני גוף)',
     u'Синхронизировать отметки «заснул здесь» между моими устройствами (только отметки, без данных тела)'),
    ('Fell asleep - list, accuracy and learning', u'נרדמתי - רשימה, דיוק ולימוד', u'Заснул - список, точность и обучение'),
    # subtitles
    ('AI Hebrew subtitles when none found', u'כתוביות AI בעברית כשלא נמצאו אחרות', u'Субтитры ИИ на иврите, если других нет'),
    ('Sync downloaded subtitles to the speech automatically', u'סנכרון אוטומטי של כתוביות שהורדו לדיבור',
     u'Автоматически подгонять скачанные субтитры к речи'),
    ('Show the system status table when BN starts', u'הצגת טבלת מצב המערכת בהפעלה', u'Показывать таблицу состояния при запуске'),
    ('Pause at start until Hebrew subtitles are ready', u'השהיה בהתחלה עד שהכתוביות בעברית מוכנות',
     u'Пауза в начале, пока не готовы субтитры на иврите'),
    ('Seconds to wait for human subtitles', u'שניות המתנה לכתוביות אנושיות', u'Сколько секунд ждать обычные субтитры'),
    ('AI subtitle server (http://PC-IP:8765)', u'שרת כתוביות AI (http://PC-IP:8765)', u'Сервер субтитров ИИ (http://PC-IP:8765)'),
    ('Google Drive: weekly backup + sync', u'Google Drive: גיבוי שבועי + סנכרון', u'Google Drive: еженедельная копия + синхронизация'),
    ('Google Drive: backups to keep', u'Google Drive: כמה גיבויים לשמור', u'Google Drive: сколько копий хранить'),
    ('Subtitle server outside home (Tailscale address)', u'שרת הכתוביות מחוץ לבית (כתובת Tailscale)',
     u'Сервер субтитров вне дома (адрес Tailscale)'),
    ('Subtitle folder (every created subtitle is saved here)', u'תיקיית כתוביות (כל כתובית שנוצרת נשמרת כאן)',
     u'Папка субтитров (все созданные субтитры сохраняются здесь)'),
    ('Keep subtitles', u'שמירת כתוביות', u'Хранить субтитры'),
    ('All', u'הכול', u'Все'),
    ('Last N per video', u'N האחרונות לכל סרטון', u'Последние N на видео'),
    ('Delete older than N days', u'מחיקת ישנות מ-N ימים', u'Удалять старше N дней'),
    ('N (subtitles per video / days)', u'N (כתוביות לסרטון / ימים)', u'N (субтитров на видео / дней)'),
    ('Preferred subtitle source', u'מקור כתוביות מועדף', u'Предпочитаемый источник субтитров'),
    ('Automatic', u'אוטומטי', u'Автоматически'),
    ('Human (downloaded)', u'אנושיות (הורדה)', u'Обычные (скачанные)'),
    ('AI', u'AI', u'ИИ'),
    ('Machine translation', u'תרגום מכונה', u'Машинный перевод'),
    ('OpenSubtitles API key (optional, for hash search)', u'מפתח OpenSubtitles (רשות, לחיפוש לפי קובץ)',
     u'Ключ OpenSubtitles API (необязательно, поиск по файлу)'),
    ('Gemini API key (optional)', u'מפתח Gemini (רשות)', u'Ключ Gemini API (необязательно)'),
    ('Claude API key (optional)', u'מפתח Claude (רשות)', u'Ключ Claude API (необязательно)'),
    ('Claude model', u'מודל Claude', u'Модель Claude'),
    ('AI provider (auto = Gemini first, the other one when it fails)', u'ספק AI (auto = קודם Gemini, ואם נכשל השני)',
     u'Поставщик ИИ (auto = сначала Gemini, при сбое другой)'),
    ('AI subtitles on this device', u'כתוביות AI במכשיר הזה', u'Субтитры ИИ на этом устройстве'),
    ('AI quality (fast / balanced / best)', u'איכות AI (fast מהיר / balanced מאוזן / best מיטבי)',
     u'Качество ИИ (fast быстро / balanced баланс / best лучшее)'),
    ('AI target language (code, he = Hebrew)', u'שפת היעד של ה-AI (קוד, he = עברית)', u'Язык перевода ИИ (код, he = иврит)'),
    ('Strict start: wait up to 8 s more for subtitles', u'התחלה קפדנית: עד 8 שניות המתנה נוספות לכתוביות',
     u'Строгий старт: ждать субтитры ещё до 8 с'),
    ('Use the PC subtitle server as an accelerator (only when the device cannot read the audio)',
     u'שרת הכתוביות במחשב כמאיץ (רק כשהמכשיר לא יכול לקרוא את השמע)',
     u'Сервер субтитров на ПК как ускоритель (только если устройство не читает звук)'),
    ('More Gemini keys (comma separated, used when one is out of quota)', u'עוד מפתחות Gemini (מופרדים בפסיק, כשנגמרת מכסה)',
     u'Ещё ключи Gemini (через запятую, когда кончилась квота)'),
    ('More Claude keys (comma separated)', u'עוד מפתחות Claude (מופרדים בפסיק)', u'Ещё ключи Claude (через запятую)'),
    # sources
    ('Telegram first: search Telegram (TeleScope AI) before POV / Real-Debrid',
     u'טלגרם קודם: חיפוש בטלגרם (TeleScope AI) לפני POV / Real-Debrid', u'Сначала Telegram: искать в Telegram (TeleScope AI) до POV / Real-Debrid'),
    ('Telegram engine settings (login, Chiko Media, Gemini / Claude AI)', u'הגדרות מנוע הטלגרם (התחברות, צ\'יקו מדיה, Gemini / Claude)',
     u'Настройки Telegram (вход, Chiko Media, Gemini / Claude)'),
    ('My sources: add, check and order your own sources (Stremio, IPTV, EPG, Telegram, radio)',
     u'המקורות שלי: הוספה, בדיקה וסידור (Stremio, IPTV, EPG, טלגרם, רדיו)',
     u'Мои источники: добавить, проверить, упорядочить (Stremio, IPTV, EPG, Telegram, радио)'),
    ('Search: ask for the search type (text / image / clip / AI) on an empty search',
     u'חיפוש: לשאול על סוג החיפוש (טקסט / תמונה / קטע / AI) בחיפוש ריק', u'Поиск: спрашивать вид (текст / фото / клип / ИИ) при пустом запросе'),
    # 11.14.0: was NovaTV (old name)
    ('Sources: view, enable or disable every source searched by BN Stream', u'מקורות: צפייה, הפעלה וכיבוי של כל מקור חיפוש',
     u'Источники: просмотр, включение и отключение'),
    ('Install all stable sources', u'התקנת כל המקורות היציבים', u'Установить все стабильные источники'),
    ('Dailymotion Player ID (optional, web app only; business customers of Dailymotion. Kodi does not need it)',
     u'Dailymotion Player ID (רשות, לאפליקציית הדפדפן בלבד; לקוחות עסקיים. Kodi לא צריך אותו)',
     u'Dailymotion Player ID (необязательно, только веб-версия; для бизнес-клиентов. Kodi не нужен)'),
    # live TV
    ('TV guide for the free channels', u'לוח שידורים לערוצים החינמיים', u'Телепрограмма для бесплатных каналов'),
    ('TV guide language', u'שפת לוח השידורים', u'Язык телепрограммы'),
    ('Refresh every (hours)', u'רענון כל (שעות)', u'Обновлять каждые (часы)'),
    # V10
    ('New BN screens - preview (home, search, title page, link ladder, player strip). Off = the current screens',
     u'מסכי BN החדשים - תצוגה מוקדמת (בית, חיפוש, דף כותר, קישורים, החלפת מקור בנגן). כבוי = המסכים הנוכחיים',
     u'Новые экраны BN - предпросмотр (главная, поиск, страница, ссылки, смена источника). Выкл. = нынешние экраны'),
    ('Open the new BN home', u'פתיחת מסך הבית החדש', u'Открыть новую главную BN'),
    # 11.8.1: #30204-#30209 were added by hand to the strings.po (providers.SKIP_PO, kept by kept_blocks); written here
    # with the same numbers and texts, so a new row below no longer takes their numbers
    ('Telegram: %d chats not read (%s)', u"טלגרם: %d צ'אטים לא נקראו (%s)", u'Telegram: не прочитано чатов: %d (%s)'),
    ('no access', u'אין גישה', u'нет доступа'),
    ('not found', u'לא נמצא', u'не найдено'),
    ('flood wait', u'המתנת הצפה', u'ожидание (flood)'),
    ('time is up', u'נגמר הזמן', u'время вышло'),
    ('error', u'שגיאה', u'ошибка'),
    # 11.8.1: episodes that have not aired yet (appearance)
    ('Dim episodes that have not aired yet', u'עמעום פרקים שעוד לא שודרו', u'Приглушать невышедшие серии'),
    ('   Dimming level', u'   עוצמת העמעום', u'   Степень приглушения'),
    ('Light', u'קלה', u'Слабая'),
    ('Medium', u'בינונית', u'Средняя'),
    ('Strong', u'חזקה', u'Сильная'),
    # 18/12: the BN shells (action in settings.xml, bnwin_core.SHELLS)
    ('BN Stream shell: the look and layout of the home screen (Nova like the web, Cinema, Side menu, Glass, Big screen, Tiles)',
     u'מעטפת BN Stream: בחירת מראה ופריסה למסך הבית (נובה כמו באתר, קולנוע, תפריט צד, זכוכית, מסך גדול, אריחים)',
     u'Оболочка BN Stream: вид и раскладка главного экрана (Нова как на сайте, Кинозал, Боковое меню, Стекло, Большой экран, Плитки)'),
    # 11.15: the BN link list - the web's automatic play of the best link (sources.js src_auto, same words)
    ('Play the best link automatically', u'נגן אוטומטית את הקישור הטוב ביותר', u'Автоматически включать лучшую ссылку'),
]
ALIAS = {'New BN screens - preview (home, title page, link ladder). Off = the current screens':
         'New BN screens - preview (home, search, title page, link ladder, player strip). Off = the current screens'}
# K6: settings that sat in "Subtitles" and are not about subtitles -> the category they belong to
MOVED = [('status_on_start', 'General'), ('resume_same', 'Appearance and player'), ('gd_auto', 'Backup and sync'),
         ('gd_keep', 'Backup and sync'), ('gd_client_id', 'Backup and sync'), ('gd_client_secret', 'Backup and sync')]
NEW_CATEGORY = ('Backup and sync', 'Sources')       # made before that one when missing
IDS = {row[0]: FIRST + i for i, row in enumerate(ROWS)}


def _num(text, bad):
    text = text.replace('&quot;', '"').replace('&amp;', '&')
    text = ALIAS.get(text, text)
    if text.isdigit():
        return text
    if text not in IDS:
        bad.append(text)
        return None
    return str(IDS[text])


def convert(src):
    """-> (settings.xml with string numbers, [labels without a translation])"""
    bad, out = [], []
    for line in src.split('\n'):
        hidden = 'visible="false"' in line
        if not hidden or re.search(r'\slabel="\d', line):
            def one(m):
                n = _num(m.group(1), bad)
                return ' label="%s"' % n if n else m.group(0)
            line = re.sub(r'\slabel="([^"]*)"', one, line)
            if 'type="enum"' in line and ' values="' in line and 'values="auto|' not in line:
                vals = re.search(r' values="([^"]*)"', line).group(1).split('|')
                nums = [_num(v, bad) for v in vals]
                if all(nums):
                    line = re.sub(r' values="[^"]*"', ' lvalues="%s"' % '|'.join(nums), line)
        out.append(line)
    new, before = ['  <category label="%d">' % IDS[n] for n in NEW_CATEGORY]
    if new not in [x.rstrip('\r') for x in out]:
        at = next(i for i, x in enumerate(out) if x.startswith(before))
        out[at:at] = [new, '  </category>']
    for sid, cat in MOVED:
        head = '  <category label="%d">' % IDS[cat]
        at = next(i for i, x in enumerate(out) if '<setting id="%s"' % sid in x)
        if next(x for x in reversed(out[:at]) if x.startswith('  <category')).startswith(head):
            continue
        line = out.pop(at)
        start = next(i for i, x in enumerate(out) if x.startswith(head))
        end = next(i for i in range(start, len(out)) if out[i].startswith('  </category>'))
        out.insert(end, line)
    return '\n'.join(out), bad


def kept_blocks(path):
    """11.8.0: ids past the generated range (#30204-#30209, the Telegram "chats not read" texts used by
    providers.SKIP_PO) were added by hand; po() rewrote the files from ROWS only and dropped them. Keep them."""
    if not os.path.exists(path):
        return []
    with io.open(path, encoding='utf-8', newline='') as f:
        body = f.read().replace('\r\n', '\n')
    out = []
    for m in re.finditer(r'msgctxt "#(\d+)"\nmsgid "(?:[^"\\]|\\.)*"\nmsgstr "(?:[^"\\]|\\.)*"\n', body):
        if int(m.group(1)) >= FIRST + len(ROWS):
            out.append(m.group(0))
    return out


def po(col, code, keep=()):
    esc = lambda t: t.replace('\\', '\\\\').replace('"', '\\"')      # noqa: E731
    out = ['# BN Stream (plugin.video.nova) - GENERATED by src/tools/settings_lang.py, do not edit\nmsgid ""\nmsgstr ""\n'
           '"Content-Type: text/plain; charset=UTF-8\\n"\n"Language: %s\\n"\n' % code]
    for i, row in enumerate(ROWS):
        out.append('msgctxt "#%d"\nmsgid "%s"\nmsgstr "%s"\n' % (FIRST + i, esc(row[0].replace('NovaTV', 'BN Stream')), esc(row[col]) if col else ''))
    out.extend(keep)
    return '\n'.join(out)


def main(argv):
    with io.open(XML, encoding='utf-8', newline='') as f:
        raw = f.read()
    crlf = '\r\n' in raw
    text, bad = convert(raw.replace('\r\n', '\n'))
    files = {XML: text}
    for col, code in ((0, 'en_GB'), (1, 'he_IL'), (2, 'ru_RU')):
        pp = os.path.join(NOVA, 'resources', 'language', 'resource.language.' + code.lower(), 'strings.po')
        files[pp] = po(col, code, kept_blocks(pp))
    stale = 0
    for path, body in files.items():
        old = None
        if os.path.exists(path):
            with io.open(path, encoding='utf-8', newline='') as f:
                old = f.read().replace('\r\n', '\n')
        if old == body:
            continue
        stale += 1
        if '--check' not in argv:
            if not os.path.isdir(os.path.dirname(path)):
                os.makedirs(os.path.dirname(path))
            with io.open(path, 'w', encoding='utf-8', newline='') as f:
                f.write(body.replace('\n', '\r\n') if crlf and path == XML else body)
    for b in bad:
        print('NO TRANSLATION (add it to ROWS): %s' % b)
    print('settings language: %d strings, %d file(s) %s, %d without a translation' % (
        len(ROWS), stale, 'stale' if '--check' in argv else 'written', len(bad)))
    return 1 if bad or ('--check' in argv and stale) else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
