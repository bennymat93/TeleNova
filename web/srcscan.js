'use strict';
// TNSrcScan - the source check itself: asks a source, tests what may be tested, and returns a small stat for the model
// in srcstat.js. Everything from outside is passed in (no DOM, no storage), so the tests run it with mocks.
//   scan(src, ctx, P) -> stat (never throws)      P = the parsers of mysources.js
//   ctx = {fetchText, probe, signal, onStep, token, rdVerify, matcher, keysOf(type) -> Set of hashes other sources hold,
//          weak, bg, playing(), now, sleep, seed, budgetMs, gapMs, perHost, conc}
// Manners: one gate per host (few calls at a time, a pause between them), 429 / Retry-After obeyed, no magnet and no
// debrid link is ever requested, the check ends early on cancel, on playback and at its time budget (stat.partial).
(function (root) {
  const S = root.TNSrcStat || (typeof require === 'function' ? require('./srcstat.js') : null);
  const str = (v) => (v == null ? '' : String(v));
  const BUDGET = 150000, OWN_TITLES = 20, PAGES = 40, MAX_HOLD = 30000;
  const hostOf = (u) => { const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(str(u)); return m ? m[1].replace(/^[^@]*@/, '').toLowerCase() : ''; };
  const median = (l, q) => { const s = l.slice().sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * (q || 0.5)))] : null; };
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }

  // at most `per` calls to one host at a time, `gap` ms between two starts, hold() after a "slow down" answer
  function makeGate(o) {
    const hosts = {};
    const at = (u) => { const h = hostOf(u); return hosts[h] = hosts[h] || {busy: 0, next: 0, wait: []}; };
    return {
      async run(url, fn, stop) {
        const h = at(url);
        while (h.busy >= o.per) await new Promise((r) => h.wait.push(r));
        h.busy++;
        try {
          for (;;) {                                                       // a hold that came meanwhile counts too
            if (stop && stop()) return null;
            const ms = h.next - o.now();
            if (ms <= 0) break;
            await o.sleep(Math.min(ms, 500));
          }
          h.next = o.now() + o.gap;
          return await fn();
        } finally { h.busy--; const w = h.wait.shift(); if (w) w(); }
      },
      hold(url, ms) { const h = at(url); h.next = Math.max(h.next, o.now() + ms); },
    };
  }
  const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function pool(list, conc, fn, stop) {
    let i = 0, active = 0, most = 0;
    const next = async () => { while (i < list.length && !stop()) { const k = i++; active++; most = Math.max(most, active); try { await fn(list[k], k); } finally { active--; } } };
    await Promise.all(Array.from({length: Math.min(conc, list.length)}, next));
    return most;
  }

  // one JSON answer, asked again once when it did not come: {j, ms} | {none} (the add-on says: nothing) | {fail}
  async function ask(url, run) {
    for (let t = 0; t < 2; t++) {
      if (run.stop()) return {fail: true};
      let t0 = 0;
      try {
        const x = await run.gate.run(url, () => { t0 = run.now(); return run.ctx.fetchText(url, run.ctx); }, run.stop);
        if (x == null) return {fail: true};
        return {j: JSON.parse(x), ms: run.now() - t0};
      } catch (e) {
        const s = +(e && e.status) || 0;
        if (s === 404) return {none: true, ms: run.now() - t0};
        if (s === 429 || s === 503) {
          const ms = (+(e && e.retryAfter) || 5) * 1000;
          if (t || ms > MAX_HOLD) { run.limited = true; return {fail: true}; }
          run.gate.hold(url, ms);
        } else if (s >= 400 && s < 500) return {fail: true};
      }
    }
    return {fail: true};
  }

  // real tests; a timeout or a server error is judged only after a second try, made when the first round is over
  async function probeAll(rows, run, onOne) {
    const again = [], ctx = run.ctx;
    const why = (p) => (!p ? 'no_answer' : p.timeout ? 'timeout' : p.placeholder ? 'placeholder' : p.dns ? 'dns' : p.opaque ? 'cors' : p.error ? 'no_answer' : 'http_' + (+p.status || 0));
    const one = async (r, last) => {
      let p = null, t0 = run.now();
      try { p = await run.gate.run(r.url, () => { t0 = run.now(); return ctx.probe(r.url, ctx.signal, r.headers); }, run.stop); } catch (e) { p = {error: true}; }
      if (run.stop() && (!p || p.error || p.timeout)) return;              // cut off, not an answer
      let v = S.verdict(p);
      if (p && +p.status === 429) run.gate.hold(r.url, Math.min(MAX_HOLD, (+p.retryAfter || 5) * 1000));
      if (v === 'retry' && !last) { again.push(r); return; }
      if (v === 'retry') v = p.timeout || +p.status >= 500 || +p.status === 408 ? 'broken' : 'open';
      r.state = v; r.why = v === 'works' ? '' : why(p);
      if (v === 'works') run.ms.push(run.now() - t0);
      onOne(r);
    };
    run.most = await pool(rows, ctx.conc || 6, (r) => one(r, false), run.stop);
    await pool(again, ctx.conc || 6, (r) => one(r, true), run.stop);
  }

  // ------------------------------------------------------------------ Stremio add-ons
  const heightOf = (s) => { const m = /\b(2160|1080|720|576|480|360)[pi]\b/i.exec(s); return m ? +m[1] : /\b(4k|uhd)\b/i.test(s) ? 2160 : 0; };
  const kindOf = (t) => ({movie: 'movie', series: 'series', anime: 'series', tv: 'live', channel: 'live', radio: 'radio'})[t] || 'other';
  const rowOf = (s, P) => {
    const bh = s.behaviorHints || {}, title = str(s.title || s.description || s.name);
    const file = str(bh.filename) || title.split('\n').filter((l) => /\.(mkv|mp4|avi|m4v|ts|webm)\b/i.test(l)).pop() || '';
    const id = str(s.infoHash).toLowerCase() || (/[a-f0-9]{40}/i.exec(str(s.url)) || [''])[0].toLowerCase() || file.toLowerCase() || P.normUrl(s.url);
    return {url: s.url ? str(s.url) : P.magnetOf(s), label: str(s.name) + ' ' + str(bh.bingeGroup), name: title, file, key: hash(id)};
  };
  async function scanAddon(src, run, P, st) {
    const base = P.addonBase(src.url), ctx = run.ctx;
    const man = JSON.parse(await ctx.fetchText(base + '/manifest.json', ctx));
    const res = (man.resources || []).map((r) => (typeof r === 'string' ? {name: r} : r || {})).find((r) => r.name === 'stream');
    const types = (res && res.types) || man.types || [], pre = (res && res.idPrefixes) || man.idPrefixes || [];
    const takes = (p) => !pre.length || pre.some((x) => str(x).indexOf(p) === 0 || p.indexOf(str(x)) === 0);
    const cats = (man.catalogs || []).filter((c) => c && c.type && c.id);
    const can = (c, n) => (c.extra || []).some((e) => e && e.name === n) || (c.extraSupported || []).indexOf(n) >= 0;
    const open = cats.filter((c) => !(c.extra || []).some((e) => e && e.isRequired) && !(c.extraRequired || []).length);
    st.title = str(man.name).slice(0, 120);
    st.meta = {name: str(man.name).slice(0, 60), types: types.slice(0, 6).map(str), search: cats.some((c) => can(c, 'search'))};
    // the fixed set when the add-on takes imdb / Kitsu ids, else a random sample of its own catalogues
    const fixed = !!res && (takes('tt') || takes('kitsu:')) && (!types.length || ['movie', 'series', 'anime'].some((x) => types.indexOf(x) >= 0));
    const metas = new Map();
    let ended = !!open.length;
    const catalogs = async (until) => {
      const left = open.map((c) => ({c, skip: 0, done: false}));
      for (let pages = 0; left.some((x) => !x.done);) {
        for (const x of left.filter((y) => !y.done)) {
          if (run.stop() || run.limited || run.now() > until || pages++ >= PAGES) { ended = false; return; }
          const a = await ask(base + '/catalog/' + encodeURIComponent(x.c.type) + '/' + encodeURIComponent(x.c.id) + (x.skip ? '/skip=' + x.skip : '') + '.json', run);
          const l = (a.j && a.j.metas) || [], was = metas.size;
          if (a.fail) ended = false;
          l.forEach((m) => { if (m && m.id && !metas.has(str(m.id))) metas.set(str(m.id), {id: str(m.id), type: str(m.type || x.c.type), name: str(m.name)}); });
          x.skip += l.length;
          x.done = !l.length || !can(x.c, 'skip') || metas.size === was;
          ctx.onStep({phase: 'catalog', done: pages, found: metas.size});
        }
      }
    };
    if (!fixed) await catalogs(run.t0 + run.budget * (res ? 0.4 : 1));

    if (res && (fixed || metas.size)) {
      let titles;
      if (fixed) {
        titles = S.SET.map((x, i) => ({i, kind: S.kindAt(i), type: S.kindAt(i), id: takes('tt') ? x[0] : x[4] || '', name: x[1], year: x[2], known: ['il', 'ru', 'ko', 'zh', 'anime'].indexOf(x[3]) < 0}));
        titles.forEach((x) => {
          if (types.length && types.indexOf(x.type) < 0 && types.indexOf('anime') >= 0 && /^kitsu/.test(x.id)) x.type = 'anime';
          x.skip = !x.id || (types.length > 0 && types.indexOf(x.type) < 0) || (!!ctx.weak && x.i >= S.SET_WEAK);
        });
        st.set = S.SET_V;
      } else {
        titles = S.pick([...metas.values()].map((m) => Object.assign({kind: kindOf(m.type)}, m)), ctx.weak ? 8 : OWN_TITLES, run.seed).map((x, i) => Object.assign(x, {i}));
        st.ks = titles.map((x) => ({movie: 'm', series: 's', live: 'l', radio: 'r'})[x.kind] || 'o').join('');
      }
      const map = titles.map(() => '-'), todo = titles.filter((x) => !x.skip), all = [], per = [], ms = [], why = {};
      const count = (k) => { if (k) why[k] = (why[k] || 0) + 1; };
      let done = 0, fails = 0;
      await pool(todo, ctx.bg ? 1 : 3, async (ti) => {
        let id = ti.id;
        if (!fixed && ti.kind === 'series') {                              // an add-on's own show: its first real episode
          const m = await ask(base + '/meta/' + encodeURIComponent(ti.type) + '/' + encodeURIComponent(id) + '.json', run);
          const v = ((m.j && m.j.meta && m.j.meta.videos) || []).filter((x) => x && x.id && x.season !== 0);
          if (v.length) id = str(v[0].id); else if (/^tt\d+$/.test(id)) id += ':1:1';
        }
        const a = await ask(base + '/stream/' + encodeURIComponent(ti.type) + '/' + encodeURIComponent(id) + '.json', run);
        if (a.fail && (run.stop() || run.limited)) return;                 // cut off: not asked
        done++;
        if (a.fail) { map[ti.i] = 'x'; if (++fails >= 6) run.limited = true; return; }      // it stopped answering: leave it alone
        fails = 0;
        ms.push(a.ms);
        ti.rows = ((a.j && a.j.streams) || []).filter((s) => s && !(P.actionStream && P.actionStream(s)) && (s.url || /^[a-f0-9]{40}$/i.test(str(s.infoHash)))).map((s) => rowOf(s, P));
        map[ti.i] = ti.rows.length ? '1' : '0';
        if (ti.rows.length) per.push(ti.rows.length);
        ti.rows.forEach((r) => all.push(r));
        ctx.onStep({phase: 'titles', done, of: todo.length, found: per.length});
      }, () => run.stop() || run.limited);

      if (run.limited && !ms.length) { st.err = 'fetch'; return; }
      // settled by the label, then the debrid verifier, then at most two real tests per title
      const debrid = S.isDebrid(str(man.name) + ' ' + str(man.description) + ' ' + base, all), withRows = titles.filter((x) => x.rows && x.rows.length);
      withRows.forEach((x) => x.rows.forEach((r) => { const g = S.grade(r, {links: true, debrid}); if (g) { r.state = g.state; r.why = g.why; count(g.why); } }));
      if (ctx.rdVerify && debrid && !run.stop()) {
        const l = withRows.filter((x) => !x.rows.some((r) => r.state === 'ready')).map((x) => x.rows.find((r) => r.why === 'debrid' || r.why === 'uncached')).filter(Boolean);
        try {
          const v = l.length ? await ctx.rdVerify(l, ctx.signal) : null;
          l.forEach((r) => { const s = v && v.get(r.url); if (s && s.state === 'verified') { r.state = 'ready'; count('verified'); } });
        } catch (e) { /* stays not tested */ }
      }
      for (let turn = 0; turn < 2 && ctx.probe && !run.stop(); turn++) {
        const rows = withRows.filter((x) => !x.rows.some((r) => r.state === 'works')).map((x) => x.rows.find((r) => !r.state)).filter(Boolean);
        await probeAll(rows, run, (r) => count(r.why));
        rows.forEach((r) => { if (!r.state) r.state = 'open'; });
      }
      const q = {hd: 0, uhd: 0, of: 0}, lang = {en: 0, he: 0, ru: 0, of: 0}, M = ctx.matcher, wrong = [0, 0];
      withRows.forEach((x) => {
        const has = (s) => x.rows.some((r) => r.state === s);
        map[x.i] = has('works') ? '3' : has('ready') ? '2' : has('broken') && !has('open') ? 'b' : '1';
        const h = Math.max.apply(null, x.rows.map((r) => heightOf(r.label + ' ' + r.name + ' ' + r.file)));
        if (h) { q.of++; if (h >= 1080) q.hd++; if (h >= 2160) q.uhd++; }
        if (!M || !M.audioNames) return;
        const l = new Set();
        x.rows.forEach((r) => M.audioNames(r.name + '\n' + r.file).forEach((c) => l.add(c)));
        if (l.size) { lang.of++; ['en', 'he', 'ru'].forEach((c) => { if (l.has(c)) lang[c]++; }); }
        // is it the title that was asked for? only the file names of titles with one common English name can tell
        if (x.known && fixed) x.rows.filter((r) => r.file).slice(0, 20).forEach((r) => {
          const ep = /:(\d+):(\d+)$/.exec(x.id), c = {name: r.file, mime: 'video/mp4', parsed: M.parse(r.file), size: 0, duration: 0};
          const v = M.evaluate(c, ep ? {kind: 'episode', aliases: [x.name], season: +ep[1], episode: +ep[2], total_seasons: 2} : {kind: 'movie', aliases: [x.name], year: x.year});
          wrong[1]++;
          if (v[0] === 'reject' && ['offtopic', 'episode', 'year'].indexOf(M.rejectWhy(v[2])) >= 0) wrong[0]++;
        });
      });
      st.map = map.join(''); st.links = all.length; st.why = why;
      if (per.length) st.lpt = median(per);
      if (ms.length) { st.ms = median(ms); st.slow = median(ms, 0.9); }
      if (q.of * 2 >= per.length && q.of) st.q = q;                        // named for too few of them = unknown
      if (lang.of) st.lang = lang;
      if (wrong[1]) st.wrong = wrong;
      st._keys = {t: 'links', k: [...new Set(all.map((r) => r.key))].slice(0, 4000)};
      if (todo.some((x) => map[x.i] === '-') || run.stop()) st.partial = run.reason() || 'limit';
    } else if (res) st.err = 'fetch';                                      // own ids only, and no catalogue could be read
    else if (!metas.size) st.err = open.length ? 'fetch' : 'nosample';
    else st.mode = 'cat';
    if (fixed && !run.limited) await catalogs(Math.min(run.t0 + run.budget, run.now() + run.budget * 0.2));
    if (metas.size) { st.cat = {}; metas.forEach((m) => { const k = kindOf(m.type); st.cat[k] = (st.cat[k] || 0) + 1; }); if (!ended) st.more = true; }
  }

  // ------------------------------------------------------------------ media servers: exact totals from the server itself
  async function serverItems(src, ctx) {
    const base = src.url.replace(/\/+$/, ''), tok = ctx.token && ctx.token.token;
    if (!tok) return {unsupported: 'need_token'};
    const items = [], found = {}, uniq = {};
    let newest = 0;
    const H = {headers: src.type === 'plex' ? {'X-Plex-Token': tok, Accept: 'application/json'} : {'X-Emby-Token': tok}};
    const get = async (p) => JSON.parse(await ctx.fetchText(base + p, Object.assign({}, ctx, H)));
    if (src.type === 'plex') {
      const page = async (p) => (await get(p)).MediaContainer || {};
      for (const d of ((await page('/library/sections')).Directory || []).slice(0, 12)) {
        const kind = ({movie: 'movie', show: 'series', artist: 'radio'})[d.type] || 'other', all = '/library/sections/' + d.key + '/all?X-Plex-Container-Start=0&X-Plex-Container-Size=';
        if (d.type === 'show') uniq.series = (uniq.series || 0) + (+(await page(all + '0')).totalSize || 0);
        const mc = await page(all + '40&sort=random' + (({show: '&type=4', artist: '&type=10'})[d.type] || ''));
        found[kind] = (found[kind] || 0) + (+mc.totalSize || +mc.size || 0);
        (mc.Metadata || []).forEach((x) => {
          const m = x.Media && x.Media[0], part = m && m.Part && m.Part[0], v = m ? str(m.videoResolution) : '';
          newest = Math.max(newest, (+x.addedAt || 0) * 1000);
          if (part) items.push({name: str(x.title) + (v ? ' ' + (/^\d+$/.test(v) ? v + 'p' : v) : ''), url: base + part.key, kind, group: str(d.title), headers: H.headers});
        });
      }
    } else {
      for (const [T, kind] of [['Movie', 'movie'], ['Episode', 'series'], ['Audio', 'radio']]) {
        const j = await get('/Items?Recursive=true&SortBy=Random&IncludeItemTypes=' + T + '&Limit=40&Fields=DateCreated,Height');
        const n = +j.TotalRecordCount || (j.Items || []).length;
        if (n) found[kind] = n;
        (j.Items || []).forEach((x) => {
          newest = Math.max(newest, Date.parse(x.DateCreated) || 0);
          items.push({name: str(x.Name) + (x.Height ? ' ' + (x.Height > 1080 ? 2160 : x.Height > 720 ? 1080 : x.Height > 480 ? 720 : 480) + 'p' : ''), url: base + (T === 'Audio' ? '/Audio/' : '/Videos/') + x.Id + '/stream?static=true', kind, group: T, headers: H.headers});
        });
      }
      if (found.series) uniq.series = +(await get('/Items?Recursive=true&IncludeItemTypes=Series&Limit=0')).TotalRecordCount || 0;
    }
    if (found.series) uniq.episode = found.series;
    return {items, found, uniq, newest, part: true};                       // items = a random part of the library
  }

  // ------------------------------------------------------------------ lists, folders, feeds, stations, guides
  async function scanList(src, run, P, st) {
    const ctx = run.ctx, now = run.now;
    const g = /^(jellyfin|emby|plex)$/.test(src.type) ? await serverItems(src, ctx) : await P.gather(src, ctx);
    if (g.unsupported) { st.err = g.unsupported; return; }
    if (g.title) st.title = str(g.title).slice(0, 120);
    if (g.xmltv) {
      const x = g.xmltv, n = x.channels.length;
      st.mode = 'guide'; st.guide = [Math.min(n, (x.stops || []).filter((s) => s > now()).length), n];
      if (x.lastStop) st.ahead = Math.round((x.lastStop - now()) / 864e5);
      return;
    }
    const items = g.items || [], found = g.found || {};
    if (!g.found) items.forEach((x) => { const k = S.KINDS.indexOf(x.kind) >= 0 ? x.kind : 'other'; found[k] = (found[k] || 0) + 1; });
    if (g.more || ctx.cut) st.more = true;
    st.uniq = g.uniq || {};
    if (!g.part) {
      ['movie', 'series'].forEach((k) => { const l = items.filter((x) => x.kind === k); if (l.length) st.uniq[k] = new Set(l.map((x) => S.titleKey(x.name))).size; });
      if (found.series) st.uniq.episode = new Set(items.filter((x) => x.kind === 'series').map((x) => str(x.name).toLowerCase())).size;
      st._keys = {t: 'titles', k: [...new Set(items.filter((x) => x.name).map((x) => hash(x.kind + '|' + S.titleKey(x.name))))].slice(0, 20000)};
    }
    const live = items.filter((x) => x.kind === 'live');
    if (live.length > 1 && live.some((x) => x.attrs)) st.tvg = [live.filter((x) => x.attrs && x.attrs['tvg-id']).length, live.length];
    const q = {hd: 0, uhd: 0, of: 0, sd: 1};
    items.forEach((x) => { const h = x.kind === 'radio' ? 0 : heightOf(str(x.name)) || (/\bfhd\b/i.test(x.name) ? 1080 : /\bhd\b/i.test(x.name) ? 720 : /\bsd\b/i.test(x.name) ? 480 : 0); if (h) { q.of++; if (h >= 720) q.hd++; if (h >= 2160) q.uhd++; } });
    if (q.of >= 3 && q.of * 2 >= items.filter((x) => x.kind !== 'radio').length) st.q = q;      // named for too few of them = unknown
    if (g.newest) st.fresh = Math.max(0, Math.round((now() - g.newest) / 864e5));
    if (ctx.matcher && ctx.matcher.audioNames && !g.part) {
      const lang = {en: 0, he: 0, ru: 0, of: 0};
      S.pick(items.filter((x) => x.kind === 'movie' || x.kind === 'series'), 500, run.seed).forEach((x) => { const l = ctx.matcher.audioNames(x.name); if (l.length) { lang.of++; l.forEach((c) => { if (c in lang) lang[c]++; }); } });
      if (lang.of) st.lang = lang;
    }
    // rows a rule settles (magnet, debrid, rtmp) are counted as not tested; the sample is drawn from the rest
    const kind = (x) => (S.KINDS.indexOf(x.kind) >= 0 ? x.kind : 'other'), settled = {}, why = {}, rest = [], count = (k) => { if (k) why[k] = (why[k] || 0) + 1; };
    items.forEach((x) => { const r = S.grade(x); if (r) { count(r.why); settled[kind(x)] = (settled[kind(x)] || 0) + 1; } else rest.push(x); });
    const picks = S.pick(rest, ctx.weak ? 30 : 100, run.seed).map((x) => Object.assign({}, x, {why: ''}));
    let done = 0, works = 0, broken = 0;
    await probeAll(picks, run, (r) => {
      done++; works += r.state === 'works' ? 1 : 0; broken += r.state === 'broken' ? 1 : 0; count(r.why);
      ctx.onStep({phase: 'links', done, of: picks.length, works, broken});
    });
    const cells = S.tally(found, picks.filter((x) => x.state));
    st.per = {};
    Object.keys(cells).forEach((k) => { const c = cells[k]; st.per[k] = [c.found, c.works, c.broken, c.ready];
      // what a rule settled, and the share of the sample that could not be judged: no estimate covers them
      const l = picks.filter((x) => x.state && kind(x) === k), no = l.filter((x) => x.state === 'open').length;
      const set = g.part ? 0 : settled[k] || 0, skip = set + (l.length ? Math.round((c.found - set) * no / l.length) : 0);
      if (skip) st.per[k].push(skip);
    });
    st.why = why;
    if (run.ms.length) st.ms = median(run.ms);
    if (done < picks.length) st.partial = run.reason() || 'time';
    const bad = new Set(picks.filter((x) => x.state === 'broken').map((x) => x.url));
    const idx = (l) => l.map((x) => (bad.has(x.url) ? {n: x.name, u: x.url, k: x.kind, b: 1} : {n: x.name, u: x.url, k: x.kind}));
    // the search index of the 'self' types; a playlist keeps only its stations and broken links there (iptv.js searches it)
    if (!P.FACADE[src.type]) st._index = idx(items.slice(0, P.LIM.rows));
    else if (src.type === 'm3u' || src.type === 'xtream') { st._index = idx(items.slice(0, P.LIM.rows).filter((x) => x.kind === 'radio' || bad.has(x.url))); st.bad = [...bad]; }
  }

  async function scan(src, ctx, P) {
    const now = (ctx && ctx.now) || Date.now, t0 = now(), step = ctx && ctx.onStep;
    ctx = Object.assign({}, ctx, {onStep: (x) => { if (step) { try { step(x); } catch (e) { /* ui only */ } } }});
    const st = {v: 2, at: t0, mode: src.type === 'stremio' ? 'addon' : 'list', err: '', partial: ''};
    const run = {ctx, now, t0, budget: ctx.budgetMs || BUDGET, seed: ctx.seed || t0 % 4294967291 || 1, ms: [], most: 0, limited: false};
    run.reason = () => (ctx.signal && ctx.signal.aborted ? 'stop' : ctx.playing && ctx.playing() ? 'play' : now() - t0 > run.budget ? 'time' : '');
    run.stop = () => !!run.reason();
    run.gate = makeGate({now, sleep: ctx.sleep || realSleep, per: ctx.perHost || 6, gap: ctx.gapMs || 0});
    if (ctx.weak) st.weak = 1;
    try { await (src.type === 'stremio' ? scanAddon : scanList)(src, run, P, st); } catch (e) { st.err = 'fetch'; }
    st.score = null; st.conf = 'low';
    if (st.err) { st.partial = run.reason(); return st; }
    const other = st._keys && ctx.keysOf ? ctx.keysOf(st._keys.t) : null;
    if (other && other.size && st._keys.k.length) st.dup = [st._keys.k.filter((k) => other.has(k)).length, st._keys.k.length];
    const sc = S.score(st);
    st.score = sc.score; st.conf = sc.conf;
    if (sc.cap) st.cap = sc.cap;
    // what an older Kodi version on the same account reads from the row: really tested links only
    const c = st.mode === 'addon' ? S.coverage(st.map, st.ks) : S.sum(Object.values(S.cellsOf(st)));
    st.valid = c.works; st.broken = c.broken; st.n = c.works + c.broken;
    Object.defineProperty(st, 'most', {value: run.most, enumerable: false});
    return st;
  }
  // a failed or cut-off check never wipes a good one; the last score stays beside the new one
  function keep(prev, next) {
    const good = prev && prev.v === 2 && !prev.err && prev.score != null;
    if (good && next.score == null && (next.err || next.partial)) return Object.assign({}, prev, {fail: {at: next.at, err: next.err || next.partial}});
    if (good && next.partial && !prev.partial && next.at - prev.at < 30 * 864e5) return Object.assign({}, prev, {fail: {at: next.at, err: next.partial}});
    // a trend only between two checks of the same size
    return good && next.score != null && !next.partial && !prev.partial && !prev.weak === !next.weak ? Object.assign({}, next, {was: {score: prev.score, at: prev.at}}) : next;
  }
  // which source the quiet re-check takes next: never checked first, then the oldest (an old-kind check is due after an hour)
  function due(list, now, days) {
    const age = (s) => (s.check ? now - Math.max(+s.check.at || 0, (s.check.fail && +s.check.fail.at) || 0) : 1e15);
    return (list || []).filter((s) => s && s.on !== false && s.type !== 'tg' && (age(s) > days * 864e5 || (S.isOld(s.check) && age(s) > 36e5))).sort((a, b) => age(b) - age(a))[0] || null;
  }
  const X = {scan, keep, due, makeGate, hash};
  root.TNSrcScan = X;
  if (typeof module !== 'undefined' && module.exports) module.exports = X;
})(typeof self !== 'undefined' ? self : globalThis);
