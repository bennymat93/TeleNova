# -*- coding: utf-8 -*-
"""11.14.0: the "Navigation sounds" switch (TeleNova settings > General, setting ui_sounds) applied to Kodi.

The switch was shown and read by nothing (owner: wire it up). Kodi plays its interface sounds (move, select, back,
notification) from the sound pack named in its own setting lookandfeel.soundskin; an empty value is "no sounds".
  on  : Kodi has no pack -> the BN Stream pack (resource.uisounds.nova), or Kodi's own when that one is missing;
        a pack the viewer picked in Kodi's own settings stays as it is
  off : no pack (no interface sounds)
Applied by the service at start and whenever the switch changes. target() is plain Python (qa/t_settings_wire_1114.py);
apply() takes the JSON-RPC caller and the add-on check as arguments. Python 3.8."""

OWN = 'resource.uisounds.nova'
KODI = 'resource.uisounds.kodi'
SETTING = 'lookandfeel.soundskin'


def wanted(value):
    """the add-on setting ('true' / 'false' / '' = never stored: the default, on) -> bool"""
    return str(value if value is not None else '').strip().lower() != 'false'


def target(on, current, has_own):
    """-> the value to write into lookandfeel.soundskin, or None when Kodi already does what the switch says"""
    cur = str(current or '').strip()
    if not on:
        return '' if cur else None
    if cur:
        return None
    return OWN if has_own else KODI


def apply(on, rpc, has_addon):
    """rpc(method, params) -> result dict or None; has_addon(id) -> bool. -> the value written, or None"""
    res = rpc('Settings.GetSettingValue', {'setting': SETTING})
    if not isinstance(res, dict) or 'value' not in res:
        return None                         # this Kodi has no such setting (or JSON-RPC failed): nothing to do
    val = target(on, res.get('value'), bool(has_addon(OWN)))
    if val is None:
        return None
    rpc('Settings.SetSettingValue', {'setting': SETTING, 'value': val})
    return val
