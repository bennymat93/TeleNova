'use strict';
// node src/qa/web/t_subs_order_2312.js - 23/12 (owner): "if the video has built-in Hebrew subtitles, use them; if not, but
// Hebrew subtitles can be downloaded from one of the sources, load them from the source; only if none of these is there
// the AI subtitles start. Now the AI starts on every playback of every video." The order of the first play:
//   1) a track of the file in the viewer's language -> on screen, no AI at all
//   2) else a subtitle in the language from the subtitle sources -> on screen, no AI at all
//   3) only then the AI (its pre-roll holds the film, the owner's rule 11.6.0)
// while the first play() waits - with nothing of the AI running (no engine, no card, no hearing) - for 1-2, at most
// SUBS_FIND_MS (+ SUBS_GET_MS when one in the language was found and is being downloaded).
//   1. player.js subsGate (pure): the three cases, the time limits, the viewer's own choices
//   2. the REAL preGate / initSubs / aiLate / aiWarm of player.js, cut out of the file and run with mocks (fake clock,
//      mock subtitle service, engine and pre-roll): the three cases, the time limits, a press / a pick / Play now meanwhile,
//      the settings (AI off, no key), the AI on the fly (aiLate) and the head start (aiWarm: read only, then dropped)
//   3. subengine.js unwarm(): the head start's sound read stops
// On the code before 23/12 parts 2-3 fail (the engine starts at the first play() whatever the subtitles).
// 24/12 (owner, his Google TV still on the 11.14.3 app: "the search in the sources runs ONLY if there are no built-in Hebrew
// subtitles"; his log showed the sources asked beside / before the app player's track list): 2b - the file's own tracks are
// decided FIRST on every engine (the app's player new and 11.14.3, hls.js, WebKit / Chromium <video>, no id, AI off, the next
// episode, a link switch), bounded per engine, then the sources, then the AI; a track list that comes later replaces the
// source's file / the AI; the fault log's subs_bi / subs_order / subs_late say what was seen. 5 - nativeplay.js switches off a
// track the app drew by itself (the 11.14.3 app's list never marked it) once a page subtitle is on. 6 - subs.js track languages
// by name ('עברית', 'und' + 'Hebrew') and never a forced track.
// No network, no DOM. Ends with "t_subs_order_2312 OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let n = 0, fails = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL ' + m); } };
const flush = () => new Promise((r) => setImmediate(r));

(async () => {
  // ---------------------------------------------------------------- 1. the pure decision
  const P = require(path.join(WEB, 'player.js'));
  const G = P.subsGate;
  ok(typeof G === 'function', 'player.js exports subsGate');
  if (typeof G === 'function') {
    const F = P.SUBS_FIND_MS, X = P.SUBS_GET_MS;
    ok(F === 20000 && X === 30000, 'the limits: 20 s for the search (the longest source request), + 30 s for a found file (the download limit)');
    ok(G({dec: 'sub', ms: 0}) === 'sub', '1-2: one in the language on screen: plays, no AI');
    ok(G({dec: 'ai', ms: 0}) === 'ai', '3: none from the file or the sources: the AI (with its pre-roll)');
    ok(G({dec: '', ms: 0}) === 'wait' && G({dec: '', ms: F - 1}) === 'wait' && G({dec: '', ms: F}) === 'ai', 'undecided: waits, then the AI after SUBS_FIND_MS');
    ok(G({dec: '', heb: true, ms: F + X - 1}) === 'wait' && G({dec: '', heb: true, ms: F + X}) === 'ai', 'one in the language being downloaded: + SUBS_GET_MS, then the AI');
    ok(G({dec: '', picked: true, ms: 0}) === 'play' && G({dec: 'ai', picked: true}) === 'play', 'the viewer chose a subtitle / none: plays, no AI by itself');
    ok(G({dec: '', skip: true}) === 'play', 'Play now (a tap) during the wait: plays');
    ok(G({dec: '', aiMan: true}) === 'ai' && G({dec: 'sub', aiMan: true}) === 'ai', 'the AI pressed by hand: the AI, even over a subtitle in the language');
    ok(G({dec: 'none'}) === 'play', 'something else on screen (an AI line from the subtitle service): plays without the hold');
  }

  // ---------------------------------------------------------------- 2. the real player code, cut out and mocked
  const src = fs.readFileSync(path.join(WEB, 'player.js'), 'utf8');
  const fnSrc = (name) => {
    const i = src.indexOf('\n    function ' + name + '('), j = src.indexOf('\n    async function ' + name + '(');
    const k = i >= 0 ? i : j;
    if (k < 0) return '';
    const e = src.indexOf('\n    }\n', k + 1);
    return src.slice(k + 1, e + 6);
  };
  const constSrc = (name) => { const i = src.indexOf('\n    const ' + name + ' = '); return i < 0 ? '' : src.slice(i + 1, src.indexOf('\n', i + 1) + 1); };
  const FNS = ['preGate', 'initSubs', 'aiLate', 'aiWarm', 'subsGateNow', 'subsOrderOn', 'subsHold', 'subsHoldEnd', 'subsDecide', 'aiUnwarm',
    'biNow', 'biSet', 'biSeen', 'biEng', 'biSettled', 'embOn', 'engStart'];
  const CONSTS = ['isAiEntry', 'hebIn', 'aiPreCan', 'subsWaitAi', 'subsAsk'];
  const body = CONSTS.map(constSrc).join('') + FNS.map(fnSrc).join('') +
    '\nreturn {' + FNS.map((f) => f + ': typeof ' + f + " === 'function' ? " + f + ' : null').join(', ') + '};';
  // what the cut-out code reads from the player's closure (a function the file declares itself wins over the stub)
  const PARAMS = ['s', 'o', 'v', 'S', 'G', 'TN', 'Date', 'setInterval', 'clearInterval', 'status', 'subsGate', 'PRE_MS', 'FULL_MS',
    'AIR', 'ENG', 'alive', 'aiWanted', 'aiKeys', 'aiCfg', 'hasId', 'embNoAi', 'embWatch', 'embReadable', 'embSettled', 'embHintNow', 'embCanList', 'engPref',
    'wantSubHere', 'play', 'playNow', 'perfMark', 'stSig', 'preHide', 'preShow', 'prePaint', 'preNative', 'preOutage', 'engStart', 'engStop', 'paintAiB',
    'aiTextSwitch', 'say', 't', 'subsSvc', 'aiWatch', 'subPosInit', 'embedCaptions', 'redraw', 'normL', 'aiDst', 'aiSrc', 'srcHint', 'flash', 'subImprove',
    'autoSyncFor', 'subVerify', 'fitMark', 'subQuery', 'seriesKey', 'aiNow', 'total', 'freeAuto', 'isHlsUrl',
    // 24/12: the file's own tracks first (biNow) - the pure parts of player.js and the closure's track helpers
    'embEval', 'embList', 'embFallback', 'subsEarly', 'WEBKIT', 'subsBuiltin', 'BI_MS', 'BI_HINT_MS', 'EMB_GRACE_MS', 'embForced', 'embLangOf',
    'aiCancel', 'aiLog', 'engWire', 'aiCtx', 'natOff', 'perfMarks'];
  const make = new Function(...PARAMS, body);   // eslint-disable-line no-new-func

  function world(opt) {
    opt = opt || {};
    const W = {now: 1e9, t0: 1e9, timers: [], starts: [], stops: 0, plays: 0, unwarm: 0, warms: [], textSw: 0, aiNow: 0, autoLists: [], cfg: Object.assign({}, opt.cfg || {}), store: Object.assign({}, opt.store || {}),
      marks: {}, finds: 0, early: 0, sel: 0, offs: 0, fb: '',
      // 24/12: the engine's own track list - readable (its list can be read now), canList (the engine can list them at all:
      // false = Chromium's <video> with an MP4), list (the tracks), embTrack (one in the viewer's language is there)
      readable: opt.readable !== false, canList: !!opt.canList, list: opt.list || []};
    W.trk = {label: 'Hebrew', lang: 'he', select() { W.sel++; }};
    const s = {pre: null, preDone: false, started: false, live: false, embed: null, compat: opt.compat || null, pickSeq: 0, aiSeq: 0, subSel: {kind: 'off'},
      emb: {ph: '', man: false, url: 'https://x/f.mp4', t0: 1e9, bi: '', biAt: 0, rdAt: 0, pick0: 0},
      extra: [], found: null, engOn: false, aiAuto: null, cleanup: [], subsInit: false, hls: opt.hls || null, url: 'https://x/f.mp4', mime: '', key: 'movie:1', appFirst: opt.appFirst || ''};
    W.s = s;
    const Dt = {now: () => W.now};
    const setI = (fn, ms) => { const x = {fn, ms, next: W.now + ms}; W.timers.push(x); return x; };
    const clrI = (x) => { const i = W.timers.indexOf(x); if (i >= 0) W.timers.splice(i, 1); };
    const status = {textContent: ''};
    // the subtitle service: find() / auto() as subs.js, scripted per case
    const find0 = opt.find || (async () => []);
    W.find = (q, o2) => { W.finds++; W.findAt = W.now - W.t0; return find0(q, o2); };
    W.fetch = opt.fetch || (async () => true);
    const sv = {autoOn: () => W.cfg.subs_auto !== false, prefLang: () => 'he', embedded: () => [], aiState: () => ({phase: 'idle'}), setAi() {}, attach() { W.attached = true; }, off() { W.offs++; }, current: () => (W.attached ? {source: 'given', ai: false} : null), detach() { W.attached = false; W.detached = (W.detached || 0) + 1; },
      find: (q, o2) => W.find(q, o2),
      auto: async (vv, q, o2) => {
        if (o2.embeddedOnly) return W.embTrack && !o2.skipEmbedded ? {label: 'Hebrew', lang: 'he', source: 'embedded', embedded: true} : null;
        W.autoLists.push(o2.list);
        for (const c of (o2.list || []).filter((x) => x.lang === 'he' || x.source === 'subs_ai')) {
          if (o2.alive && !o2.alive()) return null;
          if (!(await W.fetch(c))) continue;
          if (o2.alive && !o2.alive()) return null;
          return c;
        }
        return null;
      }};
    W.sv = sv;
    const pr = (o2) => {
      const p = {on: false, why: '', begin() { p.on = true; }, request() { return true; }, active: () => p.on, update() {}, tick() {}, cancel() { p.on = false; },
        go(why) { if (!p.on) return; p.on = false; p.why = why; o2.onGo(why); }};
      W.pre = p;
      return p;
    };
    const eng = {warm: (ctx, o2) => { W.warms.push(o2); return {key: 'k'}; }, unwarm: () => { W.unwarm++; }, start: () => { W.starts.push({aiAuto: s.aiAuto}); }, stop() {}};
    const isAiE = (x) => !!x && (x.ai === true || x.source === 'subs_ai' || x.source === 'subsrv');
    const stub = {
      s, o: {meta: {id: 1, imdb: 'tt1', type: opt.tv ? 'tv' : 'movie'}, title: 'Film'}, v: {currentTime: 0, paused: true, readyState: opt.readable === false ? 0 : 1, currentSrc: opt.compat || opt.hls || opt.appFirst ? '' : 'https://x/f.mp4'},
      S: sv, G: {}, Date: Dt, setInterval: setI, clearInterval: clrI, status,
      TN: {get: (k, d) => (k in W.store ? W.store[k] : d), loadAi: () => Promise.resolve(), loadScript: () => Promise.resolve()},
      subsGate: P.subsGate, PRE_MS: 90000, FULL_MS: 4 * 3600000,
      AIR: () => (opt.noEngine ? null : {preroll: pr, decide: () => ({ai: 'none', mode: ''})}), ENG: () => (opt.noEngine ? null : eng), alive: () => true,
      aiWanted: () => String(W.cfg.ai_mode || '') !== 'off', aiKeys: () => opt.keys !== false, aiCfg: (k, d) => (k in W.cfg ? W.cfg[k] : d), hasId: () => opt.noId !== true,
      embNoAi: () => { const ph = stub.embEval(); return !s.emb.man && (ph === 'on' || ph === 'wait'); }, embWatch() {}, embReadable: () => W.readable, embSettled: async () => {},
      embHintNow: () => false, embCanList: () => W.canList, engPref: () => '',
      // what player.js's embEval does with the list: a track in the language -> embOn (the real one, cut out above)
      embEval: () => { const e = s.emb; if (W.embTrack && e.ph !== 'fb' && e.ph !== 'on') W.api.embOn(W.trk); if (W.readable && !e.rdAt) e.rdAt = W.now; return e.ph; },
      embList: () => W.list.concat(W.embTrack ? [W.trk] : []), embFallback: (why) => { s.emb.ph = 'fb'; W.fb = why; }, subsEarly: () => { W.early++; }, WEBKIT: !!opt.webkit,
      subsBuiltin: P.subsBuiltin, BI_MS: P.BI_MS, BI_HINT_MS: P.BI_HINT_MS, EMB_GRACE_MS: P.EMB_GRACE_MS, embForced: P.embForced, embLangOf: P.embLangOf,
      aiCancel: () => { s.aiSeq++; }, aiLog() {}, engWire() {}, aiCtx: () => ({}), natOff() {},
      wantSubHere: () => '', play: () => { if (!W.api.preGate()) W.plays++; }, playNow: () => { W.plays++; }, perfMark: (k, x) => { if (!(k in W.marks)) W.marks[k] = {x, t: W.now - W.t0}; }, stSig() {}, preHide() {}, preShow() {}, prePaint() {},
      preNative: () => false, preOutage: () => false,
      engStop: () => { if (!s.engOn) return; s.engOn = false; W.stops++; }, paintAiB() {},
      aiTextSwitch: async () => { W.textSw++; return false; }, say: (x) => { status.textContent = x || ''; }, t: (k) => k,
      subsSvc: async () => sv, aiWatch() {}, subPosInit() {}, embedCaptions: async () => {}, redraw() {},
      normL: (c) => String(c || '').slice(0, 2).toLowerCase().replace('iw', 'he'), aiDst: () => 'he', aiSrc: () => 'auto', srcHint: () => '',
      flash() {}, subImprove() {}, autoSyncFor() {}, subVerify: async () => { W.verify = (W.verify || 0) + 1; }, fitMark() {}, subQuery: () => ({}), seriesKey: () => (opt.tv ? 's1' : ''),
      aiNow: async () => { W.aiNow++; s.aiSeq++; return false; }, total: () => 3600, freeAuto: async () => false, isHlsUrl: () => false,
    };
    s.emb.t0 = W.now;
    W.api = make(...PARAMS.map((k) => stub[k]));
    W.isAi = isAiE;
    // the clock: the intervals run in 50 ms steps, the promises settle between them
    W.run = async (ms) => {
      const end = W.now + ms;
      while (W.now < end) {
        W.now = Math.min(end, W.now + 50);
        for (const x of W.timers.slice()) if (W.timers.indexOf(x) >= 0 && x.next <= W.now) { x.next += x.ms; x.fn(); }
        await flush();
      }
    };
    return W;
  }
  const he = (label) => ({label: label || 'He', lang: 'he', source: 'wizdom'});
  const en = {label: 'En', lang: 'en', source: 'opensubs'};
  const aiEntry = {label: 'AI from En', lang: 'he', source: 'subs_ai', ai: true};

  // case 1: the file carries a Hebrew track (its list is read after the first play() was asked)
  {
    const W = world();
    W.s.started = false;
    W.api.preGate ? (W.api.preGate() || W.plays++) : 0;
    ok(W.starts.length === 0 && W.plays === 0 && !(W.pre && W.pre.active()), 'case 1: the first play() waits, with no engine and no pre-roll card');
    W.embTrack = true;
    await W.api.initSubs();
    await W.run(600);
    ok(W.s.subsDec === 'sub' && W.plays === 1 && W.starts.length === 0, 'case 1: the file\'s Hebrew track: the film plays, the AI never starts (' + W.plays + ' plays, ' + W.starts.length + ' starts)');
    ok(W.unwarm >= 1, 'case 1: the AI\'s head start is dropped');
  }
  // case 1b: the track is on screen before the first play() (embOn): no wait at all
  {
    const W = world();
    W.s.emb.ph = 'on';
    W.api.preGate() || W.plays++;
    ok(W.plays === 1 && W.starts.length === 0, 'case 1b: a Hebrew track already on screen: plays at once, no AI');
  }
  // case 2: a Hebrew subtitle from the sources
  {
    let res = null;
    const W = world({find: () => new Promise((r) => { res = r; })});
    W.api.preGate() || W.plays++;
    const ip = W.api.initSubs();
    await W.run(3000);
    ok(W.plays === 0 && W.starts.length === 0 && !W.pre, 'case 2: while the sources are asked: no play, no engine, no card');
    if (res) res([en, he('Wizdom he'), aiEntry]);
    await ip; await W.run(600);
    ok(W.s.subsDec === 'sub' && W.s.subSel.kind === 'found' && W.plays === 1 && W.starts.length === 0, 'case 2: the source\'s Hebrew subtitle is on screen and the film plays - no AI (' + W.s.subSel.kind + ', ' + W.starts.length + ' starts)');
    ok(W.autoLists.length === 1 && W.autoLists[0].every((x) => !W.isAi(x)), 'case 2: during the wait only human subtitles are tried (no AI translation beside the engine)');
    ok(W.unwarm >= 1, 'case 2: the head start is dropped');
    ok(W.verify === 1, 'case 2: the subtitle put on by itself is checked against the video (11.19.0)');
  }
  // case 3: nothing in Hebrew (the file nor the sources): the AI, with its pre-roll hold
  {
    const W = world({find: async () => [en]});
    W.api.preGate() || W.plays++;
    await W.api.initSubs();
    await W.run(600);
    ok(W.s.subsDec === 'ai' && W.starts.length === 1 && W.pre && W.pre.active() && W.plays === 0, 'case 3: no Hebrew anywhere: the engine starts with its pre-roll and the film still waits (the owner\'s hold)');
    ok(W.starts[0] && W.starts[0].aiAuto === 0, 'case 3: started by itself (a Hebrew subtitle found later still replaces it)');
    ok(W.textSw === 1, 'case 3: the English subtitle feeds the AI as text');
    W.pre.go('ready');
    ok(W.plays === 1, 'case 3: the pre-roll ends -> plays once');
  }
  // case 3b: the search finished before the first play() was asked
  {
    const W = world({find: async () => [en]});
    await W.api.initSubs();
    W.api.preGate() || W.plays++;
    ok(W.starts.length === 1 && W.plays === 0 && W.pre && W.pre.active(), 'case 3b: already decided: the pre-roll at once');
  }
  // the time limits
  {
    const W = world({find: () => new Promise(() => {})});
    W.api.preGate() || W.plays++;
    W.api.initSubs();
    await W.run(19800);
    ok(W.starts.length === 0 && W.plays === 0, 'limit: a slow search holds the start, without AI, up to 20 s');
    await W.run(400);
    ok(W.starts.length === 1 && W.pre && W.pre.active(), 'limit: after 20 s the AI starts (its pre-roll) - a hung search never stalls the start');
  }
  {
    let late = null;
    const W = world({find: async () => [he('Slow he')], fetch: () => new Promise((r) => { late = r; })});
    W.api.preGate() || W.plays++;
    W.api.initSubs();
    await W.run(49800);
    ok(W.starts.length === 0 && W.plays === 0 && W.s.subsHeb, 'limit: a Hebrew file found and downloading: the wait grows to 50 s, still no AI');
    await W.run(400);
    ok(W.starts.length === 1 && W.pre && W.pre.active(), 'limit: after 50 s the AI starts');
    if (late) late(true);
    await W.run(400);
    ok(W.stops === 1 && W.s.subSel.kind === 'found' && W.s.subsDec === 'sub' && !W.pre.active() && W.pre.why === 'found', 'limit: the Hebrew file that arrives late replaces the AI (engine stopped, the hold ends)');
  }
  // the viewer's own choices during the wait
  {
    const W = world({find: () => new Promise(() => {})});
    W.api.preGate() || W.plays++;
    W.api.initSubs();
    await W.run(2000);
    W.s.pickSeq++; W.s.subSel = {kind: 'found'};
    await W.run(400);
    ok(W.plays === 1 && W.starts.length === 0, 'manual: a subtitle picked during the wait: plays, no AI');
    await W.run(30000);
    ok(W.starts.length === 0, 'manual: and no AI later by itself');
  }
  {
    const W = world({find: () => new Promise(() => {})});
    W.api.preGate() || W.plays++;
    await W.run(1000);
    W.s.aiSeq++; W.s.subSel = {kind: 'off'};                 // "No subtitles" (subsOff -> aiCancel)
    await W.run(400);
    ok(W.plays === 1 && W.starts.length === 0, 'manual: "No subtitles" during the wait: plays, no AI');
  }
  {
    const W = world({find: () => new Promise(() => {})});
    W.api.preGate() || W.plays++;
    await W.run(1000);
    W.s.aiSeq++; W.s.emb.man = true; W.s.aiAuto = null; W.s.engOn = true; W.s.subSel = {kind: 'ai'};   // the AI button (aiOnNow)
    await W.run(400);
    ok(W.pre && W.pre.active() && W.starts.length === 1 && W.starts[0].aiAuto === null, 'manual: the AI pressed during the wait: the AI with its hold, kept as the viewer\'s own (not replaced by itself)');
  }
  {
    const W = world({find: () => new Promise(() => {})});
    W.api.preGate() || W.plays++;
    await W.run(1000);
    ok(!!W.s.subHoldT, 'the wait is on');
    W.s.subHoldSkip = true;                                    // toggle(): a tap / OK / Space while it waits
    await W.run(400);
    ok(W.plays === 1 && W.starts.length === 0, 'manual: Play now during the wait: plays at once, no AI by itself');
  }
  // the settings
  {
    const W = world({cfg: {ai_mode: 'off'}, find: () => new Promise(() => {})});
    W.api.preGate() || W.plays++;
    ok(W.plays === 1 && W.starts.length === 0 && !W.s.subHoldT, 'settings: AI off: no wait, no AI');
  }
  {
    const W = world({keys: false, find: () => new Promise(() => {})});
    W.api.preGate() || W.plays++;
    ok(W.plays === 1 && W.starts.length === 0 && !W.s.subHoldT, 'settings: no AI key: no wait (the subtitles come as before)');
  }
  {
    const W = world({cfg: {subs_auto: false}});
    W.api.preGate() || W.plays++;
    await W.api.initSubs();
    await W.run(400);
    ok(W.starts.length === 1, 'settings: automatic subtitles off: nothing is searched, the AI by its own setting as before');
  }
  {
    const W = world({cfg: {ai_mode: 'on'}, find: async () => [he()]});
    W.api.preGate() || W.plays++;
    await W.api.initSubs();
    await W.run(400);
    ok(W.plays === 1 && W.starts.length === 0, 'settings: AI "on" still takes a Hebrew subtitle first (the order), no AI');
  }
  // the series memory (the AI was turned on by hand for an earlier episode): with the engine, the order decides
  {
    const W = world({tv: true, store: {subs_ai_series: {s1: {lang: 'he'}}}, find: async () => [he()]});
    W.api.preGate() || W.plays++;
    await W.api.initSubs();
    await W.run(400);
    ok(W.aiNow === 0 && W.starts.length === 0 && W.s.subSel.kind === 'found', 'series: a Hebrew subtitle of the sources first, no AI');
  }
  // a title the sources cannot be asked for (no id): the AI as before (nothing to wait for)
  {
    const W = world({noId: true});
    W.api.preGate() || W.plays++;
    ok(W.starts.length === 1 && !W.s.subHoldT, 'no id: no wait, the pre-roll as before');
  }
  // the AI on the fly (aiLate: the film already plays) waits for the sources too
  {
    const W = world({find: () => new Promise(() => {})});
    W.s.preDone = true; W.s.started = true;
    W.api.aiLate();
    await W.run(3000);
    ok(W.starts.length === 0, 'aiLate: no AI while the sources are not answered');
    W.s.subsDec = 'ai';
    await W.run(400);
    ok(W.starts.length === 1, 'aiLate: the AI once the order reached it');
  }
  {
    const W = world();
    W.s.preDone = true; W.s.started = true; W.s.subsDec = 'sub';
    W.api.aiLate();
    await W.run(25000);
    ok(W.starts.length === 0, 'aiLate: never over a Hebrew subtitle that is on screen');
  }
  // the head start at the link pick (aiWarm): it reads, but nothing is heard (no AI call) before the order says AI
  {
    // 24/12 (owner: "as long as there are subtitles there is no reason to start the heavier tools"): not even a read
    const W = world({cfg: {ai_mode: 'on'}});
    W.api.aiWarm('https://x/f.mp4', 'video/mp4', 0);
    ok(W.warms.length === 0, 'aiWarm: "AI on": no head start (not even a read) while the sources may still answer');
    W.s.subsDec = 'sub';
    W.api.aiWarm('https://x/f.mp4', 'video/mp4', 0);
    ok(W.warms.length === 0, 'aiWarm: a Hebrew subtitle decided: no head start at all');
    W.s.subsDec = 'ai';
    W.api.aiWarm('https://x/f.mp4', 'video/mp4', 0);
    ok(W.warms.length === 1 && W.warms[0].asr === true, 'aiWarm: the order reached the AI: heard');
    const W3 = world({cfg: {ai_mode: 'on'}, compat: {engine: 'nshell'}, readable: false});
    W3.s.subsDec = 'ai';
    W3.api.aiWarm('https://x/f.mkv', 'video/x-matroska', 0);
    ok(W3.warms.length === 0, 'aiWarm: the app player has not listed the file\'s tracks yet: nothing read');
    const W2 = world({cfg: {ai_mode: 'on'}, noId: true});
    W2.api.aiWarm('https://x/f.mp4', 'video/mp4', 0);
    ok(W2.warms.length === 1 && W2.warms[0].asr === true, 'aiWarm: nothing to search (no id): heard as before');
  }

  // ================================================================ 2b. 24/12 (owner): the file's own tracks FIRST, on every engine
  // "If the video has built-in Hebrew subtitles, use them. The search in the sources runs ONLY if there are none." His
  // Google TV log (the 11.14.3 app, page 11.14.12): subs_start 4.1, subs_hold 4.1, subs_order 8.4(sub) - the sources were
  // asked beside the app player's track list (or before it came). Now nothing is searched, warmed or started before the
  // engine's list was read (bounded per engine: P.BI_MS), and a list that comes later still wins.
  {
    const S0 = P.subsBuiltin;
    ok(S0({track: {}}) === 'he' && S0({canList: false}) === 'no', 'subsBuiltin: a track in the language -> he; an engine that can never list them -> no');
    ok(S0({readable: false, waited: 11999, bound: 12000}) === 'wait' && S0({readable: false, waited: 12000, bound: 12000}) === 'no', 'subsBuiltin: the list not read yet: waits up to the bound, then none (the search runs)');
    ok(S0({readable: true, since: 2000, grace: 2500}) === 'wait' && S0({readable: true, since: 2500, grace: 2500}) === 'no' && S0({readable: true, since: 0, grace: 0}) === 'no', 'subsBuiltin: a <video>\'s in-band list may grow for its grace; hls.js / the app\'s player give it whole');
    ok(P.BI_MS.nshell === 12000 && P.BI_MS.hls === 8000 && P.BI_MS.video === 8000 && P.BI_MS[''] === 12000, 'the bounds: the app\'s player 12 s (also the 11.14.3 app), hls.js / <video> 8 s, no engine chosen yet 12 s');
    ok(P.subsGate({dec: '', bi: 'wait', ms: 99999}) === 'wait' && P.subsGate({dec: '', bi: 'he'}) === 'sub' && P.subsGate({dec: '', bi: 'no', ask: false}) === 'ai',
      'subsGate: waits for the file\'s tracks whatever the time; one in the language -> plays; nothing to search -> the AI right after them');
    ok(P.subsGate({dec: 'ai', bi: 'wait'}) === 'wait', 'subsGate: an "AI" answer of the sources (a link after a failed one) still waits for this link\'s own tracks');
    ok(P.subsGate({dec: '', bi: 'wait', skip: true}) === 'play' && P.subsGate({dec: '', bi: 'wait', aiMan: true}) === 'ai', 'subsGate: Play now / the AI by hand still win over the wait');
    // the language of a track, as the engines name it
    const L = (a, b) => P.embLangOf(a, b);
    ok(L('he') === 'he' && L('heb') === 'he' && L('iw') === 'he' && L('he-IL') === 'he' && L('Hebrew') === 'he' && L('עברית') === 'he' && L('und', 'Hebrew SDH') === 'he' && L('', 'Track 2 - [עברית]') === 'he',
      'he / heb / iw / he-IL / "Hebrew" / "עברית" (VLCKit gives names as the tag) / und + a Hebrew name');
    ok(L('und') === '' && L('mul', 'Track 1') === '' && L('eng') === 'en' && L('English') === 'en' && L('jpn') === 'ja' && L('French') === 'fr', 'und / mul say nothing; other tags and names');
    ok(P.embForced({label: 'Hebrew (Forced)'}) && P.embForced({title: 'עברית כפוי'}) && P.embForced({forced: true}) && !P.embForced({label: 'Hebrew SDH'}) && !P.embForced({label: 'Hebrew'}),
      'a forced track (foreign speech only) never counts as the film\'s subtitle; SDH does');
  }
  // the app's player (Media3 / libVLC through the bridge): its list comes with 'ready' - a Hebrew track there
  {
    const W = world({compat: {engine: 'nshell'}, readable: false, find: async () => [he()]});
    W.api.preGate() || W.plays++;
    await W.run(1500);
    ok(W.plays === 0 && W.starts.length === 0 && W.finds === 0 && W.early === 0 && !!W.s.subHoldT, 'app player: before its list came - held, nothing searched (not even early), no AI');
    W.readable = true; W.embTrack = true;            // 'ready' with a Hebrew track (tracks: [{type: 'sub', lang: 'heb'}])
    W.api.initSubs();                                // its loadedmetadata
    await W.run(600);
    ok(W.plays === 1 && W.starts.length === 0 && W.finds === 0 && W.sel === 1 && W.s.subSel.kind === 'emb', 'app player: its Hebrew track on screen, the film plays - no search, no AI (' + W.finds + ' searches)');
    ok(W.marks.subs_bi && /^he nshell/.test(W.marks.subs_bi.x) && W.marks.subs_order && /^builtin t=he/.test(W.marks.subs_order.x), 'the fault log says so: subs_bi ' + (W.marks.subs_bi || {}).x + ', subs_order ' + (W.marks.subs_order || {}).x);
  }
  // ... no Hebrew track in its list: only now the sources are asked
  {
    const W = world({compat: {engine: 'nshell'}, readable: false, list: [{label: 'English', lang: 'eng'}], find: async () => [en, he('Wizdom he')]});
    W.api.preGate() || W.plays++;
    await W.run(2000);
    ok(W.finds === 0 && W.plays === 0, 'app player, no list yet: no search');
    W.readable = true;
    W.api.initSubs();
    await W.run(600);
    ok(W.finds === 1 && W.findAt >= 2000 && W.s.subSel.kind === 'found' && W.plays === 1 && W.starts.length === 0, 'app player, its list has no Hebrew: the sources after it (at ' + W.findAt + ' ms) - their Hebrew file, no AI');
    ok(W.early === 1, 'the search starts the moment the list said none (subsEarly)');
    ok(/^no nshell t=en/.test((W.marks.subs_bi || {}).x) && /^sub wizdom t=en/.test((W.marks.subs_order || {}).x), 'the log: ' + (W.marks.subs_bi || {}).x + ' / ' + (W.marks.subs_order || {}).x);
  }
  // the 11.14.3 app on the owner's Google TV: its list may come late (or not at all) - bounded, then the order goes on
  {
    const W = world({compat: {engine: 'nshell'}, readable: false, find: async () => [en]});
    W.api.preGate() || W.plays++;
    await W.run(11800);
    ok(W.finds === 0 && W.starts.length === 0 && W.plays === 0, 'old app: no list for 11.8 s - still held, no search, no AI');
    await W.run(600);
    ok(W.finds === 1 && W.s.subsInit && W.findAt >= 12000, 'old app: 12 s without a list -> the search starts (the hold itself starts initSubs: no loadedmetadata needed)');
    await W.run(600);
    ok(W.s.subsDec === 'ai' && W.starts.length === 1 && W.pre && W.pre.active(), 'old app: nothing in Hebrew from the sources -> the AI (its pre-roll)');
    ok(/^no nshell t=\?/.test((W.marks.subs_bi || {}).x) && /^ai nohe t=\?/.test((W.marks.subs_order || {}).x), 'the log says the list never came: ' + (W.marks.subs_bi || {}).x + ' / ' + (W.marks.subs_order || {}).x);
    // ... and its list comes after all, with a Hebrew track: it replaces the AI (the watch's next look)
    W.readable = true; W.embTrack = true;
    W.api.biNow();
    ok(W.stops === 1 && W.s.subSel.kind === 'emb' && W.s.subsDec === 'sub' && W.pre.why === 'native' && W.plays === 1, 'old app, late list with Hebrew: the AI stops, the file\'s track is on, the film plays');
    ok(W.marks.subs_late && /^builtin over ai/.test(W.marks.subs_late.x), 'the log: subs_late ' + (W.marks.subs_late || {}).x);
  }
  // ... a late list while a source's Hebrew file is on screen: the file's own track replaces it (one subtitle at a time)
  {
    const W = world({compat: {engine: 'nshell'}, readable: false, find: async () => [he('Ktuvit he')]});
    W.api.preGate() || W.plays++;
    await W.run(13000);
    ok(W.s.subSel.kind === 'found' && W.plays === 1 && W.starts.length === 0, 'old app, no list: the source\'s Hebrew file, no AI');
    W.readable = true; W.embTrack = true;
    W.api.biNow();
    ok(W.s.subSel.kind === 'emb' && W.sel === 1 && W.starts.length === 0, 'its list comes later with a Hebrew track: the file\'s track takes the place (select() detaches the page\'s)');
  }
  // hls.js: the renditions are known with the manifest
  {
    const W = world({hls: {levels: []}, readable: false, find: async () => [he()]});
    W.api.preGate() || W.plays++;
    await W.run(1000);
    ok(W.finds === 0, 'hls.js: no search before the manifest');
    W.readable = true;
    await W.run(600);
    ok(W.finds === 1 && W.findAt >= 1000 && W.findAt < 1500, 'hls.js: the search right after the manifest (no grace: its list is whole)');
    await W.run(400);
    ok(W.plays === 1 && W.starts.length === 0 && /^no hls t=-/.test((W.marks.subs_bi || {}).x), 'hls.js: a Hebrew file from the sources, no AI (' + (W.marks.subs_bi || {}).x + ')');
  }
  // Safari / WebKit <video>: its in-band tracks may be added just after the metadata (grace)
  {
    const W = world({canList: true, webkit: true, find: async () => [en]});
    W.api.preGate() || W.plays++;
    await W.run(2000);
    ok(W.finds === 0 && W.starts.length === 0, 'WebKit <video>: no search during the grace');
    await W.run(1000);
    ok(W.finds === 1 && W.findAt >= 2500, 'WebKit <video>: after it (' + W.findAt + ' ms)');
  }
  // Chromium <video> with an MP4 / MKV: it can never list (nor show) the file's tracks - the search at once (as fast as before)
  {
    const W = world({find: async () => [he()]});
    W.api.preGate() || W.plays++;
    ok(W.early === 1 && !!W.s.subHoldT, 'Chromium <video>: nothing to wait for - the search starts at once');
  }
  // no id (nothing to search): the file's tracks first, then the AI - never the AI before the app player listed them
  {
    const W = world({noId: true, compat: {engine: 'nshell'}, readable: false});
    W.api.preGate() || W.plays++;
    await W.run(3000);
    ok(W.starts.length === 0 && W.plays === 0 && !!W.s.subHoldT, 'no id: held while the app player has not listed its tracks (before: the AI pre-roll at once)');
    W.readable = true;
    await W.run(400);
    ok(W.starts.length === 1 && W.finds === 0 && W.pre && W.pre.active(), 'no id: none in Hebrew -> the AI, nothing searched');
  }
  {
    const W = world({noId: true, compat: {engine: 'nshell'}, readable: false});
    W.api.preGate() || W.plays++;
    await W.run(1000);
    W.readable = true; W.embTrack = true;
    await W.run(400);
    ok(W.starts.length === 0 && W.plays === 1, 'no id: the app player\'s Hebrew track -> plays, no AI');
  }
  // settings: AI off - nothing is held, but the sources are still asked only after the file's tracks
  {
    const W = world({cfg: {ai_mode: 'off'}, compat: {engine: 'nshell'}, readable: false, find: async () => [he()]});
    W.api.preGate() || W.plays++;
    ok(W.plays === 1 && !W.s.subHoldT, 'AI off: plays at once');
    W.api.initSubs();
    await W.run(3000);
    ok(W.finds === 0, 'AI off: no search before the app player listed its tracks');
    W.readable = true;
    await W.run(600);
    ok(W.finds === 1 && W.starts.length === 0, 'AI off: then the search, never the AI');
  }
  // the next episode (a new player) of a series the viewer turned the AI on for: the file's Hebrew track wins
  {
    const W = world({tv: true, store: {subs_ai_series: {s1: {lang: 'he'}}}, compat: {engine: 'nshell'}, readable: false, find: async () => [he()]});
    W.api.preGate() || W.plays++;
    await W.run(1000);
    W.readable = true; W.embTrack = true;
    W.api.initSubs();
    await W.run(600);
    ok(W.aiNow === 0 && W.starts.length === 0 && W.finds === 0 && W.plays === 1, 'next episode + series memory: the file\'s Hebrew track - no AI, no search');
  }
  {
    // without the engine (the 6.7 path): the series memory comes only after the sources had nothing in Hebrew
    const W = world({tv: true, noEngine: true, store: {subs_ai_series: {s1: {lang: 'he'}}}, find: async () => [he()]});
    await W.api.initSubs();
    await W.run(400);
    ok(W.aiNow === 0 && W.s.subSel.kind === 'found', 'series memory, 6.7 path: a Hebrew file of the sources first, no AI (before: the AI before the search)');
    const W2 = world({tv: true, noEngine: true, store: {subs_ai_series: {s1: {lang: 'he'}}}, find: async () => [en]});
    await W2.api.initSubs();
    await W2.run(400);
    ok(W2.aiNow === 1, 'series memory, 6.7 path: nothing in Hebrew -> its AI');
  }
  // a subtitle given with the link in another language (no id: it is put on), then the AI: never both on screen
  {
    const W = world({noId: true});
    W.s.extra = [{label: 'English', lang: 'en', source: 'given', vtt: 'WEBVTT'}];
    await W.api.initSubs();
    ok(W.attached && W.s.subsDec === 'ai', 'given English (no id): on screen, the order goes to the AI');
    W.api.preGate() || W.plays++;
    ok(W.starts.length === 1 && !W.attached && W.detached === 1 && W.s.subSel.kind === 'ai', 'the AI starts: the English one goes (one subtitle at a time)');
  }
  // a link switch: the AI that had started by itself waits for the new file's own tracks (aiLate)
  {
    const W = world({compat: {engine: 'nshell'}, readable: false});
    W.s.preDone = true; W.s.started = true; W.s.subsDec = 'ai';
    W.api.aiLate();
    await W.run(3000);
    ok(W.starts.length === 0, 'link switch: no AI while the new link\'s player has not listed its tracks');
    W.readable = true;
    await W.run(400);
    ok(W.starts.length === 1, 'link switch: none in Hebrew -> the AI again');
    const W2 = world({compat: {engine: 'nshell'}, readable: false});
    W2.s.preDone = true; W2.s.started = true; W2.s.subsDec = 'ai';
    W2.api.aiLate();
    await W2.run(1000);
    W2.readable = true; W2.embTrack = true;
    await W2.run(2000);
    ok(W2.starts.length === 0 && W2.s.subSel.kind === 'emb', 'link switch: the new file has a Hebrew track -> it, no AI');
    // engStart by itself (any caller) refuses while the list is unknown; the viewer's own press does not
    const W3 = world({compat: {engine: 'nshell'}, readable: false});
    W3.s.aiAuto = 0;
    ok(W3.api.engStart(0) === false && W3.starts.length === 0, 'engStart by itself: refused before the file\'s tracks are known');
    W3.s.aiAuto = null;
    ok(W3.api.engStart(0) === true && W3.starts.length === 1, 'engStart for the viewer\'s own press: at once');
  }

  // ---------------------------------------------------------------- 3. subengine.js unwarm(): the read stops
  {
    const ENGINE = require(path.join(WEB, 'subengine.js'));
    let sig = null;
    const af = {governor: () => ({slots: () => 3, ahead: () => 60}), WHY: {}, explain: () => ({}),
      open: async () => ({how: 'mp4', duration: 600, read: (a, b, signal) => { sig = signal; return new Promise(() => {}); }})};
    const A = {keys: () => ({any: true, gemini: true}), asr: () => new Promise(() => {})};
    const E = ENGINE.create({ai: A, af, cache: null, lib: null, every: () => () => {}, now: () => 1e9});
    E.warm({src: 'https://x/f.mp4', kind: 'file', lang: {src: 'auto', dst: 'he'}, at: 0}, {asr: false});
    for (let i = 0; i < 5 && !sig; i++) await flush();
    ok(sig && !sig.aborted, 'subengine: the head start reads the sound');
    ok(typeof E.unwarm === 'function', 'subengine: unwarm() exists');
    if (typeof E.unwarm === 'function') E.unwarm();
    ok(sig && sig.aborted, 'subengine: unwarm() stops that read (no more of the line)');
  }

  // ---------------------------------------------------------------- 4. the wiring that the cut-out code relies on
  ok(/function toggle\(\)[^\n]*if \(s\.subHoldT\) \{ s\.subHoldSkip = true;/.test(src), 'toggle(): a tap during the wait plays now');
  ok(/function preCancel\(\) \{\s*subsHoldEnd\(\);/.test(src), 'a failed / left link ends the wait (the next link waits again)');
  ok(/aiUnwarm\(\);\s+\/\/ 23\/12: and the AI's head start/.test(src), 'embOn drops the head start');
  ok(src.indexOf('subsEarly();') > src.indexOf('function aiWanted()'), 'the early search starts where aiWanted can be read');
  ok(/on = aiWanted\(\) && aiKeys\(\)/.test(fnSrc('subsEarly')), 'the early search runs whenever the AI could come next');
  // 24/12: the wiring of the strict order (every engine, every path)
  ok(/if \(s\.found \|\| s\.early \|\| biNow\(\) !== 'no'\) return;/.test(fnSrc('subsEarly')), 'the early search: never before the file\'s own tracks said none');
  ok(/if \(r === 'no'\) \{ try \{ subsEarly\(\); \}/.test(fnSrc('biSet')), '... and it starts the moment they do');
  ok(/embWatch\(\); await biSettled\(\);/.test(fnSrc('initSubs')) && fnSrc('initSubs').indexOf('await biSettled()') < fnSrc('initSubs').indexOf('sv.find('), 'initSubs: the file\'s tracks before any search');
  ok(!/s\.embHeld/.test(src), 'the 4 s hold of the app player is the gate\'s own wait now (bounded per engine)');
  ok(/if \(alive\(\) && !s\.subsInit && !s\.embed && biNow\(\) === 'no'\) initSubs\(\);/.test(fnSrc('subsHold')), 'the hold starts the search itself once the tracks said none (an app whose list never came)');
  ok(/s\.emb\.url !== url \|\| biNow\(\) !== 'no' \|\| subsWaitAi\(\)\)\) return;/.test(fnSrc('aiWarm')), 'aiWarm: no read before the order reached the AI');
  ok(/if \(!done && biNow\(\) === 'wait'\) return;/.test(fnSrc('aiLate')) && /s\.aiBusy \|\| s\.subSel\.kind === 'ai'\) return;/.test(fnSrc('aiLate')), 'aiLate: the file\'s tracks first, never beside another AI run');
  ok(/if \(engSelf\) \{ clearInterval\(s\.aiLateT\); s\.aiLateT = 0; aiLate\(\); \}/.test(src), 'a link switch: the engine that started by itself is not started blind on the new link');
  ok((src.match(/embWatch\(\);\s+\/\/ 24\/12: this link's own tracks are watched from its start/g) || []).length === 2, 'every link\'s tracks are watched from its start (the <video> / hls.js start and the app-player / engine start)');
  ok(/!embForced\(x\) && embLangOf\(x\.lang, x\.label\) === d/.test(src), 'embHere: never a forced track');
  ok(/Date\.now\(\) - \(s\.emb\.t0 \|\| 0\) >= BI_LATE_MS/.test(fnSrc('embTick')) && P.BI_LATE_MS >= 120000, 'a track list that comes later is still watched (BI_LATE_MS)');
  ok(/if \(late\) perfMark\('subs_late'/.test(fnSrc('embOn')) && /s\.autoSync\.stop\(\)/.test(fnSrc('embOn')), 'embOn: a late track replaces the source\'s file / the AI and says so in the log');
  ok(/s\.subMan = !auto;/.test(fnSrc('pickSub')) && /await pickSub\(x, !!quiet\);/.test(src), 'the viewer\'s own pick stays (a later track of the file does not replace it)');
  // the engines report a track list that changes (a second 'ready'): Android Media3 + libVLC (also the 11.14.3 app), iOS / Mac VLCKit
  const ROOT = path.join(WEB, '..');
  const andr = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'io', 'github', 'bennymat93', 'telenova', 'NativePlayer.java'), 'utf8');
  // 24/12 (t_android_2412): every change of the list goes out (never the same twice), as soon as the tracks are known
  ok(/onTracksChanged\(Tracks t\)[\s\S]{0,600}sendReady\(me\);/.test(andr) && /if \(sig\.equals\(readySig\)\) return;/.test(andr) && /public void onTracks\(\) \{ ui\.post\(\(\) -> \{ if \(me == id && v != null\) \{ vlcNoAutoSub\(\); sendReady\(me\); \}/.test(andr),
    'Android: Media3 and libVLC send the track list again when it changes');
  // 24/12: the viewer's language for the SOUND only; no text track is chosen by the player (the page picks: embOn)
  ok(/setPreferredAudioLanguages\(l\)/.test(andr) && !/setPreferredTextLanguages/.test(andr) && /setTrackTypeDisabled\(C\.TRACK_TYPE_TEXT, true\)/.test(andr) && /\.put\("lang", f\.language == null \? "" : f\.language\)/.test(andr), 'Android: the viewer\'s language first (sound); each track with its tag; no subtitle of its own');
  for (const f of ['ios-app/Sources/NativePlayer.swift', 'mac-app/Sources/NativePlayer.swift']) {
    const sw = fs.readFileSync(path.join(ROOT, f), 'utf8');
    ok(/func refreshTracks\(\)/.test(sw) && /send\("ready", (\["dur"[^\n]*"tracks": tracks\(\)\]|readyInfo\(tracks\(\)\))\)/.test(sw), f + ': a second ready when the tracks change');   // 24/12: readyInfo (+ engine / plan)
  }

  // ---------------------------------------------------------------- 5. nativeplay.js: one subtitle at a time, with the 11.14.3 app too
  {
    const win = new EventTarget();
    globalThis.addEventListener = win.addEventListener.bind(win);
    globalThis.removeEventListener = win.removeEventListener.bind(win);
    const mk = () => ({style: {}, setAttribute() {}, remove() {}, innerHTML: '', classList: {contains: () => false}});
    const doc = {documentElement: {classList: {add() {}, remove() {}}}, createElement: mk};
    globalThis.document = doc;
    const cmds = [];
    globalThis.TeleNovaNative = {player: {v: 1, open: async () => ({id: 7}), cmd: async (id, name, value) => { cmds.push([name, value]); }}};
    delete require.cache[require.resolve(path.join(WEB, 'nativeplay.js'))];
    const N = require(path.join(WEB, 'nativeplay.js'));
    const v = new EventTarget();
    Object.assign(v, {ownerDocument: doc, style: {visibility: ''}, volume: 1, muted: false, textTracks: [], parentNode: {insertBefore() {}, classList: {contains: () => false}}, pause() {}, load() {}, removeAttribute() {}, play() {}});
    const h = await N.attach(v, 'https://a.example/f.mkv', {langs: ['he'], paused: true});
    const send = (detail) => win.dispatchEvent(new CustomEvent('tn-nplayer', {detail: Object.assign({id: 7}, detail)}));
    // the 11.14.3 app: its list marks no track on, but Media3 picked one by itself (the viewer's language / a default flag)
    send({ev: 'ready', dur: 3000, tracks: [{id: 2, type: 'sub', lang: '', title: '', on: false}]});
    send({ev: 'cues', lines: ['a line the app draws'], pics: 0});
    v.textTracks = [{mode: 'showing', cues: []}];       // a page subtitle (the source's file / the AI) is on
    send({ev: 'time', pos: 10, buffered: 40, playing: true});
    send({ev: 'time', pos: 10.5, buffered: 40, playing: true});
    send({ev: 'cues', lines: ['another'], pics: 0});
    send({ev: 'time', pos: 11, buffered: 40, playing: true});
    ok(cmds.filter((c) => c[0] === 'sub' && c[1] === -1).length === 1, 'old app: the track it drew by itself is switched off once the page shows one (once, not per tick)');
    // a picture subtitle (PGS) it drew by itself, after the viewer chose a track of the app again
    v.textTracks = [];
    await h.selectSubtitle(2);
    send({ev: 'cues', lines: [], pics: 1});
    v.textTracks = [{mode: 'showing', cues: []}];
    send({ev: 'time', pos: 12, buffered: 40, playing: true});
    ok(cmds.filter((c) => c[0] === 'sub' && c[1] === -1).length === 2, 'its picture subtitle too goes off when a page subtitle comes back');
    h.detach();
    delete globalThis.TeleNovaNative;
  }
  // ---------------------------------------------------------------- 6. subs.js: the tracks of a <video> / hls.js
  {
    const SB = require(path.join(WEB, 'subs.js'));
    ok(['he', 'heb', 'iw', 'he-IL', 'Hebrew', 'עברית'].every((c) => SB.trackLang(c, '') === 'he') && SB.trackLang('und', 'Hebrew') === 'he' && SB.trackLang('und', '') === '', 'subs.js: the track\'s language from its tag or name');
    SB.detach = () => {};
    const tl = [{kind: 'subtitles', label: 'Hebrew (Forced)', language: 'he', mode: 'disabled'}, {kind: 'subtitles', label: 'עברית', language: 'und', mode: 'disabled'}];
    const got = await SB.auto({textTracks: tl}, {lang: 'he'}, {embeddedOnly: true});
    ok(got && tl[1].mode === 'showing' && tl[0].mode === 'disabled', 'subs.js: the Hebrew track named "עברית" (tag und) is taken, never the forced one');
    const only = [{kind: 'subtitles', label: 'Hebrew Forced', language: 'heb', mode: 'disabled'}];
    ok((await SB.auto({textTracks: only}, {lang: 'he'}, {embeddedOnly: true})) === null, 'subs.js: a forced Hebrew track alone is no Hebrew subtitle (the sources are asked)');
  }

  console.log(fails ? 't_subs_order_2312: ' + fails + ' FAILED of ' + n : 't_subs_order_2312 OK (' + n + ' checks)');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
