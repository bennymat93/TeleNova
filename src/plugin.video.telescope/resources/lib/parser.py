# -*- coding: utf-8 -*-
"""Release-name / caption parser tuned for English, Hebrew and Russian Telegram uploads.

parse(filename, caption) -> dict with: title, titles (candidate title strings), year,
season, episode, episode_end, season_pack, quality, source, codec, hdr, langs (set of tags),
is_trailer, is_archive, ext.
"""
import re
import unicodedata

# 6.7.5: ONE list of video extensions for the whole engine (tgclient, backends, realdebrid, tgbots and
# sources._release_name each had a shorter one of their own, so .m2ts / .flv / .mpg files were hidden in some places)
VIDEO_EXT = {'mkv', 'mp4', 'avi', 'm4v', 'mov', 'webm', 'ts', 'm2ts', 'wmv', 'flv', 'mpg', 'mpeg', '3gp', 'vob',
             'mts', 'm2v', 'mpe', 'divx', 'xvid', 'ogv', 'ogm', 'rm', 'rmvb', 'asf', 'f4v', 'mk3d', 'tp', 'trp'}
VIDEO_EXT_RX = re.compile(r'\.(%s)$' % '|'.join(sorted(VIDEO_EXT, key=lambda e: (-len(e), e))), re.I)


def is_video_name(name):
    """True when the file name ends with a video extension"""
    return bool(VIDEO_EXT_RX.search((name or '').strip()))
ARCHIVE_EXT = {'rar', 'zip', '7z', 'tar', 'gz', 'r00', 'r01', 'iso'}

_HEB = re.compile(u'[֐-׿]')
_CYR = re.compile(u'[Ѐ-ӿ]')

# --- season / episode ------------------------------------------------------------------
# 3.3: the Russian episode word is серия / серии / серий / серию - never the start of "сериал" ("Сериал 2021");
# a 4-digit year is never a season or an episode number
_SER = u'сери[яийю](?![а-яё])'
_NOYEAR = u'(?<!\\d)(?!(?:19|20)\\d{2}(?!\\d))'
_SE_PATTERNS = [
    # S01E02, S1E2, S01.E02, S01 E02, S01E02-E03, S01E02E03, S01E02-03
    re.compile(r'(?<![a-z0-9])s(\d{1,2})[\s._-]*e(\d{1,4})(?:[\s._-]*(?:-|~|e)[\s._-]*e?(\d{1,4}))?(?!\d)', re.I),
    # 1x02, 01x02-03
    re.compile(r'(?<![a-z0-9])(\d{1,2})x(\d{2,3})(?:-(\d{2,3}))?(?![0-9p])', re.I),
    # Season 1 Episode 2 / Season 1 Ep 2 / Season 01 - Episode 02
    re.compile(r'season[\s._-]*(\d{1,2})[\s._,:-]*(?:episode|ep)[\s._:-]*(\d{1,4})(?:[\s]*-[\s]*(\d{1,4}))?', re.I),
    # Hebrew: עונה 1 פרק 2 / עונה 1, פרק 2 / ע1 פ2 / ע'1 פ'2
    re.compile(u'עונה[\\s._:\\-]*(\\d{1,2})[\\s._,:\\-]*פרק(?:ים)?[\\s._:\\-]*(\\d{1,4})(?:[\\s]*-[\\s]*(\\d{1,4}))?'),
    re.compile(u'(?<![א-ת])ע[\'׳"]?\\s*(\\d{1,2})[\\s._,:\\-]*פ[\'׳"]?\\s*(\\d{1,4})(?!\\d)'),
    # Russian: 1 сезон 2 серия / сезон 1 серия 2 / Сезон 1, Серия 2 / 1 сезон, 2-3 серии
    re.compile(u'(?<!\\d)(\\d{1,2})[\\s._-]*сезон\\S*[\\s._,:/\\-]*' + _NOYEAR +
               u'(\\d{1,4})(?:[\\s]*-[\\s]*(\\d{1,4}))?[\\s._-]*' + _SER, re.I),
    re.compile(u'сезон\\S*[\\s._:\\-]*(?<!\\d)(\\d{1,2})(?!\\d)[\\s._,:/\\-]*' + _SER + u'[\\s._:\\-]*' + _NOYEAR +
               u'(\\d{1,4})(?!\\d)(?:[\\s]*-[\\s]*(\\d{1,4}))?', re.I),
]

# episode without season
_EP_ONLY = [
    re.compile(r'(?<![a-z0-9])(?:episode|ep|e)[\s._:-]*(\d{1,4})(?!\d|p)', re.I),
    re.compile(u'פרק[\\s._:\\-]*(\\d{1,4})(?!\\d)'),                    # פרק 5
    re.compile(_NOYEAR + u'(\\d{1,4})[\\s._-]*' + _SER, re.I),                 # 5 серия
    re.compile(_SER + u'[\\s._:\\-]*' + _NOYEAR + u'(\\d{1,4})(?!\\d)', re.I),     # серия 5
]

# season without episode
_SEASON_ONLY = [
    re.compile(r'(?<![a-z0-9])s(\d{1,2})(?![0-9e])', re.I),
    re.compile(r'season[\s._-]*(\d{1,2})', re.I),
    re.compile(u'עונה[\\s._:\\-]*(\\d{1,2})'),                      # עונה 2
    re.compile(u'(?<!\\d)(\\d{1,2})[\\s._-]*сезон', re.I),            # 2 сезон
    re.compile(u'сезон\\S*[\\s._:\\-]*(?<!\\d)(\\d{1,2})(?!\\d)', re.I),      # сезон 2
]

_PACK = re.compile(u'complete|full[\\s._-]*season|כל[\\s]*הפרקים|'
                   u'עונה[\\s]*מלאה|все[\\s]*серии', re.I)

_YEAR = re.compile(r'(?<![0-9])(19[2-9]\d|20[0-4]\d)(?![0-9]|p|i)')

# 4.2.7: chained / ranged episodes the main patterns stop short of (S01E01E02E03, E01-E05, Ep 01-05)
_EP_CHAIN = re.compile(r'(?<![a-z0-9])s\d{1,2}[\s._-]*e\d{1,4}((?:[\s._-]*e\d{1,4})+)(?!\d)', re.I)
_EP_RANGE = re.compile(r'(?<![a-z0-9])(?:episodes?|eps?|e)[\s._:-]*(\d{1,4})[\s._]*-[\s._]*e?(\d{1,4})(?!\d|p)', re.I)
# 4.2.7: season ranges - S01-S03, Season 1-3, Seasons 1 - 3, עונות 1-3, 1-3 сезон / сезоны 1-3
_SEASON_RANGE = [
    re.compile(r'(?<![a-z0-9])s(\d{1,2})[\s._]*-[\s._]*s?(\d{1,2})(?![0-9e])', re.I),
    re.compile(r'seasons?[\s._-]*(\d{1,2})[\s._]*-[\s._]*(\d{1,2})(?!\d)', re.I),
    re.compile(u'עונות[\\s._:\\-]*(\\d{1,2})\\s*-\\s*(\\d{1,2})(?!\\d)'),
    re.compile(u'(?<!\\d)(\\d{1,2})\\s*-\\s*(\\d{1,2})[\\s._-]*сезон', re.I),
    re.compile(u'сезон\\S*[\\s._:\\-]*(?<!\\d)(\\d{1,2})\\s*-\\s*(\\d{1,2})(?!\\d)', re.I),
]
# 4.2.7: extras that are never the movie / episode itself (the title word "Extras" at the start is a show name)
_JUNK_NAME = re.compile(u'(?<![a-z0-9])(?:featurettes?|extras|behind[\\s._-]*the[\\s._-]*scenes|deleted[\\s._-]*scenes|'
                        u'making[\\s._-]*of|bloopers|gag[\\s._-]*reel)(?![a-z0-9])|'
                        u'מאחורי[\\s]*הקלעים|סצנות[\\s]*שנמחקו|за[\\s]*кадром|бонус', re.I)
_RELEASE_MARK = re.compile(r'(?<![0-9])(?:19|20)\d{2}(?![0-9])|[Ss]\d{1,2}[ ._-]?[Ee]\d{1,3}|\d{1,2}x\d{2}|'
                           r'(?<![0-9])(?:480|576|720|1080|2160)[pi]', re.I)
JUNK_EXT = {'nfo', 'txt', 'srt', 'sub', 'idx', 'ass', 'jpg', 'jpeg', 'png', 'sfv', 'md5', 'url', 'exe', 'lnk'}

_QUALITY = [
    (2160, re.compile(r'2160p|\b4k\b|\buhd\b', re.I)),
    (1080, re.compile(r'1080[pi]|\bfhd\b|full[\s._-]?hd', re.I)),
    (720, re.compile(r'720p|(?<![a-z])hd(?![a-z])|\bhdrip\b', re.I)),
    (480, re.compile(r'480p|\bsd\b|dvdrip|\bdvd\b', re.I)),
    (360, re.compile(r'360p|240p', re.I)),
]
_SOURCE = [
    ('cam', re.compile(r'\b(?:hd)?cam(?:rip)?\b|\btelesync\b|\bhd-?ts\b|(?<![a-z])ts(?:rip)?(?![a-z])|\btc\b|'
                       u'מצלמה|камрип|экранка', re.I)),
    ('bluray', re.compile(r'blu-?ray|bdrip|brrip|bdremux|remux', re.I)),
    ('web', re.compile(r'web-?dl|webrip|\bweb\b|amzn|nf\b|dsnp|hmax|atvp', re.I)),
    ('hdtv', re.compile(r'hdtv|satrip|iptv', re.I)),
    ('dvd', re.compile(r'dvdrip|dvd', re.I)),
]
_CODEC = [('hevc', re.compile(r'x\.?265|h\.?265|hevc', re.I)), ('av1', re.compile(r'\bav1\b', re.I)),
          ('avc', re.compile(r'x\.?264|h\.?264|avc', re.I))]
_HDR = re.compile(r'\bhdr(?:10)?\+?\b|dolby[\s._-]?vision|\bdv\b', re.I)
# 4.3: what kind of HDR a name promises. Dolby Vision profile 5 has no HDR10 / SDR layer underneath: a player
# without Dolby Vision shows it in green and purple - so the profile matters, not only the word.
_NB, _NA = r'(?<![a-z0-9])', r'(?![a-z0-9])'
_DV = re.compile(_NB + r'(?:dv|dovi|dolby[\s._-]?vision|dvhe|dvh1)' + _NA, re.I)
_DV_PROFILE = [
    re.compile(_NB + r'(?:dv|dovi|dolby[\s._-]?vision)[\s._-]*p(?:rofile)?[\s._-]*0?([4578])' + _NA, re.I),   # DV.P5, DoVi Profile 8
    re.compile(_NB + r'dv(?:he|h1)[\s._-]*0?([4578])' + _NA, re.I),                                          # dvhe.05
    re.compile(_NB + r'profile[\s._-]*0?([578])' + _NA, re.I),                                               # Profile 5
    re.compile(_NB + r'p([578])' + _NA, re.I),                                                               # DV P7 (only next to DV)
]
_HDR10P = re.compile(_NB + r'hdr10(?:\+|[\s._-]?plus|p)' + r'(?![a-z0-9+])', re.I)
_HDR10 = re.compile(_NB + r'hdr(?:10)?' + r'(?![a-z0-9+])', re.I)
_HLG = re.compile(_NB + r'hlg(?:10)?' + _NA, re.I)
_AUDIO_FMT = [
    ('truehd', re.compile(_NB + r'true[\s._-]?hd' + _NA, re.I)),
    ('atmos', re.compile(_NB + r'atmos' + _NA, re.I)),
    ('dtshd', re.compile(_NB + r'dts[\s._-]?(?:hd|ma|x)(?:[\s._-]?ma)?' + _NA, re.I)),
    ('dts', re.compile(_NB + r'dts' + _NA, re.I)),
    ('eac3', re.compile(_NB + r'(?:e[\s._-]?ac[\s._-]?3|ddp|dd\+|dd[\s._-]?plus)(?:[\s._-]?[257][\s._]?[01])?' + _NA, re.I)),
]

_LANG_RULES = [
    ('he_dub', re.compile(u'מדובב|דיבוב|heb(?:rew)?[\\s._-]*dub', re.I)),
    ('he_sub', re.compile(u'תרגום|מתורגם|heb[\\s._-]*subs?|hebsub|hebrew[\\s._-]*sub', re.I)),
    ('ru_audio', re.compile(u'дубляж|дублир|многоголос|'
                            u'озвуч|перевод|\\bmvo\\b|\\bdvo\\b|\\bavo\\b|\\brus(?:sian)?\\b', re.I)),
    ('ru_sub', re.compile(u'субтитр|rus[\\s._-]*subs?', re.I)),
    ('en', re.compile(r'\beng(?:lish)?\b|\boriginal\b', re.I)),
]
_DUB = re.compile(r'\bdub\b', re.I)     # 3.3: "dub" alone says nothing about the language ("Heb.Dub")
_TRAILER = re.compile(u'trailer|teaser|sample|promo|טריילר|טיזר|трейлер|тизер', re.I)

# tokens that terminate the "title" part of a release name
_STOP = re.compile(r'(?<![a-z0-9])(?:s\d{1,2}[\s._-]*e\d{1,4}|s\d{1,2}(?![a-z0-9])|\d{1,2}x\d{2,3}|season|episode|'
                   r'(?:19[2-9]\d|20[0-4]\d)(?![0-9]|p)|2160p|1080[pi]|720p|480p|4k|uhd|bluray|blu-ray|bdrip|brrip|'
                   r'web-?dl|webrip|web|hdtv|hdrip|dvdrip|x\.?26[45]|h\.?26[45]|hevc|hdr|remux|proper|repack|'
                   r'extended|unrated|imax|multi|dubbed|subbed)(?![a-z])'
                   u'|עונה|פרק|מדובב|תרגום|מתורגם'
                   u'|сезон|сери|дубляж|фильм', re.I)

_JUNK = re.compile(r'@[a-z0-9_]{3,}|https?://\S+|www\.\S+|t\.me/\S+|\[[^\]]*\]|\{[^}]*\}', re.I)
# uploader / credit tags seen in Hebrew channels (e.g. 'הועלה ע"י ציקו מדיה', 'קרדיט: ...')
_CREDIT = re.compile(u'\u05d4\u05d5\u05e2\u05dc\u05d4\\s*\u05e2["\u05f4\'\u05f3]?\u05d9[^\\n]*'
                     u'|\u05e7\u05e8\u05d3\u05d9\u05d8[^\\n]*'
                     u"|\u05e6['\u05f3\u2019]?\u05d9\u05e7\u05d5\\s*\u05de\u05d3\u05d9\u05d4|chiko\\s*media", re.I)
_EMOJI = re.compile(u'[\U0001F000-\U0001FAFF☀-➿️‍‎‏‪-‮]')


def strip_marks(text):
    text = unicodedata.normalize('NFKD', text or '')
    return ''.join(ch for ch in text if not unicodedata.combining(ch))


def normalize(text):
    """Lowercase, drop niqqud/accents, unify ё, keep letters & digits of any script."""
    text = strip_marks(text).lower().replace(u'ё', u'е')
    text = text.replace('&', ' and ')
    text = re.sub(r"['’׳״`\"]", '', text)
    text = re.sub(r'[^\w]+', ' ', text, flags=re.UNICODE).replace('_', ' ')
    return re.sub(r'\s+', ' ', text).strip()


def _clean(text):
    text = _EMOJI.sub(' ', text or '')
    text = _CREDIT.sub(' ', text)
    text = _JUNK.sub(' ', text)
    return text


def split_name(filename):
    name = filename or ''
    ext = ''
    m = re.search(r'\.([a-z0-9]{2,4})$', name, re.I)
    if m:
        ext = m.group(1).lower()
        name = name[:m.start()]
    return name, ext


def _dot_space(text):
    # dots/underscores between words -> space (keep "H.264" style tokens readable)
    return re.sub(r'(?<=\w)[._](?=\w)', ' ', text)


def title_part(text):
    """Text before the first technical marker (S/E, year, quality, language tags...)."""
    text = _dot_space(_clean(text))
    text = text.replace('(', ' ').replace(')', ' ')
    text = re.sub(r'\s+', ' ', text)
    cut = len(text)
    rxs = [_STOP] + _SE_PATTERNS + _EP_ONLY + _SEASON_ONLY + [rx for _, rx in _SOURCE] + [rx for _, rx in _QUALITY]
    for rx in rxs:
        for m in rx.finditer(text):
            if m.start() > 0:
                cut = min(cut, m.start())
                break
    text = text[:cut]
    text = re.sub(r'[\s\-|:,~]+$', '', text)
    return re.sub(r'\s+', ' ', text).strip(' -|:.')


def find_se(text):
    """Return (season, episode, episode_end) or (None, None, None)."""
    t = _dot_space(text or '')
    for rx in _SE_PATTERNS:
        m = rx.search(t)
        if m:
            s, e = int(m.group(1)), int(m.group(2))
            end = m.group(3) if (m.lastindex or 0) >= 3 else None
            end = int(end) if end else None
            if end is not None and (end <= e or end - e > 30):
                end = None
            return s, e, end
    return None, None, None


def find_episode_end(text, s, e):
    """4.2.7: last episode of a chained / ranged name, or None."""
    t = _dot_space(text or '')
    end = None
    m = _EP_CHAIN.search(t)
    if m and s is not None:
        nums = [int(x) for x in re.findall(r'\d+', m.group(1))]
        end = nums[-1] if nums else None
    else:
        m = _EP_RANGE.search(t)
        if m and e is not None and int(m.group(1)) == e:
            end = int(m.group(2))
    if end is not None and e is not None and (end <= e or end - e > 30):
        end = None
    return end


def find_season_range(text):
    """4.2.7: (first, last) of a multi-season pack, or (None, None)."""
    t = _dot_space(text or '')
    for rx in _SEASON_RANGE:
        m = rx.search(t)
        if m:
            a, b = int(m.group(1)), int(m.group(2))
            if 0 <= a < b < 60:
                return a, b
    return None, None


def is_junk_name(name, ext=''):
    """4.2.7: featurettes / extras / text side files - never the wanted video."""
    if (ext or '').lower() in JUNK_EXT:
        return True
    # review 17/11: a junk word inside the TITLE is a title ("The Interview", "Extras", "The Making of a Lady"):
    # it counts only AFTER the release marker - the year, SxxEyy or the quality tag that ends the title part
    t = _dot_space(name or '')
    marker = _RELEASE_MARK.search(t)
    if not marker:
        return False
    return bool(_JUNK_NAME.search(t, marker.end()))


def find_episode_only(text):
    t = _dot_space(text or '')
    for rx in _EP_ONLY:
        m = rx.search(t)
        if m:
            val = int(m.group(1))
            if 0 < val < 3000:
                return val
    return None


def find_season_only(text):
    t = _dot_space(text or '')
    for rx in _SEASON_ONLY:
        m = rx.search(t)
        if m:
            val = int(m.group(1))
            if 0 <= val < 60:
                return val
    return None


def find_year(text):
    t = re.sub(r'\d{3,4}x\d{3,4}', ' ', text or '')
    years = [int(y) for y in _YEAR.findall(t)]
    if not years:
        return None
    # the first year that is not at the very beginning of a title like "1917"/"2012" is ambiguous,
    # prefer a year inside brackets, else the last one before tech markers.
    br = re.search(r'[\(\[](19[2-9]\d|20[0-4]\d)[\)\]]', t)
    if br:
        return int(br.group(1))
    return years[-1] if len(years) > 1 else years[0]


_RES = re.compile(r'(?<!\d)\d{3,4}\s*[x\u00d7]\s*(2160|1080|720|576|480)(?!\d)', re.I)


def find_quality(text):
    m = _RES.search(text or '')
    if m:
        v = int(m.group(1))
        return 480 if v == 576 else v
    for q, rx in _QUALITY:
        if rx.search(text or ''):
            return q
    return 0


def find_source(text):
    for name, rx in _SOURCE:
        if rx.search(text or ''):
            return name
    return ''


def find_video_flags(text):
    """4.3: the HDR family and the sound format a release name states.
    -> {'hdr_type': '' | 'hdr10' | 'hdr10+' | 'hlg' | 'dv', 'dv': bool, 'dv_profile': 4 / 5 / 7 / 8 / None,
        'dv_fallback': True (an HDR10 / HLG layer is named, or the profile has one) / False (profile 5) / None
        (the name does not say), 'audio_fmt': [...]}"""
    t = text or ''
    dv = bool(_DV.search(t))
    profile = None
    if dv:
        for rx in _DV_PROFILE:
            m = rx.search(t)
            if m:
                profile = int(m.group(1))
                break
    plus, hlg = bool(_HDR10P.search(t)), bool(_HLG.search(t))
    hdr10 = bool(_HDR10.search(t))
    fallback = None
    if dv:
        if profile == 5:
            fallback = False
        elif profile in (7, 8) or plus or hdr10 or hlg:
            fallback = True
    kind = 'dv' if dv else ('hdr10+' if plus else ('hdr10' if hdr10 else ('hlg' if hlg else '')))
    audio = []
    for tag, rx in _AUDIO_FMT:
        if rx.search(t) and not (tag == 'dts' and 'dtshd' in audio):
            audio.append(tag)
    return {'hdr_type': kind, 'dv': dv, 'dv_profile': profile, 'dv_fallback': fallback, 'audio_fmt': audio}


def find_langs(text):
    tags = set()
    for tag, rx in _LANG_RULES:
        if rx.search(text or ''):
            tags.add(tag)
    if _HEB.search(text or ''):
        tags.add('he_text')
    if _CYR.search(text or ''):
        tags.add('ru_text')
        if _DUB.search(text or ''):       # 3.3: "dub" means Russian audio only next to Cyrillic text
            tags.add('ru_audio')
    return tags


# ------------------------------------------------------------------ the language of the SOUND (twin: web/matcher.js audioNames)
_AL_MAP = {'eng': 'en', 'english': 'en', 'heb': 'he', 'hebrew': 'he', 'rus': 'ru', 'russian': 'ru', 'ukr': 'uk', 'ukrainian': 'uk', 'vff': 'fr', 'vfq': 'fr', 'fre': 'fr', 'fra': 'fr', 'french': 'fr', 'truefrench': 'fr', 'ger': 'de', 'deu': 'de', 'german': 'de', 'deutsch': 'de', 'spa': 'es', 'esp': 'es', 'spanish': 'es', 'castellano': 'es', 'latino': 'es', 'ita': 'it', 'italian': 'it', 'por': 'pt', 'portuguese': 'pt', 'dublado': 'pt', 'pol': 'pl', 'polish': 'pl', 'lektor': 'pl', 'tur': 'tr', 'turkish': 'tr', 'ara': 'ar', 'arabic': 'ar', 'hin': 'hi', 'hindi': 'hi', 'tam': 'ta', 'tamil': 'ta', 'tel': 'te', 'telugu': 'te', 'kor': 'ko', 'korean': 'ko', 'jpn': 'ja', 'jap': 'ja', 'japanese': 'ja', 'chi': 'zh', 'chn': 'zh', 'chinese': 'zh', 'mandarin': 'zh', 'cantonese': 'zh'}
_AL_SUB = re.compile(u'(?<![a-z])' + r'(?:castellano|portuguese|truefrench|cantonese|ukrainian|japanese|mandarin|chinese|deutsch|dublado|english|italian|russian|spanish|turkish|arabic|french|german|hebrew|korean|latino|lektor|polish|telugu|hindi|tamil|ara|chi|chn|deu|eng|esp|fra|fre|ger|heb|hin|ita|jap|jpn|kor|pol|por|rus|spa|tam|tel|tur|ukr|vff|vfq|multi|e|m|h)?[\s._-]*(?:hard|soft|forced)?[\s._-]*sub(?:s|bed|titles?)?(?![a-z])(?:[\s._:+,/&-]+(?:castellano|portuguese|truefrench|cantonese|ukrainian|japanese|mandarin|chinese|deutsch|dublado|english|italian|russian|spanish|turkish|arabic|french|german|hebrew|korean|latino|lektor|polish|telugu|hindi|tamil|ara|chi|chn|deu|eng|esp|fra|fre|ger|heb|hin|ita|jap|jpn|kor|pol|por|rus|spa|tam|tel|tur|ukr|vff|vfq)(?![a-z]))*', re.I)
_AL_WORD = re.compile(r'(?<![a-z])(?:castellano|portuguese|truefrench|cantonese|ukrainian|japanese|mandarin|chinese|deutsch|dublado|english|italian|russian|spanish|turkish|arabic|french|german|hebrew|korean|latino|lektor|polish|telugu|hindi|tamil|ara|chi|chn|deu|eng|esp|fra|fre|ger|heb|hin|ita|jap|jpn|kor|pol|por|rus|spa|tam|tel|tur|ukr|vff|vfq)(?![a-z])', re.I)
_AL_TECH = re.compile(r'(?<![a-z0-9])(?:(?:2160|1080|720|576|480)[pi]|4k(?![a-z0-9])|uhd|blu-?ray|b[dr]rip|web-?dl|webrip|hdtv|hdrip|dvdrip|remux|x\.?26[45]|h\.?26[45]|hevc)', re.I)
_AL_MID = re.compile(r'(?<![a-z0-9])(?:s\d{1,2}[\s._-]*e\d{1,4}|s\d{1,2}(?![a-z0-9])|\d{1,2}x\d{2,3}(?!\d)|(?:19[2-9]\d|20[0-4]\d)(?![0-9p]))', re.I)
_AL_HE = re.compile(u'מדובב|דיבוב|heb(?:rew)?[\\s._-]*dub', re.I)
_AL_RU = re.compile(u'дубляж|дублир|многоголос|озвуч|(?<![a-z])[mda]vo(?![a-z])', re.I)
_AL_CYR = re.compile(u'[а-яё]', re.I)
_AL_DUB = re.compile(r'(?<![a-z])dub(?![a-z])', re.I)
_AL_MULTI = re.compile(r'(?<![a-z])(?:multi|dual)[\s._-]*(?:audio|lang)|(?<![a-z])MULT[Ii]\d?(?![a-z])')
_AL_MULTI2 = re.compile(r'(?:multi|dual)[\s._-]*audio', re.I)
_AL_HEAD = re.compile(u'(?:^|[^a-z])(?:audio|sound|язык|звук|שפה|שמע)\\s*[:=]', re.I)

# a line of flags only (Torrentio) lists the sound; a flag inside other text is decoration
_AL_FLAG = {'GB': 'en', 'US': 'en', 'IL': 'he', 'RU': 'ru', 'UA': 'uk', 'FR': 'fr', 'DE': 'de', 'ES': 'es', 'MX': 'es', 'IT': 'it', 'PT': 'pt', 'BR': 'pt', 'PL': 'pl', 'TR': 'tr', 'SA': 'ar', 'IN': 'hi', 'KR': 'ko', 'JP': 'ja', 'CN': 'zh', 'TW': 'zh'}
_AL_FLAG1 = re.compile(u'[\U0001F1E6-\U0001F1FF]{2}')
_AL_FLAGS = re.compile(u'^[\\s/|,+]*(?:(?:(?:multi|dual) ?(?:audio|subs?)|[\U0001F1E6-\U0001F1FF]{2})[\\s/|,+]*)+$', re.I)


def audio_names(text):
    """Languages a file name / caption states for the sound ('multi' = dual / multi audio); subtitle marks do not
    count, nor does a language word that is part of the title ("The Italian Job")."""
    out = []

    def add(code):
        if code not in out:
            out.append(code)
    for raw in (text or '').split('\n'):
        if _AL_HE.search(raw):
            add('he')
        if _AL_RU.search(raw) or (_AL_CYR.search(raw) and _AL_DUB.search(raw)):
            add('ru')
        s = _AL_SUB.sub(' ', raw)
        if len(raw) < 200 and _AL_FLAGS.search(raw):
            for f in _AL_FLAG1.findall(raw):
                code = _AL_FLAG.get(''.join(chr(ord(x) - 0x1F1A5) for x in f))
                if code:
                    add(code)
        if _AL_MULTI.search(s) or _AL_MULTI2.search(s):
            add('multi')
        a, tech, mid = _AL_HEAD.search(s), _AL_TECH.search(s), _AL_MID.search(s)
        for m in _AL_WORD.finditer(s):
            w, at = m.group(0), m.start()
            if (a and at > a.start()) or (tech and at > tech.start()) or (mid and at > mid.start() and w == w.upper()):
                add(_AL_MAP[w.lower()])
    return out


AUDIO_FIRST = ('en', 'he', 'ru')          # the owner's order (08/12)


def audio_of(row):
    """-> (codes, sure): the tracks read from the file itself (sure), else what its name says."""
    real = [x for x in ((row.get('media') or {}).get('audio') or []) if x]
    codes = []
    for x in real or audio_names(u'%s\n%s' % (row.get('file') or '', row.get('caption') or '')):
        if x not in codes:
            codes.append(x)
    if not real:
        tags = row.get('langs') or []
        for tag, code in (('he_dub', 'he'), ('ru_audio', 'ru')):
            if tag in tags and code not in codes and (tag == 'he_dub' or (row.get('ai') or {}).get('audio') == 'ru'):
                codes.append(code)
    codes.sort(key=lambda c: AUDIO_FIRST.index(c) if c in AUDIO_FIRST else 9)
    return codes, bool(real)


def audio_bonus(codes):
    """English, then Hebrew, then Russian sound first; a file known to have only another language goes down."""
    for i, c in enumerate(AUDIO_FIRST):
        if c in codes:
            return 9 - i
    return 6 if 'multi' in codes else (-9 if codes else 0)


# V10 FORMS (twin: web/matcher.js codeName): a name that says nothing of the content: a phone's / Telegram's own
# ("video_2023-01-05.mp4", "IMG_2031") or a code ("s4e7k2m9x", hex). Its digits are no year and no episode
_CAMERA = re.compile(u'^(?:video|vid|img|mov|pxl|document|screenrecording|וידאו|סרטון|видео)[ _-]*[0-9][0-9 _:.@()-]*$', re.I)
_CODE_OK = re.compile(r'^[a-z]*s[0-9]{2}e[0-9]{2}|^[a-z]*s[0-9]e[0-9]{2}(?![0-9a-z]*[0-9][a-z]+[0-9])|[xh]26[45]|[0-9]{3}p', re.I)
# "uploaded: 05.03.2023" in a caption is not the year of the film
_DATES = re.compile(r'(^|[^0-9])(?:[0-9]{1,2}([./-])[0-9]{1,2}\2(?:19|20)[0-9]{2}|(?:19|20)[0-9]{2}([./-])[0-9]{1,2}\3[0-9]{1,2})(?![0-9])')


def code_name(name):
    s = re.sub(r'^[{}\[\]()]+|[{}\[\]()]+$', '', (name or '').strip())
    if _CAMERA.match(s):
        return True
    if re.match(r'^[0-9a-f-]{16,}$', s, re.I) and re.search('[0-9]', s) and re.search('[a-f]', s, re.I):
        return True
    return bool(re.match(r'^[a-z0-9]{7,}$', s, re.I) and len(re.findall('[0-9]+', s)) >= 3
                and not re.search('[a-z]{5}', s, re.I) and not _CODE_OK.search(s))


def parse(filename, caption='', chat_title=''):
    real_name, ext = split_name(filename or '')
    caption = caption or ''
    name = '' if code_name(real_name) and re.search(r'[^\W\d_]{2}', _clean(caption)) else real_name
    first_line = ''
    for line in caption.splitlines():
        line = _clean(line).strip(' -|:*_')
        if len(normalize(line)) >= 2:
            first_line = line
            break
    full = u' '.join([name, caption])

    s, e, e_end = find_se(name)
    if e is None:
        s, e, e_end = find_se(caption)
    season_only = None
    ep_only = None
    if e is None:
        ep_only = find_episode_only(name) or find_episode_only(caption)
        season_only = find_season_only(name) or find_season_only(caption)
        if ep_only is not None:
            e = ep_only
            s = season_only  # may be None -> resolved by matcher with chat title
    year = find_year(name) or find_year(_DATES.sub(r'\1 ', caption))
    # 4.2.7: S01E01E02E03 / E01-E05 ranges the main patterns cut short
    if e is not None:
        more = find_episode_end(name, s, e)
        if more is not None and (e_end is None or more > e_end):
            e_end = more
    s_first, s_last = find_season_range(name)
    if s_first is None:
        s_first, s_last = find_season_range(caption)
    if e is None and season_only is None and s_first is not None:
        season_only = s_first     # 4.2.7: "עונות 1-3" alone still says season 1 onward

    titles = []
    for src in (name, first_line):
        tp = title_part(src)
        if tp and normalize(tp) and normalize(tp) not in [normalize(x) for x in titles]:
            titles.append(tp)
    tech = u' '.join([name, caption])
    res = {
        'ext': ext,
        'name': real_name,
        'title': titles[0] if titles else '',
        'titles': titles,
        'year': year,
        'season': s,
        'episode': e,
        'episode_end': e_end,
        'season_hint': season_only,
        'season_pack': bool(e is None and (season_only is not None or _PACK.search(full))),
        'quality': find_quality(tech),
        'source': find_source(name) or find_source(caption),
        'codec': next((c for c, rx in _CODEC if rx.search(tech)), ''),
        'hdr': bool(_HDR.search(tech)),
        'langs': sorted(find_langs(tech)),
        # 3.3: the FILE NAME decides; a caption often carries a "Трейлер:" link or the word "promo" under a full
        # movie - the matcher uses 'trailer_caption' only together with a short duration / small size
        'is_trailer': bool(_TRAILER.search(name)),
        'trailer_caption': bool(_TRAILER.search(caption)),
        'is_archive': ext in ARCHIVE_EXT,
        'is_junk': is_junk_name(name, ext),     # 4.2.7
        'is_cam': False,                        # 4.2.7: filled below from 'source'
        'season_end': s_last if e is None else None,   # 4.2.7: S01-S03 multi-season pack
        'chat_season': find_season_only(chat_title) if chat_title else None,
    }
    res['is_cam'] = res['source'] == 'cam'
    # 4.3: the file name decides what kind of HDR it is; a caption is asked only when the name says nothing
    vf = find_video_flags(name)
    if not vf['hdr_type']:
        cap = find_video_flags(caption)
        if cap['hdr_type']:
            cap['audio_fmt'] = vf['audio_fmt'] or cap['audio_fmt']
            vf = cap
    res.update(vf)
    res['hdr'] = bool(res['hdr'] or vf['hdr_type'])
    return res
