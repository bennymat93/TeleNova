'use strict';
// 11.18.1 (owner, 31/12): "an AI mechanism that really checks each link". The file's first bytes (sources.js testRow:
// sound tracks, Hebrew subtitle track, does it play here) answer what a file IS; what a name cannot prove - that this
// file is the requested film / episode and not a namesake, a remake, a trailer, another season - is asked here, in ONE
// short AI call per search for the rows whose name does not already settle it (sources.js sureOf), and remembered on
// this device for 30 days, so the same link is never asked again (fast and cheap: one batch, cache first).
//
// API (self.TNLinkAI; require()-able in node):
//   key(q)                      the requested title as one string (type, ids, names, year, season, episode)
//   mark(rows, q)               writes the kept verdicts on the rows: r.ai = true (the requested video) | false (not it)
//   ask(rows, q, done)          the rows nothing is known about yet (at most MAX), in one call after a short pause;
//                               done() when verdicts came (the sheet redraws). Without an AI key: nothing happens.
//   prompt(q, items) / parse(text, n)   pure, tested in node
// A verdict counts only when the AI is sure (conf >= SURE). A link the AI calls "not it" never takes a first place; it
// is not hidden (the AI may be wrong, the viewer still sees it under the others).
(function (G) {
  if (G.TNLinkAI) { if (typeof module !== 'undefined' && module.exports) module.exports = G.TNLinkAI; return; }
  const STORE = 'bn_linkai', KEEP_MS = 30 * 864e5, MAX_KEPT = 3000, MAX = 24, SURE = 0.85, WAIT = 700, VER = 1;

  const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  function key(q) {
    q = q || {};
    return [VER, q.type || (q.season != null ? 'tv' : 'movie'), q.imdb || '', q.tmdb || q.id || '', norm(q.title).toLowerCase(), q.year || '',
      q.season != null ? q.season : '', q.episode != null ? q.episode : ''].join('|');
  }
  const label = (r) => norm(String((r && (r.file || r.label)) || '').split(/\r?\n/)[0]).slice(0, 220);
  const rowId = (q, r) => key(q) + '#' + label(r) + '#' + (Number(r && r.size) || 0) + '#' + norm(r && r.dur);

  // ------------------------------------------------------------ pure: the question and the answer
  function prompt(q, items) {
    q = q || {};
    const tv = q.type === 'tv' || q.season != null;
    const want = [norm(q.title), q.original && norm(q.original) !== norm(q.title) ? '(' + norm(q.original) + ')' : '', q.year ? String(q.year) : '',
      tv && q.season != null ? 'season ' + q.season + (q.episode != null ? ' episode ' + q.episode : '') : '',
      (Number(q.runtime) || 0) > 0 ? 'about ' + q.runtime + ' min' : ''].filter(Boolean).join(', ');
    const alts = (q.alts || []).filter(Boolean).slice(0, 6).map(norm);
    const system = 'You check video file names for a home video app. For each numbered file decide whether it is the full ' +
      (tv ? 'episode' : 'film') + ' the viewer asked for: the same title (in any language or transliteration), the same release year for a film ' +
      '(a remake or a namesake from another year is NOT it), the same season and episode for a series, and the whole work - not a trailer, ' +
      'teaser, clip, scene, review, making-of, sample, soundtrack, or a pack of other episodes. A length far from the expected one counts against it. ' +
      'Answer with JSON only: {"r":[{"i":<number>,"same":true|false,"conf":<0..1>}]}, one entry per file. Use conf >= 0.85 only when the name ' +
      'leaves no real doubt; otherwise give a lower conf.';
    const user = 'Asked for: ' + want + (alts.length ? '\nOther names: ' + alts.join(' | ') : '') + '\nFiles:\n' +
      items.map((x, i) => (i + 1) + '. ' + x.name + (x.dur ? ' [length ' + x.dur + ']' : '') + (x.size ? ' [' + x.size + ']' : '')).join('\n');
    return {system, user};
  }
  function parse(text, n) {
    const out = new Array(n).fill(null);
    let j = null;
    const s = String(text || ''), a = s.indexOf('{'), b = s.lastIndexOf('}');
    try { j = JSON.parse(a >= 0 && b > a ? s.slice(a, b + 1) : s); } catch (e) { return out; }
    const list = Array.isArray(j) ? j : j && Array.isArray(j.r) ? j.r : [];
    for (const x of list) {
      const i = Math.round(Number(x && x.i)) - 1, c = Number(x && x.conf);
      if (!(i >= 0 && i < n) || typeof x.same !== 'boolean' || !(c >= 0 && c <= 1)) continue;
      out[i] = c >= SURE ? x.same : null;      // only a sure answer is kept as a verdict
    }
    return out;
  }
  const sizeText = (b) => { b = Number(b) || 0; return b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : b >= 1048576 ? Math.round(b / 1048576) + ' MB' : ''; };

  // ------------------------------------------------------------ the kept verdicts (this device only)
  let kept = null;
  function store() { try { return G.localStorage || null; } catch (e) { return null; } }
  function load() {
    if (kept) return kept;
    kept = {};
    const s = store();
    try { const v = s && JSON.parse(s.getItem(STORE) || '{}'); if (v && typeof v === 'object') kept = v; } catch (e) { kept = {}; }
    return kept;
  }
  function save() {
    const s = store(), now = Date.now();
    if (!s || !kept) return;
    let ks = Object.keys(kept).filter((k) => now - (kept[k][1] || 0) < KEEP_MS);
    if (ks.length > MAX_KEPT) ks = ks.sort((x, y) => kept[y][1] - kept[x][1]).slice(0, MAX_KEPT);
    const o = {}; ks.forEach((k) => { o[k] = kept[k]; }); kept = o;
    try { s.setItem(STORE, JSON.stringify(o)); } catch (e) { /* full: kept for this visit only */ }
  }
  function mark(rows, q) {
    const k = load(), now = Date.now();
    for (const r of rows || []) {
      if (!r || r.ai != null) continue;
      const v = k[rowId(q, r)];
      if (v && now - (v[1] || 0) < KEEP_MS && typeof v[0] === 'boolean') r.ai = v[0];
    }
  }

  // ------------------------------------------------------------ asking (one batch per search, after a short pause)
  const asked = new Set();
  let timer = 0, pend = null;
  function ask(rows, q, done) {
    const AI = G.TNAI || (G.TN && G.TN.AI);
    if (!AI || !AI.keys || !AI.keys().any || !q || !norm(q.title)) return false;
    mark(rows, q);
    const want = (rows || []).filter((r) => r && r.ai == null && r.sure !== true && label(r) && !asked.has(rowId(q, r)));
    if (!want.length) return false;
    pend = {rows: want, q, done};
    if (!timer) timer = setTimeout(run, WAIT);
    return true;
  }
  async function run() {
    timer = 0;
    const p = pend; pend = null;
    if (!p) return;
    const AI = G.TNAI || (G.TN && G.TN.AI), seen = new Set(), batch = [];
    for (const r of p.rows) { const id = rowId(p.q, r); if (seen.has(id) || asked.has(id)) continue; seen.add(id); batch.push([id, r]); if (batch.length >= MAX) break; }
    if (!batch.length) return;
    batch.forEach((x) => asked.add(x[0]));
    const items = batch.map((x) => ({name: label(x[1]), dur: norm(x[1].dur), size: sizeText(x[1].size)}));
    let res = null;
    try {
      const pr = prompt(p.q, items);
      const a = await AI.text({system: pr.system, user: pr.user, json: true, fast: true, maxTokens: 900, timeout: 15000});
      res = parse(a && a.text, items.length);
    } catch (e) { batch.forEach((x) => asked.delete(x[0])); return; }      // no answer: asked again next time
    const k = load(), now = Date.now();
    let any = false;
    batch.forEach((x, i) => {
      const v = res[i];
      if (v == null) return;
      k[x[0]] = [v, now];
      for (const r of p.rows) if (rowId(p.q, r) === x[0]) r.ai = v;
      any = true;
    });
    if (any) { save(); try { p.done && p.done(); } catch (e) { /* the sheet is gone */ } }
  }

  const api = {key, mark, ask, prompt, parse, rowId, SURE, MAX, _reset: () => { kept = null; asked.clear(); pend = null; if (timer) clearTimeout(timer); timer = 0; }};
  G.TNLinkAI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
