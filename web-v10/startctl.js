'use strict';
// TeleNova 7.1 - startctl.js: "start within 5 s" (design_faststart Part B section 2). The start controller.
// Pure logic: no DOM, no network, ES2019, an injected clock. player.js feeds it what it sees and does what it answers.
// Node tests: src/qa/web/t_faststart.js.
//
// PUBLIC API (self.TNStart, and module.exports under Node)
//   make({now, budget = 5000, tick = 250, net: {bw (bit/s), bwAge (ms), rtt (ms)}, plat}) -> ctl
//     plat: 'desktop' | 'ios' | 'android' | 'tv' (scouts: element scouts only on desktop with a line >= 3 Mbit/s)
//   ctl.begin({kind, primary: row, candidates: [row]})   row = {idx, kind: 'file'|'hls'|'tg'|'engine'|'embed',
//       status ('cached'|'direct'|'rd'|...), bitrate (bit/s, optional)}. Status 'rd' rows never enter (F2 / M5).
//   ctl.signal(ev, info)  ev: 'resolved' | 'src_set' | 'bytes' ({n}: total bytes so far of the CURRENT link) |
//       'metadata' | 'held_ready' | 'frame' | 'error' ({why, hard}) | 'flood' ({until}) | 'preroll_on' |
//       'preroll_off' | 'eng_on' | 'eng_off' | 'blocked' | 'unblocked' | 'scout' ({idx, verdict: 'ok'|'bad'|'timeout',
//       bytes}) | 'tg_part' (part 0 of a Telegram link arrived)
//       A signal carries the link it is about in info.idx; a signal of a link that is not current is ignored
//       (except 'scout').
//   ctl.step() -> [action]   called every `tick` ms. action = {a, ...}:
//       {a:'promote', idx, why, restartAi}  switch to that row now (fast: no card, no 900 ms wait)
//       {a:'scout', idx, mode: 'element'|'fetch'|'tg'|'pre', bytes}   check that row quietly (never played)
//       {a:'status', key, args}            the start status line (pl_st_* strings in player.js)
//       {a:'miss', stage}                  the 5 s budget was missed (TNPerf 'budget_miss')
//       {a:'heavy'} | {a:'stuck'}          the 5 s card: the link is valid but heavy / nothing is moving
//       {a:'giveup'}                       no candidate is left after a hard error: the caller's error card
//       {a:'tg_health'}                    a Telegram part 0 is late: ask TG.health() (no duplicate read, F13)
//   ctl.state() -> {t, cur, tries, stage, done, net, blocked, hold, scouts, scoutBytes, missed}
//   ctl.netTime() -> net start time (T_ff - T0 - blocked - hold) once the frame came, else null
// Helpers (pure): fbDeadline(rtt), loadDeadline(bytes, bw, rtt, floor), tgPartDeadline(bw),
//   engineDeadlines(bw), hlsStartLevel(levels (bit/s), bw), usableBw(net, downlink), scoutMode(plat, bw, row)
// Rules kept from the design: deadlines run on the wall clock (also during the AI pre-roll); progress cancels only a
// promotion, never a deadline; the last switch decision is at 3500 ms (F11) except after a hard error; at most 1 scout
// before 3500 and 2 after; fetch-scout bytes <= 512 KB in all; a scout timeout never marks a row bad (F4);
// at most CHAIN_MAX = 5 links are tried.
(function (G) {
  const CHAIN_MAX = 5;
  const LAST_SWITCH = 3500;
  const LINK_READY = 1200;
  const META_BY = 3000;
  const RATE_AT = 2500;
  const SCOUT_BYTES = 131072;
  const SCOUT_TOTAL = 524288;
  const MB = 1048576;

  const fbDeadline = (rtt) => Math.max(2000, 8 * (Number(rtt) || 0));
  // a total-time limit is never shorter than the bytes need on this line (F6)
  function loadDeadline(bytes, bw, rtt, floor) {
    const b = Number(bw) || 0;
    const need = b > 0 ? (bytes * 8 / b) * 1000 * 1.5 + 2 * (Number(rtt) || 0) : 0;
    return Math.round(Math.max(floor || 0, need));
  }
  const tgPartDeadline = (bw) => Math.max(1500, loadDeadline(512 * 1024, bw, 0, 0) + 800);
  const engineDeadlines = (bw) => ({ready: 2000, load: loadDeadline(MB, bw, 0, 3000), play: 2000});
  // 7.2 (4יב): a torrent row on this device's engine: metadata, then the first bytes (slower start, said honestly)
  const p2pDeadlines = () => ({meta: 8000, firstBytes: 15000});
  // HLS first level: the highest with bitrate <= bw / 4 (6 s fragments, first fragment <= 1.5 s), else 0 (F24)
  function hlsStartLevel(levels, bw) {
    const b = Number(bw) || 0;
    const rate = (x) => Number(x && x.bitrate != null ? x.bitrate : x) || 0;
    let best = 0, top = -1;
    (levels || []).forEach((x, i) => { const r = rate(x); if (b > 0 && r > 0 && r <= b / 4 && r > top) { top = r; best = i; } });
    if (top < 0) { let lo = Infinity; (levels || []).forEach((x, i) => { const r = rate(x); if (r > 0 && r < lo) { lo = r; best = i; } }); }
    return best;
  }
  // the measured line: older than 10 min counts as unknown; capped by navigator.connection.downlink (Mbit/s)
  function usableBw(net, downlink) {
    const n = net || {};
    let bw = Number(n.bw) || 0;
    if (n.bwAge != null && Number(n.bwAge) > 600000) bw = 0;
    const d = Number(downlink) || 0;
    if (bw > 0 && d > 0) bw = Math.min(bw, d * 1e6);
    return bw;
  }
  function scoutMode(plat, bw, row) {
    const k = row && row.kind;
    if (k === 'embed') return 'pre';
    if (k === 'tg') return 'tg';
    if (k === 'engine' || k === 'hls') return 'fetch';
    return plat === 'desktop' && (Number(bw) || 0) >= 3e6 ? 'element' : 'fetch';
  }

  function make(opt) {
    const o = opt || {};
    const now = typeof o.now === 'function' ? o.now : () => Date.now();
    const budget = o.budget || 5000;
    const plat = o.plat || 'desktop';
    const net = o.net || {};
    const bw = usableBw(net, o.downlink);
    const rtt = Number(net.rtt) || 0;
    const FB = fbDeadline(rtt);
    // V10 P6 (o.race): a link whose first bytes were already read takes over a link without a byte also past
    // LAST_SWITCH (a slow second link is proven later). The 2 s deadline stays: the planned 4 s was measured slower
    let t0 = 0, began = false, done = false, ffAt = 0, missed = false, card = '';
    let cur = null, link = null, tries = 0;
    let queue = [];
    const scouts = {};                       // idx -> {mode, at, verdict, bytes}
    let scoutBytes = 0, nScouts = 0;
    let floodUntil = 0, engOn = false;
    let blocked = 0, blockAt = 0;
    let preOn = 0, preOff = 0, heldAt = 0;
    let out = [];
    let lastStatus = '';
    const el = () => now() - t0;
    const push = (a) => { out.push(a); };
    const status = (key, args) => { const k = key + '|' + (args || []).join(','); if (k === lastStatus) return; lastStatus = k; push({a: 'status', key, args: args || []}); };
    const fresh = (row) => ({row, at: el(), resolvedAt: -1, srcAt: -1, fbAt: -1, metaAt: -1, bytes: 0, bytesAt3k: -1, tgPartAt: -1, health: false, scouted: false});
    const tgBlocked = () => floodUntil > now() + 3000;
    const eligible = (r) => r && r.status !== 'rd' && !(r.kind === 'tg' && tgBlocked());

    function nextRow(pref) {
      // a live (ok) scout first, then the queue order; the row leaves the queue when taken
      const live = queue.find((r) => scouts[r.idx] && scouts[r.idx].verdict === 'ok' && eligible(r));
      const r = live || (pref ? queue.find(pref) : null) || queue.find(eligible);
      if (!r) return null;
      queue = queue.filter((x) => x !== r);
      return r;
    }
    function promote(why, hard, late) {
      if (done) return false;
      // RD start: a Real-Debrid link is never left for a guess (an iPhone shows no byte count before the metadata, the
      // built-in engine none at all): player.js tries its own second address first and moves only when nothing arrives
      if (!hard && cur && cur.steady) return false;
      if (!hard && !late && el() > LAST_SWITCH) return false;
      if (tries >= CHAIN_MAX) { if (hard) { push({a: 'giveup'}); done = true; } return false; }
      const r = nextRow();
      if (!r) { if (hard) { push({a: 'giveup'}); done = true; } return false; }
      tries++;
      cur = r; link = fresh(r);
      push({a: 'promote', idx: r.idx, why, restartAi: !!engOn});
      status('pl_st_alt', [tries, Math.min(CHAIN_MAX, tries + queue.length)]);
      return true;
    }
    function scout(why) {
      const limit = el() < LAST_SWITCH ? 1 : 2;
      if (nScouts >= limit || done || (cur && cur.steady)) return false;
      const r = queue.find((x) => eligible(x) && !scouts[x.idx]);
      if (!r) return false;
      const mode = scoutMode(plat, bw, r);
      const bytes = mode === 'fetch' ? Math.min(SCOUT_BYTES, SCOUT_TOTAL - scoutBytes) : 0;
      if (mode === 'fetch' && bytes <= 0) return false;
      scoutBytes += bytes; nScouts++;
      scouts[r.idx] = {mode, at: el(), verdict: '', bytes: 0, why};
      push({a: 'scout', idx: r.idx, mode, bytes});
      return true;
    }

    const ctl = {
      begin(b) {
        const x = b || {};
        t0 = now(); began = true; done = false;
        cur = x.primary || null; link = cur ? fresh(cur) : null; tries = cur ? 1 : 0;
        queue = (x.candidates || []).filter((r) => r && r !== cur && r.status !== 'rd').slice(0, CHAIN_MAX - 1);
        out = [];
        status('pl_st_find', []);
        return ctl;
      },
      signal(ev, info) {
        const i = info || {};
        if (!began) return;
        const mine = !(i.idx != null && cur && i.idx !== cur.idx);
        switch (ev) {
          case 'scout': {
            const sc = scouts[i.idx];
            if (sc) { sc.verdict = i.verdict || ''; sc.bytes = Number(i.bytes) || 0; }
            return;
          }
          case 'flood': floodUntil = Number(i.until) || 0; return;
          case 'preroll_on': if (!preOn) preOn = el(); return;
          case 'preroll_off': if (!preOff) preOff = el(); return;
          case 'eng_on': engOn = true; return;
          case 'eng_off': engOn = false; return;
          case 'blocked': if (!blockAt) blockAt = now(); return;
          case 'unblocked': if (blockAt) { blocked += now() - blockAt; blockAt = 0; } return;
          default: break;
        }
        if (!mine || !link || done) return;
        const t = el();
        if (ev === 'resolved' && link.resolvedAt < 0) link.resolvedAt = t;
        else if (ev === 'src_set' && link.srcAt >= 0) { link = fresh(cur); link.srcAt = t; link.resolvedAt = t; }   // the player's own failover
        else if (ev === 'src_set' && link.srcAt < 0) { link.srcAt = t; if (link.resolvedAt < 0) link.resolvedAt = t; status('pl_st_conn', [i.host || '']); }
        else if (ev === 'bytes') { link.bytes = Math.max(link.bytes, Number(i.n) || 0); if (link.fbAt < 0 && link.bytes > 0) { link.fbAt = t; status('pl_st_load', [Math.round(link.bytes / MB * 10) / 10]); } }
        else if (ev === 'tg_part') { if (link.tgPartAt < 0) link.tgPartAt = t; if (link.fbAt < 0) link.fbAt = t; }
        else if (ev === 'metadata' && link.metaAt < 0) { link.metaAt = t; if (link.fbAt < 0) link.fbAt = t; }
        else if (ev === 'held_ready') { if (!heldAt) heldAt = t; if (link.metaAt < 0) link.metaAt = t; }
        else if (ev === 'frame') { done = true; ffAt = t; }
        else if (ev === 'error') promote(i.why || 'error', i.hard !== false);
      },
      step() {
        if (!began || done) { const r = out; out = []; return r; }
        const t = el(), L = link, r0 = cur;
        if (blockAt) { const r = out; out = []; return r; }       // a big Play button: the viewer's time is not ours
        // 7.2 (4יב): a torrent row (kind 'p2p'): an honest status line; picked by the viewer -> no promotion before the
        // first bytes deadline (15 s), the miss is stage 'p2p' and never a link failure; auto-chosen -> the usual 3500
        // switch to a ready non-torrent row
        if (r0 && r0.kind === 'p2p' && L) {
          if (L.fbAt < 0) status('pl_st_p2p', [Number(r0.peers) || 0]);
          if (!r0.picked && L.fbAt < 0 && t >= LAST_SWITCH && t < LAST_SWITCH + (o.tick || 250) && cur === r0 && queue.some((x) => eligible(x) && x.kind !== 'p2p')) promote('p2p_slow', false);
          // V10 P8 (r0.v10): no piece by the deadline = a dead swarm: the next link, when there is one
          if (cur === r0 && L.fbAt < 0 && t - L.at >= p2pDeadlines().firstBytes && !missed) {
            missed = true; push({a: 'miss', stage: 'p2p'});
            if (!(r0.v10 && promote('p2p_no_peers', false, true))) { card = 'stuck'; push({a: card}); }
          }
          if (cur === r0) { const r = out; out = []; return r; }
        }
        // Telegram: a FLOOD wait longer than 3 s -> the next non-Telegram row at once (F13)
        if (r0 && r0.kind === 'tg' && tgBlocked() && t <= LAST_SWITCH) promote('flood', false);
        else if (L) {
          const since = L.srcAt >= 0 ? t - L.srcAt : -1;
          // 7.1 (fix): only the first link; a promoted row is resolved by the player's chain (a Telegram / embed row
          // opens in more than 1.2 s and is never torn down mid-open)
          if (L.resolvedAt < 0 && tries <= 1 && t - L.at >= LINK_READY && t <= LAST_SWITCH) promote('link_ready', false);
          else if (r0.kind === 'tg' && since >= 0 && L.tgPartAt < 0 && since >= tgPartDeadline(bw) && !L.health) { L.health = true; push({a: 'tg_health'}); scout('tg_late'); }
          else if (since >= FB && L.fbAt < 0 && !L.scouted) { L.scouted = true; scout('first_byte'); }
          // no first byte at all past the deadline and a scout already proved another row: it takes over now
          if (cur === r0 && since >= FB && L.fbAt < 0 && (o.race || t <= LAST_SWITCH) && queue.some((x) => scouts[x.idx] && scouts[x.idx].verdict === 'ok')) promote('first_byte', false, !!o.race);
          // the rate check: by 3000 the link must hold 1.5 s of video at the row's bitrate. It is projected from 2500
          // so a lighter row can be scouted and promoted while a switch still ends inside the budget ("slow but valid")
          const br = Number(r0.bitrate) || 0;
          if (t >= RATE_AT && L.metaAt >= 0 && br > 0 && !L.rated) {
            L.rated = true;
            const span = Math.max(1, t - (L.fbAt >= 0 ? L.fbAt : t));
            const proj = L.bytes + (L.bytes / span) * Math.max(0, META_BY - t);
            if (proj < br * 1.5 / 8) { L.slow = true; if (!L.scouted) { L.scouted = true; scout('rate'); } }
          }
          if (L.slow && cur === r0 && t <= LAST_SWITCH && queue.some((x) => scouts[x.idx] && scouts[x.idx].verdict === 'ok')) promote('slow', false);
          if (t >= META_BY && L.bytesAt3k < 0) L.bytesAt3k = L.bytes;
          if (t >= META_BY && L.metaAt < 0 && !L.scouted) { L.scouted = true; scout('metadata'); }
          if (t >= LAST_SWITCH && t < LAST_SWITCH + (o.tick || 250) && cur === r0) {
            const br = Number(r0.bitrate) || 0;
            const slow = L.metaAt >= 0 && br > 0 && L.bytesAt3k >= 0 && L.bytesAt3k < br * 1.5 / 8;
            // progress (bytes flowing) cancels the promotion, never the deadline
            const live = queue.some((x) => scouts[x.idx] && scouts[x.idx].verdict === 'ok');
            // 7.1 (fix): only a live (ok) scout replaces a link at 3500 (design: "promote a live scout; if none,
            // scout"); a slow-but-valid link whose moov lands at 4-6 s is never dropped for an unproven row (F6)
            if (L.metaAt < 0 && live && (L.fbAt < 0 || L.bytes < 65536)) promote('metadata', false) || scout('metadata');
            else if (L.metaAt < 0) scout('metadata');
            else if (slow) { const ok = queue.find((x) => scouts[x.idx] && scouts[x.idx].verdict === 'ok'); if (ok) promote('slow', false); }
          }
        }
        if (t >= 3000) status('pl_st_wait', [Math.floor(t / 1000)]);
        // the budget counts net time: a ready video held by the AI pre-roll is not late
        const holding = preOn && !preOff && heldAt ? t - Math.max(preOn, heldAt) : hold();
        if (t - blocked - holding >= budget && !missed) {
          missed = true;
          push({a: 'miss', stage: !L ? 'link' : L.metaAt >= 0 ? 'first_frame' : L.fbAt >= 0 ? 'metadata' : 'first_byte'});
          card = L && L.fbAt >= 0 ? 'heavy' : 'stuck';
          push({a: card});
        }
        const r = out; out = []; return r;
      },
      state() {
        return {t: began ? el() : 0, cur: cur ? cur.idx : null, tries, stage: link ? (link.metaAt >= 0 ? 'metadata' : link.fbAt >= 0 ? 'first_byte' : link.srcAt >= 0 ? 'src_set' : 'resolving') : 'none',
          done, net: ctl.netTime(), blocked, hold: hold(), scouts: nScouts, scoutBytes, missed, card};
      },
      netTime() { return ffAt ? ffAt - blocked - hold() : null; }
    };
    // the time the pre-roll held a video that was already ready
    function hold() { if (!preOff || !preOn) return 0; return Math.max(0, preOff - Math.max(preOn, heldAt || preOff)); }
    return ctl;
  }

  const api = {make, fbDeadline, loadDeadline, tgPartDeadline, engineDeadlines, p2pDeadlines, hlsStartLevel, usableBw, scoutMode, CHAIN_MAX, LAST_SWITCH};
  G.TNStart = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : globalThis);
