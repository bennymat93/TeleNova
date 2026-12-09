# -*- coding: utf-8 -*-
"""Writes vectors.json from the Kodi twin (drives.py). The answers are read by a person before they are committed;
t_drives.py and web/t_drives.js hold both twins to them."""
import io
import json
import os
import sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', '..', 'plugin.video.telescope', 'resources', 'lib'))
import drives as D  # noqa: E402

G, K, F = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345', 'k' * 43, 'f' * 22
HOSTS, DAV = ['cloud.example.org'], 'https://dav.example.net/remote.php/dav/files/me'
URLS = '''https://drive.google.com/file/d/{G}/view?usp=sharing
http://drive.google.com/file/d/{G}/edit
https://drive.google.com/file/u/1/d/{G}/view
https://drive.google.com/a/example.com/file/d/{G}/view
https://drive.google.com/open?id={G}
https://drive.google.com/uc?export=download&id={G}&resourcekey=0-abcDEF_12
https://drive.usercontent.google.com/download?id={G}&export=download
https://docs.google.com/file/d/{G}/preview?resourcekey=0-x
https://drive.google.com/drive/folders/{G}?resourcekey=0-abc
https://drive.google.com/drive/u/0/folders/{G}
https://drive.google.com/drive/mobile/folders/{G}
https://drive.google.com/folderview?id={G}
https://drive.google.com/file/d/short/view
https://drive.google.com/open?id={G}%27%20or%201
https://drive.google.com/
https://1drv.ms/v/s!AbCdEf123
https://1drv.ms/f/s!AbCdEf123
https://onedrive.live.com/?id=ABC&resid=1
https://onedrive.live.com/
https://contoso.sharepoint.com/:v:/s/team/AbC?e=x1
https://contoso.sharepoint.com/:f:/s/team/AbC
https://www.dropbox.com/s/abcdef123456/My%20Film%20(2020).mkv?dl=0
https://www.dropbox.com/scl/fi/abcdef1234567890/Show.S01E02.mp4?rlkey=abcde12345&dl=0
https://dropbox.com/scl/fo/abcdef1234567890/h?rlkey=abcde12345
https://www.dropbox.com/sh/abcdef123456/XyZ
https://dl.dropboxusercontent.com/s/abcdef123456/a.mp4
https://www.dropbox.com/home/x
https://mega.nz/file/AbCdEfGh#{K}
https://mega.nz/embed/AbCdEfGh#{K}
https://mega.nz/file/AbCdEfGh
https://mega.nz/file/AbCdEfGh#short
https://mega.nz/folder/AbCdEfGh#{F}
https://mega.nz/folder/AbCdEfGh#{F}/file/ZyXwVuTs
https://mega.nz/folder/AbCdEfGh#{F}/folder/ZyXwVuTs
https://mega.nz/#!AbCdEfGh!{K}
https://mega.co.nz/#F!AbCdEfGh!{F}
https://mega.nz/#F!AbCdEfGh!{F}!ZyXwVuTs
https://mega.nz/pro
https://u.pcloud.link/publink/show?code=XZabcdefghij123
https://e.pcloud.link/publink/show?code=XZabcdefghij123
https://e1.pcloud.link/publink/show?code=XZabcdefghij123
https://my.pcloud.com/#page=publink&code=XZabcdefghij123
https://u.pcloud.link/publink/show?code=x
https://disk.yandex.ru/i/AbCdEf_12345
https://disk.yandex.com.tr/d/AbCdEf_12345
https://disk.yandex.ru/d/AbCdEf_12345/%D0%A1%D0%B5%D0%B7%D0%BE%D0%BD%201/a%20b.mkv
https://yadi.sk/d/AbCdEf12345
https://disk.yandex.ru/d/AbCdEf_12345/../x
https://disk.yandex.ru/d/AbCdEf_12345/%2e%2e/x
https://disk.yandex.ru/client/disk
https://cloud.mail.ru/public/AbCd/EfGhIjKl1
https://www.mediafire.com/file/abcdefgh12345/My+Film.mkv/file
https://www.mediafire.com/folder/abcdefgh12345/Name
https://www.mediafire.com/?abcdefgh12345
https://pixeldrain.com/u/AbCdEf12
https://pixeldrain.com/l/AbCdEf12
https://pixeldrain.com/api/file/AbCdEf12?download
https://gofile.io/d/AbCdEf
https://www.terabox.com/s/1AbCdEfGhIjK
https://1024terabox.com/s/1AbCdEfGhIjK
https://www.terabox.app/sharing/link?surl=AbCdEfGhIjK
https://terabytez.org/abcdef123456
https://1fichier.com/?abcdefgh1234567890&af=1
https://1fichier.com/dir/AbCdEfGh
https://www.icloud.com/iclouddrive/0AbCdEfGhIjKlMn#My_Film.mp4
https://app.box.com/s/abcdefgh12345678
https://team.box.com/v/shared-name
https://app.koofr.net/links/01234567-89ab-cdef-0123-456789abcdef
https://www.jottacloud.com/s/123abcdef456
https://rapidgator.net/file/abcdef/Film.2020.mkv.html
https://turbobit.net/abcdef12345.html
https://cloud.example.org/s/AbCdEf123456
https://cloud.example.org/index.php/s/AbCdEf123456/download
https://cloud.example.org/nextcloud/s/AbCdEf123456
https://other.example.org/s/AbCdEf123456
https://dav.example.net/remote.php/dav/files/me/Films/
https://dav.example.net/remote.php/dav/files/me/Films/a%20b.mkv
https://dav.example.net/remote.php/dav/files/me/%2e%2e/you/
https://dav.example.net/remote.php/dav/files/meother/x.mkv
https://drive.google.com.evil.com/file/d/{G}/view
https://evildropbox.com/s/abcdef123456/a.mp4
https://dropbox.com@evil.com/s/abcdef123456/a.mp4
https://user:pw@www.dropbox.com/s/abcdef123456/a.mp4
https://www.dropbox.com:8443/s/abcdef123456/a.mp4
https://www.dropbox.com:443/s/abcdef123456/a.mp4
https://127.0.0.1/s/abcdef123456/a.mp4
https://2130706433/s/abcdef
https://[::1]/s/abcdef
https://0x7f.1/s/abcdef
https://box.local/s/abcdef
https://localhost/s/abcdef
javascript:alert(1)
ftp://www.dropbox.com/s/abcdef123456/a.mp4
https://www.dropbox.com/s/abc def123456/a.mp4
https://www.dropbox.com/s/abcdef123456/%00a.mp4
https://www.dropbox.com/s/abcdef123456/%ff.mp4
https://www.dropbox.com\\@evil.com/s/abcdef123456/a.mp4
https://drive.google.com/uc?id={G}%0A
https://drive.google.com/file/d/{G}/view?resourcekey=0-a%0A
https://dav.example.net/remote.php/dav/files/me/%ff/a.mkv
https://bit.ly/abc123
https://t.me/channel/5
https://example.com/film.mp4'''.replace('{G}', G).replace('{K}', K).replace('{F}', F).split('\n')
Y1, Y2, Y3 = ('https://disk.yandex.ru/i/AbCdEf_1234%d' % i for i in (1, 2, 3))
PD = 'https://pixeldrain.com/u/AbCdEf1%d'
TEXTS = [
    {'text': u'The Matrix 1999 1080p BluRay\n' + Y1},
    {'text': u'Show Name S02\nEpisode 1: ' + Y1 + u'\nEpisode 2: ' + Y2 + u'\nEpisode 3: ' + Y3},
    {'text': u'המטריקס (1999) 720p תרגום מובנה 1.4GB\nלהורדה: ' + Y1 + u'.'},
    {'text': u'שם הסדרה עונה 1\nפרק 1 - ' + PD % 1 + u'\nפרק 2 - ' + PD % 2},
    {'text': u'Матрица 1999 2,5 гб\n' + Y1 + u' скачать'},
    {'text': u'\U0001F3AC Film Title 2020 \U0001F525\nDownload', 'entities': [{'offset': 22, 'length': 8, 'url': PD % 3}]},
    {'text': u'\U0001F3AC\U0001F3AC 480p 720p 1080p Film Title 2020', 'entities': [{'offset': 5, 'length': 4, 'url': PD % 1}, {'offset': 10, 'length': 4, 'url': PD % 2}, {'offset': 15, 'length': 5, 'url': PD % 3}]},
    {'text': u'Great Film 2021', 'buttons': [{'text': u'1080p 2.1GB', 'url': PD % 4}, {'text': u'720p 900 MB', 'url': PD % 5}, {'text': 'Join', 'url': 'https://t.me/x'}]},
    {'text': u'same twice ' + Y1 + ' ' + Y1},
    {'text': u'(see ' + Y1 + u') and [' + Y2 + u'], \u200f' + Y3 + u'\u200f!'},
    {'text': u'mega.nz/file/AbCdEfGh#' + K + u' Some Film 2019'},
    {'text': u'book https://www.dropbox.com/s/abcdef123456/book.pdf?dl=0'},
    {'text': u'https://www.dropbox.com/scl/fi/abcdef1234567890/Show.S01E02.1080p.mkv?rlkey=abcde12345&dl=0'},
    {'text': u'Show Name Season 1 complete\nhttps://drive.google.com/drive/folders/' + G},
    {'text': u'Film https://bit.ly/abc https://example.com/a.mp4 mail@box.com/s/abcdefgh1'},
    {'text': u'The Matrix 1999\n1080p ' + PD % 1 + u'\n720p 480p', 'entities': [{'offset': 56, 'length': 4, 'url': PD % 2}, {'offset': 61, 'length': 4, 'url': PD % 3}]},
    {'text': u'Great Film 2021 1080p BluRay H.264\n' + Y1},
    {'text': u'Great Film 2021 1,400 MB\n' + Y1}, {'text': u'Great Film 2021.part.001\n' + Y1}, {'text': u'Film \u0663 GB ' + Y1},
    {'text': u''}, {'text': u'no links here / at all'},
    {'text': u'\n'.join('Film %d %s' % (i, 'https://pixeldrain.com/u/Ab%06d' % i) for i in range(25))},
]
ERRS = [['gdrive', 403, '{"reason":"downloadQuotaExceeded"}'], ['gdrive', 400, 'API key not valid'], ['gdrive', 404, ''], ['gdrive', 403, 'insufficientFilePermissions'],
        ['pcloud', 200, '{"result": 7005}'], ['pcloud', 200, '{"result": 7001}'], ['pcloud', 200, '{"result": 2258, "error": "Password needed"}'], ['pixeldrain', 403, 'hotlink_detected'],
        ['pixeldrain', 403, 'file_rate_limited_captcha_required'], ['dropbox', 404, ''], ['dropbox', 429, ''], ['dropbox', 200, '<html>'], ['dropbox', 403, ''], ['dav', 401, ''], ['nextcloud', 401, ''],
        ['yandex', 509, ''], ['yandex', 403, 'limit exceeded'], ['yandex', 401, ''], ['yandex', 410, ''], ['yandex', 502, ''],
        ['gdrive', 403, 'API_KEY_HTTP_REFERRER_BLOCKED'], ['gdrive', 403, 'Requests from referer <empty> are blocked.'], ['gdrive', 403, 'Drive API has not been used in project 1 before']]
NAMES = ['Show.S01E02.mkv', 'Show 1x03', '04.mkv', '05 - Title.mkv', u'פרק 6.mkv', u'עונה 2 פרק 7.mp4', u'Сезон 3 Серия 8', 'Episode 9', 'Film 2020.mkv', 'Season 2', 'S03', '1917.mkv', 's01 e10 x', '12 mkv', u'\u0663.mkv']
HAVE = [{}, {'gkey': 'x'}, {'rd': 1}, {'ms': 1}]


def main():
    links = [D.parse(u, HOSTS, DAV) for u in URLS]
    out = {'hosts': HOSTS, 'dav': DAV, 'parse': [[u, ln] for u, ln in zip(URLS, links)], 'short': [[u, D.is_short(u)] for u in URLS[-4:]],
           'key': [[ln['url'], D.num_of(D.key_of(ln))] for ln in links if ln],
           'level': [[ln['url'], p, h, D.level(ln, p, h)] for ln in links if ln for p in ('web', 'kodi') for h in HAVE],
           'texts': [dict(t, want=[dict((k, c[k]) for k in ('file', 'size', 'caption', 'msg_id')) for c in D.cands_of(t['text'], t.get('entities') or (), t.get('buttons') or ())]) for t in TEXTS],
           'err': [e + [D.err_of(*e)] for e in ERRS], 'se': [[n, list(D.se_of(n))] for n in NAMES], 'sort': sorted(NAMES, key=D.natural)}
    return out


if __name__ == '__main__':
    with io.open(os.path.join(HERE, 'vectors.json'), 'w', encoding='utf-8', newline='\n') as f:
        f.write(json.dumps(main(), ensure_ascii=False, indent=0, sort_keys=True) + '\n')
