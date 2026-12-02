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
(function (root) {
  'use strict';
  const RING = 20, LATE = 30000, MAX_STAGES = 60;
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
    const list = () => {
      if (!ring) { const l = load(); ring = Array.isArray(l) ? l.filter((r) => r && Array.isArray(r.st)).slice(-RING) : []; }
      return ring;
    };
    const keep = () => { try { save(list().slice(-RING)); } catch (e) { /* storage is full or closed: the record stays in memory */ } };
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
      add(cur, t0, 'click');
      return id;
    }
    // extra.id (the value begin() returned): a mark that belongs to an older start is dropped instead of landing on
    // the new one. A stage that arrives up to 30 s after end('playing') (resume_seek, subs_start) joins that record.
    function mark(stage, extra) {
      try {
        const want = extra && typeof extra === 'object' && typeof extra.id === 'string' && /^p\d+-/.test(extra.id) ? extra.id : '';
        if (cur) {
          if (want && want !== cur.id) return false;
          return add(cur, t0, stage, extra);
        }
        const l = list(), rec = l[l.length - 1];
        if (!rec || rec.out !== 'playing' || !lateEnd || now() - lateEnd > LATE || (want && want !== rec.id)) return false;
        if (!add(rec, lateT0, stage, extra)) return false;
        keep();
        return true;
      } catch (e) { return false; }
    }
    function end(outcome) {
      if (!cur) return null;
      const rec = cur;
      cur = null;
      rec.out = OUTCOMES.indexOf(outcome) >= 0 ? outcome : 'closed';
      rec.ms = Math.max(0, Math.round(now() - t0));
      lateT0 = t0; lateEnd = now();
      const l = list();
      l.push(rec);
      while (l.length > RING) l.shift();
      keep();
      return rec;
    }
    const copy = (r) => (r ? JSON.parse(JSON.stringify(r)) : null);
    return {
      begin, mark, end, summary, text, make, STAGES, hostOf,
      current: () => copy(cur),
      last: (n) => { const l = list().slice(-(n > 0 ? n : 1)).reverse().map(copy); return n > 0 ? l : (l[0] || null); },
      clear: () => { ring = []; cur = null; keep(); },
    };
  }

  const P = make();
  root.TNPerf = P;
  if (typeof module !== 'undefined' && module.exports) module.exports = P;
})(typeof window !== 'undefined' ? window : typeof self !== 'undefined' ? self : globalThis);
