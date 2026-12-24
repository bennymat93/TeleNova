'use strict';
// 11.6.0 (owner 17/12): the translation memory - a store of subtitle lines that were already translated, so the AI is
// asked less and less often. Two levels for every batch of lines:
//   1. ASSEMBLY  lines whose WHOLE text (or every sentence of it) is in the store, with a translation that is safe to
//      reuse here, are served from the store - no API call for them;
//   2. LIVE      every other line goes to the AI as before; a similar stored line rides along as a hint ({TM: ...}),
//      and the answer goes into the store.
// Why whole lines, not words: Hebrew (and Russian) translation depends on who speaks to whom (gender, number, register)
// and on the scene; words glued from a dictionary make bad Hebrew. So the unit of reuse is the line / sentence, the
// key is normalised (case, punctuation, spaces; numbers and known names become slots: "{n} is here" -> "{N1} כאן"), and
// a line whose translation depends on a speaker or a listener ("I", "you", an imperative, "we") is reused directly
// only when the stored translation was made for the same genders - otherwise it is a hint the model adapts. Names
// (with gender) go into a glossary that is given to the model. A wrong reuse is worse than an API call: when in doubt,
// a hint.
// The PLAN: a few numbers stored with the store (thresholds for direct reuse and for hints, sentence assembly on/off,
// how often a reused line is checked). It changes in real time from what happens: a hint the model ignores raises the
// hint threshold; a "probe" (now and then a line that could come from the store is sent to the AI anyway, in a batch
// that goes out regardless - no extra call) that disagrees with the store raises the direct threshold and lowers the
// trust of that kind of reuse; a stored line later corrected (the engine's quality pass) counts the same way.
// Sources of entries: the AI's own lines (ai.js / subengine.js), a checked Hebrew subtitle aligned by time with an
// English subtitle of the same video (subs.js -> harvestFrom), the old 7.0 library (tmlib.js) read once.
// Storage: this device's IndexedDB "tn_tmem" (memory only where it is missing), at most 50 000 entries / ~20 MB, the
// weakest (low confidence, unused, old) go first. Nothing leaves the device; no keys are ever stored.
//
// PUBLIC API (self.TNTMem; require()-able in node; create(opts) makes a separate store - tests):
//   enabled() / setEnabled(on)       setting tm_on ('0' = off; on by default)
//   ready() -> Promise               the store is loaded
//   prepare(lines, dst, {src, titleId, context, tags: [{sg, ag}], level, probe: true}) -> Promise<plan>
//        plan.direct: Map(i -> {text, kind: 'exact'|'split'|'slot', level, conf}) - plain text (no tags): retag() it
//        plan.hint: [i -> text | ''], plan.probe: Set(i), plan.note: '' | a names block for the prompt
//   done(plan, out[i] (the AI's line, null = not the AI's), {level, learn: true})   hints, probes, learning, stats
//   learn([{s, t, src, dst, ti, sg, ag, level, kind: 'ai'|'hu'|'us'}]) -> Promise<count>
//   retag(orig, text) -> text with the tags that wrapped the whole original line
//   harvest(heCues, otherCues, {src, dst, ti}) -> Promise<{pairs, quality, offset, scale}>   (bilingual alignment)
//   harvestFrom({cues, lang, list, titleId, dur})   a checked subtitle on screen + an English one in the list (idle)
//   stats() -> {entries, bytes, plan, session: {...}, total: {...}}  /  plan() / clear() -> Promise / review()
//   mountUi(el, {lang, worker}) -> the settings row (switch, numbers, clear); 11.15: + the helper Worker's row (worker: false = without)
//   core: the pure helpers (prep, flagsOf, align, sim, ...)
(function (G) {
  if (G.TNTMem) { if (typeof module !== 'undefined' && module.exports) module.exports = G.TNTMem; return; }

  // ------------------------------------------------------------ texts (he / en / ru, the same keys)
  const TX = {
    he: {title: 'זיכרון תרגום', hint: 'שורות שכבר תורגמו נשמרות במכשיר ומשמשות שוב, כך שפחות שורות נשלחות ל-AI. שורה שתרגומה תלוי בדובר או בנמען (מין, פנייה) נשלחת ל-AI עם התרגום השמור כרמז.',
      on: 'שימוש בזיכרון התרגום', stat: '%e שורות בזיכרון · החודש: %d מהזיכרון, %a ל-AI (חיסכון משוער: %s טוקנים)', none: 'הזיכרון עדיין ריק',
      review: 'בדיקה תקופתית של הזיכרון ב-AI (במפתח שלכם, לכל היותר פעם ב-10 סרטונים)', clear: 'ניקוי הזיכרון', clear2: 'ללחוץ שוב לניקוי', cleared: 'הזיכרון נוקה'},
    en: {title: 'Translation memory', hint: 'Lines that were already translated are kept on this device and used again, so fewer lines go to the AI. A line whose translation depends on the speaker or the listener (gender, form of address) goes to the AI with the saved translation as a hint.',
      on: 'Use the translation memory', stat: '%e lines in memory · this month: %d from memory, %a to the AI (about %s tokens saved)', none: 'The memory is still empty',
      review: 'Periodic AI check of the memory (with your key, at most once every 10 videos)', clear: 'Clear the memory', clear2: 'Press again to clear', cleared: 'The memory was cleared'},
    ru: {title: 'Память переводов', hint: 'Уже переведённые строки хранятся на устройстве и используются снова, поэтому в ИИ уходит меньше строк. Строка, перевод которой зависит от говорящего или собеседника (род, обращение), уходит в ИИ с сохранённым переводом как подсказкой.',
      on: 'Использовать память переводов', stat: 'Строк в памяти: %e · за месяц: из памяти %d, в ИИ %a (сэкономлено около %s токенов)', none: 'Память пока пуста',
      review: 'Периодическая проверка памяти ИИ (вашим ключом, не чаще раза в 10 видео)', clear: 'Очистить память', clear2: 'Нажмите ещё раз для очистки', cleared: 'Память очищена'},
  };

  // ------------------------------------------------------------ pure helpers
  const LETTER = 'A-Za-z0-9\\u00C0-\\u024F\\u0370-\\u03FF\\u0400-\\u04FF\\u0590-\\u05FF\\u0600-\\u06FF\\u0E00-\\u0E7F\\u3040-\\u30FF\\u3400-\\u9FFF\\uAC00-\\uD7AF';
  // (no lookbehind: Safari before 16.4 refuses it and the whole file would not load in the iOS app)
  const TOK_RX = new RegExp('(^|[\\s.?!"])(-)(?=\\s*[^\\s-])|\u266a|[' + LETTER + "]+(?:'[" + LETTER + ']+)*', 'g');
  const TAG_ONE = /<\/?[a-z][^>]*>|\{\\[^}]*\}|\u27e6\d+\u27e7/gi;
  const COMMON = new Set(('The This That These Those What When Where Why How Who Whom Whose Which You Your Yes No Not And But Or So If Okay Hey Well ' +
    'Come Look Please Thank Thanks Sorry Wait Stop Let Get Don Can Could Would Should Are Was Were Will Just Now Then There Here Good Oh God ' +
    'Mom Dad Mum Sir Mr Mrs Ms Miss Dr Doctor Mister Captain Hello Bye Right Maybe Really Nothing Everything Someone Something Nobody Everyone ' +
    'Listen Tell Take Give Go Run Help Fine Sure Exactly Great Hi Damn Seriously Wow Whoa Yeah Yep Nope Cool Nice Perfect Shit Fuck Jesus Christ ' +
    'Hell Again Enough Quiet Hurry Careful Watch Never Always Ready Done Wrong True Excuse Goodbye Morning Night Honey Baby Sweetie Dude Man Guys ' +
    'Anyway Actually Huh Uh Um Ah Ow Ouch Shh Hmm Is Do Does Did Have Has Had It Its We They He She Him Her His Them Our My Me All One Two ' +
    'Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December ' +
    'English Hebrew Russian American God\'s Lord Mommy Daddy Grandma Grandpa King Queen Prince Princess President General Officer Detective Agent Professor').split(' '));
  // English words that make the Hebrew / Russian translation depend on the speaker (1), the listener (2), a group (p)
  const W1 = new Set(["i", "i'm", 'im', "i've", "i'll", "i'd", 'me', 'my', 'mine', 'myself']);
  const W2 = new Set(['you', "you're", 'youre', "you've", "you'll", "you'd", 'your', 'yours', 'yourself', 'yourselves', 'ya', "y'all", 'yall', 'u', 'thee', 'thou']);
  const WP = new Set(['we', "we're", "we've", "we'll", "we'd", 'us', 'our', 'ours', 'ourselves', 'they', "they're", "they've", "they'll", "they'd", 'them', 'their', 'theirs', 'themselves']);
  // the start of an imperative (the listener's gender in Hebrew: תיכנס / תיכנסי / תיכנסו)
  const IMP = new Set(("go come get look listen wait stop let let's lets tell give take put leave run help hold keep stay sit stand move shut open close bring call " +
    "try be have do make say see watch turn pick drop calm hurry follow check show trust forget remember think believe relax breathe enjoy eat drink sleep kill " +
    "shoot fire push pull grab catch throw find answer ask read write sign touch talk speak hang send pay wake pass hand clean wash dress fix save start finish " +
    "kiss marry promise swear forgive guess imagine meet join knock lock unlock mind behave hush shush cut lie get back use follow consider admit hide sing dance " +
    "drive park walk jump climb duck freeze hands don't dont never shut").split(' '));
  const LEAD = new Set(['oh', 'ah', 'hey', 'okay', 'ok', 'well', 'so', 'now', 'please', 'just', 'yes', 'yeah', 'no', 'and', 'but', 'then', 'alright', 'all', 'right', 'look', 'listen', 'man', 'dude', 'guys', 'honey', 'baby', 'sir', "ma'am", 'mom', 'dad', '{n}']);
  // fixed expressions whose Hebrew / Russian has no gender (keys without the end mark)
  const NEUTRAL = new Set(['thank you', 'thank you very much', 'thank you so much', 'thanks', 'see you', 'see you later', 'see you tomorrow', 'see you soon',
    'excuse me', 'nice to meet you', 'bless you', 'god bless you', 'oh my god', 'my god', 'oh my gosh', 'thank god', 'my pleasure', 'after you']);
  const GEN = new Set('he ar ru uk be pl cs sk fr es it pt ro bg sr hr'.split(' '));
  const EN_STOP = /\b(the|you|i|to|a|is|it|what|and|of|that|in|me|this|we|my|your|don't|it's|i'm|have|be|are|do|not|no|yes|he|she)\b/i;
  const L2 = (x) => String(x || '').toLowerCase().replace(/^iw$/, 'he').slice(0, 2);
  const plainOf = (raw) => String(raw == null ? '' : raw).replace(TAG_ONE, ' ');
  // the tags of a line wrap the whole line (or there are none): only then a stored line can stand in for it
  function tagsWhole(raw) {
    const s = String(raw == null ? '' : raw);
    const inner = s.replace(/^(\s*(<[^>]+>|\{\\[^}]*\}))+/, '').replace(/((<[^>]+>|\{\\[^}]*\})\s*)+$/, '');
    return !/<[^>]+>|\{\\[^}]*\}|\u27e6\d+\u27e7/.test(inner);
  }
  function retag(orig, text) {
    const s = String(orig == null ? '' : orig);
    const hm = /^(\s*(<[^>]+>|\{\\[^}]*\}))+/.exec(s), head = hm ? hm[0] : '';
    const tm = /((<[^>]+>|\{\\[^}]*\})\s*)+$/.exec(s.slice(head.length)), tail = tm ? tm[0] : '';
    return head.trim() + String(text == null ? '' : text) + tail.trim();
  }
  // one source line -> {key, toks, names, nums, end, words, flags, whole}
  function prep(raw, src, known) {
    let x = plainOf(raw).replace(/[\u2018\u2019\u02bc\u0060\u00b4]/g, "'").replace(/[\u201c\u201d\u00ab\u00bb\u201e]/g, '"').replace(/\u2026/g, '...')
      .replace(/\r?\n|\u00b6/g, ' ').replace(/[\u0591-\u05C7]/g, '');
    if (x.normalize) x = x.normalize('NFKC');
    x = x.replace(/\s+/g, ' ').trim();
    const m = /([?!]+|\.{3,})["')\]\s]*$/.exec(x);
    const end = m ? (m[1].indexOf('?') >= 0 ? '?' : m[1].charAt(0) === '!' ? '!' : '\u2026') : '';
    const toks = [], names = [], nums = [];
    let words = 0, mm;
    TOK_RX.lastIndex = 0;
    while ((mm = TOK_RX.exec(x))) {
      if (mm[2] === '-') { toks.push('-'); continue; }
      const w = mm[0];
      if (w === '\u266a') { toks.push(w); continue; }
      words++;
      if (/^\d+$/.test(w)) { toks.push('{d}'); nums.push(w); continue; }
      const before = x.slice(0, mm.index).replace(/\s+$/, '');   // (a dash match never reaches here)
      const start = !before || /[.?!\u266a"-]$/.test(before);
      const cap = /^[A-Z][a-z]+(?:'[A-Za-z]+)?$/.test(w) && !COMMON.has(w);
      if (cap && (!start || (known && known(w)))) { toks.push('{n}'); names.push(w); continue; }
      toks.push(w.toLowerCase());
    }
    const key = toks.join(' ') + (end ? ' ' + end : '');
    return {key, toks, names, nums, end, words, flags: flagsOf(toks, src), whole: tagsWhole(raw)};
  }
  // the dependence of the translation on the scene ('' = none): 1 speaker, 2 listener, i imperative, p group, u unknown (not English)
  function flagsOf(toks, src) {
    if (L2(src) !== 'en') return toks.some((t) => t !== '-' && t !== '\u266a' && t !== '{d}') ? 'u' : '';
    const words = toks.filter((t) => t !== '-' && t !== '\u266a');
    if (NEUTRAL.has(words.join(' '))) return '';
    let f = '';
    for (const t of words) {
      if (W1.has(t) && f.indexOf('1') < 0) f += '1';
      if (W2.has(t) && f.indexOf('2') < 0) f += '2';
      if (WP.has(t) && f.indexOf('p') < 0) f += 'p';
    }
    // an imperative at the start of a speaker's part (after "oh", "please", a name...)
    let seg = true;
    for (const t of toks) {
      if (t === '-') { seg = true; continue; }
      if (!seg || t === '\u266a') continue;
      if (LEAD.has(t)) continue;
      if (IMP.has(t) && f.indexOf('i') < 0) f += 'i';
      seg = false;
    }
    return f;
  }
  // the source language when the caller does not know it: English when its common words are there
  function guessSrc(lines) {
    let en = 0, n = 0;
    for (const l of lines) { const p = plainOf(l); if (!/[A-Za-z]{2}/.test(p)) continue; n++; if (EN_STOP.test(p)) en++; }
    return n && en / n >= 0.3 ? 'en' : 'und';
  }
  // a translation -> its words (for "is it the same translation?")
  const tnorm = (t) => String(t == null ? '' : t).replace(TAG_ONE, ' ').replace(/[\u0591-\u05C7]/g, '').toLowerCase()
    .replace(new RegExp('[^' + LETTER + '{}]+', 'g'), ' ').trim();
  function sim(a, b) {                                     // word Jaccard of two translations, 0..1
    const A = new Set(tnorm(a).split(' ').filter(Boolean)), B = new Set(tnorm(b).split(' ').filter(Boolean));
    if (!A.size && !B.size) return 1;
    let i = 0; A.forEach((w) => { if (B.has(w)) i++; });
    return i / (A.size + B.size - i);
  }
  function tokRatio(a, b) {                                // 1 - token edit distance / longer length
    const n = a.length, m = b.length;
    if (!n || !m) return 0;
    let prev = new Array(m + 1), cur = new Array(m + 1);
    for (let j = 0; j <= m; j++) prev[j] = j;
    for (let i = 1; i <= n; i++) {
      cur[0] = i;
      for (let j = 1; j <= m; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      const t = prev; prev = cur; cur = t;
    }
    return 1 - prev[m] / Math.max(n, m);
  }
  // sentences of a line (for the assembly of a line from stored sentences): [{text, sep}]
  function sentences(raw) {
    const s = plainOf(raw).replace(/\r?\n/g, '\n');
    const out = [];
    const rx = /[^.?!\u2026\n]+(?:[.?!\u2026]+["')\]]*|$)/g;
    let m, last = 0;
    while ((m = rx.exec(s))) {
      if (!m[0]) { rx.lastIndex++; continue; }
      const sep = s.slice(last, m.index);
      if (m[0].trim()) out.push({text: m[0].trim(), sep: /\n/.test(sep) ? '\n' : out.length ? ' ' : ''});
      last = m.index + m[0].length;
    }
    return out;
  }
  // numbers and names of the source -> slots in the translation ({D1}, {N1}); a slot only when found exactly once
  function slotOf(P, t, nm) {
    let tt = String(t), ld = null, ln = null;
    const pg = [];
    if (P.nums.length) {
      const uniq = new Set(P.nums).size === P.nums.length;
      const rxs = P.nums.map((d) => new RegExp('(^|[^0-9])' + d + '(?![0-9])', 'g'));
      if (uniq && rxs.every((rx) => (tt.match(rx) || []).length === 1)) rxs.forEach((rx, k) => { tt = tt.replace(rx, '$1{D' + (k + 1) + '}'); });
      else ld = P.nums.slice();
    }
    if (P.names.length) {
      const rend = P.names.map((w) => { const r = nm ? nm(w) : null; return r && r.t ? r : {t: w, g: r ? r.g : ''}; });
      const uniq = new Set(rend.map((r) => r.t)).size === rend.length;
      const count = (r) => tt.split(r.t).length - 1;
      if (uniq && rend.every((r) => r.t.length > 1 && count(r) === 1)) rend.forEach((r, k) => { tt = tt.replace(r.t, '{N' + (k + 1) + '}'); pg.push(r.g || ''); });
      else ln = P.names.map((w) => w.toLowerCase());
    }
    return {t: tt, ld, ln, pg};
  }
  // a stored variant -> the text for this line, or null when a slot cannot be filled safely
  function render(v, P, nm, loose) {
    let t = v.t;
    if (P.nums.length) {
      if (v.ld) { if (v.ld.join(',') !== P.nums.join(',')) return null; }       // other numbers: not even a hint
      else t = t.replace(/\{D(\d+)\}/g, (m, k) => (P.nums[k - 1] != null ? P.nums[k - 1] : m));
    }
    if (P.names.length) {
      if (v.ln) { if (v.ln.join(',') !== P.names.map((w) => w.toLowerCase()).join(',')) return null; }   // another person: no hint
      else {
        for (let k = 0; k < P.names.length; k++) {
          const r = nm ? nm(P.names[k]) : null;
          if (!loose && (!r || !r.t || !r.g || !v.pg || v.pg[k] !== r.g)) return null;     // the name's gender decides verbs
          t = t.split('{N' + (k + 1) + '}').join(r && r.t ? r.t : P.names[k]);
        }
      }
    }
    return /\{[DN]\d+\}/.test(t) ? (loose ? t.replace(/\{[DN]\d+\}/g, '') : null) : t;
  }
  // bilingual alignment: a checked target-language subtitle and a source-language subtitle of the same video, matched by
  // time (a constant offset, and a 25 / 23.976 frame-rate stretch, are found first) -> [{s, t}] strong 1:1 pairs only
  function align(tc, sc, o) {
    o = o || {};
    const keep = (c) => c && c.end > c.start && plainOf(c.text).trim() && !/^\s*[[(][^\])]*[\])]\s*$/.test(plainOf(c.text)) && !/^[\s\u266a#*]*$/.test(plainOf(c.text));
    const T = (tc || []).filter(keep), S = (sc || []).filter(keep);
    const res = {pairs: [], quality: 0, offset: 0, scale: 1};
    if (T.length < 20 || S.length < 20) return res;
    const iou = (a, b, off, sc2) => { const s0 = b.start * sc2 + off, e0 = b.end * sc2 + off; const ov = Math.min(a.end, e0) - Math.max(a.start, s0); return ov <= 0 ? 0 : ov / (Math.max(a.end, e0) - Math.min(a.start, s0)); };
    let best = null;
    for (const scale of [1, 25 / 23.976, 23.976 / 25]) {
      const hist = new Map();
      for (const a of T) for (const b of S) {
        const d = a.start - b.start * scale;
        if (Math.abs(d) > 60) continue;
        const k = Math.round(d * 4);
        hist.set(k, (hist.get(k) || 0) + 1);
      }
      const tops = Array.from(hist.entries()).sort((x, y) => y[1] - x[1]).slice(0, 3);
      for (const [k] of tops) {
        const off = k / 4;
        let hit = 0;
        let j = 0;
        for (const a of T) {
          while (j < S.length && S[j].end * scale + off < a.start) j++;
          for (let q = j; q < S.length && S[q].start * scale + off < a.end; q++) if (iou(a, S[q], off, scale) >= 0.6) { hit++; break; }
        }
        if (!best || hit > best.hit) best = {hit, off, scale};
      }
    }
    if (!best) return res;
    res.offset = best.off; res.scale = best.scale;
    res.quality = best.hit / Math.min(T.length, S.length);
    if (res.quality < (o.minQuality || 0.6) || best.hit < 20) return res;
    // 1:1 mutual best matches
    const bestOf = (a, list, f) => { let bi = -1, bv = 0; list.forEach((b, i) => { const v = f(a, b); if (v > bv) { bv = v; bi = i; } }); return [bi, bv]; };
    const near = (a) => S.filter((b) => b.start * best.scale + best.off < a.end + 1 && b.end * best.scale + best.off > a.start - 1);
    const tscript = o.dst === 'he' ? /[\u05d0-\u05ea]/ : o.dst === 'ru' ? /[\u0400-\u04ff]/ : null;
    for (const a of T) {
      const cand = near(a);
      const [bi, bv] = bestOf(a, cand, (x, y) => iou(x, y, best.off, best.scale));
      if (bi < 0 || bv < 0.6) continue;
      const b = cand[bi];
      const back = T.filter((x) => x.start < b.end * best.scale + best.off + 1 && x.end > b.start * best.scale + best.off - 1);
      const [ai] = bestOf(b, back, (x, y) => iou(y, x, best.off, best.scale));
      if (back[ai] !== a) continue;
      const t = plainOf(a.text).replace(/\s+/g, ' ').trim(), s = plainOf(b.text).replace(/\s+/g, ' ').trim();
      const r = t.length / Math.max(1, s.length);
      if (r < 0.35 || r > 1.8 || s.length > 200 || t.length > 200) continue;
      if (tscript && !tscript.test(t)) continue;
      if (/[A-Za-z]{4,}/.test(t.replace(/\b[A-Z][a-z]+\b/g, '')) && o.dst === 'he') continue;   // English left in the translation
      if (!/[A-Za-z]/.test(s)) continue;
      res.pairs.push({s: plainOf(b.text).trim(), t: plainOf(a.text).trim()});
    }
    return res;
  }

  const PLAN0 = {v: 1, directMin: 0.72, fuzzyMin: 0.75, hintOn: true, splitOn: true, minObsShort: 2, probeRate: 0.08, budgetMs: 300,
    trust: {exact: 1, split: 0.92, slot: 0.92}, ema: {hint: null, exact: null, split: null, slot: null}, n: {hint: 0, exact: 0, split: 0, slot: 0, corr: 0, videos: 0}};
  const BASE = {us: 0.95, hu: 0.8, rv: 0.85};
  const LV_BASE = [0, 0.55, 0.7, 0.8];
  // independent sightings of a translation: distinct titles, one for all untitled ones, the probes that agreed, and one
  // more once the same title gave it again twice (a line repeated in a film, translated the same way each time)
  const obsOf = (v) => (v.ts ? v.ts.length : 0) + (v.u0 ? 1 : 0) + (v.ok || 0) + ((v.c || 0) >= (v.ts ? v.ts.length : 0) + (v.u0 ? 1 : 0) + 2 ? 1 : 0);
  function vconf(v) {
    const base = BASE[v.src] || LV_BASE[Math.max(0, Math.min(3, v.lv | 0))] || 0;
    const obs = Math.min(6, obsOf(v));
    return Math.max(0, (1 - Math.pow(1 - base * (v.sub ? 0.9 : 1), Math.max(1, obs))) * Math.pow(0.5, v.bad || 0));
  }
  const hash = (s) => { let h = 0x811c9dc5; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); };

  // ------------------------------------------------------------ one store
  function create(opts) {
    opts = opts || {};
    const now = opts.now || (() => Date.now());
    const rand = opts.rand || Math.random;
    const MAX_E = opts.maxEntries || 50000, MAX_B = opts.maxBytes || 20e6;
    const ents = new Map();                 // id -> entry
    const post = new Map();                 // pair -> Map(token -> [id])
    const gloss = new Map();                // name (lower) -> {n, t: {spelling: count}, g}
    const served = new Map();               // id -> {vi text, kind}  (this page: corrections of what was reused)
    let plan = JSON.parse(JSON.stringify(PLAN0));
    let bytes = 0, removed = 0, loaded = false, loading = null, db = null, flushT = 0, evictAt = 0, reviewBusy = false;
    const dirty = new Set(), gone = new Set();
    let metaDirty = false;
    const total = {lines: 0, direct: 0, split: 0, hint: 0, api: 0, probe: 0, probeOk: 0, corr: 0, saved: 0, learned: 0, harvested: 0};
    const session = Object.assign({}, total);
    const subs = [];
    const cfgGet = (k) => {
      if (opts.cfg) return opts.cfg(k);
      const T = G.TN;
      if (!T || !T.settings) return '';
      let v = '';
      try { v = T.settings.get(k, ''); } catch (e) { v = ''; }
      if (v === '' || v == null) { try { v = ((T.settings.synced && T.settings.synced()) || {})[k]; } catch (e) { v = ''; } }
      return v == null ? '' : String(v);
    };
    const cfgSet = (k, v) => { if (opts.cfgSet) return opts.cfgSet(k, v); try { G.TN.settings.set(k, v); } catch (e) { /* no settings */ } };
    const sizeOf = (e) => 160 + 2 * (e.s.length + e.k.length + e.v.reduce((a, v) => a + v.t.length + 40, 0));
    const bump = (k, n) => { total[k] += n; session[k] += n; metaDirty = true; };

    // ---- the index
    function index(e) {
      let pm = post.get(e.p);
      if (!pm) post.set(e.p, (pm = new Map()));
      for (const w of new Set(e.k.split(' '))) {
        if (w === '?' || w === '!' || w === '\u2026') continue;
        const l = pm.get(w);
        if (l) l.push(e.id); else pm.set(w, [e.id]);
      }
    }
    function put(e) {
      const old = ents.get(e.id);
      if (old) bytes -= old.sz || 0;
      e.sz = sizeOf(e); bytes += e.sz;
      ents.set(e.id, e);
      if (!old) index(e);
      dirty.add(e.id); gone.delete(e.id);
      later();
    }
    function drop(id) {
      const e = ents.get(id);
      if (!e) return;
      bytes -= e.sz || 0; ents.delete(id); dirty.delete(id); gone.add(id); removed++;
    }
    function reindex() {
      post.clear(); removed = 0;
      ents.forEach((e) => index(e));
    }
    function evict() {
      if (ents.size <= MAX_E && bytes <= MAX_B) return;
      const t = now();
      if (t - evictAt < 2000 && ents.size <= MAX_E * 1.2) return;
      evictAt = t;
      const score = (e) => {
        const c = Math.max.apply(null, e.v.map(vconf).concat([0]));
        return (0.3 + c) * Math.log2(2 + (e.h || 0) + e.v.length) * Math.exp(-(t - (e.u || e.c || t)) / (90 * 86400000));
      };
      const list = Array.from(ents.values()).map((e) => [score(e), e.id]).sort((a, b) => a[0] - b[0]);
      let i = 0;
      while (i < list.length && (ents.size > MAX_E * 0.9 || bytes > MAX_B * 0.9)) drop(list[i++][1]);
      if (removed > ents.size * 0.2) reindex();
      later();
    }

    // ---- persistence (IndexedDB; memory only when missing / blocked)
    const req = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    function openDb(name, make) {
      return new Promise((ok) => {
        try {
          const idb = opts.idb === false ? null : (opts.idb || G.indexedDB);
          if (!idb) { ok(null); return; }
          const r = make ? idb.open(name, 1) : idb.open(name);
          r.onupgradeneeded = () => {
            if (!make) { try { r.transaction.abort(); } catch (e) { /* the db is not created */ } return; }   // never create someone else's db
            for (const s of ['e', 'm']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, {keyPath: s === 'e' ? 'id' : 'k'});
          };
          r.onsuccess = () => ok(r.result);
          r.onerror = () => ok(null);
          r.onblocked = () => ok(null);
        } catch (e) { ok(null); }
      });
    }
    async function getAll(d, store) {
      if (!d) return [];
      try { return (await req(d.transaction(store, 'readonly').objectStore(store).getAll())) || []; } catch (e) { return []; }
    }
    function later() { if (!flushT && db) flushT = setTimeout(flush, 1500); }
    function flush() {
      flushT = 0;
      if (!db) { dirty.clear(); gone.clear(); return Promise.resolve(); }
      const rows = Array.from(dirty).map((id) => ents.get(id)).filter(Boolean), del = Array.from(gone);
      dirty.clear(); gone.clear();
      const meta = metaDirty ? [{k: 'plan', v: plan}, {k: 'total', v: total}, {k: 'gloss', v: Array.from(gloss.entries()).slice(-3000)}] : [];
      metaDirty = false;
      return new Promise((ok) => {
        try {
          const tx = db.transaction(['e', 'm'], 'readwrite'), es = tx.objectStore('e'), ms = tx.objectStore('m');
          for (const r of rows) { const o = Object.assign({}, r); delete o.sz; es.put(o); }
          for (const id of del) es.delete(id);
          for (const m of meta) ms.put(m);
          tx.oncomplete = ok; tx.onerror = ok; tx.onabort = ok;
        } catch (e) { ok(); }
      });
    }
    // the 7.0 library (tmlib.js, IndexedDB tn_tmlib) once: its AI lines are good entries to start from
    async function importOld() {
      const d = await openDb('tn_tmlib', false);
      if (!d) return 0;
      let n = 0;
      try {
        if (d.objectStoreNames.contains('tm')) {
          const rows = await getAll(d, 'tm');
          n = addMany(rows.filter((r) => r && r.s && r.t && (Number(r.lv) || 0) >= 1).map((r) => ({s: r.s, t: r.t, src: r.src, dst: r.dst, sg: r.sg, ag: r.ag, ti: r.ti, level: Number(r.lv) || 1, kind: 'ai'})));
        }
      } catch (e) { /* none */ }
      try { d.close(); } catch (e) { /* none */ }
      return n;
    }
    function ready() {
      if (loading) return loading;
      loading = (async () => {
        db = await openDb('tn_tmem', true);
        const meta = {};
        for (const m of await getAll(db, 'm')) meta[m.k] = m.v;
        if (meta.plan && meta.plan.v === PLAN0.v) plan = Object.assign(JSON.parse(JSON.stringify(PLAN0)), meta.plan);
        if (meta.total) Object.assign(total, meta.total);
        if (Array.isArray(meta.gloss)) for (const [k, v] of meta.gloss) if (k && v) gloss.set(k, v);
        for (const r of await getAll(db, 'e')) { if (r && r.id && r.k && Array.isArray(r.v)) { r.sz = sizeOf(r); bytes += r.sz; ents.set(r.id, r); index(r); } }
        loaded = true;
        if (db && !meta.imp) {
          await importOld();
          try { const tx = db.transaction('m', 'readwrite'); tx.objectStore('m').put({k: 'imp', v: 1}); } catch (e) { /* next time */ }
        }
        evict();
      })();
      return loading;
    }

    // ---- learning
    const pairOf = (src, dst) => L2(src || 'und') + '>' + L2(dst || 'he');
    // the names of a call: the title's glossary first (aictx Context), then the global one; gender from the cast
    function namesFor(context) {
      const cg = (context && context.gloss) || {}, cast = (context && context.meta && context.meta.cast) || [];
      const g0 = {};
      for (const c of cast) {
        const g = {1: 'f', 2: 'm', f: 'f', m: 'm'}[c && c.gender] || '';
        if (!g) continue;
        for (const v of [c.character, c.name]) String(v || '').split(/[\s/,.()"-]+/).forEach((w) => { if (/^[A-Z][a-z]+$/.test(w) && !g0[w]) g0[w] = g; });
      }
      return (w) => {
        const gl = gloss.get(String(w).toLowerCase());
        let best = '';
        if (gl && gl.t) { let bn = 0; for (const k of Object.keys(gl.t)) if (gl.t[k] > bn) { bn = gl.t[k]; best = k; } }
        const t = cg[w] || best;
        const g = g0[w] || (gl && gl.g) || '';
        return t || g ? {t, g} : null;
      };
    }
    function learnGloss(context) {
      const cg = context && context.gloss;
      if (!cg || typeof cg !== 'object') return;
      const nm = namesFor(context);
      for (const k of Object.keys(cg).slice(0, 80)) {
        const v = String(cg[k] || '').trim();
        if (!/^[A-Z][a-z]+(?: [A-Z][a-z]+)?$/.test(k) || !v) continue;
        const key = k.toLowerCase(), o = gloss.get(key) || {n: k, t: {}, g: ''};
        if (!o.t[v]) { o.t[v] = 1; metaDirty = true; }
        const r = nm(k);
        if (r && r.g && !o.g) { o.g = r.g; metaDirty = true; }
        gloss.delete(key); gloss.set(key, o);
        if (gloss.size > 3000) gloss.delete(gloss.keys().next().value);
      }
    }
    // one (source, translation) pair -> the store; returns the entry or null
    function addOne(x, nm) {
      const s = String(x.s == null ? '' : x.s), t0 = plainOf(x.t).replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim();
      if (!s.trim() || !t0 || s.length > 400 || t0.length > 400) return null;
      const src = L2(x.src) && L2(x.src) !== 'au' ? L2(x.src) : guessSrc([s]);
      const P = prep(s, src, nm ? (w) => !!nm(w) : null);
      if (!P.words || P.key.length > 300) return null;
      if (tnorm(t0) === tnorm(s) && /[A-Za-z]{2}/.test(s)) return null;          // an echo of the source is no translation
      const p = pairOf(src, x.dst), id = p + '\u0001' + P.key, t = now();
      const e = ents.get(id) || {id, p, k: P.key, s: plainOf(s).trim(), f: P.flags, v: [], h: 0, c: t, u: t};
      const sl = slotOf(P, t0, nm);
      const kind = x.kind === 'hu' || x.kind === 'us' || x.kind === 'rv' ? x.kind : 'ai';
      const sg = /^[mfp]$/.test(x.sg) ? x.sg : '', ag = /^[mfp]$/.test(x.ag) ? x.ag : '';
      const ti = x.ti ? hash(x.ti) : '';
      const tn = tnorm(sl.t);
      let v = e.v.find((y) => tnorm(y.t) === tn && (y.sg || '') === sg && (y.ag || '') === ag);
      // a correction: this page served another translation of the same line (same speaker / listener), now replaced
      const sv = served.get(id);
      if (sv && (Number(x.level) || 0) >= 2 && kind === 'ai' && sim(sv.t, sl.t) < 0.6 && (!sg || !sv.sg || sv.sg === sg) && (!ag || !sv.ag || sv.ag === ag)) {
        const old = e.v.find((y) => y.t === sv.t);
        if (old) old.bad = (old.bad || 0) + 1;
        served.delete(id);
        onCorrection(sv.kind);
      }
      if (!v) {
        v = {t: sl.t, src: kind, lv: Math.max(0, Math.min(3, Number(x.level) || 1)), ts: [], u0: 0, ok: 0, bad: 0};
        if (sg) v.sg = sg;
        if (ag) v.ag = ag;
        if (sl.ld) v.ld = sl.ld;
        if (sl.ln) v.ln = sl.ln;
        if (sl.pg.length) v.pg = sl.pg;
        if (x.sub) v.sub = 1;
        e.v.push(v);
      } else {
        v.lv = Math.max(v.lv, Math.min(3, Number(x.level) || 1));
        if ((BASE[kind] || 0) > (BASE[v.src] || 0)) v.src = kind;
        if (x.sub && !v.sub) { /* a whole line stays the stronger evidence */ } else if (!x.sub) delete v.sub;
      }
      if (ti) { if (v.ts.indexOf(ti) < 0) { v.ts.push(ti); if (v.ts.length > 6) v.ts.shift(); } } else v.u0 = 1;
      v.c = Math.min(50, (v.c || 0) + 1);
      if (ti) v.ti = ti;
      if (e.v.length > 4) { e.v.sort((a, b) => vconf(b) - vconf(a)); e.v.length = 4; }
      e.u = t;
      put(e);
      return e;
    }
    function addMany(list, nm) {
      let n = 0;
      for (const x of list || []) {
        if (!x) continue;
        if (addOne(x, nm)) n++;
        // the sentences of a longer line, when the translation has as many in the same order
        const a = sentences(x.s), b = sentences(x.t);
        if (a.length >= 2 && a.length === b.length && a.length <= 4) {
          a.forEach((sa, k) => {
            const r = b[k].text.length / Math.max(1, sa.text.length);
            if (r > 0.3 && r < 2.2) addOne(Object.assign({}, x, {s: sa.text, t: b[k].text, sub: 1}), nm);
          });
        }
      }
      bump('learned', n);
      evict();
      return n;
    }
    async function learn(list, o) {
      if (!enabled()) return 0;
      await ready();
      o = o || {};
      if (o.context) learnGloss(o.context);
      return addMany(Array.isArray(list) ? list : [list], namesFor(o.context));
    }

    // ---- the plan: real-time tuning from what happened
    const ema = (old, x, a) => (old == null ? x : old + (a || 0.1) * (x - old));
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    function onHint(uptake) {
      plan.ema.hint = ema(plan.ema.hint, uptake); plan.n.hint++;
      if (plan.n.hint % 20 === 0) {
        if (plan.ema.hint < 0.3) plan.fuzzyMin = clamp(plan.fuzzyMin + 0.02, 0.66, 0.92);
        else if (plan.ema.hint > 0.6) plan.fuzzyMin = clamp(plan.fuzzyMin - 0.01, 0.66, 0.92);
      }
      metaDirty = true;
    }
    function onProbe(kind, agree) {
      const k = plan.trust[kind] != null ? kind : 'exact';
      // (a prior of 0.9: one early disagreement does not stop the reuse of the whole store)
      plan.ema[k] = ema(plan.ema[k] == null ? 0.9 : plan.ema[k], agree ? 1 : 0, 0.15); plan.n[k]++;
      if (plan.n[k] >= 8) {
        plan.trust[k] = clamp(plan.ema[k] * 1.08, 0.5, 1.05);
        if (plan.ema[k] < 0.85) plan.directMin = clamp(plan.directMin + 0.02, 0.6, 0.95);
        else if (plan.ema[k] > 0.95 && plan.n[k] >= 30) plan.directMin = clamp(plan.directMin - 0.005, 0.6, 0.95);
        if (k === 'split') plan.splitOn = plan.ema.split >= 0.7;
      }
      // check more while the store is not trusted, less once it is
      const all = ['exact', 'split', 'slot'].map((x) => plan.ema[x]).filter((x) => x != null);
      const avg = all.length ? all.reduce((a, b) => a + b, 0) / all.length : 0.5;
      plan.probeRate = clamp(0.2 - 0.17 * avg, 0.03, 0.2);
      metaDirty = true;
    }
    function onCorrection(kind) {
      const k = plan.trust[kind] != null ? kind : 'exact';
      plan.trust[k] = clamp(plan.trust[k] * 0.97, 0.5, 1.05);
      plan.directMin = clamp(plan.directMin + 0.01, 0.6, 0.95);
      plan.n.corr++;
      bump('corr', 1);
    }

    // ---- lookup
    function fits(e, v, q) {
      if (!GEN.has(q.dst)) return true;                   // English and other targets without gendered verbs
      const f = e.f || '';
      if (f.indexOf('u') >= 0) return !!(q.ti && v.ts && v.ts.indexOf(q.ti) >= 0 && (v.sg || '') === (q.sg || '') && (v.ag || '') === (q.ag || ''));
      if (f.indexOf('1') >= 0 && !(q.sg && v.sg === q.sg) && !(e.inv && e.inv.indexOf('1') >= 0)) return false;
      if ((f.indexOf('2') >= 0 || f.indexOf('i') >= 0) && !(q.ag && v.ag === q.ag) && !(e.inv && e.inv.indexOf('2') >= 0)) return false;
      if (f.indexOf('p') >= 0 && !(q.ti && v.ts && v.ts.indexOf(q.ti) >= 0)) return false;
      return true;
    }
    // a speaker-dependent line whose stored translations are the same for a man and a woman (Hebrew past tense:
    // "I did it" = עשיתי את זה) is learned to be safe for both
    function invariance(e) {
      let inv = '';
      for (const [dim, key] of [['1', 'sg'], ['2', 'ag']]) {
        const by = {};
        for (const v of e.v) if (v[key] === 'm' || v[key] === 'f') (by[tnorm(v.t)] = by[tnorm(v.t)] || new Set()).add(v[key]);
        const keys = Object.keys(by);
        if (keys.length === 1 && by[keys[0]].size === 2) inv += dim;
      }
      e.inv = inv;
      return inv;
    }
    // one line -> {kind: 'exact'|'slot', text, conf, level} | {hint, score} | null
    function decide(e, P, q, nm) {
      if (e.f && /[12]/.test(e.f)) invariance(e);
      const pool = e.v.filter((v) => fits(e, v, q));
      const byConf = e.v.slice().sort((a, b) => vconf(b) - vconf(a));
      const hintOf = (v, score) => { const h = v ? render(v, P, nm, true) : null; return h ? {hint: h, score} : null; };
      if (!pool.length) return hintOf(byConf[0], 1);
      const groups = new Map();
      let sum = 0;
      for (const v of pool) {
        const c = vconf(v), k = tnorm(v.t);
        sum += c;
        const g = groups.get(k) || {c: 0, obs: 0, vs: []};
        g.c += c; g.obs += obsOf(v); g.vs.push(v);
        groups.set(k, g);
      }
      const dom = Array.from(groups.values()).sort((a, b) => b.c - a.c)[0];
      const v = dom.vs.find((x) => q.ti && x.ts && x.ts.indexOf(q.ti) >= 0) || dom.vs.sort((a, b) => vconf(b) - vconf(a))[0];
      if (!sum || dom.c / sum < 0.75) return hintOf(v, 1);                  // the same line was translated in different ways
      if (P.words <= 2 && dom.obs < plan.minObsShort) return hintOf(v, 1);  // a short line: seen twice before it is trusted
      const kind = v.ln || !P.names.length ? 'exact' : 'slot';
      const conf = Math.min(1, 1 - dom.vs.reduce((a, x) => a * (1 - vconf(x)), 1)) * (plan.trust[kind] || 1);
      if (conf < plan.directMin) return hintOf(v, 1);
      const text = render(v, P, nm, false);
      if (text == null) return hintOf(v, 1);
      return {kind, text, conf, level: v.src === 'hu' || v.src === 'us' || v.src === 'rv' ? Math.max(2, v.lv) : v.lv, eid: e.id, v};
    }
    function fuzzy(P, q, nm) {
      const pm = post.get(q.pair);
      if (!pm || !plan.hintOn) return null;
      const words = Array.from(new Set(P.toks)).map((w) => [w, pm.get(w)]).filter((x) => x[1] && x[1].length).sort((a, b) => a[1].length - b[1].length);
      const use = words.filter((x) => x[1].length <= 4000).slice(0, 3);
      if (!use.length) return null;
      const cnt = new Map();
      for (const [, l] of use) for (let j = l.length - 1, k = 0; j >= 0 && k < 3000; j--, k++) cnt.set(l[j], (cnt.get(l[j]) || 0) + 1);
      const cands = Array.from(cnt.entries()).sort((a, b) => b[1] - a[1]).slice(0, 40);
      let best = null, bs = 0;
      for (const [id] of cands) {
        const e = ents.get(id);
        if (!e) continue;
        const kt = e.k.split(' ');
        if (Math.abs(kt.length - P.toks.length) > Math.max(2, P.toks.length * 0.4)) continue;
        const r = tokRatio(P.toks, kt.filter((w) => w !== '?' && w !== '!' && w !== '\u2026'));
        if (r > bs) { bs = r; best = e; }
      }
      if (!best || bs < plan.fuzzyMin) return null;
      const v = best.v.slice().sort((a, b) => vconf(b) - vconf(a))[0];
      const h = v ? render(v, P, nm, true) : null;
      return h ? {hint: h, score: Math.round(bs * 100) / 100, eid: best.id} : null;
    }
    function lookOne(raw, q, nm) {
      const P = prep(raw, q.src, (w) => !!nm(w));
      if (!P.words) return {P, r: null};
      const e = ents.get(q.pair + '\u0001' + P.key);
      if (e) { e.u = now(); return {P, r: decide(e, P, q, nm)}; }
      return {P, r: null};
    }
    async function prepare(lines, dst, o) {
      o = o || {};
      const t0 = now();
      const list = (lines || []).map((x) => String(x == null ? '' : x));
      const plan1 = {n: list.length, direct: new Map(), hint: new Array(list.length).fill(''), hintScore: [], probe: new Set(), note: '', ms: 0, ok: false,
        dst: L2(dst), src: '', ti: '', tags: o.tags || null, level: o.level || 1, context: o.context || null, kinds: {}};
      if (!enabled() || !list.length) return plan1;
      const src = L2(o.src) && L2(o.src) !== 'au' ? L2(o.src) : guessSrc(list);
      const tiRaw = o.titleId || (o.context && o.context.key) || '';
      plan1.src = src; plan1.ti = tiRaw; plan1.lines = list;
      // the store is read once per page; a batch never waits for it longer than the budget (it learns all the same)
      const budget = o.budgetMs != null ? o.budgetMs : plan.budgetMs;
      if (!loaded) { await Promise.race([ready(), new Promise((r) => setTimeout(r, budget))]); if (!loaded) return plan1; }
      plan1.ok = true;
      if (o.context) learnGloss(o.context);
      const nm = namesFor(o.context);
      const base = {pair: pairOf(src, dst), dst: L2(dst), src, ti: tiRaw ? hash(tiRaw) : ''};
      const usedNames = new Set();
      list.forEach((raw, i) => {
        const tg = (o.tags && o.tags[i]) || {};
        const q = Object.assign({}, base, {sg: /^[mfp]$/.test(tg.sg) ? tg.sg : '', ag: /^[mfp]$/.test(tg.ag) ? tg.ag : ''});
        const {P, r} = lookOne(raw, q, nm);
        P.names.forEach((w) => usedNames.add(w));
        if (r && r.text != null && P.whole) { plan1.direct.set(i, r); return; }
        // the line as sentences, each one from the store
        if (plan.splitOn && P.whole && P.words >= 4) {
          const parts = sentences(raw);
          if (parts.length >= 2 && parts.length <= 4) {
            const got = parts.map((p) => lookOne(p.text, q, nm).r);
            if (got.every((g) => g && g.text != null)) {
              const conf = Math.min.apply(null, got.map((g) => g.conf)) * plan.trust.split;
              if (conf >= plan.directMin) {
                plan1.direct.set(i, {kind: 'split', text: got.map((g, k) => parts[k].sep + g.text).join('').trim(), conf, level: Math.min.apply(null, got.map((g) => g.level)), parts: got});
                return;
              }
            }
          }
        }
        if (r && r.hint) { plan1.hint[i] = r.hint; plan1.hintScore[i] = r.score; return; }
        if (P.words >= 3) { const f = fuzzy(P, q, nm); if (f) { plan1.hint[i] = f.hint; plan1.hintScore[i] = f.score; } }
      });
      // probes: a few lines that could come from the store go to the AI with the rest (only when a call goes out anyway)
      if (o.probe !== false && plan1.direct.size && plan1.direct.size < list.length) {
        const cap = Math.max(1, Math.floor(list.length * 0.1));
        for (const i of Array.from(plan1.direct.keys())) {
          if (plan1.probe.size >= cap) break;
          // the probe goes with the stored translation as its hint: the AI keeps it when it fits this line and scene,
          // and rewrites it when it does not (a paraphrase of a good line is not counted against the store)
          if (rand() < plan.probeRate) { plan1.probe.add(i); plan1.hint[i] = plan1.direct.get(i).text; }
        }
        plan1.probe.forEach((i) => { plan1.kinds[i] = plan1.direct.get(i); plan1.direct.delete(i); });
      }
      plan1.direct.forEach((d) => { if (d.eid) served.set(d.eid, {t: d.v.t, kind: d.kind, sg: d.v.sg, ag: d.v.ag}); else if (d.parts) d.parts.forEach((p) => p.eid && served.set(p.eid, {t: p.v.t, kind: 'split', sg: p.v.sg, ag: p.v.ag})); });
      // names this batch uses that the title's glossary lacks: their spelling from other titles, for the prompt
      const cg = (o.context && o.context.gloss) || {};
      const extra = [];
      usedNames.forEach((w) => { if (cg[w]) return; const r = nm(w); if (r && r.t) extra.push(w + ' = ' + r.t + (r.g === 'f' ? ' (woman)' : r.g === 'm' ? ' (man)' : '')); });
      if (extra.length) plan1.note = 'NAMES FROM EARLIER TITLES - do not translate (use these spellings when they fit)\n' + extra.slice(0, 20).join('; ');
      plan1.ms = now() - t0;
      return plan1;
    }
    // after the AI answered: hint uptake, probes, learning, the month's numbers
    function done(p, out, o) {
      o = o || {};
      if (!p || !p.ok) { if (p && out && o.learn !== false && enabled()) learnFrom(p, out, o); return; }
      const lines = p.n;
      let hint = 0, api = 0, saved = 0, probe = 0, probeOk = 0, split = 0;
      for (let i = 0; i < lines; i++) {
        const d = p.direct.get(i);
        if (d) { saved += Math.ceil(String(d.text).length / 2.5) + 12; if (d.kind === 'split') split++; continue; }
        const x = out && out[i];
        api++;
        if (p.probe.has(i) && x != null) {
          const d0 = p.kinds[i], ok = sim(x, d0.text) >= 0.6;
          probe++; if (ok) probeOk++;
          onProbe(d0.kind, ok);
          const vs = d0.parts ? d0.parts.map((q) => q.v) : [d0.v];
          for (const v of vs) { if (!v) continue; if (ok) v.ok = (v.ok || 0) + 1; else v.bad = (v.bad || 0) + 1; }
          if (d0.eid && ents.has(d0.eid)) put(ents.get(d0.eid));
        } else if (p.hint[i] && x != null) {
          hint++;
          onHint(sim(x, p.hint[i]));
        }
      }
      if (lines && api === 0) saved += 300;                 // a whole call avoided (the user message around the lines)
      const direct = lines - api;
      bump('lines', lines); bump('direct', direct); bump('split', split); bump('hint', hint); bump('api', api); bump('probe', probe); bump('probeOk', probeOk); bump('saved', saved);
      const U = G.TNAIUSAGE;
      if (U && typeof U.tm === 'function') { try { U.tm({direct, hint, api, probe, saved}); } catch (e) { /* the meter */ } }
      if (o.learn !== false) learnFrom(p, out, o);
      later();
      emit();
    }
    function learnFrom(p, out, o) {
      if (!out || !p.src) return;
      const lv = o.level != null ? o.level : p.level;
      if (!(lv >= 1)) return;
      const list = [];
      for (let i = 0; i < p.n; i++) {
        const x = out[i];
        if (x == null || p.direct.has(i)) continue;
        const tg = (p.tags && p.tags[i]) || {};
        list.push({t: x, i, sg: tg.sg, ag: tg.ag});
      }
      const srcLines = p.lines;
      if (!list.length || !srcLines) return;
      learn(list.map((x) => ({s: srcLines[x.i], t: x.t, src: p.src, dst: p.dst, ti: p.ti, sg: x.sg, ag: x.ag, level: lv, kind: 'ai'})), {context: p.context}).catch(() => 0);
    }

    // ---- bilingual harvest
    async function harvest(tc, sc, o) {
      o = o || {};
      if (!enabled()) return {pairs: 0, quality: 0};
      const T = G.TNSrt;
      const cl = (list, lang) => {
        if (!T || !T.audit) return list;
        const au = T.audit(list, {lang});
        if (!au.ok) return null;                              // never from a subtitle the check rejected
        const bad = new Set(au.bad.filter((b) => b.why !== 'overlap' && b.why !== 'long').map((b) => b.i));
        return list.filter((c, i) => !bad.has(i));
      };
      const a = cl(tc || [], o.dst || 'he'), b = cl(sc || [], o.src || 'en');
      if (!a || !b) return {pairs: 0, quality: 0, rejected: true};
      const r = align(a, b, {dst: L2(o.dst || 'he')});
      if (!r.pairs.length) return {pairs: 0, quality: r.quality, offset: r.offset, scale: r.scale};
      const n = await learn(r.pairs.map((x) => ({s: x.s, t: x.t, src: o.src || 'en', dst: o.dst || 'he', ti: o.ti || '', level: 2, kind: 'hu'})));
      bump('harvested', n);
      return {pairs: n, quality: r.quality, offset: r.offset, scale: r.scale};
    }
    const harvested = new Set();
    // a checked subtitle in the viewer's language is on screen; an English subtitle of the same video from a free source
    // (no download quota: yify, the free OpenSubtitles mirror) is read later, in idle time, and the two are aligned
    function harvestFrom(o) {
      try {
        if (!enabled() || !o || !Array.isArray(o.cues) || o.cues.length < 20) return false;
        const lang = L2(o.lang);
        const key = String(o.titleId || '') + '|' + lang;
        if (!o.titleId || harvested.has(key)) return false;
        const en = (o.list || []).find((x) => x && L2(x.lang) === 'en' && (x.source === 'yify' || x.source === 'osfree' || x.free === true) && typeof x.fetchVtt === 'function');
        if (!en || lang === 'en') return false;
        harvested.add(key);
        setTimeout(async () => {
          try {
            const T = G.TNSrt;
            if (!T || !T.parse) return;
            const other = T.parse(await en.fetchVtt());
            await harvest(o.cues, other, {src: 'en', dst: lang, ti: o.titleId});
          } catch (e) { /* best effort */ }
        }, o.delayMs != null ? o.delayMs : 20000);
        return true;
      } catch (e) { return false; }
    }

    // ---- the optional AI check of the store (off by default: it spends the viewer's quota)
    async function review(o) {
      o = o || {};
      const A = o.ai || G.TNAI;
      if (reviewBusy || !A || typeof A.polishLines !== 'function' || !(A.keys && A.keys().any)) return {checked: 0};
      if (!o.force && cfgGet('tm_review') !== '1') return {checked: 0};
      if (!o.force && plan.n.videos - (plan.n.reviewAt || 0) < 10) return {checked: 0};
      await ready();
      reviewBusy = true;
      try {
        const pick = Array.from(ents.values()).filter((e) => (e.h || 0) > 0 || e.v.some((v) => !v.ok)).map((e) => [e, e.v.slice().sort((a, b) => vconf(b) - vconf(a))[0]])
          .filter((x) => x[1] && !x[1].ok && !/[{]/.test(x[1].t) && /^en>/.test(x[0].p)).sort((a, b) => (b[0].h || 0) - (a[0].h || 0)).slice(0, o.max || 30);
        if (!pick.length) return {checked: 0};
        const dst = pick[0][0].p.split('>')[1];
        const same = pick.filter((x) => x[0].p.split('>')[1] === dst);
        const res = await A.polishLines(same.map(([e, v]) => ({src: e.s, out: v.t})), dst, 'check', {});
        let fixed = 0;
        same.forEach(([e, v], i) => {
          if (res.changed[i] != null) { v.bad = (v.bad || 0) + 1; addOne({s: e.s, t: res.changed[i], src: e.p.split('>')[0], dst, level: 2, kind: 'rv', sg: v.sg, ag: v.ag}); fixed++; }
          else v.ok = (v.ok || 0) + 1;
          put(e);
        });
        plan.n.reviewAt = plan.n.videos; metaDirty = true; later();
        return {checked: same.length, fixed};
      } catch (e) { return {checked: 0, error: String((e && e.code) || e)}; }
      finally { reviewBusy = false; }
    }
    // one video finished (the player / engine says so): counts toward the review schedule
    function videoDone() {
      plan.n.videos++; metaDirty = true; later();
      if (cfgGet('tm_review') === '1') setTimeout(() => { review().catch(() => {}); }, 60000);
    }

    // ---- the rest
    function enabled() { return cfgGet('tm_on') !== '0'; }
    function setEnabled(on) { cfgSet('tm_on', on ? '' : '0'); emit(); }
    async function clear() {
      await ready();
      ents.clear(); post.clear(); gloss.clear(); served.clear(); dirty.clear(); gone.clear(); bytes = 0; removed = 0;
      plan = JSON.parse(JSON.stringify(PLAN0));
      for (const k of Object.keys(total)) total[k] = 0;
      for (const k of Object.keys(session)) session[k] = 0;
      if (db) {
        await new Promise((ok) => {
          try {
            const tx = db.transaction(['e', 'm'], 'readwrite');
            tx.objectStore('e').clear(); tx.objectStore('m').clear(); tx.objectStore('m').put({k: 'imp', v: 1});   // the old library is not read again
            tx.oncomplete = ok; tx.onerror = ok; tx.onabort = ok;
          } catch (e) { ok(); }
        });
      }
      emit();
    }
    function stats() {
      return {entries: ents.size, bytes, names: gloss.size, loaded, enabled: enabled(), plan: JSON.parse(JSON.stringify(plan)),
        session: Object.assign({}, session), total: Object.assign({}, total)};
    }
    function emit() { for (const f of subs.slice()) { try { f(stats()); } catch (e) { /* the UI */ } } }
    function on(fn) { subs.push(fn); return () => { const i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); }; }
    const uiLang = (l) => { l = L2(l || (G.TN && G.TN.lang && G.TN.lang()) || 'he'); return TX[l] ? l : 'en'; };
    function mountUi(el, o) {
      o = o || {};
      const D = G.document;
      if (!el || !D) return null;
      const tx = TX[uiLang(o.lang)];
      const box = D.createElement('div'); box.className = 'tm-ui';
      const h = D.createElement('h4'); h.textContent = tx.title;
      const p = D.createElement('p'); p.className = 'hint'; p.textContent = tx.hint;
      const sw = (label, get, set) => {
        const l = D.createElement('label'); l.className = 'sv_sw tm-sw';
        const c = D.createElement('input'); c.type = 'checkbox'; c.checked = get();
        c.onchange = () => { set(c.checked); paint(); };
        const s = D.createElement('span'); s.textContent = label;
        l.append(c, s);
        return l;
      };
      const st = D.createElement('p'); st.className = 'hint tm-stat'; st.dir = 'auto';
      const btn = D.createElement('button'); btn.type = 'button'; btn.className = 'btn ghost tm-clear'; btn.textContent = tx.clear;
      let armed = 0;
      btn.onclick = async () => {
        if (!armed) { armed = setTimeout(() => { armed = 0; btn.textContent = tx.clear; }, 4000); btn.textContent = tx.clear2; return; }
        clearTimeout(armed); armed = 0;
        await clear();
        btn.textContent = tx.clear; st.textContent = tx.cleared;
      };
      const paint = () => {
        const U = G.TNAIUSAGE, m = U && typeof U.tmMonth === 'function' ? U.tmMonth() : total;
        const fmtN = (x) => { try { return G.TN && G.TN.fmtNum ? G.TN.fmtNum(x) : Number(x).toLocaleString(); } catch (e) { return String(x); } };
        st.textContent = ents.size ? tx.stat.replace('%e', fmtN(ents.size) /* 11.10.0: digits in the app's language */).replace('%d', String(m.direct || 0)).replace('%a', String(m.api || 0))
          .replace('%s', fmtN(m.saved || 0)) : tx.none;
      };
      box.append(h, p, sw(tx.on, enabled, setEnabled), sw(tx.review, () => cfgGet('tm_review') === '1', (v) => cfgSet('tm_review', v ? '1' : '')), st, btn);
      el.append(box);
      // 11.15: the helper Worker's row (cloud hearing / translation / the shared library: its library code) right under
      // the memory, from subengine.js (loaded here when the page has not loaded the AI engine yet)
      if (o.worker !== false) {
        const wk = D.createElement('div'); wk.className = 'wk-box';
        el.append(wk);
        const T = G.TN, mount = () => { const W = G.TNSubEngine && G.TNSubEngine.worker; if (W && typeof W.mountUi === 'function') W.mountUi(wk, {lang: o.lang}); };
        if (G.TNSubEngine) mount();
        else if (T && typeof T.loadScript === 'function') { try { Promise.resolve(T.loadScript('subengine.js')).then(mount, () => null); } catch (e) { /* no row */ } }
      }
      paint();
      ready().then(paint).catch(() => {});
      return box;
    }
    return {enabled, setEnabled, ready, prepare, done, learn, harvest, harvestFrom, review, videoDone, stats, plan: () => JSON.parse(JSON.stringify(plan)),
      clear, on, mountUi, retag, flush: () => flush(), _ents: ents, TX};
  }

  const core = {prep, flagsOf, guessSrc, tnorm, sim, tokRatio, sentences, slotOf, render, align, retag, tagsWhole, vconf, PLAN0, GEN};
  const def = create({});
  const API = Object.assign({create, core}, def);
  G.TNTMem = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof self !== 'undefined' ? self : globalThis);
