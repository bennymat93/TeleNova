'use strict';
// node src/qa/web/t_v712.js - 7.1.2: an automatic move (fail-over / auto-play) never takes an uncached RD row; a click
// on one asks first (default No); a clear verified mark, "checking" only for pending rows. No network.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const V = require(path.join(WEB, 'rdv.js'));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const H = 'a'.repeat(40);
const tio = 'https://torrentio.strem.fun/resolve/realdebrid/TOKEN/' + H + '/null/0/M.mkv';

// pure autoOk
ok(V.autoOk({url: 'https://x/y.mp4', status: 'direct'}, null), 'a plain link is fine');
ok(!V.autoOk({hash: H, status: 'rd', rd: true}, null), 'uncached hash row: never automatic');
ok(!V.autoOk({url: tio, status: 'rd', label: '[RD download]'}, null), 'uncached RD url row: never automatic');
ok(V.autoOk({url: tio, status: 'rd'}, {v: 'ok'}), 'an RD ok verdict makes it automatic');
ok(V.autoOk({url: tio, status: 'rd', rdOk: true}, null), 'rdOk row is automatic');
ok(V.autoOk({url: tio, status: 'cached', label: '[RD+]'}, null), 'cached row with no verdict: automatic');
ok(!V.autoOk({url: tio, status: 'cached', label: '[RD+]'}, {v: 'unknown', why: 'pending'}), 'pre-check pending (not in account): never automatic');
ok(!V.autoOk({url: tio, status: 'cached', label: '[RD+]'}, {v: 'notcached'}), 'a hiding verdict: never automatic');
ok(V.autoOk({url: tio, status: 'cached', label: '[RD+]'}, {v: 'temp'}), 'a temp verdict keeps a cached row');
ok(!V.autoOk(null, null), 'no row');

// sources.js wiring
const S = fs.readFileSync(path.join(WEB, 'sources.js'), 'utf8');
ok(/const ok = \(x\) => [^\n]*&& rdAuto\(x\);/.test(S), 'fail-over chain rows pass rdAuto');
ok(/play\(nx, q, \{auto: true,/.test(S), 'alt() marks the move automatic');
ok(/play\(row, q, Object\.assign\(\{\}, ctx, \{auto: true\}\)\)/.test(S), 'auto-play marks the move automatic');
ok(/const alive1 = [^\n]*rdAuto\(r\);/.test(S), 'the best / auto-play pick skips uncached RD rows');
ok(/if \(!rdAuto\(r\)\) \{\s*if \(ctx\.auto\) return pick\(q\);\s*const go = TN\.confirm \? await TN\.confirm\(\{[^}]*danger: true\}\) : false;\s*if \(!go\) return;/.test(S), 'a click on an uncached row asks first, default No');
const playAt = S.indexOf('async function play(r, q, ctx)');
ok(S.indexOf('if (!rdAuto(r))', playAt) < S.indexOf('Rv.resolve(r, {timeout', playAt), 'the confirm comes before any RD call');
ok(/rdVerified\(r\) && !\(p && p\.ok === true\) \? `<span class="src_bd good src_ver">\u2713/.test(S), 'verified mark');
ok(/: r\.tier === 'pending' && !p && !r\.testing && !\(r\.hash && !r\.url && r\.p2p && !TN\.get\('rd_token', ''\)\) \? bd\(t\('src_tier_pending'\)\)/.test(S), 'checking only when not verified (7.2: not on a torrent row waiting for P2P without RD)');
['src_rd_nr_t', 'src_rd_nr', 'src_rd_nr_ok'].forEach((k) => ok(S.split(' ' + k + ": '").length === 4, k + ' in he/en/ru'));
ok(/\.src_bd\.src_ver\{/.test(fs.readFileSync(path.join(WEB, 'style.css'), 'utf8')), 'mark style');

// rdAuto fallback / rdVerified behaviour in isolation
const grab = (name) => { const i = S.indexOf('  function ' + name + '('); const j = S.indexOf('\n  }\n', i); return S.slice(i, j + 4); };
const mk = (Rv) => new Function('G', grab('rdAuto') + grab('rdVerified') + 'return {rdAuto, rdVerified};')({TNRdv: Rv});
let f = mk(null);
ok(!f.rdAuto({status: 'rd', hash: H}) && f.rdAuto({status: 'cached'}), 'fallback without rdv.js');
f = mk(Object.assign({}, V, {autoOk: (r) => V.autoOk(r, null), state: (r) => ({state: r.url === tio ? 'verified' : 'pending'})}));
ok(f.rdVerified({url: tio, status: 'cached', label: '[RD+]', tier: 'pending'}), 'a live RD ok verdict shows the mark');
ok(!f.rdVerified({url: 'https://x/z.mp4', status: 'direct', tier: 'pending'}), 'a pending row has no mark');
console.log('t_v712: ' + n + ' checks OK');
