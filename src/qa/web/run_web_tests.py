# -*- coding: utf-8 -*-
"""Every test of the web version (BN Stream Web / TeleNova Web), in one go:

  python src/qa/web/run_web_tests.py

  1. gen_fixtures.py   the build's own syncdoc.py / configio.py produce documents and sealed files
  2. t_web.js          web/syncdoc.js merges the same inputs to byte-identical text; web/sealed.js opens the sealed
                       files and seals new ones
  3. check_repack.py   the build's code opens what the browser code sealed
  4. t_store.js        users, history, favourites, search history and the sync loop of the browser (no network)
  5. t_mixed.py        the build's real loop (autosync.cycle) and the browser's loop on one account: same result,
                       no write when nothing changed
  6. static checks     channels_il.json is what gen_channels.py makes of livefail.py; every text exists in he / en / ru;
  4b. t_twins.js       6.2.0: twins.js codecs and the settings side of the browser's sync loop (join rule, no session)
  4c. 6.7.5            t_perf (start timing), t_sniff, t_engine_pick, t_tg_first, t_rd_poll, t_nativeplay, t_embed,
                       t_noexternal (R3: nothing plays outside the app - no new window, no other player)
  4d. 6.7.6            t_groups (results by source: Telegram, Real-Debrid, YouTube, the rest, Dailymotion last;
                       three links per source and "show N more"; Dailymotion hidden without a Player ID)
                       the service worker caches every local file the page loads

Needs Python 3 and Node 18+ (WebCrypto). fflate (the zlib / zip library the page loads from jsDelivr) is fetched once
into the temp folder and checked against the same hash the page pins. Ends with WEB TESTS OK; exit code 1 otherwise."""
import hashlib, io, json, os, re, shutil, subprocess, sys, tempfile, urllib.request

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.normpath(os.path.join(HERE, '..', '..', '..', 'web'))
FFLATE_URL = 'https://cdn.jsdelivr.net/npm/fflate@0.8.2/umd/index.js'
FFLATE_SHA256 = 'c3b34f2e9f5e74d4d7d64e01cac7a0c01954c6c406414d42185c7b53d6875ddf'
bad = []


def fflate():
    """the pinned library, cached in the temp folder"""
    path = os.path.join(tempfile.gettempdir(), 'telenova-web-tests', 'fflate-0.8.2.umd.js')
    ok = lambda: os.path.exists(path) and hashlib.sha256(open(path, 'rb').read()).hexdigest() == FFLATE_SHA256
    if not ok():
        os.makedirs(os.path.dirname(path), exist_ok=True)
        req = urllib.request.Request(FFLATE_URL, headers={'User-Agent': 'web-tests'})
        with urllib.request.urlopen(req, timeout=60) as r, open(path, 'wb') as f:
            f.write(r.read())
        if not ok():
            raise SystemExit('FAIL fflate: the downloaded file does not match the pinned hash')
    return path


def run(what, cmd, quiet=False):
    print('--- %s' % what)
    # 11.13.0: a test that never ends (a timer or a server left open) hung the whole run with no verdict: it now fails
    # after 10 minutes. A test that printed a FAIL line but exited 0 was counted as passed (and quiet hid the line).
    try:
        p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=600)
        text, code = p.stdout.decode('utf-8', 'replace').rstrip(), p.returncode
    except subprocess.TimeoutExpired as e:
        text, code = ((e.stdout or b'').decode('utf-8', 'replace') + '\nFAIL: no end after 600 s').strip(), 124
    if not code and re.search(r'^FAIL\b', text, re.M):     # (indented FAIL rows are a checker's own test data)
        text, code = text + '\nFAIL: exit code 0, but the test printed FAIL lines', 1
    if text:
        # quiet: the last line only (these tests print one line per check), everything when it failed
        print(text if (code or not quiet) else text.splitlines()[-1])
    if code:
        bad.append(what)
    return code == 0


def static_checks():
    print('--- static checks')
    n0 = len(bad)
    # the channel table is the build's
    sys.path.insert(0, HERE)
    import gen_channels
    want = gen_channels.build()
    try:
        with open(os.path.join(WEB, 'channels_il.json'), encoding='utf-8') as f:
            have = json.load(f)
    except (OSError, ValueError):
        have = None
    if have != want:
        bad.append('web/channels_il.json is not what gen_channels.py makes of livefail.py - run gen_channels.py')
    # every text in three languages (the L / X tables of app.js: each language block must have the same keys)
    node = shutil.which('node')
    probe = subprocess.run([node, os.path.join(HERE, 't_texts.js')], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    out = probe.stdout.decode('utf-8', 'replace').strip()
    if probe.returncode:
        bad.append('texts: ' + out)
    else:
        print(out)
    # the service worker's shell list covers every local file index.html and the scripts load
    with open(os.path.join(WEB, 'sw.js'), encoding='utf-8') as f:
        sw = f.read()
    with open(os.path.join(WEB, 'index.html'), encoding='utf-8') as f:
        index = f.read()
    shell = set(re.findall(r"'([^']+)'", re.search(r'const SHELL = \[(.*?)\];', sw, re.S).group(1)))
    # 6.7.5: a file in the tolerant MODULES list is cached too (each on its own, a missing one does not fail the install)
    mods = re.search(r'const MODULES = \[(.*?)\];', sw, re.S)
    tolerant = set(re.findall(r"'([^']+)'", mods.group(1))) if mods else set()
    local = set(m for m in re.findall(r'(?:src|href)="([^"#:]+)"', index) if not m.startswith('//'))
    app = ''
    for name in ('app.js', 'tg.js'):
        with open(os.path.join(WEB, name), encoding='utf-8') as f:
            app += f.read()
    local |= set(re.findall(r"'((?:vendor/)?[\w.-]+\.(?:js|json))'", app))
    local -= {'sw.js'}                                # (the service worker itself)
    vendor = set(n for n in local if n.startswith('vendor/'))      # fetched only by a viewer who connects Telegram: not part of the offline shell
    for name in sorted(local):
        if not os.path.exists(os.path.join(WEB, name)):
            bad.append('the page refers to %s, which does not exist' % name)
        elif name not in shell and name not in tolerant and name not in vendor:
            bad.append('sw.js does not cache %s: the app would not open offline' % name)
    if 'Content-Security-Policy' not in index:
        bad.append('index.html has no Content-Security-Policy')
    for m in re.finditer(r'<script[^>]+src="(https://[^"]+)"[^>]*>', index):
        if 'integrity="sha384-' not in m.group(0) or not re.search(r'@\d+\.\d+\.\d+/', m.group(1)):
            bad.append('a CDN script without a pinned version and hash: %s' % m.group(1))
    print('static checks: %d local files, %s' % (len(local), 'ok' if len(bad) == n0 else 'PROBLEMS'))


def main():
    node = shutil.which('node')
    if not node:
        raise SystemExit('FAIL node is not installed')
    os.environ.setdefault('PYTHON', sys.executable)   # 11.13.0: t_transfer_kodi.js starts the Kodi peer with $PYTHON (no 'python' on macOS)
    tmp = tempfile.mkdtemp(prefix='tn_web_')
    try:
        lib = fflate()
        if run('fixtures from the build (Python)', [sys.executable, os.path.join(HERE, 'gen_fixtures.py'), tmp]):
            if run('syncdoc.js + sealed.js against them (Node)', [node, os.path.join(HERE, 't_web.js'), tmp, lib]):
                run('the build opens what the browser sealed (Python)', [sys.executable, os.path.join(HERE, 'check_repack.py'), tmp])
        run('users, lists and the sync loop in the browser (Node)', [node, os.path.join(HERE, 't_store.js'), lib])
        run('Kodi devices and browsers on one account (Python + Node)', [sys.executable, os.path.join(HERE, 't_mixed.py')])
        # 4.3.0: the module tests (pure parts, fake DOM) and the helper Worker's own test ran only by hand before
        for name in ('t_matcher', 't_sources', 't_search_stream', 't_search_quality', 't_srt', 't_texts', 't_tgsearch', 't_srccheck', 't_tgcover', 't_tgpool', 't_content', 't_live', 't_playback', 't_shell', 't_device', 't_applink', 't_compat', 't_compat_sound', 'undef_web', 't_tglink', 't_tglogin', 't_tgphone', 't_aio',
                     't_player', 't_failover', 't_player_dom', 't_twins', 't_ai', 't_gemini', 't_web65', 't_sw', 't_progress', 't_watch', 't_i18n_watch',
                     # 6.7.5: start timing, file-type sniffing, engine choice, Telegram first part, RD polling, the app
                     # shells' player bridge, the YouTube / Dailymotion embeds, and "nothing plays outside the app" (R3)
                     't_perf', 't_perf_debug', 't_sniff', 't_engine_pick', 't_asia_ai', 't_ios_rank','t_tg_first', 't_tg_aiflood', 't_tg_aipressure', 't_ai_onehold', 't_ai_matrix', 't_rd_poll', 't_nativeplay', 't_embed', 't_dmstream', 't_noexternal',
                     # 6.7.6: results grouped by source in a fixed order, three links per source, Dailymotion last
                     't_groups', 't_hubgroups',
                     # 7.0: AI subtitle engine, sound reader, track resolver + pre-roll gate, translation library, key rotation, end-to-end
                     't_subengine', 't_audiofetch', 't_audiofetch_wasm', 't_ai_anysource', 't_ai_942', 't_ai_ios', 't_airesolve', 't_preroll', 't_tmlib', 't_aikeys', 't_ai_e2e',
                     # 7.1: start within 5 s, Transfer & Sync, Users owner lock, and the cross-impact checks between them
                     't_faststart', 't_scout', 't_transfer', 't_users_acl', 't_cross701',
                     # 7.0.2: RD verdicts + link eval, subtitle sync, shared infra (net / clock / kv / Telegram line), cross-impact
                     't_rdv', 't_rd_press', 't_linkeval', 't_subsync', 't_next1117', 't_vpn1118', 't_netsched', 't_clock', 't_kv', 't_tgline', 't_cross702',
                     # 7.0.3: A AI search, R resilience, M My sources
                     't_aisearch', 't_imgnorm', 't_searchui', 't_safe', 't_faults', 't_mysources', 't_drives', 't_gdrive_device', 't_gdrive_signin', 't_srcstat', 't_iptv_inputs', 't_mysrc_detect', 't_mysrc_fix71', 't_mysrc_registry', 't_leftovers703', 't_cross703', 't_fixes703',
                     # 7.1.1: RD pre-check of the top 3 rows (owner decision 03/12) + V7.1 leftovers
                     't_v711',
                     # 7.1.2: no automatic move to an uncached RD row, click confirm, verified mark
                     't_v712',
                     # 7.2 (4יב): torrent rows from the owner's own sources on this device's engine (mock engine / TorrServer)
                     't_torrent',
                     # V8 (4יג): skip intro / recap / next episode
                     't_skipintro', 't_introfp', 't_introwire', 't_introcert',
                     # V8: themes, help, cross-impact
                     't_theme', 't_help', 't_cross800',
                     # 8.0.1: YouTube x AI text path x resume, themes x player, Asian rows, phone tab bar
                     't_cross801',
                     # V9.0 (4יד): sleep watch (detector, prompt gate, replay corpus, Worker /sleep mailbox)
                     't_sleep', 't_sleepcore', 't_cross900',
                     # V9.4: open metadata index client (#/browse) and System stats + credits
                     't_metaindex', 't_stats', 't_cross940',
                     # 9.4.1: Global catalogue switches, full System data lists, sheet, iPhone endless lists
                     't_v941',
                     # 9.4.9 (stabilisation plan): Device check (#/devcheck) and the local fault log (#/faults)
                     't_devcheck', 't_faultlog', 't_archscan',
                     # 9.5: the "fell asleep here" marks sync (web <-> Kodi, byte for byte + the cross rounds)
                     't_sleepsync', 't_phone_remote', 't_phone_remote_agent',
                     # 11.4.4: the remote log (web journal, warnings, Send, wiring)
                     't_remotelog'):
            run('%s.js (Node)' % name, [node, os.path.join(HERE, name + '.js')], quiet=True)
        # V10 P0: the link benchmark's mock (orphans count, HLS / own source / archive rows) + the two new timing marks
        run('t_v10_bench.js (Node)', [node, os.path.join(HERE, 't_v10_bench.js')], quiet=True)
        # V9.0 (4יד): the Kodi twin of web/sleepcore.js replays the same traces + vectors
        run('sleep detector twin (Python)', [sys.executable, os.path.join(HERE, '..', 't_sleepcore.py')], quiet=True)
        run('sleep marks sync, Kodi side (Python)', [sys.executable, os.path.join(HERE, '..', 't_sleepsync.py')], quiet=True)
        # V10 U1: the design tokens (web/tokens.css is generated, inert until data-ui="v10") and their generator
        run('t_tokens.js (Node)', [node, os.path.join(HERE, 't_tokens.js')], quiet=True)
        run('design token generator (Python)', [sys.executable, os.path.join(HERE, '..', 't_tokens.py')], quiet=True)
        # V10 U2: the new shell behind the flag ui_v10 (6-entry menu, PLAN 7b "nothing is lost", Home deck / chips)
        run('t_v10.js (Node)', [node, os.path.join(HERE, 't_v10.js')], quiet=True)
        # the cinema look (cinema.js / cinema.css): logo and picture choice, logo plates, old engines and weak devices
        run('t_cinema.js (Node)', [node, os.path.join(HERE, 't_cinema.js')], quiet=True)
        # 12.0: share, upcoming episodes, reminders, the app's menu row and the two app bridges behind them
        run('t_appkit.js (Node)', [node, os.path.join(HERE, 't_appkit.js')], quiet=True)
        # 11.5: Home Assistant - tiles core and the user-name sign-in / discovery / Smart home bar entry
        run('t_ha.js (Node)', [node, os.path.join(HERE, 't_ha.js')], quiet=True)
        run('t_ha_login.js (Node)', [node, os.path.join(HERE, 't_ha_login.js')], quiet=True)
        run('t_freevid.js (Node)', [node, os.path.join(HERE, 't_freevid.js')], quiet=True)
        run('t_changelog.js (Node)', [node, os.path.join(HERE, 't_changelog.js')], quiet=True)
        run('t_one_version.js (Node)', [node, os.path.join(HERE, 't_one_version.js')], quiet=True)
        run('t_ha_page.js (Node)', [node, os.path.join(HERE, 't_ha_page.js')], quiet=True)
        run('t_ha_design.js (Node)', [node, os.path.join(HERE, 't_ha_design.js')], quiet=True)
        run('t_remote_focus.js (Node)', [node, os.path.join(HERE, 't_remote_focus.js')], quiet=True)
        run('t_link_subs116.js (Node)', [node, os.path.join(HERE, 't_link_subs116.js')], quiet=True)
        run('t_ai_countdown.js (Node)', [node, os.path.join(HERE, 't_ai_countdown.js')], quiet=True)
        run('t_marks.js (Node)', [node, os.path.join(HERE, 't_marks.js')], quiet=True)
        run('t_subreuse.js (Node)', [node, os.path.join(HERE, 't_subreuse.js')], quiet=True)
        run('t_heb_embedded.js (Node)', [node, os.path.join(HERE, 't_heb_embedded.js')], quiet=True)
        run('t_tmem.js (Node)', [node, os.path.join(HERE, 't_tmem.js')], quiet=True)
        run('t_player_1160.js (Node)', [node, os.path.join(HERE, 't_player_1160.js')], quiet=True)
        run('t_search_audit116.js (Node)', [node, os.path.join(HERE, 't_search_audit116.js')], quiet=True)
        # 11.7.0: audit rounds 5-8
        run('t_aisubs_tv.js (Node)', [node, os.path.join(HERE, 't_aisubs_tv.js')], quiet=True)
        run('t_android_r5.js (Node)', [node, os.path.join(HERE, 't_android_r5.js')], quiet=True)
        run('t_matcher_lb.js (Node)', [node, os.path.join(HERE, 't_matcher_lb.js')], quiet=True)
        run('t_oldengine.js (Node)', [node, os.path.join(HERE, 't_oldengine.js')], quiet=True)
        # 23/12: Apple engines (iOS 15 / macOS 12 WebKit, iPad's desktop user agent, the apps' bridges)
        run('t_apple_compat.js (Node)', [node, os.path.join(HERE, 't_apple_compat.js')], quiet=True)
        run('t_nav117.js (Node)', [node, os.path.join(HERE, 't_nav117.js')], quiet=True)
        run('t_store1170.js (Node)', [node, os.path.join(HERE, 't_store1170.js')], quiet=True)
        # 11.8.0: audit rounds 9-12
        run('t_gramjs_nlb.js (Node)', [node, os.path.join(HERE, 't_gramjs_nlb.js')], quiet=True)
        run('t_gramjs_orphan.js (Node)', [node, os.path.join(HERE, 't_gramjs_orphan.js')], quiet=True)      # 11.17.1
        run('t_content118.js (Node)', [node, os.path.join(HERE, 't_content118.js')], quiet=True)
        run('t_marks_sync.js (Node)', [node, os.path.join(HERE, 't_marks_sync.js')], quiet=True)
        run('t_perf118.js (Node)', [node, os.path.join(HERE, 't_perf118.js')], quiet=True)
        run('t_regress118.js (Node)', [node, os.path.join(HERE, 't_regress118.js')], quiet=True)
        run('one xbmc.Monitor per add-on (Python)', [sys.executable, os.path.join(HERE, '..', 't_one_monitor.py')], quiet=True)
        run('menu texts (Python)', [sys.executable, os.path.join(HERE, '..', 't_menutext.py')], quiet=True)
        # 11.8.1: owner answers (marked Home row, unaired episodes, History to Drive, per-user Drive folder)
        run('t_marks1181.js (Node)', [node, os.path.join(HERE, 't_marks1181.js')], quiet=True)
        run('t_unaired.js (Node)', [node, os.path.join(HERE, 't_unaired.js')], quiet=True)
        run('t_drive_layout.js (Node)', [node, os.path.join(HERE, 't_drive_layout.js')], quiet=True)
        run('unaired, Kodi side (Python)', [sys.executable, os.path.join(HERE, '..', 't_unaired_kodi.py')], quiet=True)
        run('Drive layout, Kodi side (Python)', [sys.executable, os.path.join(HERE, '..', 't_drive_layout.py')], quiet=True)
        # 11.9.0: QA rounds 1-4
        run('t_search119.js (Node)', [node, os.path.join(HERE, 't_search119.js')], quiet=True)
        run('t_player_1190.js (Node)', [node, os.path.join(HERE, 't_player_1190.js')], quiet=True)
        run('t_users_data119.js (Node)', [node, os.path.join(HERE, 't_users_data119.js')], quiet=True)
        run('Kodi routes and play names (Python)', [sys.executable, os.path.join(HERE, '..', 't_nova_routes.py')], quiet=True)
        run('search quality, Kodi side (Python)', [sys.executable, os.path.join(HERE, '..', 't_search_quality.py')], quiet=True)
        run('Kodi compatibility and wizard (Python)', [sys.executable, os.path.join(HERE, '..', 't_kodi_compat.py')], quiet=True)
        # 11.10.0: QA rounds 5-8
        run('t_i18n_a11y_1110.js (Node)', [node, os.path.join(HERE, 't_i18n_a11y_1110.js')], quiet=True)
        run('t_android_1110.js (Node)', [node, os.path.join(HERE, 't_android_1110.js')], quiet=True)
        run('t_apple_1110.js (Node)', [node, os.path.join(HERE, 't_apple_1110.js')], quiet=True)
        run('Android CI network verdict (Python)', [sys.executable, os.path.join(HERE, '..', 't_android_ci_net.py')], quiet=True)
        run('Telegram sign-in, Kodi side (Python)', [sys.executable, os.path.join(HERE, '..', 't_tgauth.py')], quiet=True)
        # 11.11.0: QA rounds 9-12
        run('t_debrid_1111.js (Node)', [node, os.path.join(HERE, 't_debrid_1111.js')], quiet=True)
        run('t_content1111.js (Node)', [node, os.path.join(HERE, 't_content1111.js')], quiet=True)
        run('t_update_1111.js (Node)', [node, os.path.join(HERE, 't_update_1111.js')], quiet=True)
        # 11.12.0: QA rounds 13-16
        run('t_security_1112.js (Node)', [node, os.path.join(HERE, 't_security_1112.js')], quiet=True)
        run('t_perf_1112.js (Node)', [node, os.path.join(HERE, 't_perf_1112.js')], quiet=True)
        # 24.12: the service worker asks the site's version once per start (cache first while it is this version)
        run('t_perf_2412.js (Node)', [node, os.path.join(HERE, 't_perf_2412.js')], quiet=True)
        # 24/12 (owner: "Cloudflare Worker"): AI subtitles through the helper Worker instead of the PC - the client's
        # routes and order (worker/test.mjs holds the Worker's own routes), and the shared translation library layer
        run('t_worker_ai_2412.js (Node)', [node, os.path.join(HERE, 't_worker_ai_2412.js')], quiet=True)
        run('t_tlib_2412.js (Node)', [node, os.path.join(HERE, 't_tlib_2412.js')], quiet=True)
        # 24/12: the free-text search page grouped (titles first as rich cards, single files last and closed)
        run('t_search_groups_2412.js (Node + Chromium)', [node, os.path.join(HERE, 't_search_groups_2412.js')], quiet=True)
        run('t_settings_1112.js (Node)', [node, os.path.join(HERE, 't_settings_1112.js')], quiet=True)
        run('t_home_ai_1112.js (Node)', [node, os.path.join(HERE, 't_home_ai_1112.js')], quiet=True)
        run('security, Kodi side (Python)', [sys.executable, os.path.join(HERE, '..', 't_security_1112.py')], quiet=True)
        run('picture decoding speed, Kodi side (Python)', [sys.executable, os.path.join(HERE, '..', 't_perf_kodi_1112.py')], quiet=True)
        run('settings and help, Kodi side (Python)', [sys.executable, os.path.join(HERE, '..', 't_settings_kodi_1112.py')], quiet=True)
        # 11.13.0: QA rounds 17-20
        run('t_net_1113.js (Node)', [node, os.path.join(HERE, 't_net_1113.js')], quiet=True)
        run('t_regress_1113.js (Node)', [node, os.path.join(HERE, 't_regress_1113.js')], quiet=True)
        run('t_suite_1113.js (Node)', [node, os.path.join(HERE, 't_suite_1113.js')], quiet=True)
        run('Kodi side, round 17 (Python)', [sys.executable, os.path.join(HERE, '..', 't_kodi_1113.py')], quiet=True)
        run('install wizard failures (Python)', [sys.executable, os.path.join(HERE, '..', 't_wizard_1113.py')], quiet=True)
        # 11.14.0: the owner's answers (transfer, best card, resume point, tabs, restore, Telegram, decoders, scrolling, Kodi settings)
        for name in ('t_xfer_1114', 't_best_resume_1114', 't_linkscroll_1114', 't_restore_profile_1114', 't_tabs_1114', 't_tg_retire_1114', 't_wasm_own_1114'):
            run('%s.js (Node)' % name, [node, os.path.join(HERE, name + '.js')], quiet=True)
        run('Kodi settings wired (Python)', [sys.executable, os.path.join(HERE, '..', 't_settings_wire_1114.py')], quiet=True)
        # 11.15: Continue watching on Kodi (marks.py = web marks.js + websync marks merge, same answers; the Kodi wiring)
        run('Continue watching, Kodi side (Python + Node)', [sys.executable, os.path.join(HERE, '..', 't_marks_kodi.py')], quiet=True)
        # 11.14.1: the owner's six answers (best card rule, update prompt, unaired items)
        for name in ('t_best_1141', 't_update_prompt_1141', 't_unaired_1141'):
            run('%s.js (Node)' % name, [node, os.path.join(HERE, name + '.js')], quiet=True)
        # 11.15: screen fit - device presets, the scale of real screens, calibration (pure); then the same screens in a
        # real browser: nothing overflows (SKIPPED where no headless Chromium / playwright-core is found)
        run('t_fit.js (Node)', [node, os.path.join(HERE, 't_fit.js')], quiet=True)
        run('t_fit_browser.js (Node + Chromium)', [node, os.path.join(HERE, 't_fit_browser.js')], quiet=True)
        # 11.15: every control method (Menu key, game pad, long press, air mouse, a car knob after a touch, voice): the
        # wiring, then the same in a real browser (SKIPPED where no headless Chromium / playwright-core is found)
        run('t_input_1115.js (Node)', [node, os.path.join(HERE, 't_input_1115.js')], quiet=True)
        run('t_input_browser.js (Node + Chromium)', [node, os.path.join(HERE, 't_input_browser.js')], quiet=True)
        # 11.13.0: tests that existed and passed but that nothing ran (web twins and their Kodi sides, pure Kodi modules)
        for name in ('t_ai_hold', 't_ai_warm', 't_asia_play', 't_audio_lang', 't_freetr_subpos', 't_gdrive_late', 't_playladder',
                     't_remote_keys', 't_searchiq', 't_subs_tracks', 't_trailer', 't_web_fixes', 't_ytstream', 't_transfer_kodi'):
            run('%s.js (Node)' % name, [node, os.path.join(HERE, name + '.js')], quiet=True)
        for name in ('t_audio_lang', 't_searchiq', 't_trailer_kodi', 't_asia_kodi', 't_tgparity', 't_title_sources', 't_dmresolve',
                     't_idresolve', 't_stremthru', 't_hebrew_only', 't_hints', 't_ktuvitauth', 't_subprobe', 't_send_saved', 't_tnperfrec',
                     't_linkrun', 't_bnwin_core', 't_bnwin_routes', 't_bnwin_build', 't_bnwin_windows', 't_live_table', 't_autosync_keys',
                     't_backup_full', 't_branding', 't_config', 't_hardsub', 't_adfree', 't_exit', 't_postwait', 't_preview_build',
                     't_check_v10', 't_idanpatch', 't_iptv_merge', 't_bnseed', 't_kodi_bn_pack'):
            run('%s.py (Python)' % name, [sys.executable, os.path.join(HERE, '..', name + '.py')], quiet=True)
        # V10 P1: the link core twins on the shared vectors (identical answers in JS and Python) + the wiring of matchFile
        run('t_linkcore.js (Node)', [node, os.path.join(HERE, 't_linkcore.js')], quiet=True)
        run('t_linkmatch.js (Node)', [node, os.path.join(HERE, 't_linkmatch.js')], quiet=True)
        run('link core twin (Python)', [sys.executable, os.path.join(HERE, '..', 't_linkcore.py')], quiet=True)
        run('link core wiring, Kodi side (Python)', [sys.executable, os.path.join(HERE, '..', 't_linkmatch.py')], quiet=True)
        # V10 P10: the merged list (flag rank_v10), web and Kodi
        run('t_rankv10.js (Node)', [node, os.path.join(HERE, 't_rankv10.js')], quiet=True)
        run('merged list, Kodi side (Python)', [sys.executable, os.path.join(HERE, '..', 't_rankv10.py')], quiet=True)
        # V10 P2: the Real-Debrid journal (web rd.js / rdv.js sweep, Kodi realdebrid.py + rd_cancel)
        run('t_rd_journal.js (Node)', [node, os.path.join(HERE, 't_rd_journal.js')], quiet=True)
        run('RD journal, Kodi side (Python)', [sys.executable, os.path.join(HERE, '..', 't_rd_journal.py')], quiet=True)
        # V10 P3: the Real-Debrid state machine behind the flag rdcore (rd.js, rdv.js, realdebrid.py), budget, 429 pause
        run('t_rdcore.js (Node)', [node, os.path.join(HERE, 't_rdcore.js')], quiet=True)
        run('RD state machine wiring, Kodi side (Python)', [sys.executable, os.path.join(HERE, '..', 't_rdcore.py')], quiet=True)
        # V10 TORBOX: TorBox, the choice between two accounts, the faster torrent engines
        run('t_linklist.js (Node)', [node, os.path.join(HERE, 't_linklist.js')], quiet=True)
        run('t_linkai.js (Node)', [node, os.path.join(HERE, 't_linkai.js')], quiet=True)
        run('t_telemedia.js (Node)', [node, os.path.join(HERE, 't_telemedia.js')], quiet=True)
        run('t_torbox.js (Node)', [node, os.path.join(HERE, 't_torbox.js')], quiet=True)
        # 11.0.4: every source in link search - Telegram reach (Saved Messages, wordings, skips) and My sources title links
        run('t_tgreach.js (Node)', [node, os.path.join(HERE, 't_tgreach.js')], quiet=True)
        run('t_mysrc_links.js (Node)', [node, os.path.join(HERE, 't_mysrc_links.js')], quiet=True)
        run('t_tglinks.js (Node)', [node, os.path.join(HERE, 't_tglinks.js')], quiet=True)
        run('t_tgchat1117.js (Node)', [node, os.path.join(HERE, 't_tgchat1117.js')], quiet=True)
        run('TorBox, Kodi side (Python)', [sys.executable, os.path.join(HERE, '..', 't_torbox.py')], quiet=True)
        run('helper Worker (Node)', [node, os.path.join(WEB, '..', 'worker', 'test.mjs')], quiet=True)
        # 23/12: computers (Linux arrows no TV remote, CSS zoom in old Firefox, help print, keyboard bar in a narrow
        # window, the Windows installer's path, the PC helper's tool output in UTF-8)
        run('t_desktop_2312.js (Node)', [node, os.path.join(HERE, 't_desktop_2312.js')], quiet=True)
        # 23/12: the owner's car log (Real-Debrid start on mobile data): the AI's sound reads leave the line to a starting
        # picture, the no-sound check counts real playing time (not a resume point), the auto-sync waits for the lead
        run('t_rdstart_2312.js (Node)', [node, os.path.join(HERE, 't_rdstart_2312.js')], quiet=True)
        # 23/12 (owner): the subtitle order of the first play - the file's own Hebrew track, then a Hebrew subtitle from the
        # sources, and only then the AI (no engine, no card, no hearing before; the wait bounded at 20 s / 50 s)
        run('t_subs_order_2312.js (Node)', [node, os.path.join(HERE, 't_subs_order_2312.js')], quiet=True)
        # 23/12 (owner, TV box, the app's own player): one subtitle renderer (the page's line, the app's track off), the
        # spinner from the player's real state, the rebuffer line in the fault log, side reads never beside a starving
        # picture, the Android buffer plan / retries / Wi-Fi lock / libVLC refill (sources; BufferPlanTest on the JVM)
        run('t_nshell_stalls_2312.js (Node)', [node, os.path.join(HERE, 't_nshell_stalls_2312.js')], quiet=True)
        # 23/12 (owner): the fault log and the remote log saved as a file on every device, and copied to his Google Drive
        # (one file per device per log, written over in place) / Telegram Saved Messages (once a day, off by default)
        run('t_logsync.js (Node)', [node, os.path.join(HERE, 't_logsync.js')], quiet=True)
        # 23/12 (owner): the design pass - depth tokens (elevation, rims, radii) in v10.css, the cheap paths (lite / TV / car
        # boxes, reduced motion) without heavy effects, visible focus, car and phone touch controls >= 44 px on the real
        # screen, nothing wider than the screen (browser part SKIPPED where no headless Chromium / playwright-core is found)
        run('t_design_2312.js (Node + Chromium)', [node, os.path.join(HERE, 't_design_2312.js')], quiet=True)
        # 28/12 (owner): "a realistic look" - the realism layer in v10.css (catch-light rims, a spring lift on the TV, the
        # artwork's colour on the title card / hero scrim, grain on glass), pictures at the size their box draws (no
        # upscaled posters / backdrops, none too large), decoded then faded in; lite / TV / reduced motion stay cheap
        # (browser part SKIPPED where no headless Chromium / playwright-core is found)
        run('t_design_2812.js (Node + Chromium)', [node, os.path.join(HERE, 't_design_2812.js')], quiet=True)
        # 23/12 (owner): "how much time do you have?" between Continue watching and Favorites - one compact centred line,
        # the remote's path deck > chips > Favorites, phone / computer / car centred and inside the screen (browser part
        # SKIPPED where no headless Chromium / playwright-core is found)
        run('t_timechips_2312.js (Node + Chromium)', [node, os.path.join(HERE, 't_timechips_2312.js')], quiet=True)
        # 24/12 (owner, a photo of his car screen): Settings is one layout everywhere - the sections as a sticky side column
        # beside the open one (car, TV, phone portrait / landscape / 320 px, tablet, computer), the remote's path in the
        # column, nothing wider than the screen (browser part SKIPPED where no headless Chromium / playwright-core is found)
        run('t_settings_side_2412.js (Node + Chromium)', [node, os.path.join(HERE, 't_settings_side_2412.js')], quiet=True)
        # 24/12 (owner: the web work in the iOS / Mac apps too): the bridges' voice search, full screen with the page's
        # subtitles (iPhone), game pads owned by the app player, the cue style; the Swift player rules (track list, one
        # subtitle renderer, buf / kbps / net, reopen of a dropped line) as source checks (XCTest in CI: PlayerPolicyTests)
        run('t_ios_2412.js (Node)', [node, os.path.join(HERE, 't_ios_2412.js')], quiet=True)
        # 24/12 (owner: everything of the web version in the Android app): the shell before the page's scripts on old
        # WebViews (Chrome 69-86), the app player's track list early / on every change / no text track of its own, Menu /
        # Start / Info as the page's keys, RAM in the device profile, renderer priority / pre-raster, app version, Worker preconnect
        run('t_android_2412.js (Node)', [node, os.path.join(HERE, 't_android_2412.js')], quiet=True)
        # 11.15: the Telegram shelf (ties, a channel as a series, folders, Home rows), the live reader, what a StreamGram
        # add-on sends, and the pages themselves with a made-up account (browser part SKIPPED without Playwright)
        for name in ('t_tgshelf', 't_tglive', 't_streamgram', 't_tgshelf_browser', 't_resgroup', 't_suggest', 't_meant', 't_smart', 't_search_fast', 't_torlist', 't_addons', 't_nuvio', 't_fullscan', 't_tor_browser', 't_like_next_1182', 't_subfit_1190', 't_subfit_e2e', 't_play_e2e', 't_channel_1200', 't_filetypes_1200', 't_telemedia_browser', 't_player_zoom_1201'):
            run(name + '.js (Node)', [node, os.path.join(HERE, name + '.js')], quiet=True)
        static_checks()
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    for b in bad:
        print('FAIL', b)
    print('WEB TESTS OK' if not bad else 'WEB TESTS: %d problems' % len(bad))
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
