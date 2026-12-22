# -*- coding: utf-8 -*-
"""NovaTV background service:
 * watch history with date + time for every played item
 * AI Hebrew subtitles when no Hebrew subtitle was found, or on request (player button)
 * every new video starts clean (no subtitles / settings carried over; only 'watched' is kept)
 * periodic IPTV merge
 * open NovaTV on start
"""
import json
import os
import re
import threading
import time
from urllib.parse import urlencode

import xbmc
import xbmcgui
import xbmcvfs

from resources.lib.common import monitor
from resources.lib.kodi19 import uid

from resources.lib.common import ADDON, ADDON_PATH, T, load, save, now_str, log, PROFILE
from resources.lib.subsnet import discover_server

# Window(10000) properties that belong to ONE video (cleared at every start)
# 3.3: + AIMode / PrimaryFile - both are set by the menus AFTER the video started (begin() runs first), so clearing
# them here never wipes a value of the current video; it only stops a leftover reaching the next one
SESSION_PROPS = ('NovaTV.ABLoop', 'NovaTV.Dual', 'NovaTV.SyncMarkAudio', 'NovaTV.SyncMarkSub', 'NovaTV.SubsSource', 'BN.OSDInfo',
                 'NovaTV.AIMode', 'NovaTV.PrimaryFile')
HEB_CODES = ('heb', 'he', 'hebrew', 'iw')
WIN = xbmcgui.Window(10000)
BOX_FILE = os.path.join(PROFILE, 'subbox.json')      # 4.0: the viewer's subtitle style while the black box is on


def _rpc(method, params=None):
    """Kodi's JSON-RPC -> the 'result' dict, or None"""
    try:
        r = json.loads(xbmc.executeJSONRPC(json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': method, 'params': params or {}})))
        return r.get('result')
    except Exception:
        return None
_HIST_LOCK = threading.Lock()
_MK_LOCK = threading.Lock()         # 11.15: Continue watching events, one at a time (marks.py)       # 3.3: history.json is written in a thread - one writer at a time
_SOUNDS = {'seen': None}


def sounds_apply():
    """11.14.0: the switch "Navigation sounds" (ui_sounds) decides Kodi's interface sounds (resources/lib/uisounds.py);
    at start and whenever the switch changed (onSettingsChanged also fires for every other setting)"""
    try:
        from resources.lib import uisounds
        on = uisounds.wanted(ADDON.getSetting('ui_sounds'))
        if on == _SOUNDS['seen']:
            return
        _SOUNDS['seen'] = on
        val = uisounds.apply(on, _rpc, lambda aid: xbmc.getCondVisibility('System.HasAddon(%s)' % aid))
        if val is not None:
            log('navigation sounds %s: Kodi sound pack = %s' % ('on' if on else 'off', val or 'none'))
    except Exception as e:
        log('navigation sounds: %s' % e, xbmc.LOGWARNING)


AI_SHOWS = os.path.join(PROFILE, 'ai_shows.json')      # shows the viewer asked AI subtitles for (aistatus.py)


def status(text):
    """'' = no AI subtitles are being made. 6.7.3: the property is JSON (ai_status); skins read NovaTV.AISubsText."""
    WIN.setProperty('NovaTV.AISubs', text)
    if not text:
        WIN.clearProperty('NovaTV.AISubsText')


def ai_status(phase, **kw):
    """6.7.3: ONE status of the AI subtitles - Window(Home).Property(NovaTV.AISubs) = JSON {phase, pct, provider,
    ready_min, stage, err} for the BN subtitle window, NovaTV.AISubsText = the same as a readable line (he/en/ru)"""
    from resources.lib import aistatus
    from resources.lib.common import ui_lang
    text = aistatus.pack(phase, **kw)
    WIN.setProperty('NovaTV.AISubs', text)
    WIN.setProperty('NovaTV.AISubsText', aistatus.text(aistatus.parse(text), ui_lang()))
    return text


def _sub_now():
    """-> (index of the showing subtitle track or None, subtitles enabled)"""
    r = _rpc('Player.GetProperties', {'playerid': 1, 'properties': ['currentsubtitle', 'subtitleenabled']}) or {}
    return (r.get('currentsubtitle') or {}).get('index'), bool(r.get('subtitleenabled'))


def forget_file_settings(path):
    """Kodi remembers subtitle/audio track, delays, zoom ... per file (MyVideos 'settings' table).
    Drop them for a played stream so the next start of any video begins clean (history/watched are kept)."""
    import glob
    import sqlite3
    import xbmcvfs
    dbs = sorted(glob.glob(os.path.join(xbmcvfs.translatePath('special://database/'), 'MyVideos*.db')),
                 key=lambda f: int(re.sub(r'\D', '', os.path.basename(f)) or 0))
    if not dbs or not path:
        return 0
    con = sqlite3.connect(dbs[-1], timeout=10)
    try:
        cur = con.execute("DELETE FROM settings WHERE idFile IN (SELECT files.idFile FROM files JOIN path ON "
                          "files.idPath = path.idPath WHERE path.strPath || files.strFilename = ? OR files.strFilename = ?)",
                          (path, path))
        con.commit()
        return cur.rowcount
    finally:
        con.close()


YT_ID = re.compile(r'(?:[?&]file=|video_id=|youtu\.be/|[?&]v=)([\w-]{11})')


def youtube_id(text):
    m = YT_ID.search(text or '')
    return m.group(1) if m and ('youtube' in text or 'youtu.be' in text) else ''


class Flow:
    """Subtitles for ONE video. A flow never touches a later video: every step checks it still owns the player."""

    def __init__(self, player, forced, auto=False):
        self.p = player
        self.gen = player.gen
        self.file = player.file
        self.forced = forced
        self.auto = auto            # forced by "AI for this show" (remembered), not by a press: fails quietly
        self.cancelled = False
        self.held = False
        self.held_at = 0
        self.bar = None

    def same_video(self):
        return self.gen == self.p.gen and self.p.active

    def alive(self):
        return self.same_video() and not self.cancelled

    # ------------------------------------------------------------ "subtitles ready before watching"
    def hold(self):
        """pause at the start while Hebrew subtitles are prepared (setting ai_prepare)"""
        if not xbmc.getCondVisibility('Player.Paused'):
            self.p.pause()
        self.held, self.held_at = True, time.time()
        self.bar = xbmcgui.DialogProgressBG()
        self.bar.create('TeleNova', T('sub_check'))

    def still_held(self):
        """the viewer pressing Play ends the hold; never hold longer than 4 min"""
        if self.held and (not xbmc.getCondVisibility('Player.Paused') or time.time() - self.held_at > 240):
            self.release()
        return self.held

    def release(self):
        if self.bar:
            try:
                self.bar.close()
            except Exception:
                pass
            self.bar = None
        if self.held:
            self.held = False
            # only un-pause the video we paused - never the next one
            if self.same_video() and xbmc.getCondVisibility('Player.Paused'):
                self.p.pause()

    def run(self):
        try:
            self._run()
        except RuntimeError as e:          # playback ended while we were still reading it: nothing to do
            log('subtitles: playback ended (%s)' % e)
        except Exception as e:
            log('subtitles: %s' % e, xbmc.LOGWARNING)
        finally:
            self.release()
            if self.p.flow is self and not self.alive():
                status('')
            elif self.p.flow is self and '"finding"' in WIN.getProperty('NovaTV.AISubs'):
                status('')          # ended before the server took the job and nobody said why: no row left "contacting"

    def fail(self, text, toast=True, icon=None):
        """a hard failure of the AI subtitles: the reason stays on the AI row of the BN subtitle window (with a
        retry) until the next try / the next video; the toast is the short notice"""
        if self.same_video():
            ai_status('failed', err=text)
        if toast:
            xbmcgui.Dialog().notification('TeleNova', text, icon or xbmcgui.NOTIFICATION_WARNING, 6000)

    def restore(self, prev):
        """a hard failure only: the subtitle that showed before the AI track took its place is shown again.
        When nothing showed before, the part of the AI track that did arrive stays on screen (better than nothing)."""
        if not prev or not self.same_video():
            return
        index, enabled = prev
        if not enabled or index is None:
            return
        try:
            if not self.p.isPlayingVideo():
                return
            # only while the AI track is still what is on screen: a subtitle the viewer picked meanwhile (or his
            # "subtitles off") is never replaced by the track that showed before the AI one
            from resources.lib import aistatus
            r = _rpc('Player.GetProperties', {'playerid': 1, 'properties': ['currentsubtitle', 'subtitleenabled']}) or {}
            cur = r.get('currentsubtitle') or {}
            try:
                ai_index = int(WIN.getProperty('NovaTV.AITrack'))
            except ValueError:
                ai_index = None
            if not aistatus.may_restore(True, WIN.getProperty('NovaTV.AIForgot') == self.file, cur.get('index'),
                                        ai_index, bool(r.get('subtitleenabled')), cur.get('name') or ''):
                log('AI subtitles failed - the viewer chose another subtitle / none meanwhile: left as it is')
                return
            self.p.setSubtitleStream(int(index))
            self.p.showSubtitles(True)
            log('AI subtitles failed - back to the previous subtitle (track %s)' % index)
        except RuntimeError:
            pass

    # ------------------------------------------------------------ V7.0: the on-device engine (aieng.py)
    def _audio_fn(self, read, size, duration):
        """-> audio(t0, t1) for the engine, or None when the device cannot read this source"""
        from resources.lib import aiaudio
        path, headers = aiaudio.kodi_url(self.file)        # '|Referer=..' stream headers kept (7.0 fix)
        if '.m3u8' in path.lower():
            import requests

            def get(u):
                r = requests.get(u, timeout=20, headers=headers)
                r.raise_for_status()
                return r.content
            return lambda a, b: aiaudio.hls_window(get, path, a, b)
        if not read:
            return None
        return lambda a, b: aiaudio.extract(read, size, a, b, duration)

    def device_ai(self, preroll=True):
        """V7.0: AI subtitles made on this device -> 'done' | 'stopped' | 'off' | 'unreadable'.
        Pre-roll card (aipre) at the start, then the engine fills the BN AI slot file as it goes."""
        from resources.lib import aikeys, aieng, aiaudio, aipre, aistatus, aiwire
        p, mon = self.p, monitor()
        try:
            duration = float(p.getTotalTime() or 0)
            pos0 = float(p.getTime() or 0)
        except RuntimeError:
            return 'stopped'
        read, size = (None, 0) if '.m3u8' in self.file.lower() else self._reader()
        audio = self._audio_fn(read, size, duration)
        if audio is None:
            return 'unreadable'
        try:                                   # one short read decides whether this device can send the audio
            audio(pos0, pos0 + 4)
        except aiaudio.Unsupported as e:
            log('AI subs (device): %s' % e)
            return 'unreadable'
        except Exception as e:
            log('AI subs (device): audio read failed: %s' % e, xbmc.LOGWARNING)
            return 'unreadable'
        keys = aikeys.from_settings(_ai_get)
        deps = aiwire.build(keys, _ai_get('ai_quality') or 'balanced', PROFILE)
        deps['wait'] = mon.waitForAbort
        if not deps['asr']:
            log('AI subs (device): no Gemini key - nothing can transcribe the audio')
            return 'unreadable'
        eng = aieng.Engine(deps)
        self.p.engine = eng
        tag = p.getVideoInfoTag()
        title = '%s_s%se%s' % (uid(tag) or tag.getIMDBNumber() or tag.getTVShowTitle() or tag.getTitle(),
                               tag.getSeason(), tag.getEpisode())
        dst = _ai_get('ai_dst_lang') or 'he'

        def clock():
            try:
                return p.getTime() if self.alive() else pos0
            except RuntimeError:
                return pos0
        eng.start({'clock': clock, 'src': self.file, 'kind': 'hls' if '.m3u8' in self.file.lower() else 'file',
                   'lang': {'src': 'auto', 'dst': dst}, 'titleId': title, 'duration': duration,
                   'hold': {'maxMs': 15000}, 'audio': audio, 'quality': _ai_get('ai_quality') or 'balanced',
                   'paused': lambda: xbmc.getCondVisibility('Player.Paused')})
        ai_status('translating', mode='ai', provider='device')
        if preroll and not eng.ready():
            # the pre-roll: paused at the resume point while the player buffers; play() at most once, at its end
            pre = aipre.PreRoll(WIN, xbmc.executebuiltin, mon.waitForAbort, T)
            paused_here = False
            if not xbmc.getCondVisibility('Player.Paused'):
                p.pause()
                paused_here = True
            pre.open(aipre.hold_secs(_ai_get('ai_strict_hold') == 'true', 15000))
            while self.alive() and pre.left() > 0 and not eng.ready():
                pre.update(eng.state())
                act = pre.action()
                if act == 'off':
                    eng.stop()
                    pre.close()
                    if paused_here and self.same_video() and xbmc.getCondVisibility('Player.Paused'):
                        p.pause()
                    status('')
                    return 'off'
                if act == 'play' or mon.waitForAbort(0.25):
                    break
            pre.close()
            if paused_here and self.same_video() and xbmc.getCondVisibility('Player.Paused'):
                p.pause()                      # the only un-pause, and only of the video we paused
        ai_dir = os.path.join(PROFILE, 'ai', 'dev')
        os.makedirs(ai_dir, exist_ok=True)
        written, sig = 0, None
        try:
            while self.alive() and not mon.abortRequested():
                st = eng.state()
                WIN.setProperty('NovaTV.AIEngine', json.dumps(dict(st, src='auto', dst=dst)))
                cues = eng.cues()
                now_sig = (len(cues), sum(c.get('level', 0) for c in cues))
                if cues and now_sig != sig and (written == 0 or st['covered'] - written >= 60 or
                                                 st['phase'] in ('refining', 'stopped')):
                    srt_path = aistatus.slot_path(ai_dir, 'BN AI.%s.srt' % dst, WIN.getProperty('NovaTV.AILoaded'))
                    os.makedirs(os.path.dirname(srt_path), exist_ok=True)
                    with open(srt_path, 'w', encoding='utf-8') as f:
                        f.write(eng.srt())
                    WIN.setProperty('NovaTV.AISrt', srt_path)
                    if not (WIN.getProperty('NovaTV.SubsChosen') == self.file and not self.forced):
                        p.setSubtitles(srt_path)
                        WIN.setProperty('NovaTV.AILoaded', srt_path)
                        p.chosen = self.gen
                        p.showSubtitles(True)
                    written, sig = st['covered'], now_sig
                if st['phase'] == 'error' and st.get('err') == 'asr_quota':
                    ai_status('failed', err=T('ai_asrquota'))
                else:
                    ai_status('translating', pct=st['pct'], provider=(st.get('model') or '').split(':')[0], mode='ai')
                if getattr(self.p, 'engine', None) is not eng:
                    return 'stopped'               # language change / AI off: a new flow owns the engine
                if mon.waitForAbort(3):
                    break
        finally:
            eng.stop()
            WIN.clearProperty('NovaTV.AIEngine')
        return 'done'

    # ------------------------------------------------------------ 4.0: what the video really carries
    def _reader(self):
        """-> (read(offset, length) -> bytes, size) for the playing file, or (None, 0) when it cannot be read here"""
        path = self.file
        if path.startswith(('http://', 'https://')):
            import requests
            from urllib.parse import parse_qsl, unquote
            url, _, opts = path.partition('|')
            headers = dict((k, unquote(v)) for k, v in parse_qsl(opts)) if opts else {}
            headers = dict((k, v) for k, v in headers.items() if k.lower() in ('user-agent', 'referer', 'cookie', 'authorization'))
            headers.setdefault('User-Agent', 'TeleNova-subprobe')        # the Telegram engine serves it behind the player
            sess = requests.Session()

            def read(off, length):
                r = sess.get(url, headers=dict(headers, Range='bytes=%d-%d' % (off, off + length - 1)), timeout=25, stream=True)
                try:
                    if r.status_code not in (200, 206):
                        return b''
                    if r.status_code == 200 and off:
                        return b''                               # the server ignores ranges: nothing is downloaded whole
                    return r.raw.read(length)
                finally:
                    r.close()
            r = sess.get(url, headers=dict(headers, Range='bytes=0-0'), timeout=20, stream=True)
            try:
                total = r.headers.get('Content-Range', '').rpartition('/')[2]
                size = int(total) if total.isdigit() else 0
            finally:
                r.close()
            return (read, size) if size else (None, 0)
        if os.path.isfile(path):
            def read_file(off, length):
                with open(path, 'rb') as f:
                    f.seek(off)
                    return f.read(length)
            return read_file, os.path.getsize(path)
        return None, 0

    def verify_embedded(self):
        """True = the video has Hebrew subtitles of its own (they were switched on): nothing is searched or generated.
        Sets Window(Home).Property(NovaTV.HebInside) to yes / no / '' (could not be told - the labels decide)."""
        from resources.lib import subdetect, subprobe
        p = self.p
        subs = subdetect.tracks() or []
        res, began = None, time.time()
        if subs and (ADDON.getSetting('sub_verify') or 'true') != 'false':
            try:
                # 6.7.5 (D7): a Telegram file streamed by this box is not read by the check during its first 10 s
                # of playback - the check's own reads (up to 24 MB from the same Telegram line) arrived together
                # with the player's first reads and made the video stop to buffer right after it started.
                # Any other file is read at once, as before. hubwait.probe_delay holds the rule (and its limit).
                from resources.lib import hubwait
                waited, mon = 0.0, monitor()
                while self.alive():
                    d = min(0.5, hubwait.probe_delay(self.file, subdetect.play_secs(), waited))
                    if d <= 0 or mon.waitForAbort(d):
                        break
                    waited += d
                if waited:
                    log('subtitles: local stream - the check waited %.1fs for the start of playback' % waited)
                    began = time.time()
                read, size = self._reader()
                if read:
                    res = subprobe.probe(read, size, budget=24 * 1048576,
                                         alive=lambda: self.alive() and time.time() - began < 25)
            except Exception as e:
                log('subtitles: the file could not be read for the check (%s)' % str(e)[:100])
        dec = subprobe.decide(subs, res)
        tracks = (res or {}).get('tracks') or []
        p.not_hebrew = set(int(subs[i].get('index', i)) for i, t in enumerate(tracks[:len(subs)])
                           if t['verdict'] in ('other', 'broken', 'empty'))
        log('subtitles: %d track(s), %.1f MB read in %.1fs: %s -> Hebrew inside: %s (%s)%s' % (
            len(subs), (res or {}).get('read', 0) / 1048576.0, time.time() - began,
            ', '.join('%s=%s' % (t['lang'] or 'und', t['verdict']) for t in tracks) or 'not read',
            dec['hebrew'], dec['why'], '' if dec['certain'] else ' [by label]'), xbmc.LOGINFO)
        if not self.alive():
            WIN.clearProperty('NovaTV.HebInside')
            return False
        if dec['hebrew'] == 'yes' and dec['index'] >= 0:
            WIN.setProperty('NovaTV.HebInside', 'yes')
            p.chosen = p.gen
            WIN.setProperty('NovaTV.SubsChosen', self.file)
            try:
                p.setSubtitleStream(dec['index'])
                p.showSubtitles(True)
            except RuntimeError:
                pass
            return True
        WIN.setProperty('NovaTV.HebInside', 'no' if dec['certain'] else '')
        return False

    def hardsub_check(self):
        """Subtitles that are part of the picture. Runs next to the search (it needs frames with speech, half a
        minute into the film): burned-in Hebrew -> our subtitles are not needed; another language -> black box."""
        from resources.lib import hardsub, subdetect
        p, mon = self.p, monitor()
        try:
            tag = p.getVideoInfoTag()
            hint = hardsub.name_hint(self.file, tag.getTitle(), xbmc.getInfoLabel('Player.Filename'))
        except Exception:
            hint = ''
        key = ADDON.getSetting('gemini_key').strip()
        found, certain = '', False
        if key and (ADDON.getSetting('hc_detect') or 'true') != 'false':
            import requests
            # up to three rounds of three frames: a round without speech says nothing. A second / third round is
            # taken only when the name promises burned-in subtitles or the first answer was not clear.
            for rnd in range(3):
                pngs, tries = [], 0
                while self.alive() and len(pngs) < 3 and tries < 8:
                    if mon.waitForAbort(10 if (tries or rnd) else 1):
                        return
                    if subdetect.play_secs() < 40 or xbmc.getCondVisibility('Player.Paused'):
                        continue                         # titles and logos first; a paused picture shows the same frame
                    tries += 1
                    try:
                        cap = xbmc.RenderCapture()
                        w = 960
                        h = int(w / max(1.0, float(cap.getAspectRatio() or 1.78)))
                        cap.capture(w, h)
                        img = cap.getImage(2000)
                        if img and len(img) >= w * h * 4 and not hardsub.dull(img, w, h):
                            pngs.append(hardsub.png(bytes(img), w, h))
                    except Exception as e:
                        log('hard-coded subtitles: no frame (%s)' % str(e)[:80])
                        tries = 99
                if len(pngs) < 2 or not self.alive():
                    break
                frames = hardsub.ask_gemini(key, pngs, requests.post, log=log)
                if not frames:
                    break
                found, certain = hardsub.verdict(frames)
                log('subtitles: frames round %d: %s -> %s' % (rnd + 1, ' '.join(
                    (f.get('script') or '?') if f.get('subtitle') else '-' for f in frames if isinstance(f, dict)), found or 'unclear'))
                if found in ('hebrew', 'foreign') and certain:
                    break
                if found == 'none' and not hint:
                    break
                found, certain = '', False
        if not found and hint:
            found, certain = hint, False
        if not self.alive() or not found or found == 'none':
            if found == 'none':
                log('subtitles: no subtitles in the picture itself', xbmc.LOGINFO)
            return
        log('subtitles: burned into the picture: %s (%s)' % (found, 'seen in the frames' if certain else 'by the file name'), xbmc.LOGINFO)
        if found == 'hebrew' and certain:
            # the film has its Hebrew subtitles in the picture: whatever was added on top is switched off again
            WIN.setProperty('NovaTV.HebInside', 'yes')
            self.cancelled = True
            status('')
            try:
                if WIN.getProperty('NovaTV.SubsManual') != self.file:
                    p.showSubtitles(False)
            except RuntimeError:
                pass
            xbmcgui.Dialog().notification('TeleNova', u'בסרט יש כתוביות עברית צרובות בתמונה',
                                          xbmcgui.NOTIFICATION_INFO, 4000, False)
        elif found == 'foreign':
            if hardsub.box_on(_rpc, BOX_FILE):
                log('subtitles: black box behind the Hebrew subtitles (foreign subtitles in the picture)', xbmc.LOGINFO)

    def _run(self):
        p, mon = self.p, monitor()
        if '/live/' in self.file and xbmcgui.Window(10000).getProperty('BN.LiveSubs'):
            return                                   # NovaTV's live-subtitle stream carries its own subtitles
        if xbmc.getCondVisibility('PVR.IsPlayingTV | PVR.IsPlayingRadio | VideoPlayer.Content(livetv)'):
            if self.forced and not self.auto:
                self.fail(T('ai_nolive'))
            return                                   # live TV: no end, nothing to transcribe ahead
        path = self.file
        network = path.startswith(('http://', 'https://'))
        import requests
        from resources.lib import aistatus
        base = ADDON.getSetting('sub_server').rstrip('/')
        # a stream of this box itself (the Telegram engine's local proxy) can be read by the subtitle server only
        # when that server runs on this same machine
        local_stream = path.startswith(('http://127.0.0.1', 'http://localhost'))
        server_local = '127.0.0.1' in base or 'localhost' in base
        ai_possible = network and (not local_stream or server_local)
        if self.forced and self.auto and not aistatus.auto_stays_forced(ai_possible, lambda: _server_up(base)):
            # 6.7.4: a remembered show on a video AI cannot read, or while the subtitle server is off (_server_up
            # tries one re-discovery): the normal order runs as if nothing was remembered - no toast, no failed row
            log('AI subs: remembered show, AI not available now (%s) - the normal order'
                % ('stream of this box' if not ai_possible else 'subtitle server not reachable'))
            self.forced = False
        if not self.alive():
            return
        use_ai = self.forced or ADDON.getSettingBool('ai_subs')
        # 11.14.0: the preferred subtitle source (settings > Subtitles, subs_pref_source) is tried first
        pref = aistatus.pref_source(ADDON.getSetting('subs_pref_source'))
        if self.forced and not self.auto:
            WIN.clearProperty('NovaTV.AIForgot')     # a press is the viewer's newest word: AI
            WIN.setProperty('NovaTV.AIPick', self.file)
        if not self.forced:
            # 3.1.1 - the start of a video, in order, nothing here pauses the video before step 3:
            # 1. this video's own Hebrew track: chosen as soon as the player lists it (about a second) - done,
            #    nothing is searched (All_Subs is told the same by its guard v12)
            # 3.3: the track list of a slow stream (Telegram, IPTV VOD) can arrive a few seconds after the picture:
            # wait until it stopped changing (at most 8 s) instead of a fixed 3 s
            from resources.lib import subdetect
            # 4.0: the label of a track is not proof. While the track list settles nothing is decided; then the TEXT
            # of the tracks is read from the file itself (subprobe.py) and that decides - a track marked Hebrew that
            # holds English, an empty one or one in a broken encoding no longer stops the search, and Hebrew in a
            # track without any label is found and switched on. All_Subs waits for this verdict (guard v17).
            WIN.setProperty('NovaTV.HebInside', 'wait')
            seen, steady = -1, 0
            for _ in range(16):
                n = len(subdetect.tracks() or [])
                steady = steady + 1 if n == seen else 0
                seen = n
                if not p.isPlayingVideo():
                    WIN.clearProperty('NovaTV.HebInside')
                    return
                if steady >= 3 and subdetect.play_secs() >= 3:      # read as a label: never raises on a closing video
                    break
                if mon.waitForAbort(0.5) or not self.alive():
                    WIN.clearProperty('NovaTV.HebInside')
                    return
            try:
                inside = self.verify_embedded()
            except Exception as e:
                log('subtitles: check of the embedded tracks failed: %s' % e, xbmc.LOGWARNING)
                WIN.clearProperty('NovaTV.HebInside')
                inside = p.has_hebrew()
            if inside or not self.alive():
                return
            # subtitles burned into the picture: Hebrew ones end the search, foreign ones get a black box (hardsub.py)
            if not subdetect.is_live():
                threading.Thread(target=self.hardsub_check, daemon=True).start()
            # 3.3: a live stream opened by its address (not through the TV service) has no subtitle file to wait
            # for and nothing to transcribe ahead - the same rule All_Subs follows (guard v14)
            if subdetect.is_live():
                log('subtitles: live stream - nothing to search')
                return
            # 2. is AI generation possible at all? one short check; without a reachable server nothing waits for it
            kind = p.getVideoInfoTag().getMediaType()
            server_ok = False
            # V7.0: the device itself makes the subtitles when it has keys; the PC is only an optional accelerator
            # (11.14.0: machine translation preferred - only the server makes it; the device makes AI)
            device_ok = use_ai and pref != 'mt' and _device_possible()
            if use_ai and ai_possible and not device_ok:
                server_ok = _server_up(base)
                if not server_ok and not self.alive():
                    return
            # 3. the video is paused only when the AI server really answers and the viewer asked for it
            # (the on-device engine has its own pre-roll card, aipre.py)
            if server_ok and kind in ('movie', 'episode') and ADDON.getSettingBool('ai_prepare'):
                self.hold()
            # a human Hebrew subtitle (All_Subs) gets its chance while the video already plays
            # 11.14.0: not when AI / machine translation is the preferred source - that one starts at once
            wait = int(ADDON.getSetting('ai_wait') or 10) if aistatus.waits_for_human(pref) else 0
            for i in range(wait):
                if mon.waitForAbort(1) or not self.alive():
                    return
                if p.has_hebrew():
                    return
                if self.bar:
                    self.bar.update(int(i * 50 / max(1, wait)), 'TeleNova', T('sub_check'))
                self.still_held()
            if not use_ai or not self.alive():
                return
            if not server_ok and not device_ok:
                log('AI subs: %s' % ('stream of this box - the subtitle server cannot read it' if not ai_possible
                                     else 'subtitle server not reachable'))
                return
        # 11.14.0: an automatic start with machine translation preferred goes to the server (the device makes AI)
        if not (not self.forced and pref == 'mt') and _device_possible() and (network or os.path.isfile(path)):
            # the pre-roll card pauses only when it comes at the start (forced run); after the human-subtitle
            # wait the video has played for a while, so the engine fills the slot without freezing the scene
            res = self.device_ai(preroll=self.forced)
            if res in ('done', 'stopped', 'off') or not self.alive():
                return
            # the device cannot read this audio (AC3/DTS, encrypted HLS ...): the PC only when it answers in 0.5 s
            if res != 'unreadable' or not ai_possible or _ai_get('ai_pc_boost') == 'false' or not _server_up(base, 0.5):
                if self.forced:
                    self.fail(T('ai_noaudio') if res == 'unreadable' else T('ai_empty'), toast=not self.auto)
                return
            log('AI subs: the device cannot read the audio - the PC accelerator takes it')
        if not network:
            log('AI subs: not a network stream (%s)' % path[:60])
            if self.forced:
                self.fail(T('ai_nonet'), toast=not self.auto)
            return
        if self.forced and not ai_possible:
            self.fail(T('ai_noserver'), toast=not self.auto)
            return
        if self.forced:
            discover_server()                   # the button: re-find the PC if its address changed
        base = ADDON.getSetting('sub_server').rstrip('/')
        tag = p.getVideoInfoTag()
        job = {'url': path, 'title': tag.getTVShowTitle() or tag.getTitle(), 'season': tag.getSeason(),
               'episode': tag.getEpisode(), 'imdb': tag.getIMDBNumber(), 'tmdb': uid(tag),
               'position': p.getTime(), 'gemini_key': ADDON.getSetting('gemini_key'),
               # 6.7: Claude translates when Gemini fails (body only, never in the URL); the server picks by ai_provider
               'claude_key': ADDON.getSetting('claude_key'), 'claude_model': ADDON.getSetting('claude_model'),
               'ai_provider': ADDON.getSetting('ai_provider') or 'auto'}
        # YouTube plays through its local proxy: the PC cannot open that URL - send the video id instead
        # 'mt' = machine translation only (Auto, no AI); 11.14.0: also an automatic start when it is the preferred source
        mode = aistatus.start_mode(pref, WIN.getProperty('NovaTV.AIMode'), self.forced)
        WIN.clearProperty('NovaTV.AIMode')
        job['mode'] = mode
        ai_status('finding', mode=mode)
        # what showed before the AI track: put back only when the AI subtitles fail for good
        prev, switched = _sub_now(), False
        yid = youtube_id(path + ' ' + xbmc.getInfoLabel('Player.FilenameAndPath') + ' ' +
                         xbmc.getInfoLabel('Player.FolderPath'))
        if yid:
            job['youtube_id'] = yid
        try:
            r = requests.post(base + '/jobs', json=job, timeout=10)
            r.raise_for_status()
            job_id = r.json()['id']
        except Exception as e:
            log('AI subs server: %s' % e, xbmc.LOGWARNING)
            self.fail(T('ai_noserver'), toast=not self.auto)      # a remembered show fails quietly (row only)
            return
        # "by your request" only when somebody really pressed; a remembered show starts like the automatic flow
        xbmcgui.Dialog().notification('TeleNova', T('ai_forced') if self.forced and not self.auto else T('ai_start'),
                                      xbmcgui.NOTIFICATION_INFO, 5000)
        remembered, pending = False, False      # "AI for this show" written once; a part that waits in the menu

        def kept():
            """the viewer's own subtitle stays on screen (aistatus.keeps_choice): his last choice wins both ways"""
            return aistatus.keeps_choice(self.forced, other, WIN.getProperty('NovaTV.SubsChosen') == self.file,
                                         WIN.getProperty('NovaTV.AIForgot') == self.file,
                                         WIN.getProperty('NovaTV.AIPick') == self.file)
        loaded_upto, last_note, down_since, warned = -1.0, 0, 0, False
        info = {'phase': 'translating', 'mode': mode}
        other = False       # Hebrew from another source (All_Subs / YouTube captions) arrived before the AI
        # 3.3: loaded_upto also moves when there were no cues yet - "ready"/"stored" need a file that really exists
        have_file, srt_path = False, ''
        ai_dir = os.path.join(PROFILE, 'ai', job_id)
        os.makedirs(ai_dir, exist_ok=True)
        while self.alive() and not mon.abortRequested():
            try:
                # 4.2.5: the position travels with every poll - the server transcribes just ahead of it and pauses
                # when the polls stop (it used to work through the whole film after the viewer had left)
                try:
                    pos = p.getTime() if self.alive() else 0
                except RuntimeError:            # stopped between the check and the read
                    pos = 0
                r = requests.get('%s/jobs/%s' % (base, job_id), params={'pos': '%.0f' % pos}, timeout=10)
                if r.status_code == 200 and (r.json() or {}).get('state') == 'stopped':
                    job['position'] = pos
                    r = requests.post(base + '/jobs', json=job, timeout=10)     # an old job the server let go of
                if r.status_code == 404:        # server restarted: hand the job over again (it resumes)
                    job['position'] = p.getTime() if self.alive() else job['position']
                    r = requests.post(base + '/jobs', json=job, timeout=10)
                st = r.json()
                down_since, warned = 0, False
            except Exception:
                down_since = down_since or time.time()
                if time.time() - down_since > 120 and not warned:
                    if not self.auto:
                        xbmcgui.Dialog().notification('TeleNova', T('ai_noserver'), xbmcgui.NOTIFICATION_WARNING, 5000)
                    warned = True
                    ai_status('waiting', **dict((k, v) for k, v in info.items() if k not in ('phase', 'err')))
                    discover_server()
                    base = ADDON.getSetting('sub_server').rstrip('/')
                if mon.waitForAbort(5):
                    return
                continue
            pct = int(st.get('progress', 0))
            info = aistatus.from_server(st, mode)
            # made in the background while a subtitle the viewer has / chose keeps showing: the menu marks that one
            info['bg'] = kept()
            if st.get('state') not in ('done', 'error'):
                line = ai_status(**info)
                now = time.time()
                if now - last_note > 60:
                    from resources.lib.common import ui_lang
                    xbmcgui.Dialog().notification(T('ai_progress'), aistatus.text(aistatus.parse(line), ui_lang()),
                                                  xbmcgui.NOTIFICATION_INFO, 3000, False)
                    last_note = now
            ready = float(st.get('ready_until', 0))
            done = st.get('state') == 'done'
            if self.still_held() and self.bar:
                self.bar.update(50 + min(49, pct // 2), 'TeleNova', '%s %d%%' % (T('ai_prepare'), pct))
            # load the first part as soon as it exists, then again for every meaningful new chunk and at the end
            # (11.14.0: with AI / machine translation preferred, the AI part takes the screen from a human subtitle
            # that showed first; one the viewer picked by hand still stays, as before)
            if not self.forced and loaded_upto < 0 and not other and aistatus.waits_for_human(pref) and p.has_hebrew():
                # the fastest source wins: keep it on screen, the AI goes on in the background (BN subtitle window)
                other = True
                log('AI subtitles: Hebrew from another source is already showing - AI continues in the background')
            first = loaded_upto < 0 and ready > 0
            # 6.7.4: a part that waited in the menu is put on screen as soon as the viewer presses the AI row
            if first or ready - loaded_upto >= 120 or (done and ready > loaded_upto) or (pending and not kept()):
                try:
                    data = requests.get('%s/jobs/%s/srt' % (base, job_id), timeout=20).content
                    if not self.alive():
                        return
                    if b'-->' not in data:
                        # nothing to show yet: never hand Kodi an empty file ("Unable to create subtitle parser")
                        log('AI subtitles: no cues yet (%d bytes) - not loaded' % len(data))
                        loaded_upto = ready if not done else loaded_upto
                        if done:
                            raise RuntimeError('empty result')
                    else:
                        # 6.7.3: ONE reusable track named "BN AI" instead of a new "BN AI 12m" per part (they piled
                        # up in the subtitle list). Kodi keys an external subtitle by its path and does not re-read
                        # the path that is showing, so the parts alternate between two folders: same name, and the
                        # player re-opens the file because the path differs from the one on screen. At most two
                        # entries exist; the BN subtitle window folds them into its single AI row.
                        # The folder is NOT a counter of parts: it is always the one Kodi did not load last
                        # (NovaTV.AILoaded - kept across flows / retries, also set by the menus when they load the
                        # file). A part that waits in the menu overwrites the waiting file and flips nothing.
                        name = 'BN AI' if job.get('mode') != 'mt' else 'BN auto'
                        srt_path = aistatus.slot_path(ai_dir, name + '.he.srt', WIN.getProperty('NovaTV.AILoaded'))
                        os.makedirs(os.path.dirname(srt_path), exist_ok=True)
                        with open(srt_path, 'wb') as f:
                            f.write(data)
                        WIN.setProperty('NovaTV.AISrt', srt_path)          # the BN subtitle window offers it
                        if kept():
                            # the viewer picked a subtitle by hand: keep it; the AI file waits in the BN menu
                            log('AI subtitles ready up to %ds - kept the viewer\'s choice' % ready)
                            loaded_upto = ready
                            have_file = True
                            pending = True
                        else:
                            pending = False
                            before = len(p.getAvailableSubtitleStreams())
                            p.setSubtitles(srt_path)      # adds the file and makes it the active track
                            WIN.setProperty('NovaTV.AILoaded', srt_path)
                            p.chosen = self.gen
                            p.showSubtitles(True)
                            mon.waitForAbort(1)
                            if not self.same_video() or not p.isPlayingVideo():
                                return              # the video is closing: never touch the player mid-close (crash)
                            shown = len(p.getAvailableSubtitleStreams()) > before or _current_sub_is(name)
                            if shown:
                                switched = True
                                at = _sub_now()[0]
                                if at is not None:
                                    WIN.setProperty('NovaTV.AITrack', str(at))
                                show = job['title'] if tag.getTVShowTitle() else ''
                                # once per video, and never again after the viewer went back to a human subtitle /
                                # none (subsmenu sets NovaTV.AIForgot) - a later part must not undo his "forget"
                                if aistatus.may_remember(self.forced, self.auto, job.get('mode'), remembered,
                                                         WIN.getProperty('NovaTV.AIForgot') == self.file, show):
                                    remembered = True
                                    try:            # "AI for this show": the next episodes start with AI by themselves
                                        aistatus.remember(AI_SHOWS, show)
                                    except Exception as e:
                                        log('AI show memory: %s' % e, xbmc.LOGWARNING)
                            log('AI subtitles loaded up to %ds (%s)%s' % (ready, 'button' if self.forced else 'auto',
                                                                          '' if shown else ' - Kodi did not list the track'))
                            loaded_upto = ready
                            have_file = True
                            if done and not shown:
                                raise RuntimeError('player did not accept the subtitle file')
                    if self.still_held() and (done or ready >= job['position'] + 120):
                        self.release()      # the first part is subtitled: start watching
                except Exception as e:
                    log('AI subs load: %s' % e, xbmc.LOGWARNING)
                    if done:
                        self.fail(T('ai_empty'), toast=not self.auto)
                        if switched:
                            self.restore(prev)
                        return
            if done and have_file:
                try:                                   # every created subtitle also goes to the subtitle store
                    from resources.lib import player_menus, substore
                    base = substore.video_base(job['title'], job['season'], job['episode'], self.file)
                    with open(srt_path, encoding='utf-8', errors='replace') as f:
                        stored = substore.save(player_menus.subs_folder(), base, 'he', 'auto' if job.get('mode') == 'mt' else 'ai',
                                               text=f.read())
                    WIN.setProperty('NovaTV.PrimaryFile', srt_path)
                    log('subtitle stored: %s' % stored)
                except Exception as e:
                    log('subtitle store: %s' % e, xbmc.LOGWARNING)
            if done:
                if have_file:
                    status('')
                    xbmcgui.Dialog().notification('TeleNova', T('ai_ready'), xbmcgui.NOTIFICATION_INFO, 4000)
                else:
                    self.fail(T('ai_empty'), toast=not self.auto)
                return
            if st.get('state') == 'error':
                # the real reason stays on the AI row of the BN subtitle window (press = retry)
                reason = aistatus.clean_err(st.get('error')) or T('error')
                self.fail(reason, toast=not self.auto, icon=xbmcgui.NOTIFICATION_ERROR)
                if switched:
                    self.restore(prev)
                return
            if mon.waitForAbort(5):
                return


def _ai_get(sid):
    """V7.0: an AI setting - this add-on's own value, else the one web sync wrote to TeleScope (web/twins.js maps
    the 7.0 AI ids to plugin.video.telescope)"""
    v = ADDON.getSetting(sid)
    if v:
        return v
    try:
        import xbmcaddon
        return xbmcaddon.Addon('plugin.video.telescope').getSetting(sid) or ''
    except Exception:
        return ''


def _device_possible():
    """V7.0: on-device AI subtitles are possible when AI is not off and a Gemini key exists (Claude alone cannot hear)"""
    if (_ai_get('ai_mode') or 'auto') == 'off':
        return False
    from resources.lib import aikeys
    keys = aikeys.from_settings(_ai_get)
    return bool(keys['gemini'])                 # only Gemini transcribes; a Claude-only setup keeps the PC route


_SERVER = {'at': 0.0, 'ok': False, 'base': ''}


def _server_up(base, timeout=1.5):
    """the AI subtitle server answers (1.5 s check (V7.0: 0.5 s when it is only an accelerator), remembered for a minute; one LAN re-discovery when it does not)"""
    import requests
    if _SERVER['base'] == base and time.time() - _SERVER['at'] < 60:
        return _SERVER['ok']
    ok = False
    try:
        ok = requests.get(base + '/health', timeout=timeout).status_code == 200
    except Exception:
        ok = False
    if not ok and timeout >= 1.5 and '127.0.0.1' not in base and 'localhost' not in base:
        try:
            discover_server()
            nb = ADDON.getSetting('sub_server').rstrip('/')
            if nb != base:
                base = nb
                ok = requests.get(base + '/health', timeout=1.5).status_code == 200
        except Exception:
            ok = False
    _SERVER.update(at=time.time(), ok=ok, base=base)
    return ok


def _read_sub(path):
    data = open(path, 'rb').read()
    for enc in ('utf-8-sig', 'cp1255', 'latin-1'):
        try:
            return data.decode(enc)
        except UnicodeDecodeError:
            continue
    return ''


def align_job():
    """a subtitle placed by All_Subs (guard v10 sets BN.LastSubFile) is timed for some release, not necessarily this
    file: the subtitle server aligns it to this video's speech (offset + frame-rate drift, server/subalign.py) and the
    synced copy replaces it. Only .srt; nothing happens when the server is away or the file is already in sync."""
    win, mon, seen = xbmcgui.Window(10000), monitor(), ''
    waiting, since = '', 0.0
    while not mon.waitForAbort(2):
        f = win.getProperty('BN.LastSubFile')
        if not f or f == seen:
            continue
        # 3.3: a file announced a moment before the playback registers is tried again on the next ticks
        # (at most 30 s for the same file) instead of being skipped for good
        if f != waiting:
            waiting, since = f, time.time()
        if time.time() - since > 30:
            seen = f
            continue
        from resources.lib.player_menus import _pl
        p = _pl()                     # the process's ONE Player (per-call Players crashed Kodi)
        try:
            if not f.lower().endswith('.srt') or ADDON.getSetting('auto_align') == 'false':
                seen = f              # never eligible
                continue
            if not p.isPlayingVideo():
                continue              # nothing plays yet: left unseen
            seen = f
            path = p.getPlayingFile()
            tag = p.getVideoInfoTag()
            spec = {'url': path, 'title': tag.getTVShowTitle() or tag.getTitle(), 'season': tag.getSeason(),
                    'episode': tag.getEpisode(), 'tmdb': uid(tag), 'srt': _read_sub(f)}
            yid = youtube_id(path + ' ' + xbmc.getInfoLabel('Player.FilenameAndPath'))
            if yid:
                spec['youtube_id'] = yid
            base = ADDON.getSetting('sub_server').rstrip('/')
            if not base:
                continue
            r = _post_wait(base + '/align', spec, 240, mon)
            if r is None:
                return                # Kodi is closing
            info = r.get('info') or {}
            log('subtitle align %s: %s' % (os.path.basename(f), info))
            if not r.get('srt') or not p.isPlayingVideo() or p.getPlayingFile() != path:
                continue
            # the viewer (or the AI flow) chose another subtitle meanwhile: keep that choice
            if win.getProperty('NovaTV.SubsChosen') == path or win.getProperty('BN.LastSubFile') != f:
                log('subtitle align: another subtitle was chosen meanwhile - synced copy not loaded')
                continue
            out = os.path.join(PROFILE, 'aligned')
            os.makedirs(out, exist_ok=True)
            name = os.path.splitext(os.path.basename(f))[0]
            name = re.sub(r'\.(he|heb|iw)$', '', name)[:80] + ' BN sync.he.srt'
            dst = os.path.join(out, name)
            with open(dst, 'w', encoding='utf-8') as fh:
                fh.write(r['srt'])
            p.setSubtitles(dst)
            drift = '' if info.get('scale', 1) == 1 else ', fps %.3f' % info['scale']
            xbmcgui.Dialog().notification('TeleNova', T('synced') % (info.get('offset', 0), drift), xbmcgui.NOTIFICATION_INFO, 4000)
        except Exception as e:
            log('subtitle align: %s' % e, xbmc.LOGWARNING)


def _post_wait(url, payload, timeout, mon):
    """POST json and wait for the json answer, looking at Kodi's abort flag every second (4.0.2). A thread that sits
    in a blocking socket read is never told that Kodi is closing: Kodi waited 5 s for it and then killed the script.
    Returns None when Kodi closes; raises on errors like requests did."""
    import http.client
    import select
    from urllib.parse import urlsplit
    u = urlsplit(url)
    cls = http.client.HTTPSConnection if u.scheme == 'https' else http.client.HTTPConnection
    c = cls(u.netloc, timeout=10)
    try:
        c.request('POST', (u.path or '/') + ('?' + u.query if u.query else ''), json.dumps(payload).encode('utf-8'),
                  {'Content-Type': 'application/json', 'Connection': 'close'})
        end = time.time() + timeout
        while not select.select([c.sock], [], [], 1.0)[0]:
            if mon.abortRequested():
                return None
            if time.time() > end:
                raise TimeoutError('no answer in %d s' % timeout)
        c.sock.settimeout(10)                       # 7.0.3 R (K3): 30 s held the caller too long
        resp = c.getresponse()
        data = resp.read()
        if resp.status >= 400:
            raise RuntimeError('HTTP %d' % resp.status)
        return json.loads(data.decode('utf-8'))
    finally:
        c.close()


def _current_sub_is(name):
    """the active subtitle track is the file just loaded (a replaced file of the same name keeps the track count)"""
    try:
        r = json.loads(xbmc.executeJSONRPC(json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': 'Player.GetProperties',
                                                        'params': {'playerid': 1, 'properties': ['currentsubtitle']}})))
        return name.split(' ')[0] in ((r.get('result') or {}).get('currentsubtitle') or {}).get('name', '')
    except Exception:
        return False


# ------------------------------------------------------------------ BUG-014: why did a TV channel fail to open?
# 4.2.10: the cause of a failed first open was never established because Kodi's log had rotated by the time anyone
# looked. From now on the lines Kodi wrote about the failed open are classified and kept (addresses reduced to
# scheme://host/...ext - no path, no query, no headers, so no token or subscription login is stored) in
# tv_fail.json in the add-on's profile: the last TV_FAIL_KEEP failures, each with its cause.
TV_FAIL_FILE = 'tv_fail.json'
TV_FAIL_KEEP = 30
TV_FAIL_WINDOW = 45         # seconds of log before the error that belong to the failed open
_TV_URL = re.compile(r'\b([a-z][a-z0-9+.\-]{1,12})://([^\s<>\'"\]\[]+)', re.I)
_TV_EXT = re.compile(r'\.(m3u8?|ts|mpd|mp4|mkv|flv|aac|mp3|php|pvr)$', re.I)
_TV_STAMP = re.compile(r'^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)')
_TV_REL = re.compile(r'OpenFile|OpenInputStream|OpenDemuxStream|Error creating demuxer|CDVDDemuxFFmpeg|ffmpeg\[|'
                     r'CCurlFile|inputstream|InputStream|Playlist Player|unplayable|failed to resolve|'
                     r'GetResolvedPluginResult|GetPluginResult|\[NovaTV\] live |idanplus|pvr\.iptvsimple|'
                     r'OpenLiveStream|HTTP (?:error|response)|Timeout|timed out|EXCEPTION|Traceback', re.I)
_TV_CODE = re.compile(r'(?:Failed with code|HTTP (?:error|response)(?: code)?|returned error|status(?: code)?)[ :=]*(\d{3})\b', re.I)


def tv_mask(text):
    """a log line with every address reduced to scheme://host/...ext; plugin:// keeps the add-on id and, for this
    add-on's live channels, the channel key (ch= / alt=) - never a path, a query or the '|Header=' part"""
    def one(m):
        scheme, rest = m.group(1).lower(), m.group(2)
        rest = rest.split('|')[0]
        head, _, query = rest.partition('?')
        host, _, path = head.partition('/')
        host = host.rsplit('@', 1)[-1]
        if scheme == 'plugin':
            key = re.search(r'(?:^|&)(ch|alt)=([\w\-.%]{1,40})', query)
            return 'plugin://%s/%s' % (host, ('?%s=%s' % key.groups()) if key and host == 'plugin.video.nova' else '')
        if scheme in ('pvr', 'special', 'file'):
            return '%s://%s' % (scheme, head[:120])
        ext = _TV_EXT.search(path)
        return '%s://%s/...%s' % (scheme, host, ext.group(0).lower() if ext else '')
    return _TV_URL.sub(one, text)[:300]


def tv_fail_window(lines, now, window=TV_FAIL_WINDOW):
    """the log lines of the last `window` seconds (a line without a time stamp belongs to the line before it);
    lines whose stamp cannot be read are kept"""
    out, keep = [], True
    for l in lines:
        m = _TV_STAMP.match(l)
        if m:
            try:
                keep = now - time.mktime(time.strptime(m.group(1), '%Y-%m-%d %H:%M:%S')) <= window
            except (ValueError, OverflowError):
                keep = True
        if keep:
            out.append(l)
    return out


def tv_fail_cause(lines):
    """Classify what Kodi's log says about a channel that failed to open. Returns
    {'cause', 'http', 'host', 'via', 'reopen', 'lines'} - cause is one of:
      http_denied  401 / 403 / 410: the address expired (tokenised URL) or the server refuses these headers
      http_limit   429 / 509 / 458: too many connections (the previous channel's connection still open)
      http_missing 404            redirect  a redirect that was not followed / too many redirects
      http_server  5xx            network   timeout, no connection, DNS, TLS
      plugin       the channel's plugin:// address was not resolved (Idan+ / this add-on / YouTube)
      adaptive     inputstream.adaptive refused the manifest or a segment
      demux        the server answered but ffmpeg found no stream in the data (empty / partial first answer)
      unknown      nothing recognisable in the log window"""
    rel = [l for l in lines if _TV_REL.search(l)]
    low = '\n'.join(rel).lower()
    code = 0
    for m in _TV_CODE.finditer('\n'.join(rel)):
        c = int(m.group(1))
        if c >= 300:
            code = c
            break
    if code in (401, 403, 410):
        cause = 'http_denied'
    elif code in (429, 458, 509):
        cause = 'http_limit'
    elif code == 404:
        cause = 'http_missing'
    elif 300 <= code < 400 or 'redirect' in low:
        cause = 'redirect'
    elif code >= 500:
        cause = 'http_server'
    elif re.search(r'timeout was reached|timed out|couldn\'t connect|could not connect|couldn\'t resolve|'
                   r'ssl peer certificate|ssl connect error|connection (?:reset|refused)|failed sending data', low):
        cause = 'network'
    elif re.search(r'failed to resolve|getresolvedpluginresult|getpluginresult.*(?:fail|error)|'
                   r'skipping unplayable item.*plugin://|error <general>: \[plugin\.video\.|idanplus.*(?:error|exception)', low) \
            or ('plugin://' in low and ('traceback' in low or 'exception' in low)):
        cause = 'plugin'
    elif re.search(r'inputstream\.adaptive[^\n]*(?:fail|error|cannot|could not|unable)|'
                   r'cinputstreamaddon[^\n]*(?:fail|error)', low):
        cause = 'adaptive'
    elif re.search(r'error creating demuxer|could not open|error probing|invalid data found|opendemuxstream', low):
        cause = 'demux'
    else:
        cause = 'unknown'
    host = ''
    for l in reversed(rel):                     # the address nearest to the error: the stream that was opened
        m = re.search(r'\bhttps?://([^\s/<>\'"|?\]]+)', l, re.I)
        if m:
            host = m.group(1).rsplit('@', 1)[-1]
            break
    via = 'adaptive' if 'inputstream.adaptive' in low else ('ffmpeg' if ('cdvddemuxffmpeg' in low or 'ffmpeg[' in low) else '')
    opens = []
    for l in rel:                               # two opens within 3 s: a zap or a guide-triggered second open
        m = _TV_STAMP.match(l)
        if m and 'OpenFile' in l:
            try:
                opens.append(time.mktime(time.strptime(m.group(1), '%Y-%m-%d %H:%M:%S')))
            except (ValueError, OverflowError):
                pass
    reopen = any(0 <= b - a <= 3 for a, b in zip(opens, opens[1:]))
    return {'cause': cause, 'http': code, 'host': host, 'via': via, 'reopen': reopen,
            'lines': [tv_mask(l.strip()) for l in rel[-25:]]}


def tv_fail_note(path, kind, log_path=None, now=None):
    """keep what the log says about the TV channel that just failed to open ('first' open or the 'retry');
    returns the stored record. Reads only the last 128 KB of the log; never raises."""
    try:
        now = now or time.time()
        log_path = log_path or xbmcvfs.translatePath('special://logpath/kodi.log')
        with open(log_path, 'rb') as f:
            f.seek(0, 2)
            f.seek(max(0, f.tell() - 131072))
            tail = f.read().decode('utf-8', 'replace').splitlines()[1:]
        rec = tv_fail_cause(tv_fail_window(tail, now))
        rec.update(at=now_str(), kind=kind, channel=tv_mask(path))
        kept = load(TV_FAIL_FILE, [])
        kept = (kept if isinstance(kept, list) else [])[-(TV_FAIL_KEEP - 1):] + [rec]
        save(TV_FAIL_FILE, kept)
        log('TV channel failed to open (%s): cause=%s http=%s host=%s via=%s reopen=%s - kept in %s' % (
            kind, rec['cause'], rec['http'] or '-', rec['host'] or '-', rec['via'] or '-', rec['reopen'], TV_FAIL_FILE))
        return rec
    except Exception as e:
        log('tv failure note: %s' % e, xbmc.LOGWARNING)
        return None


class Player(xbmc.Player):
    """Every new video starts clean: no subtitles, pause, job or status left over from the previous one.
    Only the history ('watched') is carried over."""

    def __init__(self):
        super().__init__()
        self.gen = 0            # bumped on every start/end: flows of an older video stop by themselves
        self.file = ''
        self.active = False
        self.flow = None
        self.engine = None                  # V7.0: the on-device AI engine of the playing video (aieng.Engine)
        self.chosen = 0         # gen whose subtitles were deliberately switched on
        self.lock = threading.Lock()

    def playing_file(self):
        try:
            return self.getPlayingFile() if self.isPlayingVideo() else ''
        except RuntimeError:
            return ''

    def onAVStarted(self):
        try:        # V10 P0: the picture is up = the last stage of a press that began in a nova list (tnperf: once per
            from resources.lib import tnperf            # press, nothing without a press in the last minutes)
            tnperf.mark('av_started', 'nova')
        except Exception:
            pass
        # 3.3: the "one more try" channel belongs to the playback it was set for - anything else that plays
        # clears it, so a later unrelated playback error never re-opens an old channel
        try:
            cur = self.getPlayingFile() if self.isPlaying() else ''
        except RuntimeError:
            cur = ''
        if cur and cur != getattr(self, 'tv_try', ''):
            self.tv_try = ''
        path = self.playing_file()
        if not path:
            return
        if self.active and path == self.file:
            return          # the same video announced again (stream switch): keep what the viewer chose
        self.begin(path)
        try:
            self.record_history()
        except Exception as e:
            log('history: %s' % e, xbmc.LOGWARNING)
        try:                # 11.15: Continue watching (marks.py): this playback really started
            self.mk_start(path)
        except Exception as e:
            log('continue watching: %s' % e, xbmc.LOGWARNING)
        # 6.7.3: the viewer asked for AI subtitles on an earlier episode of this show -> AI again, without a press
        again = False
        try:
            from resources.lib import aistatus
            show = self.getVideoInfoTag().getTVShowTitle()
            again = bool(show) and aistatus.remembered(AI_SHOWS, show)
        except Exception as e:
            log('AI show memory: %s' % e, xbmc.LOGWARNING)
        self.start_flow(forced=again, auto=again)

    def begin(self, path):
        with self.lock:
            if self.flow:
                self.flow.cancelled = True
            self.gen += 1
            self.file, self.active, self.flow = path, True, None
        status('')
        WIN.clearProperty('NovaTV.AISrt')            # the previous video's AI file is not offered here
        WIN.clearProperty('NovaTV.AITrack')
        WIN.clearProperty('NovaTV.AILoaded')         # which AI file Kodi holds (the next part goes to the other folder)
        WIN.clearProperty('NovaTV.SubsChosen')
        WIN.clearProperty('NovaTV.AIForgot')         # 6.7.4: "left AI" / "pressed the AI row" belong to one playback
        WIN.clearProperty('NovaTV.AIPick')
        WIN.clearProperty('NovaTV.HebInside')        # 4.0: the verdict about the embedded tracks belongs to one video
        WIN.clearProperty('NovaTV.SubsManual')
        self.not_hebrew = set()                      # tracks labelled Hebrew whose text is not (subprobe)
        self._box_off()
        self.chosen = 0
        gen = self.gen
        # 3.3: live TV keeps the channel's own subtitle choice - only videos start with subtitles off
        live = path.startswith('pvr://') or xbmc.getCondVisibility(
            'PVR.IsPlayingTV | PVR.IsPlayingRadio | VideoPlayer.Content(livetv)')
        if '/live/' in path and WIN.getProperty('BN.LiveSubs'):
            WIN.setProperty('NovaTV.SubsChosen', path)   # the live-subtitle stream: its Hebrew track IS the choice
            self.chosen = gen
        elif not live:
            try:
                self.showSubtitles(False)      # subtitles must be chosen (or generated) for THIS video
            except RuntimeError:
                pass

        for prop in SESSION_PROPS:                     # everything the panels tied to the previous video
            WIN.clearProperty(prop)

        def zero_state():
            """PlaybackSession start (v1.1.0 phase 5): nothing from the previous video carries over"""
            from resources.lib import playerctl
            if monitor().waitForAbort(0.8) or gen != self.gen:
                return
            try:
                # nothing carries over from the previous video - except this video's own remembered manual offset
                want = playerctl.remembered_delay(self.file)
                if abs(playerctl.sub_delay() - want) > 0.001:
                    playerctl.set_sub_delay(want, remember=False)
                if abs(playerctl.audio_delay()) > 0.001:
                    playerctl.set_audio_delay(0.0)
                if abs(playerctl.speed() - 1.0) > 0.05:
                    playerctl.set_speed(1.0)
                playerctl.reset_view()
                policy = ADDON.getSetting('resume_same') or '0'        # 0 ask (Kodi), 1 always, 2 never
                if policy == '2' and self.getTime() > 5:
                    self.seekTime(0)
                # 3.3: the "session start" log line cost 2 JSON-RPC calls at every start - dropped
            except Exception as e:
                log('session reset: %s' % e, xbmc.LOGWARNING)
        threading.Thread(target=zero_state, daemon=True).start()
        threading.Thread(target=self.ab_loop, args=(gen,), daemon=True).start()
        threading.Thread(target=self.skip_loop, args=(gen,), daemon=True).start()     # 4יג
        threading.Thread(target=self.sleep_loop, args=(gen,), daemon=True).start()    # V9.0 4יד
        if not live:
            threading.Thread(target=self.ahead_loop, args=(gen,), daemon=True).start()    # V10 P9

        def again():
            # on playlist auto-advance (next episode) Kodi applies the item's saved subtitle state a moment
            # AFTER onAVStarted: switch off again unless this video's subtitles were chosen in the meantime
            if live:                # 3.3: a TV channel's subtitles stay as the channel / viewer set them
                return
            for delay in (1.0, 2.0):
                if monitor().waitForAbort(delay) or gen != self.gen or self.chosen == gen or \
                        WIN.getProperty('NovaTV.SubsChosen') == path:
                    return
                try:
                    self.showSubtitles(False)
                except RuntimeError:
                    return
        threading.Thread(target=again, daemon=True).start()

    def ahead_loop(self, gen):
        """V10 P9 (flag nextready of the engine's linkspec, its setting link_v10_nextready wins): 5 minutes before an
        episode ends the next one is searched, so the "next episode" press finds a kept list (and, with the flag
        preresolve, its first Real-Debrid row prepared). Off unless the flag is on."""
        try:
            import xbmcaddon
            a = xbmcaddon.Addon('plugin.video.telescope')
            on = a.getSetting('link_v10_nextready')
            if not on:
                with open(os.path.join(xbmcvfs.translatePath(a.getAddonInfo('path')), 'resources', 'lib', 'linkspec.json'), encoding='utf-8') as f:
                    on = json.load(f)['flags'].get('nextready')
            if str(on).lower() != 'true':
                return
            tag = self.getVideoInfoTag()
            tmdb, season, ep, show = uid(tag), tag.getSeason(), tag.getEpisode(), tag.getTVShowTitle()
            if not (tmdb and season > 0 and ep > 0):
                return
            while not monitor().waitForAbort(10) and gen == self.gen and self.isPlayingVideo():
                total = self.getTotalTime()
                if total > 600 and total - self.getTime() <= 300:
                    from resources.lib import providers
                    providers.telegram_sources('episode', tmdb, season, ep + 1, show)
                    return
        except Exception as e:
            log('next episode ahead: %s' % type(e).__name__, xbmc.LOGWARNING)

    def sleep_loop(self, gen):
        """V9.0 (4יד): "Fell asleep" receiver - polls the hub's mailbox only while this video plays and the feature
        is on; "Still watching?" prompt before any pause (sleepkodi.py / sleepwatch.py)"""
        try:
            from resources.lib import sleepkodi
            sleepkodi.run(self, lambda: gen == self.gen)
        except Exception as e:
            log('sleep loop: %s' % e, xbmc.LOGWARNING)

    def skip_loop(self, gen):
        """4יג: Skip intro / recap / credits / Next episode. Chapters of the file (Player.ChapterName) or the times
        learned from the viewer's own skips (setting 'skips', synced; skipintro.py). Sets BN.SkipKind / BN.SkipTo /
        BN.SkipLabel for the OSD button (708) and opens the compact button 1192 when the OSD is closed."""
        from resources.lib import skipintro as SK
        if ADDON.getSetting('skip_button') == 'false' and ADDON.getSetting('skip_auto') != 'true':
            return
        try:
            tag = self.getVideoInfoTag()
            tmdb, season = uid(tag) or '', tag.getSeason()
            episode = tag.getMediaType() == 'episode' or season > 0
            dur = self.getTotalTime()
        except (RuntimeError, AttributeError):
            tmdb, season, episode, dur = '', -1, False, 0
        season = season if season and season > 0 else None
        db = SK.load(ADDON.getSetting('skips'))
        try:                                    # the web player's records (setting skip_db when synced) count too
            if SK.import_web(db, SK.load(ADDON.getSetting('skip_db'))):
                ADDON.setSetting('skips', SK.dump(db))
        except Exception:
            pass
        seg = SK.segments([], dur, db, tmdb, season)
        # 9.0: community database (TheIntroDB) fills what neither chapters nor learned skips cover; background thread
        ep_no = 0
        try:
            ep_no = self.getVideoInfoTag().getEpisode()
        except (RuntimeError, AttributeError):
            pass
        community = {}

        def _cdb():
            def _get(url):
                import urllib.request
                req = urllib.request.Request(url, headers={'User-Agent': 'TeleNova', 'Accept': 'application/json'})
                return json.loads(urllib.request.urlopen(req, timeout=2).read().decode('utf-8'))
            # TheIntroDB: exact episode match only (from_introdb); off unless the viewer turns it on (terms unverified)
            if ADDON.getSetting('skip_introdb') == 'true':
                community.update(SK.fetch_introdb(tmdb, season, ep_no, _get))
            if not community:                   # shared intro store (helper route; flag off on 404)
                def _sget(u):
                    import urllib.request
                    import urllib.error
                    from resources.lib.transfer import HELPER, ORIGIN
                    req = urllib.request.Request(u, headers={'Origin': ORIGIN, 'User-Agent': 'TeleNova',
                                                             'Accept': 'application/json'})
                    try:
                        r = urllib.request.urlopen(req, timeout=8)
                        return r.status, json.loads(r.read().decode('utf-8') or 'null')
                    except urllib.error.HTTPError as he:
                        try:
                            return he.code, json.loads(he.read().decode('utf-8') or 'null')
                        except ValueError:
                            return he.code, None
                try:
                    from resources.lib.transfer import HELPER
                    community.update(SK.store_get(HELPER, SK.store_key(tmdb, season, ep_no), _sget, dur))
                except Exception:
                    pass
        if episode and tmdb and season and ep_no:
            import threading
            threading.Thread(target=_cdb, daemon=True).start()
        names = {'he': {'intro': 'דלג על הפתיח', 'recap': 'דלג על הסיכום', 'credits': 'דלג לסוף', 'next': 'לפרק הבא'},
                 'en': {'intro': 'Skip intro', 'recap': 'Skip recap', 'credits': 'Skip credits', 'next': 'Next episode'},
                 'ru': {'intro': 'Пропустить заставку', 'recap': 'Пропустить пересказ', 'credits': 'Пропустить титры',
                        'next': 'Следующая серия'}}
        try:
            from resources.lib.common import ui_lang
            lab = names.get(ui_lang()) or names['en']
        except Exception:
            lab = names['he']
        auto = ADDON.getSetting('skip_auto') == 'true'
        last_t, shown, done, seen, seen_at = None, '', set(), '', 0.0
        WIN.clearProperty('BN.SkipDone')
        while gen == self.gen and not monitor().abortRequested():
            try:
                t = self.getTime() if self.isPlayingVideo() else None
            except RuntimeError:
                t = None
            kind = to = None
            if t is not None:
                ck, cto = SK.chapter_state(xbmc.getInfoLabel('Player.ChapterName'), xbmc.getInfoLabel('Player.Chapter'),
                                           SK.chapter_marks(xbmc.getInfoLabel('Player.Chapters'), dur), dur, episode)
                if ck:
                    kind, to = ck, cto
                else:
                    if community:                   # community ranges only where the viewer's own data is missing
                        for ck2, cv in list(community.items()):
                            seg.setdefault(ck2, cv)
                        community.clear()
                    kind, to = SK.state(seg, t, has_next=episode)
                # 11.15: Continue watching's end credits (marks.py creditsAt): the learned / community range, or the
                # credits chapter playing now
                try:
                    cr = seg.get('credits')
                    start = float(cr[0]) if cr else None
                    if ck in ('credits', 'next'):
                        start = t if start is None else min(start, t)
                    mk = getattr(self, 'mk', None)
                    if start is not None and mk and mk.get('sid') == gen:
                        mk['segs'] = [{'kind': 'credits', 'start': start}]
                except (TypeError, ValueError, IndexError):
                    pass
                # learning: a forward jump the viewer made by hand (not our button) inside the first minutes
                skipped = WIN.getProperty('BN.SkipDone')
                if episode and last_t is not None and t - last_t > 15 and not skipped and ADDON.getSetting('skip_learn') != 'false':
                    if SK.learn(db, tmdb, season, last_t, t):
                        ADDON.setSetting('skips', SK.dump(db))
                        seg = SK.segments([], dur, db, tmdb, season)
                if skipped:
                    WIN.clearProperty('BN.SkipDone')
                last_t = t
            if kind and auto and kind in ('intro', 'recap') and kind not in done:
                done.add(kind)
                WIN.setProperty('BN.SkipDone', '1')
                if to == 'chapter':
                    xbmc.executebuiltin('Action(ChapterOrBigStepForward)')
                else:
                    self.seekTime(float(to))
                kind = None
            if kind:
                WIN.setProperty('BN.SkipKind', kind)
                WIN.setProperty('BN.SkipTo', str(to))
                WIN.setProperty('BN.SkipLabel', lab.get(kind, kind))
                # the compact button only over the fullscreen video with no other dialog / OSD open, and only for
                # SHOW_TIME seconds (it holds the focus, so OK must not stay bound to skip / Next for the whole segment)
                if seen != kind:
                    seen, seen_at = kind, time.time()
                fresh = time.time() - seen_at <= SK.SHOW_TIME
                if shown != kind and fresh and ADDON.getSetting('skip_button') != 'false':
                    if xbmc.getCondVisibility(SK.COMPACT_OK):
                        shown = kind
                        xbmc.executebuiltin('ActivateWindow(1192)')
                elif not fresh and xbmc.getCondVisibility('Window.IsActive(1192)'):
                    xbmc.executebuiltin('Dialog.Close(1192)')
            elif shown or seen or WIN.getProperty('BN.SkipKind'):
                shown = seen = ''
                if xbmc.getCondVisibility('Control.HasFocus(708)'):
                    xbmc.executebuiltin('SetFocus(201)')  # 708 hides now: focus must not stay on a hidden control
                WIN.clearProperty('BN.SkipKind')
                if xbmc.getCondVisibility('Window.IsActive(1192)'):
                    xbmc.executebuiltin('Dialog.Close(1192)')
            if monitor().waitForAbort(1):
                break
        WIN.clearProperty('BN.SkipKind')
        if xbmc.getCondVisibility('Window.IsActive(1192)'):
            xbmc.executebuiltin('Dialog.Close(1192)')

    def ab_loop(self, gen):
        """A-B loop set in the player settings (Window property 'a,b'), bound to this video"""
        while gen == self.gen and not monitor().abortRequested():
            v = WIN.getProperty('NovaTV.ABLoop')
            if ',' in v:
                try:
                    a, b = [float(x) for x in v.split(',')]
                    if self.isPlayingVideo() and self.getTime() >= b:
                        self.seekTime(a)
                except (ValueError, RuntimeError):
                    pass
            # 3.3: no loop set -> look only every 2 s (was 0.4 s for the whole video)
            if monitor().waitForAbort(0.4 if ',' in v else 2):
                return

    def finish(self):
        with self.lock:
            if self.flow:
                self.flow.cancelled = True
            self.gen += 1
            ended, self.file, self.active, self.flow = self.file, '', False, None
        status('')
        WIN.clearProperty('NovaTV.HebInside')
        self._box_off()
        if ':8765/live/' in (ended or '') or '/live/' in (ended or ''):
            try:            # the live-subtitle stream ended (zap / stop): the server stops re-streaming it
                from resources.lib import livesubs
                livesubs.stream_ended(ended)
            except Exception as e:
                log('live subtitles: %s' % e, xbmc.LOGWARNING)
        if ended.startswith(('http://', 'https://')):
            # Kodi stores the file's settings right after the stop: clear them once it has
            def later():
                monitor().waitForAbort(6)
                try:
                    n = forget_file_settings(ended)
                    if n:
                        log('cleared %d stored player setting(s) of the last video' % n)
                except Exception as e:
                    log('player settings reset: %s' % e, xbmc.LOGWARNING)
            threading.Thread(target=later, daemon=True).start()

    def onPlayBackStopped(self):
        self.mk_event('close')          # 11.15: a stop of Continue watching (or the end, inside the end credits)
        self.finish()

    def onPlayBackEnded(self):
        self.mk_event('ended')          # 11.15: watched to the end: out of Continue watching
        self.finish()

    def onPlayBackPaused(self):
        self.mk_event('pause')          # 11.15: 15 minutes paused = a stop (cancelled by play)

    def onPlayBackResumed(self):
        self.mk_event('play')

    # ------------------------------------------------------------ 11.15: Continue watching (marks.py / markkodi.py)
    def video_facts(self):
        """the playing video as History and Continue watching name it (key, label, play route, TMDb id ...)"""
        tag = self.getVideoInfoTag()
        tmdb_id = uid(tag) or xbmc.getInfoLabel('VideoPlayer.UniqueID(tmdb)')
        show = tag.getTVShowTitle()
        s, e = tag.getSeason(), tag.getEpisode()
        f = {'tmdb': tmdb_id, 'show': show, 's': s, 'e': e, 'title': tag.getTitle(), 'year': tag.getYear()}
        if show and e > 0:
            f['label'] = '%s  S%02dE%02d  %s' % (show, s, e, tag.getTitle())
            f['key'] = 'tv:%s:%s:%s' % (tmdb_id or show, s, e)
            f['play'] = ('plugin://plugin.video.nova/?' + urlencode({'a': 'play', 'm': 'episode', 'id': tmdb_id, 's': s, 'e': e,
                                                                     'q': '%s %s' % (show, tag.getTitle())})) if tmdb_id else ''
        else:
            f['label'] = tag.getTitle() or xbmc.getInfoLabel('Player.Title')
            f['key'] = 'movie:%s' % (tmdb_id or f['label'])
            f['play'] = ('plugin://plugin.video.nova/?' + urlencode({'a': 'play', 'm': 'movie', 'id': tmdb_id, 'q': f['label']})) if tmdb_id else ''
        f['plot'] = (tag.getPlot() or '')[:300]
        f['thumb'] = xbmc.getInfoLabel('Player.Art(thumb)')
        f['fanart'] = xbmc.getInfoLabel('Player.Art(fanart)')
        f['poster'] = xbmc.getInfoLabel('Player.Art(poster)') or xbmc.getInfoLabel('Player.Art(tvshow.poster)') or f['thumb']
        return f

    def mk_start(self, path):
        """a new video: what Continue watching needs of it (only a TMDb title with a place: never live TV) + the
        'playing' event (the lock and a History row's play-from were for this playback only)"""
        from resources.lib import markkodi
        old = getattr(self, 'mk', None)
        if old and not old.get('closed') and old.get('sid') != self.gen:
            self.mk_event('close', old)              # replaced without a stop: the old video's stop
        self.mk = None
        WIN.clearProperty(markkodi.MARK_OK)
        live = path.startswith('pvr://') or '/live/' in path or xbmc.getCondVisibility(
            'PVR.IsPlayingTV | PVR.IsPlayingRadio | VideoPlayer.Content(livetv)')
        if live or not self.isPlayingVideo():
            return
        f = self.video_facts()
        if not str(f.get('tmdb') or '').isdigit():
            return                                   # no title to reopen (the web marks the videos of its link lists)
        ep = f['key'].startswith('tv:')
        title = f['show'] if ep else (f['title'] or f['label'])
        meta = {'type': 'tv' if ep else 'movie', 'id': str(f['tmdb']), 'title': title}
        if ep:
            meta.update(season=f['s'], episode=f['e'])
        elif f.get('year'):
            meta['year'] = f['year']
        sub = 'S%02dE%02d' % (f['s'], f['e']) if ep else (str(f['year']) if f.get('year') else '')
        gen = self.gen
        self.mk = {'sid': gen, 'key': f['key'], 'pos': 0, 'dur': 0, 'started': True, 'paused': False, 'ended': False,
                   'segs': [], 'title': title, 'sub': sub, 'poster': f['poster'], 'meta': meta,
                   'history': {'key': f['key'], 'label': f['label'], 'thumb': f['thumb'], 'play': f['play'], 'fanart': f['fanart']}}
        WIN.setProperty(markkodi.MARK_OK, '1')
        self.mk_place()
        self.mk_event('playing')
        markkodi.pend_clear(f['key'])
        threading.Thread(target=self.mk_loop, args=(gen,), daemon=True).start()

    def mk_place(self, mk=None):
        """the place now; a moment with no picture (a stream switch, a seek still loading) keeps the last real one"""
        mk = mk or getattr(self, 'mk', None)
        if not mk or mk.get('sid') != self.gen:
            return mk
        try:
            if self.isPlayingVideo():
                pos, dur = self.getTime(), self.getTotalTime()
                if pos > 0 and dur > 0:
                    mk['pos'], mk['dur'] = pos, dur
            mk['paused'] = bool(xbmc.getCondVisibility('Player.Paused'))
        except RuntimeError:
            pass
        return mk

    def mk_loop(self, gen):
        while gen == self.gen and not monitor().waitForAbort(2):
            mk = getattr(self, 'mk', None)
            if not mk or mk.get('sid') != gen:
                return
            self.mk_place(mk)

    def mk_info(self, mk):
        return dict((k, mk.get(k)) for k in ('sid', 'key', 'pos', 'dur', 'ended', 'paused', 'started', 'segs', 'title', 'sub',
                                              'poster', 'history', 'meta'))

    def mk_event(self, ev, mk=None):
        """marks.js event(ev) for the playing video; the stop / end of a video is written in a thread (one at a time)"""
        mk = mk or getattr(self, 'mk', None)
        if not mk:
            return None
        from resources.lib import markkodi
        if ev in ('close', 'ended'):
            if mk.get('closed'):
                return None
            mk['closed'] = True
            if mk.get('sid') == self.gen:
                self.mk_place(mk)
            if ev == 'ended':
                mk['ended'] = True
            WIN.clearProperty(markkodi.MARK_OK)
        elif mk.get('sid') == self.gen:
            self.mk_place(mk)
        info = self.mk_info(mk)

        def live():                                 # the pause timer's look at the player when it fires
            cur = getattr(self, 'mk', None)
            if cur is not mk or mk.get('closed') or mk.get('sid') != self.gen:
                return None
            return self.mk_info(self.mk_place(mk))

        def run():
            with _MK_LOCK:
                try:
                    return markkodi.controller().event(ev, info, live)
                except Exception as e:
                    log('continue watching %s: %s' % (ev, e), xbmc.LOGWARNING)
        if ev in ('close', 'ended', 'pause'):
            threading.Thread(target=run, daemon=True).start()
            return None
        return run()

    def mark_now(self):
        """the player's Mark button (NotifyAll(plugin.video.nova,mark_now)): this video goes to Continue watching here"""
        mk = getattr(self, 'mk', None)
        if not mk or mk.get('closed') or mk.get('sid') != self.gen:
            return
        from resources.lib import markkodi, marks
        r = self.mk_event('mark')
        if r:
            xbmcgui.Dialog().notification('BN Stream', markkodi.s('mk_credits' if r.get('credits') else 'mk_done',
                                                                  marks.clock(r.get('t'))), xbmcgui.NOTIFICATION_INFO, 2500)

    def onPlayBackStarted(self):
        try:        # asked only while something plays: a stream that closes at once wrote an EXCEPTION line per start
            path = self.getPlayingFile() if self.isPlaying() else ''
        except RuntimeError:
            path = ''
        if path.startswith('pvr://'):
            self.tv_try = path

    def onPlayBackError(self):
        # 1.4.11: a TV channel that fails to open gets ONE more try 2 s later - subscription lists allow only 1-2
        # connections and the previous channel's connection may still be open when the viewer zaps quickly
        self.finish()
        path, last = getattr(self, 'tv_try', ''), getattr(self, 'tv_retry', ('', 0))
        if not path:
            return

        def note(kind):
            # 4.2.10 (BUG-014): what Kodi's log says about this failed open is classified and kept (tv_fail.json);
            # a problem here never costs the retry
            try:
                tv_fail_note(path, kind)
            except Exception as e:
                log('tv failure note: %s' % e)
        if last[0] == path and time.time() - last[1] < 30:
            threading.Thread(target=note, args=('retry',), daemon=True).start()     # the second try failed too
            return
        self.tv_retry = (path, time.time())

        def again():
            # 4.2.7: no fixed 2 s - retry as soon as the failed player is torn down (its connection is then
            # closed), checked every 0.1 s; 0.3 s grace after that, 2 s at most as before
            m, t0 = monitor(), time.time()
            while xbmc.getCondVisibility('Player.HasMedia') and time.time() - t0 < 1.7:
                if m.waitForAbort(0.1):         # 3.3: never sleeps through Kodi's exit
                    return
            if m.waitForAbort(0.3):
                return
            if not self.isPlaying():
                log('TV channel failed to open - one more try: %s' % path)
                self.play(path)
            note('first')           # after the retry was started: reading the log never delays it
        threading.Thread(target=again, daemon=True).start()

    def start_flow(self, forced, auto=False):
        with self.lock:
            if self.flow:
                self.flow.cancelled = True
            flow = self.flow = Flow(self, forced, auto)
        threading.Thread(target=flow.run, daemon=True).start()

    def ai_now(self):
        """'AI subtitles' button: generate Hebrew AI subtitles for this video, even when others exist"""
        path = self.playing_file()
        log('AI subtitles requested for %s' % path[:80])
        if not path:
            status('')
            xbmcgui.Dialog().notification('TeleNova', T('ai_noplay'), xbmcgui.NOTIFICATION_WARNING, 4000)
            return
        if not (self.active and path == self.file):     # started before the service was running
            with self.lock:
                self.gen += 1
                self.file, self.active = path, True
        self.start_flow(forced=True)

    # ------------------------------------------------------------ history
    def record_history(self):
        if not self.isPlayingVideo():
            return
        f = self.video_facts()
        key = f['key']
        entry = {'key': key, 'label': f['label'], 'when': now_str(), 'ts': time.time(), 'play': f['play'],
                 'plot': f['plot'], 'thumb': f['thumb'], 'fanart': f['fanart']}

        def write():
            # 3.3: the file is read and rewritten off the Player callback thread; 500 entries, short plots
            try:
                if WIN.getProperty('NovaTV.restoring'):     # a backup is being restored: never write over it
                    return
                with _HIST_LOCK:
                    try:        # 6.5.1: the account's clock, and never under the last "clear history" mark
                        from resources.lib import users
                        from resources.lib.common import PROFILE as _root
                        entry['ts'] = users.history_ts(_root)
                    except Exception as e:
                        log('history clock: %s' % e, xbmc.LOGWARNING)
                    from resources.lib.common import update as _cupdate     # 7.0.2: cross-process lock

                    def put(hist):
                        hist = [h for h in hist if h.get('key') != key]
                        hist.insert(0, entry)
                        return hist[:500]
                    _cupdate('history.json', put, [])
            except Exception as e:
                log('history: %s' % e, xbmc.LOGWARNING)
        threading.Thread(target=write, daemon=True).start()

    # ------------------------------------------------------------ subtitles
    def _box_off(self):
        """4.0: the black box behind the subtitles belongs to one film - the viewer's own style comes back"""
        try:
            from resources.lib import hardsub
            if hardsub.box_off(_rpc, BOX_FILE):
                log('subtitles: the viewer\'s subtitle style is back')
        except Exception as e:
            log('subtitle box: %s' % e, xbmc.LOGWARNING)

    def has_hebrew(self):
        """a Hebrew track of the playing video (embedded, or added by All_Subs) -> make it the active one.
        Never raises: while a video closes the player calls fail, and that simply means "no"."""
        try:
            if not self.isPlayingVideo():
                return False
            bad = getattr(self, 'not_hebrew', None) or set()
            active = (xbmc.getInfoLabel('VideoPlayer.SubtitlesLanguage') or '').lower()
            if not bad and xbmc.getCondVisibility('VideoPlayer.SubtitlesEnabled') and active in HEB_CODES:
                self.chosen = self.gen
                return True
            # 3.3: language code OR track name ("Hebrew" / "עברית" on a track marked "und"); a forced track is
            # not a subtitle of the whole video (resources/lib/subdetect.py)
            from resources.lib import subdetect
            subs = subdetect.tracks()
            if subs is None:                 # JSON-RPC not answering: the plain language list
                subs = [{'index': i, 'language': lang} for i, lang in enumerate(self.getAvailableSubtitleStreams())]
            # 4.0: a track that is labelled Hebrew but whose text was read and is not Hebrew does not count
            i = subdetect.hebrew_index([s for s in subs if int(s.get('index', -1)) not in bad])
            if i >= 0:
                self.chosen = self.gen
                WIN.setProperty('NovaTV.SubsChosen', self.file)    # nothing switches it off again
                self.setSubtitleStream(i)
                self.showSubtitles(True)
                return True
        except RuntimeError:
            return False
        return False


class Monitor(xbmc.Monitor):
    """NotifyAll(plugin.video.nova,ai_now) from the player's AI button / NovaTV"""

    def __init__(self, player):
        super().__init__()
        self.player = player

    def onSettingsChanged(self):
        """v8: a theme / reduced-motion change (here or synced from another device) is applied at once"""
        try:
            from resources.lib import bnthemes
            now = (bnthemes.norm(ADDON.getSetting('theme')), ADDON.getSetting('reduce_motion'))
            if now != getattr(self, 'theme_seen', None):
                self.theme_seen = now
                bnthemes.apply(now[0], xbmc.executebuiltin, xbmc.executeJSONRPC, now[1] == 'true')
        except Exception as e:
            log('theme change: %s' % e, xbmc.LOGWARNING)
        sounds_apply()                          # 11.14.0: the "Navigation sounds" switch, when it changed
    def onNotification(self, sender, method, data):
        if sender == 'plugin.video.nova' and method.endswith('ai_now'):
            threading.Thread(target=self.player.ai_now, daemon=True).start()
        elif sender == 'plugin.video.nova' and method.endswith('mark_now'):     # 11.15: the player's Mark button
            threading.Thread(target=self.player.mark_now, daemon=True).start()
        elif sender == 'plugin.video.nova' and (method.endswith('ai_lang') or method.endswith('ai_toggle')):
            # V7.0: a new target language restarts at the current position (the old one stays cached); AI off stops
            eng = getattr(self.player, 'engine', None)
            self.player.engine = None
            if eng is not None:
                eng.stop()
            if method.endswith('ai_lang') or (_ai_get('ai_mode') or 'auto') != 'off':
                threading.Thread(target=self.player.ai_now, daemon=True).start()


def main():
    monitor()               # the shared Monitor is created here, on the main thread, and lives until exit
    try:        # BN Stream (Kodi-based app): the regular app's settings, before anything reads them
        from resources.lib import bnseed
        bnseed.apply(ADDON, log)
        bnseed.restore_skin(ADDON, log)
        bnseed.hold_language(log)
    except Exception as e:
        log('bn seed: %s' % e, xbmc.LOGWARNING)
    player = Player()
    player._box_off()        # 4.0: a black subtitle box left by a crash is taken off again
    mon = Monitor(player)
    skin_xml, skin_n = '', 0
    try:        # boxes updated from the repository: add the AI subtitle button to the installed skin once
        import xbmcvfs
        from resources.lib import skinpatch
        skin_xml = xbmcvfs.translatePath('special://home/addons/skin.fentastic/xml')
        if os.path.isdir(skin_xml):
            kb = skinpatch.keyboard_buttons(skin_xml)        # 3.3.3: Paste on the keyboard
            note = skinpatch.notification(skin_xml)          # 3.3.3: slim notification at the top
            home = skinpatch.home_layout(skin_xml)           # 3.3.3: toolbar and menu centred on one axis
            kb |= skinpatch.keyboard_complete(skin_xml)      # 4.0.7: search suggestions while typing
            kb |= skinpatch.default_views(skin_xml)          # 4.0.8: the right view from the first frame
            if kb or note or home:
                log('skin updated: keyboard buttons %s, notification %s, home layout %s' % (kb, note, home))
                xbmc.executebuiltin('ReloadSkin()')
    except Exception as e:
        log('keyboard buttons: %s' % e, xbmc.LOGWARNING)
    def patched():          # 6.5.1: which patches changed files ("depth 2, includes 3"), not one fixed text
        return ', '.join('%s %d' % kv for kv in sorted(skinpatch.LAST.items()) if kv[1]) or 'none'
    try:
        if skin_xml and os.path.isdir(skin_xml):
            skin_n = skinpatch.apply(skin_xml)
            if skin_n:
                log('skin patched: %d file(s) (%s)%s' % (skin_n, patched(), ' - failed steps: %s' % ', '.join(
                    skinpatch.LAST_ERRORS) if skinpatch.LAST_ERRORS else ''))
                xbmc.executebuiltin('ReloadSkin()')
    except Exception as e:
        log('skin button: %s' % e, xbmc.LOGWARNING)
        try:
            log('skin patches that landed before it: %s' % patched(), xbmc.LOGWARNING)
        except Exception:
            pass
        try:    # 3.3: a skin file that changed shape stopped the buttons - the BN player does not depend on them
            if os.path.isdir(skin_xml) and skinpatch.bn_player(skin_xml):
                xbmc.executebuiltin('ReloadSkin()')
        except Exception as e2:
            log('skin BN player: %s' % e2, xbmc.LOGWARNING)
    # 6.5.1: one line that says this service is up and which version it is (the log showed nothing after an update)
    log('service ready %s (skin patches: %d changed)' % (ADDON.getAddonInfo('version'), skin_n))
    try:        # v8 (4יא): everyone moves to Nova Night once (they can switch back), then the chosen theme is applied
        from resources.lib import bnthemes
        _th = bnthemes.migrate(ADDON.getSetting, ADDON.setSetting)
        bnthemes.apply(_th, xbmc.executebuiltin, xbmc.executeJSONRPC, ADDON.getSetting('reduce_motion') == 'true')
        mon.theme_seen = (_th, ADDON.getSetting('reduce_motion'))
    except Exception as e:
        log('theme: %s' % e, xbmc.LOGWARNING)
    try:        # 6.5.1: a user switch that was cut is finished, temp files of failed writes are removed
        from resources.lib import users as _users
        if _users.store_recover(PROFILE):
            log('users: an unfinished switch was completed')
        gone = _users.store_sweep(PROFILE)
        if gone:
            log('users: %d stray temp file(s) removed' % gone)
    except Exception as e:
        log('users start-up: %s' % e, xbmc.LOGWARNING)
    try:        # every created subtitle is saved in one folder; Kodi uses it as its subtitle folder too
        from resources.lib import player_menus, playerctl
        folder = player_menus.subs_folder()
        playerctl.rpc('Settings.SetSettingValue', setting='subtitles.storagemode', value=1)
        playerctl.rpc('Settings.SetSettingValue', setting='subtitles.custompath', value=folder)
        from resources.lib import substore
        policy = ['keep_all', 'keep_last', 'older_than'][int(ADDON.getSetting('subs_cleanup') or 0)]
        n = int(ADDON.getSetting('subs_keep_last') or 10)
        gone = substore.cleanup(folder, policy, keep_last=n, older_days=n)
        if gone:
            log('subtitle cleanup: %d file(s)' % len(gone))
    except Exception as e:
        log('subtitle folder: %s' % e, xbmc.LOGWARNING)
    try:        # VLC-style keys (docs/v1.1.0/KEYMAP.md)
        import shutil
        import xbmcvfs
        src = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'resources', 'keymaps', 'bn_player.xml')
        dst = xbmcvfs.translatePath('special://profile/keymaps/bn_player.xml')
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        if not os.path.exists(dst) or open(dst, 'rb').read() != open(src, 'rb').read():
            shutil.copyfile(src, dst)
            xbmc.executebuiltin('Action(reloadkeymaps)')
    except Exception as e:
        log('keymap: %s' % e, xbmc.LOGWARNING)
    def bn_player_job():
        # the BN player is the default with every new version; a viewer's own choice is kept until the next one.
        # Set once the skin is loaded and read back (set too early / a skin update that rewrote its settings
        # left installs updated from the repository on another player style).
        if xbmc.getSkinDir() == 'skin.bnstream':     # the BN Stream app's skin always has the BN player
            return
        version = ADDON.getAddonInfo('version')
        if ADDON.getSetting('bn_player_ver') == version and xbmc.getInfoLabel('Skin.String(__chooseplayer)'):
            return
        mon = monitor()
        try:    # 3.3: only when the installed skin really has the BN player - else the OSD would have no player
            from resources.lib import skinpatch as _sp
            with open(os.path.join(xbmcvfs.translatePath('special://home/addons/skin.fentastic/xml/'), 'VideoOSD.xml'),
                      encoding='utf-8') as fh:
                has_bn = _sp.BN_INCLUDE in fh.read()
        except Exception:
            has_bn = False
        if not has_bn:
            log('player style: the skin has no BN player include - style left as it is', xbmc.LOGWARNING)
            return
        for _ in range(60):
            if xbmc.getCondVisibility('Window.IsVisible(home)'):
                xbmc.executebuiltin('Skin.SetString(__chooseplayer,__bnplayer)')
                if not mon.waitForAbort(1) and xbmc.getInfoLabel('Skin.String(__chooseplayer)') == '__bnplayer':
                    ADDON.setSetting('bn_player_ver', version)
                    log('player style: BN player (version %s)' % version)
                    return
            if mon.waitForAbort(2):
                return
    threading.Thread(target=bn_player_job, daemon=True).start()

    def slow_job():             # 5.0: the player keeps stopping to load -> notice + the engine measures the line again
        try:
            from resources.lib import slowwatch
            slowwatch.run(monitor(), log)
        except Exception as e:
            log('slow watch: %s' % e, xbmc.LOGWARNING)
    threading.Thread(target=slow_job, daemon=True).start()

    def run_job():              # V10 K2: next link at the start and in mid-film (linkrun.py; flags novatile / midfail, off)
        try:
            from resources.lib import linkrun
            linkrun.follow(monitor(), log)
        except Exception as e:
            log('link run: %s' % type(e).__name__, xbmc.LOGWARNING)
    threading.Thread(target=run_job, daemon=True).start()
    try:        # YouTube's local server port inside a range Windows reserved -> no YouTube playback
        from resources.lib import ytport
        ytport.check(fix=True)
        ytport.ensure_subtitles()
    except Exception as e:
        log('YouTube port: %s' % e, xbmc.LOGWARNING)
    try:        # All_Subs updates itself and loses its guards: put them back (takes effect at its next start)
        import xbmcvfs
        from resources.lib import subspatch
        subs_dir = xbmcvfs.translatePath('special://home/addons/service.subtitles.All_Subs')
        if os.path.isdir(subs_dir) and subspatch.apply(subs_dir):
            log('All_Subs guards applied')
        plus_dir = xbmcvfs.translatePath('special://home/addons/service.subtitles.all_subs_plus')
        if os.path.isdir(plus_dir) and subspatch.apply_plus(plus_dir):
            log('All Subs Plus exit guard applied')
    except Exception as e:
        log('All_Subs guards: %s' % e, xbmc.LOGWARNING)
    try:        # current root certificates for every add-on (Kodi's certifi is from 2023: TED and others failed SSL)
        import filecmp
        import shutil
        import xbmcvfs
        dst = xbmcvfs.translatePath('special://home/addons/script.module.certifi/lib/certifi/cacert.pem')
        src = os.path.join(ADDON_PATH, 'resources', 'cacert.pem')

        def cert_date(path):
            # "## Certificate data from Mozilla as of: Tue Jul  2 03:12:04 2024 GMT" -> (2024, 7, 2), else None
            with open(path, encoding='utf-8', errors='replace') as fh:
                m = re.search(r'as of:\s*\w+\s+(\w{3})\s+(\d+)\s+[\d:]+\s+(\d{4})', fh.read(4096))
            mo = ('jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec')
            if not m or m.group(1).lower() not in mo:
                return None
            return int(m.group(3)), mo.index(m.group(1).lower()) + 1, int(m.group(2))
        if os.path.exists(dst) and os.path.getsize(src) > 100000 and not filecmp.cmp(src, dst, shallow=False):
            # 3.3: never a downgrade - the certifi module updates itself and may be newer than the bundled file.
            # Both files dated: the newer date wins; otherwise only a larger AND newer (file time) bundle is copied
            d_src, d_dst = cert_date(src), cert_date(dst)
            if d_src and d_dst:
                newer = d_src > d_dst
            else:
                newer = os.path.getsize(src) > os.path.getsize(dst) and os.path.getmtime(src) > os.path.getmtime(dst)
            if newer:
                shutil.copy(src, dst)
                log('root certificates updated')
    except Exception as e:
        log('certificates: %s' % e, xbmc.LOGWARNING)
    try:        # Idan+ updates itself: its Kan YouTube episodes need the video-id fix again (resources/lib/idanpatch.py)
        import xbmcvfs
        from resources.lib import idanpatch
        if idanpatch.apply(xbmcvfs.translatePath('special://home/addons/plugin.video.idanplus')):
            log('Idan+ fixes applied (YouTube ids, time limits on its requests)')
    except Exception as e:
        log('Idan+ fix: %s' % e, xbmc.LOGWARNING)
    threading.Thread(target=discover_server, daemon=True).start()
    if ADDON.getSettingBool('open_on_start'):
        xbmc.sleep(2500)
        xbmc.executebuiltin('ActivateWindow(Videos,plugin://plugin.video.nova/,return)')
    def lite():
        """3.2 light mode (default): nothing that is not needed to watch runs in the background"""
        return ADDON.getSetting('lite') != 'false'

    def wait_idle():
        """background work never competes with a playing video for network, CPU and memory"""
        m = monitor()
        while xbmc.getCondVisibility('Player.HasMedia'):
            if m.waitForAbort(30):
                return False
        return not m.abortRequested()

    def later(delay, job):
        """run a job after a delay in a background thread that never keeps Kodi from quitting
        (threading.Timer is not a daemon: Kodi waited for it on exit, killed the service and could crash)"""
        def run():
            try:                                    # 7.0.3 R (K2): a failing job is logged, never lost silently
                if not monitor().waitForAbort(delay):
                    job()
            except Exception as e:
                log('later(%s): %s' % (getattr(job, '__name__', 'job'), e), xbmc.LOGWARNING)
        threading.Thread(target=run, daemon=True).start()

    # Player callbacks are delivered on this thread while it waits, so long jobs
    # (IPTV / EPG download) must run in their own thread.
    def iptv_job():
        try:
            if not wait_idle():
                return
            from resources.lib import iptv
            iptv.merge(notify=False)
        except Exception as e:
            log('iptv merge: %s' % e, xbmc.LOGWARNING)

    def iptv_due_job():         # My sources changed a playlist / account / guide: one refresh, 20 s after the last change
        mon5, home = monitor(), xbmcgui.Window(10000)
        while not mon5.waitForAbort(10):
            try:
                due = home.getProperty('NovaTV.iptv_due')
                if due and time.time() - float(due) > 20 and wait_idle():
                    home.clearProperty('NovaTV.iptv_due')
                    from resources.lib import iptv
                    iptv.merge(notify=False, force=True)
            except Exception as e:
                home.clearProperty('NovaTV.iptv_due')
                log('iptv change: %s' % type(e).__name__, xbmc.LOGWARNING)
    later(30, iptv_due_job)

    def backup_job():
        try:
            if not wait_idle():
                return
            from resources.lib import backup
            backup.auto_backup()
        except Exception as e:
            log('auto backup: %s' % e, xbmc.LOGWARNING)
    later(600, backup_job)      # 10 min after start, at most once a week

    def sync_job():             # 4.1.0: continuous sync of users, content and settings (resources/lib/autosync.py)
        try:
            from resources.lib import autosync
            autosync.loop(monitor())
        except Exception as e:
            log('sync loop: %s' % e, xbmc.LOGWARNING)
    later(45, sync_job)

    def restored_job():         # 4.1.0: add-ons a full backup brought are switched on after the restart
        try:
            from resources.lib import backup
            backup.enable_restored()
        except Exception as e:
            log('restored add-ons: %s' % e, xbmc.LOGWARNING)
    later(20, restored_job)

    def streams_job():
        # 1.6.2: dead channels are found from this box's own connection (20 min after start, then every 12 h);
        # newly dead ones leave the list at once, revived ones come back on the next merge
        mon4 = monitor()
        while not mon4.abortRequested():
            try:
                from resources.lib import iptv
                if os.path.exists(iptv.MERGED_M3U) and iptv.check_streams(aborted=mon4.abortRequested):
                    iptv.merge(notify=False)
            except Exception as e:
                log('stream check: %s' % e, xbmc.LOGWARNING)
            if mon4.waitForAbort(12 * 3600):
                return
    if not lite():
        later(1200, streams_job)

    def srccheck_job():             # 9.5: My sources - the oldest check is made again quietly, one source an hour
        while wait_idle():
            try:
                from resources.lib import mysources
                mysources.quiet_check()
            except Exception as e:
                log('source check: %s' % e, xbmc.LOGWARNING)
            if monitor().waitForAbort(3600):
                return
    if not lite():
        later(1800, srccheck_job)

    def gdrive_job():
        # Google Drive (when signed in): sync favourites/history/IPTV between devices, weekly backup to Drive
        try:
            from resources.lib import gdrive_ui
            if wait_idle():
                gdrive_ui.auto()
        except Exception as e:
            log('google drive: %s' % e, xbmc.LOGWARNING)
    later(120, gdrive_job)

    def pvr_ready_job():
        # the TV & Radio home rows reload once the TV service has its channels (their path includes this property)
        # ready = the channel groups are loaded too (PVR.HasTVChannels turns true before them: rows came back empty)
        from resources.lib import iptv
        mon = monitor()
        began = time.time()
        while time.time() - began < 1200:
            try:
                gid = iptv.group_id('Israel')
                # 3.3: "is there a channel" needs one item, not the whole list
                n = len(iptv._rpc('PVR.GetChannels', channelgroupid=gid, limits={'start': 0, 'end': 1})
                        .get('result', {}).get('channels', [])) if gid else 0
            except Exception:
                n = 0
            if n:
                xbmcgui.Window(10000).setProperty('BN.PVRReady', '1')
                return
            if mon.waitForAbort(2 if time.time() - began < 60 else 10):     # 3.3: back off after the first minute
                return
    later(1, pvr_ready_job)

    def ticker_job():
        # bottom news + weather ticker (resources/lib/ticker.py); the skin shows it while BN.Ticker is set
        from resources.lib import ticker
        from resources.lib.common import ui_lang
        win = xbmcgui.Window(10000)

        def on():
            v = ADDON.getSetting('ticker') == 'true' and not lite()
            win.setProperty('BN.Ticker', '1' if v else '')
            return v
        try:
            ticker.run(monitor(), on, lambda: ADDON.getSetting('ticker_city') or 'באר שבע',
                       ui_lang)
        except Exception as e:
            log('ticker: %s' % e, xbmc.LOGWARNING)
    later(3, ticker_job)

    def branding_job():
        # BN name / logo in a plain Kodi: splash, Windows shortcuts, Android offer (resources/lib/branding.py)
        try:
            from resources.lib import branding
            branding.apply()
        except Exception as e:
            log('branding: %s' % e, xbmc.LOGWARNING)
    later(20, branding_job)

    def menu_job():
        # BN main-menu items must stay visible: skin settings from an older install (custom1 was once Idan+ and
        # hidden) survive updates, and then "TV & Radio" was missing from the menu (1.4.9)
        try:
            if xbmc.getSkinDir() == 'skin.fentastic':
                for sid in ('custom1', 'custom2', 'custom3', 'movies', 'tvshows'):
                    if xbmc.getCondVisibility('Skin.HasSetting(homemenuno%sbutton)' % sid):
                        xbmc.executebuiltin('Skin.Reset(homemenuno%sbutton)' % sid)
                        log('menu: %s shown again' % sid)
        except Exception as e:
            log('menu: %s' % e, xbmc.LOGWARNING)
    later(6, menu_job)

    def livesubs_job():
        try:
            from resources.lib import livesubs
            livesubs.set_state({})          # nothing is re-streamed after a restart
        except Exception as e:
            log('live subtitles: %s' % e, xbmc.LOGWARNING)
    later(4, livesubs_job)
    later(5, align_job)

    def profile_job():
        # first start after installation: which device is this? (resources/lib/profiles.py) - never on the test copy
        try:
            from resources.lib import profiles
            if not profiles.current() and 'testkodi' not in xbmcvfs.translatePath('special://xbmc').lower():
                profiles.auto()     # 3.3: recognised and checked three times; asks only when it is not certain
                ADDON.setSetting('tune_done', '3.3.1')
            elif profiles.current() and ADDON.getSetting('tune_done') != '3.3.1':
                # 3.3.1, once per box that updates from the repository: the profile it already has is applied
                # again, so that it gets the new values (adaptive read-ahead, no network announcements, a
                # shorter guide ...). A viewer's own later changes in Kodi's settings are not touched again.
                profiles.apply(profiles.current())
                ADDON.setSetting('tune_done', '3.3.1')
            if profiles.current():
                profiles.repair(log)        # 4.2.3: a profile copied from another device, touch mode switched off
            if profiles.current():
                # 1.4.0/1.4.1 touch / car / phone profiles zoomed the skin: Kodi then cut off the clock and logo
                r = profiles._rpc('Settings.GetSettingValue', setting='lookandfeel.skinzoom')
                if (r.get('result') or {}).get('value'):
                    profiles._rpc('Settings.SetSettingValue', setting='lookandfeel.skinzoom', value=0)
        except Exception as e:
            log('device profile: %s' % e, xbmc.LOGWARNING)
    later(8, profile_job)

    def binary_job():
        # platform-specific add-ons (YouTube, Pluto, IPTV need inputstream.adaptive / pvr.iptvsimple). The build zip
        # carries the Windows builds: on iPhone/iPad/Apple TV/Mac/Linux Kodi ignored them, nothing installed the
        # right one (the folder existed) and YouTube could not play. Replace a wrong-platform build with this
        # device's from the Kodi repository; if inputstream.adaptive is still missing, YouTube plays without it.
        try:
            from resources.lib import binfix
            binfix.ensure(log)
        except Exception as e:
            log('binary add-ons: %s' % e, xbmc.LOGWARNING)
    later(5, binary_job)            # early: content opened in the first seconds already finds the right add-ons

    def topics_job():
        # learning sections: channel videos into the cache in the background (instant first open), every 6 h
        mon2 = monitor()
        while not mon2.abortRequested():
            WIN.setProperty('BN.Warming', '1')         # tests wait for it: its worker threads are not a leak
            try:
                from resources.lib import topics
                topics.prewarm(aborted=mon2.abortRequested)
            except Exception as e:
                log('topics prewarm: %s' % e, xbmc.LOGWARNING)
            WIN.clearProperty('BN.Warming')
            if mon2.waitForAbort(6 * 3600 - 300):
                return
    if not lite():
        later(180, topics_job)            # 1.4.12: 3 min after start - the first browsing gets the network to itself

    def guide_job():
        # the free TV guide (Israel + the largest countries): built here, in the long-lived service; checked hourly,
        # rebuilt when older than 12 h (or missing), then applied to the playlist and the merged guide
        mon3 = monitor()
        began = time.time()
        while not mon3.abortRequested():
            wait = 3600
            try:
                from resources.lib import iptv
                quiet = 600 - (time.time() - began)
                if not os.path.exists(iptv.MERGED_M3U):
                    wait = 60       # first start: the channel list is not written yet - look again in a minute
                elif iptv.guide_due() and os.path.exists(iptv.FREE_GUIDE) and quiet > 0:
                    # 1.5.1: a guide is there already - the big rebuild (hundreds of channels, downloads + parsing)
                    # waits until 10 min after start: right after start it made the first menus take 15 s
                    wait = quiet
                elif iptv.guide_due() and wait_idle():  # (was: one look at 90 s, then an hour of sleep - no guide for an hour)
                    iptv.guide_from_playlist()
            except Exception as e:
                log('free TV guide job: %s' % e, xbmc.LOGWARNING)
            if mon3.waitForAbort(wait):
                return
    later(90, guide_job)

    def startup_job():
        """tell the viewer when everything is up: add-ons, services, how much content"""
        try:
            # 3.3: light mode without the status table: nothing is gathered at all (it cost 9+ JSON-RPC calls,
            # account checks, TMDb and radio directory downloads at every start)
            if lite() and not ADDON.getSettingBool('status_on_start'):
                return
            import json as _json
            start = time.time()
            # a first start installs the TV add-on and loads channels (~2-5 min): announce after that,
            # so the table never shows "0 channels" just because it was too early
            while not mon.abortRequested() and time.time() - start < 420:
                r = _json.loads(xbmc.executeJSONRPC(_json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': 'PVR.GetChannels',
                                                                'params': {'channelgroupid': 'alltv',
                                                                           'limits': {'start': 0, 'end': 1}}})))
                busy = WIN.getProperty('NovaTV.iptv_busy') == '1'
                if (r.get('result') or {}).get('channels') and not busy and time.time() - start > 20:
                    break
                if mon.waitForAbort(5):
                    return
            waited = time.time()              # a window left open (keyboard, dialog) delays it at most 5 min
            while xbmc.getCondVisibility('System.HasActiveModalDialog') and time.time() - waited < 300:
                if mon.waitForAbort(2):
                    return
            from resources.lib import status as _status
            data = _status.announce()
            if ADDON.getSettingBool('status_on_start') and not xbmc.getCondVisibility('Player.HasMedia'):
                _status.show_dialog(data)
        except Exception as e:
            log('startup status: %s' % e, xbmc.LOGWARNING)
    threading.Thread(target=startup_job, daemon=True).start()

    def migrate_job():
        """3.1, once per box: the build no longer uses POV - keep its TMDb token, point the skin at TeleNova,
        drop the POV favourites and switch off the add-ons that are no longer part of the build"""
        import json
        from resources.lib import depov
        from resources.lib.common import legacy_tmdb_token
        if ADDON.getSetting('depov_done') == '3.3':     # 3.3 runs once more: favourites of the removed wizard / anime
            return
        try:
            if not ADDON.getSetting('tmdb_token'):
                tok = legacy_tmdb_token()
                if tok:
                    ADDON.setSetting('tmdb_token', tok)
            n = depov.patch_skin(xbmcvfs.translatePath('special://home/addons/skin.fentastic/xml'))
            n += depov.patch_skin33(xbmcvfs.translatePath('special://home/addons/skin.fentastic/xml'))
            f = depov.clean_favourites(xbmcvfs.translatePath('special://profile/favourites.xml'))
            for aid in depov.REMOVED if depov.old_build(xbmcvfs.translatePath('special://userdata/novatv_build.txt')) else ():
                if xbmc.getCondVisibility('System.HasAddon(%s)' % aid):
                    xbmc.executeJSONRPC(json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': 'Addons.SetAddonEnabled',
                                                    'params': {'addonid': aid, 'enabled': False}}))
            ADDON.setSetting('depov_done', '3.3')
            log('3.1 migration: %d skin file(s), %d favourite(s)' % (n, f))
            if n and xbmc.getSkinDir() == 'skin.fentastic' and not xbmc.getCondVisibility('Player.HasMedia'):
                xbmc.executebuiltin('ReloadSkin()')
        except Exception as e:
            log('3.1 migration: %s' % e, xbmc.LOGWARNING)

    later(40, migrate_job)

    def wizard_job():
        """3.3: the wizard asked for xbmc.python 3.1.0 - Kodi 21 has 3.0.1, so Kodi kept it disabled (no build
        update from inside Kodi) and a disabled add-on is not updated from the repository either. Its addon.xml is
        corrected in place and the wizard is switched on."""
        import json
        aid = 'plugin.program.novawizard'
        if ADDON.getSetting('wizard_fix') == '3.3':      # once: a viewer who switches the wizard off keeps it off
            return
        try:
            ax = os.path.join(xbmcvfs.translatePath('special://home/addons/%s' % aid), 'addon.xml')
            if not os.path.exists(ax):
                return
            with open(ax, encoding='utf-8') as f:
                src = f.read()
            bad = '<import addon="xbmc.python" version="3.1.0"/>'
            if bad in src:
                with open(ax, 'w', encoding='utf-8') as f:
                    f.write(src.replace(bad, '<import addon="xbmc.python" version="3.0.0"/>'))
                xbmc.executebuiltin('UpdateLocalAddons')
                if monitor().waitForAbort(5):
                    return
            r = json.loads(xbmc.executeJSONRPC(json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': 'Addons.GetAddonDetails',
                                                            'params': {'addonid': aid, 'properties': ['enabled']}})))
            if ((r.get('result') or {}).get('addon') or {}).get('enabled') is False:
                xbmc.executeJSONRPC(json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': 'Addons.SetAddonEnabled',
                                                'params': {'addonid': aid, 'enabled': True}}))
                log('wizard switched on')
            ADDON.setSetting('wizard_fix', '3.3')
        except Exception as e:
            log('wizard: %s' % e, xbmc.LOGWARNING)
    later(30, wizard_job)

    def lite_job():
        """3.2, once per box: settings of a box that updates from the repository follow the light build - no pause
        at the start of a video, no ticker / status table, a video cache that fits the memory, and the add-ons
        that only ran in the background are switched off"""
        import json
        from resources.lib import depov, profiles
        if ADDON.getSetting('lite_done') == '3.2':
            return
        try:
            for k in ('ticker', 'status_on_start', 'ai_prepare'):
                ADDON.setSetting(k, 'false')
            for aid in depov.REMOVED_LITE if depov.old_build(xbmcvfs.translatePath('special://userdata/novatv_build.txt')) else ():
                if xbmc.getCondVisibility('System.HasAddon(%s)' % aid):
                    xbmc.executeJSONRPC(json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': 'Addons.SetAddonEnabled',
                                                    'params': {'addonid': aid, 'enabled': False}}))
            ram = profiles.ram_mb()
            for sid, val in (('filecache.memorysize', profiles.cache_mb(ram, profiles.current() or 'tv')),
                             ('lookandfeel.enablerssfeeds', False), ('epg.epgupdate', 720),
                             ('epg.preventupdateswhileplayingtv', True)) if os.path.exists(
                    xbmcvfs.translatePath('special://userdata/novatv_build.txt')) else ():      # V10: not in somebody's own Kodi
                xbmc.executeJSONRPC(json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': 'Settings.SetSettingValue',
                                                'params': {'setting': sid, 'value': val}}))
            ADDON.setSetting('lite_done', '3.2')
            log('3.2 light build settings applied (memory %s MB)' % ram)
        except Exception as e:
            log('3.2 light build: %s' % e, xbmc.LOGWARNING)
    later(50, lite_job)

    def telescope_job():
        # 1.7.0: the Telegram engine (TeleScope AI) is part of the build - installed from the NovaTV repository
        # when a device does not have it yet (builds installed before 1.7.0)
        try:
            from resources.lib import providers
            from resources.lib.iptv import install_addon
            # 3.1: the engine decrypts Telegram streams much faster with PyCryptodome (official Kodi repository)
            missing = [a for a in (providers.TELESCOPE, 'script.module.pycryptodome')
                       if not xbmc.getCondVisibility('System.HasAddon(%s)' % a)]
            if not missing:
                return
            # 3.3: tried once per TeleNova version, not at every start (a box without the repository waited
            # through the install attempts each time)
            version = ADDON.getAddonInfo('version')
            st = load('firstrun.json', {})
            if st.get('telescope_try') == version:
                return
            st['telescope_try'] = version
            save('firstrun.json', st)
            for a in missing:
                install_addon(a, timeout=90)
        except Exception as e:
            log('telescope install: %s' % e, xbmc.LOGWARNING)

    later(75, telescope_job)

    def cache_job():
        # 3.3: the TMDb answers (one small file per request, never deleted) - files older than 7 days go,
        # at most once per 24 h and only while nothing plays
        m = monitor()
        while not m.abortRequested():
            try:
                st = load('firstrun.json', {})
                if time.time() - float(st.get('cache_clean') or 0) > 86400 and wait_idle():
                    st = load('firstrun.json', {})
                    st['cache_clean'] = time.time()
                    save('firstrun.json', st)
                    cdir, n, gone = os.path.join(PROFILE, 'cache'), 0, 0
                    old = time.time() - 7 * 86400
                    for name in (os.listdir(cdir) if os.path.isdir(cdir) else []):
                        n += 1
                        if n % 200 == 0 and m.abortRequested():
                            return
                        full = os.path.join(cdir, name)
                        try:
                            if os.path.isfile(full) and os.path.getmtime(full) < old:
                                os.remove(full)
                                gone += 1
                        except OSError:
                            pass
                    if gone:
                        log('cache clean-up: %d old file(s)' % gone)
            except Exception as e:
                log('cache clean-up: %s' % e, xbmc.LOGWARNING)
            if m.waitForAbort(3600):
                return
    later(900, cache_job)

    def clip_job():                 # 3.3.3: "Paste" enabled only while something is copied; the copy history
        try:
            from resources.lib import clipui
            clipui.watch(monitor())
        except Exception as e:
            log('clipboard: %s' % e, xbmc.LOGWARNING)
    later(2, clip_job)
    later(7, sounds_apply)          # 11.14.0: "Navigation sounds" (ui_sounds) decides Kodi's interface sounds

    def tg_first_job():
        """11.14.0, once per device: "Telegram first" (tg_first) is read now and its default became on - the order
        every list had. A device that never touched the switch still holds the old default (off): it is set on once,
        so no list changes its order by itself; a switch the viewer set stays as it is."""
        try:
            st = load('firstrun.json', {})
            if st.get('tg_first_1114'):
                return
            from resources.lib import settingsfix
            path = os.path.join(PROFILE, 'settings.xml')
            xml = ''
            if os.path.exists(path):
                with open(path, encoding='utf-8', errors='replace') as f:
                    xml = f.read()
            if settingsfix.untouched(xml, 'tg_first') and ADDON.getSetting('tg_first') != 'true':
                ADDON.setSetting('tg_first', 'true')
                log('Telegram first: on (the order the lists always had)')
            st = load('firstrun.json', {})
            st['tg_first_1114'] = 1
            save('firstrun.json', st)
        except Exception as e:
            log('Telegram first default: %s' % e, xbmc.LOGWARNING)
    later(3, tg_first_job)

    # first refresh 2 minutes after start; 3.3: on a new install (no channel list yet) after 15 s - the TV menu
    # of a fresh build stayed empty for more than two minutes
    from resources.lib import iptv as _iptv0
    first_in = 120 if os.path.exists(_iptv0.MERGED_M3U) else 15
    # 7.0.3 R (K1): one exception here used to end main() and with it the Player callbacks for the whole session;
    # the loop now logs it once and goes on. A setting like 'x' / '12.0' no longer raises.
    from resources.lib import supervisor as _sup
    _once = _sup.OnceLog(lambda m, lvl=None: log(m, xbmc.LOGWARNING))
    _hours = lambda: _sup.setting_num(ADDON.getSetting, 'iptv_refresh_h', 12, 1, 168)
    st_iptv = {'last': time.time() - _hours() * 3600 + first_in}

    def _iptv_tick():
        hours = _hours()
        from resources.lib import iptv as _iptv
        # 3.3: the cheap time test first (iptv.json was read and parsed every 5 s forever); one look per 30 s
        if time.time() - st_iptv['last'] > hours * 3600 and _iptv.all_m3u(_iptv.sources()):
            st_iptv['last'] = time.time()
            threading.Thread(target=iptv_job, daemon=True).start()
        due_in = hours * 3600 - (time.time() - st_iptv['last'])   # the first refresh keeps its time (15 s / 2 min)
        return due_in + 0.5 if 0 < due_in < 30 else 30

    _sup.loop(mon, _iptv_tick, name='iptv', on_error_wait=60, log=_once)
    del player
    # 4.0.2: Kodi waits for every thread of a script when it closes. What is still running is written down once.
    try:
        import sys
        import traceback
        frames = sys._current_frames()
        for th in threading.enumerate():
            if th is threading.current_thread():
                continue
            st = traceback.extract_stack(frames.get(th.ident))[-14:] if th.ident in frames else []
            st = [f for f in st if 'plugin.video.nova' in f.filename or f is st[-1]]
            log('exit: thread %s daemon=%s at %s' % (th.name, th.daemon, ' < '.join(
                '%s:%d %s' % (os.path.basename(f.filename), f.lineno, f.name) for f in reversed(st))), xbmc.LOGINFO)
    except Exception as e:
        log('exit: %s' % e)

if __name__ == '__main__':
    main()
