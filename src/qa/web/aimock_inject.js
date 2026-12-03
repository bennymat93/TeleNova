// Dev-only live-check helper (never loaded by the app): paste/eval in a page served from localhost to replace
// TNAI with a MOCK provider set (no network, no keys) that has realistic latencies:
//   draft (fast tier) 1.5-3 s per unit, quality 8-15 s, ASR 3-6 s. Switches on window.__aimock:
//   {quota: true} -> translateRole answers level 0 (free), {slow: N} -> every latency x N, {down: true} -> ASR throws.
(function (G) {
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(G.location.hostname)) return;
  const M = G.__aimock = G.__aimock || {};
  const rnd = (a, b) => a + Math.random() * (b - a);
  const wait = (lo, hi) => new Promise((r) => setTimeout(r, rnd(lo, hi) * 1000 * (M.slow || 1)));
  M.calls = {asr: 0, draft: 0, quality: 0};
  const AI = {
    mock: true,
    keys: () => ({gemini: 'mock', claude: 'mock', any: true}),
    loadPrompts: async () => ({}),
    setPreference(fn) { AI.pref = fn; },
    explain: (e) => 'AI: ' + (e && (e.code || e.message)),
    route: () => [{provider: 'gemini', model: 'mock-flash'}],
    async asr(audio, a) {
      M.calls.asr++;
      await wait(3, 6);
      if (M.down) throw Object.assign(new Error('down'), {code: 'net'});
      if (a && a.onAttempt) a.onAttempt({provider: 'gemini', model: 'mock-flash', ok: true, ms: 4000});
      const cues = [];
      const dur = Number(audio && audio.dur) || 25, st = Number(audio && audio.start) || 0;
      for (let t = 0.5; t < dur - 0.2; t += 3) cues.push({s: t, e: Math.min(dur, t + 2.8), text: 'Line at ' + Math.round(st + t) + (M.salt || ''), spk: 'A', c: 0.9,
        t: a && a.combined ? 'שורה ' + Math.round(st + t) : null});
      return {cues, lang: 'en', provider: 'gemini', model: 'mock-flash'};
    },
    async translateRole(lines, lang, role) {
      const q = role !== 'draft';
      M.calls[q ? 'quality' : 'draft']++;
      if (M.quota) { await wait(0.3, 0.8); return {lines: lines.map((l) => 'FREE ' + l), level: 0, provider: 'gtx', model: ''}; }
      if (q) await wait(8, 15); else await wait(1.5, 3);
      return {lines: lines.map((l) => (q ? 'איכות: ' : 'טיוטה: ') + l), level: q ? 2 : 1, provider: 'mock', model: q ? 'mock-quality' : 'mock-fast'};
    },
    async polishLines() { await wait(8, 15); return {changed: {}, provider: 'mock', model: 'mock-polish'}; },
    async freeTranslate(lines) { return lines.map((l) => 'FREE ' + l); },
  };
  // AI search (aisearch.js): hedge answers per mode with real titles plus one invented title that verify() must drop.
  // __aimock.find = {mode: [{title, year, type}]} overrides; {findQuota: true} -> a quota error, {findThrow: true} -> a crash
  const FIND = {
    actor: [{title: 'Inception', year: 2010, type: 'movie'}, {title: 'Titanic', year: 1997, type: 'movie'}, {title: 'Zzqx Imaginary Film', year: 2099, type: 'movie'}],
    desc: [{title: 'The Martian', year: 2015, type: 'movie'}, {title: 'Qwvx Never Made', year: 2031, type: 'movie'}],
    clip: [{title: 'Breaking Bad', year: 2008, type: 'tv', season: 9, episode: 99}, {title: 'Xyzzy Fake Show', year: 2040, type: 'tv'}],
    quote: [{title: 'The Godfather', year: 1972, type: 'movie'}, {title: 'Plugh Invented Quote Movie', year: 2077, type: 'movie'}],
    image: [{title: 'Jurassic Park', year: 1993, type: 'movie'}, {title: 'Frobozz Phantom Picture', year: 2088, type: 'movie'}],
  };
  AI.hedge = async function (cands, call) {
    await wait(0.3, 0.8);
    if (M.findQuota) throw Object.assign(new Error('quota'), {code: 'quota'});
    if (M.findThrow) throw new TypeError('mock crash');
    const mode = (/^(\w+)/.exec(String(M.lastMode || '')) || [])[1] || 'desc';
    const list = (M.find && M.find[mode]) || FIND[mode] || FIND.desc;
    M.calls.find = (M.calls.find || 0) + 1;
    return {provider: 'gemini', model: 'mock-flash', value: {candidates: list.map((c) => Object.assign({original_title: c.title, evidence: 'mock', conf: 0.9, season: null, episode: null}, c)), clarify: []}};
  };
  G.TNAI = Object.assign({}, G.TNAI || {}, AI);
  // measuring helper: opens the player on a link and samples currentTime / paused / the active AI cue every second
  M.setup = async (url, mime, title) => {
    const P = await G.TN.provider('player');
    const R = G.__m = {t0: performance.now(), log: [], samples: []};
    P.open({url: G.location.origin + url, title: title || 'Sample', mime});
    await new Promise((r) => setTimeout(r, 300));
    const v = R.v = G.document.querySelector('#pl-root video');
    ['waiting', 'playing', 'pause', 'seeking', 'stalled'].forEach((e) => v.addEventListener(e, () => R.log.push([e, Math.round(performance.now() - R.t0), +v.currentTime.toFixed(1)])));
    R.iv = setInterval(() => {
      const tr = Array.from(v.textTracks).find((t) => t.mode === 'showing');
      const ac = tr && tr.activeCues && tr.activeCues.length ? tr.activeCues[0].text : '';
      R.samples.push([Math.round(performance.now() - R.t0), +v.currentTime.toFixed(1), v.paused ? 1 : 0, ac.slice(0, 24)]);
    }, 1000);
    return R;
  };
  const K = G.TNAiKeys;
  if (K) G.TNAiKeys = Object.assign({}, K, {has: () => true, count: () => 2});   // (the real object is frozen)
})(self);
