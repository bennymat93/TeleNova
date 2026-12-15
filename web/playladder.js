// 11.2.x: web/playladder.js - what the player tries, by itself, when this device cannot decode a file (MKV, HEVC,
// AC-3 / E-AC-3 / DTS, 10-bit) before it shows "cannot decode": the debrid service's own transcode (Real-Debrid
// /streaming/transcode -> HLS H.264/AAC; TorBox /stream/createstream -> HLS), the app's native player (Android / iOS
// shell bridge), and on the iPhone app the offer of an outside player (VLC / Infuse / Outplayer) with x-callback URLs.
// Pure helpers (no page needed) so the rules are tested in node (src/qa/web/t_playladder.js). ES2019, no ?? / ?.
'use strict';
(function (G) {
  if (G.TNPlayLadder) { if (typeof module !== 'undefined' && module.exports) module.exports = G.TNPlayLadder; return; }

  // ---- 1) the probe: the codec strings of what the link test found (sources.sniff: container, video, audio[])
  const VCODEC = {h264: 'avc1.640028', avc: 'avc1.640028', hevc: 'hvc1.1.6.L120.90', h265: 'hvc1.1.6.L120.90', hevc10: 'hvc1.2.4.L120.90',
    av1: 'av01.0.08M.08', vp9: 'vp09.00.40.08', vp8: 'vp8', mpeg4: 'mp4v.20.9', mpeg2: 'mp2v'};
  const ACODEC = {aac: 'mp4a.40.2', mp3: 'mp4a.69', ac3: 'ac-3', eac3: 'ec-3', 'e-ac3': 'ec-3', opus: 'opus', flac: 'flac', vorbis: 'vorbis', dts: 'dtsc', truehd: 'mlpa'};
  const CMIME = {mp4: 'video/mp4', mov: 'video/mp4', mkv: 'video/x-matroska', matroska: 'video/x-matroska', webm: 'video/webm', ts: 'video/mp2t', m2ts: 'video/mp2t', avi: 'video/x-msvideo'};
  const low = (x) => String(x || '').toLowerCase();
  function codecStrings(sn) {
    sn = sn || {};
    const c = low(sn.container), vk = low(sn.video) + (Number(sn.bits) >= 10 && /hevc|h265/.test(low(sn.video)) ? '10' : '');
    const v = VCODEC[vk] || VCODEC[low(sn.video)] || '';
    const a = (Array.isArray(sn.audio) ? sn.audio : []).map((x) => ACODEC[low(x)] || '').filter(Boolean);
    return {container: CMIME[c] || '', video: v, audio: a,
      full: (CMIME[c] || 'video/mp4') + (v || a.length ? '; codecs="' + [v].concat(a.slice(0, 1)).filter(Boolean).join(', ') + '"' : '')};
  }
  // what this device says of each part; can = (mime) => '' | 'maybe' | 'probably' (video.canPlayType); mc = navigator.mediaCapabilities
  async function probe(sn, can, mc) {
    const cs = codecStrings(sn), out = {codecs: cs, container: true, video: true, audio: true};
    const yes = (m) => { try { return !!(m && can(m)); } catch (e) { return false; } };
    if (cs.container && cs.container !== 'video/mp4') out.container = yes(cs.container);
    if (cs.video) out.video = yes('video/mp4; codecs="' + cs.video + '"');
    if (cs.audio.length) out.audio = yes('audio/mp4; codecs="' + cs.audio[0] + '"');
    if (cs.video && mc && typeof mc.decodingInfo === 'function') {
      try {
        const r = await mc.decodingInfo({type: 'file', video: {contentType: 'video/mp4; codecs="' + cs.video + '"', width: 1920, height: 1080, bitrate: 8e6, framerate: 24}});
        if (r && r.supported === false) out.video = false;
      } catch (e) { /* the answer of canPlayType stays */ }
    }
    out.ok = out.container && out.video && out.audio;
    out.why = !out.video ? 'video' : !out.audio ? 'audio' : !out.container ? 'container' : '';
    return out;
  }

  // ---- 2) debrid links: which service file is this address?
  // Real-Debrid download hosts: https://<n>.download.real-debrid.com/d/<ID>/<name> (ID = the unrestrict answer's id)
  function rdId(url) {
    const m = /^https?:\/\/(?:[a-z0-9-]+\.)*(?:real-debrid\.com|rdeb\.io|rdb\.so)\/d\/([A-Z0-9]{8,20})(?:[/?#]|$)/i.exec(String(url || ''));
    return m ? m[1] : '';
  }
  // TorBox: its requestdl address carries torrent_id + file_id; a download host address is known only when torbox.js
  // noted it (remember) as it resolved the row
  const seen = new Map();
  function remember(url, ids) { if (url && ids) { if (seen.size > 200) seen.clear(); seen.set(String(url), ids); } }
  function tbIds(url) {
    const k = seen.get(String(url || ''));
    if (k && k.tb) return k.tb;
    try {
      const u = new URL(String(url || ''));
      if (!/(^|\.)torbox\.app$/i.test(u.hostname)) return null;
      const id = u.searchParams.get('torrent_id'), f = u.searchParams.get('file_id');
      return id && /^\d+$/.test(id) ? {id, file: f && /^\d+$/.test(f) ? f : '0'} : null;
    } catch (e) { return null; }
  }
  // RD /streaming/transcode/{id} -> {hls, dash, mp4}: {apple: {full: m3u8}, dash: {full: mpd}, liveMP4: {full: mp4}, h264WebM: {...}}
  function first(o) {
    if (!o) return '';
    if (typeof o === 'string') return /^https:\/\//i.test(o) ? o : '';
    if (typeof o !== 'object') return '';
    if (typeof o.full === 'string' && /^https:\/\//i.test(o.full)) return o.full;
    const ks = Object.keys(o).sort((a, b) => (parseInt(b, 10) || 0) - (parseInt(a, 10) || 0));
    for (const k of ks) { const x = first(o[k]); if (x) return x; }
    return '';
  }
  function pickTranscode(j) {
    j = j && typeof j === 'object' ? j : {};
    return {hls: first(j.apple), dash: first(j.dash), mp4: first(j.liveMP4), webm: first(j.h264WebM)};
  }
  // TorBox /stream/createstream answers (data): an HLS address under one of a few names
  function pickTbStream(d) {
    if (!d) return '';
    if (typeof d === 'string') return /^https:\/\/.+\.m3u8/i.test(d) ? d : '';
    for (const k of ['hls_url', 'playlist', 'stream_url', 'url', 'link']) if (typeof d[k] === 'string' && /^https:\/\//i.test(d[k])) return d[k];
    if (d.data) return pickTbStream(d.data);
    return '';
  }
  async function rdTranscode(rd, id, signal) {
    if (!rd || typeof rd.api !== 'function' || !id) return null;
    const j = await rd.api('/streaming/transcode/' + encodeURIComponent(id), {signal});
    const p = pickTranscode(j);
    return p.hls || p.mp4 ? p : null;
  }
  async function tbStream(tb, ids) {
    if (!tb || typeof tb.stream !== 'function' || !ids) return '';
    return pickTbStream(await tb.stream(ids.id, ids.file));
  }

  // ---- the order of the ladder for one failed file. x: {url, rd (signed in), tb, native (bridge), compat, ios, app, tried{}}
  function plan(x) {
    x = x || {};
    const t = x.tried || {}, out = [];
    // the app's own player (Android) plays the original at full quality: it goes first there
    if (!t.native && x.native) out.push('native');
    if (!t.rd && x.rd && rdId(x.url)) out.push('rd');
    if (!t.tb && x.tb && tbIds(x.url)) out.push('tb');
    if (!t.compat && x.compat) out.push('compat');
    if (!t.external && x.ios && x.app) out.push('external');
    return out;
  }

  const api = {codecStrings, probe, rdId, tbIds, remember, pickTranscode, pickTbStream, rdTranscode, tbStream, plan};
  G.TNPlayLadder = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
