# -*- coding: utf-8 -*-
"""V10 DRIVES, the pure part: links of cloud drives (Google Drive, Dropbox, MEGA, Yandex Disk, pCloud ...) as rows.

Web twin: web/drives.js; src/qa/drives/vectors.json holds both to the same answers. drivenet.py asks the drives.
A link is data: the host is on the list below, the address is built again from its parts, no shortened link is followed.
"""
import re
from urllib.parse import parse_qsl, quote, unquote

NAMES = {'gdrive': 'Google Drive', 'onedrive': 'OneDrive', 'sharepoint': 'SharePoint', 'dropbox': 'Dropbox', 'mega': 'MEGA',
         'pcloud': 'pCloud', 'yandex': 'Yandex Disk', 'mailru': 'Mail.ru Cloud', 'mediafire': 'MediaFire',
         'pixeldrain': 'Pixeldrain', 'gofile': 'Gofile', 'terabox': 'TeraBox', 'fichier': '1fichier', 'icloud': 'iCloud Drive',
         'box': 'Box', 'nextcloud': 'Nextcloud', 'koofr': 'Koofr', 'jotta': 'Jottacloud', 'dav': 'WebDAV', 'rdhost': 'Host'}
RD_HOSTS = ('rapidgator.net', 'rg.to', 'turbobit.net', 'nitroflare.com', 'ddownload.com', 'katfile.com', 'hitfile.net',
            'send.cm', 'sendspace.com', '4shared.com', 'filefactory.com', 'mixdrop.co')
SHORT = ('bit.ly', 'tinyurl.com', 'linkvertise.com', 'ouo.io', 'ouo.press', 'cutt.ly', 'is.gd', 'shorturl.at', 't.ly', 'goo.gl',
         'rebrand.ly', 'adf.ly', 'shrinkme.io', 'exe.io', 'k00.fr', 'gplinks.co', 'droplink.co', 'lnk.to')
TERA = ('terabox.com', '1024terabox.com', 'terabox.app', 'teraboxapp.com', '1024tera.com')
VIDEO = re.compile(r'\.(mkv|mp4|avi|m4v|webm|ts|m2ts|mov|wmv|mpg|mpeg|flv|3gp|ogv)$', re.I)
OTHER = re.compile(r'\.(zip|rar|7z|tar|gz|pdf|apk|exe|srt|ass|vtt|sub|jpe?g|png|gif|webp|txt|docx?|xlsx?|nfo|epub|iso|torrent'
                   r'|mp3|flac|m4a|aac|ogg|wav|r\d\d|z\d\d|0\d\d)$', re.I)
FEED = re.compile(r'\.(m3u8?|xml|gz|json|rss|atom|opml|pls|xspf|mp3|aac|m4a|flac|ogg|opus|wav)$', re.I)     # a list or a sound kept on a drive: a source of its own type
INVIS = u'​-‏  ‪-‮⁠-⁩﻿'
_HOST = re.compile(r'^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$')
_LOCAL = re.compile(r'(?:^|\.)(?:local|internal|lan|home|corp|localhost|localdomain|arpa|intranet|private)$')
_PAGE = re.compile(r"^[A-Za-z0-9\-._~!$&'()*+,;=:@%/]*$")
_PAGEQ = re.compile(r"^[A-Za-z0-9\-._~!$&'()*+,;=:@%/?]*$")
_GID = r'[A-Za-z0-9_-]{10,100}'


def split(url, most=2048):
    """a safe address -> (host, path, {query}, fragment, raw query) or None; http is read as https"""
    s = (u'%s' % (url or '')).strip()
    if not s or len(s) > most or re.search(u'[\\x00-\\x20\\x7f-\\xa0\\\\<>"' + INVIS + ']', s):
        return None
    m = re.match(r'^https?://([^/?#]*)([^?#]*)(?:\?([^#]*))?(?:#(.*))?$', s, re.I | re.S)
    if not m:
        return None
    host = re.sub(r':443$', '', m.group(1).lower())
    if len(host) > 253 or not _HOST.match(host) or _LOCAL.search(host):
        return None                                   # also: user@host, ports, IP numbers in any spelling
    q = {}
    for k, v in parse_qsl(m.group(3) or '', keep_blank_values=True):
        q.setdefault(k, '' if re.search(r'[\x00-\x1f\x7f]', v) else v)
    return host, m.group(2) or '/', q, m.group(4) or '', m.group(3) or ''


def on(host, *names):
    return any(host == n or host.endswith('.' + n) for n in names)


def plain(seg):
    """a name inside a path, decoded once"""
    try:
        s = unquote(seg or '', errors='strict')
    except UnicodeDecodeError:
        return ''
    s = re.sub(u'[\\x00-\\x1f\\x7f/\\\\' + INVIS + ']', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()[:160]


def make(drive, kind, did, url, **kw):
    d = {'drive': drive, 'kind': kind, 'id': did, 'url': url}
    d.update((k, v) for k, v in kw.items() if v)
    return d


def parse(url, hosts=(), dav=''):
    """-> {drive, kind: file | folder | page, id, url[, key][, rkey][, path][, region][, name]} or None.
    hosts = Nextcloud / ownCloud servers the viewer added, dav = his own WebDAV address."""
    sp = split(url)
    if not sp:
        return None
    host, path, q, frag, rawq = sp
    w = re.sub(r'^www\.', '', host)
    base = split(dav) if dav else None
    if base and host == base[0]:
        root = base[1].rstrip('/')
        if path == root or path.startswith(root + '/'):
            p = path[len(root):] or '/'
            try:
                up = '..' in unquote(path, errors='strict').split('/')
            except UnicodeDecodeError:
                up = True
            if up or not _PAGE.match(path):
                return None
            return make('dav', 'folder' if p.endswith('/') else 'file', p, 'https://%s%s%s' % (host, root, p),
                        name=plain(p.rstrip('/').split('/')[-1]))
    if w in ('drive.google.com', 'docs.google.com', 'drive.usercontent.google.com'):
        rk = q.get('resourcekey') or ''
        rk = rk if re.match(r'^[A-Za-z0-9_-]{1,80}$', rk) else ''
        tail = ('?resourcekey=' + rk) if rk else ''
        qid = q.get('id') or ''
        qid = qid if re.match('^' + _GID + '$', qid) else ''
        m = re.match(r'^/(?:a/[A-Za-z0-9_.-]+/)?drive/(?:u/\d+/|mobile/)*folders/(' + _GID + ')(?:/|$)', path)
        did = m.group(1) if m else qid if path == '/folderview' else ''
        if did:
            return make('gdrive', 'folder', did, 'https://drive.google.com/drive/folders/' + did + tail, rkey=rk)
        m = re.match(r'^/(?:a/[A-Za-z0-9_.-]+/)?(?:file|video)/(?:u/\d+/)?d/(' + _GID + ')(?:/|$)', path)
        did = m.group(1) if m else qid if path in ('/open', '/uc', '/download') else ''
        return make('gdrive', 'file', did, 'https://drive.google.com/file/d/%s/view%s' % (did, tail), rkey=rk) if did else None
    if w in ('1drv.ms', 'onedrive.live.com') or on(w, 'sharepoint.com'):
        if not _PAGE.match(path) or not _PAGEQ.match(rawq) or (path == '/' and not rawq):
            return None
        u = 'https://' + w + path + (('?' + rawq) if rawq else '')
        return make('sharepoint' if on(w, 'sharepoint.com') else 'onedrive', 'folder' if re.match(r'^/:?f:?/', path) else 'page', u[8:], u)
    if w in ('dropbox.com', 'dl.dropboxusercontent.com', 'dl.dropbox.com'):
        m = re.match(r'^/(s|sh|scl/fi|scl/fo)/([A-Za-z0-9_-]{6,40})(?:/([^/]*))?(?:/([^/]*))?/?$', path)
        if not m or not _PAGE.match(path):
            return None
        kind = 'file' if m.group(1) in ('s', 'scl/fi') else 'folder'
        rk = q.get('rlkey') or ''
        rk = rk if re.match(r'^[A-Za-z0-9]{5,60}$', rk) else ''
        return make('dropbox', kind, m.group(2), 'https://www.dropbox.com' + path.rstrip('/') + (('?rlkey=' + rk) if rk else ''),
                    rkey=rk, name=plain(m.group(3)) if kind == 'file' else '')
    if w in ('mega.nz', 'mega.co.nz', 'mega.io'):
        m = re.match(r'^/(file|embed|folder)/([A-Za-z0-9_-]{8})/?$', path)
        old = re.match(r'^(F?)!([A-Za-z0-9_-]{8})!([A-Za-z0-9_-]{22,43})(?:[!?]([A-Za-z0-9_-]{8}))?$', frag)
        sub = None
        if m:
            f = re.match(r'^!?([A-Za-z0-9_-]{22,43})(?:/(file|folder)/([A-Za-z0-9_-]{8}))?$', frag)
            folder, did, key = m.group(1) == 'folder', m.group(2), f.group(1) if f else ''
            if f and f.group(2):
                sub = (f.group(2), f.group(3))
        elif old and path in ('/', '/embed'):
            folder, did, key = bool(old.group(1)), old.group(2), old.group(3)
            if old.group(4):
                sub = ('file', old.group(4))
        else:
            return None
        if key and len(key) != (22 if folder else 43):
            return None
        kind = 'folder' if folder and not (sub and sub[0] == 'file') else 'file'
        u = 'https://mega.nz/%s/%s%s' % ('folder' if folder else 'file', did, ('#' + key) if key else '')
        if folder and sub:
            u += '/%s/%s' % sub
            did += '/' + sub[1]
        return make('mega', kind, did, u, key=key)
    if re.match(r'^(?:u|e\d?|my)\.pcloud\.(?:link|com)$', w):
        m = re.search(r'(?:^|&)code=([A-Za-z0-9]+)(?:&|$)', frag)
        code = q.get('code') or (m.group(1) if m else '')
        if not re.match(r'^[A-Za-z0-9]{10,100}$', code) or not (path == '/publink/show' or 'page=publink' in frag):
            return None
        eu = w.startswith('e')
        return make('pcloud', 'file', code, 'https://%s.pcloud.link/publink/show?code=%s' % ('e' if eu else 'u', code), region='eu' if eu else 'us')
    if w == 'yadi.sk' or re.match(r'^disk(?:\.360)?\.yandex\.(?:[a-z]{2,3}|com\.[a-z]{2})$', w):
        m = re.match(r'^/([id])/([A-Za-z0-9_-]{6,60})(/.*)?$', path)
        if not m:
            return None
        try:
            sub = unquote((m.group(3) or '').rstrip('/'), errors='strict')
        except UnicodeDecodeError:
            return None
        if '..' in sub.split('/') or re.search(r'[\x00-\x1f\x7f]', sub):
            return None
        return make('yandex', 'file' if m.group(1) == 'i' else 'folder', m.group(2) + sub,
                    'https://disk.yandex.com/%s/%s%s' % (m.group(1), m.group(2), quote(sub, safe="/!'()*~")), path=sub)
    if w == 'cloud.mail.ru':
        m = re.match(r'^/public/([A-Za-z0-9]{3,8}/[A-Za-z0-9]{6,12})(/.*)?$', path)
        return make('mailru', 'page', m.group(1), 'https://cloud.mail.ru/public/' + m.group(1)) if m else None
    if w in ('mediafire.com', 'm.mediafire.com'):
        m = re.match(r'^/(file|file_premium|view|download|folder)/([a-z0-9]{8,20})(?:/([^/]*))?(?:/file)?/?$', path)
        if m:
            kind = 'folder' if m.group(1) == 'folder' else 'file'
            nm = '' if kind == 'folder' or m.group(3) in (None, 'file') else plain(m.group(3).replace('+', ' '))
            return make('mediafire', kind, m.group(2), 'https://www.mediafire.com/%s/%s' % (kind, m.group(2)), name=nm)
        if path == '/' and re.match(r'^[a-z0-9]{11,20}$', rawq):
            return make('mediafire', 'file', rawq, 'https://www.mediafire.com/file/' + rawq)
        return None
    if w == 'pixeldrain.com':
        m = re.match(r'^/(u|l|api/file)/([A-Za-z0-9_-]{6,20})(?:/download)?/?$', path)
        if not m:
            return None
        lst = m.group(1) == 'l'
        return make('pixeldrain', 'folder' if lst else 'file', m.group(2), 'https://pixeldrain.com/%s/%s' % ('l' if lst else 'u', m.group(2)))
    if w == 'gofile.io':
        m = re.match(r'^/d/([A-Za-z0-9-]{5,40})/?$', path)
        return make('gofile', 'page', m.group(1), 'https://gofile.io/d/' + m.group(1)) if m else None
    if on(w, *TERA):
        m = re.match(r'^/s/1?([A-Za-z0-9_-]{8,60})/?$', path)
        did = m.group(1) if m else (q.get('surl') or '') if re.match(r'^/(?:wap/share|sharing/)', path) else ''
        if not re.match(r'^[A-Za-z0-9_-]{8,60}$', did):
            return None
        return make('terabox', 'page', did, 'https://www.terabox.com/sharing/link?surl=' + did)
    if w == '1fichier.com':
        m = re.match(r'^/dir/([A-Za-z0-9]{6,20})/?$', path)
        if m:
            return make('fichier', 'folder', m.group(1), 'https://1fichier.com/dir/' + m.group(1))
        m = re.match(r'^([a-z0-9]{8,30})(?:&|$)', rawq)
        return make('fichier', 'file', m.group(1), 'https://1fichier.com/?' + m.group(1)) if m and path == '/' else None
    if w == 'icloud.com':
        m = re.match(r'^/iclouddrive/([A-Za-z0-9_-]{10,60})/?$', path)
        return make('icloud', 'file', m.group(1), 'https://www.icloud.com/iclouddrive/' + m.group(1), name=plain(frag)) if m else None
    if on(w, 'box.com'):
        m = re.match(r'^/(s|v)/([A-Za-z0-9_-]{6,60})(?:/.*)?$', path)
        return make('box', 'page', m.group(2), 'https://%s/%s/%s' % (host, m.group(1), m.group(2))) if m else None
    if w == 'app.koofr.net':
        m = re.match(r'^/links/([0-9a-f-]{36})$', path)
        return make('koofr', 'page', m.group(1), 'https://app.koofr.net/links/' + m.group(1)) if m else None
    if w == 'jottacloud.com':
        m = re.match(r'^/(s|share)/([A-Za-z0-9]{8,80})/?$', path)
        return make('jotta', 'page', m.group(2), 'https://www.jottacloud.com/%s/%s' % m.groups()) if m else None
    if w in RD_HOSTS and _PAGE.match(path) and len(path) > 5:
        nm = plain(re.sub(r'\.html?$', '', path.rstrip('/')).split('/')[-1])
        return make('rdhost', 'file', w + path, 'https://' + w + path, name=nm if VIDEO.search(nm) else '')
    if host in [(h or '').strip().lower() for h in hosts or ()]:
        m = re.match(r'^((?:/[A-Za-z0-9_-]+)?)(?:/index\.php)?/s/([A-Za-z0-9]{6,40})(?:/download)?/?$', path)
        if m:
            return make('nextcloud', 'file', '%s%s/%s' % (host, m.group(1), m.group(2)), 'https://%s%s/s/%s' % (host, m.group(1), m.group(2)), path='/')
    return None


def is_short(url):
    sp = split(url)
    return bool(sp and on(re.sub(r'^www\.', '', sp[0]), *SHORT))


def key_of(link):
    return 'drv:%s:%s' % (link['drive'], link['id'])


def num_of(text):
    """a stable number below 2^48: the row's message number, so that every "same message?" test keeps the links of one
    message apart and finds the same file again"""
    a = b = 7
    for ch in (u'%s' % text).encode('utf-8'):
        a = (a * 31 + ch) % 16777213
        b = (b * 131 + ch) % 16777199
    return a * 16777216 + b


def rd_ok(link):
    """may the viewer's own Real-Debrid be asked for this link? (the shapes of its public list)"""
    if not link or link['kind'] != 'file':
        return False
    if link['drive'] == 'dropbox':
        return '/scl/fi/' in link['url']
    if link['drive'] == 'mega':
        return '/file/' in link['url'] and '/folder/' not in link['url'] and bool(link.get('key'))
    return link['drive'] in ('gdrive', 'mediafire', 'fichier', 'icloud', 'rdhost')


def level(link, platform='kodi', have=None):
    """how this link plays here -> {mode: direct | embed | rd | key | browser, need: '' | key | signin | rd | page}"""
    have, d, web = have or {}, link['drive'], platform != 'kodi'
    direct = {'dropbox': link['kind'] == 'file', 'yandex': True, 'pcloud': not web, 'pixeldrain': True, 'dav': True, 'nextcloud': not web,
              'gdrive': bool(have.get('gkey') or have.get('gtoken')), 'onedrive': bool(have.get('ms')), 'sharepoint': bool(have.get('ms'))}
    if direct.get(d):
        return {'mode': 'direct', 'need': ''}
    if have.get('rd') and rd_ok(link):
        return {'mode': 'rd', 'need': ''}
    if web and link['kind'] == 'file' and (d == 'gdrive' or (d == 'mega' and rd_ok(link))):
        return {'mode': 'embed', 'need': ''}
    if d == 'gdrive':
        return {'mode': 'key', 'need': 'key'}
    if d in ('dropbox', 'onedrive', 'sharepoint', 'box'):
        return {'mode': 'browser', 'need': 'signin'}
    return {'mode': 'browser', 'need': 'rd' if rd_ok(link) else 'page'}


def err_of(drive, status, body=''):
    """a drive's refusal -> gone noaccess private password quota hotlink captcha signin key not_video network"""
    t = (u'%s' % (body or ''))[:4000].lower()
    status = int(status or 0)
    if drive == 'pcloud':
        m = re.search(r'"result"\s*:\s*(\d+)', t)
        n = int(m.group(1)) if m else 0
        if n in (7005, 7006):
            return 'quota'
        if 'password' in t:
            return 'password'
        if 7001 <= n <= 7011:
            return 'gone'
    if drive == 'gdrive':
        if re.search(r'api_key_|keyinvalid|accessnotconfigured|service_disabled|api key not valid|api key expired|has not been used in project|requests .{1,200} are blocked', t):
            return 'key'
        if re.search(r'quota|ratelimit|dailylimit', t):
            return 'quota'
        if status == 404:
            return 'noaccess'
    if 'hotlink' in t:
        return 'hotlink'
    if 'captcha' in t:
        return 'captcha'
    if drive in ('nextcloud', 'dav') and status == 401:
        return 'password'
    if status != 200 and re.search(r'quota|limit ?exceeded|too many|traffic|bandwidth', t):
        return 'quota'
    return {200: 'not_video', 401: 'signin', 403: 'private', 404: 'gone', 410: 'gone', 429: 'quota', 509: 'quota'}.get(status, 'network')


def redact(text):
    """for log lines: keys that are part of a link are cut out"""
    s = re.sub(r'(?i)\b(rlkey|resourcekey|code|public_key|key|token|access_token|surl|e|st)=[^&\s#\'"]+', r'\1=***', u'%s' % text)
    return re.sub(r'#[A-Za-z0-9_!-]{16,}\S*', '#***', s)


# ------------------------------------------------------------------ links inside a Telegram message
_URL = re.compile(u'https?://[^\\s<>"' + INVIS + u']+|(?<![\\w@/.-])(?:[a-z0-9-]+\\.)+[a-z]{2,}/[^\\s<>"' + INVIS + u']+', re.I)
_GENERIC = re.compile(u'(?<!\\w)(?:[0-9]{1,5}\\s*(?:gb|gib|mb|mib|гб|мб|גיגה|מגה)|download|watch|links?|here|click|open|files?|play|stream|online|drive|google|mega|dropbox|yandex|disk|pcloud|mediafire'
                      u'|onedrive|pixeldrain|gofile|terabox|box|server|mirror|quality|full|hd|uhd|fhd|sd|part|gb|mb|web|dl|webrip|bluray|x264|x265|hevc'
                      u'|season|episode|ep|s[0-9]+e?[0-9]*|e[0-9]+|[0-9]+p?|4k|הורדה|להורדה|לצפייה|צפייה|קישור|לינק|כאן|לחצו|לחץ|עונה|פרק|איכות'
                      u'|скачать|смотреть|ссылка|сезон|серия|гб|мб)(?!\\w)', re.I)
_EPISODE = re.compile(u'(?<!\\w)(?:s[0-9]{1,2}\\s*e[0-9]{1,3}|e(?:p(?:isode)?)?\\s*[0-9]{1,3}|[0-9]{1,2}x[0-9]{2,3}|פרק\\s*[0-9]+|серия\\s*[0-9]+|[0-9]+\\s*серия)(?!\\w)', re.I)
_SIZE = re.compile(u'([0-9]{1,5}(?:[.,][0-9]{1,6})?)\\s*(gb|gib|mb|mib|гб|мб|גיגה|מגה|ג["״\']?ב|מ["״\']?ב)(?!\\w)', re.I)


def tidy(s):
    s = re.sub(u'[' + INVIS + ']', '', _URL.sub(' ', s or ''))
    s = re.sub(u"[^\\w\\s.,'&!?()\\[\\]:+-]", ' ', s)
    return re.sub(r'\s+', ' ', s).strip(' .,:-+()[]')[:160]


def wordy(s):
    """does the text name something (more than "Download 1080p" / "Episode 3")?"""
    return bool(re.search(r'[^\W\d_]{2}', _GENERIC.sub(' ', s or '')))


def cut(u):
    u = re.sub(u'[' + INVIS + ']', '', u or '')
    n, end = dict((c, u.count(c)) for c in '()[]{}'), len(u)
    while end:
        c = u[end - 1]
        if not (c in u'.,;:!?\'"»”’*|' or (c in ')]}' and n[{')': '(', ']': '[', '}': '{'}[c]] < n[c])):
            break
        if c in n:
            n[c] -= 1
        end -= 1
    return u[:end]


def links_in(text, entities=(), buttons=(), hosts=(), dav=''):
    """a message -> [{link, part}] in reading order, at most 20, each drive file once. entities = [{offset, length, url}]
    (Telegram counts UTF-16 units), buttons = [{text, url}]. part = the words that belong to the link."""
    text = u'%s' % (text or '')
    raw16, found, out, seen = text.encode('utf-16-le', 'surrogatepass'), [], [], set()

    def at(n):
        return len(raw16[:max(0, n) * 2].decode('utf-16-le', 'ignore'))
    for e in entities or ():
        if e.get('url'):
            o = int(e.get('offset') or 0)
            found.append((at(o), e['url'], tidy(text[at(o):at(o + int(e.get('length') or 0))])))
    found += [(m.start(), m.group(0), '') for m in _URL.finditer(text)]
    found.sort(key=lambda x: x[0])

    def line(pos):
        a, b = text.rfind('\n', 0, pos) + 1, text.find('\n', pos)
        return a, b if b >= 0 else len(text)

    def new(u):                                      # (most links of a message are no drive: their words are never read)
        u = cut(u) if len(out) < 20 else ''
        link = parse(u if re.match(r'(?i)^[a-z][a-z0-9+.-]*:', u) else 'https://' + u, hosts, dav) if u else None
        if not link or key_of(link) in seen:
            return None
        seen.add(key_of(link))
        return link
    for pos, u, label in found:
        link = new(u)
        if not link:
            continue
        a, b = line(pos)
        part = label
        if not label or not (wordy(label) or sum(1 for f in found if a <= f[0] <= b) > 1):
            part = tidy(text[a:b])
            if not part:                             # the link stands alone: the line above it names it
                part = next((x for x in (tidy(y) for y in reversed(text[:a].split('\n')) if y) if x), '')
        out.append({'link': link, 'part': part})
    for b in buttons or ():
        link = new(b.get('url'))
        if link:
            out.append({'link': link, 'part': tidy(b.get('text'))})
    return out


def size_in(text):
    m = _SIZE.search(text or '')
    if not m:
        return 0
    v = m.group(1)
    if re.match(r'^[0-9]{1,2}[.,][0-9]{3}$', v) and m.group(2).lower()[0] in u'mмמ':
        v = re.sub('[.,]', '', v)                    # "1,400 MB"
    return int(float(v.replace(',', '.')) * (1073741824 if m.group(2).lower()[0] in u'gгג' else 1048576))


def cands_of(text, entities=(), buttons=(), msg=None, hosts=(), dav=''):
    """a message -> its drive links as search rows (the fields of tgclient._to_cand)"""
    got = links_in(text, entities, buttons, hosts, dav)
    msg, out, text = msg or {}, [], u'%s' % (text or '')
    if not got:
        return out
    lines = [x for x in text.split('\n') if tidy(x)]
    head, many = next((tidy(x) for x in lines if wordy(tidy(x))), ''), len(got) > 1
    if many:                     # "480p 720p 1080p Film": each link keeps its own label only
        tags = set(g['part'] for g in got if len(g['part']) > 2 and not wordy(g['part']) and re.search(r'[^\W\d_]', g['part']))
        head = ' '.join(x for x in head.split(' ') if x not in tags) or head
    labels = set(g['part'] for g in got if g['part'] and not wordy(g['part']))       # a line that is only another link's label
    about = '\n'.join(x for x in lines if not _URL.search(x) and not _EPISODE.search(x) and
                      not all(w in labels for w in tidy(x).split(' '))) if many else text
    for g in got:
        link, part = g['link'], g['part']
        name = link.get('name') or (part if wordy(part) or not head else head if part in head else head + ' ' + part)
        name = (name or NAMES[link['drive']])[:160]
        if OTHER.search(name) and not VIDEO.search(name):
            continue
        size = 0 if link['kind'] == 'folder' else size_in(part) or (0 if many else size_in(text))
        out.append({
            'backend': 'drive', 'drive': link, 'chat_kind': msg.get('chat_kind') or '', 'chat_id': 0, 'msg_id': num_of(key_of(link)),
            'from_chat': msg.get('chat_id'), 'from_msg': msg.get('msg_id'), 'file': name, 'size': size,
            'mime': '', 'duration': 0, 'width': 0, 'height': 0, 'caption': (part + '\n' + about if many else about)[:1500],
            'chat_title': msg.get('chat_title') or '', 'chat_username': msg.get('chat_username'), 'date': msg.get('date') or 0,
            'doc_id': key_of(link), 'is_video_attr': True, 'src': NAMES[link['drive']]})
    return out


def fit(c, target):
    """a folder names no episode: for an episode request it stands for that episode (the file is picked when the folder
    is opened, and only an exact match plays)"""
    p, d, t = c.get('parsed'), c.get('drive'), target or {}
    if not p or not d or d.get('kind') != 'folder' or t.get('kind') != 'episode' or p.get('episode') is not None:
        return
    s = p.get('season') if p.get('season') is not None else p.get('season_hint')
    c['parsed'] = dict(p, episode=int(t['episode']), season=int(t['season']) if s is None else s, season_pack=False)


def natural(name):
    return [(0, int(x), '') if re.match(r'^[0-9]+$', x) else (1, 0, x) for x in re.split(r'([0-9]+)', (name or '').lower()) if x]


def se_of(name):
    """what a file name states -> (season or None, episode or None)"""
    n = re.sub(r'[._]', ' ', name or '')
    m = re.search(r'(?<!\w)s([0-9]{1,2})\s*-?\s*ep?\s*([0-9]{1,3})(?![0-9])', n, re.I) or re.search(r'(?<!\w)([0-9]{1,2})x([0-9]{2,3})(?!\w)', n, re.I)
    if m:
        return int(m.group(1)), int(m.group(2))
    m = re.search(u'(?<!\\w)(?:episode|ep|e|פרק|серия)\\s*#?([0-9]{1,3})(?!\\w)', n, re.I) or re.match(r'^\s*([0-9]{1,3})(?:\s+-\s.*|\s+[a-z0-9]{2,4})?$', n, re.I)
    s = re.search(u'(?<!\\w)(?:season|s|עונה|сезон)\\s*([0-9]{1,2})(?!\\w)', n, re.I)
    return (int(s.group(1)) if s else None), (int(m.group(1)) if m else None)


def pick(items, want, top=''):
    """the file of a folder for a request: the exact episode, or the only video. None = the list is shown.
    A file that names no season has the season of the nearest folder above it; top = the name of the opened folder"""
    vids = [x for x in items if not x.get('folder')]
    if want and want.get('episode') is not None:
        best, num = None, 1 if want.get('season') in (None, '') else int(want['season'])      # 0 = specials
        for x in vids:
            s, e = se_of(x['name'])
            if s is None:
                s = next((v for v in (se_of(n)[0] for n in reversed([top or ''] + (x.get('dir') or '').split('/'))) if v is not None), None)
            if e != int(want['episode']) or (s is not None and s != num):
                continue
            rank = (s is not None, x.get('size') or 0)
            if best is None or rank > best[0]:
                best = (rank, x)
        return best[1] if best else None
    return vids[0] if len(vids) == 1 and len(items) == 1 else None


TEXT = {
    'gone': ('הקובץ הוסר או שהקישור פג', 'The file was removed or the link expired', 'Файл удалён или срок ссылки истёк'),
    'noaccess': ('הקובץ הוסר, או שהוא פרטי ובעליו לא נתן גישה', 'The file was removed, or it is private', 'Файл удалён или закрыт владельцем'),
    'private': ('הקובץ פרטי, צריך הרשאה מבעליו', 'The file is private; its owner must give access', 'Файл закрыт, нужен доступ от владельца'),
    'password': ('הקישור מוגן בסיסמה', 'The link has a password', 'Ссылка защищена паролем'),
    'quota': ('מכסת ההורדות של הקובץ נגמרה; נסו מאוחר יותר', "The drive's download limit was reached; try later", 'Лимит скачивания исчерпан, попробуйте позже'),
    'captcha': ('הכונן מבקש אימות בדף שלו', 'The drive asks for a check on its own page', 'Диск просит проверку на своей странице'),
    'hotlink': ('הכונן דורש מנוי לניגון מחוץ לאתר שלו', 'The drive needs a paid plan to play outside its site', 'Для просмотра вне сайта нужен платный тариф'),
    'key': ('צריך מפתח Google משלכם (חינם) עם Drive API', 'Needs your own free Google key with Drive API on', 'Нужен свой бесплатный ключ Google с Drive API'),
    'signin': ('הכונן דורש כניסה לחשבון; עדיין לא נתמך כאן', 'The drive needs a sign-in, not supported here yet', 'Диск требует входа, здесь пока не поддерживается'),
    'rd': ('הקובץ מתנגן כאן רק עם חשבון Real-Debrid שלכם', 'Plays here only with your own Real-Debrid account', 'Здесь играет только с вашим Real-Debrid'),
    'rd_refused': ('Real-Debrid לא קיבל את הקישור', 'Real-Debrid did not accept the link', 'Real-Debrid не принял ссылку'),
    'page': ('הכונן הזה נפתח רק בדף שלו בדפדפן', 'This drive opens only on its own page in a browser', 'Этот диск открывается только на своей странице'),
    'short': ('קישור מקוצר לא נפתח מטעמי בטיחות', 'A shortened link is not opened, for safety', 'Сокращённая ссылка не открывается из соображений безопасности'),
    'unknown': ('הקישור הזה לא מוכר', 'This link is not known', 'Эта ссылка не распознана'),
    'not_video': ('זה לא קובץ וידאו', 'This is not a video file', 'Это не видеофайл'),
    'noepisode': ('הפרק הזה לא נמצא בתיקייה', 'This episode is not in the folder', 'Этой серии нет в папке'),
    'foreign': ('הקישור מוביל לכתובת שאינה של הכונן ולכן לא נפתח', "The link leads away from the drive's own site and was not opened", 'Ссылка ведёт не на сайт диска и не открыта'),
    'network': ('אין תשובה מהכונן', 'The drive does not answer', 'Диск не отвечает'),
    'paste': ('פתיחת קישור מכונן ענן', 'Open a cloud drive link', 'Открыть ссылку облачного диска'),
    'empty': ('אין סרטונים בתיקייה', 'No videos in this folder', 'В папке нет видео'),
}


def text(code, lang='he'):
    row = TEXT.get(re.sub(r'^.*drive_', '', u'%s' % code)) or TEXT['network']
    return row[{'he': 0, 'en': 1, 'ru': 2}.get(lang, 1)]
