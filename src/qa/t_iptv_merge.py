# -*- coding: utf-8 -*-
"""python src/qa/t_iptv_merge.py - Kodi live TV end to end: iptv.merge() with a fake Kodi, a temporary profile and
lists served from this PC (127.0.0.1). Every test value is made up. Plus the shared playlist cases of the web twin
(src/qa/web/mysources/m3u_cases.json) and My sources -> iptv.json."""
import gzip
import http.server
import importlib
import io
import json
import lzma
import os
import re
import sys
import tempfile
import threading
import time

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
bad = []


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        bad.append(what)


import tn_fakekodi  # noqa: E402
st = tn_fakekodi.install()
sys.path.insert(0, os.path.normpath(os.path.join(HERE, '..', 'plugin.video.nova')))
tmp = tempfile.mkdtemp(prefix='tn_iptv_')
xbmc = sys.modules['xbmc']
xbmc.executeJSONRPC = lambda q: '{}'
M3 = importlib.import_module('resources.lib.m3ulib')
CASES = json.load(open(os.path.join(HERE, 'web', 'mysources', 'm3u_cases.json'), encoding='utf-8'))
for c in CASES['lists']:
    head, got = M3.parse(c['text'], c.get('base', ''))
    rows = [[x['name'], x['url'].split('|')[0], x['group'], x['attrs'].get('tvg-id', '')] for x in got]
    check(rows == c['want'], 'list: %s %s' % (c['what'], '' if rows == c['want'] else rows))
    if 'guides' in c:
        check(M3.guides(head, c['base']) == c['guides'], 'guide addresses')
    for k, v in c.get('attrs', {}).items():
        check(got[0]['attrs'].get(k) == v, 'header %s reaches the channels' % k)
ENC = {'utf-16le-bom': lambda t: b'\xff\xfe' + t.encode('utf-16-le'), 'utf-16le': lambda t: t.encode('utf-16-le')}
for c in CASES['bytes']:
    raw = ENC[c['enc']](c['text']) if c['enc'] in ENC else c['text'].encode(c['enc'])
    check(M3.decode_text(M3.unpack(gzip.compress(raw))) == c['text'], 'bytes: %s, gzip' % c['what'])
check(M3.unpack(lzma.compress(b'<tv></tv>')) == b'<tv></tv>', 'xz')
check(M3.decode_text(('ערוץ ' * 30).encode('utf-8') + b'\xd7') .startswith('ערוץ '), 'a UTF-8 file with one broken byte stays UTF-8')

iptv = importlib.import_module('resources.lib.iptv')
common = importlib.import_module('resources.lib.common')
DB = {}
load = lambda f, d=None: json.loads(json.dumps(DB[f])) if f in DB else d
save = lambda f, v: DB.__setitem__(f, json.loads(json.dumps(v)))
iptv.load, iptv.save, common.load, common.save = load, save, load, save
iptv.MERGED_M3U, iptv.MERGED_EPG, iptv.KEPT = (os.path.join(tmp, x) for x in ('c.m3u', 'e.xml.gz', 'kept'))
iptv.FREE_GUIDE = os.path.join(tmp, 'g.json.gz')
with gzip.open(iptv.FREE_GUIDE, 'wt', encoding='utf-8') as f:
    json.dump({'ids': {}, 'parts': []}, f)
iptv.configure_pvr = lambda force=False: True
iptv.forget_epg_scans = lambda: None

MANY = '#EXTM3U\n' + ''.join('#EXTINF:-1 group-title="G%d",Ch %d\nhttp://s.test/%d\n' % (i % 50, i, i) for i in range(20000))
XML = ('<?xml version="1.0" encoding="windows-1251"?><tv><channel lang="x" id=\'zz1\'><display-name>Z</display-name></channel>'
       '<programme start="20260101110000 +0000" stop="20260101120000 +0000" channel=\'zz1\'><title>Новости дня</title></programme></tv>').encode('cp1251')
OWN = '#EXTM3U url-tvg="/g.xml" catchup="append" catchup-days="7"\n' \
      '#KODIPROP:inputstream=inputstream.adaptive\n#EXTVLCOPT:http-user-agent=UA1\n#EXTINF:-1 tvg-id="zz1" group-title="News",Zed, One\nhttp://s.test/z\n' \
      '#EXTINF:-1 tvg-chno="²",Sq\n#EXTHTTP:{"User-Agent":"U 2"}\nstreams/1.m3u8\n' \
      '#EXTINF:5400 tvg-type="movie",Film 2020\nhttp://s.test/movie/u/p/1.mkv\n#EXTINF:-1,Same A\nhttp://s.test/same\n#EXTINF:-1,Same B\nhttp://s.test/same\n'
state = {'own': 'ok'}
DOGS = ''.join('<channel id="Dog\'s %s"><display-name>D</display-name></channel><programme start="20260101110000 +0000" stop="20260101120000 +0000" channel="Dog\'s %s"><title>T%s</title></programme>' % (x, x, x) for x in 'AB')


class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        p = self.path.split('?')[0]
        if p == '/own.m3u' and state['own'] != 'ok':
            body, code = (b'<html>login</html>', 200) if state['own'] == 'html' else (b'', 404)
        elif p in ('/huge.m3u', '/slow.m3u'):                # 70 MB: one live channel, then films; or a line that crawls
            self.send_response(200)
            self.end_headers()
            try:
                self.wfile.write(b'#EXTM3U\n#EXTINF:-1,Live One\nhttp://s.test/live1\n')
                if p == '/huge.m3u':
                    film = b'#EXTINF:-1 tvg-name="' + b'F' * 900 + b'",Film\nhttp://s.test/movie/u/p/1.mkv\n'
                    for i in range(72):
                        self.wfile.write(film * (1048576 // len(film)))
                else:
                    for i in range(40 if state.get('slow') else 1):
                        self.wfile.write(b'#EXTINF:-1,S%d\nhttp://s.test/s%d\n#EXTINF:-1,Half\nhttp://s.te' % (i, i) if state.get('slow') else MANY.encode()[8:40000])
                        self.wfile.flush()
                        time.sleep(0.1 if state.get('slow') else 0)
            except OSError:
                pass
            return
        elif p == '/endless':
            self.send_response(200)
            self.end_headers()
            try:
                while True:
                    self.wfile.write((b'\x47' + b'\0' * 187) * 300)
                    time.sleep(0.01)
            except OSError:
                return
        else:
            body = {'/own.m3u': OWN.encode(), '/g.xml': XML, '/dogs.xml': ('<tv>' + DOGS + '</tv>').encode(), '/many.m3u.gz': gzip.compress(MANY.encode()), '/demo.m3u': b'#EXTINF:-1 group-title="Democracy Now",D\nhttp://s.test/d\n',
                    '/media.m3u8': b'#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6.0,\nseg1.ts\n#EXTINF:6.0,\nseg2.ts\n', '/html.m3u8': b'<html>x</html>'}.get(p)
            code = 200 if body else 404
        self.send_response(code)
        self.end_headers()
        self.wfile.write(body or b'')


srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), H)
srv.daemon_threads = True
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = 'http://127.0.0.1:%d' % srv.server_port
FREE_OFF = {n: False for n, _ in iptv.FREE}


def run(m3u, epg=()):
    DB['iptv.json'] = {'m3u': m3u, 'epg': list(epg), 'free': FREE_OFF}
    n, errors = iptv.merge(notify=False)
    return n, errors, open(iptv.MERGED_M3U, encoding='utf-8').read()


n0, errors, text = run([])
check(n0 > 50 and not errors and '#EXTINF' in text, 'the merge runs to its end and writes the list (%d channels)' % n0)
n, errors, text = run([{'name': 'iptv-org IL', 'url': BASE + '/own.m3u'}])
check(n == n0 + 5 and not errors, 'own channels are counted; a list called like a free one is still own (%d)' % (n - n0))
z = text[max(0, text.index('Zed, One') - 250):text.index('http://s.test/z')]
check('group-title="My list;News (My list)",Zed, One' in z and 'catchup="append"' in z, 'provider group kept, header catch-up kept')
check('#KODIPROP:inputstream=inputstream.adaptive\n#EXTVLCOPT:http-user-agent=UA1' in z, 'options written before #EXTINF stay with their channel')
check(BASE + '/streams/1.m3u8|User-Agent=U%202' in text, 'a relative entry is resolved, #EXTHTTP becomes a header')
check('group-title="My list - VOD",Film 2020' in text and 'Same A' in text and 'Same B' in text, 'films apart; two names of one address both stay')
epg = gzip.open(iptv.MERGED_EPG, 'rt', encoding='utf-8').read()
check('Новости дня' in epg and '<channel' in epg[:epg.index('Новости')], 'the guide named by the playlist is read (windows-1251, any attribute order)')
for how, said in (('404', 'HTTP 404'), ('html', 'no channels')):
    state['own'] = how
    n, errors, text = run([{'name': 'Own', 'url': BASE + '/own.m3u'}])
    check('Zed, One' in text and errors == ['Own: ' + said], '%s: the last good copy stays, the error is recorded %s' % (how, errors))
state['own'] = '404'
n, errors, text = run([{'name': 'Own', 'url': BASE + '/own.m3u?username=DUMMYU&password=DUMMYP'}], [BASE + '/no.xml?username=DUMMYU&password=DUMMYP'])
check(len(errors) == 2 and 'DUMMY' not in json.dumps(DB['iptv_status.json']), 'no user name / password in a stored error %s' % errors)
check(len(os.listdir(iptv.KEPT)) == 0, 'a removed list takes its kept copy with it')
t0 = time.time()
n, errors, text = run([{'name': 'TS', 'url': BASE + '/endless'}, {'name': 'HLS one', 'url': BASE + '/media.m3u8'}, {'name': 'Cam', 'url': 'rtsp://192.168.1.9/x'}, {'name': 'Demo', 'url': BASE + '/demo.m3u'},
                       {'name': 'Up', 'rows': [['A', 'https://ex.test/1', '', 'Kids', {'tvg-id': 'a1'}]]}, {'name': 'Up2', 'rows': [{'name': 'B', 'url': 'https://ex.test/2', 'group': ''}]}])
check(time.time() - t0 < 20 and n == n0 + 6 and not errors, 'an endless stream, an HLS stream, rtsp, "Democracy Now", uploaded rows of both shapes: %d channels, %s' % (n - n0, errors))
check(BASE + '/endless' in text and ',HLS one\n' in text and 'seg1.ts' not in text and 'tvg-id="a1"' in text, 'a single stream is one channel under its name')
n, errors, text = run([{'name': 'Many', 'url': BASE + '/many.m3u.gz'}])
check(n == n0 + 20000 and 'group-title="My list;G49"' in text, 'a gzip list of 20,000 channels with its groups')
check(iptv.check_m3u(BASE + '/many.m3u.gz')[1].startswith('20000 ') and iptv.check_m3u(BASE + '/demo.m3u')[0], 'check_m3u reads what the merge reads')
_, got = M3.parse(M3.decode_text(M3.whole_lines('#EXTINF:-1,א\nhttp://s.test/1\n#EXTINF:-1,ב\nhttp://s.te'.encode('utf-16')))) if hasattr(M3, 'whole_lines') else (0, [])
check([x['url'] for x in got] == ['http://s.test/1'], 'a cut UTF-16 list keeps its whole lines')
errs = []
got = iptv.read_source({'name': 'Huge', 'url': BASE + '/huge.m3u'}, errs)[0]
check(len(got) > 60000 and got[0]['name'] == 'Live One' and not errs, 'a 70 MB list is read whole (%d, %s)' % (len(got), errs))
real_open = iptv._open


def cut_open(limit, secs):
    iptv._open = lambda u, *a, **k: real_open(u, **dict(k, limit=limit, secs=secs))


cut_open(1 << 20, 60)
errs = []
got = iptv.read_source({'name': 'Big', 'url': BASE + '/huge.m3u?2'}, errs)[0]
check(len(got) > 900 and errs == ['Big: list cut'], 'past the size limit: the part that was read, "list cut" (%d, %s)' % (len(got), errs))
iptv._open = real_open
slow = {'name': 'Slow', 'url': BASE + '/slow.m3u'}
whole = len(iptv.read_source(slow, [])[0])
state['slow'] = True
cut_open(1 << 20, 0.5)
errs = []
got = iptv.read_source(slow, errs)[0]
check(len(got) == whole > 300 and errs == ['Slow: list cut'], 'a fuller last copy wins over a cut list and is not overwritten (%d, %s)' % (len(got), errs))
errs = []
got = iptv.read_source(dict(slow, url=slow['url'] + '?new'), errs)[0]
check(got and got[0]['name'] == 'Live One' and all(x['url'] != 'http://s.te' for x in got) and errs == ['Slow: list cut'], 'too slow: the complete lines, no half address (%d, %s)' % (len(got), errs))
iptv._open = real_open
lim, M3.LIMIT = M3.LIMIT, 100000
unp = M3.unpack
M3.unpack = lambda raw, limit=100000: unp(raw, limit)
errs = []
got = iptv.read_source({'name': 'Gz', 'url': BASE + '/many.m3u.gz?3'}, errs)[0]
check(1000 < len(got) < 20000 and errs == ['Gz: list cut'], 'a gzip list past the limit says so (%d, %s)' % (len(got), errs))
M3.LIMIT, M3.unpack = lim, unp
n, errors, text = run([], [BASE + '/dogs.xml'])
epg = gzip.open(iptv.MERGED_EPG, 'rt', encoding='utf-8').read()
check(len(re.findall(r'<channel id=.Dog', epg)) == 2 and '>TB<' in epg and not errors, 'two guide ids with an apostrophe stay two channels')
seen, fill = [], iptv.fill_unserved
iptv.fill_unserved = lambda served, m3u=None: seen.append(set(served)) or []
iptv.merge_epg([BASE + '/dogs.xml'], [])
iptv.fill_unserved = fill
check({"Dog's A", "Dog's B"} <= seen[0], 'and both count as served %s' % seen)
backup = importlib.import_module('resources.lib.backup')
backup.USERDATA = os.path.join(tmp, 'ud')
for rel in ('iptv_kept/a.gz', 'iptv_guides.json', 'iptv.json'):
    p = os.path.join(backup.USERDATA, 'addon_data', 'plugin.video.nova', rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    open(p, 'w').close()
check([os.path.basename(a) for a, _ in backup._members()] == ['iptv.json'], 'a backup leaves the kept list copies out')
check(not iptv.probe(BASE + '/html.m3u8') and iptv.probe(BASE + '/media.m3u8'), 'probe: a web page is not a live .m3u8')
check(iptv.check_m3u('http://portal.test/c/')[0] is False and iptv.as_address('192.168.1.5:8080/l.m3u') == 'http://192.168.1.5:8080/l.m3u', 'MAC portal said plainly; ip:port is http')

# ------------------------------------------------------------------ My sources -> live TV
MS = importlib.import_module('resources.lib.mysources')
for u, hint in CASES['hints']:
    check(bool(MS.detect_input(u).get('hint')) == hint, 'hint %s' % u)
for u, typ, url in CASES['bare']:
    d = MS.detect_input(u)
    check(d.get('type') == typ and (d.get('url') or '') == url, 'typed %r' % u)
DB.clear()
DB['mysources_local.json'] = {'migrated': 1}


def add(eid, **det):
    e = MS.make_entry(det, name=det.get('name') or eid, eid=eid)
    tok = MS.token_of(det)
    if tok:
        MS._put_token(eid, tok)
    MS.save_list(MS.upsert(MS.load_list(), e))
    return e, MS._facade(e, True, tok)


x = 'http://ex.test:8080'
check(iptv.xtream_urls(x, 'u 1', 'p&1')[0] == CASES['xtream'], 'the stored Xtream address (the web twin checks the same one)')
for u in ('u1', 'u2'):
    add(u, **MS.detect_input(x + '/get.php?username=%s&password=p' % u))
I = DB['iptv.json']
check([re.search('username=(u.)', r['url']).group(1) for r in I['m3u']] == ['u1', 'u2'] and len(I['epg']) == 2 and 'xmltv.php' in I['epg'][0], 'two accounts on one server, each with its guide')
check(float(st.PROPS.get('NovaTV.iptv_due') or 0) > 0, 'the service is told to refresh the channel list')
MS._facade([e for e in MS.load_list() if e['id'] == 'u1'][0], False, MS._tokens()['u1'])
I = DB['iptv.json']
check(len(I['m3u']) == 1 and 'u2' in I['m3u'][0]['url'] and len(I['epg']) == 1 and 'u2' in I['epg'][0], 'off takes out only its own account and guide')
e, _ = add('tok', **MS.detect_input('https://us:pw@ex.test/list.m3u?token=DUMMY&x=1'))
check(e['url'] == 'https://ex.test/list.m3u?x=1' and DB['iptv.json']['m3u'][-1]['url'] == 'https://us:pw@ex.test/list.m3u?token=DUMMY&x=1' and 'DUMMY' not in json.dumps(DB['mysources.json']),
      'a list with an access key: live TV gets the whole address, the synced row does not')
d = MS.detect_input('#EXTM3U\n#EXTINF:-1 tvg-id="i",A\nhttps://ex.test/1.m3u8')
d['rows'] = MS.parse_items('m3u', d['text'])
add('paste', name='Pasted', **d)
check([r['name'] for r in iptv.row_channels(DB['iptv.json']['m3u'][-1].get('rows'))] == ['A'], 'pasted rows reach live TV')
MS.save_list(MS.upsert(MS.load_list(), MS.make_entry({'type': 'xtream', 'url': 'http://far.test'}, eid='far')))
MS.reconcile()
check('far' not in DB['mysources_applied.json'], 'an account whose login is elsewhere is not marked as done')
MS._put_token('far', {'user': 'f', 'pass': 'p'})
MS.reconcile()
check('far' in DB['mysources_applied.json'] and 'far.test' in json.dumps(DB['iptv.json']), 'with the login entered it joins live TV')
pages = {'https://h.test/live': '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv.m3u8', 'https://h.test/v.m3u8': '#EXTM3U\n#EXT-X-TARGETDURATION:6\n', 'https://h.test/ch.m3u8': '#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXT-X-ENDLIST',
         'https://h.test/epg/list.php': '#EXTM3U\n#EXTINF:-1,A\nhttps://s.test/1'}
got = [MS.sniff(MS.detect_input(u), lambda v: pages[v]).get('type') for u in ('https://h.test/live', 'https://h.test/ch.m3u8', 'https://h.test/epg/list.php', 'https://h.test/no/epg')]
check(got == ['m3u', 'direct', 'm3u', 'xmltv'], 'the content decides, the guess stays when nothing answers %s' % got)
check(MS.count_m3u(MANY) == 20000 and len(MS.parse_m3u(MANY)) == 3000 and MS.parse_m3u('﻿#EXTM3U\n#EXTINF:-1 radio="true",R\nhttps://s.test/1')[0]['kind'] == 'radio', 'counts are whole, BOM, radio="true"')
check(MS._fetch_text(BASE + '/endless') == '' and MS._fetch_text(BASE + '/many.m3u.gz').startswith('#EXTM3U'), 'My sources reads gzip and never an endless stream')
srv.shutdown()
print('FAILED: %d' % len(bad) if bad else 'all passed')
sys.exit(1 if bad else 0)
