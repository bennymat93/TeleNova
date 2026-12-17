# -*- coding: utf-8 -*-
"""BN player panels (v1.1.0 phase 3/4), remote-first: plain Kodi list dialogs, D-pad + OK + Back only.

sync()      subtitle/audio delay: native slider, fine/coarse steps (remembered), VLC bookmark sync, reset
settings()  the gear menu of the spec (next episode, audio, subtitles, advanced subtitles, video, audio stream,
            subtitle toggle, speed) + aspect/zoom, A-B loop, jump to time / +-N s, screenshot
audio()     audio tracks, audio delay, volume boost (Kodi's audio settings)
subtitles() the subtitles menu of the spec + our three generation actions + the unified picker
appearance() subtitle size / colour / outline / background / opacity / position / encoding, applied live
"""
import io
import os
import time
import zipfile

import xbmc
import xbmcgui

from . import menutext, playerctl, substore, subfix, syncmath
from .common import ADDON, PROFILE, log, ui_lang
from .kodi19 import uid

WIN = xbmcgui.Window(10000)
GOLD = 'FFE8BE5A'


def _t(he):
    """V10 K2: the menus in the interface language; the Hebrew text is the key (texts in menutext.py)"""
    return menutext.text(he, ui_lang())


def _sel(title, rows, pre=0):
    return xbmcgui.Dialog().select(title, rows, preselect=max(0, pre))


def _note(msg, ms=3000, kind=xbmcgui.NOTIFICATION_INFO):
    xbmcgui.Dialog().notification('BN', msg, kind, ms)


_PL = None


def _pl():
    """ONE Player for the whole script: a Player created per menu pass and freed while Kodi notified it
    crashed Kodi (python3.8.dll+0xdfec1, found by the 1.1.0 tests - same cause as 0.2.2)"""
    global _PL
    if _PL is None:
        _PL = xbmc.Player()
    return _PL


def _player():
    p = _pl()
    return p if p.isPlayingVideo() else None


def _fmt(d):
    return ('+' if d > 0 else '') + '%.3fs' % d


# ------------------------------------------------------------------ sync
STEPS = (0.05, 0.1, 0.25, 0.5, 1.0, 5.0)


def sync():
    """subtitle + audio delay panel; stays open so the viewer can press repeatedly"""
    while _player():
        step = float(ADDON.getSetting('sync_step') or 0.5)
        sd, ad = playerctl.sub_delay(), playerctl.audio_delay()
        a, s = WIN.getProperty('NovaTV.SyncMarkAudio'), WIN.getProperty('NovaTV.SyncMarkSub')
        rows = [
            ('slider', _t('סרגל היסט כתוביות (עדין)')),
            ('earlier', _t('כתוביות מוקדם יותר  −%ss') % step),
            ('later', _t('כתוביות מאוחר יותר  +%ss') % step),
            ('step', _t('גודל צעד: %ss') % step),
            ('mark_a', _t('סנכרון בסימון 1/2: שמעתי את השורה עכשיו') + ('  ✓' if a else '')),
            ('mark_s', _t('סנכרון בסימון 2/2: הכתובית הופיעה עכשיו') + ('  ✓' if s else '')),
            ('reset_s', _t('איפוס כתוביות ל-0')),
            ('a_earlier', _t('שמע מוקדם יותר  −0.025s')),
            ('a_later', _t('שמע מאוחר יותר  +0.025s')),
            ('reset_a', _t('איפוס שמע ל-0')),
        ]
        i = _sel(_t('סנכרון · כתוביות %s · שמע %s') % (_fmt(sd), _fmt(ad)), [r[1] for r in rows], 1)
        if i < 0:
            return
        k = rows[i][0]
        if k == 'slider':
            xbmc.executebuiltin('Action(SubtitleDelay)')
            return
        if k == 'earlier':
            playerctl.set_sub_delay(sd - step)
        elif k == 'later':
            playerctl.set_sub_delay(sd + step)
        elif k == 'step':
            j = _sel(_t('גודל צעד'), ['%ss' % x for x in STEPS], STEPS.index(step) if step in STEPS else 3)
            if j >= 0:
                ADDON.setSetting('sync_step', str(STEPS[j]))          # remembered
        elif k in ('mark_a', 'mark_s'):
            p = _player()
            try:        # 3.3: the video may have closed while the list was open
                t = p.getTime() if p else 0
            except RuntimeError:
                return
            WIN.setProperty('NovaTV.SyncMarkAudio' if k == 'mark_a' else 'NovaTV.SyncMarkSub', '%.3f' % t)
            a, s = WIN.getProperty('NovaTV.SyncMarkAudio'), WIN.getProperty('NovaTV.SyncMarkSub')
            if a and s:
                target = syncmath.bookmark_delay(sd, float(a), float(s))
                playerctl.set_sub_delay(target)
                WIN.clearProperty('NovaTV.SyncMarkAudio')
                WIN.clearProperty('NovaTV.SyncMarkSub')
                _note(_t('הכתוביות סונכרנו: %s') % _fmt(playerctl.sub_delay()))
        elif k == 'reset_s':
            playerctl.set_sub_delay(0.0)
        elif k == 'a_earlier':
            playerctl.set_audio_delay(ad - syncmath.AUDIO_STEP)
        elif k == 'a_later':
            playerctl.set_audio_delay(ad + syncmath.AUDIO_STEP)
        elif k == 'reset_a':
            playerctl.set_audio_delay(0.0)


# ------------------------------------------------------------------ settings (gear)
def _jump_to_time():
    t = xbmcgui.Dialog().numeric(2, _t('קפיצה לזמן (שש:דד)'))
    if t and _player():
        h, m = (t.split(':') + ['0'])[:2]
        try:            # 3.3: the video may have closed while the dialog was open
            _pl().seekTime(int(h) * 3600 + int(m) * 60)
        except RuntimeError:
            return


def settings():
    while _player():
        auto_next = playerctl.rpc('Settings.GetSettingValue', setting='videoplayer.autoplaynextitem').get('result', {}).get('value')
        rows = [
            ('next', _t('הגדרות הפרק הבא: ניגון אוטומטי %s') % (_t('פעיל') if auto_next else _t('כבוי'))),
            ('audio', _t('הגדרות אודיו')),
            ('subs', _t('הגדרות כתוביות')),
            ('subs_adv', _t('הגדרות כתוביות – מתקדם')),
            ('video', _t('הגדרות וידאו')),
            ('astream', _t('החלף זרם שמע   [%s]') % (xbmc.getInfoLabel('VideoPlayer.AudioLanguage') or '-')),
            ('stoggle', _t('הצג / הסתר כתוביות   [%s]') % (xbmc.getInfoLabel('VideoPlayer.SubtitlesLanguage') or '-')),
            ('speed', _t('מהירות ניגון   [%s]') % xbmc.getInfoLabel('Player.PlaySpeed')),
            ('view', _t('יחס תצוגה / זום')),
            ('ab', _t('לולאה A-B   [%s]') % (WIN.getProperty('NovaTV.ABLoop') or _t('כבוי'))),
            ('jump', _t('קפיצה לזמן')),
            ('shot', _t('צילום מסך')),
        ]
        from . import linkrun           # V10 K2: the other links of this film (kept while ui_v10 / novatile / midfail is on)
        if linkrun.ui_on() or (linkrun.load() and linkrun.plays_run()):
            rows.insert(0, ('src', linkrun.text('switch')))
        i = _sel(_t('הגדרות'), [r[1] for r in rows])
        if i < 0:
            return
        k = rows[i][0]
        if k == 'next':
            playerctl.rpc('Settings.SetSettingValue', setting='videoplayer.autoplaynextitem',
                          value=[] if auto_next else [0, 1, 2, 3, 4])
        elif k in ('audio', 'subs', 'video'):
            xbmc.executebuiltin('ActivateWindow(%s)' % {'audio': 'osdaudiosettings', 'subs': 'osdsubtitlesettings',
                                                        'video': 'osdvideosettings'}[k])
            return
        elif k == 'subs_adv':
            appearance()
        elif k == 'astream':
            xbmc.executebuiltin('AudioNextLanguage')
        elif k == 'stoggle':
            xbmc.executebuiltin('ShowSubtitles')
        elif k == 'speed':
            speeds = [0.5, 0.75, 0.9, 1.0, 1.1, 1.25, 1.5, 2.0]
            if not xbmc.getCondVisibility('Player.TempoEnabled'):
                _note(_t('שינוי מהירות לא זמין בקובץ הזה'))
                continue
            j = _sel(_t('מהירות ניגון'), ['%.2fx' % x for x in speeds], speeds.index(1.0))
            if j >= 0:
                playerctl.set_speed(speeds[j])
        elif k == 'view':
            modes = [('normal', _t('רגיל')), ('zoom', _t('זום')), ('stretch4x3', _t('מתיחה 4:3')), ('widezoom', _t('זום רחב')),
                     ('stretch16x9', _t('מתיחה 16:9')), ('original', _t('גודל מקורי'))]
            j = _sel(_t('יחס תצוגה / זום'), [m[1] for m in modes])
            if j >= 0:
                playerctl.rpc('Player.SetViewMode', viewmode=modes[j][0])
        elif k == 'ab':
            p = _player()
            cur = WIN.getProperty('NovaTV.ABLoop')
            try:        # 3.3: the video may have closed while the list was open
                now_t = p.getTime() if p else None
            except RuntimeError:
                return
            if cur and ',' in cur:
                WIN.clearProperty('NovaTV.ABLoop')
            elif cur:
                a = float(cur)
                b = now_t if p else a
                if b > a + 1:
                    WIN.setProperty('NovaTV.ABLoop', '%.2f,%.2f' % (a, b))
                    _note(_t('לולאה A-B פעילה'))
            elif p:
                WIN.setProperty('NovaTV.ABLoop', '%.2f' % now_t)
                _note(_t('נקודה A נקבעה – בחר שוב לקביעת B'))
        elif k == 'jump':
            _jump_to_time()
            return
        elif k == 'shot':
            screenshot()
        elif k == 'src':
            xbmc.executebuiltin('RunPlugin(plugin://plugin.video.nova/?a=bn&w=strip)')
            return


def screenshot():
    """V10 K5: with no screenshot folder set Kodi opened a folder browser over the film and saved nothing. Now the file
    name is given: Kodi's own folder when one is set, else the add-on's "screenshots" folder"""
    from .common import monitor
    folder = _setting('debug.screenshotpath') or ''
    if not folder or '://' in folder:
        folder = os.path.join(PROFILE, 'screenshots')
    try:
        os.makedirs(folder, exist_ok=True)
    except OSError:
        folder = os.path.join(PROFILE, 'screenshots')
        os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, time.strftime('BN %Y-%m-%d %H-%M-%S.png'))
    monitor().waitForAbort(0.5)                 # the menu has left the picture
    xbmc.executebuiltin('TakeScreenshot("%s",sync)' % path.replace('\\', '/'), True)
    for _ in range(20):
        if os.path.exists(path):
            return _note(_t('הצילום נשמר: %s') % path)
        if monitor().waitForAbort(0.25):
            return
    _note(_t('הצילום לא נשמר'), kind=xbmcgui.NOTIFICATION_WARNING)


# ------------------------------------------------------------------ audio
def audio():
    while _player():
        pl = [p for p in (playerctl.rpc('Player.GetActivePlayers').get('result') or []) if p.get('type') == 'video']
        if not pl:
            return
        r = playerctl.rpc('Player.GetProperties', playerid=pl[0]['playerid'],
                          properties=['audiostreams', 'currentaudiostream']).get('result') or {}
        cur = (r.get('currentaudiostream') or {}).get('index')
        streams = r.get('audiostreams') or []
        rows = [('track', s['index'], '%s%s · %s %sch' % ('● ' if s['index'] == cur else '', s.get('language') or '?',
                                                         (s.get('codec') or '').upper(), s.get('channels') or ''))
                for s in streams]
        rows += [('delay', None, _t('השהיית שמע (%s)') % _fmt(playerctl.audio_delay())),
                 ('boost', None, _t('הגברת עוצמה והגדרות שמע'))]
        i = _sel(_t('שמע'), [r_[2] for r_ in rows])
        if i < 0:
            return
        k, v, _ = rows[i]
        if k == 'track':
            playerctl.rpc('Player.SetAudioStream', playerid=pl[0]['playerid'], stream=v)
        elif k == 'delay':
            sync()
            return
        else:
            xbmc.executebuiltin('ActivateWindow(osdaudiosettings)')
            return


# ------------------------------------------------------------------ subtitle appearance (live)
def _setting(sid):
    return playerctl.rpc('Settings.GetSettingValue', setting=sid).get('result', {}).get('value')


def _set(sid, v):
    playerctl.rpc('Settings.SetSettingValue', setting=sid, value=v)


def appearance():
    items = [
        ('subtitles.fontsize', _t('גודל כתובית'), [28, 34, 40, 46, 52, 58, 64, 72]),
        ('subtitles.colorpick', _t('צבע'), [('FFFFFFFF', _t('לבן')), ('FFFFFF00', _t('צהוב')), ('FFE8BE5A', _t('זהב')), ('FF00FFFF', _t('תכלת'))]),
        ('subtitles.bordersize', _t('עובי מתאר'), [0, 10, 25, 41, 60]),
        ('subtitles.backgroundtype', _t('רקע לכתובית'), [(0, _t('ללא')), (1, _t('צל')), (2, _t('מלבן')), (3, _t('מלבן מלא'))]),
        ('subtitles.bgopacity', _t('אטימות רקע'), [0, 25, 35, 50, 75, 100]),
        ('subtitles.marginvertical', _t('מיקום (מרווח מלמטה)'), [0.0, 3.3, 6.0, 10.0, 15.0]),
        ('subtitles.charset', _t('קידוד טקסט'), [('DEFAULT', _t('אוטומטי')), ('UTF-8', 'UTF-8'), ('CP1255', 'Windows-1255'),
                                              ('ISO-8859-8', 'ISO-8859-8')]),
    ]
    while True:
        rows = []
        for sid, name, _ in items:
            rows.append('%s   [%s]' % (name, _setting(sid)))
        i = _sel(_t('הגדרות כתוביות – מתקדם (מוחל מיד)'), rows)
        if i < 0:
            return
        sid, name, opts = items[i]
        labels = [o[1] if isinstance(o, tuple) else str(o) for o in opts]
        values = [o[0] if isinstance(o, tuple) else o for o in opts]
        cur = _setting(sid)
        j = _sel(name, labels, values.index(cur) if cur in values else 0)
        if j >= 0:
            _set(sid, values[j])                              # live: the next subtitle line uses it


# ------------------------------------------------------------------ subtitles
def subs_folder():
    f = ADDON.getSetting('subs_folder') or os.path.join(PROFILE, 'subtitles')
    os.makedirs(f, exist_ok=True)
    return f


def video_info():
    tag = _pl().getVideoInfoTag()
    title = tag.getTVShowTitle() or tag.getTitle() or xbmc.getInfoLabel('Player.Title')
    s, e = tag.getSeason(), tag.getEpisode()
    imdb = tag.getIMDBNumber() or xbmc.getInfoLabel('VideoPlayer.UniqueID(imdb)')
    tmdb_id = uid(tag)
    release = WIN.getProperty('subs.player_filename') or xbmc.getInfoLabel('Player.Filename')
    return {'title': title, 'season': s if s > 0 else 0, 'episode': e if e > 0 else 0, 'imdb': imdb, 'tmdb': tmdb_id,
            'release': release, 'base': substore.video_base(title, s, e, _pl().getPlayingFile())}


def _imdb(info):
    if info['imdb'].startswith('tt') or not info['tmdb']:
        return info['imdb']
    try:
        from .common import tmdb
        kind = 'tv' if info['episode'] else 'movie'
        return tmdb('/%s/%s/external_ids' % (kind, info['tmdb'])).get('imdb_id') or ''
    except Exception:
        return ''


def wizdom_search(info):
    import requests
    imdb = _imdb(info)
    if not imdb:
        return []
    params = {'action': 'by_id', 'imdb': imdb}
    if info['episode']:
        params.update(season=info['season'], episode=info['episode'])
    res = requests.get('https://wizdom.xyz/api/search', params=params, timeout=15).json() or []
    for r in res:
        r['match'] = subfix.match_score(info['release'] or info['title'], r.get('versioname', ''))
    return sorted(res, key=lambda r: r['match'], reverse=True)


def wizdom_download(sub_id):
    import requests
    data = requests.get('https://wizdom.xyz/api/files/sub/%s' % sub_id, timeout=30).content
    z = zipfile.ZipFile(io.BytesIO(data))
    name = next(n for n in z.namelist() if n.lower().endswith('.srt'))
    return subfix.decode_bytes(z.read(name))


def _human_choice(playing):
    """a human subtitle / none was chosen in this menu - the same thing the BN subtitle window does: the parts of a
    running AI job (pressed or remembered) wait instead of taking the screen back, "AI for this show" is forgotten"""
    from . import aistatus
    from .subsmenu import AI_SHOWS
    aistatus.human_choice(WIN, playing, AI_SHOWS, xbmc.getInfoLabel('VideoPlayer.TVShowTitle'))


def load(path, player=None, ai=None):
    """activate a subtitle file now (no restart) and remember it as the viewer's choice.
    ai = the file is one the service made (AI / machine translation); None = decided by NovaTV.AISrt"""
    from . import aistatus
    p = player or _player()
    if not p:
        return False
    try:                # 3.3: called after dialogs - the video may have closed meanwhile
        newest = aistatus.same_path(path, WIN.getProperty('NovaTV.AISrt'))
        p.setSubtitles(path)
        p.showSubtitles(True)
        playing = p.getPlayingFile()
        WIN.setProperty('NovaTV.SubsChosen', playing)
        if newest:
            WIN.setProperty('NovaTV.AILoaded', path)     # the service writes its next part to the other folder
        elif not ai:
            _human_choice(playing)      # newer than a press on the AI row: the next AI part must not replace it
    except RuntimeError:
        return False
    return True


def auto_subtitles():
    """(1) no AI: Hebrew from Wizdom (best release match), else the AI server in machine-translation mode"""
    if not _player():
        return
    try:                # 3.3: the video may have closed since the menu was opened
        info = video_info()
    except RuntimeError:
        return
    dlg = xbmcgui.DialogProgress()
    dlg.create('BN', _t('מחפש כתוביות בעברית...'))
    try:
        res = wizdom_search(info)
    except Exception as e:
        log('wizdom: %s' % e, xbmc.LOGWARNING)
        res = []
    if res:
        dlg.update(60, _t('מוריד: %s') % res[0].get('versioname', '')[:60])
        try:
            text = wizdom_download(res[0]['id'])
            path = substore.save(subs_folder(), info['base'], 'he', 'dl', text=text)
            dlg.close()
            load(path)
            WIN.setProperty('NovaTV.SubsSource', 'wizdom')
            _note(_t('כתוביות עבריות נטענו (%d%% התאמה)') % int(res[0]['match'] * 100))
            return
        except Exception as e:
            log('wizdom download: %s' % e, xbmc.LOGWARNING)
    dlg.close()
    _note(_t('לא נמצאו כתוביות אנושיות – מתרגם אוטומטית (ללא AI)'))
    WIN.setProperty('NovaTV.AIMode', 'mt')
    xbmc.executebuiltin('NotifyAll(plugin.video.nova,ai_now)')


def ai_subtitles():
    WIN.setProperty('NovaTV.AIMode', 'ai')
    xbmc.executebuiltin('NotifyAll(plugin.video.nova,ai_now)')


def _tracks():
    pl = [p for p in (playerctl.rpc('Player.GetActivePlayers').get('result') or []) if p.get('type') == 'video']
    if not pl:
        return None, [], None, False
    r = playerctl.rpc('Player.GetProperties', playerid=pl[0]['playerid'],
                      properties=['subtitles', 'currentsubtitle', 'subtitleenabled']).get('result') or {}
    return pl[0]['playerid'], r.get('subtitles') or [], (r.get('currentsubtitle') or {}).get('index'), bool(r.get('subtitleenabled'))


SRC_NAME = {'ai': 'AI', 'auto': 'תרגום אוטומטי', 'dl': 'הורדה'}


def _pref():
    """11.14.0: the preferred subtitle source (setting subs_pref_source): 'auto' | 'human' | 'ai' | 'mt'"""
    from . import aistatus
    try:
        return aistatus.pref_source(ADDON.getSetting('subs_pref_source'))
    except Exception:           # (no add-on object: the order of before)
        return 'auto'


def _pref_order():
    from . import aistatus
    return aistatus.stored_order(_pref())


def picker(filter_lang=None, filter_src=None):
    """unified list: embedded / local folder / generated auto / generated AI / online; actions per entry"""
    while _player():
        try:            # 3.3: the video may have closed while a list was open
            info = video_info()
        except RuntimeError:
            return
        pid, streams, cur, enabled = _tracks()
        rows = []
        head = lambda t: rows.append(('head', None, '[COLOR %s][B]%s[/B][/COLOR]' % (GOLD, t)))
        head(_t('רצועות בסרטון'))
        for s in streams:
            if filter_lang and (s.get('language') or '') != filter_lang:
                continue
            mark = '[COLOR limegreen]●[/COLOR] ' if (s['index'] == cur and enabled) else ''
            rows.append(('stream', s, '%s%s · %s' % (mark, s.get('language') or '?', (s.get('name') or '').split(' (')[0] or _t('פנימית'))))
        stored = substore.entries(subs_folder(), info['base'])
        names = {'dl': _t('תיקייה מקומית / הורדות'), 'auto': _t('נוצרו – אוטומטי'), 'ai': _t('נוצרו – AI')}
        for src in _pref_order():       # 11.14.0: the preferred subtitle source's files first (was dl, auto, ai)
            title = names[src]
            group = [e for e in stored if e['source'] == src and (not filter_lang or e['lang'] == filter_lang)
                     and (not filter_src or filter_src == src)]
            if not group:
                continue
            head(title)
            for e in group:
                rows.append(('file', e, '%s · %s · %s%s\n[COLOR grey]%s[/COLOR]' % (
                    e['lang'], _t(SRC_NAME[e['source']]), time.strftime('%d/%m %H:%M', time.localtime(e['mtime'])),
                    '' if e['version'] == 1 else ' (v%d)' % e['version'], e['preview'][:120])))
        head(_t('חיפוש ברשת'))
        rows.append(('online', None, _t('חיפוש כתוביות באתרים (Wizdom ועוד)')))
        rows.append(('filter', None, _t('סינון לפי שפה / מקור')))
        i = _sel(_t('כתוביות – בחירה'), [r[2] for r in rows])
        if i < 0:
            return
        kind, val, _ = rows[i]
        if kind == 'stream':
            playerctl.rpc('Player.SetSubtitle', playerid=pid, subtitle=val['index'], enable=True)
            try:        # 3.3: the video may have closed while the list was open
                playing = _pl().getPlayingFile()
                WIN.setProperty('NovaTV.SubsChosen', playing)
                from . import aistatus
                if not (aistatus.is_ai_track(val) or str(val.get('index')) == WIN.getProperty('NovaTV.AITrack')):
                    _human_choice(playing)      # not the service's own track: the next AI part must not replace it
            except RuntimeError:
                return
        elif kind == 'file':
            _entry_actions(val)
        elif kind == 'online':
            online(info)
        elif kind == 'filter':
            j = _sel(_t('סינון'), [_t('הכול'), _t('עברית בלבד'), _t('אנגלית בלבד'), _t('AI בלבד'), _t('הורדות בלבד')])
            if j >= 0:      # 11.13.0: Back in the filter list cleared the filter the viewer had chosen
                filter_lang, filter_src = [(None, None), ('he', None), ('en', None), (None, 'ai'), (None, 'dl')][j]


def _entry_actions(e):
    acts = [_t('הפעל'), _t('הגדר כמשנית (שתי כתוביות)'), _t('סנכרון מחדש'), _t('שינוי שם'), _t('מחיקה')]
    j = _sel(os.path.basename(e['path']), acts)
    own = e.get('source') in ('ai', 'auto')        # a stored file the service made is not "leaving AI"
    if j == 0:
        load(e['path'], ai=own)
    elif j == 1:
        primary = WIN.getProperty('NovaTV.PrimaryFile')
        if not primary or not os.path.exists(primary):
            _note(_t('הפעל קודם כתובית ראשית מהרשימה'))
            return
        with open(primary, 'rb') as f:
            a = subfix.parse_subtitles(subfix.decode_bytes(f.read()))
        with open(e['path'], 'rb') as f:
            b = subfix.parse_subtitles(subfix.decode_bytes(f.read()))
        out = os.path.join(PROFILE, 'dual')
        os.makedirs(out, exist_ok=True)
        path = os.path.join(out, 'BN dual %d.srt' % int(time.time()))
        subfix.write_srt(syncmath.merge_dual(a, b), path)
        load(path)
        WIN.setProperty('NovaTV.Dual', path)
    elif j == 2:
        load(e['path'], ai=own)
        sync()
    elif j == 3:
        name = xbmcgui.Dialog().input(_t('שם חדש'), e['base'])
        if name:
            substore.rename(e['path'], name)
    elif j == 4:
        if xbmcgui.Dialog().yesno('BN', _t('למחוק את הכתובית?')):
            os.remove(e['path'])
    if j == 0:
        WIN.setProperty('NovaTV.PrimaryFile', e['path'])


def online(info):
    dlg = xbmcgui.DialogProgress()
    dlg.create('BN', _t('מחפש...'))
    try:
        res = wizdom_search(info)
    except Exception:
        res = []
    dlg.close()
    rows = ['[%d%%] %s' % (int(r['match'] * 100), r.get('versioname', '')) for r in res[:40]]
    rows.append(_t('חלון החיפוש של Kodi (כל השירותים)'))
    i = _sel(_t('תוצאות ברשת'), rows)
    if i < 0:
        return
    if i == len(rows) - 1:
        xbmc.executebuiltin('ActivateWindow(subtitlesearch)')
        return
    try:                # 11.13.0: a failed download (site down, a zip without .srt) ended the menu with a script error
        text = wizdom_download(res[i]['id'])
        path = substore.save(subs_folder(), info['base'], 'he', 'dl', text=text)
    except Exception as e:
        log('wizdom download: %s' % e, xbmc.LOGWARNING)
        from .common import T
        _note(T('bk_fail'), kind=xbmcgui.NOTIFICATION_WARNING)
        return
    load(path)
    WIN.setProperty('NovaTV.PrimaryFile', path)


def subtitles():
    """the Subtitles menu of the spec (photo) + our actions"""
    while _player():
        pid, streams, cur, enabled = _tracks()
        from . import aistatus          # 6.7.3: the property is JSON - the readable line comes from aistatus
        # 6.7.4: "in progress:" only while work really goes on; a failure shows its reason in red, press = retry
        note = aistatus.menu_row(aistatus.parse(WIN.getProperty('NovaTV.AISubs')), ui_lang())
        rows = []
        if note:
            rows.append((note[0], '[COLOR %s]%s[/COLOR]' % ('FFFF6B6B' if note[0] == 'failed' else GOLD, note[1])))
        first = [('auto', _t('הורד כתובית (אוטומטי, ללא AI)')), ('ai', _t('כתוביות AI'))]
        if aistatus.ai_listed_first(_pref()):       # 11.14.0: AI is the preferred subtitle source: listed first
            first.reverse()
        rows += first + [
                 ('pick', _t('בחר כתובית (כל הרצועות והכתוביות שנוצרו)')),
                 ('lang', _t('שפת כתובית   [%s]') % (xbmc.getInfoLabel('VideoPlayer.SubtitlesLanguage') or '-')),
                 ('bg', _t('רקע לכתובית')), ('size', _t('גודל כתובית')), ('opacity', _t('אטימות כתובית')),
                 ('adv', _t('הגדרות כתוביות – מתקדם')),
                 ('off', (_t('כבה כתוביות') if enabled else _t('הפעל כתוביות')))]
        i = _sel(_t('כתוביות'), [r[1] for r in rows])
        if i < 0:
            return
        k = rows[i][0]
        if k == 'auto':
            auto_subtitles()
            return
        if k in ('ai', 'failed'):
            ai_subtitles()
            return
        if k == 'pick':
            picker()
        elif k == 'lang':
            langs = sorted({s.get('language') or '?' for s in streams})
            j = _sel(_t('שפת כתובית'), langs)
            if j >= 0:
                s = next(s for s in streams if (s.get('language') or '?') == langs[j])
                playerctl.rpc('Player.SetSubtitle', playerid=pid, subtitle=s['index'], enable=True)
                try:
                    if not aistatus.is_ai_track(s):
                        WIN.setProperty('NovaTV.SubsChosen', _pl().getPlayingFile())
                        _human_choice(_pl().getPlayingFile())
                except RuntimeError:
                    return
        elif k in ('bg', 'size', 'opacity'):
            sid, name, opts = {'bg': ('subtitles.backgroundtype', _t('רקע לכתובית'), [(0, _t('ללא')), (1, _t('צל')), (2, _t('מלבן')), (3, _t('מלבן מלא'))]),
                               'size': ('subtitles.fontsize', _t('גודל כתובית'), [34, 40, 46, 52, 58, 64, 72]),
                               'opacity': ('subtitles.bgopacity', _t('אטימות כתובית'), [0, 25, 35, 50, 75, 100])}[k]
            labels = [o[1] if isinstance(o, tuple) else str(o) for o in opts]
            values = [o[0] if isinstance(o, tuple) else o for o in opts]
            cur_v = _setting(sid)
            j = _sel(name, labels, values.index(cur_v) if cur_v in values else 0)
            if j >= 0:
                _set(sid, values[j])
        elif k == 'adv':
            appearance()
        elif k == 'off':
            try:        # 3.3: the video may have closed while the list was open
                _pl().showSubtitles(not enabled)
                if not enabled:
                    WIN.setProperty('NovaTV.SubsChosen', _pl().getPlayingFile())
                else:
                    _human_choice(_pl().getPlayingFile())    # off: a running AI job does not switch them on again
            except RuntimeError:
                return


def next_off(tmdb_id, s, e, fetch=None):
    """11.14.1 (owner: "If the video does not exist anywhere yet, there is no need for a search button."): (off, day)
    of episode e of season s by the lists' not-aired rule (unaired.py). Not in TMDb's season, or no answer: (False, '')
    - unknown counts as out, as before. fetch = common.tmdb (tests pass their own)"""
    from . import unaired
    try:
        if fetch is None:
            from .common import tmdb as fetch
        season = fetch('/tv/%s/season/%s' % (tmdb_id, s)) or {}
        pairs = [(x.get('episode_number'), x.get('air_date')) for x in season.get('episodes') or [] if isinstance(x, dict)]
    except Exception as er:     # (network / key): the old behaviour
        log('next episode: no air date (%s)' % type(er).__name__)
        return False, ''
    if not any(int(n or 0) == int(e) for n, _d in pairs):
        return False, ''
    return unaired.off_at(pairs, unaired.today(), s, e)


def next_episode():
    """'הפרק הבא': the next playlist item, else the next episode by TMDb (plays through NovaTV; 11.14.1: not one that
    has not aired yet)"""
    if xbmc.getCondVisibility('Integer.IsGreater(Playlist.Length(video),1)') and \
            xbmc.getInfoLabel('Playlist.Position(video)') != xbmc.getInfoLabel('Playlist.Length(video)'):
        xbmc.executebuiltin('PlayerControl(Next)')
        return
    p = _player()
    if not p:
        return
    tag = p.getVideoInfoTag()
    tmdb_id, s, e = uid(tag), tag.getSeason(), tag.getEpisode()
    if not (tmdb_id and s > 0 and e > 0):
        _note(_t('אין פרק הבא'))
        return
    off, aday = next_off(tmdb_id, s, e + 1)
    if off:                     # 11.14.1 (owner): not out yet - say so (with its day), no search
        from . import unaired
        _note(unaired.toast(aday, ui_lang()), 4000)
        return
    from urllib.parse import urlencode
    xbmc.executebuiltin('RunPlugin(plugin://plugin.video.nova/?%s)' % urlencode(
        {'a': 'play', 'm': 'episode', 'id': tmdb_id, 's': s, 'e': e + 1, 'q': '%s S%02dE%02d' % (tag.getTVShowTitle(), s, e + 1)}))
