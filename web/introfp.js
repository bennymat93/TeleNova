'use strict';
// V9 (4יג): find the intro by audio - the same music at the start of two episodes of one season (self.TNIntroFP).
//   hashes(pcm, rate): mono samples -> one 32-bit hash per frame (FRAME s): signs of band-energy differences across
//   bands and time (Chromaprint-like, pure JS). match(ha, hb): the longest run (>= MIN_RUN s) where the two episodes
//   agree, at any offset in each -> {a: {start, end}, b: {start, end}, conf} or null. Run in the background on the
//   first minutes of episode N and N±1 (read through audiofetch); the result goes to skipintro.addSegments().
// ES2019, no DOM. Exported for Node (t_introfp.js).
(function (root) {
  const N = 2048, FRAME_HOP = 1024, BANDS = 17, MIN_RUN = 15, MAX_BITS = 8;

  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < len / 2; k++) {
          const a = i + k, b = a + len / 2;
          const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
          const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
        }
      }
    }
  }

  // band edges on a log scale, 300..3000 Hz (the musical part, like Chromaprint)
  function edges(rate) {
    const out = [];
    for (let i = 0; i <= BANDS; i++) out.push(Math.max(1, Math.round(300 * Math.pow(10, i / BANDS) * N / rate)));
    return out;
  }

  function hashes(pcm, rate) {
    const r = rate || 11025, e = edges(r), out = [], re = new Float64Array(N), im = new Float64Array(N);
    let prev = null;
    for (let s = 0; s + N <= pcm.length; s += FRAME_HOP) {
      for (let i = 0; i < N; i++) { re[i] = pcm[s + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1))); im[i] = 0; }
      fft(re, im);
      const band = [];
      for (let b = 0; b < BANDS; b++) { let sum = 1e-9; for (let k = e[b]; k < e[b + 1] && k < N / 2; k++) sum += re[k] * re[k] + im[k] * im[k]; band.push(Math.log(sum)); }
      if (prev) {
        let h = 0;
        for (let b = 0; b < BANDS - 1; b++) if ((band[b] - band[b + 1]) - (prev[b] - prev[b + 1]) > 0) h |= (1 << b);
        for (let b = 0; b < BANDS - 1 && b < 16; b += 1) if (band[b] - prev[b] > 0) h |= (1 << (16 + b));
        out.push(h >>> 0);
      }
      prev = band;
    }
    return {h: out, step: FRAME_HOP / r};
  }

  function bits(x) { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0F0F0F0F) * 0x01010101) >>> 24; }

  // the longest agreeing run over all offsets; short gaps (<= 1 s) inside a run are forgiven
  function match(A, B) {
    const a = A.h, b = B.h, step = A.step, gapMax = Math.ceil(1 / step);
    let best = null;
    const close = (start, last, good, off) => {
      const n = last - start + 1;
      if (start >= 0 && good * step >= MIN_RUN && good / n >= 0.6 && (!best || good > best.good)) best = {i: start, n, off, good};
    };
    for (let off = -(b.length - 1); off < a.length; off++) {
      const i0 = Math.max(0, off), i1 = Math.min(a.length, b.length + off);
      let start = -1, last = -1, good = 0;
      for (let i = i0; i < i1; i++) {
        if (bits(a[i] ^ b[i - off]) <= MAX_BITS) {
          if (start < 0 || i - last > gapMax) { close(start, last, good, off); start = i; good = 0; }
          last = i; good++;
        }
      }
      close(start, last, good, off);
    }
    if (!best) return null;
    const conf = Math.min(1, 0.5 + (best.good / best.n) * 0.3 + Math.min(0.2, best.good * step / 300));
    const sa = best.i * step, ea = (best.i + best.n) * step;
    return {a: {start: sa, end: ea}, b: {start: sa - best.off * step, end: ea - best.off * step}, conf};
  }

  // snap an edge to the quietest point within +-3 s (RMS of 0.1 s windows)
  function snap(pcm, rate, t) {
    const r = rate || 11025, w = Math.round(r / 10);
    let bestT = t, bestE = Infinity;
    for (let x = Math.max(0, t - 3); x <= t + 3; x += 0.1) {
      const s = Math.round(x * r); if (s + w > pcm.length) break;
      let e = 0; for (let i = s; i < s + w; i++) e += pcm[i] * pcm[i];
      if (e < bestE * 0.7) { bestE = e; bestT = x; }
    }
    // only a real pause moves the edge (RMS < 0.02); loud material around the edge keeps the matched time
    return bestE / w < 0.0004 ? Math.round(bestT * 10) / 10 : Math.round(t * 10) / 10;
  }

  // --- V9 wiring: keep the hashes of the first minutes of every episode watched (per series+season, <= 4 episodes,
  // localStorage) and match the episode now playing against them -> skipintro.addSegments(). Works for every
  // source audiofetch can read (direct, relay without CORS, Real-Debrid, HLS, Telegram). No match -> nothing shown.
  const HEAD_S = 360, KEEP = 4, RATE = 11025;
  function down(x, sr) {
    const k = Math.max(1, Math.floor((sr || RATE) / RATE)), out = new Float32Array(Math.floor(x.length / k));
    for (let i = 0; i < out.length; i++) { let a = 0; for (let j = 0; j < k; j++) a += x[i * k + j]; out[i] = a / k; }
    return {x: out, sr: (sr || RATE) / k};
  }
  function pack(h) { const u = new Uint32Array(h); let s = ''; const b = new Uint8Array(u.buffer); for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return typeof btoa === 'function' ? btoa(s) : Buffer.from(s, 'binary').toString('base64'); }
  function unpack(t) { const s = typeof atob === 'function' ? atob(t) : Buffer.from(t, 'base64').toString('binary'); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return Array.from(new Uint32Array(b.buffer)); }
  function store(get, set, key, ep, hs) {
    const all = (get('introfp', {}) || {}), list = (all[key] || []).filter((e) => e.ep !== ep);
    list.unshift({ep, step: hs.step, h: pack(hs.h)});
    all[key] = list.slice(0, KEEP);
    const ks = Object.keys(all); if (ks.length > 30) delete all[ks[0]];
    try { set('introfp', all); } catch (e) { /* storage full */ }
  }
  // best intro for hs against the stored episodes of key (other episode numbers only)
  function against(get, key, ep, hs) {
    const list = ((get('introfp', {}) || {})[key] || []).filter((e) => e.ep !== ep);
    let best = null; const all = [];
    for (const e of list) {
      const m = match(hs, {h: unpack(e.h), step: e.step});
      if (m && m.a.start < 600) all.push(m);
      if (m && m.a.start < 600 && (!best || m.conf > best.conf || (m.conf === best.conf && m.a.end - m.a.start > best.a.end - best.a.start))) best = m;
    }
    // owner rule 03/12: sure only when the same intro is confirmed in >= 2 other episodes, all agreeing within 1 s
    if (best) {
      const ok = all.filter((m) => m.conf >= 0.8);
      best.n = ok.length;
      best.sure = best.conf >= 0.8 && ok.length >= 2 && ok.every((m) => Math.abs(m.a.start - best.a.start) <= 1 && Math.abs(m.a.end - best.a.end) <= 1);
    }
    return best;
  }
  // the first HEAD_S seconds of one source -> {hs, pcm, sr} | {why}. o: {src, mime, title, AF, deps, ac, signal, head}
  async function headHashes(o) {
    const r = await o.AF.open({src: o.src, mime: o.mime, title: o.title}, o.deps);
    if (!r || r.how === 'none' || typeof r.read !== 'function') return {why: (r && r.why) || 'none'};
    const lim = o.head || HEAD_S, pcm = [];
    let sr = 0;
    try {
      for (let a = 0; a < lim; a += 60) {
        if (o.signal && o.signal.aborted) return {why: 'abort'};
        const got = await r.read(a, a + 60, o.signal);
        if (!got || !got.bytes) break;
        const d = await o.AF.decodeMono(got.bytes, o.ac);
        if (!d) return {why: 'decode'};
        const dn = down(d.x, d.sr); sr = dn.sr;
        // each chunk is decoded alone: put it at its own time (the reader's start) and drop the decoder's lead-in
        // samples (AAC priming), so an intro crossing a chunk edge keeps one time base in every episode
        let x = dn.x;
        const want = isFinite(got.dur) && got.dur > 0 ? Math.round(got.dur * sr) : 0, extra = want ? x.length - want : 0;
        if (extra > 0 && extra < sr * 0.5) x = x.subarray(extra);
        pcm.push({x, at: isFinite(got.start) ? Math.round(got.start * sr) : -1});
        if (r.duration && a + 60 >= r.duration) break;
      }
    } finally { try { r.close && r.close(); } catch (e) { /* gone */ } }
    if (!pcm.length) return {why: 'empty'};
    const base = pcm[0].at >= 0 ? pcm[0].at : 0;
    let p = 0; const pos = pcm.map((c) => { const q = c.at >= 0 ? Math.max(0, c.at - base) : p; p = q + c.x.length; return q; });
    const all = new Float32Array(p); pcm.forEach((c, i) => all.set(c.x, pos[i]));
    return {hs: hashes(all, sr), pcm: all, sr};
  }
  // a matched run -> a segment; conf is capped below the button threshold unless the owner rule holds (m.sure)
  function toSeg(m, pcm, sr) {
    return {kind: 'intro', start: m.a.start < 2 ? 0 : snap(pcm, sr, m.a.start), end: snap(pcm, sr, m.a.end), conf: m.sure ? m.conf : Math.min(m.conf, 0.5), sure: !!m.sure, n: m.n || 0, src: 'fp'};
  }
  // o: {src, mime, key, ep, AF (TNAudioFetch), ac (AudioContext), get, set, onSeg(list), signal}
  // the shared store (self.TNIntroStore, if loaded) is asked first and given every sure result
  async function learn(o) {
    if (!o || !o.AF || !o.src || !o.key || o.ep == null) return null;
    const ST = o.store || root.TNIntroStore, sk = o.key + ':' + o.ep;
    if (ST && typeof ST.get === 'function') {
      try { const g = await ST.get(sk, {signal: o.signal});   /* 11.13.0: stops with the episode */ if (g && g.sure && g.end > g.start) { if (o.onSeg) o.onSeg([g]); return g; } } catch (e) { /* offline */ }
    }
    const h = await headHashes(o);
    if (!h.hs) return {why: h.why};
    const m = against(o.get, o.key, o.ep, h.hs);
    store(o.get, o.set, o.key, o.ep, h.hs);
    if (!m) return {why: 'nomatch'};
    const seg = toSeg(m, h.pcm, h.sr);
    if (seg.sure && ST && typeof ST.put === 'function') { try { ST.put(sk, seg); } catch (e) { /* not shared */ } }
    if (o.onSeg) o.onSeg([seg]);
    return seg;
  }

  const api = {hashes, match, snap, bits, MIN_RUN, learn, headHashes, toSeg, against, store, pack, unpack, down, HEAD_S};
  root.TNIntroFP = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
