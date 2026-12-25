'use strict';
// The sync round of a browser: the build's autosync.cycle (plugin.video.nova/resources/lib/autosync.py) with a
// browser as the device. Same document, same merge (syncdoc.js), same mark of "the document changed" (id:date).
//
// What differs from a Kodi device, on purpose:
//   * a browser owns users and their lists only. It has no build settings and no build files, so it never stamps
//     or changes a setting: settings and files pass through the merge exactly as the account holds them. It READS
//     a few values it can use (the TMDb key, the metadata language) and never one of the device-only ones (LOCAL).
//   * a browser never FOUNDS the document. The device that founds it stamps its settings with the founding time
//     ("its setup IS the account's setup"); a document founded by a browser would make every Kodi device join as a
//     newcomer whose settings carry time 0 and never travel. So with no document in the account the browser waits.
//   * the document is fetched before every upload (the browser keeps no copy of the settings between rounds - they
//     hold the household's keys), and nothing awaits between reading the local lists and writing the merged ones.
// Written against a small host object, so the whole loop is tested in Node without Telegram (src/qa/web/t_store.js)
// and against the build's own loop (src/qa/web/t_mixed.py).
//
// 6.2.0: a browser is a full peer for SETTINGS and FILES too (docs/SYNC-PLAN.md, phase 1, document still v2):
//   * through twins.js every setting / store of this browser that has a Kodi twin is stamped and applied under the
//     build's own ids (nova / telescope / files.iptv.json); the rest of bn_cfg travels in section "web".
//   * bn_sync_meta.set = {"<addon>/<id>": [last seen canonical value, stamp]}: a value changed here gets "now", a value
//     never touched here gets 0 (the join rule): a fresh browser never writes over the account; a value of the account
//     with a newer stamp is applied here. An empty value of the account never erases one this browser holds untouched.
//   * device-only keys (twins.LOCAL) and the Telegram session (twins.SESSION_RX) never enter the document.
//   * still never founds the document (backup.js found() does, on the viewer's request).
//   The settings side needs a "port" to this browser's settings: host.port, else the page's TN (web/app.js). A host
//   with neither (the Node tests of the lists) works exactly as before: settings pass through untouched.
(function (root) {
  const TW = typeof module === 'object' && module.exports ? require('./twins.js') : root.TNTwins;
  const DOC_DEVICE = 'sync-v2', TAG = '#TeleNovaSetup', NOVA = 'plugin.video.nova';
  const NOTE = {device: DOC_DEVICE, name: 'TeleNova sync', build: '', fp: '', v: 1};
  // settings that belong to one device or change by themselves: never synced (autosync.LOCAL - 6.3.0: the one copy in twins.js)
  const LOCAL = TW.KODI_LOCAL_RX;
  const MAX_SKEW = 7 * 86400;
  // 6.3.0 (P2): the keys and tokens that travel in the sealed envelope (syncseal.py SECRET_RX)
  // 11.7.0: + _keys$: the extra AI keys (gemini_keys / claude_keys, twins.js) travelled in plain text next to a sealed
  // envelope. Kodi's syncseal.py SECRET_RX lacks it too (a Kodi device puts them back in plain until it gets the same)
  const SEAL_RX = /(_key$|_keys$|token|secret|_hash$|^hash$|refresh|password|_pass$|cookie)/i;
  const READS = ['tmdb_key', 'tmdb_token', 'content_lang'];      // what a browser can use of the household's settings

  // 11.15: the Telegram shelf (tgshelf.js, store 'tg_shelf'): {v: 1, items: {key: {.., at}}, gone: {key: ms}}, merged item by item
  const shelf = (() => {
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const KEY_RX = /^(?:t:-?\d+:\d+@(?:movie:\d+|tv:\d+:\d+:\d+)|s:[a-z0-9]{4,16}|c:-?\d+|f:\d+|l:0)$/;
  const CAP = {items: 500, gone: 300, chars: 60000};      // (websync.js sends at most 65,536 characters of a store)
  const atOf = (x) => { const n = Number(isObj(x) ? x.at : x); return Number.isFinite(n) && n > 0 ? n : 0; };
  function clean(st) {
    const out = {v: 1, items: {}, gone: {}};
    if (!isObj(st)) return out;
    for (const k of Object.keys(isObj(st.items) ? st.items : {})) if (KEY_RX.test(k) && isObj(st.items[k])) { const o = {}; Object.keys(st.items[k]).sort().forEach((f) => { o[f] = st.items[k][f]; }); out.items[k] = o; }      // (fields in one order: copies are compared as text)
    for (const k of Object.keys(isObj(st.gone) ? st.gone : {})) if (KEY_RX.test(k) && atOf(st.gone[k])) out.gone[k] = atOf(st.gone[k]);
    return out;
  }
  function trim(st) {
    const newest = (o) => Object.keys(o).sort((a, b) => atOf(o[b]) - atOf(o[a]) || (a < b ? -1 : 1));
    const pick = (o, n) => { const r = {}; newest(o).slice(0, n).sort().forEach((k) => { r[k] = o[k]; }); return r; };
    let n = CAP.items;
    const out = {v: 1, items: pick(st.items, n), gone: pick(st.gone, CAP.gone)};
    while (n > 20 && JSON.stringify(out).length > CAP.chars) { n = Math.floor(n * 0.9); out.items = pick(st.items, n); }
    return out;
  }
  // two copies of the shelf -> one: each item by its own time, a removal wins over an older item
  function mergeShelf(a, b) {
    a = clean(a); b = clean(b);
    const out = {v: 1, items: {}, gone: {}};
    for (const k of Object.keys(a.gone).concat(Object.keys(b.gone))) out.gone[k] = Math.max(atOf(a.gone[k]), atOf(b.gone[k]));
    for (const k of Object.keys(a.items).concat(Object.keys(b.items))) {
      const x = a.items[k], y = b.items[k];
      // the same time on both sides: one fixed choice, so two browsers never swap copies for ever
      const w = !x ? y : !y ? x : atOf(x) !== atOf(y) ? (atOf(x) > atOf(y) ? x : y) : JSON.stringify(x) >= JSON.stringify(y) ? x : y;
      if (atOf(w) > (out.gone[k] || 0)) { out.items[k] = w; }
    }
    for (const k of Object.keys(out.gone)) if (out.items[k]) delete out.gone[k];
    return trim(out);
  }
  function withItem(st, key, val, now) {
    const s = clean(st);
    if (!KEY_RX.test(key)) return s;
    s.items[key] = Object.assign({}, val, {at: Math.max(now, (s.gone[key] || 0) + 1)});
    delete s.gone[key];
    return trim(s);
  }
  function without(st, key, now) {
    const s = clean(st);
    const at = atOf(s.items[key]);
    delete s.items[key];
    if (KEY_RX.test(key)) s.gone[key] = Math.max(now, at + 1);
    return trim(s);
  }
  // does x hold anything the account's copy y lacks
  const ahead = (x, y) => JSON.stringify(mergeShelf(x, y)) !== JSON.stringify(mergeShelf(y, y));
  return {KEY_RX, CAP, atOf, clean, mergeShelf, withItem, without, ahead};
  })();

  function make(SD) {
    function hash(s) {                             // cyrb53: only tells "the local lists changed since the last round"
      let a = 0xdeadbeef, b = 0x41c6ce57;
      for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
      a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
      b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
      return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36) + ':' + s.length;
    }
    function localDoc(host) {
      const doc = SD.empty();
      doc.users = host.users();
      for (const u of SD.live_users(doc.users)) doc.data[u.id] = host.userData(u.id);
      // 7.1: the owner lock travels with the users (SyncDoc.merge_acl); an empty one is left out (old documents stay as they were)
      if (host.acl) { const a = host.acl(); if (a && typeof a === 'object' && Object.keys(a).length) doc.acl = a; }
      return doc;
    }
    const sig = (host) => { const d = localDoc(host); return hash(SD.canon([d.users, d.data, d.acl || null])); };
    // {tmdb_key, tmdb_token, content_lang} out of the document's settings - values that really are settings (strings), never a LOCAL one
    function reads(settings) {
      const out = {}, nova = SD.get(settings, NOVA);
      for (const k of READS) {
        const pair = SD.get(nova, k);
        if (!LOCAL.test(k) && Array.isArray(pair) && pair.length === 2 && typeof pair[0] === 'string') out[k] = pair[0];
      }
      return out;
    }
    const markOf = (item) => (item ? item.id + ':' + item.date : '');

    // ---------------------------------------------------------------- 6.2.0: settings and files through twins.js
    const isDict = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
    const isPair = (p) => Array.isArray(p) && p.length === 2;
    const NONE = '\u0000', MAXJ = 65536, CFG_RX = /^[a-z][a-z0-9_]{0,40}$/;
    function browserPort() {                       // the page: TN.settings (bn_cfg) and TN.get / put / drop (bn_*)
      const TN = root.TN;
      if (!TN || !TN.settings || typeof TN.settings.set !== 'function' || typeof TN.get !== 'function' || typeof TN.put !== 'function') return null;
      return {cfgKeys: () => Object.keys(TN.get('cfg', {}) || {}), cfgGet: (k) => TN.settings.get(k, undefined), cfgSet: (k, v) => TN.settings.set(k, v),
              get: (n) => TN.get(n, undefined), put: (n, v) => TN.put(n, v), drop: (n) => (TN.drop ? TN.drop(n) : TN.put(n, null))};
    }
    const portOf = (host) => (host && 'port' in host ? host.port : browserPort());

    // ---------------------------------------------------------------- 11.8.0: Continue watching (bn_marks, marks.js)
    // bn_marks {v, u: {<user id>: {items: {key: item}, hist: {key: entry}, gone: {key: ms}}}} travelled as ONE value
    // (last writer wins): a video removed here came back from another device, and two devices that changed it at the
    // same time lost one side. Now it is merged per user and per video: the later item (ch, else at), the later History
    // entry (last) with the stops of both, the tombstones (gone: removed / finished) of both - an item that did not
    // change after its tombstone stays out. And the copy that travels is kept under MAXJ (a long history pushed
    // bn_marks over it, and then the marks silently stopped syncing): older History entries keep fewer stops, then
    // fewer entries travel; this browser keeps its whole history. Missing from the copy is never a removal.
    const MK_CAP = MAXJ - 2048, MK_STOPS = 50, MK_GONE_MS = 120 * 86400000, MK_GONE_N = 300;
    const mkNum = (x) => (Number(x) > 0 && isFinite(Number(x)) ? Number(x) : 0);
    const mkCh = (it) => Math.max(mkNum(it.at), mkNum(it.ch));
    const mkLen = (v) => SD.canon(v).length;
    function mkStops(a, b) {                       // the stops of both copies of one History entry, once each, oldest first
      const seen = new Set(), out = [];
      for (const x of (Array.isArray(a) ? a : []).concat(Array.isArray(b) ? b : [])) {
        if (!isDict(x)) continue;
        const k = [mkNum(x.at), mkNum(x.t), x.why || '', x.end ? 1 : 0].join('|');
        if (!seen.has(k)) { seen.add(k); out.push(x); }
      }
      return out.sort((p, q) => mkNum(p.at) - mkNum(q.at)).slice(-MK_STOPS);
    }
    function marksUser(x, y, now) {                // x: this browser's, y: the account's
      x = isDict(x) ? x : {}; y = isDict(y) ? y : {};
      const xi = isDict(x.items) ? x.items : {}, yi = isDict(y.items) ? y.items : {}, xh = isDict(x.hist) ? x.hist : {}, yh = isDict(y.hist) ? y.hist : {};
      const gone = {};
      for (const g of [x.gone, y.gone]) if (isDict(g)) for (const k of Object.keys(g)) if (mkNum(g[k]) > mkNum(gone[k])) gone[k] = mkNum(g[k]);
      const hist = {};
      for (const k of Object.keys(xh).concat(Object.keys(yh))) {
        if (k in hist) continue;
        const p = isDict(xh[k]) ? xh[k] : null, q = isDict(yh[k]) ? yh[k] : null;
        if (!p || !q) { if (p || q) hist[k] = p || q; continue; }
        hist[k] = Object.assign({}, mkNum(q.last) > mkNum(p.last) ? q : p, {stops: mkStops(p.stops, q.stops)});
      }
      // 11.8.1: the Google Drive outbox (out: finished viewings, marks.js outbox) and what Drive already took (sent
      // {key: done ms}): an entry Drive has stays out on every device, and so does the History of that viewing
      const xo = isDict(x.out) ? x.out : {}, yo = isDict(y.out) ? y.out : {}, sent = {}, out = {};
      for (const g of [x.sent, y.sent]) if (isDict(g)) for (const k of Object.keys(g)) if (mkNum(g[k]) > mkNum(sent[k])) sent[k] = mkNum(g[k]);
      for (const k of Object.keys(xo).concat(Object.keys(yo))) {
        if (k in out) continue;
        const p = isDict(xo[k]) ? xo[k] : null, q = isDict(yo[k]) ? yo[k] : null;
        const e = p && q ? Object.assign({}, mkNum(q.done) > mkNum(p.done) ? q : p, {stops: mkStops(p.stops, q.stops)}) : p || q;
        if (e && mkNum(sent[k]) < mkNum(e.done)) out[k] = e;
      }
      for (const k of Object.keys(hist)) {
        const fin = Math.max(isDict(out[k]) ? mkNum(out[k].done) : 0, mkNum(sent[k]));
        if (!fin) continue;
        if (mkNum(hist[k].last) <= fin) delete hist[k];                                       // that viewing ended
        else hist[k] = Object.assign({}, hist[k], {stops: (Array.isArray(hist[k].stops) ? hist[k].stops : []).filter((s) => isDict(s) && mkNum(s.at) > fin)});   // watched again since
      }
      const items = {};
      for (const k of Object.keys(xi).concat(Object.keys(yi))) {
        if (k in items) continue;
        const p = isDict(xi[k]) ? xi[k] : null, q = isDict(yi[k]) ? yi[k] : null;
        const it = p && q ? (mkCh(q) > mkCh(p) ? q : p) : p || q;
        if (!it) continue;
        if (mkNum(gone[k]) >= mkCh(it)) continue;                        // removed / finished after its last change
        if (isDict(hist[k]) && mkNum(hist[k].done) >= mkCh(it)) continue;  // (a copy of before 11.8.0: no tombstone)
        if (isDict(out[k]) && mkNum(out[k].done) >= mkCh(it)) continue;    // 11.8.1: finished (its History is in the outbox)
        items[k] = it;
      }
      // old tombstones go (120 days), at most 300 (the newest)
      const gk = Object.keys(gone).filter((k) => !(now && now - gone[k] > MK_GONE_MS)).sort((a, b) => gone[b] - gone[a]).slice(0, MK_GONE_N);
      const g2 = {};
      for (const k of gk) g2[k] = gone[k];
      const sk = Object.keys(sent).filter((k) => !(now && now - sent[k] > MK_GONE_MS)).sort((a, b) => sent[b] - sent[a]).slice(0, MK_GONE_N);   // 11.8.1: like gone
      const s2 = {};
      for (const k of sk) s2[k] = sent[k];
      return {items, hist, gone: g2, out, sent: s2};
    }
    // deleted: ids of profiles deleted on this browser (store.js dropMarks removed their marks: they do not come back)
    function marksMerge(cur, inc, deleted, now) {
      const a = isDict(cur) && isDict(cur.u) ? cur.u : {}, b = isDict(inc) && isDict(inc.u) ? inc.u : {};
      const out = {v: 1, u: {}};
      for (const uid of Object.keys(a).concat(Object.keys(b))) {
        if (uid in out.u || (deleted && deleted.has(uid))) continue;
        out.u[uid] = marksUser(a[uid], b[uid], now);
      }
      return out;
    }
    // the copy of bn_marks that travels: under cap. Steps: [History entries kept (newest first), stops per entry,
    // Continue watching items kept (newest first)]
    const MK_STEPS = [[200, 12, 1e9], [120, 6, 1e9], [80, 3, 1e9], [60, 1, 1e9], [30, 1, 1e9], [10, 1, 1e9], [0, 0, 1e9], [0, 0, 60], [0, 0, 25], [0, 0, 10]];
    function marksCopy(v, cap) {
      cap = cap || MK_CAP;
      if (!isDict(v) || !isDict(v.u) || mkLen(v) <= cap) return v;
      let out = null;
      for (const [nh, ns, ni] of MK_STEPS) {
        out = {v: v.v || 1, u: {}};
        for (const uid of Object.keys(v.u)) {
          const x = isDict(v.u[uid]) ? v.u[uid] : {}, xh = isDict(x.hist) ? x.hist : {}, xi = isDict(x.items) ? x.items : {};
          const hk = Object.keys(xh).filter((k) => isDict(xh[k])).sort((p, q) => mkNum(xh[q].last) - mkNum(xh[p].last) || (p < q ? -1 : 1)).slice(0, nh);
          const ik = Object.keys(xi).filter((k) => isDict(xi[k])).sort((p, q) => mkNum(xi[q].at) - mkNum(xi[p].at) || (p < q ? -1 : 1)).slice(0, ni);
          const hist = {}, items = {};
          for (const k of hk) hist[k] = Object.assign({}, xh[k], {stops: (Array.isArray(xh[k].stops) ? xh[k].stops : []).slice(-ns)});
          for (const k of ik) items[k] = xi[k];
          // 11.8.1: the Drive outbox travels like History (the newest finished first, fewer stops), sent whole (<= 300)
          const xo = isDict(x.out) ? x.out : {}, ob = {};
          for (const k of Object.keys(xo).filter((k) => isDict(xo[k])).sort((p, q) => mkNum(xo[q].done) - mkNum(xo[p].done) || (p < q ? -1 : 1)).slice(0, nh)) {
            ob[k] = Object.assign({}, xo[k], {stops: (Array.isArray(xo[k].stops) ? xo[k].stops : []).slice(-ns)});
          }
          out.u[uid] = {items, hist, gone: isDict(x.gone) ? x.gone : {}, out: ob, sent: isDict(x.sent) ? x.sent : {}};
        }
        if (mkLen(out) <= cap) return out;
      }
      return undefined;                            // (cannot happen in practice: 10 items and the tombstones)
    }
    // the copy p holds something the account's copy r lacks: an item / tombstone / History entry changed later, or one
    // r has not got (a History entry older than all of r's, or an item older than all of r's once r was cut down, is
    // only missing from r's shorter copy - not new; sending it would bounce between two devices for ever)
    function mkAhead(p, r) {
      if (!isDict(p) || !isDict(p.u)) return false;
      const ru = isDict(r) && isDict(r.u) ? r.u : {};
      for (const uid of Object.keys(p.u)) {
        const x = isDict(p.u[uid]) ? p.u[uid] : {}, y = isDict(ru[uid]) ? ru[uid] : {};
        const xi = isDict(x.items) ? x.items : {}, yi = isDict(y.items) ? y.items : {}, xh = isDict(x.hist) ? x.hist : {}, yh = isDict(y.hist) ? y.hist : {};
        const xg = isDict(x.gone) ? x.gone : {}, yg = isDict(y.gone) ? y.gone : {};
        for (const k of Object.keys(xg)) if (mkNum(xg[k]) > mkNum(yg[k])) return true;
        // 11.8.1: what Drive took, and the outbox (an entry older than all of r's is only missing from r's short copy)
        const xs = isDict(x.sent) ? x.sent : {}, ys = isDict(y.sent) ? y.sent : {}, xo = isDict(x.out) ? x.out : {}, yo = isDict(y.out) ? y.out : {};
        for (const k of Object.keys(xs)) if (mkNum(xs[k]) > mkNum(ys[k])) return true;
        const yok = Object.keys(yo).filter((k) => isDict(yo[k])), minDone = yok.length ? Math.min.apply(null, yok.map((k) => mkNum(yo[k].done))) : 0;
        for (const k of Object.keys(xo)) {
          if (!isDict(xo[k])) continue;
          if (isDict(yo[k]) ? mkNum(xo[k].done) > mkNum(yo[k].done) : mkNum(xo[k].done) > minDone && !(mkNum(ys[k]) >= mkNum(xo[k].done))) return true;
        }
        const yik = Object.keys(yi).filter((k) => isDict(yi[k])), minAt = yik.length >= 10 ? Math.min.apply(null, yik.map((k) => mkNum(yi[k].at))) : 0;
        for (const k of Object.keys(xi)) {
          if (!isDict(xi[k])) continue;
          if (isDict(yi[k]) ? mkCh(xi[k]) > mkCh(yi[k]) : (mkNum(xi[k].at) >= minAt || k in yg)) return true;
        }
        const yhk = Object.keys(yh).filter((k) => isDict(yh[k])), minLast = yhk.length ? Math.min.apply(null, yhk.map((k) => mkNum(yh[k].last))) : 0;
        for (const k of Object.keys(xh)) {
          if (!isDict(xh[k])) continue;
          if (isDict(yh[k]) ? mkNum(xh[k].last) > mkNum(yh[k].last) : mkNum(xh[k].last) > minLast) return true;
        }
      }
      return false;
    }
    const isMk = (u) => u.codec === 'json' && u.kid === 'bn_marks';
    const isSh = (u) => u.codec === 'json' && u.kid === 'bn_tg_shelf';
    const mkDeleted = (port) => {
      const us = port.get('users');
      return new Set((Array.isArray(us) ? us : []).filter((x) => isDict(x) && Number(x.deleted || 0)).map((x) => String(x.id)));
    };
    const banned = (k) => !k || TW.SESSION_RX.test(k) || TW.isLocal(k) || LOCAL.test(String(k).replace(/^bn[:_]/, ''));
    // unit: {id, addon, kid, wk, codec, flags}; wk 'name' (cfg) | 'bn:name' | 'bn:name.field'
    function units(port, remote) {
      const out = [], twinned = new Set();
      for (const [wk, addon, kid, codec, flags] of TW.TWINS) {
        if ((TW.KODI_SYNCED && TW.KODI_SYNCED.includes(kid) ? TW.SESSION_RX.test(kid) : banned(kid)) || TW.SESSION_RX.test(wk)) continue;
        twinned.add(wk);
        out.push({id: addon + '/' + kid, addon, kid, wk, codec, flags});
      }
      const webKeys = new Set();
      for (const k of port.cfgKeys()) if (CFG_RX.test(k) && !twinned.has(k) && !banned(k)) webKeys.add(k);
      for (const n of TW.WEB_STORES) if (!banned(n)) webKeys.add('bn_' + n);
      const rw = remote && isDict(remote.settings) ? SD.get(remote.settings, TW.WEB) : undefined;   // what other browsers sent
      if (isDict(rw)) for (const k of Object.keys(rw)) if (CFG_RX.test(k) && !twinned.has(k) && !banned(k)) webKeys.add(k);
      for (const k of webKeys) {
        if (k.startsWith('bn_') && !TW.WEB_STORES.includes(k.slice(3))) continue;      // only the listed stores of this browser
        out.push({id: TW.WEB + '/' + k, addon: TW.WEB, kid: k, wk: k.startsWith('bn_') ? 'bn:' + k.slice(3) : k, codec: 'json', flags: ''});
      }
      return out;
    }
    function readWeb(port, wk) {                   // this browser's value of a web key
      if (!wk.startsWith('bn:')) return port.cfgGet(wk);
      const [name, field] = wk.slice(3).split('.');
      const v = port.get(name);
      return field ? (isDict(v) ? v[field] : undefined) : v;
    }
    // this browser's value in the document's form (undefined: none); old: the account's value; last: what this browser
    // held when it last looked (6.3.0, B1: a pin removed here is not merged back from the account)
    function project(port, u, old, last) {
      if (u.codec === 'iptv') {
        const own = port.get('iptv_own'), epg = port.get('epg_own');
        return own === undefined && epg === undefined ? undefined : TW.IPTV.fromWeb(own, epg);
      }
      const v = readWeb(port, u.wk);
      if (v === undefined || v === null) return undefined;
      // 11.8.0: Continue watching: merged with the account's copy (old), then cut under the cap - never left out
      if (isMk(u)) return marksCopy(isDict(old) ? marksMerge(v, old, mkDeleted(port), Date.now()) : v);
      if (isSh(u)) return shelf.mergeShelf(v, isDict(old) ? old : null);      // 11.15: item by item, as the marks
      if (u.codec === 'json') return SD.canon(v).length > MAXJ ? undefined : v;
      return TW.CODECS[u.codec].enc(v, old, last);
    }
    // 6.3.0 (B1): the pins this browser itself holds, as tokens (never the account's ones it merged back)
    function held(port, u) {
      if (u.codec !== 'pins') return undefined;
      const s = TW.CODECS.pins.enc(readWeb(port, u.wk));
      return typeof s === 'string' ? s.split(',').map((x) => x.trim()).filter(Boolean) : [];
    }
    // 6.5.0: every keyed list kept in this unit (iptv.json holds two: iptv and epg)
    const keyedSpecs = (u) => SD.KEYED.filter((s) => (s[1] === u.addon || (u.addon === TW.FILES && s[1] === 'files')) && s[2] === u.kid);
    const docProject = (u, v) => (u.codec === 'iptv' ? TW.IPTV.fromDoc(v) : v);
    const canonOf = (v) => (v === undefined ? NONE : SD.canon(v));
    const emptyish = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length) ||
      (isDict(v) && Array.isArray(v.m3u) && !v.m3u.length && !(v.epg || []).length);
    function sectionOf(doc, u, make) {
      if (!isDict(doc)) return undefined;
      if (u.addon === TW.FILES) { if (make && !isDict(doc.files)) doc.files = SD.dict(); return doc.files; }
      if (make) { if (!isDict(doc.settings)) doc.settings = SD.dict(); if (!isDict(doc.settings[u.addon])) doc.settings[u.addon] = SD.dict(); }
      return isDict(doc.settings) ? SD.get(doc.settings, u.addon) : undefined;
    }
    function pairOf(doc, u) { const s = sectionOf(doc, u, false); const p = isDict(s) ? SD.get(s, u.kid) : undefined; return isPair(p) ? p : undefined; }
    const st = (p) => Number(p && p[1]) || 0;
    // 6.3.0 (L1): the stamp for the one key written now (now = the account's clock, as learned) - after the account's
    // stamp of that key only (a slow clock never loses), never pushed up by another key's stamp; an account stamp
    // more than a day ahead counts as a day ahead (a broken writer)
    const stampFor = (now, R) => Math.max(now, Math.min(Math.floor(st(R)), now + SD.DAY) + 1);
    // 6.2.0: what a value deleted here becomes in the account ('' / an empty projection); undefined: no empty form
    function emptyOf(u) {
      if (u.codec === 'iptv') return TW.IPTV.fromWeb([], []);
      return ['s', 'nl', 'pins', 'bots'].includes(u.codec) ? '' : undefined;
    }
    // stamp this browser's values against meta.set; the ones the account should take go into doc (this browser's side)
    function stampInto(port, meta, remote, doc, now) {
      const first = !isDict(meta.set), ms = first ? {} : meta.set;
      const hs = isDict(meta.held) ? meta.held : (meta.held = {});
      const kl = isDict(meta.keyed_last) ? meta.keyed_last : {};
      for (const u of units(port, remote)) {
        if (u.flags.includes('r')) continue;                        // read only (the Telegram app id): never sent
        const R = pairOf(remote, u), stampNow = stampFor(now, R);
        let P = project(port, u, R ? R[0] : undefined, hs[u.id]), m = ms[u.id];
        if (u.codec === 'pins') hs[u.id] = held(port, u);
        // 6.2.0: deleted here (was held, now gone): the account gets the empty form so Kodi clears it too
        if (P === undefined && isPair(m) && m[0] !== NONE) { const e = emptyOf(u); if (e !== undefined) P = e; }
        const c = canonOf(P);
        // v8: a theme pack only seeded by the once-per-device migration is not a choice - stamp 0, the account's value wins
        const seededDefault = u.wk === 'bn:theme_pack' && !!(port.get && port.get('theme_pack_seeded'));
        if (!isPair(m)) m = [c, first || P === undefined || seededDefault ? 0 : stampNow];   // first look: untouched here (the join rule); a key new since: set here
        else if (m[0] !== c) m = [c, stampNow];                     // changed here since the last round
        // joining never erases - 6.2.0: only on this browser's first look and only over an empty value the account never
        // stamped; an account value cleared on purpose (stamp > 0) wins
        if (first && m[1] === 0 && R && st(R) === 0 && !emptyish(P) && emptyish(docProject(u, R[0]))) m = [c, stampNow];
        // 11.8.0: Continue watching: P is this browser's marks merged with the account's, so P differs from the last round
        // whenever ANOTHER device changed them; it is sent (stamped now) only when this browser holds something newer
        if (isMk(u) && P !== undefined) m = mkAhead(P, R ? R[0] : undefined) ? [c, stampNow] : [c, isPair(ms[u.id]) ? ms[u.id][1] : 0];
        if (isSh(u) && P !== undefined) m = shelf.ahead(P, R ? R[0] : undefined) ? [c, stampNow] : [c, isPair(ms[u.id]) ? ms[u.id][1] : 0];
        ms[u.id] = m;
        if (P === undefined || (u.flags.includes('m') && !R)) continue;
        const flat = u.codec === 'iptv' ? TW.IPTV.toDoc(P, R && R[0]) : P;
        if (!R || m[1] > st(R)) sectionOf(doc, u, true)[u.kid] = [flat, m[1]];
        // 6.3.0 (P1): a keyed list: what changed here since this browser last held it, item by item
        for (const spec of keyedSpecs(u)) {
          const ops = SD.keyed_ops(spec, kl[spec[0]], flat, m[1]);
          if (Object.keys(ops).length) {
            if (!isDict(doc.keyed)) doc.keyed = SD.dict();
            doc.keyed[spec[0]] = Object.assign(SD.dict(), isDict(doc.keyed[spec[0]]) ? doc.keyed[spec[0]] : {}, ops);
          }
        }
      }
      meta.set = ms;
    }
    function okJson(k, v, cur) {                   // a section "web" value is taken only in the shape this browser uses
      if (v === undefined || v === null || banned(k) || SD.canon(v).length > MAXJ) return false;
      if (k === 'bn_tg_link') return typeof v === 'string' && /^[\w-]{40,64}$/.test(v);
      // 6.2.0: the cfg keys that matter are checked one by one
      if (k === 'lang') return ['he', 'en', 'ru'].includes(v);
      if (k === 'live') return typeof v === 'string' && /^[\w-]{1,32}$/.test(v);
      if (k === 'radio') return typeof v === 'string' && /^[A-Z]{2}$/.test(v);
      if (k === 'theme') return ['auto', 'light', 'dark'].includes(v);
      if (k === 'helper') return typeof v === 'string' && v.length < 2048 && /^https:\/\/[^\s]+$/i.test(v);
      const prim = ['string', 'number', 'boolean'].includes(typeof v);
      if (!k.startsWith('bn_') && !prim) return false;               // 6.2.0: an unknown cfg value only as a primitive
      if (cur === undefined || cur === null) return prim || typeof v === 'object';
      return typeof v === typeof cur && Array.isArray(v) === Array.isArray(cur);
    }
    // the merged document's newer values -> this browser. -> [web keys written]
    // forced: unit ids of keyed lists - written whenever the account's list differs from this browser's (their stamp
    // is the newest item's, which can equal this browser's own stamp)
    function applyFrom(port, meta, merged, forced) {
      const ms = isDict(meta.set) ? meta.set : (meta.set = {}), done = [], groups = new Map();
      const hs = isDict(meta.held) ? meta.held : (meta.held = {});
      for (const u of units(port, merged)) {
        const g = u.wk.split('.')[0];
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(u);
      }
      for (const [g, us] of groups) {
        const newer = [];
        for (const u of us) {
          const M = pairOf(merged, u);
          if (!M) continue;
          const m = isPair(ms[u.id]) ? ms[u.id] : [NONE, 0];
          const differs = () => forced && forced.has(u.id) && canonOf(docProject(u, M[0])) !== m[0];
          // 11.8.0: + Continue watching: merged in whenever the account has a copy (it may hold what this browser lacks
          // even when this browser's own stamp won the round)
          if (u.flags.includes('r') ? emptyish(readWeb(port, u.wk)) : st(M) > m[1] || differs() || isMk(u) || isSh(u)) newer.push([u, M]);
        }
        if (!newer.length) continue;
        let wrote = false;
        if (us[0].wk.includes('.')) {                              // one store object from several Kodi ids
          const name = g.slice(3), cur = port.get(name), obj = Object.assign({}, isDict(cur) ? cur : {});
          for (const [u, M] of newer) { const f = u.wk.split('.')[1], v = TW.CODECS[u.codec].dec(M[0], obj[f]); if (v !== undefined) obj[f] = v; }
          if (name === 'tg_api') {
            if (/^\d{3,12}$/.test(String(obj.id || '')) && /^[0-9a-f]{32}$/i.test(String(obj.hash || ''))) { port.put(name, {id: String(obj.id), hash: String(obj.hash).toLowerCase()}); wrote = true; }
          } else if (name === 'rd_auth') {
            if (!obj.cid && !obj.sec && !obj.refresh) port.drop(name); else port.put(name, Object.assign(obj, {exp: 1}));   // the new refresh token is used at once
            wrote = true;
          } else { port.put(name, obj); wrote = true; }
        } else {
          newer.sort((a, b) => st(b[1]) - st(a[1]));               // mirrors: the newest of them
          const [u, M] = newer[0];
          const cur = u.codec === 'iptv' ? port.get('iptv_own') : readWeb(port, u.wk);
          let v;
          if (u.codec === 'iptv') { const p = TW.IPTV.fromDoc(M[0]); v = p && TW.IPTV.toWeb(p, cur); }
          // 11.8.0: Continue watching merged per user and per video (see marksMerge), never replaced whole
          else if (isMk(u)) {
            if (okJson(u.kid, M[0], isDict(cur) ? cur : undefined) && isDict(M[0])) {
              v = marksMerge(cur, M[0], mkDeleted(port), Date.now());
              const m = isPair(ms[u.id]) ? ms[u.id] : [NONE, 0];
              if (isDict(cur) && SD.canon(v) === SD.canon(cur)) { v = undefined; wrote = st(M) > m[1]; }   // nothing new here: only the stamp
              else if (root.TN && typeof root.TN.emit === 'function') setTimeout(() => { try { root.TN.emit('marks', null); } catch (e) { /* no page */ } }, 0);
            }
          }
          else if (isSh(u)) {                                      // 11.15: the Telegram shelf, item by item
            if (okJson(u.kid, M[0], isDict(cur) ? cur : undefined) && isDict(M[0])) {
              v = shelf.mergeShelf(cur, M[0]);
              const m = isPair(ms[u.id]) ? ms[u.id] : [NONE, 0];
              if (isDict(cur) && SD.canon(v) === SD.canon(shelf.clean(cur))) { v = undefined; wrote = st(M) > m[1]; }
            }
          }
          // 11.7.0: a store of this browser too big to travel (project() sends nothing over MAXJ, e.g. a long Continue
          // watching history in bn_marks) was replaced whole by the account's smaller copy at the next change elsewhere
          else if (u.codec === 'json') v = okJson(u.kid, M[0], cur) && !(cur != null && SD.canon(cur).length > MAXJ) ? M[0] : undefined;
          else v = TW.CODECS[u.codec].dec(M[0], cur);
          if (v !== undefined) {
            if (u.codec === 'iptv') { port.put('iptv_own', v.own); port.put('epg_own', v.epg); }
            else if (u.wk.startsWith('bn:')) port.put(u.wk.slice(3), v);
            else port.cfgSet(u.wk, v);
            wrote = true;
          }
        }
        if (!wrote) continue;
        done.push(g);
        for (const u of us) {                                        // what this browser holds now, at the account's stamp
          if (u.flags.includes('r')) continue;
          const old = isPair(ms[u.id]) ? ms[u.id][1] : 0, M = pairOf(merged, u);
          // 6.3.0 (B1): projected against the account's value, so the account's pins this browser cannot hold are counted in
          ms[u.id] = [canonOf(project(port, u, M ? M[0] : undefined)), Math.max(old, st(M))];
          if (u.codec === 'pins') hs[u.id] = held(port, u);
        }
      }
      return done;
    }
    const ssig = (port) => hash(SD.canon(units(port, null).map((u) => [u.id, canonOf(project(port, u))])));
    // 6.2.0: what the page reads of the account's settings (TN.settings.synced()) - an allowlist: READS plus the ids the
    // page actually reads (subs.js / aisubs.js / catalog.js / library.js / telegram.js / tgsearch.js). Nothing else reaches bn_synced.
    const PAGE_READS = ['gemini_key', 'gemini_model', 'claude_key', 'claude_model', 'ai_provider', 'os_key', 'opensubs_key', 'chiko_keywords', 'pinned_chats', 'bots', 'dm_player_id'];
    const SECRET_RX = /(_token|_secret|secret|_hash|^hash$|refresh|password|_pass|cookie)/i;
    function syncedMap(settings) {
      const out = {};
      for (const a of ['service.subtitles.All_Subs', TW.TELE, NOVA]) {
        const sec = SD.get(settings, a);
        if (!isDict(sec)) continue;
        for (const k of PAGE_READS) {
          const p = SD.get(sec, k);
          if (!(k in out) && isPair(p) && typeof p[0] === 'string' && p[0] && !SECRET_RX.test(k)) out[k] = p[0];
        }
      }
      return Object.assign(out, reads(settings));
    }

    // ---------------------------------------------------------------- 6.3.0 (P2): the secrets envelope (syncseal.py, same bytes)
    const subtle = () => (root.crypto && root.crypto.subtle) || null;
    const utf8 = (s) => new TextEncoder().encode(s);
    const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return root.btoa(s); };
    const unb64 = (t) => { const s = root.atob(String(t)); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
    const cat = (...parts) => { const n = parts.reduce((a, p) => a + p.length, 0), o = new Uint8Array(n); let i = 0; for (const p of parts) { o.set(p, i); i += p.length; } return o; };
    const hkey = (raw) => subtle().importKey('raw', raw, {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
    const sign = async (k, data) => new Uint8Array(await subtle().sign('HMAC', k, data));
    const keyCache = new Map();
    async function sealKeys(pass, salt, rounds) {
      const ck = pass + '\u0000' + b64(salt) + '\u0000' + rounds;
      if (!keyCache.has(ck)) {
        if (keyCache.size > 8) keyCache.clear();
        const base = await subtle().importKey('raw', utf8(pass), 'PBKDF2', false, ['deriveBits']);
        const raw = new Uint8Array(await subtle().deriveBits({name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds}, base, 512));
        keyCache.set(ck, [await hkey(raw.slice(0, 32)), await hkey(raw.slice(32))]);
      }
      return keyCache.get(ck);
    }
    async function xorStream(kEnc, nonce, data) {
      const out = new Uint8Array(data.length);
      for (let i = 0; i < data.length; i += 32) {
        const ctr = new Uint8Array(8);
        let n = i / 32;
        for (let j = 7; j >= 0; j--) { ctr[j] = n % 256; n = Math.floor(n / 256); }
        const block = await sign(kEnc, cat(nonce, ctr));
        for (let j = 0; j < 32 && i + j < data.length; j++) out[i + j] = data[i + j] ^ block[j];
      }
      return out;
    }
    async function seal(pairs, pass, salt, rounds = 200000) {
      salt = salt || root.crypto.getRandomValues(new Uint8Array(16));
      const [kEnc, kMac] = await sealKeys(pass, salt, rounds);
      const plain = utf8(SD.canon(pairs));
      const nonce = (await sign(kMac, cat(utf8('nonce'), plain))).slice(0, 16);
      const data = await xorStream(kEnc, nonce, plain);
      const tag = await sign(kMac, cat(utf8('TNSEC1'), salt, nonce, data));
      return {v: 1, kdf: rounds, salt: b64(salt), nonce: b64(nonce), data: b64(data), seal: b64(tag)};
    }
    async function openEnv(env, pass) {            // -> {aid: {key: [value, time]}} or null
      if (!pass || !isDict(env) || Number(env.v) !== 1 || !subtle()) return null;
      try {
        const salt = unb64(env.salt), nonce = unb64(env.nonce), data = unb64(env.data), tag = unb64(env.seal);
        const rounds = Number(env.kdf) || 200000;
        if (rounds < 10000 || rounds > 5000000) return null;
        const [kEnc, kMac] = await sealKeys(pass, salt, rounds);
        const want = await sign(kMac, cat(utf8('TNSEC1'), salt, nonce, data));
        if (want.length !== tag.length || want.some((x, i) => x !== tag[i])) return null;
        const out = SD.parse(new TextDecoder().decode(await xorStream(kEnc, nonce, data)));
        return isDict(out) ? out : null;
      } catch (e) { return null; }
    }
    function takeSecrets(settings) {               // removes the secret keys (in place) -> {aid: {key: pair}}
      const out = SD.dict();
      if (!isDict(settings)) return out;
      for (const aid of Object.keys(settings)) {
        const keys = settings[aid];
        if (!isDict(keys)) continue;
        for (const k of Object.keys(keys)) if (SEAL_RX.test(k)) { if (!out[aid]) out[aid] = SD.dict(); out[aid][k] = keys[k]; delete keys[k]; }
      }
      return out;
    }
    // 6.3.0 (L1): the account's clock as this browser learned it (whole seconds), and one more sample of it
    const skewOf = (meta) => (typeof meta.skew === 'number' && Math.abs(meta.skew) <= MAX_SKEW ? Math.floor(meta.skew + 0.5) : 0);
    function learnSkew(meta, t0, t1, mark) {
      const srv = Number(String(mark).split(':').pop());
      if (!(srv > 0) || !(t1 - t0 >= 0 && t1 - t0 <= 30)) return;
      const s = srv - (t0 + t1) / 2;
      if (Math.abs(s) > MAX_SKEW) return;
      meta.skew = Math.round((typeof meta.skew === 'number' ? 0.7 * meta.skew + 0.3 * s : s) * 100) / 100;
    }
    function rid() {
      const a = new Uint8Array(6);
      if (root.crypto && root.crypto.getRandomValues) root.crypto.getRandomValues(a); else for (let i = 0; i < 6; i++) a[i] = Math.floor(Math.random() * 256);
      return Array.from(a, (x) => x.toString(16).padStart(2, '0')).join('');
    }

    // ---------------------------------------------------------------- 9.5: the "fell asleep here" marks (keyed list 'sleep')
    // Only the marks (SyncDoc.sleep_item: title, positions, time, type) - never heart rate, the log or the calibration.
    // A sleep port: {read() -> {own: {key: mark}, sync: {m, gone} | null} | null, write(sync, own)}. read() gives null
    // while the viewer has not agreed (sleep consent AND "sync my marks"): then nothing is sent and nothing is taken -
    // the account's list passes through untouched. host.sleep, else the page's store (web/sleep.js keeps it: the marks
    // index tnsleep_marks {m, own}, the account's side tnsleep_sync, the two switches in tnsleep_cfg).
    function browserSleep() {
      let ls = null;
      try { ls = root.localStorage; } catch (e) { /* no storage */ }
      if (!ls || typeof ls.getItem !== 'function') return null;
      const rd = (k) => { try { return JSON.parse(ls.getItem('tnsleep_' + k) || 'null'); } catch (e) { return null; } };
      return {
        read() {
          const c = rd('cfg');
          if (!isDict(c) || c.consent !== true || c.syncMarks !== true) return null;
          const rec = rd('marks');
          if (isDict(rec) && !isDict(rec.own) && isDict(rec.m) && Object.keys(rec.m).length) return null;   // an index of before 9.5: sleep.js rebuilds it
          return {own: isDict(rec) && isDict(rec.own) ? rec.own : {}, sync: rd('sync')};
        },
        write(sync, own) {
          try {
            const was = rd('sync');                              // a removal asked for meanwhile (dropMark) is kept
            sync = Object.assign({}, sync, {del: SD.sleep_del_left(Object.assign({}, isDict(was) && isDict(was.del) ? was.del : {}, isDict(sync.del) ? sync.del : {}), sync, own)});
            ls.setItem('tnsleep_sync', JSON.stringify(sync));
            ls.setItem('tnsleep_marks', JSON.stringify({v: 1, at: Date.now(), m: SD.sleep_live(own, sync), own}));
          } catch (e) { /* storage full / private mode: the next round tries again */ }
        },
      };
    }
    function sleepRead(host) {
      try {
        const sp = host && 'sleep' in host ? host.sleep : browserSleep();
        const st = sp && typeof sp.read === 'function' ? sp.read() : null;
        return isDict(st) ? {sp, own: isDict(st.own) ? st.own : {}, sync: isDict(st.sync) ? st.sync : null} : null;
      } catch (e) { return null; }
    }
    const sleepSig = (S) => (S ? hash(SD.canon(SD.sleep_live(S.own, S.sync))) : '');

    // one round -> {state: 'nodoc' | 'idle' | 'unreadable' | 'ok' | 'update', pulled, pushed, users, data: [user ids whose lists changed here], locked}
    async function cycle(host, now) {
      now = Math.floor(now != null ? now : Date.now() / 1000);
      const out = {state: 'ok', pulled: false, pushed: false, users: false, data: [], locked: false};
      const meta = host.loadMeta() || {};
      now += skewOf(meta);                         // 6.3.0 (L1)
      const port = portOf(host);
      const item = await host.cloudFind();         // (throws when the account cannot be reached: the caller shows it)
      const mark = markOf(item);
      if (!mark) {                                 // no document yet: a Kodi device founds it (see above)
        out.state = 'nodoc';
        meta.last = now;
        host.saveMeta(meta);
        return out;
      }
      if (mark === meta.cloud_mark && !meta.dirty && sig(host) === meta.sig && (!port || ssig(port) === meta.ssig) && sleepSig(sleepRead(host)) === (meta.slsig || '')) {
        out.state = 'idle';                        // nothing changed here or there: nothing is fetched, nothing is sent
        meta.last = now;
        host.saveMeta(meta);
        return out;
      }
      const remote = await host.cloudGet(item);
      if (!remote) {                               // could not read it now: the next round tries again
        out.state = 'unreadable';
        return out;
      }
      out.pulled = true;
      const remoteAsIs = SD.copy(remote);
      // 6.3.0 (P2): open the account's envelope (async: before the part where nothing waits)
      const pw = (host.passphrase ? await host.passphrase() : '') || '';
      const env = isDict(SD.get(remote, 'secrets')) ? remote.secrets : null;
      let opened = null;
      if (env) {
        opened = await openEnv(env, pw);
        if (opened) {
          delete remote.secrets;
          if (!isDict(remote.settings)) remote.settings = SD.dict();
          for (const aid of Object.keys(opened)) if (isDict(opened[aid])) remote.settings[aid] = SD.merge_stamped(SD.get(remote.settings, aid), opened[aid]);
        } else out.locked = true;
      }
      // from here to the signature (sigNow, below) nothing waits. The seal after it may wait (a passphrase: PBKDF2 +
      // HMAC), and so does the upload: what the viewer changes meanwhile is not in this merge, and - because the
      // signature was taken before - the next round sees it as a change and sends it.
      const mine = localDoc(host);
      if (!meta.device_id) meta.device_id = rid();             // 6.3.0: this browser in the list of devices
      const want = {sv: SD.LEVEL, kind: 'web', name: String(host.deviceName ? host.deviceName() || '' : '').slice(0, 40)};
      if (!isDict(meta.device) || Object.keys(want).some((k) => meta.device[k] !== want[k])) meta.device = Object.assign({}, want, {at: now});
      mine.devices = SD.dict();
      mine.devices[meta.device_id] = meta.device;
      if (port) stampInto(port, meta, remote, mine, now);        // 6.2.0
      const S = sleepRead(host);                                 // 9.5: null = no consent - nothing sent, nothing taken
      // (a wiped store - sync null, or only its pending removals 'del' - is a first look: it removes nothing but what the viewer removed there)
      const slFirst = !S || !S.sync || !isDict(S.sync.m);
      if (S) {
        const ops = SD.sleep_ops(slFirst ? null : meta.sleep_last, SD.sleep_live(S.own, S.sync), now, SD.get(SD.get(remote, 'keyed'), SD.SLEEP), S.sync ? S.sync.del : null);
        if (Object.keys(ops).length) { if (!isDict(mine.keyed)) mine.keyed = SD.dict(); mine.keyed[SD.SLEEP] = ops; }
      }
      const merged = SD.merge(mine, remote);
      const forced = new Set();
      if (SD.capable(merged)) {                    // 6.3.0 (P1): the keyed lists and their plain values agree
        const kl = isDict(meta.keyed_last) ? meta.keyed_last : (meta.keyed_last = {});
        for (const spec of SD.KEYED) { const items = SD.settle(merged, spec); if (items) kl[spec[0]] = items; }
        if (port) for (const u of units(port, merged)) if (keyedSpecs(u).length) forced.add(u.id);
        if (S) {                                   // 9.5: the account's marks and removals -> this browser
          const sync2 = SD.sleep_foreign(SD.get(merged.keyed, SD.SLEEP), S.own);
          const del0 = S.sync && isDict(S.sync.del) ? S.sync.del : {};
          sync2.del = SD.sleep_del_left(del0, sync2, S.own);    // a removal still waiting stays
          if (slFirst || SD.canon(sync2) !== SD.canon({del: del0, gone: isDict(S.sync.gone) ? S.sync.gone : {}, m: isDict(S.sync.m) ? S.sync.m : {}})) { S.sp.write(sync2, S.own); out.sleep = true; }
          const live = SD.sleep_live(S.own, sync2);
          meta.sleep_last = SD.sleep_last(live);
          meta.slsig = hash(SD.canon(live));
        } else meta.slsig = '';
      } else { delete merged.keyed; meta.slsig = sleepSig(S); }
      if (host.setAcl && merged.acl && host.setAcl(merged.acl, true)) out.users = true;   // 7.1: before the users (the fallback reads the locks)
      if (host.setUsers(merged.users)) out.users = true;
      for (const uid of Object.keys(merged.data)) if (host.putUserData(uid, merged.data[uid])) out.data.push(uid);
      if (port) { out.settings = applyFrom(port, meta, merged, forced); meta.ssig = ssig(port); }
      host.takeSettings(port ? syncedMap(merged.settings) : reads(merged.settings));
      // 6.5.1: the local state as merged, BEFORE the seal waits (taken after it, a favourite added during the seal was
      // recorded as already sent and stayed on this device until some later change)
      const sigNow = sig(host);
      // 6.3.0 (P2): keys travel sealed when this browser has the passphrase (and every device understands it); next to an
      // envelope it cannot open, its own keys are never put in plain text
      // 6.5.0: an envelope this browser opened is always sealed again (same salt), even while an older device is around
      if (out.locked || (opened && pw && subtle()) || (pw && SD.capable(merged) && subtle())) {
        const secret = takeSecrets(merged.settings);
        if (!out.locked) merged.secrets = await seal(secret, pw, env ? unb64(env.salt) : null);
      }
      meta.sig = sigNow;
      meta.cloud_mark = mark;
      meta.last = now;
      meta.dirty = !SD.same(merged, remoteAsIs);   // this browser has something the account does not
      if (SD.stamp(SD.get(remoteAsIs, 'v')) > SD.VERSION) out.state = 'update';   // 6.3.0 (B3): a later release wrote it: read only
      host.saveMeta(meta);
      if (meta.dirty && out.state !== 'update') {
        const t0 = host.clock ? host.clock() : null;
        const put = await host.cloudPut(merged, item);
        if (put) {
          out.pushed = true;
          const m2 = host.loadMeta() || meta;
          m2.cloud_mark = put;
          m2.dirty = false;
          if (t0 !== null) learnSkew(m2, t0, host.clock(), put);
          host.saveMeta(m2);
        }
      }
      return out;
    }

    // caption of the document's message <-> its note; the list of an account's files -> the shared document (newest)
    const caption = (note) => TAG + ' ' + '{' + Object.keys(note).sort().map((k) => JSON.stringify(k) + ': ' + JSON.stringify(note[k])).join(', ') + '}';
    function noteOf(text) {
      if (typeof text !== 'string' || !text.startsWith(TAG)) return null;
      try { const n = JSON.parse(text.slice(TAG.length).trim() || '{}'); return n !== null && typeof n === 'object' && !Array.isArray(n) ? n : {}; } catch (e) { return {}; }
    }
    const mine = (items) => items.filter((it) => it.note && it.note.device === DOC_DEVICE).sort((a, b) => b.date - a.date)[0] || null;

    return {cycle, localDoc, sig, reads, markOf, caption, noteOf, mine, DOC_DEVICE, TAG, NOTE, LOCAL, READS,
            units, project, stampInto, applyFrom, syncedMap, browserPort, TWINS: TW.TWINS, SESSION_RX: TW.SESSION_RX,
            seal, openEnv, takeSecrets, learnSkew, skewOf, stampFor, browserSleep, marksMerge, marksCopy, mkAhead, MK_CAP};
  }
  const api = {make, shelf};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WebSync = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
