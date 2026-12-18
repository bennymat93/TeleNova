# -*- coding: utf-8 -*-
"""A small fake of the Kodi modules for the 6.7.5 engine tests (t_partial_list.py, t_tnperf.py ...).
install() puts xbmc / xbmcgui / xbmcplugin / xbmcaddon / xbmcvfs into sys.modules and returns the state the
tests look at: EVENTS (what was resolved / played / notified / listed), PROPS (Home-window properties),
SELECT (the answers Dialog().select gives, in order), SETTINGS, LOG. Nothing is written to disk."""
import os
import sys
import types

HERE = os.path.dirname(os.path.abspath(__file__))
ADDON = os.path.normpath(os.path.join(HERE, '..', 'plugin.video.telescope'))


class State(object):
    def __init__(self):
        self.EVENTS, self.PROPS, self.SELECT, self.SETTINGS, self.LOG, self.DIALOGS = [], {}, [], {}, [], []


def install(strings=None):
    st = State()
    strings = dict(strings or {})

    class Addon(object):
        def __init__(self, *a, **k):
            pass

        def getAddonInfo(self, k):
            return {'id': 'plugin.video.telescope', 'name': 'TeleScope', 'path': ADDON, 'profile': ADDON,
                    'version': '0', 'icon': '', 'fanart': ''}.get(k, '')

        def getSetting(self, k):
            return st.SETTINGS.get(k, '')

        def getSettingBool(self, k):
            return st.SETTINGS.get(k, '') == 'true'

        def getLocalizedString(self, i):
            return strings.get(int(i), 'S%d' % int(i))

        def setSetting(self, k, v):
            st.SETTINGS[k] = v

    class Item(object):
        def __init__(self, label='', label2='', path='', offscreen=True):
            self.label, self.label2, self.path, self.props, self.info = label, label2, path, {}, {}

        def setContentLookup(self, v):
            pass

        def setInfo(self, kind, info=None):
            self.info.update(info or {})

        def setArt(self, *a, **k):
            pass

        def setProperty(self, k, v):
            self.props[k] = v

        def addContextMenuItems(self, *a, **k):
            pass

        def getVideoInfoTag(self):
            item = self
            names = ('setTitle', 'setYear', 'setMediaType', 'setTvShowTitle', 'setSeason', 'setEpisode', 'setPlot',
                     'setOriginalTitle', 'setDuration', 'setGenres', 'setRating', 'setPremiered', 'setIMDBNumber',
                     'setUniqueIDs')

            def setter(name):
                return lambda *a, **k: item.info.__setitem__(name[3:].lower(), a[0] if a else None)
            return types.SimpleNamespace(**dict((n, setter(n)) for n in names))

    class Dialog(object):
        def notification(self, heading, msg, *a, **k):
            st.EVENTS.append(('note', msg))

        def select(self, heading, items, **k):
            st.DIALOGS.append((heading, list(items)))
            return st.SELECT.pop(0) if st.SELECT else -1

        def ok(self, heading, text):
            st.EVENTS.append(('ok', text))
            return True

        def yesno(self, *a, **k):
            return False

    class Progress(object):
        def create(self, *a, **k):
            pass

        def update(self, *a, **k):
            pass

        def close(self):
            pass

        def iscanceled(self):
            return False

    class Monitor(object):
        def waitForAbort(self, t=0):
            return False

        def abortRequested(self):
            return False

    class Player(object):
        def __init__(self, *a, **k):
            pass

        def isPlaying(self):
            return False

        def play(self, path, item=None):
            st.EVENTS.append(('play', path))

    class Window(object):
        def __init__(self, *a):
            pass

        def getProperty(self, k):
            return st.PROPS.get(k, '')

        def setProperty(self, k, v):
            st.PROPS[k] = v

        def clearProperty(self, k):
            st.PROPS.pop(k, None)

    xbmc = types.ModuleType('xbmc')
    xbmc.Player, xbmc.Monitor = Player, Monitor
    xbmc.LOGDEBUG, xbmc.LOGINFO, xbmc.LOGWARNING, xbmc.LOGERROR, xbmc.ISO_639_1 = 0, 1, 2, 3, 0
    xbmc.log = lambda msg, level=0: st.LOG.append(msg)
    xbmc.getInfoLabel = lambda k: '20.2' if 'BuildVersion' in k else ''
    xbmc.getLanguage = lambda *a, **k: 'en'
    xbmc.getCondVisibility = lambda k: False
    xbmc.executebuiltin = lambda *a, **k: st.EVENTS.append(('builtin', a[0] if a else ''))
    xbmc.sleep = lambda ms: None
    xbmc.translatePath = lambda p: p
    xbmcgui = types.ModuleType('xbmcgui')
    xbmcgui.Dialog, xbmcgui.DialogProgressBG, xbmcgui.DialogProgress, xbmcgui.ListItem = Dialog, Progress, Progress, Item
    xbmcgui.WindowDialog = object
    xbmcgui.Window = Window
    xbmcgui.getCurrentWindowId = lambda: 13000
    for n in ('NOTIFICATION_INFO', 'NOTIFICATION_WARNING', 'NOTIFICATION_ERROR'):
        setattr(xbmcgui, n, n)
    xbmcplugin = types.ModuleType('xbmcplugin')
    xbmcplugin.setResolvedUrl = lambda handle, ok, item: st.EVENTS.append(('resolved', ok, getattr(item, 'path', '')))
    xbmcplugin.addDirectoryItem = lambda handle, url, item, isFolder=False: st.EVENTS.append(('row', url, item))
    xbmcplugin.endOfDirectory = lambda *a, **k: st.EVENTS.append(('end',))
    xbmcplugin.setContent = lambda *a, **k: None
    xbmcplugin.setPluginCategory = lambda *a, **k: None
    xbmcaddon = types.ModuleType('xbmcaddon')
    xbmcaddon.Addon = Addon
    xbmcvfs = types.ModuleType('xbmcvfs')
    xbmcvfs.translatePath = lambda p: p
    xbmcvfs.exists = lambda p: os.path.exists(p)
    xbmcvfs.mkdirs = lambda p: True
    xbmcvfs.mkdir = lambda p: True
    for m in (xbmc, xbmcgui, xbmcplugin, xbmcaddon, xbmcvfs):
        sys.modules[m.__name__] = m
    st.Item = Item
    if ADDON not in sys.path:
        sys.path.insert(0, ADDON)
    return st
