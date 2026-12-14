# Kodi help hooks (V8.0, owner request 4טו) - for builder K / the integrator

Goal: every TeleNova menu and dialog in Kodi gets a "?" entry that opens the SAME topic text as the web "?" button,
in `xbmcgui.Dialog().textviewer(title, text)`. One source of truth: `web/data/help/he.json`, `en.json`, `ru.json`
(the web builder H owns them; `src/qa/web/t_help.js` checks that the three languages are complete and in step).

## 1. Ship the texts with the add-on

Copy at build time (the release recipe / `bump.py` build step, not by hand):

```
web/data/help/he.json  ->  src/plugin.video.nova/resources/data/help/he.json
web/data/help/en.json  ->  src/plugin.video.nova/resources/data/help/en.json
web/data/help/ru.json  ->  src/plugin.video.nova/resources/data/help/ru.json
```

## 2. One helper (Python 3.8), e.g. `resources/lib/helpv8.py`

It mirrors `TNHelp.kodiText` in `web/help.js` (same order of parts, same `[B]` headings), so both read alike.

```python
# -*- coding: utf-8 -*-
import json, os
import xbmcaddon, xbmcgui

_HEAD = {
    'he': {'how': 'איך משתמשים', 'opts': 'אפשרויות', 'tips': 'טיפים', 'limits': 'מגבלות', 'trouble': 'פתרון תקלות', 'related': 'נושאים קשורים', 'q': 'עזרה'},
    'en': {'how': 'How to use', 'opts': 'Options', 'tips': 'Tips', 'limits': 'Limits', 'trouble': 'Troubleshooting', 'related': 'Related topics', 'q': 'Help'},
    'ru': {'how': 'Как пользоваться', 'opts': 'Параметры', 'tips': 'Советы', 'limits': 'Ограничения', 'trouble': 'Решение проблем', 'related': 'Связанные темы', 'q': 'Справка'},
}
_cache = {}

def _doc(lang):
    if lang not in _cache:
        base = xbmcaddon.Addon().getAddonInfo('path')
        p = os.path.join(base, 'resources', 'data', 'help', lang + '.json')
        try:
            with open(p, 'rb') as f:
                _cache[lang] = json.loads(f.read().decode('utf-8'))
        except Exception:
            _cache[lang] = None
    return _cache[lang]

def _resolve(doc, tid):
    topics = (doc or {}).get('topics') or {}
    k = (tid or '').strip().lower()
    while k:
        if k in topics:
            return k
        k = k.rsplit('.', 1)[0] if '.' in k else ''
    return 'help' if 'help' in topics else None

def text(tid, lang):
    doc = _doc(lang) or _doc('he')
    if not doc:
        return '', ''
    k = _resolve(doc, tid)
    t = doc['topics'].get(k) or {}
    L = _HEAD.get(lang, _HEAD['en'])
    out = []
    if t.get('summary'):
        out += [t['summary'], '']
    def lst(head, items, num=False):
        if items:
            out.append('[B]%s[/B]' % head)
            out.extend(('%d. ' % (i + 1) if num else '- ') + s for i, s in enumerate(items))
            out.append('')
    def pairs(head, rows):
        if rows:
            out.append('[B]%s[/B]' % head)
            out.extend('- %s: %s' % (r[0], r[1]) for r in rows)
            out.append('')
    lst(L['how'], t.get('steps') or [], True)
    pairs(L['opts'], t.get('options') or [])
    lst(L['tips'], t.get('tips') or [])
    lst(L['limits'], t.get('limits') or [])
    pairs(L['trouble'], t.get('trouble') or [])
    if t.get('kodi'):
        out += ['[B]Kodi[/B]', t['kodi'], '']
    rel = [doc['topics'][r]['title'] for r in (t.get('related') or []) if r in doc['topics']]
    if rel:
        out += ['[B]%s[/B]' % L['related'], ' · '.join(rel)]
    return t.get('title', ''), '\n'.join(out).strip()

def show(tid, lang):
    title, body = text(tid, lang)
    if body:
        xbmcgui.Dialog().textviewer('%s: %s' % (_HEAD.get(lang, _HEAD['en'])['q'], title), body)
```

Router action (in `default.py` `router`): `'help_topic': lambda: helpv8.show(p.get('t', 'help'), LANG)`.

## 3. Where the "?" goes

- **Folder menus** (`xbmcplugin` directories): a LAST item `? <help label>` with the help icon, target
  `url(a='help_topic', t='<topic>')`, `isFolder=False`.
- **Dialogs and custom windows** (`xbmcgui.Dialog().select`, `WindowXMLDialog`): a last row `? עזרה / Help / Справка`
  that calls `helpv8.show('<topic>', LANG)` and then shows the same dialog again; in skin XML windows a small "?"
  button (id 9090 suggested) with the same call.
- **Context menus**: on list items of a tool, add `(? Help, RunPlugin(url(a='help_topic', t='<topic>')))`.

## 4. The topic map

| Kodi menu / dialog (router action or module) | Topic |
|---|---|
| main menu `root()` | `home` |
| Settings > Accounts & services (first-run order), Transfer & sync | `setup` |
| install wizard / Windows setup notes, add-on info | `install` |
| interface size / device notes (skin settings) | `devices` |
| skin settings > colour theme (Nova Night, Classic, ...) | `themes` |
| `help`, `help_cats`, `help_guide`, `help_search`, `help_about` | `help` |
| `search`, `w_search`, `hub_search` | `search` |
| AI search picker `_ais_pick` / `aisearch.py` | `aisearch` |
| AI search: image mode | `aisearch.image` |
| AI search: actor mode | `aisearch.actor` |
| AI search: description / mood / similar | `aisearch.describe` |
| AI search: clip mode | `aisearch.social` |
| title info, `seasons`, `episodes` | `title` |
| the link list (sources dialog of `play`) | `links` |
| link details / "show hidden" rows | `links.status` |
| Accounts > Real-Debrid, RD pre-check dialog | `realdebrid` |
| Settings > Torrents, IP notice dialog, engine picker | `torrents` |
| player / OSD help | `player` |
| OSD buttons (subtitles, AI, audio, links) | `player.toolbar` |
| keys (keymap notes) | `player.keys` |
| skip intro button / settings | `player.skipintro` |
| Sleep category / "Fell asleep" folder (sleepkodi.py) | `sleep` |
| subtitles menu | `subs` |
| AI subtitles dialog (`aistatus.py` `menu_row`, `show_key`) | `subs.ai` |
| subtitle language dialog | `subs.language` |
| subtitle offset / sync dialog | `subs.sync` |
| Continue watching | `continue` |
| `tv_root`, `tv_list`, `live`, `lb_epg`, `tv_catchup`, `tv_countries` | `livetv` |
| `radio_root`, `radio_tags`, `radio_list` | `radio` |
| Telegram engine menu, Account and status | `telegram` |
| `hub_k`, `topic_root`, YouTube lists | `youtube` |
| `sources`, `src_menu`, My sources (`_mysrc`) | `mysources` |
| My sources: a source's details (score, counters) | `mysources.score` |
| `accounts`, `svc`, `acc`, `web_pair` | `accounts` |
| `pair_send`, `pair_receive`, Transfer & sync (`transfer.py`) | `transfer` |
| `sync_screen`, cloud sync (`cloudsync.py menu_rows`) | `sync` |
| `users`, `user_do`, `profile_pick`, PIN pad | `users` |
| `bk_menu`, Google Drive (`_gd`) | `backup` |
| add-on settings, `sys_menu` | `settings` |
| `speedtest`, `status.py show_dialog` | `status` |
| `favs`, `history`, `watchlist` | `lists` |
| `catindex` (Open catalogue, 9.4) | `catalog` |
| `sysstats` (System stats, 9.4) | `stats` |
| `sysstats` credits viewer (9.4) | `credits` |
| "TeleNova in Kodi" (about the add-on) | `kodi` |
| `help_trouble`, any error dialog with a "help" choice | `troubleshooting` |
| privacy notes (history clear, cache clear) | `privacy` |

A topic id the map does not know falls back to its parent (`subs.ai.panel` -> `subs.ai`), then to `help` - the same
rule as `TNHelp.open` on the web.

## 5. Tests for builder K

- every `help_topic` target in the add-on names a topic from `TNHelp.TOPIC_IDS` (read `web/help.js`);
- `helpv8.text(id, lang)` gives a non-empty body for every id in he / en / ru, with no `<` or `&` (textviewer shows
  Kodi tags only).
