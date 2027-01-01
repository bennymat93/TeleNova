// subpos.js - where the subtitles sit (11.2), per device:
//   SP.get() -> {pos, mask, band}   pos: % from the bottom of the video to the subtitle's bottom edge (default 22 -
//       above the controls and above a burned-in subtitle line); mask: 'off' | 'on' (a solid black box over the band
//       where the video's own burned-in subtitles are, ours drawn on top of it); band: {top, h} in % of the video height
//   SP.set(patch) / SP.PRESETS {low: 8, middle: 22, high: 70} / SP.nudge(d) (remote up/down, 2 % a press)
//   SP.detectBand(gray, w, h) -> {top, h} | null   rows with dense sharp light/dark edges (text) in the lower 40 %
//   SP.sample(video) -> band | null                 draws a frame on a small canvas (null when the canvas is tainted)
//   SP.applyCues(video, pos)                        native text tracks: every cue to line = 100 - pos (% from the top)
//   SP.drag(el, video, onMove)                      mouse / touch drag of the subtitle line -> SP.set({pos})
// ES2019, runs in node for the tests (pure parts).
(function (G) {
  'use strict';
  const SP = {};
  const KEY = 'subs_pos_v1';
  SP.PRESETS = {low: 8, middle: 22, high: 70};
  SP.DEF = {pos: 22, mask: 'off', band: {top: 86, h: 12}};
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  function ls() { try { return G.localStorage || null; } catch (e) { return null; } }
  SP.get = function () {
    let o = null;
    try { const s = ls(); o = s && JSON.parse(s.getItem(KEY) || 'null'); } catch (e) { o = null; }
    o = Object.assign({}, SP.DEF, o || {});
    o.pos = clamp(Number(o.pos) || SP.DEF.pos, 2, 90);
    o.band = o.band && isFinite(o.band.top) && isFinite(o.band.h) ? {top: clamp(+o.band.top, 40, 98), h: clamp(+o.band.h, 4, 40)} : Object.assign({}, SP.DEF.band);
    if (o.band.top + o.band.h > 100) o.band.top = 100 - o.band.h;
    o.mask = o.mask === 'on' ? 'on' : 'off';
    return o;
  };
  SP.set = function (p) {
    const o = Object.assign(SP.get(), p || {});
    try { const s = ls(); if (s) s.setItem(KEY, JSON.stringify(o)); } catch (e) { /* private mode */ }
    return SP.get();
  };
  SP.nudge = (d) => SP.set({pos: SP.get().pos + d});
  // gray: Uint8 luminance, row-major w*h. Text rows: many strong horizontal transitions in a row, in a run of rows.
  SP.detectBand = function (gray, w, h) {
    if (!gray || w < 16 || h < 16) return null;
    const from = Math.floor(h * 0.6), score = [];
    for (let y = from; y < h; y++) {
      let n = 0;
      for (let x = 1; x < w; x++) if (Math.abs(gray[y * w + x] - gray[y * w + x - 1]) > 60) n++;
      score.push(n / w);
    }
    const hot = score.map((s) => s > 0.06);
    let best = null, i = 0;
    while (i < hot.length) {
      if (!hot[i]) { i++; continue; }
      let j = i;
      while (j + 1 < hot.length && (hot[j + 1] || (j + 2 < hot.length && hot[j + 2]))) j++;
      if (!best || j - i > best[1] - best[0]) best = [i, j];
      i = j + 1;
    }
    if (!best || best[1] - best[0] < h * 0.025) return null;
    const pad = Math.round(h * 0.015);
    const top = Math.max(0, from + best[0] - pad), bot = Math.min(h, from + best[1] + 1 + pad);
    return {top: Math.round(top / h * 1000) / 10, h: Math.round((bot - top) / h * 1000) / 10};
  };
  SP.sample = function (video) {
    try {
      const doc = G.document;
      if (!doc || !video || !video.videoWidth) return null;
      const w = 160, h = Math.round(160 * video.videoHeight / video.videoWidth) || 90;
      const c = doc.createElement('canvas'); c.width = w; c.height = h;
      const x = c.getContext('2d'); x.drawImage(video, 0, 0, w, h);
      const d = x.getImageData(0, 0, w, h).data, g = new Uint8Array(w * h);   // throws when tainted (cross-origin)
      for (let k = 0; k < w * h; k++) g[k] = (d[k * 4] * 299 + d[k * 4 + 1] * 587 + d[k * 4 + 2] * 114) / 1000;
      return SP.detectBand(g, w, h);
    } catch (e) { return null; }
  };
  // several frames: the band that shows most often wins (a burned-in subtitle is not on every frame)
  SP.vote = function (bands) {
    const ok = bands.filter(Boolean);
    if (!ok.length) return null;
    ok.sort((a, b) => a.top - b.top);
    const m = ok[Math.floor(ok.length / 2)];
    const tops = ok.map((b) => b.top), bots = ok.map((b) => b.top + b.h);
    const top = Math.min.apply(null, tops.filter((t) => Math.abs(t - m.top) < 8)), bot = Math.max.apply(null, bots.filter((t) => Math.abs(t - (m.top + m.h)) < 8));
    return {top, h: Math.max(4, Math.round((bot - top) * 10) / 10)};
  };
  SP.applyCues = function (video, pos) {
    const tt = video && video.textTracks;
    if (!tt) return;
    for (let i = 0; i < tt.length; i++) {
      const cs = tt[i].cues;
      if (!cs) continue;
      for (let k = 0; k < cs.length; k++) {
        const c = cs[k];
        try { if (c.snapToLines !== false || c.line !== 100 - pos) { c.snapToLines = false; c.line = 100 - pos; c.lineAlign = 'end'; } } catch (e) { /* not a VTTCue */ }
      }
    }
  };
  SP.drag = function (el, video, onMove) {
    let y0 = null, p0 = 0, h = 1;
    const at = (e) => (e.touches && e.touches[0] ? e.touches[0].clientY : e.clientY);
    const down = (e) => {
      const r = (video && video.getBoundingClientRect && video.getBoundingClientRect()) || {height: 0};
      h = r.height || (G.innerHeight || 1);
      // 12.0.1: under html zoom (the display size setting) Safari measures a box in the page's px and a finger in the screen's
      const z = parseFloat(G.document.documentElement.style.zoom) || 1; if (z !== 1 && Math.abs(h * z / (G.innerHeight || h) - 1) < 0.03) h *= z;
      y0 = at(e); p0 = SP.get().pos;
      e.stopPropagation();
      // 11.14.0: the page-wide move/up listeners live only while the grip is held (a non-passive touchmove on the
      // window for the whole playback made every scroll on the page - the links panel too - wait for the main thread)
      if (!held) { held = true; G.addEventListener('mousemove', move); G.addEventListener('touchmove', move, {passive: false}); G.addEventListener('mouseup', up); G.addEventListener('touchend', up); G.addEventListener('touchcancel', up); }
    };
    let held = false;
    const off = () => { if (!held) return; held = false; G.removeEventListener('mousemove', move); G.removeEventListener('touchmove', move); G.removeEventListener('mouseup', up); G.removeEventListener('touchend', up); G.removeEventListener('touchcancel', up); };
    const move = (e) => {
      if (y0 == null) return;
      const p = clamp(p0 + (y0 - at(e)) / h * 100, 2, 90);
      if (onMove) onMove(p);
      e.preventDefault(); e.stopPropagation();
    };
    const up = () => { off(); if (y0 == null) return; y0 = null; if (onMove) onMove(null); };
    el.addEventListener('mousedown', down); el.addEventListener('touchstart', down, {passive: true});
    return () => {
      el.removeEventListener('mousedown', down); el.removeEventListener('touchstart', down);
      off();
    };
  };
  G.TNSubPos = SP;
  if (typeof module !== 'undefined' && module.exports) module.exports = SP;
})(typeof window !== 'undefined' ? window : globalThis);
