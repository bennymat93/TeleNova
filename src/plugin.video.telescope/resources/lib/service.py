# -*- coding: utf-8 -*-
"""Background service: owns the Telegram session, the streaming proxy and the search jobs."""
import contextlib
import os
import re
import secrets
import threading
import time

import xbmc

from . import common, deps, aesfast
from .cache import Cache
from .stream import App
from .meta import Meta
from .aipick import ai_pick
from .sources import Finder
from .backends import TelemediaBridge, StremioServers


def _link_hint():
    """the time the hub's stall watcher (plugin.video.nova slowwatch.py) last saw the player starve, or 0"""
    try:
        import xbmcgui
        return float(xbmcgui.Window(10000).getProperty('telenova.link_slow') or 0)
    except Exception:
        return 0


def _foreign(addon_id, key):
    try:
        import xbmcaddon
        if not xbmc.getCondVisibility('System.HasAddon(%s)' % addon_id):
            return ''                   # asking for a missing add-on writes an EXCEPTION line into Kodi's log
        return (xbmcaddon.Addon(addon_id).getSetting(key) or '').strip()
    except Exception:
        return ''


def _stremthru_on_once():
    """4.2.2: StremThru is part of the build (owner's decision 17/11). A device that never touched the switch still
    holds the old default (off) - Kodi stores it as value "false" marked default="true". Turned on once; a device
    whose owner switched it off later keeps it off (the flag file says this was done)."""
    flag = os.path.join(common.PROFILE, 'st_default_422')
    if os.path.exists(flag):
        return
    try:
        import re
        path = os.path.join(common.PROFILE, 'settings.xml')
        xml = open(path, encoding='utf-8').read() if os.path.exists(path) else ''
        m = re.search(r'<setting id="st_enabled"([^>]*)>([^<]*)<', xml)
        if not m or ('default="true"' in m.group(1) and m.group(2).strip() == 'false'):
            common.ADDON.setSetting('st_enabled', 'true')
        os.makedirs(common.PROFILE, exist_ok=True)
        open(flag, 'w').close()
    except Exception as exc:
        common.log('stremthru default: %s' % exc)


def load_settings():
    _stremthru_on_once()
    s = _load_settings()
    # embedded in the NovaTV build: keys entered once in NovaTV / POV are used here as well
    if not s['tmdb_key']:
        # 3.3.5: the token the build ships with is TeleNova's `tmdb_token` (its `tmdb_key` is the user's own, usually
        # empty). It was never read here, so the engine had no TMDb at all: no Hebrew / Russian names of a title,
        # and every title was searched by its English name only
        s['tmdb_key'] = (_foreign('plugin.video.nova', 'tmdb_key') or _foreign('plugin.video.nova', 'tmdb_token')
                         or _foreign('plugin.video.pov', 'tmdb_read_token'))
    if not s['gemini_key']:
        s['gemini_key'] = _foreign('plugin.video.nova', 'gemini_key')
    for key in ('claude_key', 'claude_model', 'ai_provider'):     # 6.7: the Claude key is typed once in the hub too
        if not s.get(key) or (key == 'ai_provider' and s[key] == 'auto'):
            s[key] = _foreign('plugin.video.nova', key) or s.get(key) or ''
    if not s.get('os_key'):
        # 11.14.0: the OpenSubtitles key of the hub's settings (TeleNova > Subtitles, opensubs_key) was read by
        # nothing; it is this engine's os_key (file identification by hash) whenever the engine has none of its own
        s['os_key'] = _os_key_hub()
    return s


def _os_key_hub():
    """11.14.0: the OpenSubtitles API key typed in the hub (plugin.video.nova setting opensubs_key)"""
    return _foreign('plugin.video.nova', 'opensubs_key')


def _load_settings():
    g = common.setting
    gi = common.setting_int
    gb = common.setting_bool
    pinned = [x.strip() for x in g('pinned_chats', '').split(',') if x.strip()]
    return {
        'api_id': g('api_id').strip(), 'api_hash': g('api_hash').strip(),
        'tmdb_key': g('tmdb_key').strip(), 'gemini_key': g('gemini_key').strip(),
        'gemini_model': g('gemini_model').strip(), 'claude_key': g('claude_key').strip(),
        'claude_model': g('claude_model').strip(), 'ai_provider': g('ai_provider', 'auto').strip() or 'auto',
        'ai_aliases': gb('ai_aliases', True),
        'ai_verify': gb('ai_verify', True), 'ai_verify_all': gb('ai_verify_all', False),
        'strict': gb('strict', True), 'lang_pref': ['any', 'he', 'ru', 'en'][min(3, gi('lang_pref', 0))],
        'min_quality': [0, 480, 720, 1080, 2160][min(4, gi('min_quality', 0))], 'hide_cam': gb('hide_cam', True),
        'probe': gb('probe', True), 'probe_count': gi('probe_count', 6), 'probe_timeout': gi('probe_timeout', 6),
        'hide_slow': gb('hide_slow', True), 'keep_unprobed': gb('keep_unprobed', False),
        'only_good': gb('only_good', True),          # 6.7.3: the settings switch of "only good links" (sources.only_good)
        'max_results': gi('max_results', 25), 'search_limit': gi('search_limit', 100),
        'search_timeout': gi('search_timeout', 12), 'max_aliases': gi('max_aliases', 4),
        'max_queries': gi('max_queries', 6), 'parallel': gi('parallel', 4), 'readahead': gi('readahead', 6),
        'cache_mb': gi('cache_mb', 48), 'port': gi('port', 65220), 'pinned_chats': pinned,
        'debug': gb('debug', False), 'adult': gb('adult', False),
        'use_telemedia': gb('use_telemedia', True), 'chiko': gb('chiko', True),
        'chiko_keywords': g('chiko_keywords', u"\u05e6'\u05d9\u05e7\u05d5,\u05e6\u05d9\u05e7\u05d5,chiko,chico"),
        'chiko_boost': gi('chiko_boost', 15),
        'stremio_servers': [x.strip() for x in g('stremio_servers', '').replace('\n', ',').split(',') if x.strip()],
        # 3.3.3: bots that hand out files on request + testing every listed link
        'bot_request': gb('bot_request', True), 'bot_auto': gb('bot_auto', False), 'bot_archive': gb('bot_archive', True),
        'bots_off': [x.strip().lstrip('@').lower() for x in g('bots_off', '').replace(' ', ',').split(',') if x.strip()],
        'save_off': lambda v: common.ADDON.setSetting('bots_off', v),
        'bots': [x.strip().lstrip('@') for x in g('bots', '').replace(' ', ',').split(',') if x.strip()],
        'bot_max': gi('bot_max', 3), 'bot_timeout': gi('bot_timeout', 14), 'bot_autojoin': gb('bot_autojoin', False),
        'cover_search': gb('cover_search', True),    # every source of the account is asked, in the background (tgcover.py)
        'tg_forms': gb('tg_forms', True),          # V10 FORMS: files behind links, in archives, films in parts (tgforms.py)
        'tg_quiet': gb('tg_quiet', True),           # 4.1.2: chats the engine writes to are muted, their answers marked read
        'probe_all': gb('probe_all', True), 'bots_file': os.path.join(common.PROFILE, 'bots.json'),
        'rd_dead_file': os.path.join(common.PROFILE, 'rd_dead.json'),      # 4.0.5: links refused / gone at play time
        'rd_journal_file': os.path.join(common.PROFILE, 'rd_journal.json'),  # V10 P2: the torrents this device added
        'link_v10_journal': g('link_v10_journal', ''), 'link_v10_rdcore': g('link_v10_rdcore', ''),
        'link_v10_preresolve': g('link_v10_preresolve', ''), 'link_v10_p2p': g('link_v10_p2p', ''),
        'ui_lang': common.ui_language(),
        'link_v10_rank_v10': g('link_v10_rank_v10', ''),
        # 3.3.4: Real-Debrid
        'rd_enabled': gb('rd_enabled', True), 'rd_token': g('rd_token').strip(), 'rd_refresh': g('rd_refresh').strip(),
        'rd_client_id': g('rd_client_id').strip(), 'rd_client_secret': g('rd_client_secret').strip(),
        'rd_torrentio_on': gb('rd_torrentio_on', True), 'rd_torrentio_key': gb('rd_torrentio_key', True),
        'rd_cloud': gb('rd_cloud', True), 'rd_max': gi('rd_max', 15),
        'max_mbit': gi('max_mbit', 40),             # 4.0.2: heavier files are not listed (0 = no limit)
        'link_probe': True,                         # 5.0: files are also judged against this connection's speed (linkspeed.py)
        'link_hint': _link_hint,                    # ... and measured again when the hub saw the player starve
        # 4.0.4: optional services, off by default
        'st_enabled': gb('st_enabled', True), 'st_url': g('st_url').strip(),
        'os_enabled': gb('os_enabled', False), 'os_key': g('os_key').strip(),
        # 7.2 (4יב): torrent rows of the owner's own sources - per device, never synced
        'torrent_p2p': gb('torrent_p2p', False), 'torrent_engine': g('torrent_engine', 'auto').strip() or 'auto',
        'torrserver_url': g('torrserver_url').strip(), 'torrent_vpn_required': gb('torrent_vpn_required', False),
        'torrent_up_kbps': gi('torrent_up_kbps', 150), 'torrent_keep': g('torrent_keep', 'delete').strip() or 'delete',
        'torrent_cache_mb': gi('torrent_cache_mb', 2048), 'torrent_notice_ok': g('torrent_notice_ok').strip(),
        # V10 DRIVES: the viewer's own keys / servers (drivenet.py)
        'gdrive_key': g('gdrive_key').strip(), 'pixeldrain_key': g('pixeldrain_key').strip(), 'ms_client': g('ms_client').strip(),
        'drive_hosts': [x for x in g('drive_hosts').replace(',', ' ').lower().split() if x],
        'dav_url': g('dav_url').strip(), 'dav_user': g('dav_user').strip(), 'dav_pass': g('dav_pass'),
    }


class Service(xbmc.Monitor):
    def __init__(self):
        super(Service, self).__init__()
        self.s = load_settings()
        self.cache = Cache(common.CACHE_DB)
        self.tg = None
        self.tg_error = None
        self.app = None
        self.finder = None
        self.secret = secrets.token_hex(16)
        self.deps_ok = False
        self.bridge = None
        self.finder = None
        self.meta = None
        self.ai = None
        self._drives_init()
        self._started = threading.Event()   # 3.3: set when start() finished (the HTTP server answers before that)
        self._init_tg_state()

    def _drives_init(self):
        from .drivenet import Drives, MsAuth
        path = os.path.join(common.PROFILE, 'drive_ms.json')
        self.ms = MsAuth(lambda: self.s.get('ms_client'), lambda: common.read_json(path, {}), lambda v: common.write_json(path, v))

        def have():
            rd = getattr(self, 'rd', None)
            return {'gkey': self.s.get('gdrive_key'), 'pdkey': self.s.get('pixeldrain_key'), 'hosts': self.s.get('drive_hosts') or [],
                    'dav_url': self.s.get('dav_url'), 'dav_user': self.s.get('dav_user'), 'dav_pass': self.s.get('dav_pass'),
                    'rd': rd if rd and rd.enabled else None, 'ms': self.ms.ready()}
        self.drives = Drives(have, self.cache, log=common.log)

    def _drive_rpc(self, method, p):
        """V10 DRIVES: works without a Telegram login"""
        from . import drivenet
        if method == 'drive_ms':
            return self.ms.poll(p['code']) if p.get('code') else self.ms.start()
        if method == 'drive_keep':               # a pasted link -> its number (only the number is in an address Kodi logs)
            link = self.drives.link(p.get('ref'))
            if not link:
                raise drivenet.DriveError('short' if drivenet.is_short(p.get('ref')) else 'unknown')
            return {'id': self.drives.keep(link, True), 'folder': link['kind'] == 'folder', 'url': link['url']}
        if method == 'drive_list':
            link = self.drives.link(p.get('ref'))
            if not link:
                raise drivenet.DriveError('unknown')
            return [{'name': x['name'], 'size': x['size'], 'folder': x['folder'], 'dir': x['dir'],
                     'url': drivenet.address(self.drives.keep(x['link'], True), dict(x['link'], kind='folder' if x['folder'] else 'file'))}
                    for x in self.drives.list(link, deep=bool(p.get('deep')))]
        got = self.drives.open(p.get('ref'), p.get('want') or {})
        if got.get('head'):
            from urllib.parse import quote
            got['url'] = 'http://127.0.0.1:%d/drive/%s/%s' % (self.app.server.server_address[1], self.drives.ticket(got),
                                                              quote(re.sub(r'[\\/]', '_', got['name'] or 'video')[-100:]))
        got.pop('head', None)
        return got

    def _init_tg_state(self):
        """6.5.1: what makes connect / restart / status end in a definite state (also called by the unit tests)"""
        self._tg_lock = threading.RLock()   # one engine (re)start at a time: two Telethon clients on one session
        self._restart_depth = 0             # ... file would fight over its SQLite database
        self._restarting = False
        self._gen = 0                       # setting changes: only the last one of a burst is applied
        self._last_tg_status = None         # the last good answer of tg.status(), shown when Telegram is slow
        self._wd_down = False               # the watchdog logs a lost connection once, not every 30 s
        self._wd_fail = ''

    @contextlib.contextmanager
    def _restart(self):
        """the engine is being (re)started: calls that need Telegram answer 'service_starting' meanwhile"""
        with self._tg_lock:
            self._restart_depth += 1
            self._restarting = True
            try:
                yield
            finally:
                self._restart_depth -= 1
                self._restarting = self._restart_depth > 0

    # ------------------------------------------------------------------ setup
    def _deps(self):
        try:
            if not deps.installed():
                common.notify(common.lang(30900))
            self.deps_ok = deps.ensure()
            impl = aesfast.patch_telethon()
            common.log('crypto backend: %s, %s MB/s%s' % (impl, aesfast.bench(),
                                                         (' (%s)' % aesfast.note()) if aesfast.note() else ''), xbmc.LOGINFO)
            if 0 < aesfast.bench() < 1.5:     # below ~12 Mbit/s: heavy files will buffer on this device
                common.notify(u'\u05e4\u05e2\u05e0\u05d5\u05d7 \u05d8\u05dc\u05d2\u05e8\u05dd \u05d0\u05d9\u05d8\u05d9 \u05d1\u05de\u05db\u05e9\u05d9\u05e8 \u05d4\u05d6\u05d4 (%s MB/s): \u05e2\u05d3\u05d9\u05e3 \u05e7\u05d1\u05e6\u05d9\u05dd \u05e2\u05d3 720p' % aesfast.bench())
        except Exception as exc:
            self.deps_ok = False
            self.tg_error = 'deps: %s' % exc
            common.log_error('dependency install failed: %r' % exc)

    def _start_tg(self, timeout=60):
        # 6.5.1: reached from the main thread (settings, watchdog) and from RPC threads (the HTTP server is
        # threaded). Without the lock two starts could open two clients on one session file, and a call that fell
        # into the gap (self.tg is None for a moment) was told 'API ID / hash missing'.
        with self._restart():
            self._start_tg_locked(timeout)

    def _start_tg_locked(self, timeout):
        from .tgclient import TG
        if self.tg:
            try:
                self.tg.stop()
            except Exception:
                pass
            self.tg = None
        if not self.deps_ok:
            return
        if not (self.s['api_id'].isdigit() and self.s['api_hash']):
            self.tg_error = 'not_configured'
            return
        try:
            self.tg = TG(self.s['api_id'], self.s['api_hash'], common.SESSION_FILE, common.log,
                         parallel=self.s['parallel'])
            self.tg.info = lambda m: common.log(m, xbmc.LOGINFO)     # 3.3.1: flood waits are always logged
            self.tg.quiet = self.s.get('tg_quiet', True)
            if self.app:                 # 3.3.5: the chunk a player waits for is requested before the read-ahead
                # 6.5.1: wired BEFORE start() - a start that failed late (the client stays, the watchdog revives
                # it) used to leave the store bound to the client that was stopped
                self.app.store.on_wait = self.tg.bump
                self.app.store.on_drop = self.tg.drop
                self.app.store.on_low = self.tg.lower
            self._last_tg_status = None
            self.tg.start(timeout)
            self.tg_error = None
        except Exception as exc:
            self.tg_error = '%s: %s' % (type(exc).__name__, exc)
            common.log_error('telegram start failed: %r' % exc)

    def _build(self):
        meta = Meta(self.s['tmdb_key'], common.tmdb_language(), self.cache, self.s['adult'], common.log)
        ai = ai_pick(self.s, log=common.log)       # 6.7: Gemini and / or Claude, the other one when one fails
        self.meta, self.ai = meta, ai
        if self.app:
            self.app.readahead = self.s['readahead']
            self.app.store.parallel = self.s['parallel']
            self.app.store.max_bytes = self.s['cache_mb'] * 1024 * 1024
        if not getattr(self, 'bridge', None):
            self.bridge = TelemediaBridge(common.log)
        self.s['crypto'] = aesfast.impl_name()
        servers = StremioServers(self.s['stremio_servers'], common.log)
        from .realdebrid import RealDebrid
        self.rd = RealDebrid(self.s, self._rd_store, common.log)
        # 4.0.4: two optional helpers, both off until the viewer switches them on in the services screen
        from .stremthru import StremThru, DEFAULT_BASE
        from .opensubs import OpenSubs
        self.st = StremThru((self.s.get('st_url') or DEFAULT_BASE) if self.s.get('st_enabled') else '',
                            lambda: self.rd.token, common.log)
        self.rd.st = self.st
        # 11.14.0: a key typed in the hub after this engine started counts at once (Kodi tells this service only of
        # its own settings changes)
        self.osub = OpenSubs(lambda: (self.s.get('os_key') or _os_key_hub()) if self.s.get('os_enabled') else '', common.log)
        if self.finder:
            self.finder.cover_stop()             # the sweep of the old settings (it would go on writing to bots)
        self.finder = Finder(self.tg, meta, ai, self.app.store if self.app else None, self.cache, self.s,
                             common.log, bridge=self.bridge, servers=servers, rd=self.rd)
        self.finder.osub = self.osub
        self.finder.drives = self.bridge.drives = self.drives
        if self.tg:
            self.tg.drives = self.drives
        if self.app:
            self.app.drives = self.drives

    def _rd_store(self, key, value):
        """Real-Debrid writes its login into the settings; that write must not restart Telegram or the finder."""
        self._importing = True
        try:
            common.set_setting(key, value)
        finally:
            self._later(2.0, lambda: setattr(self, '_importing', False))

    def _later(self, seconds, job):
        """a daemon timer (threading.Timer is not one: Kodi waits for it on exit)"""
        def run():
            if not self.waitForAbort(seconds):
                job()
        threading.Thread(target=run, daemon=True).start()

    def _fetch(self, chat, msg, idx):
        if not self.tg:
            raise IOError('telegram not ready')
        return self.tg.submit(self.tg.read_chunk(chat, msg, idx))

    def _file_info(self, chat, msg):
        if not self.tg:
            raise IOError('telegram not ready')
        return self.tg.run(self.tg.file_info(chat, msg), 30)

    WARM_MAX = 3            # files being warmed at one time; more are refused (answered, not queued)

    def _warm(self, chat, msg):
        """6.7.5 (D3) RPC warm(chat, msg): chunk 0 and the last two chunks of a Telegram file go into the stream
        cache, at low priority, in the background - the call answers at once. Asking twice costs nothing: a chunk
        that is cached or on its way is not asked for again, and a file that is being warmed is not started twice.
        -> {'ok': bool, 'started': bool, 'why': ''}; never raises for a file it cannot warm."""
        try:
            chat, msg = int(chat), int(msg)
        except (TypeError, ValueError):
            return {'ok': False, 'started': False, 'why': 'bad_ref'}
        if not self.tg or not self.app:
            return {'ok': False, 'started': False, 'why': 'not_ready'}
        busy = self.__dict__.setdefault('_warming', set())
        lock = self.__dict__.setdefault('_warm_lock', threading.Lock())
        with lock:
            if (chat, msg) in busy:
                return {'ok': True, 'started': False, 'why': 'running'}
            if len(busy) >= self.WARM_MAX:
                return {'ok': False, 'started': False, 'why': 'busy'}
            busy.add((chat, msg))

        def work():
            try:
                info = self.app.file_info(chat, msg)        # kept 30 minutes: the play request finds it ready
                self.app.store.warm(chat, msg, int(info.get('size') or 0))
            except Exception as exc:
                common.log('warm %s/%s: %s' % (chat, msg, type(exc).__name__))
            finally:
                with lock:
                    busy.discard((chat, msg))
        threading.Thread(target=work, name='telescope-warm', daemon=True).start()
        return {'ok': True, 'started': True, 'why': ''}

    def start(self):
        # 3.3: the HTTP server and port.json come first - the dependency download and the Telegram connect can
        # take a minute, and until then port.json of the previous run pointed the plugin at a dead port
        self.app = App(self._fetch, self._file_info, self.rpc, common.log, self.secret,
                       cache_mb=self.s['cache_mb'], parallel=self.s['parallel'], readahead=self.s['readahead'],
                       debug=self.s['debug'])
        self.app.info = lambda m: common.log(m, xbmc.LOGINFO)       # 3.3.1: stalls are always logged
        from . import tnperf
        self.app.perf = tnperf.mark                                 # 6.7.5: [TN-PERF] stage=first_byte
        port = self.app.serve(self.s['port'])
        common.write_json(common.PORT_FILE, {'port': port, 'secret': self.secret, 'pid': os.getpid(),
                                             'started': time.time()})
        try:
            self._deps()
            self._start_tg()
            self._build()
        finally:
            self._started.set()
        common.log('service ready on port %d (telegram: %s)' % (port, self.tg_error or 'ok'), xbmc.LOGINFO)

    # ------------------------------------------------------------------ 3.3.4: configuration file
    SKIP_SETTINGS = ('deps_zip', 'wizard_shown')         # a path on this device / a first-run flag: never carried over

    def _setting_ids(self):
        import re
        try:
            with open(os.path.join(common.ADDON_PATH, 'resources', 'settings.xml'), encoding='utf-8') as fh:
                return [i for i in re.findall(r'<setting id="([\w.]+)"', fh.read()) if i not in self.SKIP_SETTINGS]
        except OSError:
            return []

    def _session_bytes(self):
        """A consistent copy of the Telethon session (an SQLite file that is open while the client runs)."""
        import sqlite3
        path = common.SESSION_FILE + '.session'
        if not os.path.exists(path):
            return None
        if self.tg and self.tg.client:
            try:
                async def save():
                    self.tg.client.session.save()
                self.tg.run(save(), 15)
            except Exception as exc:
                common.log('config export: session save: %s' % exc)
        tmp = path + '.export'
        try:
            src = sqlite3.connect(path, timeout=10)
            dst = sqlite3.connect(tmp)
            try:
                src.backup(dst)
            finally:
                dst.close()
                src.close()
            with open(tmp, 'rb') as fh:
                return fh.read()
        finally:
            try:
                os.remove(tmp)
            except OSError:
                pass

    def config_export(self, password=''):
        import base64
        from . import configio
        settings = dict((i, common.setting(i, '')) for i in self._setting_ids())
        files = {}
        # 4.2 (BUG-010): the Telegram session is never written into the file. One login key used by two devices at
        # once makes Telegram end it on both (AUTH_KEY_DUPLICATED). The other device logs in by itself, or gets its own
        # login through "send my setup to another device" (plugin.video.nova pairing).
        sess = None
        bots = self.s.get('bots_file')
        if bots and os.path.exists(bots):
            with open(bots, 'rb') as fh:
                files['bots.json'] = fh.read()
        extra = {'addon': common.ADDON_VERSION, 'shared': {}}
        # 5.0.2: the household secret of the automatic sign-in (linklogin.py) - in the place the browser reads it
        link = self._link_secret(make=bool(self.tg and getattr(self.tg, 'me', None)))
        if link:
            extra['web'] = {'tg_link': link, 'tg_was_on': bool(self.tg and getattr(self.tg, 'me', None))}
        # 11.14.0: opensubs_key too (the hub's OpenSubtitles key, used here as os_key)
        for key in ('tmdb_key', 'gemini_key', 'claude_key', 'opensubs_key'):  # keys typed once in the TeleNova hub and used here
            val = _foreign('plugin.video.nova', key)
            if val:
                extra['shared'][key] = val
        blob = configio.pack(settings, files, password or '', extra)
        return {'name': configio.file_name(), 'data': base64.b64encode(blob).decode('ascii'),
                'session': bool(sess), 'settings': len(settings), 'encrypted': bool(password)}

    def config_import(self, data, password=''):
        """All or nothing: the file is opened and checked completely before the first byte is written."""
        import base64
        from . import configio
        try:
            settings, files, extra, head = configio.unpack(base64.b64decode(data), password or '')
        except configio.ConfigError as exc:
            raise RuntimeError(str(exc))
        sess = files.get('telegram.session')
        if sess is not None:
            # 4.2 (BUG-010): a file made by an older version still carries the session of the device that made it -
            # restoring it would put one login key on two devices. It is left out; this device logs in by itself.
            common.log('config import: the Telegram login in the file is not used (one login per device)')
            sess = None
        if sess is not None and not sess.startswith(b'SQLite format 3'):
            raise RuntimeError('damaged')
        known = set(self._setting_ids())
        self._importing = True
        try:
            with self._restart():               # 6.5.1: no other start runs while the engine is taken apart
                n = self._config_apply(settings, files, extra, sess, known)
        finally:
            self._later(4.0, lambda: setattr(self, '_importing', False))
        st = {}
        if self.tg:
            try:
                st = self.tg.run(self.tg.status(), 30)
            except Exception as exc:
                st = {'error': str(exc)}
        return {'ok': True, 'settings': n, 'session': sess is not None, 'authorized': bool(st.get('authorized')),
                'me': st.get('me'), 'error': self.tg_error or st.get('error')}

    def _config_apply(self, settings, files, extra, sess, known):
        """the checked content of a configuration file is written and the engine restarted -> settings changed"""
        if self.tg:
            try:
                self.tg.stop()
            except Exception:
                pass
            self.tg = None
        if sess is not None:
            path = common.SESSION_FILE + '.session'
            for junk in (path + '-journal', path + '-wal', path + '-shm'):
                try:
                    os.remove(junk)
                except OSError:
                    pass
            with open(path + '.new', 'wb') as fh:
                fh.write(sess)
            os.replace(path + '.new', path)
        if 'bots.json' in files and self.s.get('bots_file'):
            with open(self.s['bots_file'], 'wb') as fh:
                fh.write(files['bots.json'])
        n = 0
        for key, val in settings.items():
            if key in known and isinstance(val, str) and common.setting(key, '') != val:
                common.set_setting(key, val)
                n += 1
        web = extra.get('web') if isinstance(extra.get('web'), dict) else {}
        from . import linklogin
        if linklogin.valid(web.get('tg_link')):
            self._link_secret(set_to=str(web['tg_link']))
        for key, val in (extra.get('shared') or {}).items():
            if key in ('tmdb_key', 'gemini_key', 'claude_key', 'opensubs_key') and val and not _foreign('plugin.video.nova', key):   # 11.14.0: + opensubs_key
                try:
                    import xbmcaddon
                    xbmcaddon.Addon('plugin.video.nova').setSetting(key, str(val))
                except Exception:
                    pass
        self.s = load_settings()
        self._start_tg()
        self._build()
        return n

    # ------------------------------------------------------------------ 4.0.4: setup kept in the account
    def _cloud_key(self):
        """The file sits in the account's own Saved Messages: whoever can read it holds the account already. It is
        sealed all the same (configio), with a key made of the account's id, so that its text - keys, tokens - is
        never readable in a chat window, a search result or an export of the chat."""
        me = getattr(self.tg, 'me', None)
        if me is None:
            self.tg.run(self.tg.status(), 30)
            me = self.tg.me
        if me is None:
            raise RuntimeError('not_authorized')
        return 'telenova-setup-v1:%d' % int(me.id)

    def _cloud(self, method, p):
        import base64
        from . import configio
        if not self.tg:
            raise RuntimeError('service_starting' if self._restarting else (self.tg_error or 'not_configured'))
        if not self.tg.run(self.tg.status(), 30).get('authorized'):
            raise RuntimeError('not_authorized')
        if method == 'cloud_list':
            return self.tg.run(self.tg.cloud_list(), 40)
        if method == 'cloud_put':
            note = {'device': str(p.get('device') or '')[:40], 'name': str(p.get('name') or '')[:60],
                    'build': str(p.get('build') or '')[:20], 'fp': str(p.get('fp') or '')[:24], 'v': 1}
            blob = configio.pack({}, {'setup.zip': base64.b64decode(p['data'])}, self._cloud_key(), {'note': note})
            if len(blob) > 48 * 1024 * 1024:
                raise RuntimeError('setup file too large')
            return self.tg.run(self.tg.cloud_put('TeleNova-setup-%s.tnsync' % (note['device'] or 'device'), blob, note), 180)
        if method == 'cloud_get':
            blob = self.tg.run(self.tg.cloud_get(p['id']), 180)
            try:
                files = configio.unpack(blob, self._cloud_key())[1]
            except configio.ConfigError as exc:
                raise RuntimeError(str(exc))
            if 'setup.zip' not in files:
                raise RuntimeError('damaged')
            return {'data': base64.b64encode(files['setup.zip']).decode('ascii')}
        if method == 'send_saved':                       # the web pairing link, to the account's own Saved Messages
            return self.tg.run(self.tg.send_saved(str(p.get('text') or '')), 30)
        if method == 'cloud_delete':
            return {'removed': self.tg.run(self.tg.cloud_delete(p.get('ids') or []), 60)}
        raise RuntimeError('unknown method %s' % method)

    def onSettingsChanged(self):
        if getattr(self, '_importing', False):       # config_import() restarts everything once, at its end
            return
        # 6.5.1: Kodi calls this once per setting written. Pairing writes the API id and then the hash (two engine
        # restarts, the first with half a pair) and a restored setup writes ~130 settings (a finder rebuilt each
        # time). Only the last change of a burst is applied, SETTLE seconds after it.
        self._gen += 1
        gen = self._gen
        self._later(self.SETTLE, lambda: self._apply_settings(gen))

    SETTLE = 1.5

    def _apply_settings(self, gen):
        if gen != self._gen:                         # a newer change is waiting: that one applies them all
            return
        with self._tg_lock:
            old = self.s
            self.s = load_settings()
            if self.tg:
                self.tg.quiet = self.s.get('tg_quiet', True)
            if (old['api_id'], old['api_hash'], old['parallel']) != (self.s['api_id'], self.s['api_hash'],
                                                                     self.s['parallel']):
                self._start_tg()
            self._build()

    def _watchdog(self):
        """3.3: called about every 30 s. A client that lost its connection for good, or one that could not be
        started (no Wi-Fi when Kodi started), is brought back without restarting Kodi."""
        if self._restarting:                         # a (re)start runs in another thread: it decides
            return
        tg = self.tg
        if tg is not None and tg.client is not None:
            if not tg.client.is_connected():
                if not self._wd_down:                # 6.5.1: one line when the connection is lost, not one per 30 s
                    common.log('telegram is disconnected - reconnecting', xbmc.LOGINFO)
                self._wd_down = True
                try:
                    tg.run(tg.reconnect(), 30)
                except Exception as exc:
                    name = type(exc).__name__
                    if name != self._wd_fail:
                        common.log('telegram reconnect failed: %s (tried again every 30 s)' % name, xbmc.LOGINFO)
                    self._wd_fail = name
                    return
                self.tg_error = None
                self._wd_down, self._wd_fail = False, ''
                common.log('telegram reconnected', xbmc.LOGINFO)
            elif self.tg_error and self.tg_error != 'not_configured' and not self.tg_error.startswith('deps:'):
                # 6.5.1: start() was cut by its time limit AFTER connect() had returned (the account check was
                # slow). The client works, but the old error stayed for good: pairing waited 180 s for an engine
                # that was ready, and the account screen showed a failure.
                common.log('telegram is connected - the start error is cleared (%s)' % self.tg_error, xbmc.LOGINFO)
                self.tg_error = None
                self._wd_down, self._wd_fail = False, ''
                try:
                    tg.run(tg.reconnect(), 30)       # connected already: this only reads who is logged in
                except Exception as exc:
                    common.log('telegram account check: %s' % type(exc).__name__)
            elif self._wd_down:                      # Telethon came back by itself
                self._wd_down, self._wd_fail = False, ''
                common.log('telegram reconnected', xbmc.LOGINFO)
        elif self.deps_ok and self.tg_error and self.tg_error != 'not_configured':
            self._start_tg(30)
            if self.tg and not self.tg_error:
                self._build()

    # ------------------------------------------------------------------ 5.0.2: automatic sign-in (linklogin.py)
    def _link_secret(self, make=False, set_to=None):
        """the household secret, kept in the engine's profile (never in the settings: they are shown and exported)"""
        from . import linklogin
        path = os.path.join(common.PROFILE, 'tg_link.txt')
        if set_to and linklogin.valid(set_to):
            with open(path, 'w') as fh:
                fh.write(set_to)
            return set_to
        try:
            with open(path) as fh:
                val = fh.read().strip()
            if linklogin.valid(val):
                return val
        except OSError:
            pass
        if not make:
            return ''
        return self._link_secret(set_to=linklogin.new_secret())

    def _link_post(self, tg):
        """this device's current login token goes to the household mailbox (when there is a household secret).
        The HTTP call runs in its own thread, never inside the Telegram loop. -> True when it is being posted"""
        secret = self._link_secret()
        token = getattr(getattr(getattr(tg, '_qr', None), '_resp', None), 'token', None)
        if not (secret and token):
            return False
        from . import linklogin

        def post():
            try:
                linklogin.Mailbox().ask(secret, token)
            except Exception as exc:
                common.log('automatic sign-in: token not posted (%s)' % type(exc).__name__)
        self._later(0.1, post)
        return True

    def _qr_start_linked(self, tg):
        """the QR login of this device; with a household secret its token also goes to the mailbox, where a
        signed-in device of the household approves it by itself"""
        async def run():
            res = await tg.qr_start()
            if isinstance(res, dict) and res.get('url') and self._link_post(tg):
                res = dict(res, auto=True)
            return res
        return run()

    def _link_tick(self):
        """signed in: approve a device of the household that waits in the mailbox"""
        tg = self.tg
        if not tg or not getattr(tg, 'me', None):
            return
        secret = self._link_secret(make=True)
        from . import linklogin
        if not hasattr(self, '_mailbox'):
            self._mailbox = linklogin.Mailbox()
        token = self._mailbox.take(secret)
        if not token:
            return
        fut = tg.submit(tg.qr_accept(linklogin.token_text(token)))
        try:
            res = fut.result(timeout=30)
        except Exception:
            fut.cancel()                 # 6.5.1: a call that got no answer is not left running in the Telegram loop
            raise
        if res.get('ok'):
            common.log('automatic sign-in: another device of this household was approved', xbmc.LOGINFO)
            try:
                common.notify(common.lang(30960) or 'Another device was connected to Telegram')
            except Exception:
                pass
        else:
            common.log('automatic sign-in: not approved (%s)' % res.get('error'))

    def _link_loop(self):
        """6.5.1: the household mailbox is asked from its own thread. It is an HTTP call of up to 10 s plus a
        Telegram call of up to 30 s, and it used to run in the service's main loop, in front of the watchdog."""
        while not self.waitForAbort(10):
            try:
                self._link_tick()
            except Exception as exc:
                common.log('automatic sign-in: %s' % type(exc).__name__)

    def run(self):
        self.start()
        threading.Thread(target=self._link_loop, name='telescope-link', daemon=True).start()
        ticks = 0
        purged = 0
        while not self.abortRequested():
            if self.waitForAbort(10):
                break
            ticks += 1
            if ticks % 60 == 6 and getattr(self, 'rd', None):    # V10 P2: the journal sweep, 1 min after start then every 10 min
                threading.Thread(target=self._rd_sweep, name='telescope-rd-sweep', daemon=True).start()
            if ticks % 3 == 0:
                try:
                    self._watchdog()
                except Exception as exc:
                    common.log('telegram reconnect failed: %r' % exc)
            if time.time() - purged > 86400:        # 3.3: expired cache rows are removed once a day
                purged = time.time()
                try:
                    self.cache.purge_expired()
                except Exception as exc:
                    common.log('cache purge failed: %r' % exc)
        # 3.3.5: Kodi gives a service 5 s to end and then waits for its threads all the same. The connections of
        # the players are closed first (a background reader - the subtitle server's ffmpeg - went on pulling the
        # film for minutes after "quit", and Kodi's process never ended), then Telegram gets 3 s to say goodbye.
        common.log('exit: abort seen, shutting down', xbmc.LOGINFO)
        if self.app:
            try:
                self.app.shutdown()
            except Exception as exc:
                common.log('shutdown: %r' % exc)
        if self.tg:
            self.tg.stop(3)
        # 4.0.2: the workers of the search pool wait on a queue for ever - they are told to go
        pool = getattr(self.finder, '_pool', None)
        if pool is not None:
            try:
                pool.shutdown(wait=False)
            except Exception:
                pass
        self._threads_left('after shutdown')

    def _rd_sweep(self):
        try:
            n = self.rd.sweep()
            if n:
                common.log('rd: journal sweep deleted %d torrent(s) this device had added' % n)
        except Exception as exc:
            common.log('rd: journal sweep failed: %s' % type(exc).__name__)

    def _threads_left(self, when):
        """what is still running in this script when it ends (Kodi waits for every thread): one log line each"""
        try:
            import sys
            import traceback
            me = threading.current_thread()
            frames = sys._current_frames()
            for th in threading.enumerate():
                if th is me or th.name in ('telescope-tg', 'telescope-http') or th.name.startswith('Dummy'):
                    continue
                st = traceback.extract_stack(frames.get(th.ident))[-3:] if th.ident in frames else []
                common.log('exit (%s): thread %s daemon=%s at %s' % (when, th.name, th.daemon, ' < '.join(
                    '%s:%d %s' % (os.path.basename(f.filename), f.lineno, f.name) for f in reversed(st))), xbmc.LOGINFO)
        except Exception as exc:
            common.log('exit: %r' % exc)

    # ------------------------------------------------------------------ RPC
    def _state(self, st):
        """6.5.1: ONE word for where the Telegram engine stands, derived from what is known right now (nothing is
        stored): starting | no_deps | not_configured | connecting | connected_unauth | authorized | error"""
        if not self._started.is_set() or self._restarting:
            return 'starting'
        if not self.deps_ok:
            return 'no_deps'
        if not self.tg:
            return 'not_configured' if (self.tg_error or 'not_configured') == 'not_configured' else 'error'
        if st.get('authorized'):
            return 'authorized'
        if st.get('connected'):
            return 'error' if (self.tg_error and not st.get('stale')) else 'connected_unauth'
        if 'connected' not in st:                # Telegram has not answered once since this client was started
            return 'error'
        return 'connecting'

    def _need_tg(self):
        if self._restarting:                     # 6.5.1: mid-restart self.tg is None - that is not 'not configured'
            raise RuntimeError('service_starting')
        if not self.deps_ok:                     # a failed first-run download is retried on demand
            with self._restart():
                self._deps()
                if self.deps_ok:
                    self._start_tg()
                    self._build()
        if not self.tg:
            raise RuntimeError(self.tg_error or 'not_configured')
        return self.tg

    def rpc(self, method, p):
        if method == 'ping':
            return {'ok': True}
        if method != 'status' and not self._started.is_set():
            # 3.3: the server answers while Telegram is still being connected: a call waits for the start instead
            # of failing with "not configured"; the plugin repeats a call that got 'service_starting'
            if not self._started.wait(15):
                raise RuntimeError('service_starting')
        if method == 'status':
            st = {'deps': self.deps_ok, 'error': self.tg_error, 'crypto': '%s, %s MB/s%s' % (aesfast.impl_name(), aesfast.bench(),
                                               (' (%s)' % aesfast.note()) if aesfast.note() else ''),
                  'versions': deps.versions(), 'ai': bool(self.ai), 'tmdb': bool(self.s['tmdb_key'])}
            tg = self.tg
            if tg:
                try:
                    live = tg.run(tg.status(), 20)
                    st.update(live)
                    if self.tg is tg:
                        self._last_tg_status = dict(live)
                except Exception as exc:
                    # 6.5.1: str() of a futures TimeoutError is '' - the answer had no account and no error, so a
                    # logged-in viewer was shown the login screen (and the sync stopped). A slow Telegram now
                    # answers with what was last known, marked stale.
                    st.update(self._last_tg_status or {})
                    st['error'] = ('%s: %s' % (type(exc).__name__, exc)) if str(exc) else 'timeout'
                    st['stale'] = True
            st['state'] = self._state(st)
            if self.finder:
                st['telemedia_bridge'] = self.finder.bridge_ok()
                st['cover'] = self.finder.cover_status()
                st['pool'] = self.finder.pool_status()
                st['stremio_servers'] = len(self.finder.servers.bases) if self.finder.servers else 0
            st['stream'] = {'speed': int(self.app.store.speed()), 'cached_mb': self.app.store.size // 1048576,
                            'hits': self.app.store.stats['hits'], 'miss': self.app.store.stats['miss'],
                            'inflight': len(self.app.store.inflight), 'readers': len(self.app.store.positions)}
            if self.tg:
                try:
                    st['pace'] = self.tg.pace_info()        # 3.3.5: what is on the wire / waiting right now
                except Exception:
                    pass
            return st
        if method == 'reinstall_deps':
            with self._restart():
                deps.ensure(force=True)
                self._deps()
                self._start_tg()
                self._build()
            return True
        if method.startswith('rd_'):                     # 3.3.4: Real-Debrid
            if not getattr(self, 'rd', None):
                self._build()
            rd = self.rd
            if method == 'rd_status':
                if not rd.token:
                    return {'logged_in': False}
                try:
                    return dict(rd.user(fresh=bool(p.get('fresh'))), logged_in=True)
                except Exception as exc:
                    return {'logged_in': True, 'error': str(exc)}
            if method == 'rd_device_start':
                return rd.device_start()
            if method == 'rd_device_poll':
                return {'ok': rd.device_poll(p['device_code'])}
            if method == 'rd_logout':
                return rd.logout()
            if method == 'rd_resolve':
                rd.precheck_cancel()             # 7.1.1: a row is played - no new pre-verify adds
                return {'url': rd.resolve(p['cand'], p.get('want'))}
            if method == 'rd_cancel':            # V10 P2: the plugin gave up on the press - stop and delete what it added
                return rd.cancel()
            if method == 'rd_second':            # V10 P6: the next link, while the pressed one gives no byte
                return rd.second(p.get('cand') or {}, p.get('want'))
            if method == 'rd_forget':            # 6.7.5: Kodi could not play the resolved link - not served again
                return rd.forget(p.get('cand') or {})
            raise RuntimeError('unknown method %s' % method)
        if method == 'svc_check':                        # 4.0.4: the services screen asks whether a helper answers
            if not getattr(self, 'rd', None):
                self._build()
            if p.get('name') == 'stremthru':
                if not self.st.base:
                    return {'ok': None, 'detail': 'off'}
                ok, detail = self.st.health()
                return {'ok': bool(ok) and bool(self.rd.token), 'detail': detail if self.rd.token else 'no Real-Debrid login'}
            if p.get('name') == 'opensubs':
                ok, detail = self.osub.check_key()
                return {'ok': ok, 'detail': detail}
            raise RuntimeError('unknown service')
        if method.startswith('cloud_') or method == 'send_saved':  # 4.0.4: the setup kept in the account's Saved Messages
            return self._cloud(method, p)
        if method == 'config_export':
            return self.config_export(p.get('password') or '')
        if method == 'aio_save':                 # 5.2: All in one from Kodi - this device's settings MERGED into the vault
            import base64
            from . import aio, configio
            name, pw = p.get('name') or '', p.get('password') or ''
            if not aio.ok_input(name, pw):
                raise RuntimeError('aio_short')
            seal = aio.keys(name, pw)[1]
            mine = configio.unpack(base64.b64decode(self.config_export(seal)['data']), seal)
            settings, files, extra = dict(mine[0]), dict(mine[1]), dict(mine[2])
            try:                                 # what the site / an app saved there before (users, lists, its keys) is kept
                old_s, old_f, old_x, _h = configio.unpack(aio.fetch(name, pw)[0], seal)
                settings = dict(old_s, **{k: v for k, v in settings.items() if v not in ('', None)})
                web = dict(old_x.get('web') or {}, **(extra.get('web') or {}))
                extra = dict(old_x, **extra)
                if web:
                    extra['web'] = web
                files = dict(old_f, **files)
            except aio.AioError as exc:
                if str(exc) != 'none':
                    raise RuntimeError('aio_' + str(exc))
            try:
                aio.store(name, pw, configio.pack(settings, files, seal, extra))
            except aio.AioError as exc:
                raise RuntimeError('aio_' + str(exc))
            return {'ok': True}
        if method == 'aio_connect':              # 5.1: All in one (aio.py) - the vault, opened and imported like a file
            import base64
            from . import aio
            try:
                blob, seal = aio.fetch(p.get('name') or '', p.get('password') or '')
            except aio.AioError as exc:
                raise RuntimeError('aio_' + str(exc))
            return self.config_import(base64.b64encode(blob).decode('ascii'), seal)
        if method == 'config_import':
            return self.config_import(p['data'], p.get('password') or '')
        if method == 'clear_cache':
            self.cache.purge(p.get('prefix'))
            return True
        if method == 'ai_test':
            if not self.ai:
                return {'ok': False, 'error': 'no key'}
            res = self.ai.test()                   # 6.7: {'gemini': (ok, model|error), 'claude': ...}
            return {'ok': all(v[0] for v in res.values()), 'model': self.ai.model,
                    'providers': {k: {'ok': v[0], 'detail': v[1]} for k, v in res.items()}}
        if method == 'ai_search':
            if not self.ai:
                raise RuntimeError('no AI key (Gemini or Claude)')
            return self.ai.smart_search(p['text'])

        if method in ('drive_open', 'drive_list', 'drive_keep', 'drive_ms'):
            return self._drive_rpc(method, p)
        if method in ('find_start', 'find_status', 'find_cancel', 'chiko_chats', 'chiko_browse',
                      'bot_list', 'bot_mark', 'bot_ask', 'bot_wake', 'pool_list', 'similar', 'discover'):
            if not self.finder:
                self._build()
            if method == 'find_start':
                return self.finder.start(p['target'])
            if method == 'find_status':
                job = self.finder.jobs.get(p['job'])
                if not job:
                    raise RuntimeError('unknown job')
                return job.as_dict()
            if method == 'find_cancel':
                job = self.finder.jobs.get(p['job'])
                if job:
                    job.cancel = True
                return True
            if method == 'chiko_chats':
                return self.finder.chiko_chats(refresh=bool(p.get('refresh')))
            if method == 'bot_mark':             # 3.3.3
                return self.finder.bot_mark(p.get('bot'), p.get('on'), p.get('title') or '', p.get('username') or '',
                                            p.get('id'))
            if method == 'bot_wake':
                return self.finder.bot_wake(p['bot'])
            if method in ('bot_list', 'bot_ask', 'similar', 'discover', 'pool_list'):
                tg = self._need_tg()
                if self.finder.tg is not tg:
                    self._build()
                if method == 'pool_list':
                    return self.finder.pool_list()
                if method == 'bot_list':
                    if p.get('refresh') and self.s.get('bot_auto'):
                        self.finder.auto_bots(refresh=True)
                    return self.finder.bot_list()
                if method == 'bot_ask':
                    return self.finder.bot_ask(p['bot'], p['query'], p.get('timeout'))
                if method == 'discover':
                    q = p['query']
                    return tg.run(tg.discover(q if isinstance(q, list) else [q]), 60)
                chats = p.get('chats')
                if not chats:                    # "similar to my channels": the account's own broadcast channels
                    mine = [d for d in tg.run(tg.dialogs(0, False), 90) if d.get('kind') == 'channel']
                    chats = [d['id'] for d in mine[:8]]
                return tg.run(tg.similar(chats), 90)
            if method == 'chiko_browse':
                if p.get('backend') == 'telemedia':
                    items = self.finder.bridge.chat_messages(int(p['chat_id']), p.get('query') or '',
                                                             int(p.get('offset') or 0), 50)
                    items.sort(key=lambda c: -int(c['msg_id']))
                    nxt = items[-1]['msg_id'] if len(items) >= 25 else 0
                    return {'items': items, 'next': nxt}
                tg = self._need_tg()
                return tg.run(tg.chat_videos(p['chat_id'], int(p.get('offset') or 0), 50, p.get('query')), 60)

        if method == 'warm':                     # 6.7.5 (D3): the file's first and last chunks, before it is pressed
            return self._warm(p.get('chat'), p.get('msg'))
        if method == 'raw_search' and not (self.tg and getattr(self.tg, 'me', None)) and self.finder and self.finder.bridge_ok():
            return self.finder.bridge.search(p['query'], int(p.get('limit', 60)))
        tg = self._need_tg()
        t = 60
        simple = {
            'send_code': lambda: tg.send_code(p['phone'], bool(p.get('again'))),
            'resend_code': lambda: tg.resend_code(),
            'sign_in': lambda: tg.sign_in(p['code']),
            'sign_in_password': lambda: tg.sign_in_password(p['password']),
            'qr_start': lambda: self._qr_start_linked(tg),
            'qr_wait': lambda: tg.qr_wait(p.get('timeout', 4)),
            'qr_accept': lambda: tg.qr_accept(p.get('token')),          # 4.2: device pairing
            'qr_check': lambda: tg.qr_check(),
            'qr_cancel': lambda: tg.qr_cancel(),                         # 6.5.1: the login window was closed
            'logout': lambda: tg.logout(),
            'dialogs': lambda: tg.dialogs(p.get('limit', 0)),      # 0 = every chat, main list + archive (300 hid old archived sources)
            'chat_videos': lambda: tg.chat_videos(p['chat_id'], int(p.get('offset', 0)), int(p.get('limit', 50)),
                                                  p.get('query')),
            'join': lambda: tg.join(p['link']),
            'leave': lambda: tg.leave(int(p['chat_id'])),
            'raw_search': lambda: tg.search(p['query'], limit=int(p.get('limit', 60))),
            'file_info': lambda: tg.file_info(int(p['chat_id']), int(p['msg_id'])),
        }
        if method in simple:
            res = tg.run(simple[method](), t)
            if method == 'raw_search':
                for c in res:
                    c.pop('parsed', None)
            if method in ('sign_in', 'sign_in_password', 'qr_wait', 'qr_check') and isinstance(res, dict) and res.get('ok'):
                self._build()
            if method in ('qr_wait', 'qr_check') and isinstance(res, dict) and res.get('url'):
                # 6.5.1: a login token lives ~30 s and only the first one went to the household mailbox, so the
                # automatic approval worked for the first half minute of the 3-minute window only
                self._link_post(tg)
            return res
        raise RuntimeError('unknown method %s' % method)


def run():
    Service().run()
