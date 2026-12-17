'use strict';
// AI subtitles from the SOUND of the video (owner, 2026-11-24): speech -> the viewer's language, for any video the
// player plays - live TV included - with no server on a PC. The audio goes from this device to Google Gemini on the
// viewer's own key (synced gemini_key), which hears and translates in one call; the lines are added to a text track
// of the <video>, drawn like any subtitle (compat.js draws "showing" tracks too).
//
// Where the sound comes from, per playback path (see docs in ios-app/WEB_CHANGES_NEEDED.md / the research notes):
//   hls.js (live TV, HLS films; MSE)  the audio of the fragments hls.js already downloaded (FRAG_LOADED): MPEG-TS ->
//                                     the AAC (ADTS) / MP3 elementary stream; packed audio (.aac); fMP4 audio
//                                     renditions (init + fragment). No second download; fragments load ahead of
//                                     the picture, so the lines are ready before they are needed.
//   same-origin / open (CORS) files   a silent "shadow" <video> of the same file runs ~30 s ahead of the picture and
//   (Telegram /tgstream/, blob:, ...) its sound is read through Web Audio.
//   not possible                      a cross-origin file whose server refuses CORS, native HLS without MSE, the
//                                     built-in MKV/HEVC engine (compat.js) - said plainly to the viewer.
// 6.7: hearing is Gemini only (the Claude API takes text and images). A Claude key alone -> code 'noaudio' with a plain
// message (the player then offers the real-time text path of subs.js); both keys and ai_provider = claude -> Gemini
// hears (src), Claude translates the text (viaClaude), Gemini's own translation kept when Claude fails.
// API: TNAISubs.start({video, hls, url, live, lang, title}, onState) -> Promise<{stop(), track}>; prime() from a tap.
(function (G) {
  if (G.TNAISubs) return;
  const TN = G.TN;
  const TX = {
    he: {wait: 'תרגום AI מהקול: מאזין…', working: 'תרגום AI מהקול פעיל', label: 'תרגום AI (מהקול)', nokey: 'כדי לתרגם מהקול צריך מפתח Gemini: חשבונות ושירותים ← Gemini.',
         cannot: 'אי אפשר לקרוא את הקול של הסרטון הזה (השרת שלו חוסם, או שהוא מתנגן בנגן המובנה). תרגום מכתוביות קיימות עדיין אפשרי.',
         quota: 'מכסת Gemini החינמית התמלאה לרגע - ממשיך בעוד דקה.', prep: 'מכין תרגום מדויק… הסרטון ימשיך בעוד רגע', fail: 'תרגום AI מהקול נכשל: ', codec: 'הקול בערוץ הזה בפורמט ש-Gemini לא מקבל (AC3).',
         noaudio: 'תרגום מהקול צריך מפתח Gemini (רק Gemini שומע). Claude מתרגם כתוביות טקסט - בחרו כתוביות באנגלית ו"תרגום AI".'},
    en: {wait: 'AI from the sound: listening…', working: 'AI translation from the sound is on', label: 'AI (from the sound)', nokey: 'Translating from the sound needs a Gemini key: Accounts & services > Gemini.',
         cannot: 'The sound of this video cannot be read (its server refuses, or it plays in the built-in engine). Translating an existing subtitle still works.',
         quota: 'The free Gemini quota is full for the moment - going on in a minute.', prep: 'Preparing an exact translation… the video goes on in a moment', fail: 'AI from the sound failed: ', codec: 'This channel’s sound is in a format Gemini does not take (AC3).',
         noaudio: 'Translating from the sound needs a Gemini key (only Gemini hears). Claude translates text subtitles - pick an English subtitle and "AI translation".'},
    ru: {wait: 'ИИ по звуку: слушаю…', working: 'Перевод ИИ по звуку включён', label: 'ИИ (по звуку)', nokey: 'Для перевода по звуку нужен ключ Gemini: Аккаунты и сервисы > Gemini.',
         cannot: 'Звук этого видео недоступен (сервер запрещает или видео идёт во встроенном плеере). Перевод готовых субтитров работает.',
         quota: 'Бесплатная квота Gemini исчерпана - продолжу через минуту.', prep: 'Готовлю точный перевод… видео продолжится через мгновение', fail: 'Перевод ИИ по звуку не удался: ', codec: 'Звук канала в формате, который Gemini не принимает (AC3).',
         noaudio: 'Для перевода по звуку нужен ключ Gemini (слышит только Gemini). Claude переводит текстовые субтитры - выберите английские субтитры и «Перевод ИИ».'}
  };
  // 6.7.5: an embedded player (YouTube / Dailymotion): its sound never reaches the page
  TX.he.embed = 'אי אפשר לקרוא את הקול של סרטון שמתנגן בנגן מוטמע (YouTube / Dailymotion). תרגום AI עובד שם רק מכתוביות שיש לסרטון.';
  TX.en.embed = 'The sound of a video in an embedded player (YouTube / Dailymotion) cannot be read. AI translation works there only from captions the video has.';
  TX.ru.embed = 'Звук видео во встроенном плеере (YouTube / Dailymotion) прочитать нельзя. Перевод ИИ там работает только по субтитрам самого видео.';
  const tx = (k) => (TX[(TN && TN.lang && TN.lang()) || 'he'] || TX.en)[k];
  const LANG_NAME = {he: 'Hebrew', en: 'English', ru: 'Russian', ar: 'Arabic', fr: 'French', es: 'Spanish', de: 'German'};
  const synced = () => { try { return (TN.settings.synced && TN.settings.synced()) || {}; } catch (e) { return {}; } };
  // 11.6.0: the key as ai.js finds it - this browser's own setting and the key list (TNAiKeys) first, then the synced
  // one; before, only the synced key counted, so a key entered on this device alone said "needs a Gemini key"
  const geminiKey = () => {
    const A = G.TNAI;
    try { const k = A && A.keyFor && A.keyFor('gemini'); if (k && k.key) return String(k.key).trim(); } catch (e) { /* below */ }
    let own = '';
    try { own = TN.settings.get ? TN.settings.get('gemini_key', '') : ''; } catch (e) { own = ''; }
    return String(own || synced().gemini_key || G.__tnAiTestKey || '').trim();   // __tnAiTestKey: the CI test only
  };
  // quality first: Flash (best speech + translation of the fast models, ~9 cents per hour of audio), Flash-Lite as fallback
  const models = () => [...new Set([synced().gemini_model, 'gemini-flash-latest', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest'].filter(Boolean))];

  // ------------------------------------------------------------ audio context (created inside a tap: iOS needs it)
  let actx = null;
  function prime() {
    try {
      if (!actx) actx = G.__tnAiCtx || new (G.AudioContext || G.webkitAudioContext)();   // made by the player in the tap
      if (actx.state === 'suspended') actx.resume();
    } catch (e) { actx = null; }
    return actx;
  }

  // V7.0: the demux / timing helpers moved to audiofetch.js (TNAudioFetch); aisubs.js is the thin legacy wrapper
  const AFx = () => {
    if (!G.TNAudioFetch && typeof require === 'function') { try { require('./audiofetch.js'); } catch (e) { /* the page loads it */ } }
    return G.TNAudioFetch;
  };
  const tsAudio = (b) => AFx().tsAudio(b), packedAudio = (b) => AFx().packedAudio(b), wav = (x) => AFx().wav(x);
  const speechSegs = (x, sr) => AFx().speechSegs(x, sr), silenceCut = (a, b, c) => AFx().silenceCut(a, b, c);
  const adtsFrames = (d) => AFx().adtsFrames(d), align = (c, s, l) => AFx().align(c, s, l);
  const concat = (l) => AFx().concat(l), b64 = (u) => AFx().b64(u);
  const decodeMono = (bytes) => AFx().decodeMono(bytes, actx || G.__tnAiCtx);

  // ------------------------------------------------------------ Gemini: sound -> timed lines in the viewer's language
  async function gemini(bytes, mime, ctx, signal) {
    const key = geminiKey();
    if (!key) throw Object.assign(new Error('nokey'), {code: 'nokey'});
    const lang = LANG_NAME[ctx.lang] || 'Hebrew';
    const prompt = 'You are a professional film and TV subtitler. The audio clip is part of a video' +
      (ctx.title ? ' titled "' + String(ctx.title).slice(0, 80) + '"' : '') + '.\n' +
      'Step 1: transcribe exactly what is said, in the original language ("src").\n' +
      'Step 2: translate it into natural, fluent, idiomatic ' + lang + ' subtitles ("t"), faithful to the meaning and tone.\n' +
      'Rules: one cue per sentence or natural phrase; at most 2 lines and about 42 characters per line; "s" and "e" are the ' +
      'exact seconds (decimals) from the start of THIS clip when those words begin and end being spoken; never merge two ' +
      'speakers in one cue - when a cue has two speakers, start each line with "- "; keep names, places and numbers; ' +
      (lang === 'Hebrew' ? 'Hebrew: correct gender and number agreement, everyday spoken register, no niqqud, punctuation at the end of the line; ' : '') +
      'translate idioms by meaning; if the speech is already in ' + lang + ', "t" is the clean transcription; ' +
      'skip music, noise and unclear sounds; a word cut at the very start or end of the clip may be left out.' +
      (ctx.prev && ctx.prev.length ? '\nThe previous subtitles, for context and consistent names and terms (do not repeat them):\n' +
        ctx.prev.map((x) => '- ' + String(x).slice(0, 140)).join('\n') : '') +
      '\nReturn JSON {"cues":[{"s":number,"e":number,"src":"...","t":"..."}]}, {"cues":[]} when nobody speaks.';
    const schema = {type: 'object', properties: {cues: {type: 'array', items: {type: 'object', properties: {
      s: {type: 'number'}, e: {type: 'number'}, src: {type: 'string'}, t: {type: 'string'}}, required: ['s', 'e', 't'],
      propertyOrdering: ['s', 'e', 'src', 't']}}}, required: ['cues']};
    // 6.7.1: thinking by model family (TNAI.geminiThinking), dropped once on a 400 that names it
    const AIx = G.TNAI;
    let thinkOn = true;
    const mk = (withSchema, m) => {
      const gen = Object.assign({responseMimeType: 'application/json', temperature: 0.1, maxOutputTokens: 6144}, withSchema ? {responseSchema: schema} : {});
      const th = thinkOn && AIx && AIx.geminiThinking ? AIx.geminiThinking(m) : null;
      if (th) gen.thinkingConfig = th;
      return JSON.stringify({contents: [{role: 'user', parts: [{inline_data: {mime_type: mime, data: b64(bytes)}}, {text: prompt}]}], generationConfig: gen});
    };
    let body, schemaOn = true;
    let last = null;
    // a 429 from any request of this model (first try or a retry): park it (RetryInfo / PerDay) and return the error
    const quota429 = async (m, r) => {
      if (!(AIx && AIx.classify)) return Object.assign(new Error('quota'), {code: 'quota'});
      const c = AIx.classify('gemini', 429, await r.clone().json().catch(() => null), Number(r.headers.get('retry-after')));
      if (AIx.park) AIx.park(m, c.code, c.wait);
      return Object.assign(new Error('quota'), {code: 'quota', retryAfter: c.wait});
    };
    const all = models(), free = AIx && AIx.parked ? all.filter((m) => !AIx.parked(m)) : all;
    for (const m of free.length ? free : all.slice(0, 1)) {
      body = mk(schemaOn, m);
      let r;
      try {
        r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(m) + ':generateContent',
          {method: 'POST', headers: {'Content-Type': 'application/json', 'x-goog-api-key': key}, body, credentials: 'omit', signal});
      } catch (e) { if (signal && signal.aborted) throw e; last = e; continue; }
      if (r.status === 429) { last = await quota429(m, r); continue; }   // 6.7.1: park this model, ask the next one
      if (r.status === 400 && thinkOn) {
        const t = await r.clone().text().catch(() => '');
        if (/thinking/i.test(t)) { thinkOn = false; body = mk(schemaOn, m); r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(m) + ':generateContent',
          {method: 'POST', headers: {'Content-Type': 'application/json', 'x-goog-api-key': key}, body, credentials: 'omit', signal}).catch((e) => null); if (!r) continue; }
      }
      if (r.status === 400 && /API[ _]key not valid|API_KEY_INVALID/i.test(await r.clone().text().catch(() => ''))) throw Object.assign(new Error('Gemini: key refused'), {code: 'badkey'});
      if (r.status === 429) { last = await quota429(m, r); continue; }   // also after the thinking / schema retry
      if (r.status === 400 && schemaOn) { schemaOn = false; body = mk(false, m); r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(m) + ':generateContent',
          {method: 'POST', headers: {'Content-Type': 'application/json', 'x-goog-api-key': key}, body, credentials: 'omit', signal}).catch((e) => null); if (!r) continue; }
      if (r.status === 429) { last = await quota429(m, r); continue; }   // also after the thinking / schema retry
      if (r.status === 404 && AIx && AIx.park) AIx.park(m, 'model');
      if (r.status === 404 || r.status === 400) { last = new Error('Gemini ' + r.status + ' (' + m + ')'); continue; }
      if (!r.ok) { last = new Error('Gemini ' + r.status); continue; }
      const j = await r.json().catch(() => null);
      const text = j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts &&
        j.candidates[0].content.parts.filter((p) => p && !p.thought).map((p) => p.text || '').join('');
      const u = j && j.usageMetadata;
      if (u && G.TNAIUSAGE) G.TNAIUSAGE.add('gemini', m, {input: Math.max(0, (u.promptTokenCount || 0) - (u.cachedContentTokenCount || 0)), output: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0), cache_read: u.cachedContentTokenCount});
      let o = null;
      try { o = JSON.parse(String(text || '').replace(/^```(?:json)?|```$/g, '').trim()); } catch (e) { o = null; }
      const cues = o && Array.isArray(o.cues) ? o.cues : Array.isArray(o) ? o : null;
      if (!cues) { last = new Error('Gemini: no cues'); continue; }
      // seconds as a number, "m:ss(.mmm)" or "hh:mm:ss,mmm" / "hh:mm:ss.mmm" (6.7.1)
      const num = (x) => typeof x === 'number' ? x : /^\d+(:\d+){1,2}([.,]\d+)?$/.test(String(x).trim()) ? String(x).trim().replace(',', '.').split(':').reduce((a, b) => a * 60 + Number(b), 0) : Number(x);
      return cues.map((c) => ({s: num(c.s != null ? c.s : c.start), e: num(c.e != null ? c.e : c.end), t: String(c.t != null ? c.t : c.text || '').trim(), src: String(c.src || '').trim()}))
        .filter((c) => c.t && isFinite(c.s) && isFinite(c.e) && c.e > c.s);
    }
    throw last || new Error('Gemini');
  }

  // 6.7: both keys and the AI setting on Claude: Gemini hears (its transcription, src), Claude translates the text.
  // Any failure keeps Gemini's own translation.
  async function viaClaude(cues, lang, signal) {
    const A = G.TNAI;
    if (!A || A.pref() !== 'claude' || !A.order('text').includes('claude')) return cues;
    const idx = cues.map((c, i) => (c.src ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) return cues;
    try {
      const tr = await A.translateLines(idx.map((i) => cues[i].src), lang, {fast: true, signal, strict: true});
      idx.forEach((i, k) => { if (tr[k]) cues[i] = Object.assign({}, cues[i], {t: tr[k]}); });
    } catch (e) { if (signal && signal.aborted) throw e; }
    return cues;
  }

  // ------------------------------------------------------------ one run
  // 6.7.3: o.onAi({phase, text, done, lead, until, err}) - the same events in the words of subs.js S.aiState:
  // wait -> listening, prep -> prep, on -> on (lines so far, seconds ready ahead of the picture), quota -> waiting (60 s),
  // error / cannot / nokey / noaudio -> failed. The track stays hidden until the run really started (the subtitle that
  // was showing is not touched when it cannot), and one track per video is reused.
  const PHASE = {wait: 'listening', prep: 'prep', on: 'on', quota: 'waiting'};
  // V7.0: with the engine on the page (subengine.js) a run is the engine's: no shadow copy, no hold, no pause ever.
  // The legacy path below stays only for a page without the engine (and its old test).
  async function viaEngine(o, onState) {
    const E = G.TNSubEngine, v = o.video;
    if (!G.TNAudioFetch && TN && TN.loadScript) { try { await TN.loadScript('audiofetch.js'); } catch (e) { /* the engine says cannot */ } }
    const map = {preroll: 'prep', on: 'on', refining: 'on'};
    const off = E.on('state', (st) => {
      if (!o.onAi) { if (onState) { try { onState(st.phase, st.msg); } catch (e) { /* gone */ } } return; }
      try {
        if (st.phase === 'error') o.onAi({phase: 'failed', text: (st.err && st.err.text) || '', err: {code: st.err && st.err.code, text: (st.err && st.err.text) || '', hard: true}});
        else if (map[st.phase]) o.onAi({phase: map[st.phase], text: st.msg || '', err: null, lead: st.lead, done: st.pct});
      } catch (e) { /* gone */ }
    });
    const st = await E.start({video: v, src: o.url, hls: o.hls, kind: o.embed ? 'embed' : o.live ? 'live' : o.hls ? 'hls' : 'file',
      lang: {src: 'auto', dst: o.lang || (TN && TN.lang && TN.lang()) || 'he'}, titleId: o.key || o.url, title: o.title, show: !o.onAi, hold: {maxMs: 15000}});
    if (st.phase === 'error') { off(); const c = (st.err && st.err.code) || 'cannot'; throw Object.assign(new Error(c), {code: c}); }
    return {stop() { off(); E.stop(); }, track: st.track, how: 'engine', _queue: []};
  }
  async function start(o, onState) {
    o = o || {};
    if (G.TNSubEngine && o.engine !== false) return viaEngine(o, onState);
    let track = null;
    const say = (k, extra) => {
      try { onState && onState(k, extra); } catch (e) { /* the player is gone */ }
      if (!o.onAi) return;
      try {
        const ph = PHASE[k];
        if (!ph) { o.onAi({phase: 'failed', text: '', err: {code: k, text: String(extra || k), hard: true}}); return; }
        const p = {phase: ph, text: String(extra || ''), err: null};
        if (k === 'quota') { p.until = Date.now() + 60000; p.provider = 'gemini'; }
        if (k === 'on' && track) {
          const cs = track.cues, n = cs ? cs.length : 0;
          p.done = n; p.lead = n ? Math.max(0, cs[n - 1].endTime - (o.video.currentTime || 0)) : 0;
        }
        o.onAi(p);
      } catch (e) { /* the player is gone */ }
    };
    if (o.embed) { say('embed', tx('embed')); throw Object.assign(new Error('embed'), {code: 'embed'}); }
    if (!geminiKey()) {
      // 6.7: a Claude key alone cannot hear (the Claude API takes text and images): said plainly, the text path stays
      const A = G.TNAI;
      if (A && A.keys().claude) { say('noaudio', tx('noaudio')); throw Object.assign(new Error('noaudio'), {code: 'noaudio'}); }
      say('nokey', tx('nokey')); throw Object.assign(new Error('nokey'), {code: 'nokey'});
    }
    const v = o.video, lang = o.lang || (TN.lang && TN.lang()) || 'he';
    track = v.__tnAiTrack && v.__tnAiTrack.language === lang ? v.__tnAiTrack : v.addTextTrack('subtitles', tx('label'), lang);
    v.__tnAiTrack = track;
    // ours from the first moment, also when the run fails below: never a track "inside the file" (subs.js S.embedded)
    try { track.__tnAi = true; track.__tnOff = 0; if (G.TNSubs && G.TNSubs.own) G.TNSubs.own(track); } catch (e) { /* a frozen object */ }
    track.mode = 'hidden';                             // shown below, once a way to hear the video was found
    try { for (const c of Array.from(track.cues || [])) track.removeCue(c); } catch (e) { /* none */ }
    const ctl = new AbortController();
    let stopped = false, busy = 0, fails = 0, pausedUntil = 0, gate = null;
    const prev = [];
    const queue = [];
    const stops = [];
    const addCue = (s, e, t, keep) => {
      if (!(e > s)) return;
      // the viewer's offset (subs.js S.setOffset writes track.__tnOff) moves what is shown; the comparisons and the
      // cache stay in the video's own times (__tnBase of each cue)
      const off = Number(track.__tnOff) || 0;
      const base = (c) => c.__tnBase || (c.__tnBase = [c.startTime - off, c.endTime - off]);
      const list = Array.from(track.cues || []);
      for (const c of list) if (Math.abs(base(c)[0] - s) < 2 && c.text === t) return;   // overlap of two chunks
      for (const c of list) {                            // no overlap
        const b = base(c);
        if (b[0] < s && b[1] > s - 0.05) { b[1] = Math.max(b[0] + 0.6, s - 0.05); c.endTime = Math.max(c.startTime + 0.01, b[1] + off); }
      }
      // 7.0.2 harmony E: one cue writer (subs.js S.out = TN.subsOut) when the page has it
      let O = null;
      try { const f = (G.TN && typeof G.TN.subsOut === 'function') ? G.TN.subsOut : (G.TNSubs && typeof G.TNSubs.out === 'function') ? G.TNSubs.out : null; O = f ? f(track) : null; } catch (e3) { O = null; }
      if (O) { if (O.put(s, e, t) && !keep) cache.cue(s, e, t); return; }
      try {
        const C = G.VTTCue || G.TextTrackCue;
        const qs = Math.max(0, s + off), q = new C(qs, Math.max(qs + 0.01, e + off), t);
        q.__tnBase = [s, e];
        track.addCue(q);
        if (!keep) cache.cue(s, e, t);
      } catch (e2) { /* a cue the browser refuses */ }
    };
    // finished lines are kept on this device (per video and language): watching again costs nothing and starts at once
    const cache = (() => {
      const id = 'tn_aisubs:' + lang + ':' + String(o.key || o.url || '').slice(0, 300);
      let data = {cues: [], ranges: []}, t = 0;
      const save = () => { clearTimeout(t); t = setTimeout(() => { try { localStorage.setItem(id, JSON.stringify({cues: data.cues.slice(-4000), ranges: data.ranges.slice(-2000)})); } catch (e) { /* full */ } }, 1500); };
      try { const got = JSON.parse(localStorage.getItem(id) || 'null'); if (got && Array.isArray(got.cues)) data = got; } catch (e) { /* none */ }
      return {
        load() { for (const c of data.cues) addCue(c[0], c[1], c[2], true); },
        cue(s, e, t2) { data.cues.push([s, e, t2]); save(); },
        add(a, b) { data.ranges.push([a, b]); save(); },
        covered(a, b) { let n = 0; for (const [x, y] of data.ranges) n += Math.max(0, Math.min(b, y) - Math.max(a, x)); return n >= (b - a) * 0.8; }
      };
    })();
    if (!o.live) cache.load();
    async function pump() {
      while (!stopped && busy < 2 && queue.length) {
        if (Date.now() < pausedUntil) { setTimeout(pump, pausedUntil - Date.now() + 50); return; }
        const ch = queue.shift();
        busy++;
        Promise.all([gemini(ch.bytes, ch.mime, {lang, title: o.title, prev: prev.slice(-3)}, ctl.signal).then((cs) => viaClaude(cs, lang, ctl.signal)),
          ch.segs ? Promise.resolve(ch.segs) : decodeMono(ch.bytes).then((d) => d ? speechSegs(d.x, d.sr) : [])]).then(([cues, segs]) => {
          fails = 0;
          for (const c of align(cues, segs || [], ch.dur)) addCue(ch.start + c.s, ch.start + c.e, c.t);
          for (const c of cues) { prev.push(c.t); if (prev.length > 6) prev.shift(); }
          cache.add(ch.start, ch.start + ch.dur);
          if (gate) gate();
          say('on', tx('working'));
        }, (e) => {
          if (stopped) return;
          if (e && e.code === 'quota') { pausedUntil = Date.now() + 60000; queue.unshift(ch); say('quota', tx('quota')); return; }
          if (e && e.code === 'nokey') { say('nokey', tx('nokey')); stop(); return; }
          if (++fails >= 3) say('error', tx('fail') + String((e && e.message) || e).replace(/key=[^&\s]+/g, '').slice(0, 80));
        }).finally(() => { busy--; pump(); });
      }
    }
    const push = (ch) => {
      if (stopped || !ch.bytes || ch.bytes.length <= 512) return;
      if (!o.live && cache.covered(ch.start, ch.start + ch.dur)) { if (gate) gate(); return; }
      queue.push(ch); if (queue.length > 12) queue.splice(0, queue.length - 12); pump();
    };
    function stop() {
      if (stopped) return;
      // a picture held for the first lines ('prep') plays on: nothing after a stop would release it
      if (gate) { try { gate(); } catch (e) { /* gone */ } }
      stopped = true; ctl.abort();
      for (const f of stops) { try { f(); } catch (e) { /* gone */ } }
    }
    // 11.7.0: where a shadow <video> must not be used: the TV layout (one or two hardware decoders on a TV box), and the
    // app's own player (html.nplay; its file is never in a <video> of the page). The built-in engine (o.compat) keeps its
    // own answer on a TV.
    const fetchFirst = (x) => {
      let c = null;
      try { c = G.document && G.document.documentElement ? G.document.documentElement.classList : null; } catch (e) { c = null; }
      if (!c || typeof c.contains !== 'function') return false;
      return c.contains('nplay') || (!x.compat && c.contains('tv'));
    };
    // 11.7.0: the sound read ahead of the picture by Range requests (TNAudioFetch reader), ~20 s at a time, up to ~50 s
    // ahead; a jump starts again at the new place. false: no reader for this file (the caller then says 'cannot').
    async function fetchWay(url) {
      if (!G.TNAudioFetch && TN && TN.loadScript) { try { await TN.loadScript('audiofetch.js'); } catch (e) { /* none */ } }
      const A = G.TNAudioFetch;
      if (!A || typeof A.open !== 'function' || stopped) return false;
      let rd = null;
      try { rd = await A.open({src: String(url), kind: 'file', video: v, title: o.title}); } catch (e) { rd = null; }
      if (stopped || !rd || rd.how === 'none' || typeof rd.read !== 'function') {
        try { if (rd && rd.close) rd.close(); } catch (e) { /* gone */ }
        return false;
      }
      const CH = 20, AHEAD = 50;
      let next = -1, reading = false, waitTill = 0;
      const tick = async () => {
        if (stopped || reading || Date.now() < waitTill) return;
        const now = v.currentTime || 0;
        if (next < 0 || next < now - 2 || next > now + AHEAD + CH + 5) next = Math.max(0, now);   // the start, or a jump
        if (next > now + AHEAD || (rd.duration > 0 && next >= rd.duration)) return;
        reading = true;
        const from = next;
        try {
          const a = await rd.read(from, from + CH, ctl.signal);
          if (stopped) return;
          if (next === from) next = from + CH;
          if (a && a.mime && a.bytes && a.bytes.length) push({start: a.start != null ? a.start : from, dur: a.dur || CH, mime: a.mime, bytes: a.bytes});
        } catch (e) { waitTill = Date.now() + 5000; }    // a failed read is tried again a little later, not every second
        finally { reading = false; }
      };
      const timer = setInterval(tick, 1500);
      tick();
      stops.push(() => { clearInterval(timer); try { if (rd.close) rd.close(); } catch (e) { /* gone */ } });
      return true;
    }

    let how = '';
    // ---- 1. hls.js: the fragments it already fetched
    if (o.hls && G.Hls) {
      how = 'hls';
      const E = G.Hls.Events;
      let acc = [], accStart = -1, accDur = 0, accMime = '', inits = {};
      let cutting = Promise.resolve();
      const flush = (force) => {
        if (!acc.length) return;
        const bytes = concat(acc), start = accStart, dur = accDur, mime = accMime;
        acc = []; accStart = -1; accDur = 0;
        if (mime !== 'audio/aac' || force) { push({start, dur, mime, bytes}); return; }
        // a sentence is never cut in the middle: the chunk ends in the longest pause near its end, the rest opens the next
        cutting = cutting.then(async () => {
          const d = await decodeMono(bytes);
          const segs = d ? speechSegs(d.x, d.sr) : null;
          const af = adtsFrames(bytes);
          const total = af.frames.length * af.dur;
          const cut = segs ? silenceCut(segs, total - 2, total) : -1;
          if (cut <= 0 || !af.frames.length) { push({start, dur: total || dur, mime, bytes, segs}); return; }
          const k = Math.max(1, Math.min(af.frames.length - 1, Math.round(cut / af.dur)));
          const head = bytes.subarray(0, af.frames[k].off), tail = bytes.subarray(af.frames[k].off);
          push({start, dur: k * af.dur, mime, bytes: head, segs: segs.filter((g) => g.s < k * af.dur).map((g) => ({s: g.s, e: Math.min(g.e, k * af.dur)}))});
          if (accStart < 0) { accStart = start + k * af.dur; accMime = mime; acc.unshift(tail); accDur += total - k * af.dur; }
          else { acc.unshift(tail); accStart = start + k * af.dur; accDur += total - k * af.dur; }
        });
      };
      const onFrag = (ev, data) => {
        if (stopped) return;
        const f = data && data.frag;
        if (!f || !data.payload || (f.type !== 'main' && f.type !== 'audio')) return;
        if (o.hls.audioTracks && o.hls.audioTracks.length > 1 && f.type === 'main' && o.hls.audioTrack >= 0 && hasAltAudio()) return;
        if (f.sn === 'initSegment') { inits[f.type] = new Uint8Array(data.payload); return; }
        const buf = data.payload;
        const u = new Uint8Array(buf, 0, Math.min(8, buf.byteLength));
        let got = null;
        if (u[0] === 0x47) got = tsAudio(buf);
        else got = packedAudio(buf);
        if (!got && f.type === 'audio' && inits.audio) got = {mime: 'audio/mp4', bytes: concat([inits.audio, new Uint8Array(buf)])};
        if (!got) return;
        if (!got.mime) { if (got.why === 'codec') say('error', tx('codec')); return; }
        if (accMime && accMime !== got.mime) flush();
        if (acc.length && Math.abs(accStart + accDur - f.start) > 1.5) flush(true);   // a jump (seek): a new chunk
        if (accStart < 0) accStart = f.start;
        accMime = got.mime; acc.push(got.bytes); accDur += f.duration || 0;
        if (accDur >= (o.live ? 12 : 22)) flush();
      };
      const hasAltAudio = () => { try { return !!(o.hls.levels && o.hls.audioTracks.some((t) => t.url)); } catch (e) { return false; } };
      o.hls.on(E.FRAG_LOADED, onFrag);
      stops.push(() => o.hls.off(E.FRAG_LOADED, onFrag));
      // live: keep the picture ~20 s behind the newest fragment, so each line is ready before its moment
      if (o.live) {
        const keepBehind = () => {
          try {
            const sk = v.seekable;
            if (!sk || !sk.length) return;
            const edge = sk.end(sk.length - 1), from = sk.start(0), want = edge - 22;
            if (v.currentTime > edge - 14 && want > from + 1) v.currentTime = want;
          } catch (e) { /* not seekable */ }
        };
        setTimeout(keepBehind, 1500);
      }
      // what hls.js loaded BEFORE the button was pressed (the buffer ahead of the picture, 30-60 s) does not load again:
      // those fragments are fetched once more here, in order, so the first lines come at once
      (async () => {
        try {
          const lv = o.hls.levels && o.hls.levels[o.hls.currentLevel >= 0 ? o.hls.currentLevel : 0];
          const frags = (lv && lv.details && lv.details.fragments) || [];
          const now = v.currentTime || 0;
          let end = now;
          try { for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= now + 1) end = Math.max(end, v.buffered.end(i)); } catch (e) { /* none */ }
          for (const f of frags) {
            if (stopped) return;
            if (f.start + f.duration <= now || f.start >= end) continue;
            const r = await fetch(f.url, {credentials: 'omit', signal: ctl.signal});
            if (!r.ok) continue;
            onFrag(null, {frag: f, payload: await r.arrayBuffer()});
          }
          flush();
        } catch (e) { /* the next fragments still come */ }
      })();
    } else if (o.url && !o.live && fetchFirst(o) && (await fetchWay(o.url))) {
      // 11.7.0: a TV box (html.tv) or the app's own player (html.nplay): no shadow <video> - a second copy of the file
      // opened a second hardware decoder (TV boxes have one or two; the picture froze or the shadow failed) and the app
      // player has no <video> of its own. The sound is read ahead by Range requests instead (audiofetch.js).
      how = 'fetch';
    } else if (o.compat) {
      how = '';
    } else if (o.url && !fetchFirst(o)) {               // 11.7.0: never on a TV (see fetchFirst): 'cannot' instead
      // ---- 2. a silent shadow copy of the same file, ahead of the picture
      const url = String(o.url);
      const same = url.startsWith('blob:') || new URL(url, location.href).origin === location.origin;
      let open = same;
      if (!same) {
        try { const r = await fetch(url, {headers: {Range: 'bytes=0-1'}, credentials: 'omit', signal: ctl.signal}); open = r.ok || r.status === 206; try { r.body && r.body.cancel(); } catch (e) { /* done */ } }
        catch (e) { open = false; }
      }
      const ac = prime();
      if (open && ac) {
        how = 'shadow';
        const sh = document.createElement('video');
        if (!same) sh.crossOrigin = 'anonymous';
        sh.playsInline = true; sh.setAttribute('playsinline', ''); sh.preload = 'auto';
        sh.src = url;
        sh.style.cssText = 'position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;left:-9px;top:-9px';
        document.body.appendChild(sh);
        const node = ac.createMediaElementSource(sh);          // its sound goes only into this graph: nothing is heard
        const proc = ac.createScriptProcessor(4096, 2, 1);
        const mute = ac.createGain(); mute.gain.value = 0;
        node.connect(proc); proc.connect(mute); mute.connect(ac.destination);
        const ratio = ac.sampleRate / 16000;
        let pcm = [], pcmLen = 0, chunkStart = -1;
        const LEAD_MIN = 25, LEAD_MAX = 45, CHUNK = 14;
        const flush = (force) => {
          if (!pcmLen) return;
          const all = new Float32Array(pcmLen); let i = 0; for (const x of pcm) { all.set(x, i); i += x.length; }
          const start = chunkStart, total = pcmLen / 16000;
          pcm = []; pcmLen = 0; chunkStart = -1;
          const segs = speechSegs(all, 16000);
          const cut = force ? -1 : silenceCut(segs, total - 2, total);
          if (cut <= 0) { push({start, dur: total, mime: 'audio/wav', bytes: wav(all), segs}); return; }
          const k = Math.round(cut * 16000);
          push({start, dur: cut, mime: 'audio/wav', bytes: wav(all.subarray(0, k)), segs: segs.filter((g) => g.s < cut).map((g) => ({s: g.s, e: Math.min(g.e, cut)}))});
          pcm = [all.slice(k)]; pcmLen = all.length - k; chunkStart = start + cut;
        };
        proc.onaudioprocess = (e) => {
          if (stopped || sh.paused || sh.seeking) return;
          const a = e.inputBuffer.getChannelData(0), b = e.inputBuffer.numberOfChannels > 1 ? e.inputBuffer.getChannelData(1) : a;
          const n = Math.floor(a.length / ratio), out = new Float32Array(n);
          for (let k = 0; k < n; k++) { const j = Math.floor(k * ratio); out[k] = (a[j] + b[j]) / 2; }
          if (chunkStart < 0) chunkStart = Math.max(0, sh.currentTime - a.length / ac.sampleRate);
          pcm.push(out); pcmLen += n;
          if (pcmLen / 16000 >= CHUNK + 2) flush();
        };
        // the picture waits (once at the start and after a jump) until the first exact lines are ready: ~15 s
        const hold = () => {
          if (v.paused && !gate) return;
          const wasPlaying = !v.paused;
          try { v.pause(); } catch (e) { /* none */ }
          say('prep', tx('prep'));
          let done = false;
          const go = () => { if (done) return; done = true; gate = null; if (wasPlaying && !stopped) v.play().catch(() => {}); };
          gate = go;
          setTimeout(go, 25000);
        };
        const place = () => { flush(true); pcm = []; pcmLen = 0; chunkStart = -1; try { sh.currentTime = Math.max(0, v.currentTime || 0); } catch (e) { /* not yet */ } hold(); };
        const steer = () => {
          if (stopped) return;
          const lead = sh.currentTime - (v.currentTime || 0);
          if (lead < -2 || lead > 120) { place(); return; }
          if (lead > LEAD_MAX && !sh.paused) { flush(true); sh.pause(); }
          else if (lead < LEAD_MIN && sh.paused && (!v.paused || gate)) sh.play().catch(() => {});
        };
        const onSeek = () => { if (gate) return; queue.length = 0; const ahead = sh.currentTime - (v.currentTime || 0); if (ahead < -1 || ahead > LEAD_MAX + 5) place(); };
        v.addEventListener('seeking', onSeek);
        const timer = setInterval(steer, 1000);
        sh.addEventListener('loadedmetadata', () => { place(); sh.play().catch(() => {}); }, {once: true});
        stops.push(() => { clearInterval(timer); v.removeEventListener('seeking', onSeek); try { proc.disconnect(); node.disconnect(); } catch (e) { /* gone */ } sh.pause(); sh.removeAttribute('src'); sh.load(); sh.remove(); });
      }
    }
    if (!how) {
      try { track.mode = 'disabled'; } catch (e) { /* gone */ }
      say('cannot', tx('cannot'));
      throw Object.assign(new Error('cannot'), {code: 'cannot'});
    }
    // 6.7.3: with o.onAi the caller owns the screen (subs.js S.adopt shows the track when the run is still wanted):
    // a run cancelled while it started must not hide the subtitle the viewer picked meanwhile
    if (!o.onAi) {
      for (const t of Array.from(v.textTracks)) if (t !== track && t.mode === 'showing') t.mode = 'disabled';
      track.mode = 'showing';
    }
    say('wait', tx('wait'));
    return {stop, track, how, _queue: queue};
  }

  G.TNAISubs = {start, prime, tsAudio, packedAudio, wav, speechSegs, silenceCut, adtsFrames, align, _gemini: gemini, _viaClaude: viaClaude, TX};
})(self);
