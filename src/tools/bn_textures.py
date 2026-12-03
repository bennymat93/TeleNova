# -*- coding: utf-8 -*-
"""v8 (4יא, SKIN-MAPPING.md): the BN v8 skin textures, drawn at 2x (4K) so Kodi downsamples them on 1080p boxes.
Writes into src/plugin.video.nova/resources/skin/icons/ (skinpatch.bn_player copies them to <skin>/media/bn/).
Deterministic: the same script gives the same PNGs. Run:  python src/tools/bn_textures.py

Files (all prefixed v8_):
  v8_glass.png        9-slice glass panel (border 48), rim + 0.88 fill
  v8_shadow.png       9-slice soft shadow (border 64) drawn behind panels
  v8_focus.png        9-slice gold focus ring + outer glow (border 40)
  v8_btn_gold.png     3D gold button (facets + top highlight), v8_btn_dark.png the unfocused twin
  v8_badge_<n>.png    4k hdr dv 51 1080 720 quality badges
  v8_orb.png          the B "Orbit Lens" glass orb behind the rating number
  v8_ring_<00..10>.png the gold rating ring (B ring motif), 0 .. 100 % in steps of 10
"""
import math
import os

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'src', 'plugin.video.nova', 'resources', 'skin', 'icons')
GOLD, GOLD_HI, GOLD_LO = (242, 184, 75), (255, 217, 138), (176, 122, 30)
INDIGO, ORB_HI = (91, 84, 214), (160, 150, 255)
S2 = (24, 27, 43)


def rrect(size, r, fill, outline=None, width=0):
    im = Image.new('RGBA', size, (0, 0, 0, 0))
    ImageDraw.Draw(im).rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), r, fill=fill, outline=outline, width=width)
    return im


def vgrad(size, top, bottom):
    im = Image.new('RGBA', size)
    d = ImageDraw.Draw(im)
    for y in range(size[1]):
        k = y / max(1, size[1] - 1)
        d.line([(0, y), (size[0], y)], fill=tuple(int(top[i] + (bottom[i] - top[i]) * k) for i in range(4)))
    return im


def masked(src, mask):
    out = Image.new('RGBA', src.size, (0, 0, 0, 0))
    out.paste(src, (0, 0), mask)
    return out


def glass():
    w = h = 256
    mask = rrect((w, h), 48, (255, 255, 255, 255)).split()[3]
    body = vgrad((w, h), (34, 38, 57, 236), (18, 20, 32, 224))
    im = masked(body, mask)
    ImageDraw.Draw(im).rounded_rectangle((1, 1, w - 2, h - 2), 47, outline=(255, 255, 255, 40), width=2)
    ImageDraw.Draw(im).line([(48, 3), (w - 48, 3)], fill=(255, 255, 255, 70), width=2)
    return im


def shadow():
    w = h = 320
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(im).rounded_rectangle((64, 72, w - 64, h - 56), 48, fill=(0, 0, 0, 170))
    return im.filter(ImageFilter.GaussianBlur(26))


def focus():
    w = h = 256
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    glow = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(glow).rounded_rectangle((20, 20, w - 21, h - 21), 36, outline=GOLD + (200,), width=14)
    im.alpha_composite(glow.filter(ImageFilter.GaussianBlur(10)))
    ImageDraw.Draw(im).rounded_rectangle((24, 24, w - 25, h - 25), 32, outline=GOLD_HI + (255,), width=6)
    return im


def button(gold=True):
    w, h = 256, 128
    mask = rrect((w, h), 40, (255, 255, 255, 255)).split()[3]
    if gold:
        body = vgrad((w, h), GOLD_HI + (255,), GOLD_LO + (255,))
    else:
        body = vgrad((w, h), (44, 48, 70, 240), (24, 27, 43, 240))
    im = masked(body, mask)
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((6, 4, w - 7, h // 2), 34, fill=(255, 255, 255, 46 if gold else 18))     # top highlight
    d.line([(40, h - 4), (w - 40, h - 4)], fill=(0, 0, 0, 90), width=4)                           # bottom facet
    return im


def font(px):
    for name in ('arialbd.ttf', 'DejaVuSans-Bold.ttf', 'Arial Bold.ttf'):
        try:
            return ImageFont.truetype(name, px)
        except (IOError, OSError):
            pass
    return ImageFont.load_default()


def badge(text, fill, fg=(16, 16, 16, 255)):
    w, h = 132, 64
    im = rrect((w, h), 14, fill)
    d = ImageDraw.Draw(im)
    f = font(36)
    tw = d.textlength(text, font=f)
    d.text(((w - tw) / 2, 11), text, font=f, fill=fg)
    return im


def orb():
    n = 512
    im = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    sh = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    ImageDraw.Draw(sh).ellipse((70, 90, n - 70, n - 50), fill=(0, 0, 0, 150))
    im.alpha_composite(sh.filter(ImageFilter.GaussianBlur(22)))
    body = Image.new('RGBA', (n, n))
    d = ImageDraw.Draw(body)
    for r in range(180, 0, -2):                      # radial glass: light top-left, deep purple rim
        k = r / 180.0
        c = tuple(int(ORB_HI[i] * (1 - k) + INDIGO[i] * k * 0.55) for i in range(3)) + (255,)
        cx, cy = n / 2 - 40 * (1 - k), n / 2 - 50 * (1 - k)
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=c)
    mask = Image.new('L', (n, n), 0)
    ImageDraw.Draw(mask).ellipse((76, 76, n - 76, n - 76), fill=255)
    im.paste(body, (0, 0), mask)
    hl = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    ImageDraw.Draw(hl).ellipse((140, 110, 300, 210), fill=(255, 255, 255, 90))
    im.alpha_composite(hl.filter(ImageFilter.GaussianBlur(14)))
    return im


def ring(pct):
    n = 512
    im = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    box = (28, 28, n - 28, n - 28)
    d.ellipse(box, outline=(255, 255, 255, 46), width=30)                 # track
    if pct > 0:
        glow = Image.new('RGBA', (n, n), (0, 0, 0, 0))
        ImageDraw.Draw(glow).arc(box, -90, -90 + 360 * pct / 100.0, fill=GOLD + (190,), width=40)
        im.alpha_composite(glow.filter(ImageFilter.GaussianBlur(9)))
        d = ImageDraw.Draw(im)
        d.arc(box, -90, -90 + 360 * pct / 100.0, fill=GOLD + (255,), width=30)
        d.arc((36, 36, n - 36, n - 36), -90, -90 + 360 * pct / 100.0, fill=GOLD_HI + (255,), width=8)
        a = math.radians(-90 + 360 * pct / 100.0)                     # spark at the arc's end (the B star)
        cx, cy, r = n / 2 + (n / 2 - 43) * math.cos(a), n / 2 + (n / 2 - 43) * math.sin(a), 18
        d.polygon([(cx, cy - r), (cx + 5, cy - 5), (cx + r, cy), (cx + 5, cy + 5), (cx, cy + r), (cx - 5, cy + 5),
                   (cx - r, cy), (cx - 5, cy - 5)], fill=(255, 250, 230, 255))
    return im


def main():
    if not os.path.isdir(OUT):
        os.makedirs(OUT)
    files = {'v8_glass.png': glass(), 'v8_shadow.png': shadow(), 'v8_focus.png': focus(),
             'v8_btn_gold.png': button(True), 'v8_btn_dark.png': button(False), 'v8_orb.png': orb()}
    for name, txt, fill, fg in (('4k', '4K', GOLD + (255,), None), ('hdr', 'HDR', (255, 255, 255, 235), None),
                                ('dv', 'DV', (20, 20, 24, 235), (255, 255, 255, 255)),
                                ('51', '5.1', (255, 255, 255, 235), None), ('1080', '1080', (255, 255, 255, 235), None),
                                ('720', '720', (185, 189, 208, 235), None)):
        files['v8_badge_%s.png' % name] = badge(txt, fill, fg or (16, 16, 16, 255))
    for i in range(11):
        files['v8_ring_%02d.png' % (i * 10)] = ring(i * 10)
    files['v8_btn_indigo.png'] = circle(INDIGO, ORB_HI)          # OSD AI button (indigo circle)
    files['v8_play.png'] = circle(GOLD_LO, GOLD_HI)               # OSD centre play / pause (gold circle)
    files['v8_knob.png'] = knob()
    files['v8_watched.png'] = watched()
    files['v8_bar.png'] = bar()
    # 1080 / 2160 split (4יא): the 4K masters above + a 1x twin "<name>_hd.png" that Includes_BNV8 picks on
    # screens up to 1080 lines (less texture memory on 1080p boxes, no downsampling shimmer)
    for name, im in list(files.items()):
        files[name[:-4] + '_hd.png'] = im.resize((max(1, im.size[0] // 2), max(1, im.size[1] // 2)), Image.LANCZOS)
    for name, im in sorted(files.items()):
        im.save(os.path.join(OUT, name), optimize=True)
    print('%d textures -> %s' % (len(files), OUT))


def circle(lo, hi):
    """a raised 3D circle button (drop shadow, radial body, top highlight), 256 px"""
    n = 256
    im = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    sh = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    ImageDraw.Draw(sh).ellipse((24, 36, n - 24, n - 12), fill=(0, 0, 0, 150))
    im.alpha_composite(sh.filter(ImageFilter.GaussianBlur(10)))
    body = Image.new('RGBA', (n, n))
    d = ImageDraw.Draw(body)
    for r in range(108, 0, -2):
        k = r / 108.0
        d.ellipse((n / 2 - r - 18 * (1 - k), n / 2 - r - 22 * (1 - k), n / 2 + r - 18 * (1 - k), n / 2 + r - 22 * (1 - k)),
                  fill=tuple(int(hi[i] * (1 - k) + lo[i] * k) for i in range(3)) + (255,))
    mask = Image.new('L', (n, n), 0)
    ImageDraw.Draw(mask).ellipse((20, 20, n - 20, n - 20), fill=255)
    im.paste(body, (0, 0), mask)
    ImageDraw.Draw(im).ellipse((21, 21, n - 21, n - 21), outline=(255, 255, 255, 60), width=3)
    hl = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    ImageDraw.Draw(hl).ellipse((70, 44, 170, 100), fill=(255, 255, 255, 80))
    im.alpha_composite(hl.filter(ImageFilter.GaussianBlur(8)))
    return im


def knob():
    """the seek knob of the OSD progress bar, 64 px"""
    n = 64
    im = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    g = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    ImageDraw.Draw(g).ellipse((6, 6, n - 6, n - 6), fill=GOLD + (170,))
    im.alpha_composite(g.filter(ImageFilter.GaussianBlur(5)))
    ImageDraw.Draw(im).ellipse((14, 14, n - 14, n - 14), fill=GOLD_HI + (255,), outline=(255, 255, 255, 255), width=3)
    return im


def watched():
    """the watched tick on an episode still, 96 px"""
    n = 96
    im = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    ImageDraw.Draw(im).ellipse((4, 4, n - 4, n - 4), fill=(60, 203, 143, 240))
    ImageDraw.Draw(im).line([(28, 50), (42, 64), (70, 34)], fill=(10, 11, 20, 255), width=9)
    return im


def bar():
    """the gold progress fill (rounded ends), 9-slice border 8"""
    return rrect((64, 16), 8, GOLD + (255,))


if __name__ == '__main__':
    main()
