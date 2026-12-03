# -*- coding: utf-8 -*-
"""V7.1 (4ז): the Kodi AI search twin (nova aisearch.py + imgconv.py), with mocked Kodi / Gemini / TMDb - no network.
Python 3.8 syntax, parity with web/aisearch.js (links, norm, score, prompts - through node when it is installed),
model lists = web/data/ai_models.json, BMP / GIF -> PNG pixels, embedded JPEG, hallucinations filtered, mode routing."""
import ast, base64, importlib, io, json, os, re, shutil, struct, subprocess, sys, tempfile, types
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
NOVA = os.path.join(ROOT, 'src', 'plugin.video.nova')
LIB = os.path.join(NOVA, 'resources', 'lib')
WEB = os.path.join(ROOT, 'web')
TMP = tempfile.mkdtemp(prefix='tn_ais_')
for name in ('xbmc', 'xbmcaddon', 'xbmcgui', 'xbmcplugin', 'xbmcvfs'):
    sys.modules[name] = types.ModuleType(name)
sys.modules['xbmc'].log = lambda *a, **k: None
sys.modules['xbmcaddon'].Addon = lambda *a: types.SimpleNamespace(getAddonInfo=lambda k: {'profile': TMP, 'path': NOVA}.get(k, ''),
                                                                  getSetting=lambda k: '', setSetting=lambda k, v: None)
sys.modules['xbmcvfs'].translatePath = lambda p: p
sys.path.insert(0, NOVA)
ais = importlib.import_module('resources.lib.aisearch')
imgconv = importlib.import_module('resources.lib.imgconv')
bad = []


def check(c, what):
    print(('ok   ' if c else 'FAIL ') + what)
    if not c:
        bad.append(what)


# ---- Python 3.8 syntax
for f in ('aisearch.py', 'imgconv.py'):
    src = open(os.path.join(LIB, f), encoding='utf-8').read()
    try:
        ast.parse(src, feature_version=(3, 8))
        check(True, 'py3.8 syntax ' + f)
    except SyntaxError as e:
        check(False, 'py3.8 syntax %s: %s' % (f, e))

# ---- prompts byte-identical to the JS, models = ai_models.json
js = open(os.path.join(WEB, 'aisearch.js'), encoding='utf-8').read()
m = re.search(r'// PROMPTS-BEGIN[^\n]*\n\s*const PROMPTS = (.*?);\n\s*// PROMPTS-END', js, re.S)
check(m and json.loads(m.group(1)) == ais.PROMPTS, 'prompts identical to web/aisearch.js')
check('Never identify or name a real person from their face' in ais.PROMPTS['image'], 'image prompt forbids face identification')
mj = json.load(open(os.path.join(WEB, 'data', 'ai_models.json'), encoding='utf-8'))
check(ais.MODELS['gemini_live'] == mj['gemini']['live'] and ais.MODELS['gemini_quality'] == mj['gemini']['quality'], 'Gemini lists = ai_models.json')
check(ais.MODELS['claude_fast'] == mj['claude']['fast'] and ais.MODELS['claude_whole'] == mj['claude']['whole'], 'Claude models = ai_models.json')
check(ais.BROWSE_MASK.count('|') >= 16 and '.heic' in ais.BROWSE_MASK and '.cr2' in ais.BROWSE_MASK, 'browse mask covers HEIC / RAW')
check(all(len(v) == 3 and all(x.strip() for x in v) and len(set(x.count('%s') for x in v)) == 1 for v in ais.S.values()), 'all %d strings in he / en / ru' % len(ais.S))

# ---- parity with the JS (node)
URLS = ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ?si=abc', 'https://www.youtube.com/shorts/abcdefghijk',
        'youtube.com/watch?v=dQw4w9WgXcQ', 'https://music.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.tiktok.com/@a.b/video/7234567890123456789',
        'https://vm.tiktok.com/ZMabcdEF/', 'https://m.tiktok.com/v/7234567890123456789.html', 'https://www.instagram.com/reel/Cabc_123-x/',
        'https://instagram.com/reels/Cabc123/', 'https://fb.watch/abcDEF12/', 'https://www.facebook.com/watch/?v=123',
        'https://www.facebook.com/page/videos/987654321/', 'https://www.facebook.com/share/v/1AbCd/', 'https://x.com/a/status/179',
        'https://twitter.com/a_b/status/123456?s=20', 'https://vimeo.com/76979871', 'https://player.vimeo.com/video/76979871',
        'https://dai.ly/x8abcd', 'https://www.dailymotion.com/video/x8abcd', 'https://cdn.example.com/a/clip.mp4',
        '', 'hello', 'https://www.youtube.com/', 'https://example.com/page', 'https://www.instagram.com/someone/']
TEXTS = ['  Shalom-עוֹלָם ׳Test׳ ', 'Галь Гадот', 'Café Ελληνικά', 'The Martian 2', 'Blade Runner 2049']
CANDS = [[{'title': 'The Martian', 'original_title': '', 'year': 2016, 'conf': 0.7}, {'title': 'The Martian', 'release_date': '2015-09-30', 'vote_count': 21000}],
         [{'title': 'Martian', 'year': None, 'conf': 0.3}, {'title': 'The Martian', 'original_title': 'The Martian', 'release_date': '2015', 'vote_count': 5}],
         [{'title': 'נרניה', 'original_title': 'The Chronicles of Narnia', 'year': 2005, 'conf': 1}, {'title': 'נרניה: האריה', 'original_title': 'The Chronicles of Narnia: The Lion', 'release_date': '2005-12-07', 'vote_count': 11000}]]
node = shutil.which('node')
if node:
    script = ("const F=require(process.argv[1]);const d=JSON.parse(require('fs').readFileSync(0,'utf8'));"
              "process.stdout.write(JSON.stringify({links:d.urls.map(F.parseClipLink),norm:d.texts.map(F.norm),"
              "score:d.cands.map(([c,h])=>[F.score(c,h,{single:true}),F.score(c,h,{agree:true})]),"
              "pick:d.cands.map(([c,h])=>!!F.pickHit(c,[h]))}))")
    try:
        out = subprocess.run([node, '-e', script, os.path.join(WEB, 'aisearch.js')], input=json.dumps({'urls': URLS, 'texts': TEXTS, 'cands': CANDS}),
                             capture_output=True, text=True, encoding='utf-8', timeout=60)
        r = json.loads(out.stdout)
        check(r['links'] == [ais.parse_clip_link(u) for u in URLS], 'parse_clip_link = JS on %d links' % len(URLS))
        for u, a in zip(URLS, r['links']):
            if a != ais.parse_clip_link(u):
                print('   differs:', u, a, ais.parse_clip_link(u))
        check(r['norm'] == [ais.norm(t) for t in TEXTS], 'norm = JS (niqqud, geresh, Cyrillic, Greek)')
        sc = [[ais.score(c, h, single=True), ais.score(c, h, agree=True)] for c, h in CANDS]
        check(all(abs(a - b) < 1e-9 for x, y in zip(r['score'], sc) for a, b in zip(x, y)), 'score = JS')
        check(r['pick'] == [bool(ais.pick_hit(c, [h])) for c, h in CANDS], 'pick_hit = JS')
    except Exception as e:
        check(False, 'node parity run: %s' % e)
else:
    print('skip parity: node not installed')

# ---- verify: hallucinations dropped, year +-1, Hebrew title
DB = {'the martian': {'id': 286217, 'title': 'The Martian', 'original_title': 'The Martian', 'release_date': '2015-09-30', 'vote_count': 21000}}
tm_calls = []


def tmdb(path, **p):
    tm_calls.append((path, p))
    q = ais.norm(p.get('query', ''))
    if path == '/search/movie':
        return {'results': [v for k, v in DB.items() if q.startswith('the martian') or q == 'martian']}
    if path == '/search/person':
        return {'results': [{'id': 90633, 'name': 'Gal Gadot'}] if 'gadot' in q or 'גדות' in q else []}
    if path == '/person/90633/combined_credits':
        return {'cast': [{'id': 1, 'media_type': 'movie', 'title': 'Small', 'popularity': 1, 'vote_count': 5},
                         {'id': 297762, 'media_type': 'movie', 'title': 'Wonder Woman', 'popularity': 50, 'vote_count': 18000},
                         {'id': 297762, 'media_type': 'movie', 'title': 'Wonder Woman', 'popularity': 50, 'vote_count': 18000}]}
    if path == '/genre/movie/list':
        return {'genres': [{'id': 35, 'name': 'Comedy'}, {'id': 10751, 'name': 'Family'}]}
    if path.startswith('/discover/'):
        return {'results': [{'id': 9, 'title': 'Paddington', 'release_date': '2014'}], 'params': p}
    return {'results': []}


cands = ais.clean_cands([{'title': 'The Martian 2', 'year': 2019, 'conf': 0.9}, {'title': 'The Martian', 'year': 2016, 'conf': 0.8},
                         {'title': 'Invented Film', 'year': 2000, 'conf': 1}, {'title': ''}], 'gemini')
rows = ais.verify(cands, tmdb)
check([r['id'] for r in rows] == [286217], 'verify: "The Martian 2" and an invented title dropped, year +-1 kept')
check(ais.validate('```json\n{"candidates":[{"title":"x"}]}\n```') and not ais.validate('{"candidates":[{"title":""}]}') and not ais.validate('junk'),
      'validate: shape only, fences stripped')

# ---- ask(): Gemini first, Claude for text when Gemini fails; any failure -> []


class FakeGem(object):
    seen = []
    reply = ''

    def __init__(self, key, model, timeout=40):
        self.model = model

    def _post(self, body):
        FakeGem.seen.append((self.model, body))
        if FakeGem.reply == 'raise':
            raise RuntimeError('HTTP 429')
        return FakeGem.reply


class FakeClaude(object):
    seen = []

    def __init__(self, key):
        pass

    def call(self, system, user, max_tokens=2048, model=None):
        FakeClaude.seen.append((model, user))
        return json.dumps({'candidates': [{'title': 'The Martian', 'year': 2015, 'type': 'movie', 'conf': 0.9}]}), 'end_turn'


FakeGem.reply = json.dumps({'candidates': [{'title': 'The Martian', 'year': 2015, 'type': 'movie', 'conf': 0.9, 'evidence': 'Mars'}]})
c, prov = ais.ask('desc', 'stranded on mars', keys={'gemini': ['FAKE_G']}, gemini_cls=FakeGem)
body = FakeGem.seen[-1][1]
check(prov == 'gemini' and c[0]['title'] == 'The Martian' and body['systemInstruction']['parts'][0]['text'] == ais.PROMPTS['rules'], 'ask: Gemini answer, rules as system')
check(body['contents'][0]['parts'][-1]['text'].startswith(ais.PROMPTS['desc']), 'ask: the mode prompt + input')
FakeGem.reply = 'raise'
c, prov = ais.ask('desc', 'x', keys={'gemini': ['FAKE_G'], 'claude': ['FAKE_C']}, gemini_cls=FakeGem, claude_cls=FakeClaude)
check(prov == 'claude' and FakeClaude.seen[-1][0] == ais.MODELS['claude_fast'], 'ask: Gemini 429 x3 -> Claude Haiku')
FakeClaude.seen[:] = []
c, prov = ais.ask('image', 'x', parts=[{'inline_data': {}}], keys={'gemini': ['FAKE_G'], 'claude': ['FAKE_C']}, gemini_cls=FakeGem, claude_cls=FakeClaude)
check(c == [] and not FakeClaude.seen, 'ask: pictures never go to Claude here; failure -> []')
FakeGem.reply = 'not json'
check(ais.ask('desc', 'x', keys={'gemini': ['FAKE_G']}, gemini_cls=FakeGem) == ([], ''), 'ask: invalid JSON -> []')

# ---- find(): modes with mocked keys / TMDb
aigem = importlib.import_module('resources.lib.aigem')
aigem.Gemini = FakeGem
FakeGem.reply = json.dumps({'candidates': [{'title': 'The Martian 2', 'year': 2019, 'conf': 1}, {'title': 'The Martian', 'year': 2015, 'conf': 0.9}]})
rows, _ = ais.find('desc', 'stranded on mars grows potatoes', keys={'gemini': ['FAKE_G']}, tmdb_fn=tmdb)
check([r['id'] for r in rows] == [286217], 'find desc: only the real title')
rows, extra = ais.find('actor', 'גל גדות', keys={}, tmdb_fn=tmdb)
check([r['id'] for r in rows] == [297762, 1] and extra['person'] == 'Gal Gadot', 'find actor: credits deduplicated and ranked')
try:
    ais.find('desc', 'x', keys={}, tmdb_fn=tmdb)
    check(False, 'find desc without keys -> need_key')
except ValueError as e:
    check(str(e) == 'need_key', 'find desc without keys -> need_key')
try:
    ais.find('clip', 'not a link', keys={'gemini': ['FAKE_G']}, tmdb_fn=tmdb)
    check(False, 'bad link')
except ValueError as e:
    check(str(e) == 'link_bad', 'find clip: bad link -> link_bad')
ais._oembed = lambda link: ''
FakeGem.seen[:] = []
FakeGem.reply = json.dumps({'candidates': [{'title': 'The Martian', 'year': 2015, 'conf': 0.9}]})
rows, _ = ais.find('clip', 'https://youtube.com/shorts/abcdefghijk', keys={'gemini': ['FAKE_G']}, tmdb_fn=tmdb)
fd = FakeGem.seen[-1][1]['contents'][0]['parts'][0]
check(fd == {'file_data': {'file_uri': 'https://www.youtube.com/watch?v=abcdefghijk', 'mime_type': 'video/*'}} and rows[0]['id'] == 286217, 'find clip: YouTube Short -> Gemini file_data')
try:
    ais.find('clip', 'https://www.instagram.com/reel/Cabc/', keys={'gemini': ['FAKE_G']}, tmdb_fn=tmdb)
    check(False, 'instagram')
except ValueError as e:
    check(str(e) == 'link_private', 'find clip: Instagram without a caption -> link_private (no private API)')
rows, _ = ais.find('mood', 'comedy for the family', keys={}, tmdb_fn=tmdb)
dp = [p for path, p in tm_calls if path == '/discover/movie'][-1]
check(rows[0]['id'] == 9 and dp.get('with_genres') == '35,10751', 'find mood without AI: genre names -> discover')
t, p = ais.clamp_mood({'type': 'tv', 'with_genres': ['Comedy', 'Nope'], 'runtime_lte': 'x', 'year_gte': 1990, 'original_language': 'he'}, [{'id': 35, 'name': 'Comedy'}])
check(t == 'tv' and p == {'sort_by': 'popularity.desc', 'vote_count.gte': 50, 'with_genres': '35', 'first_air_date.gte': '1990-01-01', 'with_original_language': 'he'}, 'clamp_mood')
check(ais.caption_of({'title': 'mars potatoes #fyp #movie'}) == 'mars potatoes', 'caption: hashtags stripped')

# ---- imgconv: BMP / GIF -> PNG pixels, embedded JPEG, sniff
PX = [[(255, 0, 0), (0, 255, 0)], [(0, 0, 255), (255, 255, 255)]]


def bmp(bpp, rows_bottom_up, top_down=False, comp=0, pal=None, data=None):
    w, h = 2, 2
    if data is None:
        stride = (w * (bpp // 8) + 3) & ~3
        data = b''
        for r in rows_bottom_up:
            line = b''.join(bytes((p[2], p[1], p[0])) + (b'\xff' if bpp == 32 else b'') for p in r) if bpp >= 24 else bytes(r)
            data += line + b'\x00' * (stride - len(line))
    paldata = b''.join(bytes((c[2], c[1], c[0], 0)) for c in (pal or []))
    off = 54 + len(paldata)
    hdr = struct.pack('<IiiHHIIiiII', 40, w, -h if top_down else h, 1, bpp, comp, len(data), 2835, 2835, len(pal or []), 0)
    return b'BM' + struct.pack('<IHHI', off + len(data), 0, 0, off) + hdr + paldata + data


want = [bytes(v for p in r for v in p) for r in PX]
for bpp in (24, 32):
    w, h, rows = imgconv.png_pixels(imgconv.bmp_to_png(bmp(bpp, [PX[1], PX[0]])))
    check((w, h, rows) == (2, 2, want), 'BMP %d-bit bottom-up -> PNG pixels' % bpp)
w, h, rows = imgconv.png_pixels(imgconv.bmp_to_png(bmp(24, [PX[0], PX[1]], top_down=True)))
check(rows == want, 'BMP top-down')
pal = [(255, 0, 0), (0, 255, 0), (0, 0, 255), (255, 255, 255)]
w, h, rows = imgconv.png_pixels(imgconv.bmp_to_png(bmp(8, [[2, 3], [0, 1]], pal=pal)))
check(rows == want, 'BMP 8-bit palette')
rle = bytes([1, 2, 1, 3, 0, 0, 0, 3, 0, 1, 0, 0, 0, 0, 0, 1])    # bottom row: 2,3 ; top row: an absolute run 0,1,(cut) ; end
w, h, rows = imgconv.png_pixels(imgconv.bmp_to_png(bmp(8, None, comp=1, pal=pal, data=rle)))
check(rows == want, 'BMP RLE8')


def gif_lzw(indices, min_size=2):
    clear, end = 1 << min_size, (1 << min_size) + 1
    size, nxt = min_size + 1, end + 1
    table = {(i,): i for i in range(clear)}
    out, acc, nb = bytearray(), 0, 0

    def put(code):
        nonlocal acc, nb
        acc |= code << nb
        nb += size
        while nb >= 8:
            out.append(acc & 255)
            acc >>= 8
            nb -= 8
    put(clear)
    w = ()
    for k in indices:
        wk = w + (k,)
        if wk in table:
            w = wk
            continue
        put(table[w])
        table[wk] = nxt
        nxt += 1
        if nxt - 1 == (1 << size) and size < 12:
            size += 1
        w = (k,)
    put(table[w])
    put(end)
    if nb:
        out.append(acc & 255)
    return bytes(out)


def gif(indices, w=2, h=2, interlace=False, trans=None):
    gct = bytes([255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255])
    g = b'GIF89a' + struct.pack('<HHBBB', w, h, 0x81, 0, 0) + gct
    if trans is not None:
        g += bytes([0x21, 0xF9, 4, 1, 0, 0, trans, 0])
    data = gif_lzw(indices)
    g += b'\x2c' + struct.pack('<HHHHB', 0, 0, w, h, 0x40 if interlace else 0) + bytes([2])
    for i in range(0, len(data), 255):
        g += bytes([len(data[i:i + 255])]) + data[i:i + 255]
    return g + b'\x00\x3b'


w, h, rows = imgconv.png_pixels(imgconv.gif_to_png(gif([0, 1, 2, 3])))
check((w, h, rows) == (2, 2, want), 'GIF first frame -> PNG pixels')
w, h, rows = imgconv.png_pixels(imgconv.gif_to_png(gif([0, 0, 0, 0], trans=0)))
check(rows == [b'\xff' * 6, b'\xff' * 6], 'GIF transparency on white')
big = [(i * 7 + i // 5) % 4 for i in range(40 * 30)]
w, h, rows = imgconv.png_pixels(imgconv.gif_to_png(gif(big, 40, 30)))
flat = [tuple(r[i:i + 3]) for r in rows for i in range(0, len(r), 3)]
gpal = [(255, 0, 0), (0, 255, 0), (0, 0, 255), (255, 255, 255)]
check(flat == [gpal[i] for i in big], 'GIF LZW with code-width growth (40x30)')
il = [0, 0, 1, 1, 2, 2, 3, 3]           # 2x4 interlaced: stored rows 0,2,1,3 -> pass order 0,(4..),2,1,3
w, h, rows = imgconv.png_pixels(imgconv.gif_to_png(gif(il, 2, 4, interlace=True)))
check([r[:3] for r in rows] == [bytes(gpal[0]), bytes(gpal[2]), bytes(gpal[1]), bytes(gpal[3])], 'GIF interlaced rows')
jpg = b'\xff\xd8\xff\xe0\x00\x04\x00\x00\xff\xda\x00\x04\x00\x00' + b'\x11' * 600 + b'\xff\xd9'
raw = b'II*\x00\x10\x00\x00\x00CR\x02\x00' + b'\x00' * 50 + jpg[:6] + b'junk' + jpg + b'\x00' * 10
check(imgconv.sniff(raw) == 'raw' and imgconv.extract_jpeg(raw, 100) == jpg, 'RAW: the embedded JPEG')
check(imgconv.for_gemini(raw[:0] + b'\xff\xd8\xff\xe0' + b'x' * 10)[0] == 'image/jpeg', 'for_gemini: JPEG raw')
check(imgconv.for_gemini(bmp(24, [PX[1], PX[0]]))[0] == 'image/png', 'for_gemini: BMP -> PNG')
check(imgconv.sniff(b'\x00\x00\x00\x18ftypheic\x00\x00\x00\x00mif1heic') == 'heic' and imgconv.for_gemini(b'\x00\x00\x00\x18ftypheic\x00\x00\x00\x00mif1heic')[0] == 'image/heic', 'HEIC raw to Gemini')
try:
    imgconv.for_gemini(b'%PDF-1.7 x')
    check(False, 'pdf')
except ValueError as e:
    check(str(e) == 'fmt:pdf', 'for_gemini: PDF -> fmt:pdf')

# ---- Kodi routing: the type picker, image browse mask, run() with an empty result never crashes
sel = []
dlg = types.SimpleNamespace(select=lambda h, items, preselect=0: (sel.append((h, items, preselect)) or 3), browse=lambda *a: (sel.append(a) or ''),
                            input=lambda *a, **k: '', notification=lambda *a, **k: sel.append(('note',) + a))
sys.modules['xbmcgui'].Dialog = lambda: dlg
sys.modules['xbmcgui'].NOTIFICATION_INFO = 'info'
ended = []
sys.modules['xbmcplugin'].endOfDirectory = lambda h, **k: ended.append(k)
sys.modules['xbmcplugin'].setPluginCategory = lambda *a: None
sys.modules['xbmcplugin'].setContent = lambda *a: None
check(ais.pick_mode() == 'image' and sel[0][2] == 0 and len(sel[0][1]) == len(ais.MODES), 'pick_mode: a select of every type, text preselected')
ais.route(1, {}, None)
check(any(isinstance(x, tuple) and len(x) == 4 and x[3] == ais.BROWSE_MASK for x in sel), 'route: image -> browse with the mask')
check(ended and ended[-1].get('succeeded') is False, 'route: cancelled browse -> empty directory, no crash')
drawn = []
ais.find = lambda mode, q='', path='': ([{'media': 'movie', 'id': 1, 'hit': {'id': 1, 'title': 'A'}}], {})
ais.run(1, 'desc', 'abc', lambda m, it: drawn.append((m, it['id'])))
check(drawn == [('movie', 1)] and ended[-1].get('cacheToDisc') is False, 'run: rows drawn with media_item')


def boom(*a, **k):
    raise KeyError('x')


ais.find = boom
ais.run(1, 'desc', 'abc', None)
check(ended[-1].get('succeeded') is False and any(x[0] == 'note' for x in sel if isinstance(x, tuple)), 'run: an exception -> a message, never a crash')
shutil.rmtree(TMP, ignore_errors=True)
print('FAILED: %d' % len(bad) if bad else 'all passed')
sys.exit(1 if bad else 0)
