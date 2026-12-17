# -*- coding: utf-8 -*-
"""11.8.1: episodes that have not aired yet (the owner: "a subtle dimming, and settings to change the level and to
turn it on/off"). The same rules as the web app (web/app.js AIR): an episode airing today counts as aired from the
start of that local day (the device's own day); an episode with no date has not aired when it comes after the show's
last aired episode (TMDb last_episode_to_air), or, without that fact, when no later episode of its season has aired.
Kodi has no opacity for a list label, so the dimming is a grey label colour by level (settings unaired_dim,
unaired_dim_lvl) plus "(Airs <day>)". Pure: no Kodi import (src/qa/t_unaired_kodi.py)."""
import datetime
import re

# Light / Medium / Strong (setting unaired_dim_lvl 0 / 1 / 2) - the same steps as the web's 0.75 / 0.6 / 0.4 opacity
COLOURS = ('FFBFBFBF', 'FF999999', 'FF666666')
_DAY = re.compile(r'^(\d{4})-(\d{2})-(\d{2})$')
_MONTHS = ('Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec')
TEXTS = {
    'he': (u'טרם שודר', u'טרם שודר · %s', u'הפרק הזה עוד לא שודר', u'הפרק הזה עוד לא שודר (%s)'),
    'en': (u'Not aired yet', u'Airs %s', u"This episode hasn't aired yet", u"This episode hasn't aired yet (%s)"),
    'ru': (u'Ещё не в эфире', u'Выход: %s', u'Эта серия ещё не вышла', u'Эта серия ещё не вышла (%s)'),
}


def today(now=None):
    """the device's local day as YYYY-MM-DD (now: a datetime.date / datetime for tests)"""
    d = now if now is not None else datetime.date.today()
    return d.strftime('%Y-%m-%d')


def day(v):
    """a TMDb day ('2026-12-18') or a time ('2026-12-18T01:00:00Z', cut to its day) -> 'YYYY-MM-DD', '' = no date"""
    s = str(v or '').strip()[:10]
    return s if _DAY.match(s) else ''


def last_of(show, td):
    """the show's last aired episode -> (season, episode); a show that has not started -> (0, 0); unknown -> None"""
    last = (show or {}).get('last_episode_to_air') or {}
    if last.get('season_number') is not None:
        return int(last.get('season_number') or 0), int(last.get('episode_number') or 0)
    first = day((show or {}).get('first_air_date'))
    if first:
        return (0, 0) if first > td else None
    return (0, 0) if (show or {}).get('status') in ('Planned', 'In Production', 'Pilot') else None


def marks(eps, td, season=None, last=None):
    """[(number, date)] of one season -> [(off, day)]"""
    rows = [(int(n or 0), day(d)) for n, d in eps]
    out = []
    for n, d in rows:
        if d:
            out.append((d > td, d))
        elif last is not None and season is not None:
            s = int(season)
            out.append((not (s < last[0] or (s == last[0] and n <= last[1])), ''))
        else:
            out.append((not any(m > n and x and x <= td for m, x in rows), ''))
    return out


def colour(level):
    """the setting's value ('0' / '1' / '2') -> the label colour; anything else = Medium"""
    try:
        return COLOURS[int(level)]
    except (TypeError, ValueError, IndexError):
        return COLOURS[1]


def date_text(d, lang):
    """'2026-12-18' -> 18/12/2026 (he, ru) / Dec 18, 2026 (en)"""
    m = _DAY.match(d or '')
    if not m:
        return ''
    y, mo, dd = int(m.group(1)), int(m.group(2)), int(m.group(3))
    if lang == 'en':
        return '%s %d, %d' % (_MONTHS[mo - 1], dd, y)
    return '%02d/%02d/%d' % (dd, mo, y)


def note(d, lang):
    """the line of the label: 'Airs Dec 18, 2026' / 'Not aired yet'"""
    t = TEXTS.get(lang, TEXTS['en'])
    return t[1] % date_text(d, lang) if d else t[0]


def toast(d, lang):
    """the notification when such an episode is opened"""
    t = TEXTS.get(lang, TEXTS['en'])
    return t[3] % date_text(d, lang) if day(d) else t[2]


def label(text, d, lang, on=True, level='1'):
    """the episode's list label: dimmed (when the setting is on) and with "(Airs <day>)" in any case"""
    out = u'%s  (%s)' % (text, note(d, lang))
    return u'[COLOR %s]%s[/COLOR]' % (colour(level), out) if on else out
