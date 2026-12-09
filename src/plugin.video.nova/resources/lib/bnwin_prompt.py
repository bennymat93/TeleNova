# -*- coding: utf-8 -*-
"""V10 K2: the BN question box: ask(title, text, buttons) -> the index of the pressed button, -1 = Back.
One to three buttons, the first is the main one and has the focus. With ui_v10 off it is Kodi's own box.
Controls: 201, 202, 203."""
from . import bnwin_base as B
from . import bnwin_routes as routes

BUTTONS = (201, 202, 203)


class Prompt(B.BNDialog):
    DEFAULT_FOCUS = 201

    def onInit(self):                   # a box over a window: the window's route and focus memory stay its own
        names = self.args.get('buttons') or []
        self.setProperty('head', B.T(self.args.get('title') or ''))
        self.setProperty('text', B.T(self.args.get('text') or ''))
        self.setProperty('two', '1' if len(names) > 1 else '')
        self.setProperty('three', '1' if len(names) > 2 else '')
        for cid, name in zip(BUTTONS, names):
            self.label(cid, name)
        self.focus(self.DEFAULT_FOCUS)

    def onAction(self, action):
        if action.getId() in B.ACTION_BACK:
            self.close()

    def onClick(self, cid):
        if cid in BUTTONS[:len(self.args.get('buttons') or [])]:
            self.args['answer'] = BUTTONS.index(cid)
            self.close()


def ask(title, text, buttons):
    buttons = list(buttons)[:3]
    if not routes.enabled():
        import xbmcgui
        if len(buttons) == 2:
            return 0 if xbmcgui.Dialog().yesno(title, text, nolabel=buttons[1], yeslabel=buttons[0]) else -1
        return xbmcgui.Dialog().select(u'%s - %s' % (title, text), buttons)
    w = Prompt(B.xml_file('bn_prompt'), B.ADDON_PATH, 'Default', '1080i', route='prompt',
               args={'title': title, 'text': text, 'buttons': buttons, 'answer': -1})
    w.doModal()
    answer = w.args['answer']
    del w
    return answer
