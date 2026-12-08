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

  // ------------------------------------------------------------------ constants
  const TYPES = ['stremio', 'm3u', 'xtream', 'xmltv', 'tg', 'radio', 'direct', 'dir', 'rss', 'json_catalog', 'json_list',
    'list', 'jellyfin', 'emby', 'plex'];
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
    let last = 0;
    const rx = /<programme\s[^>]*stop=["'](\d{14})/gi;
    let m;
    while ((m = rx.exec(str(xml)))) { const s = m[1]; const t = Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12)); if (t > last) last = t; }
    return {channels: chans, lastStop: last};
  }
  function parseItems(type, text, base) {
    if (type === 'm3u' || type === 'xtream') return parseM3u(text, base);
    if (type === 'dir') return parseDir(text, base).items;
    if (type === 'rss') return parseRss(text).items;
    if (type === 'json_list' || type === 'json_catalog') return parseJsonList(text);
    if (type === 'list') return parseList(text);
    return [];
  }

  // ------------------------------------------------------------------ 3. sampling, checking, scoring
  // stratified: spread n picks across groups (category), round robin, deterministic
  function sample(items, n) {
    n = n || LIM.sample;
    if (!Array.isArray(items) || items.length <= n) return (items || []).slice();
    const groups = new Map();
    items.forEach((it) => { const g = str(it.group || it.kind); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(it); });
    const lists = [...groups.values()].map((l) => {
      const step = Math.max(1, Math.floor(l.length / Math.ceil(n / groups.size)));
      return l.filter((_, i) => i % step === 0);
    });
    const out = [];
    for (let i = 0; out.length < n; i++) {
      let any = false;
      for (const l of lists) { if (i < l.length) { out.push(l[i]); any = true; if (out.length >= n) break; } }
      if (!any) break;
    }
    return out;
  }
  // one item -> 'valid' | 'broken' | 'unknown' from a probe result {status, opaque, error, timeout, placeholder}
  function verdictOf(r) {
    if (!r) return 'unknown';
    if (r.timeout) return 'broken';
    if (r.opaque) return 'unknown';
    if (r.error) return r.dns ? 'broken' : 'unknown';
    if (r.placeholder) return 'broken';
    const s = +r.status || 0;
    if (s === 200 || s === 206) return 'valid';
    if (s >= 400 && s < 600) return 'broken';
    if (s >= 300 && s < 400) return 'unknown';
    return 'unknown';
  }
  // 9.0.1: a stream row the link verifier rules settle WITHOUT a probe -> {v: 'valid'|'unknown'|'broken', why} | null.
  // A debrid /resolve url is never fetched (that starts an RD download); a magnet is never probed (P2P activity).
  const DEBRID_RX = /\/resolve\/(realdebrid|alldebrid|premiumize|debridlink|torbox|offcloud|easydebrid|putio)\//i;
  function streamRule(it) {
    const u = str(it && it.url), name = str(it && it.name);
    if (/\b(sample|trailer)\b/i.test(name) && !/\b(1080p|720p|2160p)\b/i.test(name)) return {v: 'broken', why: 'sample'};
    const debrid = DEBRID_RX.test(u) || /realdebrid=|\/realdebrid\//i.test(u);
    if (/\[(RD|AD|PM|TB|DL)\+\]|⚡/.test(name)) return {v: 'valid', why: 'debrid_cached'};
    if (/\[(RD|AD|PM|TB|DL) ?download\]/i.test(name)) return {v: 'unknown', why: 'debrid_uncached'};
    if (debrid) return {v: 'unknown', why: 'debrid'};
    if (/^magnet:/i.test(u)) return {v: 'unknown', why: 'torrent'};
    return null;
  }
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
        return {status: r.status, placeholder};
      } catch (e) {
        if (timedOut) return {timeout: true};
        return {error: true, dns: /ENOTFOUND|EAI_AGAIN|NAME_NOT_RESOLVED/i.test(str(e && (e.code || e.message)))};
      } finally { clearTimeout(tm); if (signal) signal.removeEventListener('abort', onAbort); }
    };
  }
  async function pool(list, conc, fn, stop) {
    let i = 0, active = 0, maxActive = 0;
    const workers = [];
    const next = async () => {
      while (i < list.length && !stop()) {
        const k = i++;
        active++; if (active > maxActive) maxActive = active;
        try { await fn(list[k], k); } finally { active--; }
      }
    };
    for (let w = 0; w < Math.min(conc, list.length); w++) workers.push(next());
    await Promise.all(workers);
    return maxActive;
  }
  function emptyByKind() { const o = {}; KINDS.forEach((k) => { o[k] = {valid: 0, total: 0}; }); return o; }
  // checkItems(items, {probe, total, signal, now, budgetMs, conc, onStep}) -> counts + byKind (scaled to the whole)
  async function checkItems(items, o) {
    o = o || {};
    const now = o.now || Date.now;
    const t0 = now(), budget = o.budgetMs || LIM.budgetMs;
    // 7.2 (4יב): magnet links are never probed (a probe would be P2P activity) and never marked broken: counted apart
    const torrents = items.filter((it) => /^magnet:/i.test(str(it && it.url))).length;
    // 9.0.1: rows the verifier rules settle (magnets, debrid rows) are counted with their state and reason, unprobed
    const ruled = [];
    const picks = sample(items.filter((it) => { const r = streamRule(it); if (r) ruled.push([it, r]); return !r; }), o.sample || LIM.sample);
    const res = {torrents, n: picks.length, valid: 0, broken: 0, unknown: 0, sampled: picks.length, total_est: o.total || items.length, partial: false, byKind: emptyByKind(), validUrls: [], brokenUrls: [], why: {}};
    const sampleKinds = emptyByKind();
    const kindOf = (it) => (KINDS.indexOf(it.kind) >= 0 ? it.kind : 'other');
    const settle = (it, v, why) => {
      res[v]++;
      if (why) res.why[why] = (res.why[why] || 0) + 1;
      const k = kindOf(it);
      sampleKinds[k].total++;
      if (v !== 'unknown') sampleKinds[k].tested = (sampleKinds[k].tested || 0) + 1;
      if (v === 'valid') sampleKinds[k].valid++;
      if (v === 'broken' && res.brokenUrls.length < LIM.rows) res.brokenUrls.push(it.url);
    };
    // debrid rows: the existing RD verifier (no downloads) may turn 'pending' into verified / rejected
    let rdv = null;
    const rdRows = ruled.filter((x) => x[1].why === 'debrid' || x[1].why === 'debrid_uncached').map((x) => x[0]);
    if (o.rdVerify && rdRows.length) { try { rdv = await o.rdVerify(rdRows, o.signal); } catch (e) { rdv = null; } }
    ruled.slice(0, LIM.sample).forEach(([it, r]) => {
      const st = rdv && rdv.get ? rdv.get(it.url) : null;
      if (st && st.state === 'verified') settle(it, 'valid', 'debrid_verified');
      else if (st && st.state === 'rejected') settle(it, 'broken', st.why || 'rejected');
      else settle(it, r.v, r.why);
    });
    res.n += Math.min(ruled.length, LIM.sample); res.sampled = res.n;
    if (o.onStep && ruled.length) { try { o.onStep({done: 0, of: picks.length, valid: res.valid, broken: res.broken, unknown: res.unknown, n: res.n}); } catch (e) { /* ui only */ } }
    const stop = () => (o.signal && o.signal.aborted) || (now() - t0 > budget);
    let done = 0;
    res.maxActive = await pool(picks, o.conc || LIM.conc, async (it) => {
      const pr = await o.probe(it.url, o.signal, it.headers);
      const v = verdictOf(pr);
      settle(it, v, v === 'broken' ? (pr && (pr.timeout ? 'timeout' : pr.placeholder ? 'placeholder' : pr.dns ? 'dns' : 'http_' + (+pr.status || 0))) : v === 'unknown' ? (pr && pr.opaque ? 'cors' : 'no_answer') : '');
      if (v === 'valid' && res.validUrls.length < LIM.fullProbe) res.validUrls.push(it.url);
      done++;
      if (o.onStep) { try { o.onStep({done, of: picks.length, valid: res.valid, broken: res.broken, unknown: res.unknown, n: res.n}); } catch (e) { /* ui only */ } }
    }, stop);
    if (done < picks.length) res.partial = true;
    // scale per kind to the whole list: total per kind is exact (counted on all items), valid is estimated by share
    const allKinds = emptyByKind();
    items.forEach((it) => { allKinds[KINDS.indexOf(it.kind) >= 0 ? it.kind : 'other'].total++; });
    const scale = items.length ? res.total_est / items.length : 1;
    KINDS.forEach((k) => {
      const tot = Math.round(allKinds[k].total * scale);
      const sk = sampleKinds[k];
      res.byKind[k] = {total: tot, valid: sk.tested ? Math.round(tot * sk.valid / sk.tested) : 0, sampled: sk.total, sampledValid: sk.valid};
    });
    return res;
  }
  // score parts -> {score, conf, why[]}; every part in 0..1
  function scoreOf(p) {
    p = p || {};
    const valid = +p.valid || 0, broken = +p.broken || 0, unknown = +p.unknown || 0;
    const parts = {
      // 9.0.1: only pending rows (debrid / torrent, nothing tested) -> 0.5 'unknown', not 0
      validShare: valid + broken === 0 && p.pending ? 0.5 : clamp01(valid / Math.max(1, valid + broken)),
      quantity: clamp01(Math.log10(1 + (+p.total_est || 0)) / 4),
      quality: p.quality == null ? 0.5 : clamp01(p.quality),
      speed: p.mbit == null ? 0.5 : clamp01((+p.mbit) / 5),
      fresh: p.ageDays == null ? 0.3 : p.ageDays < 30 ? 1 : p.ageDays < 365 ? 0.6 : 0.3,
      unique: p.dupShare == null ? 1 : clamp01(1 - p.dupShare),
    };
    const W = {validShare: 0.40, quantity: 0.15, quality: 0.15, speed: 0.10, fresh: 0.10, unique: 0.10};
    let s = 0;
    Object.keys(W).forEach((k) => { s += W[k] * parts[k]; });
    const checked = valid + broken, all = checked + unknown;
    const conf = checked < 10 || (all && unknown / all > 0.5) ? 'low' : 'ok';
    return {score: Math.round(100 * s), conf, parts, why: Object.keys(W).map((k) => ({k, w: W[k], v: Math.round(parts[k] * 100) / 100}))};
  }
  const band = (score) => (score >= 70 ? 'good' : score >= 40 ? 'mid' : 'low');
  // quality from names: share of items that say >= 720p
  function qualityOf(items) {
    const named = (items || []).filter((it) => /\b(2160p|4k|uhd|1080p|720p|480p|360p|sd)\b/i.test(it.name));
    if (!named.length) return null;
    return named.filter((it) => /\b(2160p|4k|uhd|1080p|720p)\b/i.test(it.name)).length / named.length;
  }
  function dupShare(items, existingKeys) {
    if (!existingKeys || !existingKeys.size || !items.length) return 0;
    return items.filter((it) => existingKeys.has(normUrl(it.url))).length / items.length;
  }

  // ------------------------------------------------------------------ 4. per-type gathering (needs fetch)
  // gather(src, ctx) -> {items, total, newest?, meta?}; ctx = {fetchText(url, {headers, signal}), token, signal}
  async function gather(src, ctx) {
    const now = ctx.now || Date.now, g0 = now(), gBudget = (ctx.budgetMs || LIM.budgetMs);
    const over = () => (ctx.signal && ctx.signal.aborted) || now() - g0 > gBudget;
    const t = src.type, base = fullUrl(src, ctx.token);
    if (t === 'stremio') return gatherStremio(src, ctx);
    if (t === 'tg') return ctx.tgCount ? ctx.tgCount(src, ctx) : {items: [], total: 0, unsupported: 'tg_line'};
    if (t === 'radio' || t === 'direct') return {items: [{name: src.name || base, url: base, kind: t === 'radio' ? 'radio' : kindOfName(src.name, base), group: ''}], total: 1};
    if (t === 'xmltv') {
      const x = parseXmltv(await ctx.fetchText(base, ctx));
      return {items: [], total: x.channels.length, xmltv: x, kindsExact: {other: x.channels.length}};
    }
    if (t === 'jellyfin' || t === 'emby') {
      const tok = ctx.token && ctx.token.token;
      if (!tok) return {items: [], total: 0, unsupported: 'need_token'};
      const j = JSON.parse(await ctx.fetchText(base.replace(/\/+$/, '') + '/Items?Recursive=true&IncludeItemTypes=Movie,Series,Episode,Audio&Limit=100&Fields=Path', Object.assign({}, ctx, {headers: {'X-Emby-Token': tok}})));
      const items = (j.Items || []).map((x) => ({name: str(x.Name), url: base.replace(/\/+$/, '') + (x.Type === 'Audio' ? '/Audio/' : '/Videos/') + x.Id + '/stream?static=true', kind: x.Type === 'Movie' ? 'movie' : x.Type === 'Audio' ? 'radio' : 'series', group: str(x.Type), headers: {'X-Emby-Token': tok}}));
      return {items, total: +j.TotalRecordCount || items.length};
    }
    if (t === 'plex') {
      const tok = ctx.token && ctx.token.token;
      if (!tok) return {items: [], total: 0, unsupported: 'need_token'};
      const H = {headers: {'X-Plex-Token': tok, Accept: 'application/json'}};
      const secs = JSON.parse(await ctx.fetchText(base.replace(/\/+$/, '') + '/library/sections', Object.assign({}, ctx, H)));
      const items = [];
      let total = 0;
      for (const d of ((secs.MediaContainer || {}).Directory || []).slice(0, 4)) {
        const j = JSON.parse(await ctx.fetchText(base.replace(/\/+$/, '') + '/library/sections/' + d.key + '/all?X-Plex-Container-Start=0&X-Plex-Container-Size=100', Object.assign({}, ctx, H)));
        const mc = j.MediaContainer || {};
        total += +mc.totalSize || +mc.size || 0;
        (mc.Metadata || []).forEach((x) => {
          const part = x.Media && x.Media[0] && x.Media[0].Part && x.Media[0].Part[0];
          items.push({name: str(x.title), url: part ? base.replace(/\/+$/, '') + part.key : '', kind: d.type === 'movie' ? 'movie' : d.type === 'show' ? 'series' : d.type === 'artist' ? 'radio' : 'other', group: str(d.title), headers: H.headers});
        });
      }
      return {items: items.filter((x) => x.url), total};
    }
    if (t === 'xtream') {
      const tok = ctx.token || {};
      if (!tok.user || !tok.pass) return {items: [], total: 0, unsupported: 'need_token'};
      const text = await ctx.fetchText(xtreamM3u(base, tok), ctx);
      return {items: parseM3u(text), total: countM3u(text), title: titleOf(text)};
    }
    if (t === 'dir') {
      const all = [];
      const seen = new Set();
      const walk = async (u, depth) => {
        if (seen.has(u) || all.length >= LIM.dirLinks || seen.size >= LIM.dirPages || over()) return;
        seen.add(u);
        const p = parseDir(await ctx.fetchText(u, ctx), u);
        p.items.forEach((x) => { if (all.length < LIM.dirLinks) all.push(x); });
        if (depth < LIM.dirDepth) for (const s of p.subdirs.slice(0, 20)) { if (over()) return; try { await walk(s, depth + 1); } catch (e) { /* skip */ } }
      };
      await walk(base, 0);
      return {items: all, total: all.length};
    }
    if (/^file:/i.test(str(src.url)) && !(src.rows && src.rows.length)) return {items: [], total: 0, unsupported: 'local'};   // a file whose rows are on another device
    const one = {items: [{name: src.name || base, url: base, kind: 'live', group: ''}], total: 1};
    if (t === 'm3u' && M3.STREAM.test(base)) return one;
    const text = src.rows ? null : await ctx.fetchText(base, ctx);
    if (t === 'm3u' && text && M3.isHls(text)) return one;       // one live stream kept as a list of one
    if (src.rows) return {items: src.rows, total: src.rows.length};
    const title = titleOf(text);
    if (t === 'rss') { const r = parseRss(text); return {items: r.items, total: r.items.length, newest: r.newest, title}; }
    const items = parseItems(t, text, base);
    return {items, total: t === 'm3u' ? countM3u(text) : items.length, title};
  }
  const xtreamM3u = (base, tok) => M3.hlsForm(M3.xtream(base, tok.user, tok.pass).m3u);
  // Stremio: manifest -> up to 3 catalogs -> up to 10 tt metas -> /stream rows (3 per title)
  // 9.0.1: stream-only add-ons (Torrentio and the like, no catalogs) are sampled on 10 fixed popular public titles
  const WELL_KNOWN = [['movie', 'tt0111161'], ['movie', 'tt0068646'], ['movie', 'tt0468569'], ['movie', 'tt1375666'], ['movie', 'tt0816692'], ['movie', 'tt0133093'],
    ['series', 'tt0903747:1:1'], ['series', 'tt0944947:1:1'], ['series', 'tt4574334:1:1'], ['series', 'tt0108778:1:1']];
  const STREAM_ONLY_PER_TITLE = 10;
  async function gatherStremio(src, ctx) {
    const base = addonBase(src.url);
    const man = JSON.parse(await ctx.fetchText(base + '/manifest.json', ctx));
    const resNames = (man.resources || []).map((r) => (typeof r === 'string' ? r : r && r.name));
    const cats = (man.catalogs || []).filter((c) => c && c.type && c.id);
    const meta = {name: str(man.name), types: man.types || [], idPrefixes: man.idPrefixes || [], hasStream: resNames.indexOf('stream') >= 0,
      search: cats.filter((c) => (c.extra || []).some((e) => e && e.name === 'search') || (c.extraSupported || []).indexOf('search') >= 0).map((c) => ({type: c.type, id: c.id}))};
    let titles = [], metaCount = 0;
    for (const c of cats.slice(0, LIM.catalogs)) {
      try {
        const j = JSON.parse(await ctx.fetchText(base + '/catalog/' + encodeURIComponent(c.type) + '/' + encodeURIComponent(c.id) + '.json', ctx));
        const metas = j.metas || [];
        metaCount += metas.length;
        metas.forEach((m) => { if (m && m.id) titles.push({type: m.type || c.type, id: str(m.id), name: str(m.name)}); });
      } catch (e) { /* a catalog that fails counts nothing */ }
    }
    const prefOk = !meta.idPrefixes.length || meta.idPrefixes.some((x) => /^tt/.test(str(x)));
    const streamOnly = !titles.length && meta.hasStream && prefOk;
    if (streamOnly) titles = WELL_KNOWN.filter((w) => !meta.types.length || meta.types.indexOf(w[0]) >= 0).map((w) => ({type: w[0], id: w[1], name: w[1]}));
    const items = [];
    let streamsFound = 0, titlesAnswered = 0;
    const per = streamOnly ? STREAM_ONLY_PER_TITLE : LIM.streamsPerTitle;
    const list = titles.filter((x) => /^tt\d+/.test(x.id)).slice(0, LIM.metas);
    if (meta.hasStream) {
      let i = 0;
      for (const ti of list) {
        if (ctx.signal && ctx.signal.aborted) break;
        try {
          const j = JSON.parse(await ctx.fetchText(base + '/stream/' + encodeURIComponent(ti.type) + '/' + encodeURIComponent(ti.id) + '.json', ctx));
          // 7.2 (4יב): an info-hash stream is kept as its magnet (played by RD or this device's torrent engine)
          const ok = (j.streams || []).filter((s) => s && (s.url || /^[a-f0-9]{40}$/i.test(str(s.infoHash))));
          streamsFound += ok.length; if (ok.length) titlesAnswered++;
          ok.slice(0, per).forEach((s) => items.push({name: ((/\[(RD|AD|PM|TB|DL)[^\]]*\]|⚡/.test(str(s.name)) ? str(s.name).split(/[\r\n]/)[0] + ' ' : '') + str(s.title || s.name || ti.name)).replace(/\s+/g, ' '), url: s.url ? str(s.url) : magnetOf(s), kind: ti.type === 'series' ? 'series' : ti.type === 'movie' ? 'movie' : ti.type === 'tv' ? 'live' : 'other', group: ti.id}));
        } catch (e) { /* skip */ }
        i++;
        if (ctx.onStep) { try { ctx.onStep({phase: 'gather', done: i, of: list.length, found: streamsFound}); } catch (e) { /* ui only */ } }
      }
    }
    // stream-only: the total is what the sampled titles really returned (all their streams), not a catalog size
    return {items, total: streamOnly ? Math.max(streamsFound, items.length) : Math.max(metaCount, items.length), meta, titles: titles.length, title: meta.name,
      streamOnly, sampleTitles: list.length, titlesAnswered, streamsFound};
  }

  // deepCheck(src, {fetchText, probe, signal, onStep, now, existingKeys, token, tgCount}) -> check object (never throws)
  async function deepCheck(src, ctx) {
    ctx = ctx || {};
    const now = ctx.now || Date.now;
    const check = {at: now(), score: 0, n: 0, valid: 0, broken: 0, unknown: 0, byKind: emptyByKind(), sampled: 0, total_est: 0, conf: 'low', why: [], partial: false, err: ''};
    let g;
    try { g = await gather(src, ctx); } catch (e) { check.err = 'fetch'; check.why = scoreOf({}).why; return check; }
    if (g.unsupported) { check.err = g.unsupported; check.why = scoreOf({}).why; return check; }
    const items = g.items || [];
    check.total_est = g.total || items.length;
    if (g.title) check.title = str(g.title).slice(0, 120);
    if (g.meta) check.meta = {name: g.meta.name, types: g.meta.types, search: g.meta.search.length > 0, titles: g.titles, streamOnly: !!g.streamOnly, sampleTitles: g.sampleTitles || 0, titlesAnswered: g.titlesAnswered || 0};
    if (g.xmltv) {
      check.xmltv = {channels: g.xmltv.channels.length, lastStop: g.xmltv.lastStop};
      const gv = g.xmltv.lastStop > now() ? g.xmltv.channels.length : 0;   // 7.0.3: a guide, not files: byKind stays empty
      check.valid = gv; check.n = check.total_est;
      const fresh = g.xmltv.lastStop > now() ? 0 : 400;
      Object.assign(check, pick(scoreOf({valid: check.valid ? 10 : 0, broken: check.valid ? 0 : 10, total_est: check.total_est, ageDays: fresh}), ['score', 'conf', 'why']));
      return check;
    }
    const r = await checkItems(items, {probe: ctx.probe, total: check.total_est, signal: ctx.signal, now, budgetMs: ctx.budgetMs, conc: ctx.conc, onStep: ctx.onStep, rdVerify: ctx.rdVerify});
    Object.assign(check, {torrents: r.torrents || 0, n: r.n, valid: r.valid, broken: r.broken, unknown: r.unknown, sampled: r.sampled, byKind: r.byKind, partial: r.partial, reasons: r.why});
    let ageDays = null;
    if (g.newest) ageDays = (now() - g.newest) / 864e5;
    let mbit = null;
    if (ctx.speedOf && r.validUrls.length) { try { mbit = await ctx.speedOf(r.validUrls, ctx); } catch (e) { mbit = null; } }
    const q = qualityOf(items), ds = dupShare(items, ctx.existingKeys);
    const sc = scoreOf({valid: r.valid, broken: r.broken, unknown: r.unknown, pending: r.unknown, total_est: check.total_est, quality: q, mbit, ageDays, dupShare: ds});
    Object.assign(check, pick(sc, ['score', 'conf', 'why']));
    // 9.0.1: the real numbers behind every bar (the UI shows them; nothing here is a default)
    const named = items.filter((it) => /\b(2160p|4k|uhd|1080p|720p|480p|360p|sd)\b/i.test(it.name));
    check.nums = {valid: {n: r.valid, of: r.valid + r.broken}, quantity: {n: check.total_est}, quality: q == null ? null : {n: named.filter((it) => /\b(2160p|4k|uhd|1080p|720p)\b/i.test(it.name)).length, of: named.length},
      speed: mbit == null ? null : {mbit: Math.round(mbit * 10) / 10}, fresh: ageDays == null ? null : {days: Math.round(ageDays)}, unique: {n: Math.round(items.length * (1 - ds)), of: items.length}};
    check.playable = playableOf(check);
    // the search index of the 'self' types (names only; kept by the caller in IndexedDB)
    // 7.1: a link the check found broken stays in the index marked b:1 - the search hides it with the reason 'failed'
    const bad = new Set(r.brokenUrls);
    if (!FACADE[src.type]) check._index = items.slice(0, LIM.rows).map((x) => (bad.has(x.url) ? {n: x.name, u: x.url, k: x.kind, b: 1} : {n: x.name, u: x.url, k: x.kind}));
    else if (src.type === 'm3u' || src.type === 'xtream') {
      // 7.1 live-check: the playlist's channels are searched by iptv.js; My sources keeps only what that search must
      // not show there - the stations (radio="true", found here as radio) and the links the check found broken
      check._index = items.slice(0, LIM.rows).filter((x) => x.kind === 'radio' || bad.has(x.url)).map((x) => (bad.has(x.url) ? {n: x.name, u: x.url, k: x.kind, b: 1} : {n: x.name, u: x.url, k: x.kind}));
      check.bad = r.brokenUrls.slice(0, 500);
    }
    return check;
  }
  // 7.1.1: an enabled M3U / Xtream source whose check predates the 7.1 live-check (no check.bad list) - pure
  const STALE_MAX = 3;
  function staleSources(list) {
    return (list || []).filter((x) => x && x.on !== false && (x.type === 'm3u' || x.type === 'xtream') && x.check && !Array.isArray(x.check.bad));
  }
  function pick(o, keys) { const r = {}; keys.forEach((k) => { r[k] = o[k]; }); return r; }
  // 9.0.1: files available after filtering that were found valid (tested ok; pending / broken excluded), scaled to the whole
  function playableOf(check) {
    if (!check || !check.n) return 0;
    if (check.total_est <= check.n) return check.valid;
    return Math.round(check.total_est * check.valid / check.n);
  }
  // a bar's numbers as text parts {count, pct} for the UI
  function barNums(check, k) {
    const nu = (check && check.nums) || {};
    const w = ((check && check.why) || []).find((x) => x.k === k);
    const pct = w ? Math.round(w.v * 100) : 0;
    const map = {validShare: nu.valid, quantity: nu.quantity, quality: nu.quality, speed: nu.speed, fresh: nu.fresh, unique: nu.unique};
    return {pct, d: map[k] || null};
  }
  // estimate of valid in the whole source from the sample share
  function estimate(check) {
    if (!check) return null;
    const tested = check.valid + check.broken;
    return {valid: tested ? Math.round(check.total_est * check.valid / tested) : 0, of: check.total_est};
  }

  // ------------------------------------------------------------------ 5. counts per type + totals (4ט2 addendum)
  function countsOf(src) {
    const out = {};
    const bk = (src && src.check && src.check.byKind) || {};
    KINDS.forEach((k) => { const v = bk[k] || {}; out[k] = {valid: Math.max(0, +v.valid || 0), total: Math.max(0, +v.total || 0)}; });
    return out;
  }
  function totals(list) {
    const per = {};
    KINDS.forEach((k) => { per[k] = {valid: 0, total: 0}; });
    let unchecked = 0;
    (list || []).filter((s) => s && s.on !== false).forEach((s) => {
      if (!s.check) { unchecked++; return; }
      const c = countsOf(s);
      KINDS.forEach((k) => { per[k].valid += c[k].valid; per[k].total += c[k].total; });
    });
    const all = {valid: 0, total: 0};
    KINDS.forEach((k) => { all.valid += per[k].valid; all.total += per[k].total; });
    return {per, all, unchecked};
  }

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
    const bk = (check && check.byKind) || {};
    const tot = (k) => (bk[k] && bk[k].total) || 0;
    const kinds = KINDS.filter((k) => tot(k) > 0);
    let content = defaultContent(src.type);
    if (kinds.length === 1) content = kinds[0] === 'other' ? 'mixed' : kinds[0];
    else if (kinds.length && kinds.every((k) => k === 'movie' || k === 'series' || k === 'other')) content = tot('series') > tot('movie') ? 'series' : 'movie';
    if (check && check.meta && check.meta.types && check.meta.types.length === 1) content = {movie: 'movie', series: 'series', tv: 'live', channel: 'live'}[check.meta.types[0]] || content;
    const own = src.name && src.name !== hostOf(src.url) ? src.name : '';
    const name = (check && check.title) || (check && check.meta && check.meta.name) || own || hostOf(src.url) || src.type;
    return {name: str(name).slice(0, 60), content, cats: kinds, explain: '', fixes: [], rules: true};
  }
  function aiPayload(src, check, items) {
    return {type: src.type, where: redact(src.url), name: src.name || '', counts: check ? pick(check, ['n', 'valid', 'broken', 'unknown', 'total_est', 'score', 'conf']) : null,
      parts: check ? check.why : null, byKind: check ? check.byKind : null, meta: check && check.meta ? check.meta : null,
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
  // 7.1: a Stremio meta + its /stream answer -> playable rows (direct urls only)
  function stremioRows(meta, streams, source, n) {
    const kind = meta.type === 'series' ? 'series' : meta.type === 'tv' || meta.type === 'channel' ? 'live' : 'movie';
    // 7.2 (4יב): an info-hash stream is kept as its magnet (it used to be dropped silently)
    return (streams || []).filter((s) => s && (/^(https?:\/\/|magnet:\?)/i.test(str(s.url)) || /^[a-f0-9]{40}$/i.test(str(s.infoHash)))).slice(0, n || 3).map((s) => {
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

  // ------------------------------------------------------------------ the pure API
  const pure = {sniff, fullUrl, countM3u, maskSecrets, hasSecrets, streamRule, playableOf, barNums, WELL_KNOWN, magnetOf, staleSources, STALE_MAX: 3, TYPES, KINDS, CONTENTS, FACADE, NEEDS_TOKEN, LIM, detectInput, detectContent, parseM3u, parseDir, parseRss, parseJsonList, parseList, parseXmltv, parseItems,
    kindOfName, sample, verdictOf, makeProbe, checkItems, scoreOf, band, qualityOf, gather, deepCheck, estimate, countsOf, totals, sanitize, stripSecrets, makeEntry,
    tokenOf, upsert, remove, move, toggle, migrate, ruleClassify, aiPayload, aiReview, aiFix, redact, addonBase, normUrl, matchIndex, contentMatches, xtreamM3u, hash, titleOf, videoKind, rowsOf, stremioRows, splitDead, SURFACES, surfacesOf, chipsOf, rowsFor, serverRow, plexRow, keyedUrl, scrubKeys};

  if (typeof module !== 'undefined' && module.exports) module.exports = pure;
  root.TNMySrc = pure;
  if (!TN || !TN.i18n || typeof document === 'undefined') return;

  // ================================================================== UI (browser only)
  TN.i18n.add({
    he: {ms_big: 'הקובץ גדול מדי (עד %s MB).', ms_portal: 'פורטל MAC (Stalker / MAG) לא נתמך. בקשו מהספק קישור M3U או פרטי Xtream.',
      ms_title: 'מקורות שלי', ms_intro: 'כל המקורות שהוספתם בעצמכם, במקום אחד: הוספה, בדיקה, עריכה, כיבוי, מחיקה וסדר. כל מקור פעיל נכלל בכל חיפוש רלוונטי עד שתמחקו אותו.',
      ms_add: 'הוספת מקור', ms_paste: 'הדבקה', ms_file: 'בחירת קובץ', ms_qr: 'סריקת QR', ms_input: 'קישור, @ערוץ, או תוכן רשימה', ms_type: 'סוג', ms_type_auto: 'זוהה אוטומטית',
      ms_name: 'שם', ms_content: 'סוג תוכן', ms_token: 'מפתח גישה (נשמר רק בסנכרון מוצפן)', ms_user: 'שם משתמש', ms_pass: 'סיסמה', ms_check: 'בדיקה', ms_add_go: 'הוספה', ms_save: 'שמירה',
      ms_checking: 'בודק %s מתוך %s…', ms_found: 'נמצאו %s פריטים בדגימה · %s תקינים · %s שבורים · %s לא נבדקו', ms_est: '≈ %s תקינים מתוך ~%s',
      ms_score: 'ציון %s', ms_score_est: 'ציון משוער %s', ms_low_warn: 'הציון נמוך או שאין פריטים תקינים – אפשר להוסיף בכל זאת.', ms_partial: 'הבדיקה נעצרה באמצע (מגבלת זמן) – התוצאה חלקית.',
      ms_valid_of: '%s תקינים מתוך %s', ms_not_checked: 'לא נבדק', ms_last: 'נבדק %s', ms_on: 'פעיל', ms_off: 'כבוי', ms_edit: 'עריכה', ms_recheck: 'בדיקה חוזרת',
      ms_up: 'למעלה', ms_down: 'למטה', ms_del: 'מחיקה', ms_del_q: 'למחוק את "%s"? הוא יוסר מכל המכשירים.', ms_totals: 'סה"כ בכל המקורות', ms_grand: 'סה"כ כללי',
      ms_k_movie: 'סרטים', ms_k_series: 'סדרות/פרקים', ms_k_live: 'ערוצי לייב', ms_k_radio: 'רדיו', ms_k_other: 'אחר', ms_c_mixed: 'מעורב',
      ms_p_validShare: 'תקינים', ms_p_quantity: 'כמות', ms_p_quality: 'איכות', ms_p_speed: 'מהירות', ms_p_fresh: 'עדכניות', ms_p_unique: 'ייחודיות',
      ms_e_fetch: 'לא הצלחתי לקרוא את המקור (חיבור, CORS או כתובת שגויה).', ms_e_need_token: 'צריך מפתח גישה כדי לבדוק.', ms_e_tg_line: 'ערוצי Telegram נספרים דרך החשבון – הבדיקה תרוץ ברקע.',
      ms_e_type: 'לא זוהה סוג. בחרו סוג ידנית.', ms_mixed: 'כתובת http במכשיר הזה עובדת רק דרך העוזר המקומי או האפליקציה.', ms_ai_fix: 'הצעה לתיקון: %s', ms_apply: 'החלה',
      ms_local: 'קובץ גדול – נשמר רק במכשיר הזה.', ms_tok_local: 'המפתח נשמר רק במכשיר הזה – הגדירו סיסמת סנכרון כדי להעביר.', ms_full: 'הרשימה מלאה (%s) – מחקו מקור כדי להוסיף.',
      ms_builtin: 'מקורות מובנים', ms_added: 'המקור נוסף', ms_none: 'עוד לא הוספתם מקורות.', ms_unknown_note: 'פריטים שלא ניתן היה לבדוק (חסימת דפדפן) לא נספרים כתקינים.'},
    en: {ms_big: 'The file is too large (up to %s MB).', ms_portal: 'MAC portals (Stalker / MAG) are not supported. Ask the provider for an M3U link or Xtream details.',
      ms_title: 'My sources', ms_intro: 'Every source you added yourself, in one place: add, check, edit, switch off, delete and order. Every active source is part of every relevant search until you delete it.',
      ms_add: 'Add a source', ms_paste: 'Paste', ms_file: 'Choose a file', ms_qr: 'Scan QR', ms_input: 'Link, @channel, or list content', ms_type: 'Type', ms_type_auto: 'detected',
      ms_name: 'Name', ms_content: 'Content', ms_token: 'Access key (kept only in encrypted sync)', ms_user: 'User name', ms_pass: 'Password', ms_check: 'Check', ms_add_go: 'Add', ms_save: 'Save',
      ms_checking: 'Checking %s of %s…', ms_found: '%s items sampled · %s valid · %s broken · %s not checked', ms_est: '≈ %s valid of ~%s',
      ms_score: 'Score %s', ms_score_est: 'Estimated score %s', ms_low_warn: 'Low score or no valid items - you can still add it.', ms_partial: 'The check stopped early (time limit) - partial result.',
      ms_valid_of: '%s valid of %s', ms_not_checked: 'Not checked', ms_last: 'Checked %s', ms_on: 'On', ms_off: 'Off', ms_edit: 'Edit', ms_recheck: 'Check again',
      ms_up: 'Up', ms_down: 'Down', ms_del: 'Delete', ms_del_q: 'Delete "%s"? It is removed from every device.', ms_totals: 'Total across sources', ms_grand: 'Grand total',
      ms_k_movie: 'Movies', ms_k_series: 'Series/episodes', ms_k_live: 'Live channels', ms_k_radio: 'Radio', ms_k_other: 'Other', ms_c_mixed: 'Mixed',
      ms_p_validShare: 'Valid', ms_p_quantity: 'Quantity', ms_p_quality: 'Quality', ms_p_speed: 'Speed', ms_p_fresh: 'Freshness', ms_p_unique: 'Uniqueness',
      ms_e_fetch: 'Could not read the source (connection, CORS or a wrong address).', ms_e_need_token: 'An access key is needed to check it.', ms_e_tg_line: 'Telegram channels are counted through the account - the check runs in the background.',
      ms_e_type: 'Type not recognised. Pick one by hand.', ms_mixed: 'An http address works on this device only through the local helper or the app.', ms_ai_fix: 'Suggested fix: %s', ms_apply: 'Apply',
      ms_local: 'Large file - kept on this device only.', ms_tok_local: 'The key stays on this device - set a sync password to move it.', ms_full: 'The list is full (%s) - delete a source to add one.',
      ms_builtin: 'Built-in sources', ms_added: 'Source added', ms_none: 'You have not added sources yet.', ms_unknown_note: 'Items that could not be checked (browser blocking) are not counted as valid.'},
    ru: {ms_big: 'Файл слишком большой (до %s МБ).', ms_portal: 'MAC-порталы (Stalker / MAG) не поддерживаются. Попросите у провайдера ссылку M3U или данные Xtream.',
      ms_title: 'Мои источники', ms_intro: 'Все источники, добавленные вами, в одном месте: добавление, проверка, правка, отключение, удаление и порядок. Каждый активный источник участвует во всех подходящих поисках, пока вы его не удалите.',
      ms_add: 'Добавить источник', ms_paste: 'Вставить', ms_file: 'Выбрать файл', ms_qr: 'Сканировать QR', ms_input: 'Ссылка, @канал или содержимое списка', ms_type: 'Тип', ms_type_auto: 'определено',
      ms_name: 'Название', ms_content: 'Контент', ms_token: 'Ключ доступа (только в зашифрованной синхронизации)', ms_user: 'Имя пользователя', ms_pass: 'Пароль', ms_check: 'Проверить', ms_add_go: 'Добавить', ms_save: 'Сохранить',
      ms_checking: 'Проверка %s из %s…', ms_found: 'В выборке %s · %s рабочих · %s нерабочих · %s не проверено', ms_est: '≈ %s рабочих из ~%s',
      ms_score: 'Оценка %s', ms_score_est: 'Примерная оценка %s', ms_low_warn: 'Низкая оценка или нет рабочих - добавить всё равно можно.', ms_partial: 'Проверка остановлена (лимит времени) - результат частичный.',
      ms_valid_of: '%s рабочих из %s', ms_not_checked: 'Не проверено', ms_last: 'Проверено %s', ms_on: 'Вкл', ms_off: 'Выкл', ms_edit: 'Изменить', ms_recheck: 'Проверить снова',
      ms_up: 'Вверх', ms_down: 'Вниз', ms_del: 'Удалить', ms_del_q: 'Удалить «%s»? Он исчезнет на всех устройствах.', ms_totals: 'Итого по источникам', ms_grand: 'Всего',
      ms_k_movie: 'Фильмы', ms_k_series: 'Сериалы/серии', ms_k_live: 'ТВ-каналы', ms_k_radio: 'Радио', ms_k_other: 'Другое', ms_c_mixed: 'Смешанный',
      ms_p_validShare: 'Рабочие', ms_p_quantity: 'Количество', ms_p_quality: 'Качество', ms_p_speed: 'Скорость', ms_p_fresh: 'Свежесть', ms_p_unique: 'Уникальность',
      ms_e_fetch: 'Не удалось прочитать источник (связь, CORS или неверный адрес).', ms_e_need_token: 'Для проверки нужен ключ доступа.', ms_e_tg_line: 'Каналы Telegram считаются через аккаунт - проверка идёт в фоне.',
      ms_e_type: 'Тип не определён. Выберите вручную.', ms_mixed: 'Адрес http на этом устройстве работает только через локальный помощник или приложение.', ms_ai_fix: 'Предлагаемое исправление: %s', ms_apply: 'Применить',
      ms_local: 'Большой файл - хранится только на этом устройстве.', ms_tok_local: 'Ключ хранится только здесь - задайте пароль синхронизации, чтобы перенести.', ms_full: 'Список полон (%s) - удалите источник, чтобы добавить.',
      ms_builtin: 'Встроенные источники', ms_added: 'Источник добавлен', ms_none: 'Вы ещё не добавили источники.', ms_unknown_note: 'Элементы, которые не удалось проверить (блокировка браузера), не считаются рабочими.'},
  });

  // 9.0.1: the numbers on every bar, per-type 'valid out of', the playable headline, sections, masked addresses
  TN.i18n.add({
    he: {ms_sec_addr: 'כתובת', ms_sec_type: 'סוג ותוכן', ms_sec_sum: 'סיכום', ms_sec_det: 'פרטים', ms_playable: 'ניתנים לניגון אחרי סינון: %s קבצים',
      ms_sum_line: 'נמצאו %s · תקינים %s · שבורים %s · ממתינים %s', ms_n_valid: '%s/%s (%s%)', ms_n_qty: '~%s קבצים', ms_n_q: '%s/%s ב-720p ומעלה (%s%)',
      ms_n_speed: '%s Mbit/s', ms_n_fresh: 'לפני %s ימים', ms_n_unique: '%s/%s חדשים (%s%)', ms_n_none: 'אין נתון (%s%)', ms_kv: '%s תקינים מתוך %s',
      ms_gathering: 'אוסף קישורים: כותר %s מתוך %s · %s זרמים', ms_live: 'בודק %s מתוך %s · תקינים %s · שבורים %s · ממתינים %s',
      ms_stream_only: 'תוסף זרמים בלבד – נדגמו %s כותרים פופולריים (%s החזירו זרמים)', ms_show: 'הצגה', ms_hide: 'הסתרה', ms_secret_note: 'הכתובת מכילה מפתח – הוא מוסתר.',
      ms_why_torrent: 'טורנט (לא נבדק)', ms_why_debrid: 'דבריד – ממתין לאימות', ms_why_debrid_uncached: 'דבריד – לא במטמון', ms_why_debrid_cached: 'דבריד – במטמון',
      ms_why_debrid_verified: 'דבריד – אומת', ms_why_sample: 'קטע דוגמה', ms_why_timeout: 'זמן תגובה', ms_why_cors: 'נחסם בדפדפן', ms_why_no_answer: 'אין תשובה', ms_why_dns: 'שרת לא קיים', ms_why_placeholder: 'קובץ ממלא מקום',
      ms_reasons: 'סיבות'},
    en: {ms_sec_addr: 'Address', ms_sec_type: 'Type and content', ms_sec_sum: 'Summary', ms_sec_det: 'Details', ms_playable: 'Playable after filtering: %s files',
      ms_sum_line: 'Found %s · valid %s · broken %s · pending %s', ms_n_valid: '%s/%s (%s%)', ms_n_qty: '~%s files', ms_n_q: '%s/%s at 720p+ (%s%)',
      ms_n_speed: '%s Mbit/s', ms_n_fresh: '%s days old', ms_n_unique: '%s/%s new (%s%)', ms_n_none: 'no data (%s%)', ms_kv: '%s valid of %s',
      ms_gathering: 'Collecting links: title %s of %s · %s streams', ms_live: 'Checking %s of %s · valid %s · broken %s · pending %s',
      ms_stream_only: 'Stream-only add-on - sampled %s popular titles (%s returned streams)', ms_show: 'Show', ms_hide: 'Hide', ms_secret_note: 'The address holds a key - it is hidden.',
      ms_why_torrent: 'torrent (not probed)', ms_why_debrid: 'debrid - awaiting verification', ms_why_debrid_uncached: 'debrid - not cached', ms_why_debrid_cached: 'debrid - cached',
      ms_why_debrid_verified: 'debrid - verified', ms_why_sample: 'sample clip', ms_why_timeout: 'timeout', ms_why_cors: 'blocked by browser', ms_why_no_answer: 'no answer', ms_why_dns: 'no such server', ms_why_placeholder: 'placeholder file',
      ms_reasons: 'Reasons'},
    ru: {ms_sec_addr: 'Адрес', ms_sec_type: 'Тип и содержимое', ms_sec_sum: 'Итог', ms_sec_det: 'Подробно', ms_playable: 'Воспроизводимо после фильтра: %s файлов',
      ms_sum_line: 'Найдено %s · рабочих %s · битых %s · ожидают %s', ms_n_valid: '%s/%s (%s%)', ms_n_qty: '~%s файлов', ms_n_q: '%s/%s в 720p+ (%s%)',
      ms_n_speed: '%s Мбит/с', ms_n_fresh: '%s дн. назад', ms_n_unique: '%s/%s новых (%s%)', ms_n_none: 'нет данных (%s%)', ms_kv: '%s рабочих из %s',
      ms_gathering: 'Сбор ссылок: тайтл %s из %s · %s потоков', ms_live: 'Проверка %s из %s · рабочих %s · битых %s · ожидают %s',
      ms_stream_only: 'Аддон только с потоками - проверено %s популярных тайтлов (%s дали потоки)', ms_show: 'Показать', ms_hide: 'Скрыть', ms_secret_note: 'В адресе есть ключ - он скрыт.',
      ms_why_torrent: 'торрент (не проверялся)', ms_why_debrid: 'дебрид - ждёт проверки', ms_why_debrid_uncached: 'дебрид - не в кэше', ms_why_debrid_cached: 'дебрид - в кэше',
      ms_why_debrid_verified: 'дебрид - проверен', ms_why_sample: 'сэмпл', ms_why_timeout: 'тайм-аут', ms_why_cors: 'заблокировано браузером', ms_why_no_answer: 'нет ответа', ms_why_dns: 'нет такого сервера', ms_why_placeholder: 'файл-заглушка',
      ms_reasons: 'Причины'},
  });
  const t = (k, ...a) => TN.t(k, ...a);
  const esc = TN.esc;
  const STREMIO_CAP = 40;

  // ---- storage (validated on read)
  const getList = () => sanitize(TN.get(STORE, []));
  // 9.0.1: any list change (save, edit, on/off, delete, order) drops the cached search answers at once
  const putList = (l) => { try { CACHE.clear(); } catch (e) { /* before init */ } return TN.put(STORE, l.map((x) => { const y = Object.assign({}, x); delete y.migrated; delete y.needsMove; if (y.check) { y.check = Object.assign({}, y.check); delete y.check._index; } return y; })); };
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
    facadeWrite(s, false); putToken(id, null); idxDrop(id);
    return s;
  }

  // ---- network for checks: direct fetch, then the local helper (iptv.fetchText) when CORS blocks
  async function fetchText(url, o) {
    o = o || {};
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    const tm = ac ? setTimeout(() => ac.abort(), LIM.pageMs) : null;
    const onAb = () => { if (ac) ac.abort(); };
    if (o.signal && ac) o.signal.addEventListener('abort', onAb, {once: true});
    try {
      const r = await fetch(url, {headers: o.headers || {}, signal: ac ? ac.signal : o.signal, cache: 'no-store'});
      if (!r.ok) { const he = new Error('http ' + r.status); he.status = r.status; throw he; }
      return await M3.readText(r, 0, {});                         // past the limit: the part that was read
    } catch (e) {
      if (e.code) return '';                                      // the broadcast itself / far too large: nothing to read
      if (o.headers && Object.keys(o.headers).length) throw e;   // never send a token through another path
      if ((o.signal && o.signal.aborted) || (ac && ac.signal.aborted) || e.status) throw e;   // only a CORS / network failure tries the helper
      const I = await TN.provider('iptv').catch(() => null);
      if (I && I.fetchText) return I.fetchText(url);
      throw e;
    } finally { if (tm) clearTimeout(tm); if (o.signal) o.signal.removeEventListener('abort', onAb); }
  }
  async function makeCtx(src, signal, onStep) {
    const S = await TN.provider('sources').catch(() => null);
    const probe0 = makeProbe(root.fetch ? root.fetch.bind(root) : null, {placeholderWhy: S && S.placeholderWhy});
    const tok = getTokens()[src.id] || src._token || null;
    const list = getList();
    const keys = new Set(list.filter((x) => x.id !== src.id).map((x) => normUrl(x.url)));
    // 9.0.1: debrid rows through the existing RD verifier (noAdd: never starts a download) when the owner has RD
    const rdVerify = root.TNRdv ? async (rows, sig) => {
      const rr = rows.map((x) => ({url: x.url, label: x.name, rd: true}));
      await root.TNRdv.verify(rr, {signal: sig, limit: 12});
      const m = new Map(); rr.forEach((x) => m.set(x.url, root.TNRdv.state(x))); return m;
    } : null;
    return {fetchText, probe: probe0, signal, onStep, token: tok, existingKeys: keys, rdVerify};
  }
  const runCheck = async (src, signal, onStep, prio) => {
    const ctx = await makeCtx(src, signal, onStep);
    // the harmony scheduler (TN.net) when present, else run directly. 7.0.3 integration: TN.net knows
    // 'play' | 'first' | 'user' | 'bg' - a button press is 'user', the idle re-check is 'bg' (waits while playing)
    const job = () => deepCheck(src, ctx);
    return TN.net && TN.net.run ? TN.net.run(job, {prio: prio || 'user', signal: signal || undefined}) : job();
  };

  // ---- UI bits
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  const btn = (text, fn, ghost) => TN.button('btn' + (ghost ? ' ghost' : ''), text, fn);
  const kindLabel = (k) => t('ms_k_' + k);
  const contentLabel = (c) => (c === 'mixed' ? t('ms_c_mixed') : kindLabel(c));
  function countsLine(c) {
    return KINDS.filter((k) => c[k].total > 0).map((k) => kindLabel(k) + ': ' + t('ms_valid_of', TN.fmtNum ? TN.fmtNum(c[k].valid) : c[k].valid, TN.fmtNum ? TN.fmtNum(c[k].total) : c[k].total)).join(' · ');
  }
  function scoreBadge(check) {
    const b = el('span', 'badge ms-' + band(check.score), t(check.conf === 'low' ? 'ms_score_est' : 'ms_score', check.score));
    b.style.cssText = 'position:static;display:inline-block;padding:2px 8px;border-radius:10px;font-weight:600;background:' + ({good: '#1b7f3b', mid: '#a66b00', low: '#a12a2a'})[band(check.score)] + ';color:#fff';
    return b;
  }
  const fmt = (x) => (TN.fmtNum ? TN.fmtNum(x) : String(x));
  const pctOf = (n, of) => (of ? Math.round(100 * n / of) : 0);
  function barText(check, k) {
    const b = barNums(check, k), d = b.d;
    if (!d) return t('ms_n_none', b.pct);
    if (k === 'validShare') return t('ms_n_valid', fmt(d.n), fmt(d.of), pctOf(d.n, d.of));
    if (k === 'quantity') return t('ms_n_qty', fmt(d.n));
    if (k === 'quality') return t('ms_n_q', fmt(d.n), fmt(d.of), pctOf(d.n, d.of));
    if (k === 'speed') return t('ms_n_speed', d.mbit);
    if (k === 'fresh') return t('ms_n_fresh', fmt(d.days));
    if (k === 'unique') return t('ms_n_unique', fmt(d.n), fmt(d.of), pctOf(d.n, d.of));
    return b.pct + '%';
  }
  function breakdown(check) {
    const box = el('div', 'ms-bars');
    (check.why || []).forEach((p) => {
      const r = el('div'); r.style.cssText = 'display:grid;grid-template-columns:minmax(80px,auto) minmax(60px,1fr) auto;gap:8px;align-items:center;margin:4px 0';
      const lab = el('small', '', t('ms_p_' + p.k));
      const bar = el('div'); bar.style.cssText = 'height:8px;border-radius:4px;background:rgba(127,127,127,.25);overflow:hidden';
      bar.setAttribute('role', 'meter'); bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', '100'); bar.setAttribute('aria-valuenow', String(Math.round(p.v * 100)));
      const fill = el('div'); fill.style.cssText = 'height:100%;width:' + Math.round(p.v * 100) + '%;background:var(--accent,#4a8)';
      const num = el('small', '', barText(check, p.k)); num.dir = 'auto'; num.style.cssText = 'font-variant-numeric:tabular-nums;white-space:nowrap';
      bar.append(fill); r.append(lab, bar, num); box.append(r);
    });
    return box;
  }
  function section(title) { const s0 = el('section', 'ms-sec'); s0.style.cssText = 'margin:10px 0;padding:10px 12px;border:1px solid var(--line,rgba(127,127,127,.25));border-radius:10px'; s0.append(el('h3', '', title)); s0.firstChild.style.cssText = 'margin:0 0 6px;font-size:1em'; return s0; }
  function kindTable(check) {
    const c = countsOf({check});
    const tb = el('div'); tb.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:6px';
    KINDS.forEach((k) => {
      const bk = (check.byKind || {})[k] || {};
      if (!c[k].total && !bk.sampled) return;
      const cell = el('div'); cell.style.cssText = 'padding:6px 8px;border-radius:8px;background:rgba(127,127,127,.12)';
      cell.append(el('small', '', kindLabel(k)), el('br'), el('b', '', t('ms_kv', fmt(c[k].valid), fmt(c[k].total))));
      tb.append(cell);
    });
    return tb;
  }
  function resultView(into, check, ai) {
    into.replaceChildren();
    if (check.err) { into.append(el('p', 'hint', t('ms_e_' + check.err) || check.err)); return; }
    const sum = section(t('ms_sec_sum'));
    const head = el('div'); head.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap';
    const pl = el('b', '', t('ms_playable', fmt(check.playable != null ? check.playable : playableOf(check)))); pl.style.fontSize = '1.1em';
    head.append(scoreBadge(check), pl);
    sum.append(head, el('p', '', t('ms_sum_line', fmt(check.n), fmt(check.valid), fmt(check.broken), fmt(check.unknown))));
    if (check.meta && check.meta.streamOnly) sum.append(el('small', 'hint', t('ms_stream_only', check.meta.sampleTitles, check.meta.titlesAnswered)));
    const kt = kindTable(check); if (kt.childNodes.length) sum.append(kt);
    into.append(sum);
    const det = section(t('ms_sec_det'));
    det.append(breakdown(check));
    const rs = check.reasons || {};
    const rk = Object.keys(rs);
    if (rk.length) det.append(el('small', 'hint', t('ms_reasons') + ': ' + rk.map((k) => (t('ms_why_' + k) && t('ms_why_' + k) !== 'ms_why_' + k ? t('ms_why_' + k) : k) + ' ' + fmt(rs[k])).join(' · ')));
    if (check.unknown) det.append(el('small', 'hint', ' ' + t('ms_unknown_note')));
    if (check.partial) det.append(el('p', 'hint', t('ms_partial')));
    if (check.score < 30 || !check.valid) det.append(el('p', 'warn', t('ms_low_warn')));
    if (ai && ai.explain) { const p = el('p', '', ai.explain); p.dir = 'auto'; det.append(p); }
    into.append(det);
  }
  // a masked address with a show / hide toggle (the real one only on tap; never logged)
  function maskedAddr(url) {
    const w = el('div'); w.style.cssText = 'display:flex;gap:6px;align-items:center;min-width:0';
    const sp = el('small', 'hint', maskSecrets(url)); sp.dir = 'ltr'; sp.style.cssText = 'overflow-wrap:anywhere;min-width:0';
    w.append(sp);
    if (hasSecrets(url)) {
      let shown = false;
      const b = btn(t('ms_show'), () => { shown = !shown; sp.textContent = shown ? url : maskSecrets(url); b.textContent = t(shown ? 'ms_hide' : 'ms_show'); b.setAttribute('aria-pressed', String(shown)); }, true);
      b.setAttribute('aria-pressed', 'false'); w.append(b);
    }
    return w;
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
      const live = el('p', 'hint', t('ms_checking', 0, '…')); live.style.fontVariantNumeric = 'tabular-nums';
      res.replaceChildren(live);
      check = await runCheck(src, ctl.signal, (s) => {
        live.textContent = s.phase === 'gather' ? t('ms_gathering', s.done, s.of, fmt(s.found)) : t('ms_live', fmt(s.done + Math.max(0, (s.n || 0) - s.of)), fmt(s.n || s.of), fmt(s.valid), fmt(s.broken), fmt(s.unknown));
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
      saveEntry(e, edit, {index: check && check._index, token: tokenOf(d)});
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
    const list = ensureMigrated();
    into.append(el('p', 'hint', t('ms_intro')));
    into.append(btn(t('ms_add'), () => openAdd(null)));
    if (!list.length) into.append(el('p', 'hint', t('ms_none')));
    list.forEach((s, i) => {
      const r = el('div', 'hrow'); r.style.cssText = 'display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:8px 0;border-top:1px solid var(--line,rgba(127,127,127,.25))';
      const tx = el('div'); tx.style.cssText = 'flex:1;min-width:180px';
      const b = el('b', '', s.name); b.dir = 'auto'; tx.append(b, el('small', 'hint', ' · ' + s.type + ' · ' + contentLabel(s.content)));
      if (s.url && !/^file:/i.test(s.url)) tx.append(maskedAddr(s.url));
      if (s.check) {
        tx.append(el('br'), scoreBadge(s.check), el('span', '', ' ' + t('ms_playable', fmt(s.check.playable != null ? s.check.playable : playableOf(s.check))) + ' · ' + t('ms_valid_of', s.check.valid, s.check.n)));
        const cl = countsLine(countsOf(s)); if (cl) { const c = el('small', '', cl); c.style.display = 'block'; tx.append(c); }
        const lc = el('small', 'hint', t('ms_last', TN.fmtDate ? TN.fmtDate(s.check.at) : new Date(s.check.at).toLocaleDateString())); lc.style.display = 'block'; tx.append(lc);
      } else tx.append(el('small', 'hint', ' · ' + t('ms_not_checked')));
      r.append(tx);
      const sw = btn(t(s.on ? 'ms_on' : 'ms_off'), () => { setOn(s.id, !s.on); TN.route(true); }, !s.on);
      sw.setAttribute('aria-pressed', String(s.on));
      r.append(sw,
        btn(t('ms_edit'), () => openAdd(s), true),
        btn(t('ms_recheck'), async (ev) => {
          const b2 = ev && ev.currentTarget; if (b2) b2.disabled = true;
          const c = await runCheck(s, null, null);
          if (c._index) idxPut(s.id, c._index);
          putList(getList().map((x) => (x.id === s.id ? Object.assign({}, x, {check: c}) : x)));
          TN.route(true);
        }, true),
        i > 0 ? btn('▲', () => { putList(move(getList(), s.id, -1)); TN.route(true); }, true) : null,
        i < list.length - 1 ? btn('▼', () => { putList(move(getList(), s.id, 1)); TN.route(true); }, true) : null,
        btn(t('ms_del'), async () => {
          if (!(await TN.confirm({title: t('ms_del'), text: t('ms_del_q', s.name), danger: true}))) return;
          deleteEntry(s.id);
          TN.route(true);
        }, true));
      [...r.childNodes].forEach((x) => { if (x.nodeType === 3) x.remove(); });   // append(null) adds a "null" text node (first / last row)
      [...r.querySelectorAll('button')].forEach((x) => { if (x.textContent === '▲') x.setAttribute('aria-label', t('ms_up')); if (x.textContent === '▼') x.setAttribute('aria-label', t('ms_down')); });
      into.append(r);
    });
    // footer: totals per type + grand total (only enabled, checked sources)
    const tot = totals(list);
    const f = el('div', 'panel'); f.style.cssText = 'margin-top:12px;padding:10px 14px';
    f.append(el('h3', '', t('ms_totals')));
    KINDS.forEach((k) => f.append(el('div', '', kindLabel(k) + ': ' + t('ms_valid_of', tot.per[k].valid, tot.per[k].total))));
    const g = el('b', '', t('ms_grand') + ': ' + t('ms_valid_of', tot.all.valid, tot.all.total)); g.style.display = 'block';
    f.append(g);
    if (tot.unchecked) f.append(el('small', 'hint', t('ms_not_checked') + ': ' + tot.unchecked));
    into.append(f);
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
          r.append(el('span', '', l), b); p.append(r);
        });
      into.append(p);
    }
  }
  async function settingsPanel(group) { const box = el('div'); group.append(box); await renderList(box); }
  TN.registerPage('mysources', async () => { TN.page('mysources', t('ms_title')); await renderList(TN.view()); });

  // ---- background re-check: idle, visible, never while playing, one source per 10 min, older than 7 days
  let lastBg = 0;
  function bgTick() {
    try {
      if (document.hidden || Date.now() - lastBg < 600000) return;
      if (document.querySelector('.player video:not([paused]), .pl-host')) return;
      const due = getList().filter((s) => s.on && s.type !== 'tg' && (!s.check || Date.now() - s.check.at > 7 * 864e5))[0];
      if (!due) return;
      lastBg = Date.now();
      runCheck(due, null, null, 'bg').then((c) => { if (c._index) idxPut(due.id, c._index); putList(getList().map((x) => (x.id === due.id ? Object.assign({}, x, {check: c}) : x))); }).catch(() => {});
    } catch (e) { /* background only */ }
  }
  // 7.0.3 integration: the shared timer (TN.every pauses while playing / hidden); the old interval only without it
  const idleTick = () => (root.requestIdleCallback ? root.requestIdleCallback(bgTick) : bgTick());
  if (TN && typeof TN.every === 'function') { try { TN.every(idleTick, 60000, {bg: true}); } catch (e) { /* no clock */ } } else if (root.requestIdleCallback) setInterval(idleTick, 60000);

  // ---- the search provider: enabled 'self' sources by content (+ Stremio catalogs that declare search)
  const CACHE = new Map();
  async function search(q, o) {
    o = o || {};
    const key = q + '|' + (o.content || '') + (o.noStremio ? '|ns' : '');
    const hit = CACHE.get(key);
    if (hit && Date.now() - hit.at < 300000) return hit.rows;
    const allRows = [];
    const list = getList().filter((s) => s.on && contentMatches(s.content, o.content));
    await Promise.all(list.map(async (s) => {
      const rows = [];   // 9.4.8: this source's rows, tagged with its id (one chip per source in the search)
      try {
        if (s.type === 'stremio') {
          // 7.1: no saved check is not a reason to skip; the search catalogs' metas become playable rows via /stream
          if (o.noStremio) return;   // the links page asks the same add-on itself (sources_addons facade)
          const base = addonBase(s.url);
          const j = JSON.parse(await fetchText(base + '/manifest.json', {signal: o.signal}));
          const hasStream = (j.resources || []).some((r) => (typeof r === 'string' ? r : r && r.name) === 'stream');
          const name = s.name && s.name !== hostOf(s.url) ? s.name : str(j.name) || s.name;
          const metas = [];
          for (const cat of (j.catalogs || []).filter((x) => (x.extra || []).some((e) => e && e.name === 'search') || (x.extraSupported || []).indexOf('search') >= 0).slice(0, 2)) {
            const r = JSON.parse(await fetchText(base + '/catalog/' + cat.type + '/' + cat.id + '/search=' + encodeURIComponent(q) + '.json', {signal: o.signal}));
            (r.metas || []).slice(0, 10).forEach((m) => { if (m && m.id && metas.length < 10) metas.push(Object.assign({type: cat.type}, m)); });
          }
          if (!hasStream) return;
          await Promise.all(metas.slice(0, 4).map(async (m) => {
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
          rowsOf(idx, q, o.content, s.name).forEach((x) => rows.push(x));
        }
      } catch (e) { /* one source failing never breaks the search */ }
      rows.forEach((x) => { x.sid = s.id; allRows.push(x); });
    }));
    const rows = allRows;
    // the hub draws only items with title + open(): rows with a direct url open in the channel player / radio bar
    rows.forEach((x) => {
      if (!x.url || x.open) return;
      x.sub = x.sub || x.source || '';
      x.kind = x.kind || '';
      x.open = () => openRow(x);
    });
    const out = splitDead(rows);
    CACHE.set(key, {at: Date.now(), rows: out});
    return out;
  }
  // 7.1: a row plays like every other row: radio in the bar, live in the channel player, films / episodes through
  // the sources player (direct link, fail-over, resume); the channel player only when that module is missing
  async function openRow(x) {
    if (x.msrc) x = Object.assign({}, x, {url: playUrl(x)});   // 9.4.8: the key joins the link only now, never stored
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
          if (c._index) idxPut(s.id, c._index);
          putList(getList().map((x) => (x.id === s.id ? Object.assign({}, x, {check: c}) : x)));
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
    const hit = HOME_CACHE.get(s.id);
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
      const j = JSON.parse(await fetchText(addonBase(s.url) + '/manifest.json', {signal: o.signal}));
      const cat = (j.catalogs || []).find((c) => c && c.id && !((c.extra || []).some((e) => e && e.isRequired)));
      if (!cat) return [];
      const r = JSON.parse(await fetchText(addonBase(s.url) + '/catalog/' + cat.type + '/' + cat.id + '.json', {signal: o.signal}));
      items = (r.metas || []).slice(0, 20).filter((m) => m && m.id).map((m) => ({title: str(m.name), img: m.poster || '', source: s.name, sid: s.id, kind: cat.type === 'series' ? 'series' : 'movie',
        open: async () => { const st = JSON.parse(await fetchText(addonBase(s.url) + '/stream/' + encodeURIComponent(cat.type) + '/' + encodeURIComponent(m.id) + '.json'));
          const rr = stremioRows(Object.assign({type: cat.type}, m), st.streams, s.name, 1); if (rr[0]) return openRow(rr[0]); }}));
    } else if (s.type === 'm3u') {
      items = (s.rows || parseM3u(await fetchText(fullUrl(s, tok), {signal: o.signal}), s.url)).filter((x) => x.url).slice(0, 20).map((x) => ({title: x.name, url: x.url, kind: x.kind === 'radio' ? 'radio' : 'live', source: s.name, sid: s.id}));
    } else if (surfacesOf(s.type).indexOf('index') >= 0) {
      const idx = (await idxGet(s.id)) || (s.rows || []).map((x) => ({n: x.name, u: x.url, k: x.kind}));
      items = (idx || []).filter((x) => x && x.u && !x.b).slice(0, 20).map((x) => ({title: x.n, url: x.u, kind: x.k, source: s.name, sid: s.id}));
    }
    items.forEach((x) => { if (!x.open) x.open = () => openRow(x); });
    HOME_CACHE.set(s.id, {at: Date.now(), items});
    return items;
  }
  const homeSources = () => getList().filter((s) => s && s.on !== false && (['jellyfin', 'emby', 'plex', 'stremio', 'm3u'].indexOf(s.type) >= 0 || surfacesOf(s.type).indexOf('index') >= 0));
  TN.registerProvider('mysrc', Object.assign({label: t('ms_title'), kinds: ['search', 'service'], content: ['movie', 'series', 'live', 'radio', 'mixed'], search, openRow, playUrl, homeItems, homeSources, settingsPanel, openAdd, list: getList, saveEntry, setOn, deleteEntry, brokenUrls, recheckStale, tokens: () => Object.keys(getTokens())}, pure));
  TN.registerProvider('mysources', {kinds: ['service'], settingsPanel, openAdd});
})(typeof self !== 'undefined' ? self : globalThis);
