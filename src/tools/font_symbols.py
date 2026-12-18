# -*- coding: utf-8 -*-
"""Add the symbols BN Stream writes on screen to its Rubik fonts (18/12).

Kodi draws a label with ONE font file and has no fallback: a character the font lacks shows as an empty box. Rubik
(the BN font, src/design/fonts) has no star, check mark, dot, moon, arrows ... yet the add-on writes them (rating
"★ 7.5", watched "✓", the live dot "●", night mode "☾"). This copies those glyphs from Google's Noto Sans Symbols /
Symbols 2 / Math (SIL OFL 1.1, like Rubik, which has no Reserved Font Name) into the three Rubik weights, scaled to the
same em and set on Rubik's cap height, then copies the fonts to every place that ships them.

    python src/tools/font_symbols.py [--noto <folder with the Noto fonts>]   (default /usr/share/fonts/truetype/noto)

Idempotent: a character Rubik already has is left alone. Needs fontTools."""
import os
import shutil
import sys

from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
SRC = os.path.join(ROOT, 'design', 'fonts')
COPIES = (os.path.join(ROOT, 'skin.bnstream', 'fonts'),
          os.path.join(ROOT, 'plugin.video.nova', 'resources', 'skins', 'Default', 'fonts'))
WEIGHTS = ('Rubik-Regular.ttf', 'Rubik-Medium.ttf', 'Rubik-Bold.ttf')
# every symbol the add-on and the BN skin write (grep the sources for U+2190..U+2BFF), plus a few for later
SYMBOLS = u'←↑→↓⇄⏳⏸⏹○●◐★☆☾⚡✓✔✕✖⬇▶◀■♥♡'
DONORS = ('NotoSansSymbols2-Regular.ttf', 'NotoSansSymbols-Regular.ttf', 'NotoSansMath-Regular.ttf')


def donor_for(ch, donors):
    for d in donors:
        g = d.getBestCmap().get(ord(ch))
        if g:
            return d, g
    return None, None


def add_symbols(path, donors):
    f = TTFont(path)
    cmap = f.getBestCmap()
    upm = f['head'].unitsPerEm
    cap = getattr(f['OS/2'], 'sCapHeight', 0) or int(upm * 0.7)
    added = []
    for ch in SYMBOLS:
        if ord(ch) in cmap:
            continue
        d, gname = donor_for(ch, donors)
        if not d:
            print('  no donor glyph for U+%04X' % ord(ch))
            continue
        dupm = d['head'].unitsPerEm
        dcap = getattr(d['OS/2'], 'sCapHeight', 0) or int(dupm * 0.7)
        s = float(upm) / dupm
        gs = d.getGlyphSet()
        rec = DecomposingRecordingPen(gs)
        gs[gname].draw(rec)
        # scale to Rubik's em, then lift so the symbol's middle sits on the middle of Rubik's capitals
        box = d['glyf'][gname]
        box.recalcBounds(d['glyf'])
        mid_d = ((getattr(box, 'yMin', 0) + getattr(box, 'yMax', 0)) / 2.0) * s
        dy = cap / 2.0 - mid_d if hasattr(box, 'yMax') else 0
        pen = TTGlyphPen(None)
        rec.replay(TransformPen(pen, (s, 0, 0, s, 0, dy)))
        new = 'bnsym%04X' % ord(ch)
        f['glyf'][new] = pen.glyph()
        adv = int(round(d['hmtx'][gname][0] * s))
        f['glyf'][new].recalcBounds(f['glyf'])
        f['hmtx'][new] = (adv, getattr(f['glyf'][new], 'xMin', 0))
        for t in f['cmap'].tables:
            if t.isUnicode():
                t.cmap[ord(ch)] = new
        added.append(ch)
    if added:
        glyf = f['glyf']
        f.setGlyphOrder(list(glyf.glyphOrder))
        f.save(path)
    return added


def main(argv):
    noto = argv[argv.index('--noto') + 1] if '--noto' in argv else '/usr/share/fonts/truetype/noto'
    donors = [TTFont(os.path.join(noto, n)) for n in DONORS]
    for w in WEIGHTS:
        p = os.path.join(SRC, w)
        got = add_symbols(p, donors)
        print('%s: +%d %s' % (w, len(got), ''.join(got)))
        for c in COPIES:
            if os.path.isdir(c):
                shutil.copy(p, os.path.join(c, w))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
