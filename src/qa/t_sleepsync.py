# -*- coding: utf-8 -*-
"""9.5: the "fell asleep here" marks sync, Kodi side - syncdoc.sleep_* (the twin of web/syncdoc.js), sleepsync.py
(this box's sleep.json <-> the document) and the real loop (autosync.cycle) with stand-in devices and one stand-in
cloud document. No Kodi, no network.

    python src/qa/t_sleepsync.py              the tests ("SLEEPSYNC OK")
    python src/qa/t_sleepsync.py --vectors    stdin: JSON {"cases": [...]} -> one canonical line per case
                                              (src/qa/web/t_sleepsync.js compares them byte for byte with syncdoc.js)
    python src/qa/t_sleepsync.py --round      stdin: JSON {"doc", "store", "meta", "now", "on"} -> one autosync.cycle
                                              of a Kodi box on that account document -> {"doc", "store", "meta", "out"}
"""
import copy, importlib, io, json, os, shutil, sys, tempfile, types

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.join(HERE, '..', 'plugin.video.nova')
TMP = tempfile.mkdtemp(prefix='tn_sleepsync_')
for name in ('xbmc', 'xbmcaddon', 'xbmcgui', 'xbmcplugin', 'xbmcvfs'):
    sys.modules[name] = types.ModuleType(name)
x = sys.modules['xbmc']
x.LOGINFO, x.LOGWARNING, x.LOGERROR, x.LOGDEBUG, x.ISO_639_1 = 1, 2, 3, 0, 0
x.log = lambda *a, **k: None
x.getLanguage = lambda *a, **k: 'en'
x.getInfoLabel = lambda *a: ''
x.getCondVisibility = lambda *a: False
x.Monitor = type('Monitor', (), {'abortRequested': lambda s: False, 'waitForAbort': lambda s, t=0: False})
sys.modules['xbmcaddon'].Addon = lambda *a: types.SimpleNamespace(
    getAddonInfo=lambda k: {'profile': os.path.join(TMP, 'kodi'), 'path': NOVA}.get(k, ''), getSetting=lambda k: '', setSetting=lambda k, v: None)
sys.modules['xbmcvfs'].translatePath = lambda p: p
sys.path.insert(0, NOVA)
users = importlib.import_module('resources.lib.users')
autosync = importlib.import_module('resources.lib.autosync')
SD = importlib.import_module('resources.lib.syncdoc')
SS = importlib.import_module('resources.lib.sleepsync')
bad, count = [], [0]


def check(cond, what):
    count[0] += 1
    if not cond:
        bad.append(what)


class Cloud(object):
    def __init__(self, doc=None):
        self.doc, self.n, self.puts = doc, 1 if doc is not None else 0, 0


class Box(object):
    """the host autosync.cycle talks to, with a sleep.json of its own (store) and the two switches (on)"""

    def __init__(self, name, cloud, on=True):
        self.root = os.path.join(TMP, name)
        os.makedirs(self.root)
        self.cloud, self.on, self.meta, self.store, self.puts = cloud, on, {}, {}, 0
        self.sett = {'plugin.video.nova': {'tmdb_key': ''}}

    def load_meta(self):
        return copy.deepcopy(self.meta)

    def save_meta(self, m):
        self.meta = json.loads(json.dumps(m))

    def users(self):
        return users.store_users(self.root)

    def set_users(self, lst):
        return users.store_set_users(self.root, lst)

    def user_data(self, uid):
        return users.store_data(self.root, uid)

    def put_user_data(self, uid, data):
        return users.store_put(self.root, uid, data)

    def settings(self, aid):
        return dict(self.sett[aid]) if aid in self.sett else None

    def set_setting(self, aid, k, v):
        self.sett[aid][k] = v
        return True

    def file(self, name):
        return None

    def put_file(self, name, obj):
        pass

    def cloud_mark(self):
        return '' if self.cloud.doc is None else 'v%d' % self.cloud.n

    def cloud_get(self):
        return json.loads(json.dumps(self.cloud.doc))

    def cloud_put(self, doc):
        self.cloud.doc, self.cloud.n = json.loads(json.dumps(doc)), self.cloud.n + 1
        self.cloud.puts += 1
        return 'v%d' % self.cloud.n

    def sleep_state(self):
        return SS.state(json.loads(json.dumps(self.store)), self.on)

    def sleep_put(self, sync):
        self.puts += 1
        self.store = json.loads(json.dumps(SS.apply(self.store, sync, 5)))


class OldBox(Box):
    """a device of before 9.5: its loop never asks for the marks"""
    sleep_state = property()


def row(rid, key, clock, pos=600, stop=900, label='Show S01E02 Pilot', kind='paused', mark=True, onset_key=None):
    return {'id': rid, 'v': 1, 'ts': clock, 'deleted': False, 'night': '2026-12-06', 'platform': 'kodi',
            'content': {'key': key, 'label': label, 'title': 'Pilot', 'play': 'plugin://x', 'duration': 2700.4, 'live': False},
            'onset_est': {'clock': clock - 300, 'key': onset_key, 'pos': 612.7}, 'detected_at': {'clock': clock - 60, 'pos': stop - 60},
            'action': {'type': kind, 'clock': clock, 'pos': stop}, 'conf': 0.83, 'tier': 'B', 'delay_s': 900,
            'feedback': '', 'mark': mark, 'resume': {'rule': 'onset', 'default_pos': pos}, 'slept_min': 4.8}


def vectors():
    data = json.loads(sys.stdin.buffer.read().decode('utf-8'))
    for c in data['cases']:
        live = SD.sleep_live(c.get('own'), c.get('sync'))
        dele = c['sync'].get('del') if isinstance(c.get('sync'), dict) else None
        res = {'merge': SD.merge({'keyed': {'sleep': c.get('a')}, 'devices': {'d': {'sv': 3, 'at': 1}}},
                                 {'keyed': {'sleep': c.get('b')}}).get('keyed'),
               'swap': SD.merge_keyed({'sleep': c.get('b')}, {'sleep': c.get('a')}),
               'view': SD.sleep_view(c.get('a')), 'live': live, 'last': SD.sleep_last(live),
               'ops': SD.sleep_ops(c.get('last'), live, c.get('now', 0), c.get('a'), dele),
               'left': SD.sleep_del_left(dele, SD.sleep_view(c.get('a')), c.get('own')),
               'foreign': SD.sleep_foreign(c.get('a'), c.get('own')),
               'items': [SD.sleep_item(v) for v in c.get('items', [])]}
        sys.stdout.write(SD.canon(res) + '\n')


def one_round():
    d = json.loads(sys.stdin.buffer.read().decode('utf-8'))
    box = Box('round', Cloud(d.get('doc')), on=d.get('on', True))
    box.cloud.n = int(d.get('n') or box.cloud.n)
    box.store, box.meta = d.get('store') or {}, d.get('meta') or {}
    out = autosync.cycle(box, d.get('now'))
    sys.stdout.write(json.dumps({'doc': box.cloud.doc, 'store': box.store, 'meta': box.meta, 'out': out,
                                 'live': SS.live(box.store), 'foreign': SS.foreign(box.store)}, ensure_ascii=False))


def tests():
    # ---------------------------------------------------------------- 1. the mark's one form: marks only
    it = SD.sleep_item({'type': 'paused', 'at': 1700000000123, 'pos': 612.9, 'onset': 600.0, 'stop': None, 'd': 2700,
                        'id': 'ab' * 16, 't': 'Show', 'hr': 61, 'conf': 0.8, 'physiology': {'rmssd': 40}, 'device': 'Watch'})
    check(sorted(it.keys()) == ['at', 'd', 'id', 'onset', 'pos', 'stop', 't', 'type'], 'only the eight fields of a mark travel')
    check(it == {'at': 1700000000123, 'd': 2700, 'id': 'ab' * 16, 'onset': 600, 'pos': 612, 'stop': None, 't': 'Show', 'type': 'paused'}, 'whole numbers, null kept')
    check(SD.sleep_item({'type': 'cancelled', 'at': 5}) is None and SD.sleep_item({'type': 'paused', 'at': 0}) is None, 'not a mark -> None')
    check(SD.sleep_item({'type': 'paused', 'at': True}) is None and SD.sleep_item('x') is None, 'bool / text are not a time')
    check(SD.sleep_item({'type': 'marked', 'at': 9, 't': 'x' * 500, 'id': 'y' * 65})['t'] == 'x' * 120, 'title capped')
    check(SD.sleep_item({'type': 'marked', 'at': 9, 'id': 'y' * 65})['id'] == '', 'an id too long is dropped')
    check(SD.sleep_item({'type': 'marked', 'at': 9, 'pos': -4, 'd': float('inf'), 'onset': float('nan')}) ==
          {'at': 9, 'd': 0, 'id': '', 'onset': 0, 'pos': 0, 'stop': None, 't': '', 'type': 'marked'}, 'bad numbers -> 0')

    # ---------------------------------------------------------------- 2. merge: newest wins, tombstones, cap
    A = {'tv:1:1:2': [{'type': 'paused', 'at': 1000000, 'pos': 10}, 1000], 'movie:5': [{'type': 'marked', 'at': 2000000, 'pos': 20}, 2000]}
    B = {'tv:1:1:2': [{'type': 'paused', 'at': 3000000, 'pos': 30}, 3000], 'movie:5': [None, 2500], 'bad': [{'type': 'nope', 'at': 1}, 9], '': [None, 5]}
    M = SD.merge_keyed({'sleep': A}, {'sleep': B})['sleep']
    check(M['tv:1:1:2'][0]['pos'] == 30 and M['tv:1:1:2'][1] == 3000, 'the newer mark wins per key')
    check(M['movie:5'] == [None, 2500], 'a later removal wins (tombstone)')
    check('bad' not in M and '' not in M, 'not a mark / not a key: dropped')
    check(SD.canon(SD.merge_keyed({'sleep': B}, {'sleep': A})) == SD.canon({'sleep': M}), 'the same whatever the order')
    check(SD.canon(SD.merge_keyed({'sleep': M}, {'sleep': A})) == SD.canon({'sleep': M}), 'merging again changes nothing')
    big = dict(('k%04d' % i, [{'type': 'paused', 'at': (i + 1) * 1000, 'pos': i}, i + 1]) for i in range(SD.MAX_SLEEP + 40))
    big.update(dict(('t%04d' % i, [None, i + 1]) for i in range(SD.MAX_TOMBS + 25)))
    capd = SD.sleep_cap(big)
    check(len([k for k in capd if capd[k][0]]) == SD.MAX_SLEEP and len([k for k in capd if capd[k][0] is None]) == SD.MAX_TOMBS, 'cap: marks and tombstones')
    check('k0000' not in capd and 'k%04d' % (SD.MAX_SLEEP + 39) in capd and 't0000' not in capd, 'cap keeps the newest')
    other = SD.merge_keyed({'pins': {'a': ['a', 1]}, 'sleep': A}, {'pins': {'b': ['b', 2]}})
    check(sorted(other['pins'].keys()) == ['a', 'b'] and len(other['sleep']) == 2, 'the other keyed lists merge as before')

    # ---------------------------------------------------------------- 3. this box: sleep.json <-> the document's form
    st = {'rows': [row('r2', 'tv:7:1:2', 2000.9), row('r1', 'tv:7:1:2', 1000), row('r3', 'movie:9', 1500, kind='stopped'),
                   row('r4', 'movie:10', 1600, mark=False), dict(row('r5', 'movie:11', 1700), feedback='awake'),
                   dict(row('r6', 'movie:12', 1800), deleted=True), row('r7', 'tv:7:1:3', 1900, kind='marked', onset_key='tv:7:1:2'),
                   row('r8', None, 1950)]}
    own = SS.own(st)
    check(sorted(own.keys()) == ['movie:9', 'tv:7:1:2', 'tv:7:1:3'], 'own: live marks only, one per key')
    check(own['tv:7:1:2'] == {'at': 2000900, 'd': 2700, 'id': 'r2', 'onset': 612, 'pos': 600, 'stop': 900, 't': 'Show S01E02 Pilot', 'type': 'paused'}, 'own: the latest row, whole numbers')
    check(own['movie:9']['type'] == 'paused' and own['tv:7:1:3']['type'] == 'marked' and own['tv:7:1:3']['onset'] is None, 'stopped -> paused; onset of another episode -> None')
    text = SD.canon(own)
    check(not any(w in text for w in ('conf', 'tier', 'night', 'platform', 'plugin://', 'delay', 'slept')), 'no log / hub fields leave the box')
    check(SS.state(st, False) is None and SS.state(st, True)['sync'] is None, 'switch off -> None; never synced -> sync None')
    st2 = SS.apply(copy.deepcopy(st), {'gone': {'movie:9': 1500, 'tv:7:1:2': 1999}, 'm': {'yt:abc': {'type': 'marked', 'at': 9000, 'pos': 77, 't': 'Clip'}}}, 4242)
    check([r['mark'] for r in st2['rows'] if r['id'] == 'r3'] == [False] and [r['ts'] for r in st2['rows'] if r['id'] == 'r3'] == [4242], 'removed elsewhere -> unmarked here (row kept)')
    check([r['mark'] for r in st2['rows'] if r['id'] == 'r2'] == [True], 'a removal older than the mark does not unmark it')
    check([r['mark'] for r in st2['rows'] if r['id'] == 'r1'] == [False], '... but unmarks the older row of that title')
    lv = SS.live(st2)
    check(sorted(lv.keys()) == ['tv:7:1:2', 'tv:7:1:3', 'yt:abc'], 'live: own + the account\'s')
    check([k for k, _ in SS.foreign(st2)] == ['yt:abc'], 'foreign: the marks that are not rows here')
    check(SS.drop(st2, 'yt:abc') and not SS.drop(st2, 'yt:abc') and SS.foreign(st2) == [], 'drop: once')
    check(SS.play_url('tv:7:1:2', {'t': 'Show S01E02'}) == 'plugin://plugin.video.nova/?a=play&m=episode&id=7&s=1&e=2&q=Show+S01E02', 'episode address')
    check(SS.play_url('movie:9', {'t': 'Film'}) == 'plugin://plugin.video.nova/?a=play&m=movie&id=9&q=Film', 'film address')
    check(SS.play_url('u:0123456789abcdef', {}) == '' and SS.play_url('movie:Some Title', {}) == '', 'a plain link / no id: no address')
    for k in SS.TXT:
        check(all(SS.TXT[k].get(l) for l in ('he', 'en', 'ru')) and SS.s(k, 'he') != SS.s(k, 'en'), 'text %s in he / en / ru' % k)

    # ---------------------------------------------------------------- 4. ops: what changed here
    cur = {'a': SD.sleep_item({'type': 'paused', 'at': 5000000, 'pos': 1}), 'b': SD.sleep_item({'type': 'paused', 'at': 99000000000, 'pos': 2})}
    ops = SD.sleep_ops(None, cur, 6000, {})
    check(ops['a'][1] == 5000 and ops['b'][1] == 6000, 'a mark is stamped with its event, never after "now"')
    last = SD.sleep_last(cur)
    check(SD.sleep_ops(last, cur, 7000, {}) == {}, 'nothing changed -> nothing sent')
    ops = SD.sleep_ops(last, {'a': cur['a']}, 7000, {'b': [cur['b'], 9000]})
    check(ops == {'b': [None, 9001]}, 'removed here -> a tombstone after the account\'s stamp')
    check(SD.sleep_ops(None, {}, 7000, {'b': [cur['b'], 9000]}) == {}, 'a first look removes nothing')
    check(SD.sleep_ops(last, {'a': cur['a']}, 7000, {'b': [None, 6500]}) == {}, 'already removed in the account -> nothing')
    check(SD.sleep_ops(None, cur, 7000, {'a': [dict(cur['a']), 5000]}).keys() == {'b'}, 'already in the account -> not sent again')

    # ---------------------------------------------------------------- 5. the real loop, three boxes
    cloud = Cloud()
    K1, K2, K3 = Box('k1', cloud), Box('k2', cloud), Box('k3', cloud, on=False)
    K1.store = {'rows': [row('r1', 'tv:7:1:2', 1000)]}
    t = [2000]

    def rounds(n=2):
        for _ in range(n):
            for b in (K1, K2, K3):
                t[0] += 10
                autosync.cycle(b, t[0])
    rounds()
    check(SD.capable(cloud.doc) and cloud.doc['keyed']['sleep']['tv:7:1:2'][0]['id'] == 'r1', 'K1\'s mark is in the account')
    check(cloud.doc['keyed']['sleep']['tv:7:1:2'][1] == 1000, '... stamped with its event')
    check(SS.live(K2.store).get('tv:7:1:2', {}).get('pos') == 600 and [k for k, _ in SS.foreign(K2.store)] == ['tv:7:1:2'], 'K2 shows it as a mark of another device')
    check(SS.foreign(K1.store) == [] and K1.store['sync'] == {'del': {}, 'gone': {}, 'm': {}}, 'K1: its own mark is not stored twice')
    check('sync' not in K3.store and K3.puts == 0 and 'sleep_last' not in K3.meta, 'K3 (switch off): nothing taken')
    check('conf' not in SD.canon(cloud.doc['keyed']) and 'plugin://' not in SD.canon(cloud.doc['keyed']), 'the document holds marks only')
    puts = cloud.puts
    rounds()
    check(cloud.puts == puts, 'quiet: no more uploads')
    # K3 has a mark of its own: with the switch off it never leaves
    K3.store = {'rows': [row('r9', 'movie:99', 1500)]}
    rounds()
    check('movie:99' not in cloud.doc['keyed']['sleep'] and cloud.puts == puts, 'switch off: nothing exported')
    check('tv:7:1:2' in cloud.doc['keyed']['sleep'], '... and the account\'s list passed through it untouched')
    # K2 removes the foreign mark -> gone everywhere, K1's row is unmarked
    SS.drop(K2.store, 'tv:7:1:2')
    rounds()
    check(cloud.doc['keyed']['sleep']['tv:7:1:2'][0] is None, 'removed on K2 -> a tombstone in the account')
    check(K1.store['rows'][0]['mark'] is False and SS.live(K1.store) == {}, 'K1: unmarked')
    # a new, later mark on the same title comes back everywhere
    K1.store['rows'].insert(0, row('r10', 'tv:7:1:2', t[0] + 1, pos=700))
    rounds()
    check(cloud.doc['keyed']['sleep']['tv:7:1:2'][0]['id'] == 'r10' and SS.live(K2.store)['tv:7:1:2']['pos'] == 700, 'a later mark wins over the tombstone')
    # K3 switches on: its mark joins, it takes the account's
    K3.on = True
    rounds()
    check('movie:99' in cloud.doc['keyed']['sleep'] and 'movie:99' in SS.live(K1.store) and 'tv:7:1:2' in SS.live(K3.store), 'switched on: both ways')
    # "delete all" on K2 (the store is emptied) removes nothing in the account
    K2.store = {}
    rounds()
    check(cloud.doc['keyed']['sleep']['movie:99'][0] is not None and cloud.doc['keyed']['sleep']['tv:7:1:2'][0] is not None, 'a wiped box removes nothing elsewhere')
    check(sorted(SS.live(K2.store).keys()) == ['movie:99', 'tv:7:1:2'], '... and takes the account\'s marks again')
    # K1 plays past its mark (clear_if_past -> mark False): gone everywhere
    K1.store['rows'][0]['mark'] = False
    rounds()
    check(cloud.doc['keyed']['sleep']['tv:7:1:2'][0] is None and 'tv:7:1:2' not in SS.live(K2.store) and 'tv:7:1:2' not in SS.live(K3.store), 'unmarked on its own box -> gone everywhere')
    # a device that does not understand keyed lists: the marks wait (as every keyed list)
    d2 = json.loads(json.dumps(cloud.doc))
    d2['devices']['old'] = {'sv': 2, 'kind': 'kodi', 'name': 'old', 'at': 1}
    c2 = Cloud(d2)
    K4 = Box('k4', c2)
    K4.store = {'rows': [row('r20', 'movie:20', 1000)]}
    autosync.cycle(K4, 9000)
    check('keyed' not in c2.doc and 'sync' not in K4.store, 'an old device in the account: no keyed lists, nothing applied')
    # a host of before 9.5 (no sleep_state) keeps the list as it is
    c3 = Cloud(json.loads(json.dumps(cloud.doc)))
    before = SD.canon(c3.doc['keyed']['sleep'])
    K5 = OldBox('k5', c3)
    check(not hasattr(K5, 'sleep_state'), 'the stand-in really has no sleep_state')
    autosync.cycle(K5, 9500)
    autosync.cycle(K5, 9510)
    check(SD.canon(c3.doc['keyed']['sleep']) == before, 'a host without the marks: the list passes through')

    # ---------------------------------------------------------------- 6. review fixes
    # (a) removing another device's mark sticks, although this box has an OLDER mark of its own for the same title
    # (it used to be sent in place of the removal, lose to the account's newer mark and bring it back)
    it_new = SD.sleep_item({'type': 'paused', 'at': 2000000, 'pos': 700, 'id': 'rb'})
    it_old = SD.sleep_item({'type': 'paused', 'at': 1000000, 'pos': 600, 'id': 'ra'})
    check(SD.sleep_live({'k': it_old}, {'m': {}, 'gone': {}, 'del': {'k': 5000}}) == {}, 'live: removed here hides this box\'s older mark too')
    check(SD.sleep_live({'k': it_old}, {'m': {'k': it_new}, 'gone': {}, 'del': {'k': 1999}})['k']['id'] == 'rb', 'live: a mark later than the request shows')
    check(SD.sleep_ops(SD.sleep_last({'k': it_new}), {}, 6000, {'k': [it_new, 2000]}, {'k': 5000}) == {'k': [None, 6000]}, 'ops: a tombstone for the request')
    check(SD.sleep_ops(None, {}, 6000, {'k': [it_new, 2000]}, {'k': 5000}) == {'k': [None, 6000]}, '... on a first look too')
    check(SD.sleep_ops(None, {}, 6000, {'k': [it_new, 5001]}, {'k': 5000}) == {}, '... not over a mark newer than the request')
    check(SD.sleep_ops(None, {}, 6000, {'k': [None, 3]}, {'k': 5000}) == {}, '... not twice')
    check(SD.sleep_del_left({'a': 5, 'b': 6, 'c': 7, 'd': 0, 'e': 9}, {'gone': {'a': 9}, 'm': {'b': it_new}},
                            {'c': {'type': 'paused', 'at': 8000, 'pos': 1}, 'e': {'type': 'paused', 'at': 9000, 'pos': 1}}) == {'e': 9}, 'a request stays until it is answered or overtaken')
    c6 = Cloud()
    A, B = Box('a6', c6), Box('b6', c6)
    A.store = {'rows': [row('ra', 'tv:1:1:1', 1000)]}
    B.store = {'rows': [row('rb', 'tv:1:1:1', 2000, pos=700)]}
    t6 = [3000]

    def r6(n=2):
        for _ in range(n):
            for b in (A, B):
                t6[0] += 10
                autosync.cycle(b, t6[0])
    r6()
    check([k for k, _ in SS.foreign(A.store)] == ['tv:1:1:1'] and c6.doc['keyed']['sleep']['tv:1:1:1'][0]['id'] == 'rb', '(a) box A shows B\'s newer mark of the same title')
    A2 = copy.deepcopy(A.store)
    check(SS.drop(A.store, 'tv:1:1:1', t6[0]), '(a) removed on A')
    check(SS.live(A.store) == {} and SS.foreign(A.store) == [] and A.store['rows'][0]['mark'] is False, '(a) at once: gone on A, its older row unmarked')
    r6()
    check(c6.doc['keyed']['sleep']['tv:1:1:1'][0] is None, '(a) the account holds a tombstone (was: B\'s mark, unchanged)')
    check(SS.foreign(A.store) == [] and SS.live(A.store) == {}, '(a) ... and it does not come back on A')
    check(SS.live(B.store) == {} and B.store['rows'][0]['mark'] is False, '(a) ... and is unmarked on B')
    check(A.store['sync'].get('del') == {}, '(a) the request is answered')
    puts6 = c6.puts
    r6()
    check(c6.puts == puts6, '(a) quiet afterwards')
    # the same without unmarking A's own row (the request alone must be enough: it is what the browser does)
    c6b = Cloud(json.loads(json.dumps(c6.doc)))
    c6b.doc['keyed']['sleep']['tv:1:1:1'] = [it_new, 2000]
    A3 = Box('a6b', c6b)
    A3.store, A3.meta = A2, copy.deepcopy(A.meta)
    A3.meta['sleep_last'] = SD.sleep_last(SS.live(A2))
    del A3.store['sync']['m']['tv:1:1:1']
    A3.store['sync']['del'] = {'tv:1:1:1': 3500}
    autosync.cycle(A3, 3600)
    autosync.cycle(A3, 3610)
    check(c6b.doc['keyed']['sleep']['tv:1:1:1'][0] is None and SS.live(A3.store) == {} and A3.store['rows'][0]['mark'] is False,
          '(a) with the own row still marked: a tombstone, not the older own mark')
    # (b) "delete all" with the marks sync in use: this box's own marks leave the account (they used to return here as
    # marks "from another device"); the other devices' marks are not removed
    c7 = Cloud()
    P, Q = Box('p7', c7), Box('q7', c7)
    P.store = {'rows': [row('rp', 'movie:5', 1000)]}
    Q.store = {'rows': [row('rq', 'movie:6', 1100)]}
    t7 = [3000]

    def r7(n=2):
        for _ in range(n):
            for b in (P, Q):
                t7[0] += 10
                autosync.cycle(b, t7[0])
    r7()
    check(c7.doc['keyed']['sleep']['movie:5'][0]['id'] == 'rp' and [k for k, _ in SS.foreign(P.store)] == ['movie:6'], '(b) before: P\'s mark in the account, Q\'s shown on P')
    P.store = SS.wiped(P.store, t7[0])
    check(P.store == {'sync': {'del': {'movie:5': t7[0]}}}, '(b) "delete all" leaves only the request to remove its own marks')
    r7()
    check(c7.doc['keyed']['sleep']['movie:5'][0] is None, '(b) the wiped box\'s own mark is removed from the account')
    check(c7.doc['keyed']['sleep']['movie:6'][0] is not None, '(b) ... the other box\'s mark is not')
    check([k for k, _ in SS.foreign(P.store)] == ['movie:6'], '(b) ... P\'s own mark does not come back as "from another device" (was: it did)')
    check('movie:5' not in SS.live(Q.store) and 'rows' not in P.store and P.store['sync'].get('del') == {}, '(b) ... gone on Q, nothing else kept on P')
    check(SS.wiped({'rows': [row('x', 'movie:1', 5)]}) == {} and SS.wiped({}) == {} and SS.wiped(None) == {}, '(b) never synced: "delete all" leaves nothing')
    check(SS.wiped({'rows': [], 'sync': {'m': {'movie:6': it_new}, 'gone': {}}}) == {}, '(b) only other devices\' marks here: nothing to remove, nothing kept')
    # (c) the opt-in is per device: the switches never travel with the settings sync
    for k in ('sleep_on', 'sleep_sync', 'sleep_link'):
        check(bool(autosync.LOCAL.match(k)), '(c) %s is a device-only setting' % k)
    check(not autosync.LOCAL.match('sleep_delay') and not autosync.LOCAL.match('sleep_from'), '(c) the behaviour settings still sync')

    class SetBox(Box):
        def sleep_state(self):                   # as KodiHost.sleep_state: both switches, read from this box's settings
            s = self.sett['plugin.video.nova']
            return SS.state(json.loads(json.dumps(self.store)), s.get('sleep_on') == 'true' and s.get('sleep_sync') == 'true')
    c8 = Cloud()
    S1, S2 = SetBox('s8', c8), SetBox('t8', c8)
    S1.sett['plugin.video.nova'].update({'sleep_on': 'true', 'sleep_sync': 'true', 'sleep_delay': '15'})
    S2.sett['plugin.video.nova'].update({'sleep_on': 'false', 'sleep_sync': 'false', 'sleep_delay': '15'})
    S1.store = {'rows': [row('r81', 'movie:81', 1000)]}
    S2.store = {'rows': [row('r82', 'movie:82', 1000)]}
    t8 = [3000]

    def r8(n=2):
        for _ in range(n):
            for b in (S1, S2):
                t8[0] += 10
                autosync.cycle(b, t8[0])
    r8()
    S1.sett['plugin.video.nova']['sleep_delay'] = '5'          # a change on S1 after the first look: it must travel
    r8()
    ds = (c8.doc.get('settings') or {}).get('plugin.video.nova') or {}
    check(S2.sett['plugin.video.nova']['sleep_delay'] == '5', '(c) the settings sync really ran (sleep_delay arrived on the second box)')
    check('sleep_sync' not in ds and 'sleep_on' not in ds and 'sleep_link' not in ds, '(c) the switches are not in the account\'s settings')
    check(S2.sett['plugin.video.nova']['sleep_sync'] == 'false' and S2.sett['plugin.video.nova']['sleep_on'] == 'false', '(c) the second box keeps its own switches')
    check('movie:82' not in c8.doc['keyed']['sleep'] and 'movie:81' in c8.doc['keyed']['sleep'] and 'sync' not in S2.store,
          '(c) a box where nobody opted in exports nothing and takes nothing')

    shutil.rmtree(TMP, ignore_errors=True)
    if bad:
        print('FAILED:')
        for b in bad:
            print('  - ' + b)
        sys.exit(1)
    print('SLEEPSYNC OK (%d checks)' % count[0])


if __name__ == '__main__':
    if '--vectors' in sys.argv:
        vectors()
        shutil.rmtree(TMP, ignore_errors=True)
    elif '--round' in sys.argv:
        one_round()
        shutil.rmtree(TMP, ignore_errors=True)
    else:
        tests()
