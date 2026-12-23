'use strict';
// Playlists and guides as the world really serves them: the one reader of iptv.js, epg.js and mysources.js.
// Kodi twin: src/plugin.video.nova/resources/lib/m3ulib.py - the same cases (src/qa/web/mysources/m3u_cases.json) run on
// both sides. Nothing here touches TN or the page. self.TNM3u in the browser, module.exports in Node.
(function (root) {
  const LIMIT = 64 * 1024 * 1024;
  const SCHEME = /^[a-z][a-z0-9+.-]*:\/\/\S/i;
  const STREAM = /^(rtmp[a-z]*|rtsp[a-z]*|rtp|udp|mms[a-z]*|srt):\/\/\S+$/i;          // an address that IS one channel (Kodi)
  const LEGACY = ['windows-1251', 'windows-1252', 'windows-1255', 'cp1251', 'cp1252', 'cp1255', 'koi8-r', 'koi8-u', 'iso-8859-5', 'iso-8859-8', 'iso-8859-8-i'];
  const err = (code) => Object.assign(new Error(code), {code});

  // ---- bytes -> text
  function join(parts, size) {
    const buf = new Uint8Array(size);
    let at = 0;
    for (const p of parts) { buf.set(p, at); at += p.length; }
    return buf;
  }
  // part (optional): an answer past the limit, or half a gzip file, gives what could be read and part.cut = true
  async function unpack(buf, part, max) {
    if (!(buf[0] === 0x1f && buf[1] === 0x8b)) return buf;
    if (typeof DecompressionStream !== 'function') return gunzipLib(buf, part, max);
    const out = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    if (!part) return new Uint8Array(await new Response(out).arrayBuffer());
    const rd = out.getReader(), parts = [];
    let size = 0;
    for (;;) {
      let x;
      try { x = await rd.read(); } catch (e) { if (!part.cut || !size) throw e; break; }
      if (x.done) break;
      parts.push(x.value); size += x.value.length;
      if (size > max) { part.cut = true; rd.cancel().catch(() => {}); break; }
    }
    return join(parts, size);
  }
  // 23/12: DecompressionStream is Safari / iOS 16.4 and Chrome 80: on iOS 15 - 16.3 (iPhone 6s / 7 / SE and iPad Air 2
  // stay on 15.8), Safari 15 on a Mac, the Mac app on macOS 12 and the Android 7 - 9 WebViews every .gz playlist and
  // guide (epg.xml.gz) failed with 'gzip'. fflate (web/vendor, loaded through the page's TN.loadScript) does it there.
  const FFLATE = ['vendor/fflate-0.8.2.umd.js', 'sha384-DT0Ls0mO7JmjTnT+oBuMhEJzYJO1zUqzuuMXNdnOmOQRIpN2BgSjvBV/j50NngIT'];
  async function gunzipLib(buf, part, max) {
    const T = root.TN;
    if (!root.fflate && T && typeof T.loadScript === 'function') { try { await T.loadScript(FFLATE[0], FFLATE[1]); } catch (e) { /* below */ } }
    const F = root.fflate;
    if (!F) throw err('gzip');
    if (!part) return F.gunzipSync(buf);
    // half a file (part.cut) or a limit: what could be inflated, as the stream path keeps it
    const parts = [];
    let size = 0;
    const g = new F.Gunzip((d) => { if (size <= max) { parts.push(d); size += d.length; } });
    try { g.push(buf, !part.cut); } catch (e) { if (!part.cut || !size) throw e; }
    if (size > max) part.cut = true;
    return join(parts, size);
  }
  // the complete lines of an answer that was cut in the middle
  function wholeLines(buf) {
    const at = Math.max(buf.lastIndexOf(10), buf.lastIndexOf(13)) + 1;
    const le = buf.subarray(0, 400).includes(0) && ((buf[0] === 0xff && buf[1] === 0xfe) || buf[1] === 0);      // UTF-16 LE: the zero byte belongs to the line end
    return buf.subarray(0, at + (le ? 1 : 0));
  }
  function guess(buf) {                                 // single accented letters in Latin words, Cyrillic, Hebrew
    let total = 0, single = 0, cyr = 0, run = 0;
    const n = Math.min(buf.length, 400000);
    for (let i = 0; i <= n; i++) {
      const b = i < n ? buf[i] : 0;
      if (b >= 0xc0) { run++; total++; if (b < 0xe0 || b > 0xfa) cyr++; } else { if (run === 1) single++; run = 0; }
    }
    return !total || single * 2 > total ? 'windows-1252' : cyr * 20 > total ? 'windows-1251' : 'windows-1255';
  }
  function decode(buf, charset) {
    if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) buf = buf.subarray(3);
    if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
    if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
    const head = buf.subarray(0, 400);
    if (head.reduce((a, b) => a + (b === 0 ? 1 : 0), 0) * 4 > head.length) return new TextDecoder(buf[1] === 0 ? 'utf-16le' : 'utf-16be').decode(buf);
    try { return new TextDecoder('utf-8', {fatal: true}).decode(buf); } catch (e) { /* another encoding, or a few broken bytes */ }
    const part = new TextDecoder('utf-8').decode(buf.subarray(0, 400000));
    const broken = (part.match(/�/g) || []).length;
    // eslint-disable-next-line no-control-regex
    if (!broken || broken * 10 < (part.match(/[^\x00-\x7f�]/g) || []).length) return new TextDecoder('utf-8').decode(buf);
    const m = /^\s*<\?xml[^>]*encoding=["']([\w-]+)["']/i.exec(part.slice(0, 200));
    for (const enc of [m ? m[1] : '', String(charset || '')]) if (LEGACY.includes(enc.toLowerCase())) return new TextDecoder(enc.toLowerCase()).decode(buf);
    return new TextDecoder(guess(buf)).decode(buf);
  }
  // the first bytes of an endless stream / a video or audio file (never a list)
  function isMedia(buf, contentType) {
    const a = String.fromCharCode(...buf.subarray(0, 16)), ct = String(contentType || '').toLowerCase();
    if (/#EXT/i.test(a)) return false;
    if (/^(video|audio)\//.test(ct) && !ct.includes('mpegurl')) return true;
    return (buf[0] === 0x47 && buf[188] === 0x47) || a.slice(4, 8) === 'ftyp' || /^(\x1aE\xdf\xa3|OggS|ID3|FLV)/.test(a);
  }
  // a Response or a File -> text, unpacked and decoded. Throws code 'media' (it is the broadcast itself) / 'big'.
  // With a `part` object a list past the limit is not an error: its first `max` bytes are read and part.cut is true
  async function readText(r, max, part) {
    max = max || LIMIT;
    const h = r.headers && r.headers.get ? (k) => r.headers.get(k) || '' : () => '';
    const ct = h('content-type'), cs = (/charset=["']?([\w-]+)/i.exec(ct) || [])[1];
    if (Number(h('content-length') || r.size || 0) > max) {
      if (!part) throw err('big');
      if (!r.headers && typeof r.slice === 'function') { r = r.slice(0, max); part.cut = true; }
    }
    let buf;
    if (r.headers && r.body && typeof r.body.getReader === 'function') {
      const rd = r.body.getReader(), parts = [];
      let size = 0;
      for (;;) {
        const x = await rd.read();
        if (x.done) break;
        parts.push(x.value); size += x.value.length;
        const bad = parts.length === 1 && isMedia(x.value, ct) ? 'media' : size > max ? 'big' : '';
        if (bad === 'big' && part) { part.cut = true; rd.cancel().catch(() => {}); break; }
        if (bad) { rd.cancel().catch(() => {}); throw err(bad); }
      }
      buf = join(parts, size);
    } else if (typeof r.arrayBuffer === 'function') buf = new Uint8Array(await r.arrayBuffer());
    else return r.text();
    buf = await unpack(buf, part, 4 * max);
    if (isMedia(buf, '')) throw err('media');
    if (part && part.cut) buf = wholeLines(buf);
    return decode(buf, cs);
  }

  // ---- text -> channels
  const clean = (t) => String(t == null ? '' : t).replace(/^﻿+/, '');
  const lines = (t) => clean(t).split(/\r\n|\n|\r/);
  const isHls = (t) => /^\s*#EXT-X-(TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE)/im.test(clean(t).slice(0, 65536));
  const looksList = (t) => { const h = clean(t).slice(0, 65536).trimStart(); return h[0] === '#' && /^\s*(#EXTM3U|#EXTINF)/im.test(h) && !isHls(h); };
  const ATTR = /\s*([A-Za-z][\w.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'(?=[\s,]|$)|([^\s,]*))/y;
  const JUNK = /\s*[^\s,]+/y;
  // '#EXTINF:-1,tvg-id="x",Name' - a comma after the duration with the attributes still to come
  const LATE = /\s*(?:tvg-|group-|channel-|catchup|radio|http-)[\w-]*\s*=\s*["']/iy;
  const at = (rx, s, i) => { rx.lastIndex = i; return rx.exec(s); };
  const val = (m) => (m[2] != null ? m[2] : m[3] != null ? m[3] : m[4] || '').trim();
  function extinf(line) {
    const d = /^#EXTINF\s*:?\s*(-?\d+)?(?:\.\d+)?/i.exec(line), attrs = {};
    let i = d[0].length, name = '';
    while (i < line.length) {
      if (line[i] === ',') {
        if (at(LATE, line, i + 1)) { i++; continue; }
        name = line.slice(i + 1).trim();
        break;
      }
      let m = at(ATTR, line, i);
      if (m) attrs[m[1].toLowerCase()] = val(m); else m = at(JUNK, line, i);
      i = m ? i + m[0].length : i + 1;
    }
    return {dur: d[1] ? +d[1] : -1, attrs, name: name || attrs['tvg-name'] || ''};
  }
  function resolve(url, base) {
    if (SCHEME.test(url) || !/^https?:\/\//i.test(base || '')) return url;
    try { return new URL(url, base).href; } catch (e) { return url; }
  }
  // -> {head, items: [{name, attrs, opts, url, headers, dur, group}]}; url without Kodi's '|Header=value' part
  function parse(text, base) {
    const head = {}, items = [];
    if (clean(text).trimStart()[0] === '<') return {head, items};
    let cur = null, opts = [], grp = '';
    for (const raw of lines(text)) {
      const line = raw.trim();
      if (!line) continue;
      if (line[0] !== '#') {
        if (!cur && !SCHEME.test(line)) continue;
        const c = cur || {attrs: {}, name: '', dur: -1}, cut = line.indexOf('|');
        c.opts = opts;
        c.url = resolve(cut > 0 ? line.slice(0, cut) : line, base);
        if (cut > 0) c.headers = line.slice(cut + 1);
        if (grp && !c.attrs['group-title']) c.attrs['group-title'] = grp;
        c.group = c.attrs['group-title'] || '';
        c.name = c.name || line.replace(/[?#|].*$/, '').replace(/\/+$/, '').split('/').pop() || line;
        items.push(c);
        cur = null; opts = []; grp = '';
      } else if (/^#EXTINF/i.test(line)) {
        if (cur) { opts = []; grp = ''; }
        cur = extinf(line);
      } else if (/^#(EXTVLCOPT|KODIPROP)\s*:/i.test(line)) opts.push(line);
      else if (/^#EXTGRP:/i.test(line)) grp = line.slice(8).trim();
      else if (/^#EXTM3U/i.test(line)) line.slice(7).replace(/([A-Za-z][\w.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+))/g, (...m) => { head[m[1].toLowerCase()] = val(m); return ''; });
    }
    const shared = Object.keys(head).filter((k) => (k.startsWith('catchup') || k === 'tvg-shift') && head[k]);
    if (shared.length) for (const c of items) for (const k of shared) if (!(k in c.attrs)) c.attrs[k] = head[k];
    return {head, items};
  }
  // the guide addresses a playlist's first line gives (url-tvg / x-tvg-url / tvg-url, comma separated)
  function guides(head, base) {
    const out = [];
    for (const k of ['url-tvg', 'x-tvg-url', 'tvg-url']) {
      for (const x of String((head || {})[k] || '').split(/[,\s]+/)) {
        const u = x ? resolve(x, base) : '';
        if (/^https?:\/\/\S/i.test(u) && !out.includes(u)) out.push(u);
      }
    }
    return out.slice(0, 6);
  }
  const isVod = (c) => /^(movies?|series|vod)$/i.test((c.attrs || {})['tvg-type'] || '') || /:\/\/[^/]+\/(movie|series)\//i.test(c.url || '');
  const ROW_ATTRS = ['tvg-id', 'tvg-name', 'tvg-shift', 'tvg-type', 'tvg-chno', 'radio', 'catchup', 'catchup-days', 'catchup-source'];
  function rowAttrs(a) { const o = {}; ROW_ATTRS.forEach((k) => { if (a && a[k]) o[k] = String(a[k]); }); return o; }
  // a Stalker / MAG portal (http://host/c/): needs a registered box, it gives no list
  const isPortal = (u) => /^https?:\/\/[^/]+\/(stalker_portal(\/.*)?|c\/?)$/i.test(String(u || '').trim());
  // an Xtream Codes account -> {m3u, xml}: the address Kodi stores too (output=ts), so one account is one list after a
  // sync. A browser plays the HLS form of its channels: hlsForm() is what it asks the panel for, never what it stores
  function xtream(server, user, pass) {
    let base = String(server || '').trim().replace(/\/+$/, '');
    if (!base || !String(user || '').trim() || !String(pass || '')) return null;
    if (!/^https?:\/\//i.test(base)) base = 'http://' + base;
    const q = new URLSearchParams({username: String(user).trim(), password: String(pass)}).toString();
    return {m3u: base + '/get.php?' + q + '&type=m3u_plus&output=ts', xml: base + '/xmltv.php?' + q};
  }

  const hlsForm = (u) => (/\/get\.php\?/i.test(u) ? String(u).replace(/([?&]output=)(ts|mpegts)(?=&|$)/i, '$1m3u8') : u);

  const api = {LIMIT, hlsForm, STREAM, unpack, decode, isMedia, readText, lines, isHls, looksList, extinf, resolve, parse, guides, isVod, rowAttrs, isPortal, xtream};
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.TNM3u = api;
})(typeof self !== 'undefined' ? self : globalThis);
