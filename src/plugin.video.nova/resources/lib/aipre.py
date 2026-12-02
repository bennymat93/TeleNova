# -*- coding: utf-8 -*-
"""V7.0 (design D8): the AI pre-roll centre card on Kodi (resources/skin/Custom_1191_BNAiPre.xml).
Replaces the DialogProgressBG of the old hold and the 60 s progress toasts.

PUBLIC API
    WINDOW_ID = 1191
    class PreRoll(win, run, wait, texts)      win = xbmcgui.Window(10000), run = xbmc.executebuiltin,
                                              wait(secs) -> aborted (common.monitor().waitForAbort), texts = T
        .open(max_secs)                       shows the card (countdown starts at max_secs, hard cap 15 s)
        .update(state)                        state = aieng.Engine.state(); writes the NovaTV.AIPre.* properties
        .action() -> '' | 'play' | 'off'      a button pressed on the card (read once)
        .left() -> float                      seconds of the countdown left
        .close()                              fades out, clears the properties
    status_line(state, T) -> str              the short status line ("Transcribing minutes 0-5..." etc.)
    hold_secs(setting_strict, max_ms) -> float   the cap actually used (15 s; strict hold is opt-in, <= 8 s more)
"""
import time

WINDOW_ID = 1191
PROPS = ('Secs', 'Pct', 'Status', 'Lib', 'Title', 'PlayLabel', 'OffLabel', 'Act')
CAP = 15.0


def hold_secs(strict=False, max_ms=None):
    cap = CAP
    if max_ms:
        cap = min(cap, max(0.0, float(max_ms) / 1000.0))
    return cap + (8.0 if strict else 0.0)


def status_line(st, T):
    ph = (st or {}).get('phase')
    if ph == 'error':
        return T('ai_asrquota') if st.get('err') == 'asr_quota' else (
            T('ai_noaudio') if st.get('err') == 'audio' else T('error'))
    cov = int((st or {}).get('covered') or 0)
    if ph == 'preparing' and (st or {}).get('lead', 0) < 30:
        a = max(0, cov // 60)
        try:
            return T('aip_asr') % (a, a + 5)
        except TypeError:
            return T('aip_asr')
    return T('aip_tr')


class PreRoll(object):
    def __init__(self, win, run, wait=None, texts=None):
        self.win, self.run = win, run
        self.wait = wait or (lambda s: (time.sleep(s), False)[1])
        self.T = texts or (lambda k: k)
        self.until = 0.0
        self.shown = False

    def _set(self, k, v):
        self.win.setProperty('NovaTV.AIPre.' + k, str(v))

    def open(self, max_secs=CAP):
        self.until = time.time() + max(0.0, float(max_secs))
        self._set('Act', '')
        self._set('Title', self.T('aip_title'))
        self._set('PlayLabel', self.T('aip_play'))
        self._set('OffLabel', self.T('aip_noai'))
        self._set('Secs', int(round(self.left())))
        self._set('Pct', 0)
        self.run('ActivateWindow(%d)' % WINDOW_ID)
        self.shown = True

    def left(self):
        return max(0.0, self.until - time.time())

    def update(self, st):
        st = st or {}
        self._set('Secs', int(round(self.left())))
        self._set('Pct', int(st.get('pct') or 0))
        self._set('Status', status_line(st, self.T))
        share = int(st.get('lib_share') or 0)
        try:
            self._set('Lib', (self.T('aip_lib') % share) if share else '')
        except TypeError:
            self._set('Lib', '')

    def action(self):
        a = self.win.getProperty('NovaTV.AIPre.Act')
        if a:
            self._set('Act', '')
        return a

    def close(self):
        if self.shown:
            self.run('Dialog.Close(%d)' % WINDOW_ID)
            self.shown = False
        for k in PROPS:
            self.win.clearProperty('NovaTV.AIPre.' + k)
