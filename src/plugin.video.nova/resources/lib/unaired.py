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
# 11.14.1 (owner): a film that is not out yet has no search either; its notification (no day / with its day)
MOVIE_TEXTS = {
    'he': (u'הסרט הזה עוד לא יצא', u'הסרט הזה עוד לא יצא (%s)'),
    'en': (u"This movie hasn't been released yet", u"This movie hasn't been released yet (%s)"),
    'ru': (u'Этот фильм ещё не вышел', u'Этот фильм ещё не вышел (%s)'),
}


def today(now=None):
    """the device's local day as YYYY-MM-DD (now: a datetime.date / datetime for tests)"""
    d = now if now is not None else datetime.date.today()
    return d.strftime('%Y-%m-%d')


_TIME = re.compile(r'^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?$')


def day(v):
    """a TMDb day ('2026-12-18') -> as it is; a time ('2026-12-18T01:00:00Z') -> the device's local day, as the web
    app does (11.11.0: it used to be cut to its UTC day, a day early or late near midnight); '' = no date"""
    s = str(v or '').strip()
    if _DAY.match(s):
        return s
    m = _TIME.match(s)
    if not m:
        return s[:10] if _DAY.match(s[:10]) and len(s) > 10 and s[10] in 'T ' else ''
    try:
        y, mo, d, h, mi = (int(x) for x in m.groups()[:5])
        dt = datetime.datetime(y, mo, d, h, mi, int(m.group(6) or 0))
        z = m.group(7)
        if not z:
            return dt.strftime('%Y-%m-%d')          # no zone: the device's own time already
        off = 0 if z == 'Z' else (1 if z[0] == '+' else -1) * (int(z[1:3]) * 60 + int(z[-2:]))
        utc = dt - datetime.timedelta(minutes=off)
        epoch = (utc - datetime.datetime(1970, 1, 1)).total_seconds()
        return datetime.datetime.fromtimestamp(epoch).strftime('%Y-%m-%d')
    except (ValueError, OverflowError, OSError):
        return s[:10]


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


def future(v, td):
    """11.14.1 (owner: "If the video does not exist anywhere yet, there is no need for a search button."): one date (a
    film's release_date) -> (off, day): off when its local day is after td. No day (none, a bare year) -> (False, ''):
    unknown counts as out, as before"""
    d = day(v)
    return (bool(d) and d > td), d


def off_at(eps, td, season, episode, last=None):
    """11.14.1: (off, day) of one episode by the lists' rule (marks); eps = [(number, date)] of its season. Not in the
    list: by the show's last aired episode when known, else (False, '') - unknown counts as out"""
    want = int(episode or 0)
    for (n, _d), mk in zip(eps, marks(eps, td, season, last)):
        if int(n or 0) == want:
            return mk
    if last is not None and season is not None:
        s = int(season)
        return (not (s < last[0] or (s == last[0] and want <= last[1]))), ''
    return False, ''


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


def toast(d, lang, kind='episode'):
    """the notification when such an episode (11.14.1: or film, kind='movie') is opened"""
    if kind == 'movie':
        t = MOVIE_TEXTS.get(lang, MOVIE_TEXTS['en'])
        return t[1] % date_text(d, lang) if day(d) else t[0]
    t = TEXTS.get(lang, TEXTS['en'])
    return t[3] % date_text(d, lang) if day(d) else t[2]


def label(text, d, lang, on=True, level='1'):
    """the episode's list label: dimmed (when the setting is on) and with "(Airs <day>)" in any case"""
    out = u'%s  (%s)' % (text, note(d, lang))
    return u'[COLOR %s]%s[/COLOR]' % (colour(level), out) if on else out
