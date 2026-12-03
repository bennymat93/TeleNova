// node src/qa/web/t_kv.js - 7.0.2 web/store.js makeKv (TN.kv): def / get / set, eviction of caches by evictPrio on a
// quota error, one retry, typed QUOTA / CAP errors. Ends with KV TESTS OK.
'use strict';
const path = require('path');
const St = require(path.join(__dirname, '..', '..', '..', 'web', 'store.js'));
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
function ls(limit) {
  const m = new Map();
  const size = () => { let n = 0; for (const [k, v] of m) n += k.length + v.length; return n; };
  return {getItem: (k) => (m.has(k) ? m.get(k) : null), removeItem: (k) => m.delete(k), _m: m,
    setItem(k, v) { const was = m.get(k); m.set(k, String(v)); if (size() > limit) { if (was == null) m.delete(k); else m.set(k, was); const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; } }};
}
const s = ls(400), kv = St.makeKv(s);
kv.def('aicache', {evictPrio: 1}); kv.def('perf', {evictPrio: 2}); kv.def('cfg', {owner: 'app'}); kv.def('small', {cap: 10});
kv.set('aicache', 'a'.repeat(150)); kv.set('perf', 'p'.repeat(150));
ok(kv.get('aicache', '').length === 150 && s.getItem('bn_perf') != null, 'set / get with the bn_ prefix');
kv.set('cfg', {x: 'y'.repeat(150)});
ok(kv.get('cfg', {}).x.length === 150 && s.getItem('bn_aicache') == null, 'a full storage drops the cheapest cache and retries');
ok(s.getItem('bn_cfg') != null, 'the key being written is never evicted');
let e1 = null; try { kv.set('cfg', {x: 'z'.repeat(500)}); } catch (e) { e1 = e; }
ok(e1 && e1.code === 'QUOTA' && St.isQuota(e1), 'still too big after eviction: a typed QUOTA error');
ok(JSON.parse(s.getItem('bn_cfg')).x.length === 150, 'and the old value stays');
let e2 = null; try { kv.set('small', 'x'.repeat(20)); } catch (e) { e2 = e; }
ok(e2 && e2.code === 'CAP', 'a value over its cap: CAP');
ok(St.isQuota({name: 'NS_ERROR_DOM_QUOTA_REACHED'}) && St.isQuota({code: 22}) && !St.isQuota(new Error('x')), 'isQuota knows every browser');
{ // 7.0.2 fix: the real cache keys (raw, prefixes) are freed on a quota error
  const s2 = ls(300), k2 = St.makeKv(s2);
  s2.key = (i) => Array.from(s2._m.keys())[i]; Object.defineProperty(s2, 'length', {get: () => s2._m.size});
  k2.def('tn_aisubs:*', {evictPrio: 1, raw: true}); k2.def('bn_pl_perf', {evictPrio: 2, raw: true}); k2.def('ai_usage:*', {evictPrio: 3, raw: true}); k2.def('cfg', {});
  s2.setItem('tn_aisubs:he:1', 'x'.repeat(80)); s2.setItem('tn_aisubs:en:2', 'x'.repeat(80)); s2.setItem('ai_usage:2026-12', 'y'.repeat(40));
  ok(k2.set('cfg', 'z'.repeat(150)) === true, 'importAll-size write succeeds after freeing the real cache keys');
  ok(s2.getItem('tn_aisubs:he:1') == null && s2.getItem('tn_aisubs:en:2') == null, 'prefix keys (tn_aisubs:*) were dropped');
  ok(k2.defs()['ai_usage:*'] && !k2.defs()['bn_ai_usage:*'], 'raw keys keep their own name (no bn_ prefix)');
}
console.log(fails ? 'KV TESTS FAILED ' + fails : 'KV TESTS OK');
process.exit(fails ? 1 : 0);
