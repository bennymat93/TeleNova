'use strict';
// V9 (4טז): wires the intro layers for one playing episode (self.TNIntroWire.run). Owner rule 03/12: a button only when
// the detection is certain; every layer marks its segments sure / not sure and skipintro shows only the sure ones.
//   order: 1. shared store (TNIntroStore: another device / an earlier run found it)  2. intro DB (TNIntroDB, exact
//   episode match; off until its terms are confirmed)  3. audio fingerprint (TNIntroFP): the first minutes of this
//   episode and of episode N-1 / N+1 (N-2 / N+2 if needed) of the same season, read through TNAudioFetch; sure only when
//   >= 2 other episodes confirm the same intro within 1 s. Sure results are cached locally and put in the shared store.
//   Recap / end credits come only from chapters and the intro DB (a fingerprint cannot tell them apart safely).
// o: {skip (TNSkip.attach handle), series, season, ep, tmdb?, src, mime?, title?, duration?, neighbor(ep) -> Promise<{src, mime?} | null>,
//     AF, FP, DB?, store?, ac?, deps?, get, set, signal?}
// ES2019.
(function (root) {
  async function run(o) {
    if (!o || !o.skip || !o.series || o.ep == null) return {why: 'args'};
    const season = o.season == null ? 1 : o.season, key = o.series + ':' + season, ek = key + ':' + o.ep;
    const ST = o.store || root.TNIntroStore, DB = o.DB || root.TNIntroDB, FP = o.FP || root.TNIntroFP;
    const live = () => !(o.signal && o.signal.aborted);
    const give = (list, why) => { const sure = (list || []).filter((g) => g && g.sure === true); if (sure.length && live()) o.skip.addSegments(sure); return {segs: sure, why}; };
    // 1. shared store
    if (ST && typeof ST.get === 'function') {
      try { const g = await ST.get(ek, {signal: o.signal}); if (g && g.sure) return give([g], 'store'); } catch (e) { /* offline */ }   // 11.13.0: stopped with the episode
    }
    // 2. intro DB (exact episode)
    if (DB && typeof DB.lookup === 'function' && o.tmdb) {
      const list = await DB.lookup(o.tmdb, season, o.ep, {duration: o.duration, signal: o.signal});
      if (list && list.length) {
        const intro = list.filter((g) => g.kind === 'intro')[0];
        if (intro && ST && ST.put) { try { ST.put(ek, intro); } catch (e) { /* not shared */ } }
        return give(list, 'introdb');
      }
    }
    // 3. fingerprint: this episode + neighbours until 2 others are stored
    if (!FP || !o.AF || !o.src || !o.get || !o.set) return {segs: [], why: 'nofp'};
    const cur = await FP.headHashes({src: o.src, mime: o.mime, title: o.title, AF: o.AF, ac: o.ac, deps: o.deps, signal: o.signal});
    if (!cur.hs || !live()) return {segs: [], why: cur.why || 'abort'};
    const stored = () => (((o.get('introfp', {}) || {})[key]) || []).filter((e) => e.ep !== o.ep).map((e) => e.ep);
    const tries = [o.ep - 1, o.ep + 1, o.ep - 2, o.ep + 2].filter((n) => n >= 1);
    for (let i = 0; i < tries.length && stored().length < 2 && live(); i++) {
      if (stored().indexOf(tries[i]) >= 0 || typeof o.neighbor !== 'function') continue;
      let nb = null; try { nb = await o.neighbor(tries[i]); } catch (e) { nb = null; }
      if (!nb || !nb.src) continue;
      const h = await FP.headHashes({src: nb.src, mime: nb.mime, AF: o.AF, ac: o.ac, deps: o.deps, signal: o.signal});
      if (h.hs) FP.store(o.get, o.set, key, tries[i], h.hs);
    }
    if (!live()) return {segs: [], why: 'abort'};
    const m = FP.against(o.get, key, o.ep, cur.hs);
    FP.store(o.get, o.set, key, o.ep, cur.hs);
    if (!m) return {segs: [], why: 'nomatch'};
    const seg = FP.toSeg(m, cur.pcm, cur.sr);
    if (!seg.sure) return {segs: [], why: 'unsure', seg};
    if (ST && ST.put) { try { ST.put(ek, seg); } catch (e) { /* not shared */ } }
    return give([seg], 'fp');
  }
  const api = {run};
  root.TNIntroWire = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
