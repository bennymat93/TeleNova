'use strict';
// What this browser keeps, in the build's own shapes (so that it can be merged with the account's document):
//   users      - the list of users (plugin.video.nova/resources/lib/users.py: same rules for create / rename / delete);
//                which user is active is this browser's own choice
//   per user   - history    [{key, label, play, thumb, fanart, plot, ts, when 'dd/mm/YYYY HH:MM'}]   (service.py record_history)
//                favourites [{kind, id, label, extra, added}] + removed [{kind, id, removed}]        (default.py fav_add / fav_rm)
//                searches   [{q, ts}] + marks {history_cleared, searches_cleared, searches_removed}  (searchhist.py, users.mark)
// and the rules of the search suggestions (searchhist.py: match, titles_of, merge).
// 7.1 users owner lock (design_users B2): the local acl store bn_acl (same shape as the document's "acl", merged by
// SyncDoc.merge_acl), the unlock state of this device (memory + opt.session, a sessionStorage-like object; never synced)
// and the gates: create / rename / remove / switchTo / setPin / setAvatar / setOwner throw Error('locked') when
// can(action, uid) says no - the UI (users_ui.js) is not the only check. PIN hashing (PBKDF2) lives in users_ui.js;
// this file stores and compares nothing secret, it only keeps the hashes and who is unlocked.
//   can(action, uid): 'switch' | 'rename' | 'avatar' | 'pin' | 'delete' | 'create' | 'owner' | 'backup_all' | 'see'
// Pure logic over a localStorage-like object: runs in the browser (window.Store) and in Node (tests: src/qa/web/t_store.js).
(function (root) {
  function make(storage, SD, opt = {}) {
    // 6.3.0 (L1): stamps on the account's clock - the offset the sync learned on this browser (bn_sync_meta.skew)
    const skew = () => {
      try { const m = JSON.parse(storage.getItem('bn_sync_meta') || '{}'); const s = Number(m && m.skew); return isFinite(s) && Math.abs(s) <= 7 * 86400 ? s : 0; } catch (e) { return 0; }
    };
    const clock = opt.now || (() => Date.now() / 1000 + skew());
    const FIRST = 'u1';
    const listeners = [];
    const changed = (what) => listeners.forEach((f) => { try { f(what); } catch (e) {} });
    const read = (k, d) => { try { const v = storage.getItem('bn_' + k); return v == null ? d : SD.parse(v); } catch (e) { return d; } };
    const write = (k, v) => { try { storage.setItem('bn_' + k, SD.canon(v)); return true; } catch (e) { return false; } };
    const drop = (k) => { try { storage.removeItem('bn_' + k); } catch (e) {} };
    const arr = (x) => (Array.isArray(x) ? x : []);
    const isDict = (x) => x !== null && typeof x === 'object' && !Array.isArray(x) && !(x instanceof SD.PyFloat);
    const cut = (s, n) => Array.from(s).slice(0, n).join('');             // Python slices by character, not by UTF-16 unit
    const tidy = (s) => SD.strip(String(s == null ? '' : s)).replace(/\s+/g, ' ');
    const pad = (n) => String(n).padStart(2, '0');
    // 'dd/mm/YYYY HH:MM' in local time, as the hub's now_str()
    function whenStr(ts) {
      const d = new Date((ts == null ? clock() : ts) * 1000);
      return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }

    // ------------------------------------------------------------ users (users.py store_*)
    function users() {                             // every user ever known here, deleted ones included (the sync needs their marks)
      const u = read('users', null);
      return Array.isArray(u) && u.length ? u : [{id: FIRST, name: '', created: 1, renamed: 0, deleted: 0}];
    }
    const live = () => users().filter((u) => isDict(u) && !Number(u.deleted || 0));
    // ------------------------------------------------------------ 7.1 acl (owner lock)
    const OWNER_MS = 600;                          // an owner unlock lasts 10 minutes (seconds, on this device's clock)
    const session = opt.session || null;
    let unlockMem = null;
    const nowLocal = () => (opt.now ? opt.now() : Date.now() / 1000);
    function acl() { const a = read('acl', null); return isDict(a) ? a : SD.dict(); }
    function setAcl(a, silent) {                   // the merged acl from the sync (or a transfer, already filtered)
      const m = SD.merge_acl ? SD.merge_acl(acl(), a) : a;
      if (SD.canon(m) === SD.canon(acl())) return false;
      write('acl', m);
      if (!silent) changed('acl');
      return true;
    }
    const pinOf = (uid) => (SD.acl_pin ? SD.acl_pin(acl(), uid) : null);
    const ownerId = () => { const o = SD.acl_admin ? SD.acl_admin(acl()) : ''; return o && live().some((u) => u.id === o) ? o : ''; };
    const ownerLocked = () => !!(ownerId() && pinOf(ownerId()));
    const hasPin = (uid) => !!pinOf(uid);
    function unlockState() {
      if (unlockMem) return unlockMem;
      try { const v = session && JSON.parse(session.getItem('bn_unlock') || 'null'); if (isDict(v)) unlockMem = v; } catch (e) {}
      return unlockMem || {};
    }
    function saveUnlock(v) {
      unlockMem = v;
      try { if (session) { if (v) session.setItem('bn_unlock', JSON.stringify(v)); else session.removeItem('bn_unlock'); } } catch (e) {}
    }
    const ownerOpen = () => !ownerLocked() || Number(unlockState().owner_until || 0) > nowLocal();
    const profileOpen = (uid) => !hasPin(uid) || unlockState().uid === uid;
    // called by users_ui.js after it checked a PIN against the stored hash
    function grant(uid) { const u = Object.assign({}, unlockState()); u.uid = uid; saveUnlock(u); changed('unlock'); }
    function grantOwner() { const u = Object.assign({}, unlockState()); u.owner_until = nowLocal() + OWNER_MS; saveUnlock(u); changed('unlock'); }
    function lock() { saveUnlock(null); changed('unlock'); }
    function can(action, uid) {
      const owner = ownerOpen();
      switch (action) {
        case 'see': return true;
        case 'switch': return profileOpen(uid) || owner;
        case 'rename': case 'avatar':
          if (hasPin(uid)) return (read('user', null) === uid && unlockState().uid === uid) || owner;
          return owner;
        case 'pin': return (read('user', null) === uid && profileOpen(uid)) || owner;
        case 'delete': return owner && uid !== ownerId() && uid !== current() && live().length > 1;
        case 'create': case 'owner': case 'backup_all': case 'transfer': return owner;   // 7.1: sending every profile = the owner's
        default: return false;
      }
    }
    const gate = (action, uid) => { if (!can(action, uid)) throw new Error('locked'); };
    // every local acl write: at = max(now, previous at + 1), so it beats a forged / older stamp of the same field
    function aclPut(field, uid, value) {
      const a = acl(), t0 = Math.floor(clock());
      if (uid == null) {
        const prev = Array.isArray(a[field]) ? SD.stamp(a[field][1]) : 0;
        a[field] = [value, Math.max(t0, prev + 1)];
      } else {
        if (!isDict(a[field])) a[field] = SD.dict();
        const prev = Array.isArray(a[field][uid]) ? SD.stamp(a[field][uid][1]) : 0;
        a[field][uid] = [value, Math.max(t0, prev + 1)];
      }
      a.rev = SD.stamp(a.rev) + 1;
      write('acl', a);
      changed('acl');
    }
    function aclOp(uid, op, at) {
      const a = acl();
      if (!isDict(a.ops)) a.ops = SD.dict();
      if (!isDict(a.ops[uid])) a.ops[uid] = SD.dict();
      a.ops[uid][op] = Math.max(at, SD.stamp(a.ops[uid][op]));
      write('acl', a);
    }
    function setPin(uid, rec) { gate('pin', uid); aclPut('pin', uid, isDict(rec) ? rec : null); if (!rec && unlockState().uid === uid) grant(uid); }
    // 11.15: the PINs taken off again. Without `uid` every profile's; the owner's PIN takes its recovery code with it.
    // Stamped like any other change, so the removal reaches the other devices of the account
    function clearPins(uid) {
      if (uid && uid !== ownerId()) { setPin(uid, null); return; }
      gate('owner', ownerId());
      const pins = isDict(acl().pin) ? acl().pin : {};
      (uid ? [uid] : Object.keys(pins)).forEach((id) => { if (hasPin(id)) aclPut('pin', id, null); });
      if (acl().recovery) aclPut('recovery', null, null);
    }
    function setAvatar(uid, av) { gate('avatar', uid); aclPut('avatar', uid, isDict(av) ? {c: String(av.c || ''), e: cut(String(av.e || ''), 2)} : null); }
    function avatar(uid) { const p = SD.get(acl().avatar, uid); return Array.isArray(p) && isDict(p[0]) ? p[0] : null; }
    // the owner role: claimed from the Users page with a new PIN (and a recovery hash); `force` = a reclaim checked by
    // the sync passphrase / the recovery code in users_ui.js (the owner PIN is not known then)
    function setOwner(uid, pinRec, recoveryRec, device, force) {
      if (!force) gate('owner', uid);
      if (!live().some((u) => u.id === uid)) throw new Error('no such user');
      aclPut('admin', null, uid);
      if (pinRec) aclPut('pin', uid, pinRec);
      if (recoveryRec) aclPut('recovery', null, recoveryRec);
      if (device) aclPut('claim', null, {by: String(device.by || ''), name: String(device.name || '')});
      grantOwner(); grant(uid);
    }
    function setRecovery(rec) { gate('owner', ownerId()); aclPut('recovery', null, rec); }
    // B4: the first round without an acl: a weak owner (stamp 1) = the first live user by created / id
    function ensureAcl() {
      const a = acl();
      if (Array.isArray(a.admin)) return false;
      const l = live().slice().sort((x, y) => SD.num(x.created) - SD.num(y.created) || SD.cmpStr(String(x.id), String(y.id)));
      if (!l.length) return false;
      a.admin = [l[0].id, 1];
      if (!SD.stamp(a.rev)) a.rev = 1;
      write('acl', a);
      return true;
    }
    // B2 fallback: the first live user WITHOUT a PIN that is not the owner; none: '' (no profile - the Users page shows
    // the picker, no lists). Without any acl lock the old rule stays (the first live user).
    function fallback(list) {
      const l = list.filter((u) => isDict(u) && !Number(u.deleted || 0));
      const anyLock = ownerLocked() || l.some((u) => hasPin(u.id));
      if (!anyLock) return l.length ? l[0].id : FIRST;
      const ok = l.find((u) => !hasPin(u.id) && u.id !== ownerId());
      return ok ? ok.id : '';
    }
    function current() {
      const cur = read('user', null), ids = live().map((u) => u.id);
      return ids.includes(cur) ? cur : fallback(users());
    }
    const cleanName = (name) => cut(tidy(name), 30);
    function newId() {
      const b = new Uint8Array(4);
      if (root.crypto && root.crypto.getRandomValues) root.crypto.getRandomValues(b); else for (let i = 0; i < 4; i++) b[i] = Math.floor(Math.random() * 256);
      return 'u' + [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    }
    function create(name) {
      gate('create', '');
      name = cleanName(name);
      if (!name) throw new Error('empty name');
      const list = users();
      if (list.some((u) => !Number(u.deleted || 0) && String(u.name || '').toLowerCase() === name.toLowerCase())) throw new Error('name exists');
      const t = Math.floor(clock()), uid = newId();
      list.push({id: uid, name, created: t, renamed: t, deleted: 0});
      write('users', list);
      changed('users');
      return uid;
    }
    function rename(uid, name) {
      name = cleanName(name);
      if (!name) throw new Error('empty name');
      const list = users();
      gate('rename', uid);
      // 11.9.0: another live user's name (in any case) is refused, as for a new user - Kodi's users.store_rename has
      // the rule since 6.5.1; here a rename made two profiles of the same name, on every device after the sync
      if (list.some((u) => isDict(u) && u.id !== uid && !Number(u.deleted || 0) && String(u.name || '').toLowerCase() === name.toLowerCase())) throw new Error('name exists');
      const t = Math.floor(clock());
      for (const u of list) if (u.id === uid) { u.name = name; u.renamed = t; }
      write('users', list);
      if (Object.keys(acl()).length) { aclOp(uid, 'ren', t); aclPut('names', uid, name); }
      changed('users');
    }
    function remove(uid) {                         // marked deleted (the mark reaches the other devices); the content here is removed
      if (live().length <= 1 || uid === current()) throw new Error('cannot delete the only / the active user');
      gate('delete', uid);
      const list = users(), t = Math.floor(clock());
      for (const u of list) if (u.id === uid) u.deleted = t;
      if (Object.keys(acl()).length) aclOp(uid, 'del', t);
      write('users', list);
      drop('data_' + uid);
      drop('player_resume_' + uid);                // 11.7.0: that user's resume points go with the content
      dropMarks([uid]);                            // 11.7.0: and their Continue watching
      changed('users');
    }
    // 11.7.0: the resume points of this browser (bn_player_resume, player.js / sources.js / app.js) were one store for
    // every profile: user B saw (and synced inside B's history) the places user A stopped at. They are the ACTIVE
    // user's now: a switch keeps the leaving user's points aside (bn_player_resume_<uid>) and puts the new user's back.
    const RESUME = 'bn_player_resume';
    function swapResume(from, to) {
      if (from === to) return;
      try {
        const mine = storage.getItem(RESUME);
        if (from) { if (mine != null) storage.setItem(RESUME + '_' + from, mine); else storage.removeItem(RESUME + '_' + from); }
        const next = to ? storage.getItem(RESUME + '_' + to) : null;
        if (next != null) { storage.setItem(RESUME, next); storage.removeItem(RESUME + '_' + to); } else storage.removeItem(RESUME);
      } catch (e) { /* storage refused: the points stay as they are */ }
    }
    // 11.7.0: Continue watching (marks.js, bn_marks {v, u: {<user id>: ...}}) kept a deleted profile's marks for ever
    // (and sent them to every device in section "web"): they go with the profile's other content
    function dropMarks(ids) {
      try {
        const raw = storage.getItem('bn_marks');
        const m = raw ? JSON.parse(raw) : null;
        if (!isDict(m) || !isDict(m.u) || !ids.some((id) => Object.prototype.hasOwnProperty.call(m.u, id))) return;
        // 11.8.1: finished viewings still waiting for Google Drive (marks.js outbox) outlive the profile: only they stay,
        // so marks.js can still send them; everything else of that profile goes
        for (const id of ids) {
          const o = isDict(m.u[id]) && isDict(m.u[id].out) && Object.keys(m.u[id].out).length ? m.u[id].out : null;
          if (o) m.u[id] = {items: {}, hist: {}, gone: {}, out: o, sent: {}}; else delete m.u[id];
        }
        storage.setItem('bn_marks', JSON.stringify(m));
      } catch (e) { /* unreadable / refused: left as it is */ }
    }
    function switchTo(uid) {
      const from = current();
      if (uid === from || !live().some((u) => u.id === uid)) return false;
      gate('switch', uid);
      if (unlockState().uid && unlockState().uid !== uid) { const u = Object.assign({}, unlockState()); delete u.uid; saveUnlock(u); }   // a profile unlock ends at the next switch
      swapResume(from, uid);                       // 11.7.0
      write('user', uid);
      changed('user');
      return true;
    }
    function data(uid) {                           // one user's content as the document holds it
      const d = read('data_' + uid, null);
      const g = (k) => (isDict(d) ? d[k] : null);
      return {history: arr(g('history')), favourites: arr(g('favourites')), removed: arr(g('removed')), searches: arr(g('searches')),
              marks: isDict(g('marks')) ? g('marks') : SD.dict()};
    }
    function putData(uid, d, silent) {             // -> true when the content really differs
      const nw = {history: arr(d.history), favourites: arr(d.favourites), removed: arr(d.removed), searches: arr(d.searches), marks: isDict(d.marks) ? d.marks : SD.dict()};
      if (SD.canon(data(uid)) === SD.canon(nw)) return false;
      write('data_' + uid, nw);
      if (!silent) changed('data');
      return true;
    }
    // the merged list from the sync; a user deleted elsewhere loses their content here; when the active user was
    // deleted on another device this browser moves to the first user that is left. -> true when the list changed
    function setUsers(list, silent) {
      if (SD.canon(users()) === SD.canon(list)) return false;
      const cur = current();
      write('users', list);
      const alive = list.filter((u) => !Number(u.deleted || 0)).map((u) => u.id);
      for (const u of list) if (Number(u.deleted || 0)) { drop('data_' + u.id); drop('player_resume_' + u.id); }   // 11.7.0: + resume points
      dropMarks(list.filter((u) => isDict(u) && Number(u.deleted || 0)).map((u) => String(u.id)));                  // 11.7.0: + their marks
      if (!alive.includes(cur) && alive.length) {
        const f = fallback(list);
        swapResume('', f);                         // 11.7.0: the deleted user's points are not handed to the next one
        if (f) write('user', f); else drop('user');
      }
      if (!silent) changed('users');
      return true;
    }
    const edit = (f) => { const uid = current(); if (!uid) return; const d = data(uid); f(d); putData(uid, d); };

    // ------------------------------------------------------------ history
    function addHistory(e) {
      if (!e || !e.key) return;
      edit((d) => {
        let ts = clock();
        const cleared = SD.num(d.marks.history_cleared);
        if (ts <= cleared) ts = cleared + 1;       // an entry made right after a clearing must survive it
        const entry = {key: String(e.key), label: String(e.label || ''), when: whenStr(ts), ts, play: String(e.play || ''),
                       plot: cut(String(e.plot || ''), 300), thumb: String(e.thumb || ''), fanart: String(e.fanart || '')};
        d.history = [entry].concat(d.history.filter((h) => !isDict(h) || h.key !== entry.key)).slice(0, SD.MAX_HISTORY);
      });
    }
    function clearHistory() {
      edit((d) => { d.history = []; d.marks.history_cleared = Math.ceil(clock()); });
    }

    // ------------------------------------------------------------ favourites
    const sameFav = (f, kind, id) => isDict(f) && f.kind === kind && String(f.id) === String(id);
    const isFav = (kind, id) => data(current()).favourites.some((f) => sameFav(f, kind, id));
    function addFav(kind, id, label, extra) {
      edit((d) => {
        if (d.favourites.some((f) => sameFav(f, kind, id))) return;
        let added = whenStr();
        const tomb = d.removed.find((r) => sameFav(r, kind, id));
        if (tomb && SD.cmpStr(SD.when(tomb.removed), SD.when(added)) >= 0) {
          // removed and added again within the same minute: the merge rule keeps a removal that is not OLDER than the
          // adding, so the adding gets the next minute
          const t = new Date(SD.when(tomb.removed)).getTime();
          if (t === t) added = whenStr(t / 1000 + 60); else d.removed = d.removed.filter((r) => !sameFav(r, kind, id));
        }
        d.favourites = [{kind, id: String(id), label: String(label || ''), extra: String(extra || ''), added}].concat(d.favourites);
      });
    }
    function removeFav(kind, id) {                 // stays removed on the other devices
      edit((d) => {
        if (!d.favourites.some((f) => sameFav(f, kind, id))) return;
        d.favourites = d.favourites.filter((f) => !sameFav(f, kind, id));
        d.removed = [{kind, id: String(id), removed: whenStr()}].concat(d.removed.filter((r) => !sameFav(r, kind, id))).slice(0, SD.MAX_REMOVED);
      });
    }
    function clearFavs() { for (const f of data(current()).favourites.slice()) if (isDict(f)) removeFav(f.kind, f.id); }

    // ------------------------------------------------------------ search history (searchhist.py)
    const clean = (q) => cut(tidy(q), 120);
    const keyOf = (q) => clean(q).toLowerCase();
    function addSearch(q) {
      q = clean(q);
      if (Array.from(q).length < 2) return;
      edit((d) => {
        let ts = Math.floor(clock());
        const floor = Math.max(SD.num(d.marks.searches_cleared), SD.num(SD.get(d.marks.searches_removed, keyOf(q))));
        if (ts <= floor) ts = floor + 1;           // searched again after it was removed / cleared: it is back
        d.searches = [{q, ts}].concat(d.searches.filter((h) => isDict(h) && keyOf(h.q) !== keyOf(q))).slice(0, SD.MAX_SEARCHES);
      });
    }
    function removeSearch(q) {
      edit((d) => {
        d.searches = d.searches.filter((h) => isDict(h) && keyOf(h.q) !== keyOf(q));
        if (!isDict(d.marks.searches_removed)) d.marks.searches_removed = SD.dict();
        d.marks.searches_removed[keyOf(q)] = Math.floor(clock());
      });
    }
    function clearSearches() {
      edit((d) => { d.searches = []; d.marks.searches_cleared = Math.floor(clock()); });
    }
    // earlier searches for the typed text: those that START with it, then those that contain it; all when empty
    function match(hist, text, limit = 9) {
      const t = keyOf(text);
      const qs = arr(hist).filter((h) => isDict(h) && h.q).map((h) => h.q);
      if (!t) return qs.slice(0, limit);
      const starts = qs.filter((q) => q.toLowerCase().startsWith(t) && q.toLowerCase() !== t);
      const inside = qs.filter((q) => q.toLowerCase().includes(t) && !q.toLowerCase().startsWith(t));
      return starts.concat(inside).slice(0, limit);
    }
    // TMDb search/multi results -> titles to suggest: films and series only, the best known first, no doubles
    function titlesOf(results, text, limit = 9) {
      const t = keyOf(text), rows = [];
      for (const r of arr(results)) {
        if (r.media_type !== 'movie' && r.media_type !== 'tv') continue;
        let name = '', rank = 1;
        for (const n of [r.title || r.name, r.original_title || r.original_name]) {
          const c = clean(n);
          if (c && t && c.toLowerCase().includes(t)) { name = c; rank = 0; break; }
        }
        if (!name) name = clean(r.title || r.name);     // found by another of its names: after the titles that show the typed text
        if (name) rows.push([rank, -(r.popularity || 0), name]);
      }
      rows.sort((a, b) => a[0] - b[0] || a[1] - b[1] || SD.cmpStr(a[2], b[2]));
      const out = [], seen = new Set();
      for (const [, , name] of rows) if (!seen.has(name.toLowerCase())) { seen.add(name.toLowerCase()); out.push(name); }
      return out.slice(0, limit);
    }
    // history first (it is what this viewer looks for), then catalogue titles; no doubles, never the text itself
    function mergeSuggest(mine, online, text, limit = 9) {
      const out = [], seen = new Set([keyOf(text)]);
      for (const [src, items] of [['history', mine], ['title', online]]) {
        for (const q of arr(items)) if (!seen.has(keyOf(q))) { seen.add(keyOf(q)); out.push([q, src]); }
      }
      return out.slice(0, limit);
    }

    // ------------------------------------------------------------ pictures (this browser only: the build's favourites carry none)
    const artKey = (kind, id) => kind + ':' + id;
    function art(kind, id) { const a = read('art', null); return (isDict(a) && typeof a[artKey(kind, id)] === 'string' && a[artKey(kind, id)]) || ''; }
    function setArt(kind, id, url) {
      if (!url || typeof url !== 'string') return;
      let a = read('art', null);
      if (!isDict(a)) a = SD.dict();
      if (a[artKey(kind, id)] === url) return;
      const keys = Object.keys(a);
      if (keys.length > 600) for (const k of keys.slice(0, 100)) delete a[k];
      a[artKey(kind, id)] = url;
      write('art', a);
    }

    // ------------------------------------------------------------ 3.x favourites -> the first user, once
    function migrate() {
      let old;
      try { old = JSON.parse(storage.getItem('bn_favs') || 'null'); } catch (e) { old = null; }
      if (!Array.isArray(old)) return 0;
      const uid = live().length ? live()[0].id : FIRST, d = data(uid), added = whenStr();
      let n = 0;
      for (const f of old) {
        if (!f || typeof f.key !== 'string') continue;
        const dd = f.data || {};
        let kind, id, extra = '';
        if (f.key.startsWith('tmdb:movie:')) { kind = 'movie'; id = f.key.slice(11); }
        else if (f.key.startsWith('tmdb:tv:')) { kind = 'series'; id = f.key.slice(8); }
        else if (f.key.startsWith('ia:')) { kind = 'web_ia'; id = f.key.slice(3); }
        else if (f.key.startsWith('ch:')) { kind = 'web_channel'; id = f.key.slice(3); extra = String(f.img || dd.logo || ''); }
        else if (f.key.startsWith('radio:')) { kind = 'radio'; id = f.key.slice(6); extra = String(dd.url_resolved || dd.url || ''); }
        else continue;
        if (!id || d.favourites.some((x) => sameFav(x, kind, id))) continue;
        d.favourites.push({kind, id: String(id), label: String(f.title || ''), extra, added});
        if (f.img) setArt(kind, id, String(f.img));
        n++;
      }
      putData(uid, d);
      try { storage.setItem('bn_favs_3x', storage.getItem('bn_favs')); storage.removeItem('bn_favs'); } catch (e) {}
      return n;
    }

    return {FIRST, users, live, current, cleanName, create, rename, remove, switchTo, data, putData, setUsers, whenStr,
            addHistory, clearHistory, history: () => data(current()).history,
            favs: () => data(current()).favourites, isFav, addFav, removeFav, clearFavs,
            searches: () => data(current()).searches, addSearch, removeSearch, clearSearches, clean, match, titlesOf, mergeSuggest,
            art, setArt, migrate, onChange: (f) => listeners.push(f),
            acl, setAcl, ensureAcl, can, grant, grantOwner, lock, hasPin, pinOf, ownerId, ownerLocked, ownerOpen, setPin, clearPins, setAvatar, avatar, setOwner, setRecovery,
            unlockState};
  }
  // 7.0.2 (design_harmony 1D): TN.kv - one storage layer over a localStorage-like object.
  //   def(key, {owner, cap, evictPrio, sync})  registers a key ('bn_' is added when missing); evictPrio: a number,
  //        lower = dropped first when the storage is full (caches such as aicache / perf / aiusage); undefined = never
  //   get(key, d) / set(key, value) / drop(key) / defs()
  //   set() writes JSON; on QuotaExceededError it drops the evictable keys (lowest evictPrio first, never the key being
  //   written), retries once, then throws an Error with code 'QUOTA'. A string over `cap` characters throws 'CAP'.
  //   isQuota(e) tells a quota error of any browser.
  function isQuota(e) {
    if (!e) return false;
    return e.code === 'QUOTA' || e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014;
  }
  function makeKv(storage) {
    const DEFS = {};
    const full = (k) => (/^bn_|^tn_/.test(k) ? k : 'bn_' + k);
    const typed = (code, cause) => { const e = new Error(code); e.code = code; if (cause) e.cause = cause; return e; };
    // 7.0.2 fix: {raw: true} keeps the key as given (no 'bn_'); a key ending in '*' is a prefix (evict drops every match)
    function def(key, o) { const k = o && o.raw ? String(key) : full(String(key)); DEFS[k] =Object.assign({owner: '', cap: 0, evictPrio: undefined, sync: false}, o || {}); return k; }
    function get(key, d) { try { const v = storage.getItem(full(key)); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
    function evict(keep) {
      const order = Object.keys(DEFS).filter((k) => k !== keep && typeof DEFS[k].evictPrio === 'number')
        .sort((a, b) => DEFS[a].evictPrio - DEFS[b].evictPrio);
      let n = 0;
      const keysNow = () => { const out = []; try { for (let i = 0; i < storage.length; i++) { const x = storage.key(i); if (x != null) out.push(x); } } catch (e) {} return out; };
      for (const k of order) {
        try {
          if (k.slice(-1) === '*') {
            const p = k.slice(0, -1);
            keysNow().filter((x) => x.indexOf(p) === 0 && x !== keep).forEach((x) => { storage.removeItem(x); n++; });
          } else if (storage.getItem(k) != null) { storage.removeItem(k); n++; }
        } catch (e) {}
      }
      return n;
    }
    function setRaw(k, text) {
      const d = DEFS[k];
      if (d && d.cap && text.length > d.cap) throw typed('CAP');
      try { storage.setItem(k, text); return true; } catch (e) {
        if (!isQuota(e)) throw e;
        evict(k);
        try { storage.setItem(k, text); return true; } catch (e2) { throw typed('QUOTA', e2); }
      }
    }
    function set(key, v) { return setRaw(full(key), JSON.stringify(v)); }
    function drop(key) { try { storage.removeItem(full(key)); } catch (e) {} }
    return {def, get, set, setRaw: (k, text) => setRaw(String(k), String(text)), drop, evict, isQuota, defs: () => Object.assign({}, DEFS)};
  }
  const api = {make, makeKv, isQuota};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Store = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
