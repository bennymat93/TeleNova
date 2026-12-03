# -*- coding: utf-8 -*-
"""V8.0: writes the topic chapters of guide.html from web/data/help/he.json (the same texts as the in-app "?" help).

  python src/qa/web/help/build_guide.py          rewrite the part between the HELP-TOPICS markers
  python src/qa/web/help/build_guide.py --check  exit 1 when guide.html is not up to date (for the tests)

Only the text between <!-- HELP-TOPICS:BEGIN --> and <!-- HELP-TOPICS:END --> is touched. Every topic gets the
anchor t-<id with dots as dashes> (TNHelp's "open the full guide" link) and a <!-- V8-SHOT: t-<id> --> marker where
the release agent puts the V8.0 screenshot (img/guide/v8/<id>.webp, with alt text)."""
import html, io, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..', '..', '..'))
SRC = os.path.join(ROOT, 'web', 'data', 'help', 'he.json')
GUIDE = os.path.join(ROOT, 'guide.html')
BEGIN, END = '<!-- HELP-TOPICS:BEGIN -->', '<!-- HELP-TOPICS:END -->'
L = {'how': 'איך משתמשים', 'opts': 'אפשרויות', 'tips': 'טיפים', 'limits': 'מגבלות', 'trouble': 'פתרון תקלות',
     'related': 'נושאים קשורים', 'kodi': 'ב-Kodi', 'problem': 'בעיה', 'fix': 'מה עושים', 'opt': 'אפשרות', 'what': 'מה זה עושה'}


def esc(s):
    return html.escape(str(s), quote=True)


def anchor(i):
    return 't-' + i.replace('.', '-')


def render(doc):
    T = doc['topics']
    out = ['<nav class="topics" aria-label="נושאי המדריך">']
    for g in doc['groups']:
        out.append('  <p><b>%s:</b> %s</p>' % (esc(g['title']), ' · '.join(
            '<a href="#%s">%s</a>' % (anchor(i), esc(T[i]['title'])) for i in g['topics'] if i in T)))
    out.append('</nav>')
    for g in doc['groups']:
        out.append('')
        out.append('<h2 id="g-%s">%s</h2>' % (esc(g['id']), esc(g['title'])))
        for i in g['topics']:
            t = T.get(i)
            if not t:
                continue
            out.append('<section class="topic" id="%s">' % anchor(i))
            out.append('<h3>%s</h3>' % esc(t['title']))
            out.append('<p class="lead">%s</p>' % esc(t['summary']))
            out.append('<!-- V8-SHOT: %s -->' % anchor(i))
            if t.get('steps'):
                out.append('<h4>%s</h4><ol class="steps">%s</ol>' % (L['how'], ''.join('<li>%s</li>' % esc(s) for s in t['steps'])))
            if t.get('options'):
                out.append('<h4>%s</h4><div class="wrap"><table><tr><th>%s</th><th>%s</th></tr>%s</table></div>' % (
                    L['opts'], L['opt'], L['what'], ''.join('<tr><td>%s</td><td>%s</td></tr>' % (esc(a), esc(b)) for a, b in t['options'])))
            if t.get('tips'):
                out.append('<div class="tip"><b>%s:</b> %s</div>' % (L['tips'], ' '.join(esc(s) for s in t['tips'])))
            if t.get('limits'):
                out.append('<div class="note"><b>%s:</b> %s</div>' % (L['limits'], ' '.join(esc(s) for s in t['limits'])))
            if t.get('trouble'):
                out.append('<h4>%s</h4><div class="wrap"><table><tr><th>%s</th><th>%s</th></tr>%s</table></div>' % (
                    L['trouble'], L['problem'], L['fix'], ''.join('<tr><td>%s</td><td>%s</td></tr>' % (esc(a), esc(b)) for a, b in t['trouble'])))
            if t.get('kodi'):
                out.append('<p class="kodi"><b>%s:</b> %s</p>' % (L['kodi'], esc(t['kodi'])))
            rel = [r for r in t.get('related') or [] if r in T]
            if rel:
                out.append('<p class="rel"><b>%s:</b> %s</p>' % (L['related'], ' · '.join(
                    '<a href="#%s">%s</a>' % (anchor(r), esc(T[r]['title'])) for r in rel)))
            out.append('</section>')
    return '\n'.join(out)


def main():
    doc = json.load(io.open(SRC, encoding='utf-8'))
    page = io.open(GUIDE, encoding='utf-8').read()
    a, b = page.find(BEGIN), page.find(END)
    if a < 0 or b < a:
        raise SystemExit('FAIL guide.html: no HELP-TOPICS markers')
    new = page[:a + len(BEGIN)] + '\n' + render(doc) + '\n' + page[b:]
    if '--check' in sys.argv:
        if new != page:
            print('FAIL guide.html is not up to date: python src/qa/web/help/build_guide.py')
            sys.exit(1)
        print('guide.html topics up to date')
        return
    if new != page:
        io.open(GUIDE, 'w', encoding='utf-8', newline='\n').write(new)
    print('guide.html: %d topics' % len(doc['topics']))


if __name__ == '__main__':
    main()
