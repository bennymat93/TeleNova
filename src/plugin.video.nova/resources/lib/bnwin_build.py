# -*- coding: utf-8 -*-
"""V10 K1: build the BN window XML from templates (K0 B / C: build-time expansion is the only path).

    python src/plugin.video.nova/resources/lib/bnwin_build.py            write 1080i/*.xml (+ textures with --textures)
    python src/plugin.video.nova/resources/lib/bnwin_build.py --check    exit 1 when an output is stale or breaks a rule

Offline tool (never imported by Kodi). Input: skins/Default/_tpl/<window>.xml + _tpl/_shared.xml, the generated
tokens of src/design/out/ (colors_bn_dark.xml, Includes_Tokens.xml - read, never changed). Output per window,
four plain files with no <include>, $VAR, <constant> or colour NAME of ours (a wrong colour name makes text vanish,
K0 B):  <w>.xml (right-to-left, bn_* fonts), <w>_sf.xml (skin fonts), <w>_ltr.xml, <w>_ltr_sf.xml.

Template language (text level, then XML):
  {c:name} / {c:name@AA}  colour token as ARGB hex (optional alpha byte)     {t:name}  number token (bn_ prefix off)
  {f:label|body|title|headline|display}  font of the variant                 {p:name}  parameter inside a piece
  <bn use="piece" k="v" .../>  a piece of _shared.xml (<piece name=".." params="a,b=default">..</piece>)
  <bnanim/> the focus zoom of the tokens (bn_anim_focus)
Mirror (left-to-right variants): every <left> of a control with a <width> becomes W - left - width inside its parent
(window 1920, group / layout = its own width), <align> left <-> right, <onleft> <-> <onright>, slide x negated."""
import io
import os
import re
import sys
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
ADDON = os.path.normpath(os.path.join(HERE, '..', '..'))
SKIN = os.path.join(ADDON, 'resources', 'skins', 'Default')
TPL, OUT, MEDIA = os.path.join(SKIN, '_tpl'), os.path.join(SKIN, '1080i'), os.path.join(SKIN, 'media')
DESIGN = os.path.normpath(os.path.join(ADDON, '..', 'design', 'out'))
WINDOWS = ('bn_home', 'bn_title', 'bn_ladder', 'bn_search', 'bn_strip', 'bn_prompt')
# step -> (BN font, the skin's own font for _sf files: names every Kodi skin of the Estuary family has)
FONTS = {'label': ('bn_label', 'font12'), 'body': ('bn_body', 'font13'), 'title': ('bn_title', 'font14'),
         'headline': ('bn_headline', 'font45'), 'display': ('bn_display', 'font60')}
COLOR_TAGS = ('textcolor', 'focusedcolor', 'disabledcolor', 'selectedcolor', 'shadowcolor', 'invalidcolor')
HEX = re.compile(r'^[0-9A-Fa-f]{8}$')
CANVAS_W = 1920


def tokens():
    cols, nums, anim = {}, {}, ''
    t = ET.parse(os.path.join(DESIGN, 'colors_bn_dark.xml')).getroot()
    for c in t.findall('color'):
        cols[c.get('name')[3:]] = c.text.strip()
    inc = ET.parse(os.path.join(DESIGN, 'Includes_Tokens.xml')).getroot()
    for c in inc.findall('constant'):
        nums[c.get('name')[3:]] = c.text.strip()
    for i in inc.findall('include'):
        if i.get('name') == 'bn_anim_focus':
            anim = ''.join(ET.tostring(a, encoding='unicode') for a in i)
    return cols, nums, anim


def _pieces():
    root = ET.parse(os.path.join(TPL, '_shared.xml')).getroot()
    out = {}
    raw = io.open(os.path.join(TPL, '_shared.xml'), encoding='utf-8').read()
    for m in re.finditer(r'<piece name="([^"]+)" params="([^"]*)">(.*?)</piece>', raw, re.S):
        params = {}
        for p in [x.strip() for x in m.group(2).split(',') if x.strip()]:
            k, _, v = p.partition('=')
            params[k] = v if _ else None
        out[m.group(1)] = (params, m.group(3))
    assert len(out) == len(root.findall('piece')), 'a <piece> of _shared.xml was not read'
    return out


_USE = re.compile(r'<bn use="([^"]+)"((?:\s+[\w]+="[^"]*")*)\s*/>')
_ATTR = re.compile(r'([\w]+)="([^"]*)"')


def expand(text, pieces, depth=0):
    if depth > 6:
        raise ValueError('pieces nest too deep')

    def one(m):
        name = m.group(1)
        if name not in pieces:
            raise ValueError('unknown piece %s' % name)
        params, body = pieces[name]
        given = dict(_ATTR.findall(m.group(2)))
        for k in given:
            if k not in params:
                raise ValueError('piece %s has no parameter %s' % (name, k))
        vals = {}
        for k, d in params.items():
            if k in given:
                vals[k] = given[k]
            elif d is None:
                raise ValueError('piece %s needs %s' % (name, k))
            else:
                vals[k] = d
        body = re.sub(r'\{p:(\w+)\}', lambda x: vals[x.group(1)], body)
        return expand(body, pieces, depth + 1)
    return _USE.sub(one, text)


def substitute(text, cols, nums, anim, sf):
    def col(m):
        name, alpha = m.group(1), m.group(2)
        v = cols[name]
        return (alpha.upper() + v[2:]) if alpha else v
    text = re.sub(r'\{c:(\w+)(?:@([0-9A-Fa-f]{2}))?\}', col, text)
    text = re.sub(r'\{t:(\w+)\}', lambda m: nums[m.group(1)], text)
    text = re.sub(r'\{f:(\w+)\}', lambda m: FONTS[m.group(1)][1 if sf else 0], text)
    return text.replace('<bnanim/>', anim)


def _num(el, tag):
    c = el.find(tag)
    if c is None or c.text is None:
        return None
    try:
        return int(c.text.strip())
    except ValueError:
        return None


def mirror(el, width):
    """mirror the children of el (a window's <controls>, a group, or a list layout) inside a parent of this width"""
    for c in list(el):
        if c.tag == 'control':
            left, w = _num(c, 'left'), _num(c, 'width')
            if left is not None and w is not None:
                c.find('left').text = str(width - left - w)
            elif left is not None:
                raise ValueError('control %s has <left> without <width>: cannot be mirrored' % c.get('id'))
            a = c.find('align')
            if a is not None and a.text in ('left', 'right'):
                a.text = 'right' if a.text == 'left' else 'left'
            ol, orr = c.find('onleft'), c.find('onright')
            if ol is not None:
                ol.tag = 'onright'
            if orr is not None:
                orr.tag = 'onleft'
            for an in c.findall('animation'):
                if an.get('effect') == 'slide':
                    for k in ('start', 'end'):
                        if an.get(k) and ',' in an.get(k):
                            x, y = an.get(k).split(',', 1)
                            an.set(k, '%d,%s' % (-int(x), y))
            inner = w if w is not None else width
            mirror(c, inner)
            for lay in ('itemlayout', 'focusedlayout'):
                for L in c.findall(lay):
                    mirror(L, int(L.get('width') or inner))
        elif c.tag in ('controls',):
            mirror(c, width)


def _indent(el, level=0):
    pad = '\n' + '\t' * level
    if len(el):
        if not (el.text or '').strip():
            el.text = pad + '\t'
        for ch in el:
            _indent(ch, level + 1)
        if not (ch.tail or '').strip():
            ch.tail = pad
    if level and not (el.tail or '').strip():
        el.tail = pad


def build_one(name, cols, nums, anim, pieces):
    src = io.open(os.path.join(TPL, name + '.xml'), encoding='utf-8').read()
    src = re.sub(r'<!--.*?-->', '', src, flags=re.S)
    expanded = expand(src, pieces)
    out = {}
    for ltr in (False, True):
        for sf in (False, True):
            text = substitute(expanded, cols, nums, anim, sf)
            root = ET.fromstring(text.encode('utf-8'))
            if ltr:
                root.find('controls') is not None and mirror(root.find('controls'), CANVAS_W)
                for an in root.findall('animation'):
                    if an.get('effect') == 'slide':
                        for k in ('start', 'end'):
                            if an.get(k) and ',' in an.get(k):
                                x, y = an.get(k).split(',', 1)
                                an.set(k, '%d,%s' % (-int(x), y))
            _indent(root)
            body = ET.tostring(root, encoding='unicode')
            head = ('<?xml version="1.0" encoding="UTF-8"?>\n<!-- GENERATED by resources/lib/bnwin_build.py from _tpl/%s.xml'
                    ' (%s, %s) - do not edit -->\n' % (name, 'ltr' if ltr else 'rtl', 'skin fonts' if sf else 'bn fonts'))
            out['%s%s%s.xml' % (name, '_ltr' if ltr else '', '_sf' if sf else '')] = head + body + '\n'
    return out


def build():
    cols, nums, anim = tokens()
    pieces = _pieces()
    files = {}
    for w in WINDOWS:
        files.update(build_one(w, cols, nums, anim, pieces))
    return files


def rules(name, text):
    """the K0 rules every output must keep -> [problem, ...]"""
    bad = []
    if '<include' in text or '$VAR[' in text or '<constant' in text:
        bad.append('%s: include / $VAR / constant of ours' % name)
    if re.search(r'\{[cftp]:', text) or '<bn ' in text or '<bnanim' in text:
        bad.append('%s: template mark left' % name)
    root = ET.fromstring(text.encode('utf-8'))
    allowed_fonts = set(x for pair in FONTS.values() for x in pair)
    for el in root.iter():
        if el.tag in COLOR_TAGS and el.text and not HEX.match(el.text.strip()) and not el.text.startswith('$INFO['):
            bad.append('%s: colour name %r in <%s>' % (name, el.text, el.tag))
        cd = el.get('colordiffuse')
        if cd and not HEX.match(cd) and not cd.startswith('$INFO['):
            bad.append('%s: colour name %r in colordiffuse' % (name, cd))
        if el.tag == 'font' and el.text and el.text.strip() not in allowed_fonts:
            bad.append('%s: font %s' % (name, el.text))
        if el.tag in ('texture', 'texturefocus', 'texturenofocus', 'texturebg', 'midtexture', 'lefttexture',
                      'righttexture', 'texturesliderbar') and el.text:
            t = el.text.strip()
            if not t.startswith(('$INFO[', 'Default', 'special://')) and not os.path.exists(os.path.join(MEDIA, t)):
                bad.append('%s: texture %s not in media/' % (name, t))
        dif = el.get('diffuse')
        if dif and not os.path.exists(os.path.join(MEDIA, dif)):
            bad.append('%s: diffuse %s not in media/' % (name, dif))
    return bad


def textures():
    """the 10 small Kav textures (21 section 7 + K0 D: one diffuse mask per card shape, at 2x of the slot)"""
    from PIL import Image, ImageDraw
    os.makedirs(MEDIA, exist_ok=True)
    S = 4

    def save_alpha(size, draw, name):
        big = Image.new('L', (size[0] * S, size[1] * S), 0)
        draw(ImageDraw.Draw(big), size[0] * S, size[1] * S)
        im = Image.new('RGBA', size, (255, 255, 255, 0))
        im.putalpha(big.resize(size, Image.LANCZOS))
        im.save(os.path.join(MEDIA, name), optimize=True)

    Image.new('RGBA', (8, 8), (255, 255, 255, 255)).save(os.path.join(MEDIA, 'bn_white.png'))
    # 9-slice textures at 1x: Kodi draws a border region at the same number of canvas px as texture px, so the 2x
    # sizes of out/textures.json (80 px, stroke 12) would draw a 12 px ring; here radius 12 / ring 6 as the tokens say
    save_alpha((28, 28), lambda d, w, h: d.rounded_rectangle((0, 0, w - 1, h - 1), radius=12 * S, fill=255), 'bn_mask.png')
    save_alpha((40, 40), lambda d, w, h: d.rounded_rectangle((0, 0, w - 1, h - 1), radius=18 * S, outline=255,
                                                             width=6 * S), 'bn_ring.png')
    for name, size, r in (('bn_mask_poster.png', (456, 684), 24), ('bn_mask_land.png', (1280, 720), 24),
                          ('bn_mask_thumb.png', (392, 220), 12)):
        save_alpha(size, lambda d, w, h, r=r: d.rounded_rectangle((0, 0, w - 1, h - 1), radius=r * S, fill=255), name)
    q = 48
    save_alpha((q, q), lambda d, w, h: d.ellipse((w * .12, h * .12, w * .88, h * .88), fill=255), 'bn_rd_dot.png')
    save_alpha((q, q), lambda d, w, h: d.arc((w * .12, h * .12, w * .88, h * .88), 200, 500, fill=255, width=int(w * .12)),
               'bn_rd_arc.png')
    save_alpha((q, q), lambda d, w, h: d.rectangle((w * .16, h * .16, w * .84, h * .84), outline=255, width=int(w * .12)),
               'bn_rd_square.png')

    def slash(d, w, h):
        d.ellipse((w * .12, h * .12, w * .88, h * .88), outline=255, width=int(w * .1))
        d.line((w * .26, h * .74, w * .74, h * .26), fill=255, width=int(w * .1))
    save_alpha((q, q), slash, 'bn_rd_slash.png')


def main(argv):
    if '--textures' in argv:
        textures()
    files = build()
    problems, stale = [], []
    for name, text in sorted(files.items()):
        problems += rules(name, text)
        path = os.path.join(OUT, name)
        old = io.open(path, encoding='utf-8').read() if os.path.exists(path) else None
        if old != text:
            stale.append(name)
            if '--check' not in argv:
                os.makedirs(OUT, exist_ok=True)
                with io.open(path, 'w', encoding='utf-8', newline='\n') as f:
                    f.write(text)
    for p in problems:
        print('RULE  ' + p)
    if '--check' in argv:
        for n in stale:
            print('STALE ' + n)
        print('%d files, %d stale, %d rule problems' % (len(files), len(stale), len(problems)))
        return 1 if (stale or problems) else 0
    print('%d files written (%d changed), %d rule problems' % (len(files), len(stale), len(problems)))
    return 1 if problems else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
