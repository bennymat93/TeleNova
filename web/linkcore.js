'use strict';
// web/linkcore.js - V10 P1: the link core, pure (no DOM, no storage, no network). Twin of
// src/plugin.video.telescope/resources/lib/linkcore.py; both read the same data (linkspec) and must give the same
// answers on src/qa/v10/linkcore/vectors/*.json (src/qa/web/t_linkcore.js, src/qa/t_linkcore.py).
//   flag(name, override)                 a linkspec flag; override true / false (or 'true' / 'false') wins
//   wantOf(q)                            {type, season, episode, ...} -> {s, e, abs, date, year, res}
//   parseName(path)                      -> {s, eps[], abs, date, years[], res, video, junk}
//   matchFile(files, want, hint)         -> {fileId, index, name, size, why} | {error: pack_no_match | file_mismatch, why?}
//                                        files: [{id?, path | name, bytes | size | length}], hint: {fileId?, fileIdx?, fileName?}
//                                        An episode request never gets "the largest file"; a request that names no
//                                        episode gets it only for one-episode torrents or when type is 'movie'.
//   isEpisode(want)                      does the request name an episode (number, absolute number or air date)
//   hintCheck(want, name)                '' | 'file_mismatch' (a row whose own file name is another episode; no I/O)
//   sizeOk(got, promised, caption)       P2P identity: 3 % for an exact size, 25 % for a caption size
//   rdError(code, httpStatus), statusError(rdStatus), errInfo(code) -> the one error list
//   rank(cands, device, prefs, net)      -> [{key, score, reasons[]}] best first; dropped rows last with {drop}
// No numbers of its own: every weight, limit and regex is in linkspec. Integer arithmetic only (same result in Python).
(function (G) {
  const NODE = typeof module === 'object' && module.exports;
  const SPEC = NODE ? require('./linkspec.js') : G.TNLinkSpec;
  if (!SPEC) return;
  const RX = {}, RXG = {};
  Object.keys(SPEC.rx).forEach((k) => { RX[k] = new RegExp(SPEC.rx[k], 'i'); RXG[k] = new RegExp(SPEC.rx[k], 'gi'); });
  const M = SPEC.match, R = SPEC.rank;
  const int = (v) => { if (v == null || v === '' || typeof v === 'boolean') return null; const n = parseInt(v, 10); return isNaN(n) ? null : n; };
  const first = (a, b) => (a != null ? a : b);
  const has = (list, v) => (list || []).indexOf(v) >= 0;

  function flag(name, override) {
    if (override === true || override === 'true' || override === 1 || override === '1') return true;
    if (override === false || override === 'false' || override === 0 || override === '0') return false;
    return !!(SPEC.flags && SPEC.flags[name]);
  }
  function wantOf(q) {
    q = q || {};
    const movie = q.type === 'movie';
    return {movie, s: movie ? null : int(first(q.s, q.season)), e: movie ? null : int(first(q.e, q.episode)), abs: movie ? null : int(q.abs),
      date: movie ? '' : String(q.date || ''), year: int(q.year), res: int(q.res)};
  }
  // every first-group number of a regex in a text
  function all(key, text) {
    const rx = RXG[key], out = [];
    rx.lastIndex = 0;
    for (let m = rx.exec(text); m; m = rx.exec(text)) { out.push(int(m[1])); if (m.index === rx.lastIndex) rx.lastIndex++; }
    return out;
  }
  function spread(nums) {
    const lo = nums[0], hi = nums[nums.length - 1], out = [];
    if (nums.length >= 2 && hi > lo && hi - lo <= M.rangeMax) { for (let n = lo; n <= hi; n++) out.push(n); return out; }
    nums.forEach((n) => { if (!has(out, n)) out.push(n); });
    return out;
  }
  function parseName(path) {
    const p = String(path || '').replace(/\\/g, '/');
    const cut = p.lastIndexOf('/');
    const base = p.slice(cut + 1), dir = cut >= 0 ? p.slice(0, cut) : '';
    const stem = base.replace(RX.video, '');
    const out = {s: null, eps: [], abs: null, date: '', years: all('year', stem), res: null, video: RX.video.test(base), junk: RX.junk.test(p), dirS: null};
    const d = RX.seasonDir.exec(dir.slice(dir.lastIndexOf('/') + 1));
    if (d) out.dirS = int(d[1]);
    let m = RX.sxe.exec(stem);
    if (m) {
      out.s = int(m[1]);
      out.eps = spread([int(m[2])].concat((String(m[3] || '').match(RXG.num) || []).map(int)));
    } else if ((m = RX.nxn.exec(stem))) {
      out.s = int(m[1]); out.eps = [int(m[2])];
    } else if ((m = RX.epOnly.exec(stem))) {
      out.s = out.dirS; out.eps = [int(m[1])];
    } else {
      const nums = all('abs', stem);
      for (let i = 0; i < nums.length; i++) {
        const n = nums[i];
        if (has(M.absSkip, n) || (n >= M.yearMin && n <= M.yearMax)) continue;
        out.abs = n; break;
      }
    }
    m = RX.date.exec(stem);
    if (m) { out.date = m[1] + '-' + m[2] + '-' + m[3]; out.abs = null; }       // a dated name: its day / month are not an episode number
    m = RX.res.exec(stem);
    if (m) out.res = int(m[1]); else if (RX.uhd.test(stem)) out.res = 2160;
    return out;
  }
  // how a parsed file relates to the wanted episode: 'date' | 'episode' | 'noseason' | 'abs' | 'other' | ''
  function kindOf(P, W) {
    if (W.date && P.date === W.date) return 'date';
    if (P.eps.length) {
      if (W.e != null && has(P.eps, W.e)) {
        if (P.s === W.s) return 'episode';
        if (P.s == null) return 'noseason';
      }
      return W.e != null ? 'other' : '';
    }
    if (P.abs != null) {
      if (W.abs != null) return P.abs === W.abs ? 'abs' : '';
      if (W.e != null && P.abs === W.e && (P.dirS == null ? W.s === 1 : P.dirS === W.s)) return 'abs';
    }
    return '';
  }
  const isEpisode = (W) => W.e != null || W.abs != null || !!W.date;
  const isEpisodeWant = (want) => isEpisode(wantOf(want));
  function hintCheck(want, name) {
    const W = wantOf(want);
    if (!isEpisode(W) || !name) return '';
    return kindOf(parseName(name), W) === 'other' ? 'file_mismatch' : '';
  }
  function matchFile(files, want, hint) {
    const W = wantOf(want), H = hint || {};
    const L = (Array.isArray(files) ? files : []).map((f, i) => {
      f = f || {};
      const path = String(first(f.path, first(f.name, '')));
      const size = Math.floor(Number(first(f.bytes, first(f.size, first(f.length, 0)))) || 0);
      return {i, id: f.id != null ? f.id : i, path, size, P: parseName(path)};
    });
    const vids = L.filter((f) => f.P.video);
    if (!vids.length) return {error: 'pack_no_match', why: 'no_video'};
    let total = 0;
    vids.forEach((f) => { total += f.size; });
    let cand = vids.filter((f) => !f.P.junk && (f.size === 0 || f.size >= M.minBytes || total < M.smallTotalBytes));
    if (!cand.length) cand = vids;
    const ok = (f, why) => ({fileId: f.id, index: f.i, name: f.path, size: f.size, why});
    const bigger = (a, b) => (b.size - a.size) || (a.i - b.i);
    let hinted = null;
    const hid = int(H.fileId), hix = int(H.fileIdx), hname = String(H.fileName || '').toLowerCase();
    if (hid != null) hinted = vids.filter((f) => f.id === hid)[0] || null;
    if (!hinted && hix != null && hix >= 0) hinted = vids.filter((f) => f.i === hix)[0] || null;
    if (!hinted && hname) hinted = vids.filter((f) => { const p = f.path.replace(/\\/g, '/').toLowerCase(); return p === hname || p.slice(-(hname.length + 1)) === '/' + hname; })[0] || null;
    if (!isEpisode(W)) {
      if (hinted) return ok(hinted, 'hint');
      if (!W.movie) {                                   // nobody said which episode and the pack holds several: no guess
        const seen = [];
        cand.forEach((f) => f.P.eps.forEach((e) => { const k = f.P.s + 'x' + e; if (!has(seen, k)) seen.push(k); }));
        if (seen.length >= 2) return {error: 'pack_no_match', why: 'ambiguous'};
      }
      let pool = cand, why = 'largest';
      if (W.year != null) { const y = cand.filter((f) => has(f.P.years, W.year)); if (y.length) { pool = y; why = 'movie_year'; } }
      return ok(pool.slice().sort(bigger)[0], why);
    }
    let hintOpen = false;
    if (hinted) {
      const k = kindOf(hinted.P, W);
      if (k === 'other') return {error: 'file_mismatch', why: 'hint'};
      if (k) return ok(hinted, 'hint');
      hintOpen = true;
    }
    const tiers = ['date', 'episode', 'abs', 'noseason'];
    for (let t = 0; t < tiers.length; t++) {
      const hits = cand.filter((f) => kindOf(f.P, W) === tiers[t]);
      if (hits.length) {
        hits.sort((a, b) => ((W.res != null && a.P.res === W.res ? 0 : 1) - (W.res != null && b.P.res === W.res ? 0 : 1)) || bigger(a, b));
        return ok(hits[0], tiers[t]);
      }
    }
    if (hintOpen && !vids.filter((f) => f.P.eps.length || f.P.date).length) return ok(hinted, 'hint_unparsed');
    if (cand.length === 1) return kindOf(cand[0].P, W) === 'other' ? {error: 'file_mismatch', why: 'single'} : ok(cand[0], 'single');
    return {error: 'pack_no_match'};
  }
  function sizeOk(got, promised, caption) {
    got = Math.floor(Number(got) || 0); promised = Math.floor(Number(promised) || 0);
    if (got <= 0 || promised <= 0) return true;
    return Math.abs(got - promised) * 100 <= promised * (caption ? M.sizeTolCaptionPct : M.sizeTolPct);
  }

  // ---------------------------------------------------------------- the one error list
  function rdError(code, httpStatus) {
    return SPEC.rdCodes[String(int(code))] || SPEC.httpStatus[String(int(httpStatus))] || 'error';
  }
  const statusError = (st) => (st === 'downloaded' ? '' : SPEC.rdStatus[String(st || '')] || 'error');
  function errInfo(code) {
    code = String(code || 'error');
    const e = SPEC.errors[code] || (code.indexOf('timeout_') === 0 ? SPEC.errors.timeout : null);
    const k = e ? code : 'error';
    return {code: k, cls: (e || SPEC.errors.error).cls, next: (e || SPEC.errors.error).next};
  }

  // ---------------------------------------------------------------- rank (pure; wired in P10)
  function rankOne(c, i, dev, prefs, net) {
    const reasons = [], add = (n, why) => { if (n) reasons.push(why); return n; };
    const avail = String(c.avail || 'unknown');
    const row = {key: String(first(c.key, i)), score: 0, reasons, i, play: 0, av: 0, fit: 0, seeds: 0, size: Math.floor(Number(c.size) || 0)};
    const drop = (why) => { row.drop = why; return row; };
    if (has(R.availDrop, avail)) return drop('avail_' + avail);
    if (has(R.srcDrop, c.quality)) return drop('src_' + c.quality);
    if (has(R.memDrop, c.memory)) return drop('memory_' + c.memory);
    const seeds = int(c.seeders);
    const swarm = c.src === 'torrent' && (avail === 'unknown' || avail === 'uncached');
    if (swarm && seeds === 0) return drop('no_seeders');
    let s = 0;
    if (has(R.playable, avail)) { row.play = 1; s += add(R.playableNow, 'playable_now'); }
    row.av = R.avail[avail] != null ? R.avail[avail] : 0;
    s += add(row.av, 'avail_' + avail);
    const res = int(c.res), want = int(prefs.res), lad = R.resLadder;
    if (res != null && want != null && has(lad, res) && has(lad, want)) {
      const d = lad.indexOf(res) - lad.indexOf(want);
      const k = d === 0 ? 'exact' : d === -1 ? 'lower1' : d === 1 ? (dev.weak ? 'higher1Weak' : 'higher1') : 'other';
      row.fit = R.res[k];
      s += add(row.fit, 'res_' + k);
    }
    const video = dev.video || {}, audio = dev.audio || {}, cont = dev.containers || {};
    if (res != null && res >= 2160 && video.hevc !== true && video.av1 !== true) s += add(R.uhdNoHw, 'uhd_no_hw');
    if (R.src[c.quality] != null) s += add(R.src[c.quality], 'src_' + c.quality);
    if (c.repack) s += add(R.repack, 'repack');
    if (c.proper) s += add(R.proper, 'proper');
    if (c.codec) {
      const v = video[c.codec];
      if (v === true) s += add(R.codecOk, 'codec_ok');
      else if (v === 'soft') s += add(R.codecSoft, 'codec_soft');
      else if (v === false) s += add(R.videoNo, 'video_no');
    }
    if (c.container && (cont[c.container] === false || cont[c.container] === 'soft')) s += add(R.containerSoft, 'container_soft');
    if (c.audio && audio[c.audio] === false) s += add(R.audioNo, 'audio_no');
    if ((c.langs || []).filter((l) => has(prefs.langs, l)).length) s += add(R.lang, 'lang');
    if ((c.subs || []).filter((l) => has(prefs.subLangs, l)).length) s += add(R.subs, 'subs');
    if (swarm && seeds != null) {
      let pts = 0;
      R.seedSteps.forEach((st) => { if (seeds >= st[0]) pts = st[1]; });
      row.seeds = seeds;
      s += add(pts, 'seeders');
    }
    const bps = int(net.bps), secs = int(first(c.runtimeS, prefs.runtimeS));
    if (bps != null && bps > 0 && secs != null && secs > 0 && row.size * 8 * 100 > bps * secs * R.lineSharePct) s += add(R.sizeOverLine, 'size_over_line');
    if (c.memory === 'good') s += add(R.memGood, 'memory_good');
    if (c.upscaled) s += add(R.upscaled, 'upscaled');
    row.score = s;
    return row;
  }
  function rank(cands, device, prefs, net) {
    const rows = (cands || []).map((c, i) => rankOne(c || {}, i, device || {}, prefs || {}, net || {}));
    rows.sort((a, b) => ((a.drop ? 1 : 0) - (b.drop ? 1 : 0)) || (b.score - a.score) || (b.play - a.play) || (b.av - a.av) || (b.fit - a.fit) || (b.seeds - a.seeds) || (b.size - a.size) || (a.i - b.i));
    return rows.map((r) => (r.drop ? {key: r.key, score: 0, reasons: [], drop: r.drop} : {key: r.key, score: r.score, reasons: r.reasons}));
  }

  const api = {SPEC, ERRORS: Object.keys(SPEC.errors), flag, wantOf, isEpisode: isEpisodeWant, parseName, matchFile, hintCheck, sizeOk, rdError, statusError, errInfo, rank};
  if (NODE) module.exports = api;
  else G.TNLink = api;
})(typeof self !== 'undefined' ? self : globalThis);
