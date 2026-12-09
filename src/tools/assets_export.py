# -*- coding: utf-8 -*-
"""V10 graphics G1-G3 (docs/v10/PLAN.md 6a): renders the hand-written SVG sources of src/design/assets/src/ into every
raster the targets need, and the web sprite.  python src/tools/assets_export.py [--check] [--design DIR]

Sources (the only files to edit):
  src/app/app-icon.svg        rounded tile (web "any" icon, desktop apps), 64-1024 px
  src/app/app-icon-small.svg  16-48 px: no track, heavier strokes
  src/app/app-icon-full.svg   full bleed (PWA maskable, iOS - the system rounds it -, Kodi icon.png)
  src/app/app-icon-fg.svg     Android adaptive foreground (66/108 safe zone); the background layer is the bg token
  src/app/kodi-fanart.svg     Kodi fanart 3840x2160
  src/icons/*.svg             one icon set, 24 grid, stroke 2, currentColor (web sprite + Kodi PNGs)
  src/ready/*.svg             readiness shapes dot / arc / square / slash (PLAN 2 rule 4: state is never colour-only)
Outputs (out/, committed): app/*.png + favicon.ico, kodi/icon.png + fanart.jpg, icons/<720p|1080p|2160p>/*.png and
ready/<res>/*.png (white, Kodi tints them with colordiffuse), sprite.svg (web: <use href="sprite.svg#bn-i-home">),
sheet-app.png / sheet-icons.png (the PLAN section 9 "2b" sheet: dark, light, focused plate, 720p washed), manifest.json.

Colours in the app sources are hex with data-token="<name>"; they must equal the generated Kodi colours of
src/design/out/colors_bn_dark.xml (frozen generator output) - checked on every run when that file exists.
--check: no writing; every output exists at its size, sprite.svg and manifest.json match the sources (exit 1 if not).

The renderer is a small SVG subset (rect, circle, line, polyline, polygon, path M/L/H/V/A/Z, g with translate /
scale) drawn with Pillow at 2-16x and box-filtered down - no Cairo / Inkscape / browser needed. Python 3.8 syntax."""
import argparse, hashlib, io, json, math, os, re, sys
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ASSETS = os.path.join(ROOT, 'src', 'design', 'assets')
SRC = os.path.join(ASSETS, 'src')
OUT = os.path.join(ASSETS, 'out')
DESIGN = os.path.join(ROOT, 'src', 'design')
VERSION = 5  # raise when the renderer changes its pixels: manifest src_sha then asks for a re-export

# the generated values (src/design/out/colors_bn_*.xml, PLAN section 2); used when that folder is absent
TOKENS = {
    'dark': {'bg': '#0B0F19', 's1': '#141925', 's2': '#1F2532', 's3': '#2E3544', 'line': '#414856',
             'text': '#F3F0E7', 'text2': '#C0C4CD', 'text3': '#9CA2AD', 'accent': '#EDB345', 'focus': '#F8F0DA',
             'on-focus': '#0B0F19', 'ok': '#61DA92'},
    'light': {'bg': '#F5F3EF', 's1': '#FFFFFF', 's2': '#EAE8E2', 's3': '#DDDBD3', 'line': '#CDCAC3',
              'text': '#131823', 'text2': '#424854', 'text3': '#505561', 'accent': '#EDB345', 'focus': '#131823',
              'on-focus': '#F5F3EF', 'ok': '#006E3B'},
}
APP_SIZES = (16, 32, 48, 64, 72, 96, 128, 144, 180, 192, 256, 512, 1024)
MAC_SIZES = (16, 32, 64, 128, 256, 512, 1024)   # mac-app/icon: icon_<n>x<n>[@2x].png
ICO_SIZES = (16, 24, 32, 48, 64, 128, 256)     # Windows shortcut icon (bn.ico)
SMALL_MAX = 48
SCALES = (('720p', 32), ('1080p', 48), ('2160p', 96))   # icon size on a 1280 / 1920 / 3840 canvas (48 at 1080)
MIRROR_RTL = ('back', 'list')   # navigation / reading order; media glyphs keep time direction (21 section 8)
NS = '{http://www.w3.org/2000/svg}'


# ---------------------------------------------------------------- tokens
def load_tokens(design):
    """{'dark': {...}, 'light': {...}} from the generated Kodi colour files, or None when they are absent"""
    res = {}
    for mode in ('dark', 'light'):
        p = os.path.join(design, 'out', 'colors_bn_%s.xml' % mode)
        if not os.path.isfile(p):
            return None
        d = {}
        for c in ET.parse(p).getroot():
            n = c.get('name', '')
            if n.startswith('bn_') and c.text:
                d[n[3:].replace('_', '-')] = '#' + c.text.strip()[-6:].upper()
        res[mode] = d
    return res


# ---------------------------------------------------------------- SVG subset
def _num(s, d=0.0):
    try:
        return float(s)
    except (TypeError, ValueError):
        return d


def _mul(m, n):
    a, b, c, d, e, f = m
    A, B, C, D, E, F = n
    return (a * A + c * B, b * A + d * B, a * C + c * D, b * C + d * D, a * E + c * F + e, b * E + d * F + f)


def _apply(m, x, y):
    return (m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5])


def _transform(s):
    m = (1.0, 0.0, 0.0, 1.0, 0.0, 0.0)
    for name, args in re.findall(r'(translate|scale)\s*\(([^)]*)\)', s or ''):
        v = [float(x) for x in re.split(r'[\s,]+', args.strip()) if x]
        if name == 'translate':
            n = (1.0, 0.0, 0.0, 1.0, v[0], v[1] if len(v) > 1 else 0.0)
        else:
            n = (v[0], 0.0, 0.0, v[1] if len(v) > 1 else v[0], 0.0, 0.0)
        m = _mul(m, n)
    return m


def _arc(x1, y1, rx, ry, phi, fa, fs, x2, y2):
    """SVG elliptical arc (endpoint form) as points, the start excluded"""
    if rx == 0 or ry == 0 or (x1 == x2 and y1 == y2):
        return [(x2, y2)]
    cp, sp = math.cos(math.radians(phi)), math.sin(math.radians(phi))
    dx, dy = (x1 - x2) / 2.0, (y1 - y2) / 2.0
    x1p, y1p = cp * dx + sp * dy, -sp * dx + cp * dy
    rx, ry = abs(rx), abs(ry)
    lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
    if lam > 1:
        rx, ry = rx * math.sqrt(lam), ry * math.sqrt(lam)
    num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p
    den = rx * rx * y1p * y1p + ry * ry * x1p * x1p
    co = math.sqrt(max(0.0, num / den)) if den else 0.0
    if fa == fs:
        co = -co
    cxp, cyp = co * rx * y1p / ry, -co * ry * x1p / rx
    cx, cy = cp * cxp - sp * cyp + (x1 + x2) / 2.0, sp * cxp + cp * cyp + (y1 + y2) / 2.0

    def ang(ux, uy, vx, vy):
        return math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
    t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry)
    dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry)
    if not fs and dt > 0:
        dt -= 2 * math.pi
    elif fs and dt < 0:
        dt += 2 * math.pi
    n = max(8, int(abs(dt) * 24))
    pts = []
    for i in range(1, n + 1):
        t = t1 + dt * i / n
        x, y = rx * math.cos(t), ry * math.sin(t)
        pts.append((cx + cp * x - sp * y, cy + sp * x + cp * y))
    pts[-1] = (x2, y2)
    return pts


def parse_path(d):
    """[(points, closed)] for the commands M L H V A Z (absolute and relative)"""
    toks = re.findall(r'[MmLlHhVvAaZz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?', d or '')
    subs, pts, i, cmd = [], [], 0, None
    x = y = sx = sy = 0.0

    def take(k):
        return [float(t) for t in toks[i:i + k]]
    while i < len(toks):
        t = toks[i]
        if re.match(r'[A-Za-z]', t):
            cmd = t
            i += 1
            if cmd in 'Zz':
                if pts:
                    subs.append((pts, True))
                pts = []
                x, y = sx, sy
                continue
        rel = cmd.islower()
        c = cmd.upper()
        if c == 'M':
            a = take(2); i += 2
            if pts:
                subs.append((pts, False))
            x, y = (x + a[0], y + a[1]) if rel else (a[0], a[1])
            sx, sy = x, y
            pts = [(x, y)]
            cmd = 'l' if rel else 'L'
        elif c == 'L':
            a = take(2); i += 2
            x, y = (x + a[0], y + a[1]) if rel else (a[0], a[1])
            pts.append((x, y))
        elif c == 'H':
            a = take(1); i += 1
            x = x + a[0] if rel else a[0]
            pts.append((x, y))
        elif c == 'V':
            a = take(1); i += 1
            y = y + a[0] if rel else a[0]
            pts.append((x, y))
        elif c == 'A':
            a = take(7); i += 7
            ex, ey = (x + a[5], y + a[6]) if rel else (a[5], a[6])
            pts.extend(_arc(x, y, a[0], a[1], a[2], int(a[3]), int(a[4]), ex, ey))
            x, y = ex, ey
        else:
            raise ValueError('path command %s is outside the supported subset' % cmd)
    if pts:
        subs.append((pts, False))
    return subs


def _color(v, current):
    if v is None or v == 'none':
        return None
    if v == 'currentColor':
        return current
    v = {'black': '000000', 'white': 'ffffff'}.get(v.strip(), v).strip().lstrip('#')
    if len(v) == 3:
        v = ''.join(ch * 2 for ch in v)
    return (int(v[0:2], 16), int(v[2:4], 16), int(v[4:6], 16), 255)


STYLE_KEYS = ('fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin')


def render(path, w, h, color=(255, 255, 255, 255), background=None):
    """the SVG at w x h px (RGBA); currentColor = color"""
    from PIL import Image, ImageDraw
    root = ET.parse(path).getroot()
    vb = [float(v) for v in re.split(r'[\s,]+', root.get('viewBox').strip())]
    # 16 samples a side up to 256 px, 8 at 512, 4 at 1024, 2 above 2048: a slanted edge gets at least 17 levels
    # up to 1024 px (2 samples a side gave 5 and visible steps on the play mark at 512 / 1024)
    ss = min(16, max(2, int(math.ceil(4096.0 / max(w, h)))))
    W, H = w * ss, h * ss
    bg = background or (color[0], color[1], color[2], 0)   # transparent in the ink colour: no dark fringe
    im = Image.new('RGBA', (W, H), bg)
    dr = ImageDraw.Draw(im)
    base = (W / vb[2], 0.0, 0.0, H / vb[3], -vb[0] * W / vb[2], -vb[1] * H / vb[3])
    style0 = {'fill': 'black', 'stroke': 'none', 'stroke-width': '1', 'stroke-linecap': 'butt',
              'stroke-linejoin': 'miter'}

    def dot(x, y, r, c):
        dr.ellipse((x - r, y - r, x + r, y + r), fill=c)

    def stroke(pts, closed, c, sw, cap, join):
        if len(pts) < 2:
            return
        seq = pts + [pts[0]] if closed else pts
        r = sw / 2.0
        # one exact rectangle per segment: PIL's wide line is thinner on a slope (a dent beside every round corner)
        for (ax, ay), (bx, by) in zip(seq, seq[1:]):
            n = math.hypot(bx - ax, by - ay)
            if n:
                ox, oy = (by - ay) / n * r, (ax - bx) / n * r
                dr.polygon([(ax + ox, ay + oy), (bx + ox, by + oy), (bx - ox, by - oy), (ax - ox, ay - oy)], fill=c)
        if join != 'round':
            dr.line(seq, fill=c, width=max(1, int(round(sw))), joint='curve')
        if join == 'round':
            for p in pts:
                dot(p[0], p[1], r, c)
        if cap == 'round' and not closed:
            dot(seq[0][0], seq[0][1], r, c)
            dot(seq[-1][0], seq[-1][1], r, c)

    def walk(el, m, st):
        st = dict(st)
        for k in STYLE_KEYS:
            if el.get(k) is not None:
                st[k] = el.get(k)
        m = _mul(m, _transform(el.get('transform')))
        tag = el.tag.replace(NS, '')
        k = math.sqrt(abs(m[0] * m[3] - m[1] * m[2]))
        fill, stc = _color(st['fill'], color), _color(st['stroke'], color)
        sw = _num(st['stroke-width'], 1) * k
        cap, join = st['stroke-linecap'], st['stroke-linejoin']
        if tag in ('svg', 'g'):
            for ch in el:
                walk(ch, m, st)
        elif tag == 'rect':
            x0, y0 = _apply(m, _num(el.get('x')), _num(el.get('y')))
            x1, y1 = _apply(m, _num(el.get('x')) + _num(el.get('width')), _num(el.get('y')) + _num(el.get('height')))
            x0, x1, y0, y1 = min(x0, x1), max(x0, x1), min(y0, y1), max(y0, y1)
            rx = _num(el.get('rx')) * k
            if fill:
                dr.rounded_rectangle((x0, y0, x1 - 1, y1 - 1), radius=rx, fill=fill)
            if stc:
                hw = sw / 2.0
                dr.rounded_rectangle((x0 - hw, y0 - hw, x1 + hw - 1, y1 + hw - 1), radius=rx + hw, outline=stc,
                                     width=max(1, int(round(sw))))
        elif tag == 'circle':
            cx, cy = _apply(m, _num(el.get('cx')), _num(el.get('cy')))
            r = _num(el.get('r')) * k
            if fill:
                dr.ellipse((cx - r, cy - r, cx + r, cy + r), fill=fill)
            if stc:
                R = r + sw / 2.0
                dr.ellipse((cx - R, cy - R, cx + R, cy + R), outline=stc, width=max(1, int(round(sw))))
        elif tag in ('line', 'polyline', 'polygon', 'path'):
            if tag == 'line':
                subs = [([(_num(el.get('x1')), _num(el.get('y1'))), (_num(el.get('x2')), _num(el.get('y2')))], False)]
            elif tag == 'path':
                subs = parse_path(el.get('d'))
            else:
                v = [float(t) for t in re.split(r'[\s,]+', el.get('points').strip())]
                subs = [(list(zip(v[0::2], v[1::2])), tag == 'polygon')]
            for pts, closed in subs:
                pts = [_apply(m, x, y) for x, y in pts]
                if fill and tag != 'line' and len(pts) > 2:
                    dr.polygon(pts, fill=fill)
                if stc:
                    stroke(pts, closed, stc, sw, cap, join)
        elif tag in ('title', 'desc', 'defs'):
            pass
        else:
            raise ValueError('%s: <%s> is outside the supported subset' % (path, tag))
    walk(root, base, style0)
    if ss > 1:
        im = im.convert('RGBa').resize((w, h), Image.BOX).convert('RGBA')
    return im


def check_tokens(paths, tokens):
    """every data-token colour in the app sources equals the generated token value; returns problems"""
    bad = []
    for p in paths:
        for el in ET.parse(p).getroot().iter():
            tok = el.get('data-token')
            if not tok:
                continue
            want = tokens['dark'].get(tok)
            for attr in ('fill', 'stroke'):
                v = el.get(attr)
                if v and v.startswith('#') and want and v.upper() != want.upper():
                    bad.append('%s: %s %s=%s, token %s = %s' % (os.path.basename(p), el.tag.replace(NS, ''), attr, v,
                                                               tok, want))
            if want is None:
                bad.append('%s: unknown token %s' % (os.path.basename(p), tok))
    return bad


# ---------------------------------------------------------------- sprite
def _norm(b):
    return b.replace(b'\r\n', b'\n')


def sprite(icon_files):
    """one <symbol> per icon: id bn-i-<name>; presentation attributes of each source root kept on the symbol"""
    out = ['<svg xmlns="http://www.w3.org/2000/svg" style="display:none">',
           '<!-- GENERATED by src/tools/assets_export.py from src/design/assets/src/icons - do not edit. '
           'Use: <svg class="bn-i"><use href="sprite.svg#bn-i-home"/></svg>; mirror in RTL: %s -->'
           % ', '.join(MIRROR_RTL)]
    for p in icon_files:
        name = os.path.splitext(os.path.basename(p))[0]
        text = _norm(io.open(p, 'rb').read()).decode('utf-8')
        m = re.search(r'<svg\b([^>]*)>(.*)</svg>', text, re.S)
        attrs = re.sub(r'\s*xmlns="[^"]*"', '', m.group(1)).strip()
        body = ''.join(line.strip() for line in m.group(2).strip().splitlines())
        out.append('<symbol id="bn-i-%s" %s>%s</symbol>' % (name, attrs, body))
    out.append('</svg>')
    return '\n'.join(out) + '\n'


# the web app's symbol (#i-<key>) -> the icon of the set that takes its place in the new interface. "back" and "next" are
# chevrons of the row arrows there, the heart is a favourite: they stay
WEB_ICONS = (('home', 'home'), ('search', 'search'), ('movies', 'movies'), ('tv', 'series'), ('live', 'live'),
             ('user', 'user'), ('help', 'help'), ('settings', 'settings'), ('download', 'download'), ('info', 'info'),
             ('play', 'play'), ('pause', 'pause'), ('close', 'close'), ('check', 'check'), ('warn', 'warning'),
             ('trash', 'delete'), ('plus', 'plus'), ('refresh', 'refresh'), ('sparkles', 'ai'), ('globe', 'language'),
             ('lock', 'lock'), ('device', 'tv'))
WEB_JS = os.path.join(ROOT, 'web', 'v10.js')
WEB_RE = re.compile(r'  // ICONS BEGIN.*?  // ICONS END', re.S)


def web_block(icon_files):
    """the generated lines of web/v10.js: the shapes of WEB_ICONS"""
    by = dict((os.path.splitext(os.path.basename(p))[0], p) for p in icon_files)
    rows = []
    for key, name in WEB_ICONS:
        text = _norm(io.open(by[name], 'rb').read()).decode('utf-8')
        m = re.search(r'<svg\b[^>]*>(.*)</svg>', text, re.S)
        rows.append("    %s: '%s'," % (key, ''.join(x.strip() for x in re.sub(r'<!--.*?-->', '', m.group(1), flags=re.S).splitlines())))
    return '\n'.join(['  // ICONS BEGIN - generated by src/tools/assets_export.py, do not edit', '  const ICONS = {'] + rows + ['  };', '  // ICONS END'])


# ---------------------------------------------------------------- sheets
def _font(size):
    from PIL import ImageFont
    for f in (os.path.join(DESIGN, 'fonts', 'Rubik-Regular.ttf'),):
        if os.path.isfile(f):
            return ImageFont.truetype(f, size)
    try:
        return ImageFont.load_default(size)
    except TypeError:
        return ImageFont.load_default()


def _rgba(hexv):
    return _color(hexv, None)


def washed(im):
    """the limited-range simulation of PLAN section 2: 0-255 shown as 16-235 (lifted black, dimmed white)"""
    lut = [int(round(16 + v * 219 / 255.0)) for v in range(256)]
    return im.point(lut * 3 + list(range(256))) if im.mode == 'RGBA' else im.point(lut * 3)


def sheet_icons(files, tokens):
    from PIL import Image, ImageDraw
    cols, cell_w, cell_h = 13, 124, 104
    rows = int(math.ceil(len(files) / float(cols)))
    bands = [('dark - bg, 1080p (48 px)', 'dark', 'bg', 'text', 48, False),
             ('dark - s2 control plane', 'dark', 's2', 'text2', 48, False),
             ('focused plate - on-focus on focus', 'dark', 'focus', 'on-focus', 48, False),
             ('light - bg', 'light', 'bg', 'text', 48, False),
             ('720p TV (32 px), washed-panel simulation', 'dark', 'bg', 'text', 32, True)]
    head = 44
    band_h = head + rows * cell_h + 12
    W, H = cols * cell_w + 40, band_h * len(bands)
    sheet = Image.new('RGB', (W, H))
    f_title, f_lab = _font(20), _font(13)
    for bi, (title, mode, bgk, fgk, px, wash) in enumerate(bands):
        T = tokens[mode]
        bg, fg = _rgba(T[bgk]), _rgba(T[fgk])
        band = Image.new('RGBA', (W, band_h), bg)
        d = ImageDraw.Draw(band)
        d.text((20, 12), title, font=f_title, fill=fg)
        for i, p in enumerate(files):
            r, c = divmod(i, cols)
            x0, y0 = 20 + c * cell_w, head + r * cell_h
            ic = render(p, px, px, color=fg)
            band.alpha_composite(ic, (int(x0 + (cell_w - px) / 2), int(y0 + (64 - px) / 2)))
            name = os.path.splitext(os.path.basename(p))[0]
            tw = d.textlength(name, font=f_lab)
            d.text((x0 + (cell_w - tw) / 2, y0 + 70), name, font=f_lab, fill=_rgba(T['text3'] if bgk != 'focus' else T[fgk]))
        band = band.convert('RGB')
        if wash:
            band = washed(band)
        sheet.paste(band, (0, bi * band_h))
    return sheet


def sheet_app(tokens):
    from PIL import Image, ImageDraw
    sizes = (16, 32, 48, 192, 512, 1024)
    gap, pad, head = 40, 40, 56
    W = pad * 2 + sum(sizes) + gap * (len(sizes) - 1)
    band_h = head + 1024 + 60
    sheet = Image.new('RGB', (W, band_h * 2))
    f_title, f_lab = _font(24), _font(16)
    for bi, mode in enumerate(('dark', 'light')):
        T = tokens[mode]
        band = Image.new('RGBA', (W, band_h), _rgba(T['bg']))
        d = ImageDraw.Draw(band)
        d.text((pad, 16), 'BN Stream app icon on %s (16 / 32 / 48 px = small variant)' % mode, font=f_title,
               fill=_rgba(T['text']))
        x = pad
        for s in sizes:
            src = os.path.join(SRC, 'app', 'app-icon-small.svg' if s <= SMALL_MAX else 'app-icon.svg')
            band.alpha_composite(render(src, s, s), (x, head + 1024 - s))
            lab = '%d' % s
            d.text((x + (s - d.textlength(lab, font=f_lab)) / 2, head + 1024 + 16), lab, font=f_lab,
                   fill=_rgba(T['text2']))
            x += s + gap
        sheet.paste(band.convert('RGB'), (0, bi * band_h))
    return sheet


# ---------------------------------------------------------------- export
def plan(tokens):
    """[(relative output path, (w, h), builder)] - one list for writing and for --check"""
    from PIL import Image
    app = lambda n: os.path.join(SRC, 'app', n)
    jobs = []

    def opaque(im):
        bg = Image.new('RGBA', im.size, _rgba(tokens['dark']['bg']))
        bg.alpha_composite(im)
        return bg.convert('RGB')
    for s in APP_SIZES:
        jobs.append(('app/icon-%d.png' % s, (s, s),
                     lambda s=s: render(app('app-icon-small.svg' if s <= SMALL_MAX else 'app-icon.svg'), s, s)))
    for s in (192, 512):
        jobs.append(('app/maskable-%d.png' % s, (s, s), lambda s=s: opaque(render(app('app-icon-full.svg'), s, s))))
    jobs.append(('app/apple-touch-icon-180.png', (180, 180), lambda: opaque(render(app('app-icon-full.svg'), 180, 180))))
    jobs.append(('app/ios-1024.png', (1024, 1024), lambda: opaque(render(app('app-icon-full.svg'), 1024, 1024))))
    jobs.append(('app/adaptive-fg-432.png', (432, 432), lambda: render(app('app-icon-fg.svg'), 432, 432)))
    jobs.append(('app/adaptive-bg-432.png', (432, 432),
                 lambda: Image.new('RGB', (432, 432), _rgba(tokens['dark']['bg'])[:3])))
    jobs.append(('app/favicon.ico', (48, 48), None))
    jobs.append(('kodi/icon.png', (512, 512), lambda: opaque(render(app('app-icon-full.svg'), 512, 512))))
    jobs.append(('kodi/fanart.jpg', (3840, 2160), lambda: render(app('kodi-fanart.svg'), 3840, 2160).convert('RGB')))
    # v5: the pieces that still carried the old art - Android TV banner, Kodi splash, Windows .ico, macOS icon
    text, accent, bgc = _rgba(tokens['dark']['text']), _rgba(tokens['dark']['accent']), _rgba(tokens['dark']['bg'])

    def mark(h):
        """the bare Kav mark (triangle + line), h pixels high, transparent"""
        big = render(app('app-icon-fg.svg'), h * 4, h * 4)
        big = big.crop(big.getbbox())
        return big.resize((max(1, int(round(big.size[0] * h / float(big.size[1])))), h), Image.LANCZOS)

    def word(h, bold=True):
        """'BN Stream' in Rubik, cap height about h pixels, drawn 4x and reduced"""
        from PIL import ImageDraw, ImageFont
        f = os.path.join(DESIGN, 'fonts', 'Rubik-Bold.ttf' if bold else 'Rubik-Medium.ttf')
        font = ImageFont.truetype(f, int(h * 4 / 0.7)) if os.path.isfile(f) else _font(int(h * 4 / 0.7))
        box = font.getbbox('BN Stream')
        im = Image.new('RGBA', (box[2] - box[0] + 8, box[3] - box[1] + 8), (0, 0, 0, 0))
        ImageDraw.Draw(im).text((4 - box[0], 4 - box[1]), 'BN Stream', font=font, fill=text)
        return im.resize((max(1, im.size[0] // 4), max(1, im.size[1] // 4)), Image.LANCZOS)

    def banner(w, h):
        """Android TV launcher banner (16:9, shown without a caption: it must carry the name); 10% safe margin"""
        im = Image.new('RGBA', (w, h), bgc)
        m, t = mark(int(h * 0.36)), word(int(h * 0.12))
        gap = int(h * 0.09)
        x = (w - m.size[0] - gap - t.size[0]) // 2
        im.alpha_composite(m, (x, (h - m.size[1]) // 2))
        im.alpha_composite(t, (x + m.size[0] + gap, (h - t.size[1]) // 2))
        return im.convert('RGB')

    def splash(w, h):
        """Kodi start screen: the mark above the name, nothing else (Kodi may crop a few percent at the edges)"""
        im = Image.new('RGBA', (w, h), bgc)
        m, t = mark(int(h * 0.24)), word(int(h * 0.036), bold=False)
        y = (h - m.size[1] - int(h * 0.07) - t.size[1]) // 2
        im.alpha_composite(m, ((w - m.size[0]) // 2, y))
        im.alpha_composite(t, ((w - t.size[0]) // 2, y + m.size[1] + int(h * 0.07)))
        return im.convert('RGB')

    def mac(s):
        """macOS icon grid: the rounded square takes 824 / 1024 of the canvas, the rest stays clear"""
        body = int(round(s * 824 / 1024.0))
        im = Image.new('RGBA', (s, s), (0, 0, 0, 0))
        im.alpha_composite(render(app('app-icon-small.svg' if body <= SMALL_MAX else 'app-icon.svg'), body, body),
                           ((s - body) // 2, (s - body) // 2))
        return im
    jobs.append(('app/tv-banner-320.png', (320, 180), lambda: banner(320, 180)))
    jobs.append(('app/tv-banner-640.png', (640, 360), lambda: banner(640, 360)))
    jobs.append(('kodi/splash.jpg', (1920, 1080), lambda: splash(1920, 1080)))
    for s in MAC_SIZES:
        jobs.append(('app/mac-%d.png' % s, (s, s), lambda s=s: mac(s)))
    jobs.append(('app/bn.ico', (256, 256), lambda: [
        render(app('app-icon-small.svg' if s <= SMALL_MAX else 'app-icon.svg'), s, s) for s in ICO_SIZES]))
    for kind in ('icons', 'ready'):
        for p in sorted(_svgs(kind)):
            name = os.path.splitext(os.path.basename(p))[0]
            for res, px in SCALES:
                jobs.append(('%s/%s/%s.png' % (kind, res, name), (px, px), lambda p=p, px=px: render(p, px, px)))
    return jobs


def _svgs(kind):
    d = os.path.join(SRC, kind)
    return [os.path.join(d, f) for f in os.listdir(d) if f.endswith('.svg')]


def src_sha():
    h = hashlib.sha256(('assets_export v%d\n' % VERSION).encode())
    for base, _dirs, files in sorted(os.walk(SRC)):
        for f in sorted(files):
            if f.endswith('.svg'):
                p = os.path.join(base, f)
                h.update(os.path.relpath(p, SRC).replace('\\', '/').encode() + b'\n')
                h.update(_norm(io.open(p, 'rb').read()))
    return h.hexdigest()


def main(argv=None):
    global DESIGN
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--check', action='store_true', help='verify the committed outputs, write nothing')
    ap.add_argument('--design', default=DESIGN, help='folder holding out/colors_bn_*.xml (default src/design)')
    a = ap.parse_args(argv)
    DESIGN = a.design   # tokens and the Rubik font for the sheet labels
    try:
        from PIL import Image
    except ImportError:
        sys.exit('assets_export needs Pillow (pip install pillow)')
    problems = []
    gen = load_tokens(a.design)
    tokens = gen or TOKENS
    if gen:
        for mode in TOKENS:
            for k, v in TOKENS[mode].items():
                if gen[mode].get(k, '').upper() != v.upper():
                    problems.append('built-in %s.%s %s != generated %s' % (mode, k, v, gen[mode].get(k)))
    else:
        print('note: %s/out/colors_bn_*.xml not found - using the built-in token values' % a.design)
    problems += check_tokens(_svgs('app'), tokens)
    icons = sorted(_svgs('icons'))
    sp = sprite(icons)
    jobs = plan(tokens)
    manifest = {'generator': 'src/tools/assets_export.py', 'version': VERSION, 'src_sha': src_sha(),
                'scales': dict(SCALES), 'mirror_rtl': list(MIRROR_RTL),
                'icons': [os.path.splitext(os.path.basename(p))[0] for p in icons],
                'ready': sorted(os.path.splitext(os.path.basename(p))[0] for p in _svgs('ready')),
                'files': dict((rel, list(size)) for rel, size, _b in jobs)}
    manifest['files'].update({'sprite.svg': None, 'sheet-app.png': None, 'sheet-icons.png': None})
    mtext = json.dumps(manifest, indent=1, sort_keys=True) + '\n'
    if a.check:
        for rel, size, _b in jobs:
            p = os.path.join(OUT, rel)
            if not os.path.isfile(p):
                problems.append('missing ' + rel)
                continue
            got = Image.open(p).size
            if tuple(got) != tuple(size):
                problems.append('%s is %dx%d, want %dx%d' % (rel, got[0], got[1], size[0], size[1]))
        for rel, want in (('sprite.svg', sp), ('manifest.json', mtext)):
            p = os.path.join(OUT, rel)
            if not os.path.isfile(p) or _norm(io.open(p, 'rb').read()).decode('utf-8') != want:
                problems.append('%s is stale - run python src/tools/assets_export.py' % rel)
        if web_block(icons) not in _norm(io.open(WEB_JS, 'rb').read()).decode('utf-8'):
            problems.append('web/v10.js icons are stale - run python src/tools/assets_export.py')
        for rel in ('sheet-app.png', 'sheet-icons.png'):
            if not os.path.isfile(os.path.join(OUT, rel)):
                problems.append('missing ' + rel)
        for p in problems:
            print('FAIL', p)
        print('ASSETS %s (%d files checked)' % ('OK' if not problems else 'FAILED', len(jobs) + 4))
        return 1 if problems else 0
    if problems:
        for p in problems:
            print('FAIL', p)
        return 1
    n = 0
    for rel, size, build in jobs:
        p = os.path.join(OUT, rel)
        if not os.path.isdir(os.path.dirname(p)):
            os.makedirs(os.path.dirname(p))
        if rel.endswith('bn.ico'):
            ims = build()
            ims[-1].save(p, format='ICO', sizes=[im.size for im in ims], append_images=ims[:-1])
        elif rel.endswith('.ico'):
            ims = [render(os.path.join(SRC, 'app', 'app-icon-small.svg'), s, s) for s in (16, 32, 48)]
            ims[2].save(p, format='ICO', sizes=[(16, 16), (32, 32), (48, 48)], append_images=ims[:2])
        elif rel.endswith('.jpg'):
            build().save(p, quality=95, subsampling=0, optimize=True)
        else:
            build().save(p, optimize=True)
        n += 1
    sheet_app(tokens).save(os.path.join(OUT, 'sheet-app.png'), optimize=True)
    sheet_icons(icons + sorted(_svgs('ready')), tokens).save(os.path.join(OUT, 'sheet-icons.png'), optimize=True)
    io.open(os.path.join(OUT, 'sprite.svg'), 'w', encoding='utf-8', newline='\n').write(sp)
    io.open(os.path.join(OUT, 'manifest.json'), 'w', encoding='utf-8', newline='\n').write(mtext)
    js = io.open(WEB_JS, encoding='utf-8', newline='').read()
    block = web_block(icons).replace('\n', '\r\n' if '\r\n' in js else '\n')
    io.open(WEB_JS, 'w', encoding='utf-8', newline='').write(WEB_RE.sub(lambda _m: block, js))
    print('ok %d rasters + sprite (%d icons) + 2 sheets + manifest -> %s' % (n, len(icons), os.path.relpath(OUT, ROOT)))
    return 0


if __name__ == '__main__':
    sys.exit(main())
