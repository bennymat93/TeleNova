# -*- coding: utf-8 -*-
"""One screen for every login / key, with a live test and a clear fix hint."""
import re
import time

import xbmc
import xbmcaddon
import xbmcgui
import xbmcplugin

from .common import ADDON, T, load, ui_lang, gold_item
from .kodi19 import vtag

HINTS = {
    'telegram': ('פתח כדי להתחבר לטלגרם (מספר טלפון או קוד QR). המקורות מגיעים מהערוצים והקבוצות שהצטרפת אליהם.',
                 'Open to log in to Telegram (phone number or QR code). Sources come from the channels and groups you joined.',
                 'Откройте, чтобы войти в Telegram (номер телефона или QR-код). Источники берутся из ваших каналов и групп.'),
    'rd': ('היכנס ל-real-debrid.com/device והזן את הקוד שיופיע. ודא שהמנוי בתוקף.',
           'Open real-debrid.com/device and enter the code shown. Make sure the subscription is active.',
           'Откройте real-debrid.com/device и введите показанный код. Проверьте, что подписка активна.'),
    'trakt': ('היכנס ל-trakt.tv/activate והזן את הקוד.', 'Open trakt.tv/activate and enter the code.',
              'Откройте trakt.tv/activate и введите код.'),
    'tmdb': ('אופציונלי. מפתח חינמי ב-themoviedb.org/settings/api', 'Optional. Free key at themoviedb.org/settings/api',
             'Необязательно. Бесплатный ключ: themoviedb.org/settings/api'),
    'gemini': ('אופציונלי. מפתח חינמי ב-aistudio.google.com. בלעדיו התרגום ימשיך בשרת המקומי.',
               'Optional. Free key at aistudio.google.com. Without it translation continues via the local server.',
               'Необязательно. Бесплатный ключ: aistudio.google.com. Без него перевод идёт через локальный сервер.'),
    'claude': ('אופציונלי. מפתח בתשלום ב-console.anthropic.com. מתרגם כתוביות טקסט בזמן אמת, ונכנס במקום Gemini כשהוא נכשל. תרגום מהקול דורש Gemini.',
               'Optional. Paid key at console.anthropic.com. Translates text subtitles in real time and takes over when Gemini fails. Translation from the sound needs Gemini.',
               'Необязательно. Платный ключ: console.anthropic.com. Переводит текстовые субтитры в реальном времени и заменяет Gemini при сбое. Перевод со звука требует Gemini.'),
    # 11.14.0: the product's name is BN Stream (was the old name NovaTV)
    'server': ('הפעל את BN Stream Subtitle Server במחשב וודא ששני המכשירים באותה רשת. כתובת: http://IP-של-המחשב:8765',
               'Start the BN Stream Subtitle Server on the PC and make sure both devices are on the same network. Address: http://PC-IP:8765',
               'Запустите BN Stream Subtitle Server на ПК; оба устройства должны быть в одной сети. Адрес: http://IP-ПК:8765'),
    'gdrive': ('התחבר עם קוד שמופיע במסך: היכנס ל-google.com/device בטלפון והזן אותו. לגיבויים, שחזור וסנכרון בין מכשירים.',
               'Sign in with the code on screen: open google.com/device on your phone and enter it. For backups, restore and sync between devices.',
               'Вход по коду на экране: откройте google.com/device на телефоне и введите его. Резервные копии, восстановление и синхронизация.'),
    'iptv': ('הוסף קישור M3U וקישור EPG מספק ה-IPTV. אם מופיעים רק ערוצי Demo – המנוי אינו פעיל.',
             'Add the M3U and EPG links from your IPTV provider. If only "Demo" channels appear, the subscription is not active.',
             'Добавьте ссылки M3U и EPG от провайдера. Если видны только каналы «Demo» - подписка не активна.'),
}


def hint(k):
    return HINTS[k][{'he': 0, 'en': 1, 'ru': 2}[ui_lang()]]


def _pov(setting):
    try:
        import xbmc
        if not xbmc.getCondVisibility('System.HasAddon(plugin.video.pov)'):
            return ''
        return xbmcaddon.Addon('plugin.video.pov').getSetting(setting)
    except Exception:
        return ''


def telegram_status():
    """the Telegram engine's own answer (its local service): logged in / through Telemedia / not yet"""
    import json
    import requests
    import xbmcvfs
    try:
        with open(xbmcvfs.translatePath('special://profile/addon_data/plugin.video.telescope/port.json'), encoding='utf-8') as f:
            info = json.load(f)
        r = requests.post('http://127.0.0.1:%d/rpc' % info['port'], timeout=8,
                          json={'method': 'status', 'params': {}, 'secret': info.get('secret')}).json().get('result') or {}
    except Exception:
        return None, ''
    if r.get('authorized'):
        return True, (r.get('me') or {}).get('name') or 'OK'
    if r.get('telemedia_bridge'):
        return True, 'Telemedia'
    return (False, r['error']) if r.get('error') and r['error'] != 'not_configured' else (None, '')


def check(k):
    """Returns (ok: bool|None, detail). None = not configured."""
    import requests
    if k == 'gdrive':
        from . import gdrive_ui
        if not gdrive_ui.configured():
            return None, ''
        d = gdrive_ui.drive()
        return (True, d.account() or 'Google') if d.signed_in() else (None, '')
    if k == 'telegram':
        return telegram_status()
    try:
        if k == 'rd':
            tok = _pov('rd.token')
            if not tok:
                return None, ''
            r = requests.get('https://api.real-debrid.com/rest/1.0/user', headers={'Authorization': 'Bearer ' + tok}, timeout=10)
            if r.status_code != 200:
                return False, 'HTTP %d' % r.status_code
            u = r.json()
            days = max(0, int((time.mktime(time.strptime(u['expiration'][:10], '%Y-%m-%d')) - time.time()) / 86400)) if u.get('expiration') else 0
            if u.get('type') != 'premium':
                return False, 'account is not premium'
            return True, '%s · premium %d days' % (u.get('username'), days)
        if k == 'trakt':
            return (True, _pov('trakt_user')) if _pov('trakt.token') else (None, '')
        if k == 'tmdb':
            key = ADDON.getSetting('tmdb_key')
            if not key:
                return (True, 'using built-in token') if (ADDON.getSetting('tmdb_token') or _pov('tmdb_read_token')) else (None, '')
            r = requests.get('https://api.themoviedb.org/3/configuration', params={'api_key': key}, timeout=10)
            return (r.status_code == 200, 'OK' if r.status_code == 200 else 'invalid key (HTTP %d)' % r.status_code)
        if k == 'gemini':
            key = ADDON.getSetting('gemini_key')
            if not key:
                return None, ''
            return gemini_check(key)
        if k == 'claude':
            return claude_check(ADDON.getSetting('claude_key'), ADDON.getSetting('claude_model'))
        if k == 'server':
            base = ADDON.getSetting('sub_server').rstrip('/')
            try:
                j = requests.get(base + '/health', timeout=4).json()
            except Exception:
                try:                                  # the PC may have a new address: look for it on the LAN
                    from .subsnet import discover_server
                    discover_server()
                    base = ADDON.getSetting('sub_server').rstrip('/')
                    j = requests.get(base + '/health', timeout=4).json()
                except Exception:
                    return False, '%s - %s' % (base or 'http://PC-IP:8765', {'he': 'השרת לא פועל במחשב', 'ru': 'сервер не запущен на ПК'}.get(ui_lang(), 'server is not running on the PC'))
            return True, '%s · %s · %s' % (base, j.get('device'), j.get('model'))
        if k == 'iptv':
            st = load('iptv_status.json', {})
            if not load('iptv.json', {}).get('m3u'):
                return None, ''
            n = st.get('channels', 0)
            if st.get('errors') and n > 0:          # 4.2.8 (QA): one guide source down while the channels work
                return True, '%s %s · %s' % (n, T('channels'), '; '.join(st['errors'])[:80])
            if st.get('errors'):
                return False, '; '.join(st['errors'])[:120]
            return (st.get('channels', 0) > 0, '%s %s' % (st.get('channels', 0), T('channels')))
    except Exception as e:
        # 11.12.0: a network error of requests names the address it asked, and the TMDb check sends its key in the
        # query (?api_key=...): the key stood on the Accounts screen (label, plot, error dialog). Hidden here.
        return False, scrub(e, ADDON.getSetting('tmdb_key'))[:120]
    return None, ''


def scrub(text, *secrets):
    """11.12.0: an error text that is safe to show: the given secrets and every key / token value in an address
    (api_key=, key=, token=, access_token=) become ***"""
    s = str(text)
    for v in secrets:
        v = (v or '').strip()
        if len(v) >= 6:
            s = s.replace(v, '***')
    return re.sub(r'(?i)\b((?:api_?)?key|(?:access_|refresh_)?token)=[^&\s)\'"]+', r'\1=***', s)


ROWS = [('telegram', 'Telegram (TeleScope AI)'), ('gdrive', 'Google Drive'), ('iptv', 'IPTV (M3U + EPG)'), ('server', 'AI Subtitle Server'),
        ('gemini', 'Gemini AI'), ('claude', 'Claude AI'), ('tmdb', 'TMDb')]


def gemini_check(key, get=None):
    """6.7.1: the key in the x-goog-api-key header only (never in the address), one short list call; the status
    turned into a clear reason. No 'AIza' prefix check: new AI Studio keys have another form."""
    key = (key or '').strip()
    if not key:
        return None, ''
    if get is None:             # 11.8.0: requests is not imported at module level - every check of a real key ended
        import requests         # in NameError and the Gemini row said "name 'requests' is not defined"
        get = requests.get
    try:
        r = get('https://generativelanguage.googleapis.com/v1beta/models', params={'pageSize': 1},
                headers={'x-goog-api-key': key}, timeout=10)
    except Exception as e:
        return False, ('network: %s' % e).replace(key, '***')[:120]
    st = r.status_code
    if st == 200:
        return True, 'OK'
    msg = ''
    try:
        msg = str(((r.json() or {}).get('error') or {}).get('message') or '')
    except Exception:
        msg = ''
    msg = msg.replace(key, '***')[:100]
    if st == 429:
        return True, 'key OK - quota busy now (429)'
    return False, {400: 'invalid key (400)', 401: 'invalid key (401)', 403: 'key blocked or no permission (403)'}.get(
        st, 'HTTP %d' % st) + (': ' + msg if msg else '')


def claude_check(key, model='', client=None):
    """6.7: one tiny call (max_tokens 16). (None, '') without a key, (True, model) or (False, a clear reason)"""
    from . import claude
    key = (key or '').strip()
    if not key:
        return None, ''
    c = client or claude.Claude(key, model, timeout=30)
    try:
        c.test()
        return True, c.last_model
    except claude.BadKey as e:
        if e.kind == 'billing':
            return False, 'no credit left - billing (%d)' % e.status
        return False, {401: 'invalid key (401)', 402: 'billing problem (402)',
                       403: 'no permission (403)'}.get(e.status, str(e)[:120])
    except (claude.RateLimited, claude.Overloaded) as e:
        if e.status in (429, 529, 503):
            return True, 'key OK - busy now (%d)' % e.status
        return False, str(e)[:120]
    except claude.ClaudeError as e:
        return False, str(e)[:120]


def screen(handle, url):
    from . import preset
    for do, key, ic in (('preset_unlock', 'unlock', 'DefaultUser.png'), ('preset_create', 'create', 'DefaultAddonService.png')):
        li = gold_item(preset.s(key))
        li.setArt({'icon': ic})
        xbmcplugin.addDirectoryItem(handle, url(a='acc', do=do), li, False)
    for k, name in ROWS:
        ok, detail = check(k)
        if ok:
            status = '[COLOR limegreen]● %s[/COLOR]' % T('ok')
        elif ok is None:
            status = '[COLOR grey]○ %s[/COLOR]' % T('missing')
        else:
            status = '[COLOR red]● %s[/COLOR]' % T('error')
        li = xbmcgui.ListItem('%s   %s' % (name, status))
        plot = detail or ''
        if not ok:
            plot = (detail + '\n\n' if detail else '') + hint(k)
        vtag(li).setPlot(plot)
        li.setLabel2(detail)
        li.setArt({'icon': 'DefaultAddonService.png'})
        xbmcplugin.addDirectoryItem(handle, url(a='acc', do=k), li, False)
    xbmcplugin.endOfDirectory(handle, cacheToDisc=False)


def action(k):
    d = xbmcgui.Dialog()
    if k.startswith('preset_'):
        from . import preset
        (preset.unlock if k == 'preset_unlock' else preset.create)()
        return xbmc.executebuiltin('Container.Refresh')
    if k == 'telegram':
        return xbmc.executebuiltin('ActivateWindow(Videos,plugin://plugin.video.telescope/?mode=account,return)')
    elif k == 'gdrive':
        from . import gdrive_ui
        if not gdrive_ui.drive().signed_in():
            gdrive_ui.login()
        else:
            return xbmc.executebuiltin('Container.Update(plugin://plugin.video.nova/?a=gd_menu)')
    elif k == 'iptv':
        from . import iptv
        iptv.edit_sources()
    elif k in ('gemini', 'tmdb', 'claude'):
        sid = k + '_key'
        v = d.input(k.upper() + ' key', ADDON.getSetting(sid))
        ADDON.setSetting(sid, v.strip())
    elif k == 'server':
        v = d.input('http://PC-IP:8765', ADDON.getSetting('sub_server'))
        if v:
            ADDON.setSetting('sub_server', v.strip())
    ok, detail = check(k)
    if ok:
        d.notification('TeleNova', '%s · %s' % (T('ok'), detail), xbmcgui.NOTIFICATION_INFO, 4000)
    elif ok is False:
        d.ok('TeleNova – ' + T('error'), '%s\n\n%s' % (detail, hint(k)))
    xbmc.executebuiltin('Container.Refresh')
