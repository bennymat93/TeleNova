'use strict';
// web/torbox.js - TorBox as a second debrid account, and the choice between it and Real-Debrid (V10 TORBOX).
// Official API: https://api.torbox.app/openapi.json (read 2026-12-08). What this module keeps to:
//  - the viewer types his own API key (password field). It is kept, synced and masked as the Real-Debrid token is
//  - the API answers no browser origin (its CORS check says "Disallowed CORS origin"), so every request goes through the
//    viewer's OWN helper Worker, never anywhere else and never as a browser address: requestdl takes the key as a
//    parameter (that is TorBox's API), and here that address travels only in the X-TN-Target header
//  - a torrent is added with add_only_if_cached: nothing here starts a download at TorBox by itself. 11.16.0: fetchAll() does,
//    only when the viewer pressed "download at TorBox" (or opened a file-host / nzb link that only TorBox can read)
//  - 11.16.0 (owner: everything the service has): the account's torrents, Usenet downloads and web downloads (library), and
//    TorBox's search of torrents and of Usenet (search). Paths and names: https://api-docs.torbox.app/docs/usenet,
//    /docs/web-downloads (read 2026-12-25). Up to 11.15.4 its search never answered: search-api.torbox.app was on no helper's list
//  - only torrents this device added (tb_journal) are deleted. Before an add the account's list is read (at most
//    listMs old): a torrent that was already there is used and left alone
// Switch: tb_enabled (off until the viewer saves a key or turns it on). Off = no request, nothing else changes.
// The state machine (tbStart / tbStep / tbRun / tbDrive) and the journal rules have a Python twin in
// plugin.video.telescope/resources/lib/torbox.py; src/qa/v10/torbox/golden.json runs through both.
(function (G) {
  const CFG = {pollMs: [150, 250, 400, 700], pollSteadyMs: 1000, readyCutMs: 4000, perMin: 120, windowMs: 60000, prePct: 50, ratePauseMs: 30000,
    addedMin: 15, inUseMin: 240, readyMin: 30, readyCap: 6, urlMin: 60, lookMin: 60, missMin: 10, listMs: 60000, memH: 24, memCap: 300, filesCap: 200, pageCap: 1000, headMs: 250, rdCapMs: 2500};
  const MIN = 60000;
  // TorBox's error words (and the HTTP status when there is none) -> one code
  const ERR = {NO_AUTH: 'tb_auth', BAD_TOKEN: 'tb_auth', AUTH_ERROR: 'tb_auth', PLAN_RESTRICTED_FEATURE: 'tb_plan', UPGRADE_REQUIRED: 'tb_plan',
    MONTHLY_LIMIT: 'tb_limit', COOLDOWN_LIMIT: 'tb_limit', ACTIVE_LIMIT: 'tb_limit', DAILY_BANDWIDTH_LIMIT_EXCEEDED: 'tb_limit', DOWNLOAD_LIMIT_REACHED: 'tb_limit',
    RATE_LIMIT_EXCEEDED: 'tb_rate', DOWNLOAD_NOT_CACHED: 'tb_notcached', ITEM_NOT_FOUND: 'tb_gone', DUPLICATE_ITEM: 'tb_dup',
    ITEM_NOT_ALLOWED: 'tb_removed', DOWNLOAD_TOO_LARGE: 'tb_removed', BOZO_TORRENT: 'tb_dead', INVALID_HASH: 'tb_dead'};
  function tbError(word, status) {
    const w = String(word || '').toUpperCase();
    if (Object.prototype.hasOwnProperty.call(ERR, w)) return ERR[w];
    return status === 401 ? 'tb_auth' : status === 429 ? 'tb_rate' : 'tb_error';
  }
  const slim = (files) => (Array.isArray(files) ? files : []).filter((f) => f && f.id != null)
    .map((f) => ({id: Number(f.id), name: String(f.name || f.short_name || ''), size: Number(f.size) || 0}));
  const base = (p) => String(p || '').replace(/\\/g, '/').split('/').pop();
  const squash = (s) => String(s).toLowerCase().replace(/[^a-z0-9\u0080-￿]+/g, '');
  // does the address TorBox handed out name that file (append_name=true)?
  function names(url, name) {
    const want = squash(base(name));
    // a whole part of the address, never a piece of one ('1.mkv' is inside '11.mkv')
    return want.length > 3 && String(url || '').split('#')[0].split(/[/?&=]/).some((u) => {
      try { u = decodeURIComponent(u.replace(/\+/g, ' ')); } catch (e) { /* as it is */ }
      return squash(u) === want;
    });
  }

  // ---------------------------------------------------------------- the state machine (no I/O), the shape of linkcore rdStart / rdStep
  //   inp    {look (what is known already, see below) | null, want, hint: {fileName, fileIdx}}
  //   look   {cached: true | false, files: [{id, name, size}], have: an id of the account | '', ids: every id of the
  //           account before the add, kept: from this device's journal (its file numbers are TorBox's own)}
  //   action {do: 'look'} (is it cached + the account's list, side by side) | {do: 'add'} | {do: 'info', id} | {do: 'wait', ms} |
  //          {do: 'link', id, file, name} | {do: 'done', id, url, name, size, file, mine, via} | {do: 'fail', error, why, id, del}
  //   event  {ok: the answer, now} | {err: code, now} | {tick: 1, now} | {abort: 1, now}
  // match(files, want, hint) is linkcore.matchFile, handed in so that this file needs no other at load time.
  // ours = not in the account before the add. '*' = the list was cut (more than one page): then nothing is called ours
  const isMine = (st, id) => !(st.look.ids || []).some((x) => x === '*' || String(x) === String(id));
  function tbFail(st, error, why) { st.ph = 'end'; return [st, {do: 'fail', error, why: why || '', id: st.id, del: st.mine}]; }
  function tbPick(st, files, match) {
    const H = {};
    if (st.hint.fileName) H.fileName = base(st.hint.fileName);
    let m = match(files, st.want, H);
    // the torrent's own index counts only when no name is there, and only where the names decide nothing: TorBox numbers
    // its files by itself (a sample, or a film of another year, could have that number)
    if (!st.hint.fileName && st.hint.fileIdx != null && st.hint.fileIdx >= 0) { const k = match(files, st.want, {fileId: st.hint.fileIdx}); if (!k.error && (m.error || (m.why === 'largest' && k.size * 10 >= m.size * 3))) m = k; }
    return m;
  }
  function tbLink(st, files, guess, match) {
    const m = tbPick(st, files, match);
    if (m.error) return tbFail(st, m.error, m.why);
    st.file = m.fileId; st.name = m.name; st.size = m.size; st.guess = guess;
    st.same = files.filter((f) => squash(base(f.name)) === squash(base(m.name))).length > 1;      // 'S01/01.mkv' and 'S02/01.mkv': a name proves nothing
    if (!st.id) { st.ph = 'add'; return [st, {do: 'add'}]; }
    st.ph = 'link';
    return [st, {do: 'link', id: st.id, file: st.file, name: st.name}];
  }
  function tbGo(st, look, match) {
    st.look = look || {};
    const files = st.look.files || [];
    st.id = String(st.look.have || ''); st.mine = false; st.via = st.id ? 'owned' : 'added'; st.file = null;
    if (st.id) {                                                 // in the account: nothing is added
      if (files.length) return tbLink(st, files, !st.look.kept, match);
      st.ph = 'info';
      return [st, {do: 'info', id: st.id}];
    }
    if (!st.look.cached) return tbFail(st, 'tb_notcached', '');
    if (files.length) return tbLink(st, files, true, match);     // a pack without the wanted episode fails here: nothing was added
    st.ph = 'add';
    return [st, {do: 'add'}];
  }
  function tbStart(inp, now, match) {
    inp = inp || {};
    const st = {ph: 'look', id: '', mine: false, via: 'added', t0: now, n: 0, again: false, guess: false, file: null, name: '', size: 0, look: null, want: inp.want || {}, hint: inp.hint || {}};
    return inp.look ? tbGo(st, inp.look, match) : [st, {do: 'look'}];
  }
  function tbStep(st, ev, match) {
    ev = ev || {};
    if (st.ph === 'end') return [st, {do: 'fail', error: 'tb_error', why: 'ended', id: st.id, del: false}];
    if (ev.abort) return tbFail(st, 'aborted', '');
    if (ev.err) {
      // the file number of the cache list is not one of this torrent: its own list decides
      if (st.ph === 'link' && st.guess && ev.err === 'tb_gone' && (st.mine || st.again)) { st.guess = false; st.ph = 'info'; return [st, {do: 'info', id: st.id}]; }
      // what was known is not true any more (deleted elsewhere, or added elsewhere a moment ago): looked up once more
      if (!st.again && ((st.via === 'owned' && ev.err === 'tb_gone') || (st.ph === 'add' && ev.err === 'tb_dup'))) {
        st.again = true; st.ph = 'look'; st.id = ''; st.mine = false;
        return [st, {do: 'look'}];
      }
      return tbFail(st, ev.err, '');
    }
    const r = ev.ok || {};
    if (st.ph === 'look') return tbGo(st, r, match);
    if (st.ph === 'add') {
      if (r.id == null || r.id === '') return tbFail(st, 'tb_notcached', 'add');
      st.id = String(r.id); st.t0 = ev.now; st.n = 0;
      st.mine = isMine(st, st.id);
      if (st.file != null) { st.ph = 'link'; return [st, {do: 'link', id: st.id, file: st.file, name: st.name}]; }
      st.ph = 'info';
      return [st, {do: 'info', id: st.id}];
    }
    if (st.ph === 'wait') { st.ph = 'info'; return [st, {do: 'info', id: st.id}]; }
    if (st.ph === 'info') {
      const files = slim(r.files);
      if (r.ready && files.length) return tbLink(st, files, false, match);
      const spent = ev.now - st.t0;
      if (spent >= CFG.readyCutMs) return tbFail(st, 'tb_notcached', String(r.state || ''));
      const ms = Math.min(st.n < CFG.pollMs.length ? CFG.pollMs[st.n] : CFG.pollSteadyMs, CFG.readyCutMs - spent);
      st.n++; st.ph = 'wait';
      return [st, {do: 'wait', ms}];
    }
    if (!/^https:\/\//i.test(r.url || '')) return tbFail(st, 'tb_dead', 'no_link');
    // the file number came from the cache list: when the address does not name that file, the torrent's own list decides
    if (st.guess && (st.same || !names(r.url, st.name))) { st.guess = false; st.ph = 'info'; return [st, {do: 'info', id: st.id}]; }
    st.ph = 'end';
    return [st, {do: 'done', id: st.id, url: r.url, name: base(st.name), size: st.size, file: st.file, mine: st.mine, via: st.via}];
  }
  function tbRun(inp, t0, events, match) {
    let r = tbStart(inp, t0, match);
    const out = [r[1]];
    (events || []).forEach((ev) => { r = tbStep(r[0], ev, match); out.push(r[1]); });
    return out;
  }
  // io = {call(action) -> Promise<answer> (throws {code: tb_*}; anything else is thrown on), sleep, now, aborted()?,
  // onAdd(id, mine)?, onFiles(files)?} -> the last action (done | fail)
  async function tbDrive(io, inp, match) {
    let r = tbStart(inp, io.now(), match);
    for (;;) {
      const st = r[0], act = r[1];
      if (act.do === 'done' || act.do === 'fail') return act;
      let ev;
      if (io.aborted && io.aborted()) ev = {abort: 1};
      else if (act.do === 'wait') { await io.sleep(act.ms); ev = {tick: 1}; }
      else {
        try {
          const d = (await io.call(act)) || {};
          // an add that was answered is written down before anything else
          if (act.do === 'add' && d.id != null && d.id !== '' && io.onAdd) io.onAdd(String(d.id), isMine(st, d.id));
          if (act.do === 'info' && d.ready && io.onFiles) io.onFiles(slim(d.files));
          ev = {ok: d};
        } catch (e) {
          if (io.aborted && io.aborted()) ev = {abort: 1};
          else if (!e || !/^tb_/.test(String(e.code))) throw e;
          else ev = {err: e.code};
        }
      }
      ev.now = io.now();
      r = tbStep(st, ev, match);
    }
  }

  // ---------------------------------------------------------------- the journal: the torrents THIS device added (pure, changes j)
  // row {hash, st: added | in_use | ready, ts, until, files}
  function jAdd(j, id, hash, now) { j[id] = {hash, st: 'added', ts: now, until: now + CFG.addedMin * MIN, files: []}; }
  // the press got its address (in_use) / it was prepared ahead (ready) -> the ids that have to be deleted now
  function jMark(j, id, st, now) {
    if (st === 'in_use') Object.keys(j).forEach((k) => { if (k !== id && j[k].st === 'in_use') { j[k].st = 'ready'; j[k].until = Math.min(j[k].until, now + CFG.readyMin * MIN); } });
    // a torrent that plays stays 'in use' when it is prepared once more (the next episode of the same pack)
    if (j[id] && !(st === 'ready' && j[id].st === 'in_use')) { j[id].st = st; j[id].ts = now; j[id].until = now + (st === 'in_use' ? CFG.inUseMin : CFG.readyMin) * MIN; }
    return Object.keys(j).filter((k) => j[k].st === 'ready').sort((a, b) => j[b].ts - j[a].ts || (a < b ? -1 : 1)).slice(CFG.readyCap);
  }
  const jDue = (j, now) => Object.keys(j).filter((k) => j[k].until <= now).sort();
  function jFind(j, hash, now) {
    return Object.keys(j).filter((k) => j[k].hash === hash && j[k].st !== 'added' && j[k].until > now).sort((a, b) => j[b].ts - j[a].ts)[0] || '';
  }

  // ---------------------------------------------------------------- both accounts
  // The cached question goes to both side by side: TorBox has one that changes nothing (checkcached); Real-Debrid has
  // none any more, so there it is what is known without an add (rdKnown: the add-on's [RD+] mark, a verdict, the
  // account). The first account known to have the file is used, and only ONE of them is added to at a time.
  //   io = {cuts: the caller's Real-Debrid way answers 'not cached' by itself, known: 'rd' | 'tb' | '' (which had this hash last), rdKnown: bool, look() -> Promise<look>, rd({cut, max}) ->
  //         Promise, tb() -> Promise, sleep, aborted()?, won(name)}     -> the winner's answer + {by}
  async function both(io) {
    let look = null, p = null, err = null, cut = false;
    const asked = () => p || (p = Promise.resolve().then(io.look).then((l) => (look = l || {}), () => (look = {})));
    const has = () => !!(look && (look.cached || look.have));
    let first = io.known || (io.rdKnown ? 'rd' : '');
    if (!first) {
      await Promise.race([asked(), io.sleep(CFG.headMs)]);       // no answer by then: Real-Debrid starts, TorBox is still asked
      first = has() ? 'tb' : 'rd';
    }
    const stop = () => { if (io.aborted && io.aborted()) throw Object.assign(new Error('closed'), {code: 'closed'}); };
    for (const who of first === 'tb' ? ['tb', 'rd'] : ['rd', 'tb']) {
      stop();
      if (err && who === 'tb') { await asked(); if (!has()) break; }
      try {
        // Real-Debrid waits for a whole download when it has nothing: not while TorBox may have the file
        let r;
        if (who === 'tb') r = await io.tb();
        else { cut = !err && (!look || has()); r = await io.rd(cut ? {cut: true, max: CFG.rdCapMs} : {}); }
        io.won(who);
        return Object.assign({}, r, {by: who});
      } catch (e) {
        if (e && (e.code === 'closed' || e.code === 'aborted')) throw e;
        err = err && who === 'tb' ? err : e;
      }
    }
    // the cut was ours and TorBox could not help: Real-Debrid decides by its own rules, as without TorBox
    if (cut && err && !(io.cuts && err.code === 'rd_notcached') && /notcached|timeout|not cached/i.test(String(err.code || err.message))) { stop(); return Object.assign({}, await io.rd({}), {by: 'rd'}); }
    throw err;
  }
  function take(b, now, pre) {
    if (!(now - b.at < CFG.windowMs)) { b.at = now; b.used = 0; }
    if (b.used >= (pre ? CFG.perMin * CFG.prePct / 100 : CFG.perMin)) return false;
    b.used++;
    return true;
  }
  // 11.0.3: TorBox's own search (search-api.torbox.app) for one film / episode -> the path asked and the link rows.
  // Only what TorBox has ready (cached, or already in the account) is a row: nothing here starts a download.
  function searchPath(q) {
    const imdb = String((q && q.imdb) || '');
    if (!/^tt\d{5,10}$/.test(imdb)) return '';
    const tv = q.type === 'tv';
    // 11.11.0: season 0 (specials) is a season: '|| 1' asked TorBox for season 1 and listed its episodes as ready links
    const num = (v) => { const n = v == null || v === '' ? NaN : Number(v); return n >= 0 && n === Math.floor(n) ? n : 1; };
    return '/torrents/imdb:' + imdb + '?metadata=false&check_cache=true&check_owned=true&search_user_engines=true' +
      (tv ? '&season=' + num(q.season) + '&episode=' + (Number(q.episode) || 1) : '');
  }
  function searchRows(body) {
    const d = body && body.data, list = Array.isArray(d) ? d : d && Array.isArray(d.torrents) ? d.torrents : [];
    const seen = new Set(), out = [];
    list.forEach((x) => {
      const h = String((x && (x.hash || x.info_hash)) || '').toLowerCase();
      if (!/^[a-f0-9]{40}$/.test(h) || seen.has(h) || !(x.cached === true || x.owned === true)) return;
      seen.add(h);
      const label = String(x.raw_title || x.title || x.name || h);
      const seeds = Number(x.last_known_seeders != null ? x.last_known_seeders : x.seeders);
      out.push({label, hash: h, fileIdx: -1, file: '', size: Number(x.size) || 0, seeds: seeds > 0 ? seeds : 0, seedsKnown: seeds >= 0,
        status: 'cached', tb: true, addon: 'TorBox', atext: label});
    });
    return out;
  }
  // 11.16.0: the same for Usenet (search-api.torbox.app/usenet/): only what is ready at TorBox. No info hash: the row keeps what
  // resolveItem() needs (the nzb address)
  function usenetPath(q) { return searchPath(q).replace('/torrents/', '/usenet/'); }
  function usenetRows(body) {
    const d = body && body.data, list = Array.isArray(d) ? d : d && Array.isArray(d.nzbs) ? d.nzbs : [], seen = new Set(), out = [];
    list.forEach((x) => {
      const nzb = String((x && (x.nzb || x.nzb_link)) || ''), h = String((x && x.hash) || nzb);
      if (!/^https?:\/\//i.test(nzb) || seen.has(h) || !(x.cached === true || x.owned === true)) return;
      seen.add(h);
      const label = String(x.raw_title || x.title || h);
      out.push({label, size: Number(x.size) || 0, status: 'cached', tb: true, addon: 'TorBox Usenet', atext: label, lazy: {by: 'torbox', kind: 'usenet', nzb, name: label}});
    });
    return out;
  }
  // the three parts of the account -> the name of an item's id in requestdl / control*, and in /stream/createstream
  const KINDS = {torrents: {id: 'torrent_id', stream: 'torrent', add: 'torrent_id'}, usenet: {id: 'usenet_id', stream: 'usenet', add: 'usenetdownload_id'}, webdl: {id: 'web_id', stream: 'webdownload', add: 'webdownload_id'}};
  const VID = /\.(mkv|mp4|m4v|avi|mov|ts|m2ts|mts|webm|mpg|mpeg|wmv|flv|ogv|3gp)$/i;
  // the ready videos of one list -> [{title, pack, size, id, file, kind, hash}] (hash: a torrent's info hash only)
  function libRows(list, kind) {
    const out = [];
    (Array.isArray(list) ? list : []).forEach((x) => {
      if (!x || x.id == null || !(x.download_present || (x.cached && x.download_finished))) return;
      const fs = (x.files || []).filter((f) => f && f.id != null);
      fs.forEach((f) => {
        const n = String(f.short_name || f.name || '').split('/').pop(), v = VID.test(n) || (/^video\//i.test(String(f.mimetype || '')) && fs.length === 1);
        if (v && !/\bsample\b/i.test(n)) out.push({title: n, pack: String(x.name || ''), size: Number(f.size) || 0, id: String(x.id), file: String(f.id), kind, hash: kind === 'torrents' ? String(x.hash || '').toLowerCase() : ''});
      });
    });
    return out;
  }
  const pure = {usenetPath, usenetRows, libRows, KINDS, CFG, tbError, slim, names, tbStart, tbStep, tbRun, tbDrive, jAdd, jMark, jDue, jFind, both, take, searchPath, searchRows};

  // ---------------------------------------------------------------- one account. d = {http(method, path, {json, form}) ->
  // Promise<{status, body}>, key(), load(k, default), save(k, v), now(), sleep(ms), match}
  function create(d) {
    const bucket = {at: 0, used: 0}, looks = new Map(), missed = new Map(), flying = new Map(), urls = new Map(), runs = new Map(), dropping = {};
    let pause = 0, list = null, listP = null;
    const fail = (code, why) => Object.assign(new Error(code), {code, why: why || ''});
    async function api(method, path, o) {
      o = o || {};
      if (!d.key()) throw fail('tb_auth');
      // a delete is counted and never refused
      if (!o.del && d.now() < pause) throw fail('tb_rate');
      if (!take(bucket, d.now(), o.pre) && !o.del) throw fail('tb_rate');
      const r = await d.http(method, '/v1/api' + path, o), b = r.body || {};
      if (r.status >= 200 && r.status < 300 && b.success === true) return b.data;
      const code = tbError(b.error, r.status);
      if (code === 'tb_rate') pause = d.now() + CFG.ratePauseMs;
      throw fail(code, String(b.error || ''));
    }
    const J = () => { const j = d.load('tb_journal', {}); return j && typeof j === 'object' ? j : {}; };
    const jw = (fn) => { const j = J(), out = fn(j); d.save('tb_journal', j); return out; };
    function drop(id) {
      id = String(id);
      if (!J()[id]) return Promise.resolve(false);                 // only what this device added
      if (!dropping[id]) {
        list = null;
        urls.forEach((u, k) => { if (u.f.handle.id === id) urls.delete(k); });
        dropping[id] = api('POST', '/torrents/controltorrent', {json: {torrent_id: Number(id), operation: 'delete'}, del: true}).then(() => true, (e) => e.code === 'tb_gone')
          .then((ok) => { list = null; jw((j) => { if (ok) delete j[id]; else if (j[id]) j[id].until = 0; }); delete dropping[id]; return ok; });
      }
      return dropping[id];
    }
    const drops = (ids) => Promise.all(ids.map(drop));
    async function sweep(ahead) { let n = 0; for (const id of jDue(J(), d.now() + (ahead || 0))) if (await drop(id)) n++; return n; }
    // the account's torrents (no files): at most listMs old
    function account(o) {
      if (list && d.now() - list.at < CFG.listMs) return Promise.resolve(list);
      if (!listP) {
        listP = api('GET', '/torrents/mylist?bypass_cache=true&files=false', {pre: !!(o && o.pre)}).catch((e) => { if (e.code === 'tb_gone') return []; throw e; }).then((a) => {
          const by = {}, ids = [];
          (Array.isArray(a) ? a : []).forEach((x) => {
            if (!x || x.id == null) return;
            ids.push(String(x.id));
            if (x.download_present) [x.hash].concat(x.alternative_hashes || []).forEach((h) => { if (h) by[String(h).toLowerCase()] = String(x.id); });
          });
          if (ids.length >= CFG.pageCap) ids.push('*');
          return (list = {at: d.now(), by, ids});
        }).finally(() => { listP = null; });
      }
      return listP;
    }
    // are these hashes cached? One request per 100, kept lookMin (TorBox keeps its answer an hour too)
    async function check(hashes, o) {
      const now = d.now(), all = Array.from(new Set((hashes || []).map((h) => String(h || '').toLowerCase()).filter((h) => /^[a-f0-9]{40}$/.test(h))));
      const need = all.filter((h) => !flying.has(h) && !(looks.has(h) && now - looks.get(h).at < CFG.lookMin * MIN));
      for (let i = 0; i < need.length; i += 100) {
        const part = need.slice(i, i + 100);
        const p = api('POST', '/torrents/checkcached?format=object&list_files=true', {json: {hashes: part}, pre: !!(o && o.pre)}).then((got) => {
          const by = {};
          Object.keys(got || {}).forEach((k) => { const v = got[k]; if (v) by[String(v.hash || k).toLowerCase()] = v; });
          part.forEach((h) => looks.set(h, {at: d.now(), cached: !!by[h], files: by[h] ? slim(by[h].files) : []}));
          while (looks.size > 2000) looks.delete(looks.keys().next().value);
        }).finally(() => part.forEach((h) => flying.delete(h)));
        part.forEach((h) => flying.set(h, p));
      }
      await Promise.all(Array.from(new Set(all.map((h) => flying.get(h)).filter(Boolean))));
      const out = {};
      all.forEach((h) => { if (looks.has(h)) out[h] = looks.get(h).cached; });
      return out;
    }
    async function look(hash, o) {
      const id = o && o.fresh ? '' : jFind(J(), hash, d.now());
      if (id) return {cached: true, have: id, files: J()[id].files || [], ids: [], kept: !!J()[id].own};
      if (o && o.fresh) { looks.delete(hash); list = null; }
      const [, acc] = await Promise.all([check([hash], o), account(o)]);
      const l = looks.get(hash) || {};
      return {cached: !!l.cached, files: l.files || [], have: acc.by[hash] || '', ids: acc.ids.slice()};
    }
    const keyOf = (row, want) => [String(row.hash || '').toLowerCase(), base(row.file), row.fileIdx >= 0 ? row.fileIdx : '', JSON.stringify(want || {})].join('|');
    function ready(row, want) { const u = urls.get(keyOf(row, want)); return u && d.now() - u.at < CFG.urlMin * MIN ? u.f : null; }
    // -> {url, name, size, handle: {kind: 'tb', id}}. o = {want, signal, pre: resolved ahead of a press}
    function resolve(row, o) {
      o = o || {};
      const key = keyOf(row, o.want), hash = String(row.hash || '').toLowerCase();
      if (!/^[a-f0-9]{40}$/.test(hash)) return Promise.reject(fail('tb_dead', 'hash'));
      const used = (f) => {
        if (o.signal && o.signal.aborted) throw fail('closed');
        if (!o.pre && J()[f.handle.id]) drops(jw((j) => jMark(j, f.handle.id, 'in_use', d.now())));
        return f;
      };
      const kept = ready(row, o.want);
      if (kept) return Promise.resolve(kept).then(used);
      // the press joins the run that prepares the same row; when that one fails the press asks by itself
      const run = runs.get(key);
      if (run) return run.then(used, (e) => { if (o.pre) throw e; if (o.signal && o.signal.aborted) throw fail('closed'); return go(row, o, hash, key); });
      const p = go(row, o, hash, key);
      if (o.pre) { const end = () => { runs.delete(key); }; runs.set(key, p); p.then(end, end); }
      return p;
    }
    async function go(row, o, hash, key) {
      let mine = '', ok = false, looked = false, files = null;
      // an abort never cuts a request in two: an add that was sent is always answered, so it is always written down
      const gone = () => !!(o.signal && o.signal.aborted), pre = !!o.pre;
      try {
        const act = await tbDrive({now: d.now, sleep: d.sleep, aborted: gone,
          call: async (a) => {
            if (a.do === 'look') { const fresh = looked; looked = true; return look(hash, {pre, fresh}); }
            if (a.do === 'add') {
              const x = await api('POST', '/torrents/createtorrent', {form: {magnet: 'magnet:?xt=urn:btih:' + hash, add_only_if_cached: 'true', allow_zip: 'false', as_queued: 'false'}, pre});
              return {id: x && x.torrent_id};
            }
            if (a.do === 'info') { const x = (await api('GET', '/torrents/mylist?bypass_cache=true&id=' + encodeURIComponent(a.id), {pre})) || {}; return {ready: !!x.download_present, state: x.download_state, files: x.files}; }
            const dl = String((await api('GET', '/torrents/requestdl?' + new URLSearchParams({token: d.key(), torrent_id: a.id, file_id: String(a.file), append_name: 'true'}), {pre})) || '');
            // 11.2.x: the play ladder (web/playladder.js) reaches TorBox's HLS stream of this file from its address
            try { if (dl && G.TNPlayLadder) G.TNPlayLadder.remember(dl, {tb: {id: String(a.id), file: String(a.file)}}); } catch (e) { /* optional */ }
            return {url: dl};
          },
          onAdd: (id, m) => { if (m) { mine = id; jw((j) => jAdd(j, id, hash, d.now())); } if (list) { list.ids.push(id); list.by[hash] = id; } },
          onFiles: (f) => { files = f; }},
        {want: o.want, hint: {fileName: row.file || '', fileIdx: row.fileIdx >= 0 ? row.fileIdx : null}}, d.match);
        if (act.do === 'fail') throw fail(act.error === 'aborted' ? 'closed' : act.error, act.why);
        if (gone()) throw fail('closed');
        ok = true;
        const f = {url: act.url, name: act.name, size: act.size, mime: '', handle: {kind: 'tb', id: act.id}};
        if (J()[act.id]) {
          drops(jw((j) => {
            const r = j[act.id], l = looks.get(hash), all = files || (!(r.files || []).length && l && l.files) || null;
            if (all && all.length <= CFG.filesCap) { r.files = all; r.own = !!files; }       // own = the torrent's own list, not the cache list
            // the next press on this torrent asks only for the link
            return jMark(j, act.id, pre ? 'ready' : 'in_use', d.now());
          }));
        }
        urls.set(key, {at: d.now(), f});
        while (urls.size > 60) urls.delete(urls.keys().next().value);
        return f;
      } finally { if (mine && !ok) drop(mine); }                   // every end that does not play deletes what it added
    }
    // the address did not play: not handed out again; what this device added for it goes
    function forget(row, want) { const k = keyOf(row, want), u = urls.get(k); urls.delete(k); return u ? drop(u.f.handle.id) : Promise.resolve(false); }
    const mem = () => d.load('tb_mem', {}) || {};
    const known = (hash) => { const m = mem()[hash]; return m && d.now() - m.t < CFG.memH * 3600000 ? m.by : ''; };
    function won(hash, by) {
      const m = mem(); m[hash] = {by, t: d.now()};
      Object.keys(m).sort((a, b) => m[b].t - m[a].t).slice(CFG.memCap).forEach((k) => delete m[k]);
      d.save('tb_mem', m);
    }
    // "ready" was said and then it did not work (a limit, an episode that is not there): not called ready for a while
    function miss(hash, code) { missed.set(hash, d.now() + (code === 'tb_rate' ? CFG.ratePauseMs : CFG.missMin * MIN)); while (missed.size > 300) missed.delete(missed.keys().next().value); }
    const isMissed = (hash) => (missed.get(hash) || 0) > d.now();
    // 11.0.3: hashes TorBox's search said are ready count as cached (lookMin), like an answer of checkcached
    const mark = (hs) => (hs || []).forEach((h) => { h = String(h || '').toLowerCase(); if (h && !looks.has(h)) looks.set(h, {at: d.now(), cached: true, files: []}); });
    // the viewer chose to download it: no longer this device's to delete
    const keep = (id) => { id = String(id); if (J()[id]) jw((j) => { delete j[id]; }); };
    return {keep, mark, miss, isMissed, api, check, look, account, resolve, ready, forget, drop, sweep, known, won, journal: J, reset: () => { looks.clear(); missed.clear(); urls.clear(); list = null; pause = 0; },
      cached: (hash) => { hash = String(hash || '').toLowerCase(); const l = looks.get(hash); return isMissed(hash) ? false : l && d.now() - l.at < CFG.lookMin * MIN ? l.cached : null; },
      user: () => api('GET', '/user/me')};
  }
  pure.create = create;
  if (typeof module === 'object' && module.exports) { module.exports = pure; return; }

  // ================================================================ the page
  const TN = G.TN;
  if (!TN) return;
  const API = 'https://api.torbox.app';
  // dev-only, as rd.js: a local mock through localStorage 'tn_dev_tb'; inert on any non-local origin
  const DEV = (() => { try { const h = G.location && G.location.hostname, v = (h === '127.0.0.1' || h === 'localhost') && G.localStorage.getItem('tn_dev_tb'); return v && /^http:\/\/127\.0\.0\.1:\d+$/.test(v) ? v : ''; } catch (e) { return ''; } })();
  TN.i18n.add({
    he: {tb_key: 'מפתח API של TorBox', tb_save: 'שמירה', tb_clear: 'ניתוק ומחיקה', tb_on: 'להשתמש ב-TorBox', tb_none: 'לא מחובר. הדביקו את המפתח מהגדרות החשבון באתר torbox.app.', tb_saved: 'המפתח נשמר.',
      tb_bad: 'זה לא נראה כמו מפתח', tb_checking: 'בודק את המפתח…', tb_user: 'מחובר: %s · מנוי עד %s', tb_note: 'נסרקים הטורנטים, ה-Usenet וההורדות מקישורים שבחשבון, וגם החיפוש של TorBox. הורדה חדשה מתחילה רק כשבוחרים בה. אם גם Real-Debrid מחובר, נבחר מי שהקובץ מוכן אצלו.',
      tb_e_helper: 'TorBox לא עונה לדפדפן ישירות. צריך להגדיר את העוזר (Worker) במסך השירותים.', tb_e_old: 'העוזר (Worker) עוד לא מכיר את TorBox. עדכנו אותו לגרסה החדשה.', tb_e_auth: 'TorBox דחה את המפתח. העתיקו אותו שוב מהאתר.',
      tb_e_plan: 'המנוי ב-TorBox לא כולל את זה', tb_e_limit: 'הגעתם למגבלה של חשבון TorBox', tb_e_rate: 'יותר מדי בקשות ל-TorBox. נסו שוב בעוד חצי דקה.', tb_e_notcached: 'הקובץ לא מוכן ב-TorBox', tb_e_gone: 'הקובץ כבר לא נמצא ב-TorBox',
      tb_e_removed: 'TorBox לא מאפשר את הקובץ הזה', tb_e_dead: 'הקישור לא תקין', tb_e_pack: 'הפרק הזה לא נמצא בחבילה', tb_e_error: 'TorBox לא ענה כראוי',
      tb_scan: 'סורק את החשבון…', tb_scope: 'מוכן לניגון בחשבון: %s מטורנטים, %s מ-Usenet, %s מהורדות מקישורים.', tb_scope_old: 'חלק מהשירות (%s) חסום בעוזר (Worker) הישן. באפליקציות הוא פעיל; באתר צריך לעדכן את ה-Worker.', tb_scope_plan: 'לא כלול במנוי: %s',
      tb_k_torrents: 'טורנטים', tb_k_usenet: 'Usenet', tb_k_webdl: 'הורדות מקישורים', tb_k_search: 'חיפוש', tb_dl: 'להוריד ב-TorBox ולנגן כשמוכן', tb_dl_add: 'מוסיף ל-TorBox…', tb_dl_p: 'TorBox מוריד: %s% · %s MB/s', tb_dl_wait: 'TorBox מכין את הקובץ…'},
    en: {tb_key: 'TorBox API key', tb_save: 'Save', tb_clear: 'Sign out and remove', tb_on: 'Use TorBox', tb_none: 'Not signed in. Paste the key from your account settings at torbox.app.', tb_saved: 'The key is saved.',
      tb_bad: 'That does not look like a key', tb_checking: 'Checking the key…', tb_user: 'Signed in: %s · plan until %s', tb_note: 'The account\'s torrents, Usenet and web downloads are read, and TorBox\'s own search. A new download starts only when you choose it. With Real-Debrid connected too, the one that has the file ready is used.',
      tb_e_helper: 'TorBox does not answer a browser directly. Set the helper (Worker) on the Services page.', tb_e_old: 'The helper (Worker) does not know TorBox yet. Update it to the new version.', tb_e_auth: 'TorBox refused the key. Copy it again from the site.',
      tb_e_plan: 'Your TorBox plan does not include this', tb_e_limit: 'Your TorBox account reached its limit', tb_e_rate: 'Too many requests to TorBox. Try again in half a minute.', tb_e_notcached: 'TorBox does not have the file ready', tb_e_gone: 'The file is no longer at TorBox',
      tb_e_removed: 'TorBox does not allow this file', tb_e_dead: 'The link is not valid', tb_e_pack: 'This episode is not in the pack', tb_e_error: 'TorBox did not answer properly',
      tb_scan: 'Reading the account…', tb_scope: 'Ready to play in the account: %s from torrents, %s from Usenet, %s from web downloads.', tb_scope_old: 'Part of the service (%s) is blocked by the old helper (Worker). It works in the apps; the website needs the Worker updated.', tb_scope_plan: 'Not in your plan: %s',
      tb_k_torrents: 'torrents', tb_k_usenet: 'Usenet', tb_k_webdl: 'web downloads', tb_k_search: 'search', tb_dl: 'Download at TorBox and play when ready', tb_dl_add: 'Adding to TorBox…', tb_dl_p: 'TorBox is downloading: %s% · %s MB/s', tb_dl_wait: 'TorBox is preparing the file…'},
    ru: {tb_key: 'API-ключ TorBox', tb_save: 'Сохранить', tb_clear: 'Выйти и удалить', tb_on: 'Использовать TorBox', tb_none: 'Вход не выполнен. Вставьте ключ из настроек аккаунта на torbox.app.', tb_saved: 'Ключ сохранён.',
      tb_bad: 'Это не похоже на ключ', tb_checking: 'Проверяю ключ…', tb_user: 'Вход: %s · подписка до %s', tb_note: 'Читаются торренты, Usenet и загрузки по ссылкам в аккаунте, а также поиск TorBox. Новая загрузка начинается только по вашему выбору. Если подключён и Real-Debrid, берётся тот, у кого файл готов.',
      tb_e_helper: 'TorBox не отвечает браузеру напрямую. Укажите помощник (Worker) на странице сервисов.', tb_e_old: 'Помощник (Worker) ещё не знает TorBox. Обновите его.', tb_e_auth: 'TorBox отклонил ключ. Скопируйте его с сайта ещё раз.',
      tb_e_plan: 'Ваш тариф TorBox этого не включает', tb_e_limit: 'Достигнут лимит аккаунта TorBox', tb_e_rate: 'Слишком много запросов к TorBox. Повторите через полминуты.', tb_e_notcached: 'Файл не готов в TorBox', tb_e_gone: 'Файла больше нет в TorBox',
      tb_e_removed: 'TorBox не разрешает этот файл', tb_e_dead: 'Ссылка недействительна', tb_e_pack: 'Этой серии нет в раздаче', tb_e_error: 'TorBox ответил некорректно',
      tb_scan: 'Читаю аккаунт…', tb_scope: 'Готово к просмотру в аккаунте: из торрентов %s, из Usenet %s, из загрузок по ссылкам %s.', tb_scope_old: 'Часть сервиса (%s) блокирует старый помощник (Worker). В приложениях она работает; для сайта нужно обновить Worker.', tb_scope_plan: 'Не входит в тариф: %s',
      tb_k_torrents: 'торренты', tb_k_usenet: 'Usenet', tb_k_webdl: 'загрузки по ссылкам', tb_k_search: 'поиск', tb_dl: 'Скачать в TorBox и играть, когда готово', tb_dl_add: 'Добавляю в TorBox…', tb_dl_p: 'TorBox скачивает: %s% · %s MB/s', tb_dl_wait: 'TorBox готовит файл…'},
  });
  const t = TN.t, esc = TN.esc;
  const valid = (s) => /^[A-Za-z0-9._-]{20,1000}$/.test(String(s || ''));
  const key = () => { const v = TN.get('tb_token', ''); return valid(v) ? String(v) : ''; };
  const on = () => { const v = TN.get('tb_enabled', false); return (v === true || v === 'true') && !!key(); };
  const E_TEXT = {needs_helper: 'helper', helper_refused: 'old', tb_auth: 'auth', tb_plan: 'plan', tb_limit: 'limit', tb_rate: 'rate', tb_notcached: 'notcached', tb_gone: 'gone', tb_removed: 'removed', tb_dead: 'dead', pack_no_match: 'pack', file_mismatch: 'pack'};
  const text = (e) => t(['tb_e', E_TEXT[e && e.code] || 'error'].join('_'));
  const SEARCH_API = 'https://search-api.torbox.app';
  async function http(method, path, o) {
    const headers = {Authorization: 'Bearer ' + key()};
    const host = o.host || API;
    let body, r;
    if (o.json) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(o.json); }
    if (o.form) { body = new FormData(); Object.keys(o.form).forEach((k) => body.append(k, o.form[k])); }
    try {
      if (DEV) r = await fetch(DEV + path, {method, headers, body});
      else {
        if (!G.TNHelper) await TN.loadScript('helper.js');
        r = await G.TNHelper.fetch(host + path, {method, headers, body, via: o.host ? 'try' : 'helper', timeout: o.timeout || 8000, signal: o.signal});      // (the search answers some browsers itself)
      }
    } catch (e) { throw Object.assign(new Error('torbox'), {code: e && /^(needs_helper|helper_refused)$/.test(e.code) ? e.code : 'tb_error'}); }   // never the address: it can hold the key
    return {status: r.status, body: await r.json().catch(() => ({}))};
  }
  let eng = null, libP = null;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const lib = () => libP || (libP = (G.TNLink ? Promise.resolve() : Promise.resolve(TN.loadScript('linkspec.js')).then(() => TN.loadScript('linkcore.js'))).catch((e) => { libP = null; throw e; }));
  const E = () => eng || (eng = create({http, key, load: (k, v) => TN.get(k, v), save: (k, v) => TN.put(k, v), now: () => Date.now(), sleep, match: (f, w, h) => G.TNLink.matchFile(f, w, h)}));
  function setToken(v) {
    if (v && !valid(v)) return false;
    if (eng) eng.reset();
    TN.drop('tb_mem');
    TN.put('tb_token', String(v || '')); TN.put('tb_enabled', !!v);         // '' is stored, not dropped: the sign-out reaches the other devices
    return true;
  }
  const named = (e) => { if (e && e.code !== 'closed') { try { e.message = text(e); } catch (x) { /* read only */ } } return e; };
  // a row with an info hash -> an address, through TorBox alone
  async function resolve(row, o) { try { await lib(); return await E().resolve(row, o); } catch (e) { if (row && row.hash && e && e.code !== 'closed' && !(o && o.pre)) E().miss(String(row.hash).toLowerCase(), e.code); throw named(e); } }
  // through the account that has it. o = {want, signal, rd: (x: {cut, max}) -> Promise<{url, ...}> = the caller's own
  // Real-Debrid way (none = TorBox alone), rdKnown: this row is known to be ready at Real-Debrid}
  async function play(row, o) {
    o = o || {};
    if (!on() || !row || !row.hash) { if (o.rd) return o.rd({}); throw named(Object.assign(new Error(''), {code: 'tb_auth'})); }
    if (!o.rd) return resolve(row, o);
    const hash = String(row.hash).toLowerCase(), X = E();
    if (X.ready(row, o.want)) return Object.assign({}, await X.resolve(row, o), {by: 'tb'});
    if (o.rd && X.isMissed(hash)) return o.rd({});
    const libs = lib().catch(() => null);
    return both({cuts: !!o.cuts, known: X.known(hash), rdKnown: !!o.rdKnown, look: () => X.look(hash), rd: o.rd, tb: async () => { await libs; return resolve(row, o); },
      sleep, aborted: () => !!(o.signal && o.signal.aborted), won: (by) => X.won(hash, by)});
  }
  // the hashes of an open list, asked in one request; the account's list beside it, so that a press needs two requests
  async function warm(rows) {
    if (!on()) return {};
    const X = E(), hs = (rows || []).map((r) => (typeof r === 'string' ? r : r && r.hash)).filter(Boolean);
    if (!hs.length) return {};
    X.account({pre: true}).catch(() => null);
    return X.check(hs, {pre: true}).catch(() => ({}));
  }
  async function prepare(row, o) { if (!on() || !row || !row.hash || E().cached(row.hash) !== true) return null; return resolve(row, Object.assign({}, o, {pre: true})).catch(() => null); }

  // 11.0.3: TorBox as a link source (sources.js find): a source that cannot run says why (SKIP_ codes)
  // 11.16.0: three things side by side - its search of torrents, its search of Usenet, and what the account already holds of
  // this title. One that fails does not take the others with it
  const skipE = (c) => { const e = new Error(c); e.code = 'SKIP_' + c; return e; };
  const seen = {};                                        // which part answered last: '' | old (the helper does not let it through) | plan | error
  const note = (part, e) => { seen[part] = !e ? '' : /helper_refused/.test(e.code) ? 'old' : e.code === 'tb_plan' ? 'plan' : 'error'; };
  async function ask(path, o) {
    const r = await http('GET', path, {host: DEV || SEARCH_API, timeout: 15000, signal: o && o.signal});
    if (r.status === 401) throw skipE('TB_AUTH');
    if (r.status >= 400) throw Object.assign(new Error('TorBox HTTP ' + r.status), {code: r.status === 403 ? 'tb_plan' : tbError(r.body && r.body.error, r.status)});
    return r.body;
  }
  async function search(q, o) {
    if (!key()) throw skipE('TB_NO_KEY');
    if (!on()) throw skipE('TB_OFF');
    const path = searchPath(q), errs = [];
    const part = (name, p) => p.then((x) => { note(name, null); return x; }, (e) => { note(name, e); errs.push(e); return []; });
    const [tor, nzb, own] = await Promise.all([
      path ? part('search', ask(path, o).then(searchRows)) : [],
      path ? part('usearch', ask(usenetPath(q), o).then(usenetRows)) : [],
      ownRows(q, o).catch((e) => { errs.push(e); return []; })]);
    if (tor.length) E().mark(tor.map((x) => x.hash));
    const have = new Set(tor.map((x) => x.hash)), rows = tor.concat(nzb, own.filter((x) => !have.has(x.lazy.hash)));
    if (!rows.length && errs.length) throw errs.find((e) => /^SKIP_/.test(e.code)) || named(errs[0]);
    if (!rows.length && !path) throw skipE('NO_IMDB');
    return rows;
  }
  // the account's own files of one title: by its names, and for an episode by the number in the name
  async function ownRows(q, o) {
    if (!G.TNMyLib) await TN.load('mylib');
    const all = await library(o), M = G.TNMyLib, got = new Set(), out = [];
    [q.title, q.original].concat(q.alts || []).filter(Boolean).slice(0, 12).forEach((n) => M.match(all, n, (x) => [x.title, x.pack], 400).forEach((x) => {
      const label = M.fullName(x.title, x.pack);
      if (got.has(x) || (q.type === 'tv' && q.episode != null && !M.isEpisode(x.title, q, x.pack))) return;
      got.add(x);
      out.push({label, atext: label + ' ' + x.pack, size: x.size, status: 'cached', tb: true, addon: 'TorBox' + (x.kind === 'usenet' ? ' Usenet' : x.kind === 'webdl' ? ' Web' : ''), lazy: {by: 'torbox', kind: x.kind, id: x.id, file: x.file, hash: x.hash, name: x.title}});
    }));
    return out;
  }
  // 11.15.4 (owner: every source): the account's own library in the general search - every video file TorBox holds ready, read
  // once in 10 minutes. 11.16.0: all three parts of the account (torrents, Usenet, web downloads)
  let libList = null, libRun = null, libGen = 0;
  const libDrop = () => { libList = null; libRun = null; libGen++; };
  async function readPart(kind, o) {
    const out = [], PAGE = 1000;
    for (let p = 0; p < 4; p++) {
      const a = await E().api('GET', '/' + kind + '/mylist?limit=' + PAGE + '&offset=' + p * PAGE, {signal: o && o.signal}).catch((e) => { if (e.code === 'tb_gone' || p) return []; throw e; });
      out.push(...libRows(a, kind));
      if (!Array.isArray(a) || a.length < PAGE) break;
    }
    return out;
  }
  async function library(o) {
    if (!on()) return [];
    if (!(o && o.fresh) && libList && libList.k === key() && Date.now() - libList.at < 600000) return libList.l;
    // 11.17.0: one search asks from several places (its library, its torrents, the names in each language): one reading for all.
    // It is nobody's to abort: whoever leaves only stops waiting
    if (libRun && libRun.k === key() && !(o && o.fresh)) return left(libRun.p, o);
    const run = libRun = {k: key(), p: readAll().finally(() => { if (libRun === run) libRun = null; })};
    run.p.catch(() => null);
    return left(run.p, o);
  }
  const left = (p, o) => { const s = o && o.signal; if (!s) return p; const no = () => Object.assign(new Error('closed'), {code: 'closed', name: 'AbortError'}); return s.aborted ? Promise.reject(no()) : new Promise((y, n) => { s.addEventListener('abort', () => n(no()), {once: true}); p.then(y, n); }); };
  async function readAll() {
    const gen = libGen, k0 = key();
    await lib();
    sweepX();
    const ks = Object.keys(KINDS), errs = [];
    const got = await Promise.all(ks.map((k) => readPart(k).then((l) => { note(k, null); return l; }, (e) => { note(k, e); errs.push(e); return []; })));
    if (errs.length === ks.length) throw named(errs[0]);
    const l = [].concat(...got);
    // (a part that failed for a moment is asked again at the next search; one the helper or the plan refuses is not worth it)
    if (gen === libGen && k0 === key() && !ks.some((k) => seen[k] === 'error')) libList = {k: k0, at: Date.now(), l};
    return l;
  }
  async function libUrl(x) {
    const K = KINDS[x.kind] || KINDS.torrents, kind = KINDS[x.kind] ? x.kind : 'torrents', p = {token: key(), file_id: x.file, append_name: 'true'};
    p[K.id] = x.id;
    let u = '';
    try { u = String((await E().api('GET', '/' + kind + '/requestdl?' + new URLSearchParams(p))) || ''); } catch (e) { throw named(e); }
    if (!/^https:\/\//i.test(u)) throw named(Object.assign(new Error(''), {code: 'tb_error'}));
    try { if (G.TNPlayLadder) G.TNPlayLadder.remember(u, {tb: {id: x.id, file: x.file, type: K.stream}}); } catch (e) { /* optional */ }
    return u;
  }
  // ---------------------------------------------------------------- 11.16.0: one Usenet / web / torrent item -> an address
  //   x = {kind, id, file}                 a file of the account
  //     | {kind: 'usenet', nzb, name}      a Usenet result: added only if TorBox has it ready
  //   o = {want, say, signal}
  const gone = (o) => !!(o && o.signal && o.signal.aborted);
  const mylist = (kind, id) => E().api('GET', '/' + kind + '/mylist?bypass_cache=true&id=' + encodeURIComponent(id)).then((a) => (Array.isArray(a) ? a[0] : a) || {});
  function pickOf(files, want) {
    const fs = slim(files), m = want && want.type ? G.TNLink.matchFile(fs, want, {}) : null;
    if (m && !m.error) return {id: m.fileId, name: m.name, size: m.size};
    if (m && want.type === 'tv' && fs.filter((f) => VID.test(f.name)).length > 1) throw named(Object.assign(new Error(''), {code: 'pack_no_match'}));
    const v = fs.filter((f) => VID.test(f.name)).sort((a, b) => b.size - a.size)[0] || (fs.length === 1 ? fs[0] : null);
    if (!v) throw named(Object.assign(new Error(''), {code: 'tb_dead'}));
    return v;
  }
  const idOf = (kind, d) => { const v = d && (d[KINDS[kind].add] != null ? d[KINDS[kind].add] : d[KINDS[kind].id] != null ? d[KINDS[kind].id] : d.id); return v == null ? '' : String(v); };
  // what this device added by itself (a ready Usenet item, only to play it) leaves the account after 4 hours
  const X = () => TN.get('tb_xadd', {}) || {};
  function sweepX() {
    const j = X(), due = Object.keys(j).filter((k) => j[k] < Date.now());
    if (!due.length) return;
    due.forEach((k) => { const [kind, id] = k.split(':'); delete j[k]; if (KINDS[kind]) { const b = {operation: 'delete'}; b[KINDS[kind].id] = Number(id); E().api('POST', '/' + kind + '/control' + (kind === 'usenet' ? 'usenetdownload' : kind === 'webdl' ? 'webdownload' : 'torrent'), {json: b, del: true}).catch(() => null); } });
    TN.put('tb_xadd', j);
  }
  async function openItem(x, o) {
    await lib();
    if (x.id != null && x.id !== '' && x.file != null) return {url: await libUrl(x), size: x.size, name: x.name};
    if (x.link) return fetchAll({link: x.link}, o);          // a link the viewer pasted: a file host page, an .nzb
    if (x.kind !== 'usenet' || !x.nzb) throw named(Object.assign(new Error(''), {code: 'tb_dead'}));
    // 11.17.0: an item that is in the account already (a search row can be the viewer's own) is played and left alone: only what this
    // press added goes after 4 hours. No list = nothing is called ours
    let d, had = null;
    try { const a = await E().api('GET', '/usenet/mylist?bypass_cache=true&limit=1000&offset=0'); had = Array.isArray(a) && a.length < 1000 ? new Set(a.map((y) => String(y && y.id))) : null; } catch (e) { if (e.code === 'tb_gone') had = new Set(); }
    try { d = await E().api('POST', '/usenet/createusenetdownload', {form: {link: x.nzb, name: String(x.name || '').slice(0, 200), add_only_if_cached: 'true', as_queued: 'false'}}); } catch (e) { throw named(e); }
    const id = idOf('usenet', d);
    if (!id) throw named(Object.assign(new Error(''), {code: 'tb_error'}));
    if (had && !had.has(id)) { const j = X(); j['usenet:' + id] = Date.now() + 4 * 3600000; TN.put('tb_xadd', j); }
    return follow('usenet', id, Object.assign({}, o, {max: 20000}));
  }
  // waits until TorBox has the item ready, and says how far it is
  async function follow(kind, id, o) {
    const say = (s) => { try { if (o && o.say) o.say(s); } catch (e) { /* the page's */ } }, end = Date.now() + ((o && o.max) || 900000);
    for (let n = 0; ; n++) {
      if (gone(o)) throw Object.assign(new Error('closed'), {code: 'closed'});
      const m = await mylist(kind, id).catch((e) => { if (/^tb_(rate|error)$/.test(e.code) && n < 200) return null; throw named(e); });
      if (m && (m.download_present || (m.cached && (m.files || []).length))) {
        const f = pickOf(m.files, o && o.want);
        return {url: await libUrl({kind, id, file: f.id}), size: f.size, name: f.name};
      }
      if (m && /^(error|failed|missing)/i.test(String(m.download_state || ''))) throw named(Object.assign(new Error(''), {code: 'tb_dead'}));
      if (Date.now() > end) throw named(Object.assign(new Error(''), {code: 'tb_notcached'}));
      if (m) { const p = Number(m.progress) || 0; say(p > 0 ? t('tb_dl_p', Math.min(100, Math.floor(p <= 1 ? p * 100 : p)), ((Number(m.download_speed) || 0) / 1048576).toFixed(1)) : t('tb_dl_wait')); }
      await sleep(n < 5 ? 1000 : 4000);
    }
  }
  // the viewer chose to download at TorBox: x = {hash, trackers} | {link: a file host's address or an .nzb}. It stays in the account
  async function fetchAll(x, o) {
    await lib();
    if (!on()) throw named(Object.assign(new Error(''), {code: 'tb_auth'}));
    if (o && o.say) o.say(t('tb_dl_add'));
    const kind = x.hash ? 'torrents' : /\.nzb(?:$|[?#])/i.test(x.link) ? 'usenet' : 'webdl';
    const form = x.hash ? {magnet: 'magnet:?xt=urn:btih:' + x.hash + (x.trackers || []).map((u) => '&tr=' + encodeURIComponent(u)).join(''), allow_zip: 'false'} : {link: x.link};
    let d;
    try { d = await E().api('POST', '/' + kind + '/create' + (kind === 'torrents' ? 'torrent' : kind === 'usenet' ? 'usenetdownload' : 'webdownload'), {form}); } catch (e) { throw named(e); }
    const id = idOf(kind, d);
    if (!id) throw named(Object.assign(new Error(''), {code: 'tb_error'}));
    // the viewer asked for it: it stays, also when a press of this device had added it before (its cleanup would delete it)
    const j = X(); if (j[kind + ':' + id]) { delete j[kind + ':' + id]; TN.put('tb_xadd', j); }
    if (kind === 'torrents') E().keep(id);
    libDrop();
    return follow(kind, id, o).then((f) => { libDrop(); return f; });      // (ready now: the next search finds it)
  }
  // what of the service this device reaches now -> a line for the settings
  async function scope() {
    const l = await library({fresh: true}), n = (k) => l.filter((x) => x.kind === k).length, names = (w) => Object.keys(KINDS).concat('search').filter((k) => seen[k] === w).map((k) => t('tb_k_' + k)).join(', ');
    return [t('tb_scope', n('torrents'), n('usenet'), n('webdl')), names('old') ? t('tb_scope_old', names('old')) : '', names('plan') ? t('tb_scope_plan', names('plan')) : ''].filter(Boolean).join(' ');
  }
  let said = '';
  function settingsPanel(el) {
    if (!el) return;
    const has = !!key();
    el.innerHTML = `<p class="hint" id="tb_st" role="status">${esc(has ? t('tb_saved') : t('tb_none'))}</p>` +
      `<form class="links" id="tb_f"><input id="tb_in" type="password" autocomplete="off" spellcheck="false" dir="ltr" style="flex:1 1 220px;min-width:0;min-height:44px;background:var(--panel);color:var(--text);border:1px solid var(--muted);border-radius:10px;padding:9px 14px;font:inherit" ` +
      `placeholder="${esc(has ? '••••••••' : t('tb_key'))}" aria-label="${esc(t('tb_key'))}"><button class="btn" type="submit">${esc(t('tb_save'))}</button>` +
      (has ? `<button class="btn ghost" type="button" id="tb_x">${esc(t('tb_clear'))}</button>` : '') + '</form>' +
      (has ? `<label style="display:flex;gap:10px;align-items:center;min-height:44px"><input type="checkbox" id="tb_sw" style="width:22px;height:22px"${on() ? ' checked' : ''}><span>${esc(t('tb_on'))}</span></label>` : '') +
      `<p class="hint">${esc(t('tb_note'))}</p>`;
    const st = el.querySelector('#tb_st'), changed = () => TN.emit('settings', 'torbox');
    el.querySelector('#tb_f').onsubmit = (e) => {
      e.preventDefault();
      const inp = el.querySelector('#tb_in'), v = inp.value.trim();
      if (!valid(v)) { st.textContent = t('tb_bad'); return; }
      inp.value = '';
      const old = [TN.get('tb_token', ''), TN.get('tb_enabled', false)];
      setToken(v);
      st.textContent = t('tb_checking');
      E().user().then(() => { settingsPanel(el); changed(); }, (x) => {
        if (x.code === 'tb_auth') { TN.put('tb_token', old[0]); TN.put('tb_enabled', old[1]); }      // refused: what was there before stays
        said = text(x); settingsPanel(el); changed();
      });
    };
    const x = el.querySelector('#tb_x'), sw = el.querySelector('#tb_sw');
    // what this device added goes first, while the key is still here
    if (x) x.onclick = () => { x.disabled = true; E().sweep(1e12).catch(() => 0).then(() => { setToken(''); settingsPanel(el); changed(); const i = el.querySelector('#tb_in'); if (i) i.focus(); }); };
    if (sw) sw.onchange = () => { TN.put('tb_enabled', !!sw.checked); changed(); };
    if (said) { st.textContent = said; said = ''; }
    else if (on()) E().user().then((u) => { if (!st.isConnected) return; const who = t('tb_user', (u && u.email) || '', String((u && u.premium_expires_at) || '').slice(0, 10)); st.textContent = who + ' ' + t('tb_scan'); scope().then((x) => { if (st.isConnected) st.textContent = who + '. ' + x; }, () => { if (st.isConnected) st.textContent = who; }); }).catch((e) => { if (st.isConnected) st.textContent = text(e); });
  }
  const api = {kinds: [], label: 'TorBox', on, hasToken: () => !!key(), setToken, search, resolve, play, warm, prepare, cached: (h) => (on() ? E().cached(h) : null), ready: (r, w) => (on() ? E().ready(r, w) : null), forget: (r, w) => E().forget(r, w), miss: (h) => E().miss(String(h || '').toLowerCase(), ''),
    library, libUrl, openItem, fetchAll, scope, waitText: () => t('tb_dl'), sweep: (a) => E().sweep(a), user: () => E().user(), settingsPanel, text,
    // 11.2.x: TorBox's own stream of a ready file (HLS, a picture and sound every device decodes) for the play ladder
    stream: (id, file, type) => E().api('GET', '/stream/createstream?' + new URLSearchParams({id: String(id), file_id: String(file || 0), type: type || 'torrent'}))};
  G.TNTorBox = api;
  TN.registerProvider('torbox', api);
  // the cleanup: nothing is asked while the journal holds nothing that is past its time
  const tick = () => { if (key() && jDue(TN.get('tb_journal', {}) || {}, Date.now()).length) E().sweep().catch(() => 0); };
  setTimeout(tick, 8000); setInterval(tick, 600000);
})(typeof self !== 'undefined' ? self : globalThis);
