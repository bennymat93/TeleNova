'use strict';
// node src/qa/web/t_linkeval.js - 7.0.2: the link-filter eval harness (design_linkfilter, design_rd B9).
// Runs the labelled corpus (src/qa/web/linkeval/corpus.json, recorded probe answers) through the real rules and
// fails when:
//   - false-hide rate > 0      a working link hidden costs the viewer the film; every rule that can hide must be
//                              backed by evidence, so the corpus' good rows (proxies, pack sizes, film names with
//                              "error"/"wait"/"limit", opaque CORS) must all stay visible. Zero, not a percentage.
//   - false-show rate > 10%    a stand-in shown is caught later by the player (loadedmetadata hold, playedWhy), so a
//                              small leak is tolerated; 10% leaves room for one rule kept soft on purpose per 10 bad.
//   - first-screen verdicts > 1500 ms (simulated): 6 RD rows on recorded latencies, with the account index, the
//                              3+2 pools and the fake clock of web/rdv.js.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const V = require('../../../web/rdv.js');
const S = require('../../../web/sources.js');
const DIR = path.join(__dirname, 'linkeval');
const corpus = JSON.parse(fs.readFileSync(path.join(DIR, 'corpus.json'), 'utf8'));
const timing = JSON.parse(fs.readFileSync(path.join(DIR, 'rd_timing.json'), 'utf8'));
const MAX_FALSE_HIDE = 0, MAX_FALSE_SHOW = 0.10, MAX_FIRST_MS = 1500;

let good = 0, bad = 0, fh = [], fs_ = [];
function score(id, label, hidden) {
  if (label === 'good') { good++; if (hidden) fh.push(id); } else { bad++; if (!hidden) fs_.push(id); }
}
corpus.p2.forEach((c) => score('p2:' + c.id, c.label, !!V.p2Verdict(c.p).hide));
corpus.ph.forEach((c) => score('ph:' + c.id, c.label, !!S.placeholderWhy(c.o)));
// 7.0.2 fix: production-path cases (placeholderWhy is what hides rows; p2Verdict has no production caller)
//  - a good film named with a PH word and no known size (chunked reply) is NOT a placeholder
//  - an account-level stand-in (RD limits / a stale token) is 'account': never remembered as bad, never hides
[
  {id: 'wait-until-dark-nosize', label: 'good', o: {url: 'https://cdn.test/videos/Wait.Until.Dark.1967.mp4', final: 'https://cdn.test/videos/Wait.Until.Dark.1967.mp4', size: 0}},
  {id: 'error-film-big', label: 'good', o: {url: 'https://cdn.test/videos/Trial.and.Error.2021.mp4', size: 2e9}},
].forEach((c) => score('prod:' + c.id, c.label, !!S.placeholderWhy(c.o)));
{
  const lim = S.placeholderWhy({url: 'https://torrentio.strem.fun/resolve/realdebrid/K/' + 'a'.repeat(40) + '/null/0/a.mkv', final: 'https://torrentio.strem.fun/videos/limits_exceeded_v2.mp4', size: 3e6, want: 2e9});
  const acc = S.placeholderWhy({url: 'https://torrentio.strem.fun/resolve/realdebrid/K/x', final: 'https://torrentio.strem.fun/videos/failed_access_v2.mp4', size: 3e6});
  assert.strictEqual(lim, 'account', 'limits_exceeded is an account state, not the link');
  assert.strictEqual(acc, 'account', 'failed_access is an account state, not the link');
  assert.deepStrictEqual(S.preflightOutcome(206, 'account'), {}, 'preflight: an account stand-in is unknown, not bad');
  assert.strictEqual(S.preOutcome({status: 0, why: 'account'}).state, 'unknown', 'probe: an account stand-in does not hide the row');
  assert.ok(S.placeholderWhy({url: 'https://torrentio.strem.fun/resolve/realdebrid/K/x', final: 'https://torrentio.strem.fun/videos/failed_infringement_v2.mp4', size: 3e6}) === 'placeholder', 'a real stand-in is still a placeholder');
}
const fhr = fh.length / Math.max(1, good), fsr = fs_.length / Math.max(1, bad);
console.log('linkeval: %d good, %d bad; false-hide %s (%s), false-show %s (%s)', good, bad, (fhr * 100).toFixed(1) + '%', fh.join(',') || '-', (fsr * 100).toFixed(1) + '%', fs_.join(',') || '-');
assert.ok(fhr <= MAX_FALSE_HIDE, 'false-hide over the threshold: ' + fh.join(', '));
assert.ok(fsr <= MAX_FALSE_SHOW, 'false-show over the threshold: ' + fs_.join(', '));

// ---------------------------------------------------------------- first-screen verdict time (simulated)
(async () => {
  let clock = 0;
  const lat = (p) => /torrents\?/.test(p) ? timing.index : /addMagnet/.test(p) ? timing.addMagnet : /selectFiles/.test(p) ? timing.selectFiles : /unrestrict/.test(p) ? timing.unrestrict : timing.info;
  const hashes = [];
  for (let i = 0; i < timing.rows; i++) hashes.push((i + 1).toString(16).repeat(40));
  const account = hashes.slice(0, timing.inAccount).map((h, i) => ({id: 'OWN' + i, hash: h, status: 'downloaded'}));
  const added = {};
  // concurrency is real: each call resolves when the fake clock reaches its end time
  const waiting = [];
  const wake = () => { waiting.sort((a, b) => a.at - b.at); const w = waiting.shift(); if (w) { clock = Math.max(clock, w.at); w.res(); } };
  const delay = (ms) => new Promise((res) => { waiting.push({at: clock + ms, res}); });
  const api = async (p, o) => {
    await delay(lat(p));
    if (/torrents\?/.test(p)) return account;
    if (/addMagnet/.test(p)) { const id = 'N' + Object.keys(added).length; added[id] = 'waiting_files_selection'; return {id}; }
    const m = /info\/(.+)$/.exec(p);
    if (m) return added[m[1]] ? {status: added[m[1]], files: [{id: 1, path: '/a.mkv', bytes: 2e9, selected: added[m[1]] === 'downloaded' ? 1 : 0}], links: added[m[1]] === 'downloaded' ? ['L'] : []} : {status: 'downloaded', files: [{id: 1, path: '/a.mkv', selected: 1}], links: ['L']};
    const s = /selectFiles\/(.+)$/.exec(p);
    if (s) { added[s[1]] = 'downloaded'; return {}; }
    return {};
  };
  const eng = V.create({api, now: () => clock, sleep: delay});
  let last = 0, seen = 0;
  const run = eng.verify(hashes.map((h) => ({url: 'https://torrentio.strem.fun/resolve/realdebrid/K/' + h + '/null/0/a.mkv', cached: true})), {allowAdd: true, onVerdict: () => { seen++; last = clock; }});
  let done = false;
  run.then(() => { done = true; });
  for (let i = 0; i < 500 && !done; i++) { await new Promise((r) => setImmediate(r)); wake(); }
  assert.ok(done, 'simulation finished');
  assert.strictEqual(seen, timing.rows, 'every first-screen row got a verdict');
  console.log('linkeval: first-screen verdicts for %d RD rows in %d ms (simulated, limit %d)', seen, last, MAX_FIRST_MS);
  assert.ok(last <= MAX_FIRST_MS, 'first-screen verdict time ' + last + ' ms > ' + MAX_FIRST_MS);
  // 7.0.2 fix: the PRODUCTION background path (rdvKick: no allowAdd) - account list only, never an add / select;
  // the rows not in the account come back 'unknown' at once (not stored, not hidden)
  {
    const log = [];
    const eng2 = V.create({api: async (p) => { log.push(p); if (/^\/torrents\?/.test(p)) return []; return {}; }, now: () => 0, sleep: async () => {}});
    const vs = [];
    await eng2.verify(hashes.map((h) => ({url: 'https://torrentio.strem.fun/resolve/realdebrid/K/' + h + '/null/0/a.mkv', cached: true})), {onVerdict: (row, r) => vs.push(r.v)});
    assert.ok(!log.some((p) => /addMagnet|selectFiles/.test(p)), 'production background verify never adds a magnet');
    assert.ok(vs.length > 0 && vs.every((v) => v === 'unknown'), 'rows not in the account: unknown (' + vs.join(',') + ')');
    console.log('linkeval: production background path: %d rows, %d RD calls, no adds', vs.length, log.length);
  }
  console.log('t_linkeval OK');
})().catch((e) => { console.error('FAIL t_linkeval:', e && e.stack || e); process.exit(1); });
