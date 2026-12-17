'use strict';
// 11.6.0 (owner's ask, 17/12): Continue watching (#/continue) - marking a video where viewing stopped.
//   * The player's "Mark" button (left of "Links") marks the video now: a stop at the current time, and the video
//     joins Continue watching. From then on the video is TRACKED: every later stop moves the lock to that stop.
//   * A stop: the player is closed before the end credits (and did not close by itself at the end), or playback stays
//     paused for exactly 15 minutes (a timer that starts at the pause, is cancelled by play, fires once). A press of
//     Mark is a stop too.
//   * The lock = the place the NEXT playback starts from (from Continue watching or from the normal page). It is used
//     once: when that playback really starts it is consumed, and the next stop sets a new one.
//   * The end: the player closes (by the viewer or by itself) once the end credits started, or the video ended -> the
//     video leaves Continue watching and its mark is cleared. 11.8.1 (owner's answer 3): its History (all its stops and a
//     "finished" line) is saved to Google Drive (TNGdrive.archiveMarks) and deleted from the app; until Drive takes it,
//     it waits in an outbox (st.out). History shows only the viewings not completed yet.
//   * End credits: the credits segment the player already knows (skipintro.js: chapters / intro DB) when it lies in the
//     second half; else the app's own "watched" rule (shell_core continueWatching: under 3 minutes left or 95 % in),
//     never earlier than 80 % of the video.
//   * Only marked videos are tracked (a question for the owner: track every video by itself?).
// Kept per user in this browser (TN.put('marks'): {v: 1, u: {<user id>: {items: {key: item}, hist: {key: entry}, gone, out, sent}}}).
// The player (player.js) asks self.TNMarks.event(name, info, get) at: start (-> {t, d} the place to start at),
// playing, play, pause, ended, close, mark. info = {sid, key, pos, dur, ended, paused, started, segs, title, sub,
// poster, history, meta}.
// Plain logic (creditsAt, finished, addStop, finish, ...) and the event controller (make) run in node: t_marks.js.
// Syntax: ES2019 only (TV browsers).
(function (root) {
  // 11.8.0: History kept 200 videos (the owner asked it to hold every video that was in Continue watching, with its
  // stops): now up to 5000, within about 1.2 M characters of this browser's storage (the oldest go first, never one
  // still in Continue watching). The copy that travels in the sync is cut apart (websync.js marksCopy). Tombstones: 300.
  const PAUSE_MS = 15 * 60 * 1000, PEND_MS = 10 * 60 * 1000, MAX_HIST = 5000, HIST_CHARS = 1200000, MAX_STOPS = 50, SAME = 2, MAX_GONE = 300;
  const WHY = ['mark', 'close', 'pause'];

  // ---------------------------------------------------------------- plain logic
  const num = (x) => (Number(x) > 0 && isFinite(Number(x)) ? Number(x) : 0);
  const isDict = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  // the second at which the end credits start
  function creditsAt(dur, segs) {
    const d = num(dur);
    if (!d) return 0;
    const c = (Array.isArray(segs) ? segs : []).filter((g) => g && g.kind === 'credits' && num(g.start) >= d * 0.5 && num(g.start) < d)
      .sort((a, b) => a.start - b.start)[0];
    if (c) return Number(c.start);
    return Math.max(d * 0.8, Math.min(d - 180, d * 0.95));
  }
  // the viewing reached its end: the video ended by itself, or it stopped inside the end credits
  const finished = (pos, dur, segs, ended) => !!ended || (num(dur) > 0 && Number(pos) >= creditsAt(dur, segs));
  // 11.8.0: + gone {key: ms}: the time a video left Continue watching (removed, or watched to the end) - the sync's
  // per-item merge (websync.js marksMerge) drops a copy of that video from another device that changed before then
  // (bn_marks travelled as one value: a removed video came back from the other device, two edits lost one side)
  // 11.8.1: + out {key: History entry} (watched to the end, waiting for Google Drive) and sent {key: done ms} (saved to
  // Drive: the copies of that viewing on other devices go too)
  function blank() { return {items: {}, hist: {}, gone: {}, out: {}, sent: {}}; }
  function norm(st) {
    const o = isDict(st) ? st : {};
    return {items: isDict(o.items) ? o.items : {}, hist: isDict(o.hist) ? o.hist : {}, gone: isDict(o.gone) ? o.gone : {},
      out: isDict(o.out) ? o.out : {}, sent: isDict(o.sent) ? o.sent : {}};
  }
  // what is kept to draw and reopen a video (nothing else of the player's request)
  function facts(info) {
    const m = isDict(info.meta) ? info.meta : {}, h = isDict(info.history) ? info.history : {};
    const meta = {};
    ['type', 'id', 'imdb', 'season', 'episode', 'year', 'title', 'original'].forEach((k) => { if (m[k] != null && typeof m[k] !== 'object') meta[k] = m[k]; });
    const entry = {key: String(info.key)};
    ['label', 'thumb', 'play', 'fanart'].forEach((k) => { if (typeof h[k] === 'string' && h[k]) entry[k] = h[k]; });
    return {title: String(info.title || entry.label || info.key), sub: String(info.sub || ''), poster: String(info.poster || entry.thumb || ''),
      release: typeof m.release === 'string' ? m.release.slice(0, 200) : '', meta, entry};
  }
  function trimHist(st, chars) {                  // 11.8.0: by size (chars: tests), not by 200
    const lim = chars || HIST_CHARS;
    const ks = Object.keys(st.hist).sort((a, b) => ((st.hist[a] || {}).last || 0) - ((st.hist[b] || {}).last || 0));   // oldest first
    let n = ks.length, size = JSON.stringify(st.hist).length;
    for (const k of ks) {
      if (n <= MAX_HIST && size <= lim) break;
      if (st.items[k]) continue;                    // still in Continue watching: stays
      size -= JSON.stringify(st.hist[k]).length + JSON.stringify(k).length + 2;
      delete st.hist[k];
      n--;
    }
  }
  // 11.8.0: the tombstones of this browser: the newest 300 (without the sync they were never cut)
  function tomb(st, key, now) {
    if (!isDict(st.gone)) st.gone = {};
    st.gone[key] = now;
    const ks = Object.keys(st.gone);
    if (ks.length > MAX_GONE) ks.sort((a, b) => (Number(st.gone[b]) || 0) - (Number(st.gone[a]) || 0)).slice(MAX_GONE).forEach((k) => { delete st.gone[k]; });
  }
  // a stop at info.pos: the video is (or stays) in Continue watching, its lock moves here, History gets the stop.
  // The same place as the last stop (within 2 s) is not written twice. Returns st.
  function addStop(st, info, why, now) {
    const key = String(info.key), pos = Math.max(0, Math.round(Number(info.pos) || 0)), d = Math.round(num(info.dur));
    const f = facts(info), old = st.items[key] || {};
    st.items[key] = Object.assign({}, old, {key, title: f.title, sub: f.sub, poster: f.poster || old.poster || '', release: f.release || old.release || '',
      meta: f.meta, entry: f.entry, lock: pos, t: pos, d: d || old.d || 0, at: now, ch: now, added: old.added || now});   // 11.8.0: ch = changed (the sync merge)
    const h = st.hist[key] || {key, stops: [], done: 0, first: now};
    Object.assign(h, {title: f.title, sub: f.sub, poster: f.poster || h.poster || '', meta: f.meta, entry: f.entry, last: now, done: 0});
    const stops = Array.isArray(h.stops) ? h.stops : [], prev = stops[stops.length - 1];
    if (!(prev && !prev.end && Math.abs(prev.t - pos) <= SAME)) stops.push({t: pos, d, why: WHY.indexOf(why) >= 0 ? why : 'close', at: now});
    h.stops = stops.slice(-MAX_STOPS);
    st.hist[key] = h;
    trimHist(st);
    return st;
  }
  // 11.8.1 (owner's answer 3): History holds only the viewings not completed yet, each with all its stops. Watched to
  // the end, the entry moves to the outbox (st.out) and leaves History; once Google Drive took it (TNGdrive.archiveMarks)
  // it leaves the app (archived). The outbox is kept (and synced) until then, within MAX_OUT / OUT_CHARS.
  const MAX_OUT = 1000, OUT_CHARS = 400000, MAX_SENT = 300;
  function joinStops(a, b) {                       // the stops of two copies of one video, once each, oldest first
    const seen = new Set(), out = [];
    for (const x of (Array.isArray(a) ? a : []).concat(Array.isArray(b) ? b : [])) {
      if (!isDict(x)) continue;
      const k = [num(x.at), num(x.t), x.why || '', x.end ? 1 : 0].join('|');
      if (!seen.has(k)) { seen.add(k); out.push(x); }
    }
    return out.sort((p, q) => num(p.at) - num(q.at)).slice(-MAX_STOPS * 2);
  }
  function trimOut(st, chars) {                    // the oldest finished go first (only past both limits)
    const lim = chars || OUT_CHARS;
    const ks = Object.keys(st.out).sort((a, b) => num((st.out[a] || {}).done) - num((st.out[b] || {}).done));
    let n = ks.length, size = JSON.stringify(st.out).length;
    for (const k of ks) {
      if (n <= MAX_OUT && size <= lim) break;
      size -= JSON.stringify(st.out[k]).length + JSON.stringify(k).length + 2;
      delete st.out[k];
      n--;
    }
  }
  // every finished History entry (here, or from another device's copy) -> the outbox; one Drive already has -> gone
  function outbox(st) {
    if (!isDict(st.out)) st.out = {};
    if (!isDict(st.sent)) st.sent = {};
    for (const k of Object.keys(st.hist)) {
      const h = st.hist[k];
      if (!isDict(h) || !(num(h.done) > 0) || st.items[k]) continue;
      delete st.hist[k];
      if (num(st.sent[k]) >= num(h.done)) continue;
      const o = isDict(st.out[k]) ? st.out[k] : null;
      if (!o) { st.out[k] = h; continue; }
      const base = num(o.done) > num(h.done) ? o : h, firsts = [num(o.first), num(h.first)].filter(Boolean);
      st.out[k] = Object.assign({}, base, {first: firsts.length ? Math.min.apply(null, firsts) : base.first, stops: joinStops(o.stops, h.stops)});
    }
    trimOut(st);
    return st;
  }
  // Drive took these entries: out of the outbox (unless the video was finished again since), remembered in sent
  function archived(st, entries) {
    if (!isDict(st.out)) st.out = {};
    if (!isDict(st.sent)) st.sent = {};
    for (const e of Array.isArray(entries) ? entries : []) {
      if (!isDict(e) || e.key == null) continue;
      const k = String(e.key), d = num(e.done);
      if (d > num(st.sent[k])) st.sent[k] = d;
      if (isDict(st.out[k]) && num(st.out[k].done) <= d) delete st.out[k];
    }
    const ks = Object.keys(st.sent);
    if (ks.length > MAX_SENT) ks.sort((a, b) => num(st.sent[b]) - num(st.sent[a])).slice(MAX_SENT).forEach((k) => { delete st.sent[k]; });
    return st;
  }
  // the end of the viewing: out of Continue watching, the mark cleared; 11.8.1: its History (stops + "finished") goes
  // to the outbox for Google Drive and leaves History
  function finish(st, key, now) {
    key = String(key);
    const it = st.items[key];
    delete st.items[key];
    if (it) tomb(st, key, Number(now) || Date.now());   // 11.8.0: a tombstone for the other devices
    const h = st.hist[key];
    if (h) {
      h.done = now; h.last = now;
      h.stops = (Array.isArray(h.stops) ? h.stops : []).concat([{t: it ? it.d || 0 : 0, d: it ? it.d || 0 : 0, why: 'end', end: true, at: now}]).slice(-MAX_STOPS);
    }
    return outbox(st);
  }
  // 11.8.0: now (optional, ms): the tombstone's time - without it another device's copy brought the video back
  function remove(st, key, now) {
    key = String(key);
    if (st.items[key]) tomb(st, key, Number(now) || Date.now());
    delete st.items[key];
    return st;
  }
  // 11.8.0: Undo of a removal: the item back, newer than its tombstone
  function restore(st, it, now) {
    const key = String(it.key);
    st.items[key] = Object.assign({}, it, {ch: Number(now) || Date.now()});
    if (isDict(st.gone)) delete st.gone[key];
    return st;
  }
  const lockOf = (st, key) => { const it = st.items[String(key)]; return it && it.lock > 0 ? {t: it.lock, d: it.d || 0} : null; };
  // 11.14.0 (owner: "the moment playback stopped is always the strongest"): the player keeps its own resume point
  // (player.js player_resume: every 5 s of playing, at a pause, when the page is hidden, at the close). A resume point
  // saved AFTER the item's last stop (the player was left without a close - the app shut in the background, the tab
  // closed, the TV turned off while paused) is the newer stop and wins over the lock: for the next start ('start' below)
  // and on the cards of Continue watching (placeOf). A stop / a Mark after it is newer again and wins. r = the resume
  // point as player.js resumePoint gives it ({t, d, at}; null = none, under 30 s, or watched).
  const newerStop = (it, r) => !!(isDict(it) && isDict(r) && num(r.t) > 0 && num(r.at) > num(it.at));
  function placeOf(it, r) {
    it = isDict(it) ? it : {};
    return newerStop(it, r) ? {t: Math.round(num(r.t)), d: Math.round(num(r.d)) || num(it.d)} : {t: it.lock > 0 ? it.lock : num(it.t), d: num(it.d)};
  }
  // (player.js resumePoint: over 30 s and under 95 % of the length - the same rule, for a raw entry of player_resume)
  const resumeOk = (r) => (isDict(r) && num(r.t) > 30 && (!num(r.d) || num(r.t) < num(r.d) * 0.95) ? r : null);
  const items = (st) => Object.keys(st.items).map((k) => st.items[k]).filter(isDict).sort((a, b) => (b.at || 0) - (a.at || 0));
  // 11.8.1: History = the viewings not completed (a finished one waits in the outbox, see outbox)
  const past = (st) => Object.keys(st.hist).map((k) => st.hist[k]).filter((h) => isDict(h) && !(num(h.done) > 0)).sort((a, b) => (b.last || 0) - (a.last || 0));

  // ---------------------------------------------------------------- the player's events
  // env = {read() -> st, write(st), now() -> ms, setTimeout, clearTimeout}
  function make(env) {
    let timer = 0, usedSid = null, pend = null;
    const stopPause = () => { if (timer) { env.clearTimeout(timer); timer = 0; } };
    function event(ev, info, get) {
      if (!info || !info.key) return null;
      const key = String(info.key), now = env.now();
      let st = env.read();
      const tracked = !!st.items[key];
      switch (ev) {
        case 'start':                               // the place this playback starts at (a History row, else the lock)
          if (pend && pend.key === key && now - pend.at < PEND_MS) return {t: pend.t, d: pend.d || 0};
          // 11.14.0 (owner): a resume point newer than the lock's stop wins - null here, so the player starts at its
          // resume point (player.js: markEv(s, 'start') || resumeOf(s.key); it passes that point as info.resume)
          if (newerStop(st.items[key], info.resume)) return null;
          return lockOf(st, key);
        case 'playing':                             // the playback really started: the lock was for this playback only
          stopPause();
          if (usedSid === info.sid && info.sid != null) return null;
          usedSid = info.sid;
          if (pend && pend.key === key) pend = null;
          // 11.8.0: ch: the lock used is a change the other devices take (the same at would keep their unused lock)
          if (tracked && st.items[key].lock != null) { st.items[key].lock = null; st.items[key].ch = now; env.write(st); }
          return null;
        case 'play': stopPause(); return null;
        case 'pause':
          stopPause();
          if (!tracked || info.ended || !info.started) return null;
          timer = env.setTimeout(() => {
            timer = 0;
            const x = typeof get === 'function' ? get() : null;
            if (!x || String(x.key) !== key || x.sid !== info.sid || !x.paused || x.ended) return;
            const s2 = env.read();
            if (!s2.items[key]) return;
            env.write(addStop(s2, x, 'pause', env.now()));
          }, PAUSE_MS);
          return null;
        case 'ended':
          stopPause();
          if (tracked) env.write(finish(st, key, now));
          return null;
        case 'close':
          stopPause();
          if (!tracked || !info.started) return null;
          st = finished(info.pos, info.dur, info.segs, info.ended) ? finish(st, key, now) : addStop(st, info, 'close', now);
          env.write(st);
          return null;
        case 'mark': {
          if (!(Number(info.pos) >= 0)) return null;
          const fin = num(info.dur) > 0 && finished(info.pos, info.dur, info.segs, false);
          env.write(addStop(st, info, 'mark', now));
          return {t: Math.round(Number(info.pos) || 0), credits: fin};
        }
        default: return null;
      }
    }
    // a History row: the next playback of key starts at t (once, within 10 minutes: the link list may come first)
    function playFrom(key, t, d) { pend = {key: String(key), t: Math.max(0, Number(t) || 0), d: num(d), at: env.now()}; }
    return {event, playFrom, pending: () => pend, busy: () => !!timer};
  }

  const core = {PAUSE_MS, MAX_HIST, HIST_CHARS, MAX_STOPS, MAX_OUT, OUT_CHARS, creditsAt, trimHist, trimOut, finished, blank, norm, facts, addStop, finish, outbox, archived, remove, restore, lockOf, newerStop, placeOf, resumeOk, items, past, make};
  if (typeof module !== 'undefined' && module.exports) { module.exports = core; return; }
  const TN = root.TN;
  if (!TN || !TN.i18n || !TN.registerPage) { root.TNMarks = core; return; }

  // ---------------------------------------------------------------- texts
  // 11.8.1: + mk_hist_about, mk_wait (History: only viewings not completed; finished ones go to Google Drive)
  TN.i18n.add({
    he: {mk_btn: 'סימון', mk_btn_l: 'סמן כדי להמשיך לצפות מכאן אחר כך', mk_done: 'סומן ב-%s', mk_credits: 'סומן ב-%s (כבר בכתוביות הסיום)',
      mk_hist: 'היסטוריה', mk_hist_t: 'היסטוריית המשך צפייה', mk_none: 'אין כאן כלום. בזמן צפייה לחצו "סימון" בנגן, והסרט או הפרק יחכו כאן מהמקום שעצרתם.',
      mk_hist_none: 'אין כרגע סרטונים שהצפייה בהם נעצרה באמצע.',
      mk_hist_about: 'כאן מופיעים סרטונים שהצפייה בהם נעצרה ועוד לא הושלמה, עם כל המקומות שבהם נעצרה. סרטון שנצפה עד הסוף נשמר ב-Google Drive ונמחק מכאן.',
      mk_wait: 'סרטונים שנצפו עד הסוף ממתינים לשמירה ב-Google Drive: %s. הם יישמרו כש-Google Drive יהיה מחובר וזמין.', mk_at: 'ממשיך מ-%s', mk_of: '%1 מתוך %2', mk_rm: 'הסר', mk_rm_l: 'הסר את %s מהמשך צפייה', mk_removed: 'הוסר מהמשך צפייה',
      mk_undo: 'בטל', mk_stops: 'מקומות שבהם נעצרה הצפייה', mk_play_at: 'נגן מ-%s', mk_why_mark: 'סימון', mk_why_close: 'הנגן נסגר', mk_why_pause: 'השהיה של 15 דקות',
      mk_why_end: 'נצפה עד הסוף', mk_in_cw: 'בהמשך צפייה', mk_gone: 'הסרטון הזה כבר לא בהיסטוריה. אם נצפה עד הסוף, ההיסטוריה שלו נשמרת ב-Google Drive.', mk_open: 'פתח'},
    en: {mk_btn: 'Mark', mk_btn_l: 'Mark to continue watching from here later', mk_done: 'Marked at %s', mk_credits: 'Marked at %s (the end credits already started)',
      mk_hist: 'History', mk_hist_t: 'Continue watching history', mk_none: 'Nothing here yet. While watching, press "Mark" in the player and the film or episode waits here from where you stopped.',
      mk_hist_none: 'No video has stopped part-way right now.',
      mk_hist_about: 'Videos whose viewing stopped and is not finished yet, with every place it stopped. A video watched to the end is saved to Google Drive and removed from here.',
      mk_wait: 'Finished videos waiting to be saved to Google Drive: %s. They are saved once Google Drive is connected and reachable.', mk_at: 'Continues from %s', mk_of: '%1 of %2', mk_rm: 'Remove', mk_rm_l: 'Remove %s from Continue watching', mk_removed: 'Removed from Continue watching',
      mk_undo: 'Undo', mk_stops: 'Where viewing stopped', mk_play_at: 'Play from %s', mk_why_mark: 'Marked', mk_why_close: 'Player closed', mk_why_pause: 'Paused for 15 minutes',
      mk_why_end: 'Watched to the end', mk_in_cw: 'In Continue watching', mk_gone: 'This video is no longer in the history. If it was watched to the end, its history is saved to Google Drive.', mk_open: 'Open'},
    ru: {mk_btn: 'Отметка', mk_btn_l: 'Отметить, чтобы потом продолжить отсюда', mk_done: 'Отмечено на %s', mk_credits: 'Отмечено на %s (уже идут финальные титры)',
      mk_hist: 'История', mk_hist_t: 'История «Продолжить просмотр»', mk_none: 'Здесь пока пусто. Во время просмотра нажмите «Отметка» в плеере, и фильм или серия будут ждать здесь с места остановки.',
      mk_hist_none: 'Сейчас нет видео, просмотр которых остановился на середине.',
      mk_hist_about: 'Здесь видео, просмотр которых остановился и ещё не завершён, со всеми местами остановки. Видео, досмотренное до конца, сохраняется в Google Drive и удаляется отсюда.',
      mk_wait: 'Досмотренные видео ждут сохранения в Google Drive: %s. Они сохранятся, когда Google Drive будет подключён и доступен.', mk_at: 'Продолжить с %s', mk_of: '%1 из %2', mk_rm: 'Убрать', mk_rm_l: 'Убрать «%s» из «Продолжить просмотр»', mk_removed: 'Убрано из «Продолжить просмотр»',
      mk_undo: 'Отменить', mk_stops: 'Где просмотр остановился', mk_play_at: 'Смотреть с %s', mk_why_mark: 'Отметка', mk_why_close: 'Плеер закрыт', mk_why_pause: 'Пауза 15 минут',
      mk_why_end: 'Досмотрено до конца', mk_in_cw: 'В «Продолжить просмотр»', mk_gone: 'Этого видео уже нет в истории. Если оно досмотрено до конца, его история сохраняется в Google Drive.', mk_open: 'Открыть'},
  });
  const t = TN.t;
  const tx2 = (k, a, b) => String(t(k)).replace('%1', a).replace('%2', b);
  const pad2 = (n) => String(n).padStart(2, '0');
  function clock(s) {
    s = Math.max(0, Math.floor(Number(s) || 0));
    const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    return (h ? h + ':' + pad2(m) : m) + ':' + pad2(s % 60);
  }

  // ---------------------------------------------------------------- storage (per user)
  const KEY = 'marks';
  const uid = () => { try { return String(TN.store && TN.store.current ? TN.store.current() : 'u1'); } catch (e) { return 'u1'; } };
  function readAll() { const a = TN.get(KEY, null); return isDict(a) && isDict(a.u) ? a : {v: 1, u: {}}; }
  const env = {
    read: () => norm(readAll().u[uid()]),
    write: (st) => { const a = readAll(); a.u[uid()] = norm(st); TN.put(KEY, a); TN.emit('marks', null); },
    now: () => Date.now(),
    setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (x) => clearTimeout(x),
  };
  const ctl = make(env);
  // 11.14.0: the place a Continue watching card shows ({t, d}): the newer of its lock / last stop and the player's resume
  // point of this browser (player_resume, kept by player.js)
  function shown(it) {
    let r = null;
    try { const all = TN.get('player_resume', {}); r = isDict(all) && it ? resumeOk(all[String(it.key)]) : null; } catch (e) { r = null; }
    return placeOf(it, r);
  }

  // ---------------------------------------------------------------- 11.8.1: finished viewings -> Google Drive
  // Every user's outbox of this browser (a profile switch keeps the others' waiting). Tried at start, when the browser
  // is back online, when the Drive module arrives or a Drive sign-in completes (TN 'gdrive' 'signin'), after a viewing
  // ends, and every 10 minutes while something waits. An entry leaves the app only after Drive answered ok.
  const RETRY_MS = 10 * 60 * 1000;
  let flushing = false, flushT = 0;
  function waitingAll() {                          // finished History entries (also synced from an older device) -> out
    const a = readAll();
    let moved = false, n = 0;
    for (const u of Object.keys(a.u)) {
      if (!isDict(a.u[u])) continue;
      const s = norm(a.u[u]);
      if (Object.keys(s.hist).some((k) => isDict(s.hist[k]) && num(s.hist[k].done) > 0 && !s.items[k])) { a.u[u] = outbox(s); moved = true; }
      n += Object.keys(s.out).length;
    }
    if (moved) { TN.put(KEY, a); TN.emit('marks', null); }
    return n;
  }
  async function flush() {
    if (flushing) return;
    flushing = true;
    try {
      if (!waitingAll()) return;
      let G = root.TNGdrive;
      if (!(G && typeof G.archiveMarks === 'function') && typeof TN.load === 'function') { try { await TN.load('gdrive'); } catch (e) { /* not now */ } G = root.TNGdrive; }
      if (!(G && typeof G.archiveMarks === 'function')) return;
      for (const u of Object.keys(readAll().u)) {
        const x = readAll().u[u], ents = isDict(x) && isDict(x.out) ? Object.keys(x.out).map((k) => x.out[k]).filter(isDict) : [];
        if (!ents.length) continue;
        let r = null;
        // (the shared interface names label, first, last: an entry of an older version may lack one)
        const send = ents.map((e) => Object.assign({label: String(e.title || (isDict(e.entry) && e.entry.label) || e.key), first: num(e.last) || num(e.done), last: num(e.done)}, JSON.parse(JSON.stringify(e))));
        try { r = await G.archiveMarks(u, send); } catch (e) { r = null; }
        if (!r || r.ok !== true) { if (r && (r.why === 'signed_out' || r.why === 'offline')) break; continue; }
        const a = readAll();
        if (!isDict(a.u[u])) continue;               // the profile was deleted meanwhile
        a.u[u] = archived(norm(a.u[u]), ents);       // read again: a change made during the upload is kept
        TN.put(KEY, a);
        TN.emit('marks', null);
      }
    } catch (e) { /* tried again later */ } finally { flushing = false; }
  }
  const flushSoon = (ms) => { clearTimeout(flushT); flushT = setTimeout(() => { flush(); }, ms || 0); };
  flushSoon(4000);
  setInterval(() => { flushSoon(0); }, RETRY_MS);
  if (typeof root.addEventListener === 'function') root.addEventListener('online', () => flushSoon(2000));
  TN.on('provider', (p) => { if (p && p.name === 'gdrive') flushSoon(1000); });
  TN.on('gdrive', (what) => { if (what === 'signin') flushSoon(1000); });   // gdrive.js: a sign-in completed

  // ---------------------------------------------------------------- playing a video again
  async function reopen(rec, at) {
    const key = String(rec.key), m0 = rec.meta || {};
    if (at != null) ctl.playFrom(key, at, rec.d);
    let m = /^tv:(\d+):(\d+):(\d+)$/.exec(key);
    const S = m || /^movie:\d+$/.test(key) ? await TN.provider('sources').catch(() => null) : null;
    if (S && typeof S.pick === 'function') {
      if (m) return S.pick({type: 'tv', id: m[1], season: +m[2], episode: +m[3], title: m0.title || '', original: m0.original || '', imdb: m0.imdb || '', poster: rec.poster || ''});
      m = /^movie:(\d+)$/.exec(key);
      return S.pick({type: 'movie', id: m[1], title: m0.title || rec.title || '', original: m0.original || '', year: m0.year || '', imdb: m0.imdb || '', poster: rec.poster || ''});
    }
    const e = Object.assign({key, label: rec.title || key}, rec.entry || {});
    if (!e.thumb && rec.poster) e.thumb = rec.poster;
    return TN.openHistory(e);
  }
  const posterOf = (rec) => {
    const m = /^(movie|tv):(\d+)/.exec(String(rec.key || ''));
    let a = '';
    try { a = m && TN.store.art ? TN.store.art(m[1] === 'movie' ? 'movie' : 'series', m[2]) : ''; } catch (e) { a = ''; }
    return TN.httpsOnly(rec.poster || '') || a || '';
  };

  // ---------------------------------------------------------------- the page: #/continue, #/continue/history, #/continue/history/<key>
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  function linkBtn(cls, ic, text, href) {
    const a = el('a', cls);
    a.href = href;
    a.innerHTML = TN.icon(ic) + '<span>' + TN.esc(text) + '</span>';
    return a;
  }
  function emptyBox(root, text, action) {
    const b = el('div');
    root.append(b);
    TN.state(b, {kind: 'empty', title: t('m_continue'), text, action});
  }
  function drawList() {
    const st = env.read(), list = items(st);
    TN.page('continue', t('m_continue'), {actions: [linkBtn('btn ghost', 'history', t('mk_hist'), '#/continue/history')]});
    const view = TN.view();
    if (!list.length) { emptyBox(view, t('mk_none'), null); return; }
    const g = el('div', 'grid mk-grid');
    list.forEach((it) => {
      // 11.14.0 (owner): the card shows where viewing really stopped - the newer of the lock and the player's resume point
      const pl = shown(it), lock = pl.t, dd = pl.d;
      const cell = el('div', 'mk-cell');
      const sub = [it.sub, tx2('mk_of', clock(lock), dd ? clock(dd) : '?')].filter(Boolean).join(' · ');
      const c = TN.card(posterOf(it), it.title || it.key, sub, () => reopen(it), '', '', {progress: dd ? lock / dd : 0.02, key: 'mk:' + it.key,
        menu: [{label: t('mk_rm'), icon: 'trash', danger: true, onClick: () => drop(it)}]});
      c.setAttribute('aria-label', (it.title || it.key) + (it.sub ? ' ' + it.sub : '') + ', ' + String(t('mk_at')).replace('%s', clock(lock)));
      const rm = el('button', 'btn ghost mk-rm');
      rm.type = 'button';
      rm.setAttribute('data-key', 'mkr:' + it.key);
      rm.innerHTML = TN.icon('trash') + '<span>' + TN.esc(t('mk_rm')) + '</span>';
      rm.setAttribute('aria-label', String(t('mk_rm_l')).replace('%s', it.title || it.key));
      rm.addEventListener('click', () => drop(it));
      cell.append(c, rm);
      g.append(cell);
    });
    view.append(g);
  }
  // removed from Continue watching (History keeps it); the toast can put it back. The page is drawn again by the
  // 'marks' event (below); the focus goes to the next card
  function drop(it) {
    const st = env.read(), back = st.items[it.key], ks = items(st).map((x) => x.key), i = ks.indexOf(it.key);
    focusNext = ks[i + 1] || ks[i - 1] || '';
    env.write(remove(st, it.key, env.now()));
    TN.toast(t('mk_removed'), {kind: 'ok', action: {label: t('mk_undo'), onClick: () => {
      const s2 = env.read();
      if (back && !s2.items[it.key]) { focusNext = it.key; env.write(restore(s2, back, env.now())); }   // 11.8.0: + its tombstone off
    }}});
  }
  const whyText = (w) => t('mk_why_' + (['mark', 'close', 'pause', 'end'].indexOf(w) >= 0 ? w : 'close'));
  function drawHistory() {
    const st = env.read(), list = past(st);
    TN.page('continue', t('mk_hist_t'), {back: '#/continue'});
    const view = TN.view();
    // 11.8.1: what History holds now; finished videos still waiting for Google Drive are counted, never kept unseen
    const nOut = Object.keys(st.out).length;
    if (nOut) {
      const w = el('p', 'hint mk-wait', String(t('mk_wait')).replace('%s', String(nOut)));
      w.dir = 'auto';
      w.append(' ', linkBtn('btn ghost mk-wait-go', 'cloud', 'Google Drive', '#/gdrive'));
      view.append(w);
    }
    if (!list.length) { emptyBox(view, t('mk_hist_none'), {label: t('m_continue'), href: '#/continue'}); return; }
    const about = el('p', 'hint', t('mk_hist_about'));
    about.dir = 'auto';
    view.append(about);
    const box = el('div', 'hlist mk-hist');
    list.forEach((h) => {
      const a = el('a', 'hrow');
      a.href = '#/continue/history/' + encodeURIComponent(h.key);
      a.setAttribute('data-key', 'mkh:' + h.key);
      const stops = (h.stops || []).filter((x) => !x.end), last = stops[stops.length - 1];
      const state = h.done ? t('mk_why_end') : st.items[h.key] ? t('mk_in_cw') : '';
      a.innerHTML = '<span class="himg"></span><span class="htxt"><b dir="auto">' + TN.esc(h.title || h.key) + '</b><span>' +
        TN.bdi([h.sub || '', last ? clock(last.t) : '', state, h.last ? TN.fmtDate(h.last) : '']) + '</span></span>';
      TN.paint(a.firstChild, posterOf(h));
      box.append(a);
    });
    view.append(box);
  }
  function drawStops(key) {
    const st = env.read(), h = st.hist[key];
    TN.page('continue', h ? h.title || key : t('mk_hist_t'), {back: '#/continue/history'});
    const view = TN.view();
    if (!h) { emptyBox(view, t('mk_gone'), {label: t('mk_hist'), href: '#/continue/history'}); return; }
    const head = el('p', 'hint', [h.sub, h.done ? t('mk_why_end') : st.items[key] ? t('mk_in_cw') : ''].filter(Boolean).join(' · '));
    head.dir = 'auto';
    const h2 = el('h2', '', t('mk_stops'));
    const box = el('div', 'hlist mk-stops');
    (h.stops || []).slice().reverse().forEach((x) => {
      const what = [whyText(x.why), x.at ? TN.fmtDate(x.at) : ''];
      if (x.end) {
        const row = el('div', 'hrow dim');
        row.innerHTML = '<span class="htxt"><b>' + TN.esc(whyText('end')) + '</b><span>' + TN.bdi([x.at ? TN.fmtDate(x.at) : '']) + '</span></span>';
        box.append(row);
        return;
      }
      const b = el('button', 'hrow');
      b.type = 'button';
      b.setAttribute('data-key', 'mks:' + x.at);
      b.innerHTML = '<span class="htxt"><b dir="ltr">' + TN.esc(clock(x.t) + (x.d ? ' / ' + clock(x.d) : '')) + '</b><span>' + TN.bdi(what) + '</span></span>' +
        '<span class="mk-go">' + TN.icon('play') + '<span>' + TN.esc(String(t('mk_play_at')).replace('%s', clock(x.t))) + '</span></span>';
      b.addEventListener('click', () => reopen(Object.assign({}, h, {d: x.d || (st.items[key] && st.items[key].d) || 0}), x.t));
      box.append(b);
    });
    if (head.textContent) view.append(head);
    view.append(h2, box);
    const first = box.querySelector('button');
    if (first) first.setAttribute('data-autofocus', '');
  }
  let cur = null, focusNext = '', redrawT = 0;
  function render(arg) {
    const parts = String(arg || '').split('/'), key = parts.slice(1).join('/');
    if (parts[0] === 'history' && key) return drawStops(key);
    if (parts[0] === 'history') return drawHistory();
    return drawList();
  }
  TN.registerPage('continue', (arg, ctx) => { cur = {arg, ctx}; focusNext = ''; return render(arg); });
  // a mark written while this page is open (the player closed over it, a removal, Undo): drawn again, the focus kept
  // on the same item (by its data-key), else the next one, else the first control of the page
  TN.on('marks', () => {
    clearTimeout(redrawT);
    redrawT = setTimeout(() => {
      if (!cur || !cur.ctx.current() || document.getElementById('pl-root')) return;
      const a = document.activeElement, view = TN.view();
      const had = a && view.contains(a) ? a.getAttribute('data-key') || '' : '';
      render(cur.arg);
      const want = focusNext ? 'mk:' + focusNext : had;
      focusNext = '';
      let f = null;
      try { f = want ? view.querySelector('[data-key="' + want.replace(/["\\]/g, '\\$&') + '"]') : null; } catch (e) { f = null; }
      if (!f && a && !document.body.contains(a)) f = view.querySelector('.card, .hrow, .pageacts a, .btn');
      if (f && TN.focus) TN.focus(f);
    }, 0);
  });

  // ---------------------------------------------------------------- the player's side
  function event(ev, info, get) {
    try {
      const r = ctl.event(ev, info, get);
      if (ev === 'ended' || ev === 'close') flushSoon(3000);   // 11.8.1: a finished viewing goes to Google Drive
      if (ev === 'mark' && r) return {t: r.t, text: String(t(r.credits ? 'mk_credits' : 'mk_done')).replace('%s', clock(r.t))};
      return r;
    } catch (e) { return null; }
  }
  root.TNMarks = Object.assign({}, core, {event, shown, label: () => t('mk_btn'), title: () => t('mk_btn_l'), reopen, clock});   // 11.14.0: + shown
})(typeof self !== 'undefined' ? self : globalThis);
