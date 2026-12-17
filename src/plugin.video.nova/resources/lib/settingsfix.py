# -*- coding: utf-8 -*-
"""11.14.0: was an add-on setting ever set by the viewer? Read from the profile's settings.xml (Kodi 19+ writes
<setting id="x" default="true">value</setting> for a value it holds only as the add-on's default).

Kodi keeps the old default of a never-touched setting when an add-on update changes the default, so a new default
reaches such a device only when it is written once (the same rule as TeleScope's StremThru switch, 4.2.2).
Plain Python (qa/t_settings_wire_1114.py). Python 3.8."""
import re


def untouched(xml, sid):
    """True when `sid` has no stored value of the viewer's own: no entry, or one Kodi marked as the default"""
    m = re.search(r'<setting id="%s"([^>]*?)(?:/>|>)' % re.escape(sid), xml or '')
    if not m:
        return True
    return 'default="true"' in m.group(1)
