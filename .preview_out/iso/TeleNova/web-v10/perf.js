// 6.7.5: start timing (self.TNPerf). One record per press on Play: the stages between the click and the picture,
// each with the milliseconds since the click. Loaded by index.html; every caller guards it:
//   const P = self.TNPerf; P && P.mark('src_set');
//   TNPerf.begin(kind, meta) -> id     kind 'link' | 'tg' | 'hls' | 'live' | 'rd' | 'embed'; meta {title, host, from}; records 'click'
//   TNPerf.mark(stage, extra?)         the first time of a stage wins; unknown stages are kept; extra {x: 'good', id?}
//   TNPerf.end(outcome)                'playing' | 'error' | 'closed' | 'switched'
//   TNPerf.current() / TNPerf.last(n) / TNPerf.summary(rec) / TNPerf.text(rec) / TNPerf.clear()
//   TNPerf.make({now, load, save})     a separate instance with an injected clock and storage (Node tests)
// Kept: the last 20 records under bn_pl_perf (TN.put('pl_perf')). Never kept: addresses, tokens, Telegram ids -
// a host name only (clean() below). ES2019, no DOM needed.
// V10 debug layer - OFF by default (the setting player_debug or #pldebug=1, the same switch as the player's timing
// overlay; TNPerf.debug(true|false|null) forces it; make({debug})). Off: begin() reads the switch once, every call
// below returns at its first test, records and storage are exactly as before. On, a record also holds:
//   src  the source type ('tg' | 'rd' | 'torrent' | 'stremio' | 'direct' | 'hls' | 'live' | 'embed'; meta.src)
//   ph   an 8-hex hash of the address PATH (meta.url; the address itself is never kept - host + this hash only)
//   why  the failure reason code (end(outcome, why), else the note of the 'error' stage)
//   stall {n, ms}, seek [ms...], play (ms of playing)   fed by TNPerf.live(event, {id, paused}) from the player:
//        'waiting' | 'playing' | 'pause' | 'seeking' | 'seeked' | 'ended' | 'close'
// and the ring holds 200 records (20 when off).
//   TNPerf.debugOn()            is the layer on now
//   TNPerf.fail(why)            closes the open record as an error with its reason (a link that failed BEFORE the player)
//   TNPerf.metrics(rec)         {src, out, why, resolve, open, firstFrame, total, stallN, stallMs, playMs, stallsPerHour, seeks}
//   TNPerf.aggregate(recs?)     per source type: n, ok, failRate, reasons, median / worst of resolve, firstFrame, seek, stalls per hour
//   TNPerf.exportJson(recs?)    a JSON text safe to hand over: no title, no address - host + path hash, stages, numbers
//   TNPerf.download()           the same as a file (browser only)
(function (root) {
  'use strict';
  const RING = 20, DBG_RING = 200, LATE = 30000, MAX_STAGES = 60, MAX_SEEKS = 50, SEEK_TAIL = 3000;
  const SRCS = ['tg', 'rd', 'torrent', 'stremio', 'direct', 'hls', 'live', 'embed'];
  const STAGES = ['click', 'pre', 'rd', 'module', 'open', 'tg_source', 'tg_part0', 'sniff', 'link_ready', 'engine_pick', 'engine_ready', 'src_set',
    'manifest', 'metadata', 'first_frame', 'playing', 'resume_seek', 'subs_start', 'switch', 'error'];
  const KINDS = ['link', 'tg', 'hls', 'live', 'rd', 'embed'];
  const OUTCOMES = ['playing', 'error', 'closed', 'switched'];
  const SECRET = /^(url|src|href|link|token|key|hash|auth|session|peer|msg|chat|ref|user|pass|password|id|magnet|file|path|name)$/i;

  // a host name from an address or a host; '' when there is none. Nothing else of an address is ever kept.
  function hostOf(v) {
    let s = String(v == null ? '' : v).trim();
    if (!s) return '';
    if (/^(blob|data):/i.test(s)) return s.slice(0, 4).toLowerCase().replace(':', '');
    if (s.charAt(0) === '/') return 'local';
    const m = /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/?#]*@)?([^/?#:]+)/i.exec(s);
    if (m) s = m[1];
    else s = s.split(/[/?#]/)[0].replace(/^[^@]*@/, '').replace(/:\d+$/, '');
    s = s.toLowerCase();
    return /^[a-z0-9.-]{1,80}$/.test(s) ? s : '';
  }
  // a short word or number that is safe to keep: no address, no long opaque string, no digits-only id of 6+ places
  function word(v, max) {
    if (typeof v === 'number') return isFinite(v) ? Math.round(v * 1000) / 1000 : null;
    if (typeof v === 'boolean') return v;
    if (typeof v !== 'string') return null;
    const s = v.trim();
    if (!s) return null;
    if (/:\/\/|^magnet:|^blob:|^data:/i.test(s)) return hostOf(s) || null;
    if (s.length > (max || 40)) return null;
    if (/^-?\d{6,}$/.test(s) || /^[A-Za-z0-9_\-+/=]{24,}$/.test(s)) return null;
    return s;
  }
  function clean(extra) {
    if (extra == null) return null;
    if (typeof extra !== 'object') { const w = word(extra); return w == null ? null : {x: w}; }
    const out = {};
    let n = 0;
    for (const k of Object.keys(extra)) {
      if (n >= 6) break;
      if (k === 'host') { const h = hostOf(extra[k]); if (h) { out.host = h; n++; } continue; }
      if (SECRET.test(k)) continue;
      const w = word(extra[k]);
      if (w != null && /^[a-z][a-z0-9_]{0,15}$/i.test(k)) { out[k] = w; n++; }
    }
    return n ? out : null;
  }
  // 8 hex digits of the PATH of an address (FNV-1a): two starts of one file can be told apart, nothing can be read back
  function pathHash(v) {
    let p = '';
    try { p = new URL(String(v)).pathname; } catch (e) { return ''; }
    if (!p || p === '/') return '';
    let h = 0x811c9dc5;
    for (let i = 0; i < p.length; i++) { h ^= p.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8);
  }
  // a failure reason as a code word ('rd_notcached', 'media'); anything that looks like an address is 'unknown'
  const code = (v) => { const s = String(v == null ? '' : v); return /:\/\/|^magnet:|^blob:|^data:/i.test(s) ? 'unknown' : s.replace(/[^a-z0-9_.-]/gi, '').slice(0, 40) || 'unknown'; };
  const median = (a) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
  const dist = (a) => ({n: a.length, median: median(a), worst: a.length ? Math.max.apply(null, a) : null});
  function metrics(rec) {
    const s = summary(rec), at = (name) => { const x = rec && Array.isArray(rec.st) ? rec.st.find((y) => y.s === name) : null; return x ? x.t : null; };
    const stall = (rec && rec.stall) || {n: 0, ms: 0}, play = rec && typeof rec.play === 'number' ? rec.play : null;
    return {src: (rec && (rec.src || rec.kind)) || '', out: (rec && rec.out) || 'open', why: (rec && rec.why) || '', resolve: s.linkReady, open: at('open'),
      firstFrame: s.firstFrame, total: s.total, stallN: stall.n || 0, stallMs: stall.ms || 0, playMs: play,
      stallsPerHour: play != null && play >= 60000 ? Math.round((stall.n || 0) * 3600000 / play * 100) / 100 : null,
      seeks: rec && Array.isArray(rec.seek) ? rec.seek.slice() : []};
  }
  function aggregate(recs) {
    const by = {};
    for (const rec of recs || []) {
      if (!rec || !Array.isArray(rec.st) || !rec.out || rec.out === 'switched') continue;
      const m = metrics(rec), g = by[m.src] || (by[m.src] = {n: 0, ok: 0, failed: 0, closed: 0, reasons: {}, _r: [], _f: [], _k: [], _sn: 0, _sm: 0, _pl: 0});
      g.n++;
      if (m.out === 'playing') g.ok++; else if (m.out === 'error') { g.failed++; const w = m.why || 'unknown'; g.reasons[w] = (g.reasons[w] || 0) + 1; } else g.closed++;
      if (m.resolve != null) g._r.push(m.resolve);
      if (m.out === 'playing' && m.firstFrame != null) g._f.push(m.firstFrame);
      for (const k of m.seeks) g._k.push(k);
      if (m.playMs != null) { g._pl += m.playMs; g._sn += m.stallN; g._sm += m.stallMs; }
    }
    const out = {};
    for (const k of Object.keys(by)) {
      const g = by[k], tried = g.ok + g.failed;
      out[k] = {n: g.n, ok: g.ok, failed: g.failed, closed: g.closed, failRate: tried ? Math.round(g.failed / tried * 1000) / 1000 : null, reasons: g.reasons,
        resolve: dist(g._r), firstFrame: dist(g._f), seek: dist(g._k), playMs: g._pl, stalls: g._sn, stallMs: g._sm,
        stallsPerHour: g._pl >= 60000 ? Math.round(g._sn * 3600000 / g._pl * 100) / 100 : null};
    }
    return out;
  }
  // a record as it leaves the device: stages and numbers, host + path hash; never a title or an address
  function redact(rec) {
    const o = {id: String(rec.id || ''), kind: String(rec.kind || ''), src: String(rec.src || rec.kind || ''), at: Number(rec.at) || 0, out: rec.out || 'open'};
    const h = hostOf(rec.host);
    if (h) o.origin = h;
    if (/^[0-9a-f]{8}$/.test(rec.ph || '')) o.ph = rec.ph;
    if (typeof rec.from === 'string' && word(rec.from, 24) === rec.from) o.from = rec.from;
    if (rec.why) o.why = code(rec.why);
    if (typeof rec.ms === 'number') o.ms = rec.ms;
    o.st = (rec.st || []).map((s) => { const e = {s: String(s.s), t: Number(s.t) || 0}, x = clean(s.x); if (x) e.x = x; return e; });
    o.dur = summary(rec).steps.map((s) => [s.stage, s.took]);
    if (rec.stall) o.stall = {n: rec.stall.n | 0, ms: rec.stall.ms | 0};
    if (Array.isArray(rec.seek)) o.seek = rec.seek.map((n) => n | 0);
    if (typeof rec.play === 'number') o.play = Math.round(rec.play);
    return o;
  }
  function title(v) {
    const s = String(v == null ? '' : v).replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, '').replace(/\s+/g, ' ').trim();
    return s.slice(0, 80);
  }

  function summary(rec) {
    const out = {total: null, linkReady: null, engineReady: null, firstFrame: null, steps: [], slowest: null};
    if (!rec || !Array.isArray(rec.st)) return out;
    const st = rec.st.slice().sort((a, b) => a.t - b.t);
    let prev = 0;
    for (const s of st) {
      const step = {stage: s.s, at: s.t, took: Math.max(0, s.t - prev)};
      if (s.x) step.x = s.x;
      out.steps.push(step);
      if (s.s !== 'click' && (!out.slowest || step.took > out.slowest.took)) out.slowest = {stage: step.stage, took: step.took};
      prev = s.t;
    }
    const at = (name) => { const s = rec.st.find((x) => x.s === name); return s ? s.t : null; };
    out.linkReady = at('link_ready');
    out.engineReady = at('engine_ready') != null ? at('engine_ready') : at('src_set');
    out.firstFrame = at('first_frame');
    out.total = at('playing') != null ? at('playing') : out.firstFrame != null ? out.firstFrame : (typeof rec.ms === 'number' ? rec.ms : null);
    return out;
  }
  const ms = (n) => (n == null ? '-' : n >= 10000 ? (n / 1000).toFixed(1) + ' s' : Math.round(n) + ' ms');
  function text(rec) {
    if (!rec) return '';
    const s = summary(rec), lines = [];
    let when = '';
    try { when = new Date(rec.at).toISOString().replace('T', ' ').slice(0, 19); } catch (e) { /* no date */ }
    lines.push([when, rec.kind, rec.host || '', rec.from || '', rec.title ? '"' + rec.title + '"' : ''].filter(Boolean).join(' | '));
    lines.push('outcome: ' + (rec.out || 'open') + ' | total: ' + ms(s.total) + ' | link ready: ' + ms(s.linkReady) + ' | engine ready: ' + ms(s.engineReady) +
      ' | first frame: ' + ms(s.firstFrame) + (s.slowest ? ' | slowest: ' + s.slowest.stage + ' +' + ms(s.slowest.took) : ''));
    for (const st of s.steps) {
      let x = '';
      if (st.x) x = '  ' + Object.keys(st.x).map((k) => (k === 'x' ? String(st.x[k]) : k + '=' + st.x[k])).join(' ');
      lines.push('  ' + (st.stage + '              ').slice(0, 14) + (ms(st.at) + '          ').slice(0, 10) + '+' + ms(st.took) + x);
    }
    return lines.join('\n');
  }

  function make(o) {
    o = o || {};
    const now = typeof o.now === 'function' ? o.now : () => (root.performance && root.performance.now ? root.performance.now() : Date.now());
    const wall = typeof o.wall === 'function' ? o.wall : () => Date.now();
    const load = typeof o.load === 'function' ? o.load : () => {
      try { if (root.TN && root.TN.get) return root.TN.get('pl_perf', []); return JSON.parse(root.localStorage.getItem('bn_pl_perf') || '[]'); } catch (e) { return []; }
    };
    const save = typeof o.save === 'function' ? o.save : (list) => {
      try { if (root.TN && root.TN.put) root.TN.put('pl_perf', list); else root.localStorage.setItem('bn_pl_perf', JSON.stringify(list)); } catch (e) { /* not kept */ }
    };
    let ring = null, cur = null, t0 = 0, seq = 0, lateT0 = 0, lateEnd = 0;
    // ---- V10 debug layer: forced (true / false) or asked from the app's own switch at every begin()
    let forced = typeof o.debug === 'boolean' ? o.debug : null, ses = null;
    const askDebug = typeof o.debug === 'function' ? o.debug : () => {
      try {
        if (root.TN && root.TN.settings && root.TN.settings.get('player_debug', false) === true) return true;
        return /[#&?]pldebug=1\b/.test(String((root.location && root.location.hash) || ''));
      } catch (e) { return false; }
    };
    const debugOn = () => (forced != null ? forced : !!askDebug());
    const cap = () => (ring && ring.some((r) => r.dbg) ? DBG_RING : RING);   // debug records in the ring: room for 200
    const list = () => {
      if (!ring) { const l = load(); ring = Array.isArray(l) ? l.filter((r) => r && Array.isArray(r.st)) : []; ring = ring.slice(-cap()); }
      return ring;
    };
    const keep = () => { try { save(list().slice(-cap())); } catch (e) { /* storage is full or closed: the record stays in memory */ } };
    function add(rec, base, stage, extra) {
      if (!rec || !stage || rec.st.length >= MAX_STAGES) return false;
      stage = String(stage).replace(/[^a-z0-9_]/gi, '').slice(0, 24);
      if (!stage || rec.st.some((s) => s.s === stage)) return false;           // the first time of a stage wins
      const e = {s: stage, t: Math.max(0, Math.round(now() - base))};
      const x = clean(extra);
      if (x) e.x = x;
      rec.st.push(e);
      return true;
    }
    function begin(kind, meta) {
      if (cur) end('switched');
      meta = meta || {};
      t0 = now();
      const id = 'p' + (++seq) + '-' + Math.round(wall() % 1e9).toString(36);
      cur = {id, kind: KINDS.indexOf(kind) >= 0 ? kind : String(kind || 'link').replace(/[^a-z]/gi, '').slice(0, 8) || 'link', at: wall(), st: []};
      const tl = title(meta.title), h = hostOf(meta.host), fr = word(meta.from, 24);
      if (tl) cur.title = tl;
      if (h) cur.host = h;
      if (typeof fr === 'string') cur.from = fr;
      if (debugOn()) {
        cur.dbg = 1;
        cur.src = SRCS.indexOf(meta.src) >= 0 ? meta.src : cur.kind === 'link' ? 'direct' : cur.kind;
        const ph = /^[0-9a-f]{8}$/.test(String(meta.ph || '')) ? meta.ph : pathHash(meta.url);
        if (ph) cur.ph = ph;
        if (!cur.host && /:\/\//.test(String(meta.url || ''))) { const h2 = hostOf(meta.url); if (h2) cur.host = h2; }
      }
      add(cur, t0, 'click');
      return id;
    }
    // ---- V10 debug layer: what happens after the start (stalls, seeks, time played). Not on: one test and out.
    function recOf(id) {
      if (cur && (!id || cur.id === id)) return cur;
      const l = list();
      for (let i = l.length - 1; i >= 0 && i >= l.length - 5; i--) if (!id || l[i].id === id) return l[i];
      return null;
    }
    function live(ev, x) {
      try {
        const rec = recOf(x && typeof x.id === 'string' ? x.id : '');
        if (!rec || !rec.dbg) return false;
        if (!ses || ses.id !== rec.id) ses = {id: rec.id, on: false, stallAt: 0, seekAt: 0, seekEnd: 0, playAt: 0, done: false};
        const z = ses, t = now(), paused = !!(x && x.paused);
        if (z.done) return false;
        const played = () => { if (z.playAt) { rec.play = (rec.play || 0) + Math.max(0, t - z.playAt); z.playAt = 0; } };
        const stallEnd = () => { if (z.stallAt) { rec.stall.n++; rec.stall.ms += Math.max(0, Math.round(t - z.stallAt)); z.stallAt = 0; } };
        const seekEnd = () => { if (z.seekAt) { if (rec.seek.length < MAX_SEEKS) rec.seek.push(Math.max(0, Math.round(t - z.seekAt))); z.seekAt = 0; z.seekEnd = t; } };
        if (!z.on) {                                  // nothing counts before the first 'playing'
          if (ev !== 'playing') { if (ev === 'close' || ev === 'ended') z.done = true; return false; }
          z.on = true; z.playAt = t;
          rec.stall = rec.stall || {n: 0, ms: 0}; rec.seek = rec.seek || []; rec.play = rec.play || 0;
          return true;
        }
        if (ev === 'playing') { stallEnd(); seekEnd(); if (!z.playAt) z.playAt = t; }
        else if (ev === 'waiting') {
          played();
          if (z.seekAt || paused) return true;       // loading inside a jump, or while paused, is not a stall
          // loading right after a jump "ended" is still that jump: its time runs on until the picture moves
          if (z.seekEnd && t - z.seekEnd <= SEEK_TAIL && rec.seek.length) { rec.play = Math.max(0, (rec.play || 0) - (t - z.seekEnd)); z.seekAt = z.seekEnd - rec.seek.pop(); z.seekEnd = 0; return true; }
          if (!z.stallAt) z.stallAt = t;
        } else if (ev === 'pause') { played(); stallEnd(); }
        else if (ev === 'seeking') { played(); z.stallAt = 0; if (!z.seekAt) z.seekAt = t; }
        else if (ev === 'seeked') { seekEnd(); if (!paused && !z.playAt) z.playAt = t; }
        else if (ev === 'ended' || ev === 'close') { played(); stallEnd(); z.seekAt = 0; z.done = true; rec.play = Math.round(rec.play || 0); if (rec !== cur) keep(); return true; }
        else return false;
        if (rec !== cur && (ev === 'playing' || ev === 'seeked')) keep();
        return true;
      } catch (e) { return false; }
    }
    function fail(why) {
      if (!cur || !cur.dbg) return null;
      add(cur, t0, 'error', {x: String(why || 'failed')});
      return end('error', why);
    }
    // extra.id (the value begin() returned): a mark that belongs to an older start is dropped instead of landing on
    // the new one. A stage that arrives up to 30 s after end('playing') (resume_seek, subs_start) joins that record.
    function mark(stage, extra) {
      try {
        const want = extra && typeof extra === 'object' && typeof extra.id === 'string' && /^p\d+-/.test(extra.id) ? extra.id : '';
        if (cur) {
          if (want && want !== cur.id) return false;
          if (cur.dbg && stage === 'p2p') cur.src = 'torrent';
          return add(cur, t0, stage, extra);
        }
        const l = list(), rec = l[l.length - 1];
        if (!rec || rec.out !== 'playing' || !lateEnd || now() - lateEnd > LATE || (want && want !== rec.id)) return false;
        if (!add(rec, lateT0, stage, extra)) return false;
        keep();
        return true;
      } catch (e) { return false; }
    }
    function end(outcome, why) {
      if (!cur) return null;
      const rec = cur;
      cur = null;
      rec.out = OUTCOMES.indexOf(outcome) >= 0 ? outcome : 'closed';
      rec.ms = Math.max(0, Math.round(now() - t0));
      if (rec.dbg && rec.out === 'error') {
        const e = rec.st.find((s) => s.s === 'error');
        rec.why = code(why || (e && e.x && e.x.x));
      }
      lateT0 = t0; lateEnd = now();
      const l = list();
      l.push(rec);
      const max = rec.dbg ? DBG_RING : cap();
      while (l.length > max) l.shift();
      keep();
      return rec;
    }
    const copy = (r) => (r ? JSON.parse(JSON.stringify(r)) : null);
    return {
      begin, mark, end, summary, text, make, STAGES, hostOf,
      debugOn, debug: (v) => { forced = v == null ? null : !!v; return debugOn(); }, live, fail, metrics, pathHash, SRCS,
      aggregate: (recs) => aggregate(recs || list()),
      exportJson(recs) {
        const l = (recs || list()).filter((r) => r && Array.isArray(r.st));
        return JSON.stringify({v: 1, app: 'web', at: wall(), debug: debugOn(), records: l.map(redact), aggregate: aggregate(l)}, null, 1);
      },
      download() {
        try {
          const a = root.document.createElement('a');
          a.href = root.URL.createObjectURL(new root.Blob([this.exportJson()], {type: 'application/json'}));
          a.download = 'telenova-perf.json';
          root.document.body.appendChild(a); a.click(); a.remove();
          return true;
        } catch (e) { return false; }
      },
      current: () => copy(cur),
      last: (n) => { const l = list().slice(-(n > 0 ? n : 1)).reverse().map(copy); return n > 0 ? l : (l[0] || null); },
      clear: () => { ring = []; cur = null; keep(); },
    };
  }

  const P = make();
  root.TNPerf = P;
  if (typeof module !== 'undefined' && module.exports) module.exports = P;
})(typeof window !== 'undefined' ? window : typeof self !== 'undefined' ? self : globalThis);
