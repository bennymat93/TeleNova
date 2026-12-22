'use strict';
// V8 (4יג) "Skip intro" / "Skip recap" / "Next episode" for the web player (self.TNSkip).
//   Where the segments come from, in order:
//     1. chapters of the file: o.chapters [{start, end?, title}], addChapters() (8.0.2: read from the MKV / MP4 itself
//        by audiofetch.chapters) or a <track kind="chapters"> on the <video> whose cue
//        titles say intro / opening / recap / credits (he / en / ru words)
//     2. what this viewer taught: a manual forward jump near the start of an episode (30..180 s long, starting in the
//        first 10 minutes) is remembered per series + season in the synced settings ('skip_db', device-local: its format is not Kodi's 'skips'); one jump shows
//        the button, two similar ones let "auto-skip intro" act on it
//     3. V9 outside segments (addSegments): audio fingerprint (introfp.js via introwire.js), the shared store, an intro DB
//        - shown only when marked sure (owner rule 03/12); recap / credits likewise
//   The button shows only inside the segment, is a real <button> (remote: OK / Enter), and the setting
//   'auto_skip_intro' (default off) skips intro / recap without a press.
// ES2019. Pure parts are exported for Node (t_skipintro.js).
(function (root) {
  const WORDS = {
    intro: /\b(intro|opening|op|title sequence|main title|theme)\b|פתיח|פתיחה|заставк|опенинг|вступлени|интро/i,
    recap: /\b(recap|previously|previously on|summary)\b|סיכום|בפרקים הקודמים|ранее|в предыдущ|краткое содержание/i,
    credits: /\b(credits|end credits|ending|ed|outro|end)\b|כתוביות סיום|קרדיטים|титры|финал/i
  };
  const TXT = {
    he: {intro: 'דלג על הפתיח', recap: 'דלג על הסיכום', credits: 'לפרק הבא', creditsEnd: 'דלג על הכתוביות'},
    en: {intro: 'Skip intro', recap: 'Skip recap', credits: 'Next episode', creditsEnd: 'Skip credits'},
    ru: {intro: 'Пропустить заставку', recap: 'Пропустить пересказ', credits: 'Следующая серия', creditsEnd: 'Пропустить титры'}
  };
  const LEARN_KEY = 'skip_db', AUTO_KEY = 'auto_skip_intro', MAX_SERIES = 200;

  function classify(title) {
    const s = String(title || '').trim();
    if (!s) return null;
    if (WORDS.recap.test(s)) return 'recap';
    if (WORDS.intro.test(s)) return 'intro';
    if (WORDS.credits.test(s)) return 'credits';
    return null;
  }

  // chapters -> [{kind, start, end}] (end filled from the next chapter or the duration; nonsense dropped)
  function segments(chapters, duration) {
    const list = (chapters || []).filter((c) => c && isFinite(Number(c.start))).map((c) => ({start: Number(c.start), end: c.end != null ? Number(c.end) : NaN, title: c.title || c.text || ''}))
      .sort((a, b) => a.start - b.start);
    const d = Number(duration) || 0, out = [];
    list.forEach((c, i) => {
      const kind = classify(c.title);
      if (!kind) return;
      let end = isFinite(c.end) && c.end > c.start ? c.end : (list[i + 1] ? list[i + 1].start : d);
      if (!(end > c.start)) return;
      if (kind !== 'credits' && end - c.start > 600) return;   // a 10+ minute "intro" is a mislabelled chapter
      out.push({kind, start: c.start, end, src: 'chapter'});
    });
    return out;
  }

  // a manual jump that looks like skipping an intro / recap
  function isManualSkip(from, to, duration) {
    const len = to - from, d = Number(duration) || 0;
    return from >= 0 && from <= 600 && len >= 30 && len <= 180 && (!d || to < d * 0.5);
  }

  // V9: chapters written in a video description (YouTube): lines '0:00 Intro' / '1:02:03 - Opening'; needs >= 2 stamps
  // starting at 0:00 (YouTube's own rule) -> [{start, title}]
  function descChapters(text) {
    const out = [], TS = /[\[(]?((?:\d{1,2}:)?\d{1,2}:\d{2})[\])]?/;
    String(text || '').split(/\r?\n/).forEach((ln) => {
      const m = ln.match(TS);
      if (!m) return;
      const title = ln.replace(m[0], '').replace(/^[\s\-–—:|.]+|[\s\-–—:|]+$/g, '');
      if (!title || title.length > 120) return;
      out.push({start: m[1].split(':').map(Number).reduce((x, y) => x * 60 + y, 0), title});
    });
    out.sort((x, y) => x.start - y.start);
    return out.length >= 2 && out[0].start === 0 ? out : [];
  }

  // V9: outside segments (audio fingerprint across episodes, shared store) -> kept only when sane; conf 0..1
  function external(list, duration) {
    const d = Number(duration) || 0;
    return (list || []).filter((g) => g && g.end > g.start && g.end - g.start >= 5 && (g.kind === 'credits' || g.end - g.start <= 600) && (!d || g.start < d))
      .map((g) => ({kind: g.kind || 'intro', start: Number(g.start), end: d ? Math.min(Number(g.end), d) : Number(g.end), src: g.src || 'fp', sure: g.sure !== false && Number(g.conf) >= 0.8, conf: Number(g.conf) || 0}));
  }

  function lkey(series, season) { return series ? String(series) + '|' + (season == null ? '' : String(season)) : ''; }

  // learn = {key: {intro: {start, end, n}, at}} - returns a new object (the caller stores it)
  function learn(store, series, season, from, to, now) {
    const k = lkey(series, season);
    const st = Object.assign({}, store || {});
    if (!k) return st;
    const cur = st[k] && st[k].intro;
    let seg;
    if (cur && Math.abs(cur.start - from) <= 20 && Math.abs(cur.end - to) <= 20) {
      const n = (cur.n || 1) + 1;   // a running mean of similar jumps
      // dev: the widest disagreement seen between the jumps (owner rule: consistent repeats only)
      const dev = Math.max(cur.dev || 0, Math.abs(cur.start - from), Math.abs(cur.end - to));
      seg = {start: Math.round(((cur.start * (n - 1)) + from) / n), end: Math.round(((cur.end * (n - 1)) + to) / n), n, dev: Math.round(dev * 10) / 10};
    } else seg = {start: Math.round(from), end: Math.round(to), n: 1, dev: 0};
    st[k] = {intro: seg, at: now || Date.now()};
    const keys = Object.keys(st);
    if (keys.length > MAX_SERIES) keys.sort((a, b) => (st[a].at || 0) - (st[b].at || 0)).slice(0, keys.length - MAX_SERIES).forEach((x) => { delete st[x]; });
    return st;
  }

  function learned(store, series, season) {
    const k = lkey(series, season), x = k && store && store[k] && store[k].intro;
    return x ? {kind: 'intro', start: x.start, end: x.end, src: 'learned', sure: (x.n || 1) >= 2 && (x.dev == null ? false : x.dev <= 5)} : null;
  }

  // what to show at time t: the segment t is inside (credits only with a next episode or before the end)
  function at(segs, t) {
    for (let i = 0; i < segs.length; i++) { const g = segs[i]; if (t >= g.start && t < g.end - 1) return g; }
    return null;
  }

  function label(kind, lang, hasNext) {
    const L = TXT[lang] || TXT.en;
    return kind === 'credits' ? (hasNext ? L.credits : L.creditsEnd) : L[kind] || L.intro;
  }

  function trackChapters(video, onLate) {
    const out = [];
    try {
      const tt = video && video.textTracks;
      for (let i = 0; tt && i < tt.length; i++) {
        const tr = tt[i];
        if (tr.kind !== 'chapters') continue;
        if (tr.mode === 'disabled') { tr.mode = 'hidden'; if (typeof onLate === 'function') onLate(tr); }
        const cues = tr.cues;
        for (let j = 0; cues && j < cues.length; j++) out.push({start: cues[j].startTime, end: cues[j].endTime, title: cues[j].text});
      }
    } catch (e) { /* no tracks */ }
    return out;
  }

  // the live part: o = {video, host, settings: {get,set}, lang, series, season, chapters, onNext(), help}
  function attach(o) {
    const v = o.video, S = o.settings || {get: (k, d) => d, set: () => {}};
    const doc = (o.host && o.host.ownerDocument) || root.document;
    const btn = doc.createElement('button');
    btn.type = 'button'; btn.className = 'pl-skip'; btn.hidden = true; btn.setAttribute('data-skip', '');
    o.host.appendChild(btn);
    let fileCh = [], extSegs = [];   // extSegs (V9): fingerprint / shared store / description   // 8.0.2: chapters read from the file itself (audiofetch.chapters), added after attach
    let segs = [], shown = null, autoDone = {}, lastT = 0, preT = NaN, dead = false, played = false;   // played: a resume / failover seek before playback is never learned
    // 8.0.1: a chapters track switched on here loads its cues later: rebuild once they arrive
    const lateCues = (tr) => {
      const again = () => { if (!dead) rebuild(); };
      try {
        const els = v.querySelectorAll ? v.querySelectorAll('track') : [];
        for (let i = 0; i < els.length; i++) if (els[i].track === tr) els[i].addEventListener('load', again, {once: true});
      } catch (e) { /* no elements */ }
      try { if (tr.addEventListener) tr.addEventListener('cuechange', again, {once: true}); } catch (e) { /* old engine */ }
      setTimeout(again, 1500);
    };
    const rebuild = () => {
      const d = Number(v.duration) || 0;
      segs = segments((o.chapters || []).concat(fileCh, descChapters(o.description), trackChapters(v, lateCues)), d);
      // V9 layers, in order: chapters (file / description) -> outside (fingerprint, shared) -> learned
      // owner rule 03/12: a button only when the detection is certain - file / description chapters always; fingerprint,
      // intro DB and learned skips only when marked sure (otherwise no button and no auto-skip)
      external(extSegs, d).forEach((g) => { if (g.sure && !segs.some((x) => x.kind === g.kind)) segs.push(g); });
      if (!segs.some((g) => g.kind === 'intro')) { const l = learned(S.get(LEARN_KEY, {}), o.series, o.season); if (l && l.sure) segs.push(l); }
      segs.sort((a, b) => a.start - b.start);
    };
    // 'Next episode' only when there is one (o.canNext); else the credits button seeks past them
    const nextOk = () => typeof o.onNext === 'function' && (typeof o.canNext !== 'function' || !!o.canNext());
    const hide = () => { if (shown) { if (doc.activeElement === btn && o.host && o.host.focus) { try { o.host.focus({preventScroll: true}); } catch (e) { /* gone */ } } shown = null; btn.classList.remove('on'); setTimeout(() => { if (!shown) btn.hidden = true; }, 220); } };
    const act = () => {
      const g = shown; if (!g) return;
      if (g.kind === 'credits' && nextOk()) { hide(); o.onNext(); return; }
      lastT = g.end; try { v.currentTime = g.end; } catch (e) { /* not seekable */ }
      hide();
    };
    btn.addEventListener('click', (e) => { e.stopPropagation(); act(); });
    // remote / keyboard: OK / Enter / Space on the focused button presses it (before the player's own keys)
    btn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); act(); } });
    const tick = () => {
      if (dead || v.seeking) return;
      const t = Number(v.currentTime) || 0;
      // a side panel (subtitles, AI) is open: the button must not cover its rows
      const g = typeof o.blocked === 'function' && o.blocked() ? null : at(segs, t);
      if (g && g.kind !== 'credits' && S.get(AUTO_KEY, false) === true && (g.src === 'chapter' || g.sure) && !autoDone[g.start]) {
        autoDone[g.start] = true; shown = g; act(); return;
      }
      if (g && g !== shown) {
        shown = g; btn.textContent = label(g.kind, o.lang, nextOk());
        btn.setAttribute('data-kind', g.kind); btn.hidden = false;
        setTimeout(() => {
          if (shown !== g) return;
          btn.classList.add('on');
          // TV / keyboard: the button takes the focus so OK presses it
          if (typeof o.focusOnShow === 'function' && o.focusOnShow()) { try { btn.focus({preventScroll: true}); } catch (e) { /* not focusable */ } }
        }, 16);
      } else if (!g) hide();
      if (t > 0) played = true;
      lastT = t;
    };
    // 8.0.1: 'timeupdate' fires before 'seeked' and moves lastT to the new spot, so the spot before the jump is kept
    // when the seek starts ('seeking'; tick does not run while v.seeking)
    const seekStart = () => { if (preT !== preT) preT = lastT; };
    const seeking = () => {
      const t = Number(v.currentTime) || 0, from = preT === preT ? preT : lastT;
      preT = NaN;
      if (played && !shown && from === from && isManualSkip(from, t, v.duration) && o.series) {
        try { S.set(LEARN_KEY, learn(S.get(LEARN_KEY, {}), o.series, o.season, from, t)); } catch (e) { /* not kept */ }
      }
      lastT = t;
    };
    // a failover / network retry reloads the same element (position 0, then a seek back): never learned as a skip
    const reload = () => { played = false; lastT = NaN; preT = NaN; };
    v.addEventListener('timeupdate', tick); v.addEventListener('seeking', seekStart); v.addEventListener('seeked', seeking); v.addEventListener('loadedmetadata', rebuild);
    v.addEventListener('emptied', reload); v.addEventListener('loadstart', reload);
    rebuild();
    return {
      tick, rebuild, button: btn, segments: () => segs.slice(),
      // 8.0.2: chapters read from the file (MKV Chapters / MP4 chpl or chapter track) arrive after the start
      addSegments(list) { if (dead || !Array.isArray(list)) return; extSegs = list.slice(0, 20); rebuild(); },
      addChapters(list) { if (dead || !Array.isArray(list) || !list.length) return; fileCh = list.slice(0, 200); rebuild(); },
      // 11.6.0: close() also takes off the 'seeking' listener (it stayed on the element)
      close() { dead = true; v.removeEventListener('timeupdate', tick); v.removeEventListener('seeking', seekStart); v.removeEventListener('seeked', seeking); v.removeEventListener('loadedmetadata', rebuild); v.removeEventListener('emptied', reload); v.removeEventListener('loadstart', reload); try { btn.remove(); } catch (e) { /* gone */ } }
    };
  }

  const api = {descChapters, external, classify, segments, isManualSkip, learn, learned, at, label, attach, LEARN_KEY, AUTO_KEY, TXT};
  root.TNSkip = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
