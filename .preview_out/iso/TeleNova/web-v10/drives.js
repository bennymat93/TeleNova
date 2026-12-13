'use strict';
// V10 DRIVES: links of cloud drives (Google Drive, Dropbox, MEGA, Yandex Disk ...) as rows, and the
// requests to the drives; then the page #/drives, the texts and the hand-over to the player. R3: nothing opens outside the app.
// Kodi twin: plugin.video.telescope drives.py; src/qa/drives/vectors.json holds both to the same answers.
// A link is data: the host is on the list below, the address is built again from its parts, no shortened link is followed.
// Only official / openly documented ways, or the viewer's own key or account. A captcha, a waiting page, a quota or a
// password is reported, never worked round. A key goes only in a header, only to the drive's own API host.
(function (root) {
  const NAMES = {gdrive: 'Google Drive', onedrive: 'OneDrive', sharepoint: 'SharePoint', dropbox: 'Dropbox', mega: 'MEGA', pcloud: 'pCloud', yandex: 'Yandex Disk',
    mailru: 'Mail.ru Cloud', mediafire: 'MediaFire', pixeldrain: 'Pixeldrain', gofile: 'Gofile', terabox: 'TeraBox', fichier: '1fichier', icloud: 'iCloud Drive',
    box: 'Box', nextcloud: 'Nextcloud', koofr: 'Koofr', jotta: 'Jottacloud', dav: 'WebDAV', rdhost: 'Host'};
  const RD_HOSTS = ['rapidgator.net', 'rg.to', 'turbobit.net', 'nitroflare.com', 'ddownload.com', 'katfile.com', 'hitfile.net', 'send.cm', 'sendspace.com', '4shared.com',
    'filefactory.com', 'mixdrop.co'];
  const SHORT = ['bit.ly', 'tinyurl.com', 'linkvertise.com', 'ouo.io', 'ouo.press', 'cutt.ly', 'is.gd', 'shorturl.at', 't.ly', 'goo.gl', 'rebrand.ly', 'adf.ly', 'shrinkme.io',
    'exe.io', 'k00.fr', 'gplinks.co', 'droplink.co', 'lnk.to'];
  const TERA = ['terabox.com', '1024terabox.com', 'terabox.app', 'teraboxapp.com', '1024tera.com'];
  const VIDEO = /\.(mkv|mp4|avi|m4v|webm|ts|m2ts|mov|wmv|mpg|mpeg|flv|3gp|ogv)$/i;
  const OTHER = /\.(zip|rar|7z|tar|gz|pdf|apk|exe|srt|ass|vtt|sub|jpe?g|png|gif|webp|txt|docx?|xlsx?|nfo|epub|iso|torrent|mp3|flac|m4a|aac|ogg|wav|r\d\d|z\d\d|0\d\d)$/i;
  const FEED = /\.(m3u8?|xml|gz|json|rss|atom|opml|pls|xspf|mp3|aac|m4a|flac|ogg|opus|wav)$/i;      // a list or a sound kept on a drive: a source of its own type
  const INVIS = '\\u200b-\\u200f\\u2028\\u2029\\u202a-\\u202e\\u2060-\\u2069\\ufeff';
  const W = '\\p{L}\\p{N}_';
  const BADCH = new RegExp('[\\x00-\\x20\\x7f-\\xa0\\\\<>"' + INVIS + ']'), INV = new RegExp('[' + INVIS + ']', 'g');
  const HOST = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/, LOCAL = /(?:^|\.)(?:local|internal|lan|home|corp|localhost|localdomain|arpa|intranet|private)$/;
  const PAGE = /^[A-Za-z0-9\-._~!$&'()*+,;=:@%/]*$/, PAGEQ = /^[A-Za-z0-9\-._~!$&'()*+,;=:@%/?]*$/, GID = '[A-Za-z0-9_-]{10,100}';
  const str = (v) => String(v == null ? '' : v);

  // a safe address -> {host, path, q, frag, rawq} or null; http is read as https
  function split(url, most) {
    const s = str(url).trim();
    if (!s || s.length > (most || 2048) || BADCH.test(s)) return null;
    const m = /^https?:\/\/([^/?#]*)([^?#]*)(?:\?([^#]*))?(?:#([^]*))?$/i.exec(s);
    if (!m) return null;
    const host = m[1].toLowerCase().replace(/:443$/, '');
    if (host.length > 253 || !HOST.test(host) || LOCAL.test(host)) return null;        // also: user@host, ports, IP numbers in any spelling
    const sp = new URLSearchParams(m[3] || '');
    return {host, path: m[2] || '/', q: (k) => sp.get(k) || '', frag: m[4] || '', rawq: m[3] || ''};
  }
  const on = (host, names) => names.some((n) => host === n || host.endsWith('.' + n));
  const unq = (s) => decodeURIComponent(str(s).replace(/%(?![0-9a-f]{2})/gi, '%25'));      // throws when it is not UTF-8
  const enc = (p) => str(p).split('/').map(encodeURIComponent).join('/');
  const head160 = (s) => Array.from(s).slice(0, 160).join('');
  // a name inside a path, decoded once
  function plain(seg) {
    let s;
    try { s = unq(seg); } catch (e) { return ''; }
    return head160(s.replace(new RegExp('[\\x00-\\x1f\\x7f/\\\\' + INVIS + ']', 'g'), ' ').replace(/\s+/g, ' ').trim());
  }
  function make(drive, kind, id, url, more) {
    const d = {drive, kind, id, url};
    Object.keys(more || {}).forEach((k) => { if (more[k]) d[k] = more[k]; });
    return d;
  }
  // -> {drive, kind: file | folder | page, id, url[, key][, rkey][, path][, region][, name]} or null.
  // hosts = Nextcloud / ownCloud servers the viewer added, dav = his own WebDAV address
  function parse(url, hosts, dav) {
    const sp = split(url);
    if (!sp) return null;
    const {host, path, q, frag, rawq} = sp, w = host.replace(/^www\./, ''), base = dav ? split(dav) : null;
    let m;
    if (base && host === base.host) {
      const rt = base.path.replace(/\/+$/, '');
      if (path === rt || path.startsWith(rt + '/')) {
        const p = path.slice(rt.length) || '/';
        let up = true;
        try { up = unq(path).split('/').includes('..'); } catch (e) { /* refused */ }
        if (!PAGE.test(path) || up) return null;
        return make('dav', p.endsWith('/') ? 'folder' : 'file', p, 'https://' + host + rt + p, {name: plain(p.replace(/\/+$/, '').split('/').pop())});
      }
    }
    if (w === 'drive.google.com' || w === 'docs.google.com' || w === 'drive.usercontent.google.com') {
      const rk = /^[A-Za-z0-9_-]{1,80}$/.test(q('resourcekey')) ? q('resourcekey') : '', tail = rk ? '?resourcekey=' + rk : '';
      const qid = new RegExp('^' + GID + '$').test(q('id')) ? q('id') : '';
      m = new RegExp('^/(?:a/[A-Za-z0-9_.-]+/)?drive/(?:u/\\d+/|mobile/)*folders/(' + GID + ')(?:/|$)').exec(path);
      let id = m ? m[1] : path === '/folderview' ? qid : '';
      if (id) return make('gdrive', 'folder', id, 'https://drive.google.com/drive/folders/' + id + tail, {rkey: rk});
      m = new RegExp('^/(?:a/[A-Za-z0-9_.-]+/)?(?:file|video)/(?:u/\\d+/)?d/(' + GID + ')(?:/|$)').exec(path);
      id = m ? m[1] : path === '/open' || path === '/uc' || path === '/download' ? qid : '';
      return id ? make('gdrive', 'file', id, 'https://drive.google.com/file/d/' + id + '/view' + tail, {rkey: rk}) : null;
    }
    if (w === '1drv.ms' || w === 'onedrive.live.com' || on(w, ['sharepoint.com'])) {
      if (!PAGE.test(path) || !PAGEQ.test(rawq) || (path === '/' && !rawq)) return null;
      const u = 'https://' + w + path + (rawq ? '?' + rawq : '');
      return make(on(w, ['sharepoint.com']) ? 'sharepoint' : 'onedrive', /^\/:?f:?\//.test(path) ? 'folder' : 'page', u.slice(8), u);
    }
    if (w === 'dropbox.com' || w === 'dl.dropboxusercontent.com' || w === 'dl.dropbox.com') {
      m = /^\/(s|sh|scl\/fi|scl\/fo)\/([A-Za-z0-9_-]{6,40})(?:\/([^/]*))?(?:\/([^/]*))?\/?$/.exec(path);
      if (!m || !PAGE.test(path)) return null;
      const kind = m[1] === 's' || m[1] === 'scl/fi' ? 'file' : 'folder', rk = /^[A-Za-z0-9]{5,60}$/.test(q('rlkey')) ? q('rlkey') : '';
      return make('dropbox', kind, m[2], 'https://www.dropbox.com' + path.replace(/\/+$/, '') + (rk ? '?rlkey=' + rk : ''), {rkey: rk, name: kind === 'file' ? plain(m[3]) : ''});
    }
    if (w === 'mega.nz' || w === 'mega.co.nz' || w === 'mega.io') {
      m = /^\/(file|embed|folder)\/([A-Za-z0-9_-]{8})\/?$/.exec(path);
      const old = /^(F?)!([A-Za-z0-9_-]{8})!([A-Za-z0-9_-]{22,43})(?:[!?]([A-Za-z0-9_-]{8}))?$/.exec(frag);
      let sub = null, folder, id, key;
      if (m) {
        const f = /^!?([A-Za-z0-9_-]{22,43})(?:\/(file|folder)\/([A-Za-z0-9_-]{8}))?$/.exec(frag);
        folder = m[1] === 'folder'; id = m[2]; key = f ? f[1] : '';
        if (f && f[2]) sub = [f[2], f[3]];
      } else if (old && (path === '/' || path === '/embed')) {
        folder = !!old[1]; id = old[2]; key = old[3];
        if (old[4]) sub = ['file', old[4]];
      } else return null;
      if (key && key.length !== (folder ? 22 : 43)) return null;
      const kind = folder && !(sub && sub[0] === 'file') ? 'folder' : 'file';
      let u = 'https://mega.nz/' + (folder ? 'folder' : 'file') + '/' + id + (key ? '#' + key : '');
      if (folder && sub) { u += '/' + sub.join('/'); id += '/' + sub[1]; }
      return make('mega', kind, id, u, {key});
    }
    if (/^(?:u|e\d?|my)\.pcloud\.(?:link|com)$/.test(w)) {
      m = /(?:^|&)code=([A-Za-z0-9]+)(?:&|$)/.exec(frag);
      const code = q('code') || (m ? m[1] : ''), eu = w.startsWith('e');
      if (!/^[A-Za-z0-9]{10,100}$/.test(code) || !(path === '/publink/show' || frag.includes('page=publink'))) return null;
      return make('pcloud', 'file', code, 'https://' + (eu ? 'e' : 'u') + '.pcloud.link/publink/show?code=' + code, {region: eu ? 'eu' : 'us'});
    }
    if (w === 'yadi.sk' || /^(?:disk|disk\.360)\.yandex\.(?:[a-z]{2,3}|com\.[a-z]{2})$/.test(w)) {
      m = /^\/([id])\/([A-Za-z0-9_-]{6,60})(\/.*)?$/.exec(path);
      if (!m) return null;
      let sub;
      try { sub = unq((m[3] || '').replace(/\/+$/, '')); } catch (e) { return null; }
      if (sub.split('/').includes('..') || /[\x00-\x1f\x7f]/.test(sub)) return null;
      return make('yandex', m[1] === 'i' ? 'file' : 'folder', m[2] + sub, 'https://disk.yandex.com/' + m[1] + '/' + m[2] + enc(sub), {path: sub});
    }
    if (w === 'cloud.mail.ru') {
      m = /^\/public\/([A-Za-z0-9]{3,8}\/[A-Za-z0-9]{6,12})(\/.*)?$/.exec(path);
      return m ? make('mailru', 'page', m[1], 'https://cloud.mail.ru/public/' + m[1]) : null;
    }
    if (w === 'mediafire.com' || w === 'm.mediafire.com') {
      m = /^\/(file|file_premium|view|download|folder)\/([a-z0-9]{8,20})(?:\/([^/]*))?(?:\/file)?\/?$/.exec(path);
      if (m) {
        const kind = m[1] === 'folder' ? 'folder' : 'file';
        return make('mediafire', kind, m[2], 'https://www.mediafire.com/' + kind + '/' + m[2], {name: kind === 'folder' || !m[3] || m[3] === 'file' ? '' : plain(m[3].replace(/\+/g, ' '))});
      }
      return path === '/' && /^[a-z0-9]{11,20}$/.test(rawq) ? make('mediafire', 'file', rawq, 'https://www.mediafire.com/file/' + rawq) : null;
    }
    if (w === 'pixeldrain.com') {
      m = /^\/(u|l|api\/file)\/([A-Za-z0-9_-]{6,20})(?:\/download)?\/?$/.exec(path);
      return m ? make('pixeldrain', m[1] === 'l' ? 'folder' : 'file', m[2], 'https://pixeldrain.com/' + (m[1] === 'l' ? 'l' : 'u') + '/' + m[2]) : null;
    }
    if (w === 'gofile.io') {
      m = /^\/d\/([A-Za-z0-9-]{5,40})\/?$/.exec(path);
      return m ? make('gofile', 'page', m[1], 'https://gofile.io/d/' + m[1]) : null;
    }
    if (on(w, TERA)) {
      m = /^\/s\/1?([A-Za-z0-9_-]{8,60})\/?$/.exec(path);
      const id = m ? m[1] : /^\/(?:wap\/share|sharing\/)/.test(path) ? q('surl') : '';
      return /^[A-Za-z0-9_-]{8,60}$/.test(id) ? make('terabox', 'page', id, 'https://www.terabox.com/sharing/link?surl=' + id) : null;
    }
    if (w === '1fichier.com') {
      m = /^\/dir\/([A-Za-z0-9]{6,20})\/?$/.exec(path);
      if (m) return make('fichier', 'folder', m[1], 'https://1fichier.com/dir/' + m[1]);
      m = /^([a-z0-9]{8,30})(?:&|$)/.exec(rawq);
      return m && path === '/' ? make('fichier', 'file', m[1], 'https://1fichier.com/?' + m[1]) : null;
    }
    if (w === 'icloud.com') {
      m = /^\/iclouddrive\/([A-Za-z0-9_-]{10,60})\/?$/.exec(path);
      return m ? make('icloud', 'file', m[1], 'https://www.icloud.com/iclouddrive/' + m[1], {name: plain(frag)}) : null;
    }
    if (on(w, ['box.com'])) {
      m = /^\/(s|v)\/([A-Za-z0-9_-]{6,60})(?:\/.*)?$/.exec(path);
      return m ? make('box', 'page', m[2], 'https://' + host + '/' + m[1] + '/' + m[2]) : null;
    }
    if (w === 'app.koofr.net') {
      m = /^\/links\/([0-9a-f-]{36})$/.exec(path);
      return m ? make('koofr', 'page', m[1], 'https://app.koofr.net/links/' + m[1]) : null;
    }
    if (w === 'jottacloud.com') {
      m = /^\/(s|share)\/([A-Za-z0-9]{8,80})\/?$/.exec(path);
      return m ? make('jotta', 'page', m[2], 'https://www.jottacloud.com/' + m[1] + '/' + m[2]) : null;
    }
    if (RD_HOSTS.includes(w) && PAGE.test(path) && path.length > 5) {
      const nm = plain(path.replace(/\/+$/, '').replace(/\.html?$/, '').split('/').pop());
      return make('rdhost', 'file', w + path, 'https://' + w + path, {name: VIDEO.test(nm) ? nm : ''});
    }
    if ((hosts || []).some((h) => str(h).trim().toLowerCase() === host)) {
      m = /^((?:\/[A-Za-z0-9_-]+)?)(?:\/index\.php)?\/s\/([A-Za-z0-9]{6,40})(?:\/download)?\/?$/.exec(path);
      if (m) return make('nextcloud', 'file', host + m[1] + '/' + m[2], 'https://' + host + m[1] + '/s/' + m[2], {path: '/'});
    }
    return null;
  }
  const isShort = (url) => { const s = split(url); return !!s && on(s.host.replace(/^www\./, ''), SHORT); };
  const keyOf = (l) => 'drv:' + l.drive + ':' + l.id;
  const utf8 = (s) => Uint8Array.from(unescape(encodeURIComponent(s)), (c) => c.charCodeAt(0));
  // a stable number below 2^48: the row's message number, so that every "same message?" test keeps the links of one
  // message apart and finds the same file again
  function numOf(text) {
    let a = 7, b = 7;
    for (const ch of utf8(str(text))) { a = (a * 31 + ch) % 16777213; b = (b * 131 + ch) % 16777199; }
    return a * 16777216 + b;
  }
  // may the viewer's own Real-Debrid be asked for this link? (the shapes of its public list)
  function rdOk(l) {
    if (!l || l.kind !== 'file') return false;
    if (l.drive === 'dropbox') return l.url.includes('/scl/fi/');
    if (l.drive === 'mega') return l.url.includes('/file/') && !l.url.includes('/folder/') && !!l.key;
    return ['gdrive', 'mediafire', 'fichier', 'icloud', 'rdhost'].includes(l.drive);
  }
  // how this link plays here -> {mode: direct | embed | rd | key | browser, need: '' | key | signin | rd | page}
  function level(l, platform, have) {
    have = have || {};
    const d = l.drive, web = (platform || 'web') !== 'kodi';
    const direct = {dropbox: l.kind === 'file', yandex: true, pcloud: !web, pixeldrain: true, dav: true, nextcloud: !web, gdrive: !!(have.gkey || have.gtoken), onedrive: !!have.ms, sharepoint: !!have.ms};
    if (direct[d]) return {mode: 'direct', need: ''};
    if (have.rd && rdOk(l)) return {mode: 'rd', need: ''};
    if (web && l.kind === 'file' && (d === 'gdrive' || (d === 'mega' && rdOk(l)))) return {mode: 'embed', need: ''};
    if (d === 'gdrive') return {mode: 'key', need: 'key'};
    if (['dropbox', 'onedrive', 'sharepoint', 'box'].includes(d)) return {mode: 'browser', need: 'signin'};
    return {mode: 'browser', need: rdOk(l) ? 'rd' : 'page'};
  }
  // a drive's refusal -> gone noaccess private password quota hotlink captcha signin key not_video network
  function errOf(drive, status, body) {
    const t = str(body).slice(0, 4000).toLowerCase();
    status = Number(status) || 0;
    if (drive === 'pcloud') {
      const m = /"result"\s*:\s*(\d+)/.exec(t), n = m ? +m[1] : 0;
      if (n === 7005 || n === 7006) return 'quota';
      if (t.includes('password')) return 'password';
      if (n >= 7001 && n <= 7011) return 'gone';
    }
    if (drive === 'gdrive') {
      if (/api_key_|keyinvalid|accessnotconfigured|service_disabled|api key not valid|api key expired|has not been used in project|requests .{1,200} are blocked/.test(t)) return 'key';
      if (/quota|ratelimit|dailylimit/.test(t)) return 'quota';
      if (status === 404) return 'noaccess';
    }
    if (t.includes('hotlink')) return 'hotlink';
    if (t.includes('captcha')) return 'captcha';
    if ((drive === 'nextcloud' || drive === 'dav') && status === 401) return 'password';
    if (status !== 200 && /quota|limit ?exceeded|too many|traffic|bandwidth/.test(t)) return 'quota';
    return {200: 'not_video', 401: 'signin', 403: 'private', 404: 'gone', 410: 'gone', 429: 'quota', 509: 'quota'}[status] || 'network';
  }

  // ------------------------------------------------------------ links inside a Telegram message
  const REST = `[^\\s<>"${INVIS}]+`;
  const urlRx = () => new RegExp(`https?://${REST}|(^|[^${W}@/.\\-])((?:[a-z0-9\\-]+\\.)+[a-z]{2,}/${REST})`, 'giu');
  const GENERIC = new RegExp(`(^|[^${W}])(?:\\d{1,5}\\s*(?:gb|gib|mb|mib|гб|мб|גיגה|מגה)|download|watch|links?|here|click|open|files?|play|stream|online|drive|google|mega|dropbox|yandex|disk|pcloud|mediafire` +
    '|onedrive|pixeldrain|gofile|terabox|box|server|mirror|quality|full|hd|uhd|fhd|sd|part|gb|mb|web|dl|webrip|bluray|x264|x265|hevc' +
    '|season|episode|ep|s\\d+e?\\d*|e\\d+|\\d+p?|4k|הורדה|להורדה|לצפייה|צפייה|קישור|לינק|כאן|לחצו|לחץ|עונה|פרק|איכות' +
    `|скачать|смотреть|ссылка|сезон|серия|гб|мб)(?![${W}])`, 'giu');
  const EPISODE = new RegExp(`(?:^|[^${W}])(?:s\\d{1,2}\\s*e\\d{1,3}|e(?:p(?:isode)?)?\\s*\\d{1,3}|\\d{1,2}x\\d{2,3}|פרק\\s*\\d+|серия\\s*\\d+|\\d+\\s*серия)(?![${W}])`, 'iu');
  const SIZE = new RegExp(`(\\d{1,5}(?:[.,]\\d{1,6})?)\\s*(gb|gib|mb|mib|гб|мб|גיגה|מגה|ג["״']?ב|מ["״']?ב)(?![${W}])`, 'iu');
  const JUNK = new RegExp(`[^${W}\\s.,'&!?()\\[\\]:+\\-]`, 'gu');
  const hasUrl = (s) => urlRx().test(s);
  const tidy = (s) => head160(str(s).replace(urlRx(), (m, p) => (p || '') + ' ').replace(INV, '').replace(JUNK, ' ').replace(/\s+/g, ' ').replace(/^[ .,:\-+()[\]]+|[ .,:\-+()[\]]+$/g, ''));
  // does the text name something (more than "Download 1080p" / "Episode 3")?
  const wordy = (s) => /\p{L}{2}/u.test(str(s).replace(GENERIC, '$1 '));
  function cut(u) {
    u = str(u).replace(INV, '');
    const pair = {')': '(', ']': '[', '}': '{'}, n = {};
    let end = u.length;
    for (const c of '()[]{}') n[c] = u.split(c).length;
    for (; end; end--) {
      const c = u[end - 1];
      if (!('.,;:!?\'"»”’*|'.includes(c) || (pair[c] && n[pair[c]] < n[c]))) break;
      if (n[c]) n[c]--;
    }
    return u.slice(0, end);
  }
  // a message -> [{link, part}] in reading order, at most 20, each drive file once. entities = [{offset, length, url}],
  // buttons = [{text, url}]. part = the words that belong to the link
  function linksIn(text, entities, buttons, hosts, dav) {
    text = str(text);
    const found = [], out = [], seen = new Set();
    for (const e of entities || []) if (e && e.url) found.push([e.offset || 0, e.url, tidy(text.substr(e.offset || 0, e.length || 0))]);
    for (const rx = urlRx(); ;) { const m = rx.exec(text); if (!m) break; found.push([m.index + (m[1] || '').length, m[2] || m[0], '']); }
    found.forEach((f, i) => f.push(i));
    found.sort((a, b) => a[0] - b[0] || a[3] - b[3]);
    const fresh = (u) => {                       // (most links of a message are no drive: their words are never read)
      u = out.length < 20 ? cut(u) : '';
      const link = u ? parse(/^[a-z][a-z0-9+.-]*:/i.test(u) ? u : 'https://' + u, hosts, dav) : null;
      if (!link || seen.has(keyOf(link))) return null;
      seen.add(keyOf(link));
      return link;
    };
    for (const [pos, u, label] of found) {
      const link = fresh(u);
      if (!link) continue;
      const a = (pos > 0 ? text.lastIndexOf('\n', pos - 1) : -1) + 1, b0 = text.indexOf('\n', pos), b = b0 < 0 ? text.length : b0;
      let part = label;
      if (!label || !(wordy(label) || found.filter((f) => f[0] >= a && f[0] <= b).length > 1)) {
        part = tidy(text.slice(a, b));
        if (!part) part = text.slice(0, a).split('\n').reverse().filter(Boolean).map(tidy).find(Boolean) || '';      // the link stands alone: the line above it names it
      }
      out.push({link, part});
    }
    for (const b of buttons || []) { const link = b && fresh(b.url); if (link) out.push({link, part: tidy(b.text)}); }
    return out;
  }
  function sizeIn(text) {
    const m = SIZE.exec(str(text));
    const v = m && (/^\d{1,2}[.,]\d{3}$/.test(m[1]) && 'mмמ'.includes(m[2].toLowerCase()[0]) ? m[1].replace(/[.,]/, '') : m[1]);      // "1,400 MB"
    return m ? Math.trunc(parseFloat(v.replace(',', '.')) * ('gгג'.includes(m[2].toLowerCase()[0]) ? 1073741824 : 1048576)) : 0;
  }
  // a message -> its drive links as search rows (the fields of tgsearch.js toCand)
  function candsOf(text, entities, buttons, msg, hosts, dav) {
    text = str(text); msg = msg || {};
    const got = linksIn(text, entities, buttons, hosts, dav), many = got.length > 1, out = [];
    if (!got.length) return out;
    const lines = text.split('\n').filter((x) => tidy(x));
    let head = lines.map(tidy).find(wordy) || '';
    const labels = new Set(got.map((g) => g.part).filter((x) => x && !wordy(x)));       // a line that is only another link's label
    if (many) {                  // "480p 720p 1080p Film": each link keeps its own label only
      const tags = new Set(got.map((g) => g.part).filter((x) => x.length > 2 && !wordy(x) && /\p{L}/u.test(x)));
      head = head.split(' ').filter((x) => !tags.has(x)).join(' ') || head;
    }
    const about = many ? lines.filter((x) => !hasUrl(x) && !EPISODE.test(x) && !tidy(x).split(' ').every((w) => labels.has(w))).join('\n') : text;
    for (const {link, part} of got) {
      const name = head160(link.name || (wordy(part) || !head ? part : head.includes(part) ? head : head + ' ' + part) || NAMES[link.drive]);
      if (OTHER.test(name) && !VIDEO.test(name)) continue;
      out.push({backend: 'drive', drive: link, chat_kind: msg.chat_kind || '', chat_id: 0, msg_id: numOf(keyOf(link)), from_chat: msg.chat_id, from_msg: msg.msg_id, file: name,
        size: link.kind === 'folder' ? 0 : sizeIn(part) || (many ? 0 : sizeIn(text)), mime: '', duration: 0, width: 0, height: 0,
        caption: (many ? part + '\n' + about : about).slice(0, 1500), chat_title: msg.chat_title || '', chat_username: msg.chat_username || null, date: msg.date || 0,
        doc_id: keyOf(link), is_video_attr: true, src: NAMES[link.drive]});
    }
    return out;
  }
  // a folder names no episode: for an episode request it stands for that episode (the file is picked when the folder is
  // opened, and only an exact match plays)
  function fit(c, target) {
    const p = c && c.parsed, d = c && c.drive, t = target || {}, no = (v) => v === null || v === undefined;
    if (!p || !d || d.kind !== 'folder' || t.kind !== 'episode' || !no(p.episode)) return c;
    const s = no(p.season) ? p.season_hint : p.season;
    c.parsed = Object.assign({}, p, {episode: Number(t.episode), season: no(s) ? Number(t.season) : s, season_pack: false});
    return c;
  }
  const natural = (a, b) => {
    const bits = (n) => str(n).toLowerCase().split(/([0-9]+)/).filter(Boolean).map((x) => (/^[0-9]+$/.test(x) ? +x : x)), x = bits(a), y = bits(b);
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      if (x[i] === y[i]) continue;
      if (typeof x[i] !== typeof y[i]) return typeof x[i] === 'number' ? -1 : 1;
      return x[i] < y[i] ? -1 : 1;
    }
    return x.length - y.length;
  };
  // what a file name states -> [season or null, episode or null]
  function seOf(name) {
    const n = str(name).replace(/[._]/g, ' '), P = `(?:^|[^${W}])`, E = `(?![${W}])`;
    let m = new RegExp(P + 's(\\d{1,2})\\s*-?\\s*ep?\\s*(\\d{1,3})(?!\\d)', 'iu').exec(n) || new RegExp(P + '(\\d{1,2})x(\\d{2,3})' + E, 'iu').exec(n);
    if (m) return [+m[1], +m[2]];
    m = new RegExp(P + '(?:episode|ep|e|פרק|серия)\\s*#?(\\d{1,3})' + E, 'iu').exec(n) || /^\s*(\d{1,3})(?:\s+-\s.*|\s+[a-z0-9]{2,4})?$/i.exec(n);
    const s = new RegExp(P + '(?:season|s|עונה|сезон)\\s*(\\d{1,2})' + E, 'iu').exec(n);
    return [s ? +s[1] : null, m ? +m[1] : null];
  }
  // the file of a folder for a request: the exact episode, or the only video. null = the list is shown.
  // A file that names no season has the season of the nearest folder above it; top = the name of the opened folder
  function pick(items, want, top) {
    const vids = items.filter((x) => !x.folder);
    if (want && want.episode != null) {
      const num = want.season == null || want.season === '' ? 1 : Number(want.season);      // 0 = specials
      let best = null;
      for (const x of vids) {
        let [s, e] = seOf(x.name);
        for (const n of [str(top)].concat(str(x.dir).split('/')).reverse()) if (s === null) s = seOf(n)[0];
        if (e !== Number(want.episode) || (s !== null && s !== num)) continue;
        const r = (s !== null ? 1e15 : 0) + (x.size || 0);
        if (!best || r > best[0]) best = [r, x];
      }
      return best ? best[1] : null;
    }
    return vids.length === 1 && items.length === 1 ? vids[0] : null;
  }

  // ------------------------------------------------------------ asking the drives
  const G = 'https://www.googleapis.com/drive/v3/files', GF = 'id,name,mimeType,size,resourceKey,shortcutDetails', Y = 'https://cloud-api.yandex.net/v1/disk/public/resources';
  const FILES = {dropbox: ['dropbox.com', 'dropboxusercontent.com'], yandex: ['yandex.ru', 'yandex.net', 'yandex.com'], pixeldrain: ['pixeldrain.com'], gdrive: ['www.googleapis.com']};
  const MAX_ITEMS = 1000, MAX_CALLS = 30, MAX_DEPTH = 3;
  const err = (code, link) => Object.assign(new Error('drive_' + code), {code: 'drive_' + code, why: code, link});
  // have() -> {gkey, gtoken, dav: {url, user, pass}, rd: {unrestrict(url, signal)} | null}
  function client(have, fetchFn) {
    async function ask(drive, url, o) {
      o = o || {};
      const s = split(url, 16384), own = drive === 'dav' ? (split((have().dav || {}).url) || {}).host : '';
      if (!s || !/^https:/i.test(url) || !(drive === 'dav' ? s.host === own : on(s.host, FILES[drive] || []))) throw err('foreign');
      const ctl = new AbortController(), stop = () => ctl.abort(), tm = setTimeout(stop, o.ms || 15000);
      if (o.signal) { if (o.signal.aborted) stop(); else o.signal.addEventListener('abort', stop, {once: true}); }
      try {
        // a request that carries a key or a password follows no redirect
        const r = await fetchFn(url, {method: o.method || 'GET', headers: o.headers || {}, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: o.secret ? 'error' : 'follow', signal: ctl.signal});
        return o.take ? {status: r.status, headers: r.headers, body: await o.take(r)} : r;
      } catch (e) { throw err('network'); } finally { clearTimeout(tm); if (o.signal) o.signal.removeEventListener('abort', stop); }
    }
    const asText = (r) => r.text();
    async function json(drive, url, o) {
      const r = await ask(drive, url, Object.assign({take: asText}, o));
      let j = null;
      try { j = r.status === 200 ? JSON.parse(r.body) : null; } catch (e) { /* not JSON */ }
      if (!j || typeof j !== 'object') throw err(errOf(drive, r.status, r.body));
      return j;
    }
    function ghead(l) {
      const h = have(), o = h.gtoken ? {Authorization: 'Bearer ' + h.gtoken} : h.gkey ? {'X-Goog-Api-Key': h.gkey} : null;
      if (!o) throw err('key', l);
      if (l.rkey) o['X-Goog-Drive-Resource-Keys'] = l.id + '/' + l.rkey;
      return o;
    }
    const gask = (l, url, signal) => json('gdrive', url, {headers: ghead(l), secret: true, signal});
    const gget = (l, signal) => gask(l, G + '/' + l.id + '?' + new URLSearchParams({fields: GF, supportsAllDrives: 'true'}), signal);
    function gitem(f, rkey) {
      const sc = f.shortcutDetails || {};
      let id = str(f.id), mime = str(f.mimeType), rk = str(f.resourceKey || rkey);
      if (sc.targetId) { id = str(sc.targetId); mime = str(sc.targetMimeType); rk = str(sc.targetResourceKey); }
      const folder = mime === 'application/vnd.google-apps.folder';
      return {name: str(f.name || id), size: Number(f.size) || 0, mime, folder, link: parse('https://drive.google.com/' + (folder ? 'drive/folders/' + id : 'file/d/' + id + '/view') + (rk ? '?resourcekey=' + rk : ''))};
    }
    const yroot = (l) => /^https:\/\/[^/]+\/([id]\/[A-Za-z0-9_-]+)/.exec(l.url)[1];
    const yask = (l, what, q, signal) => json('yandex', Y + what + '?' + new URLSearchParams(Object.assign({public_key: 'https://disk.yandex.ru/' + yroot(l)}, l.path ? {path: l.path} : {}, q)), {signal});
    function yitem(l, j, me) {
      const folder = j.type === 'dir', ln = me ? l : parse('https://disk.yandex.com/' + yroot(l) + enc(j.path));
      return {name: str(j.name), size: Number(j.size) || 0, mime: str(j.mime_type), folder, link: ln && Object.assign({}, ln, {kind: folder ? 'folder' : 'file'})};
    }
    const davHead = () => { const d = have().dav || {}; return {Authorization: 'Basic ' + btoa(unescape(encodeURIComponent(str(d.user) + ':' + str(d.pass))))}; };
    async function propfind(l, signal) {
      const d = have().dav || {}, bs = str(d.url).replace(/\/+$/, '');
      const r = await ask('dav', bs + l.id, {method: 'PROPFIND', headers: Object.assign({Depth: '1'}, davHead()), secret: true, signal, take: asText});
      const t = r.body.slice(0, 8 * 1048576);
      if (r.status !== 207 || /<!(DOCTYPE|ENTITY)/i.test(t)) throw err(errOf('dav', r.status === 207 ? 0 : r.status));
      const bp = split(bs).path.replace(/\/+$/, ''), rows = [], dec = (s) => { try { return unq(s); } catch (e) { return s; } }, bare = (s) => dec(s).replace(/^\/+|\/+$/g, '');
      let me = null;
      for (const n of Array.from(new DOMParser().parseFromString(t, 'text/xml').getElementsByTagNameNS('DAV:', 'response'))) {
        const val = (k) => { const x = n.getElementsByTagNameNS('DAV:', k)[0]; return x ? str(x.textContent).trim() : ''; };
        const href = val('href').replace(/^https?:\/\/[^/]+/i, '');
        const segs = href.split('/'), at = dec(bp).split('/');       // a server may spell the same folder in another way (@ as %40)
        if (!at.every((x, i) => i < segs.length && dec(segs[i]) === x) || dec(href).split('/').includes('..')) continue;
        const folder = n.getElementsByTagNameNS('DAV:', 'collection').length > 0;
        let p = '/' + segs.slice(at.length).join('/');
        if (folder && !p.endsWith('/')) p += '/';
        const ln = parse(bs + p, [], d.url);
        const it = {name: plain(p.replace(/\/+$/, '').split('/').pop()), size: Number(val('getcontentlength')) || 0, mime: val('getcontenttype'), folder, link: ln};
        if (bare(p) === bare(l.id)) me = it; else rows.push(it);
      }
      if (!me) throw err('gone');
      return [me, rows];
    }
    const pdrow = (f) => ({name: str(f.name || f.id), size: Number(f.size) || 0, mime: str(f.mime_type), folder: false, link: parse('https://pixeldrain.com/u/' + f.id)});
    async function info(l, signal) {
      const d = l.drive;
      if (d === 'gdrive') {
        let it = gitem(await gget(l, signal), l.rkey);
        if (it.link && it.link.id !== l.id) {                 // a shortcut: what it points at, one step
          const f = await gget(it.link, signal);
          if (f.shortcutDetails) throw err('gone');
          it = gitem(f, it.link.rkey);
        }
        if (!it.link) throw err('not_video');
        return it;
      }
      if (d === 'yandex') return yitem(l, await yask(l, '', {limit: '1'}, signal), true);
      if (d === 'pixeldrain' && l.kind === 'file') return Object.assign(pdrow(await json(d, 'https://pixeldrain.com/api/file/' + l.id + '/info', {signal})), {link: l});
      if (d === 'dav') return (await propfind(l, signal))[0];
      return {name: l.name || '', size: 0, mime: '', folder: l.kind === 'folder', link: l};
    }
    async function page(l, pg, signal) {
      const d = l.drive;
      if (d === 'gdrive') {
        const j = await gask(l, G + '?' + new URLSearchParams(Object.assign({q: "'" + l.id + "' in parents and trashed=false", pageSize: '200', fields: 'nextPageToken,files(' + GF + ')',
          supportsAllDrives: 'true', includeItemsFromAllDrives: 'true'}, pg ? {pageToken: pg} : {})), signal);
        return [(j.files || []).map((f) => gitem(f)), j.nextPageToken];
      }
      if (d === 'yandex') {
        const at = Number(pg) || 0, j = await yask(l, '', {limit: '200', offset: String(at)}, signal), e = j._embedded || {};
        if (j.type !== 'dir') return [[yitem(l, j, true)], null];
        return [(e.items || []).map((x) => yitem(l, x, false)), at + 200 < (Number(e.total) || 0) ? at + 200 : null];
      }
      if (d === 'pixeldrain') return [((await json(d, 'https://pixeldrain.com/api/list/' + l.id, {signal})).files || []).map(pdrow), null];
      if (d === 'dav') { const [me, rows] = await propfind(l, signal); return [me.folder ? rows : [me], null]; }
      throw err(level(l, 'web', have()).need || 'page', l);
    }
    // the folders and videos of a folder, in reading order; deep = the videos of its sub-folders too (3 levels)
    async function list(l, deep, signal) {
      if (l.kind === 'file') {
        const it = await info(l, signal);
        if (!it.folder) return [Object.assign({dir: ''}, it)];
        l = it.link;
      }
      const out = [], seen = new Set();
      let calls = 0;
      const walk = async (ln, depth, where) => {
        if (seen.has(keyOf(ln))) return;                       // a shortcut that points back
        seen.add(keyOf(ln));
        let rows = [], pg = null;
        while (calls < MAX_CALLS && out.length + rows.length < MAX_ITEMS) {
          calls++;
          const [got, next] = await page(ln, pg, signal);
          rows = rows.concat(got.filter((x) => x.link && (x.folder || VIDEO.test(x.name) || x.mime.startsWith('video/'))));
          pg = next;
          if (!pg) break;
        }
        rows.sort((a, b) => (a.folder ? 0 : 1) - (b.folder ? 0 : 1) || natural(a.name, b.name));
        for (const x of rows) {
          if (x.folder && deep) { if (depth < MAX_DEPTH) await walk(x.link, depth + 1, (where + '/' + x.name).replace(/^\//, '')); } else if (out.length < MAX_ITEMS) out.push(Object.assign({dir: where}, x));
        }
      };
      await walk(l, 1, '');
      return out;
    }
    async function media(it, signal) {
      const l = it.link, d = l.drive;
      if (d === 'gdrive') return [G + '/' + l.id + '?alt=media&supportsAllDrives=true', ghead(l)];
      if (d === 'dropbox') return [l.url + (l.url.includes('?') ? '&' : '?') + 'raw=1', null];
      if (d === 'yandex') return [str((await yask(l, '/download', {}, signal)).href), null];
      if (d === 'pixeldrain') return ['https://pixeldrain.com/api/file/' + l.id, null];
      if (d === 'dav') return [str((have().dav || {}).url).replace(/\/+$/, '') + l.id, davHead()];
      throw err('page', l);
    }
    // two bytes are asked for before the player gets the address. A file host that lets no page read it (no CORS)
    // answers nothing here: the <video> then finds out by itself -> {size, seek: true | false | null = not known}
    async function check(drive, url, head, signal) {
      let r;
      const take = async (x) => {                              // the answer of a host that ignores Range is never read to its end
        const page = (x.status !== 200 && x.status !== 206) || /^(text\/html|application\/json)/i.test(x.headers.get('content-type') || '');
        if (page) return {page, text: await x.text().catch(() => '')};
        try { if (x.body && x.body.cancel) Promise.resolve(x.body.cancel()).catch(() => 0); } catch (e) { /* done */ }
        return {};
      };
      try { r = await ask(drive, url, {headers: Object.assign({Range: 'bytes=0-1'}, head || {}), secret: !!head, signal, ms: 8000, take}); } catch (e) {
        if (head || e.why === 'foreign' || (signal && signal.aborted)) throw e;
        return {size: 0, seek: null};
      }
      if (r.body.page) throw err(errOf(drive, r.status, r.body.text));
      const m = /\/(\d+)$/.exec(r.headers.get('content-range') || '');
      // (a page may see a 206 without being allowed to read its Content-Range)
      return {size: m ? +m[1] : r.status === 200 ? Number(r.headers.get('content-length')) || 0 : 0, seek: r.status === 206};
    }
    // -> {url, name, size, mime} | {read(start, end), name, size, mime} (a key goes with every read) | {embed} | {folder: link}
    async function open(l, want, signal, bare) {
      const h = bare || have(), lv = level(l, 'web', h);
      const embed = () => ({embed: {kind: l.drive, id: l.drive === 'mega' ? l.id + '#' + l.key : l.id + (l.rkey ? '/' + l.rkey : '')}, name: l.name || ''});
      if (lv.mode === 'rd') {
        try { return await h.rd.unrestrict(l.url, signal); } catch (e) { if (level(l, 'web', Object.assign({}, h, {rd: null})).mode === 'embed') return embed(); throw err('rd_refused', l); }
      }
      if (lv.mode === 'embed') return embed();
      if (lv.mode !== 'direct') throw err(lv.need || 'page', l);
      let it;
      try { it = await info(l, signal); } catch (e) {          // Google does not take the key / the sign-in: what works without one
        const less = Object.assign({}, h, {gkey: '', gtoken: ''});
        if (l.drive !== 'gdrive' || bare || !/^(key|signin)$/.test(e.why) || !/^(rd|embed)$/.test(level(l, 'web', less).mode)) throw e;
        return open(l, want, signal, less);
      }
      if (it.folder) {
        const ep = !!want && want.episode != null, one = pick(await list(it.link, ep, signal), want, it.name);
        if (!one && ep) throw err('noepisode', l);
        if (!one) return {folder: it.link, name: it.name};
        it = one;
      }
      if (OTHER.test(it.name) && !it.mime.startsWith('video/')) throw err('not_video', l);
      const d = it.link.drive, [url, head] = await media(it, signal), c = await check(d, url, head, signal);
      const size = c.size || it.size, out = {name: it.name, size, mime: it.mime.startsWith('video/') ? it.mime : '', seek: c.seek, link: it.link};
      if (!head) return Object.assign(out, {url});
      if (!size || !c.seek) throw err('network', l);
      out.read = async (a, b) => {
        const r = await ask(d, url, {headers: Object.assign({Range: 'bytes=' + a + '-' + b}, head), secret: true, ms: 30000, take: (x) => (x.status === 206 ? x.arrayBuffer() : x.status >= 400 ? x.text() : '')});
        if (r.status !== 206) throw err(errOf(d, r.status, r.body));
        return new Uint8Array(r.body);
      };
      return out;
    }
    return {info, list, open, check, media};
  }

  const core = {NAMES, FEED, PAGE, str, err, split, parse, isShort, keyOf, numOf, rdOk, level, errOf, linksIn, candsOf, sizeIn, fit, seOf, pick, natural, client};
  if (typeof module === 'object' && module.exports) { module.exports = core; return; }
  root.TNDrives = core;
  const TN = root.TN;
  if (!TN || !TN.i18n || !TN.registerPage) return;

  // ------------------------------------------------------------ the page side
  const T = {
    drv_gone: ['הקובץ הוסר או שהקישור פג', 'The file was removed or the link expired', 'Файл удалён или срок ссылки истёк'],
    drv_noaccess: ['הקובץ הוסר, או שהוא פרטי ובעליו לא נתן גישה', 'The file was removed, or it is private', 'Файл удалён или закрыт владельцем'],
    drv_private: ['הקובץ פרטי, צריך הרשאה מבעליו', 'The file is private; its owner must give access', 'Файл закрыт, нужен доступ от владельца'],
    drv_password: ['הקישור מוגן בסיסמה', 'The link has a password', 'Ссылка защищена паролем'],
    drv_quota: ['מכסת ההורדות של הקובץ נגמרה; נסו מאוחר יותר', 'The drive\'s download limit was reached; try later', 'Лимит скачивания исчерпан, попробуйте позже'],
    drv_captcha: ['הכונן מבקש אימות בדף שלו', 'The drive asks for a check on its own page', 'Диск просит проверку на своей странице'],
    drv_hotlink: ['הכונן דורש מנוי לניגון מחוץ לאתר שלו', 'The drive needs a paid plan to play outside its site', 'Для просмотра вне сайта нужен платный тариф'],
    drv_key: ['צריך מפתח Google משלכם (חינם) עם Drive API', 'Needs your own free Google key with Drive API on', 'Нужен свой бесплатный ключ Google с Drive API'],
    drv_signin: ['הכונן דורש כניסה לחשבון; עדיין לא נתמך כאן', 'The drive needs a sign-in, not supported here yet', 'Диск требует входа, здесь пока не поддерживается'],
    drv_rd: ['הקובץ מתנגן כאן רק עם חשבון Real-Debrid שלכם', 'Plays here only with your own Real-Debrid account', 'Здесь играет только с вашим Real-Debrid'],
    drv_rd_refused: ['Real-Debrid לא קיבל את הקישור', 'Real-Debrid did not accept the link', 'Real-Debrid не принял ссылку'],
    drv_page: ['הכונן הזה מתנגן רק בדף שלו. אפשר להעתיק את הקישור.', 'This drive plays only on its own page. The link can be copied.', 'Этот диск играет только на своей странице. Ссылку можно скопировать.'],
    drv_short: ['קישור מקוצר לא נפתח מטעמי בטיחות', 'A shortened link is not opened, for safety', 'Сокращённая ссылка не открывается из соображений безопасности'],
    drv_unknown: ['הקישור הזה לא מוכר', 'This link is not known', 'Эта ссылка не распознана'],
    drv_not_video: ['זה לא קובץ וידאו', 'This is not a video file', 'Это не видеофайл'],
    drv_noepisode: ['הפרק הזה לא נמצא בתיקייה', 'This episode is not in the folder', 'Этой серии нет в папке'],
    drv_foreign: ['הקישור מוביל לכתובת שאינה של הכונן ולכן לא נפתח', 'The link leads away from the drive\'s own site and was not opened', 'Ссылка ведёт не на сайт диска и не открыта'],
    drv_network: ['אין תשובה מהכונן', 'The drive does not answer', 'Диск не отвечает'],
    drv_empty: ['אין סרטונים בתיקייה', 'No videos in this folder', 'В папке нет видео'],
    src_why_drive: ['הוסר או פרטי', 'removed or private', 'удалён или закрыт'],
    drv_title: ['כונני ענן', 'Cloud drives', 'Облачные диски'],
    drv_hint: ['מדביקים קישור לקובץ או לתיקייה: Google Drive, Dropbox, MEGA, Yandex Disk, Pixeldrain ועוד.', 'Paste a link to a file or a folder: Google Drive, Dropbox, MEGA, Yandex Disk, Pixeldrain and more.',
      'Вставьте ссылку на файл или папку: Google Drive, Dropbox, MEGA, Yandex Disk, Pixeldrain и другие.'],
    drv_open: ['פתיחה', 'Open', 'Открыть'], drv_play: ['נגן', 'Play', 'Смотреть'], drv_wait: ['רגע...', 'One moment...', 'Минутку...'],
    drv_copy: ['העתקת קישור', 'Copy link', 'Копировать ссылку'], drv_copied: ['הקישור הועתק', 'Link copied', 'Ссылка скопирована'],
    drv_acc: ['החשבונות שלי', 'My accounts', 'Мои аккаунты'], drv_folder: ['תיקייה', 'Folder', 'Папка'], drv_seen: ['נצפה', 'Watched', 'Просмотрено'],
    drv_gkey: ['מפתח Google API משלכם (Drive API מופעל): תיקיות וקבצים ציבוריים בנגן של האפליקציה', 'Your own Google API key (Drive API on): public folders and files in the app\'s own player',
      'Свой ключ Google API (Drive API включён): открытые папки и файлы в плеере приложения'],
    drv_dav: ['WebDAV / Nextcloud שלי (השרת צריך לאפשר גישה מדפדפן, CORS)', 'My WebDAV / Nextcloud (the server must allow browsers, CORS)', 'Мой WebDAV / Nextcloud (сервер должен разрешать браузер, CORS)'],
    drv_dav_url: ['כתובת https', 'https address', 'Адрес https'], drv_user: ['שם משתמש', 'User name', 'Имя пользователя'], drv_pass: ['סיסמה', 'Password', 'Пароль'],
    drv_save: ['שמירה', 'Save', 'Сохранить'], drv_del: ['מחיקה', 'Delete', 'Удалить'], drv_kept: ['שמור במכשיר', 'kept on this device', 'сохранено на устройстве'],
    drv_bad: ['הכתובת לא תקינה (https בלבד)', 'Not a valid address (https only)', 'Неверный адрес (только https)'], drv_badkey: ['זה לא נראה כמו מפתח', 'This does not look like a key', 'Это не похоже на ключ'],
    drv_how: ['איך? (הסבר וקישורים)', 'How? (steps and links)', 'Как? (шаги и ссылки)'],
    drv_paste_gives: ['מה זה נותן: מנגן בנגן של האפליקציה קובץ או תיקייה שמישהו שיתף איתכם בענן, בלי להוריד אותם.', 'What it gives: plays, in the app\'s own player, a file or folder someone shared from a cloud drive, with no download.', 'Что это даёт: воспроизводит в плеере приложения файл или папку, которыми поделились в облаке, без скачивания.'],
    drv_paste_1: ['בכונן עצמו (אתר או אפליקציה) לוחצים על "שיתוף" ובוחרים "כל מי שיש לו את הקישור" (צפייה בלבד מספיקה).', 'In the drive itself (site or app) press "Share" and choose "Anyone with the link" (view only is enough).', 'В самом облаке (сайт или приложение) нажмите «Поделиться» и выберите «Все, у кого есть ссылка» (достаточно просмотра).'],
    drv_paste_2: ['מעתיקים את הקישור, מדביקים אותו בתיבה שלמעלה ולוחצים "פתיחה".', 'Copy the link, paste it in the box above and press "Open".', 'Скопируйте ссылку, вставьте её в поле выше и нажмите «Открыть».'],
    drv_paste_3: ['קישור לתיקייה פותח רשימת סרטונים; קישור לקובץ מתנגן מיד. קישור פרטי, מוגן בסיסמה או שהמכסה שלו נגמרה לא יעבוד, והאפליקציה תסביר למה.', 'A folder link opens a list of videos; a file link plays at once. A private, password-protected or over-quota link will not work, and the app says why.', 'Ссылка на папку открывает список видео, на файл - сразу воспроизводит. Закрытая, защищённая паролем или исчерпавшая лимит ссылка не сработает, и приложение скажет почему.'],
    drv_paste_sites: ['אתרי הכוננים:', 'Drive sites:', 'Сайты облаков:'],
    drv_gkey_gives: ['מה זה נותן: מאפשר לאפליקציה לעבור על תיקיות וקבצים ציבוריים של Google Drive ולנגן אותם בנגן שלה. חינמי, ורק לקבצים ציבוריים (לא לקבצים הפרטיים שלכם).', 'What it gives: lets the app browse public Google Drive folders and files and play them in its own player. Free, and for public files only (not your private files).', 'Что это даёт: приложение сможет просматривать открытые папки и файлы Google Drive и играть их в своём плеере. Бесплатно и только для открытых файлов (не для ваших личных).'],
    drv_gkey_1: ['פותחים את "הפעלת Drive API" (למטה) עם חשבון Google, יוצרים פרויקט אם אין, ולוחצים {Enable}.', 'Open "Enable Drive API" (below) with a Google account, create a project if you have none, and press {Enable}.', 'Откройте «Включить Drive API» (ниже) с аккаунтом Google, создайте проект, если его нет, и нажмите {Enable}.'],
    drv_gkey_2: ['פותחים את "יצירת מפתח", לוחצים {Create credentials} ובוחרים {API key}.', 'Open "Create a key", press {Create credentials} and choose {API key}.', 'Откройте «Создать ключ», нажмите {Create credentials} и выберите {API key}.'],
    drv_gkey_3: ['מגבילים את המפתח: ב-{API restrictions} בוחרים {Restrict key} ומסמנים רק {Google Drive API}. את {Application restrictions} משאירים על {None}: האפליקציה לא שולחת את כתובת האתר, ולכן הגבלת אתרים תחסום אותה.', 'Restrict the key: under {API restrictions} choose {Restrict key} and tick only {Google Drive API}. Leave {Application restrictions} on {None}: the app does not send the site address, so a website restriction would block it.', 'Ограничьте ключ: в {API restrictions} выберите {Restrict key} и отметьте только {Google Drive API}. {Application restrictions} оставьте {None}: приложение не передаёт адрес сайта, и ограничение по сайтам его заблокирует.'],
    drv_gkey_4: ['מעתיקים את המפתח, מדביקים בשדה למעלה ולוחצים "שמירה". הוא נשמר רק במכשיר הזה.', 'Copy the key, paste it in the field above and press "Save". It is kept only on this device.', 'Скопируйте ключ, вставьте в поле выше и нажмите «Сохранить». Он хранится только на этом устройстве.'],
    drv_gkey_l1: ['הפעלת Drive API', 'Enable Drive API', 'Включить Drive API'], drv_gkey_l2: ['יצירת מפתח (Credentials)', 'Create a key (Credentials)', 'Создать ключ (Credentials)'], drv_gkey_l3: ['מדריך של Google למפתחות', 'Google\'s guide to API keys', 'Руководство Google по ключам'],
    drv_dav_gives: ['מה זה נותן: מנגן קבצים מהשרת הפרטי שלכם (Nextcloud, ownCloud או כל שרת WebDAV) ישר בנגן של האפליקציה, בלי להעביר אותם דרך צד שלישי.', 'What it gives: plays files from your own server (Nextcloud, ownCloud or any WebDAV server) straight in the app\'s player, through no third party.', 'Что это даёт: играет файлы с вашего сервера (Nextcloud, ownCloud или любой WebDAV) прямо в плеере приложения, без посредников.'],
    drv_dav_1: ['ב-Nextcloud: במסך הקבצים לוחצים על "הגדרות קבצים" (בפינה התחתונה) ומעתיקים את כתובת ה-WebDAV. התבנית: {https://SERVER/remote.php/dav/files/USER/}', 'In Nextcloud: in Files press "Files settings" (bottom corner) and copy the WebDAV address. The format: {https://SERVER/remote.php/dav/files/USER/}', 'В Nextcloud: в «Файлах» нажмите «Настройки файлов» (в нижнем углу) и скопируйте адрес WebDAV. Формат: {https://SERVER/remote.php/dav/files/USER/}'],
    drv_dav_2: ['במקום הסיסמה הרגילה יוצרים "סיסמת אפליקציה": בהגדרות האישיות פותחים "אבטחה", ובסעיף {Devices & sessions} לוחצים {Create new app password}. אפשר לבטל אותה בכל רגע בלי לשנות את הסיסמה שלכם.', 'Instead of your normal password make an "app password": in your personal settings open "Security", and under {Devices & sessions} press {Create new app password}. You can revoke it at any time without changing your own password.', 'Вместо обычного пароля создайте «пароль приложения»: в личных настройках откройте «Безопасность» и в разделе {Devices & sessions} нажмите {Create new app password}. Его можно отозвать в любой момент, не меняя свой пароль.'],
    drv_dav_3: ['הדפדפן חוסם גישה בין אתרים, לכן השרת (או ה-reverse proxy שלפניו) צריך לאשר את האפליקציה ב-CORS, גם בתשובה לבקשת {OPTIONS}: {Access-Control-Allow-Origin: https://bennymat93.github.io} {Access-Control-Allow-Methods: GET, PROPFIND, OPTIONS} {Access-Control-Allow-Headers: Authorization, Depth, Range} בלי זה תופיע שגיאת רשת.', 'The browser blocks cross-site access, so the server (or the reverse proxy in front of it) must allow the app with CORS, also when answering the {OPTIONS} request: {Access-Control-Allow-Origin: https://bennymat93.github.io} {Access-Control-Allow-Methods: GET, PROPFIND, OPTIONS} {Access-Control-Allow-Headers: Authorization, Depth, Range} Without it you get a network error.', 'Браузер блокирует доступ между сайтами, поэтому сервер (или reverse proxy перед ним) должен разрешить приложение через CORS, в том числе в ответе на запрос {OPTIONS}: {Access-Control-Allow-Origin: https://bennymat93.github.io} {Access-Control-Allow-Methods: GET, PROPFIND, OPTIONS} {Access-Control-Allow-Headers: Authorization, Depth, Range} Без этого будет сетевая ошибка.'],
    drv_dav_4: ['מדביקים את הכתובת (https בלבד), שם משתמש וסיסמת האפליקציה, ולוחצים "שמירה". אחר כך "הקבצים שלי" פותח את השרת.', 'Paste the address (https only), the user name and the app password, and press "Save". Then "My files" opens your server.', 'Вставьте адрес (только https), имя пользователя и пароль приложения и нажмите «Сохранить». Затем «Мои файлы» откроет сервер.'],
    drv_dav_l1: ['Nextcloud: גישה דרך WebDAV', 'Nextcloud: access over WebDAV', 'Nextcloud: доступ по WebDAV'], drv_dav_l2: ['Nextcloud: סיסמאות אפליקציה', 'Nextcloud: app passwords', 'Nextcloud: пароли приложений'], drv_dav_l3: ['מהו CORS (MDN)', 'What CORS is (MDN)', 'Что такое CORS (MDN)'],
    drv_browse: ['הקבצים שלי', 'My files', 'Мои файлы'],
    drv_gin: ['כניסה עם Google (קריאה בלבד)', 'Sign in with Google (read only)', 'Войти через Google (только чтение)'], drv_gin_no: ['הכניסה לא הושלמה', 'The sign-in was not completed', 'Вход не завершён'],
  };
  const texts = (i) => Object.keys(T).reduce((o, k) => { o[k] = T[k][i]; return o; }, {});
  TN.i18n.add({he: texts(0), en: texts(1), ru: texts(2)});
  const t = TN.t, S = TN.settings, get = (k) => str(S.get(k, '')).trim();
  // Google, read only, apart from the backup sign-in of gdrive.js: shown only when an OAuth client made for the scope
  // drive.readonly is set (setting gdrive_read_client). The token lives in this page's memory only
  let gtok = null;
  const readClient = () => { const v = get('gdrive_read_client'); return /^[0-9]{6,}-[a-z0-9]{8,}\.apps\.googleusercontent\.com$/.test(v) ? v : ''; };
  function googleIn() {
    return new Promise((ok, no) => {
      const state = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
      const back = new URL('gdrive_cb.html', location.href.split('#')[0].split('?')[0]).href;
      const consent = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({client_id: readClient(), redirect_uri: back, response_type: 'token',
        scope: 'https://www.googleapis.com/auth/drive.readonly', state, prompt: 'select_account'});
      const w = window.open(consent, 'tn_gdrive_read', 'width=520,height=680');
      if (!w) return no(new Error('popup'));
      let iv = 0;
      const got = (e) => {
        if (e.origin !== location.origin || !e.data || e.data.type !== 'tn_gdrive' || e.data.state !== state) return;
        end();
        if (!e.data.token) return no(new Error('denied'));
        gtok = {token: str(e.data.token), until: Date.now() + (Number(e.data.expires) || 3600) * 1000 - 60000};
        ok();
      };
      const end = () => { window.removeEventListener('message', got); clearInterval(iv); };
      window.addEventListener('message', got);
      iv = setInterval(() => { if (w.closed) { clearInterval(iv); setTimeout(() => { end(); no(new Error('closed')); }, 600); } }, 700);
    });
  }
  const have = () => ({gkey: get('gdrive_key'), gtoken: gtok && gtok.until > Date.now() ? gtok.token : '', dav: {url: get('dav_url'), user: get('dav_user'), pass: str(S.get('dav_pass', ''))},
    rd: TN.get('rd_token', '') ? {unrestrict: async (url, signal) => (await TN.provider('rd')).link(url, signal)} : null});
  const C = client(have, (u, o) => fetch(u, o));
  const mine = (url) => parse(url, [], get('dav_url'));
  const linkOf = (x) => (x && typeof x === 'object' ? (x.drive && typeof x.drive === 'object' ? x.drive : x.url ? x : null) : mine(x));
  const why = (e) => t('drv_' + ((e && e.why) || 'network'));
  const home = () => TN.go(TN.link('drives'));
  const copyBtn = (url) => TN.button('btn ghost', t('drv_copy'), async (e) => {
    try { await navigator.clipboard.writeText(url); if (e && e.target) e.target.textContent = t('drv_copied'); } catch (er) { window.prompt(t('drv_copy'), url); }
  });
  function say(l, name, e) {                     // why it does not play; the link can be copied, nothing opens by itself (R3)
    TN.modal(`<div class="detail one"><div><h3 dir="auto">${TN.esc(name || (l && NAMES[l.drive]) || '')}</h3><p class="msg" role="status">${TN.esc(why(e))}</p><div class="links" id="drv_acts"></div></div></div>`);
    const a = document.getElementById('drv_acts');
    if (!a || !l) return;
    if (e && e.why === 'key') a.append(TN.button('btn', t('drv_acc'), () => { TN.closeModal(); home(); }));
    a.append(copyBtn(l.url));
  }
  // the link -> what the player takes: {url, mime, size, name} | {embed} | {folder}. A file that needs a key is read
  // through the page's stream proxy (the key never joins an address)
  let last = null;
  async function open(x, want, signal) {
    const l = linkOf(x);
    if (!l) throw err(isShort(x) ? 'short' : 'unknown');
    const got = await C.open(l, want, signal);
    if (!got.read) return got;
    const tp = await TN.provider('tgplay'), mime = /\.mkv$/i.test(got.name) || /matroska/i.test(got.mime) ? 'video/webm' : got.mime || 'video/mp4';
    const h = await tp.openSource({size: got.size, mime, name: got.name, readPart: (i, part) => (i * part >= got.size ? Promise.resolve(new Uint8Array(0)) : got.read(i * part, Math.min(got.size, (i + 1) * part) - 1))});
    if (last && tp.close) tp.close(last);
    last = h.key;
    return {url: h.url, mime, size: got.size, name: got.name, link: got.link};
  }
  // what a history row needs to open the link again (this browser only)
  const RECENT = 'drv_recent', histKey = (l) => 'drv:' + numOf(keyOf(l));
  function note(l, name) {
    const all = TN.get(RECENT, {}) || {}, k = histKey(l);
    all[k] = {u: l.url, n: str(name).slice(0, 160), f: l.kind, at: Date.now()};
    const ks = Object.keys(all);
    if (ks.length > 100) ks.sort((a, b) => all[a].at - all[b].at).slice(0, ks.length - 100).forEach((x) => delete all[x]);
    TN.put(RECENT, all);
    return k;
  }
  const again = (u, kind) => { const l = mine(u); return l && Object.assign(l, kind ? {kind} : {}); };
  if (TN.addHistoryHandler) {
    TN.addHistoryHandler((h) => { const r = /^drv:\d+$/.test(str(h && h.key)) && (TN.get(RECENT, {}) || {})[h.key]; if (!r) return false; play(again(r.u, r.f), {name: r.n}); return true; });
  }
  // the sheet is closed and its history entry is really gone: a Back still on its way would close the player that opens now
  const shut = () => new Promise((ok) => {
    const done = () => { window.removeEventListener('popstate', done); setTimeout(ok, 0); }, wait = !!(history.state && history.state.sheet);
    if (wait) { window.addEventListener('popstate', done); setTimeout(done, 600); }
    TN.closeModal();
    if (!wait) ok();
  });
  // o = {name, rows: the folder's files in order, at, back}
  async function play(x, o) {
    o = o || {};
    const l = linkOf(x);
    if (!l) return say(null, o.name, err(isShort(x) ? 'short' : 'unknown'));
    if (l.kind === 'folder') return TN.go(TN.link('drives', {u: l.url}));
    TN.modal(`<div class="detail one"><div><p class="msg" id="drv_wait" role="status">${TN.esc(t('drv_wait'))}</p></div></div>`);
    let got;
    try { got = await open(l); } catch (e) { if (document.getElementById('drv_wait')) say(l, o.name, e); return; }
    if (!document.getElementById('drv_wait')) return;           // the viewer went back meanwhile
    await shut();
    if (got.folder) return TN.go(TN.link('drives', {u: got.folder.url}));
    const pl = await TN.provider('player'), name = o.name || got.name || l.name || NAMES[l.drive], key = note(l, name), nx = o.rows && o.rows[o.at + 1], se = seOf(name);
    return pl.open({url: got.url || '', embed: got.embed, mime: got.mime || '', size: got.size || 0, title: name, sub: NAMES[l.drive], release: got.name || name, resumeKey: key,
      meta: Object.assign({type: se[1] === null ? 'movie' : 'tv', title: name, release: got.name || name}, se[1] === null ? {} : {season: se[0] || 1, episode: se[1]}),
      history: {key, label: name, thumb: '', plot: NAMES[l.drive], play: ''}, back: o.back || (() => { if (TN.closeModal) TN.closeModal(); }),
      next: nx ? async () => ({type: 'tv', title: nx.name, season: seOf(nx.name)[0] || 1, episode: seOf(nx.name)[1] || o.at + 2, resumeKey: histKey(nx.link),
        drvOpen: () => play(nx.link, Object.assign({}, o, {name: nx.name, at: o.at + 1}))}) : null});
  }
  // the background test of a listed row (sources.js testRow): the drive's own description, two bytes for Dropbox. One at
  // a time, 1.2 s apart; a drive that says "too much" rests for ten minutes, and that says nothing about one link
  const quiet = {};
  let line = Promise.resolve();
  function probe(l, signal) {
    const skip = () => (signal && signal.aborted) || quiet[l.drive] > Date.now() || level(l, 'web', have()).mode !== 'direct';
    if (skip()) return Promise.resolve({ok: null, soft: true});              // nothing is asked: nobody waits for it
    let asked = false;
    const run = async () => {
      if (skip()) return {ok: null, soft: true};
      asked = true;
      try {
        if (l.drive === 'dropbox') { const [u] = await C.media({link: l}), c = await C.check('dropbox', u, null, signal); return c.seek === null ? {ok: null, soft: true} : {ok: true, at: Date.now()}; }
        await C.info(l, signal);
        return {ok: true, at: Date.now()};
      } catch (e) {
        if (/^(gone|noaccess|private|password|hotlink|not_video)$/.test(e.why || '')) return {ok: false, status: 0, why: 'drive', at: Date.now()};
        if (!(signal && signal.aborted)) quiet[l.drive] = Date.now() + 600000;
        return {ok: null, soft: true};
      }
    };
    const mine2 = line.then(run);
    line = mine2.then(() => new Promise((r) => setTimeout(r, asked ? 1200 : 0)));
    return mine2;
  }
  const list = (x, deep, signal) => { const l = linkOf(x); return l ? C.list(l, deep, signal) : Promise.reject(err('unknown')); };
  // the forms leads list (tgforms.js): a link -> {open} that plays it here, or null when it is no drive link
  const fromLink = (url, o) => { const l = linkOf(url); return l ? {link: l, open: () => play(l, {name: (o && o.title) || ''})} : null; };
  TN.registerProvider('drives', {kinds: ['service'], label: 'Cloud drives', parse: mine, linkOf, fromLink, NAMES, level: (l) => level(l, 'web', have()), open, list, play, probe, say, why, fit,
    candsOf: (a, b, c, m) => candsOf(a, b, c, m, [], get('dav_url'))});

  // ------------------------------------------------------------ the page: paste a link, a folder as a list, own accounts
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const sizeText = (n) => (n >= 1073741824 ? (n / 1073741824).toFixed(1) + ' GB' : n ? Math.max(1, Math.round(n / 1048576)) + ' MB' : '');
  function field(label, type, ph) {
    const i = el('input'); i.type = type; i.autocomplete = 'off'; i.spellcheck = false; i.dir = 'ltr'; i.placeholder = ph || label; i.setAttribute('aria-label', label);
    return i;
  }
  async function folderPage(l, view, msg, ctx) {
    const acts = el('div', 'links');
    acts.append(copyBtn(l.url));
    view.append(acts);
    if (l.kind !== 'folder') return acts.prepend(TN.button('btn', t('drv_play'), () => play(l, {name: l.name})));
    const lv = level(l, 'web', have());
    if (lv.mode !== 'direct') { msg.textContent = why(err(lv.need || 'page')); if (lv.need === 'key') acts.prepend(TN.button('btn', t('drv_acc'), home)); return; }
    msg.textContent = t('drv_wait');
    let rows;
    try { rows = await C.list(l, false); } catch (e) { if (ctx.current()) msg.textContent = why(e); return; }
    if (!ctx.current()) return;
    msg.textContent = rows.length ? '' : t('drv_empty');
    const box = el('div', 'hlist'), vids = rows.filter((x) => !x.folder), hist = new Set((TN.store && TN.store.history ? TN.store.history() : []).map((h) => h && h.key));
    for (const x of rows) {
      const b = el('button', 'hrow'), nm = el('span', 't', x.name);
      nm.dir = 'auto';
      b.append(nm, el('small', '', x.folder ? t('drv_folder') : [sizeText(x.size), hist.has(histKey(x.link)) ? t('drv_seen') : ''].filter(Boolean).join(' · ')));
      b.onclick = () => (x.folder ? TN.go(TN.link('drives', {u: x.link.url})) : play(x.link, {name: x.name, rows: vids, at: vids.indexOf(x)}));
      box.append(b);
    }
    view.append(box);
  }
  // a collapsed "how?" block: what it gives, numbered steps, and links that open in a new tab (focusable, so a D-pad reaches them)
  // {..} in a how-to text is a left-to-right piece (a menu name, an address, a header): isolated, so Hebrew does not reorder it
  function rich(box, text) {
    str(text).split(/\{([^}]*)\}/).forEach((x, i) => { if (!x) return; if (i % 2) { const b = el('bdi', x.indexOf(':') > 0 ? 'drv_ltr blk' : 'drv_ltr', x); b.dir = 'ltr'; box.append(b); } else box.append(document.createTextNode(x)); });
    return box;
  }
  function how(gives, steps, links, lead) {
    const d = el('details', 'sv_adv drv_how'), sm = el('summary', '', t('drv_how')), ol = el('ol');
    steps.forEach((k) => ol.append(rich(el('li'), t(k))));
    const ls = el('div', 'links');
    links.forEach((x) => { const a = el('a', 'btn ghost', x[0]); a.href = x[1]; a.target = '_blank'; a.rel = 'noopener noreferrer'; ls.append(a); });
    d.append(sm, el('p', '', t(gives)));
    d.append(ol);
    if (lead) d.append(el('p', 'hint', t(lead)));
    d.append(ls);
    return d;
  }
  const DRIVE_SITES = [['Google Drive', 'https://drive.google.com'], ['Dropbox', 'https://www.dropbox.com'], ['MEGA', 'https://mega.io'], ['Yandex Disk', 'https://disk.yandex.com'], ['Pixeldrain', 'https://pixeldrain.com']];
  async function pageDrives(arg, ctx) {
    const u = new URLSearchParams(str(arg)).get('u') || '', l = u ? mine(u) : null;
    TN.page('drives', l ? NAMES[l.drive] : t('drv_title'));
    const view = TN.view(), msg = el('p', 'msg drv_msg'); msg.setAttribute('role', 'status');
    if (u) {
      view.append(msg);
      if (!l) { msg.textContent = why(err(isShort(u) ? 'short' : 'unknown')); return; }
      return folderPage(l, view, msg, ctx);
    }
    const f = el('form', 'links'), inp = field(t('drv_hint'), 'url', 'https://'), go = el('button', 'btn', t('drv_open'));
    go.type = 'submit'; f.noValidate = true; f.append(inp, go);
    f.onsubmit = (e) => {
      e.preventDefault();
      const v = inp.value.trim(), a = /^[a-z][a-z0-9+.-]*:/i.test(v) ? v : 'https://' + v, x = mine(a);
      if (!v) return;
      if (!x) { msg.textContent = why(err(isShort(a) ? 'short' : 'unknown')); return; }
      play(x);
    };
    view.append(el('p', 'hint', t('drv_hint')), f, msg, how('drv_paste_gives', ['drv_paste_1', 'drv_paste_2', 'drv_paste_3'], DRIVE_SITES, 'drv_paste_sites'), el('h2', '', t('drv_acc')));
    const kf = el('form', 'links'), ki = field('Google API key', 'password', get('gdrive_key') ? t('drv_kept') : 'Google API key'), ks = el('button', 'btn ghost', t('drv_save'));
    ks.type = 'submit'; kf.append(ki, ks);
    kf.onsubmit = (e) => { e.preventDefault(); const v = ki.value.replace(/\s+/g, ''); if (!/^[A-Za-z0-9_.-]{30,200}$/.test(v)) { msg.textContent = t('drv_badkey'); return; } S.set('gdrive_key', v); TN.route(); };
    if (get('gdrive_key')) kf.append(TN.button('btn ghost', t('drv_del'), () => { S.set('gdrive_key', ''); TN.route(); }));
    if (readClient()) kf.append(TN.button('btn ghost', t('drv_gin'), () => googleIn().then(() => { msg.textContent = 'OK'; }, () => { msg.textContent = t('drv_gin_no'); })));
    const df = el('form', 'links'), du = field(t('drv_dav_url'), 'url', 'https://'), dn = field(t('drv_user'), 'text'), dp = field(t('drv_pass'), 'password', str(S.get('dav_pass', '')) ? t('drv_kept') : t('drv_pass')), ds = el('button', 'btn ghost', t('drv_save'));
    du.value = get('dav_url'); dn.value = get('dav_user'); ds.type = 'submit'; df.noValidate = true; df.append(du, dn, dp, ds);
    df.onsubmit = (e) => {
      e.preventDefault();
      const a = du.value.trim().replace(/\/+$/, ''), sp = split(a);
      if (!sp || !/^https:/i.test(a) || sp.rawq || sp.frag || !PAGE.test(sp.path)) { msg.textContent = t('drv_bad'); du.focus(); return; }
      if (a !== get('dav_url') && !dp.value) S.set('dav_pass', '');       // a password belongs to the server it was typed for
      S.set('dav_url', a); S.set('dav_user', dn.value.trim());
      if (dp.value) S.set('dav_pass', dp.value);
      TN.route();
    };
    if (get('dav_url')) {
      df.append(TN.button('btn', t('drv_browse'), () => TN.go(TN.link('drives', {u: get('dav_url') + '/'}))),
        TN.button('btn ghost', t('drv_del'), () => { ['dav_url', 'dav_user', 'dav_pass'].forEach((k) => S.set(k, '')); TN.route(); }));
    }
    view.append(el('p', 'hint', t('drv_gkey')), kf,
      how('drv_gkey_gives', ['drv_gkey_1', 'drv_gkey_2', 'drv_gkey_3', 'drv_gkey_4'], [[t('drv_gkey_l1'), 'https://console.cloud.google.com/apis/library/drive.googleapis.com'],
        [t('drv_gkey_l2'), 'https://console.cloud.google.com/apis/credentials'], [t('drv_gkey_l3'), 'https://cloud.google.com/docs/authentication/api-keys']]),
      el('p', 'hint', t('drv_dav')), df,
      how('drv_dav_gives', ['drv_dav_1', 'drv_dav_2', 'drv_dav_3', 'drv_dav_4'], [[t('drv_dav_l1'), 'https://docs.nextcloud.com/server/latest/user_manual/en/files/access_webdav.html'],
        [t('drv_dav_l2'), 'https://docs.nextcloud.com/server/latest/user_manual/en/session_management.html'], [t('drv_dav_l3'), 'https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS']]));
  }
  TN.registerPage('drives', pageDrives);
})(typeof self !== 'undefined' ? self : globalThis);
