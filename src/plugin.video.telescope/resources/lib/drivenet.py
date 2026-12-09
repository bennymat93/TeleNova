# -*- coding: utf-8 -*-
"""V10 DRIVES: asking the drives (drives.py has the links). Only official / openly documented ways, or the viewer's own
key or account. A captcha, waiting page, quota or password is reported, never worked round. A key goes only to the
drive's own host: redirects are followed by hand, inside the drive's hosts, and never into the home network.
"""
import base64
import collections
import re
import threading
import time
from urllib.parse import quote, unquote, urlencode, urljoin

from .drives import (NAMES, OTHER, VIDEO, cands_of, err_of, is_short, key_of, level, make, natural, num_of, on, parse, pick,
                     plain, redact, split)

MS = ('graph.microsoft.com', '1drv.com', 'sharepoint.com', 'onedrive.com', 'microsoftpersonalcontent.com')
HOSTS = {'gdrive': ('www.googleapis.com',), 'dropbox': ('dropbox.com', 'dropboxusercontent.com'), 'pcloud': ('pcloud.com',),
         'yandex': ('yandex.ru', 'yandex.net', 'yandex.com'), 'pixeldrain': ('pixeldrain.com',), 'onedrive': MS, 'sharepoint': MS}
G = 'https://www.googleapis.com/drive/v3/files'
G_FIELDS = 'id,name,mimeType,size,resourceKey,shortcutDetails'
Y = 'https://cloud-api.yandex.net/v1/disk/public/resources'
MAX_ITEMS, MAX_CALLS, MAX_DEPTH, HOPS = 1000, 30, 3, 5
LONG = 16384                                     # a drive's own address of a file (signed, with the file's name in it) can be long
SECRET = ('authorization', 'x-goog-api-key', 'x-goog-drive-resource-keys')


class DriveError(Exception):
    def __init__(self, code, link=None):
        Exception.__init__(self, 'drive_' + code)
        self.code, self.link = code, link


def public_ip(host):
    """every address of the name is a public one (a name that points into the home network is refused)"""
    import ipaddress
    import socket
    try:
        ips = set(x[4][0].split('%')[0] for x in socket.getaddrinfo(host, 443, 0, socket.SOCK_STREAM))
    except (OSError, UnicodeError):
        raise DriveError('network')
    return bool(ips) and all(ipaddress.ip_address(x).is_global for x in ips)


def basic(user, password):
    return 'Basic ' + base64.b64encode(('%s:%s' % (user, password)).encode('utf-8')).decode('ascii')


def address(k, link):
    return 'plugin://plugin.video.telescope/?mode=%s&id=%s' % ('drivefolder' if link['kind'] == 'folder' else 'drive', k)


class Drives(object):
    """have() -> {gkey, pdkey, hosts, dav_url, dav_user, dav_pass, ms: token, rd: realdebrid.RealDebrid or None}"""

    def __init__(self, have=None, cache=None, http=None, log=None, public=None):
        self.have = have or (lambda: {})
        self.cache, self.http, self.log, self.public = cache, http, log or (lambda m: None), public or public_ip
        self.mem, self.lock = collections.OrderedDict(), threading.Lock()
        self.tickets, self._dns = {}, {}

    # ---- a row's address names its link by number: no key of a link is in a list, a history or a log
    def keep(self, link, save=False):
        k = '%012x' % num_of(key_of(link))
        with self.lock:
            self.mem[k] = link
            self.mem.move_to_end(k)
            while len(self.mem) > 4000:
                self.mem.popitem(last=False)
        if save and self.cache is not None:
            self.cache.set('drv:' + k, link, 180 * 86400)
        return k

    def link(self, ref):
        """a row's number, a pasted address or a link -> link or None"""
        if isinstance(ref, dict):
            return ref if ref.get('inner') else self.parse(ref.get('url'))
        ref = (u'%s' % (ref or '')).strip()
        if re.match(r'^[0-9a-f]{12}$', ref):
            return self.mem.get(ref) or (self.cache.get('drv:' + ref) if self.cache is not None else None)
        return self.parse(ref)

    def parse(self, url):
        h = self.have()
        return parse(url, h.get('hosts') or (), h.get('dav_url') or '')

    def rows(self, text, entities=(), buttons=(), msg=None):
        h = self.have()
        out = cands_of(text, entities, buttons, msg, h.get('hosts') or (), h.get('dav_url') or '')
        for c in out:
            c['url'] = address(self.keep(c['drive']), c['drive'])
        return out

    def of_message(self, msg):
        """a Telethon message -> its drive rows (text, caption, hidden links, URL buttons; nothing is pressed)"""
        text = getattr(msg, 'message', None) or ''
        ents = [{'offset': e.offset, 'length': e.length, 'url': e.url} for e in getattr(msg, 'entities', None) or [] if getattr(e, 'url', None)]
        btns = [{'text': getattr(b, 'text', '') or '', 'url': b.url} for row in getattr(getattr(msg, 'reply_markup', None), 'rows', None) or []
                for b in getattr(row, 'buttons', None) or [] if getattr(b, 'url', None) and 'WebView' not in type(b).__name__]
        if not (ents or btns or '/' in text):
            return []
        chat = getattr(msg, 'chat', None)
        title = getattr(chat, 'title', None) or ' '.join(x for x in [getattr(chat, 'first_name', ''), getattr(chat, 'last_name', '')] if x)
        kind = '' if chat is None else 'bot' if getattr(chat, 'bot', False) else 'channel' if getattr(chat, 'broadcast', False) else \
            'group' if hasattr(chat, 'title') else 'user'
        date = getattr(msg, 'date', None)
        return self.rows(text, ents, btns, {'chat_id': getattr(msg, 'chat_id', None), 'msg_id': getattr(msg, 'id', None), 'chat_title': title,
                                            'chat_kind': kind, 'chat_username': getattr(chat, 'username', None), 'date': int(date.timestamp()) if date else 0})

    # ---- the wire
    def _allowed(self, drive, host):
        h = self.have()
        if drive == 'nextcloud':
            return host in [(x or '').strip().lower() for x in h.get('hosts') or ()]
        if drive == 'dav':
            return host == (split(h.get('dav_url') or '') or ('',))[0]
        return on(host, *HOSTS.get(drive, ()))

    def ask(self, drive, url, headers=None, method='GET', stream=False, timeout=15):
        """one request; r.at = the address that answered"""
        if self.http is None:
            import requests
            self.http = requests.Session()
            self.http.trust_env = False              # no password of a .netrc file joins a request
        first, headers = None, dict({'User-Agent': 'BN-Stream', 'Accept-Encoding': 'identity'}, **(headers or {}))
        for _ in range(HOPS + 1):
            host = (split(url, LONG) or ('',))[0]
            if not host or url[:8].lower() != 'https://' or not self._allowed(drive, host):
                raise DriveError('foreign')
            if time.time() - self._dns.get(host, 0) > 300:
                if not self.public(host):
                    raise DriveError('foreign')
                self._dns[host] = time.time()
            first = first or host
            if host != first:
                headers = dict((k, v) for k, v in headers.items() if k.lower() not in SECRET)
            try:
                r = self.http.request(method, url, headers=headers, stream=stream, timeout=timeout, allow_redirects=False)
            except Exception as exc:
                self.log('drive %s: %s' % (drive, type(exc).__name__))
                raise DriveError('network')
            if r.status_code not in (301, 302, 303, 307, 308) or not r.headers.get('Location'):
                r.at = url
                return r
            url = urljoin(url, r.headers['Location'])
            r.close()
        raise DriveError('network')

    def _json(self, drive, url, headers=None):
        r = self.ask(drive, url, headers)
        try:
            j = r.json() if r.status_code == 200 else None
        except ValueError:
            j = None
        if not isinstance(j, dict) or (drive == 'pcloud' and j.get('result')):
            raise DriveError(err_of(drive, r.status_code, r.text))
        return j

    # ---- one method per drive: info (what is it), _page (a folder), _media (the address of a file)
    def _ghead(self, link):
        key = self.have().get('gkey')
        if not key:
            raise DriveError('key', link)
        h = {'x-goog-api-key': key}
        if link.get('rkey'):
            h['X-Goog-Drive-Resource-Keys'] = '%s/%s' % (link['id'], link['rkey'])
        return h

    def _gget(self, link):
        return self._json('gdrive', '%s/%s?%s' % (G, link['id'], urlencode({'fields': G_FIELDS, 'supportsAllDrives': 'true'})), self._ghead(link))

    @staticmethod
    def _gitem(f, rkey=''):
        sc = f.get('shortcutDetails') or {}
        did, mime, rk = f.get('id') or '', f.get('mimeType') or '', f.get('resourceKey') or rkey
        if sc.get('targetId'):
            did, mime, rk = sc['targetId'], sc.get('targetMimeType') or '', sc.get('targetResourceKey') or ''
        folder = mime == 'application/vnd.google-apps.folder'
        u = 'https://drive.google.com/' + (('drive/folders/%s' if folder else 'file/d/%s/view') % did)
        return {'name': f.get('name') or did, 'size': int(f.get('size') or 0), 'mime': mime, 'folder': folder,
                'link': parse(u + (('?resourcekey=' + rk) if rk else ''))}

    def _y(self, link, what='', **q):
        q['public_key'] = 'https://disk.yandex.ru/' + re.match(r'^https://[^/]+/([id]/[A-Za-z0-9_-]+)', link['url']).group(1)
        if link.get('path'):
            q['path'] = link['path']
        return self._json('yandex', Y + what + '?' + urlencode(q))

    @staticmethod
    def _yitem(link, j, me):
        folder, ln = j.get('type') == 'dir', link
        if not me:
            ln = parse(re.match(r'^https://[^/]+/[id]/[A-Za-z0-9_-]+', link['url']).group(0) + quote(j.get('path') or ''))
        return {'name': j.get('name') or '', 'size': int(j.get('size') or 0), 'mime': j.get('mime_type') or '', 'folder': folder,
                'link': dict(ln, kind='folder' if folder else 'file', inner=True) if ln else None}

    def _pc(self, link, what, **q):
        q['code'] = link['id'].split('|')[0]
        return self._json('pcloud', 'https://%sapi.pcloud.com/%s?%s' % ('e' if link.get('region') == 'eu' else '', what, urlencode(q)))

    @staticmethod
    def _pcitem(link, m, me):
        folder = bool(m.get('isfolder'))
        ln = dict(link, kind='folder' if folder else 'file')
        if not me:
            ln.update(id='%s|%s%d' % (link['id'].split('|')[0], 'd' if folder else 'f', int(m.get('folderid' if folder else 'fileid') or 0)), inner=True)
        return {'name': m.get('name') or '', 'size': int(m.get('size') or 0), 'mime': m.get('contenttype') or '', 'folder': folder, 'link': ln}

    def _pd(self):
        k = self.have().get('pdkey')
        return {'Authorization': basic('', k)} if k else {}

    def _dav(self, link):
        """-> (address of the share / the account's folder, headers, path inside it)"""
        h = self.have()
        if link['drive'] == 'dav':
            return (h.get('dav_url') or '').rstrip('/'), {'Authorization': basic(h.get('dav_user') or '', h.get('dav_pass') or '')}, link['id']
        a, _, tok = link['url'].rpartition('/s/')
        return a + '/public.php/dav/files/' + tok, {'Authorization': basic('anonymous', '')}, link.get('path') or '/'

    def _propfind(self, link):
        """-> (the thing itself, what is inside it)"""
        import xml.etree.ElementTree as ET
        base, head, path = self._dav(link)
        r = self.ask(link['drive'], base + path, dict(head, Depth='1'), method='PROPFIND')
        body = r.content[:8 * 1024 * 1024]
        if r.status_code != 207 or b'<!DOCTYPE' in body or b'<!ENTITY' in body:
            raise DriveError(err_of(link['drive'], 0 if r.status_code == 207 else r.status_code))
        try:
            root = ET.fromstring(body)
        except ET.ParseError:
            raise DriveError('network')
        bp, rows, me = split(base)[1].rstrip('/'), [], None
        for n in root.findall('{DAV:}response'):
            href = re.sub(r'^https?://[^/]+', '', n.findtext('{DAV:}href') or '')
            segs, at = href.split('/'), unquote(bp).split('/')               # a server may spell the same folder in another way (@ as %40)
            if [unquote(x) for x in segs[:len(at)]] != at or '..' in unquote(href).split('/'):
                continue
            p, folder = '/' + '/'.join(segs[len(at):]), n.find('.//{DAV:}collection') is not None
            p += '/' if folder and not p.endswith('/') else ''
            name, size = plain(p.rstrip('/').split('/')[-1]), n.findtext('.//{DAV:}getcontentlength') or ''
            kind = 'folder' if folder else 'file'
            if link['drive'] == 'dav':
                ln = make('dav', kind, p, base + p, name=name, inner=True)
            else:
                ln = dict(link, kind=kind, path=p, name=name, inner=True, id=link['id'].split('|')[0] + '|' + p)
            it = {'name': name, 'size': int(size) if size.isdigit() else 0, 'mime': n.findtext('.//{DAV:}getcontenttype') or '', 'folder': folder, 'link': ln}
            if unquote(p).strip('/') == unquote(path).strip('/'):
                me = it
            else:
                rows.append(it)
        if not me:
            raise DriveError('gone')
        return me, rows

    def _ms(self, link, tail=''):
        tok = self.have().get('ms')
        tok = tok() if callable(tok) else tok
        if not tok:
            raise DriveError('signin', link)
        if link.get('item'):
            u = 'https://graph.microsoft.com/v1.0/drives/%s/items/%s' % tuple(quote(x, safe='!') for x in link['item'])
        else:
            u = 'https://graph.microsoft.com/v1.0/shares/u!%s/driveItem' % base64.urlsafe_b64encode(link['url'].encode('utf-8')).decode('ascii').rstrip('=')
        return self._json('onedrive', u + tail, {'Authorization': 'Bearer ' + tok, 'Prefer': 'redeemSharingLink'})

    @staticmethod
    def _msitem(j):
        ref = [(j.get('parentReference') or {}).get('driveId') or '', j.get('id') or '']
        ln = make('onedrive', 'folder' if 'folder' in j else 'file', '/'.join(ref), 'https://onedrive.live.com/?id=' + quote(ref[1]), item=ref, inner=True)
        return {'name': j.get('name') or '', 'size': int(j.get('size') or 0), 'mime': (j.get('file') or {}).get('mimeType') or '',
                'folder': 'folder' in j, 'link': ln, 'get': j.get('@microsoft.graph.downloadUrl') or ''}

    def info(self, link):
        """-> {name, size, mime, folder, link}; raises DriveError"""
        d = link['drive']
        if d == 'gdrive':
            it = self._gitem(self._gget(link), link.get('rkey') or '')
            if it['link'] and it['link']['id'] != link['id']:        # a shortcut: what it points at, one step
                f = self._gget(it['link'])
                if f.get('shortcutDetails'):
                    raise DriveError('gone')
                it = self._gitem(f, it['link'].get('rkey') or '')
            if not it['link']:
                raise DriveError('not_video')
            return it
        if d == 'yandex':
            return self._yitem(link, self._y(link, limit=1), True)
        if d == 'pcloud' and '|' not in link['id']:
            return self._pcitem(link, self._pc(link, 'showpublink').get('metadata') or {}, True)
        if d == 'pixeldrain' and link['kind'] == 'file':
            j = self._json(d, 'https://pixeldrain.com/api/file/%s/info' % link['id'], self._pd())
            return {'name': j.get('name') or link['id'], 'size': int(j.get('size') or 0), 'mime': j.get('mime_type') or '', 'folder': False, 'link': link}
        if d in ('nextcloud', 'dav'):
            return self._propfind(link)[0]
        if d in ('onedrive', 'sharepoint'):
            return self._msitem(self._ms(link))
        return {'name': link.get('name') or '', 'size': 0, 'mime': '', 'folder': link['kind'] == 'folder', 'link': link}

    def _page(self, link, page):
        """one request of a folder -> (items, next page or None)"""
        d = link['drive']
        if d == 'gdrive':
            q = {'q': "'%s' in parents and trashed=false" % link['id'], 'pageSize': 200, 'fields': 'nextPageToken,files(%s)' % G_FIELDS,
                 'supportsAllDrives': 'true', 'includeItemsFromAllDrives': 'true'}
            if page:
                q['pageToken'] = page
            j = self._json(d, G + '?' + urlencode(q), self._ghead(link))
            return [self._gitem(f) for f in j.get('files') or []], j.get('nextPageToken')
        if d == 'yandex':
            j = self._y(link, limit=200, offset=int(page or 0))
            if j.get('type') != 'dir':
                return [self._yitem(link, j, True)], None
            e, n = j.get('_embedded') or {}, int(page or 0) + 200
            return [self._yitem(link, x, False) for x in e.get('items') or []], (n if n < int(e.get('total') or 0) else None)
        if d == 'pcloud':
            want = link['id'].partition('|d')[2]
            todo = [self._pc(link, 'showpublink').get('metadata') or {}]
            while todo:                                              # the answer holds the whole tree
                m = todo.pop()
                if not want or str(m.get('folderid')) == want:
                    if not m.get('isfolder'):
                        return [self._pcitem(link, m, True)], None
                    return [self._pcitem(link, x, False) for x in m.get('contents') or []], None
                todo += [x for x in m.get('contents') or [] if x.get('isfolder')]
            raise DriveError('gone')
        if d == 'pixeldrain':
            j = self._json(d, 'https://pixeldrain.com/api/list/' + link['id'], self._pd())
            return [{'name': f.get('name') or '', 'size': int(f.get('size') or 0), 'mime': f.get('mime_type') or '', 'folder': False,
                     'link': parse('https://pixeldrain.com/u/%s' % f.get('id'))} for f in j.get('files') or []], None
        if d in ('nextcloud', 'dav'):
            me, rows = self._propfind(link)
            return (rows if me['folder'] else [me]), None
        if d in ('onedrive', 'sharepoint'):
            return [self._msitem(x) for x in self._ms(link, '?$expand=children').get('children') or []], None
        raise DriveError(level(link, 'kodi', self.have())['need'] or 'page', link)

    def list(self, link, deep=False):
        """the folders and videos of a folder, in reading order; deep = the videos of its sub-folders too (3 levels)"""
        if link['kind'] == 'file':
            it = self.info(link)
            if not it['folder']:
                return [dict(it, dir='')]
            link = it['link']
        out, seen, calls = [], set(), [0]

        def walk(ln, depth, where):
            if key_of(ln) in seen:
                return                                               # a shortcut that points back
            seen.add(key_of(ln))
            rows, page = [], None
            while calls[0] < MAX_CALLS and len(out) + len(rows) < MAX_ITEMS:
                calls[0] += 1
                got, page = self._page(ln, page)
                rows += [x for x in got if x['link'] and (x['folder'] or VIDEO.search(x['name']) or x['mime'].startswith('video/'))]
                if not page:
                    break
            for x in sorted(rows, key=lambda x: (not x['folder'], natural(x['name']))):
                if x['folder'] and deep:
                    if depth < MAX_DEPTH:
                        walk(x['link'], depth + 1, (where + '/' + x['name']).strip('/'))
                elif len(out) < MAX_ITEMS:
                    out.append(dict(x, dir=where))
        walk(link, 1, '')
        return out

    def _media(self, it):
        """a file -> (its address, the headers it needs)"""
        link = it['link']
        d = link['drive']
        if d == 'gdrive':
            return '%s/%s?alt=media&supportsAllDrives=true' % (G, link['id']), self._ghead(link)
        if d == 'dropbox':
            return link['url'] + ('&' if '?' in link['url'] else '?') + 'raw=1', {}
        if d == 'yandex':
            return self._y(link, '/download').get('href') or '', {}
        if d == 'pcloud':
            fid = link['id'].partition('|f')[2]
            j = self._pc(link, 'getpublinkdownload', **({'fileid': fid} if fid else {}))
            return 'https://%s%s' % ((j.get('hosts') or [''])[0], j.get('path') or ''), {}
        if d == 'pixeldrain':
            return 'https://pixeldrain.com/api/file/' + link['id'], self._pd()
        if d in ('nextcloud', 'dav'):
            base, head, path = self._dav(link)
            return base + path, head
        if d in ('onedrive', 'sharepoint'):
            return it.get('get') or self._msitem(self._ms(link))['get'], {}
        raise DriveError('page', link)

    def check(self, drive, url, head):
        """two bytes are asked for before the player gets the address -> (the address that answered, size, seekable)"""
        r = self.ask(drive, url, dict(head, Range='bytes=0-1'), stream=True)
        try:
            kind = (r.headers.get('Content-Type') or '').lower()
            if r.status_code not in (200, 206) or kind.startswith(('text/html', 'application/json')):
                raise DriveError(err_of(drive, r.status_code, next(r.iter_content(4000), b'').decode('utf-8', 'replace')))
            m = re.search(r'/(\d+)$', r.headers.get('Content-Range') or '')
            return r.at, int(m.group(1)) if m else 0 if r.status_code == 206 else int(r.headers.get('Content-Length') or 0), r.status_code == 206
        finally:
            r.close()

    def open(self, ref, want=None, plain_have=None):
        """-> {url, head, name, size, seek, drive} for the player, or {folder: True, id, name}; raises DriveError"""
        link = self.link(ref)
        if not link:
            raise DriveError('short' if not isinstance(ref, dict) and is_short(ref) else 'unknown')
        if isinstance(ref, str) and re.match(r'^[0-9a-f]{12}$', ref.strip()):
            self.keep(link, True)                                    # a row in use stays known
        h = plain_have or self.have()
        lv = level(link, 'kodi', h)
        if lv['mode'] == 'rd':
            try:
                return {'url': h['rd'].unrestrict(link['url']), 'head': {}, 'name': link.get('name') or '', 'size': 0, 'seek': True, 'drive': 'rd'}
            except Exception as exc:
                self.log('drive via Real-Debrid: %s' % redact(exc))
                raise DriveError('rd_refused', link)
        if lv['mode'] != 'direct':
            raise DriveError(lv['need'] or 'page', link)
        try:
            it = self.info(link)
        except DriveError as exc:                                    # Google does not take the key: what works without one
            bare = dict(h, gkey='')
            if exc.code != 'key' or plain_have or level(link, 'kodi', bare)['mode'] != 'rd':
                raise
            return self.open(link, want, bare)
        if it['folder']:
            ep = (want or {}).get('episode') is not None
            one = pick(self.list(it['link'], deep=ep), want, it['name'])
            if not one and ep:
                raise DriveError('noepisode', link)
            if not one:
                return {'folder': True, 'id': self.keep(it['link'], True), 'name': it['name']}
            it = one
        if OTHER.search(it['name']) and not it['mime'].startswith('video/'):
            raise DriveError('not_video', link)
        d = it['link']['drive']
        url, head = self._media(it)
        at, size, seek = self.check(d, url, head)
        return {'url': url if head else at, 'head': head, 'name': it['name'], 'size': size or it['size'], 'seek': seek, 'drive': d}

    def alive(self, link):
        """the background check of a listed row: the drive's own description, for Dropbox two bytes"""
        if link['drive'] == 'dropbox':
            return {'name': link.get('name') or '', 'size': self.check('dropbox', *self._media({'link': link}))[1], 'folder': False}
        return self.info(link)

    def watch(self, rows, done, gap=1.2, most=15, hold=None, stop=None):
        """the drive rows of a list are checked one by one, paced; done(row, info or None, error code). A drive that says
        "too much" is not asked again; that says nothing about one link."""
        quiet, n = set(), 0
        for c in rows:
            m = re.search(r'[?&]id=([0-9a-f]{12})$', c.get('url') or '')
            link = self.link(m.group(1)) if m else None
            if not link or link['drive'] in quiet or level(link, 'kodi', self.have())['mode'] != 'direct':
                continue
            if n:
                time.sleep(gap)
            while hold and hold() and not (stop and stop()):
                time.sleep(1)                                        # a film is being streamed
            if n >= most or (stop and stop()):
                return
            n += 1
            try:
                done(c, self.alive(link), '')
            except DriveError as exc:
                if exc.code in ('quota', 'captcha', 'key', 'network', 'signin'):
                    quiet.add(link['drive'])
                else:
                    done(c, None, exc.code)

    # ---- a file that needs a header (a key, a password) is read through the engine's own local address
    def ticket(self, got):
        import secrets
        t, now = secrets.token_hex(16), time.time()
        with self.lock:
            for k in [k for k, v in self.tickets.items() if now - v['at'] > 43200]:
                self.tickets.pop(k, None)
            self.tickets[t] = dict(got, at=now)
        return t

    def serve(self, handler, head):
        """GET /drive/<ticket>/<name> of the engine's local server (stream.py)"""
        m = re.match(r'^/drive/([0-9a-f]{32})(?:/|$)', handler.path)
        got = self.tickets.get(m.group(1)) if m else None
        if not got:
            return handler._json(403, {'error': 'forbidden'})
        got['at'] = time.time()
        h, rng = dict(got['head']), handler.headers.get('Range') or ''
        if re.match(r'^bytes=\d*-\d*$', rng):
            h['Range'] = rng
        try:
            r = self.ask(got['drive'], got['url'], h, stream=True, timeout=30)
        except DriveError as exc:
            return handler._json(502, {'error': str(exc)})
        try:
            if r.status_code not in (200, 206, 416) or (r.headers.get('Content-Type') or '').lower().startswith('text/html'):
                return handler._json(502, {'error': 'drive_' + err_of(got['drive'], r.status_code)})
            handler.send_response(r.status_code)
            for k in ('Content-Type', 'Content-Length', 'Content-Range'):
                if r.headers.get(k):
                    handler.send_header(k, r.headers[k])
            if r.status_code == 206:
                handler.send_header('Accept-Ranges', 'bytes')
            handler.send_header('Connection', 'close')
            handler.end_headers()
            if not head:
                for chunk in r.iter_content(262144):
                    handler.wfile.write(chunk)
        except Exception as exc:                                     # the player closed, or the drive did
            self.log('drive stream: %s' % type(exc).__name__)
        finally:
            handler.close_connection = True
            r.close()


class MsAuth(object):
    """OneDrive / SharePoint with the viewer's own account: Microsoft's documented device-code sign-in, read only.
    Hidden until an application id registered at Microsoft is set (setting ms_client)."""
    BASE = 'https://login.microsoftonline.com/common/oauth2/v2.0/'
    SCOPE = 'Files.Read.All offline_access'

    def __init__(self, client, load, save, http=None):
        self.client, self.save, self.http = client, save, http
        self.now, self.bad = ('', 0), 0
        self.refresh = (load() or {}).get('refresh') or ''

    def ready(self):
        """the token getter when somebody is signed in, else None (asks nothing)"""
        return self.token if self.client() and self.refresh else None

    def _post(self, what, **q):
        http = self.http
        if http is None:
            import requests
            http = requests
        try:
            j = http.post(self.BASE + what, data=dict(q, client_id=self.client()), timeout=20, allow_redirects=False).json()
        except Exception:
            raise DriveError('network')
        if not isinstance(j, dict):
            raise DriveError('network')
        return j

    def start(self):
        j = self._post('devicecode', scope=self.SCOPE) if self.client() else {}
        if not j.get('device_code'):
            raise DriveError('signin')
        return {'code': j['device_code'], 'user_code': j.get('user_code'), 'url': j.get('verification_uri'),
                'interval': max(5, int(j.get('interval') or 5)), 'expires': int(j.get('expires_in') or 900)}

    def _take(self, j):
        self.now = (j['access_token'], time.time() + int(j.get('expires_in') or 3600) - 120)
        if j.get('refresh_token'):
            self.refresh = j['refresh_token']
            self.save({'refresh': self.refresh})
        return self.now[0]

    def poll(self, code):
        j = self._post('token', grant_type='urn:ietf:params:oauth:grant-type:device_code', device_code=code)
        if j.get('access_token'):
            self._take(j)
            return {'ok': True}
        if j.get('error') in ('authorization_pending', 'slow_down'):
            return {'ok': False}
        raise DriveError('signin')

    def token(self):
        if self.now[1] > time.time():
            return self.now[0]
        if not self.refresh or time.time() - self.bad < 300:
            return ''
        j = self._post('token', grant_type='refresh_token', refresh_token=self.refresh, scope=self.SCOPE)
        if j.get('access_token'):
            return self._take(j)
        self.bad = time.time()
        return ''
