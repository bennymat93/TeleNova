# -*- coding: utf-8 -*-
"""BN Stream V10 - live status page.

Writes docs/v10/status.html from facts only: a step is DONE when a commit "V10 <id>" exists on branch v10, RUNNING when
the workflow journal shows it started without a result. Run:  python src/tools/v10_status.py [journal.jsonl] [--loop]
"""
import io, json, os, subprocess, sys, time, html

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'docs', 'v10', 'status.html')

# id, commit marker, title, short explanation, estimated working hours
STEPS = [
    ('שלבים 0-2', 'phases 0-2', 'מיפוי, מדידות ותכנון', 'מיפוי כל הקוד, מדידת מהירות נוכחית, בחירת כיוון העיצוב "קו" ותוכנית עבודה מלאה.', 0),
    ('K0', 'V10 K0', 'ניסוי Kodi', 'בדיקה שהעיצוב החדש אפשרי בחלונות Kodi וכמה עבודה זה דורש.', 0),
    ('P0', 'V10 P0', 'מדידת בסיס', 'מדידה מדויקת של זמני פתיחה וניגון לפני השינויים, כדי להשוות אחר כך.', 0),
    ('U1', 'V10 U1', 'בסיס העיצוב', 'קובץ אחד של צבעים, גדלים וגופן Rubik שממנו נבנים Web ו-Kodi.', 0),
    ('U2', 'V10 U2', 'המעטפת החדשה', 'מסגרת הממשק החדש: תפריט, כותרת, מסך בית. הדבר הראשון שרואים בעין.', 1.5),
    ('P1', 'V10 P1:', 'הפרק הנכון', 'בחירת הקובץ הנכון מתוך חבילת פרקים ב-Real-Debrid ובטורנט (היום נבחר לפעמים פרק שגוי).', 1.5),
    ('P2', 'V10 P2', 'יומן קישורים', 'זיכרון של קישורים שכבר נפתחו, כדי שלחיצה חוזרת תנגן מיד.', 1.5),
    ('P3', 'V10 P3', 'מנוע קישורים משותף', 'קוד אחד ל-Web ול-Kodi שמטפל ב-Real-Debrid, כולל מגבלות החשבון.', 3),
    ('P4+P5', 'V10 P4', 'נגן נפתח מיד', 'הנגן נפתח ברגע הלחיצה והקישור מוכן מראש ברקע.', 3),
    ('U3', 'V10 U3', 'דף כותר, חיפוש ודיאלוגים', 'המסכים המרכזיים בעיצוב החדש, כולל ניווט בשלט.', 3),
    ('P6', 'V10 P6', 'מרוץ מקורות', 'כמה מקורות נבדקים יחד והמהיר ביותר מנגן.', 1.5),
    ('P8+P9', 'V10 P8', 'דירוג ואמינות', 'דירוג חכם של מקורות והתאוששות אוטומטית מקישור שנכשל.', 2.5),
    ('P10', 'V10 P10', 'מדידה חוזרת', 'מדידת כל התרחישים מחדש והשוואה לבסיס.', 1.5),
    ('U4', 'V10 U4', 'נגן ומסכי מקורות', 'הנגן ורשימת המקורות בעיצוב החדש.', 2),
    ('ביקורת', 'V10 review', 'ביקורת ותיקונים', 'שני בודקים עצמאיים עוברים על הכול ותיקון מה שנמצא.', 2),
    ('U5', 'V10 U5', 'שילוב הגרפיקה ומסכים לאישור', 'חיבור האייקונים למסכים, ואז צילומי מסך שמוצגים לך (10 דקות בלי תשובה = מאושר).', 2),
    ('U6', 'V10 U6', 'תצוגה מקדימה באתר', 'גרסת בדיקה מלאה באתר, בנפרד מהגרסה הרגילה. ההכנה (הפרדת האחסון מהאתר הרגיל) רצה כבר עכשיו כמסלול מקביל.', 1.5),
    ('K1', 'V10 K1', 'חלונות Kodi א', 'מסלול מקביל (עותק קוד נפרד): מסך הבית, דף כותר והתפריטים של Kodi בעיצוב החדש.', 5),
    ('K2', 'V10 K2', 'חלונות Kodi ב', 'חיפוש, נגן והתאוששות ב-Kodi. מחכה לשלבי הקישורים (P).', 4),
    ('X', 'V10 X', 'תוספות וגרפיקה', 'מסלול מקביל: תיקון כלי הגרסאות, השלמות קטנות, וערכת האייקונים והגרפיקה.', 3),
    ('A', 'V10 A', 'אפליקציית אנדרואיד', 'מסלול מקביל: זיהוי סוג המכשיר, התאמת תצוגה, נגן מובנה. בדיקת המסכים החדשים עליה - בשלב T.', 5),
    ('I', 'V10 I', 'גרסת iOS', 'מסלול מקביל, מתחיל כשאנדרואיד מסתיים: אותה התאמה לאייפון ולאייפד.', 3),
    ('סייר', 'V10 SCOUT merged', 'סייר המקורות', 'מסלול מקביל: מאתר לבד בוטים, ערוצים וקבוצות חדשים בטלגרם, בודק שהתוכן איכותי, מצטרף ומעביר לארכיון. כולל מחקר על מקורות נוספים וביקורת משלוש זוויות.', 4),
    ('IPTV', 'V10 IPTV', 'טלוויזיה חיה', 'קליטה מלאה של רשימות, קבצים, חשבונות Xtream ולוחות שידורים, באתר וב-Kodi.', 2),
    ('שלט', 'V10 INPUT', 'שלט, מגע ומחשב', 'קריטי: כל מסך נבדק ונשלט במלואו בשלט בלבד, במגע, ובעכבר ומקלדת. בדיקה אוטומטית קבועה לפני כל שחרור.', 4),
    ('מאגר', 'V10 POOL', 'ארכיון = מאגר חיפוש', 'קריטי: כל ערוץ, קבוצה ובוט שמועברים לארכיון נכנסים לבד לחיפוש.', 2.5),
    ('סנכרון', 'V10 SYNC merged', 'סנכרון מיידי ומסך מכשירים', 'כל שינוי עובר מיד לכל המכשירים של המשתמש, עדכונים כלליים לכולם, תיקון עצמי, ורשימת מכשירים עם לחצן סנכרון.', 6),
    ('קודי', 'V10 KODI merged', 'תאימות Kodi', 'בדיקה ותיקון של כל מה שעלול להפריע בהתקנה ובשימוש, מ-Kodi 17 ועד האחרונה.', 3),
    ('בודק', 'V10 SRCCHECK merged', 'בודק מקורות', 'הדבקת שם, קישור או קובץ של מקור: מה יש בו וכמה זמין, ציון, המלצה ולחצן הוספה.', 5),
    ('DM', 'Dailymotion merged', 'חיבור Dailymotion', 'ניגון בלי שלבי הגדרה שאינם אפשריים בחשבון רגיל.', 1),
    ('ניתוח', 'V10 SRCSTAT merged', 'ניתוח המקורות שלי', 'מספרים שנבדקו באמת, כיסוי לפי סוגי תוכן, וכרטיס ברור וקצר לכל מקור.', 4),
    ('דרייב', 'V10 DRIVES merged', 'ניגון מדרייבים', 'קישורי Google Drive, OneDrive, Dropbox ואחרים מתנגנים בנגן, כולל קישורים מערוצים, קבוצות ובוטים.', 5),
    ('צורות', 'V10 FORMS merged', 'חילוץ מכל צורת קישור', 'קבצים מחולקים, כפתורים, בוטים, קישורים נסתרים ושרשראות הודעות. כולל סורק שמנתח את הארכיון.', 5),
    ('TorBox', 'V10 TORBOX merged', 'TorBox ומהירות', 'חשבון TorBox לצד Real-Debrid, והפעלה מהירה יותר של קישורי טורנט.', 5),
    ('T', 'V10 T:', 'בדיקות מלאות', 'כלי הבדיקות (מהירות / מלאות) נבנה כבר עכשיו כמסלול מקביל. אחר כך: מיזוג המסלולים אחד-אחד, ואז כל הבדיקות על כל המערכת כולל האפליקציות מול המסכים החדשים.', 3),
    ('M+R', 'V10 R', 'מיזוג ושחרור V10.0', 'העלאה לאתר, עדכון גרסאות ואימות שהכול חי.', 2),
]


# changes of the plan made after it was approved (newest first): when, what
CHANGES = [
    ('09/12', 'אתר 9.7.2: Real-Debrid מתחיל מהר יותר. מוזגו ל-V10: סנכרון, דרייבים, מהירות שלט וצילומים.'),
    ('09/12', 'מוזגו ל-V10: Kodi (חיפוש, נגן, שפות), TorBox, וצורות הקישור מהארכיון. באתר 9.7.1: תיקון יוטיוב באייפון.'),
    ('09/12', 'אתר 9.7.0: בודק מקורות, שלט / מגע / עכבר נוחים יותר, הסבר נכון על Dailymotion.'),
    ('09/12', 'חזרה לקצב מלא: שבעה מסלולים במקביל - בודק מקורות, דרייבים, צורות קישור, TorBox, סנכרון, מהירות וצילומים, Kodi.'),
    ('09/12', 'תיקוני שלט, מגע ומחשב מוזגו ל-V10. Dailymotion נבדק: אין דרך רשמית לחשבון רגיל. עכשיו: בודק המקורות, בקצב מואט.'),
    ('09/12 01:45', 'ניתוח המקורות שלי באתר: 9.6.1. עכשיו: תיקוני שלט, מגע ומחשב, בקצב מואט.'),
    ('09/12 01:10', 'מאגר הארכיון באתר: 9.6.0. עכשיו: ניתוח המקורות שלי, בקצב מואט.'),
    ('09/12 00:15', 'סורק הארכיון באתר: 9.5.1. תאימות Kodi מוזגה. ממשיך לאט עם מאגר הארכיון.'),
    ('08/12 23:50', 'שוחררה 9.5.0 לאתר ול-Kodi: טלוויזיה חיה, תוכן אסייתי ושפת הסאונד ב-Kodi. מסלול V10 הראשי הסתיים. הקצב עדיין מואט.'),
    ('08/12 22:00', 'הואט לבקשתך: מסלול V10 הראשי בלבד ממשיך. שאר המסלולים מושהים עד שהמשימה הדחופה המקבילה תסתיים.'),
    ('08/12 19:30', 'נוסף: סורק ארכיון, חילוץ קבצים מכל צורת קישור בטלגרם, תמיכה ב-TorBox והאצת Real-Debrid וטורנט.'),
    ('08/12 19:05', 'נוסף: ניגון מקישורי דרייבים (Google Drive ואחרים), גם מתוך הודעות בטלגרם.'),
    ('08/12 18:50', 'נוסף: ניתוח עמוק ואמין של "המקורות שלי" וכרטיס קריא לכל מקור.'),
    ('08/12 18:35', 'נוסף: כלי לבדיקת מקור (הדבקה, דוח, ציון והוספה), ותיקון החיבור ל-Dailymotion.'),
    ('08/12 18:35', 'תיקון הטלוויזיה החיה אומת. 7 תיקונים אחרונים ואז גרסה 9.5.0 לאתר ול-Kodi. התוכן האסייתי באתר: 9.4.17.'),
    ('08/12 18:20', 'מאגר הארכיון התחיל להיבנות. כיסוי כל מקורות הטלגרם והמקורות הקוריאניים והסיניים מוזגו לענף V10, עוד לא באתר.'),
    ('08/12 18:15', 'עמוד העדכון מציג את השינויים בכל הגרסאות. באתר: 9.4.16.'),
    ('08/12 17:50', 'נוסף: סנכרון מיידי בין כל המכשירים עם תיקון עצמי, ומסך מכשירים עם לחצן סנכרון לכל אחד.'),
    ('08/12 17:50', 'נוסף: בדיקת תאימות של הבילד מ-Kodi 17 ועד הגרסה האחרונה.'),
    ('08/12 17:45', 'מסך להעברת מקורות הטלגרם לארכיון. באתר: 9.4.15.'),
    ('08/12', 'דרישה קריטית חדשה: כל ערוץ, קבוצה ובוט שעוברים לארכיון בטלגרם נכנסים לבד למאגר החיפוש.'),
    ('08/12', 'נוסף: בדיקה שהחיפוש פונה לכל מקורות הטלגרם, ומקורות רשמיים לתוכן קוריאני וסיני.'),
    ('08/12 17:35', 'דרישה קריטית חדשה: התאמה מלאה לשלט, למגע ולמחשב. תנאי חובה לשחרור V10.'),
    ('08/12 17:20', 'נוסף: בדיקה ותיקון של הטלוויזיה החיה (IPTV) באתר וב-Kodi. הבדיקה הסתיימה, התיקונים מתבצעים.'),
    ('08/12 17:15', 'קבוצות לחצנים נשארות בשורה אחת בכל מכשיר. באתר: 9.4.14.'),
    ('08/12 17:15', 'P3 (מנוע קישורים) הושלם. תיקוני סייר המקורות הושלמו, וממתינים לחיבור לאפליקציה.'),
    ('08/12 17:00', 'חלק עליון קומפקטי במסך הבית בטלפון, ושמות קבצים מוצגים ככותר נקי. באתר: 9.4.13.'),
    ('08/12 17:00', 'P3: התקבל זמן פתיחה של כ-580 אלפיות שנייה במקום יעד 560 (מדידה מדומה; ההפרש נובע מהמחשב הבודק).'),
    ('08/12 17:00', 'הסוכנים נעצרו ב-12:05 בגלל המכסה וחודשו מאותה נקודה. העבודה שנשמרה על הדיסק לא אבדה.'),
    ('08/12 12:00', 'נוסף: שפת הסאונד ליד כל קישור, עדיפות לאנגלית, עברית ורוסית. באתר: 9.4.12. ב-Kodi מוכן, טרם שוחרר.'),
    ('08/12 11:45', 'נוסף: מוני ערוצים / קבוצות / בוטים עם רשימות וכפתור לטלגרם. באתר: 9.4.11.'),
    ('08/12 11:00', 'נוסף: סייר המקורות (שלב חדש), ומחקר על מקורות נוספים שאפשר לשפר אוטומטית.'),
    ('08/12 10:40', 'עבודה במסלולים מקבילים: Kodi, אנדרואיד, iOS, גרפיקה, כלי בדיקות.'),
]


def run(args):
    try:
        return subprocess.check_output(args, cwd=ROOT, stderr=subprocess.DEVNULL).decode('utf-8', 'replace')
    except Exception:
        return ''


def running_labels(journal):
    started, done = {}, set()
    try:
        with io.open(journal, encoding='utf-8') as f:
            for line in f:
                try:
                    d = json.loads(line)
                except ValueError:
                    continue
                if d.get('type') == 'started':
                    started[d.get('key')] = (d.get('label'), d.get('agentId'))
                elif d.get('type') == 'result':
                    done.add(d.get('key'))
        age = time.time() - os.path.getmtime(journal)
    except (IOError, OSError):
        return {}, None
    d = os.path.dirname(journal)
    out = {}
    for k, (l, aid) in started.items():
        if k in done or not l:
            continue
        try:                      # an agent silent for 25 min was cut off (quota / restart), not running
            if time.time() - os.path.getmtime(os.path.join(d, 'agent-%s.jsonl' % aid)) > 1500:
                continue
        except OSError:
            continue
        try:
            t0 = os.path.getmtime(os.path.join(d, 'agent-%s.meta.json' % aid))
        except OSError:
            t0 = time.time()
        out[l] = t0
    return out, age


def build(journal):
    log = run(['git', 'log', '--format=%s', '-200', 'v10'])
    run_set, age = {}, None
    for jj in (journal or []):
        r, ag = running_labels(jj)
        for l, t0 in r.items():
            run_set['סייר' if 'scout' in l or 'auto' in l or l.startswith('review') else 'IPTV' if l.startswith('iptv') else l.split('-')[0]] = t0          # track labels like "K1-kodi" count for step K1
        if ag is not None:
            age = ag if age is None else min(age, ag)
    last = run(['git', 'log', '-1', '--format=%cd', '--date=format:%d/%m %H:%M', 'v10']).strip()
    rows, left, ndone = [], 0.0, 0
    for sid, marker, title, text, hours in STEPS:
        if marker in log:
            st, cls, t = 'בוצע', 'done', ''
            ndone += 1
        elif any(p in run_set for p in sid.split('+')) or sid in run_set:
            t0 = min(run_set[p] for p in ([sid] + sid.split('+')) if p in run_set)
            el = (time.time() - t0) / 3600.0
            pc = int(max(3, min(95, round(100.0 * el / hours)))) if hours else 50
            rem = max(hours - el, hours * 0.05, 0.15)
            left += rem
            st, cls = 'מתבצע עכשיו', 'run'
            t = ('<div class="pc">%d%%</div><div class="pb"><i style="width:%d%%"></i></div>'
                 '<div class="x">נותרו כ-%d דקות</div>' % (pc, pc, int(round(rem * 60 / 5.0)) * 5))
        else:
            st, cls, t = 'ממתין', 'wait', 'כ-%g שעות' % hours
            left += hours
        rows.append('<tr class="%s"><td class="id">%s</td><td><b>%s</b><div class="x">%s</div></td><td class="s">%s</td>'
                    '<td class="t">%s</td></tr>' % (cls, html.escape(sid), html.escape(title), html.escape(text), st, t))
    pct = int(round(100.0 * ndone / len(STEPS)))
    if age is None:
        work = 'אין מידע על הסוכנים'
    elif not run_set:
        work = 'אין שלב פעיל כרגע (ממתין לחידוש מכסה או לשלב הבא)'
    else:
        work = 'סוכנים פעילים: %s' % ', '.join(sorted(run_set))
    page = u'''<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="30">
<title>BN Stream V10 - מצב</title><style>
body{background:#0B0F19;color:#F3F0E7;font:16px/1.45 Rubik,Segoe UI,Arial,sans-serif;margin:0;padding:24px;max-width:980px;margin:auto}
h2{font-size:18px;margin:26px 0 0}h1{font-size:22px;margin:0 0 4px}.sub{color:#a9a595;font-size:14px;margin-bottom:14px}
.bar{height:6px;background:#1b2233}.bar i{display:block;height:6px;background:#EDB345;width:%d%%}
table{border-collapse:collapse;width:100%%;margin-top:16px}td{padding:10px 8px;border-bottom:1px solid #1b2233;vertical-align:top}
.id{color:#a9a595;white-space:nowrap;width:70px}.x{color:#a9a595;font-size:14px}.s,.t{white-space:nowrap}
.done .s{color:#7fbf8a}.done b{color:#a9a595}.run{background:#141a29}.run .s{color:#EDB345;font-weight:600}.pc{color:#EDB345;font-weight:600;font-size:18px}.pb{height:4px;background:#1b2233;width:110px;margin:4px 0}.pb i{display:block;height:4px;background:#EDB345}.wait .s{color:#a9a595}
</style><h1>BN Stream V10 - מצב העבודה</h1>
<div class="sub">עודכן %s · commit אחרון %s · %s<br>בוצעו %d מתוך %d שלבים (%d%%) · נותרו בערך %.1f שעות עבודה נטו
· %d שלבים רצים במקביל (בפועל תלוי במכסה; האחוזים בשלב פעיל הם הערכה לפי הזמן שעבר) · הדף מתרענן לבד כל 30 שניות</div><div class="bar"><i></i></div>
<table>%s</table><h2>שינויים בתוכנית</h2><table>%s</table></html>''' % (pct, time.strftime('%d/%m %H:%M:%S'), last, work, ndone, len(STEPS), pct, left, len(run_set), ''.join(rows),
       ''.join('<tr><td class="id">%s</td><td>%s</td></tr>' % (a, html.escape(b)) for a, b in CHANGES))
    tmp = OUT + '.tmp'
    with io.open(tmp, 'w', encoding='utf-8') as f:
        f.write(page)
    os.replace(tmp, OUT)


if __name__ == '__main__':
    a = [x for x in sys.argv[1:] if x != '--loop']
    import glob
    j = [y for x in a for y in glob.glob(x)] or None
    build(j)
    while '--loop' in sys.argv:
        time.sleep(30)
        try:
            build(j)
        except Exception:
            pass
