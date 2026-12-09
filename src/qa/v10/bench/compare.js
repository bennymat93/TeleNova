'use strict';
// V10 link benchmark: two result files side by side, row by row (the rows both have).
//
//   node src/qa/v10/bench/compare.js <before.json> <after.json> [--tol 15] [--ms 30] [--md]
//   git show HEAD:src/qa/v10/bench/baseline.json > %TEMP%\v1.json  &&  node compare.js %TEMP%\v1.json baseline.json
//
// A row is "same" when: ok count, failure reasons, RD calls and deletes are equal, and each median (resolve, first
// 128 KB, first frame) differs by no more than --tol percent or --ms milliseconds (whichever allows more: the numbers
// are timers on one PC, a few ms move from run to run). "faster" / "slower" = a median outside that band.
// Exit code 1 when a shared row differs in anything but being faster.
const fs = require('fs');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? (process.argv[i + 1] && !/^--/.test(process.argv[i + 1]) ? process.argv[i + 1] : true) : d; };
const TOL = +arg('tol', 15) / 100, MS = +arg('ms', 30);

function compare(a, b, tol, ms) {
  const A = {}, out = [];
  (a.scenarios || []).forEach((r) => { A[r.id] = r; });
  for (const y of b.scenarios || []) {
    const x = A[y.id];
    if (!x) { out.push({id: y.id, verdict: 'new'}); continue; }
    const diff = [];
    let slower = false, faster = false;
    if (x.ok !== y.ok || x.n !== y.n) diff.push('ok ' + x.ok + '/' + x.n + ' -> ' + y.ok + '/' + y.n);
    if (JSON.stringify(Object.keys(x.reasons || {}).sort()) !== JSON.stringify(Object.keys(y.reasons || {}).sort())) diff.push('reasons ' + Object.keys(x.reasons || {}).join(',') + ' -> ' + Object.keys(y.reasons || {}).join(','));
    if ((x.rdCalls || 0) !== (y.rdCalls || 0)) diff.push('RD calls ' + x.rdCalls + ' -> ' + y.rdCalls);
    if ((x.rdDeleted || 0) !== (y.rdDeleted || 0)) diff.push('RD deletes ' + (x.rdDeleted || 0) + ' -> ' + (y.rdDeleted || 0));
    if (x.orphans && y.orphans && x.orphans.median !== y.orphans.median) diff.push('orphans ' + x.orphans.median + ' -> ' + y.orphans.median);
    const cols = {};
    for (const k of ['resolve', 'first128k', 'firstFrame']) {
      const p = x[k] && x[k].median, q = y[k] && y[k].median;
      cols[k] = [p == null ? null : p, q == null ? null : q];
      if (p == null && q == null) continue;
      if (p == null || q == null) { diff.push(k + ' ' + p + ' -> ' + q); continue; }
      const band = Math.max(ms, p * tol);
      if (q - p > band) { slower = true; diff.push(k + ' ' + p + ' -> ' + q); } else if (p - q > band) { faster = true; diff.push(k + ' ' + p + ' -> ' + q); }
    }
    const timingOnly = diff.every((d) => /^(resolve|first128k|firstFrame) \d+ -> \d+$/.test(d));
    out.push({id: y.id, verdict: !diff.length ? 'same' : timingOnly && !slower ? 'faster' : timingOnly && !faster ? 'slower' : 'different', diff, cols});
  }
  const B = {};
  (b.scenarios || []).forEach((r) => { B[r.id] = 1; });
  (a.scenarios || []).forEach((r) => { if (!B[r.id]) out.push({id: r.id, verdict: 'gone'}); });
  return out;
}
module.exports = {compare};

if (require.main === module) {
  const [fa, fb] = process.argv.slice(2).filter((x) => /\.json$/i.test(x));
  if (!fa || !fb) { console.log('usage: node compare.js <before.json> <after.json> [--tol 15] [--ms 30] [--md]'); process.exit(2); }
  const rows = compare(JSON.parse(fs.readFileSync(fa, 'utf8')), JSON.parse(fs.readFileSync(fb, 'utf8')), TOL, MS);
  const f = (c) => (c ? (c[0] == null ? '-' : c[0]) + ' -> ' + (c[1] == null ? '-' : c[1]) : '');
  const md = !!arg('md', false);
  if (md) console.log('| scenario | verdict | resolve | first 128 KB | first frame | other |\n|---|---|---|---|---|---|');
  rows.forEach((r) => {
    const other = (r.diff || []).filter((d) => !/^(resolve|first128k|firstFrame) /.test(d)).join('; ');
    if (md) console.log('| ' + [r.id, r.verdict, r.cols ? f(r.cols.resolve) : '', r.cols ? f(r.cols.first128k) : '', r.cols ? f(r.cols.firstFrame) : '', other].join(' | ') + ' |');
    else console.log((r.id + ' '.repeat(32)).slice(0, 32) + (r.verdict + ' '.repeat(10)).slice(0, 10) + (r.diff && r.diff.length ? r.diff.join('; ') : ''));
  });
  const n = (v) => rows.filter((r) => r.verdict === v).length;
  console.log((md ? '\n' : '') + 'same ' + n('same') + ', faster ' + n('faster') + ', slower ' + n('slower') + ', different ' + n('different') + ', new ' + n('new') + ', gone ' + n('gone') +
    ' (band: ' + Math.round(TOL * 100) + ' % or ' + MS + ' ms)');
  process.exit(n('slower') || n('different') || n('gone') ? 1 : 0);
}
