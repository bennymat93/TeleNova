# -*- coding: utf-8 -*-
"""Kodi 17 / 18 (Python 2.7): says that BN Stream needs a newer Kodi. Changes nothing. Runs on Python 2 and 3."""
import xbmc
import xbmcgui

TEXT = {
    'he': u'BN Stream לא פועל בגרסת Kodi הזו (17 או 18). לא שונה דבר.[CR]'
          u'התקן Kodi 21 מ-kodi.tv, או פתח בדפדפן: bennymat93.github.io/TeleNova',
    'en': u'BN Stream cannot run on this Kodi version (17 or 18). Nothing was changed.[CR]'
          u'Install Kodi 21 from kodi.tv, or open in a browser: bennymat93.github.io/TeleNova',
    'ru': u'BN Stream не работает в этой версии Kodi (17 или 18). Ничего не изменено.[CR]'
          u'Установите Kodi 21 с kodi.tv или откройте в браузере: bennymat93.github.io/TeleNova',
}


def main():
    text = TEXT.get(xbmc.getLanguage(xbmc.ISO_639_1), TEXT['en'])
    if not isinstance(text, str):        # Python 2: Kodi takes UTF-8 bytes
        text = text.encode('utf-8')
    xbmcgui.Dialog().ok('BN Stream', text)


main()
