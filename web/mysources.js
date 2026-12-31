'use strict';
// TeleNova V7.1 - "My sources" (מקורות שלי, HANDOFF 4ט2): the one place to add, check, list and manage the owner's
// own sources. Pure engine (detect / parse / deep check / score / counts / registry / migration / search index) plus
// the UI (settings panel, page #/mysources, add window) and the search provider 'mysrc'.
// Boundaries: nothing is bundled or suggested, no indexers; the AI only names / classifies / explains and may suggest a
// corrected FORM of the owner's own input. A low score never blocks adding. Tokens and Xtream passwords live only in
// 'mysrc_tokens' (sealed by name in sync), never inside a list value, never sent to the AI.
// ES2019 (no ?. / ??). Exports self.TNMySrc (and module.exports for Node tests).
(function (root) {
  const TN = root.TN || null;
  const M3 = root.TNM3u || (typeof require === 'function' ? require('./m3ulib.js') : null);   // the playlist / guide reader (m3ulib.js)

  // 9.5: the counting model (srcstat.js) and the check (srcscan.js); in the browser ready() loads them before the first use
  let S = root.TNSrcStat || (typeof require === 'function' ? require('./srcstat.js') : null);
  let X = root.TNSrcScan || (typeof require === 'function' ? require('./srcscan.js') : null);

  // ------------------------------------------------------------------ constants
  const TYPES = ['stremio', 'm3u', 'xtream', 'xmltv', 'tg', 'radio', 'direct', 'dir', 'rss', 'json_catalog', 'json_list',
    'list', 'jellyfin', 'emby', 'plex', 'drive'];
  const Dr = () => root.TNDrives || (typeof require === 'function' ? require('./drives.js') : null);      // V10 DRIVES
  const KINDS = ['movie', 'series', 'live', 'radio', 'other'];
  const CONTENTS = ['movie', 'series', 'live', 'radio', 'mixed'];
  // facade types write to an existing store (so the existing search + Kodi keep working); the rest live in mysrc only
  const FACADE = {stremio: 'sources_addons', m3u: 'iptv_own', xtream: 'iptv_own', xmltv: 'epg_own', tg: 'tg_pins', radio: 'radio_own'};
  // the synced row names the target store logically; each platform maps it (web: FACADE, Kodi: its own files)
  const LOGICAL = {stremio: 'stremio', m3u: 'iptv', xtream: 'iptv', xmltv: 'epg', tg: 'tg', radio: 'radio'};
  const NEEDS_TOKEN = {jellyfin: 'token', emby: 'token', plex: 'token', xtream: 'userpass'};
  const LIM = {dirPages: 60, pageMs: 15000, sample: 100, conc: 6, itemMs: 6000, budgetMs: 90000, fullProbe: 8, rows: 3000, fileBytes: 64 * 1024 * 1024,
    localBytes: 256 * 1024, sniffBytes: 64 * 1024, catalogs: 3, metas: 10, streamsPerTitle: 3, dirDepth: 2, dirLinks: 300};
  const STORE = 'mysrc', TOKENS = 'mysrc_tokens', TOMBS = 'mysrc_tombs';
  const MEDIA_RX = /\.(mp4|mkv|avi|mov|m4v|webm|ts|m2ts|mpg|mpeg|wmv|flv|m3u8|mp3|aac|m4a|flac|ogg|opus|wav)(\?|#|$)/i;
  const AUDIO_RX = /\.(mp3|aac|m4a|flac|ogg|opus|wav)(\?|#|$)/i;

  // ------------------------------------------------------------------ small helpers
  const str = (v) => (v == null ? '' : String(v));
  const clamp01 = (x) => (x > 1 ? 1 : x < 0 || !isFinite(x) ? 0 : x);
  function uid() { return 'ms' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function hostOf(u) { const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(str(u)); return m ? m[1].replace(/^[^@]*@/, '').toLowerCase() : ''; }
  // what may leave the device (AI context, logs): host + path SHAPE only, no query, no userinfo, digits/ids masked
  function redact(u) {
    const s = str(u);
    const m = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]+)([^?#]*)/i.exec(s);
    if (!m) return s.replace(/[?#].*$/, '').slice(0, 80);
    const path = m[3].split('/').map((p) => (/\d{3,}|[A-Za-z0-9_-]{24,}/.test(p) ? '*' : p)).join('/');
    return m[1].toLowerCase() + '://' + m[2].replace(/^[^@]*@/, '').toLowerCase() + path;
  }
  // 9.0.1: what the SCREEN shows of an address: secret query values, user:pass, debrid keys inside a path (Torrentio
  // 'realdebrid=KEY|sort=..') and long key-like path segments become ••••. Pure; the real address is never logged.
  const SECRET_KEYS = 'token|access_token|api_key|apikey|key|password|pass|pwd|secret|auth|username|user|x-plex-token|x-emby-token|realdebrid|alldebrid|premiumize|debridlink|torbox|offcloud|easydebrid|putio|rd|ad|pm|tb|dl';
  const SECRET_KV = new RegExp('((?:^|[?&|/;,])(?:' + SECRET_KEYS + ')=)([^&|/;,#]+)', 'gi');
  const MASK = '••••';
  function maskSecrets(u) {
    let s = str(u).replace(/^([a-z][a-z0-9+.-]*:\/\/)[^@/?#]+@/i, '$1' + MASK + '@');
    s = s.replace(SECRET_KV, (m, k, v) => k + MASK);
    s = s.replace(/(%7C|%3D)([A-Za-z0-9]{20,})/gi, (m, k) => k + MASK);          // url-encoded configs
    return s.replace(/(\/)([A-Za-z0-9_+=.-]{24,})(?=\/|$|\?)/g, (m, sl, seg) => (/^(manifest\.json)$/i.test(seg) || !/\d/.test(seg) ? m : sl + MASK));
  }
  const hasSecrets = (u) => maskSecrets(u) !== str(u);
  function normUrl(u) { return str(u).trim().replace(/^stremio:\/\//i, 'https://').replace(/#.*$/, '').replace(/\/+$/, '').toLowerCase(); }
  function addonBase(u) {
    let s = str(u).trim().replace(/^stremio:\/\//i, 'https://');
    if (!/^https?:\/\//i.test(s)) return '';
    s = s.replace(/[?#].*$/, '').replace(/\/manifest\.json$/i, '').replace(/\/+$/, '');
    return s;
  }
  function firstChars(text, n) { return str(text).replace(/^﻿/, '').slice(0, n || 4096); }

  // ------------------------------------------------------------------ 1. type detection
  // detectInput(text) -> {type, url, name?, user?, pass?, why, needs?, mixed?} from the text alone (no fetch).
  // Returns type '' when the text has to be fetched and sniffed (detectContent).
  function detectInput(raw) {
    const s = str(raw).trim();
    if (!s) return {type: '', why: 'empty'};
    // pasted content (not an address): sniff it directly
    if (/[\n\r]/.test(s) || /^#EXTM3U|^#EXTINF|^<\?xml|^<tv[\s>]|^<rss|^<feed|^[[{]/i.test(s)) {
      const c = detectContent({text: s});
      return Object.assign(c, {text: s, pasted: true});
    }
    let m;
    if ((m = /^@([A-Za-z][A-Za-z0-9_]{3,31})$/.exec(s))) return {type: 'tg', url: 'https://t.me/' + m[1], name: m[1], why: 'tg_at'};
    if ((m = /^(?:https?:\/\/)?(?:t\.me|telegram\.me|telegram\.dog)\/(\+[A-Za-z0-9_-]+|joinchat\/[A-Za-z0-9_-]+|s\/[A-Za-z][A-Za-z0-9_]{3,31}|[A-Za-z][A-Za-z0-9_]{3,31})(?:\/\d+)?\/?$/i.exec(s))) {
      const id = m[1].replace(/^s\//, '');
      return {type: 'tg', url: 'https://t.me/' + id, name: /^\+|^joinchat/.test(id) ? '' : id, invite: /^\+|^joinchat/i.test(id), why: 'tg_link'};
    }
    const dl = Dr() && Dr().parse(/^https?:\/\//i.test(s) ? s : 'https://' + s);
    if (dl && dl.drive !== 'rdhost' && !Dr().FEED.test(dl.name || '') && /^https?:\/\/[^/]+\/(uc|download)\?/i.test(s)) return {type: 'drive', url: s, name: Dr().NAMES[dl.drive], why: 'drive', hint: true};      // a download address: it may be a channel list, the content decides
    if (dl && dl.drive !== 'rdhost' && !Dr().FEED.test(dl.name || '')) return {type: 'drive', url: dl.url, name: dl.name || Dr().NAMES[dl.drive], why: 'drive'};
    if (/^stremio:\/\//i.test(s) || /\/manifest\.json(\?.*)?$/i.test(s)) {
      const base = addonBase(s);
      if (base) return {type: 'stremio', url: base, why: 'manifest'};
    }
    if (!/^https?:\/\//i.test(s)) {
      if (M3.STREAM.test(s)) return {type: 'm3u', url: s, why: 'stream'};      // rtmp / rtsp / udp: the address itself is one live channel (Kodi)
      // no scheme: a home address or a port of its own is http
      if ((m = /^(\d{1,3}(?:\.\d{1,3}){3}|localhost|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})(:\d+)?([/?].*)?$/i.exec(s))) {
        const sc = /^[\d.]+$|^localhost$/i.test(m[1]) || !/^:(443|8443)$/.test(m[2] || ':443') ? 'http' : 'https';
        return Object.assign(detectInput(sc + '://' + s), {fixed: sc});
      }
      return {type: '', why: 'not_url'};
    }
    if (M3.isPortal(s)) return {type: '', url: s, why: 'portal'};
    // the address alone only hints (a stream called ch11.m3u8, a list under /epg/): the content decides when it can be read
    const out = (o) => Object.assign(o, /^http:\/\//i.test(s) ? {mixed: true} : {}, ['m3u', 'xmltv', 'radio', 'direct'].indexOf(o.type) >= 0 && !AUDIO_RX.test(s) &&
      !/\.(m3u|xml|xml\.gz|mp4|mkv|avi|mov|m4v|webm|m2ts|mpg|mpeg|wmv|flv)(\?|$)/i.test(s) ? {hint: true} : {});
    // Xtream: user + password leave the address at once (they go to mysrc_tokens)
    if ((m = /^(https?:\/\/[^/?#]+)(?:\/[^?#]*)?\/(?:get|player_api)\.php\?([^#]*)$/i.exec(s))) {
      const q = {};
      m[2].split('&').forEach((kv) => { const i = kv.indexOf('='); if (i > 0) { try { q[kv.slice(0, i).toLowerCase()] = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, ' ')); } catch (e) { q[kv.slice(0, i).toLowerCase()] = kv.slice(i + 1); } } });
      if (q.username && q.password) return out({type: 'xtream', url: m[1], user: q.username, pass: q.password, why: 'xtream'});
    }
    if (/:32400(\/|$)|\.plex\.direct|app\.plex\.tv/i.test(s)) return out({type: 'plex', url: s.replace(/[?#].*$/, '').replace(/\/web\/.*$/, ''), needs: 'token', why: 'plex'});
    if (/\/emby(\/|$)/i.test(s)) return out({type: 'emby', url: s.replace(/[?#].*$/, '').replace(/\/emby(\/.*)?$/i, '/emby'), needs: 'token', why: 'emby'});
    if (/\/web\/index\.html|\/System\/Info\/Public/i.test(s)) return out({type: 'jellyfin', url: s.replace(/[?#].*$/, '').replace(/\/(web\/index\.html|System\/Info\/Public).*$/i, ''), needs: 'token', why: 'jellyfin'});
    if (/\.(m3u8?)(\?|$)/i.test(s) && !/\/(hls|live|playlist|index|master|chunklist)[^/]*\.m3u8/i.test(s)) return out({type: 'm3u', url: s, why: 'ext_m3u'});
    // a bare .xml is often a podcast / RSS feed: only xmltv / epg / guide names (or .xml.gz) are decided here, the rest are sniffed
    if (/\.xml\.gz(\?|$)|xmltv|epg|guide[^/]*\.xml/i.test(s) && !/\.m3u/i.test(s)) return out({type: 'xmltv', url: s, why: 'ext_xml'});
    if (/\.(rss|atom)(\?|$)|\/feed\/?$|\/rss\/?$/i.test(s)) return out({type: 'rss', url: s, why: 'ext_rss'});
    if (AUDIO_RX.test(s) || /\/(stream|listen|live)(\.mp3|\.aac)?$|icecast|shoutcast|:8000\/|:8080\/stream/i.test(s)) return out({type: 'radio', url: s, why: 'ext_audio'});
    if (MEDIA_RX.test(s)) return out({type: 'direct', url: s, why: 'ext_video'});
    return out({type: '', url: s, why: 'sniff'});   // fetch + detectContent
  }
  // detectContent({text, contentType, status, headers}) -> {type, why, ...} from fetched bytes
  function detectContent(o) {
    const r = detectContent0(o || {});
    const ti = titleOf((o || {}).text);
    if (ti && !r.title) r.title = ti;
    return r;
  }
  function detectContent0(o) {
    const ct = str(o.contentType).toLowerCase();
    const h = o.headers || {};
    const t = firstChars(o.text, LIM.sniffBytes).trim();
    if (o.status === 207) return {type: 'dir', why: 'webdav'};
    if (/^audio\//.test(ct) || h['icy-name'] || h['icy-br'] || h['icy-metaint']) return {type: 'radio', why: 'ct_audio'};
    if (/^video\//.test(ct) || /mpegurl/.test(ct) && /#EXT-X-(TARGETDURATION|STREAM-INF)/.test(t)) return {type: 'direct', why: 'ct_video'};
    if (/^#EXTM3U/i.test(t)) return M3.isHls(t) ? {type: 'direct', why: 'hls'} : {type: 'm3u', why: 'extm3u'};
    if (M3.looksList(t)) return {type: 'm3u', why: 'extinf'};
    if (/^(<\?xml[^>]*>\s*)?(<!DOCTYPE[^>]*>\s*)?<tv[\s>]/i.test(t)) return {type: 'xmltv', why: 'tv_tag'};
    if (/<rss[\s>]|<feed[\s>][^]*xmlns=["']http:\/\/www\.w3\.org\/2005\/Atom/i.test(t)) {
      const audio = /<enclosure[^>]+type=["']audio\//i.test(t);
      return {type: 'rss', podcast: audio, content: audio ? 'radio' : 'mixed', why: 'rss'};
    }
    if (/^[[{]/.test(t)) {
      let j = null;
      try { j = JSON.parse(o.text); } catch (e) { j = null; }
      if (j && !Array.isArray(j) && (Array.isArray(j.streams) || Array.isArray(j.metas))) return {type: 'json_catalog', why: 'json_streams'};
      if (j && !Array.isArray(j) && j.id && Array.isArray(j.resources)) return {type: 'stremio', why: 'json_manifest'};
      if (j && !Array.isArray(j) && j.ProductName && /jellyfin/i.test(j.ProductName)) return {type: 'jellyfin', needs: 'token', why: 'jf_info'};
      const arr = Array.isArray(j) ? j : j && Array.isArray(j.items) ? j.items : null;
      if (arr && arr.length && arr.filter((x) => x && typeof x === 'object' && (x.url || x.link)).length >= Math.min(3, arr.length)) return {type: 'json_list', why: 'json_array'};
      return {type: '', why: 'json_unknown'};
    }
    if (/<html|<!doctype html/i.test(t)) {
      if (/<title>\s*Index of|<h1>\s*Index of/i.test(t)) return {type: 'dir', why: 'index_of'};
      const media = (t.match(/<a\s[^>]*href=["'][^"']+\.(mp4|mkv|avi|mov|m4v|webm|ts|mp3|aac|m4a|flac|ogg)["']/gi) || []).length;
      if (media > 3) return {type: 'dir', why: 'media_links'};
      return {type: '', why: 'web_page'};
    }
    const lines = t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const urls = lines.filter((l) => /^https?:\/\/\S+$/i.test(l));
    if (urls.length && urls.length >= Math.max(1, lines.length * 0.6)) return {type: 'list', why: 'url_lines'};
    return {type: '', why: 'unknown'};
  }

  // ------------------------------------------------------------------ 2. parsing into items {name, url, kind, group}
  function kindOfName(name, url, hint) {
    const n = str(name) + ' ' + str(url);
    if (hint === 'radio' || AUDIO_RX.test(str(url))) return 'radio';
    if (/\/series\/|\bS\d{1,2}\s?E\d{1,3}\b|\b\d{1,2}x\d{2}\b|עונה|פרק\s*\d/i.test(n)) return 'series';
    if (/\/movie\/|\b(19|20)\d{2}\b.*\.(mp4|mkv|avi)|\b(1080p|720p|2160p|BluRay|WEB-?DL|BRRip)\b/i.test(n)) return 'movie';
    if (/\.(m3u8|ts)(\?|$)|\/live\//i.test(str(url))) return 'live';
    return hint && KINDS.indexOf(hint) >= 0 ? hint : 'other';
  }
  // 7.1: a video file is a film or an episode, never 'other' / 'live'
  function videoKind(name, url) { const k = kindOfName(name, url); return k === 'series' ? 'series' : k === 'radio' ? 'radio' : 'movie'; }
  // 7.1: the source's own title (playlist #PLAYLIST / title attr, feed <title>, manifest name) -> '' when none
  function titleOf(text) {
    const t = firstChars(text, LIM.sniffBytes).trim();
    let m;
    if (/^#EXTM3U/i.test(t)) {
      if ((m = /^#PLAYLIST:\s*(.+)$/im.exec(t))) return m[1].trim().slice(0, 120);
      if ((m = /^#EXTM3U[^\n]*?\b(?:title|playlist-name|x-tvg-name)="([^"]+)"/i.exec(t))) return m[1].trim().slice(0, 120);
      return '';
    }
    if (/<rss[\s>]|<feed[\s>]/i.test(t)) {
      const head = t.split(/<(?:item|entry)[\s>]/i)[0];
      m = /<title[^>]*>(?:<!\[CDATA\[)?([^]*?)(?:\]\]>)?<\/title>/i.exec(head);
      return m ? decodeEnt(m[1]).trim().slice(0, 120) : '';
    }
    if (/^\{/.test(t)) { try { const j = JSON.parse(text); return j && typeof j.name === 'string' ? j.name.trim().slice(0, 120) : ''; } catch (e) { return ''; } }
    return '';
  }
  // rows {name, url, kind, group[, logo][, attrs]}, at most LIM.rows (limit: more, for a file's whole list)
  function parseM3u(text, base, limit) {
    return M3.parse(text, base).items.slice(0, limit || LIM.rows).map((c) => {
      const a = c.attrs, url = c.url, typ = a['tvg-type'] || '';
      let kind;
      if (/^movies?$/i.test(typ) || /\/movie\//i.test(url)) kind = 'movie';
      else if (/^series$/i.test(typ) || /\/series\//i.test(url)) kind = 'series';
      else if (/^(true|1|yes)$/i.test(a.radio || '') || /radio/i.test(typ + ' ' + c.group) || AUDIO_RX.test(url)) kind = 'radio';   // 7.1: radio="true" is a station, not Live
      else if (c.dur === -1 || c.dur === 0) kind = /\bS\d{1,2}\s?E\d{1,3}\b/i.test(c.name) ? 'series' : /vod|movie|סרט/i.test(c.group) ? 'movie' : 'live';
      else kind = kindOfName(c.name, url);
      const row = {name: c.name, url, kind, group: c.group}, keep = M3.rowAttrs(a);
      if (a['tvg-logo']) row.logo = a['tvg-logo'];
      if (Object.keys(keep).length) row.attrs = keep;
      return row;
    });
  }
  const countM3u = (text) => M3.parse(text).items.length;
  // the content decides what the address only hinted at; the guess stays when nothing can be read. A live HLS stream
  // becomes a live TV channel (a list of one), a film (#EXT-X-ENDLIST) stays a direct link
  async function sniff(det, get) {
    det = Object.assign({}, det);
    let text, c;
    try { text = await get(det.url); c = detectContent({text}); } catch (e) { return det; }
    if (!c.type) return det;
    Object.assign(det, c);
    if (c.why === 'hls') {
      const v = /#EXT-X-STREAM-INF[^\r\n]*[\r\n]+([^#\r\n]+)/.exec(text);
      if (v) { try { text = await get(new URL(v[1].trim(), det.url).href); } catch (e) { /* the master alone: live */ } }
      if (!/#EXT-X-ENDLIST|PLAYLIST-TYPE:VOD/.test(text)) Object.assign(det, {type: 'm3u', content: 'live'});
    }
    return det;
  }
  function decodeEnt(s) { return str(s).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'"); }
  function absUrl(href, base) { try { return new URL(href, base).href; } catch (e) { return ''; } }
  function parseDir(html, base) {
    const out = [], subdirs = [];
    const rx = /<a\s[^>]*href=["']([^"'#]+)["'][^>]*>([^<]*)</gi;
    let m;
    while ((m = rx.exec(str(html))) && out.length + subdirs.length < LIM.dirLinks) {
      const href = decodeEnt(m[1]);
      if (/^(\?|\.\.?\/?$|mailto:|javascript:)/i.test(href)) continue;
      const url = absUrl(href, base);
      if (!url || (base && hostOf(url) !== hostOf(base))) continue;
      if (MEDIA_RX.test(url)) {
        let name = decodeEnt(m[2]).trim();
        if (!name || /^https?:/.test(name)) { try { name = decodeURIComponent(url.split('/').pop()); } catch (e) { name = url.split('/').pop(); } }
        out.push({name, url, kind: kindOfName(name, url), group: ''});
      } else if (/\/$/.test(href) && base && url.length > str(base).length && url.indexOf(str(base).replace(/[^/]*$/, '')) === 0) subdirs.push(url);
    }
    return {items: out, subdirs};
  }
  function parseRss(xml) {
    const out = [];
    const rx = /<(item|entry)[\s>][^]*?<\/\1>/gi;
    let m, newest = 0;
    while ((m = rx.exec(str(xml))) && out.length < LIM.rows) {
      const it = m[0];
      const title = (/<title[^>]*>(?:<!\[CDATA\[)?([^]*?)(?:\]\]>)?<\/title>/i.exec(it) || [])[1] || '';
      const enc = /<enclosure[^>]+url=["']([^"']+)["'][^>]*>/i.exec(it);
      const type = enc ? ((/type=["']([^"']+)["']/i.exec(enc[0]) || [])[1] || '') : '';
      const date = (/<(pubDate|published|updated)>([^<]+)</i.exec(it) || [])[2];
      const at = date ? Date.parse(date) : NaN;
      if (isFinite(at) && at > newest) newest = at;
      if (!enc) continue;
      const url = decodeEnt(enc[1]);
      out.push({name: decodeEnt(title).trim() || url, url, kind: /^audio\//i.test(type) ? 'radio' : /^video\//i.test(type) || MEDIA_RX.test(url) && !AUDIO_RX.test(url) ? videoKind(title, url) : kindOfName(title, url), group: '', at: isFinite(at) ? at : 0});
    }
    return {items: out, newest};
  }
  function parseJsonList(text) {
    let j = null;
    try { j = JSON.parse(text); } catch (e) { return []; }
    const arr = Array.isArray(j) ? j : j && Array.isArray(j.items) ? j.items : j && Array.isArray(j.streams) ? j.streams : [];
    return arr.slice(0, LIM.rows).filter((x) => x && (x.url || x.link)).map((x) => {
      const url = str(x.url || x.link), name = str(x.name || x.title || url);
      return {name, url, kind: KINDS.indexOf(x.kind || x.type) >= 0 ? (x.kind || x.type) : kindOfName(name, url), group: str(x.group || x.category || '')};
    });
  }
  function parseList(text) {
    return str(text).split(/\r?\n/).map((l) => l.trim()).filter((l) => /^https?:\/\/\S+$/i.test(l)).slice(0, LIM.rows)
      .map((url) => { let name = url.split('/').pop() || url; try { name = decodeURIComponent(name); } catch (e) { /* keep */ } return {name, url, kind: kindOfName(name, url), group: ''}; });
  }
  function parseXmltv(xml) {
    const chans = (str(xml).match(/<channel\s[^>]*id=["'][^"']+["']/gi) || []).map((c) => /id=["']([^"']+)["']/i.exec(c)[1]);
    const last = new Map(), rx = /<programme\s[^>]*>/gi;
    let m, lastStop = 0;
    while ((m = rx.exec(str(xml)))) {
      const s = /stop=["'](\d{14})\s*([+-]\d{4})?/i.exec(m[0]), c = /channel=["']([^"']+)["']/i.exec(m[0]);
      if (!s) continue;
      const d = s[1], z = s[2] ? (s[2][0] === '-' ? -1 : 1) * (+s[2].slice(1, 3) * 60 + +s[2].slice(3)) : 0;
      const t = Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), +d.slice(8, 10), +d.slice(10, 12)) - z * 60000;
      if (t > lastStop) lastStop = t;
      if (c && t > (last.get(c[1]) || 0)) last.set(c[1], t);
    }
    return {channels: chans, lastStop, stops: chans.map((c) => last.get(c) || 0)};
  }
  function parseItems(type, text, base) {
    if (type === 'm3u' || type === 'xtream') return parseM3u(text, base);
    if (type === 'dir') return parseDir(text, base).items;
    if (type === 'rss') return parseRss(text).items;
    if (type === 'json_list' || type === 'json_catalog') return parseJsonList(text);
    if (type === 'list') return parseList(text);
    return [];
  }

  // ------------------------------------------------------------------ 3. one real test of a link
  // default probe: Range 0-1, 6 s; opaque / CORS = unknown (never valid)
  function makeProbe(fetchFn, opts) {
    opts = opts || {};
    return async function probe(url, signal, hdrs) {
      if (!fetchFn) return {error: true};
      const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      let timedOut = false;
      const tm = setTimeout(() => { timedOut = true; if (ctl) ctl.abort(); }, opts.itemMs || LIM.itemMs);
      const onAbort = () => { if (ctl) ctl.abort(); };
      if (signal) signal.addEventListener('abort', onAbort);
      try {
        const r = await fetchFn(url, {method: 'GET', headers: Object.assign({Range: 'bytes=0-1'}, hdrs || {}), signal: ctl ? ctl.signal : undefined, cache: 'no-store', redirect: 'follow'});
        if (r.type === 'opaque' || r.type === 'opaqueredirect') return {opaque: true};
        let placeholder = '';
        if (opts.placeholderWhy && (r.status === 200 || r.status === 206)) {
          const cr = r.headers && r.headers.get ? str(r.headers.get('content-range')) : '';
          const total = +((/\/(\d+)$/.exec(cr) || [])[1] || (r.headers && r.headers.get ? r.headers.get('content-length') : 0) || 0);
          try { placeholder = opts.placeholderWhy({url, final: r.url || url, size: total, want: -1}) || ''; } catch (e) { placeholder = ''; }
        }
        try { if (r.body && r.body.cancel) r.body.cancel(); } catch (e) { /* fine */ }
        const ra = r.status === 429 && r.headers && r.headers.get ? +r.headers.get('retry-after') || 0 : 0;
        return ra ? {status: r.status, placeholder, retryAfter: ra} : {status: r.status, placeholder};
      } catch (e) {
        if (timedOut) return {timeout: true};
        return {error: true, dns: /ENOTFOUND|EAI_AGAIN|NAME_NOT_RESOLVED/i.test(str(e && (e.code || e.message)))};
      } finally { clearTimeout(tm); if (signal) signal.removeEventListener('abort', onAbort); }
    };
  }

  // ------------------------------------------------------------------ 4. per-type gathering (needs fetch)
  // gather(src, ctx) -> {items (all of them), total, newest?, xmltv?, more?}; Stremio add-ons and media servers: srcscan.js
  async function gather(src, ctx) {
    const now = ctx.now || Date.now, g0 = now(), gBudget = (ctx.budgetMs || LIM.budgetMs);
    const over = () => (ctx.signal && ctx.signal.aborted) || now() - g0 > gBudget;
    const t = src.type, base = fullUrl(src, ctx.token);
    if (t === 'tg') return ctx.tgCount ? ctx.tgCount(src, ctx) : {items: [], total: 0, unsupported: 'tg_line'};
    if (t === 'radio' || t === 'direct') return {items: [{name: src.name || base, url: base, kind: t === 'radio' ? 'radio' : kindOfName(src.name, base), group: ''}], total: 1};
    if (t === 'drive') {                          // V10 DRIVES: the folder and its sub-folders, in episode order
      const rows = (await ctx.driveList(base, ctx.signal)).filter((x) => !x.folder);
      return {items: rows.map((x) => ({name: [x.dir.replace(/\//g, ' '), x.name].filter(Boolean).join(' '), url: x.link.url, kind: kindOfName(x.name, ''), group: x.dir})), total: rows.length, more: rows.length >= 1000};
    }
    if (t === 'xmltv') {
      const x = parseXmltv(await ctx.fetchText(base, ctx));
      return {items: [], total: x.channels.length, xmltv: x, kindsExact: {other: x.channels.length}};
    }
    if (t === 'xtream') {
      const tok = ctx.token || {};
      if (!tok.user || !tok.pass) return {items: [], total: 0, unsupported: 'need_token'};
      const text = await ctx.fetchText(xtreamM3u(base, tok), ctx);
      const items = parseM3u(text, '', 1e6);
      return {items, total: items.length, title: titleOf(text)};
    }
    if (t === 'dir') {
      const all = [];
      const seen = new Set();
      let dirNewest = 0;
      const walk = async (u, depth) => {
        if (seen.has(u) || all.length >= LIM.dirLinks || seen.size >= LIM.dirPages || over()) return;
        seen.add(u);
        const html = await ctx.fetchText(u, ctx), p = parseDir(html, u);
        (html.match(/\b\d{4}-\d{2}-\d{2} \d{2}:\d{2}\b|\b\d{2}-[A-Z][a-z]{2}-\d{4} \d{2}:\d{2}\b/g) || []).forEach((d) => { dirNewest = Math.max(dirNewest, Date.parse(d.replace(/-(?=[A-Z]|\d{4} )/g, ' ').replace(/^(\d{4}-\d{2}-\d{2}) /, '$1T')) || 0); });   // 23/12: T - Safari's Date.parse has no "2026-12-23 10:00"
        p.items.forEach((x) => { if (all.length < LIM.dirLinks) all.push(x); });
        if (depth < LIM.dirDepth) for (const s of p.subdirs.slice(0, 20)) { if (over()) return; try { await walk(s, depth + 1); } catch (e) { /* skip */ } }
      };
      await walk(base, 0);
      return {items: all, total: all.length, newest: dirNewest, more: all.length >= LIM.dirLinks || seen.size >= LIM.dirPages || over()};
    }
    if (/^file:/i.test(str(src.url)) && !(src.rows && src.rows.length)) return {items: [], total: 0, unsupported: 'local'};   // a file whose rows are on another device
    const one = {items: [{name: src.name || base, url: base, kind: 'live', group: ''}], total: 1};
    if (t === 'm3u' && M3.STREAM.test(base)) return one;
    const text = src.rows ? null : await ctx.fetchText(base, ctx);
    if (t === 'm3u' && text && M3.isHls(text)) return one;       // one live stream kept as a list of one
    if (src.rows) return {items: src.rows, total: src.rows.length, more: src.rows.length >= LIM.rows};
    const title = titleOf(text);
    if (t === 'rss') { const r = parseRss(text); return {items: r.items, total: r.items.length, newest: r.newest, title}; }
    const items = t === 'm3u' ? parseM3u(text, base, 1e6) : parseItems(t, text, base);
    return {items, total: items.length, title, more: t !== 'm3u' && items.length >= LIM.rows};
  }
  const xtreamM3u = (base, tok) => M3.hlsForm(M3.xtream(base, tok.user, tok.pass).m3u);
  // deepCheck(src, ctx) -> the stat of srcstat.js (never throws)
  const deepCheck = (src, ctx) => X.scan(src, ctx, pure);
  // 7.1.1: an enabled M3U / Xtream source whose check predates the 7.1 live-check (no check.bad list) - pure
  const STALE_MAX = 3;
  function staleSources(list) {
    return (list || []).filter((x) => x && x.on !== false && (x.type === 'm3u' || x.type === 'xtream') && x.check && !Array.isArray(x.check.bad));
  }
  function pick(o, keys) { const r = {}; keys.forEach((k) => { r[k] = o[k]; }); return r; }

  // ------------------------------------------------------------------ 6. registry (pure; storage injected)
  function validEntry(x) {
    return !!(x && typeof x === 'object' && typeof x.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(x.id) && TYPES.indexOf(x.type) >= 0 &&
      typeof (x.url || '') === 'string' && (x.url || x.rows));
  }
  // read-time validation: corrupt rows dropped, fields clamped, never a secret inside a row
  function sanitize(list) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    return list.filter(validEntry).filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true))).map((x) => {
      const y = {id: x.id, type: x.type, name: str(x.name).slice(0, 120), url: stripSecrets(str(x.url)), kinds: Array.isArray(x.kinds) ? x.kinds.filter((k) => KINDS.indexOf(k) >= 0) : [],
        content: CONTENTS.indexOf(x.content) >= 0 ? x.content : 'mixed', on: x.on !== false, prio: +x.prio || 0, added: +x.added || 0,
        check: x.check && typeof x.check === 'object' ? x.check : null, ai: x.ai && typeof x.ai === 'object' ? x.ai : null,
        target: x.target === 'self' || (x.target && typeof x.target === 'object') ? x.target : FACADE[x.type] ? {store: LOGICAL[x.type], key: str(x.url)} : 'self'};
      if (x.local) y.local = true;
      if (x.tgId) y.tgId = str(x.tgId).slice(0, 40);
      if (Array.isArray(x.rows)) y.rows = x.rows.slice(0, LIM.rows);
      if (x.mod) y.mod = +x.mod || 0;
      return y;
    }).sort((a, b) => a.prio - b.prio);
  }
  // never keep user:pass / password= / token= / api_key= inside a stored address
  function stripSecrets(u) {
    const s = str(u).replace(/^([a-z][a-z0-9+.-]*:\/\/)[^@/?#]*@/i, '$1');
    const m = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(s);
    if (!m || !m[2]) return s;
    const kept = m[2].slice(1).split('&').filter((kv) => kv && !/^(username|user|password|pass|pwd|token|api_key|apikey|x-plex-token|x-emby-token)=/i.test(kv));
    return m[1] + (kept.length ? '?' + kept.join('&') : '') + (m[3] || '');
  }
  function makeEntry(det, o) {
    o = o || {};
    const type = det.type;
    const e = {id: o.id || uid(), type, name: str((o.name && !(det.title && o.name === hostOf(det.url)) ? o.name : '') || det.title || det.name || hostOf(det.url) || type), url: stripSecrets(det.url || ''), kinds: [],
      content: CONTENTS.indexOf(o.content) >= 0 ? o.content : det.content || defaultContent(type), on: true, prio: +o.prio || 0, added: (o.now || Date.now)(),
      check: o.check || null, ai: o.ai || null, target: FACADE[type] ? {store: LOGICAL[type], key: stripSecrets(det.url || '')} : 'self'};
    if (det.rows) e.rows = det.rows.slice(0, LIM.rows);
    if (o.local || (det.bytes && det.bytes > LIM.localBytes)) e.local = true;
    return e;
  }
  function defaultContent(type) { return {stremio: 'mixed', m3u: 'live', xtream: 'live', xmltv: 'live', radio: 'radio', tg: 'mixed', rss: 'mixed'}[type] || 'mixed'; }
  function tokenOf(det) {
    if (det.user || det.pass) return {user: str(det.user), pass: str(det.pass)};
    if (det.token) return {token: str(det.token)};
    if ((det.type === 'm3u' || det.type === 'xmltv') && stripSecrets(str(det.url)) !== str(det.url)) return {url: str(det.url)};   // the row is kept (and synced) without its key; the key stays here
    return null;
  }
  // the row's address with the access key this browser keeps for it
  function fullUrl(src, tok) { const full = str(tok && tok.url); return full && normUrl(stripSecrets(full)) === normUrl(src.url) ? full : src.url; }
  // list operations (return new arrays; tombstones for KEYED sync)
  function upsert(list, e) { const l = (list || []).filter((x) => x.id !== e.id); const i = (list || []).findIndex((x) => x.id === e.id); if (i < 0) l.push(e); else l.splice(i, 0, e); return renumber(l); }
  function remove(list, id, tombs, now) { const t = Object.assign({}, tombs || {}); t[id] = (now || Date.now)(); return {list: renumber((list || []).filter((x) => x.id !== id)), tombs: t}; }
  function move(list, id, d) {
    const l = (list || []).slice(), i = l.findIndex((x) => x.id === id), j = i + (d < 0 ? -1 : 1);
    if (i < 0 || j < 0 || j >= l.length) return l;
    const x = l[i]; l[i] = l[j]; l[j] = x;
    return renumber(l);
  }
  function toggle(list, id, on) { return (list || []).map((x) => (x.id === id ? Object.assign({}, x, {on: on == null ? !x.on : !!on}) : x)); }
  function renumber(l) { return l.map((x, i) => (x.prio === i ? x : Object.assign({}, x, {prio: i}))); }

  // one-time migration of the existing stores into the registry (check: null = "not checked"); idempotent
  function migrate(list, stores) {
    stores = stores || {};
    const out = (list || []).slice();
    const has = new Set(out.map((x) => x.type + '|' + normUrl(x.url)));
    const add = (type, url, name, extra) => {
      const k = type + '|' + normUrl(url);
      if (!url || has.has(k)) return;
      has.add(k);
      out.push(Object.assign({id: 'mig' + hash(k), type, name: str(name || hostOf(url) || type).slice(0, 120), url: stripSecrets(url), kinds: [], content: defaultContent(type), on: true, prio: out.length, added: 0, check: null, ai: null, target: {store: LOGICAL[type], key: stripSecrets(url)}, migrated: true}, extra || {}));
    };
    (stores.sources_addons || []).forEach((u) => { const b = addonBase(u); if (b) add('stremio', b, hostOf(b)); });
    (stores.iptv_own || []).forEach((x) => {
      if (!x) return;
      const xt = /\/get\.php\?/i.test(str(x.url)) ? detectInput(x.url) : null;
      if (xt && xt.type === 'xtream') add('xtream', xt.url, x.name, {needsMove: true});   // credentials: one-time move offered in the UI
      else if (x.url) add('m3u', x.url, x.name);
      else if (Array.isArray(x.rows)) add('m3u', 'file:' + str(x.name), x.name, {rows: x.rows.slice(0, LIM.rows)});   // 7.0.3: the rows, not [] (counts, Off / Delete)
    });
    (stores.epg_own || []).forEach((x) => { const u = typeof x === 'string' ? x : x && x.url; if (u) add('xmltv', u, x && x.name); });
    (stores.radio_own || []).forEach((x) => { if (x && x.url) add('radio', x.url, x.name); });
    (stores.tg_pins || []).forEach((x) => { if (x && x.id) add('tg', x.username ? 'https://t.me/' + x.username : 'tg:' + x.id, x.title || x.name || x.username, x.username ? {} : {tgId: str(x.id)}); });
    return renumber(out);
  }
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }

  // ------------------------------------------------------------------ 7. AI (feature-checked TN.AI.text) + rules fallback
  function ruleClassify(src, check, items) {
    const c = check && check.v === 2 ? check : null, cov = c && c.map ? S.coverage(c.map, c.ks).per : null;
    const tot = (k) => (!c ? 0 : cov ? (cov[k] ? cov[k].any : 0) : c.cat && c.mode === 'cat' ? c.cat[k] || 0 : c.per && c.per[k] ? c.per[k][0] : 0);
    const kinds = KINDS.filter((k) => tot(k) > 0);
    let content = defaultContent(src.type);
    if (kinds.length === 1) content = kinds[0] === 'other' ? 'mixed' : kinds[0];
    else if (kinds.length && kinds.every((k) => k === 'movie' || k === 'series' || k === 'other')) content = cov && tot('series') && tot('movie') ? 'mixed' : tot('series') > tot('movie') ? 'series' : 'movie';
    if (check && check.meta && check.meta.types && check.meta.types.length === 1) content = {movie: 'movie', series: 'series', tv: 'live', channel: 'live'}[check.meta.types[0]] || content;
    const own = src.name && src.name !== hostOf(src.url) ? src.name : '';
    const name = (check && check.title) || (check && check.meta && check.meta.name) || own || hostOf(src.url) || src.type;
    return {name: str(name).slice(0, 60), content, cats: kinds, explain: '', fixes: [], rules: true};
  }
  function aiPayload(src, check, items) {
    return {type: src.type, where: redact(src.url), name: src.name || '', counts: check ? pick(check, ['mode', 'score', 'conf', 'cap', 'partial', 'per', 'q', 'lang', 'ms', 'wrong', 'dup', 'cat', 'guide']) : null,
      titles_asked: check && check.map ? S.coverage(check.map, check.ks).per : null, parts: check && check.v === 2 ? S.score(check).parts : null, meta: check && check.meta ? check.meta : null,
      titles: (items || []).slice(0, 30).map((x) => str(x.name).slice(0, 80))};
  }
  async function aiReview(src, check, items, opts) {
    opts = opts || {};
    const AI = opts.AI || (TN && TN.AI) || (root.TN && root.TN.AI) || null;
    const base = ruleClassify(src, check, items);
    if (!AI || typeof AI.text !== 'function') return base;
    const lang = opts.lang || 'he';
    const sys = 'You review ONE media source the owner added himself. Never recommend or name other sources, sites or indexers. ' +
      'Reply ONLY with JSON {"name":string<=40 chars,"content":"movie|series|live|radio|mixed","cats":[string],"explain":string,"fixes":[string]}. ' +
      '"explain" is 1-3 short sentences in language "' + lang + '" explaining the given score from its parts; never change the score. ' +
      '"fixes" only correct the FORM of the given input (e.g. missing /manifest.json, use https).';
    try {
      const r = await AI.text({task: 'mysrc', system: sys, user: JSON.stringify(aiPayload(src, check, items)), json: true, fast: true, maxTokens: 400, signal: opts.signal, timeout: 20000});
      const j = JSON.parse(String(r && r.text || '').replace(/^```(json)?|```$/g, '').trim());
      return {name: str(j.name).slice(0, 60) || base.name, content: CONTENTS.indexOf(j.content) >= 0 ? j.content : base.content,
        cats: Array.isArray(j.cats) ? j.cats.map(str).slice(0, 6) : base.cats, explain: str(j.explain).slice(0, 600), fixes: Array.isArray(j.fixes) ? j.fixes.map(str).slice(0, 3) : [], rules: false};
    } catch (e) { return base; }
  }
  // a failed detection / fetch: one AI call for a corrected FORM of the input; shown as a suggestion only
  async function aiFix(input, err, opts) {
    opts = opts || {};
    const AI = opts.AI || (TN && TN.AI) || null;
    if (!AI || typeof AI.text !== 'function') return null;
    try {
      const r = await AI.text({task: 'mysrc', system: 'The owner pasted an address of his own media source and it could not be recognised. Reply ONLY with JSON {"fixed":string,"why":string}. "fixed" is the same source in a corrected form (e.g. add /manifest.json, https), or "" when it is not a source (e.g. a web page). Never suggest any other source.', user: JSON.stringify({input: redact(input), error: str(err).slice(0, 200)}), json: true, fast: true, maxTokens: 200, timeout: 15000});
      const j = JSON.parse(String(r && r.text || '').replace(/^```(json)?|```$/g, '').trim());
      // the AI saw only the redacted form: rebuild on the owner's own address (same host) or drop it
      if (!j.fixed || hostOf(j.fixed) !== hostOf(input)) return j.why ? {fixed: '', why: str(j.why)} : null;
      return {fixed: str(j.fixed), why: str(j.why)};
    } catch (e) { return null; }
  }

  // ------------------------------------------------------------------ 8. search over 'self' sources
  function matchIndex(index, q, content, limit) {
    const words = str(q).toLowerCase().split(/\s+/).filter((w) => w.length > 1);
    if (!words.length) return [];
    const want = content && content !== 'mixed' ? content : '';
    return (index || []).filter((x) => { const n = str(x.n).toLowerCase(); return words.every((w) => n.indexOf(w) >= 0) && (!want || x.k === want || x.k === 'other' || (want === 'video' && /^(movie|series|video|episode)$/.test(str(x.k)))); }).slice(0, limit || 30);   // 7.0.3 integration: the hub's 'video' category keeps films and series
  }
  // 7.1: index hits -> search rows; a link the check found broken is kept aside as dead (reason 'failed')
  // 7.2: a Stremio info-hash stream -> magnet (its own trackers kept); the app adds no tracker or source of its own
  function magnetOf(s) {
    const tr = ((s && s.sources) || []).map(String).filter((x) => /^tracker:/i.test(x)).map((x) => '&tr=' + encodeURIComponent(x.slice(8)));
    const dn = s && s.behaviorHints && s.behaviorHints.filename ? '&dn=' + encodeURIComponent(s.behaviorHints.filename) : '';
    return 'magnet:?xt=urn:btih:' + str(s.infoHash).toLowerCase() + dn + tr.join('');
  }
  function rowsOf(index, q, content, source) {
    return matchIndex(index, q, content).map((x) => (x.b ? {title: x.n, url: x.u, kind: x.k, source, dead: true, why: ['failed']} : {title: x.n, url: x.u, kind: x.k, source}));
  }
  // 11.15: a stream row whose address does something when it is read (StreamGram's tag assistant writes a message to the
  // account's Saved Messages): never listed, tested or played. The same rule as sources.js actionStream
  const actionStream = (s) => !!s && (/^https?:\/\/[^?#]*\/tag\/(?:tt\d+|tmdb(?::|%3a)\d+)(?:(?::|%3a)\d+){0,2}\/?(?:[?#]|$)/i.test(str(s.url)) || /^streamgram-tag-assistant\b/i.test(str(s.behaviorHints && s.behaviorHints.filename)));
  // 11.15: the catalogs of an add-on that open without asking anything (every one, not only the first), and the seasons /
  // episodes of a /meta answer in order (season 0 = specials, last)
  const CATS_MAX = 4;
  function browseCats(j) {
    return ((j && j.catalogs) || []).filter((c) => c && c.id && c.type && !((c.extra || []).some((e) => e && e.isRequired)) && !(c.extraRequired || []).length).slice(0, CATS_MAX);
  }
  function metaEpisodes(meta) {
    const n = (v) => (Number.isFinite(+v) && v !== null && v !== '' ? +v : null);
    return ((meta && meta.videos) || []).filter((v) => v && v.id).map((v, i) => ({id: str(v.id), s: n(v.season) === null ? 1 : n(v.season), e: n(v.episode) === null ? (n(v.number) === null ? i + 1 : n(v.number)) : n(v.episode), title: str(v.title || v.name), img: str(v.thumbnail)}))
      .sort((a, b) => (a.s === 0) - (b.s === 0) || a.s - b.s || a.e - b.e);
  }
  // 7.1: a Stremio meta + its /stream answer -> playable rows (direct urls only)
  function stremioRows(meta, streams, source, n) {
    const kind = meta.type === 'series' ? 'series' : meta.type === 'tv' || meta.type === 'channel' ? 'live' : 'movie';
    // 7.2 (4יב): an info-hash stream is kept as its magnet (it used to be dropped silently)
    return (streams || []).filter((s) => s && !actionStream(s) && (/^(https?:\/\/|magnet:\?)/i.test(str(s.url)) || /^[a-f0-9]{40}$/i.test(str(s.infoHash)))).slice(0, n || 3).map((s) => {
      const extra = str(s.title || s.name).split(/[\r\n]/)[0];
      return {title: str(meta.name) + (extra ? ' - ' + extra : ''), url: s.url ? str(s.url) : magnetOf(s), kind, source, img: meta.poster || '', id: str(meta.id)};
    });
  }
  // 7.1: rows -> the visible ones; the dead ones ride along as .dead and are counted in .hidden {n, why}
  function splitDead(rows) {
    const out = rows.filter((x) => !x.dead), dead = rows.filter((x) => x.dead);
    out.dead = dead;
    out.hidden = {n: dead.length, why: dead.length ? {failed: dead.length} : {}};
    return out;
  }
  // 9.4.8: one registry of where each source type shows up (Kodi mysources.py SURFACES is the same table): 'search' =
  // answered by this provider's search (own chip); tg / radio are answered by the Telegram / radio searches. A type not
  // listed - any type added later - gets SELF_SURFACES: it joins every search, every title's links and its own chip.
  const SURFACES = {stremio: ['links', 'search'], m3u: ['live', 'search'], xtream: ['live', 'search'], xmltv: ['epg'],
    tg: ['tg', 'links'], radio: ['radio'], jellyfin: ['remote', 'links', 'search'], emby: ['remote', 'links', 'search'], plex: ['remote', 'links', 'search']};
  const SELF_SURFACES = ['index', 'links', 'search'];
  const surfacesOf = (type) => (SURFACES[type] || SELF_SURFACES).slice();
  // 9.4.8: the sources a search will ask, by the chip they get (one chip per source, like every built-in source)
  const chipsOf = (list, content) => (list || []).filter((s) => s && s.on !== false && surfacesOf(s.type).indexOf('search') >= 0 && contentMatches(s.content, content))
    .map((s) => ({id: s.id, name: str(s.name || hostOf(s.url) || s.type), type: s.type}));
  // rows of one search -> the rows of one source (by its name); the dead ones keep riding along as .dead / .hidden
  // 9.4.8: media-server rows carry no key - only {sid, item / part}; playUrl() adds the key at play time and the
  // app's storage scrubs it (app.js put) so it never reaches history, resume, sync or the error log
  function serverRow(s, x) {
    const base = str(s.url).replace(/\/+$/, ''), audio = str(x.Type) === 'Audio';
    let title = str(x.Name);
    if (x.Type === 'Episode' && x.SeriesName) title = str(x.SeriesName) + ' S' + String(+x.ParentIndexNumber || 0).padStart(2, '0') + 'E' + String(+x.IndexNumber || 0).padStart(2, '0') + ' ' + title;
    return {title, url: base + (audio ? '/Audio/' : '/Videos/') + x.Id + '/stream?static=true', source: s.name, sid: s.id, kind: audio ? 'radio' : x.Type === 'Movie' ? 'movie' : 'series',
      msrc: {sid: s.id, t: 'emby', item: str(x.Id)}};
  }
  function plexRow(s, m) {
    const part = m && m.Media && m.Media[0] && m.Media[0].Part && m.Media[0].Part[0];
    if (!part || !part.key) return null;
    const base = str(s.url).replace(/\/+$/, '');
    const title = m.type === 'episode' ? str(m.grandparentTitle) + ' S' + String(+m.parentIndex || 0).padStart(2, '0') + 'E' + String(+m.index || 0).padStart(2, '0') + ' ' + str(m.title) : str(m.title);
    return {title, url: base + str(part.key), source: s.name, sid: s.id, kind: m.type === 'movie' ? 'movie' : 'series', msrc: {sid: s.id, t: 'plex', item: str(part.key)}};
  }
  const keyedUrl = (url, t, token) => (token ? url + (url.indexOf('?') >= 0 ? '&' : '?') + (t === 'plex' ? 'X-Plex-Token=' : 'api_key=') + encodeURIComponent(token) : url);
  function playUrl(x) {
    if (x && x.msrc && x.msrc.t === 'xtream') return xtKeyed(x.url, getTokens()[x.msrc.sid] || {});      // 11.0.2: the account joins only now
    const tok = x && x.msrc ? (getTokens()[x.msrc.sid] || {}).token : '';
    return keyedUrl(str(x && x.url).replace(/[?&](api_key|X-Plex-Token)=[^&#]*/gi, ''), x && x.msrc && x.msrc.t, tok);
  }
  // any stored value -> the same value without a media-server key (app.js put runs every write through it)
  const scrubKeys = (s) => str(s).replace(/\?(?:api_key|x-plex-token|x-emby-token)=[^&#"'\s]*&?/gi, '?').replace(/&(?:api_key|x-plex-token|x-emby-token)=[^&#"'\s]*/gi, '');
  function rowsFor(rows, name, id) {
    const it = (x) => x && (id && x.sid ? x.sid === id : x.source === name);
    const mine = (rows || []).filter(it);
    const dead = ((rows && rows.dead) || []).filter(it);
    mine.dead = dead;
    mine.hidden = {n: dead.length, why: dead.length ? {failed: dead.length} : {}};
    return mine;
  }
  const contentMatches = (srcContent, want) => !want || want === 'mixed' || srcContent === 'mixed' || srcContent === want || (want === 'video' && /movie|series|mixed/.test(srcContent));

  // ------------------------------------------------------------------ 11.0.2: links for ONE title (films AND episodes)
  // Every own source is asked with every name of the title (title, original, other names); an episode is found by its
  // number (Jellyfin / Emby / Plex: series -> season -> episode; Xtream: get_series_info; lists / folders / drives: the
  // file name). A source that cannot run is reported with its reason (skipped), never dropped silently.
  const normName = (s) => str(s).toLowerCase().replace(/[._\-:,;!?'"’()[\]{}+&/\\|]+/g, ' ').replace(/\s+/g, ' ').trim();
  function titleForms(q, max) {
    q = q || {};
    const out = [], seen = new Set();
    [q.title, q.original].concat(q.alts || []).forEach((n) => { const k = normName(n); if (k && k.length > 1 && !seen.has(k)) { seen.add(k); out.push(str(n).trim()); } });
    return out.slice(0, max || 6);
  }
  const isTv = (q) => !!q && (q.type === 'tv' || q.type === 'series' || q.season != null);
  const seOfName = (n) => { const D = Dr(); return D && D.seOf ? D.seOf(n) : [null, null]; };
  // the file / item name is the episode asked for (a season the name does not state comes from its folder)
  function epHit(name, q, dir) {
    const sn = seOfName(name);
    let s = sn[0];
    if (s === null && dir) str(dir).split('/').reverse().forEach((d) => { if (s === null) s = seOfName(d)[0]; });
    const ws = q.season == null || q.season === '' ? 1 : +q.season;
    return sn[1] === +q.episode && (s === null ? ws === 1 : s === ws);
  }
  // every word of one of the names, as whole words of the item name
  function nameHit(name, forms) {
    const n = ' ' + normName(name) + ' ';
    return forms.some((f) => { const ws = normName(f).split(' ').filter(Boolean); return ws.length && ws.every((w) => n.indexOf(' ' + w + ' ') >= 0); });
  }
  // 11.9.0: a year that is part of the title ("1917", "Blade Runner 2049") is not the release year: it hid the right file
  const yearOff = (name, q) => {
    const y = parseInt(q && q.year, 10);
    if (!y) return false;
    const ny = (titleForms(q, 99).join(' ').match(/(?:19|20)\d\d/g) || []).map(Number);
    const ys = (str(name).match(/(?:^|\D)(?:19|20)\d\d(?!\d)/g) || []).map((x) => +x.replace(/\D/g, '')).filter((v) => ny.indexOf(v) < 0);
    return ys.length > 0 && !ys.some((v) => Math.abs(v - y) <= 1);
  };
  // index rows {n, u, k, b?, d?} -> rows for the title (episodes by number); live / radio never answer a title
  function matchFor(index, q, source, limit) {
    const forms = titleForms(q), tv = isTv(q), out = [], seen = new Set();
    for (const x of index || []) {
      if (!x || !x.u || seen.has(x.u) || x.k === 'live' || x.k === 'radio') continue;
      const full = [x.d, x.n].filter(Boolean).join(' ');
      if (!nameHit(full, forms)) continue;
      if (tv ? !epHit(x.n, q, x.d) : x.k === 'series' && seOfName(x.n)[1] != null) continue;
      seen.add(x.u);
      const r = {title: x.n, url: x.u, kind: tv ? 'series' : 'movie', source};
      if (!tv && yearOff(full, q)) r.pre = ['year'];
      if (PAGE_RX0.test(x.u)) r.page = true;                    // YouTube / Dailymotion / archive.org page: kept as a row
      if (x.b) { r.dead = true; r.why = ['failed']; }
      out.push(r);
      if (out.length >= (limit || 60)) break;
    }
    return out;
  }
  const PAGE_RX0 = /^https:\/\/(www\.youtube\.com\/watch\?|youtu\.be\/|www\.dailymotion\.com\/video\/|archive\.org\/details\/)/i;
  // Jellyfin / Emby: the API addresses (the key goes in the X-Emby-Token header, never in the address)
  const jfUrl = {
    movies: (base, f) => base + '/Items?searchTerm=' + encodeURIComponent(f) + '&IncludeItemTypes=Movie,Video,MusicVideo&Recursive=true&Fields=ProductionYear,OriginalTitle&Limit=100',
    series: (base, f) => base + '/Items?searchTerm=' + encodeURIComponent(f) + '&IncludeItemTypes=Series&Recursive=true&Limit=10',
    episodes: (base, id, s) => base + '/Shows/' + encodeURIComponent(id) + '/Episodes?season=' + encodeURIComponent(s) + '&Fields=ParentIndexNumber,IndexNumber',
    epSearch: (base, f) => base + '/Items?searchTerm=' + encodeURIComponent(f) + '&IncludeItemTypes=Episode&Recursive=true&Limit=100'};
  const jfEp = (x, s, e) => x && x.Id && +x.ParentIndexNumber === s && (+x.IndexNumber === e || (+x.IndexNumber <= e && +x.IndexNumberEnd >= e));
  // Xtream: the account goes into the address at play time only (rows hold _u_ / _p_)
  const xtApi = (base, tok, action, extra) => str(base).replace(/\/+$/, '') + '/player_api.php?username=' + encodeURIComponent(tok.user) + '&password=' + encodeURIComponent(tok.pass) + '&action=' + action + (extra || '');
  const xtPlay = (base, kind, id, ext) => str(base).replace(/\/+$/, '') + '/' + kind + '/_u_/_p_/' + encodeURIComponent(id) + '.' + (str(ext).replace(/[^a-z0-9]/gi, '') || 'mp4');
  const xtKeyed = (url, tok) => str(url).replace('/_u_/_p_/', '/' + encodeURIComponent(tok.user || '') + '/' + encodeURIComponent(tok.pass || '') + '/');
  function xtEpisodes(info, q) {
    const s = q.season == null || q.season === '' ? 1 : +q.season, e = +q.episode, eps = (info && info.episodes) || {};
    const list = Array.isArray(eps) ? eps.filter((x) => x && +x.season === s) : eps[String(s)] || [];
    return list.filter((x) => x && +x.episode_num === e);
  }
  const SKIP_TYPES = {stremio: 1, tg: 1, radio: 1, xmltv: 1};   // answered elsewhere: Stremio add-ons, Telegram, radio, the guide
  // the whole search for one title. env: {list, tokens, idxGet(id), getJson(url, headers), gdrive, drives, signal}
  // -> {rows, skipped: [{from, why}]}
  async function linkSearch(q, env) {
    q = q || {};
    const forms = titleForms(q), tv = isTv(q), rows = [], skipped = [], want = tv ? 'series' : 'movie';
    const skip = (from, why) => skipped.push({from, why});
    const s0 = q.season == null || q.season === '' ? 1 : +q.season, e0 = +q.episode;
    if (!forms.length) return {rows, skipped: [{from: 'My sources', why: 'no_title'}]};
    if (tv && !(e0 >= 0)) return {rows, skipped: [{from: 'My sources', why: 'no_episode'}]};
    const list = (env.list || []).filter((s) => s && s.on !== false && !SKIP_TYPES[s.type]);
    await Promise.all(list.map(async (s) => {
      const name = str(s.name || hostOf(s.url) || s.type), mine = [];
      const add = (r) => { if (r) { r.sid = s.id; r.source = r.source || name; mine.push(r); } };
      try {
        if (!contentMatches(s.content, want)) return skip(name, 'content_' + str(s.content || 'other'));
        const tok = (env.tokens || {})[s.id] || {}, base = str(s.url).replace(/\/+$/, '');
        if (s.type === 'jellyfin' || s.type === 'emby') {
          if (!tok.token) return skip(name, 'no_key');
          const h = {'X-Emby-Token': tok.token};
          for (const f of forms.slice(0, 4)) {
            if (!tv) {
              const j = await env.getJson(jfUrl.movies(base, f), h);
              (j.Items || []).filter((x) => x && x.Id).forEach((x) => { const r = serverRow(s, x); if (yearOff(String(x.ProductionYear || ''), q)) r.pre = ['year']; add(r); });
            } else {
              const j = await env.getJson(jfUrl.series(base, f), h);
              for (const sr of (j.Items || []).filter((x) => x && x.Id).slice(0, 3)) {
                const ej = await env.getJson(jfUrl.episodes(base, sr.Id, s0), h);
                (ej.Items || []).filter((x) => jfEp(x, s0, e0)).forEach((x) => add(serverRow(s, Object.assign({SeriesName: sr.Name}, x, {Type: 'Episode'}))));
              }
              if (!mine.length) {
                const ej = await env.getJson(jfUrl.epSearch(base, f), h);
                (ej.Items || []).filter((x) => jfEp(x, s0, e0)).forEach((x) => add(serverRow(s, x)));
              }
            }
          }
        } else if (s.type === 'plex') {
          if (!tok.token) return skip(name, 'no_key');
          const h = {'X-Plex-Token': tok.token, Accept: 'application/json'};
          for (const f of forms.slice(0, 4)) {
            const j = await env.getJson(base + '/hubs/search?query=' + encodeURIComponent(f) + '&limit=50', h);
            const metas = [].concat(...(((j.MediaContainer || {}).Hub) || []).map((hb) => hb.Metadata || []));
            for (const m of metas) {
              if (!m) continue;
              if (!tv && m.type === 'movie') { const r = plexRow(s, m); if (r && yearOff(String(m.year || ''), q)) r.pre = ['year']; add(r); }
              else if (tv && m.type === 'episode' && +m.parentIndex === s0 && +m.index === e0) add(plexRow(s, m));
              else if (tv && m.type === 'show' && m.ratingKey) {
                const lv = await env.getJson(base + '/library/metadata/' + encodeURIComponent(m.ratingKey) + '/allLeaves', h);
                ((lv.MediaContainer || {}).Metadata || []).filter((x) => x && +x.parentIndex === s0 && +x.index === e0).forEach((x) => add(plexRow(s, Object.assign({grandparentTitle: m.title}, x))));
              }
            }
          }
        } else if (s.type === 'xtream') {
          if (!tok.user || !tok.pass) return skip(name, 'no_key');
          if (!tv) {
            const vod = await env.getJson(xtApi(base, tok, 'get_vod_streams'), null, 'xt_vod_' + s.id);
            (Array.isArray(vod) ? vod : []).filter((x) => x && x.stream_id && nameHit(x.name, forms)).slice(0, 40).forEach((x) => {
              const r = {title: str(x.name), url: xtPlay(base, 'movie', x.stream_id, x.container_extension), kind: 'movie', msrc: {sid: s.id, t: 'xtream'}};
              if (yearOff(x.name, q)) r.pre = ['year'];
              add(r);
            });
          } else {
            const ser = await env.getJson(xtApi(base, tok, 'get_series'), null, 'xt_ser_' + s.id);
            for (const sr of (Array.isArray(ser) ? ser : []).filter((x) => x && x.series_id && nameHit(x.name, forms)).slice(0, 3)) {
              const info = await env.getJson(xtApi(base, tok, 'get_series_info', '&series_id=' + encodeURIComponent(sr.series_id)));
              xtEpisodes(info, q).forEach((x) => add({title: str(sr.name) + ' S' + String(s0).padStart(2, '0') + 'E' + String(e0).padStart(2, '0') + (x.title ? ' ' + str(x.title) : ''),
                url: xtPlay(base, 'series', x.id, x.container_extension), kind: 'series', msrc: {sid: s.id, t: 'xtream'}}));
            }
          }
          // ... and the playlist index too (a panel that answers the API partly)
          const idx = env.idxGet ? await env.idxGet(s.id) : null;
          if (idx) matchFor(idx, q, name).forEach((r) => add(r));
        } else if (s.type === 'drive' && env.drives && env.drives.list) {
          // a pasted drive folder: listed live (deep for an episode); the index of its last check when listing fails
          let items = null;
          try { items = await env.drives.list(s.url, true, env.signal); } catch (e) { items = null; }
          if (items) {
            const idx = items.filter((x) => x && !x.folder).map((x) => ({n: x.name, u: (x.link && x.link.url) || '', d: x.dir || '', k: 'movie', link: x.link, size: x.size}));
            matchFor(idx, q, name, 30).forEach((r) => { const it = idx.find((x) => x.u === r.url); add(Object.assign(r, {drive: it && it.link, size: (it && it.size) || 0})); });
          } else {
            const idx = env.idxGet ? await env.idxGet(s.id) : null;
            if (!idx) return skip(name, 'drive_unreachable');
            matchFor(idx, q, name).forEach((r) => add(r));
          }
        } else {
          // every list type (m3u, folder, RSS, json, list, direct, any type added later): its search index
          let idx = env.idxGet ? await env.idxGet(s.id) : null;
          if (!idx && s.rows) idx = s.rows.map((x) => ({n: x.name, u: x.url, k: x.kind, d: x.group || ''}));
          if (!idx) return skip(name, 'not_checked');
          matchFor(idx, q, name).forEach((r) => add(r));
        }
      } catch (e) {
        const st = e && e.status;
        return skip(name, st === 401 || st === 403 ? 'auth' : st ? 'http_' + st : (env.signal && env.signal.aborted) ? 'stopped' : 'error');
      }
      mine.forEach((r) => rows.push(r));
    }));
    // the owner's own connected Google Drive: the files by name (every name; the episode by its number)
    const G = env.gdrive;
    if (G && G.search) {
      if (!G.ready || !G.ready()) skip('Google Drive', 'signed_out');
      else {
        try {
          const seen = new Set();
          for (const f of forms.slice(0, 4)) {
            const files = await G.search(f, env.signal);
            for (const x of files || []) {
              if (!x || !x.id || seen.has(x.id)) continue;
              seen.add(x.id);
              const n = str(x.name);
              if (!nameHit(n, forms) || (tv ? !epHit(n, q) : seOfName(n)[1] != null && seOfName(n)[0] != null)) continue;
              const r = {title: n, url: '', kind: want, source: 'Google Drive', sid: 'gdrive', gfile: x, size: +x.size || 0};
              if (!tv && yearOff(n, q)) r.pre = ['year'];
              rows.push(r);
            }
          }
        } catch (e) { skip('Google Drive', e && e.code === 'expired' ? 'signed_out' : 'error'); }
      }
    }
    // the same address once
    const seenU = new Set();
    return {rows: rows.filter((r) => { const k = r.gfile ? 'gd:' + r.gfile.id : r.url; if (seenU.has(k)) return false; seenU.add(k); return true; }), skipped};
  }

  // ------------------------------------------------------------------ the pure API
  const pure = {sniff, fullUrl, countM3u, maskSecrets, hasSecrets, magnetOf, staleSources, STALE_MAX: 3, TYPES, KINDS, CONTENTS, FACADE, NEEDS_TOKEN, LIM, detectInput, detectContent, parseM3u, parseDir, parseRss, parseJsonList, parseList, parseXmltv, parseItems,
    actionStream, browseCats, metaEpisodes, kindOfName, makeProbe, gather, deepCheck, sanitize, stripSecrets, makeEntry,
    tokenOf, upsert, remove, move, toggle, migrate, ruleClassify, aiPayload, aiReview, aiFix, redact, addonBase, normUrl, matchIndex, contentMatches, xtreamM3u, hash, titleOf, videoKind, rowsOf, stremioRows, splitDead, SURFACES, surfacesOf, chipsOf, rowsFor, serverRow, plexRow, keyedUrl, scrubKeys,
    titleForms, normName, epHit, nameHit, yearOff, matchFor, jfUrl, xtApi, xtPlay, xtKeyed, xtEpisodes, linkSearch};

  if (typeof module !== 'undefined' && module.exports) module.exports = pure;
  root.TNMySrc = pure;
  if (!TN || !TN.i18n || typeof document === 'undefined') return;

  // ================================================================== UI (browser only)
  TN.i18n.add({
    he: {ms_big: 'הקובץ גדול מדי (עד %s MB).', ms_portal: 'פורטל MAC (Stalker / MAG) לא נתמך. בקשו מהספק קישור M3U או פרטי Xtream.',
      ms_title: 'מקורות שלי', ms_skip_no_key: 'חסר מפתח גישה', ms_skip_auth: 'המפתח נדחה', ms_skip_not_checked: 'עוד לא נבדק – פתחו אותו ב"מקורות שלי" ובדקו', ms_skip_drive_unreachable: 'התיקייה לא נפתחה', ms_skip_signed_out: 'לא מחובר', ms_skip_error: 'המקור לא ענה', ms_skip_stopped: 'נעצר', ms_skip_content: 'לא מתאים לסוג הזה (%s)', ms_skip_no_title: 'אין שם לחפש', ms_skip_no_episode: 'אין מספר פרק', ms_skip_http: 'שגיאת שרת %s', ms_skip_none_added: 'לא הוספתם מקורות', ms_intro: 'כל המקורות שהוספתם בעצמכם, במקום אחד: הוספה, בדיקה, עריכה, כיבוי, מחיקה וסדר. כל מקור פעיל נכלל בכל חיפוש רלוונטי עד שתמחקו אותו.',
      ms_add: 'הוספת מקור', ms_checker: 'בודק מקורות', ms_paste: 'הדבקה', ms_file: 'בחירת קובץ', ms_qr: 'סריקת QR', ms_input: 'קישור, @ערוץ, או תוכן רשימה', ms_type: 'סוג', ms_type_auto: 'זוהה אוטומטית',
      ms_name: 'שם', ms_content: 'סוג תוכן', ms_token: 'מפתח גישה (נשמר רק בסנכרון מוצפן)', ms_user: 'שם משתמש', ms_pass: 'סיסמה', ms_check: 'בדיקה', ms_add_go: 'הוספה', ms_save: 'שמירה',
      
      ms_low_warn: 'הציון נמוך או שאין פריטים תקינים – אפשר להוסיף בכל זאת.', 
      ms_on: 'פעיל', ms_off: 'כבוי', ms_edit: 'עריכה', ms_recheck: 'בדיקה חוזרת',
      ms_up: 'למעלה', ms_down: 'למטה', ms_del: 'מחיקה', ms_del_q: 'למחוק את "%s"? הוא יוסר מכל המכשירים.', 
      ms_k_movie: 'סרטים', ms_k_series: 'סדרות/פרקים', ms_k_live: 'ערוצי לייב', ms_k_radio: 'רדיו', ms_k_other: 'אחר', ms_c_mixed: 'מעורב',
      ms_p_quality: 'איכות', ms_p_speed: 'מהירות', ms_p_fresh: 'עדכניות', ms_p_unique: 'ייחודיות',
      ms_e_fetch: 'לא הצלחתי לקרוא את המקור (חיבור, CORS או כתובת שגויה).', ms_e_need_token: 'צריך מפתח גישה כדי לבדוק.', ms_e_tg_line: 'ערוצי Telegram נספרים דרך החשבון – הבדיקה תרוץ ברקע.',
      ms_e_type: 'לא זוהה סוג. בחרו סוג ידנית.', ms_mixed: 'כתובת http במכשיר הזה עובדת רק דרך העוזר המקומי או האפליקציה.', ms_ai_fix: 'הצעה לתיקון: %s', ms_apply: 'החלה',
      ms_local: 'קובץ גדול – נשמר רק במכשיר הזה.', ms_tok_local: 'המפתח נשמר רק במכשיר הזה – הגדירו סיסמת סנכרון כדי להעביר.', ms_full: 'הרשימה מלאה (%s) – מחקו מקור כדי להוסיף.',
      ms_builtin: 'מקורות מובנים', ms_added: 'המקור נוסף', ms_none: 'עוד לא הוספתם מקורות.', },
    en: {ms_big: 'The file is too large (up to %s MB).', ms_portal: 'MAC portals (Stalker / MAG) are not supported. Ask the provider for an M3U link or Xtream details.',
      ms_title: 'My sources', ms_skip_no_key: 'access key missing', ms_skip_auth: 'the key was refused', ms_skip_not_checked: 'not checked yet - open it in My sources and check it', ms_skip_drive_unreachable: 'the folder did not open', ms_skip_signed_out: 'not signed in', ms_skip_error: 'the source did not answer', ms_skip_stopped: 'stopped', ms_skip_content: 'not for this kind (%s)', ms_skip_no_title: 'no name to search', ms_skip_no_episode: 'no episode number', ms_skip_http: 'server error %s', ms_skip_none_added: 'no sources added', ms_intro: 'Every source you added yourself, in one place: add, check, edit, switch off, delete and order. Every active source is part of every relevant search until you delete it.',
      ms_add: 'Add a source', ms_checker: 'Source checker', ms_paste: 'Paste', ms_file: 'Choose a file', ms_qr: 'Scan QR', ms_input: 'Link, @channel, or list content', ms_type: 'Type', ms_type_auto: 'detected',
      ms_name: 'Name', ms_content: 'Content', ms_token: 'Access key (kept only in encrypted sync)', ms_user: 'User name', ms_pass: 'Password', ms_check: 'Check', ms_add_go: 'Add', ms_save: 'Save',
      
      ms_low_warn: 'Low score or no valid items - you can still add it.', 
      ms_on: 'On', ms_off: 'Off', ms_edit: 'Edit', ms_recheck: 'Check again',
      ms_up: 'Up', ms_down: 'Down', ms_del: 'Delete', ms_del_q: 'Delete "%s"? It is removed from every device.', 
      ms_k_movie: 'Movies', ms_k_series: 'Series/episodes', ms_k_live: 'Live channels', ms_k_radio: 'Radio', ms_k_other: 'Other', ms_c_mixed: 'Mixed',
      ms_p_quality: 'Quality', ms_p_speed: 'Speed', ms_p_fresh: 'Freshness', ms_p_unique: 'Uniqueness',
      ms_e_fetch: 'Could not read the source (connection, CORS or a wrong address).', ms_e_need_token: 'An access key is needed to check it.', ms_e_tg_line: 'Telegram channels are counted through the account - the check runs in the background.',
      ms_e_type: 'Type not recognised. Pick one by hand.', ms_mixed: 'An http address works on this device only through the local helper or the app.', ms_ai_fix: 'Suggested fix: %s', ms_apply: 'Apply',
      ms_local: 'Large file - kept on this device only.', ms_tok_local: 'The key stays on this device - set a sync password to move it.', ms_full: 'The list is full (%s) - delete a source to add one.',
      ms_builtin: 'Built-in sources', ms_added: 'Source added', ms_none: 'You have not added sources yet.', },
    ru: {ms_big: 'Файл слишком большой (до %s МБ).', ms_portal: 'MAC-порталы (Stalker / MAG) не поддерживаются. Попросите у провайдера ссылку M3U или данные Xtream.',
      ms_title: 'Мои источники', ms_skip_no_key: 'нет ключа доступа', ms_skip_auth: 'ключ отклонён', ms_skip_not_checked: 'ещё не проверен — откройте его в «Мои источники» и проверьте', ms_skip_drive_unreachable: 'папка не открылась', ms_skip_signed_out: 'вход не выполнен', ms_skip_error: 'источник не ответил', ms_skip_stopped: 'остановлено', ms_skip_content: 'не для этого типа (%s)', ms_skip_no_title: 'нет названия для поиска', ms_skip_no_episode: 'нет номера серии', ms_skip_http: 'ошибка сервера %s', ms_skip_none_added: 'источники не добавлены', ms_intro: 'Все источники, добавленные вами, в одном месте: добавление, проверка, правка, отключение, удаление и порядок. Каждый активный источник участвует во всех подходящих поисках, пока вы его не удалите.',
      ms_add: 'Добавить источник', ms_checker: 'Проверка источника', ms_paste: 'Вставить', ms_file: 'Выбрать файл', ms_qr: 'Сканировать QR', ms_input: 'Ссылка, @канал или содержимое списка', ms_type: 'Тип', ms_type_auto: 'определено',
      ms_name: 'Название', ms_content: 'Контент', ms_token: 'Ключ доступа (только в зашифрованной синхронизации)', ms_user: 'Имя пользователя', ms_pass: 'Пароль', ms_check: 'Проверить', ms_add_go: 'Добавить', ms_save: 'Сохранить',
      
      ms_low_warn: 'Низкая оценка или нет рабочих - добавить всё равно можно.', 
      ms_on: 'Вкл', ms_off: 'Выкл', ms_edit: 'Изменить', ms_recheck: 'Проверить снова',
      ms_up: 'Вверх', ms_down: 'Вниз', ms_del: 'Удалить', ms_del_q: 'Удалить «%s»? Он исчезнет на всех устройствах.', 
      ms_k_movie: 'Фильмы', ms_k_series: 'Сериалы/серии', ms_k_live: 'ТВ-каналы', ms_k_radio: 'Радио', ms_k_other: 'Другое', ms_c_mixed: 'Смешанный',
      ms_p_quality: 'Качество', ms_p_speed: 'Скорость', ms_p_fresh: 'Свежесть', ms_p_unique: 'Уникальность',
      ms_e_fetch: 'Не удалось прочитать источник (связь, CORS или неверный адрес).', ms_e_need_token: 'Для проверки нужен ключ доступа.', ms_e_tg_line: 'Каналы Telegram считаются через аккаунт - проверка идёт в фоне.',
      ms_e_type: 'Тип не определён. Выберите вручную.', ms_mixed: 'Адрес http на этом устройстве работает только через локальный помощник или приложение.', ms_ai_fix: 'Предлагаемое исправление: %s', ms_apply: 'Применить',
      ms_local: 'Большой файл - хранится только на этом устройстве.', ms_tok_local: 'Ключ хранится только здесь - задайте пароль синхронизации, чтобы перенести.', ms_full: 'Список полон (%s) - удалите источник, чтобы добавить.',
      ms_builtin: 'Встроенные источники', ms_added: 'Источник добавлен', ms_none: 'Вы ещё не добавили источники.', },
  });

  // 9.0.1: the numbers on every bar, per-type 'valid out of', the playable headline, sections, masked addresses
  TN.i18n.add({
    he: {ms_sec_addr: 'כתובת', ms_sec_type: 'סוג ותוכן', 
      
      
      
      ms_show: 'הצגה', ms_hide: 'הסתרה', ms_secret_note: 'הכתובת מכילה מפתח – הוא מוסתר.',
      ms_why_torrent: 'טורנט (לא נבדק)', ms_why_debrid: 'דבריד – ממתין לאימות', 
      ms_why_sample: 'קטע דוגמה', ms_why_timeout: 'זמן תגובה', ms_why_cors: 'נחסם בדפדפן', ms_why_no_answer: 'אין תשובה', ms_why_dns: 'שרת לא קיים', ms_why_placeholder: 'קובץ ממלא מקום',
      ms_reasons: 'סיבות'},
    en: {ms_sec_addr: 'Address', ms_sec_type: 'Type and content', 
      
      
      
      ms_show: 'Show', ms_hide: 'Hide', ms_secret_note: 'The address holds a key - it is hidden.',
      ms_why_torrent: 'torrent (not probed)', ms_why_debrid: 'debrid - awaiting verification', 
      ms_why_sample: 'sample clip', ms_why_timeout: 'timeout', ms_why_cors: 'blocked by browser', ms_why_no_answer: 'no answer', ms_why_dns: 'no such server', ms_why_placeholder: 'placeholder file',
      ms_reasons: 'Reasons'},
    ru: {ms_sec_addr: 'Адрес', ms_sec_type: 'Тип и содержимое', 
      
      
      
      ms_show: 'Показать', ms_hide: 'Скрыть', ms_secret_note: 'В адресе есть ключ - он скрыт.',
      ms_why_torrent: 'торрент (не проверялся)', ms_why_debrid: 'дебрид - ждёт проверки', 
      ms_why_sample: 'сэмпл', ms_why_timeout: 'тайм-аут', ms_why_cors: 'заблокировано браузером', ms_why_no_answer: 'нет ответа', ms_why_dns: 'нет такого сервера', ms_why_placeholder: 'файл-заглушка',
      ms_reasons: 'Причины'},
  });
  const t = (k, ...a) => TN.t(k, ...a);
  const esc = TN.esc;
  const STREMIO_CAP = 40;

  // ---- storage (validated on read)
  const getList = () => sanitize(TN.get(STORE, []));
  // 9.0.1: any list change (save, edit, on/off, delete, order) drops the cached search answers at once
  const putList = (l) => { try { CACHE.clear(); } catch (e) { /* before init */ } return TN.put(STORE, l.map((x) => { const y = Object.assign({}, x); delete y.migrated; delete y.needsMove; if (y.check) { y.check = Object.assign({}, y.check); delete y.check._index; delete y.check._keys; } return y; })); };
  const getTokens = () => { const v = TN.get(TOKENS, {}); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; };
  const putToken = (id, tok) => { const all = Object.assign({}, getTokens()); if (tok) all[id] = tok; else delete all[id]; TN.put(TOKENS, all); };
  function ensureMigrated() {
    const l = TN.get(STORE, null);
    const m = migrate([], {sources_addons: TN.get('sources_addons', []), iptv_own: TN.get('iptv_own', []), epg_own: TN.get('epg_own', []), radio_own: TN.get('radio_own', []), tg_pins: TN.get('tg_pins', [])});
    if (!Array.isArray(l)) { putList(m); return sanitize(m); }
    // 7.0.3 (single tool): a source added later by the older pages (Live sources, Telegram pins, Kodi Stremio sync)
    // joins the list; a tombstoned one stays out
    const cur = sanitize(l), tombs = TN.get(TOMBS, {}) || {};
    const have = new Set(cur.map((x) => x.type + '|' + normUrl(x.url || 'name:' + x.name)));
    const add = m.filter((x) => !tombs[x.id] && !have.has(x.type + '|' + normUrl(x.url || 'name:' + x.name)) && !cur.some((y) => y.id === x.id));
    if (!add.length) return cur;
    const next = renumber(cur.concat(add));
    putList(next);
    return sanitize(next);
  }
  // ---- the search index of self sources: IndexedDB (never localStorage), memory fallback
  const MEM_IDX = new Map();
  function idb() {
    return new Promise((res) => {
      try { const r = indexedDB.open('tn_mysrc', 1); r.onupgradeneeded = () => r.result.createObjectStore('idx'); r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch (e) { res(null); }
    });
  }
  async function idxPut(id, rows) {
    MEM_IDX.set(id, rows);
    const db = await idb(); if (!db) return;
    try { db.transaction('idx', 'readwrite').objectStore('idx').put(rows, 'mysrc_idx_' + id); } catch (e) { /* memory only */ }
  }
  async function idxGet(id) {
    if (MEM_IDX.has(id)) return MEM_IDX.get(id);
    const db = await idb(); if (!db) return null;
    return new Promise((res) => { try { const r = db.transaction('idx').objectStore('idx').get('mysrc_idx_' + id); r.onsuccess = () => { if (r.result) MEM_IDX.set(id, r.result); res(r.result || null); }; r.onerror = () => res(null); } catch (e) { res(null); } });
  }
  async function idxDrop(id) { MEM_IDX.delete(id); const db = await idb(); if (!db) return; try { db.transaction('idx', 'readwrite').objectStore('idx').delete('mysrc_idx_' + id); } catch (e) { /* fine */ } }

  // ---- facade adapters: keep the existing stores in step (their own search + Kodi keep working)
  function facadeWrite(e, on) {
    const st = FACADE[e.type];
    if (!st || (e.local && on && !(e.rows && e.rows.length))) return;   // a local list whose rows are elsewhere is never re-written, but Off / Delete still removes it
    if (st === 'sources_addons') {
      const l = (TN.get(st, []) || []).filter((u) => addonBase(u) !== addonBase(e.url));
      TN.put(st, on ? l.concat([addonBase(e.url)]).slice(0, STREMIO_CAP) : l);
    } else if (st === 'iptv_own') {
      const cur = TN.get(st, []) || [];
      if (e.type === 'xtream') {
        // the address is built from mysrc_tokens when the list is read (iptv.js xtreamLists); Off / Delete removes a migrated
        // get.php entry (with its password) from the synced store
        if (!on) TN.put(st, cur.filter((x) => !(x && x.url && normUrl(stripSecrets(x.url)) === normUrl(e.url))));
        return;
      }
      const fileLike = !e.url || /^file:/i.test(e.url);
      if (fileLike) {
        // 7.0.3: a pasted text / an uploaded file is keyed by its name and carries its rows (never url '' - that matched every file list)
        const nm = str(e.name);
        const l = cur.filter((x) => !(x && !x.url && str(x.name) === nm));
        if (on && !(e.rows && e.rows.length)) return;
        TN.put(st, on ? l.concat([{name: nm, rows: e.rows}]) : l);
        return;
      }
      const l = cur.filter((x) => !(x && x.url && normUrl(x.url) === normUrl(e.url)));
      TN.put(st, on ? l.concat([{name: e.name, url: e.url}]) : l);
    } else if (st === 'epg_own') {
      const l = (TN.get(st, []) || []).filter((x) => normUrl(typeof x === 'string' ? x : x && x.url) !== normUrl(e.url));
      TN.put(st, on ? l.concat([e.url]) : l);
    } else if (st === 'radio_own') {
      const l = (TN.get(st, []) || []).filter((x) => !(x && normUrl(x.url) === normUrl(e.url)));
      TN.put(st, on && /^https:\/\//i.test(e.url) ? l.concat([{name: e.name, url: e.url}]) : l);
    } else if (st === 'tg_pins') {
      const user = (/t\.me\/([A-Za-z][A-Za-z0-9_]{3,31})$/.exec(e.url) || [])[1];
      const cur = TN.get(st, []) || [];
      const tid = e.tgId || (/^tg:(.+)$/.exec(str(e.url)) || [])[1] || '';
      const hit = (x) => !!(x && ((user && x.username === user) || ('tg:' + x.id) === e.url || (tid && String(x.id) === String(tid))));
      if (!on) { TN.put(st, cur.filter((x) => !hit(x))); return; }
      if (cur.some(hit)) return;                     // 7.0.3: an existing pin keeps its real chat id and fields
      if (user) TN.put(st, cur.concat([{id: '@' + user, username: user, title: e.name}]));
      else if (tid) TN.put(st, cur.concat([{id: /^-?\d+$/.test(tid) ? Number(tid) : tid, title: e.name}]));   // back On: re-added, not lost
    }
  }

  // 9.0.1: the three list changes in one place (UI + tests): every enabled source joins the search pool at once
  // (Stremio -> sources_addons = the per-title link sheet; M3U/Xtream -> iptv_own = live; radio -> radio_own;
  // XMLTV -> epg_own; Telegram -> tg_pins; the 'self' types -> this 'mysrc' search provider), and leaves it on Off / Delete
  function saveEntry(e, edit, o) {
    o = o || {};
    if (edit) {
      e.on = edit.on; e.added = edit.added; if (edit.tgId) e.tgId = edit.tgId;
      if (normUrl(edit.url) !== normUrl(e.url) || edit.type !== e.type) { facadeWrite(edit, false); if (!o.index) idxDrop(e.id); }
    }
    if (o.index) idxPut(e.id, o.index);
    if (o.keys) idxPut('keys_' + e.id, o.keys);
    if (o.token) putToken(e.id, o.token);
    putList(upsert(getList(), e));
    if (e.on) facadeWrite(e, true);
    return e;
  }
  function setOn(id, on) {
    const s = getList().find((x) => x.id === id);
    if (!s) return null;
    putList(toggle(getList(), id, on));
    facadeWrite(Object.assign({}, s, {on: !!on}), !!on);
    return s;
  }
  function deleteEntry(id) {
    const s = getList().find((x) => x.id === id);
    if (!s) return null;
    const out = remove(getList(), id, TN.get(TOMBS, {}) || {});
    putList(out.list); TN.put(TOMBS, out.tombs);
    facadeWrite(s, false); putToken(id, null); idxDrop(id); idxDrop('keys_' + id);
    return s;
  }

  // ---- 9.5: srcstat.js + srcscan.js, once
  let readyP = null;
  const ready = () => (S && X ? Promise.resolve() : readyP = readyP || Promise.resolve().then(() => TN.loadScript('srcstat.js')).then(() => TN.loadScript('srcscan.js'))
    .then(() => { S = root.TNSrcStat; X = root.TNSrcScan; }, (e) => { readyP = null; throw e; }));
  // ---- network for checks: direct fetch, then the local helper (iptv.fetchText) when CORS blocks
  async function fetchText(url, o) {
    o = o || {};
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    const tm = ac ? setTimeout(() => ac.abort(), LIM.pageMs) : null;
    const onAb = () => { if (ac) ac.abort(); };
    if (o.signal && ac) o.signal.addEventListener('abort', onAb, {once: true});
    try {
      const r = await fetch(url, {headers: o.headers || {}, signal: ac ? ac.signal : o.signal, cache: 'no-store'});
      if (!r.ok) { const he = new Error('http ' + r.status); he.status = r.status; he.retryAfter = +r.headers.get('retry-after') || 0; throw he; }
      const part = {}, text = await M3.readText(r, 0, part);      // past the limit: the part that was read
      if (part.cut) o.cut = true;                                 // ... and the totals are "at least"
      return text;
    } catch (e) {
      // 11.13.0: only readText's own codes ('media', 'big', 'gzip'): a timeout or a cancel is a DOMException whose numeric
      // code (20) also passed here, so a source that did not answer in time read as an empty one (no error, no retry)
      if (typeof e.code === 'string' && e.code) return '';         // the broadcast itself / far too large: nothing to read
      if (o.headers && Object.keys(o.headers).length) throw e;   // never send a token through another path
      if ((o.signal && o.signal.aborted) || (ac && ac.signal.aborted) || e.status) throw e;   // only a CORS / network failure tries the helper
      const I = await TN.provider('iptv').catch(() => null);
      if (I && I.fetchText) return I.fetchText(url, o);
      throw e;
    } finally { if (tm) clearTimeout(tm); if (o.signal) o.signal.removeEventListener('abort', onAb); }
  }
  const playing = () => [...document.querySelectorAll('video,audio')].some((v) => !v.paused && !v.ended) || !!document.querySelector('.pl-host');
  // hashes of what each source holds (links of an add-on, titles of a list): this device only, for "already in another source"
  async function keysFor(id) {
    const on = getList().filter((x) => x.id !== id && x.on), sets = {links: new Set(), titles: new Set()};
    for (const x of on) { const k = await idxGet('keys_' + x.id); if (k && sets[k.t]) k.k.forEach((h) => sets[k.t].add(h)); }
    return (t0) => sets[t0];
  }
  async function makeCtx(src, signal, onStep, bg) {
    await ready();
    const Sp = await TN.provider('sources').catch(() => null);
    const matcher = await TN.provider('matcher').catch(() => null);
    const drives = src.type === 'drive' ? await TN.provider('drives') : null;
    // (a drive itself just listed its files: no file is touched for a check)
    const probe = drives ? async () => ({status: 206}) : makeProbe(root.fetch ? root.fetch.bind(root) : null, {placeholderWhy: Sp && Sp.placeholderWhy});
    const tok = getTokens()[src.id] || src._token || null;
    // debrid rows through the existing RD verifier (noAdd: never starts a download) when the owner has RD
    const rdVerify = root.TNRdv ? async (rows, sig) => {
      const rr = rows.slice(0, 12).map((x) => ({url: x.url, label: x.name, rd: true}));
      await root.TNRdv.verify(rr, {signal: sig, limit: 12});
      const m = new Map(); rr.forEach((x) => m.set(x.url, root.TNRdv.state(x))); return m;
    } : null;
    const cl = document.documentElement && document.documentElement.classList;
    return {driveList: drives ? (u, sig) => drives.list(u, true, sig) : null, fetchText, probe, signal, onStep, token: tok, matcher, rdVerify, bg, playing, weak: !!(cl && cl.contains('lite')), gapMs: bg ? 600 : 120, perHost: bg ? 1 : 3, conc: bg ? 2 : 6, keysOf: await keysFor(src.id)};
  }
  const runCheck = async (src, signal, onStep, prio) => {
    const ctx = await makeCtx(src, signal, onStep, prio === 'bg');
    // the harmony scheduler (TN.net) when present, else run directly. 7.0.3 integration: TN.net knows
    // 'play' | 'first' | 'user' | 'bg' - a button press is 'user', the idle re-check is 'bg' (waits while playing)
    const job = () => deepCheck(src, ctx);
    return TN.net && TN.net.run ? TN.net.run(job, {prio: prio || 'user', signal: signal || undefined}) : job();
  };
  function saveCheck(id, c) {
    if (c._index) idxPut(id, c._index);
    if (c._keys) idxPut('keys_' + id, c._keys);
    putList(getList().map((x) => (x.id === id ? Object.assign({}, x, {check: X.keep(x.check, c)}) : x)));
  }
  // after "check all": every source against all the others, also those checked after it
  async function fillDup() {
    for (const s of getList().filter((x) => x.on && x.check && x.check.v === 2 && !x.check.err)) {
      const own = await idxGet('keys_' + s.id), other = own && (await keysFor(s.id))(own.t);
      if (!other || !other.size || !own.k.length) continue;
      const c = Object.assign({}, s.check, {dup: [own.k.filter((k) => other.has(k)).length, own.k.length]});
      if (s.check.dup && s.check.dup[0] === c.dup[0] && s.check.dup[1] === c.dup[1]) continue;
      const sc = S.score(c); c.score = sc.score; c.conf = sc.conf; c.cap = sc.cap;
      putList(getList().map((x) => (x.id === s.id ? Object.assign({}, x, {check: c}) : x)));
    }
  }

  // ---- UI bits
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  const btn = (text, fn, ghost) => TN.button('btn' + (ghost ? ' ghost' : ''), text, fn);
  const kindLabel = (k) => t('ms_k_' + k);
  const contentLabel = (c) => (c === 'mixed' ? t('ms_c_mixed') : kindLabel(c));
  function section(title) { const s0 = el('section', 'ms-sec'); s0.style.cssText = 'margin:10px 0;padding:10px 12px;border:1px solid var(--line,rgba(127,127,127,.25));border-radius:10px'; s0.append(el('h3', '', title)); s0.firstChild.style.cssText = 'margin:0 0 6px;font-size:1em'; return s0; }
  // ---- the source card (9.5): the numbers come only from srcstat.js, the words of a verdict too
  TN.i18n.add({
    he: {ms_nolink: 'אין לפריט הזה קישור שאפשר לנגן.', ms_season: 'עונה %s', ms_specials: 'מיוחדים', ms_ep: 'פרק %s', ms_more: 'עוד', ms_details: 'פרטים', ms_details_x: 'סגירת הפרטים', ms_stop: 'עצירה', ms_all: 'בדיקת הכול', ms_all_stop: 'עצירת הבדיקה', ms_sort_own: 'הסדר שלי', ms_sort_score: 'לפי ציון', ms_sort: 'סדר',
      ms_today: 'היום %s', ms_yday: 'אתמול %s', ms_at: 'נבדק %s', ms_sum_h: 'כל המקורות יחד', ms_sum_n: '%s מקורות פעילים, %s נבדקו', ms_sum_old: '%s עם בדיקה ישנה (לא נספרים כאן)', ms_sum_err: '%s לא ענו לבדיקה',
      ms_sum_dup: 'הרשימות נספרות יחד, כולל כפילויות ביניהן', ms_rep: 'מוכנים לפי דיווח המקור, הניגון לא נבדק', ms_sum_set: 'כותרים', ms_best_movie: 'הכי טוב לסרטים', ms_best_series: 'הכי טוב לסדרות', ms_run_t: 'שואל על כותרים: %s מתוך %s', ms_run_l: 'בודק קישורים: %s מתוך %s', ms_run_c: 'קורא קטלוגים: %s כותרים', ms_run_0: 'מתחיל לבדוק…', ms_wait: 'ממתין בתור…',
      ms_pt_time: 'תוצאה חלקית: נגמר הזמן לבדיקה', ms_pt_stop: 'תוצאה חלקית: הבדיקה נעצרה', ms_pt_play: 'תוצאה חלקית: הבדיקה נעצרה כי התחיל ניגון', ms_pt_limit: 'תוצאה חלקית: המקור הפסיק לענות או ביקש להאט', ms_weak: 'במכשיר הזה נבדק מדגם קטן יותר',
      ms_fail: 'ניסיון הבדיקה האחרון לא הצליח (%s)', ms_up_by: 'עלה ב-%s', ms_dn_by: 'ירד ב-%s', ms_h_kind: 'סוג', ms_h_found: 'נמצאו', ms_h_any: 'עם קישור', ms_h_works: 'עובדים', ms_h_broken: 'שבורים', ms_h_ready: 'מוכנים*', ms_h_open: 'לא נבדק',
      ms_n_ready: '* מוכנים: כך מדווח המקור או שירות הדבריד. הם לא נבדקו בפועל ולא נספרים כעובדים.', ms_n_set: 'תוסף כזה לא מוסר כמה כותרים יש לו. לכן שואלים אותו על אותם %s כותרים קבועים (חדש, פופולרי, קלאסי, ילדים, תיעודי, ישראלי, רוסי, קוריאני, סיני ואנימה).', ms_n_own: 'נבדקו %s כותרים שנבחרו באקראי מתוך הקטלוג של התוסף.',
      ms_n_est: 'טווח = הערכה (95%) לפי מדגם אקראי. מה שלא נבדק לא נספר כעובד.', ms_d_lang: 'שפת שמע בשם הקובץ', ms_en: 'אנגלית', ms_he: 'עברית', ms_ru: 'רוסית', ms_d_4k: 'עם 4K', ms_d_links: 'קישורים לכותר (חציון)', ms_d_slow: 'תשובה איטית', ms_d_wrong: 'קבצים של כותר אחר', ms_d_dup: 'כבר קיים במקור אחר', ms_d_only: 'כותרים שיש רק כאן',
      ms_d_cat: 'כותרים בקטלוג', ms_d_movie: 'סרטים שונים', ms_d_series: 'סדרות שונות', ms_d_episode: 'פרקים שונים', ms_d_fresh: 'הפריט האחרון נוסף', ms_days: 'לפני %s ימים', ms_d_tvg: 'ערוצים עם מזהה ללוח שידורים', ms_d_ahead: 'לוח השידורים מגיע עד', ms_ahead: 'עוד %s ימים', ms_least: 'לפחות %s',
      ms_p_h: 'ממה מורכב הציון', ms_p_works: 'קישורים שעובדים', ms_p_size: 'כמות', ms_p_cover: 'כותרים עם קישור', ms_p_ready: 'מוכן לניגון', ms_p_right: 'התאמה לכותר', ms_p_none: 'לא ידוע, לא נספר', ms_conf: 'מידת הביטחון בציון', ms_conf_high: 'גבוהה', ms_conf_mid: 'בינונית', ms_conf_low: 'נמוכה',
      ms_cap_notest: 'הציון מוגבל: שום קישור לא נבדק בפועל.', ms_cap_few: 'הציון מוגבל: נבדקו מעט קישורים.', ms_cap_partial: 'הציון מוגבל: הבדיקה חלקית.', ms_cap_some: 'הציון מוגבל: חלק מהקישורים שנבדקו שבורים.', ms_cap_broken: 'הציון מוגבל: רוב הקישורים שנבדקו שבורים.', ms_cap_narrow: 'הציון מוגבל: לרוב הכותרים אין קישור.', ms_cap_none: 'אין כאן קישור שעובד.', ms_old_n: 'הבדיקה נעשתה בשיטה הקודמת, שניפחה מספרים. היא לא מוצגת ולא נספרת. בדיקה חוזרת תציג נתונים מדויקים.',
      ms_why_uncached: 'דבריד: עדיין לא מוכן', ms_why_cached: 'דבריד: מסומן כמוכן', ms_why_verified: 'דבריד: אומת מול השירות', ms_why_scheme: 'שידור שנפתח רק ב-Kodi', ms_g_h: 'לפי סוג כותר', ms_g_new: 'חדשים', ms_g_pop: 'פופולריים', ms_g_classic: 'קלאסיים', ms_g_kids: 'ילדים', ms_g_doc: 'תיעודי', ms_g_il: 'ישראלי', ms_g_ru: 'רוסי', ms_g_ko: 'קוריאני', ms_g_zh: 'סיני', ms_g_anime: 'אנימה', ms_t_stremio: 'תוסף Stremio', ms_t_m3u: 'רשימת M3U', ms_t_xtream: 'Xtream', ms_t_xmltv: 'לוח שידורים', ms_t_tg: 'ערוץ Telegram', ms_t_radio: 'תחנת רדיו', ms_t_direct: 'קישור ישיר', ms_t_dir: 'תיקייה', ms_t_rss: 'פיד', ms_t_json_catalog: 'קטלוג JSON', ms_t_json_list: 'רשימת JSON', ms_t_list: 'רשימת קישורים', ms_e_nosample: 'התוסף דורש בחירה או חיפוש, ולכן אי אפשר לדגום אותו.'},
    en: {ms_nolink: 'This item has no link that can be played.', ms_season: 'Season %s', ms_specials: 'Specials', ms_ep: 'Episode %s', ms_more: 'More', ms_details: 'Details', ms_details_x: 'Close details', ms_stop: 'Stop', ms_all: 'Check all', ms_all_stop: 'Stop checking', ms_sort_own: 'My order', ms_sort_score: 'By score', ms_sort: 'Order',
      ms_today: 'today %s', ms_yday: 'yesterday %s', ms_at: 'Checked %s', ms_sum_h: 'All sources together', ms_sum_n: '%s active sources, %s checked', ms_sum_old: '%s with an old check (not counted here)', ms_sum_err: '%s did not answer the check',
      ms_sum_dup: 'Lists are added up, titles in several lists are counted each time', ms_rep: 'Ready as reported by the source, playback not tested', ms_sum_set: 'Titles with a link', ms_best_movie: 'Best for films', ms_best_series: 'Best for series', ms_run_t: 'Asking for titles: %s of %s', ms_run_l: 'Testing links: %s of %s', ms_run_c: 'Reading catalogues: %s titles', ms_run_0: 'Starting…', ms_wait: 'Waiting its turn…',
      ms_pt_time: 'Partial result: the check ran out of time', ms_pt_stop: 'Partial result: the check was stopped', ms_pt_play: 'Partial result: stopped because something started playing', ms_pt_limit: 'Partial result: the source stopped answering or asked to slow down', ms_weak: 'This device tests a smaller sample',
      ms_fail: 'The last try to check it did not succeed (%s)', ms_up_by: 'up %s', ms_dn_by: 'down %s', ms_h_kind: 'Kind', ms_h_found: 'Found', ms_h_any: 'With a link', ms_h_works: 'Work', ms_h_broken: 'Broken', ms_h_ready: 'Ready*', ms_h_open: 'Not tested',
      ms_n_ready: '* Ready: reported by the source or the debrid service. Not really tested, and not counted as working.', ms_n_set: 'An add-on like this does not say how many titles it has, so it is asked for the same %s fixed titles (new, popular, classic, kids, documentary, Israeli, Russian, Korean, Chinese and anime).', ms_n_own: '%s titles picked at random from the add-on\'s own catalogue were tested.',
      ms_n_est: 'A range is an estimate (95%) from a random sample. What was not tested is not counted as working.', ms_d_lang: 'Sound language in the file name', ms_en: 'English', ms_he: 'Hebrew', ms_ru: 'Russian', ms_d_4k: 'With 4K', ms_d_links: 'Links per title (median)', ms_d_slow: 'Slow answer', ms_d_wrong: 'Files of another title', ms_d_dup: 'Already in another source', ms_d_only: 'Titles found only here',
      ms_d_cat: 'Titles in its catalogues', ms_d_movie: 'Different films', ms_d_series: 'Different series', ms_d_episode: 'Different episodes', ms_d_fresh: 'Newest item added', ms_days: '%s days ago', ms_d_tvg: 'Channels with a guide id', ms_d_ahead: 'The guide reaches', ms_ahead: '%s days ahead', ms_least: 'at least %s',
      ms_p_h: 'What the score is made of', ms_p_works: 'Links that work', ms_p_size: 'Quantity', ms_p_cover: 'Titles with a link', ms_p_ready: 'Ready to play', ms_p_right: 'Right title', ms_p_none: 'not known, not counted', ms_conf: 'Confidence in the score', ms_conf_high: 'high', ms_conf_mid: 'medium', ms_conf_low: 'low',
      ms_cap_notest: 'Score limited: no link was really tested.', ms_cap_few: 'Score limited: only a few links were tested.', ms_cap_partial: 'Score limited: the check is partial.', ms_cap_some: 'Score limited: some of the tested links are broken.', ms_cap_broken: 'Score limited: most tested links are broken.', ms_cap_narrow: 'Score limited: most titles have no link.', ms_cap_none: 'No working link here.', ms_old_n: 'This check was made the previous way, which inflated the numbers. It is not shown or counted. Check again for exact data.',
      ms_why_uncached: 'debrid: not ready yet', ms_why_cached: 'debrid: marked ready', ms_why_verified: 'debrid: confirmed by the service', ms_why_scheme: 'stream that only Kodi opens', ms_g_h: 'By kind of title', ms_g_new: 'New', ms_g_pop: 'Popular', ms_g_classic: 'Classic', ms_g_kids: 'Kids', ms_g_doc: 'Documentary', ms_g_il: 'Israeli', ms_g_ru: 'Russian', ms_g_ko: 'Korean', ms_g_zh: 'Chinese', ms_g_anime: 'Anime', ms_t_stremio: 'Stremio add-on', ms_t_m3u: 'M3U list', ms_t_xtream: 'Xtream', ms_t_xmltv: 'TV guide', ms_t_tg: 'Telegram channel', ms_t_radio: 'Radio station', ms_t_direct: 'Direct link', ms_t_dir: 'Folder', ms_t_rss: 'Feed', ms_t_json_catalog: 'JSON catalogue', ms_t_json_list: 'JSON list', ms_t_list: 'Link list', ms_e_nosample: 'The add-on needs a choice or a search, so it cannot be sampled.'},
    ru: {ms_nolink: 'Для этого пункта нет ссылки для просмотра.', ms_season: 'Сезон %s', ms_specials: 'Спецвыпуски', ms_ep: 'Серия %s', ms_more: 'Ещё', ms_details: 'Подробно', ms_details_x: 'Скрыть', ms_stop: 'Стоп', ms_all: 'Проверить все', ms_all_stop: 'Остановить', ms_sort_own: 'Мой порядок', ms_sort_score: 'По оценке', ms_sort: 'Порядок',
      ms_today: 'сегодня %s', ms_yday: 'вчера %s', ms_at: 'Проверено %s', ms_sum_h: 'Все источники вместе', ms_sum_n: 'Активных источников: %s, проверено: %s', ms_sum_old: 'Со старой проверкой: %s (здесь не учтены)', ms_sum_err: 'Не ответили на проверку: %s',
      // 11.10.0: a count as 'label: n' - the Russian noun after a number changes with it (21 названий, 22 оценок were wrong)
      ms_sum_dup: 'Списки сложены вместе, с повторами между ними', ms_rep: 'Готово по данным источника, воспроизведение не проверено', ms_sum_set: 'Названия', ms_best_movie: 'Лучший для фильмов', ms_best_series: 'Лучший для сериалов', ms_run_t: 'Запрос названий: %s из %s', ms_run_l: 'Проверка ссылок: %s из %s', ms_run_c: 'Чтение каталогов, названий: %s', ms_run_0: 'Начинаем…', ms_wait: 'Ждёт очереди…',
      ms_pt_time: 'Неполный результат: время проверки вышло', ms_pt_stop: 'Неполный результат: проверка остановлена', ms_pt_play: 'Неполный результат: началось воспроизведение', ms_pt_limit: 'Неполный результат: источник перестал отвечать или просит замедлиться', ms_weak: 'На этом устройстве выборка меньше',
      ms_fail: 'Последняя попытка проверки не удалась (%s)', ms_up_by: 'выше на %s', ms_dn_by: 'ниже на %s', ms_h_kind: 'Вид', ms_h_found: 'Найдено', ms_h_any: 'Есть ссылка', ms_h_works: 'Рабочие', ms_h_broken: 'Битые', ms_h_ready: 'Готовы*', ms_h_open: 'Нет теста',
      ms_n_ready: '* Готовы: так сообщает источник или дебрид-сервис. На деле не проверены и рабочими не считаются.', ms_n_set: 'Такой аддон не сообщает, сколько у него названий, поэтому его спрашивают об одних и тех же %s названиях (новые, популярные, классика, детские, документальные, израильские, русские, корейские, китайские и аниме).', ms_n_own: 'Проверено случайных названий из каталога аддона: %s.',
      ms_n_est: 'Диапазон - оценка (95%) по случайной выборке. Непроверенное рабочим не считается.', ms_d_lang: 'Язык звука в имени файла', ms_en: 'английский', ms_he: 'иврит', ms_ru: 'русский', ms_d_4k: 'С 4K', ms_d_links: 'Ссылок на название (медиана)', ms_d_slow: 'Медленный ответ', ms_d_wrong: 'Файлы другого названия', ms_d_dup: 'Уже есть в другом источнике', ms_d_only: 'Названия только здесь',
      ms_d_cat: 'Названий в каталогах', ms_d_movie: 'Разных фильмов', ms_d_series: 'Разных сериалов', ms_d_episode: 'Разных серий', ms_d_fresh: 'Последнее добавление', ms_days: '%s дн. назад', ms_d_tvg: 'Каналы с кодом программы', ms_d_ahead: 'Программа охватывает', ms_ahead: 'ещё %s дн.', ms_least: 'не менее %s',
      ms_p_h: 'Из чего состоит оценка', ms_p_works: 'Рабочие ссылки', ms_p_size: 'Количество', ms_p_cover: 'Названия со ссылкой', ms_p_ready: 'Готово к просмотру', ms_p_right: 'То самое название', ms_p_none: 'неизвестно, не учтено', ms_conf: 'Уверенность в оценке', ms_conf_high: 'высокая', ms_conf_mid: 'средняя', ms_conf_low: 'низкая',
      ms_cap_notest: 'Оценка ограничена: ни одна ссылка не проверена на деле.', ms_cap_few: 'Оценка ограничена: проверено мало ссылок.', ms_cap_partial: 'Оценка ограничена: проверка неполная.', ms_cap_some: 'Оценка ограничена: часть проверенных ссылок не работает.', ms_cap_broken: 'Оценка ограничена: большинство проверенных ссылок битые.', ms_cap_narrow: 'Оценка ограничена: у большинства названий нет ссылки.', ms_cap_none: 'Рабочих ссылок нет.', ms_old_n: 'Проверка сделана прежним способом, который завышал числа. Она не показана и не учтена. Проверьте снова.',
      ms_why_uncached: 'дебрид: ещё не готово', ms_why_cached: 'дебрид: отмечено как готовое', ms_why_verified: 'дебрид: подтверждено сервисом', ms_why_scheme: 'поток, который открывает только Kodi', ms_g_h: 'По виду названия', ms_g_new: 'Новые', ms_g_pop: 'Популярные', ms_g_classic: 'Классика', ms_g_kids: 'Детские', ms_g_doc: 'Документальные', ms_g_il: 'Израильские', ms_g_ru: 'Русские', ms_g_ko: 'Корейские', ms_g_zh: 'Китайские', ms_g_anime: 'Аниме', ms_t_stremio: 'Аддон Stremio', ms_t_m3u: 'Список M3U', ms_t_xtream: 'Xtream', ms_t_xmltv: 'Телепрограмма', ms_t_tg: 'Канал Telegram', ms_t_radio: 'Радиостанция', ms_t_direct: 'Прямая ссылка', ms_t_dir: 'Папка', ms_t_rss: 'Лента', ms_t_json_catalog: 'Каталог JSON', ms_t_json_list: 'Список JSON', ms_t_list: 'Список ссылок', ms_e_nosample: 'Аддону нужен выбор или поиск, поэтому выборку сделать нельзя.'},
  });
  const CSS = `
.ms-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,25em),1fr));gap:12px;align-items:start;margin-top:12px}
.ms-card,.ms-sum{box-sizing:border-box;min-width:0;background:var(--s1);border:1px solid var(--line);border-radius:var(--r,12px);padding:14px}
.ms-sum{margin-top:12px}.ms-sum h3{margin:0 0 4px;font-size:1.05em}.ms-sum p,.ms-card p{margin:0}
.ms-card.off{opacity:.75}
.ms-top{display:flex;align-items:center;gap:12px;min-height:44px}
.ms-top h3{flex:1;min-width:0;margin:0;font-size:1.1em;line-height:1.3;overflow-wrap:anywhere;text-align:start}
.ms-sw{flex:none;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:88px;min-height:44px;padding:0;padding-inline-start:8px;border:0;background:none;color:var(--text2);font:inherit;font-size:.9em;cursor:pointer;border-radius:var(--r-s,8px)}
.ms-sw i{position:relative;width:44px;height:26px;border-radius:13px;background:var(--s3);border:1px solid var(--line-strong);box-sizing:border-box}
.ms-sw i::after{content:"";position:absolute;top:2px;inset-inline-start:2px;width:20px;height:20px;border-radius:50%;background:var(--text2)}
.ms-sw[aria-checked="true"] i{background:var(--accent);border-color:var(--accent)}.ms-sw[aria-checked="true"] i::after{inset-inline-start:20px;background:var(--on-accent)}
.ms-meta{display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;margin-top:2px;color:var(--text2);font-size:.9em}
.ms-badge{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:99px;font-weight:700;color:#fff;background:#555f70}
.ms-badge b{font-size:1.05em}.ms-badge.b3{background:#176b34}.ms-badge.b2{background:#1d6a5e}.ms-badge.b1{background:#8a5800}.ms-badge.b0{background:#a12a2a}
.ms-say{margin-top:8px!important;font-weight:600;line-height:1.4}
.ms-rows{display:grid;grid-template-columns:minmax(0,max-content) minmax(24px,1fr) fit-content(70%);gap:7px 12px;align-items:center;margin-top:10px;font-size:.95em}
.ms-rows>span{color:var(--text2)}.ms-rows>b{font-weight:600;font-variant-numeric:tabular-nums;text-align:start}
.ms-bar{position:relative;height:5px;border-radius:3px;background:var(--s3);overflow:hidden}.ms-bar i{position:absolute;inset-block:0;inset-inline-start:0;border-radius:3px;background:var(--accent)}.ms-bar i.lt{opacity:.4}
.ms-foot{margin-top:10px!important;color:var(--text2);font-size:.85em}.ms-foot+.ms-foot{margin-top:2px!important}
.ms-acts.actions{flex-wrap:nowrap;gap:8px;margin-top:12px}.ms-acts.actions>.btn{flex:1 1 auto;min-height:44px;min-width:44px;padding-left:10px;padding-right:10px;white-space:nowrap}
.ms-det{margin-top:12px;padding-top:12px;border-top:1px solid var(--line);font-size:.92em}.ms-det h4{margin:14px 0 4px;font-size:.95em}.ms-det p{margin:8px 0 0;line-height:1.45}
.ms-kv{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px 14px;margin-top:8px}.ms-kv>span{color:var(--text2)}.ms-kv>b{font-weight:600;font-variant-numeric:tabular-nums;text-align:end;max-width:11em}
.ms-tab{width:100%;border-collapse:collapse;margin-top:8px;font-size:.82em;font-variant-numeric:tabular-nums}.ms-tab th,.ms-tab td{padding:6px 3px;text-align:start;border-bottom:1px solid var(--line);font-weight:400;vertical-align:bottom}.ms-tab thead th{color:var(--text2)}.ms-tab td{font-weight:600}
:root:has(.ms-list) .popmenu button{min-height:44px}
.ms-addr{display:flex;align-items:center;gap:8px}.ms-addr small{flex:1;min-width:0;overflow-wrap:anywhere}.ms-addr .btn{flex:none;min-height:44px}`;
  function css() { if (document.getElementById('ms-css')) return; const s = el('style'); s.id = 'ms-css'; s.textContent = CSS; document.head.append(s); }
  const lang = () => (TN.lang ? TN.lang() : 'he');
  const kv = (into, k, v) => { if (v === '' || v == null) return; const b = el('b', '', String(v)); b.dir = 'auto'; into.append(el('span', '', k), b); };
  const ofText = (n, of) => S.text(lang(), 'of', S.num(n), S.num(of));
  function when(at) {
    const d = new Date(at), n = new Date(), day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'), ago = Math.round((day(n) - day(d)) / 864e5);
    return ago === 0 ? t('ms_today', hm) : ago === 1 ? t('ms_yday', hm) : d.getDate() + '.' + (d.getMonth() + 1) + (d.getFullYear() === n.getFullYear() ? '' : '.' + d.getFullYear());
  }
  function badge(c, v) {
    const b = el('span', 'ms-badge b' + v.level);
    if (c && c.v === 2 && c.score != null) b.append(el('b', '', String(c.score)));
    b.append(el('span', '', v.word));
    return b;
  }
  function bars(rows) {
    const g = el('div', 'ms-rows');
    rows.forEach((r) => {
      const bar = el('div'), b = el('b', '', r.value); b.dir = 'auto';
      if (r.pct != null) {
        bar.className = 'ms-bar'; bar.setAttribute('aria-hidden', 'true');
        const i = el('i', r.pct2 == null ? '' : 'lt'); i.style.width = r.pct + '%'; bar.append(i);
        if (r.pct2 != null) { const j = el('i'); j.style.width = r.pct2 + '%'; bar.append(j); }
      }
      g.append(el('span', '', r.label), bar, b);
    });
    return g;
  }
  // everything that is not on the card itself
  function details(c, s, all) {
    const d = el('div', 'ms-det'), L = lang();
    if (s && s.url && !/^file:/i.test(s.url)) d.append(maskedAddr(s.url));
    if (!c) return d;
    if (S.isOld(c)) { d.append(el('p', '', t('ms_old_n'))); return d; }
    if (c.err) { d.append(el('p', '', t('ms_e_' + c.err))); return d; }
    const addon = c.mode === 'addon', cov = addon ? S.coverage(c.map, c.ks) : null, rows = [];
    if (addon) Object.keys(cov.per).forEach((k) => { const p = cov.per[k]; if (p.answered) rows.push([k, p.any, p.works, p.broken, p.ready, p.open]); });
    else { const cs = S.cellsOf(c); Object.keys(cs).forEach((k) => { const p = cs[k]; rows.push([k, p.found, p.works, p.broken, p.ready, p.open]); }); }
    if (rows.length) {
      const tb = el('table', 'ms-tab'), h = el('tr'), th = el('thead'), bd = el('tbody');
      const rd = rows.some((r) => r[4]);                                    // the "ready" column only where a source reports it
      ['kind', addon ? 'any' : 'found', 'works', 'broken', 'ready', 'open'].forEach((k) => { if (k !== 'ready' || rd) { const x = el('th', '', t('ms_h_' + k)); x.scope = 'col'; h.append(x); } });
      rows.forEach((r) => { const tr = el('tr'); r.forEach((v, i) => { if (i === 4 && !rd) return; const x = el(i ? 'td' : 'th', '', i ? S.num(v) : S.text(L, v)); if (!i) x.scope = 'row'; tr.append(x); }); bd.append(tr); });
      th.append(h); tb.append(th, bd); d.append(tb);
      if (rd) d.append(el('p', 'hint', t('ms_n_ready')));
      d.append(el('p', 'hint', addon ? t(c.ks ? 'ms_n_own' : 'ms_n_set', cov.of) : t('ms_n_est')));
    }
    const g = el('div', 'ms-kv'), at = (n) => (c.more ? t('ms_least', S.num(n)) : S.num(n));
    if (addon) {
      if (c.q && c.q.uhd) kv(g, t('ms_d_4k'), ofText(c.q.uhd, cov.any));
      kv(g, t('ms_d_links'), c.lpt);
      if (c.slow != null) kv(g, t('ms_d_slow'), S.text(L, 'sec', S.secs(c.slow)));
      if (c.wrong) kv(g, t('ms_d_wrong'), ofText(c.wrong[0], c.wrong[1]));
      kv(g, t('ms_d_only'), S.only(c, (all || []).filter((x) => x && x.on !== false && !(s && x.id === s.id)).map((x) => x.check)));
    }
    ['movie', 'series', 'episode'].forEach((k) => { if (c.uniq && c.uniq[k]) kv(g, t('ms_d_' + k), S.num(c.uniq[k])); });
    if (c.dup) kv(g, t('ms_d_dup'), Math.round(100 * c.dup[0] / c.dup[1]) + '%');
    if (c.lang) ['he', 'en', 'ru'].forEach((k) => { if (c.lang[k]) kv(g, t('ms_d_lang') + ': ' + t('ms_' + k), ofText(c.lang[k], addon ? cov.any : c.lang.of)); });
    if (c.cat && c.mode !== 'cat') kv(g, t('ms_d_cat'), at(Object.values(c.cat).reduce((a, b) => a + b, 0)));
    if (c.fresh != null) kv(g, t('ms_d_fresh'), t('ms_days', S.num(c.fresh)));
    if (c.tvg) kv(g, t('ms_d_tvg'), ofText(c.tvg[0], c.tvg[1]));
    if (c.ahead > 0) kv(g, t('ms_d_ahead'), t('ms_ahead', c.ahead));
    if (g.childNodes.length) d.append(g);
    if (addon && !c.ks) {
      const x = el('div', 'ms-kv');
      Object.keys(cov.groups).forEach((k) => { const p = cov.groups[k]; if (p.answered) kv(x, t('ms_g_' + k), ofText(p.any, p.answered)); });
      d.append(el('h4', '', t('ms_g_h')), x);
    }
    const sc = S.score(c);
    if (sc.score != null) {
      d.append(el('h4', '', t('ms_p_h')), bars(sc.parts.map((p) => ({label: t('ms_p_' + p.k), value: p.v == null ? t('ms_p_none') : Math.round(p.v * 100) + '%', pct: p.v == null ? null : Math.round(p.v * 100)}))));
      const x = el('div', 'ms-kv'); kv(x, t('ms_conf'), t('ms_conf_' + c.conf)); d.append(x);
      if (c.cap) d.append(el('p', '', t('ms_cap_' + c.cap)));
    }
    const rk = Object.keys(c.why || {});
    if (rk.length) {
      const x = el('div', 'ms-kv');
      rk.sort((a, b) => c.why[b] - c.why[a]).slice(0, 8).forEach((k) => { const w = t('ms_why_' + k); kv(x, w === 'ms_why_' + k ? k.replace('http_', 'HTTP ') : w, S.num(c.why[k])); });
      d.append(el('h4', '', t('ms_reasons')), x);
    }
    return d;
  }
  // the top of a check: badge, plain verdict, at most four rows, one small line
  function face(into, c, live) {
    const v = S.view(c, lang());
    into.append(el('p', 'ms-say', live || v.verdict));
    if (v.rows.length) into.append(bars(v.rows));
    if (!c) return;
    const f = el('p', 'ms-foot', t('ms_at', when(c.at)) + (v.foot ? ' · ' + v.foot : '')); into.append(f);
    if (c.v === 2 && c.mode === 'addon' && !c.err && !c.n && S.coverage(c.map, c.ks).ready) into.append(el('p', 'ms-foot', t('ms_rep')));
    if (c.partial && !c.err) into.append(el('p', 'ms-foot', t('ms_pt_' + c.partial)));
    if (c.weak && !c.err) into.append(el('p', 'ms-foot', t('ms_weak')));
    if (c.fail) into.append(el('p', 'ms-foot', t('ms_fail', when(c.fail.at))));
  }
  function resultView(into, check, ai) {
    css();
    const box = el('div', 'ms-card'), m = el('div', 'ms-meta'); m.append(badge(check, S.view(check, lang())));
    box.append(m); face(box, check); box.append(details(check, null, getList()));
    if (check.score == null || check.score < 30) box.append(el('p', 'warn', t('ms_low_warn')));
    if (ai && ai.explain) { const p = el('p', '', ai.explain); p.dir = 'auto'; box.append(p); }
    into.replaceChildren(box);
  }
  // a masked address with a show / hide toggle (the real one only on tap; never logged)
  function maskedAddr(url) {
    const w = el('div', 'ms-addr');
    const sp = el('small', 'hint', maskSecrets(url)); sp.dir = 'ltr';
    w.append(sp);
    if (hasSecrets(url)) {
      let shown = false;
      const b = btn(t('ms_show'), () => { shown = !shown; sp.textContent = shown ? url : maskSecrets(url); b.textContent = t(shown ? 'ms_hide' : 'ms_show'); b.setAttribute('aria-pressed', String(shown)); }, true);
      b.setAttribute('aria-pressed', 'false'); w.append(b);
    }
    return w;
  }
  const stepText = (x) => (x.phase === 'titles' ? t('ms_run_t', x.done, x.of) : x.phase === 'links' ? t('ms_run_l', x.done, x.of) : x.phase === 'catalog' ? t('ms_run_c', S.num(x.found)) : t('ms_run_0'));

  // ---- checks started from the list: they go on when the page is left, and the card shows them when it is back
  const RUN = new Map(), OPEN = new Set();
  let redraw = null, allCtl = null;
  const paint = (id) => { if (redraw) redraw(id); };
  async function checkOne(s, prio, signal) {
    if (RUN.has(s.id)) return null;
    const ctl = new AbortController(), off = () => ctl.abort();
    if (signal) signal.addEventListener('abort', off);
    const r = {ctl, text: t('ms_run_0')};
    RUN.set(s.id, r); paint(s.id);
    let c = null;
    try {
      c = await runCheck(s, ctl.signal, (x) => { r.text = stepText(x); if (r.el && r.el.isConnected) r.el.textContent = r.text; }, prio);
      if (!(c.err && c.partial)) saveCheck(s.id, c);                         // stopped before an answer: nothing to keep
    } catch (e) { /* the scheduler dropped it */ } finally { RUN.delete(s.id); if (signal) signal.removeEventListener('abort', off); paint(s.id); }
    return c;
  }
  async function checkAll() {
    if (allCtl) { allCtl.abort(); return; }
    allCtl = new AbortController(); paint('');
    try { for (const s of getList().filter((x) => x.on && x.type !== 'tg')) { if (allCtl.signal.aborted || playing()) break; await checkOne(s, 'user', allCtl.signal); } await fillDup(); } finally { allCtl = null; paint(''); }
  }

  function cardOf(s, i, n, own) {
    const c = s.check, run = RUN.get(s.id), r = el('section', 'ms-card' + (s.on ? '' : ' off')); r.dataset.id = s.id;
    const top = el('div', 'ms-top'), h = el('h3'); h.append(el('bdi', '', s.name));
    const key = (b, k) => { b.dataset.k = k; return b; };
    const sw = key(TN.button('ms-sw', '', () => { setOn(s.id, !s.on); paint(''); }), 'sw');
    sw.replaceChildren(el('span', '', t(s.on ? 'ms_on' : 'ms_off')), el('i'));
    sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', String(!!s.on)); sw.setAttribute('aria-label', s.name + ': ' + t(s.on ? 'ms_on' : 'ms_off'));
    top.append(h, sw);
    const m = el('div', 'ms-meta'), ty = t('ms_t_' + s.type), v = S.view(c, lang());
    if (c && c.v === 2 && !c.err) m.append(badge(c, v));
    m.append(el('span', '', ty === 'ms_t_' + s.type ? s.type : ty));
    const dif = c && c.was && c.score != null ? c.score - c.was.score : 0;
    if (Math.abs(dif) >= 3) m.append(el('span', '', (dif > 0 ? '▲ ' : '▼ ') + t(dif > 0 ? 'ms_up_by' : 'ms_dn_by', Math.abs(dif))));
    r.append(top, m);
    if (s.type === 'tg' && !c) r.append(el('p', 'ms-say', t('ms_e_tg_line')));
    else face(r, c, run && run.text);
    if (run) { run.el = r.querySelector('.ms-say'); run.el.setAttribute('role', 'status'); }
    const acts = el('div', 'actions ms-acts'), isOpen = OPEN.has(s.id);
    const det = key(btn(t(isOpen ? 'ms_details_x' : 'ms_details'), () => { if (OPEN.has(s.id)) OPEN.delete(s.id); else OPEN.add(s.id); paint(s.id); }, true), 'det'); det.setAttribute('aria-expanded', String(isOpen));
    acts.append(det);
    if (s.type !== 'tg') acts.append(key(run ? btn(t('ms_stop'), () => run.ctl.abort(), true) : btn(t('ms_recheck'), () => checkOne(s, 'user'), true), 'chk'));
    const more = key(btn(t('ms_more'), () => TN.menu(more, [{label: t('ms_edit'), onClick: () => openAdd(s)},
      own && i > 0 && {label: t('ms_up'), onClick: () => { putList(move(getList(), s.id, -1)); paint(''); }},
      own && i < n - 1 && {label: t('ms_down'), onClick: () => { putList(move(getList(), s.id, 1)); paint(''); }},
      {label: t('ms_del'), danger: true, onClick: async () => { if (await TN.confirm({title: t('ms_del'), text: t('ms_del_q', s.name), danger: true})) { deleteEntry(s.id); paint(''); } }}]), true), 'more');
    more.setAttribute('aria-haspopup', 'menu'); more.setAttribute('aria-label', t('ms_more') + ': ' + s.name);
    acts.append(more); r.append(acts);
    if (isOpen) r.append(details(c, s, getList()));
    return r;
  }
  function summaryOf(list) {
    const o = S.overall(list), p = el('section', 'ms-sum'), L = lang(), rows = [];
    p.append(el('h3', '', t('ms_sum_h')), el('p', '', t('ms_sum_n', o.on, o.checked)));
    if (o.of) rows.push({label: t('ms_sum_set'), value: ofText(o.union, o.of), pct: Math.round(100 * o.union / o.of)});
    KINDS.forEach((k) => { const x = o.lists[k]; if (x && rows.length < 4) rows.push({label: S.text(L, k), value: !x.lo && x.hi === x.found ? S.text(L, 'nt', S.num(x.found)) : S.text(L, 'of', x.lo === x.hi ? S.num(x.lo) : S.num(x.lo) + '-' + S.num(x.hi), x.more ? t('ms_least', S.num(x.found)) : S.num(x.found)), pct: !x.lo && x.hi === x.found ? null : Math.round(50 * (x.lo + x.hi) / x.found)}); });
    if (rows.length) p.append(bars(rows));
    if (list.filter((s) => s.on && s.check && s.check.v === 2 && s.check.mode === 'list').length > 1) p.append(el('p', 'ms-foot', t('ms_sum_dup')));
    ['movie', 'series'].forEach((k) => { if (o.best[k] && o.checked > 1) { const x = el('p', 'ms-foot', t('ms_best_' + k) + ': '), b = el('bdi', '', o.best[k].name); x.append(b); p.append(x); } });
    if (o.old) p.append(el('p', 'ms-foot', t('ms_sum_old', o.old)));
    if (o.failed) p.append(el('p', 'ms-foot', t('ms_sum_err', o.failed)));
    return p;
  }


  // ---- the add / edit window
  function openAdd(edit) {
    const box = el('div', 'ms-add'); box.style.cssText = 'padding:16px 18px;box-sizing:border-box';   // the modal itself has no inner padding
    box.append(el('h2', '', edit ? t('ms_edit') : t('ms_add')));
    const ta = el('textarea'); ta.rows = 3; ta.dir = 'ltr'; ta.placeholder = t('ms_input'); ta.setAttribute('aria-label', t('ms_input')); ta.style.width = '100%';
    // 9.0.1: a stored address with a key shows masked and read-only until 'Show'; real value kept in `real`
    let real = edit ? edit.url : '', shown = !(edit && hasSecrets(edit.url));
    ta.value = shown ? real : maskSecrets(real); ta.readOnly = !shown;
    const showBtn = btn(t('ms_show'), () => { shown = !shown; ta.value = shown ? real : maskSecrets(real); ta.readOnly = !shown; showBtn.textContent = t(shown ? 'ms_hide' : 'ms_show'); showBtn.setAttribute('aria-pressed', String(shown)); }, true);
    showBtn.setAttribute('aria-pressed', String(shown));
    const secNote = el('small', 'hint', t('ms_secret_note'));
    const syncSecret = () => { const on = hasSecrets(real); showBtn.style.display = on ? '' : 'none'; secNote.style.display = on && !shown ? '' : 'none'; };
    const tools = el('div'); tools.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin:6px 0';
    // a pasted key is masked at once (the field shows ••••, the real value is used for the check / save)
    const setReal = (v) => { real = v; shown = !hasSecrets(v); ta.value = shown ? v : maskSecrets(v); ta.readOnly = !shown; showBtn.textContent = t(shown ? 'ms_hide' : 'ms_show'); };
    tools.append(btn(t('ms_paste'), async () => { try { setReal(await navigator.clipboard.readText()); redetect(); } catch (e) { ta.focus(); } }, true), showBtn);
    const file = el('input'); file.type = 'file'; file.accept = '.m3u,.m3u8,.json,.txt,.xml,.gz'; file.style.display = 'none';
    let fileDet = null;
    file.onchange = async () => {
      const f = file.files && file.files[0];
      if (!f) return;
      let text;
      try { text = await M3.readText(f, LIM.fileBytes); } catch (e) { note.textContent = t(e.code === 'big' ? 'ms_big' : 'ms_e_type', LIM.fileBytes / 1048576); return; }
      const c = detectContent({text});
      fileDet = Object.assign(c, {url: 'file:' + f.name, name: f.name.replace(/\.gz$/i, '').replace(/\.[^.]+$/, ''), rows: parseItems(c.type, text, ''), bytes: f.size});
      if (c.type === 'm3u') fileDet.whole = M3.parse(text).items;             // live TV keeps every channel (IndexedDB)
      real = ta.value = 'file:' + f.name;
      redetect();
    };
    tools.append(btn(t('ms_file'), () => file.click(), true), file);
    const X = root.TNTransfer;
    if (X && X.scanQr && 'BarcodeDetector' in root) tools.append(btn(t('ms_qr'), async () => { try { const v = await X.scanQr(); if (v) { setReal(v); redetect(); } } catch (e) { /* closed */ } }, true));
    const typeSel = el('select'); typeSel.setAttribute('aria-label', t('ms_type'));
    // 7.1.1: an empty first choice - a new input with no detected type never keeps the previous source's type
    { const o0 = el('option', '', '—'); o0.value = ''; typeSel.append(o0); }
    TYPES.forEach((ty) => { const o = el('option', '', ty); o.value = ty; typeSel.append(o); });
    const nameIn = el('input'); nameIn.placeholder = t('ms_name'); nameIn.setAttribute('aria-label', t('ms_name')); nameIn.dir = 'auto';
    const contSel = el('select'); contSel.setAttribute('aria-label', t('ms_content'));
    CONTENTS.forEach((c) => { const o = el('option', '', contentLabel(c)); o.value = c; contSel.append(o); });
    const tokBox = el('div');
    const note = el('p', 'hint');
    const res = el('div'); res.setAttribute('aria-live', 'polite');
    const grid = el('div'); grid.style.cssText = 'display:grid;gap:6px;grid-template-columns:minmax(0,1fr) minmax(0,1fr)';   // minmax(0,..): a long option never widens the window past a phone screen
    [typeSel, contSel, nameIn].forEach((x) => { x.style.minWidth = '0'; x.style.maxWidth = '100%'; x.style.boxSizing = 'border-box'; });
    grid.append(typeSel, contSel, nameIn);
    const sAddr = section(t('ms_sec_addr')); sAddr.append(ta, secNote, tools);
    const sType = section(t('ms_sec_type')); sType.append(grid, tokBox);
    box.append(sAddr, sType, note, res);
    let det = null, check = null, ai = null, ctl = null;
    function tokenFields(ty) {
      tokBox.replaceChildren();
      const need = NEEDS_TOKEN[ty];
      if (!need) return;
      const mk = (ph, cls) => { const i = el('input'); i.type = 'password'; i.autocomplete = 'off'; i.placeholder = ph; i.setAttribute('aria-label', ph); i.className = cls; return i; };
      if (need === 'userpass') { const u = mk(t('ms_user'), 'ms-user'); u.type = 'text'; tokBox.append(u, mk(t('ms_pass'), 'ms-pass')); }
      else tokBox.append(mk(t('ms_token'), 'ms-token'));
      const W = TN.WebSync;
      if (W && W.sealCapable && !W.sealCapable()) tokBox.append(el('small', 'hint', t('ms_tok_local')));
    }
    function redetect() {
      syncSecret();
      det = fileDet && real === fileDet.url ? fileDet : detectInput(real);
      typeSel.value = det.type || '';                                         // 7.1.1: reset between sources
      if (det.name && !nameIn.value) nameIn.value = det.name;
      contSel.value = det.content || defaultContent(det.type || typeSel.value);
      tokenFields(typeSel.value);
      note.textContent = det.mixed ? t('ms_mixed') : det.local || (det.bytes > LIM.localBytes) ? t('ms_local') : det.type ? '' : det.why === 'sniff' ? '' : t(det.why === 'portal' ? 'ms_portal' : 'ms_e_type');
      check = null; ai = null; res.replaceChildren();
    }
    ta.oninput = () => { if (!ta.readOnly) real = ta.value; fileDet = fileDet && real === fileDet.url ? fileDet : null; redetect(); };
    ta.onblur = () => { if (!ta.readOnly && hasSecrets(real)) { shown = false; ta.value = maskSecrets(real); ta.readOnly = true; showBtn.textContent = t('ms_show'); showBtn.setAttribute('aria-pressed', 'false'); syncSecret(); } };   // a typed key is masked when the field is left
    typeSel.onchange = () => { if (det) { det.type = typeSel.value; det.picked = true; } tokenFields(typeSel.value); };
    function current() {
      const d = Object.assign({}, det || detectInput(real), {type: typeSel.value});
      const u = tokBox.querySelector('.ms-user'), p = tokBox.querySelector('.ms-pass'), k = tokBox.querySelector('.ms-token');
      if (u && u.value) d.user = u.value; if (p && p.value) d.pass = p.value; if (k && k.value) d.token = k.value;
      return d;
    }
    // an address that only hints at its type: read it and let the content decide (a type the viewer chose stays)
    async function settle(d) {
      if (!/^https?:/i.test(d.url || '') || (d.hint && det && det.picked)) return;
      const c = await sniff(d, (u) => fetchText(u, {}));
      const was = d.type;
      Object.assign(d, c, {hint: false, why: 'read'});
      if (det) Object.assign(det, {type: d.type, hint: false, title: c.title || det.title});
      if (c.title && (!nameIn.value || nameIn.value === hostOf(d.url))) nameIn.value = c.title;
      if (d.type !== was) { typeSel.value = d.type; contSel.value = d.content || defaultContent(d.type); tokenFields(d.type); }
    }
    async function doCheck() {
      await ready();
      const d = current();
      if (!d.url && !d.text) return;
      // pasted content / file: becomes rows; an unknown address is fetched + sniffed first
      if (d.pasted && !d.rows) d.rows = parseItems(d.type, d.text, '');
      if (!d.pasted && !d.rows && (!d.type || d.why === 'sniff' || d.hint)) await settle(d);
      if (!d.type) {
        note.textContent = t('ms_e_type');
        const fx = await aiFix(d.url || '', 'type', {});
        if (fx && fx.fixed) { const a = btn(t('ms_apply'), () => { setReal(fx.fixed); redetect(); }, true); note.append(el('br'), el('span', '', t('ms_ai_fix', fx.fixed + (fx.why ? ' – ' + fx.why : ''))), a); }
        return;
      }
      if (ctl) ctl.abort();
      ctl = new AbortController();
      const src = Object.assign(makeEntry(d, {name: nameIn.value, content: contSel.value}), {_token: tokenOf(d)});
      if (d.rows) src.rows = d.rows;
      const live = el('p', 'hint', t('ms_run_0')); live.style.fontVariantNumeric = 'tabular-nums';
      res.replaceChildren(live);
      check = await runCheck(src, ctl.signal, (s) => {
        live.textContent = stepText(s);
      });
      ai = await aiReview(src, check, check._index ? check._index.map((x) => ({name: x.n})) : [], {lang: TN.lang ? TN.lang() : 'he'});
      if (check.title && det) det.title = check.title;
      if (!nameIn.value || nameIn.value === hostOf(d.url)) nameIn.value = check.title || ai.name;
      contSel.value = ai.content;
      resultView(res, check, ai);
      if (check.err === 'fetch') {
        const fx = await aiFix(d.url || '', 'fetch', {});
        if (fx && fx.fixed && fx.fixed !== d.url) res.append(el('p', '', t('ms_ai_fix', fx.fixed)), btn(t('ms_apply'), () => { setReal(fx.fixed); redetect(); }, true));
      }
    }
    async function doAdd() {
      const d = current();
      if (!edit && !d.pasted && !d.rows && (d.hint || (!d.type && d.url))) await settle(d);
      if (!d.type) { note.textContent = t('ms_e_type'); return; }
      let list = getList();
      if (d.type === 'stremio' && !edit && list.filter((x) => x.type === 'stremio').length >= STREMIO_CAP) { note.textContent = t('ms_full', STREMIO_CAP); return; }
      if (d.pasted && !d.rows) d.rows = parseItems(d.type, d.text, '');
      // 7.0.3: editing a file / pasted source (name, content) keeps its rows and address
      if (edit && !d.rows && (!edit.url || /^file:/i.test(edit.url)) && normUrl(d.url || '') === normUrl(edit.url || '')) { d.rows = edit.rows; d.url = edit.url; }
      const e = makeEntry(d, {id: edit && edit.id, local: !!(edit && edit.local && d.rows === edit.rows), name: nameIn.value, content: contSel.value, check: check ? Object.assign({}, check) : edit && edit.check, ai: ai ? {label: ai.name, explain: ai.explain, cats: ai.cats} : edit && edit.ai, prio: edit ? edit.prio : list.length});
      if (d.whole) { const I = await TN.provider('iptv').catch(() => null); if (I && I.keepBig) await I.keepBig(e.name, d.whole.map((c) => ({name: c.name, url: c.url, logo: c.attrs['tvg-logo'] || '', group: c.group, attrs: c.attrs, opts: c.opts}))); }
      saveEntry(e, edit, {index: check && check._index, keys: check && check._keys, token: tokenOf(d)});
      if (TN.closeModal) TN.closeModal();
      if (TN.toast) TN.toast(t('ms_added'), {kind: 'ok'});
      TN.route(true);
    }
    const acts = el('div', 'actions'); acts.style.cssText = 'display:flex;gap:8px;margin-top:10px';
    acts.append(btn(t('ms_check'), doCheck, true), btn(t(edit ? 'ms_save' : 'ms_add_go'), doAdd));   // Add is never disabled by a score
    box.append(acts);
    TN.modal(box, {size: 'l'});
    redetect();
    if (edit) { nameIn.value = edit.name; contSel.value = edit.content; typeSel.value = edit.type; tokenFields(edit.type); }
    syncSecret();
    ta.focus();
  }

  // ---- the list (settings panel and #/mysources share it)
  async function renderList(into) {
    await ready(); css();
    const head = el('div'), box = el('div', 'ms-list');
    into.append(el('p', 'hint', t('ms_intro')), head, box);
    const draw = (id) => {
      if (!into.isConnected) return;
      const a = document.activeElement, in0 = a && a.closest && a.closest('.ms-card'), was = in0 && box.contains(in0) ? [in0.dataset.id, a.dataset.k] : head.contains(a) ? ['', a.dataset.k] : null;
      const list = getList(), own = TN.get('ms_sort', 'own') !== 'score', val = (s) => (s.check && s.check.v === 2 && s.check.score != null ? s.check.score : -1);
      const shown = own ? list : list.slice().sort((x, y) => (y.on - x.on) || val(y) - val(x));
      const old = id && [...box.children].find((x) => x.dataset.id === id), i = shown.findIndex((x) => x.id === id);
      if (old && i >= 0) old.replaceWith(cardOf(shown[i], list.findIndex((x) => x.id === id), list.length, own));
      else box.replaceChildren(...shown.map((s) => cardOf(s, list.indexOf(s), list.length, own)));
      const acts = el('div', 'actions ms-acts'), add = btn(t('ms_add'), () => openAdd(null)); add.dataset.k = 'add';
      const all = btn(t(allCtl ? 'ms_all_stop' : 'ms_all'), () => checkAll(), true); all.dataset.k = 'all';
      const chk = btn(t('ms_checker'), () => TN.go('#/srccheck'), true); chk.dataset.k = 'chk';
      acts.append(add, chk);
      if (list.length) acts.append(all);
      head.replaceChildren(acts);
      if (!list.length) head.append(el('p', 'hint', t('ms_none')));
      else head.append(summaryOf(list));
      if (list.length > 1) {
        const seg = el('div', 'actions ms-acts'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', t('ms_sort'));
        ['own', 'score'].forEach((k) => { const on = own === (k === 'own'), b = btn(t('ms_sort_' + k), () => { TN.put('ms_sort', k); draw(''); }, !on); b.dataset.k = 'so' + k; b.setAttribute('aria-pressed', String(on)); seg.append(b); });
        head.append(seg);
      }
      if (was && was[1] && (document.activeElement === document.body || !document.activeElement)) {
        const w = was[0] ? [...box.children].find((x) => x.dataset.id === was[0]) : head, b = w && w.querySelector('[data-k="' + was[1] + '"]');
        if (b) b.focus({preventScroll: true});
      }
    };
    ensureMigrated();
    redraw = draw;
    draw('');
    // built-in providers, read-only switches (the one picture)
    // (own switches on TN.providerOn / TN.setProviderOn - no dependency on srcedit.js, which may be retired)
    if (TN.providerOn && TN.setProviderOn) {
      const p = el('div', 'panel'); p.style.cssText = 'margin-top:12px;padding:10px 14px'; p.append(el('h3', '', t('ms_builtin')));
      [['tmdb', 'TMDb'], ['tgsearch', 'Telegram'], ['archive', 'Internet Archive'], ['dailymotion', 'Dailymotion'], ['yt', 'YouTube'], ['rd', 'Real-Debrid'], ['iptv', 'IPTV'], ['radio', 'Radio']]
        .forEach(([n, l]) => {
          const on = TN.providerOn(n);
          const r = el('div', 'hrow'); r.style.cssText = 'display:flex;gap:8px;align-items:center';
          const b = btn(t(on ? 'ms_on' : 'ms_off'), () => { TN.setProviderOn(n, !on); TN.route(true); }, !on);
          b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-label', l + ': ' + t(on ? 'ms_on' : 'ms_off'));
          const nm = el('span', '', l); nm.style.flex = '1'; r.append(nm, b); p.append(r);
        });
      into.append(p);
    }
  }
  async function settingsPanel(group) { const box = el('div'); group.append(box); await renderList(box); }
  TN.registerPage('mysources', async () => { TN.page('mysources', t('ms_title')); await renderList(TN.view()); });

  // ---- quiet re-check: idle, visible, on line, never while playing, one source per 10 minutes, older than 7 days
  let lastBg = 0;
  async function bgTick() {
    try {
      if (document.hidden || Date.now() - lastBg < 600000 || (root.navigator && navigator.onLine === false) || playing() || RUN.size || allCtl) return;
      const list = getList();
      if (!list.some((s) => s.on && s.type !== 'tg' && (!s.check || s.check.v !== 2 || Date.now() - s.check.at > 7 * 864e5))) return;
      await ready();
      const s = X.due(getList(), Date.now(), 7);
      if (!s) return;
      lastBg = Date.now();
      const c = await runCheck(s, null, null, 'bg');
      if (!(c.partial === 'play' && (c.err || c.score == null))) { saveCheck(s.id, c); if (redraw) redraw(s.id); }
    } catch (e) { /* background only */ }
  }
  // 7.0.3 integration: the shared timer (TN.every pauses while playing / hidden); the old interval only without it
  const idleTick = () => (root.requestIdleCallback ? root.requestIdleCallback(bgTick) : bgTick());
  if (TN && typeof TN.every === 'function') { try { TN.every(idleTick, 60000, {bg: true}); } catch (e) { /* no clock */ } } else if (root.requestIdleCallback) setInterval(idleTick, 60000);

  if (TN && TN.load) Promise.resolve().then(() => TN.load('drives')).catch(() => null);      // V10 DRIVES: what a pasted address is
  // ---- the search provider: enabled 'self' sources by content (+ Stremio catalogs that declare search)
  const CACHE = new Map(), MANI = new Map();
  // 11.15.4: an add-on's manifest is read once in half an hour, not before every search
  function manifestOf(base, signal) {
    const m = MANI.get(base);
    if (m && Date.now() - m.at < 1800000) return Promise.resolve(m.j);
    return fetchText(base + '/manifest.json', {signal}).then((x) => { const j = JSON.parse(x); MANI.set(base, {at: Date.now(), j}); while (MANI.size > 40) MANI.delete(MANI.keys().next().value); return j; });
  }
  async function search(q, o) {
    o = o || {};
    const key = q + '|' + (o.content || '') + (o.noStremio ? '|ns' : '');
    const hit = CACHE.get(key);
    if (hit && Date.now() - hit.at < 300000) return hit.rows;
    const allRows = [], skippedNow = [];
    const list = getList().filter((s) => s.on && contentMatches(s.content, o.content));
    // the hub draws only items with title + open(): rows with a direct url open in the channel player / radio bar
    const dress = (l) => { l.forEach((x) => { if (!x.url || x.open) return; x.sub = x.sub || x.source || ''; x.kind = x.kind || ''; x.open = () => openRow(x); }); return l; };
    await Promise.all(list.map(async (s) => {
      const rows = [];   // 9.4.8: this source's rows, tagged with its id (one chip per source in the search)
      try {
        if (s.type === 'stremio') {
          // 7.1: no saved check is not a reason to skip; the search catalogs' metas become playable rows via /stream
          if (o.noStremio) return;   // the links page asks the same add-on itself (sources_addons facade)
          const base = addonBase(s.url);
          if (root.TNAddons ? !root.TNAddons.isOn(base) : [].concat(TN.get('sources_addons_off', []) || []).indexOf(base) >= 0) return;   // switched off in the extensions list (web/addons.js)
          const j = await manifestOf(base, o.signal);
          const hasStream = (j.resources || []).some((r) => (typeof r === 'string' ? r : r && r.name) === 'stream');
          const name = s.name && s.name !== hostOf(s.url) ? s.name : str(j.name) || s.name;
          const metas = [];
          let catErr = null;
          // 11.15: a failing catalog never hides the others; 11.15.4: all are asked at once (one after another before), every
          // catalog that can search and not the first five
          const cats = (j.catalogs || []).filter((x) => (x.extra || []).some((e) => e && e.name === 'search') || (x.extraSupported || []).indexOf('search') >= 0).slice(0, 12);
          const got = await Promise.all(cats.map((cat) => fetchText(base + '/catalog/' + encodeURIComponent(cat.type) + '/' + encodeURIComponent(cat.id) + '/search=' + encodeURIComponent(q) + '.json', {signal: o.signal}).then(JSON.parse).catch((e) => { catErr = e; return {}; })));
          for (let ci = 0; ci < cats.length; ci++) {
            const cat = cats[ci], r = got[ci] || {};
            (r.metas || []).slice(0, 30).forEach((m) => { if (m && m.id && metas.length < 60) metas.push(Object.assign({type: cat.type}, m)); });
          }
          if (catErr && !metas.length) throw catErr;
          if (!hasStream) return;
          // the first films are opened now (their links are the rows); a series, and every further result, opens at the press
          const now = metas.filter((m) => m.type !== 'series').slice(0, 4);
          metas.filter((m) => now.indexOf(m) < 0).forEach((m) => rows.push({title: str(m.name), kind: m.type === 'series' ? 'series' : m.type === 'tv' ? 'live' : 'movie', source: name, img: m.poster || '', id: str(m.id), open: () => openMeta(s, m.type, m)}));
          await Promise.all(now.map(async (m) => {
            try {
              const r = JSON.parse(await fetchText(base + '/stream/' + encodeURIComponent(m.type) + '/' + encodeURIComponent(m.id) + '.json', {signal: o.signal}));
              stremioRows(m, r.streams, name, LIM.streamsPerTitle).forEach((x) => rows.push(x));
            } catch (e) { /* one title failing never breaks the search */ }
          }));
        } else if (s.type === 'jellyfin' || s.type === 'emby') {
          const tok = getTokens()[s.id]; if (!tok || !tok.token) return;
          const j = JSON.parse(await fetchText(s.url.replace(/\/+$/, '') + '/Items?searchTerm=' + encodeURIComponent(q) + '&Recursive=true&Limit=30', {headers: {'X-Emby-Token': tok.token}, signal: o.signal}));
          (j.Items || []).filter((x) => x && x.Id && /^(Movie|Episode|Video|MusicVideo|Audio)$/.test(str(x.Type))).forEach((x) => rows.push(serverRow(s, x)));
        } else if (s.type === 'plex') {
          const tok = getTokens()[s.id]; if (!tok || !tok.token) return;
          const j = JSON.parse(await fetchText(s.url.replace(/\/+$/, '') + '/hubs/search?query=' + encodeURIComponent(q), {headers: {'X-Plex-Token': tok.token, Accept: 'application/json'}, signal: o.signal}));
          ((j.MediaContainer || {}).Hub || []).forEach((h) => (h.Metadata || []).forEach((m) => { const r = plexRow(s, m); if (r) rows.push(r); }));
        } else if (!FACADE[s.type] || s.type === 'm3u' || s.type === 'xtream') {
          let idx = await idxGet(s.id);
          if (!idx && s.rows && !FACADE[s.type]) idx = s.rows.map((x) => ({n: x.name, u: x.url, k: x.kind}));
          rowsOf(idx, q, o.content, s.name).forEach((x) => { if (!(o.noStremio && /archive\.org\/details\//i.test(str(x.url)))) rows.push(x); });   // 11.0.2: a YouTube / Dailymotion page stays a row (the links page plays it embedded); archive.org pages come through sourcesFor
        }
      } catch (e) { skippedNow.push({from: s.name, why: e && e.status ? 'http_' + e.status : 'error'}); }   // 11.0.2: said, never swallowed (the search goes on)
      rows.forEach((x) => { x.sid = s.id; allRows.push(x); });
      // 11.15.4 (owner: fast): each source is handed on when it answers; the slowest one held back all of them
      if (o.onSource) { try { o.onSource(s.id, splitDead(dress(rows))); } catch (e) { /* drawing */ } }
    }));
    const out = splitDead(dress(allRows));
    out.skipped = skippedNow.map((x) => Object.assign({text: skipText(x.why)}, x));
    // 11.6.0: a search cut short (the viewer left or started another) or with a failed source is not kept: the next
    // search of the same words showed the empty / partial answer for 5 minutes
    if (!(o.signal && o.signal.aborted) && !skippedNow.length) CACHE.set(key, {at: Date.now(), rows: out});
    return out;
  }
  // 7.1: a row plays like every other row: radio in the bar, live in the channel player, films / episodes through
  // the sources player (direct link, fail-over, resume); the channel player only when that module is missing
  // V10 (source checker): a kept YouTube / Dailymotion / archive.org list holds page addresses - they open in our player
  const PAGE_RX = /^https:\/\/(www\.youtube\.com\/watch\?|www\.dailymotion\.com\/video\/|archive\.org\/details\/)/i;
  async function openRow(x) {
    if (PAGE_RX.test(str(x.url))) { const V = await TN.provider('services'); return V && V.openPasted(x.url, (m) => TN.toast && TN.toast(m)); }
    if (/^magnet:\?/i.test(str(x.url))) { const S = await Promise.resolve(TN.provider('sources')).catch(() => null); return S && S.playMagnet ? S.playMagnet(x.url, x.title) : null; }      // 11.16.0: it went to the player as a video address
    if (x.msrc) x = Object.assign({}, x, {url: playUrl(x)});   // 9.4.8: the key joins the link only now, never stored
    { const dl = x.kind !== 'radio' && x.kind !== 'live' && Dr() && Dr().parse(x.url), D = dl && !Dr().FEED.test(dl.name || '') ? await Promise.resolve(TN.provider('drives')).catch(() => null) : null; if (D) { const l = D.parse(x.url); return D.play(l.drive === 'yandex' ? Object.assign(l, {kind: 'file'}) : l, {name: x.title}); } }      // V10 DRIVES
    if (x.kind === 'radio' && TN.playRadio) return TN.playRadio({name: x.title, url: x.url});
    if (x.kind !== 'live') {
      const S = await Promise.resolve(TN.provider ? TN.provider('sources') : null).catch(() => null);
      if (S && typeof S.play === 'function') return S.play({label: x.title, url: x.url, quality: 0, lang: '', size: 0, status: 'direct', from: x.source || '', group: 'mysrc'}, {title: x.title});
    }
    if (x.kind === 'live' && /^http:|\.(ts|mpd)([?#]|$)|\/\d+$/i.test(str(x.url))) {          // shapes only the Live TV player has engines for
      const I = await Promise.resolve(TN.provider ? TN.provider('iptv') : null).catch(() => null);
      if (I && I.openUrl) return I.openUrl(x.title, x.url);
    }
    return TN.openChannel ? TN.openChannel({name: x.title, url: x.url}) : null;
  }
  // 7.1 live-check: links of the viewer's own playlists that the last check found broken - iptv.js leaves them out
  // of its search (My sources shows them hidden with the reason 'failed')
  function brokenUrls() {
    const s = new Set();
    getList().forEach((x) => { if (x && x.on !== false && x.check && Array.isArray(x.check.bad)) x.check.bad.forEach((u) => s.add(u)); });
    return s;
  }
  // 7.1.1: playlists checked before 7.1 (no check.bad) are re-checked once, in the background, on the first search -
  // at most STALE_MAX per session, one at a time - so their broken links / stations get filtered without "Check again"
  let staleRun = null;
  function recheckStale() {
    if (staleRun) return staleRun;
    const todo = staleSources(getList()).slice(0, STALE_MAX);
    staleRun = (async () => {
      let n = 0;
      for (let i = 0; i < todo.length; i++) {
        const s = todo[i];
        try {
          const c = await runCheck(s, null, null);
          if (!c || !Array.isArray(c.bad)) continue;
          saveCheck(s.id, c);
          n++;
        } catch (e) { /* stays as it was; not retried this session */ }
      }
      return n;
    })();
    return staleRun;
  }
  // ---- 9.4.8: home rows - each enabled source with browsable content gets its own row (Home "My sources" switch)
  const HOME_CACHE = new Map();
  async function homeItems(s, o) {
    o = o || {};
    const ck = s.id + (o.cat ? '|' + o.cat.type + '|' + o.cat.id : '');
    const hit = HOME_CACHE.get(ck);
    if (hit && Date.now() - hit.at < 600000) return hit.items;
    const base = str(s.url).replace(/\/+$/, ''), tok = getTokens()[s.id] || {};
    let items = [];
    if (s.type === 'jellyfin' || s.type === 'emby') {
      if (!tok.token) return [];
      const j = JSON.parse(await fetchText(base + '/Items?Recursive=true&SortBy=DateCreated&SortOrder=Descending&IncludeItemTypes=Movie,Episode&Limit=20', {headers: {'X-Emby-Token': tok.token}, signal: o.signal}));
      items = (j.Items || []).filter((x) => x && x.Id).map((x) => Object.assign(serverRow(s, x), {img: base + '/Items/' + x.Id + '/Images/Primary?maxWidth=300'}));
    } else if (s.type === 'plex') {
      if (!tok.token) return [];
      const j = JSON.parse(await fetchText(base + '/library/recentlyAdded?X-Plex-Container-Start=0&X-Plex-Container-Size=20', {headers: {'X-Plex-Token': tok.token, Accept: 'application/json'}, signal: o.signal}));
      items = ((j.MediaContainer || {}).Metadata || []).map((m) => plexRow(s, m)).filter(Boolean);
    } else if (s.type === 'stremio') {
      const cat = o.cat || (await homeCats(s, o))[0];
      if (!cat) return [];
      const r = JSON.parse(await fetchText(addonBase(s.url) + '/catalog/' + encodeURIComponent(cat.type) + '/' + encodeURIComponent(cat.id) + '.json', {signal: o.signal}));
      items = (r.metas || []).slice(0, 40).filter((m) => m && m.id).map((m) => ({title: str(m.name), img: m.poster || '', source: s.name, sid: s.id, kind: cat.type === 'series' ? 'series' : cat.type === 'tv' || cat.type === 'channel' ? 'live' : 'movie', key: 'ms:' + s.id + ':' + cat.id + ':' + str(m.id),
        open: () => openMeta(s, cat.type, m)}));
    } else if (s.type === 'm3u') {
      items = (s.rows || parseM3u(await fetchText(fullUrl(s, tok), {signal: o.signal}), s.url)).filter((x) => x.url).slice(0, 20).map((x) => ({title: x.name, url: x.url, kind: x.kind === 'radio' ? 'radio' : 'live', source: s.name, sid: s.id}));
    } else if (surfacesOf(s.type).indexOf('index') >= 0) {
      const idx = (await idxGet(s.id)) || (s.rows || []).map((x) => ({n: x.name, u: x.url, k: x.kind}));
      items = (idx || []).filter((x) => x && x.u && !x.b).slice(0, 20).map((x) => ({title: x.n, url: x.u, kind: x.k, source: s.name, sid: s.id}));
    }
    items.forEach((x) => { if (!x.open) x.open = () => openRow(x); });
    HOME_CACHE.set(ck, {at: Date.now(), items});
    return items;
  }
  // 11.15: the browsable catalogs of a Stremio add-on, each a Home row of its own (StreamGram: live, channels, series, folders)
  const CATS = new Map();
  async function homeCats(s, o) {
    const hit = CATS.get(s.id);
    if (hit && hit.url === s.url && Date.now() - hit.at < 600000) return hit.cats;
    const cats = browseCats(JSON.parse(await fetchText(addonBase(s.url) + '/manifest.json', {signal: o && o.signal})));
    CATS.set(s.id, {at: Date.now(), url: s.url, cats});
    return cats;
  }
  // 11.15: one item of an add-on's catalog, opened: a series through /meta (its seasons and episodes), the rest through
  // /stream; an IMDb title the add-on has no link for opens as a title of the app. A press always ends in something
  const say = (k) => { if (TN.toast) TN.toast(t(k)); };
  async function playMeta(s, type, id, m) {
    const st = JSON.parse(await fetchText(addonBase(s.url) + '/stream/' + encodeURIComponent(type) + '/' + encodeURIComponent(id) + '.json'));
    const rr = stremioRows(Object.assign({}, m, {type}), st.streams, s.name, 1);
    if (rr[0]) { openRow(rr[0]); return true; }
    return false;
  }
  async function openMeta(s, type, m) {
    const id = str(m.id);
    try {
      if (type === 'series') {
        const j = await fetchText(addonBase(s.url) + '/meta/series/' + encodeURIComponent(id) + '.json').then(JSON.parse).catch(() => null);
        const eps = metaEpisodes(j && j.meta);
        if (eps.length) return episodeSheet(s, Object.assign({}, m, j.meta), eps);
      }
      if (await playMeta(s, type, id, m)) return undefined;
      if (/^tt\d+$/.test(id) && TN.hasTmdbKey && TN.hasTmdbKey()) {
        const f = await TN.tmdb('/find/' + id, {external_source: 'imdb_id'}), mv = ((f && f.movie_results) || [])[0], tv = ((f && f.tv_results) || [])[0];
        if (mv || tv) return TN.openTitle(mv ? 'movie' : 'tv', (mv || tv).id);
      }
      say('ms_nolink');
    } catch (e) { say('ms_nolink'); }
    return undefined;
  }
  function episodeSheet(s, meta, eps) {
    const box = el('div', 'ms-eps'), h = el('h3', '', str(meta.name)), chips = el('div', 'chips'), list = el('div', 'hlist');
    h.dir = 'auto';
    const seasons = eps.map((x) => x.s).filter((x, i, a) => a.indexOf(x) === i);
    const draw = (sn) => {
      Array.from(chips.children).forEach((b) => b.setAttribute('aria-pressed', String(b._s === sn)));
      list.replaceChildren();
      const of = eps.filter((x) => x.s === sn);
      const more = (from) => {
        of.slice(from, from + 100).forEach((x) => {
          const b = el('button', 'hrow', (x.e ? x.e + '. ' : '') + (x.title || t('ms_ep', x.e)));
          b.type = 'button'; b.dir = 'auto';
          b.onclick = () => { b.disabled = true; playMeta(s, 'series', x.id, {name: str(meta.name) + ' S' + String(x.s).padStart(2, '0') + 'E' + String(x.e).padStart(2, '0'), id: x.id}).then((ok) => { if (!ok) say('ms_nolink'); }, () => say('ms_nolink')).then(() => { b.disabled = false; }); };
          list.append(b);
        });
        if (of.length > from + 100) { const mb = btn(t('ms_more'), () => { mb.remove(); more(from + 100); }, true); list.append(mb); }
      };
      more(0);
    };
    if (seasons.length > 1) seasons.forEach((sn) => { const b = el('button', 'chip', sn ? t('ms_season', sn) : t('ms_specials')); b.type = 'button'; b._s = sn; b.onclick = () => draw(sn); chips.append(b); });
    box.append(h, chips, list);
    draw(seasons[0]);
    TN.modal(box);
  }
  // ---- 11.0.2: the links page's own provider (kind 'source'): every own source for ONE title (films AND episodes),
  // with every name; rows play through their own play (server key / Xtream account at play time, drives, Google Drive)
  const XT_CACHE = new Map();
  async function getJson(url, headers, cacheKey) {
    if (cacheKey) { const c = XT_CACHE.get(cacheKey); if (c && Date.now() - c.at < 1800000) return c.v; }
    const text = await fetchText(url, headers ? {headers} : {});
    const v = text ? JSON.parse(text) : {};
    if (cacheKey) XT_CACHE.set(cacheKey, {at: Date.now(), v});
    return v;
  }
  const skipText = (w) => { const m = /^(content|http)_(.+)$/.exec(str(w)); return m ? t('ms_skip_' + m[1], m[2]) : t('ms_skip_' + w); };
  let lastSkipped = [];
  async function sourcesFor(q, o) {
    o = o || {};
    const list = getList();
    const G = await Promise.resolve(TN.provider('gdrive')).catch(() => null);
    const D = list.some((s) => s && s.type === 'drive' && s.on !== false) ? await Promise.resolve(TN.provider('drives')).catch(() => null) : null;
    const S = await Promise.resolve(TN.provider('sources')).catch(() => null);
    const gOn = !!(G && G.ready && G.ready());
    if (!list.some((s) => s && s.on !== false && !SKIP_TYPES[s.type]) && !gOn) { lastSkipped = []; return []; }   // 11.5.2: nothing of the owner's own to ask: quiet (the add-on tip said it wrongly on every list)
    const res = await linkSearch(q, {list, tokens: Object.assign({}, getTokens()), idxGet, getJson, gdrive: gOn ? G : null, drives: D, signal: o.signal});
    lastSkipped = res.skipped.map((x) => Object.assign({text: skipText(x.why)}, x));
    const play = (row, url) => (S && S.play ? S.play(Object.assign({}, row, {url, open: null}), q) : openRow({title: row.label, url, kind: 'movie'}));
    const out = [];
    for (const r of res.rows) {
      const row = {label: r.title, url: r.url, quality: 0, lang: '', size: r.size || 0, status: 'direct', from: r.source || ''};
      if (r.pre) row.pre = r.pre.slice();
      if (r.dead) { row.pre = (row.pre || []).concat('failed'); row.dead = true; }
      if (/^magnet:/i.test(str(r.url))) { if (!(S && S.parseStream)) continue; out.push(Object.assign(S.parseStream({url: r.url, title: r.title}, r.source || ''), {label: r.title, from: r.source || ''}, row.dead ? {pre: row.pre, dead: true} : {})); continue; }
      if (r.msrc) { row.msrc = r.msrc; row.open = () => play(row, playUrl(r)); }
      else if (r.gfile) { row.url = ''; row.key = 'gd:' + r.gfile.id; row.open = () => G.play(r.gfile, (m) => TN.toast && m && TN.toast(m)); }
      else if (r.drive && D) { row.url = ''; row.key = 'drv:' + r.url; row.open = () => D.play(r.drive, {name: r.title}); }
      else if (r.page && /archive\.org\/details\//i.test(r.url)) { row.url = ''; row.ext = r.url; row.open = () => openRow({title: r.title, url: r.url, kind: 'movie'}); }
      out.push(row);
    }
    out.skipped = lastSkipped;
    if (!out.length && res.skipped.length && res.skipped.length >= list.filter((s) => s && s.on !== false && !SKIP_TYPES[s.type]).length + (gOn ? 1 : 0)) {
      const w = res.skipped.length === 1 ? res.skipped[0].why : 'all_skipped';
      throw Object.assign(new Error(w), {code: 'SKIP_' + w.toUpperCase(), skipped: lastSkipped});
    }
    return out;
  }
  const homeSources = () => getList().filter((s) => s && s.on !== false && (['jellyfin', 'emby', 'plex', 'stremio', 'm3u'].indexOf(s.type) >= 0 || surfacesOf(s.type).indexOf('index') >= 0));
  TN.registerProvider('mysrc', Object.assign({label: t('ms_title'), kinds: ['search', 'service', 'source'], sources: sourcesFor, skipped: () => lastSkipped, skipText, content: ['movie', 'series', 'live', 'radio', 'mixed'], search, openRow, playUrl, homeItems, homeCats, homeSources, settingsPanel, openAdd, list: getList, saveEntry, setOn, deleteEntry, brokenUrls, recheckStale, tokens: () => Object.keys(getTokens())}, pure));
  TN.registerProvider('mysources', {kinds: ['service'], settingsPanel, openAdd});
})(typeof self !== 'undefined' ? self : globalThis);
