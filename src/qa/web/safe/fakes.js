'use strict';
// shared fakes for t_safe.js / t_faults.js: a Web Storage with a quota, a fake IndexedDB, a tiny test harness
function storage(quota) {
  const m = new Map();
  const size = () => { let n = 0; for (const [k, v] of m) n += k.length + v.length; return n; };
  return {
    _m: m, broken: false,
    get length() { if (this.broken) throw new Error('SecurityError'); return m.size; },
    key(i) { const k = Array.from(m.keys())[i]; return k == null ? null : k; },
    getItem(k) { if (this.broken) throw new Error('SecurityError'); return m.has(k) ? m.get(k) : null; },
    setItem(k, v) {
      if (this.broken) throw new Error('SecurityError');
      v = String(v);
      const old = m.has(k) ? k.length + m.get(k).length : 0;
      if (quota && size() - old + k.length + v.length > quota) { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; }
      m.set(k, v);
    },
    removeItem(k) { if (this.broken) throw new Error('SecurityError'); m.delete(k); }
  };
}
// mode: 'ok' | 'blocked' | 'never' | 'late' (success after the caller gave up) | 'throw'
function idb(mode, lateMs) {
  const st = {closed: 0, opened: 0, db: null};
  return {st, open() {
    if (mode === 'throw') throw new Error('InvalidStateError');
    const req = {}, db = {close() { st.closed++; }};
    st.db = db;
    Object.defineProperty(req, 'result', {get: () => db});
    setTimeout(() => {
      if (mode === 'ok') { st.opened++; if (req.onsuccess) req.onsuccess(); }
      else if (mode === 'blocked') { if (req.onblocked) req.onblocked(); }
      else if (mode === 'late') setTimeout(() => { st.opened++; if (req.onsuccess) req.onsuccess(); }, lateMs || 50);
    }, 1);
    return req;
  }};
}
function harness() {
  let n = 0, fails = 0;
  const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
  const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ' (got ' + JSON.stringify(a) + ')');
  const done = (name) => { console.log(fails ? name + ': ' + fails + ' of ' + n + ' FAILED' : name + ': all ' + n + ' passed'); process.exit(fails ? 1 : 0); };
  return {ok, eq, done};
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
module.exports = {storage, idb, harness, sleep};
