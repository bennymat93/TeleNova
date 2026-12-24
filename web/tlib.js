'use strict';
// 11.15 draft (owner 24/12, research: /mnt/project-files/research/tlib-2412.md): the SHARED translation library layer.
// OFF unless switched on (tlib_on = '1') or, since 11.15, the helper Worker's library is set up (its code typed in the
// app). It does not replace tmem.js (the on-device translation memory,
// 11.6.0, on by default) - it feeds it and adds what the measurements said tmem cannot do alone:
//   1. PACKS   a portable, mergeable form of translated lines (from tmem, from a human Hebrew + English subtitle pair,
//              from the PC server, from the Worker library) with quality rules measured on 263k real subtitle lines:
//              a line is reused DIRECTLY only when it was seen in >= 2 titles, its variants agree (>= 60 %), and it does
//              not depend on who speaks to whom - or its gender tags match. Everything else is a hint at most.
//   2. SERIES SHEET  names (English -> Hebrew spelling), characters' genders and terms per SERIES (tv:<id>), not per
//              episode: 45 % of the names in a later episode were already in an earlier one of the same series, while
//              aictx keeps its glossary per episode key.
//   3. PIVOT GENDER  a second subtitle in a language that marks gender like Hebrew (Arabic, Russian; French, Spanish,
//              Italian, Portuguese weakly) aligned by time to the English source gives the speaker / listener gender
//              and the listener's number that English leaves open (59 % of English lines depend on them). Only TAGS
//              come from the pivot - the words are always translated from the English (no error compounding).
//   4. SYNC    pull / push to the Worker's /tlib routes (worker/tlib.js via worker/ai.js; docs/WORKER_AI_SETUP.md) - only
//              with the owner's library code (the Worker's, or tlib_url + tlib_token); nothing leaves the device otherwise.
// The order of subtitles is not touched: built-in Hebrew -> Hebrew from sources -> only then any AI (player.js subsGate).
// Never holds API keys; packs carry texts, language pairs, gender tags and HASHED title ids only.
//
// PUBLIC API (self.TNTLib; require()-able in node; create(opts) makes a separate instance - tests)
//   enabled() / setEnabled(on)                      setting tlib_on ('1' on, '0' off; 11.15: unset = on when the helper Worker's
//                                                    library is set up - its code typed and /status says lib)
//   pullSheet(titleId) -> Promise<sheet | null>     11.15: the Worker's series sheet (all devices) for applySheet
//   core: {key, flagsOf, hash, seriesOf, quality, mergeVariants, detect, pivotTags, estShift, cueAlign, heOk}
//   ready() -> Promise                              the store is loaded (IndexedDB "tn_tlib"; memory where missing)
//   lookup(lines, {pair, tags: [{sg, ag}]}) -> [{i, text, direct, why}]   direct = safe to show; else a hint
//   importPack(pack, {toTmem}) -> Promise<{entries, variants, sheets, toTmem}>
//   exportPack({fromTmem, minObs}) -> Promise<pack>
//   addPairs([{s, t, sg, ag, ti, src}], {pair}) -> count  (kinds: hu human, pc the PC server, ai, us the viewer, rv reviewed)
//   sheet(series) / learnSheet(context, titleId) / applySheet(context, titleId) / mergeSheet(series, sheet)
//   setPivot(titleId, cues, lang, enCues?) / pivotFrom(list, titleId, enCues) -> Promise<bool> / annotate(lines, titleId, enRef?) -> n
//   sync({base, token, pair}) -> Promise<{ok, pulled, pushed, reason}>
//   stats() / clear()
(function (G) {
  if (G.TNTLib) { if (typeof module !== 'undefined' && module.exports) module.exports = G.TNTLib; return; }

  // ------------------------------------------------------------ pure helpers
  const TAGS = /<\/?[a-z][^>]*>|\{\\[^}]*\}/gi;
  const SOUND = /\[[^\]]*\]|\([^)]*\)|\u266a[^\u266a]*\u266a?/g;
  const plain = (s) => String(s == null ? '' : s).replace(TAGS, ' ');
  // the normalised key: the same text with other case / spaces / tags / quotes / sound notes / a final dot -> the same key;
  // "?" and "!" stay (a question is translated otherwise); digits -> {d}. The SHARED key: the Worker, the PC server and the
  // importer (src/tools/tlib/harvest_pairs.py key()) compute exactly this - tmem.js keeps its own key and learns from the
  // raw source line, so the two never have to agree.
  function key(raw) {
    let x = plain(raw).replace(SOUND, ' ').replace(/[\u2018\u2019\u02bc`\u00b4]/g, "'").replace(/[\u201c\u201d\u00ab\u00bb\u201e]/g, '"')
      .replace(/\u2026/g, '...').replace(/[\u0591-\u05C7]/g, '');
    if (x.normalize) x = x.normalize('NFKC');
    x = x.replace(/\s+/g, ' ').trim();
    const em = /([?!.\u2026]+)["')\]\s]*$/.exec(x), end = !em ? '' : em[1].indexOf('?') >= 0 ? ' ?' : em[1].indexOf('!') >= 0 ? ' !' : '';
    const toks = x.toLowerCase().replace(/^\s*-+\s*/, '').replace(/\s-\s/g, ' ').match(/[a-z0-9\u00c0-\u024f\u0400-\u04ff\u0590-\u05ff\u0600-\u06ff]+(?:'[a-z]+)?/g) || [];
    return toks.map((w) => (/^\d+$/.test(w) ? '{d}' : w)).join(' ') + (toks.length ? end : '');
  }
  // FNV-1a, base 36 (the same function as tmem.js: a hashed title id is comparable between the two stores)
  const hash = (s) => { let h = 0x811c9dc5; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); };
  // tv:<id>:S:E -> tv:<id> ; movie:<id> -> movie:<id> (a film is its own "series")
  const seriesOf = (ti) => { const m = /^(tv|movie):([^:]+)/.exec(String(ti || '')); return m ? m[1] + ':' + m[2] : ''; };
  // the dependence of the Hebrew on the scene (tmem.js flagsOf when present): 1 speaker, 2 listener, i imperative, p group
  const W1 = new Set(["i", "i'm", "i've", "i'll", "i'd", 'me', 'my', 'mine', 'myself']);
  const W2 = new Set(['you', "you're", "you've", "you'll", "you'd", 'your', 'yours', 'yourself', 'yourselves', "y'all"]);
  const IMP = new Set('go come get look listen wait stop let tell give take put leave run help hold keep stay sit stand move shut open close bring call try be do make say see watch turn calm hurry follow trust forget remember relax eat drink sleep shoot push pull grab find answer ask talk speak hang send pay wake hand drive walk jump get don\'t never'.split(' '));
  const LEAD = new Set(['oh', 'ah', 'hey', 'okay', 'ok', 'well', 'so', 'now', 'please', 'just', 'yes', 'yeah', 'no', 'and', 'but', 'then', 'look', 'listen', 'man', 'guys', '{n}']);
  const NEUTRAL = new Set(['thank you', 'thank you very much', 'thank you so much', 'thanks', 'see you', 'see you later', 'excuse me', 'nice to meet you',
    'bless you', 'oh my god', 'my god', 'thank god', 'my pleasure', 'after you']);
  function flagsOf(k) {
    const T = G.TNTMem && G.TNTMem.core && G.TNTMem.core.flagsOf;
    const toks = String(k || '').split(' ').filter((t) => t && t !== '?' && t !== '!' && t !== '-');
    if (T) { try { return T(toks, 'en'); } catch (e) { /* own below */ } }
    if (NEUTRAL.has(toks.join(' '))) return '';
    let f = '';
    for (const t of toks) { if (W1.has(t) && f.indexOf('1') < 0) f += '1'; if (W2.has(t) && f.indexOf('2') < 0) f += '2'; }
    const first = toks.find((t) => !LEAD.has(t));
    if (first && IMP.has(first)) f += 'i';
    return f;
  }
  // a Hebrew translation that can be stored: Hebrew letters, not an echo of the source, a sane length
  function heOk(s, t) {
    const tt = plain(t).trim(), ss = plain(s).trim();
    if (!tt || tt.length > 400) return false;
    const he = (tt.match(/[\u05d0-\u05ea]/g) || []).length, lat = (tt.match(/[A-Za-z]/g) || []).length;
    if (he < 1 || lat > he) return false;
    const words = ss.split(/\s+/).length;
    if (words >= 3) { const r = tt.length / Math.max(1, ss.length); if (r < 0.2 || r > 2.5) return false; }
    return true;
  }
  const SRC_W = {us: 1, rv: 0.95, hu: 0.9, pc: 0.75, ai: 0.7, mt: 0.3};
  const tn = (s) => plain(s).replace(/[\u0591-\u05C7]/g, '').replace(/[^\u05d0-\u05ea0-9a-z{}]+/gi, ' ').trim();
  // merge variant lists (same text + same tags = one variant: counts add, titles join, the best source wins)
  function mergeVariants(a, b) {
    const out = (a || []).map((v) => Object.assign({}, v, {ts: (v.ts || []).slice()}));
    for (const v of b || []) {
      if (!v || !v.t) continue;
      const w = out.find((x) => tn(x.t) === tn(v.t) && (x.sg || '') === (v.sg || '') && (x.ag || '') === (v.ag || ''));
      if (!w) { out.push(Object.assign({}, v, {ts: (v.ts || []).slice(0, 8), n: v.n || 1})); continue; }
      w.n = (w.n || 1) + (v.n || 1);
      for (const t of v.ts || []) if (w.ts.indexOf(t) < 0) w.ts.push(t);
      if (w.ts.length > 8) w.ts = w.ts.slice(-8);
      if ((SRC_W[v.src] || 0) > (SRC_W[w.src] || 0)) w.src = v.src;
      w.lv = Math.max(w.lv || 0, v.lv || 0); w.ok = (w.ok || 0) + (v.ok || 0); w.bad = (w.bad || 0) + (v.bad || 0);
    }
    out.sort((x, y) => score(y) - score(x));
    return out.slice(0, 6);
  }
  const titlesOf = (v) => Math.max((v.ts || []).length, v.tn || 0);
  const score = (v) => (SRC_W[v.src] || 0.5) * Math.min(6, titlesOf(v) + (v.ok || 0)) * Math.pow(0.5, v.bad || 0) + 0.01 * (v.n || 1);
  // the quality rule (measured, research 24/12): -> {direct: variant | null, hint: text | '', why}
  //   direct: >= 2 distinct titles, >= 60 % of the sightings, no 'bad' above 'ok', and either the line does not depend on
  //   the speaker / listener, or the variant's tags equal the asked ones. A key whose variants split by gender / number is
  //   never direct without tags. A single sighting is a hint only (a blind reuse was wrong 30 % of the time on the sample).
  function quality(entry, q) {
    q = q || {};
    const vs = (entry && entry.v) || [];
    if (!vs.length) return {direct: null, hint: '', why: 'empty'};
    const f = entry.f != null ? entry.f : flagsOf(entry.k);
    const dep1 = f.indexOf('1') >= 0, dep2 = f.indexOf('2') >= 0 || f.indexOf('i') >= 0;
    const fit = (v) => (!dep1 || (q.sg && v.sg === q.sg)) && (!dep2 || (q.ag && v.ag === q.ag));
    const pool = vs.filter(fit);
    const best = vs.slice().sort((x, y) => score(y) - score(x))[0];
    if (!pool.length) return {direct: null, hint: best.t, why: 'tags'};
    const tot = pool.reduce((a, v) => a + (v.n || 1), 0);
    const top = pool.slice().sort((x, y) => score(y) - score(x))[0];
    if ((top.bad || 0) > (top.ok || 0)) return {direct: null, hint: '', why: 'bad'};
    if (titlesOf(top) < 2 && top.src !== 'us' && top.src !== 'rv') return {direct: null, hint: top.t, why: 'once'};
    if ((top.n || 1) / tot < 0.6) return {direct: null, hint: top.t, why: 'split'};
    return {direct: top, hint: '', why: 'ok'};
  }

  // ------------------------------------------------------------ pivot gender / number (rules, no model)
  // -> {sg: 'm'|'f', ag: 'm'|'f', num: 'sg'|'pl'} (only what the line shows). Measured on 31k gold lines (Hebrew human
  // subtitles): Arabic and Russian carry it most often; German never for gender. A pivot only ever sets TAGS.
  const lowerTok = (s) => String(s || '').toLowerCase().replace(/[\u2019]/g, "'").match(/[a-z\u00c0-\u024f\u0400-\u04ff'-]+|[\u0621-\u065f\u0670-\u06d3]+/g) || [];
  const FR_F = new Set('prête sûre désolée contente heureuse fière folle seule enceinte allée venue partie née perdue prise tombée inquiète ravie fatiguée occupée mariée certaine prête'.split(' '));
  const FR_M = new Set('prêt sûr désolé content heureux fier fou seul venu parti né perdu pris tombé inquiet ravi fatigué occupé marié allé certain'.split(' '));
  const ROM = {   // subject cue -> the next (up to 2) words, skipping adverbs; a gendered adjective / participle decides
    fr: {p1: /^(suis|j'suis|chuis|j'étais)$/, p1b: /^(sens|étais)$/, pre1: ['je', 'me'], p2: /^(t'es|es-tu|t'étais)$/, p2b: /^(es|sens|étais)$/, pre2: ['tu', 'te'],
      skip: new Set(['pas', 'ne', "n'", 'si', 'très', 'vraiment', 'tellement', 'bien', 'plus', 'déjà', 'trop', 'tout', 'toute', 'aussi', 'encore', 'juste'])},
    es: {p1: /^(estoy|soy|estaba|siento|quedé)$/, p2: /^(estás|eres|estabas|eras|ves|sientes)$/, skip: new Set(['no', 'muy', 'tan', 'ya', 'un', 'poco', 'bastante', 'demasiado', 'todavía', 'aún', 'también', 'más', 'tú', 'yo', 'me', 'te'])},
    it: {p1: /^(sono|ero|sento)$/, p2: /^(sei|eri|senti)$/, skip: new Set(['non', 'molto', 'così', 'già', 'un', 'po', "po'", 'troppo', 'ancora', 'davvero', 'proprio', 'tanto', 'anche', 'più', 'mi', 'ti'])},
    pt: {p1: /^(estou|sou|tô|estava|fiquei|sinto)$/, p2: /^(está|tá|estava|ficou|parece)$/, need2: ['você', 'cê', 'vc'], skip: new Set(['não', 'muito', 'tão', 'já', 'meio', 'bem', 'mais', 'ainda', 'também', 'me', 'te'])},
  };
  const ROM_ADJ = new Set(('segur sicur pront list stanc cansad content sol sozinh cert loc matt preocupad seri viv muert mort nervios nervos enamorad innamorat ' +
    'tranquil feliz enferm malat ocupad occupat casad sposat embarazad incint perdid pers spaventat asustad orgullos orgoglios').split(' '));
  function romGender(lg, w) {
    if (lg === 'fr') { if (FR_F.has(w) || /ée$/.test(w)) return 'f'; if (FR_M.has(w) || /[^e]é$/.test(w)) return 'm'; return ''; }
    const m = /^(.{2,}?)([oa])$/.exec(w);
    if (!m) return '';
    if (ROM_ADJ.has(m[1]) || /(ad|id|at|it|ut|os)$/.test(m[1])) return m[2] === 'a' ? 'f' : 'm';
    return '';
  }
  const RU_SKIP = new Set('не же так очень уже бы тоже ведь совсем и всё все просто только ещё еще вообще сейчас правда всегда никогда то тут здесь там сам сама'.split(' '));
  const RU_F = /^(\S{2,}ла|\S{2,}лась|должна|готова|рада|уверена|согласна|одна|больна|права|виновата|счастлива|нужна|свободна|занята|беременна|\S{3,}ая|\S{4,}[еа]на)$/;
  const RU_M = /^(\S{1,}л|умер|мог|смог|помог|пришёл|пришел|ушёл|ушел|шёл|шел|нашёл|нашел|пошёл|пошел|вышел|зашёл|зашел|лёг|лег|принёс|принес|привёз|привез|спас|вырос|замёрз|замерз|\S{2,}лся|должен|готов|рад|уверен|согласен|один|болен|прав|виноват|счастлив|нужен|свободен|занят|\S{3,}(ый|ой|ий)|\S{4,}[ео]н)$/;
  const RU_NOT = new Set(['мой', 'твой', 'свой', 'такой', 'какой', 'другой', 'дорогой', 'родной', 'стол', 'пол', 'дал', 'мал']);   // not a speaker cue after я / ты
  const AR_ADJ = ['آسف', 'متأكد', 'واثق', 'مستعد', 'سعيد', 'خائف', 'متعب', 'جاهز', 'موافق', 'مسرور', 'ممتن', 'قلق', 'غاضب', 'مشغول', 'حزين', 'جائع', 'متزوج', 'وحيد'];
  function detect(lang, text) {
    const lg = String(lang || '').toLowerCase().slice(0, 2);
    const s = plain(text);
    const out = {};
    const set = (k, v) => { if (!v) return; if (out[k] && out[k] !== v) out[k] = 'x'; else out[k] = v; };
    const toks = lowerTok(s);
    if (lg === 'ru') {
      for (let i = 0; i < toks.length; i++) {
        const w = toks[i], k = w === 'я' ? 'sg' : w === 'ты' ? 'ag' : '';
        if (k) {
          for (let j = i + 1, seen = 0; j < toks.length && seen < 2; j++) {
            const x = toks[j];
            if (RU_SKIP.has(x)) continue;
            seen++;
            if (RU_NOT.has(x)) continue;
            if (RU_F.test(x)) { set(k, 'f'); break; }
            if (RU_M.test(x)) { set(k, 'm'); break; }
          }
        }
        if (/^(ты|тебя|тебе|тобой|твой|твоя|твоё|твое|твои)$/.test(w)) set('num', 'sg');
      }
    } else if (lg === 'ar') {
      for (let i = 0; i < toks.length; i++) {
        const w = toks[i].replace(/[\u064b-\u0652]/g, '');      // harakat off
        if (/^[وف]?[أ]?ت[\u0621-\u064a]{3,}ين$/.test(w) && !/^(تمرين|تدخين|تأمين|تموين|تعيين|تكوين|تلقين|تزيين|تخمين|تحسين|تبيين|تدوين|ثلاثين|تسعين)$/.test(w)) set('ag', 'f');
        if (/^[وف]?ت[\u0621-\u064a]{2,}ي$/.test(w) && i > 0 && /^(لا|لن|أن|ان|كي|لكي|هل|ألا|لم)$/.test(toks[i - 1])) set('ag', 'f');
        if (/^أنتم|^أنتن|^انتم$|^كلكم$|^جميعكم$/.test(w)) set('num', 'pl');
        if (/^[وف]?ت[\u0621-\u064a]{2,}ون$/.test(w)) set('num', 'pl');
        if (/^(أنتِ)$/.test(toks[i])) set('ag', 'f');
        if (/^(أنتَ)$/.test(toks[i])) set('ag', 'm');
        if (/^(أنا|انا|لست|أنت|انت|لستِ)$/.test(w) && i + 1 < toks.length) {
          const nx = toks[i + 1].replace(/[\u064b-\u0652]/g, ''), k = /^(أنا|انا|لست)$/.test(w) ? 'sg' : 'ag';
          if (/^[\u0621-\u064a]{2,}ة$/.test(nx) && !/^(ال)/.test(nx)) set(k, 'f');
          else if (AR_ADJ.indexOf(nx) >= 0 || (/^م[\u0621-\u064a]{3,}$/.test(nx) && !/ة$/.test(nx))) set(k, 'm');
        }
        const base = w.replace(/^(و|ف)/, '');
        if (AR_ADJ.indexOf(base.replace(/ة$/, '')) >= 0 && (i === 0 || /^(أنا|انا|لست)$/.test(toks[i - 1]))) set('sg', /ة$/.test(base) ? 'f' : 'm');
      }
    } else if (ROM[lg]) {
      const R = ROM[lg];
      for (let i = 0; i < toks.length; i++) {
        const w = toks[i], prev = i > 0 ? toks[i - 1] : '';
        let k = '';
        if (R.p1.test(w) && (!R.pre1 || /^(suis|j'suis|chuis|j'étais)$/.test(w) || R.pre1.indexOf(prev) >= 0)) k = 'sg';
        else if (R.p1b && R.p1b.test(w) && R.pre1.indexOf(prev) >= 0 && !(prev === 'me' && i > 1 && toks[i - 2] !== 'je')) k = 'sg';
        else if (R.p2.test(w) && (!R.need2 || R.need2.indexOf(prev) >= 0) && (!R.pre2 || /^(t'es|es-tu|t'étais)$/.test(w))) k = 'ag';
        else if (R.p2b && R.p2b.test(w) && R.pre2.indexOf(prev) >= 0) k = 'ag';
        if (!k) continue;
        for (let j = i + 1, seen = 0; j < toks.length && seen < 2; j++) {
          if (R.skip.has(toks[j])) continue;
          seen++;
          const g = romGender(lg, toks[j]);
          if (g) { set(k, g); break; }
        }
      }
      if (lg === 'pt') { if (toks.indexOf('obrigada') >= 0) set('sg', 'f'); else if (toks.indexOf('obrigado') >= 0) set('sg', 'm'); }
      const sgP = {fr: /^(tu|te|toi|ton|ta|tes|t')$/, es: /^(tú|te|ti|contigo|usted|estás|eres|tienes|puedes|quieres|sabes)$/, it: /^(tu|ti|te|tuo|tua|tuoi|tue|sei|hai|puoi|vuoi|devi|sai)$/, pt: /^(você|cê|vc|te|teu|tua|contigo|tu)$/}[lg];
      const plP = {fr: /^$/, es: /^(ustedes|vosotros|vosotras|os|estáis|sois|tenéis|podéis|queréis|sabéis|vais)$/, it: /^(voi|vostro|vostra|vostri|vostre|siete|avete|potete|volete|dovete|sapete)$/, pt: /^(vocês)$/}[lg];
      if (toks.some((t) => plP.test(t) && t)) set('num', 'pl'); else if (toks.some((t) => sgP.test(t))) set('num', 'sg');
    } else if (lg === 'de') {
      if (/\b(euch|euer|eure\w*)\b|\bihr (seid|habt|müsst|könnt|wollt|wisst)\b|\b(seid|habt|könnt|wollt|wisst|müsst) ihr\b/i.test(s)) set('num', 'pl');
      else if (/\b(du|dich|dir|dein\w*)\b/i.test(s)) set('num', 'sg');
    }
    for (const k of Object.keys(out)) if (out[k] === 'x') delete out[k];
    return out;
  }
  // the constant shift (and a 25 / 23.976 stretch) of a second subtitle against the English one, from the starts of the
  // lines: -> {off, scale, share} (share = lines that start within 0.3 s after the correction; < 0.3 -> another cut)
  function estShift(en, pv) {
    const A = (en || []).map((c) => Number(c.start)).filter(isFinite).sort((x, y) => x - y);
    const B = (pv || []).map((c) => Number(c.start)).filter(isFinite).sort((x, y) => x - y);
    if (A.length < 10 || B.length < 10) return {off: 0, scale: 1, share: 0};
    const lb = (x) => { let lo = 0, hi = B.length; while (lo < hi) { const m = (lo + hi) >> 1; if (B[m] < x) lo = m + 1; else hi = m; } return lo; };
    const near = (x) => { const i = lb(x); let b = i < B.length ? B[i] : Infinity; if (i > 0 && Math.abs(B[i - 1] - x) < Math.abs(b - x)) b = B[i - 1]; return b; };
    const sample = A.filter((x, i) => i % Math.max(1, Math.floor(A.length / 80)) === 0);
    let best = {off: 0, scale: 1, n: -1};
    // each frame-rate candidate: the offset with the most line starts in agreement (0.2 s buckets, +-60 s)
    for (const sc of [1, 25 / 23.976, 23.976 / 25, 24 / 23.976, 23.976 / 24]) {
      const h = new Map();
      for (const a of sample) { const x = a * sc; for (let j = lb(x - 60); j < B.length && B[j] <= x + 60; j++) { const k = Math.round((B[j] - x) * 5); h.set(k, (h.get(k) || 0) + 1); } }
      for (const [k, c] of h) { const c3 = c + (h.get(k - 1) || 0) + (h.get(k + 1) || 0); if (c3 > best.n) best = {off: k / 5, scale: sc, n: c3}; }
    }
    // refine the offset: the median difference of the lines that agree
    const d = [];
    for (const a of A) { const x = a * best.scale + best.off, b = near(x); if (Math.abs(b - x) <= 0.4) d.push(b - a * best.scale); }
    if (d.length) { d.sort((x, y) => x - y); best.off = d[d.length >> 1]; }
    const hits = A.filter((a) => { const x = a * best.scale + best.off; return Math.abs(near(x) - x) <= 0.3; }).length;
    return {off: Math.round(best.off * 100) / 100, scale: best.scale, share: Math.round(100 * hits / A.length) / 100};
  }
  // english cue i -> the pivot text overlapping it in time (after the shift); '' when none
  function cueAlign(en, pv, sh) {
    sh = sh || {off: 0, scale: 1};
    const P = (pv || []).map((c) => ({s: (Number(c.start) - sh.off) / sh.scale, e: (Number(c.end) - sh.off) / sh.scale, t: plain(c.text)})).sort((x, y) => x.s - y.s);
    let j0 = 0;
    return (en || []).map((c) => {
      const s = Number(c.start), e = Number(c.end), parts = [];
      while (j0 < P.length && P[j0].e < s - 5) j0++;
      for (let j = j0; j < P.length && P[j].s < e; j++) {
        const ov = Math.min(e, P[j].e) - Math.max(s, P[j].s);
        if (ov > 0 && ov >= 0.5 * Math.min(e - s, P[j].e - P[j].s)) parts.push(P[j].t);
      }
      return parts.join(' ').replace(/\s+/g, ' ').trim();
    });
  }
  // several pivots -> one tag per field by majority (a tie or a conflict -> nothing)
  function pivotTags(enCues, pivots) {
    const per = (pivots || []).map((p) => { const sh = p.shift || estShift(enCues, p.cues); return sh.share >= 0.3 ? cueAlign(enCues, p.cues, sh).map((t) => detect(p.lang, t)) : null; }).filter(Boolean);
    return (enCues || []).map((c, i) => {
      const o = {};
      for (const k of ['sg', 'ag', 'num']) {
        const cnt = {};
        for (const d of per) if (d[i] && d[i][k]) cnt[d[i][k]] = (cnt[d[i][k]] || 0) + 1;
        const ks = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]);
        if (ks.length && (ks.length === 1 || cnt[ks[0]] > cnt[ks[1]])) o[k] = ks[0];
      }
      return o;
    });
  }
  const core = {key, flagsOf, hash, seriesOf, quality, mergeVariants, detect, pivotTags, estShift, cueAlign, heOk, score};

  // ------------------------------------------------------------ one instance (store + sheets + pivots + sync)
  function create(opts) {
    opts = opts || {};
    const now = opts.now || (() => Date.now());
    const MAX_E = opts.maxEntries || 60000;
    const ents = new Map();           // pair \u0001 key -> {p, k, s, f, v: [...], u}
    const sheets = new Map();         // series -> {names: {En: {he: {spelling: n}, g: {m: n, f: n}}}, terms: {en: {he: n}}, u}
    const pivots = new Map();         // titleId -> {list: [{lang, cues}], tags: [...] | null, enRef}
    const dirty = new Set(), sheetDirty = new Set();
    let loaded = false, loading = null, db = null, flushT = 0;
    const cfgGet = (k) => { if (opts.cfg) return opts.cfg(k); try { return String((G.TN && G.TN.settings && G.TN.settings.get(k, '')) || ''); } catch (e) { return ''; } };
    const cfgSet = (k, v) => { if (opts.cfgSet) return opts.cfgSet(k, v); try { G.TN.settings.set(k, v); } catch (e) { /* none */ } };
    // 11.15: '1' on, '0' off, unset = on exactly when the helper Worker's library is set up (subengine.js TNSubEngine.worker)
    const wkLib = () => { if (opts.wk) return opts.wk(); try { const W = G.TNSubEngine && G.TNSubEngine.worker; return W && W.libOn() ? W.cfg() : null; } catch (e) { return null; } };
    const enabled = () => { const v = cfgGet('tlib_on'); return v === '1' || (v !== '0' && !!wkLib()); };
    // where the shared library is: the address / token typed for tlib (older settings) or the Worker's
    const remote = (o) => {
      o = o || {};
      const w = wkLib() || {};
      const base = String(o.base || cfgGet('tlib_url') || w.base || '').replace(/\/+$/, ''), token = String(o.token || cfgGet('tlib_token') || w.token || '');
      return /^https:\/\/[\w.-]+(\/[\w./-]*)?$/.test(base) ? {base, token} : null;
    };
    const syncOn = () => { const v = cfgGet('tlib_sync'); return v === '1' || (v !== '0' && !!wkLib()); };
    const remoteSheets = new Map();    // series -> the sheet all devices made (the Worker's), read at the start of an episode
    const setEnabled = (on) => cfgSet('tlib_on', on ? '1' : '');

    // ---- IndexedDB "tn_tlib" (stores e: entries, s: sheets); memory only where it is missing (node, blocked storage)
    function openDb() {
      const idb = opts.idb === false ? null : G.indexedDB;
      if (!idb || G.__tnNoIdb) return Promise.resolve(null);
      return new Promise((ok) => {
        try {
          const r = idb.open('tn_tlib', 1);
          r.onupgradeneeded = () => { for (const s of ['e', 's']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
          r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); r.onblocked = () => ok(null);
        } catch (e) { ok(null); }
      });
    }
    const all = (store) => new Promise((ok) => {
      try {
        const os = db.transaction(store).objectStore(store), out = [];
        const q = os.openCursor();
        q.onsuccess = () => { const c = q.result; if (!c) { ok(out); return; } out.push([c.key, c.value]); c.continue(); };
        q.onerror = () => ok(out);
      } catch (e) { ok([]); }
    });
    function ready() {
      if (loaded) return Promise.resolve();
      if (loading) return loading;
      loading = (async () => {
        db = await openDb();
        if (db) {
          for (const [k, v] of await all('e')) ents.set(k, v);
          for (const [k, v] of await all('s')) sheets.set(k, v);
        }
        loaded = true;
      })();
      return loading;
    }
    function flushSoon() {
      if (flushT || !db) return;
      flushT = setTimeout(() => { flushT = 0; flush(); }, 1500);
      if (flushT && typeof flushT.unref === 'function') flushT.unref();
    }
    function flush() {
      if (!db || (!dirty.size && !sheetDirty.size)) return Promise.resolve();
      const e = Array.from(dirty), s = Array.from(sheetDirty);
      dirty.clear(); sheetDirty.clear();
      return new Promise((ok) => {
        try {
          const tx = db.transaction(['e', 's'], 'readwrite');
          for (const k of e) { const v = ents.get(k); if (v) tx.objectStore('e').put(v, k); else tx.objectStore('e').delete(k); }
          for (const k of s) { const v = sheets.get(k); if (v) tx.objectStore('s').put(v, k); }
          tx.oncomplete = ok; tx.onerror = ok; tx.onabort = ok;
        } catch (err) { ok(); }
      });
    }
    function evict() {
      if (ents.size <= MAX_E) return;
      const arr = Array.from(ents.values()).sort((a, b) => (Math.max.apply(null, a.v.map(score)) - Math.max.apply(null, b.v.map(score))) || (a.u - b.u));
      for (const e of arr.slice(0, ents.size - MAX_E)) { const id = e.p + '\u0001' + e.k; ents.delete(id); dirty.add(id); }
    }
    // ---- entries
    function addEntry(p, k, s, vs) {
      if (!k) return null;
      const id = p + '\u0001' + k;
      const e = ents.get(id) || {p, k, s: String(s || '').slice(0, 400), f: flagsOf(k), v: [], u: 0};
      e.v = mergeVariants(e.v, vs);
      e.u = now();
      ents.set(id, e); dirty.add(id);
      return e;
    }
    // pairs from a human subtitle (hu), the PC server (pc), the AI (ai), the viewer (us) -> the store; titles hashed
    function addPairs(list, o) {
      o = o || {};
      const p = o.pair || 'en>he';
      let n = 0;
      for (const x of list || []) {
        if (!x || !x.s || !x.t || !heOk(x.s, x.t)) continue;
        const k = key(x.s);
        const v = {t: plain(x.t).replace(/\s+/g, ' ').trim(), src: SRC_W[x.src] ? x.src : 'ai', lv: Number(x.level) || (x.src === 'hu' ? 2 : 1), n: 1,
          ts: x.ti ? [hash(x.ti)] : []};
        if (/^[mfp]$/.test(x.sg)) v.sg = x.sg;
        if (/^[mfp]$/.test(x.ag)) v.ag = x.ag;
        if (addEntry(p, k, x.s, [v])) n++;
      }
      evict(); flushSoon();
      return n;
    }
    // lines -> what the library can give: direct (safe to show) or a hint (for the model)
    async function lookup(lines, o) {
      o = o || {};
      await ready();
      const p = o.pair || 'en>he', out = [];
      (lines || []).forEach((raw, i) => {
        const e = ents.get(p + '\u0001' + key(raw));
        if (!e) return;
        const tg = (o.tags && o.tags[i]) || {};
        const qv = quality(e, {sg: tg.sg, ag: tg.ag});
        if (qv.direct) out.push({i, text: qv.direct.t, direct: true, why: 'ok'});
        else if (qv.hint) out.push({i, text: qv.hint, direct: false, why: qv.why});
      });
      return out;
    }
    // ---- packs: {v: 1, kind: 'tlib-pack', pair, made, entries: [{k, s, v: [...]}], sheets: {series: sheet}}
    async function importPack(pack, o) {
      o = o || {};
      await ready();
      const r = {entries: 0, variants: 0, sheets: 0, toTmem: 0, rejected: 0};
      if (!pack || pack.kind !== 'tlib-pack' || pack.v !== 1) return Object.assign(r, {error: 'format'});
      const p = String(pack.pair || 'en>he');
      const tm = [];
      for (const x of pack.entries || []) {
        if (!x || !Array.isArray(x.v) || (typeof x.k !== 'string' && typeof x.s !== 'string')) { r.rejected++; continue; }
        const k0 = typeof x.s === 'string' && x.s.trim() ? key(x.s) : x.k;      // the key is always this device's own computation when the line is there
        if (!k0 || k0.length > 300) { r.rejected++; continue; }
        const vs = x.v.filter((v) => v && typeof v.t === 'string' && heOk(x.s || x.k, v.t)).map((v) => ({t: v.t.slice(0, 400), sg: /^[mfp]$/.test(v.sg) ? v.sg : undefined,
          ag: /^[mfp]$/.test(v.ag) ? v.ag : undefined, src: SRC_W[v.src] ? v.src : 'ai', lv: Math.max(0, Math.min(3, Number(v.lv) || 1)), n: Math.max(1, Math.min(1e6, Number(v.n) || 1)),
          ts: Array.isArray(v.ts) ? v.ts.filter((t) => typeof t === 'string' && /^[0-9a-z]{1,8}$/.test(t)).slice(0, 8) : [], ok: Number(v.ok) || 0, bad: Number(v.bad) || 0, tn: Number(v.tn) || 0}))
          .map((v) => { for (const k of Object.keys(v)) if (v[k] === undefined) delete v[k]; return v; });
        if (!vs.length) { r.rejected++; continue; }
        const e = addEntry(p, k0, x.s, vs);
        r.entries++; r.variants += vs.length;
        // only what passes the quality rule (with its own tags) goes into tmem, as reviewed ('rv') or human ('hu')
        if (o.toTmem && e && e.s) for (const v of e.v) {
          const q0 = quality(e, {sg: v.sg, ag: v.ag});
          if (q0.direct && q0.direct === v) tm.push({s: e.s, t: v.t, src: p.split('>')[0], dst: p.split('>')[1], sg: v.sg, ag: v.ag, level: Math.max(2, v.lv), kind: v.src === 'hu' ? 'hu' : 'rv'});
        }
      }
      for (const [sk, sv] of Object.entries(pack.sheets || {})) if (/^(tv|movie):[\w.-]{1,40}$/.test(sk)) { mergeSheet(sk, sv); r.sheets++; }
      evict(); flushSoon();
      const T = G.TNTMem;
      if (tm.length && T && typeof T.learn === 'function') { try { r.toTmem = await T.learn(tm); } catch (e) { r.toTmem = 0; } }
      return r;
    }
    async function exportPack(o) {
      o = o || {};
      await ready();
      const p = o.pair || 'en>he', minObs = o.minObs || 1, entries = [];
      const seen = new Map();
      for (const e of ents.values()) if (e.p === p) seen.set(e.k, {k: e.k, s: e.s, v: e.v.filter((v) => titlesOf(v) + (v.n || 1) - 1 >= minObs || v.src === 'hu' || v.src === 'us')});
      // tmem's own lines: only the good ones (quality level >= 2 or human / viewer / reviewed, never 'bad', no name slots)
      const T = G.TNTMem;
      if (o.fromTmem && T && T._ents) {
        for (const e of T._ents.values()) {
          if (e.p !== p) continue;
          const vs = [];
          for (const v of e.v || []) {
            if ((v.bad || 0) > (v.ok || 0) || /\{N\d+\}/.test(v.t) || v.sub) continue;
            if (!((v.lv | 0) >= 2 || v.src === 'hu' || v.src === 'us' || v.src === 'rv')) continue;
            let t = v.t;
            if (/\{D\d+\}/.test(t)) { const nums = String(e.s).match(/\d+/g) || []; t = t.replace(/\{D(\d+)\}/g, (m, k) => (nums[k - 1] != null ? nums[k - 1] : m)); if (/\{D\d+\}/.test(t)) continue; }
            if (!heOk(e.s, t)) continue;
            const w = {t, src: v.src === 'ai' ? 'ai' : v.src, lv: v.lv | 0, n: Math.max(1, v.c || 1), ts: (v.ts || []).slice(0, 8)};
            if (v.sg) w.sg = v.sg;
            if (v.ag) w.ag = v.ag;
            vs.push(w);
          }
          if (!vs.length) continue;
          const old = seen.get(e.k);
          seen.set(e.k, {k: e.k, s: (old && old.s) || e.s, v: mergeVariants(old ? old.v : [], vs)});
        }
      }
      for (const x of seen.values()) if (x.v.length) entries.push(x);
      const sh = {};
      for (const [k, v] of sheets) sh[k] = v;
      return {v: 1, kind: 'tlib-pack', pair: p, made: new Date(now()).toISOString().slice(0, 10), entries, sheets: sh};
    }
    // ---- series sheets
    function sheet(series) { const k = seriesOf(series) || series; return remoteSheets.get(k) || sheets.get(k) || null; }
    // 11.15: the Worker's sheet of this series (it holds every device's votes, this one's included) -> used as it is
    async function pullSheet(titleId) {
      const k = seriesOf(titleId), rm = remote(), F = opts.fetch || G.fetch;
      if (!enabled() || !k || !rm || !rm.token || typeof F !== 'function') return null;
      try {
        const r = await F(rm.base + '/tlib/sheet?s=' + encodeURIComponent(k), {headers: {'x-tlib-token': rm.token}, cache: 'no-store', credentials: 'omit'});
        const j = r.ok ? await r.json() : null;
        if (j && j.sheet && j.sheet.names) { remoteSheets.set(k, j.sheet); return j.sheet; }
      } catch (e) { /* the local sheet */ }
      return null;
    }
    function mergeSheet(series, sv) {
      const k = seriesOf(series) || series;
      if (!k || !sv || typeof sv !== 'object') return null;
      const cur = sheets.get(k) || {names: {}, terms: {}, u: 0};
      for (const [en, x] of Object.entries(sv.names || {}).slice(0, 300)) {
        if (!/^[A-Z][A-Za-z'.-]{1,30}(?: [A-Z][A-Za-z'.-]{1,30})?$/.test(en) || !x) continue;
        const c = cur.names[en] || (cur.names[en] = {he: {}, g: {}});
        for (const [h, n] of Object.entries(x.he || {})) if (/[\u05d0-\u05ea]/.test(h) && h.length <= 40) c.he[h] = (c.he[h] || 0) + Math.max(1, Math.min(1000, Number(n) || 1));
        for (const g of ['m', 'f']) if (x.g && x.g[g]) c.g[g] = (c.g[g] || 0) + Math.max(1, Math.min(1000, Number(x.g[g]) || 1));
      }
      for (const [en, x] of Object.entries(sv.terms || {}).slice(0, 300)) {
        if (!en || en.length > 60 || !x) continue;
        const c = cur.terms[en] || (cur.terms[en] = {});
        for (const [h, n] of Object.entries(x)) if (/[\u05d0-\u05ea]/.test(h) && h.length <= 60) c[h] = (c[h] || 0) + Math.max(1, Math.min(1000, Number(n) || 1));
      }
      cur.u = now();
      sheets.set(k, cur); sheetDirty.add(k); flushSoon();
      return cur;
    }
    const topOf = (o) => { let b = '', bn = 0; for (const [k, n] of Object.entries(o || {})) if (n > bn) { bn = n; b = k; } return b; };
    // an episode's aictx Context (its glossary, the cast genders, the speaker sheet) -> the series sheet
    function learnSheet(context, titleId) {
      const k = seriesOf(titleId);
      if (!k || !context) return null;
      const add = {names: {}, terms: {}};
      for (const [en, he] of Object.entries(context.gloss || {})) add.names[en] = {he: {[he]: 1}, g: {}};
      for (const c of (context.meta && context.meta.cast) || []) {
        const g = {1: 'f', 2: 'm', f: 'f', m: 'm'}[c && c.gender];
        const who = String((c && (c.character || c.name)) || '').split(/[\s/,"()]+/)[0];
        if (g && /^[A-Z][a-z]{1,30}$/.test(who)) (add.names[who] = add.names[who] || {he: {}, g: {}}).g[g] = 1;
      }
      for (const v of Object.values(context.sheet || {})) {
        const w = String(v.name || '').split(' ')[0];
        if (/^[A-Z][a-z]{1,30}$/.test(w) && /^[mf]$/.test(v.g)) (add.names[w] = add.names[w] || {he: {}, g: {}}).g[v.g] = 1;
      }
      // 11.15: only what THIS episode added goes to the Worker (its counts add up there; the whole sheet would count twice)
      const rm = syncOn() ? remote() : null, F = opts.fetch || G.fetch;
      if (rm && rm.token && typeof F === 'function' && Object.keys(add.names).length) {
        try { Promise.resolve(F(rm.base + '/tlib/sheet?s=' + encodeURIComponent(k), {method: 'POST', headers: {'content-type': 'application/json', 'x-tlib-token': rm.token}, body: JSON.stringify(add)})).catch(() => null); } catch (e) { /* next episode */ }
        const rs = remoteSheets.get(k);
        if (rs) remoteSheets.delete(k);                 // read again next time (it now holds this episode too)
      }
      return mergeSheet(k, add);
    }
    // the series sheet -> this episode's Context: the agreed spellings into its glossary, the genders into its cast
    function applySheet(context, titleId) {
      const sh = sheet(titleId);
      if (!sh || !context) return 0;
      let n = 0;
      for (const [en, x] of Object.entries(sh.names || {})) {
        const he = topOf(x.he);
        if (he && context.gloss && !(en in context.gloss) && typeof context.learn === 'function') { context.learn(en, he); n++; }
        const gm = (x.g && x.g.m) || 0, gf = (x.g && x.g.f) || 0;
        if ((gm || gf) && gm !== gf && context.meta) {
          const cast = context.meta.cast = Array.isArray(context.meta.cast) ? context.meta.cast : [];
          if (!cast.some((c) => c && String(c.character || c.name || '').split(/[\s/]+/)[0] === en) && cast.length < 40) { cast.push({character: en, gender: gm > gf ? 'm' : 'f'}); n++; }
        }
      }
      return n;
    }
    // ---- pivots: a second subtitle of the same video, used only for gender / number TAGS
    function setPivot(titleId, cues, lang, enCues) {
      if (!titleId || !Array.isArray(cues) || cues.length < 20) return false;
      const lg = String(lang || '').toLowerCase().slice(0, 2);
      if (!/^(ar|ru|fr|es|it|pt|de|uk)$/.test(lg)) return false;
      const x = pivots.get(titleId) || {list: [], tags: null, enRef: null};
      if (x.list.some((p) => p.lang === lg)) return false;
      x.list.push({lang: lg === 'uk' ? 'ru' : lg, cues: cues.map((c) => ({start: Number(c.start), end: Number(c.end), text: String(c.text || '')}))});
      x.tags = null;
      if (enCues) x.enRef = enCues;
      pivots.set(titleId, x);
      if (pivots.size > 6) pivots.delete(pivots.keys().next().value);
      return true;
    }
    // a subtitle list (subs.js candidates with fetchVtt) -> the best pivots of a FREE source (no download quota): Arabic, then Russian
    async function pivotFrom(list, titleId, enCues) {
      if (!enabled() || cfgGet('tlib_pivot') === '0' || !titleId) return false;
      const T = G.TNSrt;
      const pick = ['ar', 'ru'].map((lg) => (list || []).find((x) => x && String(x.lang || '').slice(0, 2) === lg && (x.source === 'yify' || x.source === 'osfree' || x.free === true) && typeof x.fetchVtt === 'function')).filter(Boolean);
      let n = 0;
      for (const c of pick) {
        try { const cues = T && T.parse ? T.parse(await c.fetchVtt()) : null; if (cues && setPivot(titleId, cues, c.lang, enCues)) n++; } catch (e) { /* best effort */ }
      }
      return n > 0;
    }
    // engine lines [{s, e, src, sg, tg, tags}] -> the unknown genders filled from the pivots; returns how many lines got a tag.
    // Never overrides what the voices gave (Gemini's sg / tg) - only '?' / empty is filled.
    // ref: the whole English subtitle when there is one (text mode) - the shift needs many lines, a batch has a few;
    // in sound mode the lines heard so far are collected until there are enough (>= 20)
    function annotate(lines, titleId, ref) {
      if (!enabled()) return 0;
      const x = pivots.get(titleId);
      if (!x || !x.list.length || !Array.isArray(lines) || !lines.length) return 0;
      const en = lines.map((l) => ({start: l.s, end: l.e, text: l.src}));
      if (!x.enRef && Array.isArray(ref) && ref.length >= 20) x.enRef = ref.map((c) => ({start: Number(c.start), end: Number(c.end), text: String(c.text || '')}));
      if (!x.enRef) {
        x.seen = (x.seen || []).concat(en).slice(-600);
        if (x.seen.length < 20) return 0;
        for (const p of x.list) if (p.shift && p.shift.share < 0.3) p.shift = null;     // try again with more lines
      }
      const base = x.enRef || x.seen;
      const shifts = x.list.map((p) => (p.shift || (p.shift = estShift(base, p.cues))));
      const tags = pivotTags(en, x.list.map((p, k) => ({lang: p.lang, cues: p.cues, shift: shifts[k]})));
      let n = 0;
      lines.forEach((l, i) => {
        const t = tags[i] || {};
        const sg = t.sg || '', ag = t.num === 'pl' ? 'p' : (t.ag || '');
        if (!sg && !ag) return;
        let did = false;
        if (sg && (!l.sg || l.sg === '?')) { l.sg = sg; did = true; }
        if (ag && (!l.tg || l.tg === '?')) { l.tg = ag; did = true; }
        if (did) {
          // the engine's tag "spk:sg>to:tg" - the speaker / listener ids the voices gave are kept
          const m = /^([^:>]*):[^>]*>([^:]*):/.exec(String(l.tags || ''));
          l.tags = (m ? m[1] || 'A' : 'A') + ':' + (l.sg || '?') + '>' + (m ? m[2] || 'B' : 'B') + ':' + (l.tg || '?');
          l.tlib = 1; n++;
        }
      });
      return n;
    }
    // ---- sync with the Worker library (worker/tlib.js): GET /tlib/q (lookup), POST /tlib/push, GET/POST /tlib/sheet
    async function sync(o) {
      o = o || {};
      if (!enabled() || !syncOn() && !o.force) return {ok: false, reason: 'off'};
      const rm = remote(o);
      if (!rm) return {ok: false, reason: 'no_url'};
      const base = rm.base, token = rm.token;
      const F = opts.fetch || G.fetch;
      if (typeof F !== 'function') return {ok: false, reason: 'no_fetch'};
      await ready();
      const pack = await exportPack({fromTmem: !!o.fromTmem, pair: o.pair});
      let pushed = 0;
      if (token) {
        for (let i = 0; i < pack.entries.length; i += 200) {
          const body = JSON.stringify({pair: pack.pair, entries: pack.entries.slice(i, i + 200)});
          const r = await F(base + '/tlib/push', {method: 'POST', headers: {'content-type': 'application/json', 'x-tlib-token': token}, body});
          if (!r.ok) return {ok: false, reason: 'push_' + r.status, pushed};
          pushed += (await r.json()).n || 0;
        }
        for (const [k, v] of sheets) await F(base + '/tlib/sheet?s=' + encodeURIComponent(k), {method: 'POST', headers: {'content-type': 'application/json', 'x-tlib-token': token}, body: JSON.stringify(v)});
      }
      return {ok: true, pushed, pulled: 0};
    }
    // the Worker's answer for a batch of lines (keys only leave the device, never the titles) -> merged into the store
    async function pull(lines, o) {
      o = o || {};
      const rm = remote(o), F = opts.fetch || G.fetch;
      if (!enabled() || !rm || typeof F !== 'function') return 0;
      const base = rm.base;
      const p = o.pair || 'en>he', ks = Array.from(new Set((lines || []).map((l) => key(l)).filter(Boolean))).slice(0, 100);
      if (!ks.length) return 0;
      const r = await F(base + '/tlib/q', {method: 'POST', headers: {'content-type': 'application/json', 'x-tlib-token': rm.token}, body: JSON.stringify({pair: p, keys: ks})});
      if (!r.ok) return 0;
      const j = await r.json();
      const got = await importPack({v: 1, kind: 'tlib-pack', pair: p, entries: j.entries || []}, {toTmem: !!o.toTmem});
      return got.entries;
    }
    function stats() {
      let vars = 0, direct = 0;
      for (const e of ents.values()) { vars += e.v.length; if (quality(e, {}).direct) direct++; }
      return {enabled: enabled(), entries: ents.size, variants: vars, directNeutral: direct, sheets: sheets.size, pivots: pivots.size, loaded};
    }
    async function clear() {
      for (const k of ents.keys()) dirty.add(k);
      ents.clear(); sheets.clear(); pivots.clear();
      if (db) await new Promise((ok) => { try { const tx = db.transaction(['e', 's'], 'readwrite'); tx.objectStore('e').clear(); tx.objectStore('s').clear(); tx.oncomplete = ok; tx.onerror = ok; } catch (e) { ok(); } });
      dirty.clear();
    }
    return {enabled, setEnabled, ready, lookup, addPairs, importPack, exportPack, sheet, mergeSheet, learnSheet, applySheet, pullSheet, setPivot, pivotFrom, annotate,
      sync, pull, stats, clear, flush, _ents: ents};
  }

  const def = create({});
  const API = Object.assign({create, core}, def);
  G.TNTLib = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof self !== 'undefined' ? self : globalThis);
