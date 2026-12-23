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
  const FNS = ['preGate', 'initSubs', 'aiLate', 'aiWarm', 'subsGateNow', 'subsOrderOn', 'subsHold', 'subsHoldEnd', 'subsDecide', 'aiUnwarm'];
  const CONSTS = ['isAiEntry', 'hebIn', 'aiPreCan', 'subsWaitAi'];
  const body = CONSTS.map(constSrc).join('') + FNS.map(fnSrc).join('') +
    '\nreturn {' + FNS.map((f) => f + ': typeof ' + f + " === 'function' ? " + f + ' : null').join(', ') + '};';
  // what the cut-out code reads from the player's closure (a function the file declares itself wins over the stub)
  const PARAMS = ['s', 'o', 'v', 'S', 'G', 'TN', 'Date', 'setInterval', 'clearInterval', 'status', 'subsGate', 'PRE_MS', 'FULL_MS',
    'AIR', 'ENG', 'alive', 'aiWanted', 'aiKeys', 'aiCfg', 'hasId', 'embNoAi', 'embWatch', 'embReadable', 'embSettled', 'embHintNow', 'embCanList', 'engPref',
    'wantSubHere', 'play', 'playNow', 'perfMark', 'stSig', 'preHide', 'preShow', 'prePaint', 'preNative', 'preOutage', 'engStart', 'engStop', 'paintAiB',
    'aiTextSwitch', 'say', 't', 'subsSvc', 'aiWatch', 'subPosInit', 'embedCaptions', 'redraw', 'normL', 'aiDst', 'aiSrc', 'srcHint', 'flash', 'subImprove',
    'autoSyncFor', 'subQuery', 'seriesKey', 'aiNow', 'total', 'freeAuto', 'isHlsUrl'];
  const make = new Function(...PARAMS, body);   // eslint-disable-line no-new-func

  function world(opt) {
    opt = opt || {};
    const W = {now: 1e9, timers: [], starts: [], stops: 0, plays: 0, unwarm: 0, warms: [], textSw: 0, aiNow: 0, autoLists: [], cfg: Object.assign({}, opt.cfg || {}), store: Object.assign({}, opt.store || {})};
    const s = {pre: null, preDone: false, started: false, live: false, embed: null, compat: null, pickSeq: 0, aiSeq: 0, emb: {ph: '', man: false}, subSel: {kind: 'off'},
      extra: [], found: null, engOn: false, aiAuto: null, cleanup: [], subsInit: false, hls: null, url: 'https://x/f.mp4', mime: '', key: 'movie:1'};
    W.s = s;
    const Dt = {now: () => W.now};
    const setI = (fn, ms) => { const x = {fn, ms, next: W.now + ms}; W.timers.push(x); return x; };
    const clrI = (x) => { const i = W.timers.indexOf(x); if (i >= 0) W.timers.splice(i, 1); };
    const status = {textContent: ''};
    // the subtitle service: find() / auto() as subs.js, scripted per case
    W.find = opt.find || (async () => []);
    W.fetch = opt.fetch || (async () => true);
    const sv = {autoOn: () => W.cfg.subs_auto !== false, prefLang: () => 'he', embedded: () => [], aiState: () => ({phase: 'idle'}), setAi() {}, attach() {},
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
    const eng = {warm: (ctx, o2) => { W.warms.push(o2); return {key: 'k'}; }, unwarm: () => { W.unwarm++; }, start() {}, stop() {}};
    const isAiE = (x) => !!x && (x.ai === true || x.source === 'subs_ai' || x.source === 'subsrv');
    const stub = {
      s, o: {meta: {id: 1, imdb: 'tt1', type: opt.tv ? 'tv' : 'movie'}, title: 'Film'}, v: {currentTime: 0, paused: true}, S: sv, G: {}, Date: Dt, setInterval: setI, clearInterval: clrI, status,
      TN: {get: (k, d) => (k in W.store ? W.store[k] : d), loadAi: () => Promise.resolve(), loadScript: () => Promise.resolve()},
      subsGate: P.subsGate, PRE_MS: 90000, FULL_MS: 4 * 3600000,
      AIR: () => (opt.noEngine ? null : {preroll: pr, decide: () => ({ai: 'none', mode: ''})}), ENG: () => (opt.noEngine ? null : eng), alive: () => true,
      aiWanted: () => String(W.cfg.ai_mode || '') !== 'off', aiKeys: () => opt.keys !== false, aiCfg: (k, d) => (k in W.cfg ? W.cfg[k] : d), hasId: () => opt.noId !== true,
      embNoAi: () => !s.emb.man && (s.emb.ph === 'on' || s.emb.ph === 'wait'), embWatch() {}, embReadable: () => true, embSettled: async () => {},
      embHintNow: () => false, embCanList: () => true, engPref: () => '',
      wantSubHere: () => '', play: () => { if (!W.api.preGate()) W.plays++; }, playNow: () => { W.plays++; }, perfMark() {}, stSig() {}, preHide() {}, preShow() {}, prePaint() {},
      preNative: () => false, preOutage: () => false,
      engStart: () => { W.starts.push({aiAuto: s.aiAuto}); s.engOn = true; s.subSel = {kind: 'ai'}; return true; },
      engStop: () => { if (!s.engOn) return; s.engOn = false; W.stops++; }, paintAiB() {},
      aiTextSwitch: async () => { W.textSw++; return false; }, say: (x) => { status.textContent = x || ''; }, t: (k) => k,
      subsSvc: async () => sv, aiWatch() {}, subPosInit() {}, embedCaptions: async () => {}, redraw() {},
      normL: (c) => String(c || '').slice(0, 2).toLowerCase().replace('iw', 'he'), aiDst: () => 'he', aiSrc: () => 'auto', srcHint: () => '',
      flash() {}, subImprove() {}, autoSyncFor() {}, subQuery: () => ({}), seriesKey: () => (opt.tv ? 's1' : ''),
      aiNow: async () => { W.aiNow++; s.aiSeq++; return false; }, total: () => 3600, freeAuto: async () => false, isHlsUrl: () => false,
    };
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
    const W = world({cfg: {ai_mode: 'on'}});
    W.api.aiWarm('https://x/f.mp4', 'video/mp4', 0);
    ok(W.warms.length === 1 && W.warms[0].asr === false, 'aiWarm: "AI on": the sound is read but not heard while the sources may still answer');
    W.s.subsDec = 'sub';
    W.api.aiWarm('https://x/f.mp4', 'video/mp4', 0);
    ok(W.warms.length === 1, 'aiWarm: a Hebrew subtitle decided: no head start at all');
    const W2 = world({cfg: {ai_mode: 'on'}, noId: true});
    W2.api.aiWarm('https://x/f.mp4', 'video/mp4', 0);
    ok(W2.warms.length === 1 && W2.warms[0].asr === true, 'aiWarm: nothing to search (no id): heard as before');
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

  console.log(fails ? 't_subs_order_2312: ' + fails + ' FAILED of ' + n : 't_subs_order_2312 OK (' + n + ' checks)');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
