'use strict';
// 6.7.1: what the translator knows about the title - the same for Claude and Gemini (twin of aictx.py in Kodi).
// A Context keeps the last 15 (source, translation) pairs and a glossary of names already decided for this title /
// series (localStorage "ai_gloss:<key>", so a series keeps its spelling between episodes); block() is the
// "CONTEXT - do not translate" part of the user message - never the system block, which stays the same for every
// call so it can be cached.
// API (self.TNAICTX; require()-able in node): new Context(meta, glossKey) .add(src[], out[]) .learn(name, spelled)
//   .setSheet([{spk, name, g}]) .setScene(text, nowMs?) (V7.0: at most every 10 min)
//   .block() -> string ('' when there is nothing to say); meta: {title, year, genre, episode, cast: [{character|name, gender}]}
(function (G) {
  if (G.TNAICTX) { if (typeof module !== 'undefined' && module.exports) module.exports = G.TNAICTX; return; }
  const PAIRS = 15, MAX_GLOSS = 60;
  const HEB_WORD = /[א-ת][א-ת'"׳-]+/g;
  const COMMON = new Set(('The This That What When Where Why How Who You Your Yes No Not And But Okay Hey Well Come Look Please ' +
    'Thank Thanks Sorry Wait Stop Let Get Don Can Are Was Were Will Just Now Then There Here Good Oh God ' +
    'Mom Dad Sir Mr Mrs Ms Miss Dr Doctor Mister Captain Hello Bye Right Come Maybe Really Nothing ' +
    'Everything Someone Something Nobody Everyone Listen Tell Take Give Go Run Help Fine Sure ' +
    'Exactly Great Hi Damn Seriously Absolutely Definitely Totally Wow Whoa Yeah Yep Nope Cool Nice Perfect Shit Fuck ' +
    'Jesus Christ Hell Indeed Of Course Again Enough Quiet Hurry Careful Watch Never Always Ready Done Agreed Correct ' +
    'Wrong True Excuse Goodbye Morning Night Cheers Congratulations Welcome Honey Baby Sweetie Dude Man Guys Anyway ' +
    'Obviously Probably Actually Literally Basically Honestly Unbelievable Incredible Amazing Awesome Ok Huh Uh Um ' +
    'Ah Aha Ow Ouch Shh Hmm Gosh Bravo').split(' '));
  // capitalised words in the middle of a line ("I told Walter that"): those are names, not sentence starts
  const midCaps = (s) => (String(s).match(/[a-z,;:'’] ([A-Z][a-z]+)/g) || []).map((x) => x.split(' ').pop());
  const clean = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n || 200);
  const store = {
    get(k) { try { return JSON.parse(G.localStorage.getItem(k) || 'null'); } catch (e) { return null; } },
    set(k, v) { try { G.localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode / full */ } },
  };

  class Context {
    constructor(meta, glossKey) {
      this.meta = Object.assign({}, meta || {});
      this.pairs = [];
      this.key = glossKey ? 'ai_gloss:' + String(glossKey).replace(/[^\w.-]/g, '_').slice(0, 60) : '';
      const g = this.key ? store.get(this.key) : null;
      this.gloss = g && typeof g === 'object' ? g : {};
    }
    // one batch done: remember the pairs; a line that is only a name ("Walter!") translated as one or two Hebrew
    // words teaches the spelling of that name (nothing is guessed from longer lines)
    add(src, out) {
      // 6.7.1: a one-word line is learned as a name only when it is a cast name or appears capitalised mid-line
      // somewhere (this batch or the recent pairs); "Exactly." / "Great!" are not names
      const known = this.known || (this.known = new Set());
      for (const c of (this.meta.cast || [])) for (const v of [c && c.character, c && c.name]) {
        String(v || '').split(/[\s/,.()"-]+/).forEach((w) => { if (/^[A-Z][a-z]+$/.test(w)) known.add(w); });
      }
      (src || []).concat(this.pairs.map((p) => p[0])).forEach((s) => midCaps(s).forEach((w) => known.add(w)));
      (src || []).forEach((s0, i) => {
        const s = clean(s0), o = clean((out || [])[i]);
        if (!s || !o || s === o) return;
        this.pairs.push([s, o]);
        const m = /^[-\s]*([A-Z][a-z]+(?: [A-Z][a-z]+)?)[!?.,]*$/.exec(s);
        const h = o.match(HEB_WORD) || [];
        if (m && !COMMON.has(m[1].split(' ')[0]) && m[1].split(' ').every((w) => known.has(w)) && h.length >= 1 && h.length <= 2 && !(m[1] in this.gloss)) this.learn(m[1], h.join(' '));
      });
      if (this.pairs.length > PAIRS) this.pairs.splice(0, this.pairs.length - PAIRS);
    }
    learn(name, spelled) {
      if (!name || !spelled || Object.keys(this.gloss).length >= MAX_GLOSS) return;
      this.gloss[clean(name, 40)] = clean(spelled, 40);
      if (this.key) store.set(this.key, this.gloss);
    }
    // V7.0 (D5 block 2, addendum M "Context"): the character sheet Gemini builds from the voices ({spk, name, g}) and the
    // story so far. The story text changes at most every 10 minutes (each change invalidates the cached block).
    setSheet(chars) {
      const list = Array.isArray(chars) ? chars : [];
      this.sheet = this.sheet || {};
      for (const c of list) {
        if (!c || !c.spk) continue;
        const k = clean(c.spk, 24), old = this.sheet[k] || {};
        this.sheet[k] = {name: clean(c.name || old.name || '', 40), g: /^[mf]$/.test(c.g) ? c.g : (old.g || '?')};
      }
    }
    setScene(text, nowMs) {
      const t = nowMs == null ? Date.now() : nowMs;
      if (this.sceneAt && t - this.sceneAt < 600000) return false;
      this.scene = clean(text, 400); this.sceneAt = t;
      return true;
    }
    block() {
      const m = this.meta, out = [];
      const t = clean(m.title, 120);
      if (t) out.push('Title: ' + t + (m.year ? ' (' + clean(m.year, 4) + ')' : ''));
      if (m.genre) out.push('Genre: ' + clean(m.genre, 80));
      if (m.episode) out.push('Episode: ' + clean(m.episode, 80));
      const parts = [];
      for (const c of (m.cast || []).slice(0, 12)) {
        if (c && typeof c === 'object') {
          const g = {1: 'woman', 2: 'man', f: 'woman', m: 'man'}[c.gender] || '';
          const who = clean(c.character || c.name, 40);
          if (who) parts.push(who + (g ? ' (' + g + ')' : ''));
        } else if (c) parts.push(clean(c, 40));
      }
      if (parts.length) out.push('Characters: ' + parts.join('; '));
      const sh = Object.entries(this.sheet || {}).slice(0, 16)
        .map(([k, v]) => k + (v.name ? ' = ' + v.name : '') + (v.g === 'f' ? ' (woman)' : v.g === 'm' ? ' (man)' : ''));
      if (sh.length) out.push('Speakers heard: ' + sh.join('; '));
      if (this.scene) out.push('Story so far: ' + this.scene);
      const gl = Object.entries(this.gloss).slice(0, MAX_GLOSS);
      if (gl.length) out.push('Names already used: ' + gl.map(([k, v]) => k + ' = ' + v).join('; '));
      if (this.pairs.length) {
        out.push('Recent lines (source => translation):');
        for (const [s, o] of this.pairs.slice(-PAIRS)) out.push(s + ' => ' + o);
      }
      return out.length ? 'CONTEXT - do not translate\n' + out.join('\n') + '\nEND OF CONTEXT' : '';
    }
  }
  const X = {Context, PAIRS};
  G.TNAICTX = X;
  if (typeof module !== 'undefined' && module.exports) module.exports = X;
})(typeof self !== 'undefined' ? self : globalThis);
