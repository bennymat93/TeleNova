# -*- coding: utf-8 -*-
"""docs/v10/phase5/compare.html from the pictures of u5_shots.mjs: python src/qa/v10/u5_page.py <folder>"""
import io, os, sys
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
OUT = os.path.join(ROOT, 'docs', 'v10', 'phase5')
SRC = sys.argv[1]
WIDTH = {'phone': 240, 'desktop': 620, 'tv': 620, 'tv720': 620}
PAGES = [('home', 'בית'), ('title', 'דף סרט'), ('series', 'דף סדרה'), ('catalog', 'קטלוג'), ('search', 'תוצאות חיפוש'),
         ('live', 'טלוויזיה חיה'), ('more', 'תפריט / עוד'), ('settings', 'הגדרות')]
DEVS = [('phone', 'טלפון 390'), ('desktop', 'מחשב 1366'), ('tv', 'טלוויזיה 1920')]


def pic(name, cap):
    dev = name.split('-')[3]
    im = Image.open(os.path.join(SRC, name + '.png')).convert('RGB')
    w = WIDTH[dev]
    im = im.resize((w, im.height * w // im.width), Image.LANCZOS)
    im.save(os.path.join(OUT, 'img', name + '.webp'), quality=72, method=6)
    return '<figure><img loading="lazy" src="img/%s.webp" width="%d" height="%d" alt="%s"><figcaption>%s</figcaption></figure>' % (name, im.width, im.height, cap, cap)


def main():
    if not os.path.isdir(os.path.join(OUT, 'img')):
        os.makedirs(os.path.join(OUT, 'img'))
    h = [io.open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'u5_page_head.html'), encoding='utf-8').read()]
    h.append('<h2 id="links">להחלטה: סדר רשימת הקישורים</h2><p>אותם 7 קישורים בדיוק בשתי הצורות. <b>ימין: לפי מקור, טלגרם ראשון</b> (כמו היום). '
             '<b>שמאל: רשימה אחת</b> (rank_v10), הקישור שהכי מתאים לחיבור ולמכשיר ראשון, מכל המקורות יחד. ברירת המחדל עד החלטה: כמו היום.</p>')
    for t, l, d, cap in [('dark', 'he', 'phone', 'טלפון'), ('dark', 'he', 'desktop', 'מחשב'), ('dark', 'he', 'tv', 'טלוויזיה'), ('light', 'en', 'desktop', 'מחשב, בהיר, אנגלית')]:
        h.append('<div class="pair">%s%s</div>' % (pic('grouped-%s-%s-%s-links' % (t, l, d), cap + ': לפי מקור'), pic('merged-%s-%s-%s-links' % (t, l, d), cap + ': רשימה אחת')))
    h.append('<h2 id="compare">לפני ואחרי (עברית, כהה)</h2>')
    for p, name in PAGES:
        h.append('<h3>%s</h3>' % name)
        for d, dn in DEVS:
            h.append('<div class="pair">%s%s</div>' % (pic('before-dark-he-%s-%s' % (d, p), dn + ': לפני'), pic('after-dark-he-%s-%s' % (d, p), dn + ': אחרי')))
    h.append('<h2 id="light">בהיר</h2><div class="pair">')
    h += [pic('after-light-he-%s-%s' % (d, p), dn + ', ' + pn) for d, dn in DEVS for p, pn in (('home', 'בית'), ('title', 'דף סרט'), ('settings', 'הגדרות'))]
    h.append('</div><h2 id="lang">אנגלית, רוסית, וטלוויזיה 720</h2><div class="pair">')
    h += [pic('after-dark-%s-%s-home' % (l, d), dn + ', ' + ln) for l, ln in (('en', 'אנגלית'), ('ru', 'רוסית')) for d, dn in DEVS]
    h.append(pic('after-dark-he-tv720-home', 'טלוויזיה 1280, עברית') + '</div>')
    for n, w in (('sheet-app', 900), ('sheet-icons', 900)):
        im = Image.open(os.path.join(ROOT, 'src', 'design', 'assets', 'out', n + '.png')).convert('RGB')
        im.resize((w, im.height * w // im.width), Image.LANCZOS).save(os.path.join(OUT, 'img', n + '.webp'), quality=75, method=6)
    h.append('<h2 id="icons">אייקונים</h2><p>הסמלים החדשים כבר מצוירים בממשק החדש. <b>להחלטה:</b> סמל האפליקציה החדש (כאן) לא הוחלף; האפליקציה עדיין עם הסמל הסגול הקיים, עד שתאשר.</p>'
             '<div class="pair"><img loading="lazy" src="img/sheet-app.webp" alt="סמל האפליקציה"><img loading="lazy" src="img/sheet-icons.webp" alt="סט הסמלים"></div></main></html>')
    io.open(os.path.join(OUT, 'compare.html'), 'w', encoding='utf-8', newline='\n').write('\n'.join(h) + '\n')
    print('ok', len(os.listdir(os.path.join(OUT, 'img'))), 'pictures', sum(os.path.getsize(os.path.join(OUT, 'img', f)) for f in os.listdir(os.path.join(OUT, 'img'))) // 1024, 'KB')


main()
