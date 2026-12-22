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
  // 11.6.0: the number of a match = its first group that matched (season / epOnly have one group per form: Hebrew, Russian)
  const grp = (m) => { for (let i = 1; i < m.length; i++) if (m[i] != null) return m[i]; return null; };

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
  // the season one folder name (or file name) states: a number, null = none or several ("S01-S05", "Season 1 + OVA")
  function seasons(text) {
    const rx = RXG.season, out = [];
    rx.lastIndex = 0;
    // 11.6.0: the number of any form (English, 'עונה 2', '2 сезон'), not only the first three groups
    for (let m = rx.exec(text); m; m = rx.exec(text)) { const n = int(grp(m)); if (!has(out, n)) out.push(n); }
    return out;
  }
  function dirSeason(dir) {                             // the nearest folder that states one; a Specials / OVA folder is season 0
    const L = dir.split('/').reverse();
    for (let i = 0; i < L.length; i++) {
      if (RX.seasonSpan.test(L[i])) continue;
      const s = seasons(L[i]), sp = RX.specialDir.test(L[i]) && !RX.dirMix.test(L[i]);
      if (s.length === 1 && !sp) return s[0];
      if (!s.length && sp) return 0;
    }
    return null;
  }
  // the episodes of 'S01E01-S01E02' / '1x01-1x02': the rest after the first one counts only inside the same season
  function epsOf(s, e, rest) {
    rest = String(rest || '');
    const rx = RXG.tailSeason;
    rx.lastIndex = 0;
    for (let m = rx.exec(rest); m; m = rx.exec(rest)) if (int(first(m[1], m[2])) !== s) return [e];
    return spread([e].concat((rest.replace(RXG.tailSeason, ' ').match(RXG.num) || []).map(int)));
  }
  // what stands before the episode number, without groups and quality words: equal for two copies of one episode
  const headOf = (text) => (text.replace(RXG.bracket, ' ').toLowerCase().match(RXG.word) || []).filter((w) => !RX.tag.test(w)).join(' ');
  function parseName(path) {
    const p = String(path || '').replace(/\\/g, '/');
    const cut = p.lastIndexOf('/');
    const base = p.slice(cut + 1), dir = cut >= 0 ? p.slice(0, cut) : '';
    const stem = base.replace(RX.video, '');
    const out = {s: null, eps: [], abs: null, date: '', years: all('year', stem), res: null, video: RX.video.test(base), junk: RX.junk.test(p), dirS: null};
    out.head = '';
    if (!out.years.length) out.years = all('year', dir.slice(dir.lastIndexOf('/') + 1));
    out.dirS = first(seasons(stem)[0], dirSeason(dir));   // a season the file name states beside the number wins
    const head = (text, m) => { out.head = headOf(dir + '/' + text.slice(0, m.index)); };
    const spm = RX.special.exec(stem), long = RX.epLong.exec(stem);
    const epm = RX.epOnly.exec(stem) || (long && !notEp(int(long[1])) ? long : null);
    let m = RX.sxe.exec(stem);
    if (m) {
      out.s = int(m[1]);
      out.eps = epsOf(out.s, int(m[2]), m[3]);
    } else if ((m = RX.nxn.exec(stem))) {
      out.s = int(m[1]); out.eps = epsOf(out.s, int(m[2]), m[3]);
    } else if (spm && !(epm && epm.index < spm.index)) {  // an OVA or a special with its number
      out.s = 0; out.dirS = 0; out.eps = [int(spm[1])];
    } else if (epm) {
      // 11.6.0: 'פרק 3' / '3 серия' / 'ע2 פ3' give their own group (they were pack_no_match)
      out.s = out.dirS; out.eps = [int(grp(epm))]; head(stem, epm);
    } else {
      const bare = stem.replace(RXG.season, ' '), rx = RXG.abs;
      rx.lastIndex = 0;
      for (m = rx.exec(bare); m; m = rx.exec(bare)) {
        if (notEp(int(m[1]))) continue;
        out.abs = int(m[1]); head(bare, m); break;
      }
    }
    m = RX.date.exec(stem);
    if (m) { out.date = m[1] + '-' + m[2] + '-' + m[3]; out.abs = null; }       // a dated name: its day / month are not an episode number
    m = RX.res.exec(stem);
    if (m) out.res = int(m[1]); else if (RX.uhd.test(stem)) out.res = 2160;
    return out;
  }
  const notEp = (n) => has(M.absSkip, n) || (n >= M.yearMin && n <= M.yearMax);
  // how a parsed file relates to the wanted episode: 'date' | 'episode' | 'abs' | 'absnum' (the absolute number inside a
  // season folder) | 'noseason' | 'maybe' (right only if the list itself points at it) | 'other' | ''
  function kindOf(P, W) {
    if (W.date && P.date === W.date) return 'date';
    if (P.eps.length) {
      const isAbs = P.s == null && W.abs != null && has(P.eps, W.abs);
      if (W.e == null) return isAbs ? 'abs' : '';
      if (P.s === W.s && has(P.eps, W.e)) return 'episode';
      if (P.s != null) return 'other';
      if (W.s === 0) return 'maybe';                    // a special is never a file that says no season
      if (isAbs) return 'abs';
      if (has(P.eps, W.e)) return 'noseason';
      return W.abs == null && W.s > 1 && P.eps[0] > W.e ? 'maybe' : 'other';   // may be an absolute number nobody told us
    }
    const D = P.dirS;
    if (D != null && W.s != null && D !== W.s && !P.date) return D === 1 && P.abs != null && P.abs === W.abs ? 'absnum' : 'other';
    if (P.abs == null) return '';
    if (W.s === 0 && D == null) return 'maybe';
    if (D != null && D === W.s && P.abs === W.e) return 'abs';
    if (W.abs != null) return P.abs !== W.abs ? '' : D == null ? 'abs' : 'absnum';
    return D == null && W.s === 1 && P.abs === W.e ? 'abs' : '';
  }
  const isEpisode = (W) => W.e != null || W.abs != null || !!W.date;
  const isEpisodeWant = (want) => isEpisode(wantOf(want));
  const isFilm = (want) => { const W = wantOf(want); return W.movie && W.year != null; };   // a film whose year is known: a collection can be told apart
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
      if (W.year != null) { const y = cand.filter((f) => has(f.P.years, W.year)); if (y.length) { pool = y; why = 'movie_year'; } else if (W.movie) {   // several films, none of that year (one year off is the same film when only one is): no guess
        const told = cand.filter((f) => f.P.years.length), near = told.filter((f) => f.P.years.some((n) => Math.abs(n - W.year) === 1));
        if (told.some((f) => f.P.years.join() !== told[0].P.years.join())) {
          if (near.length !== 1) return {error: 'pack_no_match', why: 'movie_year'};
          pool = near; why = 'movie_year';
        }
      } }
      return ok(pool.slice().sort(bigger)[0], why);
    }
    let hintOpen = false, maybe = false;
    if (hinted) {
      const k = kindOf(hinted.P, W);
      if (k === 'other') return {error: 'file_mismatch', why: 'hint'};
      if (k && k !== 'maybe') return ok(hinted, 'hint');
      hintOpen = true; maybe = !!k;
    }
    const tiers = ['date', 'episode', 'abs', 'absnum', 'noseason'];
    for (let t = 0; t < tiers.length; t++) {
      if (maybe && tiers[t] === 'absnum') return ok(hinted, 'hint');
      const hits = cand.filter((f) => kindOf(f.P, W) === tiers[t]);
      if (hits.length) {
        // no season said and the files are not copies of one episode ('Show - 05' and 'Show II - 05'): no guess
        const loose = t >= tiers.indexOf('abs') ? hits.filter((f) => f.P.s == null && f.P.dirS == null) : [];
        if (loose.some((f) => f.P.head !== loose[0].P.head)) return {error: 'pack_no_match', why: 'ambiguous'};
        hits.sort((a, b) => ((W.res != null && a.P.res === W.res ? 0 : 1) - (W.res != null && b.P.res === W.res ? 0 : 1)) || bigger(a, b));
        return ok(hits[0], tiers[t]);
      }
    }
    if (hintOpen && !vids.filter((f) => f.P.eps.length || f.P.date).length) return ok(hinted, 'hint_unparsed');
    if (cand.length === 1) return has(['other', 'maybe'], kindOf(cand[0].P, W)) ? {error: 'file_mismatch', why: 'single'} : ok(cand[0], 'single');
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

  // ---------------------------------------------------------------- rank (pure; P10: the merged list, flag rank_v10)
  // a row that will not play smoothly (slow, noplay, a file above the whole line) or may be another title (doubt) is
  // never "playable now". avail held = a Telegram file not tested yet, hint = an index says cached, swarm = live torrent
  function rankOne(c, i, dev, prefs, net) {
    const reasons = [], add = (n, why) => { if (n) reasons.push(why); return n; };
    const avail = String(c.avail || 'unknown');
    const row = {key: String(first(c.key, i)), score: 0, reasons, i, lg: R.audioFirst.length, play: 0, av: 0, fit: 0, seeds: 0, size: Math.floor(Number(c.size) || 0)};
    const drop = (why) => { row.drop = why; return row; };
    if (has(R.availDrop, avail)) return drop('avail_' + avail);
    if (has(R.srcDrop, c.quality)) return drop('src_' + c.quality);
    if (has(R.memDrop, c.memory)) return drop('memory_' + c.memory);
    const seeds = int(c.seeders);
    const swarm = c.src === 'torrent' && (avail === 'unknown' || avail === 'uncached');
    if (swarm && seeds === 0) return drop('no_seeders');
    let s = 0;
    const bps = int(net.bps), secs = int(first(c.runtimeS, prefs.runtimeS)), line = bps != null && bps > 0 && secs != null && secs > 0 ? bps * secs : 0;
    const slow = !!c.slow || (line > 0 && row.size * 8 > line);
    if (has(R.playable, avail) && !slow && !c.noplay && !c.doubt) { row.play = 1; s += add(R.playableNow, 'playable_now'); }
    row.av = has(R.playable, avail) && !row.play ? 0 : R.avail[avail] != null ? R.avail[avail] : 0;
    s += add(row.av, 'avail_' + avail);
    if (c.doubt) s += add(R.doubt, 'doubt');
    if (slow) s += add(R.slow, 'slow_source');
    if (c.sick) s += add(R.sick, 'source_sick');
    if (c.tongue && R.tongue[c.tongue] != null) s += add(R.tongue[c.tongue], 'tongue_' + c.tongue);
    const res = int(c.res), want = int(prefs.res), lad = R.resLadder;
    if (res != null && want != null && has(lad, res) && has(lad, want)) {
      const d = lad.indexOf(res) - lad.indexOf(want);
      const k = d === 0 ? 'exact' : d === -1 ? 'lower1' : d === 1 ? (dev.weak ? 'higher1Weak' : 'higher1') : 'other';
      row.fit = R.res[k];
      s += add(row.fit, 'res_' + k);
    }
    const video = dev.video || {}, audio = dev.audio || {}, cont = dev.containers || {};
    if (res != null && res >= 2160 && (dev.uhd === false || (video.hevc !== true && video.av1 !== true))) s += add(R.uhdNoHw, 'uhd_no_hw');
    if (R.src[c.quality] != null) s += add(R.src[c.quality], 'src_' + c.quality);
    if (c.repack) s += add(R.repack, 'repack');
    if (c.proper) s += add(R.proper, 'proper');
    if (c.noplay) s += add(R.videoNo, 'video_no');
    else if (c.codec) {
      const v = video[c.codec];
      if (v === true) s += add(R.codecOk, 'codec_ok');
      else if (v === 'soft') s += add(R.codecSoft, 'codec_soft');
      else if (v === false) s += add(R.videoNo, 'video_no');
    }
    if (c.container && (cont[c.container] === false || cont[c.container] === 'soft')) s += add(R.containerSoft, 'container_soft');
    if (c.audio && audio[c.audio] === false) s += add(R.audioNo, 'audio_no');
    if ((c.langs || []).filter((l) => has(prefs.langs, l)).length) s += add(R.lang, 'lang');
    R.audioFirst.forEach((l, k) => { if (k < row.lg && has(c.langs, l)) row.lg = k; });   // settles a draw only
    if ((c.subs || []).filter((l) => has(prefs.subLangs, l)).length) s += add(R.subs, 'subs');
    if (swarm && seeds != null) {
      let pts = 0;
      R.seedSteps.forEach((st) => { if (seeds >= st[0]) pts = st[1]; });
      row.seeds = seeds;
      s += add(pts, 'seeders');
    }
    if (line > 0 && row.size * 8 * 100 > line * R.lineSharePct) s += add(R.sizeOverLine, 'size_over_line');
    if (c.memory === 'good') s += add(R.memGood, 'memory_good');
    if (c.upscaled) s += add(R.upscaled, 'upscaled');
    row.score = s;
    return row;
  }
  function rank(cands, device, prefs, net) {
    const rows = (cands || []).map((c, i) => rankOne(c || {}, i, device || {}, prefs || {}, net || {}));
    rows.sort((a, b) => ((a.drop ? 1 : 0) - (b.drop ? 1 : 0)) || (b.score - a.score) || (a.lg - b.lg) || (b.play - a.play) || (b.av - a.av) || (b.fit - a.fit) || (b.seeds - a.seeds) || (b.size - a.size) || (a.i - b.i));
    return rows.map((r) => (r.drop ? {key: r.key, score: 0, reasons: [], drop: r.drop} : {key: r.key, score: r.score, reasons: r.reasons}));
  }
  // the words of a row's reasons: how it starts, then what speaks against it (at most one), else "played here before"
  function whyText(reasons, lang) {
    const got = (l) => l.filter((k) => has(reasons, k))[0];
    return [got(R.textGood), got(R.textBad) || got(['memory_good'])].filter(Boolean).map((k) => R.text[k][lang] || R.text[k].en);
  }

  // ---------------------------------------------------------------- V10 P3: the Real-Debrid state machine (no I/O)
  // One machine for an info-hash row, an add-on's [RD+] row, a torrent through RD and a pasted magnet.
  //   rdStart(inp, now)  -> [state, action]      rdStep(state, event) -> [state, action]
  //   inp    {hash, have: {id} | null (a torrent of this hash already 'downloaded' in the account / the journal),
  //           want, hint: {fileId, fileIdx, fileName}, cut (default true: give up 'not cached' at the cuts of linkspec.rd;
  //           false = the viewer waits for the download, at most maxWaitMs), noAdd (never add a magnet), noSelect (never
  //           choose a file: a pre-check), wantUrl (default true; false stops before unrestrict)}
  //   action {do: 'add'} | {do: 'info', id} | {do: 'select', id, files} | {do: 'wait', ms, status, progress} |
  //          {do: 'unrestrict', link} | {do: 'done', id, link, url, name, file, via: added | owned, mine} |
  //          {do: 'fail', error (the one error list), why, id, del (the torrent this run added must be deleted),
  //           dead? (the link itself is bad), pauseMs? (rd_rate: no request for that long), q?, progress?}
  //   event  {ok: the answer, now} | {err: {rdCode, status} or {code}, now} | {tick: 1, now} (a wait ended) | {abort: 1, now}
  // The caller does the requests (rdDrive below) and writes its journal when 'add' is answered, before anything else.
  const C = SPEC.rd || {};
  const LINK_GONE = ['rd_dead', 'http_404', 'http_expired'];
  function rdFail(st, error, why, extra) {
    st.ph = 'end';
    const a = {do: 'fail', error, why: why || '', id: st.id, del: st.mine};
    if (error === 'rd_rate') a.pauseMs = C.ratePauseMs;
    Object.keys(extra || {}).forEach((k) => { a[k] = extra[k]; });
    return [st, a];
  }
  function rdAdd(st) {
    if (st.noAdd) return rdFail(st, 'error', 'noadd');
    st.ph = 'add'; st.id = ''; st.mine = false; st.via = 'added';
    return [st, {do: 'add'}];
  }
  function rdStart(inp, now) {
    inp = inp || {};
    const st = {ph: 'new', hash: String(inp.hash || '').toLowerCase(), id: '', mine: false, t0: now, tSel: 0, sel: false, n: 0, want: inp.want || {}, hint: inp.hint || {},
      cut: inp.cut !== false, maxWaitMs: int(inp.maxWaitMs) || C.maxWaitMs, noAdd: !!inp.noAdd, noSelect: !!inp.noSelect, wantUrl: inp.wantUrl !== false, link: '', name: '', via: 'added'};
    if (inp.have && inp.have.id != null && inp.have.id !== '') {
      st.ph = 'have'; st.id = String(inp.have.id); st.via = 'owned';
      return [st, {do: 'info', id: st.id}];
    }
    return rdAdd(st);
  }
  // the link of the wanted file among the chosen ones -> {link, name} | {error, why} | {reselect: true}
  function rdLink(st, info) {
    const files = Array.isArray(info.files) ? info.files : [], links = Array.isArray(info.links) ? info.links : [];
    const sel = files.filter((f) => f && f.selected);
    if (!links.length) return {error: 'rd_dead', why: 'nofile'};
    // one link for several chosen files (an archive) names no file: never a guess
    if (links.length !== sel.length) return sel.length > 1 ? {reselect: true} : {link: String(links[0]), name: sel.length ? String(sel[0].path || '') : ''};
    // the row's hint (id / index) counts over ALL files of the torrent, so the choice is made there and then looked up
    const H = st.hint, exact = H.fileId != null || H.fileIdx != null || !!H.fileName || isEpisodeWant(st.want);
    let m = matchFile(files, st.want, H);
    if (!m.error) {
      for (let k = 0; k < sel.length; k++) if (sel[k] === files[m.index]) return {link: String(links[k]), name: m.name};
      if (exact || m.why === 'movie_year') return {reselect: true};   // a collection where its owner chose another film
    } else if (exact || m.why === 'movie_year') return {error: m.error, why: m.why || ''};
    m = matchFile(sel, st.want, {});                        // a film without a hint: the file its owner chose
    return m.error ? {error: m.error, why: m.why || ''} : {link: String(links[m.index]), name: m.name};
  }
  function rdGo(st, L) {
    st.link = L.link;
    if (L.name) st.name = L.name;
    if (!st.wantUrl) { st.ph = 'end'; return [st, {do: 'done', id: st.id, link: st.link, url: '', name: st.name, file: null, via: st.via, mine: st.mine}]; }
    st.ph = 'unres';
    return [st, {do: 'unrestrict', link: st.link}];
  }
  function rdInfo(st, info, now) {
    info = info || {};
    const s = String(info.status || '');
    if (s === 'downloaded') {
      const L = rdLink(st, info);
      if (L.link) return rdGo(st, L);
      if (L.reselect) return st.ph === 'have' ? rdAdd(st) : rdFail(st, 'file_mismatch', 'selected');
      return rdFail(st, L.error, L.why, L.error === 'rd_dead' ? {dead: true} : null);
    }
    if (st.ph === 'have') return rdAdd(st);                 // the account's copy is not ready after all
    if (statusError(s) === 'rd_dead') return rdFail(st, 'rd_dead', s, {dead: true});
    if (st.noSelect) return rdFail(st, 'error', 'pending');
    if (s === 'waiting_files_selection' && !st.sel) {
      const m = matchFile(info.files, st.want, st.hint);
      if (m.error) return rdFail(st, m.error, m.why || '');
      st.ph = 'select'; st.name = m.name;
      return [st, {do: 'select', id: st.id, files: String(m.fileId)}];
    }
    // not ready: before the file is chosen the clock runs from the add (deadCut), after it from the choice (uncachedCut)
    const lim = st.cut ? (st.sel ? C.uncachedCutMs : C.deadCutMs) : st.maxWaitMs;
    const spent = now - (st.cut && st.sel ? st.tSel : st.t0);
    const progress = int(info.progress) || 0;
    if (spent >= lim) return rdFail(st, st.cut ? 'rd_notcached' : 'timeout', s, {progress, q: s === 'queued'});
    let ms = st.n < C.pollMs.length ? C.pollMs[st.n] : (st.cut ? C.pollSteadyMs : C.waitPollMs);
    if (ms > lim - spent) ms = lim - spent;
    st.n++; st.ph = 'wait';
    return [st, {do: 'wait', ms, status: s, progress}];
  }
  function rdStep(st, ev) {
    ev = ev || {};
    if (st.ph === 'end') return [st, {do: 'fail', error: 'error', why: 'ended', id: st.id, del: false}];
    if (ev.abort) return rdFail(st, 'aborted', String(ev.why || ''));
    if (ev.err) {
      const code = String(ev.err.code || rdError(ev.err.rdCode, ev.err.status));
      // a kept torrent (or its link) that is not there any more: the magnet is added anew
      if (st.via === 'owned' && has(LINK_GONE, code)) return rdAdd(st);
      return rdFail(st, code, '', code === 'rd_removed' ? {dead: true} : null);
    }
    if (st.ph === 'add') {
      const id = ev.ok && ev.ok.id;
      if (id == null || id === '') return rdFail(st, 'error', 'add');
      st.id = String(id); st.mine = true; st.t0 = ev.now; st.n = 0; st.ph = 'info';
      return [st, {do: 'info', id: st.id}];
    }
    if (st.ph === 'select') { st.sel = true; st.tSel = ev.now; st.n = 0; st.ph = 'poll'; return [st, {do: 'info', id: st.id}]; }
    if (st.ph === 'wait') { st.ph = 'poll'; return [st, {do: 'info', id: st.id}]; }
    if (st.ph === 'unres') {
      const u = ev.ok || {}, url = String(u.download || '');
      if (!url) return rdFail(st, 'rd_dead', 'no_link');
      st.ph = 'end';
      return [st, {do: 'done', id: st.id, link: st.link, url, name: st.name, file: {name: String(u.filename || ''), size: Math.floor(Number(u.filesize) || 0), mime: String(u.mimeType || '')}, via: st.via, mine: st.mine}];
    }
    return rdInfo(st, ev.ok, ev.now);
  }
  // the machine over a list of events -> every action it asked for (the shared vectors; no I/O)
  function rdRun(inp, t0, events) {
    let r = rdStart(inp, t0);
    const out = [r[1]];
    (events || []).forEach((ev) => { r = rdStep(r[0], ev); out.push(r[1]); });
    return out;
  }
  // the requests of one run. io = {call(action) -> Promise<answer> (throws {rdCode, status} | anything), sleep(ms), now(),
  // onAdd(id)?, onWait(action)? (false = the viewer left), aborted()?, errCode(e)? -> a code of the error list | '',
  // fatal(e)? -> true: not an answer of Real-Debrid (thrown on; the caller cleans up)} -> the last action (done | fail)
  async function rdDrive(io, inp) {
    let r = rdStart(inp, io.now());
    for (;;) {
      const act = r[1];
      if (act.do === 'done' || act.do === 'fail') return act;
      let ev;
      if (io.aborted && io.aborted()) ev = {abort: 1};
      else if (act.do === 'wait') {
        if (io.onWait && io.onWait(act) === false) ev = {abort: 1, why: 'closed'};
        else { await io.sleep(act.ms); ev = {tick: 1}; }
      } else {
        try {
          const d = await io.call(act);
          if (act.do === 'add' && d && d.id != null && d.id !== '' && io.onAdd) io.onAdd(String(d.id));
          ev = {ok: d || {}};
        } catch (e) {
          if (io.aborted && io.aborted()) ev = {abort: 1};
          else if (io.fatal && io.fatal(e)) throw e;
          else ev = {err: {code: (io.errCode && io.errCode(e)) || '', rdCode: e && e.rdCode, status: e && e.status}};
        }
      }
      ev.now = io.now();
      r = rdStep(r[0], ev);
    }
  }
  // the request budget of one device: bucketPerMin requests in a window. prio 'press' takes any that is left, 'pre' only
  // while more than bucketPrePct % is left, 'bg' while more than bucketBgPct %. b = {at, used}, changed in place
  function bucketTake(b, now, prio) {
    if (!(now - b.at < C.windowMs)) { b.at = now; b.used = 0; }
    const pct = prio === 'pre' ? C.bucketPrePct : prio === 'bg' ? C.bucketBgPct : 0;
    if ((C.bucketPerMin - b.used) * 100 <= C.bucketPerMin * pct) return false;
    b.used++;
    return true;
  }
  function bucketRun(ops) {
    const b = {at: 0, used: 0};
    return (ops || []).map((o) => bucketTake(b, o[0], o[1]));
  }

  const api = {SPEC, whyText, ERRORS: Object.keys(SPEC.errors), flag, wantOf, isEpisode: isEpisodeWant, isFilm, parseName, matchFile, hintCheck, sizeOk, rdError, statusError, errInfo, rank,
    rdStart, rdStep, rdRun, rdDrive, bucketTake, bucketRun};
  if (NODE) module.exports = api;
  else G.TNLink = api;
})(typeof self !== 'undefined' ? self : globalThis);
